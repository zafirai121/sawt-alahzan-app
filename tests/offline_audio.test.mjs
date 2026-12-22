// A downloaded track plays from its download, kept under the address it had
// when downloaded, after the library gives it a new one (X.mp3 → X.m4a); it is
// deleted under both. npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downloadedUrl, playableUrl, downloadUrls } from '../src/offline_audio.js';

const OLD = 'https://soutalahzan.com/%D8%A8%D8%A7%D8%B3%D9%85/a.mp3';
const NEW = 'https://soutalahzan.com/%D8%A8%D8%A7%D8%B3%D9%85/a.m4a';
const track = { id: '7', audioUrl: NEW };
const meta = { 7: { id: '7', audioUrl: OLD } };
const cached = (...urls) => async (u) => urls.includes(u);

test('a download plays from the address it was saved under', async () => {
  assert.equal(downloadedUrl('7', new Set(['7']), meta), OLD);
  assert.equal(await playableUrl(track, new Set(['7']), meta, cached(OLD)), OLD);
});

test('not downloaded, or its file gone from the cache: the library address', async () => {
  assert.equal(downloadedUrl('7', new Set(), meta), null);
  assert.equal(await playableUrl(track, new Set(), meta, cached(OLD)), NEW);
  assert.equal(await playableUrl(track, new Set(['7']), meta, cached()), NEW, 'evicted: played online');
  assert.equal(await playableUrl(track, new Set(['7']), meta, async () => { throw new Error('no caches'); }), NEW);
  assert.equal(await playableUrl(track, new Set(['7']), {}, cached(OLD)), NEW, 'no details kept');
});

test('the same address: no cache look-up needed', async () => {
  let asked = false;
  const same = { 7: { audioUrl: NEW } };
  assert.equal(await playableUrl(track, new Set(['7']), same, async () => { asked = true; return true; }), NEW);
  assert.equal(asked, false);
});

test('deleted under both addresses, each once', () => {
  assert.deepEqual(downloadUrls(track, meta), [OLD, NEW]);
  assert.deepEqual(downloadUrls(track, { 7: { audioUrl: NEW } }), [NEW]);
  assert.deepEqual(downloadUrls(track, {}), [NEW]);
  assert.deepEqual(downloadUrls({ id: '8', audioUrl: '' }, {}), []);
});
