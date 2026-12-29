// The library from its files on soutalahzan.com instead of the database's
// pages (src/library_snapshot.js), and the database when they can't be had
// (src/main.js libraryFromFiles). npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { POINTER_URL, BUCKET_MS, TRUST_MS, LAST_RESORT_MS, pointerUrl, readPointer, loadSnapshot, withAdded, mostListened } from '../src/library_snapshot.js';
import { merged } from '../src/refresh.js';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const row = (id, listen_count = id % 7) => ({ id, title: `قصيدة ${id}`, reciter_name: 'باسم الكربلائي', file_url: `https://soutalahzan.com/a/${id}.mp3`, listen_count });
const RECITERS = [{ id: 2, name: 'باسم الكربلائي', image_url: null }];

/** The files and their pointer, as the website writes them */
function published(rows = Array.from({ length: 30 }, (_, i) => row(500 - i)), reciters = RECITERS, extra = {}) {
  const files = {};
  const pointer = { version: 1, generated_at: new Date(NOW - HOUR).toISOString(), checked_at: new Date(NOW - HOUR).toISOString(), content_hash: 'a'.repeat(64) };
  for (const [kind, list] of [['tracks', rows], ['reciters', reciters]]) {
    const body = Buffer.from(JSON.stringify(list));
    const digest = sha(body);
    const url = `https://soutalahzan.com/library/v1/${kind}-${digest.slice(0, 16)}.json`;
    files[url] = body;
    pointer[kind] = { url, sha256: digest, count: list.length, bytes: body.length, ...(kind === 'tracks' && { max_id: list[0].id }) };
  }
  return { files, pointer: { ...pointer, ...extra } };
}

/** soutalahzan.com answering from [files]; what was asked, and how */
function cdn({ files, pointer }, { pointerStatus = 200, fail = [] } = {}) {
  const asked = [];
  const fetcher = async (url, init = {}) => {
    asked.push({ url, init });
    if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    if (url.startsWith(`${POINTER_URL}?t=`)) return new Response(JSON.stringify(pointer), { status: pointerStatus });
    if (fail.some((f) => url.includes(f))) return new Response('', { status: 503 });
    if (files[url]) return new Response(files[url]);
    return new Response('', { status: 404 });
  };
  return { asked, fetcher };
}

test('thePointerIsAskedAfreshEveryFiveMinutes', () => {
  assert.equal(pointerUrl(NOW), pointerUrl(NOW + BUCKET_MS - 1 - (NOW % BUCKET_MS)));
  assert.notEqual(pointerUrl(NOW), pointerUrl(NOW + BUCKET_MS));
  assert.match(pointerUrl(NOW), /^https:\/\/soutalahzan\.com\/library\/v1\/latest\.json\?t=\d+$/);
});

test('onlyAPointerToFilesOnSoutalahzanUnderTheirShaCheckedWithinADayIsTrusted', () => {
  const { pointer } = published();
  assert.deepEqual(readPointer(pointer, NOW).maxId, 500);
  assert.equal(readPointer({ ...pointer, version: 2 }, NOW), null);
  assert.equal(readPointer(pointer, Date.parse(pointer.checked_at) + TRUST_MS + 1), null);
  assert.equal(readPointer({ ...pointer, tracks: { ...pointer.tracks, url: pointer.tracks.url.replace('soutalahzan.com', 'evil.example') } }, NOW), null);
  assert.equal(readPointer({ ...pointer, tracks: { ...pointer.tracks, sha256: 'b'.repeat(64) } }, NOW), null);
  assert.equal(readPointer({ ...pointer, tracks: { ...pointer.tracks, max_id: 0 } }, NOW), null);
  assert.equal(readPointer(null, NOW), null);
});

test('theTracksComeFromTheFileTheirShaAndCountChecked', async () => {
  const site = published();
  const { asked, fetcher } = cdn(site);
  const got = await loadSnapshot({ fetcher, now: NOW });
  assert.equal(got.rows.length, 30);
  assert.equal(got.rows[0].id, 500);
  assert.deepEqual(got.reciters, RECITERS);
  assert.equal(got.maxId, 500);
  // The pointer never from a cache; the files as the browser keeps them
  assert.equal(asked[0].init.cache, 'no-store');
  assert.equal(asked.find((a) => a.url === site.pointer.tracks.url).init.cache, undefined);
});

test('aFileThatIsNotWhatItsPointerSaysIsRefused', async () => {
  const site = published();
  site.files[site.pointer.tracks.url] = Buffer.from(JSON.stringify([row(1)]));
  await assert.rejects(loadSnapshot({ fetcher: cdn(site).fetcher, now: NOW }), /differs from its SHA-256/);
  const short = published();
  short.pointer.tracks.count = 31;
  await assert.rejects(loadSnapshot({ fetcher: cdn(short).fetcher, now: NOW }), /not 31 rows/);
});

