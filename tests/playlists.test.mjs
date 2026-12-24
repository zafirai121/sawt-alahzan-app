// The home screen's playlists (madePlaylists) and a time's tracks (tracksFor):
// the same lists as before, from the app's own code in src/main.js, with each
// title normalised once and not once for every word of every list (that held
// the first screen for seconds on a phone). The rules as they were are kept
// here, written out, to compare against. npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// The text from `marker` to the end of the bracket ("{" or "[") that opens after it
function block(marker, open = '{') {
  const at = main.indexOf(marker);
  assert.ok(at >= 0, `not found in main.js: ${marker}`);
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  for (let j = main.indexOf(open, at); j < main.length; j++) {
    if (main[j] === open) depth++;
    else if (main[j] === close && --depth === 0) return main.slice(at, j + 1);
  }
  throw new Error(`unclosed: ${marker}`);
}
const line = (marker) => { const at = main.indexOf(marker); assert.ok(at >= 0, marker); return main.slice(at, main.indexOf('\n', at)); };

const SOURCE = [
  line('const normalize = '), main.slice(main.indexOf('const normalize = ')).split('\n').slice(1, 3).join('\n'),
  block('const CATEGORIES = [', '['), ';',
  line('const reEscape = '),
  block('function wordsPattern(words)'),
  line('const categoryValues = '), line('const ANY_CATEGORY = '),
  line('const titleKey = '),
  block('const THEMES = [', '['), ';',
  line('const ROW = '), line('const collectionsCache = '), line('const collectionsKey = '),
  block('function madePlaylists('),
  block('function tracksFor(categoryIds, words, n)'),
].join('\n');

// The app's functions over [allTracks], with normalize counted
function app(allTracks) {
  const counter = { n: 0 };
  const make = new Function('allTracks', 'counter', `
    const lib = { hidden: new Set() };
    const visible = (list) => list;
    const seededShuffle = (list) => list;
    const todaySeed = () => 1;
    const uniqueById = (list) => { const seen = new Set(); return list.filter((t) => !seen.has(t.id) && seen.add(t.id)); };
    ${SOURCE.replace('const normalize = (s) =>', 'const normalize = (s) => (counter.n++, 0) ||')}
    return { madePlaylists, tracksFor, THEMES, CATEGORIES, normalize };`);
  return { ...make(allTracks, counter), counter };
}

// The rules as they were (before titles were normalised once)
function before(allTracks, { THEMES, CATEGORIES, normalize }) {
  const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordPattern = (word) => {
    const w = normalize(word);
    const forms = [reEscape(w)];
    if (w.startsWith('ال') && w.length > 3) forms.push(reEscape(`ل${w.slice(2)}`));
    return new RegExp(`(?:^|[\\s\\p{P}])(?:و|ف|ب|ك|ل|يا)?(?:${forms.join('|')})(?=$|[\\s\\p{P}])`, 'u');
  };
  const categoryOf = (t) => CATEGORIES.find((c) => c.values.includes(t.category));
  const lists = [];
  for (const [title, catIds = [], words = []] of THEMES) {
    if (lists.length >= 15) break;
    const cats = catIds.map((id) => CATEGORIES.find((c) => c.id === id)).filter(Boolean);
    const inCats = (t) => !cats.length || cats.some((c) => c.values.includes(t.category));
    const patterns = words.map(wordPattern);
    const list = (words.length ? allTracks.filter((t) => (inCats(t) || !categoryOf(t)) && patterns.some((p) => p.test(normalize(t.title)))) : allTracks.filter(inCats))
      .sort((a, b) => b.listens - a.listens).slice(0, 50);
    if (list.length >= 8) lists.push({ title, tracks: list });
  }
  const tracksFor = (categoryIds, words) => {
    const cats = categoryIds.map((id) => CATEGORIES.find((c) => c.id === id)).filter(Boolean);
    const inCats = (t) => cats.some((c) => c.values.includes(t.category));
    const patterns = words.map(wordPattern);
    return allTracks.filter((t) => (inCats(t) || !categoryOf(t)) && patterns.some((p) => p.test(normalize(t.title)))).sort((a, b) => b.listens - a.listens);
  };
  return { lists, tracksFor };
}

