// The library as files on soutalahzan.com, read instead of the database's
// pages (sixteen of a thousand tracks): the website makes them from the
// database every few minutes when something changed (its
// cloudflare/library_snapshot.js and the "Library files" workflow).
//
//  - latest.json, fetched each time with a five-minute bucket in its address
//    (Cloudflare's copy is never older than that), names the current files
//    and their SHA-256;
//  - a file's name carries its SHA-256 and never changes: the browser keeps it,
//    and downloads it again only when the pointer names another one;
//  - a file that doesn't match its SHA-256 or count, a pointer not checked for
//    a day, or anything failing: the caller reads the database as before;
//  - the database refusing as well (its monthly allowance used up, say): files
//    over a day old are better than none, up to LAST_RESORT_MS (main.js loadData).
// The tracks added since the file was made come from the database
// (addedSince), a few at most.
// (tests: tests/library_snapshot.test.mjs)

export const POINTER_URL = 'https://soutalahzan.com/library/v1/latest.json';
export const FILES = 'https://soutalahzan.com/library/v1/';
export const BUCKET_MS = 5 * 60 * 1000;
export const TRUST_MS = 24 * 60 * 60 * 1000;
export const LAST_RESORT_MS = 60 * 24 * 60 * 60 * 1000;
export const POINTER_TIMEOUT_MS = 8000;
export const FILE_TIMEOUT_MS = 60000;

const SHA = /^[0-9a-f]{64}$/;

export const pointerUrl = (now) => `${POINTER_URL}?t=${Math.floor(now / BUCKET_MS)}`;

// A file as the pointer names it: on soutalahzan.com, under its own SHA-256
function fileOf(f, kind) {
  if (!f || !SHA.test(f.sha256 || '') || !Number.isInteger(f.count) || f.count < 1) return null;
  if (f.url !== `${FILES}${kind}-${f.sha256.slice(0, 16)}.json`) return null;
  return { url: f.url, sha256: f.sha256, count: f.count };
}

/**
 * The pointer's files when it can be trusted, { tracks, reciters, maxId };
 * otherwise null. Its checked_at says when the website last found the files
 * still right; longer ago than [trust], a day unless given (the workflow
 * stopped, or the database it reads): not trusted.
 */
export function readPointer(p, now, trust = TRUST_MS) {
  if (!p || p.version !== 1) return null;
  const checked = Date.parse(p.checked_at);
  if (!Number.isFinite(checked) || now - checked > trust) return null;
  const tracks = fileOf(p.tracks, 'tracks');
  const reciters = fileOf(p.reciters, 'reciters');
  const maxId = p.tracks?.max_id;
  if (!tracks || !reciters || !Number.isInteger(maxId) || maxId < 1) return null;
  return { tracks, reciters, maxId };
}

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function timed(fetcher, url, init, ms) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ms);
  try {
    const res = await fetcher(url, { ...init, signal: abort.signal });
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    return new Uint8Array(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A file's rows, once its bytes match its SHA-256 and their number its count.
 * The page has it done in a worker (library_worker.js), off its own thread:
 * reading 10 MB, checking and parsing them held it for most of a second.
 */
export async function rowsOf(fetcher, f) {
  const bytes = await timed(fetcher, f.url, {}, FILE_TIMEOUT_MS);
  if ((await sha256Hex(bytes)) !== f.sha256) throw new Error(`${f.url} differs from its SHA-256`);
  const rows = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(rows) || rows.length !== f.count) throw new Error(`${f.url}: not ${f.count} rows`);
  return rows;
}

/**
 * { rows, reciters, maxId } from the files: the tracks' rows newest first, as
 * the database gives them; reciters null when their file failed (the caller
 * reads them from the database). Throws when the tracks can't be had; the
 * error's tooOld: only for the files' age, so a longer [trust] would read them.
 * [read]: a file → its rows (rowsOf here unless given; the page passes one
 * that reads them in a worker, so a 10 MB file holds nothing up).
 */
export async function loadSnapshot({ fetcher = fetch, now = Date.now(), read = (f) => rowsOf(fetcher, f), trust = TRUST_MS } = {}) {
  const bytes = await timed(fetcher, pointerUrl(now), { cache: 'no-store' }, POINTER_TIMEOUT_MS);
  const said = JSON.parse(new TextDecoder().decode(bytes));
  const pointer = readPointer(said, now, trust);
  if (!pointer) throw Object.assign(new Error('library pointer not trusted'), { tooOld: Boolean(readPointer(said, now, Infinity)) });
  const [rows, reciters] = await Promise.all([
    read(pointer.tracks),
    read(pointer.reciters).catch(() => null),
  ]);
  return { rows, reciters, maxId: pointer.maxId };
}

/**
 * The tracks to show: those added since the file (from the database) and the
 * file's own, each once, newest first ([merge]: refresh.js merged).
 */
export const withAdded = (fileTracks, added, merge) => merge([], [...added, ...fileTracks], true);

/** The most listened, from the tracks themselves (when the database can't say). */
export const mostListened = (tracks, n = 40) => [...tracks].sort((a, b) => (b.listens || 0) - (a.listens || 0)).slice(0, n);
