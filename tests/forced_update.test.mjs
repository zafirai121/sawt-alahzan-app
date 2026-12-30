// The forced update (src/forced_update.js): who may no longer use the release
// they have, by version.json on soutalahzan.com, and everything that must
// never lock anyone out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareVersions, mustUpdate, noteLines, policyFrom, policyUrl, readPolicy } from '../src/forced_update.js';

const file = (over = {}) => ({ latest_version: '1.0.150', min_supported_version: '1.0.100', force_update: false, changelog: ['إصلاحات'], ...over });
const policy = (over) => readPolicy(file(over));

test('versions are compared as numbers, not as text', () => {
  assert.equal(compareVersions('1.0.9', '1.0.149') < 0, true);
  assert.equal(compareVersions('1.0.150', '1.0.149') > 0, true);
  assert.equal(compareVersions('1.0.149', '1.0.149'), 0);
  assert.equal(compareVersions('2.0.0', '1.9.999') > 0, true);
});

test('older than min_supported_version: must update', () => {
  assert.equal(mustUpdate(policy({ min_supported_version: '1.0.150' }), '1.0.149', '1.0.150'), true);
});

test('at min_supported_version or newer: may stay, and is only offered the newer one', () => {
  assert.equal(mustUpdate(policy({ min_supported_version: '1.0.149' }), '1.0.149', '1.0.150'), false);
  assert.equal(mustUpdate(policy({ min_supported_version: '1.0.140' }), '1.0.149', '1.0.150'), false);
});

test('force_update: every version before latest_version must update, the latest itself not', () => {
  assert.equal(mustUpdate(policy({ force_update: true }), '1.0.149', '1.0.150'), true);
  assert.equal(mustUpdate(policy({ force_update: true }), '1.0.150', '1.0.151'), false);
});

test('nothing newer published to load: never blocked, whatever the file says', () => {
  const strict = policy({ min_supported_version: '1.0.999', latest_version: '1.0.999', force_update: true });
  assert.equal(mustUpdate(strict, '1.0.149', '1.0.149'), false);
  assert.equal(mustUpdate(strict, '1.0.149', '1.0.148'), false);
  assert.equal(mustUpdate(strict, '1.0.149', undefined), false);
});

test('no file, or one not as it should be: no policy, and no one blocked', () => {
  for (const bad of [null, [], 'x', {}, file({ latest_version: '150' }), file({ latest_version: 1 }), file({ min_supported_version: null }),
    file({ min_supported_version: '1.0.x' }), file({ force_update: 'true' }), file({ force_update: undefined })]) {
    assert.equal(readPolicy(bad), null, JSON.stringify(bad));
  }
  assert.equal(mustUpdate(null, '1.0.1', '1.0.150'), false);
});

test('the changelog: a list or lines of text, bullets dropped, eight at most', () => {
  assert.deepEqual(policy({ changelog: ['• أول', ' ', '- ثانٍ', 5] }).changelog, ['أول', 'ثانٍ']);
  assert.deepEqual(policy({ changelog: 'أول\n* ثانٍ\n' }).changelog, ['أول', 'ثانٍ']);
  assert.deepEqual(policy({ changelog: undefined }).changelog, []);
  assert.equal(noteLines(Array.from({ length: 20 }, (_, i) => `سطر ${i}`)).length, 8);
});

test('the file is asked for afresh every five minutes, past the browser\'s own copy', async () => {
  assert.equal(policyUrl(0), 'https://soutalahzan.com/app/web/version.json?t=0');
  assert.equal(policyUrl(299999), policyUrl(0));
  assert.notEqual(policyUrl(300000), policyUrl(0));
  const asked = [];
  const got = await policyFrom(async (url, init) => { asked.push([url, init.cache]); return Response.json(file()); }, 300000);
  assert.deepEqual(asked, [['https://soutalahzan.com/app/web/version.json?t=1', 'no-store']]);
  assert.equal(got.latest, '1.0.150');
});

test('the file can\'t be had (no connection, a refusal, not JSON, no answer in time): null, never thrown', async () => {
  assert.equal(await policyFrom(async () => { throw new TypeError('Failed to fetch'); }, 0), null);
  assert.equal(await policyFrom(async () => new Response('', { status: 404 }), 0), null);
  assert.equal(await policyFrom(async () => new Response('<html>'), 0), null);
  const never = (_, { signal }) => new Promise((_ok, no) => { signal.addEventListener('abort', () => no(signal.reason)); });
  assert.equal(await policyFrom(never, 0, 20), null);
});

test('the file prepared for the storage (r2/app/web/version.json) is sound and blocks no one', () => {
  const ready = readPolicy(JSON.parse(readFileSync(new URL('../r2/app/web/version.json', import.meta.url), 'utf8')));
  const build = JSON.parse(readFileSync(new URL('../src/version.json', import.meta.url), 'utf8'));
  assert.ok(ready);
  assert.ok(compareVersions(ready.min, ready.latest) <= 0);
  assert.ok(compareVersions(ready.latest, build.versionName) <= 0, 'names no release not made yet');
  for (const old of ['1.0.1', '1.0.100', build.versionName]) assert.equal(mustUpdate(ready, old, '1.0.999'), false);
});
