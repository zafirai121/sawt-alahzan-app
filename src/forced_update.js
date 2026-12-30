// The forced update: which releases may no longer be used, by a small file of
// the owner's on soutalahzan.com (r2/README.md: what is in it, how it is put
// there). A release it names too old shows nothing but "update now".
//
//  - min_supported_version: anything older must update;
//  - force_update: anything older than latest_version must update;
//  - changelog: what the screen says is new.
//
// It must never lock anyone out by mistake: no file, one not as it should be,
// or no connection blocks no one (the update is then only offered, as before),
// and no one is blocked unless the site has a newer release for them to load.
// (tests: tests/forced_update.test.mjs, T31 to T33 in tests/e2e/suite.cjs)

export const POLICY_URL = 'https://soutalahzan.com/app/web/version.json';
const BUCKET_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 6000;
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

export const policyUrl = (now) => `${POLICY_URL}?t=${Math.floor(now / BUCKET_MS)}`;

/** Below 0 when [a] is older than [b], 0 the same, above 0 newer: '1.0.9' is older than '1.0.149'. */
export function compareVersions(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** What is new, a line each, from a list or from text of several lines. */
export const noteLines = (notes) => (Array.isArray(notes) ? notes : String(notes ?? '').split('\n'))
  .filter((l) => typeof l === 'string').map((l) => l.trim().replace(/^[•\-*]\s*/, '')).filter(Boolean).slice(0, 8);

const isVersion = (v) => typeof v === 'string' && VERSION.test(v);

/** The file as { latest, min, force, changelog }, or null when anything in it isn't as it should be. */
export function readPolicy(p) {
  if (!isVersion(p?.latest_version) || !isVersion(p.min_supported_version) || typeof p.force_update !== 'boolean') return null;
  return { latest: p.latest_version, min: p.min_supported_version, force: p.force_update, changelog: noteLines(p.changelog) };
}

/** The file from soutalahzan.com; null when it can't be had or read. Never throws. */
export async function policyFrom(fetcher, now, timeout = TIMEOUT_MS) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    const res = await fetcher(policyUrl(now), { cache: 'no-store', signal: abort.signal });
    return res.ok ? readPolicy(await res.json()) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Whether [current] may no longer be used. [published]: the newest release the site has, that updating would load. */
export function mustUpdate(policy, current, published) {
  if (!policy || !isVersion(published) || compareVersions(published, current) <= 0) return false;
  return compareVersions(current, policy.min) < 0 || (policy.force && compareVersions(current, policy.latest) < 0);
}
