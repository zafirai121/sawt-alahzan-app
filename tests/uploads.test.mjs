// What the upload page reads from a file: its title, reciter and category, as a
// person would (the same cases as the phone app's TrackGuessTest). npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixTag, cleanTitle, guess, category, dbCategory, duration, checkReciter, reciterSuggestions, reciterProblem, sameRecording, copyIn, reciterIdFor } from '../src/uploads.js';

const r = (name, count = 40) => ({ name, count });
const library = [r('باسم الكربلائي', 300), r('سيد فاقد الموسوي', 120), r('علي الدلفي', 90), r('حسين فيصل', 60), r('علي', 2)];
const english = { 'basim karbalaei': 'باسم الكربلائي' };
const translate = (n) => english[n.toLowerCase().trim()] || n;
const g = (file, { title = null, artist = null, album = null, genre = null } = {}) =>
  guess(file, title && fixTag(title), artist && fixTag(artist), album, genre, library, translate);

test('Arabic tags written in the Windows code page', () => {
  // "باسم الكربلائي" saved by an old tag editor, read back as Latin letters
  const bytes = [0xC8, 0xC7, 0xD3, 0xE3, 0x20, 0xC7, 0xE1, 0xDF, 0xD1, 0xC8, 0xE1, 0xC7, 0xC6, 0xED];
  assert.equal(fixTag(String.fromCharCode(...bytes)), 'باسم الكربلائي');
  assert.equal(fixTag('Café'), 'Café');
  assert.equal(fixTag('  يا حسين\u0000'), 'يا حسين');
});

test('file names cleaned', () => {
  assert.equal(cleanTitle('01 - يا حسين (Official Video) www.example.com.mp3'), 'يا حسين');
  assert.equal(cleanTitle('منو_اليسند [حصرياً 2024].m4a'), 'منو اليسند');
  assert.equal(cleanTitle('14 صفر.mp3'), '14 صفر');
});

test('reciter and title from the file name', () => {
  assert.deepEqual(g('باسم الكربلائي - يا حسين.mp3'), { title: 'يا حسين', reciter: 'باسم الكربلائي', category: 'hussainiya', fromTags: false });
  assert.deepEqual(g('يا زهراء - سيد فاقد الموسوي.mp3'), { title: 'يا زهراء', reciter: 'سيد فاقد الموسوي', category: 'hussainiya', fromTags: false });
  assert.equal(g('الملا باسم الكربلائى - ذبحوك.mp3').reciter, 'باسم الكربلائي');
  // A reciter new to the library, marked by "الرادود" (left out of their name)
  assert.deepEqual(g('الرادود حيدر العطار - لبيك.mp3'), { title: 'لبيك', reciter: 'حيدر العطار', category: 'hussainiya', fromTags: false });
});

test('tags first', () => {
  assert.deepEqual(g('AUD-20240101-WA0012.mp3', { title: 'منو اليسند', artist: 'الرادود باسم الكربلائي' }),
    { title: 'منو اليسند', reciter: 'باسم الكربلائي', category: 'hussainiya', fromTags: true });
  assert.deepEqual(g('PTT-20240301.ogg', { title: 'حب حيدر - سيد فاقد الموسوي' }),
    { title: 'حب حيدر', reciter: 'سيد فاقد الموسوي', category: 'hussainiya', fromTags: true });
  assert.equal(g('x.mp3', { title: 'يا علي', artist: 'Basim Karbalaei' }).reciter, 'باسم الكربلائي');
  // A one-word name is not taken for "علي الدلفي"
  assert.equal(g('علي.mp3').reciter, '');
});

test('nothing to read leaves it to them', () => {
  assert.deepEqual(g('AUD-20240101-WA0012.mp3'), { title: '', reciter: '', category: 'hussainiya', fromTags: false });
  assert.equal(g('rec.mp3', { artist: 'Unknown Artist' }).reciter, '');
});

