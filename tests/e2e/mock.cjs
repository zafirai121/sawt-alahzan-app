// A stand-in for the app's Supabase project and site API, served from inside the
// browser test (page.route): nothing leaves this machine.
const SB = 'https://ckhtndmrcypkqrpjlzli.supabase.co';
const SITE = 'https://web.soutalahzan.com';

const USERS = {
  A: { id: 'aaaaaaaa-0000-4000-8000-00000000000a', email: 'a@test.local', name: 'حساب أ', password: 'pass-a-123' },
  B: { id: 'bbbbbbbb-0000-4000-8000-00000000000b', email: 'b@test.local', name: 'حساب ب', password: 'pass-b-123' },
  // The site's admin (app_metadata.role, as the database's is_admin() reads it)
  M: { id: 'cccccccc-0000-4000-8000-00000000000c', email: 'admin@test.local', name: 'المدير', password: 'pass-m-123', admin: true },
};
// A listener who uploaded a track and has no name to show (no profile row)
const NAMELESS = 'dddddddd-0000-4000-8000-00000000000d';
// Tracks for the listeners' side (src/social.js): one uploaded by a listener (A), one by the admin,
// one by a listener without a name; the first with comments enough for two pages
const SOCIAL = { byA: 2400, byAdmin: 2401, byNameless: 2402, comments: 25 };
const b64u = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function jwtFor(u, n = 0) {
  const now = Math.floor(Date.now() / 1000);
  const appMeta = { provider: 'email', providers: ['email'], ...(u.admin ? { role: 'admin' } : {}) };
  return `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: appMeta, is_anonymous: false, iat: now, exp: now + 3600, session_id: `s-${u.id}-${n}` })}.${b64u('sig')}`;
}
const userObj = (u) => ({
  id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, is_anonymous: false,
  app_metadata: { provider: 'google', providers: ['google'], ...(u.admin ? { role: 'admin' } : {}) },
  user_metadata: { full_name: u.name, name: u.name, email: u.email },
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
});
let sessionN = 0;
function sessionFor(u) {
  sessionN++;
  const now = Math.floor(Date.now() / 1000);
  return { access_token: jwtFor(u, sessionN), token_type: 'bearer', expires_in: 3600, expires_at: now + 3600, refresh_token: `rt-${u.id}-${sessionN}`, user: userObj(u) };
}
const userByJwt = (auth) => {
  try { const sub = JSON.parse(Buffer.from(auth.replace(/^Bearer /, '').split('.')[1], 'base64url')).sub; return Object.values(USERS).find((u) => u.id === sub) || null; } catch { return null; }
};
const userByRefresh = (rt) => Object.values(USERS).find((u) => rt && rt.startsWith(`rt-${u.id}`)) || null;

