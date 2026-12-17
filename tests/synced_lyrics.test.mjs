// Synced lyrics: which line is sung when, and what the site's answers mean (src/synced_lyrics.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeLine, readAnswer, readLyrics, requestLyrics, cardFor, writtenText, BLOCKED_SAID } from '../src/synced_lyrics.js';

const LINES = [
  { time: 2, text: 'يا حسين' },
  { time: 5.5, text: 'يا مظلوم' },
  { time: 5.5, text: 'يا شهيد' },
  { time: 9, text: 'يا غريب' },
];

test('the line being sung: none before the first, the last started after', () => {
  assert.equal(activeLine(LINES, 0), -1);
  assert.equal(activeLine(LINES, 1.8), -1);
  assert.equal(activeLine(LINES, 1.9), 0, 'a little ahead of the voice');
  assert.equal(activeLine(LINES, 4), 0);
  assert.equal(activeLine(LINES, 5.5), 2, 'of two at the same second, the last');
  assert.equal(activeLine(LINES, 8.99), 3);
  assert.equal(activeLine(LINES, 500), 3);
  assert.equal(activeLine([], 3), -1);
});

test("the site's answers", () => {
  assert.deepEqual(readAnswer(200, { status: 'done', lines: LINES }), { status: 'done', lines: LINES });
  assert.deepEqual(readAnswer(202, { status: 'processing', text: 'يا حسين' }), { status: 'processing', text: 'يا حسين' });
  assert.deepEqual(readAnswer(202, { status: 'processing' }, 'نص'), { status: 'processing', text: 'نص' });
  // No words written: nothing to time, nothing to show
  assert.deepEqual(readAnswer(422, { error: 'no text', status: 'none', text: '' }, 'قديم'), { status: 'none', text: '' });
  assert.equal(readAnswer(422, { error: 'unsupported file' }).reason, 'unavailable');
  assert.deepEqual(readAnswer(200, { status: 'none', text: ' كلمات ' }), { status: 'none', text: 'كلمات' });
  assert.deepEqual(readAnswer(200, { status: 'failed', text: '' }), { status: 'failed', text: '' });
  // Lines that aren't lines are dropped; none left is no lines at all
  assert.deepEqual(readAnswer(200, { status: 'done', lines: [{ time: 'x', text: 'a' }, { time: 3, text: '  ' }, { time: 4, text: ' ب ' }] }),
    { status: 'done', lines: [{ time: 4, text: 'ب' }] });
  assert.equal(readAnswer(200, { status: 'done', lines: [] }).status, 'blocked');
  // Not this site's answer (before /api/lyrics exists, the site's own page comes back)
  assert.deepEqual(readAnswer(200, null, 'نص'), { status: 'blocked', reason: 'unavailable', text: 'نص' });
  const reason = (code, body) => readAnswer(code, body).reason;
  assert.equal(reason(401), 'sign-in');
  assert.equal(reason(403), 'guest');
  assert.equal(reason(413), 'too-long');
  assert.equal(reason(429, { limit: 'account' }), 'limit-account');
  assert.equal(reason(429, { limit: 'site' }), 'limit-site');
  assert.equal(reason(503, { status: 'none', error: 'busy' }), 'busy');
  assert.equal(reason(503, { error: 'not available' }), 'unavailable', 'before the database has the columns');
  assert.equal(reason(404), 'unavailable');
  assert.equal(reason(500), 'unavailable');
  for (const r of ['sign-in', 'guest', 'too-long', 'limit-account', 'limit-site', 'busy', 'unavailable', 'offline']) assert.ok(BLOCKED_SAID[r], r);
});

const answering = (status, body, calls) => async (url, init) => {
  calls.push({ url, init });
  return { status, json: async () => body };
};

test('reading: GET with the track id, never from a cache', async () => {
  const calls = [];
  const got = await readLyrics('https://site', 42, answering(200, { status: 'done', lines: LINES }, calls));
  assert.equal(got.status, 'done');
  assert.equal(calls[0].url, 'https://site/api/lyrics?id=42');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.method, undefined);
  const offline = await readLyrics('https://site', 42, async () => { throw new TypeError('Failed to fetch'); });
  assert.deepEqual(offline, { status: 'blocked', reason: 'offline', text: '' });
  const notJson = await readLyrics('https://site', 42, async () => ({ status: 200, json: async () => { throw new SyntaxError('html'); } }));
  assert.equal(notJson.reason, 'unavailable');
});

test('asking: POST with the session, and the plain words kept when blocked', async () => {
  const calls = [];
  const got = await requestLyrics('https://site', '42', 'tok', 'نص', answering(429, { limit: 'account' }, calls));
  assert.deepEqual(got, { status: 'blocked', reason: 'limit-account', text: 'نص' });
  assert.equal(calls[0].url, 'https://site/api/lyrics');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), { id: 42 });
  // The connection dropped while they were timed: the page asks again
  assert.deepEqual(await requestLyrics('https://site', 42, 'tok', 'نص', async () => { throw new TypeError('network'); }), { status: 'processing', text: 'نص' });
});

test("the player's card: the timed lines, else the written words, else none", () => {
  assert.equal(cardFor({ status: 'done', lines: LINES }, 'نص').kind, 'lines');
  assert.deepEqual(cardFor({ status: 'none', text: '' }, 'نص'), { kind: 'text', text: 'نص' });
  assert.deepEqual(cardFor({ status: 'none', text: 'من الموقع' }, ''), { kind: 'text', text: 'من الموقع' });
  assert.deepEqual(cardFor({ status: 'processing', text: 'يا حسين' }, ''), { kind: 'text', text: 'يا حسين' });
  assert.deepEqual(cardFor({ status: 'failed', text: 'نص' }, 'نص'), { kind: 'text', text: 'نص' });
  // Nobody wrote its words: no card, whatever the state (nothing is written from the audio)
  for (const state of [{ status: 'none', text: '' }, { status: 'processing', text: '' }, { status: 'failed', text: '' },
    { status: 'blocked', reason: 'sign-in', text: '' }, { status: 'blocked', reason: 'unavailable', text: '' },
    { status: 'blocked', reason: 'offline', text: '' }, null]) {
    assert.equal(cardFor(state, '').kind, 'hidden', JSON.stringify(state));
  }
  assert.deepEqual(cardFor(null, 'نص'), { kind: 'text', text: 'نص' });
  assert.equal(writtenText({ status: 'none', text: ' من الموقع ' }, ''), 'من الموقع');
  assert.equal(writtenText({ status: 'none', text: 'من الموقع' }, 'من المقطع'), 'من المقطع');
  assert.equal(writtenText(null, undefined), '');
});
