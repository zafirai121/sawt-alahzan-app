// Our own covers have small copies made beside them (WebP, shorter side 192,
// 384 and 640 px; see the website's functions/api/thumbs.js and
// scripts/thumbs.mjs): a cover is asked for at the smallest copy as wide as
// it is drawn, so a list of 60 cards no longer downloads 60 copies of 640 px.
// Anything drawn wider than 640 real pixels has no copy (main.js resizes it).
export const OWN_COVERS = 'https://soutalahzan.com/';
export const SMALL_COVERS = 'https://soutalahzan.com/thumbs/';
export const SMALL_SIZES = [192, 384, 640];
export const SMALL_PX = 640;
// Cloudflare keeps a 404 for a day: a copy asked for before it was made would
// stay "missing" that long. The query makes these links new ones.
export const SMALL_QUERY = '?v=1';
const SMALL_COPY = /^https:\/\/soutalahzan\.com\/thumbs\/(\d+)\/(.+?)(\?v=\d+)?$/;

// Covers whose 192/384 copies are not made yet (only the 640 one, which
// uploads still send: a cover uploaded in the last hours) and covers with no
// copy at all yet: asked for as such for the rest of this visit
const noTiny = new Set();
const noSmall = new Set();

// The small copy to draw `url` at `px` real pixels wide, or null when there
// is none (not one of our covers, wider than 640, or none made yet)
export function smallCover(url, px) {
  if (!(px <= SMALL_PX)) return null;
  let href;
  try { href = new URL(url).href; } catch { return null; }
  if (!href.startsWith(OWN_COVERS) || href.startsWith(SMALL_COVERS) || href.startsWith('https://soutalahzan.com/cdn-cgi/') || noSmall.has(href)) return null;
  const size = noTiny.has(href) ? SMALL_PX : SMALL_SIZES.find((s) => s >= px);
  return `${SMALL_COVERS}${size}/${href.slice(OWN_COVERS.length)}${SMALL_QUERY}`;
}

// What to show after the small copy `src` failed to load: the 640 copy when a
// smaller one failed (192/384 not made yet), else the cover as stored. Null
// when `src` is not a small copy.
export function afterSmallFailed(src) {
  const m = SMALL_COPY.exec(src || '');
  if (!m) return null;
  const size = Number(m[1]);
  const cover = OWN_COVERS + m[2];
  if (size < SMALL_PX) {
    noTiny.add(cover);
    return `${SMALL_COVERS}${SMALL_PX}/${m[2]}${SMALL_QUERY}`;
  }
  noSmall.add(cover);
  return cover;
}
