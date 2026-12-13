// The safe deploy (tools/deploy-pages.mjs) against a stand-in for gh-pages: a
// bare repository in a temporary folder, nothing sent anywhere. Each case is one
// of the acceptance cases of the deploy's specification (H2/C1). npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deployPages, DeployError, loadManifest, categoryOf } from '../tools/deploy-pages.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'deploy-pages.mjs');
const MANIFEST = loadManifest();
const PAGES = MANIFEST.pagesUrl;
const ID = { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@test.local', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@test.local' };

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...ID } });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}
function write(dir, files) {
  for (const [p, c] of Object.entries(files)) {
    const f = path.join(dir, p);
    if (c === null) { fs.rmSync(f, { force: true }); continue; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, c);
  }
}

const APK = Buffer.alloc(10, 7);
const androidJson = (code, extra = {}) => JSON.stringify({ versionCode: code, versionName: `1.0.${code}`, url: `${PAGES}android/sawt-alahzan-1.0.${code}.apk`, notes: 'x', size: 10, ...extra });
const READ = {
  'read/index.json': JSON.stringify({ v: 1, groups: [{ id: 'g', title: 'مجموعة', items: [{ id: 'x', title: 'نص' }] }], surahs: [{ n: 1, name: 'الفاتحة', ayas: 7, place: 'مكية' }], sources: [{ name: 'مصدر', url: 'https://example.org/' }] }),
  'read/t/x.json': JSON.stringify({ id: 'x', title: 'نص', parts: [{ head: '', text: ['سطر'] }] }),
  'read/q/1.json': JSON.stringify({ n: 1, name: 'الفاتحة', ayas: ['آية'] }),
  'read/README.txt': 'read',
};
// gh-pages as it is today, in small: the web app's, the protected, everyone else's
const BRANCH = {
  'index.html': '<old>', 'assets/index-OLD.js': 'old', 'sw.js': 'sw', 'version.json': '{"versionName":"1.0.131"}', 'manifest.json': '{}',
  'app-icon-512.png': 'i512', 'cards/a.png': 'card', 'stats/index.html': 'stats',
  'favicon-48.png': 'fav', 'app-icon-192.png': 'i192', ...READ,
  'android/version.json': androidJson(132), 'android/sawt-alahzan-1.0.132.apk': APK, 'android/index.html': 'download',
  'promo/v.mp4': 'video', 'preview/index.html': 'preview', 'robots.txt': 'robots', 'sitemap.xml': 'sitemap', '.gitignore': 'logs',
};
// A new build: its own files changed, the protected ones the same
const DIST = {
  'index.html': '<new>', 'assets/index-NEW.js': 'new', 'sw.js': 'sw', 'version.json': '{"versionName":"1.0.133"}', 'manifest.json': '{}',
  'app-icon-512.png': 'i512', 'cards/a.png': 'card', 'stats/index.html': 'stats',
  'favicon-48.png': 'fav', 'app-icon-192.png': 'i192', ...READ,
};