test('category from its words', () => {
  assert.equal(category('مولد الإمام علي'), 'muwalid');
  assert.equal(category('أفراح الغدير'), 'muwalid');
  assert.equal(category('دعاء كميل'), 'dua');
  assert.equal(category('زيارة عاشوراء'), 'ziyarat');
  assert.equal(category('سورة يس'), 'quran');
  assert.equal(category('نعي الزهراء'), 'naei');
  // The wedding of al-Qasim is a Muharram poem
  assert.equal(category('عرس القاسم'), 'hussainiya');
  assert.equal(category('يا حسين'), 'hussainiya');
  assert.equal(dbCategory('hussainiya'), 'hussainiya_poems');
  // A lecture is filed under «محاضرات», its own category (as the website files it)
  assert.equal(category('محاضرة عن الإمام الحسين'), 'lectures');
  assert.equal(dbCategory('lectures'), 'lectures');
});

test('a reciter is chosen, not written again', () => {
  const c = (typed) => checkReciter(typed, library, translate);
  assert.deepEqual(c('باسم الكربلائي'), { kind: 'known', reciters: [library[0]] });
  // The same name written otherwise: chosen from the library, never a second page
  assert.deepEqual(c('الرادود باسم الكربلائى'), { kind: 'same', reciters: [library[0]] });
  assert.deepEqual(c('فاقد الموسوي'), { kind: 'same', reciters: [library[1]] });
  assert.deepEqual(c('حسين الفيصل'), { kind: 'same', reciters: [library[3]] });
  assert.deepEqual(c('Basim Karbalaei'), { kind: 'same', reciters: [library[0]] });
  // A letter apart, or begun: offered
  assert.deepEqual(c('علي الدلفى ي'), { kind: 'like', reciters: [library[2]] });
  assert.deepEqual(c('باسم الكربلاني'), { kind: 'like', reciters: [library[0]] });
  assert.deepEqual(c('علي الدل'), { kind: 'like', reciters: [library[2]] });
  // Someone else
  assert.deepEqual(c('حيدر العطار'), { kind: 'new', reciters: [] });
  assert.deepEqual(c('  '), { kind: 'empty', reciters: [] });
  // What stops the sending: the same one until chosen; one like it until chosen or confirmed as new
  assert.match(reciterProblem(c('فاقد الموسوي'), 'فاقد الموسوي', null), /سيد فاقد الموسوي/);
  assert.match(reciterProblem(c('باسم الكربلاني'), 'باسم الكربلاني', null), /هل تقصد/);
  assert.equal(reciterProblem(c('باسم الكربلاني'), 'باسم الكربلاني ', 'باسم الكربلاني'), null);
  assert.equal(reciterProblem(c('حيدر العطار'), 'حيدر العطار', null), null);
});

test('names offered while typing', () => {
  assert.deepEqual(reciterSuggestions('باسم', library), [library[0]]);
  assert.deepEqual(reciterSuggestions('الدلفى', library), [library[2]]);
  assert.deepEqual(reciterSuggestions('ب', library), []);
  assert.deepEqual(reciterSuggestions('علي الدلفي', library), []);
});

test('lengths', () => {
  assert.equal(duration(125000), '2:05');
  assert.equal(duration(3725000), '1:02:05');
  assert.equal(duration(null), '0:00');
});

