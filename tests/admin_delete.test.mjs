// The owner's two delete buttons (src/admin_delete.js): who is offered them,
// what they read before, what the site's answers say, the request itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  adminPost, emptyPages, followersCount, idsWithout, mayDeletePage, pageConfirmText, pageDeleteError, pageNotDeletable,
  trackConfirmText, trackDeleteError,
} from '../src/admin_delete.js';

const page = (over = {}) => ({ name: 'Haider Al Ebrahimy', dbId: '274', count: 0, ...over });

test('anEmptyPageIsOfferedToTheOwnerOnly', () => {
  assert.equal(mayDeletePage(page(), true), true);
  assert.equal(mayDeletePage(page(), false), false, 'a listener: never');
  assert.equal(mayDeletePage(page({ count: 891 }), true), false, 'a page with tracks');
  assert.equal(mayDeletePage(page({ dbId: null }), true), false, 'a name on tracks only, no page');
  assert.equal(mayDeletePage(page({ name: 'مجهول', dbId: '225' }), true), false, 'the unknown page');
  assert.equal(mayDeletePage(page({ dbId: '225' }), true), false, 'page 225, whatever its name');
  assert.equal(mayDeletePage(page({ name: ' مجهول ', dbId: '300' }), true), false, '«مجهول» under another id');
  assert.equal(mayDeletePage(null, true), false);
});

test('theEmptyPagesListedByName', () => {
  const reciters = [
    page({ name: 'حسینیة شهداء الشمخاني', dbId: '278' }), page(), page({ name: 'مجهول', dbId: '225' }),
    page({ name: 'ميرزا الابراهيمي', dbId: '243', count: 891 }),
  ];
  assert.deepEqual(emptyPages(reciters, true).map((r) => r.dbId).sort(), ['274', '278']);
  assert.deepEqual(emptyPages(reciters, false), []);
});

test('theFollowersAreCountedPlainlyBeforeThePageGoes', () => {
  assert.equal(followersCount(1), 'متابع واحد');
  assert.equal(followersCount(2), 'متابعان');
  assert.equal(followersCount(3), '3 متابعين');
  assert.equal(followersCount(11), '11 متابعاً');
  assert.equal(followersCount(100), '100 متابع');
  const some = pageConfirmText('Haider Al Ebrahimy', 3);
  assert.match(some, /«Haider Al Ebrahimy»/);
  // On a line of its own, the number never apart from its word
  assert.ok(some.split('\n').includes('عدد المتابعين: 3\u00A0متابعين'), some);
  assert.match(some, /ستُحذف متابعاتهم/);
  assert.ok(pageConfirmText('x', 1).replace(/\u00A0/g, ' ').includes('عدد المتابعين: متابع واحد'));
  assert.ok(pageConfirmText('x', 0).split('\n').includes('عدد المتابعين: لا أحد'));
});

test('theTrackIsNamedBeforeItGoes', () => {
  const text = trackConfirmText({ title: 'يا حسين', reciterName: 'باسم الكربلائي' });
  assert.match(text, /«يا حسين» \(باسم الكربلائي\)/);
  assert.match(text, /نهائياً/);
  assert.match(text, /غلافه إن لم يستخدمه مقطع أو رادود آخر/);
});

test('theSitesAnswersAreSaidInArabic', () => {
  assert.equal(trackDeleteError(403), 'الحذف لصاحب التطبيق فقط');
  assert.equal(trackDeleteError(0), 'تعذّر الحذف، تأكد من اتصالك وحاول مجدداً');
  assert.equal(trackDeleteError(502), 'تعذّر الحذف (502)');
  assert.match(pageDeleteError(409, { error: 'followers changed', followers: 4 }), /تغيّر عدد المتابعين إلى 4 متابعين/);
  assert.equal(pageDeleteError(409, { error: 'the page has tracks' }), 'في هذه الصفحة مقاطع، فلم تُحذف');
  assert.equal(pageDeleteError(400, null), 'لا يمكن حذف هذه الصفحة');
  assert.match(pageNotDeletable({ empty: false }), /مقاطع/);
  assert.equal(pageNotDeletable({ empty: true, deletable: false }), 'لا يمكن حذف هذه الصفحة');
});

test('theRequestCarriesTheSessionAndNothingElse', async () => {
  const sent = [];
  const fake = async (url, init) => { sent.push({ url, init }); return Response.json({ deleted: 7 }); };
  const res = await adminPost('https://web.soutalahzan.com', '/api/admin/delete-track', { id: 7 }, 'tok', fake);
  assert.deepEqual(res, { ok: true, status: 200, body: { deleted: 7 } });
  assert.equal(sent[0].url, 'https://web.soutalahzan.com/api/admin/delete-track');
  assert.equal(sent[0].init.method, 'POST');
  assert.equal(sent[0].init.headers.authorization, 'Bearer tok');
  assert.equal(sent[0].init.body, '{"id":7}');
  const down = await adminPost('https://x', '/p', {}, 't', async () => { throw new TypeError('offline'); });
  assert.deepEqual(down, { ok: false, status: 0, body: null });
  const refused = await adminPost('https://x', '/p', {}, 't', async () => new Response('nope', { status: 403 }));
  assert.deepEqual(refused, { ok: false, status: 403, body: null });
});

test('aListLosesOnlyTheDeletedTrack', () => {
  assert.deepEqual(idsWithout(['7', '70', '8'], '7'), ['70', '8']);
  assert.deepEqual(idsWithout(new Set(['7', '8']), 7), ['8']);
  assert.equal(idsWithout(['8'], '7'), null, 'not in it: unchanged');
});

test('theAppOffersBothOnlyToTheOwnerAndAsksFirst', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(isAdmin\) sheetItem\(box, 'trash', 'حذف المقطع نهائياً', then\(\(\) => confirmDeleteTrack\(track\)\)/);
  assert.match(main, /if \(fullyLoaded && mayDeletePage\(r, isAdmin\)\) item\('trash', 'حذف صفحة الرادود', \(\) => confirmDeletePage\(r\)/);
  // The admin flag comes from the server's reading of the account (app_metadata), not from what the account says of itself
  assert.match(main, /isAdmin = fresh\?\.user\?\.app_metadata\?\.role === 'admin'/);
  assert.doesNotMatch(main, /user_metadata\?\.role/);
  // Each delete asked once more, then sent; the page's followers asked of the site first
  assert.match(main, /function confirmDeleteTrack[\s\S]*?openConfirm\(\{[\s\S]*?onConfirm: \(\) => deleteTrackForGood\(track\)/);
  assert.match(main, /action: 'empty-check'[\s\S]*?openConfirm\(\{[\s\S]*?pageConfirmText\(r\.name, followers\)[\s\S]*?deletePageForGood\(r, followers\)/);
  assert.match(main, /action: 'delete-empty', id: Number\(r\.dbId\), followers \}/);
});
