// The app in a real browser against a stand-in Supabase and site (mock.cjs):
// signing in and out, switching accounts, the library loading on a bad
// connection, the player. Each test starts with a fresh browser profile.
//   npm run build && npm run test:e2e [T02,T06...]
const { spawn } = require('node:child_process');
const L = require('./lib.cjs');
const results = [];
const only = process.argv[2] ? process.argv[2].split(',') : null;

async function test(id, title, fn) {
  if (only && !only.some((o) => id.startsWith(o))) return;
  const browser = await L.launch();
  const checks = [];
  const expect = (ok, what, detail) => { checks.push({ ok: !!ok, what, detail }); };
  let status = 'passed', error = null;
  try { await fn({ browser, expect }); } catch (e) { status = 'error'; error = e.stack || String(e); }
  if (status !== 'error' && checks.some((c) => !c.ok)) status = 'failed';
  await browser.close();
  results.push({ id, title, status, checks, error });
  console.log(`\n[${status.toUpperCase()}] ${id} ${title}`);
  checks.forEach((c) => console.log(`   ${c.ok ? '✓' : '✗'} ${c.what}${c.detail !== undefined ? `  → ${typeof c.detail === 'string' ? c.detail : JSON.stringify(c.detail)}` : ''}`));
  if (error) console.log('   ERROR', error.split('\n').slice(0, 4).join('\n   '));
}
const realErrors = (page) => page.errors.filter((e) => !/ERR_FAILED|ERR_ABORTED|ERR_NAME_NOT_RESOLVED/.test(e));
const favGets = (mock, who) => mock.log.filter((e) => e.path === '/rest/v1/favorites' && e.method === 'GET' && e.user === L.USERS[who].email);

// A track from the search, by its exact title, into the player
async function playTitle(page, title) {
  await L.search(page, title);
  await page.evaluate((title) => {
    const row = [...document.querySelectorAll('.track-item.sp-row:not(.sp-suggestion)')]
      .find((r) => r.offsetParent && r.querySelector('.track-title')?.textContent.trim() === title);
    (row.querySelector('.track-info') || row).click();
  }, title);
  await L.until(async () => (await L.miniPlayer(page)).title === title);
}
async function openPlayer(page) {
  await page.click('#mp-title');
  await L.until(() => page.evaluate(() => document.getElementById('full-player-view').classList.contains('open')));
}
const playerSocial = (page) => page.evaluate(() => {
  const thumb = document.getElementById('fp-thumb-btn');
  return {
    likes: document.getElementById('fp-thumb-count').textContent,
    comments: document.getElementById('fp-comments-count').textContent,
    liked: thumb.getAttribute('aria-pressed') === 'true' && thumb.classList.contains('liked'),
  };
});
const rpcCalls = (mock, name) => mock.log.filter((e) => e.path === `/rest/v1/rpc/${name}`);
const commentItems = (page) => page.evaluate(() => [...document.querySelectorAll('#cm-list .cm-item')].map((c) => ({
  author: c.querySelector('.cm-meta [dir="auto"]')?.textContent || '',
  body: c.querySelector('.cm-body')?.textContent || '',
  canDelete: !!c.querySelector('.cm-delete'),
  // the picture beside the name: the account's photo (loaded), the name's initial, or a figure
  pic: (() => {
    const p = c.querySelector('.cm-avatar');
    if (!p) return 'missing';
    if (p.tagName !== 'IMG') return 'figure';
    if (p.dataset.photo === '1') return p.complete && p.naturalWidth > 0 ? 'photo' : 'loading';
    return p.src.startsWith('data:image/svg') ? 'initial' : 'other';
  })(),
})));
async function openComments(page) {
  await page.click('#fp-comments-btn');
  await L.until(() => page.locator('#cm-list .cm-item').count());
}
// A little WAV file to upload (silence)
function wavFile(seconds = 1) {
  const n = 8000 * seconds * 2, b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}

async function playFirstLiked(page) {
  await page.evaluate(() => window.openLikesPage());
  await L.until(() => page.locator('#page-view .track-item').count());
  await page.locator('#page-view .track-item .track-info').first().click();
  await L.until(async () => (await L.miniPlayer(page)).shown);
}

// The built app (dist), served as GitHub Pages serves it
async function startServer() {
  if (await fetch(L.APP).then((r) => r.ok, () => false)) return null;
  const root = `${__dirname}/../..`;
  const server = spawn(process.execPath, [`${root}/node_modules/vite/bin/vite.js`, 'preview', '--port', '4173', '--strictPort'], { cwd: root, stdio: 'ignore' });
  await L.until(() => fetch(L.APP).then((r) => r.ok, () => false), 15000, 200);
  return server;
}