// The library: 2500 tracks, three pages of 1000 (newest id first)
function makeDb() {
  const tracks = [];
  for (let id = 1; id <= 2500; id++) {
    let title = `مقطع تجريبي ${id}`;
    if (id === 7) title = 'قصيدة الصفحة الأخيرة';
    if (id === 1000) title = 'قصيدة الصفحة الثانية';
    tracks.push({
      id, title, file_name: `${id}.mp3`, reciter_name: `رادود ${(id % 10) + 1}`, reciter_id: (id % 10) + 1,
      image_url: `https://img.test.local/${id}.png`, file_url: `https://media.test.local/${id}.wav`,
      category: ['latmiya', 'dua', 'muwalid', 'naei'][id % 4], duration: 60 + (id % 300), listen_count: id % 97, user_id: null, album: '',
      created_at: '2026-01-01T00:00:00Z',
    });
  }
  const reciters = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `رادود ${i + 1}`, image_url: `https://img.test.local/r${i + 1}.png` }));
  const A = USERS.A.id, B = USERS.B.id;
  const set = (id, fields) => Object.assign(tracks.find((t) => t.id === id), fields);
  set(SOCIAL.byA, { user_id: A, title: 'مقطع رفعه مستمع', created_at: '2026-12-10T09:30:00Z' });
  set(SOCIAL.byAdmin, { user_id: USERS.M.id, title: 'مقطع رفعته الإدارة', created_at: '2026-11-03T09:30:00Z' });
  set(SOCIAL.byNameless, { user_id: NAMELESS, title: 'مقطع رفعه مستمع بلا اسم', created_at: '2026-12-01T09:30:00Z' });
  const comments = Array.from({ length: SOCIAL.comments }, (_, i) => ({
    id: i + 1, track_id: SOCIAL.byA, user_id: i % 2 ? A : B, body: `تعليق رقم ${i + 1}`,
    created_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
  }));
  return {
    audio_library: tracks,
    reciters,
    favorites: [{ user_id: A, poem_id: 'cloud_2500' }, { user_id: A, poem_id: 'cloud_2499' }, { user_id: B, poem_id: 'cloud_2497' }],
    user_playlists: [
      { user_id: A, id: 'pl_a', title: 'قائمة أ الخاصة', tracks: ['cloud_2498'], created_at: '2026-01-01' },
      { user_id: B, id: 'pl_b', title: 'قائمة ب الخاصة', tracks: ['cloud_2496'], created_at: '2026-01-01' },
    ],
    follows: [{ follower_id: A, followed_reciter_id: 3 }, { follower_id: B, followed_reciter_id: 8 }],
    profiles: [{ id: A, display_name: 'اسم أ', avatar_url: null }, { id: B, display_name: 'اسم ب', avatar_url: 'https://img.test.local/avatar-b.png' }],
    // supabase/social.sql's two tables (read and written only through its functions, see rpc below)
    track_likes: [{ track_id: SOCIAL.byA, user_id: B }, { track_id: SOCIAL.byA, user_id: NAMELESS }],
    track_comments: comments,
  };
}

// 1 s of silence, 8 kHz mono 16-bit
function silentWav(seconds = 1) {
  const n = 8000 * seconds * 2, b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function applyFilters(rows, params) {
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    const m = /^(eq|neq|in|gt|lt|is)\.(.*)$/.exec(v);
    if (!m) continue;
    const [, op, val] = m;
    if (op === 'eq') rows = rows.filter((r) => String(r[k]) === val);
    else if (op === 'neq') rows = rows.filter((r) => String(r[k]) !== val);
    else if (op === 'in') { const set = new Set(val.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''))); rows = rows.filter((r) => set.has(String(r[k]))); }
    else if (op === 'is') rows = rows.filter((r) => (val === 'null' ? r[k] == null : true));
    else if (op === 'gt') rows = rows.filter((r) => Number(r[k]) > Number(val));
    else if (op === 'lt') rows = rows.filter((r) => Number(r[k]) < Number(val));
  }
  return rows;
}

// The library's files on soutalahzan.com (src/library_snapshot.js), made from
// the library as the website makes them, but for its [newest] tracks, added
// since (the app asks the database for those). "tampered": the tracks file
// is not what its pointer says. "old": last checked five days ago.
const FILE_COLUMNS = ['id', 'title', 'file_name', 'reciter_name', 'reciter_id', 'image_url', 'file_url', 'category', 'duration', 'listen_count', 'user_id', 'album'];
function libraryFiles(db, mode, newest = 2) {
  const { createHash } = require('node:crypto');
  const pick = (row, cols) => Object.fromEntries(cols.filter((c) => c in row).map((c) => [c, row[c]]));
  const tracks = [...db.audio_library].sort((a, b) => b.id - a.id).slice(newest).map((r) => pick(r, FILE_COLUMNS));
  const reciters = db.reciters.map((r) => pick(r, ['id', 'name', 'image_url']));
  const at = new Date(Date.now() - (mode === 'old' ? 5 * 24 * 3600 * 1000 : 0)).toISOString();
  const pointer = { version: 1, generated_at: at, checked_at: at, content_hash: '0'.repeat(64) };
  const files = {};
  for (const [kind, list] of [['tracks', tracks], ['reciters', reciters]]) {
    const body = JSON.stringify(list);
    const sha = createHash('sha256').update(body).digest('hex');
    const path = `/library/v1/${kind}-${sha.slice(0, 16)}.json`;
    files[path] = mode === 'tampered' && kind === 'tracks' ? JSON.stringify(list.slice(1)) : body;
    pointer[kind] = { url: `https://soutalahzan.com${path}`, sha256: sha, count: list.length, bytes: Buffer.byteLength(body), ...(kind === 'tracks' && { max_id: list[0].id }) };
  }
  files['/library/v1/latest.json'] = JSON.stringify(pointer);
  return files;
}

