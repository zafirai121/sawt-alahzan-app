// The deploy cannot go back to deleting what is not the web app's (H2): no tool
// that copies dist over gh-pages, no forced push, every protected path listed,
// every file the build makes owned by the web app. npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// What is on gh-pages and not the web app's: these stay listed, whatever else changes
const MUST_BE_FOREIGN = ['android/', 'promo/', 'preview/', 'robots.txt', 'sitemap.xml', '.gitignore'];
const MUST_BE_PROTECTED = ['read/', 'favicon-48.png', 'app-icon-192.png'];
// What the build makes besides public/
const BUILT = ['index.html', 'assets/', 'version.json'];
// Ways to overwrite or delete a branch's history or files
const FORBIDDEN = [
  [/--force/, 'دفع قسري'],
  [/force-with-lease/, 'دفع قسري'],
  [/['"`]-f['"`]/, 'دفع قسري (-f)'],
  [/\bpush\b[^\n]*\s-f\b/, 'دفع قسري (-f)'],
  [/['"`]\+(refs|HEAD|\$\{)/, 'refspec بعلامة +'],
  [/gh-pages\s+-d/, 'gh-pages -d'],
  [/--mirror/, 'دفع مرآة'],
  [/--delete\b/, 'حذف فرع بعيد'],
  [/['"`]:refs\/heads\//, 'حذف فرع بعيد'],
];

export function guardProblems(root) {
  const problems = [];
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const scripts = pkg.scripts || {};
  if (scripts.deploy !== 'node tools/deploy-pages.mjs') problems.push(`package.json: deploy هو «${scripts.deploy}»`);
  for (const k of ['predeploy', 'postdeploy']) if (scripts[k]) problems.push(`package.json: ${k} موجود`);
  for (const [k, v] of Object.entries(scripts)) {
    if (/gh-pages/.test(v)) problems.push(`package.json: الأمر ${k} يستعمل gh-pages`);
    for (const [re, what] of FORBIDDEN) if (re.test(v)) problems.push(`package.json: الأمر ${k}: ${what}`);
  }
  for (const k of ['dependencies', 'devDependencies', 'optionalDependencies']) if (pkg[k]?.['gh-pages']) problems.push(`package.json: gh-pages في ${k}`);
  const lockFile = path.join(root, 'package-lock.json');
  if (fs.existsSync(lockFile)) {
    const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
    if (lock.packages?.['node_modules/gh-pages'] || lock.packages?.['']?.devDependencies?.['gh-pages']) problems.push('package-lock.json: gh-pages ما زال فيه');
  }

  const scriptFile = path.join(root, 'tools', 'deploy-pages.mjs');
  if (!fs.existsSync(scriptFile)) problems.push('tools/deploy-pages.mjs غير موجود');
  else {
    const src = fs.readFileSync(scriptFile, 'utf8');
    for (const [re, what] of FORBIDDEN) if (re.test(src)) problems.push(`tools/deploy-pages.mjs: ${what}`);
    if (!/`\$\{commit\}:refs\/heads\/\$\{BRANCH\}`/.test(src)) problems.push('tools/deploy-pages.mjs: الدفع ليس commit:refs/heads/gh-pages العادي');
  }

  const manifestFile = path.join(root, 'tools', 'pages-manifest.json');
  if (!fs.existsSync(manifestFile)) return [...problems, 'tools/pages-manifest.json غير موجود'];
  const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  const lists = { web: m.web || [], protected: m.protected || [], foreign: m.foreign || [] };
  for (const p of MUST_BE_FOREIGN) if (!lists.foreign.includes(p)) problems.push(`pages-manifest.json: ${p} ليس في foreign`);
  for (const p of MUST_BE_PROTECTED) if (!lists.protected.includes(p)) problems.push(`pages-manifest.json: ${p} ليس في protected`);
  const all = [...lists.web, ...lists.protected, ...lists.foreign];
  for (const p of new Set(all)) if (all.filter((x) => x === p).length > 1) problems.push(`pages-manifest.json: ${p} في أكثر من فئة`);
  for (const p of [...lists.web, ...lists.protected]) if (p.startsWith('android')) problems.push(`pages-manifest.json: ${p} خارج foreign`);
  if (m.trustedApkHosts?.length) problems.push(`pages-manifest.json: نطاقات موثوقة للـAPK (${m.trustedApkHosts.join('، ')}) تحتاج قراراً مستقلاً`);
  // Each thing the build makes is the web app's (or protected): a new file in
  // public/ needs the manifest updated on purpose, or the deploy refuses it
  const covered = (p) => [...lists.web, ...lists.protected].some((e) => (e.endsWith('/') ? `${p}/` === e || p.startsWith(e) : p === e));
  const publicDir = path.join(root, 'public');
  const tops = fs.existsSync(publicDir) ? fs.readdirSync(publicDir, { withFileTypes: true }).map((d) => (d.isDirectory() ? `${d.name}/` : d.name)) : [];
  for (const t of [...tops, ...BUILT]) {
    const probe = t.endsWith('/') ? `${t}x` : t;
    if (!covered(probe)) problems.push(`ما يبنيه الويب «${t}» ليس في web ولا protected`);
  }
  return problems;
}

test('the repository as it is: no problem', () => {
  assert.deepEqual(guardProblems(ROOT), []);
});

// A copy of what the guard reads, changed one way at a time: each one is caught
function copy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-guard-'));
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  fs.mkdirSync(path.join(dir, 'tools'));
  for (const f of ['deploy-pages.mjs', 'pages-manifest.json']) fs.copyFileSync(path.join(ROOT, 'tools', f), path.join(dir, 'tools', f));
  fs.mkdirSync(path.join(dir, 'public'));
  for (const d of fs.readdirSync(path.join(ROOT, 'public'), { withFileTypes: true })) {
    if (d.isDirectory()) fs.mkdirSync(path.join(dir, 'public', d.name));
    else fs.writeFileSync(path.join(dir, 'public', d.name), '');
  }
  return dir;
}
const edit = (file, fn) => fs.writeFileSync(file, fn(fs.readFileSync(file, 'utf8')));

test('an untouched copy passes', () => {
  const dir = copy();
  try { assert.deepEqual(guardProblems(dir), []); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('each way back to the danger is caught', () => {
  const cases = [
    ['the old deploy command', (d) => edit(path.join(d, 'package.json'), (s) => s.replace('"node tools/deploy-pages.mjs"', '"gh-pages -d dist"')), /deploy|gh-pages/],
    ['a predeploy build', (d) => edit(path.join(d, 'package.json'), (s) => s.replace('"deploy":', '"predeploy": "npm run build",\n    "deploy":')), /predeploy/],
    ['gh-pages back as a dependency', (d) => edit(path.join(d, 'package.json'), (s) => s.replace('"devDependencies": {', '"devDependencies": {\n    "gh-pages": "^6.3.0",')), /gh-pages في/],
    ['a forced push in the script', (d) => edit(path.join(d, 'tools', 'deploy-pages.mjs'), (s) => s.replace("['push', '--porcelain',", "['push', '--porcelain', '-f',")), /دفع قسري/],
    ['a + refspec in the script', (d) => edit(path.join(d, 'tools', 'deploy-pages.mjs'), (s) => s.replace('`${commit}:refs/heads/${BRANCH}`', '`+${commit}:refs/heads/${BRANCH}`')), /refspec|العادي/],
    ['android/ out of the foreign list', (d) => edit(path.join(d, 'tools', 'pages-manifest.json'), (s) => s.replace('"android/",', '')), /android\/ ليس في foreign/],
    ['read/ made the web app\'s own', (d) => edit(path.join(d, 'tools', 'pages-manifest.json'), (s) => s.replace('"read/",', '').replace('"index.html",', '"index.html", "read/",')), /read\/ ليس في protected/],
    ['a trusted host added quietly', (d) => edit(path.join(d, 'tools', 'pages-manifest.json'), (s) => s.replace('"trustedApkHosts": []', '"trustedApkHosts": ["example.com"]')), /نطاقات موثوقة/],
    ['a new file in public/ nobody listed', (d) => fs.writeFileSync(path.join(d, 'public', 'CNAME'), 'x'), /CNAME/],
  ];
  for (const [name, change, expect] of cases) {
    const dir = copy();
    try {
      change(dir);
      const problems = guardProblems(dir);
      assert.ok(problems.some((p) => expect.test(p)), `${name}: ${JSON.stringify(problems)}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
