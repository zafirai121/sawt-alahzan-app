#!/usr/bin/env node
// Publishing the web app on the gh-pages branch, and nothing but the web app.
//
// The branch also holds what others publish there: the phone app's update file
// and APK (android/, read by every installed copy), the videos, the previews.
// A plain copy of dist over the branch would delete them. Here:
//   - each path's owner comes from tools/pages-manifest.json: the web app's own
//     files are replaced and its old ones removed; the protected ones (read/,
//     two icons) only change with a permit file; the foreign ones never change;
//   - the fingerprints (SHA-256) of every file that is not the web app's own are
//     the same before and after, or nothing is published;
//   - android/version.json and read/ are checked as the phone app reads them;
//   - the push is a plain one (it fails if the branch moved meanwhile): then the
//     whole thing starts again from the new branch, up to three more times;
//   - without --publish nothing is pushed (a dry run).
// The build is made here, into a folder of its own (./dist is not touched), from
// a clean checkout: no unsaved change, no untracked file the build would take in.
//
//   npm run deploy                      a dry run: what would change, nothing pushed
//   npm run deploy -- --publish         publish
//   options: --remote <name|url|path>  --permit <file>  --dist <dir> (a local mirror only)
//            --source <dir>  --waits 15,45,90
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRANCH = 'gh-pages';
const DEFAULT_WAITS = [15, 45, 90];
const ANDROID_FILE = 'android/version.json';