function createMock(opts = {}) {
  const db = makeDb();
  if (opts.db) opts.db(db); // a test's own changes to the library
  const log = [];          // every request: { method, path, query, body, user }
  const hooks = opts.hooks || {}; // per-test changes: (req) => response | undefined
  const wav = silentWav(opts.wavSeconds || 1);
  let uploadsN = 0;
  let files = null;

  async function handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    const origin = req.headers().origin || '*';
    const cors = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': req.headers()['access-control-request-headers'] || '*',
      'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS,HEAD,PUT',
      'access-control-expose-headers': 'content-range, x-total-count',
    };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (status, body, extra = {}) => route.fulfill({ status, headers: { ...cors, 'content-type': 'application/json', ...extra }, body: body === undefined ? '' : JSON.stringify(body) });

    if (url.origin === 'https://img.test.local') return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'image/png' }, body: PNG });
    if (url.origin === 'https://media.test.local') {
      const entry = { method, path: url.pathname, kind: 'media' };
      log.push(entry);
      if (hooks.media) { const r = await hooks.media(url, req); if (r) return route.fulfill({ headers: cors, ...r }); }
      return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'audio/wav', 'accept-ranges': 'none' }, body: wav });
    }
    if (url.origin === SITE) {
      log.push({ method, path: url.pathname, kind: 'site', query: url.search });
      if (hooks.site) { const r = await hooks.site(url, req); if (r) return json(r.status, r.body, r.headers); }
      // A file into the site's storage: its address back
      if (url.pathname === '/api/upload' && method === 'POST') {
        uploadsN++;
        return json(200, { url: `https://media.test.local/up-${uploadsN}.${url.searchParams.get('ext') || 'mp3'}` });
      }
      // The site's password gate (src/login.js): a session for the right password, 401 otherwise
      if (url.pathname === '/api/login' && method === 'POST') {
        let b = null;
        try { b = JSON.parse(req.postData() || 'null'); } catch { b = null; }
        const u = Object.values(USERS).find((x) => x.email === b?.email && x.password === b?.password);
        return u ? json(200, sessionFor(u)) : json(401, { next: null });
      }
      return json(200, {});
    }
    // Covers on soutalahzan.com (as stored, their small copies, resized), when this test serves them
    if (url.origin === 'https://soutalahzan.com' && hooks.cover) {
      const r = await hooks.cover(url, req);
      if (r) { log.push({ method, path: url.pathname, kind: 'cover', query: url.search, status: r.status }); return route.fulfill({ headers: cors, ...r }); }
    }
    // Tracks on soutalahzan.com, answered as it does: the part asked for
    if (url.origin === 'https://soutalahzan.com' && url.pathname.startsWith('/sounds/')) {
      const range = req.headers().range || '';
      log.push({ method, path: url.pathname, kind: 'media', query: url.search, range });
      const m = /^bytes=(\d+)-(\d*)$/.exec(range);
      const type = { ...cors, 'content-type': 'audio/wav', 'accept-ranges': 'bytes' };
      if (!m) return route.fulfill({ status: 200, headers: type, body: wav });
      const end = m[2] ? Math.min(Number(m[2]), wav.length - 1) : wav.length - 1;
      return route.fulfill({ status: 206, headers: { ...type, 'content-range': `bytes ${m[1]}-${end}/${wav.length}` }, body: wav.subarray(Number(m[1]), end + 1) });
    }
    // The library's files, when this test has them (otherwise none, as before they were made)
    if (url.origin === 'https://soutalahzan.com' && url.pathname.startsWith('/library/v1/') && opts.libraryFiles) {
      log.push({ method, path: url.pathname, kind: 'files', query: url.search, t: Date.now() });
      if (hooks.files) await hooks.files(url, req); // a test holding the files back (a slow connection)
      files ??= libraryFiles(db, opts.libraryFiles, opts.libraryFiles === 'behind' ? 1000 : 2);
      const file = files[url.pathname];
      return route.fulfill({ status: file ? 200 : 404, headers: { ...cors, 'content-type': 'application/json' }, body: file || '' });
    }
    if (url.origin !== SB) return route.abort(); // fonts and anything else: offline

    let body = null;
    try { body = req.postData() ? JSON.parse(req.postData()) : null; } catch { body = req.postData(); }
    const user = userByJwt(req.headers().authorization || '');
    const entry = { method, path: url.pathname, query: url.search, body, user: user?.email || null, t: Date.now(), retry: req.headers()['x-retry-count'] || '0' };
    log.push(entry);
    if (hooks.any) { const r = await hooks.any(entry, url, req); if (r) return json(r.status, r.body, r.headers); }

    // ── Auth ──
    if (url.pathname === '/auth/v1/user' && method === 'GET') return user ? json(200, userObj(user)) : json(401, { code: 401, error_code: 'bad_jwt', msg: 'invalid JWT' });
    if (url.pathname === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'password') {
        const u = Object.values(USERS).find((x) => x.email === body?.email && x.password === body?.password);
        return u ? json(200, sessionFor(u)) : json(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      if (grant === 'refresh_token') { const u = userByRefresh(body?.refresh_token); return u ? json(200, sessionFor(u)) : json(400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }); }
    }
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });

    // ── REST ──
    const m = /^\/rest\/v1\/(rpc\/)?([a-z_]+)$/.exec(url.pathname);
    if (!m) return json(404, { message: 'not found' });
    if (m[1]) {
      const answer = rpc(m[2], body || {}, user);
      return answer ? json(answer.status, answer.body) : json(200, null);
    }
    const table = m[2];
    if (!db[table]) return json(404, { code: '42P01', message: `relation ${table} does not exist` });
    const prefer = req.headers().prefer || '';
    if (method === 'GET' || method === 'HEAD') {
      let rows = applyFilters(db[table], url.searchParams);
      const order = url.searchParams.get('order');
      if (order) {
        const [col, dir] = order.split(',')[0].split('.');
        rows = [...rows].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
      }
      const total = rows.length;
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : rows.length;
      rows = rows.slice(offset, offset + limit);
      const headers = { 'content-range': `${offset}-${offset + rows.length - 1}/${/count=exact/.test(prefer) ? total : '*'}` };
      if ((req.headers().accept || '').includes('vnd.pgrst.object')) {
        if (rows.length !== 1) return json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
        return json(200, rows[0], headers);
      }
      return json(200, rows, headers);
    }
    if (method === 'POST') {
      // Copies: the log keeps the body as the app sent it
      const list = (Array.isArray(body) ? body : [body]).map((row) => ({ ...row }));
      // A new track: its id and day, and its reciter linked by name when it came without one
      // (the database's trigger audio_library_link_reciter)
      if (table === 'audio_library') {
        for (const row of list) {
          row.id ??= Math.max(...db.audio_library.map((t) => t.id)) + 1;
          row.created_at ??= new Date().toISOString();
          row.listen_count ??= 0;
          if (row.reciter_id == null) row.reciter_id = db.reciters.find((r) => r.name === String(row.reciter_name || '').trim())?.id ?? null;
        }
      }
      const keys = (url.searchParams.get('on_conflict') || '').split(',').filter(Boolean);
      for (const row of list) {
        const i = keys.length ? db[table].findIndex((r) => keys.every((k) => String(r[k]) === String(row[k]))) : -1;
        if (i >= 0) { if (!/ignore-duplicates/.test(prefer)) db[table][i] = { ...db[table][i], ...row }; } else db[table].push({ ...row });
      }
      return json(201, /return=representation/.test(prefer) ? list : undefined);
    }
    if (method === 'DELETE') {
      const gone = new Set(applyFilters(db[table], url.searchParams));
      db[table] = db[table].filter((r) => !gone.has(r));
      return route.fulfill({ status: 204, headers: cors });
    }
    if (method === 'PATCH') {
      applyFilters(db[table], url.searchParams).forEach((r) => Object.assign(r, body));
      return route.fulfill({ status: 204, headers: cors });
    }
    return json(405, {});
  }
  // supabase/social.sql's functions, as the database answers them (its error codes too)
  function rpc(name, args, user) {
    const isAdmin = !!user?.admin;
    const err = (status, code, message) => ({ status, body: { code, message, details: null, hint: null } });
    const safeName = (uid) => {
      const p = db.profiles.find((x) => x.id === uid);
      const n = String(p?.display_name || '').replace(/\s+/g, ' ').trim();
      const email = Object.values(USERS).find((u) => u.id === uid)?.email || '';
      return !n || n.includes('@') || n.toLowerCase() === email.split('@')[0].toLowerCase() ? null : n.slice(0, 40);
    };
    // supabase/comment_avatars.sql: the account's photo, an https address only
    const safeAvatar = (uid) => {
      const url = String(db.profiles.find((x) => x.id === uid)?.avatar_url || '').trim();
      return url.length <= 1000 && /^https:\/\/[^\s"'<>\\]+$/.test(url) ? url : null;
    };
    const row = (c) => ({ id: c.id, body: c.body, created_at: c.created_at, author: safeName(c.user_id), mine: !!user && c.user_id === user.id, can_delete: !!user && (c.user_id === user.id || isAdmin), avatar: safeAvatar(c.user_id) });
    const id = Number(args.p_track_id);
    if (name === 'track_social') {
      const t = db.audio_library.find((x) => x.id === id);
      const uploader = t?.user_id || null;
      const staff = Object.values(USERS).some((u) => u.admin && u.id === uploader);
      const byUser = !!uploader && !staff;
      return { status: 200, body: {
        by_user: byUser, uploader: byUser ? safeName(uploader) : null,
        likes: db.track_likes.filter((l) => l.track_id === id).length,
        comments: db.track_comments.filter((c) => c.track_id === id).length,
        liked: !!user && db.track_likes.some((l) => l.track_id === id && l.user_id === user.id),
      } };
    }
    if (name === 'track_comments_page') {
      const before = args.p_before == null ? Infinity : Number(args.p_before);
      const limit = Math.min(Math.max(Number(args.p_limit) || 20, 1), 50);
      const rows = db.track_comments.filter((c) => c.track_id === id && c.id < before).sort((a, b) => b.id - a.id).slice(0, limit);
      return { status: 200, body: rows.map(row) };
    }
    if (!['set_track_like', 'add_track_comment', 'delete_track_comment'].includes(name)) return null;
    if (!user) return err(401, '42501', 'sign in');
    if (name === 'set_track_like') {
      db.track_likes = db.track_likes.filter((l) => !(l.track_id === id && l.user_id === user.id));
      if (args.p_on) db.track_likes.push({ track_id: id, user_id: user.id });
      return { status: 200, body: { likes: db.track_likes.filter((l) => l.track_id === id).length, liked: !!args.p_on } };
    }
    if (name === 'add_track_comment') {
      const text = String(args.p_body ?? '').trim();
      if (!text || [...text].length > 500) return err(400, '22001', 'length');
      if (!db.audio_library.some((t) => t.id === id)) return err(404, 'P0002', 'no track');
      const c = { id: Math.max(0, ...db.track_comments.map((x) => x.id)) + 1, track_id: id, user_id: user.id, body: text, created_at: new Date().toISOString() };
      db.track_comments.push(c);
      return { status: 200, body: [row(c)] };
    }
    const c = db.track_comments.find((x) => x.id === Number(args.p_id));
    const may = !!c && (c.user_id === user.id || isAdmin);
    if (may) db.track_comments = db.track_comments.filter((x) => x !== c);
    return { status: 200, body: may };
  }
  return { db, log, hooks, handle, USERS, sessionFor };
}

module.exports = { PNG, createMock, USERS, sessionFor, SB, SOCIAL, NAMELESS };
