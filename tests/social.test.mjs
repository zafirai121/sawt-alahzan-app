// A track's listeners' side as the page shows it (src/social.js): who uploaded it,
// the counts under the player's buttons, the dates, and the comments. npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_COMMENT, SOME_LISTENER, cleanName, commentAvatar, commentBody, commentTime, mayBeListeners, readSocial, smallCount,
  socialError, uploadDate, uploaderName,
} from '../src/social.js';

test('track_social read: a listener\'s track, the library\'s own, an answer missing', () => {
  assert.deepEqual(readSocial({ by_user: true, uploader: 'أحمد', likes: 3, comments: 12, liked: true }),
    { byUser: true, uploader: 'أحمد', likes: 3, comments: 12, liked: true });
  // The library's own: no name, even if one came
  assert.deepEqual(readSocial({ by_user: false, uploader: 'المدير', likes: 0, comments: 0, liked: false }),
    { byUser: false, uploader: null, likes: 0, comments: 0, liked: false });
  assert.deepEqual(readSocial(null), { byUser: false, uploader: null, likes: 0, comments: 0, liked: false });
  // Counts as whole numbers, never below 0; "liked" only when it says true
  assert.deepEqual(readSocial({ by_user: 'true', likes: '7', comments: -2, liked: 'yes' }),
    { byUser: false, uploader: null, likes: 7, comments: 0, liked: false });
});

test('"رفع بواسطة": their name, «أحد المستمعين» without one, nothing for the library\'s tracks', () => {
  assert.equal(uploaderName(readSocial({ by_user: true, uploader: 'أحمد علي' })), 'أحمد علي');
  assert.equal(uploaderName(readSocial({ by_user: true, uploader: null })), SOME_LISTENER);
  assert.equal(uploaderName(readSocial({ by_user: true, uploader: '   ' })), SOME_LISTENER);
  assert.equal(SOME_LISTENER, 'أحد المستمعين');
  assert.equal(uploaderName(readSocial({ by_user: false, uploader: 'x' })), null);
  assert.equal(uploaderName(null), null);
});

test('a name is never an address, nor turns the line around, and long ones are cut', () => {
  assert.equal(cleanName('a.person@mail.com'), null, 'an e-mail address is not shown');
  assert.equal(cleanName('اسم@بريد'), null);
  assert.equal(cleanName('  أحمد \n  علي  '), 'أحمد علي', 'one line, single spaces');
  assert.equal(cleanName('علي‮الموسوي‏'), 'عليالموسوي', 'no direction marks');
  assert.equal(cleanName('John Smith'), 'John Smith');
  const long = cleanName('ح'.repeat(60));
  assert.equal([...long].length, 41);
  assert.ok(long.endsWith('…'));
  assert.equal(cleanName(''), null);
  assert.equal(cleanName(42), null);
});

test('the counts under the like and comments: none for 0, short past a thousand', () => {
  assert.equal(smallCount(0), '');
  assert.equal(smallCount(null), '');
  assert.equal(smallCount(-3), '');
  assert.equal(smallCount(1), '1');
  assert.equal(smallCount(999), '999');
  // The number and its word kept together (a no-break space), as the listens' counts
  assert.equal(smallCount(1200), '1.2\u00a0ألف');
  assert.equal(smallCount(25600), '25.6\u00a0ألف');
  assert.equal(smallCount(1500000), '1.5\u00a0مليون');
});

test('the day a track went up, in the Gregorian calendar with Western digits', () => {
  assert.match(uploadDate('2026-05-15T12:00:00Z'), /^15 مايو 2026$/);
  assert.match(uploadDate('2026-12-13T12:00:00+00:00'), /^13 ديسمبر 2026$/);
  assert.equal(uploadDate(''), '');
  assert.equal(uploadDate(undefined), '');
  assert.equal(uploadDate('not a date'), '');
});

