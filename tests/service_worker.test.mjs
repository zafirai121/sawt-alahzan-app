// The app's service worker (public/sw.js) and the sound of tracks: only a
// downloaded track's sound is answered by it. One that streams is left to the
// browser: when its connection drops the browser asks for the rest by itself,
// unheard, which it cannot do for a sound that came through the worker (it
// stopped for a second, at random). npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { WORKER, offlineUrl as marked } from '../src/offline_audio.js';

const APP = 'https://zafirai121.github.io/sawt-alahzan-app/';
const STREAMED = 'https://soutalahzan.com/user_uploads/u/streamed.mp3';
const SAVED = 'https://soutalahzan.com/%D8%A8%D8%A7%D8%B3%D9%85/saved.mp3';
const COVER = 'https://soutalahzan.com/covers/a.webp';
const offlineUrl = (url) => marked(url, { scriptURL: new URL(WORKER, APP).href });
const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
// The saved file: 1000 bytes, each telling its place
const bytes = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);

/** The worker as the browser runs it, with what the downloads cache holds ([kept]) */
function startWorker({ kept = [SAVED, COVER], online = true } = {}) {
  const on = {};
  const asked = [];
  const files = new Map(kept.map((url) => [url, new Response(bytes, { headers: { 'Content-Type': 'audio/mpeg' } })]));
  // As the browser's: by the exact address, its query included
  const cache = {
    match: async (request) => files.get(typeof request === 'string' ? request : request.url)?.clone(),
  };
  vm.runInNewContext(source, {
    self: { addEventListener: (type, fn) => { on[type] = fn; }, location: new URL(WORKER, APP), navigator: { onLine: online } },
    caches: { open: async () => cache, match: async () => undefined },
    fetch: async (request) => {
      asked.push(request.url);
      if (!online) throw new TypeError('Failed to fetch');
      return new Response('from the network');
    },
    URL, Response, Set,
  });
  return {
    asked,
    /** What the worker answers [url] with (a promise); undefined: left to the browser */
    ask: (url, { destination = 'audio', range = 'bytes=0-' } = {}) => {
      let answer;
      const headers = new Headers(range ? { range } : {});
      on.fetch({ request: { url, method: 'GET', destination, headers }, respondWith: (p) => { answer = p; }, waitUntil() {} });
      return answer;
    },
  };
}
const body = async (response) => new Uint8Array(await response.arrayBuffer());

test('a streamed track is left to the browser, from its start or from its middle', () => {
  const worker = startWorker();
  const elsewhere = 'https://ckhtndmrcypkqrpjlzli.supabase.co/storage/v1/object/public/user-uploads/a.mp3';
  for (const url of [STREAMED, elsewhere]) {
    for (const range of ['bytes=0-', 'bytes=8300000-']) assert.equal(worker.ask(url, { range }), undefined, `${url} ${range}`);
  }
  assert.deepEqual(worker.asked, []);
});

test('a downloaded track plays from its download, kept under its own address before the mark was there', async () => {
  for (const online of [true, false]) {
    const worker = startWorker({ online });
    const answer = await worker.ask(offlineUrl(SAVED));
    assert.equal(answer.status, 206);
    assert.equal(answer.headers.get('content-range'), 'bytes 0-999/1000');
    assert.deepEqual(await body(answer), bytes);
    assert.deepEqual(worker.asked, [], 'nothing asked of the network');
  }
});

test('an address with a query of its own: its download found too', async () => {
  const url = 'https://ckhtndmrcypkqrpjlzli.supabase.co/storage/v1/object/public/a.mp3?v=2';
  assert.equal((await startWorker({ kept: [url], online: false }).ask(offlineUrl(url))).status, 206);
});

test('moving about in a download: exactly the bytes asked for', async () => {
  const worker = startWorker({ online: false });
  for (const [range, from, to] of [['bytes=600-', 600, 999], ['bytes=100-199', 100, 199], ['bytes=0-1', 0, 1], ['bytes=999-', 999, 999], ['bytes=900-5000', 900, 999]]) {
    const answer = await worker.ask(offlineUrl(SAVED), { range });
    assert.equal(answer.status, 206, range);
    assert.equal(answer.headers.get('content-range'), `bytes ${from}-${to}/1000`, range);
    assert.equal(answer.headers.get('content-length'), String(to - from + 1), range);
    assert.equal(answer.headers.get('content-type'), 'audio/mpeg', range);
    assert.deepEqual(await body(answer), bytes.slice(from, to + 1), range);
  }
  const past = await worker.ask(offlineUrl(SAVED), { range: 'bytes=1000-' });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('content-range'), 'bytes */1000');
});

test('a page of the release before (it marks nothing), still open: its downloads play with no connection', async () => {
  const worker = startWorker({ online: false });
  const answer = await worker.ask(SAVED, { range: 'bytes=600-' });
  assert.equal(answer?.status, 206);
  assert.deepEqual(await body(answer), bytes.slice(600));
});

test('a track downloaded while it streams stays with the browser to its end', () => {
  assert.equal(startWorker().ask(SAVED, { range: 'bytes=600-' }), undefined);
});

test('a download the browser has cleared meanwhile is asked of the network', async () => {
  const worker = startWorker({ kept: [] });
  assert.equal(await (await worker.ask(offlineUrl(SAVED))).text(), 'from the network');
  assert.equal(worker.asked.length, 1);
});

test('covers and the download itself go through the worker as before', async () => {
  const worker = startWorker({ online: false });
  assert.equal((await worker.ask(COVER, { destination: 'image', range: '' })).status, 200, 'a downloaded cover, with no connection');
  assert.ok(startWorker().ask(STREAMED, { destination: '', range: '' }), 'the page saving a track');
});