// A stand-in gh-pages (mirror.git), a clean source repository and a build folder
function setup({ branch = {}, dist = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-pages-test-'));
  const mirror = path.join(root, 'mirror.git');
  git(root, 'init', '-q', '--bare', mirror);
  const seed = path.join(root, 'seed');
  fs.mkdirSync(seed);
  git(seed, 'init', '-q');
  write(seed, { ...BRANCH, ...branch });
  git(seed, 'add', '-A');
  git(seed, 'commit', '-q', '-m', 'gh-pages today');
  git(seed, 'push', '-q', mirror, 'HEAD:refs/heads/gh-pages');
  const source = path.join(root, 'source');
  fs.mkdirSync(source);
  git(source, 'init', '-q');
  write(source, { 'package.json': '{}', 'index.html': 'page', 'src/main.js': 'code', 'public/sw.js': 'sw', 'tools/x.mjs': 'tool', '.gitignore': 'node_modules\n*.local\n' });
  git(source, 'add', '-A');
  git(source, 'commit', '-q', '-m', 'source');
  const distDir = path.join(root, 'dist');
  write(distDir, { ...DIST, ...dist });
  let n = 0;
  return {
    root, mirror, source, dist: distDir,
    head: () => git(mirror, 'rev-parse', 'refs/heads/gh-pages'),
    subjects: () => git(mirror, 'log', '--format=%s', 'refs/heads/gh-pages').split('\n'),
    // path → content on the branch now
    files() {
      const out = new Map();
      for (const p of git(mirror, 'ls-tree', '-r', '--name-only', 'refs/heads/gh-pages').split('\n').filter(Boolean)) {
        out.set(p, spawnSync('git', ['cat-file', 'blob', `refs/heads/gh-pages:${p}`], { cwd: mirror }).stdout.toString('base64'));
      }
      return out;
    },
    // Another publisher's commit (the phone app's), straight onto the branch
    publish(files, message) {
      const dir = path.join(root, `other-${++n}`);
      git(root, 'clone', '-q', '-b', 'gh-pages', pathToFileURL(mirror).href, dir);
      write(dir, files);
      git(dir, 'add', '-A');
      git(dir, 'commit', '-q', '-m', message);
      git(dir, 'push', '-q', 'origin', 'gh-pages');
    },
    done: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}
const run = (env, opts = {}) => deployPages({ source: env.source, remote: env.mirror, dist: env.dist, publish: true, waits: [0, 0, 0], log: () => {}, ...opts });
// Refused with that code (and that detail), and nothing pushed. The branch may
// move by others' pushes meanwhile (case 10): then none of its commits is ours
async function refused(env, promise, code, detail, { othersPush = false } = {}) {
  const head = env.head();
  await assert.rejects(promise, (e) => {
    assert.ok(e instanceof DeployError, String(e));
    assert.equal(e.code, code, `${e.code}: ${e.message} ${JSON.stringify(e.details)}`);
    if (detail) assert.ok([e.message, ...e.details].some((d) => detail.test(d)), JSON.stringify(e.details));
    return true;
  });
  if (othersPush) assert.ok(!env.subjects().some((s) => s.startsWith('نشر تطبيق الويب')), 'no commit of ours on the branch');
  else assert.equal(env.head(), head, 'nothing pushed');
}
const notWeb = (p) => categoryOf(MANIFEST, p) !== 'web';

test('1 a normal publish: the web app\'s files change, its old ones go, nothing else changes', async () => {
  const env = setup();
  try {
    const before = env.files();
    const dry = await run(env, { publish: false });
    assert.equal(dry.status, 'dry-run');
    assert.equal(env.files().size, before.size, 'a dry run pushes nothing');
    assert.equal(env.head(), git(env.mirror, 'rev-parse', 'refs/heads/gh-pages'));
    const r = await run(env);
    assert.equal(r.status, 'published');
    const after = env.files();
    assert.equal(Buffer.from(after.get('index.html'), 'base64').toString(), '<new>');
    assert.ok(after.has('assets/index-NEW.js') && !after.has('assets/index-OLD.js'), 'the old assets removed');
    for (const [p, c] of before) if (notWeb(p)) assert.equal(after.get(p), c, `${p} the same`);
    assert.deepEqual([...after.keys()].filter(notWeb).sort(), [...before.keys()].filter(notWeb).sort());
    const short = git(env.source, 'rev-parse', '--short=7', 'HEAD');
    assert.equal(env.subjects()[0], `نشر تطبيق الويب 1.0.133 من ${short}`);
    assert.equal((await run(env)).status, 'nothing', 'the same build again: nothing to publish');
  } finally { env.done(); }
});

test('2 a changed file in read/: refused, unless a permit names it, and then only if the phone app can still read it', async () => {
  const env = setup({ dist: { 'read/t/x.json': JSON.stringify({ id: 'x', title: 'نص مصحح', parts: [] }) } });
  try {
    await refused(env, run(env), 'refused', /read\/t\/x\.json/);
    const permit = path.join(env.root, 'permit.json');
    fs.writeFileSync(permit, JSON.stringify({ paths: ['read/android-x.json'], reason: 'x', approval: 'y' }));
    await refused(env, run(env, { permit }), 'refused', /read\/t\/x\.json/); // a permit for another path
    fs.writeFileSync(permit, JSON.stringify({ paths: ['android/'], reason: 'x', approval: 'y' }));
    await refused(env, run(env, { permit }), 'permit-invalid', /android/);
    fs.writeFileSync(permit, JSON.stringify({ paths: ['read/t/x.json'], reason: 'تصحيح نص', approval: 'موافقة صاحب المشروع' }));
    const r = await run(env, { permit });
    assert.equal(r.status, 'published');
    assert.deepEqual(r.permitted, ['read/t/x.json']);
    assert.match(git(env.mirror, 'log', '-1', '--format=%B', 'refs/heads/gh-pages'), /إذن مستقل: read\/t\/x\.json — تصحيح نص/);
  } finally { env.done(); }
  const broken = setup({ dist: { 'read/t/x.json': JSON.stringify({ id: 'x', parts: [] }) } });
  try {
    const permit = path.join(broken.root, 'permit.json');
    fs.writeFileSync(permit, JSON.stringify({ paths: ['read/t/x.json'], reason: 'x', approval: 'y' }));
    await refused(broken, run(broken, { permit }), 'read-invalid', /read\/t\/x\.json/);
  } finally { broken.done(); }
});

test('3 android/version.json gone from the branch: refused', async () => {
  const env = setup({ branch: { 'android/version.json': null } });
  try { await refused(env, run(env), 'android-invalid', /غير موجود/); } finally { env.done(); }
});

test('4 android/version.json broken: not JSON, a field missing, a field of the wrong type', async () => {
  const cases = [
    ['{"versionCode": 132,', /ليس JSON/],
    [JSON.stringify({ versionName: '1.0.132', url: `${PAGES}android/sawt-alahzan-1.0.132.apk`, size: 10 }), /versionCode/],
    [androidJson(132, { versionCode: '132' }), /versionCode/],
    [androidJson(132, { versionName: '' }), /versionName/],
    [androidJson(132, { url: 'http://zafirai121.github.io/x.apk' }), /https/],
  ];
  for (const [content, detail] of cases) {
    const env = setup({ branch: { 'android/version.json': content } });
    try { await refused(env, run(env), 'android-invalid', detail); } finally { env.done(); }
  }
});

test('5 its url names an APK that is not on the branch: refused', async () => {
  const env = setup({ branch: { 'android/version.json': androidJson(132, { url: `${PAGES}android/sawt-alahzan-1.0.999.apk` }) } });
  try { await refused(env, run(env), 'android-invalid', /غير موجود/); } finally { env.done(); }
});

test('6 its size is not the APK\'s: refused', async () => {
  const env = setup({ branch: { 'android/version.json': androidJson(132, { size: 11 }) } });
  try { await refused(env, run(env), 'android-invalid', /size/); } finally { env.done(); }
});

test('7 its url on a host nobody trusted: refused', async () => {
  const env = setup({ branch: { 'android/version.json': androidJson(132, { url: 'https://files.example.com/sawt.apk' }) } });
  try { await refused(env, run(env), 'android-invalid', /files\.example\.com/); } finally { env.done(); }
});

test('8 a path in the build nobody listed, or one that is not the web app\'s: refused', async () => {
  for (const [extra, detail] of [[{ CNAME: 'x' }, /CNAME/], [{ 'android/sawt-alahzan-1.0.132.apk': 'old' }, /android/], [{ 'promo/new.mp4': 'v' }, /promo/]]) {
    const env = setup({ dist: extra });
    try { await refused(env, run(env), 'refused', detail); } finally { env.done(); }
  }
});

test('9 the phone app publishes between our fetch and our push: we start again, its update kept', async () => {
  const env = setup();
  try {
    const seen = [];
    const r = await run(env, {
      hooks: {
        afterFetch: ({ attempt }) => {
          seen.push(attempt);
          if (attempt === 1) env.publish({ 'android/version.json': androidJson(133), 'android/sawt-alahzan-1.0.133.apk': APK }, 'Android 1.0.133');
        },
      },
    });
    assert.equal(r.status, 'published');
    assert.equal(r.attempt, 2);
    assert.deepEqual(seen, [1, 2]);
    const after = env.files();
    assert.equal(JSON.parse(Buffer.from(after.get('android/version.json'), 'base64')).versionCode, 133, 'the phone app\'s update kept');
    assert.ok(after.has('android/sawt-alahzan-1.0.133.apk') && after.has('android/sawt-alahzan-1.0.132.apk'));
    assert.ok(after.has('assets/index-NEW.js') && !after.has('assets/index-OLD.js'));
    assert.deepEqual(env.subjects().slice(0, 2), [r.message.split('\n')[0], 'Android 1.0.133']);
  } finally { env.done(); }
});

test('10 the branch moves every time: stops after three more tries, nothing of ours pushed', async () => {
  const env = setup();
  try {
    let code = 132;
    const seen = [];
    await refused(env, run(env, {
      hooks: {
        afterFetch: ({ attempt }) => {
          seen.push(attempt);
          code++;
          env.publish({ 'android/version.json': androidJson(code), [`android/sawt-alahzan-1.0.${code}.apk`]: APK }, `Android 1.0.${code}`);
        },
      },
    }), 'conflict', /تعارض متكرر/, { othersPush: true });
    assert.deepEqual(seen, [1, 2, 3, 4]);
    assert.equal(env.subjects()[0], 'Android 1.0.136', 'the branch is the phone app\'s last update');
  } finally { env.done(); }
});

test('11 the script itself: no forced push, no + refspec, no gh-pages -d', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.doesNotMatch(src, /--force|force-with-lease|['"`]-f['"`]|['"`]\+(refs|HEAD|\$\{)|gh-pages\s+-d|--mirror|--delete\b/);
  assert.match(src, /\['push', '--porcelain', ctx\.remoteUrl, `\$\{commit\}:refs\/heads\/\$\{BRANCH\}`\]/);
});

test('the source must be clean: a change, or an untracked or ignored file the build takes in, stops it', async () => {
  const cases = [
    [{ 'src/main.js': 'changed' }, /تعديل غير محفوظ: src\/main\.js/],
    [{ 'src/new.js': 'x' }, /src\/new\.js/],
    [{ 'public/new.png': 'x' }, /public\/new\.png/],
    [{ 'tools/new.mjs': 'x' }, /tools\/new\.mjs/],
    [{ 'extra.js': 'x' }, /extra\.js/],
    [{ '.env.production': 'X=1' }, /\.env\.production/],
    [{ 'public/secret.local': 'x' }, /متجاهَل.*public\/secret\.local/],
  ];
  for (const [files, detail] of cases) {
    const env = setup();
    try {
      write(env.source, files);
      await refused(env, run(env), 'source-dirty', detail);
    } finally { env.done(); }
  }
});

test('an untracked note at the top (the master plan) is only mentioned', async () => {
  const env = setup();
  try {
    write(env.source, { 'WEB_APP_MASTER_PLAN.md': '# plan' });
    const r = await run(env);
    assert.equal(r.status, 'published');
    assert.ok(r.warnings.some((w) => w.includes('WEB_APP_MASTER_PLAN.md')), JSON.stringify(r.warnings));
  } finally { env.done(); }
});

test('a ready build folder (--dist) is for a local mirror: never to publish to a named remote', async () => {
  const env = setup();
  try {
    git(env.source, 'remote', 'add', 'origin', env.mirror);
    await refused(env, run(env, { remote: 'origin' }), 'dist-origin');
    assert.equal((await run(env, { remote: 'origin', publish: false })).status, 'dry-run');
  } finally { env.done(); }
});

test('a path on the branch nobody listed is left as it is, and mentioned', async () => {
  const env = setup({ branch: { CNAME: 'example.org' } });
  try {
    const r = await run(env);
    assert.equal(r.status, 'published');
    assert.equal(Buffer.from(env.files().get('CNAME'), 'base64').toString(), 'example.org');
    assert.ok(r.warnings.some((w) => w.includes('CNAME')));
  } finally { env.done(); }
});

test('a protected file the build no longer makes: refused (it would be deleted)', async () => {
  const env = setup({ dist: { 'read/README.txt': null } });
  try { await refused(env, run(env), 'refused', /read\/README\.txt/); } finally { env.done(); }
});
