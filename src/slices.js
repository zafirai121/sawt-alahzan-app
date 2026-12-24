// Long work done a slice at a time, so the page answers a tap (play, pause,
// back) between slices instead of after all of it: the library is 15,000
// tracks and a 10 MB file, read after a shared track's page is up (main.js
// openSharedTrack). (tests: tests/slices.test.mjs)

/** A pause that lets the page answer what is waiting (a tap, a frame) before going on. */
export const nextTask = () => (globalThis.scheduler?.yield
  ? globalThis.scheduler.yield()
  : new Promise((resolve) => setTimeout(resolve, 0)));

/** [list] mapped by [fn], [size] items per task. */
export async function inSlices(list, fn, size = 500, pause = nextTask) {
  const out = new Array(list.length);
  for (let i = 0; i < list.length; i += size) {
    if (i) await pause();
    const end = Math.min(i + size, list.length);
    for (let j = i; j < end; j++) out[j] = fn(list[j], j);
  }
  return out;
}

// Longer than a file may take to come (library_snapshot.js FILE_TIMEOUT_MS):
// a worker silent this long is stuck
export const WORKER_WAIT_MS = 75000;

/**
 * A library file → its rows, read in a worker (library_worker.js: fetched,
 * checked, parsed there) that sends them back a slice at a time. What it
 * finds wrong with the file (not its SHA-256, a failed download) fails here
 * too; when no worker can be had, it breaks, or it says nothing for [wait] ms,
 * the file is read on the page by [here] instead. The worker is let go once
 * nothing is waiting.
 */
export function workerReader(makeWorker, here, wait = WORKER_WAIT_MS) {
  let worker = null;
  let seq = 0;
  const jobs = new Map(); // id → { file, slices, resolve, reject, timer }
  const finish = (id, fn) => {
    const job = jobs.get(id);
    if (!job) return;
    jobs.delete(id);
    clearTimeout(job.timer);
    fn(job);
    if (!jobs.size && worker) { worker.terminate(); worker = null; }
  };
  const inHere = (job) => job.resolve(Promise.resolve().then(() => here(job.file)));
  const broken = () => {
    const w = worker;
    worker = null;
    w?.terminate();
    for (const id of [...jobs.keys()]) finish(id, inHere);
  };
  const start = () => {
    const w = makeWorker();
    w.onmessage = ({ data }) => {
      const job = jobs.get(data.id);
      if (!job) return;
      clearTimeout(job.timer);
      job.timer = setTimeout(() => finish(data.id, inHere), wait);
      if (data.failed) finish(data.id, (j) => j.reject(new Error(data.failed)));
      else if (data.done) finish(data.id, (j) => j.resolve(j.slices.flat()));
      else job.slices.push(data.rows);
    };
    w.onerror = (e) => { e?.preventDefault?.(); broken(); };
    return w;
  };
  return (file) => new Promise((resolve, reject) => {
    const id = ++seq;
    const job = { file, slices: [], resolve, reject, timer: null };
    jobs.set(id, job);
    job.timer = setTimeout(() => finish(id, inHere), wait);
    try {
      worker ??= start();
      worker.postMessage({ id, file });
    } catch {
      finish(id, inHere);
    }
  });
}