export class DeployError extends Error {
  constructor(code, message, details = []) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

// ─── The manifest ────────────────────────────────────────────────────────────
export function loadManifest(file = path.join(HERE, 'pages-manifest.json')) {
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  const lists = ['web', 'protected', 'foreign'];
  const seen = new Map();
  for (const k of lists) {
    if (!Array.isArray(m[k])) throw new DeployError('manifest', `pages-manifest.json: «${k}» ليست قائمة`);
    for (const e of m[k]) {
      if (typeof e !== 'string' || !e || e.startsWith('/')) throw new DeployError('manifest', `pages-manifest.json: مسار غير صالح «${e}»`);
      if (seen.has(e)) throw new DeployError('manifest', `pages-manifest.json: «${e}» في «${seen.get(e)}» و«${k}» معاً`);
      seen.set(e, k);
    }
  }
  if (typeof m.pagesUrl !== 'string' || !m.pagesUrl.startsWith('https://') || !m.pagesUrl.endsWith('/')) throw new DeployError('manifest', 'pages-manifest.json: pagesUrl غير صالح');
  if (!Array.isArray(m.trustedApkHosts)) throw new DeployError('manifest', 'pages-manifest.json: trustedApkHosts ليست قائمة');
  return m;
}
const covers = (entry, p) => (entry.endsWith('/') ? p.startsWith(entry) : p === entry);
// 'web' | 'protected' | 'foreign' | null (in none)
export function categoryOf(manifest, p) {
  for (const k of ['foreign', 'protected', 'web']) if (manifest[k].some((e) => covers(e, p))) return k;
  return null;
}

// ─── Git ─────────────────────────────────────────────────────────────────────
function git(cwd, args, { input, env, allowFail = false, binary = false } = {}) {
  const r = spawnSync('git', args, {
    cwd, input, maxBuffer: 1 << 30, encoding: binary ? undefined : 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
  });
  if (r.error) throw r.error;
  if (r.status !== 0 && !allowFail) {
    const err = binary ? r.stderr.toString() : r.stderr;
    throw new DeployError('git', `git ${args[0]}: ${err.trim()}`);
  }
  return r;
}

// path → { mode, sha } of every file in a tree
function treeFiles(work, treeish) {
  const out = git(work, ['ls-tree', '-r', '-z', '--full-tree', treeish]).stdout;
  const files = new Map();
  for (const rec of out.split('\0')) {
    if (!rec) continue;
    const tab = rec.indexOf('\t');
    const [mode, type, sha] = rec.slice(0, tab).split(' ');
    if (type === 'blob') files.set(rec.slice(tab + 1), { mode, sha });
  }
  return files;
}

// blob sha → { size, sha256, data }, read in one go
function readBlobs(work, shas, keepData = () => false) {
  const list = [...new Set(shas)];
  const result = new Map();
  if (!list.length) return result;
  const out = git(work, ['cat-file', '--batch'], { input: `${list.join('\n')}\n`, binary: true }).stdout;
  let at = 0;
  for (let i = 0; i < list.length; i++) {
    const nl = out.indexOf(10, at);
    const [sha, type, size] = out.subarray(at, nl).toString().split(' ');
    if (type !== 'blob') throw new DeployError('git', `cat-file: ${sha} ${type}`);
    const n = Number(size);
    const data = out.subarray(nl + 1, nl + 1 + n);
    result.set(sha, { size: n, sha256: createHash('sha256').update(data).digest('hex'), data: keepData(sha) ? Buffer.from(data) : null });
    at = nl + 1 + n + 1;
  }
  return result;
}

// A tree read as the phone app would read the branch
class TreeView {
  constructor(work, treeish) {
    this.work = work;
    this.files = treeFiles(work, treeish);
  }
  has(p) { return this.files.has(p); }
  read(p) { return git(this.work, ['cat-file', 'blob', this.files.get(p).sha], { binary: true }).stdout; }
  size(p) { return Number(git(this.work, ['cat-file', '-s', this.files.get(p).sha]).stdout.trim()); }
  json(p) { return JSON.parse(this.read(p).toString('utf8')); }
}

// ─── What the phone app needs: android/version.json ──────────────────────────
// (Updates.kt: versionCode, versionName, url, size; the APK the url names)
export function checkAndroid(view, manifest) {
  const problems = [];
  const warnings = [];
  if (!view.has(ANDROID_FILE)) return { problems: [`${ANDROID_FILE} غير موجود`], warnings };
  let v;
  try { v = view.json(ANDROID_FILE); } catch { return { problems: [`${ANDROID_FILE} ليس JSON صالحاً`], warnings }; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { problems: [`${ANDROID_FILE} ليس كائناً`], warnings };
  if (!Number.isInteger(v.versionCode) || v.versionCode <= 0) problems.push(`${ANDROID_FILE}: versionCode ليس عدداً صحيحاً موجباً`);
  if (typeof v.versionName !== 'string' || !v.versionName.trim()) problems.push(`${ANDROID_FILE}: versionName فارغ أو ليس نصاً`);
  else if (Number.isInteger(v.versionCode) && v.versionName !== `1.0.${v.versionCode}`) warnings.push(`${ANDROID_FILE}: versionName «${v.versionName}» لا يتبع العرف 1.0.${v.versionCode}`);
  if (v.size !== undefined && (typeof v.size !== 'number' || !Number.isFinite(v.size))) problems.push(`${ANDROID_FILE}: size ليس رقماً`);
  if (typeof v.url !== 'string' || !v.url.startsWith('https://')) {
    problems.push(`${ANDROID_FILE}: url لا يبدأ بـ https://`);
  } else {
    const local = `${manifest.pagesUrl}android/`;
    if (v.url.startsWith(local)) {
      let rel = null;
      try { rel = `android/${decodeURIComponent(v.url.slice(local.length))}`; } catch { /* not an address */ }
      if (!rel || rel.includes('..') || rel === 'android/') problems.push(`${ANDROID_FILE}: url غير صالح`);
      else if (!view.has(rel)) problems.push(`${ANDROID_FILE}: url يشير إلى ملف غير موجود (${rel})`);
      else if (typeof v.size === 'number' && v.size > 0 && view.size(rel) !== v.size) problems.push(`${ANDROID_FILE}: size (${v.size}) لا يطابق حجم ${rel} (${view.size(rel)})`);
    } else {
      let host = '';
      try { host = new URL(v.url).hostname; } catch { /* not an address */ }
      if (!host || !manifest.trustedApkHosts.includes(host)) problems.push(`${ANDROID_FILE}: url خارجي غير موثوق (${host || v.url})`);
    }
  }
  return { problems, warnings };
}

// ─── What the phone app needs: read/ ─────────────────────────────────────────
// (ReadLibrary.kt, fields without defaults: ReadGroup id/title, ReadItem id/title,
// SurahInfo n/name/ayas, ReadSource name/url, ReadText id/title, SurahText n/name;
// the files at read/t/<id>.json and read/q/<n>.json)
export function checkRead(view) {
  const problems = [];
  const say = (m) => { if (problems.length < 20) problems.push(m); };
  const str = (o, k) => typeof o?.[k] === 'string';
  const int = (o, k) => Number.isInteger(o?.[k]);
  const load = (p) => {
    if (!view.has(p)) { say(`${p} غير موجود`); return null; }
    try { return view.json(p); } catch { say(`${p} ليس JSON صالحاً`); return null; }
  };
  const index = load('read/index.json');
  if (!index) return { problems, warnings: [] };
  for (const k of ['groups', 'surahs', 'sources']) if (!Array.isArray(index[k])) say(`read/index.json: «${k}» ليست قائمة`);
  for (const g of Array.isArray(index.groups) ? index.groups : []) {
    if (!str(g, 'id') || !str(g, 'title')) { say('read/index.json: مجموعة بلا id أو title نصي'); continue; }
    for (const it of Array.isArray(g.items) ? g.items : []) {
      if (!str(it, 'id') || !str(it, 'title')) { say(`read/index.json: عنصر في «${g.id}» بلا id أو title نصي`); continue; }
      const t = load(`read/t/${it.id}.json`);
      if (t && (!str(t, 'id') || !str(t, 'title'))) say(`read/t/${it.id}.json: بلا id أو title نصي`);
      if (t?.source && (!str(t.source, 'name') || !str(t.source, 'url'))) say(`read/t/${it.id}.json: مصدر بلا name أو url نصي`);
    }
  }
  for (const s of Array.isArray(index.surahs) ? index.surahs : []) {
    if (!int(s, 'n') || !str(s, 'name') || !int(s, 'ayas')) { say('read/index.json: سورة بلا n أو name أو ayas بالنوع الصحيح'); continue; }
    const q = load(`read/q/${s.n}.json`);
    if (q && (!int(q, 'n') || !str(q, 'name'))) say(`read/q/${s.n}.json: بلا n أو name بالنوع الصحيح`);
  }
  for (const src of Array.isArray(index.sources) ? index.sources : []) {
    if (!str(src, 'name') || !str(src, 'url')) say('read/index.json: مصدر بلا name أو url نصي');
  }
  return { problems, warnings: [] };
}

// ─── The source: clean, so what is built is what is committed ────────────────
// Refused: any change to a tracked file; an untracked or ignored file the build
// takes in (src/, public/, tools/, the code and settings at the top, .env*).
// Other untracked files (a note at the top, say) are only mentioned.
const BUILD_INPUT = (p) => /^(src|public|tools)\//.test(p) || /^\.env/.test(p) || (!p.includes('/') && /\.(m?js|cjs|ts|json|html|css)$/.test(p));
export function checkSource(source) {
  const entries = git(source, ['status', '--porcelain=v1', '-z', '--untracked-files=all']).stdout.split('\0');
  const blocking = [];
  const warnings = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (!e) continue;
    const xy = e.slice(0, 2);
    const p = e.slice(3);
    if (/[RC]/.test(xy)) i++; // a rename names the old path next
    if (xy === '??') {
      if (BUILD_INPUT(p)) blocking.push(`ملف غير متعقَّب يدخل البناء: ${p}`);
      else warnings.push(`ملف غير متعقَّب خارج البناء (لا يمنع النشر): ${p}`);
    } else {
      blocking.push(`تعديل غير محفوظ: ${p}`);
    }
  }
  const ignored = git(source, ['status', '--porcelain=v1', '-z', '--ignored=matching', '--untracked-files=all', '--', 'src', 'public', 'tools']).stdout.split('\0');
  for (const e of ignored) if (e.startsWith('!! ')) blocking.push(`ملف متجاهَل داخل مسارات البناء: ${e.slice(3)}`);
  if (blocking.length) throw new DeployError('source-dirty', 'المصدر غير نظيف: احفظ التعديلات أو أزل الملفات أولاً', blocking);
  return warnings;
}

// ─── The build, in a folder of its own ───────────────────────────────────────
function build(source, outDir) {
  const vite = path.join(source, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(vite)) throw new DeployError('build', 'vite غير مثبت في المصدر (npm ci أولاً)');
  const r = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'], { cwd: source, encoding: 'utf8' });
  if (r.status !== 0) throw new DeployError('build', `فشل البناء:\n${(r.stderr || r.stdout).trim()}`);
}

function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) walk(path.join(dir, d.name), p);
      else if (d.isFile()) out.push(p);
      else throw new DeployError('dist', `في مجلد البناء ما ليس ملفاً ولا مجلداً: ${p}`);
    }
  };
  walk(root, '');
  return out.sort();
}
const sha256File = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

