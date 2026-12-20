// The small copies of our covers (src/cover_sizes.js): the smallest copy as
// wide as the cover is drawn, and 192/384 → 640 → the cover as stored when
// one is not made yet. npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterSmallFailed, smallCover } from '../src/cover_sizes.js';

const cover = (name) => `https://soutalahzan.com/covers/${name}.jpg`;
const copy = (size, name) => `https://soutalahzan.com/thumbs/${size}/covers/${name}.jpg?v=1`;

test('the smallest copy as wide as the cover is drawn', () => {
  assert.equal(smallCover(cover('a'), 112), copy(192, 'a'));
  assert.equal(smallCover(cover('a'), 192), copy(192, 'a'));
  assert.equal(smallCover(cover('a'), 193), copy(384, 'a'));
  assert.equal(smallCover(cover('a'), 384), copy(384, 'a'));
  assert.equal(smallCover(cover('a'), 570), copy(640, 'a'));
  assert.equal(smallCover(cover('a'), 640), copy(640, 'a'));
});

test('no copy: wider than 640, not our cover, already a copy, or resized', () => {
  assert.equal(smallCover(cover('a'), 641), null);
  assert.equal(smallCover('https://images.unsplash.com/photo-1?w=800', 112), null);
  assert.equal(smallCover(copy(640, 'a'), 112), null);
  assert.equal(smallCover('https://soutalahzan.com/cdn-cgi/image/width=96/https://soutalahzan.com/covers/a.jpg', 112), null);
  assert.equal(smallCover('not a link', 112), null);
  assert.equal(smallCover(cover('a'), NaN), null);
});

test('an Arabic name is asked for encoded, as stored', () => {
  assert.equal(smallCover('https://soutalahzan.com/covers/يا حسين.jpg', 112),
    'https://soutalahzan.com/thumbs/192/covers/%D9%8A%D8%A7%20%D8%AD%D8%B3%D9%8A%D9%86.jpg?v=1');
});

test('a small copy not made yet falls to the 640 one, then to the cover', () => {
  assert.equal(afterSmallFailed(copy(192, 'new')), copy(640, 'new'));
  // From then on this visit, every size of it asks for the 640 copy
  assert.equal(smallCover(cover('new'), 112), copy(640, 'new'));
  assert.equal(smallCover(cover('new'), 300), copy(640, 'new'));
  assert.equal(afterSmallFailed(copy(640, 'new')), cover('new'));
  // No copy of it at all yet: asked for as stored
  assert.equal(smallCover(cover('new'), 112), null);
  // Others keep their small copies
  assert.equal(smallCover(cover('old'), 112), copy(192, 'old'));
});

test('a 384 copy not made yet falls to the 640 one too', () => {
  assert.equal(afterSmallFailed(copy(384, 'mid')), copy(640, 'mid'));
  assert.equal(smallCover(cover('mid'), 300), copy(640, 'mid'));
});

test('anything else is not a small copy', () => {
  assert.equal(afterSmallFailed(cover('a')), null);
  assert.equal(afterSmallFailed('https://soutalahzan.com/cdn-cgi/image/width=96/https://soutalahzan.com/covers/a.jpg'), null);
  assert.equal(afterSmallFailed(''), null);
  assert.equal(afterSmallFailed(null), null);
});
