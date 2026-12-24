// Long work a slice at a time (src/slices.js): the library's tracks mapped
// with pauses between, and its files read in a worker that sends the rows
// back in slices, read on the page itself when the worker can't be had or
// breaks. npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inSlices, workerReader } from '../src/slices.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('inSlices maps every item in order, pausing between slices only', async () => {
  const list = Array.from({ length: 1234 }, (_, i) => i);
  let pauses = 0;
  const seen = [];
  const out = await inSlices(list, (x, i) => { seen.push(i); return x * 2; }, 500, async () => { pauses++; });
  assert.deepEqual(out, list.map((x) => x * 2));
  assert.deepEqual(seen, list);
  assert.equal(pauses, 2); // 500 | 500 | 234
  assert.deepEqual(await inSlices([], (x) => x), []);
});

test('inSlices really lets other work in between slices', async () => {
  const order = [];
  setTimeout(() => order.push('a tap'), 0); // waiting when the work begins
  await inSlices([1, 2, 3, 4], (x) => { order.push(`item ${x}`); return x; }, 2);
  assert.deepEqual(order, ['item 1', 'item 2', 'a tap', 'item 3', 'item 4']);
});

// A worker as library_worker.js answers: a file's rows in slices of [slice], then done;
// what it finds wrong with the file: failed
function fakeWorker({ slice = 2, files = {}, fail = null, silent = false } = {}) {
  const made = [];
  const make = () => {
    const w = {
      terminated: false,
      sent: [],
      terminate() { this.terminated = true; },
      postMessage({ id, file }) {
        this.sent.push({ id, file });
        if (silent) return;
        setTimeout(() => {
          if (fail === 'error-event') { w.onerror?.({ preventDefault() {} }); return; }
          const rows = files[file.url];
          if (!rows) { w.onmessage({ data: { id, failed: `${file.url} differs from its SHA-256` } }); return; }
          for (let i = 0; i < rows.length; i += slice) w.onmessage({ data: { id, rows: rows.slice(i, i + slice) } });
          w.onmessage({ data: { id, done: true } });
        }, 0);
      },
    };
    made.push(w);
    return w;
  };
  return { make, made };
}
const file = (url) => ({ url, sha256: '0'.repeat(64), count: 1 });

test('the worker\'s slices come back as the whole file, in order; then it is let go', async () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({ id: i }));
  const { make, made } = fakeWorker({ slice: 3, files: { a: rows, b: [1, 2, 3] } });
  let here = 0;
  const read = workerReader(make, () => { here++; return []; });
  assert.deepEqual(await read(file('a')), rows);
  assert.equal(here, 0);
  assert.deepEqual(made[0].sent[0].file, file('a')); // the file as the pointer names it, for the worker to fetch and check
  assert.equal(made[0].terminated, true); // nothing waiting: let go
  assert.deepEqual(await read(file('b')), [1, 2, 3]); // asked again: a new one
  assert.equal(made.length, 2);
});

test('two files at once (the tracks and the reciters) each get their own rows, from one worker', async () => {
  const { make, made } = fakeWorker({ slice: 1, files: { t: [1, 2, 3], r: ['x', 'y'] } });
  const read = workerReader(make, () => []);
  const [a, b] = await Promise.all([read(file('t')), read(file('r'))]);
  assert.deepEqual(a, [1, 2, 3]);
  assert.deepEqual(b, ['x', 'y']);
  assert.equal(made.length, 1);
});

test('what the worker finds wrong with the file fails here too (the database is read instead), not read again on the page', async () => {
  const { make } = fakeWorker({ files: {} });
  let here = 0;
  const read = workerReader(make, () => { here++; return []; });
  await assert.rejects(read(file('tampered')), /differs from its SHA-256/);
  assert.equal(here, 0);
});

test('no worker, a broken one, or a silent one: read on the page instead', async () => {
  const rows = [{ id: 1 }, { id: 2 }];
  const here = async (f) => (f.url === 'a' ? rows : []);
  // can't be made
  let read = workerReader(() => { throw new Error('no workers here'); }, here);
  assert.deepEqual(await read(file('a')), rows);
  // fails to load (an error event)
  let { make, made } = fakeWorker({ fail: 'error-event' });
  read = workerReader(make, here);
  assert.deepEqual(await read(file('a')), rows);
  assert.equal(made[0].terminated, true);
  // says nothing
  ({ make, made } = fakeWorker({ silent: true }));
  read = workerReader(make, here, 20);
  assert.deepEqual(await read(file('a')), rows);
  assert.equal(made[0].terminated, true);
  // read on the page and failing there: fails
  read = workerReader(() => { throw new Error('no workers here'); }, async () => { throw new Error('offline'); });
  await assert.rejects(read(file('a')), /offline/);
  await tick();
});

test('the worker\'s own code: library_worker.js reads with library_snapshot.js rowsOf, the page\'s same checks', () => {
  const src = readFileSync(new URL('../src/library_worker.js', import.meta.url), 'utf8');
  assert.match(src, /import \{ rowsOf \} from '\.\/library_snapshot\.js'/);
  assert.match(src, /rowsOf\(fetch, file\)/);
});