// A library of [n] tracks whose titles mix the themes' words with و/ل/ب before
// them, diacritics, أ/ا and ة/ه spellings, words inside other words, and
// categories of every kind (stored values, Arabic ones, unknown and none)
function library(n) {
  const words = ['الحسين', 'حسين', 'كربلاء', 'العباس', 'أبو الفضل', 'الزهراء', 'فاطمة', 'زينب', 'المهدي', 'الغدير', 'رمضان', 'الرضا', 'الكاظم', 'الأكبر', 'النبي', 'محمد', 'يا علي', 'حيدر', 'الأربعين', 'زوار'];
  const forms = [(w) => w, (w) => `و${w}`, (w) => `ل${w.replace(/^ال/, '')}`, (w) => `ب${w}`, (w) => `${w}ي`, (w) => w.replace('ا', 'أ'), (w) => w.replace('ة', 'ه'), (w) => w.replace(/(.)/, '$1َ')];
  const cats = ['latmiya', 'hussainiya_poems', 'naei', 'نعي', 'muwalid', 'dua', 'nasheed', 'quran', 'ziyarat', 'lectures', 'variety', 'شيء آخر', ''];
  let seed = 7;
  const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; };
  return Array.from({ length: n }, (_, i) => {
    const w = words[rnd(words.length)];
    const title = [['قصيدة', 'يا', 'سلام على', ''][rnd(4)], forms[rnd(forms.length)](w), ['', '، الجزء ٢', '(نعي)', 'ليلة'][rnd(4)]].join(' ').trim();
    return { id: String(i + 1), title, category: cats[rnd(cats.length)], listens: rnd(5000) };
  });
}

const ids = (lists) => lists.map((l) => [l.title, l.tracks.map((t) => t.id)]);

test('the home playlists are the same lists, in the same order, as before', () => {
  const tracks = library(6000);
  const a = app(tracks);
  const got = a.madePlaylists();
  assert.ok(got.length >= 8, `lists made: ${got.length}`);
  assert.deepEqual(ids(got), ids(before(tracks, app(tracks)).lists));
});

test('a time\'s tracks (tracksFor) are the same as before, words or none', () => {
  const tracks = library(3000);
  const a = app(tracks);
  const old = before(tracks, app(tracks));
  for (const [cats, words] of [[['hussainiya', 'naei'], ['عاشوراء', 'محرم', 'الحسين', 'كربلاء']], [['muwalid'], ['الغدير']], [['dua'], []], [[], ['المهدي', 'القائم']]]) {
    const want = old.tracksFor(cats, words).slice(0, 30).map((t) => t.id);
    const got = a.tracksFor(cats, words, 30).map((t) => t.id);
    // tracksFor tops up with the rest of the categories; its matched ones come first, as before
    assert.deepEqual(got.slice(0, want.length), want, `${cats} / ${words}`);
  }
});

test('worked out a few themes at a time (the home drawn in slices), the same lists', () => {
  const tracks = library(6000);
  const a = app(tracks);
  let calls = 0;
  let lists;
  // no time at all: still one theme per call, so it always gets there
  while (!(lists = a.madePlaylists(0))) calls++;
  assert.ok(calls > 5, `calls: ${calls}`);
  assert.deepEqual(ids(lists), ids(app(tracks).madePlaylists()));
  // done: kept, whatever the time
  assert.equal(a.madePlaylists(0), lists);
});

test('each title is normalised once, not once for every word of every list', () => {
  const tracks = library(6000);
  const a = app(tracks);
  a.madePlaylists();
  const words = a.THEMES.reduce((n, [, , w = []]) => n + w.length, 0);
  // one for each title, one for each theme word (the patterns), nothing more
  assert.ok(a.counter.n <= tracks.length + words, `normalize ran ${a.counter.n} times for ${tracks.length} tracks`);
  // drawn again (same library): nothing worked out again
  const n = a.counter.n;
  a.madePlaylists();
  assert.equal(a.counter.n, n);
  // as it was: hundreds of thousands
  const old = app(tracks);
  before(tracks, old);
  assert.ok(old.counter.n > 20 * tracks.length, `before: ${old.counter.n}`);
});