test('library titles shown without their reciter\'s name', async () => {
  const { shownTitle, withoutReciter, cleanText } = await import('../src/uploads.js');
  const b = 'باسم الكربلائي';
  assert.equal(shownTitle('يا حسين - باسم الكربلائي', b), 'يا حسين');
  assert.equal(shownTitle('باسم الكربلائي - يا حسين', b), 'يا حسين');
  assert.equal(shownTitle('باسم الكربلائي | يا حسين', b), 'يا حسين');
  assert.equal(shownTitle('يا حسين الرادود باسم الكربلائي', b), 'يا حسين');
  assert.equal(shownTitle('يا حسين - الرادود الحسيني باسم الكربلائي', b), 'يا حسين');
  assert.equal(shownTitle('يا حسين (بصوت الملا باسم الكربلائى)', b), 'يا حسين');
  assert.equal(shownTitle('يا حسين - (باسم الكربلائي)', b), 'يا حسين');
  assert.equal(shownTitle('(باسم الكربلائي - يا حسين)', b), 'يا حسين');
  assert.equal(shownTitle('قصيدة يا حسين - باسم الكربلائي - محرم 1445', b), 'قصيدة يا حسين - محرم 1445');
  assert.equal(shownTitle('لطمية لباسم الكربلائي', b), 'لطمية');
  assert.equal(shownTitle('يا زهراء ـ السيد فاقد الموسوي', 'سيد فاقد الموسوي'), 'يا زهراء');
  assert.equal(shownTitle('Ya Hussain - Basim Karbalaei', b, 'basim_karbalaei'), 'Ya Hussain');
  // Left as they are: the title is the name alone, or the name and a year;
  // a one-word name; another reciter's name; a title with nothing to take
  assert.equal(shownTitle('باسم الكربلائي', b), 'باسم الكربلائي');
  assert.equal(shownTitle('باسم الكربلائي 2023', b), 'باسم الكربلائي 2023');
  assert.equal(shownTitle('يا حسين', 'حسين'), 'يا حسين');
  assert.equal(shownTitle('يا حسين - علي الدلفي', b), 'يا حسين - علي الدلفي');
  assert.equal(shownTitle('العزاء الحسيني يا باسم', b), 'العزاء الحسيني يا باسم');
  assert.equal(withoutReciter('يا حسين', ''), 'يا حسين');
  // Cleaned: what can't be read, file names and junk
  assert.equal(cleanText('يا حسين￼�\u0007  الشهيد'), 'يا حسين الشهيد');
  assert.equal(shownTitle('01 - يا حسين (Official Video).mp3￼', b), 'يا حسين');
  assert.equal(shownTitle('منو_اليسند - باسم_الكربلائي', b), 'منو اليسند');
  assert.equal(shownTitle('  ', b), '');
});

test('sameRecordingWithinFiveSecondsOrThreePercent', () => {
  assert.equal(sameRecording('11:19', '11:19'), true);
  assert.equal(sameRecording('16:48', '16:47'), true);
  assert.equal(sameRecording('4:00', '4:10'), false);
  assert.equal(sameRecording('1:00:00', '1:01:30'), true);
  assert.equal(sameRecording('0:00', '0:00'), false);
  assert.equal(sameRecording('', '4:00'), false);
});

test('aFileAlreadyInTheLibraryIsFound', () => {
  const waeli = [
    { id: '11784', title: 'تعبتو ابوكم ليش ولدي موكب ائمه البقيع الحسيني 1443ه', duration: '11:19' },
    { id: '11790', title: 'حياك', duration: '11:16' },
    { id: '11800', title: 'صبح جيهم', duration: '7:02' },
  ];
  // The nearest length of theirs
  assert.equal(copyIn('11:19', waeli)?.id, '11784');
  assert.equal(copyIn('9:30', waeli), null);
  assert.equal(copyIn('0:00', waeli), null);
});

test('the reciter goes up with their id when they are in the reciters table', () => {
  // As main.js builds them: a row of the table (its id as text), or a name only seen on tracks (none)
  const byName = new Map([
    ['باسم الكربلائي', { name: 'باسم الكربلائي', dbId: '12' }],
    ['رادود جديد', { name: 'رادود جديد', dbId: null }],
    ['معرّف تالف', { name: 'معرّف تالف', dbId: 'x' }],
  ]);
  assert.equal(reciterIdFor('باسم الكربلائي', byName), 12);
  assert.equal(reciterIdFor('  باسم الكربلائي ', byName), 12, 'as typed, with spaces around');
  assert.equal(reciterIdFor('رادود جديد', byName), null, 'not in the table: left to the database');
  assert.equal(reciterIdFor('معرّف تالف', byName), null);
  assert.equal(reciterIdFor('غير موجود', byName), null);
  assert.equal(reciterIdFor('', byName), null);
  assert.equal(reciterIdFor('باسم الكربلائي', null), null);
});
