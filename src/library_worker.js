// The library's files read off the page's thread (main.js readInWorker,
// slices.js workerReader): fetched, checked against their SHA-256 and count,
// and parsed here (library_snapshot.js rowsOf, the same checks as on the
// page), then sent back a slice of rows at a time, so the page takes each
// between whatever else it has to do (a tap on play) instead of all at once.
import { rowsOf } from './library_snapshot.js';

const SLICE = 500;

self.onmessage = async ({ data: { id, file } }) => {
  let rows;
  try {
    rows = await rowsOf(fetch, file);
  } catch (err) {
    self.postMessage({ id, failed: String(err?.message || err) });
    return;
  }
  for (let i = 0; i < rows.length; i += SLICE) self.postMessage({ id, rows: rows.slice(i, i + SLICE) });
  self.postMessage({ id, done: true });
};