// ─── A permit: one protected path changed on purpose ─────────────────────────
function loadPermit(file, manifest) {
  if (!file) return null;
  let p;
  try { p = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new DeployError('permit-invalid', `ملف الإذن غير مقروء: ${file}`); }
  const bad = (m) => { throw new DeployError('permit-invalid', `ملف الإذن: ${m}`); };
  if (!Array.isArray(p?.paths) || !p.paths.length) bad('«paths» قائمة فارغة أو مفقودة');
  if (typeof p.reason !== 'string' || !p.reason.trim()) bad('«reason» مفقود');
  if (typeof p.approval !== 'string' || !p.approval.trim()) bad('«approval» مفقود');
  for (const e of p.paths) {
    if (typeof e !== 'string' || !e || e.startsWith('/') || e.includes('..')) bad(`مسار غير صالح «${e}»`);
    const probe = e.endsWith('/') ? `${e}x` : e;
    const cat = categoryOf(manifest, probe);
    if (cat === 'foreign') bad(`لا إذن للويب على «${e}»: ليس من ملفاته`);
    if (cat !== 'protected') bad(`«${e}» ليس مساراً محمياً (الإذن للمحمية فقط)`);
  }
  return p;
}

// ─── One try: from the branch as it is now to a commit on top of it ──────────
async function attempt(ctx, n) {
  const { manifest, permit, log } = ctx;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-pages-'));
  try {
    git(work, ['init', '-q']);
    // 1. The branch as it is now
    git(work, ['fetch', '-q', '--depth', '1', '--no-tags', ctx.remoteUrl, `refs/heads/${BRANCH}`]);
    const base = git(work, ['rev-parse', 'FETCH_HEAD']).stdout.trim();
    log(`المحاولة ${n}: ${BRANCH} عند ${base.slice(0, 7)}`);
    if (ctx.hooks.afterFetch) await ctx.hooks.afterFetch({ attempt: n, base });

    const before = new TreeView(work, base);
    const guarded = (p) => categoryOf(manifest, p) !== 'web';
    const unknownOnBranch = [...before.files.keys()].filter((p) => categoryOf(manifest, p) === null);
    if (unknownOnBranch.length) ctx.warnings.add(`على ${BRANCH} مسارات خارج التصنيف تُركت كما هي: ${unknownOnBranch.slice(0, 5).join('، ')}${unknownOnBranch.length > 5 ? '…' : ''}`);

    // 2. The fingerprints of everything that is not the web app's own
    const beforeBlobs = readBlobs(work, [...before.files].filter(([p]) => guarded(p)).map(([, f]) => f.sha));
    const fpBefore = new Map([...before.files].filter(([p]) => guarded(p)).map(([p, f]) => [p, beforeBlobs.get(f.sha).sha256]));

    // 3, 4. What the phone app reads, as it is now
    const a0 = checkAndroid(before, manifest);
    a0.warnings.forEach((w) => ctx.warnings.add(w));
    if (a0.problems.length) throw new DeployError('android-invalid', `${ANDROID_FILE} على ${BRANCH} فيه خلل (يُبلَّغ ولا يُصلح هنا)`, a0.problems);
    const r0 = checkRead(before);
    if (r0.problems.length) throw new DeployError('read-invalid', `read/ على ${BRANCH} فيه خلل (يُبلَّغ ولا يُصلح هنا)`, r0.problems);

    // 5. The build's files, each by its owner
    const permitted = (p) => !!permit?.paths.some((e) => covers(e, p));
    const refused = [];
    const toWrite = [];
    for (const p of ctx.distFiles) {
      const cat = categoryOf(manifest, p);
      if (cat === null) refused.push(`مسار جديد خارج التصنيف: ${p}`);
      else if (cat === 'foreign') refused.push(`مسار لا يملكه الويب: ${p}`);
      else if (cat === 'protected') {
        if (fpBefore.get(p) === ctx.distSha256.get(p)) continue; // the same: left as it is
        if (permitted(p)) toWrite.push(p);
        else refused.push(`مسار محمي تغيّر دون إذن: ${p}`);
      } else toWrite.push(p);
    }
    const inDist = new Set(ctx.distFiles);
    const toRemove = [];
    for (const p of before.files.keys()) {
      if (inDist.has(p)) continue;
      const cat = categoryOf(manifest, p);
      if (cat === 'web') toRemove.push(p);
      else if (cat === 'protected') { if (permitted(p)) toRemove.push(p); else refused.push(`مسار محمي سيُحذف دون إذن: ${p}`); }
    }
    if (refused.length) throw new DeployError('refused', 'رُفض النشر: ملفات البناء تمس ما ليس للويب أن يغيّره', refused);

    // 6. The new tree: the branch, the web app's files over it, its old ones out
    git(work, ['read-tree', base]);
    const shas = toWrite.length ? git(work, ['hash-object', '-w', '--stdin-paths'], { input: `${toWrite.map((p) => path.join(ctx.dist, p)).join('\n')}\n` }).stdout.trim().split('\n') : [];
    const lines = toWrite.map((p, i) => `${before.files.get(p)?.mode === '100755' ? '100755' : '100644'} ${shas[i]}\t${p}`)
      .concat(toRemove.map((p) => `0 ${'0'.repeat(40)}\t${p}`));
    if (lines.length) git(work, ['update-index', '--index-info'], { input: `${lines.join('\n')}\n` });
    const tree = git(work, ['write-tree']).stdout.trim();

    // 7. The same fingerprints in the new tree (but a permitted path)
    const after = new TreeView(work, tree);
    const afterBlobs = readBlobs(work, [...after.files].filter(([p]) => guarded(p)).map(([, f]) => f.sha));
    const fpAfter = new Map([...after.files].filter(([p]) => guarded(p)).map(([p, f]) => [p, afterBlobs.get(f.sha).sha256]));
    const drift = [...new Set([...fpBefore.keys(), ...fpAfter.keys()])].filter((p) => fpBefore.get(p) !== fpAfter.get(p) && !(categoryOf(manifest, p) === 'protected' && permitted(p)));
    if (drift.length) throw new DeployError('fingerprints', 'بصمات الملفات المحمية تغيّرت في الشجرة الجديدة', drift);

    // 8. Nothing of another publisher's in what changes
    const changes = git(work, ['diff-tree', '-r', '-z', '--no-commit-id', '--name-status', base, tree]).stdout.split('\0').filter(Boolean);
    const changed = [];
    for (let i = 0; i < changes.length; i += 2) changed.push({ status: changes[i], path: changes[i + 1] });
    const foreignTouched = changed.filter((c) => categoryOf(manifest, c.path) !== 'web' && !(categoryOf(manifest, c.path) === 'protected' && permitted(c.path)));
    if (foreignTouched.length) throw new DeployError('foreign-touched', 'التغيير يمس مسارات ليست للويب', foreignTouched.map((c) => `${c.status} ${c.path}`));

    // 9. And what the phone app reads, in the new tree
    const a1 = checkAndroid(after, manifest);
    if (a1.problems.length) throw new DeployError('android-invalid', `${ANDROID_FILE} في الشجرة الجديدة فيه خلل`, a1.problems);
    const r1 = checkRead(after);
    if (r1.problems.length) throw new DeployError('read-invalid', 'read/ في الشجرة الجديدة فيه خلل', r1.problems);

    const summary = {
      base, tree, changed,
      added: changed.filter((c) => c.status === 'A').length,
      modified: changed.filter((c) => c.status === 'M').length,
      removed: changed.filter((c) => c.status === 'D').length,
      guardedFiles: fpBefore.size,
      permitted: changed.filter((c) => categoryOf(manifest, c.path) === 'protected').map((c) => c.path),
    };
    if (!changed.length) return { status: 'nothing', attempt: n, ...summary };

    // 10. The commit, naming the release and the source
    const message = [
      `نشر تطبيق الويب ${ctx.version} من ${ctx.sourceCommit.slice(0, 7)}`,
      '',
      `المصدر: ${ctx.sourceCommit}`,
      `ملفات الويب: ${summary.added} مضاف، ${summary.modified} معدّل، ${summary.removed} محذوف`,
      `الملفات المحمية والخارجية: ${summary.guardedFiles} ملفاً، بصماتها كما هي${summary.permitted.length ? ' إلا المأذون به' : ''}`,
      ...(permit ? [`إذن مستقل: ${permit.paths.join('، ')} — ${permit.reason} (${permit.approval})`] : []),
    ].join('\n');
    const commit = git(work, ['commit-tree', tree, '-p', base, '-F', '-'], { input: message, env: ctx.identity }).stdout.trim();
    summary.commit = commit;
    summary.message = message;
    if (!ctx.publish) return { status: 'dry-run', attempt: n, ...summary };

    // 11. A plain push: refused if the branch moved since step 1
    const push = git(work, ['push', '--porcelain', ctx.remoteUrl, `${commit}:refs/heads/${BRANCH}`], { allowFail: true });
    if (push.status !== 0) {
      const said = `${push.stdout}\n${push.stderr}`;
      if (/\[rejected\]|non-fast-forward|fetch first|stale info|failed to update ref|cannot lock ref/i.test(said)) return { status: 'conflict', attempt: n, ...summary };
      throw new DeployError('push', `فشل الدفع: ${push.stderr.trim()}`);
    }

    // 12. The branch after the push: still ours, its protected files as they were
    const head = git(work, ['ls-remote', ctx.remoteUrl, `refs/heads/${BRANCH}`]).stdout.split('\t')[0];
    if (head !== commit) {
      ctx.warnings.add(`تقدّم ${BRANCH} بعد الدفع مباشرة (${head.slice(0, 7)}): تحقّق يدوياً من بقاء الملفات المحمية`);
    } else {
      const check = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-pages-check-'));
      try {
        git(check, ['init', '-q']);
        git(check, ['fetch', '-q', '--depth', '1', '--no-tags', ctx.remoteUrl, `refs/heads/${BRANCH}`]);
        const live = new TreeView(check, 'FETCH_HEAD');
        const liveBlobs = readBlobs(check, [...live.files].filter(([p]) => guarded(p)).map(([, f]) => f.sha));
        const liveDrift = [...new Set([...fpAfter.keys(), ...[...live.files.keys()].filter(guarded)])]
          .filter((p) => fpAfter.get(p) !== (live.files.has(p) ? liveBlobs.get(live.files.get(p).sha).sha256 : undefined));
        if (liveDrift.length) throw new DeployError('verify', 'بعد الدفع: بصمات الملفات المحمية على الفرع لا تطابق المتوقع', liveDrift);
      } finally {
        fs.rmSync(check, { recursive: true, force: true });
      }
    }
    return { status: 'published', attempt: n, ...summary };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// ─── The whole of it ─────────────────────────────────────────────────────────
// options: { source, remote, publish, permit, dist, waits, manifest, hooks, log }
export async function deployPages(options = {}) {
  const log = options.log || ((m) => console.log(m));
  const source = path.resolve(options.source || path.join(HERE, '..'));
  const manifest = options.manifest ? loadManifest(options.manifest) : loadManifest();
  const remote = options.remote || 'origin';
  const publish = !!options.publish;
  const waits = options.waits || DEFAULT_WAITS;
  const warnings = new Set();
  if (!fs.existsSync(source) || git(source, ['rev-parse', '--is-inside-work-tree'], { allowFail: true }).status !== 0) {
    throw new DeployError('source', `المصدر ليس مستودع git: ${source}`);
  }

  // A remote's name, an address, or a folder (a local mirror)
  let remoteUrl = remote;
  const named = git(source, ['remote'], { allowFail: true }).stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  if (named.includes(remote)) remoteUrl = git(source, ['remote', 'get-url', remote]).stdout.trim();
  else if (fs.existsSync(remote)) remoteUrl = pathToFileURL(path.resolve(remote)).href;
  if (options.dist && publish && named.includes(remote)) {
    throw new DeployError('dist-origin', 'النشر إلى المستودع الحقيقي يبني بنفسه من التزام نظيف: --dist للمرآة المحلية فقط');
  }

  checkSource(source).forEach((w) => warnings.add(w));
  const permit = loadPermit(options.permit, manifest);
  const sourceCommit = git(source, ['rev-parse', 'HEAD']).stdout.trim();
  const name = git(source, ['config', 'user.name'], { allowFail: true }).stdout.trim() || 'Web deploy';
  const email = git(source, ['config', 'user.email'], { allowFail: true }).stdout.trim() || 'deploy@localhost';
  const identity = { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email };

  const buildDir = options.dist ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-pages-build-'));
  try {
    const dist = options.dist ? path.resolve(options.dist) : path.join(buildDir, 'dist');
    if (!options.dist) { log(`البناء من ${sourceCommit.slice(0, 7)} في مجلد مؤقت…`); build(source, dist); }
    const distFiles = listFiles(dist);
    const distSha256 = new Map(distFiles.map((p) => [p, sha256File(path.join(dist, p))]));
    let version = '?';
    try { version = JSON.parse(fs.readFileSync(path.join(dist, 'version.json'), 'utf8')).versionName || '?'; } catch { /* none */ }

    const ctx = { manifest, permit, log, remoteUrl, publish, dist, distFiles, distSha256, version, sourceCommit, identity, warnings, hooks: options.hooks || {} };
    for (let i = 0; i <= waits.length; i++) {
      if (i > 0) {
        log(`تقدّم ${BRANCH} أثناء التجهيز (ناشر آخر): انتظار ${waits[i - 1]} ث ثم إعادة الإجراء كاملاً من فرع اليوم`);
        await sleep(waits[i - 1] * 1000);
      }
      const r = await attempt(ctx, i + 1);
      if (r.status !== 'conflict') return { ...r, version, sourceCommit, warnings: [...warnings] };
    }
    throw new DeployError('conflict', 'تعذّر النشر بسبب تعارض متكرر، ولم يُنشر شيء');
  } finally {
    if (buildDir) fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

// ─── From the command line ───────────────────────────────────────────────────
function parseArgs(argv) {
  const o = { publish: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { if (i + 1 >= argv.length) throw new DeployError('usage', `${a} يحتاج قيمة`); return argv[++i]; };
    if (a === '--publish') o.publish = true;
    else if (a === '--remote') o.remote = value();
    else if (a === '--permit') o.permit = value();
    else if (a === '--dist') o.dist = value();
    else if (a === '--source') o.source = value();
    else if (a === '--waits') o.waits = value().split(',').map(Number);
    else throw new DeployError('usage', `خيار غير معروف: ${a}`);
  }
  if (o.waits && o.waits.some((n) => !Number.isFinite(n) || n < 0)) throw new DeployError('usage', '--waits: أرقام بالثواني مفصولة بفواصل');
  return o;
}

async function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const r = await deployPages(opts);
    r.warnings.forEach((w) => console.log(`تنبيه: ${w}`));
    const counts = `${r.added} مضاف، ${r.modified} معدّل، ${r.removed} محذوف`;
    if (r.status === 'nothing') console.log(`لا شيء للنشر: ${BRANCH} عند ${r.base.slice(0, 7)} فيه هذا البناء نفسه`);
    else if (r.status === 'dry-run') {
      console.log(`تجربة دون دفع (لم يُدفع شيء): ${r.version} من ${r.sourceCommit.slice(0, 7)} فوق ${r.base.slice(0, 7)}`);
      console.log(`ملفات الويب: ${counts}. الملفات المحمية والخارجية: ${r.guardedFiles} ملفاً، بصماتها كما هي`);
      r.changed.forEach((c) => console.log(`  ${c.status} ${c.path}`));
      console.log('للنشر فعلاً: npm run deploy -- --publish');
    } else {
      console.log(`نُشر ${r.version} من ${r.sourceCommit.slice(0, 7)}: ${BRANCH} عند ${r.commit.slice(0, 7)} (المحاولة ${r.attempt})`);
      console.log(`ملفات الويب: ${counts}. الملفات المحمية والخارجية: ${r.guardedFiles} ملفاً، تحقّقت بصماتها بعد الدفع`);
    }
  } catch (e) {
    if (!(e instanceof DeployError)) throw e;
    console.error(`لم يُنشر شيء: ${e.message}`);
    e.details.slice(0, 30).forEach((d) => console.error(`  - ${d}`));
    process.exitCode = e.code === 'usage' ? 2 : 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main();
