import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryCounts } from '../src/category_counts.js';

const CATS = [
  { id: 'a', values: ['x', 'y'] },
  { id: 'b', values: ['y'] },
  { id: 'c', values: ['z', 'z'] }, // a value listed twice is still one
  { id: 'd', values: ['none'] },
];

// The old way: one filter per category
const old = (tracks, cats) => new Map(cats.map((c) => { const inCat = tracks.filter((t) => c.values.includes(t.category)); return [c, { count: inCat.length, first: inCat[0] || null }]; }));

test('the same counts and first tracks as one filter per category', () => {
  const tracks = Array.from({ length: 5000 }, (_, i) => ({ id: i, category: ['x', 'y', 'z', 'w', undefined, ''][(i * 7) % 6] }));
  const got = categoryCounts(tracks, CATS);
  const want = old(tracks, CATS);
  for (const c of CATS) {
    assert.equal(got.get(c).count, want.get(c).count, c.id);
    assert.equal(got.get(c).first, want.get(c).first, c.id);
  }
  assert.equal(got.get(CATS[3]).count, 0);
  assert.equal(got.get(CATS[3]).first, null);
});

test('an empty library: every category at nought', () => {
  const got = categoryCounts([], CATS);
  assert.deepEqual([...got.values()].map((c) => c.count), [0, 0, 0, 0]);
});