(async () => {
  const server = await startServer();
  await test('T01', 'Guest: the app loads and the whole library (3 pages) is searchable', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.boot(page, mock);
    await L.until(() => L.pageReqs(mock).length >= 3);
    await L.sleep(500);
    expect(L.pageReqs(mock).length === 3, 'three track pages requested', L.pageReqs(mock).length);
    const r = await L.search(page, 'قصيدة الصفحة الأخيرة');
    expect(r.includes('رادود 8'), 'a track from the last page is found');
    const st = await L.profileStats(page);
    expect(st.name === 'ضيف' && !st.logoutShown, 'guest profile shown', st);
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T02', 'Google sign-in A → sign out → Google sign-in B: nothing of A shows for B', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.boot(page, mock);
    // Back from Google as A (the implicit-flow redirect)
    await L.googleReturn(page, mock, 'A');
    await L.until(() => favGets(mock, 'A').length);
    await L.sleep(600);
    let st = await L.profileStats(page);
    expect(st.name === 'اسم أ' && st.email === 'a@test.local', 'A signed in, A\'s name', st);
    expect(st.likes === '2' && st.playlists === '1', 'A\'s cloud likes and playlist loaded', st);
    let lib = await L.libraryText(page);
    expect(lib.includes('قائمة أ الخاصة'), 'A\'s playlist in the library');
    // A listens to a track and likes another from the mini player
    await playFirstLiked(page);
    const mpA = await L.miniPlayer(page);
    await L.sleep(500);
    await page.click('#mp-like-btn');
    await L.sleep(500);
    const likePost = mock.log.find((e) => e.path === '/rest/v1/favorites' && (e.method === 'POST' || e.method === 'DELETE'));
    expect(likePost && likePost.user === 'a@test.local', 'like change sent under A\'s token', likePost && { method: likePost.method, user: likePost.user, body: likePost.body });
    const keysA = (await L.lsKeys(page)).filter((k) => k.endsWith(`@${L.USERS.A.id}`));
    expect(keysA.some((k) => k.startsWith('sawt_history@')) && keysA.some((k) => k.startsWith('sawt_last@')), 'A\'s listening kept under A\'s keys', keysA);

    // (the same account: its home drawn again off screen, then put in its place)
    await page.evaluate(() => window.goHome());
    await L.until(() => page.evaluate(() => document.getElementById('home-view').innerText.includes('تم الاستماع إليه مؤخراً')));
    const homeA = await page.evaluate(() => document.getElementById('home-view').innerText);
    expect(homeA.includes('تم الاستماع إليه مؤخراً'), 'A\'s home has its recently played section');
    // Sign out from the account screen
    await L.logout(page);
    await L.until(() => mock.log.some((e) => e.path === '/auth/v1/logout'));
    await L.sleep(600);
    const lo = mock.log.find((e) => e.path === '/auth/v1/logout');
    expect(lo && /scope=local/.test(lo.query), 'sign-out ends only this browser\'s session (scope=local)', lo && lo.query);
    const keysAfter = await L.lsKeys(page);
    expect(!keysAfter.some((k) => /^sb-.*-auth-token$/.test(k)), 'session token removed from storage');
    expect(keysAfter.filter((k) => k.endsWith(`@${L.USERS.A.id}`)).length === keysA.length, 'A\'s own data kept on the device (not deleted)', keysAfter.filter((k) => k.endsWith(`@${L.USERS.A.id}`)));
    const mpOut = await L.miniPlayer(page);
    expect(!mpOut.shown, 'A\'s track gone from the player', mpOut);
    // (close the sign-in sheet doLogout opened)
    await page.evaluate(() => window.skipAuth && window.skipAuth());
    st = await L.profileStats(page);
    expect(st.name === 'ضيف' && st.likes === '0' && st.playlists === '0' && st.listened === '0', 'guest state after sign-out', st);
    lib = await L.libraryText(page);
    expect(!lib.includes('قائمة أ الخاصة'), 'A\'s playlist gone from the library');

    // Back from Google as B
    await L.googleReturn(page, mock, 'B');
    await L.until(() => favGets(mock, 'B').length);
    await L.sleep(800);
    st = await L.profileStats(page);
    expect(st.name === 'اسم ب' && st.email === 'b@test.local', 'B signed in, B\'s name', st);
    expect(st.likes === '1' && st.playlists === '1' && st.listened === '0', 'only B\'s likes/playlists/history', st);
    lib = await L.libraryText(page);
    expect(lib.includes('قائمة ب الخاصة') && !lib.includes('قائمة أ الخاصة'), 'B\'s playlist only');
    const mpB = await L.miniPlayer(page);
    expect(!mpB.shown || mpB.title !== mpA.title, 'A\'s last track not in B\'s player', { mpA, mpB });
    const home = await page.evaluate(() => { window.goHome(); return document.getElementById('home-view').innerText; });
    expect(!home.includes('تم الاستماع إليه مؤخراً'), 'no recently played (A\'s) on B\'s home screen');
    const bWrites = mock.log.filter((e) => ['POST', 'DELETE', 'PATCH'].includes(e.method) && e.path.startsWith('/rest/v1/') && !e.path.includes('/rpc/') && e.user === 'b@test.local');
    expect(bWrites.length === 0, 'nothing of A written into B\'s account', bWrites.map((e) => ({ path: e.path, body: e.body })));
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T03', 'Switching accounts without signing out (A open, B comes back from Google)', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.googleReturn(page, mock, 'A');
    await L.until(() => favGets(mock, 'A').length);
    await L.sleep(500);
    await playFirstLiked(page);
    const mpA = await L.miniPlayer(page);
    await L.googleReturn(page, mock, 'B');
    await L.until(() => favGets(mock, 'B').length);
    await L.sleep(800);
    const st = await L.profileStats(page);
    expect(st.name === 'اسم ب' && st.likes === '1' && st.playlists === '1' && st.listened === '0', 'B\'s own data only', st);
    const mpB = await L.miniPlayer(page);
    expect(!mpB.shown, 'A\'s track not in B\'s player', { mpA, mpB });
    const lib = await L.libraryText(page);
    expect(!lib.includes('قائمة أ الخاصة'), 'A\'s playlist not shown');
  });

  await test('T04', 'Guest likes move into the account that signs in, once, and not into the next one', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.boot(page, mock);
    await L.until(() => L.pageReqs(mock).length >= 3);
    // A guest likes a track from its page (a shared link to it)
    await page.goto(L.APP + '?track=1000');
    await L.until(() => page.locator('#td-like-btn').isVisible());
    await page.click('#td-like-btn');
    await L.sleep(300);
    const guestLikes = await L.ls(page, 'sawt_likes');
    expect(Array.isArray(guestLikes) && guestLikes.includes('1000'), 'guest like stored on the device', guestLikes);
    await L.googleReturn(page, mock, 'A');
    await L.until(() => favGets(mock, 'A').length);
    await L.sleep(600);
    const up = mock.log.find((e) => e.path === '/rest/v1/favorites' && e.method === 'POST');
    expect(up && up.user === 'a@test.local' && JSON.stringify(up.body).includes('cloud_1000'), 'guest like uploaded to A', up && up.body);
    expect(JSON.stringify(await L.ls(page, 'sawt_likes')) === '[]', 'guest copy cleared once uploaded');
    const st = await L.profileStats(page);
    expect(st.likes === '3', 'A now has 3 likes', st);
    await L.logout(page);
    await L.sleep(500);
    await L.googleReturn(page, mock, 'B');
    await L.until(() => favGets(mock, 'B').length);
    await L.sleep(600);
    const stB = await L.profileStats(page);
    expect(stB.likes === '1', 'B gets none of the guest\'s or A\'s likes', stB);
  });

  await test('T05', 'Fast switch: A\'s slow profile answer arrives after B signed in', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    mock.hooks.any = async (e) => { if (e.path === '/rest/v1/profiles' && e.user === 'a@test.local') await L.sleep(2500); };
    await L.boot(page, mock);
    await L.loginPassword(page, 'A');
    await L.sleep(300);
    // A's profile still loading: sign out, sign in as B
    await page.evaluate(() => { window.doLogout(); });
    await L.sleep(300);
    await L.loginPassword(page, 'B');
    await L.sleep(4000);
    const st = await L.profileStats(page);
    expect(st.email === 'b@test.local', 'B is the account signed in', st);
    expect(st.name === 'اسم ب', 'B\'s name shown (not A\'s late profile)', st);
  });

  await test('T06', 'A change fails on the server after the account changed: B\'s likes untouched', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.googleReturn(page, mock, 'A');
    await L.until(() => favGets(mock, 'A').length);
    await L.sleep(500);
    await playFirstLiked(page); // one of A's likes
    const mpA = await L.miniPlayer(page);
    mock.hooks.any = async (e) => { if (e.path === '/rest/v1/favorites' && e.method !== 'GET' && e.user === 'a@test.local') { await L.sleep(2500); return { status: 500, body: { message: 'boom' } }; } };
    await page.click('#mp-like-btn'); // A un-likes it; the server will refuse, late
    await L.sleep(200);
    await page.evaluate(() => { window.doLogout(); });
    await L.sleep(300);
    await L.loginPassword(page, 'B');
    await L.sleep(4000);
    const st = await L.profileStats(page);
    expect(st.email === 'b@test.local', 'B signed in', st);
    expect(st.likes === '1', 'B shows only its own one like', st);
    await page.evaluate(() => window.openLikesPage());
    await L.sleep(400);
    const likes = await page.evaluate(() => document.getElementById('page-view').innerText);
    expect(!likes.includes(mpA.title), `A's liked track (${mpA.title}) not in B's likes`, likes.split('\n').filter((l) => l.includes('مقطع')).slice(0, 5));
  });

  await test('T07a', 'A library page answers 503 once (retried by supabase-js)', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    let failed = 0;
    mock.hooks.any = async (e) => { if (e.path === '/rest/v1/audio_library' && /offset=1000/.test(e.query) && failed < 1) { failed++; return { status: 503, body: { message: 'unavailable' } }; } };
    await L.boot(page, mock);
    await L.sleep(3500);
    const r = await L.search(page, 'قصيدة الصفحة الثانية');
    expect(r.includes('رادود 1'), 'the failed page arrives (retried)', r.slice(0, 120));
  });

  await test('T07b', 'A library page answers 502 once (a gateway error, not retried by the library)', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    let failed = 0;
    mock.hooks.any = async (e) => { if (e.path === '/rest/v1/audio_library' && /offset=1000/.test(e.query) && failed < 1) { failed++; return { status: 502, body: { message: 'bad gateway' } }; } };
    await L.boot(page, mock);
    await L.sleep(6000);
    const r2 = await L.search(page, 'قصيدة الصفحة الأخيرة');
    expect(r2.includes('رادود 8'), 'tracks of the page that did load are searchable', r2.slice(0, 120));
    const r = await L.search(page, 'قصيدة الصفحة الثانية');
    expect(r.includes('رادود 1'), 'the failed page is asked again and arrives', r.slice(0, 120));
  });

  await test('T07c', 'The connection drops for 12 s while the library loads, then returns', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    let downUntil = 0;
    mock.hooks.any = async (e) => {
      if (e.path === '/rest/v1/audio_library' && /offset=0&/.test(e.query) && !downUntil) downUntil = Date.now() + 12000;
      if (e.path === '/rest/v1/audio_library' && /offset=(1|2)000/.test(e.query) && Date.now() < downUntil) return { status: 520, body: {} };
    };
    await L.boot(page, mock);
    await L.sleep(13000);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await L.sleep(5000);
    const r = await L.search(page, 'قصيدة الصفحة الأخيرة');
    expect(r.includes('رادود 8'), 'the whole library is there once the connection is back', r.slice(0, 120));
  });

  await test('T08', 'Player: next / previous, a broken file is skipped, the end moves on', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser, { wavSeconds: 2 });
    mock.hooks.media = async (url) => (url.pathname === '/2499.wav' ? { status: 404, body: '' } : undefined);
    await L.googleReturn(page, mock, 'A');
    await L.until(() => favGets(mock, 'A').length);
    await L.sleep(500);
    // play the likes list: 2500, 2499 (broken)
    await playFirstLiked(page);
    const first = (await L.miniPlayer(page)).title;
    await page.evaluate(() => window.playNext());
    await L.sleep(1500);
    const afterNext = (await L.miniPlayer(page)).title;
    expect(afterNext !== first, 'next track (or skipped past the broken one)', { first, afterNext });
    await page.evaluate(() => window.playPrev());
    await L.sleep(800);
    const afterPrev = (await L.miniPlayer(page)).title;
    expect(!!afterPrev, 'previous keeps a track in the player', afterPrev);
    expect(realErrors(page).filter((e) => !/404/.test(e)).length === 0, 'no page errors', realErrors(page));
  });

  await test('T09', 'Two tabs: signing out in one turns the other into a guest too', async ({ browser, expect }) => {
    const { ctx, page, mock } = await L.newPage(browser);
    await L.googleReturn(page, mock, 'A');
    await L.until(() => favGets(mock, 'A').length);
    const page2 = await ctx.newPage();
    await L.boot(page2, mock);
    await L.sleep(1200);
    let st2 = await L.profileStats(page2);
    expect(st2.email === 'a@test.local' && st2.likes === '2', 'second tab opens signed in as A', st2);
    await L.logout(page);
    await L.sleep(1500);
    st2 = await L.profileStats(page2);
    expect(st2.name === 'ضيف' && st2.likes === '0' && st2.playlists === '0', 'second tab is a guest after sign-out in the first', st2);
    const lib2 = await L.libraryText(page2);
    expect(!lib2.includes('قائمة أ الخاصة'), 'A\'s playlist gone from the second tab');
  });

  await test('T10', 'Deleting the account (asked to confirm) forgets A\'s data on this device; B\'s stays', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.googleReturn(page, mock, 'B');
    await L.until(() => favGets(mock, 'B').length);
    await playFirstLiked(page);
    await L.sleep(400);
    await L.logout(page);
    await L.sleep(500);
    await L.googleReturn(page, mock, 'A');
    await L.until(() => favGets(mock, 'A').length);
    await playFirstLiked(page);
    await L.sleep(400);
    await page.evaluate(() => window.goProfile());
    await page.click('#profile-delete-account');
    await L.until(() => page.locator('#delete-account-ok').isVisible());
    const before = mock.log.filter((e) => e.path === '/api/delete-account').length;
    expect(before === 0, 'nothing deleted before confirming');
    await page.click('#delete-account-ok');
    await L.until(() => mock.log.some((e) => e.path === '/api/delete-account'));
    await L.sleep(1200);
    const lo = mock.log.find((e) => e.path === '/auth/v1/logout');
    const keys = await L.lsKeys(page);
    expect(!keys.some((k) => k.endsWith(`@${L.USERS.A.id}`)), 'A\'s device data forgotten', keys.filter((k) => k.includes(L.USERS.A.id)));
    expect(keys.some((k) => k.endsWith(`@${L.USERS.B.id}`)), 'B\'s device data untouched', keys.filter((k) => k.includes(L.USERS.B.id)).length);
    const st = await L.profileStats(page);
    expect(st.name === 'ضيف', 'guest after deletion', st);
  });

  await test('T11', 'A kept session that can no longer be refreshed: the app opens as a guest', async ({ browser, expect }) => {
    const { ctx, page, mock } = await L.newPage(browser);
    await L.googleReturn(page, mock, 'A');
    await L.until(() => favGets(mock, 'A').length);
    await playFirstLiked(page);
    // The session expired meanwhile and its refresh token was revoked
    await page.evaluate(() => {
      const k = Object.keys(localStorage).find((x) => /^sb-.*-auth-token$/.test(x));
      const s = JSON.parse(localStorage.getItem(k));
      s.expires_at = Math.floor(Date.now() / 1000) - 60;
      s.refresh_token = 'revoked';
      localStorage.setItem(k, JSON.stringify(s));
    });
    await page.goto('about:blank');
    await L.boot(page, mock);
    await L.sleep(1500);
    const st = await L.profileStats(page);
    expect(st.name === 'ضيف' && st.likes === '0' && st.playlists === '0', 'guest, nothing of A on screen', st);
    const mp = await L.miniPlayer(page);
    expect(!mp.shown, 'A\'s last track not in the player', mp);
    const keys = await L.lsKeys(page);
    expect(keys.some((k) => k.startsWith('sawt_history@')), 'A\'s data still kept on the device for next sign-in');
  });

  await test('T12', 'Reopening the app brings back the whole queue, not the last track alone', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.boot(page, mock);
    // A home section's list, from its third track
    await page.evaluate(() => [...document.querySelectorAll('#home-view .link-btn')].find((b) => b.textContent.includes('عرض الكل')).click());
    await L.until(() => page.locator('#page-view .track-item').count());
    await page.locator('#page-view .track-item .track-info').nth(2).click();
    await L.until(async () => (await L.miniPlayer(page)).shown);
    const title = (await L.miniPlayer(page)).title;
    await page.evaluate(() => window.togglePlay());
    await L.sleep(500);
    await page.goto('about:blank');
    await L.boot(page, mock);
    await L.until(async () => (await L.miniPlayer(page)).shown);
    const mp = await L.miniPlayer(page);
    expect(mp.title === title, 'the same track back in the player', { title, mp });
    const next = await page.evaluate(() => document.querySelectorAll('#fp-queue-list .track-item').length);
    expect(next > 0, 'the tracks after it are still queued', next);
    await page.evaluate(() => window.playNext());
    await L.sleep(800);
    expect((await L.miniPlayer(page)).title !== title, 'next plays the list\'s next track');
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T13', 'The home screen\'s "قوائمك": each account sees its own playlists, a guest without any sees none', async ({ browser, expect }) => {
    const mine = (page) => page.evaluate(() => {
      window.goHome();
      const s = document.querySelector('#sections-container [data-home="mine"]');
      return s ? [...s.querySelectorAll('.square-title')].map((x) => x.textContent) : null;
    });
    const { page, mock } = await L.newPage(browser);
    await L.boot(page, mock);
    expect((await mine(page)) === null, 'a guest without playlists: no section');
    await L.googleReturn(page, mock, 'A');
    await L.until(async () => (await mine(page))?.length);
    const a = await mine(page);
    expect(JSON.stringify(a) === JSON.stringify(['قائمة أ الخاصة']), 'A: A\'s playlist only', a);
    await L.logout(page);
    await L.sleep(800);
    await L.googleReturn(page, mock, 'B');
    await L.until(async () => (await mine(page))?.length);
    const b = await mine(page);
    expect(JSON.stringify(b) === JSON.stringify(['قائمة ب الخاصة']), 'B: B\'s playlist only, nothing of A', b);
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  // Since 1.0.125 the home screen has no way in (the owner's wish); the part is kept, opened here by its function
  await test('T16', 'The "اقرأ" part (no button on the home screen): a du\'a, a group and a sura read, its place kept, back steps out page by page, "استمع" back to listening', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.boot(page, mock);
    const state = () => page.evaluate(() => ({
      reading: document.body.classList.contains('reading'),
      // On screen: shown, and not kept laid out behind another view (view-kept)
      homeShown: getComputedStyle(document.getElementById('home-view')).display === 'block' && !document.getElementById('home-view').classList.contains('view-kept'),
      appNav: getComputedStyle(document.querySelector('.bottom-nav:not(.read-nav)')).display,
      readNav: getComputedStyle(document.getElementById('read-nav')).display,
      lines: document.querySelectorAll('#read-app .rq-line').length,
      ayas: document.querySelectorAll('#read-app .rq-ayas').length,
      title: document.querySelector('#read-app .rq-bar-title, #read-app .rq-titles h1')?.textContent || '',
    }));
    expect(await page.locator('#home-greeting').count() === 0, 'no greeting at the top of the home screen');
    expect(await page.locator('.read-btn').count() === 0, 'no "اقرأ" button on the home screen');
    await page.evaluate(() => window.openReading());
    await L.until(() => page.locator('#read-app .rq-tile').count(), 10000);
    let s = await state();
    expect(s.reading && s.appNav === 'none' && s.readNav === 'flex', 'the part opens with its own bottom bar', s);
    await page.click('#read-nav [data-tab="duas"]');
    await page.click('[data-read="open:t:kumayl"]');
    await L.until(async () => (await state()).lines > 10, 10000);
    s = await state();
    expect(s.title === 'دعاء كميل' && s.lines > 10, 'a du\'a opens with its words', { title: s.title, lines: s.lines });
    await page.evaluate(() => { document.getElementById('read-app').scrollTop = 2500; });
    await L.sleep(400);
    await page.goBack();
    await L.sleep(400);
    s = await state();
    expect(s.reading && s.title === 'الأدعية', 'back: the du\'as list, still in the part', s.title);
    const cards = await page.evaluate(() => [...document.querySelectorAll('#read-app [data-read^="group:"]')].map((b) => b.dataset.read));
    expect(['sahifa', 'munajat', 'week', 'needs', 'occasions', 'taqibat'].every((g) => cards.includes(`group:${g}`)), 'the du\'as tab: a card for each group on it', cards);
    await page.click('[data-read="group:munajat"]');
    await L.sleep(300);
    const munajat = await page.evaluate(() => ({ title: document.querySelector('#read-app .rq-titles h1')?.textContent, rows: document.querySelectorAll('#read-app .rq-row').length }));
    expect(munajat.title === 'المناجاة الخمس عشرة' && munajat.rows === 15, 'a group\'s card opens its list', munajat);
    await page.goBack();
    await L.sleep(300);
    await page.click('[data-read="open:t:ashara"]');
    await L.until(async () => (await state()).lines > 10, 10000);
    const heads = await page.evaluate(() => [...document.querySelectorAll('#read-app .rq-part')].map((h) => h.textContent));
    expect(heads.filter((h) => h === 'عشر مرات').length >= 10, 'how many times a saying is said, over it', heads);
    await page.goBack();
    await L.sleep(300);
    await page.click('#read-nav [data-tab="quran"]');
    await page.click('[data-read="open:q:112"]');
    await L.until(async () => (await state()).ayas > 0, 10000);
    const basmalas = await page.evaluate(() => (document.querySelector('#read-app .rq-quran').textContent.match(/بِسْمِ/g) || []).length);
    expect(basmalas === 1, 'a sura\'s basmala shown once, above it', basmalas);
    await page.goBack();
    await L.sleep(300);
    await page.click('#read-nav [data-tab="home"]');
    await L.sleep(300);
    const last = await page.evaluate(() => document.querySelector('[data-read^="open:"] .rq-label')?.textContent);
    expect(last === 'تابع القراءة', 'the part\'s home offers to go on reading', last);
    await page.click('[data-read="listen"]');
    await L.sleep(600);
    s = await state();
    expect(!s.reading && s.homeShown && s.appNav === 'flex', '"استمع": back to the home screen and its bar', s);
    await page.evaluate(() => window.openReading());
    await L.sleep(300);
    await page.goBack();
    await L.sleep(500);
    s = await state();
    expect(!s.reading && s.homeShown, 'the phone\'s back from the part\'s home: back to listening', s);
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T17', 'A track\'s upload date for all, "رفع بواسطة" for a listener\'s upload only: the options header and the details', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser, { wavSeconds: 120 });
    // The counts come late: the line for the uploader is kept free meanwhile (nothing jumps)
    mock.hooks.any = async (e) => { if (e.path === '/rest/v1/rpc/track_social') await L.sleep(1200); };
    await L.boot(page, mock);
    const head = () => page.evaluate(() => {
      const by = document.getElementById('track-options-uploader');
      return {
        date: document.getElementById('track-options-date').textContent,
        by: by.textContent, byShown: !by.hidden && by.offsetHeight > 0, byDir: by.querySelector('span')?.getAttribute('dir') || null,
        height: document.querySelector('#track-options-sheet .to-meta').offsetHeight,
      };
    });
    const openOptions = async () => {
      await page.evaluate(() => window.openCurrentTrackOptions());
      await L.until(() => page.evaluate(() => document.getElementById('track-options-date').textContent.startsWith('تاريخ الرفع')));
    };
    const closeOptions = async () => { await page.goBack(); await L.sleep(300); };

    // A listener's upload, opened before its counts came
    await playTitle(page, 'مقطع رفعه مستمع بلا اسم');
    await openOptions();
    const early = await head();
    await L.until(async () => (await head()).by !== '', 4000);
    const late = await head();
    expect(early.date === 'تاريخ الرفع: 1 ديسمبر 2026', 'the upload date, at once', early.date);
    expect(early.byShown && early.by === '', 'the uploader\'s line kept free while the counts come', early);
    expect(late.by === 'رفع بواسطة: أحد المستمعين' && late.byDir === 'auto', 'no clean name: "أحد المستمعين"', late);
    expect(late.height === early.height, 'the header did not jump', { early: early.height, late: late.height });
    await closeOptions();

    mock.hooks.any = null;
    await playTitle(page, 'مقطع رفعه مستمع');
    await openPlayer(page);
    await L.until(async () => (await playerSocial(page)).comments === '25');
    expect(JSON.stringify(await playerSocial(page)) === JSON.stringify({ likes: '2', comments: '25', liked: false }), 'the full player: 2 likes, 25 comments', await playerSocial(page));
    const credits = await page.evaluate(() => document.getElementById('fp-credits-list').innerText);
    expect(/اسم أ\s*رفع بواسطة/.test(credits), 'the player\'s details: "رفع بواسطة" and the name', credits);
    await openOptions();
    await L.until(async () => (await head()).by !== '', 4000);
    const byA = await head();
    expect(byA.date === 'تاريخ الرفع: 10 ديسمبر 2026' && byA.by === 'رفع بواسطة: اسم أ', 'the options header: date and name', byA);
    await page.locator('#track-options-sheet').getByText('عرض لائحة الشكر للمقطع').click();
    await L.until(() => page.evaluate(() => getComputedStyle(document.getElementById('credits-modal')).display !== 'none'));
    await L.sleep(300);
    const full = await page.evaluate(() => document.getElementById('credits-full').innerText);
    expect(full.includes('10 ديسمبر 2026') && full.includes('تاريخ الرفع') && /اسم أ\s*رفع بواسطة/.test(full), '"عرض الكل": upload date and uploader', full);
    await page.goBack();
    await L.sleep(300);

    // The site's own upload: a date, no uploader, no counts
    await playTitle(page, 'مقطع رفعته الإدارة');
    await openPlayer(page);
    await L.until(() => rpcCalls(mock, 'track_social').some((e) => e.body?.p_track_id === 2401));
    await L.sleep(400);
    expect(JSON.stringify(await playerSocial(page)) === JSON.stringify({ likes: '', comments: '', liked: false }), 'no counts shown for 0', await playerSocial(page));
    const credits2 = await page.evaluate(() => document.getElementById('fp-credits-list').innerText);
    expect(!credits2.includes('رفع بواسطة'), 'the player\'s details: no uploader', credits2);
    await openOptions();
    await L.sleep(300);
    const byAdmin = await head();
    expect(byAdmin.date === 'تاريخ الرفع: 3 نوفمبر 2026' && !byAdmin.byShown, 'the options header: the date only', byAdmin);
    const staff = await L.ls(page, 'sawt_staff_uploaders');
    expect(Array.isArray(staff) && staff.includes(L.USERS.M.id), 'its uploader remembered as the site\'s (its line hidden from the start next time)', staff);
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T18', 'The like (thumbs-up): a guest is asked to sign in; a member\'s like and its count, on and off', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser, { wavSeconds: 120 });
    await L.boot(page, mock);
    await playTitle(page, 'مقطع رفعه مستمع');
    await openPlayer(page);
    await L.until(async () => (await playerSocial(page)).likes === '2');
    await page.click('#fp-thumb-btn');
    await L.sleep(400);
    const guest = await page.evaluate(() => ({
      auth: getComputedStyle(document.getElementById('auth-modal')).display !== 'none',
      toast: document.getElementById('toast').textContent,
    }));
    expect(guest.auth && guest.toast.includes('سجّل الدخول'), 'a guest: a word to sign in, and the sign-in window', guest);
    expect(rpcCalls(mock, 'set_track_like').length === 0 && (await playerSocial(page)).likes === '2', 'nothing sent, the count as it was');

    await L.googleReturn(page, mock, 'A');
    await playTitle(page, 'مقطع رفعه مستمع');
    await openPlayer(page);
    await L.until(async () => (await playerSocial(page)).likes === '2');
    await page.click('#fp-thumb-btn');
    const at = await playerSocial(page);
    expect(at.likes === '3' && at.liked, 'liked at once (before the answer)', at);
    const anim = await page.evaluate(() => {
      const b = document.getElementById('fp-thumb-btn');
      return { pop: b.classList.contains('pop'), sparks: b.querySelectorAll('.thumb-burst i').length, name: getComputedStyle(b.querySelector('.ic')).animationName };
    });
    expect(anim.pop && anim.sparks === 6 && anim.name === 'thumbPop', 'the thumb jumps and six sparks fly', anim);
    await L.until(() => rpcCalls(mock, 'set_track_like').length === 1);
    await L.sleep(300);
    const on = rpcCalls(mock, 'set_track_like')[0];
    expect(on.user === L.USERS.A.email && on.body?.p_track_id === 2400 && on.body?.p_on === true, 'sent as A: on', on.body);
    expect(mock.db.track_likes.filter((l) => l.track_id === 2400).length === 3, 'saved: 3 likes');
    await page.click('#fp-thumb-btn');
    await L.until(() => rpcCalls(mock, 'set_track_like').length === 2);
    await L.sleep(300);
    const off = await playerSocial(page);
    expect(off.likes === '2' && !off.liked && rpcCalls(mock, 'set_track_like')[1].body?.p_on === false, 'and off again', off);
    expect(await page.evaluate(() => document.getElementById('fp-thumb-btn').classList.contains('unpop')), 'taken back: a small dip, no sparks');
    const heart = await page.evaluate(() => {
      const h = document.getElementById('fp-like-btn').getBoundingClientRect();
      const bar = document.querySelector('.fp-actions').getBoundingClientRect();
      return { inBar: !!document.getElementById('fp-like-btn').closest('.fp-actions'), offCentre: Math.abs((h.left + h.width / 2) - (bar.left + bar.width / 2)) };
    });
    expect(heart.inBar && heart.offCentre <= 2, 'the heart (favourites) in the middle of the bottom bar', heart);
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T19', 'Comments: 20 at a time and "تحميل المزيد"; a guest reads only; a member adds and deletes theirs; the admin deletes anyone\'s', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser, { wavSeconds: 120 });
    await L.boot(page, mock);
    await playTitle(page, 'مقطع رفعه مستمع');
    await openPlayer(page);
    await openComments(page);
    let items = await commentItems(page);
    const guest = await page.evaluate(() => ({
      more: !!document.querySelector('#cm-list .cm-more'), signIn: !!document.querySelector('#cm-compose .cm-guest'),
      input: !!document.querySelector('#cm-compose .cm-input'), count: document.getElementById('cm-count').textContent,
    }));
    expect(items.length === 20 && items[0].body === 'تعليق رقم 25' && items[0].author === 'اسم ب', 'the newest 20 first', items.slice(0, 2));
    expect(guest.more && guest.signIn && !guest.input && guest.count.includes('25'), 'a guest: "تحميل المزيد", a word to sign in, nowhere to write', guest);
    expect(items.every((c) => !c.canDelete), 'a guest deletes nothing');
    await L.until(async () => (await commentItems(page)).every((c) => c.pic !== 'loading'), 4000);
    const pics = (await commentItems(page)).map((c) => `${c.author}:${c.pic}`);
    expect(pics.every((p) => p === 'اسم ب:photo' || p === 'اسم أ:initial'), 'beside each name its picture: B\'s photo, A\'s initial (no photo)', [...new Set(pics)]);
    await page.click('#cm-list .cm-more');
    await L.until(async () => (await commentItems(page)).length === 25);
    items = await commentItems(page);
    const pages = rpcCalls(mock, 'track_comments_page');
    expect(items.at(-1).body === 'تعليق رقم 1' && !(await page.locator('#cm-list .cm-more').count()), 'the rest (5), then no more to load', items.at(-1));
    expect(pages.length === 2 && pages.every((p) => p.body?.p_limit === 20) && pages[0].body?.p_before == null && !!pages[1].body?.p_before, 'asked 20 at a time, the second page from the oldest shown', pages.map((p) => p.body));
    await page.goBack();
    await L.sleep(300);
    expect(await page.evaluate(() => getComputedStyle(document.getElementById('comments-modal')).display === 'none'), 'back closes the comments');
    await openComments(page);
    await page.click('#cm-compose .cm-signin');
    await L.sleep(600);
    const signIn = await page.evaluate(() => {
      const card = document.getElementById('auth-sheet').getBoundingClientRect();
      const top = document.elementFromPoint(card.left + card.width / 2, card.top + Math.min(card.height / 2, 120));
      return { comments: getComputedStyle(document.getElementById('comments-modal')).display, onTop: !!top?.closest('#auth-modal') };
    });
    expect(signIn.comments === 'none' && signIn.onTop, '"تسجيل الدخول": the comments close, the sign-in card on top', signIn);

    // A: their own comments only can be deleted
    await L.googleReturn(page, mock, 'A');
    await playTitle(page, 'مقطع رفعه مستمع');
    await openPlayer(page);
    await openComments(page);
    items = await commentItems(page);
    expect(items.filter((c) => c.canDelete).length === 10 && items.every((c) => c.canDelete === (c.author === 'اسم أ')), 'A deletes A\'s comments only', items.map((c) => `${c.author}:${c.canDelete}`));
    const send = page.locator('#cm-compose .cm-send');
    await page.fill('#cm-compose .cm-input', '   ');
    expect(await send.isDisabled(), 'nothing to send: the button off');
    await page.fill('#cm-compose .cm-input', 'تعليق جديد من أ');
    await send.click();
    await L.until(async () => (await commentItems(page))[0]?.body === 'تعليق جديد من أ');
    items = await commentItems(page);
    const added = rpcCalls(mock, 'add_track_comment')[0];
    expect(added?.user === L.USERS.A.email && added.body?.p_body === 'تعليق جديد من أ', 'sent as A', added && added.body);
    expect(items[0].canDelete && items[0].author === 'اسم أ' && (await page.inputValue('#cm-compose .cm-input')) === '', 'on top, A\'s, the box emptied', items[0]);
    expect((await playerSocial(page)).comments === '26', 'the player\'s count follows: 26', await playerSocial(page));
    await page.locator('#cm-list .cm-item').first().locator('.cm-delete').click();
    await L.until(() => page.evaluate(() => getComputedStyle(document.getElementById('confirm-modal')).display !== 'none'));
    const okOnTop = await page.evaluate(() => {
      const r = document.getElementById('confirm-ok').getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.id === 'confirm-ok';
    });
    expect(await page.textContent('#confirm-title') === 'حذف التعليق؟' && okOnTop, 'asked to confirm, over the comments', okOnTop);
    await page.click('#confirm-ok');
    await L.until(async () => (await commentItems(page))[0]?.body !== 'تعليق جديد من أ');
    await L.sleep(300);
    expect(mock.db.track_comments.length === 25 && (await playerSocial(page)).comments === '25', 'deleted: 25 again', { db: mock.db.track_comments.length, player: await playerSocial(page) });
    expect((await page.textContent('#toast')).includes('حُذف التعليق'), 'a word that it was deleted');

    // The admin: anyone's
    await L.googleReturn(page, mock, 'M');
    await playTitle(page, 'مقطع رفعه مستمع');
    await openPlayer(page);
    await openComments(page);
    items = await commentItems(page);
    expect(items.length === 20 && items.every((c) => c.canDelete), 'the admin may delete every comment', items.filter((c) => !c.canDelete).length);
    await page.locator('#cm-list .cm-item').first().locator('.cm-delete').click();
    await L.until(() => page.evaluate(() => getComputedStyle(document.getElementById('confirm-modal')).display !== 'none'));
    await page.click('#confirm-ok');
    await L.until(async () => (await commentItems(page))[0]?.body !== 'تعليق رقم 25');
    await L.sleep(300);
    expect(!mock.db.track_comments.some((c) => c.id === 25) && rpcCalls(mock, 'delete_track_comment').at(-1)?.user === L.USERS.M.email, 'B\'s comment deleted by the admin');
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T20', 'An upload goes up with its reciter\'s id when the reciter is in the reciters table', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.googleReturn(page, mock, 'A');
    await L.sleep(500);
    await page.evaluate(() => window.openUploadPage());
    await L.until(() => page.locator('#page-view .up-files').count());
    await page.locator('#page-view .up-files').setInputFiles({ name: 'رادود 1 - قصيدة تجربة جديدة.wav', mimeType: 'audio/wav', buffer: wavFile(2) });
    await L.until(() => page.evaluate(() => /رفع مقطع/.test(document.querySelector('#page-view .up-bar')?.innerText || '')));
    await page.click('#page-view .up-bar .up-gold');
    await L.until(() => mock.log.some((e) => e.path === '/rest/v1/audio_library' && e.method === 'POST'));
    const sent = mock.log.find((e) => e.path === '/rest/v1/audio_library' && e.method === 'POST').body[0];
    const reciter = mock.db.reciters.find((r) => r.name === sent.reciter_name);
    expect(reciter && sent.reciter_id === reciter.id, 'sent with the reciter\'s id (not left to the database)', { reciter_name: sent.reciter_name, reciter_id: sent.reciter_id });
    expect(sent.user_id === L.USERS.A.id && sent.status === 'public', 'as A\'s track', sent.user_id);
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T21', '320 px wide: the full player, the options header and the comments fit (screenshots)', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser, { wavSeconds: 120 });
    const long = 'قصيدة طويلة العنوان جداً لتجربة العرض الضيق في المشغل الكبير';
    Object.assign(mock.db.audio_library.find((t) => t.id === 2400), { title: long, reciter_name: 'رادود 1' });
    for (let i = 0; i < 1300; i++) mock.db.track_likes.push({ track_id: 2400, user_id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` });
    await page.setViewportSize({ width: 320, height: 640 });
    await L.googleReturn(page, mock, 'A');
    await playTitle(page, long);
    await openPlayer(page);
    await L.until(async () => (await playerSocial(page)).comments === '25');
    await L.sleep(400);
    const shots = process.env.E2E_SHOTS || require('node:os').tmpdir();
    await page.screenshot({ path: `${shots}/social-320-player.png` });
    const player = await page.evaluate(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }; };
      const view = document.getElementById('full-player-view');
      return {
        pageWide: document.documentElement.scrollWidth, viewWide: view.scrollWidth,
        title: box(document.getElementById('fp-title')), social: box(document.querySelector('.fp-social')),
        counts: [document.getElementById('fp-thumb-count').textContent, document.getElementById('fp-comments-count').textContent],
        bar: [...document.querySelectorAll('.fp-actions .icon-btn, .fp-actions .play-btn, .fp-actions button')].map(box),
      };
    });
    expect(player.pageWide <= 320 && player.viewWide <= 320, 'no sideways scroll', { page: player.pageWide, view: player.viewWide });
    expect(player.title.w >= 150 && player.social.l >= 0 && player.social.r <= 320, 'the title keeps its room beside like and comments', { title: player.title, social: player.social });
    expect(player.counts[0] === '1.3 ألف' && player.counts[1] === '25', 'the counts, short', player.counts);
    expect(player.bar.length >= 5 && player.bar.every((b) => b.l >= 0 && b.r <= 320), 'every button of the bottom bar on screen', player.bar);

    await page.evaluate(() => window.openCurrentTrackOptions());
    await L.until(() => page.evaluate(() => document.getElementById('track-options-uploader').textContent !== ''), 4000);
    await L.sleep(300);
    await page.screenshot({ path: `${shots}/social-320-options.png` });
    const head = await page.evaluate(() => [...document.querySelectorAll('#track-options-sheet .to-line')].map((l) => {
      const r = l.getBoundingClientRect(); return { text: l.textContent, l: Math.round(r.left), r: Math.round(r.right), oneLine: l.offsetHeight <= 20 };
    }));
    expect(head.every((h) => h.l >= 0 && h.r <= 320 && h.oneLine), 'date and uploader: one line each, on screen', head);
    await page.goBack();
    await L.sleep(300);

    await openComments(page);
    await page.fill('#cm-compose .cm-input', `${'ه'.repeat(300)} https://example.test/${'a'.repeat(120)}`);
    await page.click('#cm-compose .cm-send');
    await L.until(async () => (await commentItems(page))[0]?.body.startsWith('ههه'));
    await L.sleep(300);
    await page.screenshot({ path: `${shots}/social-320-comments.png` });
    const list = await page.evaluate(() => {
      const l = document.getElementById('cm-list');
      const s = document.getElementById('comments-sheet').getBoundingClientRect();
      return { wide: l.scrollWidth, room: l.clientWidth, sheet: Math.round(s.width), pageWide: document.documentElement.scrollWidth };
    });
    expect(list.wide <= list.room && list.pageWide <= 320 && list.sheet <= 320, 'a long unbroken comment wraps inside the list', list);
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T23', 'The library from its files on soutalahzan.com: one small database request for the tracks added since; a file not what its pointer says, or too far behind: the database\'s pages', async ({ browser, expect }) => {
    {
      const { page, mock } = await L.newPage(browser, { libraryFiles: true });
      await L.boot(page, mock);
      await L.sleep(800);
      const files = mock.log.filter((e) => e.kind === 'files').map((e) => e.path.replace(/-[0-9a-f]{16}/, '-…'));
      expect(files.includes('/library/v1/latest.json') && files.includes('/library/v1/tracks-….json') && files.includes('/library/v1/reciters-….json'), 'pointer and both files read', files);
      const asked = L.pageReqs(mock).map((e) => e.query);
      expect(asked.length === 1 && /id=gt\.2498/.test(asked[0]), 'only the tracks added since the file asked of the database', asked);
      expect(!mock.log.some((e) => e.path === '/rest/v1/reciters'), 'reciters from their file, not the database');
      let r = await L.search(page, 'قصيدة الصفحة الأخيرة');
      expect(r.includes('رادود 8'), 'a track from the file (the oldest) is found');
      r = await L.search(page, 'مقطع تجريبي 2500');
      expect(r.includes('مقطع تجريبي 2500'), 'a track added since the file is found');
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }
    {
      const { page, mock } = await L.newPage(browser, { libraryFiles: 'tampered' });
      await L.boot(page, mock);
      await L.until(() => L.pageReqs(mock).length >= 3);
      await L.sleep(500);
      expect(L.pageReqs(mock).length === 3, 'the file refused: the three pages read from the database', L.pageReqs(mock).length);
      const r = await L.search(page, 'قصيدة الصفحة الأخيرة');
      expect(r.includes('رادود 8'), 'the whole library searchable all the same');
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }
    {
      // A whole page added since the files were made: the gap is not filled from one page, the database's pages are read
      const { page, mock } = await L.newPage(browser, { libraryFiles: 'behind' });
      await L.boot(page, mock);
      await L.until(() => L.pageReqs(mock).length >= 4);
      await L.sleep(500);
      const asked = L.pageReqs(mock).map((e) => e.query);
      expect(asked.length === 4 && /id=gt\./.test(asked[0]), 'the page added since, then the three pages of the database', asked);
      const r = await L.search(page, 'قصيدة الصفحة الأخيرة');
      expect(r.includes('رادود 8'), 'the whole library searchable all the same');
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }
  });

  await test('T22', 'Synced lyrics: the written words timed, the line sung lit in gold, a line pressed plays from it; no words written, no card; a visitor is asked to sign in; a member has them timed', async ({ browser, expect }) => {
    const SYNCED = 'قصيدة الكلمات المتزامنة';
    const WRITTEN = 'قصيدة كلماتها مكتوبة';
    const BLANK = 'قصيدة لم تُكتب كلماتها';
    const LINES = Array.from({ length: 12 }, (_, i) => ({ time: i * 2, text: `السطر رقم ${i + 1} من القصيدة` }));
    const POEM = LINES.slice(0, 6).map((l) => l.text).join('\n');
    const lyricsCalls = [];
    let timed = false; // the member's request has been answered
    const site = (url, req) => {
      if (url.pathname !== '/api/lyrics') return undefined;
      const id = Number(url.searchParams.get('id') || JSON.parse(req.postData() || '{}').id);
      lyricsCalls.push({ method: req.method(), id, auth: req.headers().authorization || '' });
      if (id === 2400) return { status: 200, body: { status: 'done', lines: LINES } };
      if (id === 2402) return req.method() === 'POST' ? { status: 422, body: { error: 'no text', status: 'none', text: '' } } : { status: 200, body: { status: 'none', text: '' } };
      if (req.method() === 'POST') return new Promise((r) => setTimeout(() => { timed = true; r({ status: 200, body: { status: 'done', lines: LINES.slice(0, 6) } }); }, 1500));
      if (lyricsCalls.some((c) => c.method === 'POST' && c.id === id)) return timed ? { status: 200, body: { status: 'done', lines: LINES.slice(0, 6) } } : { status: 202, body: { status: 'processing', text: POEM } };
      return { status: 200, body: { status: 'none', text: POEM } };
    };
    // The track's file, read from any point (as the real storage serves it), so a line pressed can be played from
    const file = wavFile(60);
    const media = (url, req) => {
      const headers = { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'access-control-allow-origin': req.headers().origin || '*' };
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers().range || '');
      if (!range) return { status: 200, headers, body: file };
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), file.length - 1) : file.length - 1;
      return { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${file.length}` }, body: file.subarray(start, end + 1) };
    };
    const setUp = (mock) => {
      Object.assign(mock.db.audio_library.find((t) => t.id === 2400), { title: SYNCED, reciter_name: 'رادود 1', lyrics: LINES.map((l) => l.text).join('\n') });
      Object.assign(mock.db.audio_library.find((t) => t.id === 2401), { title: WRITTEN, reciter_name: 'رادود 1', lyrics: POEM });
      Object.assign(mock.db.audio_library.find((t) => t.id === 2402), { title: BLANK, reciter_name: 'رادود 1', lyrics: null });
    };
    const shots = process.env.E2E_SHOTS || require('node:os').tmpdir();
    const card = (page) => page.evaluate(() => {
      const box = document.getElementById('fp-lyrics-box');
      const p = document.getElementById('fp-lyrics-preview');
      return { shown: getComputedStyle(box).display !== 'none', synced: p.classList.contains('synced'), lines: [...p.children].map((d) => ({ text: d.textContent, on: d.classList.contains('on') })), text: p.textContent };
    });
    // Under the cover in the full player
    const under = (page) => page.evaluate(() => {
      const u = document.getElementById('fp-cover-lyrics');
      const cover = document.getElementById('fp-cover').getBoundingClientRect();
      const r = u.getBoundingClientRect();
      const on = u.querySelector('.on');
      const play = document.getElementById('fp-play-btn').getBoundingClientRect();
      return {
        shown: getComputedStyle(u).display !== 'none', lines: [...u.children].map((d) => d.textContent), on: on?.textContent || '',
        gold: on ? getComputedStyle(on).backgroundImage : '', plain: u.querySelectorAll('.plain').length,
        below: r.top >= cover.bottom - 1, height: Math.round(r.height), wide: u.scrollWidth <= u.clientWidth + 1,
        playBottom: Math.round(play.bottom), screen: window.innerHeight,
      };
    });
    const view = (page) => page.evaluate(() => {
      const v = document.getElementById('lyrics-view');
      const on = v.querySelector('.ly-line.on');
      const r = on?.getBoundingClientRect();
      return {
        open: v.classList.contains('open'), lines: v.querySelectorAll('.ly-line').length,
        on: on ? Number(on.dataset.i) : -1, onMiddle: r ? Math.abs(r.top + r.height / 2 - v.clientHeight / 2) : null,
        gold: on ? getComputedStyle(on.querySelector('.ly-words')).backgroundImage : '',
        said: v.querySelector('.ly-said')?.textContent || '', act: v.querySelector('.ly-act')?.dataset.act || '',
        text: v.querySelector('.ly-text')?.textContent || '', note: v.querySelector('.ly-machine')?.textContent || '',
        timing: !!v.querySelector('.ly-wave'), wide: v.scrollWidth, room: v.clientWidth,
      };
    });
    // No words written: once the site has answered, no card at all
    const noCardFor = async (page, id) => {
      const c = await L.until(async () => {
        const x = await card(page);
        return lyricsCalls.some((k) => k.id === id) && !x.shown ? x : null;
      }, 5000);
      await L.sleep(300);
      return c && !(await card(page)).shown;
    };

    // A visitor
    {
      const { page, mock } = await L.newPage(browser, { wavSeconds: 60, hooks: { site, media } });
      setUp(mock);
      await page.setViewportSize({ width: 320, height: 640 });
      await L.boot(page, mock);
      await playTitle(page, SYNCED);
      await openPlayer(page);
      const c = await L.until(async () => { const x = await card(page); return x.synced && x.lines.length ? x : null; });
      expect(c?.shown && c.lines.length === 3, 'the card: three lines of the timed words', c);
      // Its details asked for by name: the words and the date, not the whole row with its synced lines
      const details = mock.log.filter((e) => e.path === '/rest/v1/audio_library' && e.method === 'GET' && /id=eq\.2400/.test(e.query || ''))
        .map((e) => new URLSearchParams(e.query).get('select'));
      expect(details.length >= 1 && details.every((sel) => sel === 'id,lyrics,created_at'), 'the track\'s details: id, lyrics and created_at only', details);
      // The reciter's card under it: from the library, no database request for a bio (the table has none)
      const bios = mock.log.filter((e) => e.path === '/rest/v1/reciters' && /id=eq\./.test(e.query || '')).map((e) => e.query);
      expect(bios.length === 0, 'no request for a reciter\'s bio', bios);
      // Under the cover too: the line sung in gold, and the next (once the player has come all the way up)
      await L.until(() => page.evaluate(() => Math.abs(document.getElementById('full-player-view').getBoundingClientRect().top) < 1), 4000);
      await page.evaluate(() => { document.querySelector('#full-player-view .fp-scroll').scrollTop = 0; });
      await L.sleep(400);
      const u = await L.until(async () => { const x = await under(page); return x.on ? x : null; }, 4000);
      expect(u?.shown && u.below && /linear-gradient/.test(u.gold), 'under the cover: the line sung, in the gold gradient', u);
      expect(u?.lines.length === 2 && u.lines[0] === u.on && u.height === 52, 'with the next line after it, always two lines tall', u);
      expect(u?.playBottom <= u?.screen, 'the play button still on the first screen at 320x640', u && { play: u.playBottom, screen: u.screen });
      await page.screenshot({ path: `${shots}/lyrics-320-under-cover.png` });
      await page.evaluate(() => document.getElementById('fp-lyrics-box').scrollIntoView({ block: 'center' }));
      await L.sleep(300);
      await page.screenshot({ path: `${shots}/lyrics-320-card.png` });
      await page.click('#fp-lyrics-box');
      await L.until(async () => (await view(page)).open);
      await L.sleep(500);
      let v = await view(page);
      expect(v.lines === 12, 'the view: every line', v.lines);
      expect(v.on >= 0 && /linear-gradient/.test(v.gold), 'the line sung lit in the gold gradient', { on: v.on, gold: v.gold.slice(0, 60) });
      expect(/وُقّتت/.test(v.note) && !/كُتبت/.test(v.note), 'said to be timed by a machine, not written by one', v.note);
      expect(v.wide <= v.room, 'no sideways scroll at 320 px', { wide: v.wide, room: v.room });
      await page.locator('.ly-line[data-i="8"]').click();
      await L.until(async () => (await view(page)).on === 8, 3000);
      await L.sleep(900);
      v = await view(page);
      const at = await page.evaluate(() => document.getElementById('fp-current-time').textContent);
      expect(v.on === 8 || v.on === 9, 'a line pressed: the track from there, that line lit', { on: v.on, at });
      expect(v.onMiddle !== null && v.onMiddle < 120, 'brought to the middle', v.onMiddle);
      await page.screenshot({ path: `${shots}/lyrics-320-view.png` });
      await page.goBack();
      await L.sleep(400);

      await page.goBack(); // the full player closed
      await L.sleep(400);
      await playTitle(page, BLANK);
      await openPlayer(page);
      expect(await noCardFor(page, 2402), 'no words written: no lyrics card');
      const blankUnder = await under(page);
      expect(!blankUnder.shown, 'and nothing under the cover', blankUnder);

      await page.goBack();
      await L.sleep(400);
      await playTitle(page, WRITTEN);
      await openPlayer(page);
      const c2 = await L.until(async () => { const x = await card(page); return x.shown && x.text.includes('السطر رقم 1') ? x : null; });
      expect(c2 && !c2.synced, 'written words not timed yet: the card shows them as written', c2?.text);
      await L.until(() => page.evaluate(() => Math.abs(document.getElementById('full-player-view').getBoundingClientRect().top) < 1), 4000);
      await page.evaluate(() => { document.querySelector('#full-player-view .fp-scroll').scrollTop = 0; });
      await L.sleep(400);
      const u2 = await under(page);
      expect(u2.shown && u2.plain === 2 && u2.lines[0] === 'السطر رقم 1 من القصيدة' && !u2.on, 'under the cover: the first two written lines, not lit', u2);
      await page.screenshot({ path: `${shots}/lyrics-320-under-cover-written.png` });
      await page.click('#fp-lyrics-box');
      await L.until(async () => (await view(page)).open);
      await L.sleep(400);
      v = await view(page);
      expect(v.act === 'signin' && /سجّل الدخول/.test(v.said), 'the view: a sign-in button to time them', v);
      expect(v.text.includes('السطر رقم 6'), 'and the words as written', v.text);
      const top = await page.evaluate(() => document.getElementById('lyrics-view').scrollTop);
      expect(top === 0, 'opened from the top, not where the last track was scrolled', top);
      await page.screenshot({ path: `${shots}/lyrics-320-visitor.png` });
      expect(!lyricsCalls.some((x) => x.method === 'POST'), 'nothing asked for by a visitor', lyricsCalls.filter((x) => x.method === 'POST'));
      await page.click('.ly-act');
      const auth = await L.until(() => page.evaluate(() => document.getElementById('auth-sheet').classList.contains('open')), 3000);
      expect(auth, 'its button opens the sign-in card');
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }

    // A member: opening the written words has them timed
    {
      lyricsCalls.length = 0;
      const { page, mock } = await L.newPage(browser, { wavSeconds: 60, hooks: { site } });
      setUp(mock);
      await L.googleReturn(page, mock, 'A');
      await playTitle(page, BLANK);
      await openPlayer(page);
      expect(await noCardFor(page, 2402), 'no words written: no card for a member either');
      await page.goBack();
      await L.sleep(400);
      await playTitle(page, WRITTEN);
      await openPlayer(page);
      const c = await L.until(async () => { const x = await card(page); return x.shown && x.text.includes('السطر رقم 1') ? x : null; });
      expect(c && !c.synced, 'the written words on the card', c?.text);
      expect(!lyricsCalls.some((x) => x.method === 'POST'), 'nothing asked for while it only plays');
      await page.click('#fp-lyrics-box');
      const w = await L.until(async () => { const x = await view(page); return x.timing ? x : null; }, 3000);
      expect(w?.timing && /نزامن/.test(w.said), 'being timed: said so', w?.said);
      expect(w?.text.includes('السطر رقم 1'), 'the written words shown meanwhile', w?.text);
      await page.screenshot({ path: `${shots}/lyrics-390-timing.png` });
      const post = lyricsCalls.find((x) => x.method === 'POST');
      expect(post && post.id === 2401 && /^Bearer .+/.test(post.auth), 'asked for once, as the member', post);
      const done = await L.until(async () => { const x = await view(page); return x.lines ? x : null; }, 6000);
      expect(done?.lines === 6, 'then the lines, as they came', done?.lines);
      const posts = lyricsCalls.filter((x) => x.method === 'POST');
      expect(posts.length === 1 && !posts.some((x) => x.id === 2402), 'one request, never for a track with no words', posts);
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }

    // The track's page: its words are not there (only in the big player); who wrote them is
    {
      const { page, mock } = await L.newPage(browser, { wavSeconds: 60, hooks: { site } });
      setUp(mock);
      Object.assign(mock.db.audio_library.find((t) => t.id === 2401), { poet: 'شاعر القصيدة' });
      await page.setViewportSize({ width: 390, height: 844 });
      await L.boot(page, mock);
      const opened = await L.until(() => page.evaluate(() => {
        window.openTrackDetail?.(2401);
        return getComputedStyle(document.getElementById('track-detail-view')).display !== 'none';
      }));
      expect(opened, 'the track page opened');
      const poet = await L.until(() => page.evaluate(() => {
        const p = document.getElementById('td-poet');
        return getComputedStyle(p).display !== 'none' && p.textContent;
      }));
      expect(poet === 'كلمات: شاعر القصيدة', 'its poet under the reciter, once its details are in', poet);
      await L.sleep(400);
      const pageText = await page.evaluate(() => document.getElementById('track-detail-view').innerText);
      expect(!pageText.includes('السطر رقم') && !pageText.includes('عرض الكلمات كاملة'), 'none of its words on the page', pageText.slice(0, 300));
      const titles = await page.evaluate(() => [...document.querySelectorAll('#track-detail-view .sub-title')].map((h) => h.textContent.trim()));
      expect(!titles.includes('الكلمات'), 'no «الكلمات» section', titles);
      expect(!(await page.$('#td-lyrics-section, #td-lyrics')), 'no lyrics box in the page at all');
      await page.screenshot({ path: `${shots}/track-page-no-lyrics.png` });
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }
  });

  await test('T24', 'Covers at the smallest copy as wide as they are drawn (192/384/640); a copy not made yet: the 640 one, then the cover as stored', async ({ browser, expect }) => {
    const { PNG } = require('./mock.cjs');
    const noTiny = (id) => id % 7 === 0;   // only its 640 copy made (an upload of the last hours)
    const noCopy = (id) => id % 11 === 0;  // no copy at all yet
    const cover = (url) => {
      const m = /^\/(?:thumbs\/(\d+)\/)?covers\/(\d+)\.jpg$/.exec(url.pathname);
      if (url.pathname.startsWith('/cdn-cgi/')) return { status: 200, headers: { 'content-type': 'image/png' }, body: PNG };
      if (!m) return undefined;
      const size = Number(m[1] || 0), id = Number(m[2]);
      const missing = size && (noCopy(id) || (size < 640 && noTiny(id)));
      return missing ? { status: 404, headers: { 'content-type': 'text/plain' }, body: 'not found' } : { status: 200, headers: { 'content-type': 'image/png' }, body: PNG };
    };
    const { page, mock } = await L.newPage(browser, { hooks: { cover } });
    for (const t of mock.db.audio_library) t.image_url = `https://soutalahzan.com/covers/${t.id}.jpg`;
    await L.boot(page, mock);
    await L.sleep(1500);
    // What was asked for each cover, in order: its copies (192/384/640) and the cover as stored (resized ones aside)
    const byId = new Map();
    for (const e of mock.log.filter((x) => x.kind === 'cover' && !x.path.startsWith('/cdn-cgi/'))) {
      const m = /^\/(?:thumbs\/(\d+)\/)?covers\/(\d+)\.jpg$/.exec(e.path);
      if (m) byId.set(Number(m[2]), [...(byId.get(Number(m[2])) || []), m[1] || 'cover']);
    }
    const seen = [...byId.keys()];
    const sizes = [].concat(...byId.values());
    expect(seen.length >= 6, 'covers of the home page asked for', seen.length);
    expect(sizes.includes('192') && sizes.includes('384'), 'list covers at their 192 and 384 copies', [...new Set(sizes)]);
    const plain = seen.filter((id) => !noTiny(id) && !noCopy(id));
    expect(plain.length > 0 && plain.every((id) => !byId.get(id).includes('cover')), 'a cover with its copies made: never asked for as stored', plain.filter((id) => byId.get(id).includes('cover')).map((id) => [id, byId.get(id)]));
    const small = plain.flatMap((id) => byId.get(id));
    expect(small.filter((x) => x === '640').length < small.filter((x) => x !== '640').length, 'most covers smaller than the 640 copy', small.length);
    expect(seen.filter((id) => noTiny(id) && !noCopy(id)).every((id) => !byId.get(id).includes('cover')), 'a cover with only its 640 copy made: never asked for as stored');
    expect(seen.filter((id) => noCopy(id)).every((id) => { const a = byId.get(id); const i = a.indexOf('cover'); return i < 0 || a.slice(0, i).includes('640') || a.slice(0, i).length === 0; }), 'no copy at all: asked for as stored only after its 640 copy', seen.filter((id) => noCopy(id)).map((id) => [id, byId.get(id)]));
    // The covers the page has loaded (those further along a row load as they come into view)
    const shown = await page.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.complete && /soutalahzan\.com\/(thumbs|covers)\//.test(i.src)).map((i) => ({ src: i.src, w: i.naturalWidth })));
    const idOf = (src) => Number(/(\d+)\.jpg/.exec(src)[1]);
    const sizeOf = (src) => (/\/thumbs\/(\d+)\//.exec(src) || [, 'cover'])[1];
    expect(shown.length >= 6 && shown.every((i) => i.w > 0), 'every cover loaded drawn, none broken', shown.filter((i) => !i.w).slice(0, 5));
    expect(shown.some((i) => noTiny(idOf(i.src)) && !noCopy(idOf(i.src)) && sizeOf(i.src) === '640'), 'a cover with only its 640 copy made: drawn from it', shown.filter((i) => noTiny(idOf(i.src))).slice(0, 5));
    expect(shown.some((i) => noCopy(idOf(i.src)) && sizeOf(i.src) === 'cover'), 'a cover with no copy made yet: drawn as stored', shown.filter((i) => noCopy(idOf(i.src))).slice(0, 5));
    expect(shown.some((i) => !noTiny(idOf(i.src)) && !noCopy(idOf(i.src)) && sizeOf(i.src) === '192'), 'the others drawn from their small copies');
    const errors = realErrors(page).filter((e) => !/status of 404/.test(e));
    expect(errors.length === 0, 'no page errors (the copies not made yet answer 404)', errors);
  });

  await test('T25', 'A download keeps playing from where it was saved after the library gives the track a new address (its MP3 made a smaller AAC copy); deleting it frees both addresses', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser);
    await L.boot(page, mock);
    const OLD = 'https://media.test.local/7.wav';
    const NEW = 'https://media.test.local/7.m4a';
    const inCache = (urls) => page.evaluate(async (urls) => {
      const cache = await caches.open('sawt-alahzan-audio-cache-v1');
      return Promise.all(urls.map(async (u) => Boolean(await cache.match(u))));
    }, urls);
    // Downloaded from its page (track 7 is on the library's last page: once all three are in)
    await L.until(() => L.pageReqs(mock).length >= 3);
    await L.until(() => page.evaluate(() => { window.openTrackDetail(7); return document.getElementById('track-detail-view').style.display === 'block'; }));
    await L.until(() => page.evaluate(() => Boolean(document.getElementById('td-download-btn')?.offsetParent)));
    await page.click('#td-download-btn');
    await L.until(() => page.evaluate(() => Boolean(JSON.parse(localStorage.getItem('sawt_download_meta') || '{}')['7'])));
    expect((await inCache([OLD]))[0], 'the download kept under the address it had', OLD);
    // The site moves it (and another, not downloaded) to its copy; the app opened again
    mock.db.audio_library.find((t) => t.id === 7).file_url = NEW;
    mock.db.audio_library.find((t) => t.id === 1000).file_url = 'https://media.test.local/1000.m4a';
    const pagesBefore = L.pageReqs(mock).length;
    await page.reload();
    await L.until(() => page.evaluate(() => document.querySelectorAll('#sections-container > *').length > 1));
    await L.until(() => L.pageReqs(mock).length >= pagesBefore + 3, 10000);
    await L.sleep(800);
    const mark = mock.log.length;
    await playTitle(page, 'قصيدة الصفحة الأخيرة');
    await L.until(() => mock.log.slice(mark).some((e) => e.kind === 'media'));
    const asked = () => mock.log.slice(mark).filter((e) => e.kind === 'media').map((e) => e.path);
    expect(asked().includes('/7.wav') && !asked().includes('/7.m4a'), 'played from its download, not its new address', asked());
    // A track not downloaded plays from its new address
    const mark2 = mock.log.length;
    await playTitle(page, 'قصيدة الصفحة الثانية');
    await L.until(() => mock.log.slice(mark2).some((e) => e.kind === 'media'));
    const asked2 = mock.log.slice(mark2).filter((e) => e.kind === 'media').map((e) => e.path);
    expect(asked2.includes('/1000.m4a'), 'a track not downloaded: its new address', asked2);
    // Deleted from its page: gone under both addresses, and from the details kept
    await page.evaluate(() => window.openTrackDetail(7));
    await L.until(() => page.evaluate(() => document.getElementById('td-download-btn')?.classList.contains('on')));
    await page.click('#td-download-btn');
    await L.until(() => page.evaluate(() => !JSON.parse(localStorage.getItem('sawt_download_meta') || '{}')['7']));
    await L.sleep(300);
    expect((await inCache([OLD, NEW])).every((x) => !x), 'deleted: nothing left in the cache under either address', await inCache([OLD, NEW]));
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T26', 'A shared track opens at once from its own row, before the library: it plays; next, previous, its reciter and the search say the library is coming, then work; the library comes after its sound begins, or a few seconds without play; a second visit under the service worker the same', async ({ browser, expect }) => {
    const shownTrack = (page) => page.evaluate(() => document.getElementById('track-detail-view').style.display === 'block' && document.getElementById('td-title').textContent);
    const back = async (page) => { await page.evaluate(() => history.back()); await L.sleep(250); };
    {
      // The library held back (a slow connection) until the test lets it come
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      const { page, mock } = await L.newPage(browser, { libraryFiles: true, hooks: { files: () => gate } });
      const t0 = Date.now();
      await page.goto(L.APP + '?track=1000');
      await page.locator('#td-play-btn').waitFor({ state: 'visible', timeout: 5000 });
      const shownMs = Date.now() - t0;
      expect(String(await shownTrack(page)).includes('قصيدة الصفحة الثانية'), 'the shared track\'s page, before the library', { shownMs });
      const own = mock.log.filter((e) => e.path === '/rest/v1/audio_library' && /select=id%2Ctitle/.test(e.query || '') && /id=eq\.1000/.test(e.query || ''));
      expect(own.length === 1 && own[0].method === 'GET', 'its own row, read once (a GET)', own.map((e) => `${e.method} ${e.query}`));
      expect(!mock.log.some((e) => e.kind === 'files'), 'the library not asked for yet: the track first', mock.log.filter((e) => e.kind === 'files').map((e) => e.path));
      expect(await page.evaluate(() => location.search === ''), 'the link taken from the address (a refresh does not open it again)');
      expect(await page.evaluate(() => document.getElementById('td-similar-list').textContent.includes('جارٍ تحميل')), 'what is like it: coming');

      // Played before the library: the track alone, and its sound asks for the library
      await page.click('#td-play-btn');
      await L.until(() => page.evaluate(() => document.body.classList.contains('np-playing')));
      expect(await page.evaluate(() => document.body.classList.contains('np-playing')), 'it plays before the library');
      expect((await L.miniPlayer(page)).title.includes('قصيدة الصفحة الثانية'), 'the shared track in the player');
      await L.until(() => mock.log.some((e) => e.kind === 'files'), 4000);
      expect(mock.log.some((e) => e.kind === 'files'), 'its sound begun: the library asked for');

      // Next before the library: said, nothing else changes; previous: back to its start
      await page.evaluate(() => window.playNext());
      await L.sleep(150);
      const said = await page.textContent('#toast');
      expect(said.includes('جارٍ تحميل المكتبة'), 'next: the library is coming', said);
      await page.evaluate(() => window.playNext()); // pressed twice: still one step once it comes
      await page.evaluate(() => window.playPrev());
      await L.sleep(150);
      expect((await L.miniPlayer(page)).title.includes('قصيدة الصفحة الثانية'), 'still the shared track');

      // Its reciter's page before the library: their name, and that it is coming
      await page.click('#td-artist-row');
      await L.until(() => page.evaluate(() => document.getElementById('page-view').textContent.includes('جارٍ تحميل المكتبة')));
      const rc = await page.evaluate(() => document.getElementById('page-view').innerText);
      expect(rc.includes('رادود 1') && rc.includes('جارٍ تحميل المكتبة'), 'the reciter\'s page: their name, the library coming', rc.slice(0, 80));
      await back(page);

      // The search before the library: coming, not "nothing found"
      await page.evaluate(() => window.openSearchPage('الصفحة الأخيرة', true));
      await L.until(() => page.evaluate(() => (document.querySelector('#page-view .sp-body')?.textContent || '').includes('جارٍ تحميل المكتبة')));
      const waiting = await page.evaluate(() => document.querySelector('#page-view .sp-body').textContent);
      expect(waiting.includes('جارٍ تحميل المكتبة') && !waiting.includes('لم يتم العثور'), 'the search: the library coming', waiting);
      await page.evaluate(() => { document.querySelector('#page-view .sp-input').dataset.mark = 'kept'; });

      // The library comes
      release();
      await L.until(() => page.evaluate(() => (document.querySelector('#page-view .sp-body')?.textContent || '').includes('قصيدة الصفحة الأخيرة')), 10000);
      expect(await page.evaluate(() => document.querySelector('#page-view .sp-body').textContent.includes('قصيدة الصفحة الأخيرة')), 'the results painted once it is in');
      expect(await page.evaluate(() => document.querySelector('#page-view .sp-input')?.dataset.mark === 'kept'), 'the same field (the keyboard not lost)');
      // The "next" asked for meanwhile, done once: the track's radio, its next track
      await L.until(async () => !(await L.miniPlayer(page)).title.includes('قصيدة الصفحة الثانية'), 6000);
      const after = (await L.miniPlayer(page)).title;
      expect(after && !after.includes('قصيدة الصفحة الثانية'), 'next, once the library came: the radio\'s next track', after);
      await L.sleep(600);
      expect((await L.miniPlayer(page)).title === after, 'one step only (pressed twice before)', { after, now: (await L.miniPlayer(page)).title });

      // Back to the track's page: what is like it, now; then the home, drawn behind it
      await back(page);
      await L.until(() => page.evaluate(() => document.querySelectorAll('#td-similar-list .track-item').length > 0));
      expect(await page.evaluate(() => document.querySelectorAll('#td-similar-list .track-item').length > 0), 'the track\'s page: what is like it');
      await back(page);
      await L.until(() => page.evaluate(() => document.querySelectorAll('#sections-container > *').length > 1));
      expect(await page.evaluate(() => document.querySelectorAll('#sections-container > *').length > 1), 'the home, drawn');
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }
    {
      // Not played: the library comes after a few seconds by itself; the home is drawn behind the page; one page only
      const { page, mock } = await L.newPage(browser, { libraryFiles: true });
      await page.goto(L.APP + '?track=1000');
      await page.locator('#td-play-btn').waitFor({ state: 'visible', timeout: 5000 });
      const shownAt = Date.now();
      await L.until(() => mock.log.some((e) => e.kind === 'files'), 8000);
      const first = mock.log.find((e) => e.kind === 'files');
      expect(first && first.t - shownAt >= 2000, 'without play: the library a few seconds after the page', first && first.t - shownAt);
      await L.until(() => page.evaluate(() => document.querySelectorAll('#td-similar-list .track-item').length > 0));
      expect(String(await shownTrack(page)).includes('قصيدة الصفحة الثانية'), 'the track\'s page stays, now with what is like it');
      await L.until(() => page.evaluate(() => document.querySelectorAll('#sections-container > *').length > 1));
      expect(await page.evaluate(() => document.querySelectorAll('#sections-container > *').length > 1), 'the home drawn behind it');
      expect(!(await L.miniPlayer(page)).title.includes('قصيدة الصفحة الثانية'), 'nothing played by itself');
      await back(page);
      expect(!(await shownTrack(page)), 'one back: the home (the page opened once)');
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }
    {
      // A track that is no more: said, and the home as usual
      const { page } = await L.newPage(browser, { libraryFiles: true });
      await page.goto(L.APP + '?track=99999');
      await L.until(() => page.evaluate(() => document.getElementById('toast').textContent.includes('غير موجود')), 5000);
      expect((await page.textContent('#toast')).includes('غير موجود'), 'gone: said');
      await L.until(() => page.evaluate(() => document.querySelectorAll('#sections-container > *').length > 1));
      expect(await page.evaluate(() => document.querySelectorAll('#sections-container > *').length > 1), 'the home as usual');
      expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
    }
    {
      // Its own row not had (the server failing): with the library, as before
      const hooks = { any: (e) => (e.method === 'GET' && e.path === '/rest/v1/audio_library' && /id=eq\.1000/.test(e.query) ? { status: 500, body: { message: 'down' } } : undefined) };
      const { page } = await L.newPage(browser, { libraryFiles: true, hooks });
      await page.goto(L.APP + '?track=1000');
      await L.until(async () => String(await shownTrack(page)).includes('قصيدة الصفحة الثانية'), 8000);
      expect(String(await shownTrack(page)).includes('قصيدة الصفحة الثانية'), 'its row failing: opened from the library');
      expect(realErrors(page).filter((x) => !/500|shared track/.test(x)).length === 0, 'no other page errors', realErrors(page));
    }
    {
      // A second visit under the service worker (the installed app), by a shared link; then offline
      const { page, mock, ctx } = await L.newPage(browser, { libraryFiles: true, serviceWorkers: 'allow' });
      await L.boot(page, mock);
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await page.reload();
      await L.until(() => page.evaluate(() => !!navigator.serviceWorker.controller), 8000);
      await page.goto(L.APP + '?track=1000');
      await page.locator('#td-play-btn').waitFor({ state: 'visible', timeout: 8000 });
      expect(await page.evaluate(() => !!navigator.serviceWorker.controller), 'the second visit under the service worker');
      await page.click('#td-play-btn');
      await L.until(() => page.evaluate(() => document.body.classList.contains('np-playing')));
      expect(await page.evaluate(() => document.body.classList.contains('np-playing')), 'it plays');
      await L.until(() => page.evaluate(() => document.querySelectorAll('#td-similar-list .track-item').length > 0), 10000);
      expect(await page.evaluate(() => document.querySelectorAll('#td-similar-list .track-item').length > 0), 'the library in, read in its worker');
      const kept = await page.evaluate(async () => (await (await caches.open('sawt-alahzan-app-v6')).keys()).map((r) => new URL(r.url).pathname));
      expect(kept.some((p) => /\/assets\/library_worker-[\w-]{8}\.js$/.test(p)), 'the worker\'s file kept by the service worker, as the app\'s other files', kept.filter((p) => /assets/.test(p)));
      const before = page.errors.length;
      await ctx.setOffline(true);
      await page.goto(L.APP + '?track=1000').catch(() => {});
      await L.until(() => page.evaluate(() => Boolean(document.querySelector('.offline-banner') || document.getElementById('td-play-btn')?.offsetParent)), 10000);
      const shown = await page.evaluate(() => (document.querySelector('.offline-banner') ? 'offline screen' : document.getElementById('td-play-btn')?.offsetParent ? 'track page' : 'nothing'));
      expect(shown !== 'nothing', 'offline: the app from its copy (the offline screen or the page)', shown);
      const thrown = page.errors.slice(before).filter((x) => !x.startsWith('console:'));
      expect(thrown.length === 0, 'offline: nothing thrown', thrown);
      await ctx.setOffline(false);
    }
  });

  await test('T27', 'Smooth getting about: the ring moves with no transition; back to the home after a track, only its listening sections drawn again (the rest the same elements); the home kept laid out, hidden, behind another view; a reciter\'s many albums drawn as the row is scrolled; the search tab\'s counts, drawn once', async ({ browser, expect }) => {
    // رادود 2 with 50 albums of 5 tracks (its 250 tracks)
    const albums = (db) => { let n = 0; for (const t of db.audio_library) if (t.reciter_name === 'رادود 2') t.album = `ألبوم ${Math.floor(n++ / 5) + 1}`; };
    const { page, mock } = await L.newPage(browser, { db: albums, wavSeconds: 30 });
    await L.boot(page, mock);
    const homeShown = () => page.evaluate(() => { const h = document.getElementById('home-view'); return getComputedStyle(h).display === 'block' && !h.classList.contains('view-kept'); });
    const play = async (id) => {
      await page.evaluate((i) => window.openTrackDetail(i), id);
      await page.locator('#td-play-btn').waitFor({ state: 'visible' });
      // Its fade in over first (tapped while it moves, the test's click scrolls the page to find it)
      await page.evaluate(() => Promise.all(document.getElementById('track-detail-view').getAnimations().map((a) => a.finished)));
      await page.click('#td-play-btn');
      await L.until(() => page.evaluate(() => document.body.classList.contains('np-playing')));
      return page.evaluate(() => document.getElementById('td-title').textContent);
    };
    // Each home section marked: the same element later, or one drawn again
    const mark = () => page.evaluate(() => { window.__marks = new Map([...document.querySelectorAll('#sections-container > [data-home]')].map((el) => [el.dataset.home, el])); });
    const kept = () => page.evaluate(() => {
      const now = [...document.querySelectorAll('#sections-container > [data-home]')];
      return { order: now.map((el) => el.dataset.home), same: now.filter((el) => window.__marks?.get(el.dataset.home) === el).map((el) => el.dataset.home) };
    });

    // 1. The ring: no transition, and it moves as the track plays
    const first = await play(2400);
    const ring = await page.evaluate(() => { const r = document.getElementById('mp-ring-fill'); return { prop: getComputedStyle(r).transitionProperty, dur: getComputedStyle(r).transitionDuration, at: r.style.strokeDashoffset }; });
    expect(!/stroke-dashoffset|all/.test(ring.prop) || ring.dur.split(',').every((d) => parseFloat(d) === 0), 'the ring: no transition', ring);
    await L.sleep(1500);
    const ringLater = await page.evaluate(() => document.getElementById('mp-ring-fill').style.strokeDashoffset);
    expect(ringLater && ringLater !== ring.at && parseFloat(ringLater) < 136.66, 'the ring moves as it plays', { before: ring.at, after: ringLater });

    // 2. The first track played: the home is a returning listener's now, drawn whole
    await page.evaluate(() => window.goHome());
    expect(await homeShown(), 'the home on screen');
    await L.until(async () => (await kept()).order.includes('recents'));
    let home = await kept();
    expect(home.order.includes('recents'), 'a returning listener\'s home, drawn whole (its recently played section)', home.order);
    expect(await page.evaluate((t) => document.querySelector('#sections-container [data-home="recents"] .mini-row .ellipsis')?.textContent?.includes(t), first), 'the track played, first in its recently played', first);

    // 3. The home kept laid out behind the search tab: hidden, nothing in it to focus
    await mark();
    await page.evaluate(() => window.goSearch());
    const behind = await page.evaluate(() => {
      const h = document.getElementById('home-view');
      const b = h.querySelector('button, [tabindex]');
      if (b) b.focus();
      return { kept: h.classList.contains('view-kept'), height: h.getBoundingClientRect().height, focused: !!b && document.activeElement === b, cardShown: h.querySelector('.square-card')?.checkVisibility() };
    });
    expect(behind.kept && behind.height === 0 && !behind.focused && behind.cardShown === false, 'the home behind the search tab: kept, no height, not shown, nothing in it focused', behind);
    expect(await page.locator('#sections-container .square-card').first().isVisible() === false, 'its cards not visible');
    expect(await page.locator('#genre-grid .genre-card').first().isVisible(), 'the search tab on screen');
    await page.evaluate(() => window.goHome());
    home = await kept();
    expect(await homeShown() && home.same.length === home.order.length, 'back to it, nothing played: the same home, not drawn again', home);

    // 4. Another track played: back home, only the listening sections drawn again, in place
    const second = await play(2300);
    await page.evaluate(() => window.goSearch());
    await page.evaluate(() => window.goHome());
    const after = await kept();
    const listening = ['quick', 'mixes', 'recents', 'radios', 'albums', 'return', 'similar', 'more'];
    const others = after.order.filter((k) => !listening.includes(k));
    expect(JSON.stringify(after.order) === JSON.stringify(home.order), 'the same sections, in the same order', { before: home.order, after: after.order });
    expect(others.length > 3 && others.every((k) => after.same.includes(k)), 'the other sections: the same elements, not drawn again', { others, same: after.same });
    expect(!after.same.includes('recents'), 'its recently played drawn again', after.same);
    const recentFirst = await page.evaluate(() => document.querySelector('#sections-container [data-home="recents"] .mini-row .ellipsis')?.textContent || '');
    expect(recentFirst.includes(second), 'the second track first in its recently played', { recentFirst, second });
    const animated = await page.evaluate(() => document.querySelector('#sections-container [data-home="recents"]').classList.contains('animate-in'));
    expect(!animated, 'drawn again in place: no fade in');
    await mark();
    await page.evaluate(() => window.goSearch());
    await page.evaluate(() => window.goHome());
    const again = await kept();
    expect(again.same.length === again.order.length, 'and once drawn, not again', again);

    // 4b. A like (the home's shape: their likes): the whole home drawn again off
    // screen, the home as it was kept on screen meanwhile, then put in its place
    await mark();
    await page.evaluate(() => window.goSearch());
    await page.click('#mp-like-btn');
    const during = await page.evaluate(() => {
      window.goHome();
      const now = [...document.querySelectorAll('#sections-container > [data-home]')];
      return { order: now.map((el) => el.dataset.home), same: now.filter((el) => window.__marks.get(el.dataset.home) === el).length };
    });
    expect(during.same === during.order.length && !during.order.includes('likes'), 'meanwhile, the home as it was, on screen', during);
    await L.until(async () => (await kept()).order.includes('likes'));
    const liked = await kept();
    expect(liked.order.includes('likes') && liked.same.length === 0, 'then the whole home drawn again, its likes in it', liked);
    expect(await page.evaluate(() => document.querySelectorAll('#sections-container > .animate-in').length === 0), 'put in its place at once, no fade in');

    // 5. The search tab's categories: their counts right, the grid drawn once
    await page.evaluate(() => window.goSearch());
    const cards = await page.evaluate(() => [...document.querySelectorAll('#genre-grid .genre-card')].map((c) => ({ title: c.querySelector('.genre-card-title').firstChild.textContent.trim(), count: c.querySelector('.genre-card-count').textContent })));
    const byTitle = Object.fromEntries(cards.map((c) => [c.title, c.count]));
    expect(cards.length === 4 && ['قصائد حسينية', 'أدعية ومناجاة', 'مواليد', 'نعي'].every((t) => /625/.test(byTitle[t] || '')), 'the four categories with tracks, 625 each', cards);
    await page.evaluate(() => { window.__card = document.querySelector('#genre-grid .genre-card'); });
    await page.evaluate(() => window.goHome());
    await page.evaluate(() => window.goSearch());
    expect(await page.evaluate(() => document.querySelector('#genre-grid .genre-card') === window.__card), 'back to the search tab: the grid not drawn again');

    // 6. A reciter with 50 albums: 12 drawn, the next as the row is scrolled, all of them in the end
    await page.evaluate(() => window.openArtistDetail('رادود 2'));
    await L.until(() => page.locator('#page-view .rc-albums .square-card').count());
    const count = () => page.locator('#page-view .rc-albums .square-card').count();
    const firstCount = await count();
    expect(firstCount === 12, 'the albums row: its first 12 cards', firstCount);
    for (let i = 0; i < 10 && (await count()) < 50; i++) {
      await page.evaluate(() => document.querySelector('#page-view .rc-albums .horizontal-scroller').lastElementChild.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'instant' }));
      await L.sleep(250);
    }
    const names = await page.evaluate(() => [...document.querySelectorAll('#page-view .rc-albums .square-title')].map((x) => x.textContent));
    expect(names.length === 50 && new Set(names).size === 50, 'scrolled along: all 50, each once', { n: names.length, unique: new Set(names).size });
    expect(realErrors(page).length === 0, 'no page errors', realErrors(page));
  });

  await test('T28', 'The owner\'s deletes: a guest or a listener is offered neither; the owner deletes a track (asked first, sent with their session) and it is gone at once; an empty page shows its followers before it goes, a changed count stops it, then it goes and is left', async ({ browser, expect }) => {
    const { page, mock } = await L.newPage(browser, { wavSeconds: 120 });
    mock.db.reciters.push({ id: 274, name: 'صفحة فارغة', image_url: null });
    const sent = [];
    let followers = 3;
    // The site's two endpoints as the server answers them (the real ones: scripts/site/admin_delete.test.mjs in the site)
    mock.hooks.site = async (url, req) => {
      if (!url.pathname.startsWith('/api/admin/')) return null;
      let body = null;
      try { body = JSON.parse(req.postData() || 'null'); } catch { body = null; }
      const auth = req.headers().authorization || '';
      let role = null;
      try { role = JSON.parse(Buffer.from(auth.replace(/^Bearer /, '').split('.')[1], 'base64url')).app_metadata?.role || null; } catch { role = null; }
      sent.push({ path: url.pathname, body, role });
      if (role !== 'admin') return { status: 403, body: { error: 'forbidden' } };
      if (url.pathname === '/api/admin/delete-track') {
        mock.db.audio_library = mock.db.audio_library.filter((t) => t.id !== body.id);
        return { status: 200, body: { deleted: body.id, likes: 0, filesRemoved: [], playlists: 0 } };
      }
      if (body?.action === 'empty-check') return { status: 200, body: { reciter: { id: 274, name: 'صفحة فارغة' }, empty: true, followers, deletable: true } };
      if (body?.action === 'delete-empty') {
        if (body.followers < followers) return { status: 409, body: { error: 'followers changed', followers } };
        mock.db.reciters = mock.db.reciters.filter((r) => r.id !== 274);
        return { status: 200, body: { deleted: 274, name: 'صفحة فارغة', followers, files: [] } };
      }
      return { status: 400, body: { error: 'unknown action' } };
    };
    const TITLE = 'قصيدة الصفحة الأخيرة';
    const trackOffer = async () => {
      await page.evaluate(() => window.openCurrentTrackOptions());
      await L.until(() => page.evaluate(() => document.querySelectorAll('#track-options-items .sheet-item').length > 3));
      const has = await page.evaluate(() => !!document.querySelector('#track-options-items .track-delete'));
      return has;
    };
    const pageOffer = async (name) => {
      await page.evaluate((n) => window.openArtistDetail(n), name);
      await L.sleep(400);
      await page.click('#page-bar .page-bar-more');
      await L.until(() => page.evaluate(() => getComputedStyle(document.getElementById('action-modal')).display !== 'none'));
      return page.evaluate(() => !!document.querySelector('#action-sheet .reciter-delete'));
    };
    const back = async () => { await page.goBack(); await L.sleep(350); };
    const confirmShown = () => L.until(() => page.evaluate(() => getComputedStyle(document.getElementById('confirm-modal')).display !== 'none'));

    // A guest, then a listener: neither is offered, nothing is sent
    await L.boot(page, mock);
    await playTitle(page, TITLE);
    expect(!(await trackOffer()), 'a guest: no "حذف المقطع نهائياً"');
    await back();
    expect(!(await pageOffer('صفحة فارغة')), 'a guest: no "حذف صفحة الرادود"');
    await back(); await back();
    await L.googleReturn(page, mock, 'A');
    await playTitle(page, TITLE);
    expect(!(await trackOffer()), 'a listener: no "حذف المقطع نهائياً"');
    await back();
    expect(!(await pageOffer('صفحة فارغة')), 'a listener: no "حذف صفحة الرادود"');
    await back(); await back();
    await page.evaluate(() => window.goProfile());
    await L.sleep(400);
    expect(!(await page.evaluate(() => !!document.querySelector('.fb-empty-pages'))), 'a listener: no list of empty pages');
    expect(sent.length === 0, 'nothing sent to the site\'s admin endpoints', sent.slice());

    // The owner: a track
    await L.googleReturn(page, mock, 'M');
    await playTitle(page, TITLE);
    expect(await trackOffer(), 'the owner: "حذف المقطع نهائياً" in the track\'s options');
    await page.click('#track-options-items .track-delete');
    await confirmShown();
    const asked = await page.evaluate(() => ({ title: document.getElementById('confirm-title').textContent, text: document.getElementById('confirm-text').textContent }));
    expect(asked.title === 'حذف المقطع نهائياً؟' && asked.text.includes(TITLE) && sent.length === 0, 'asked first, the track named, nothing sent yet', asked);
    await page.click('#confirm-ok');
    await L.until(() => sent.some((e) => e.path === '/api/admin/delete-track'));
    const del = sent.find((e) => e.path === '/api/admin/delete-track');
    expect(del.body?.id === 7 && del.role === 'admin', 'sent with the owner\'s session, its id', del);
    await L.until(() => page.evaluate(() => getComputedStyle(document.getElementById('mini-player')).display === 'none'));
    expect(true, 'it was playing: the player emptied');
    await L.search(page, TITLE);
    const rows = await page.evaluate((t) => [...document.querySelectorAll('.track-item .track-title')].filter((x) => x.offsetParent && x.textContent.trim() === t).length, TITLE);
    expect(rows === 0, 'gone from the search at once', rows);

    // The owner: a page with tracks is not offered; the empty one is, its followers counted
    await page.evaluate(() => window.goHome());
    expect(!(await pageOffer('رادود 1')), 'a page with tracks: not offered');
    await back(); await back();
    await page.evaluate(() => window.openEmptyPages());
    await L.sleep(300);
    const listed = await page.evaluate(() => [...document.querySelectorAll('.ep-row .ep-name .ellipsis')].map((x) => x.textContent));
    expect(listed.length === 1 && listed[0] === 'صفحة فارغة', 'the owner\'s list: the empty page alone', listed);
    await back();
    expect(await pageOffer('صفحة فارغة'), 'the owner: "حذف صفحة الرادود" on the empty page');
    await page.click('#action-sheet .reciter-delete');
    await confirmShown();
    const confirmText = async () => (await page.textContent('#confirm-text')).replace(/\u00A0/g, ' ');
    let text = await confirmText();
    expect(text.includes('3 متابعين') && sent.at(-1).body?.action === 'empty-check', 'asked of the site first; then its 3 followers said before it goes', text);
    followers = 4; // one more follows meanwhile
    await page.click('#confirm-ok');
    await L.until(async () => (await page.textContent('#toast')).includes('تغيّر عدد المتابعين'));
    expect(mock.db.reciters.some((r) => r.id === 274) && sent.at(-1).body?.followers === 3, 'a changed count: not deleted, the new count said', await page.textContent('#toast'));
    await page.click('#page-bar .page-bar-more');
    await L.until(() => page.evaluate(() => getComputedStyle(document.getElementById('action-modal')).display !== 'none'));
    await page.click('#action-sheet .reciter-delete');
    await confirmShown();
    text = await confirmText();
    expect(text.includes('4 متابعين'), 'asked again: 4 followers', text);
    await page.click('#confirm-ok');
    await L.until(() => !mock.db.reciters.some((r) => r.id === 274));
    await L.sleep(600);
    const after = await page.evaluate(() => ({ bar: document.querySelector('#page-bar .page-bar-title')?.textContent || '', reciterOpen: document.getElementById('page-view').classList.contains('active') }));
    expect(sent.at(-1).body?.followers === 4, 'deleted with the count shown', sent.at(-1).body);
    expect(!after.reciterOpen || after.bar !== 'صفحة فارغة', 'its page left', after);
    await page.evaluate(() => window.openEmptyPages());
    await L.sleep(300);
    expect((await page.evaluate(() => document.querySelectorAll('.ep-row').length)) === 0, 'no empty page left in the list');
    // The site's 409 above (the count changed) is the browser's own line, not the page's error
    const errors = realErrors(page).filter((e) => !/status of 409/.test(e));
    expect(errors.length === 0, 'no page errors', errors);
  });

  await test('T29', 'Under the service worker: a streamed track\'s sound does not come through it; a downloaded one plays from its download with no connection, moves about in it, and so does its preview', async ({ browser, expect }) => {
    const sound = (id) => `https://soutalahzan.com/sounds/${id}.wav`;
    const db = (d) => { for (const id of [7, 1000]) d.audio_library.find((t) => t.id === id).file_url = sound(id); };
    const { page, mock, ctx } = await L.newPage(browser, { db, wavSeconds: 60, serviceWorkers: 'allow' });
    // The page's sounds: the player's first
    await ctx.addInitScript(() => {
      const Real = window.Audio;
      window.__sounds = [];
      window.Audio = function Audio(...args) { const s = new Real(...args); window.__sounds.push(s); return s; };
    });
    const player = () => page.evaluate(() => { const a = window.__sounds[0]; return { at: a.currentTime, of: a.duration, src: a.currentSrc, playing: !a.paused, error: a.error?.code || 0 }; });
    const playsPast = (s) => L.until(async () => { const p = await player(); return p.playing && !p.error && p.at > s; });
    const served = [];
    page.on('response', (r) => { if (r.url().includes('/sounds/')) served.push({ url: r.url(), worker: r.fromServiceWorker() }); });
    const of = (id) => served.filter((r) => r.url.startsWith(sound(id)));
    const asked = () => mock.log.filter((e) => e.kind === 'media').length;

    await L.boot(page, mock);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await L.until(() => page.evaluate(() => !!navigator.serviceWorker.controller));
    await L.until(() => L.pageReqs(mock).length >= 6);
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller), 'under the service worker');

    // Streamed
    await playTitle(page, 'قصيدة الصفحة الثانية');
    expect(await playsPast(0.5), 'a streamed track plays', await player());
    expect(of(1000).length > 0 && of(1000).every((r) => !r.worker && r.url === sound(1000)), 'its sound: the browser\'s own, unmarked', of(1000));

    // Downloaded, kept under its own address
    await L.until(() => page.evaluate(() => { window.openTrackDetail(7); return document.getElementById('track-detail-view').style.display === 'block'; }));
    await L.until(() => page.evaluate(() => Boolean(document.getElementById('td-download-btn')?.offsetParent)));
    await page.click('#td-download-btn');
    await L.until(() => page.evaluate(() => Boolean(JSON.parse(localStorage.getItem('sawt_download_meta') || '{}')['7'])));
    const kept = await page.evaluate(async () => (await (await caches.open('sawt-alahzan-audio-cache-v1')).keys()).map((r) => r.url).filter((u) => u.includes('/sounds/')));
    expect(kept.length === 1 && kept[0] === sound(7), 'the download kept under its own address, without the mark', kept);

    // No connection: the app opened again, the track from the downloads tab
    await ctx.setOffline(true);
    await page.goto(L.APP).catch(() => {});
    await L.until(() => page.evaluate(() => typeof window.goDownloads === 'function' && Boolean(document.querySelector('.offline-banner'))), 15000);
    const before = asked();
    await page.evaluate(() => window.goDownloads());
    await L.until(() => page.evaluate(() => document.querySelectorAll('#downloads-content .track-item').length > 0));
    await page.evaluate(() => { const row = document.querySelector('#downloads-content .track-item'); (row.querySelector('.track-info') || row).click(); });
    expect(await playsPast(0.5), 'with no connection: the download plays', await player());
    const seekTo = (percent) => page.evaluate((v) => { const r = document.getElementById('fp-progress'); r.value = v; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); }, percent);
    await seekTo(75);
    expect(await playsPast(45.5) && (await player()).at < 50, 'moved on to 0:45: it plays on from there', await player());
    await seekTo(20);
    await L.until(async () => (await player()).at < 20);
    expect(await playsPast(12.5) && (await player()).at < 17, 'moved back to 0:12: it plays on from there', await player());
    expect(Math.round((await player()).of) === 60, 'its whole length known', await player());
    // Its short preview, from the downloads' own page
    await page.evaluate(() => window.openDownloadsPage());
    await L.until(() => page.evaluate(() => Boolean(document.querySelector('#page-view .pv-thumb'))));
    await page.evaluate(() => document.querySelector('#page-view .pv-thumb').click());
    const preview = () => page.evaluate(() => { const a = window.__sounds.at(-1); return { sounds: window.__sounds.length, at: a.currentTime, src: a.currentSrc, playing: !a.paused, error: a.error?.code || 0 }; });
    await L.until(async () => { const v = await preview(); return v.sounds > 1 && v.at > 0.3; });
    const shown = await preview();
    expect(shown.sounds > 1 && shown.at > 0.3 && shown.playing && !shown.error && shown.src === `${sound(7)}?offline=1`, 'its preview plays from the download too', shown);
    // A page of the release before, still open under the new worker: it marks nothing
    const unmarked = await page.evaluate((src) => new Promise((resolve) => {
      const a = document.createElement('audio');
      a.onerror = () => resolve(`error ${a.error.code}`);
      a.ontimeupdate = () => { if (a.currentTime > 0.3) { a.pause(); resolve('plays'); } };
      a.muted = true; a.src = src; a.play().catch(() => {});
    }), sound(7));
    expect(unmarked === 'plays', 'a page of the release before, its downloads unmarked: they play too', unmarked);
    expect(asked() === before, 'nothing asked of the network', mock.log.filter((e) => e.kind === 'media').slice(before));
    const marked = of(7).filter((r) => r.url.endsWith('?offline=1'));
    expect(marked.length > 0 && marked.every((r) => r.worker), 'its sound: marked, from the service worker', of(7));
    const thrown = page.errors.filter((e) => !e.startsWith('console:'));
    expect(thrown.length === 0, 'nothing thrown', thrown);
    await ctx.setOffline(false);
  });

  await test('T30', 'The database refusing every request (its monthly allowance used up): the library from its files however old, shown and searched; the database answering: its own pages instead of old files', async ({ browser, expect }) => {
    const refused = { status: 402, body: { message: 'Service for this project is restricted due to the following violations: exceed_egress_quota.' } };
    {
      const { page, mock } = await L.newPage(browser, { libraryFiles: 'old', hooks: { any: () => refused } });
      await L.boot(page, mock);
      await L.sleep(800);
      expect(!(await page.evaluate(() => Boolean(document.querySelector('.offline-banner')))), 'no "could not reach the server" screen');
      const heads = await page.evaluate(() => [...document.querySelectorAll('#sections-container h2, #sections-container h3')].map((h) => h.textContent.trim()).filter(Boolean));
      expect(heads.length >= 3, 'the home and its sections shown', heads);
      const r = await L.search(page, 'قصيدة الصفحة الأخيرة');
      expect(r.includes('رادود 8'), 'the whole library searchable', r.slice(0, 200));
      const thrown = page.errors.filter((e) => !e.startsWith('console:'));
      expect(thrown.length === 0, 'nothing thrown', thrown);
    }
    {
      const { page, mock } = await L.newPage(browser, { libraryFiles: 'old' });
      await L.boot(page, mock);
      await L.until(() => L.pageReqs(mock).length >= 3);
      await L.sleep(500);
      expect(L.pageReqs(mock).length === 3, 'the database answers: its three pages, not the old files', L.pageReqs(mock).length);
      expect(!mock.log.some((e) => e.kind === 'files' && /tracks-/.test(e.path)), 'the old tracks file not downloaded');
    }
  });

  // The owner's file on soutalahzan.com (src/forced_update.js) and the newest release beside the page, as a test sets them
  const policyFile = (over) => ({ latest_version: '9.0.0', min_supported_version: '1.0.0', force_update: false, changelog: ['سبب التحديث'], ...over });
  async function updatePage(browser, policy, { published = { versionCode: 9000, versionName: '9.0.0', notes: 'الجديد' }, ...opts } = {}) {
    const state = { policy, published, asked: 0 };
    const cover = (url) => {
      if (url.pathname !== '/app/web/version.json') return undefined;
      state.asked++;
      return state.policy ? { status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(state.policy) } : { status: 404, body: '' };
    };
    const made = await L.newPage(browser, { ...opts, hooks: { ...opts.hooks, cover } });
    await made.page.route(/\/sawt-alahzan-app\/version\.json/, (route) => (state.published ? route.fulfill({ json: state.published }) : route.fallback()));
    return { ...made, state };
  }
  const updateScreen = (page) => page.evaluate(() => {
    const view = document.querySelector('.upd');
    return view && { forced: view.classList.contains('upd-forced'), title: view.querySelector('h2').textContent, later: Boolean(view.querySelector('.upd-later')), text: view.innerText };
  });

  await test('T31', 'The forced update: a release older than min_supported_version shows nothing but "update now", which neither back, Escape nor a tap outside takes away; the app under it can\'t be used and its sound stops; updated, it is gone', async ({ browser, expect }) => {
    const { page, mock, state } = await updatePage(browser, null, { published: null, wavSeconds: 30 });
    await L.boot(page, mock);
    await playTitle(page, 'مقطع تجريبي 2300');
    await L.until(() => page.evaluate(() => document.body.classList.contains('np-playing')));
    // Now too old: seen when the app is come back to, a minute later
    await L.until(() => state.asked === 1);
    state.policy = policyFile({ min_supported_version: '2.0.0' });
    state.published = { versionCode: 9000, versionName: '9.0.0', notes: 'الجديد' };
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 61000; document.dispatchEvent(new Event('visibilitychange')); });
    await L.until(() => page.evaluate(() => Boolean(document.querySelector('.upd-forced'))));
    const shown = await updateScreen(page);
    expect(shown?.forced && !shown.later, 'the screen, with no "later"', shown);
    expect(shown?.text.includes('9.0.0') && shown.text.includes('سبب التحديث'), 'the release to come and what the file says is new');
    expect(await page.evaluate(() => !document.body.classList.contains('np-playing')), 'the sound stopped');
    expect(await page.evaluate(() => document.getElementById('app').inert && document.elementFromPoint(195, 780).closest('.upd-forced') !== null), 'the app under it out of reach');
    expect(await page.evaluate(() => document.activeElement?.className === 'upd-now'), 'its button has the focus');
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await page.evaluate(() => history.back());
    await L.sleep(400);
    expect((await updateScreen(page))?.forced, 'Escape, a tap outside and back leave it', page.url());
    await page.evaluate(() => { document.activeElement.blur(); document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); });
    await L.sleep(300);
    expect(await page.evaluate(() => !document.body.classList.contains('np-playing')), 'Space does not play under it');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/forced.png` });
    // Updated: the page loaded again is the newest (nothing newer than it is published)
    state.published = null;
    await Promise.all([page.waitForNavigation(), page.click('.upd-now')]);
    await L.until(() => state.asked >= 3, 6000);
    await L.sleep(500);
    expect((await updateScreen(page)) === null, 'after it: the app opens as usual');
    expect(realErrors(page).filter((e) => !/404/.test(e)).length === 0, 'nothing thrown', realErrors(page));
  });

  await test('T32', 'force_update: a release before latest_version is stopped as it opens, even one whose update was put off; the profile\'s own check stops it too', async ({ browser, expect }) => {
    const { page, mock, state } = await updatePage(browser, policyFile({ force_update: true }));
    await page.addInitScript(() => { if (location.protocol === 'http:') localStorage.setItem('sawt_update_later', JSON.stringify({ code: 9000, at: Date.now() })); });
    await L.boot(page, mock);
    await L.until(() => page.evaluate(() => Boolean(document.querySelector('.upd'))), 6000);
    expect((await updateScreen(page))?.forced, 'stopped as it opens', await updateScreen(page));
    state.policy = policyFile();
    await page.reload();
    await L.sleep(3500);
    expect((await updateScreen(page)) === null, 'no longer asked for: opens, the put off update not offered');
    state.policy = policyFile({ force_update: true });
    await page.evaluate(() => window.checkForUpdate());
    expect((await updateScreen(page))?.forced, 'asked for from the profile: stopped', await updateScreen(page));
  });

  await test('T33', 'The forced update blocks no one by mistake: no file, one that is not right, no connection to it, or nothing newer to load; an upload under way is let finish first', async ({ browser, expect }) => {
    const strict = policyFile({ min_supported_version: '9.0.0', force_update: true });
    for (const [what, policy, extra] of [
      ['no file', null, {}], ['a file that is not right', { ...strict, min_supported_version: 9 }, {}],
      ['no connection to it', null, { offline: true }],
    ]) {
      const { ctx, page, mock } = await updatePage(browser, policy);
      if (extra.offline) await page.route(/soutalahzan\.com\/app\//, (route) => route.abort('internetdisconnected'));
      await L.boot(page, mock);
      await L.until(() => page.evaluate(() => Boolean(document.querySelector('.upd'))), 6000);
      const shown = await updateScreen(page);
      expect(shown && !shown.forced && shown.later, `${what}: the update only offered, as before`, shown);
      await ctx.close();
    }
    {
      const { ctx, page, mock, state } = await updatePage(browser, strict, { published: null });
      await L.boot(page, mock);
      await L.until(() => state.asked > 0, 6000);
      await L.sleep(500);
      expect(state.asked > 0 && (await updateScreen(page)) === null, 'nothing newer published: not blocked');
      await ctx.close();
    }
    {
      let finish;
      const held = new Promise((r) => { finish = r; });
      let sending = false;
      const { page, mock } = await updatePage(browser, strict, { hooks: { site: async (url) => { if (url.pathname === '/api/upload') { sending = true; await held; } } } });
      await page.clock.install(); // the check waits until the upload has begun
      await L.googleReturn(page, mock, 'A');
      await page.evaluate(() => window.openUploadPage());
      await L.until(() => page.locator('#page-view .up-files').count());
      await page.locator('#page-view .up-files').setInputFiles({ name: 'رادود 1 - قصيدة تجربة جديدة.wav', mimeType: 'audio/wav', buffer: wavFile(2) });
      await L.until(() => page.evaluate(() => /رفع مقطع/.test(document.querySelector('#page-view .up-bar')?.innerText || '')));
      await page.click('#page-view .up-bar .up-gold');
      await L.until(() => sending);
      await page.evaluate(() => window.checkForUpdate());
      await page.clock.runFor(4000);
      expect(sending && (await updateScreen(page)) === null, 'an upload under way: not stopped');
      finish();
      await L.until(() => mock.log.some((e) => e.path === '/rest/v1/audio_library' && e.method === 'POST'));
      await L.until(async () => { await page.clock.runFor(2000); return (await updateScreen(page))?.forced; });
      expect((await updateScreen(page))?.forced, 'the upload done: stopped then');
    }
  });

  await test('T34', 'The forced update over a reciter\'s previews: their sound stops too, and does not start again', async ({ browser, expect }) => {
    const { page, mock, state } = await updatePage(browser, null, { published: null, wavSeconds: 30 });
    await page.addInitScript(() => { const Real = window.Audio; window.__sounds = []; window.Audio = function Audio(...a) { const s = new Real(...a); window.__sounds.push(s); return s; }; });
    await L.boot(page, mock);
    await L.until(() => state.asked === 1);
    await page.evaluate(() => window.openArtistDetail('رادود 1'));
    await page.locator('#page-view .pv-thumb').waitFor({ state: 'visible' });
    await page.evaluate(() => document.querySelector('#page-view .pv-thumb').click());
    const playing = () => page.evaluate(() => window.__sounds.some((s) => !s.paused));
    await L.until(playing);
    expect(await playing(), 'a preview plays');
    state.policy = policyFile({ min_supported_version: '2.0.0' });
    state.published = { versionCode: 9000, versionName: '9.0.0', notes: '' };
    await page.evaluate(() => window.checkForUpdate());
    await L.until(async () => !(await playing()), 2000);
    expect((await updateScreen(page))?.forced && !(await playing()), 'stopped with the screen');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await L.sleep(500);
    expect(!(await playing()), 'come back to: still silent');
  });

  if (server) server.kill();
  const failed = results.filter((r) => r.status !== 'passed');
  console.log(`
${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
