// The track's page shows the poem folded: its first lines with words in them (a
// verse's number, a row of dashes, a blank line are left out of the preview), and
// «عرض الكلمات كاملة» opens all of it, as written, in place.
// (tests: tests/lyrics_preview.test.mjs)

export const PREVIEW_LINES = 4;
// One line written as a whole paragraph (no line breaks) is folded too: the preview
// keeps four lines of a phone's width at most, and the rest is under the button
export const PREVIEW_CHARS = 160;

const HAS_WORDS = /\p{L}/u;

/** The preview of the words: their first lines, and whether there is more to open */
export function lyricsPreview(text, n = PREVIEW_LINES) {
  const lines = String(text ?? '').split(/\r\n|\r|\n/).map((l) => l.trim()).filter((l) => HAS_WORDS.test(l));
  const shown = lines.slice(0, n);
  return { lines: shown, more: lines.length > n || shown.join('').length > PREVIEW_CHARS };
}
