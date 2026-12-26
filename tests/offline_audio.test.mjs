// A downloaded track plays from its download, kept under the address it had
// when downloaded, after the library gives it a new one (X.mp3 → X.m4a); it is
// deleted under both. npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WORKER, downloadedUrl, offlineUrl, playableUrl, downloadUrls } from '../src/offline_audio.js';

const OLD = 'https://soutalahzan.com/%D8%A8%D8%A7%D8%B3%D9%85/a.mp3';
const NEW = 'https://soutalahzan.com/%D8%A8%D8%A7%D8%B3%D9%85/a.m4a';
const track = { id: '7', audioUrl: NEW };
const meta = { 7: { id: '7', audioUrl: OLD } };
// The worker in charge of the page: this release's, and the one of the release before
const worker = { scriptURL: `https://zafirai121.github.io/sawt-alahzan-app/${WORKER}` };
const before = { scriptURL: 'https://zafirai121.github.io/sawt-alahzan-app/sw.js' };
const cached = (...urls) => async (u) => urls.includes(u);

test('a download plays from the address it was saved under, marked for the service worker', async () => {
  assert.equal(downloadedUrl('7', new Set(['7']), meta), OLD);
  assert.equal(await playableUrl(track, new Set(['7']), meta, cached(OLD), worker), `${OLD}?offline=1`);
});

test('the mark: added to the address, after a query it may have', () => {
  assert.equal(offlineUrl(OLD, worker), `${OLD}?offline=1`);
  assert.equal(offlineUrl(`${OLD}?v=2`, worker), `${OLD}?v=2&offline=1`);
});

test('no mark for a worker that does not know it (the release before\'s, until a track it streams ends), nor for none', async () => {
  for (const other of [before, null, undefined]) {
    assert.equal(offlineUrl(OLD, other), OLD);
    assert.equal(await playableUrl(track, new Set(['7']), meta, cached(OLD), other), OLD);
  }
});

test('not downloaded, or its file gone from the cache: the library address', async () => {
  assert.equal(downloadedUrl('7', new Set(), meta), null);
  assert.equal(await playableUrl(track, new Set(), meta, cached(OLD)), NEW);
  assert.equal(await playableUrl(track, new Set(['7']), meta, cached()), NEW, 'evicted: played online');
  assert.equal(await playableUrl(track, new Set(['7']), meta, async () => { throw new Error('no caches'); }), NEW);
  assert.equal(await playableUrl(track, new Set(['7']), {}, cached(OLD)), NEW, 'no details kept');
});

test('the same address: marked only while its file is in the cache', async () => {
  const same = { 7: { audioUrl: NEW } };
  assert.equal(await playableUrl(track, new Set(['7']), same, cached(NEW), worker), `${NEW}?offline=1`);
  assert.equal(await playableUrl(track, new Set(['7']), same, cached(), worker), NEW, 'evicted: played online, unmarked');
});

test('the player and the previews both ask where a track plays from', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /\.src = \w+\.audioUrl/);
  assert.match(main, /serviceWorker\.register\(`\$\{import\.meta\.env\.BASE_URL\}\$\{WORKER\}`\)/, 'the worker registered is the one that knows the mark');
});

test('deleted under both addresses, each once', () => {
  assert.deepEqual(downloadUrls(track, meta), [OLD, NEW]);
  assert.deepEqual(downloadUrls(track, { 7: { audioUrl: NEW } }), [NEW]);
  assert.deepEqual(downloadUrls(track, {}), [NEW]);
  assert.deepEqual(downloadUrls({ id: '8', audioUrl: '' }, {}), []);
});