test('withoutThePointerOrTheTracksTheDatabaseIsReadInstead', async () => {
  const site = published();
  await assert.rejects(loadSnapshot({ fetcher: cdn(site, { pointerStatus: 404 }).fetcher, now: NOW }), /404/);
  await assert.rejects(loadSnapshot({ fetcher: cdn(site, { fail: ['tracks-'] }).fetcher, now: NOW }), /503/);
  await assert.rejects(loadSnapshot({ fetcher: cdn(published(undefined, undefined, { checked_at: new Date(NOW - 2 * TRUST_MS).toISOString() })).fetcher, now: NOW }), /not trusted/);
  await assert.rejects(loadSnapshot({ fetcher: async () => { throw new TypeError('Failed to fetch'); }, now: NOW }), /Failed to fetch/);
});

test('filesOverADayOldAreReadOnlyWhenAskedFor', async () => {
  const DAY = 24 * HOUR;
  const old = published(undefined, undefined, { checked_at: new Date(NOW - 5 * DAY).toISOString() });
  // Left to the database at first, saying why
  await assert.rejects(loadSnapshot({ fetcher: cdn(old).fetcher, now: NOW }), (err) => err.tooOld === true);
  // The database refusing too: the files as they are, still checked against their SHA-256
  const got = await loadSnapshot({ fetcher: cdn(old).fetcher, now: NOW, trust: LAST_RESORT_MS });
  assert.equal(got.rows.length, 30);
  assert.equal(got.maxId, 500);
  // A month's outage is covered (a database's allowance comes back each month), not years
  assert.ok(LAST_RESORT_MS >= 31 * DAY && LAST_RESORT_MS <= 92 * DAY);
  const ancient = published(undefined, undefined, { checked_at: new Date(NOW - LAST_RESORT_MS - 1).toISOString() });
  await assert.rejects(loadSnapshot({ fetcher: cdn(ancient).fetcher, now: NOW, trust: LAST_RESORT_MS }), /not trusted/);
  // Only age is let go: a pointer wrong in any other way is not "too old"
  const wrong = published(undefined, undefined, { version: 2 });
  await assert.rejects(loadSnapshot({ fetcher: cdn(wrong).fetcher, now: NOW, trust: LAST_RESORT_MS }), (err) => err.tooOld === false);
  await assert.rejects(loadSnapshot({ fetcher: cdn(published(), { pointerStatus: 404 }).fetcher, now: NOW }), (err) => !err.tooOld);
});

test('theAppShowsTheOldFilesWhenTheDatabaseRefuses', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const load = main.slice(main.indexOf('async function loadData()'), main.indexOf('// The first screen, once tracks have come'));
  const failed = load.slice(load.indexOf('} catch (err) {'));
  // Once the database has failed, and before the offline screen
  assert.ok(failed.indexOf('libraryFromFiles(LAST_RESORT_MS)') > 0);
  assert.ok(failed.indexOf('libraryFromFiles(LAST_RESORT_MS)') < failed.indexOf('showOfflineHome()'));
});

test('aPointerThatNeverAnswersIsGivenUpOn', async () => {
  const fetcher = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  const mod = await import('../src/library_snapshot.js');
  const started = Date.now();
  await assert.rejects(loadSnapshot({ fetcher, now: NOW }), /abort/);
  assert.ok(Date.now() - started >= mod.POINTER_TIMEOUT_MS - 50);
});

test('theRecitersFileFailingLeavesThemToTheDatabase', async () => {
  const got = await loadSnapshot({ fetcher: cdn(published(), { fail: ['reciters-'] }).fetcher, now: NOW });
  assert.equal(got.rows.length, 30);
  assert.equal(got.reciters, null);
});

test('tracksAddedSinceTheFileComeFirstEachOnce', () => {
  const t = (id, title = `مقطع ${id}`) => ({ id: String(id), title });
  const shown = withAdded([t(500), t(499, 'قديم'), t(498)], [t(502), t(501), t(499, 'جديد')], merged);
  assert.deepEqual(shown.map((x) => x.id), ['502', '501', '500', '499', '498']);
  assert.equal(shown.find((x) => x.id === '499').title, 'جديد');
});

test('theMostListenedComeFromTheTracksWhenTheDatabaseCantSay', () => {
  const tracks = [{ id: '1', listens: 5 }, { id: '2', listens: 50 }, { id: '3', listens: 0 }, { id: '4' }];
  assert.deepEqual(mostListened(tracks, 2).map((t) => t.id), ['2', '1']);
});

test('theAppReadsTheFilesFirstAndTheDatabaseWhenTheyFail', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const load = main.slice(main.indexOf('async function loadData()'), main.indexOf('// The first screen, once tracks have come'));
  assert.ok(load.indexOf('await libraryFromFiles()') < load.indexOf('fetchTrackPage(0)'));
  const refresh = main.slice(main.indexOf('async function refreshLibrary()'), main.indexOf('// No connection (or the server is unreachable)'));
  assert.ok(refresh.indexOf('await libraryFromFiles()') < refresh.indexOf('fetchTrackPage(0)'));
  const files = main.slice(main.indexOf('async function libraryFromFiles('), main.indexOf('async function loadData()'));
  assert.match(files, /catch \(err\) \{\s+filesTooOld = Boolean\(err\?\.tooOld\);\s+console\.warn\('Library files not read; reading the database:', err\);\s+return null;/);
  assert.match(files, /\.gt\('id', snapshot\.maxId\)/);
  // The service worker leaves the files to the browser's cache
  assert.match(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), /!url\.pathname\.startsWith\('\/library\/'\)/);
});