test('when a comment was written', () => {
  const now = Date.parse('2026-12-14T12:00:00Z');
  assert.equal(commentTime('2026-12-14T11:59:30Z', now), 'الآن');
  assert.equal(commentTime('2026-12-14T11:55:00Z', now), 'قبل 5 دقائق');
  assert.equal(commentTime('2026-12-14T09:00:00Z', now), 'قبل 3 ساعات');
  assert.equal(commentTime('2026-12-13T10:00:00Z', now), 'أمس');
  assert.equal(commentTime('2026-12-10T10:00:00Z', now), 'قبل 4 أيام');
  assert.equal(commentTime('2026-11-03T10:00:00Z', now), '3 نوفمبر', 'this year: the day and month');
  assert.equal(commentTime('2025-11-03T10:00:00Z', now), '3 نوفمبر 2025', 'another year: with it');
  assert.equal(commentTime('2026-12-14T12:00:05Z', now), 'الآن', 'a clock a little ahead');
  assert.equal(commentTime('', now), '');
});

test('a comment as it is sent: trimmed, 1 to 500 characters', () => {
  assert.equal(commentBody('  السلام عليكم  '), 'السلام عليكم');
  assert.equal(commentBody('سطر\r\nسطر'), 'سطر\nسطر');
  assert.equal(commentBody('أ\n\n\n\n\nب'), 'أ\n\nب', 'empty lines kept to one');
  assert.equal(commentBody('   '), null);
  assert.equal(commentBody(null), null);
  assert.equal(commentBody('ح'.repeat(MAX_COMMENT)), 'ح'.repeat(MAX_COMMENT));
  assert.equal(commentBody('ح'.repeat(MAX_COMMENT + 1)), null);
  // Characters as the database counts them: an emoji is one
  assert.equal(commentBody('🤲'.repeat(MAX_COMMENT)), '🤲'.repeat(MAX_COMMENT));
});

test('what a refusal from the database says', () => {
  assert.equal(socialError({ code: '42501' }), 'سجّل الدخول أولاً');
  assert.equal(socialError({ code: '54000' }), 'أرسلت تعليقات كثيرة، انتظر قليلاً ثم حاول مجدداً');
  assert.match(socialError({ code: '22001' }), /500/);
  assert.equal(socialError({ code: 'P0002' }), 'هذا المقطع لم يعد في المكتبة');
  assert.match(socialError({ message: 'Failed to fetch' }, 'like'), /الإعجاب/);
  assert.match(socialError(null, 'load'), /تحميل التعليقات/);
  assert.match(socialError(undefined, 'delete'), /حذف التعليق/);
  assert.match(socialError(undefined), /إرسال التعليق/);
});

test('whether a line is kept free for "رفع بواسطة" before the answer', () => {
  const staff = new Set(['admin-id']);
  assert.equal(mayBeListeners(null, staff), 'no', 'no uploader: an old track');
  assert.equal(mayBeListeners('admin-id', staff), 'no', 'the library\'s own');
  assert.equal(mayBeListeners('someone', staff), 'maybe');
  assert.equal(mayBeListeners('someone', null), 'maybe');
});

test('a commenter\'s photo: an https address and nothing else', () => {
  assert.equal(commentAvatar('https://lh3.googleusercontent.com/a/abc=s96-c'), 'https://lh3.googleusercontent.com/a/abc=s96-c');
  assert.equal(commentAvatar('  https://x.supabase.co/storage/v1/object/public/avatars/u.jpg '), 'https://x.supabase.co/storage/v1/object/public/avatars/u.jpg');
  assert.equal(commentAvatar('http://example.com/a.png'), null, 'not https');
  assert.equal(commentAvatar('javascript:alert(1)'), null);
  assert.equal(commentAvatar('data:image/svg+xml,<svg/>'), null, 'an initial made here is not a photo');
  assert.equal(commentAvatar('https://x.com/a"onerror="x'), null, 'nothing that could leave the attribute');
  assert.equal(commentAvatar('https://x.com/a b.png'), null);
  assert.equal(commentAvatar(`https://x.com/${'a'.repeat(1000)}`), null, 'too long');
  assert.equal(commentAvatar(null), null);
  assert.equal(commentAvatar(undefined), null, 'a database without the photos yet');
});
