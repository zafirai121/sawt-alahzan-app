// The poem on the track's page, folded (src/lyrics_preview.js, src/main.js paintTrackLyrics)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PREVIEW_CHARS, PREVIEW_LINES, lyricsPreview } from '../src/lyrics_preview.js';

// The words of «أنا دوم بخير» as written, numbers and dashes and all
const WRITTEN = `انه دوم بخيــر .. على راسي الطيــر
"اذا انتَ ويااااي .. ياخوية "

1
كأن الطير فوگ الراس
مثل للهيبة والسطوة
واحس اني اعله راسي الطير
-----------------------------------
2
يماي الماي صفنت ماي`;

test('the preview is the first lines with words in them, and there is more', () => {
  const p = lyricsPreview(WRITTEN);
  assert.equal(PREVIEW_LINES, 4);
  assert.deepEqual(p.lines, [
    'انه دوم بخيــر .. على راسي الطيــر',
    '"اذا انتَ ويااااي .. ياخوية "',
    'كأن الطير فوگ الراس',
    'مثل للهيبة والسطوة',
  ]);
  assert.equal(p.more, true);
});

test('a short poem is shown whole, with nothing to open', () => {
  assert.deepEqual(lyricsPreview('سطر أول\n\nسطر ثانٍ\n'), { lines: ['سطر أول', 'سطر ثانٍ'], more: false });
  assert.deepEqual(lyricsPreview('أ\nب\nج\nد'), { lines: ['أ', 'ب', 'ج', 'د'], more: false });
  assert.equal(lyricsPreview('أ\nب\nج\nد\nهـ').more, true);
});

test('one long paragraph with no line breaks is folded too', () => {
  const para = 'يا حسين '.repeat(30).trim();
  assert.ok(para.length > PREVIEW_CHARS);
  assert.deepEqual(lyricsPreview(para), { lines: [para], more: true });
});

test('no words: nothing to show', () => {
  for (const t of ['', null, undefined, '1\n2\n-----\n', '   ']) assert.deepEqual(lyricsPreview(t), { lines: [], more: false });
});

test('the track page folds the poem and opens it in place', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(html, /id="td-lyrics-section" class="td-lyrics"/);
  assert.match(html, /id="td-lyrics-more" aria-controls="td-lyrics" aria-expanded="false"/);
  assert.match(main, /import \{ lyricsPreview \} from '\.\/lyrics_preview\.js'/);
  assert.match(main, /'إخفاء الكلمات' : 'عرض الكلمات كاملة'/);
  assert.match(main, /paintTrackLyrics\(track\);/);
  // The whole poem is no longer written into the page as it opens
  assert.doesNotMatch(main, /\$\('td-lyrics'\)\.textContent = track\.lyrics/);
  assert.match(css, /\.td-lyrics\.folded #td-lyrics \{\s*max-height: 8em; overflow: hidden;/);
});
