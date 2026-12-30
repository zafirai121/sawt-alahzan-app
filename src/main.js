import { supabase, isPasswordRecovery, authLinkError } from './supabaseClient.js';
import { icon, iconSvg, setIcon, startIcons } from './icons.js';
import { dominantHsl, playerShades, mixHex, NEUTRAL_SHADES } from './color.js';
import occasionBg from './assets/occasion-bg.webp';
import BUILD from './version.json';
import { setupRead } from './read.js';
import { readTags, readDuration, shrinkCover, fixTag, cleanText, shownTitle, guess as guessUpload, dbCategory, extFor, countWord, checkReciter, reciterSuggestions, reciterProblem, copyIn, reciterIdFor } from './uploads.js';
import { COMMENTS_PAGE, MAX_COMMENT, SOME_LISTENER, cleanName, commentAvatar, commentBody, commentTime, mayBeListeners, readSocial, smallCount, socialError, uploadDate, uploaderName } from './social.js';
import { LOGIN_GATE, TURNSTILE_SITE_KEY, TURNSTILE_TEST_KEY, gateAnswer, gateMessage } from './login.js';
import { isStale, merged, retryDelay } from './refresh.js';
import { LAST_RESORT_MS, TRUST_MS, loadSnapshot, mostListened, rowsOf, withAdded } from './library_snapshot.js';
import { inSlices, nextTask, workerReader } from './slices.js';
import { categoryCounts } from './category_counts.js';
import { clearAction, rememberAction, takeAction } from './pending_auth.js';
import { countOf, listensCount, RECITERS, tracksCount } from './counts.js';
import { adminPost, emptyPages, idsWithout, mayDeletePage, pageConfirmText, pageDeleteError, pageNotDeletable, trackConfirmText, trackDeleteError } from './admin_delete.js';
import { MAX_ATTEMPTS, STALL_MS, reconnectDelay, shouldRetry } from './audio_recovery.js';
import { curvedNav } from './curved_nav.js';
import { SMALL_PX, afterSmallFailed, smallCover } from './cover_sizes.js';
import { mustUpdate, noteLines, policyFrom } from './forced_update.js';
import { WORKER, downloadUrls, downloadedUrl, offlineUrl, playableUrl } from './offline_audio.js';
import { BLOCKED_SAID, HOLD_MS, MACHINE_NOTE, MOST_POLLS, NONE_SAID, POLL_MS, TIMING_MORE, TIMING_SAID, activeLine, cardFor, readLyrics, requestLyrics, writtenText } from './synced_lyrics.js';

// Sizes that follow a card's width (cqw: the occasion, radio and mix cards):
// older iPhones (iOS 15 and before) don't know them; there, a small helper
// works them out (loaded only on those)
if (!(window.CSS && CSS.supports('width: 1cqw'))) import('container-query-polyfill');

// ═══ Constants ═══════════════════════════════════════════════════════════════
const SITE_URL = 'https://web.soutalahzan.com';
const APP_URL = new URL(import.meta.env.BASE_URL, location.origin).href;
// Lucide's microphone (lucide-static 1.52, ISC): shown while a cover comes, or
// when there is none or it can't load, instead of the app's logo
const MIC_PATHS = "<path d='M12 19v3'/><path d='M19 10v2a7 7 0 0 1-14 0v-2'/><rect x='9' y='2' width='6' height='13' rx='3'/>";
const FALLBACK_COVER = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='#242424'/><g transform='translate(32 32) scale(1.5)' fill='none' stroke='#6A6A6A' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>${MIC_PATHS}</g></svg>`)}`;
const AUDIO_CACHE = 'sawt-alahzan-audio-cache-v1';
const PAGE_SIZE = 1000; // Supabase returns at most 1000 rows per request
// Lyrics are left out of the library download (they can be long, and are only
// needed for the track being viewed or played), see loadDetails()
const TRACK_COLUMNS = 'id,title,file_name,reciter_name,reciter_id,image_url,file_url,category,duration,listen_count,user_id,album';
const NO_LYRICS = 'الكلمات غير متوفرة لهذا المقطع';

// Same groups as the website's category pages (the database mixes Arabic and
// English values for the same category)
const CATEGORIES = [
  { id: 'hussainiya', title: 'قصائد حسينية', color: '#8400E7', values: ['hussainiya_poems', 'قصائد حسينية', 'لطميات وقصائد', 'لطمية', 'latmiya', 'nazla', 'shoor', 'شور'] },
  { id: 'dua', title: 'أدعية ومناجاة', color: '#1E8C45', values: ['dua', 'أدعية ومناجاة', 'adhkar'] },
  { id: 'muwalid', title: 'مواليد', color: '#1E3264', values: ['muwalid', 'مواليد'] },
  { id: 'naei', title: 'نعي', color: '#AF2896', values: ['naei', 'نعي'] },
  { id: 'quran', title: 'القرآن الكريم', color: '#006450', values: ['quran', 'قرآن'] },
  { id: 'ziyarat', title: 'زيارات', color: '#8C1932', values: ['ziyarat', 'زيارات'] },
  { id: 'nasheed', title: 'أناشيد', color: '#E13300', values: ['أناشيد', 'nasheed', 'anasheed'] },
  { id: 'lectures', title: 'محاضرات', color: '#477D95', values: ['lectures', 'محاضرات'] },
  { id: 'variety', title: 'منوعات', color: '#E8115B', values: ['منوعات', 'variety'] },
];

// English reciter names found in older uploads
const RECITER_TRANSLATIONS = {
  'basim karbalaei': 'باسم الكربلائي', basim_karbalaei: 'باسم الكربلائي', 'mulla basim': 'باسم الكربلائي',
  'ammar al kinani': 'عمار الكناني', ammar_alkinani: 'عمار الكناني',
  'qahtan al bdeiri': 'قحطان البديري', qahtan_al_bdeiri: 'قحطان البديري',
  'muslim al waeli': 'مسلم الوائلي', muslim_al_waeli: 'مسلم الوائلي',
  'ali al delfi': 'علي الدلفي', ali_delphi: 'علي الدلفي', ali_aldelfi: 'علي الدلفي',
  'hussain faisal': 'حسين فيصل', hussein_faisal: 'حسين فيصل',
  'mohammed al halfi': 'محمد الحلفي', mohamed_alhalfi: 'محمد الحلفي',
  'hussain al akraf': 'حسين الأكرف', hussain_alakraf: 'حسين الأكرف',
  murtadha_harb: 'مرتضى حرب', 'murtadha harb': 'مرتضى حرب',
  sayed_faqid: 'سيد فاقد الموسوي', sayed_faqid_almousawi: 'سيد فاقد الموسوي',
  mustafa_alsudani: 'مصطفى السوداني', ali_bouhamad: 'علي بوحمد', mohammed_bujbara: 'محمد بوجبارة',
  ahmed_alsaeedi: 'أحمد الساعدي', mohammed_al_jnaid: 'محمد الجنامي', mohamed_aljanami: 'محمد الجنامي',
};

// ═══ Small helpers ═══════════════════════════════════════════════════════════
const $ = (id) => document.getElementById(id);

// Everything shown from the database goes through esc(): titles and names are
// written by uploaders and must never be interpreted as HTML.
const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const store = {
  get(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  },
};

// Arabic spelling variants people mix when searching (أحمد / احمد, فاطمة / فاطمه)
const normalize = (s) => String(s || '').toLowerCase()
  .replace(/[ً-ْـ]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');

// Covers are stored full size; Cloudflare resizes them on the fly (as on the website)
const IMAGE_HOSTS = new Set(['soutalahzan.com', 'ckhtndmrcypkqrpjlzli.supabase.co', 'images.unsplash.com', 'pub-8168942d67ae4c1fb48c404f11458b4a.r2.dev']);
const SIZE_STEPS = [96, 160, 320, 480, 640, 800, 1080, 1280, 1600];
// Phones draw 2 to 3 real pixels per CSS pixel: covers are asked for at the
// screen's own density, so none is enlarged into a blur
const PIXEL_RATIO = Math.min(Math.max(window.devicePixelRatio || 2, 2), 3);
const RESIZER = 'https://soutalahzan.com/cdn-cgi/image/';
// Our own covers also have small copies made beside them (src/cover_sizes.js)
// Covers Cloudflare would not resize (see storedCover): asked for as stored
// from then on, and kept on the phone for the month (its allowance of new
// resizes is monthly), so a later visit never asks for them resized again
const UNRESIZED_KEY = 'sawt_unresized';
const thisMonth = () => new Date().toISOString().slice(0, 7);
const unresized = (() => {
  try {
    const kept = JSON.parse(localStorage.getItem(UNRESIZED_KEY) || 'null');
    if (kept?.month === thisMonth() && Array.isArray(kept.urls)) return new Set(kept.urls);
  } catch { /* none kept, or no storage */ }
  return new Set();
})();
let unresizedSaving = 0;
function rememberUnresized(url) {
  if (unresized.has(url)) return;
  unresized.add(url);
  clearTimeout(unresizedSaving);
  unresizedSaving = setTimeout(() => {
    try { localStorage.setItem(UNRESIZED_KEY, JSON.stringify({ month: thisMonth(), urls: [...unresized].slice(-3000) })); } catch { /* full, or private */ }
  }, 1500);
}
function thumb(url, cssWidth) {
  if (!url) return FALLBACK_COVER;
  const small = smallCover(url, cssWidth * PIXEL_RATIO);
  if (small) return small;
  if (unresized.has(url)) return url;
  try {
    if (!IMAGE_HOSTS.has(new URL(url).hostname)) return url;
  } catch { return url; }
  const px = SIZE_STEPS.find((s) => s >= cssWidth * PIXEL_RATIO) ?? SIZE_STEPS.at(-1);
  return `${RESIZER}width=${px},quality=85,format=auto,fit=scale-down/${url}`;
}
// The cover as stored behind one of thumb's resized addresses (null when `src`
// is not one), for when the resize fails: Cloudflare refuses new ones once the
// month's are used up (429, "ERROR 9422"), so every newly uploaded cover
// failed while the older ones, resized before, still came
function storedCover(src) {
  if (!src.startsWith(RESIZER)) return null;
  const rest = src.slice(RESIZER.length);
  const stored = rest.slice(rest.indexOf('/') + 1);
  return rest.includes('/') && stored.startsWith('https://') ? stored : null;
}

// "0:00" means the duration was never measured
const formatDuration = (d) => (typeof d === 'string' && /^\d+(:\d{2}){1,2}$/.test(d) && !/^0+(:00)+$/.test(d) ? d : '');
const formatTime = (s) => {
  if (!s || !isFinite(s)) return '0:00';
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};
// Western digits with a comma (5,000), as the phone app's, whatever the browser's language
const COUNT_FORMAT = new Intl.NumberFormat('en-US'); // made once: one per number was slow on a long page
const formatCount = (n) => COUNT_FORMAT.format(n || 0);

// Same order every time for a given seed (a "daily" mix that doesn't reshuffle on every tap)
function seededShuffle(list, seed) {
  const a = [...list];
  let x = seed || 1;
  for (let i = a.length - 1; i > 0; i--) {
    x = (x * 9301 + 49297) % 233280;
    const j = Math.floor((x / 233280) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// The listener's own date, so "today" changes at their midnight
const todaySeed = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
const shuffled = (list) => seededShuffle(list, Math.floor(Math.random() * 233280));

// Cards and rows are divs: give them a button role and a tab stop so they work
// from the keyboard and screen readers too (Enter/Space handled in one place below)
function clickable(el, onClick) {
  el.setAttribute('role', 'button');
  el.tabIndex = 0;
  el.onclick = onClick;
  return el;
}

let toastTimer;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function initialAvatar(name) {
  const letter = esc((name || '?').trim().charAt(0) || '?');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#d97736"/>` +
    `<text x="50" y="66" font-size="48" font-family="Rubik, Arial" font-weight="700" fill="#121212" text-anchor="middle">${letter}</text></svg>`);
}

// ═══ Data ════════════════════════════════════════════════════════════════════
const trackById = new Map();
let allTracks = [];        // newest first
let popularTracks = [];    // most listened
let reciters = [];         // { id, dbId, name, image, count }
let reciterByName = new Map();
let fullyLoaded = false;
let loadedAt = 0;          // when the library was last read from the server (refresh.js)
let reciterRows = [];      // the reciters table as last read
let resolveDataReady;
const dataReady = new Promise((resolve) => { resolveDataReady = resolve; });

function translateReciterName(name) {
  if (!name) return 'مجهول';
  const clean = name.toLowerCase().trim();
  if (RECITER_TRANSLATIONS[clean]) return RECITER_TRANSLATIONS[clean];
  if (/^[a-z_ \-0-9]+$/i.test(name)) return name.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
  return name.trim();
}

function mapTrack(row) {
  const existing = trackById.get(String(row.id));
  const track = {
    id: String(row.id),
    // As shown: readable, without junk, without the reciter's name (shown under it anyway);
    // the stored one (rawTitle) is what its uploader edits
    title: shownTitle(row.title || row.file_name, translateReciterName(row.reciter_name), row.reciter_name) || 'قصيدة بدون عنوان',
    rawTitle: cleanText(row.title),
    reciterName: translateReciterName(row.reciter_name),
    reciterDbId: row.reciter_id ? String(row.reciter_id) : null,
    coverImage: row.image_url || '',
    audioUrl: row.file_url || '',
    category: row.category || '',
    duration: formatDuration(row.duration),
    listens: row.listen_count || 0,
    uploaderId: row.user_id || null, // the account that uploaded it (they may edit it)
    album: typeof row.album === 'string' ? row.album.trim() : '', // the release it is from, when known
    searchKey: undefined, // see searchKey()
    titleKey: undefined, // see titleKey()
  };
  // undefined = not fetched yet; '' = the track has none
  if ('lyrics' in row) track.lyrics = typeof row.lyrics === 'string' ? row.lyrics.trim() : '';
  if (existing) { Object.assign(existing, track); return existing; }
  trackById.set(track.id, track);
  return track;
}

// A track's details (its words and the date it was added), fetched when the track
// is opened or played. Named, not '*': the row also carries the synced lines
// (several times the words, and read from the site), and grows with each column
// added to the table.
const DETAIL_COLUMNS = 'id,lyrics,created_at';
// Columns a row may carry for who wrote / composed / produced it. None of them is
// in the table yet, so they are not asked for (asking for a column the table lacks
// fails the whole request): one added goes into DETAIL_COLUMNS too.
const CREDIT_FIELDS = [
  ['الكلمات', ['poet', 'poet_name', 'lyricist', 'writer']],
  ['الألحان', ['composer', 'composer_name', 'melody']],
  ['الإنتاج', ['producer', 'production', 'studio']],
];
const textOf = (row, keys) => keys.map((k) => row?.[k]).find((v) => typeof v === 'string' && v.trim())?.trim();
const detailRequests = new Map();
function loadDetails(track) {
  if (track.detailed) return Promise.resolve(track);
  if (!detailRequests.has(track.id)) {
    detailRequests.set(track.id, supabase.from('audio_library').select(DETAIL_COLUMNS).eq('id', track.id).maybeSingle()
      .then(({ data, error }) => {
        if (error) throw error;
        track.lyrics = typeof data?.lyrics === 'string' ? data.lyrics.trim() : '';
        track.addedAt = data?.created_at || '';
        track.credits = CREDIT_FIELDS.map(([role, keys]) => ({ role, name: textOf(data, keys) })).filter((c) => c.name);
        track.detailed = true;
        return track;
      })
      .catch(() => track) // offline or failed: tried again next time
      .finally(() => detailRequests.delete(track.id)));
  }
  return detailRequests.get(track.id);
}

// Synced lyrics (see "Lyrics" by the full player): kept here, before anything can paint a track
const LYRICS_FRESH_MS = 5 * 60 * 1000;
const syncedLyrics = new Map();   // track id → { state, at }: what the site said, and when
const lyricsReads = new Map();    // track id → the read under way
const lyricsAsks = new Map();     // track id → the request under way
const lyricsFollowed = new Set(); // track ids read again every few seconds while being timed
const LYRICS_ACTS = { ask: 'زامِن الكلمات مع الصوت', signin: 'تسجيل الدخول', retry: 'حاول مجدداً' };
let previewLine = -2; // the line lit in the player's card (and under the cover)
let viewDrawn = '';   // what the lyrics view shows (track and state), so it is drawn once
let viewLine = -2;    // the line lit there
let heldUntil = 0;    // the listener scrolled the words themselves: left there until then
let lyricsFrame = 0;
// Still being read: its plain words or what the site has
const lyricsLoading = (t) => t.lyrics === undefined || !syncedLyrics.has(t.id);

async function fetchTrackPage(from) {
  const { data, error, count } = await supabase
    .from('audio_library')
    .select(TRACK_COLUMNS, from === 0 ? { count: 'exact' } : undefined)
    .order('id', { ascending: false })
    .range(from, from + PAGE_SIZE - 1);
  if (error) throw error;
  return { rows: data || [], count };
}

let loadState = 'idle'; // loading → ready, or failed (retried when the connection returns)

// The library from its files on soutalahzan.com (library_snapshot.js), with
// what the database adds: the tracks added since the file was made, the most
// listened now, and the reciters when their file failed. Null when the files
// can't be had: the database's pages are read instead. [trust]: how long ago
// they may have last been checked.
// The files read off the page's thread (slices.js, library_worker.js); here when no worker can be had
const readInWorker = workerReader(() => new Worker(new URL('./library_worker.js', import.meta.url)), (f) => rowsOf(fetch, f));

let filesTooOld = false; // they are there, but older than was asked for
async function libraryFromFiles(trust = TRUST_MS) {
  let snapshot;
  filesTooOld = false;
  try {
    snapshot = await loadSnapshot({ read: readInWorker, trust });
  } catch (err) {
    filesTooOld = Boolean(err?.tooOld);
    console.warn('Library files not read; reading the database:', err);
    return null;
  }
  const answer = (p) => p.then(({ data, error }) => (error ? null : data), () => null);
  const [added, popular, reciterList] = await Promise.all([
    answer(supabase.from('audio_library').select(TRACK_COLUMNS).gt('id', snapshot.maxId).order('id', { ascending: false }).limit(PAGE_SIZE)),
    answer(supabase.from('audio_library').select(TRACK_COLUMNS).order('listen_count', { ascending: false }).limit(40)),
    snapshot.reciters ? Promise.resolve(snapshot.reciters) : answer(supabase.from('reciters').select('id,name,image_url').limit(1000)),
  ]);
  // A whole page added since the files were made: they are too far behind to fill the gap, so the database's pages are read
  if ((added?.length || 0) >= PAGE_SIZE) {
    console.warn('Library files too far behind; reading the database');
    return null;
  }
  // A slice of tracks at a time (with the form of each title the home's playlists
  // look in): the page stays free to answer a tap meanwhile
  const fileTracks = await inSlices(snapshot.rows, (row) => { const t = mapTrack(row); titleKey(t); return t; });
  await nextTask();
  const tracks = withAdded(fileTracks, (added || []).map(mapTrack), merged);
  return {
    tracks,
    popular: popular?.length ? popular.map(mapTrack) : mostListened(tracks),
    reciterRows: reciterList || [],
  };
}

async function loadData() {
  if (loadState === 'loading' || loadState === 'ready') return;
  loadState = 'loading';
  showLoading();
  const files = await libraryFromFiles();
  if (files) return showFiles(files);
  let first, popular, recRes;
  try {
    [first, popular, recRes] = await Promise.all([
      fetchTrackPage(0),
      supabase.from('audio_library').select(TRACK_COLUMNS).order('listen_count', { ascending: false }).limit(40),
      supabase.from('reciters').select('id,name,image_url').limit(1000),
    ]);
  } catch (err) {
    console.error('Error fetching data:', err);
    // The database refuses (its monthly allowance used up, say) and the files
    // were only too old, nothing making them anew without it: shown as they are
    const old = filesTooOld ? await libraryFromFiles(LAST_RESORT_MS) : null;
    if (old) return showFiles(old);
    loadState = 'failed';
    showOfflineHome();
    return;
  }
  allTracks = first.rows.map(mapTrack);
  popularTracks = (popular.data || []).map(mapTrack);
  reciterRows = recRes.data || [];
  libraryShown();

  // The rest of the library, in parallel, without holding up the first screen
  const rest = [];
  for (let from = PAGE_SIZE; from < (first.count || 0); from += PAGE_SIZE) rest.push(from);
  await loadRestPages(rest);
}

async function showFiles(files) {
  allTracks = files.tracks;
  popularTracks = files.popular;
  reciterRows = files.reciterRows;
  missingPages = [];
  // The whole library at once: drawn once as it is (shown then read, as the
  // database's pages are, it drew the home twice and the open page twice)
  fullyLoaded = true;
  await libraryShown();
  backfillDownloadMeta();
  announceFollowedNew();
}

// The first screen, once tracks have come (all of them from the files, or the database's first page)
// What is on screen is drawn first, a task each (a tap is answered between):
// the open page, then the home under it, a section at a time
async function libraryShown() {
  loadState = 'ready';
  loadedAt = Date.now();
  dataVersion++;
  buildReciters(reciterRows);
  resolveDataReady();
  restoreLastTrack();
  radioAfterLibrary();
  // A page opened before the library came (a shared track's, a reciter's, the
  // search), or back online after the offline screen: redrawn with it
  if (currentTab !== 'home' || navStack.some((e) => e.type === 'page')) {
    await nextTask();
    redrawForLibrary();
  }
  await nextTask();
  if (tabDrawnAt.home !== tabStamp()) renderHomeInSlices(); // unless drawn meanwhile (back to it)
  handleDeepLink();
}

// The open page or tab drawn again now the library is in; the search, while
// they may be typing in it, only has its results painted again (drawn anew,
// its field would lose the keyboard)
function redrawForLibrary() {
  const top = topPage();
  const view = top && $(top.viewId);
  const paint = view?._libraryPaint;
  if (paint && paint.token === view._token) {
    paint.fn();
    top.drawn = pageStamp(top);
  } else {
    refreshOpenViews();
  }
}

// Whether the library is still to come (a shared track's page opens before it:
// openSharedTrack); not once it failed (offline), when what is shown says so itself
const libraryComing = () => loadState === 'idle' || loadState === 'loading';
// The library asked for now, when it was waiting (see openSharedTrack)
function wantLibrary() {
  if (loadState === 'idle') loadData();
}

// A page of the library, asked again when it fails: supabase-js retries only
// some errors (503, 520, a dropped connection), and only for a few seconds
async function fetchTrackPageRetrying(from) {
  for (let attempt = 1; ; attempt++) {
    try { return await fetchTrackPage(from); } catch (err) {
      if (attempt === 3) throw err;
      await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
    }
  }
}

let missingPages = []; // the library's pages that could not be read (asked again when the connection returns)
let loadingRest = false;

// The pages that came are kept even when another one fails; those are asked
// again soon (refresh.js retryDelay), then when the connection returns or the
// app is come back to; the library is whole (fullyLoaded) once none is missing
async function loadRestPages(froms, round = 1) {
  loadingRest = true;
  const got = await Promise.allSettled(froms.map(fetchTrackPageRetrying));
  loadingRest = false;
  const came = got.flatMap((p) => (p.status === 'fulfilled' ? p.value.rows.map(mapTrack) : []));
  missingPages = froms.filter((_, i) => got[i].status === 'rejected');
  if (missingPages.length) console.warn('Could not load the whole library:', got.find((p) => p.status === 'rejected').reason);
  // A track uploaded while the pages load shifts them by one: the same track
  // can then arrive twice; pages asked again come after the others: newest first
  allTracks = merged(allTracks, came, false);
  libraryRead();
  const wait = missingPages.length ? retryDelay(round) : null;
  if (wait) setTimeout(() => { if (missingPages.length && !loadingRest) loadRestPages(missingPages, round + 1); }, wait);
}

// What the owner deleted in this visit (deleteTrackForGood, deletePageForGood): kept
// out when the library is read again before its files are made anew (within minutes)
const removedHere = { tracks: new Set(), reciters: new Set() };
function dropRemovedHere() {
  if (removedHere.tracks.size) {
    allTracks = allTracks.filter((t) => !removedHere.tracks.has(t.id));
    popularTracks = popularTracks.filter((t) => !removedHere.tracks.has(t.id));
  }
  if (removedHere.reciters.size) reciterRows = reciterRows.filter((r) => !removedHere.reciters.has(String(r.id)));
}

// The tracks have changed: the reciters, what is on screen, and what is new from those followed
function libraryRead() {
  fullyLoaded = !missingPages.length;
  dropRemovedHere();
  buildReciters(reciterRows);
  backfillDownloadMeta();
  dataVersion++;
  if (fullyLoaded) announceFollowedNew();
  const atTop = document.querySelector('.main-container').scrollTop < 40;
  if (navStack.some((e) => e.type === 'page') || currentTab !== 'home' || atTop) refreshOpenViews();
}

// Back to the app after a while (a tab or the installed app left open for
// days): the library read again, so tracks and reciters added since show; what
// is shown stays until the new reading has come
let refreshing = false;
async function refreshLibrary() {
  if (loadState !== 'ready' || loadingRest || refreshing || !isStale(loadedAt, Date.now())) return;
  refreshing = true;
  try {
    const files = await libraryFromFiles();
    if (files) {
      loadedAt = Date.now();
      missingPages = [];
      allTracks = files.tracks;
      popularTracks = files.popular;
      if (files.reciterRows.length) reciterRows = files.reciterRows;
      libraryRead();
      return;
    }
    const [first, popular, recRes] = await Promise.all([
      fetchTrackPage(0),
      supabase.from('audio_library').select(TRACK_COLUMNS).order('listen_count', { ascending: false }).limit(40),
      supabase.from('reciters').select('id,name,image_url').limit(1000),
    ]);
    const froms = [];
    for (let from = PAGE_SIZE; from < (first.count || 0); from += PAGE_SIZE) froms.push(from);
    const got = await Promise.allSettled(froms.map(fetchTrackPageRetrying));
    missingPages = froms.filter((_, i) => got[i].status === 'rejected');
    const fresh = [first, ...got.filter((p) => p.status === 'fulfilled').map((p) => p.value)].flatMap((p) => p.rows.map(mapTrack));
    loadedAt = Date.now();
    allTracks = merged(allTracks, fresh, !missingPages.length);
    if (popular.data?.length) popularTracks = popular.data.map(mapTrack);
    if (recRes.data?.length) reciterRows = recRes.data;
    libraryRead();
  } catch (err) {
    console.warn('Could not read the library again:', err);
  } finally {
    refreshing = false;
  }
}

// No connection (or the server is unreachable): what was downloaded still plays
function showOfflineHome() {
  const saved = downloadedTracks();
  const container = $('sections-container');
  container.innerHTML = `
    <div class="offline-banner animate-in">
      ${icon('wifi-off')}
      <div style="flex: 1;">
        <div class="offline-title">${navigator.onLine ? 'تعذّر الاتصال بالخادم' : 'لا يوجد اتصال بالإنترنت'}</div>
        <div class="muted">${saved.length ? 'يمكنك الاستماع إلى تنزيلاتك الآن' : 'تأكد من اتصالك ثم حاول مجدداً'}</div>
      </div>
      <button class="chip-btn">إعادة المحاولة</button>
    </div>`;
  container.querySelector('button').onclick = () => loadData();
  if (saved.length) {
    const list = document.createElement('div');
    list.className = 'track-list';
    container.appendChild(section('تنزيلاتك', list));
    renderTrackList(list, saved);
    restoreLastTrack();
  }
}

window.addEventListener('offline', () => toast('انقطع الاتصال بالإنترنت، تنزيلاتك متاحة للاستماع'));
window.addEventListener('online', () => {
  if (loadState === 'failed') { toast('عاد الاتصال بالإنترنت'); loadData(); }
  else retryMissingPages();
});
// Back to the app (the server may have been down a while ago; the library may be old)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  retryMissingPages();
  refreshLibrary();
});

function retryMissingPages() {
  if (missingPages.length && !loadingRest) loadRestPages(missingPages);
}

// Reciters come from the reciters table (real photos); names that only appear
// on tracks are added too, using a cover of theirs as the photo.
function buildReciters(rows) {
  const counts = new Map();
  const firstCover = new Map();
  for (const t of allTracks) {
    counts.set(t.reciterName, (counts.get(t.reciterName) || 0) + 1);
    if (!firstCover.has(t.reciterName) && t.coverImage) firstCover.set(t.reciterName, t.coverImage);
  }
  const map = new Map();
  for (const r of rows) {
    const name = translateReciterName(r.name);
    if (map.has(name)) continue;
    map.set(name, { id: `r${r.id}`, dbId: String(r.id), name, image: r.image_url || firstCover.get(name) || '', hasPhoto: !!r.image_url, count: counts.get(name) || 0 });
  }
  for (const [name, count] of counts) {
    if (name === 'مجهول' || map.has(name)) continue;
    map.set(name, { id: `n${name}`, dbId: null, name, image: firstCover.get(name) || '', hasPhoto: false, count });
  }
  reciters = [...map.values()].sort((a, b) => b.count - a.count);
  reciterByName = map;
}

// Normalised "title reciter", worked out once per track rather than per keystroke
const searchKey = (t) => (t.searchKey ??= normalize(`${t.title} ${t.reciterName}`));
// The title alone normalised, once per track: the home's playlists look for
// their words in it (worked out again for every word of every list, it held
// the first screen for seconds on a phone)
const titleKey = (t) => (t.titleKey ??= normalize(t.title));

// A reciter's tracks (newest first), from an index built once per library load
let byReciter = null;
let byReciterOf = null;
let byReciterSize = 0;
function tracksOf(name) {
  if (byReciterOf !== allTracks || byReciterSize !== allTracks.length) {
    byReciter = new Map();
    for (const t of allTracks) {
      if (!byReciter.has(t.reciterName)) byReciter.set(t.reciterName, []);
      byReciter.get(t.reciterName).push(t);
    }
    byReciterOf = allTracks;
    byReciterSize = allTracks.length;
  }
  return byReciter.get(name) || [];
}
const reciterOf = (track) => reciterByName.get(track.reciterName);
const categoryOf = (track) => CATEGORIES.find((c) => c.values.includes(track.category));

// The categories offered for browsing: those with tracks (all of them until the
// library is read). An empty one comes back by itself once it has tracks; the
// pickers for sending and editing a track still list every category
function browsableCategories() {
  if (!allTracks.length) return CATEGORIES;
  return CATEGORIES.filter((c) => allTracks.some((t) => c.values.includes(t.category)));
}

// ═══ Library state (likes, downloads, playlists, follows, history) ═══════════
let currentUser = null;
let profile = null; // { display_name, avatar_url }

// Whose listening this browser keeps: each account its own (history, plays,
// recently played, searches, downloads, where tracks were left...: the keys
// with "@<user id>"), a listener not signed in the keys as they always were.
// It starts with the session the browser kept, so a signed-in listener never
// sees the guest's for a moment; switchOwner follows the account after.
function storedUserId() {
  try {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const session = key && JSON.parse(localStorage.getItem(key));
    if (!session?.access_token) return null;
    return session.user?.id || JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub || null;
  } catch { return null; }
}
let owner = storedUserId();
const own = (key, id = owner) => (id ? `${key}@${id}` : key);
// An account's own copy of the reciters it follows that have no database id
const localFollowsKey = (id = owner) => `sawt_artists_${id}`;

// A guest's likes, playlists and follows are kept here; an account's come from
// its tables (syncFromCloud), with only the name-only follows kept here
const ownLikes = () => new Set((owner ? [] : store.get('sawt_likes', [])).map(String));
const ownPlaylists = () => (owner ? [] : store.get('sawt_playlists', [])).map((p) => ({ id: String(p.id), name: p.name, tracks: (p.tracks || []).map(String) }));
const ownFollows = () => new Set(owner ? store.get(localFollowsKey(), []) : store.get('sawt_artists', []));

const lib = {
  likes: ownLikes(),
  downloads: new Set(store.get(own('sawt_downloads'), []).map(String)),
  playlists: ownPlaylists(),
  follows: ownFollows(),
  history: store.get(own('sawt_history'), []), // [{ id, t }] newest first
  plays: store.get(own('sawt_plays'), {}),      // id → how many times it was played
  hidden: new Set(store.get(own('sawt_hidden'), [])),     // never suggested, skipped when reached
  excluded: new Set(store.get(own('sawt_excluded'), [])), // left out of their taste
  saveLocal() {
    if (!owner) {
      store.set('sawt_likes', [...this.likes]);
      store.set('sawt_playlists', this.playlists);
      store.set('sawt_artists', [...this.follows]);
    } else {
      // Reciters known only by name (no database id) can't be followed in the account
      store.set(localFollowsKey(), [...this.follows].filter((n) => !reciterByName.get(n)?.dbId));
    }
    store.set(own('sawt_downloads'), [...this.downloads]);
    store.set(own('sawt_history'), this.history);
    store.set(own('sawt_plays'), this.plays);
    store.set(own('sawt_hidden'), [...this.hidden]);
    store.set(own('sawt_excluded'), [...this.excluded]);
  },
};

// The phone app stores track ids as "cloud_<id>"; both apps share these tables
const cloudId = (id) => `cloud_${id}`;
const fromCloudId = (pid) => String(pid).replace(/^cloud_/, '');

async function syncFromCloud() {
  await dataReady;
  if (!currentUser) return;
  const uid = currentUser.id;
  // A guest's likes, playlists and follows move into the account on first sign-in
  const guestLikes = store.get('sawt_likes', []).map(String);
  const guestPlaylists = store.get('sawt_playlists', []);
  const guestFollows = store.get('sawt_artists', []);
  // Supabase reports failures in `error` (it doesn't throw): the guest copy is
  // cleared only once the account has it, so a failed upload is retried next time
  try {
    if (guestLikes.length) {
      const { error } = await supabase.from('favorites').upsert(guestLikes.map((id) => ({ user_id: uid, poem_id: cloudId(id) })), { onConflict: 'user_id,poem_id', ignoreDuplicates: true });
      if (error) throw error;
      store.set('sawt_likes', []);
    }
    if (guestPlaylists.length) {
      const { error } = await supabase.from('user_playlists').upsert(guestPlaylists.map((p) => ({
        user_id: uid, id: safePlaylistId(p.id), title: p.name, tracks: (p.tracks || []).map((t) => cloudId(t)),
      })), { onConflict: 'user_id,id' });
      if (error) throw error;
      store.set('sawt_playlists', []);
    }
    if (guestFollows.length) {
      const ids = guestFollows.map((n) => reciterByName.get(n)?.dbId).filter(Boolean);
      if (ids.length) {
        const { error } = await supabase.from('follows').upsert(ids.map((id) => ({ follower_id: uid, followed_reciter_id: Number(id) })), { onConflict: 'follower_id,followed_reciter_id', ignoreDuplicates: true });
        if (error) throw error;
      }
      const nameOnly = guestFollows.filter((n) => !reciterByName.get(n)?.dbId);
      store.set(localFollowsKey(uid), [...new Set([...store.get(localFollowsKey(uid), []), ...nameOnly])]);
      store.set('sawt_artists', []);
    }
  } catch (e) { console.warn('Could not move guest data:', e); }

  const [fav, pls, fol] = await Promise.all([
    supabase.from('favorites').select('poem_id').eq('user_id', uid),
    supabase.from('user_playlists').select('id,title,tracks').eq('user_id', uid).order('created_at'),
    supabase.from('follows').select('followed_reciter_id').eq('follower_id', uid),
  ]);
  // Signed out or into another account meanwhile: these lists are not the screen's any more
  if (owner !== uid) return;
  if (!fav.error) lib.likes = new Set((fav.data || []).map((r) => fromCloudId(r.poem_id)));
  if (!pls.error) lib.playlists = (pls.data || []).map((r) => ({ id: r.id, name: r.title, tracks: (r.tracks || []).map(fromCloudId) }));
  if (!fol.error) {
    const ids = new Set((fol.data || []).map((r) => String(r.followed_reciter_id)));
    lib.follows = new Set([...reciters.filter((r) => r.dbId && ids.has(r.dbId)).map((r) => r.name), ...store.get(localFollowsKey(uid), [])]);
  }
  libVersion++;
  refreshLikeButtons();
  refreshOpenViews();
  if (!fol.error && shouldPickReciters()) openReciterPicker();
}

// ═══ A new account's first step (Spotify's "choose 3 or more artists you like") ═══
// Right after a new account first signs in, before the home screen: the reciters
// heard most, round photos three to a row, and a search over all of them. Picking
// one brings the reciters of the same kind of work in right after it; "تم" (from
// three on) follows them all in the account.
const PICK_AT_LEAST = 3;
const NEW_ACCOUNT_DAYS = 3;
const picker = { uid: null, order: [], chosen: new Set(), query: '', items: new Map() };

// A new account (made in the last three days) that follows no one and hasn't been through it
function shouldPickReciters() {
  if (!currentUser || lib.follows.size || store.get(own('sawt_reciters_picked'), false)) return false;
  const made = Date.parse(currentUser.created_at || '');
  return Number.isFinite(made) && Date.now() - made < NEW_ACCOUNT_DAYS * 864e5;
}

// The reciters that can be followed (they have an id in the table), the most listened first
function pickableReciters() {
  const listens = new Map();
  allTracks.forEach((t) => listens.set(t.reciterName, (listens.get(t.reciterName) || 0) + t.listens));
  return reciters.filter((r) => r.dbId && r.count > 0 && r.name !== UNKNOWN_RECITER)
    .map((r) => ({ r, n: listens.get(r.name) || 0 })).sort((a, b) => b.n - a.n).map((x) => x.r);
}

// Three reciters of the same kind of work as [name] (its most listened track's), with a photo
function pickRelated(name) {
  const seed = tracksOf(name).reduce((best, t) => (!best || t.listens > best.listens ? t : best), null);
  if (!seed) return [];
  return [...new Set(similarTo(seed, 300, { others: true }).map((t) => t.reciterName))]
    .map((n) => reciterByName.get(n)).filter((r) => r?.dbId && r.hasPhoto && r.name !== name).slice(0, 3);
}

function pickerItem(r, fresh = false) {
  const el = document.createElement('div');
  el.className = `rp-item${picker.chosen.has(r.name) ? ' on' : ''}${fresh ? ' new' : ''}`;
  el.innerHTML = `
    <div class="rp-photo"><img src="${esc(thumb(r.image, 120))}" alt="" loading="lazy" /><span class="rp-check">${icon('tick')}</span></div>
    <div class="rp-name">${esc(r.name)}</div>`;
  el.setAttribute('aria-pressed', String(picker.chosen.has(r.name)));
  return clickable(el, () => togglePick(r, el));
}

function paintPicker() {
  const grid = $('rp-grid');
  picker.items.clear();
  const q = normalize(picker.query.trim());
  const list = q ? pickableReciters().filter((r) => normalize(r.name).includes(q)).slice(0, 60) : picker.order;
  grid.replaceChildren(...list.map((r) => {
    const el = pickerItem(r);
    picker.items.set(r.name, el);
    return el;
  }));
  $('rp-empty').style.display = list.length ? 'none' : '';
  $('rp-clear').style.display = picker.query ? '' : 'none';
}

function togglePick(r, el) {
  const on = !picker.chosen.has(r.name);
  if (on) picker.chosen.add(r.name); else picker.chosen.delete(r.name);
  el.classList.toggle('on', on);
  el.setAttribute('aria-pressed', String(on));
  // Chosen from the search: at the head of the list once the search is cleared
  if (on && !picker.order.includes(r)) picker.order.unshift(r);
  // Chosen from the list: the reciters like them come in right after (moved up if further down)
  if (on && !picker.query) {
    const at = picker.order.indexOf(r);
    const before = new Set(picker.order.slice(0, at + 1));
    const related = pickRelated(r.name).filter((x) => !before.has(x));
    picker.order = [...picker.order.slice(0, at + 1), ...related, ...picker.order.slice(at + 1).filter((x) => !related.includes(x))];
    let after = el;
    related.forEach((x) => {
      picker.items.get(x.name)?.remove();
      const item = pickerItem(x, true);
      picker.items.set(x.name, item);
      after.after(item);
      after = item;
    });
  }
  $('rp-done-wrap').classList.toggle('show', picker.chosen.size >= PICK_AT_LEAST);
}

function openReciterPicker() {
  if ($('reciter-picker')) return;
  picker.uid = currentUser.id;
  picker.order = pickableReciters().filter((r) => r.hasPhoto).slice(0, 120);
  picker.chosen = new Set();
  picker.query = '';
  const view = document.createElement('div');
  view.id = 'reciter-picker';
  view.className = 'rp';
  view.setAttribute('role', 'dialog');
  view.setAttribute('aria-modal', 'true');
  view.setAttribute('aria-labelledby', 'rp-title');
  view.innerHTML = `
    <div class="rp-scroll">
      <h1 class="rp-title" id="rp-title">اختر ${PICK_AT_LEAST} أو أكثر من الرواديد الذين تحبهم.</h1>
      <div class="rp-search-bar">
        <label class="rp-search">${icon('search')}<input id="rp-input" type="search" placeholder="ابحث" autocomplete="off" enterkeyhint="search" />
          <button id="rp-clear" class="rp-clear" aria-label="مسح" style="display: none;">${icon('close')}</button></label>
      </div>
      <div class="rp-grid" id="rp-grid"></div>
      <p class="rp-empty" id="rp-empty" style="display: none;">لم نجد رادوداً بهذا الاسم</p>
    </div>
    <div class="rp-done-wrap" id="rp-done-wrap"><button class="rp-done" id="rp-done">تم</button></div>`;
  document.body.appendChild(view);
  const input = $('rp-input');
  input.oninput = () => { picker.query = input.value; paintPicker(); $('reciter-picker').querySelector('.rp-scroll').scrollTop = 0; };
  input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
  $('rp-clear').onclick = (e) => { e.preventDefault(); input.value = ''; picker.query = ''; paintPicker(); };
  $('rp-done').onclick = finishPicking;
  paintPicker();
  requestAnimationFrame(() => view.classList.add('open'));
}

function closeReciterPicker() {
  const view = $('reciter-picker');
  if (!view) return;
  view.removeAttribute('id');
  view.classList.remove('open');
  setTimeout(() => view.remove(), 300);
}

// "تم": the chosen reciters followed in the account, then the home screen
async function finishPicking() {
  const btn = $('rp-done');
  const uid = picker.uid;
  const chosen = [...picker.chosen].map((n) => reciterByName.get(n)).filter((r) => r?.dbId);
  if (chosen.length < PICK_AT_LEAST || btn.disabled) return;
  btn.disabled = true;
  btn.innerHTML = icon('spinner');
  const { error } = await supabase.from('follows').upsert(chosen.map((r) => ({ follower_id: uid, followed_reciter_id: Number(r.dbId) })),
    { onConflict: 'follower_id,followed_reciter_id', ignoreDuplicates: true });
  if (owner !== uid) return; // signed out or into another account meanwhile (the picker went with it)
  if (error) {
    console.warn('Could not save follows:', error);
    btn.disabled = false;
    btn.textContent = 'تم';
    toast('تعذر الحفظ، تحقق من اتصالك وحاول مجدداً');
    return;
  }
  chosen.forEach((r) => lib.follows.add(r.name));
  lib.saveLocal();
  store.set(own('sawt_reciters_picked'), true);
  libraryChanged();
  paintFollowButtons();
  refreshOpenViews();
  closeReciterPicker();
  toast(`تتابع الآن ${formatCount(chosen.length)} من الرواديد`);
}

const safePlaylistId = (id) => (/^[A-Za-z0-9_-]{1,100}$/.test(String(id)) ? String(id) : `pl_${Date.now()}`);

async function toggleLike(track) {
  const liked = !lib.likes.has(track.id);
  if (liked) lib.likes.add(track.id); else lib.likes.delete(track.id);
  lib.saveLocal();
  refreshLikeButtons();
  libraryChanged();
  toast(liked ? 'أُضيف إلى المفضلة' : 'أُزيل من المفضلة');
  if (currentUser) {
    const uid = currentUser.id;
    const q = liked
      ? supabase.from('favorites').upsert({ user_id: uid, poem_id: cloudId(track.id) }, { onConflict: 'user_id,poem_id', ignoreDuplicates: true })
      : supabase.from('favorites').delete().eq('user_id', uid).eq('poem_id', cloudId(track.id));
    const { error } = await q;
    if (error) {
      console.warn('Could not save like:', error);
      // Signed out or into another account meanwhile: the likes on screen are not the ones changed
      if (owner !== uid) return lib.likes.has(track.id);
      if (liked) lib.likes.delete(track.id); else lib.likes.add(track.id);
      refreshLikeButtons();
      libraryChanged();
      toast('تعذر حفظ التغيير، تحقق من اتصالك');
      return !liked;
    }
  }
  return liked;
}

async function savePlaylist(pl) {
  lib.saveLocal();
  libraryChanged();
  if (!currentUser) return;
  const { error } = await supabase.from('user_playlists').upsert(
    { user_id: currentUser.id, id: pl.id, title: pl.name, tracks: pl.tracks.map(cloudId) },
    { onConflict: 'user_id,id' });
  if (error) { console.warn('Could not save playlist:', error); toast('تعذر حفظ القائمة في حسابك'); }
}

async function createPlaylist(name, tracks = []) {
  const pl = { id: `pl_${Date.now()}`, name, tracks: [...tracks] };
  lib.playlists.push(pl);
  await savePlaylist(pl);
  return pl;
}

async function deletePlaylist(pl) {
  if (currentUser) {
    const { error } = await supabase.from('user_playlists').delete().eq('user_id', currentUser.id).eq('id', pl.id);
    if (error) { console.warn('Could not delete playlist:', error); toast('تعذر حذف القائمة، تحقق من اتصالك'); return false; }
  }
  lib.playlists = lib.playlists.filter((p) => p.id !== pl.id);
  lib.saveLocal();
  libraryChanged();
  return true;
}

let followedNow = null; // { name, at }: the button drawn for it right after pops too

async function toggleFollow(reciter) {
  const following = !lib.follows.has(reciter.name);
  followedNow = following ? { name: reciter.name, at: Date.now() } : null;
  if (following) lib.follows.add(reciter.name); else lib.follows.delete(reciter.name);
  lib.saveLocal();
  libraryChanged();
  paintFollowButtons();
  if (currentUser && reciter.dbId) {
    const uid = currentUser.id;
    const q = following
      ? supabase.from('follows').upsert({ follower_id: uid, followed_reciter_id: Number(reciter.dbId) }, { onConflict: 'follower_id,followed_reciter_id', ignoreDuplicates: true })
      : supabase.from('follows').delete().eq('follower_id', uid).eq('followed_reciter_id', Number(reciter.dbId));
    const { error } = await q;
    if (error) {
      console.warn('Could not save follow:', error);
      // Signed out or into another account meanwhile: the follows on screen are not the ones changed
      if (owner !== uid) return lib.follows.has(reciter.name);
      if (following) lib.follows.delete(reciter.name); else lib.follows.add(reciter.name);
      libraryChanged();
      paintFollowButtons();
      toast('تعذر حفظ التغيير، تحقق من اتصالك');
      return !following;
    }
  }
  toast(following ? `تتابع الآن ${reciter.name}` : `ألغيت متابعة ${reciter.name}`);
  return following;
}

// Offline listening: the file and its covers go into the cache the service
// worker serves from, and the track's details are kept on the device so the
// downloads can be listed and played with no connection at all.
const DOWNLOAD_META = 'sawt_download_meta';
const downloadMeta = store.get(DOWNLOAD_META, {});
// The cover sizes the list, the mini player and the full player ask for
const coverUrls = (track) => (track.coverImage ? [...new Set([48, 50, 400].map((w) => thumb(track.coverImage, w)))] : []);

function rememberDownload(track) {
  const { id, title, reciterName, reciterDbId, coverImage, audioUrl, category, duration, listens, lyrics, addedAt, credits } = track;
  downloadMeta[id] = { id, title, reciterName, reciterDbId, coverImage, audioUrl, category, duration, listens, lyrics, addedAt, credits };
  store.set(DOWNLOAD_META, downloadMeta);
}

// Downloads made before their details were stored
function backfillDownloadMeta() {
  [...lib.downloads].forEach((id) => { if (!downloadMeta[id] && trackById.has(id)) rememberDownload(trackById.get(id)); });
}

function downloadedTrack(id) {
  if (!trackById.has(id) && downloadMeta[id]) trackById.set(id, { ...downloadMeta[id] });
  return trackById.get(id);
}
const downloadedTracks = () => [...lib.downloads].map(downloadedTrack).filter(Boolean);

// Where a track plays from: its download, under the address it was saved at, even
// once the library gives it another (an MP3 made a smaller AAC copy); else the library's
const inAudioCache = async (url) => Boolean(await (await caches.open(AUDIO_CACHE)).match(url));
const playUrl = (track) => ('caches' in window ? playableUrl(track, lib.downloads, downloadMeta, inAudioCache, navigator.serviceWorker?.controller) : Promise.resolve(track.audioUrl));

// Still downloaded by an account on this device (or by its guest): the file stays for them
const listedAnywhere = (id) => Object.keys(localStorage).some((k) => /^sawt_downloads(@|$)/.test(k)
  && store.get(k, []).map(String).includes(id));

// The download's audio and covers removed from this device
async function dropDownload(track) {
  // Under the address it was saved at and the one it has now
  const urls = downloadUrls(track, downloadMeta);
  delete downloadMeta[track.id];
  store.set(DOWNLOAD_META, downloadMeta);
  try {
    const cache = await caches.open(AUDIO_CACHE);
    await Promise.all([...urls, ...coverUrls(track)].map((u) => cache.delete(u)));
  } catch { /* ignore */ }
}

// A deleted account's own things on this device forgotten, with the downloads no one else here keeps
function forgetOwner(uid) {
  const downloads = store.get(`sawt_downloads@${uid}`, []).map(String);
  Object.keys(localStorage).filter((k) => k.endsWith(`@${uid}`) || k === localFollowsKey(uid)).forEach((k) => localStorage.removeItem(k));
  downloads.filter((id) => !listedAnywhere(id)).map(downloadedTrack).filter(Boolean).forEach(dropDownload);
}

async function toggleDownload(track) {
  if (lib.downloads.has(track.id)) {
    lib.downloads.delete(track.id);
    lib.saveLocal();
    libraryChanged();
    if (!listedAnywhere(track.id)) await dropDownload(track);
    toast('حُذف التنزيل');
    return false;
  }
  if (!('caches' in window)) { toast('المتصفح لا يدعم التنزيل'); return false; }
  toast('جارٍ التنزيل...');
  const ok = await saveOffline(track);
  toast(ok ? 'تم التنزيل، يمكنك الاستماع بدون إنترنت' : 'تعذر تنزيل المقطع');
  return ok;
}

// A whole list (a mix, a radio, a playlist), one track after another
async function downloadAll(list) {
  if (!('caches' in window)) { toast('المتصفح لا يدعم التنزيل'); return; }
  const missing = list.filter((t) => !lib.downloads.has(t.id) && t.audioUrl);
  if (!missing.length) { toast('كل المقاطع منزّلة'); return; }
  toast(`جارٍ تنزيل ${countWord(missing.length)}...`);
  let done = 0;
  for (const t of missing) if (await saveOffline(t, { quiet: true })) done++;
  libraryChanged();
  toast(done ? `تم تنزيل ${countWord(done)}` : 'تعذر التنزيل، تحقق من اتصالك');
}

// The file, its covers and its details into the offline cache; `quiet` leaves
// redrawing the screens to the caller (a whole list at once)
// Being downloaded right now (shown on the downloads tab)
const downloading = new Set();
const downloadingChanged = () => { if (currentTab === 'downloads' && !topPage()) renderDownloadsTab(); };

async function saveOffline(track, { quiet = false } = {}) {
  downloading.add(track.id);
  downloadingChanged();
  try {
    const cache = await caches.open(AUDIO_CACHE);
    const res = await fetch(track.audioUrl, { mode: 'cors' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await cache.put(track.audioUrl, res);
    // Covers and lyrics are extras: if they fail, the download still counts
    await Promise.all([
      loadDetails(track),
      ...coverUrls(track).map((u) => fetch(u, { mode: 'cors' }).then((r) => r.ok && cache.put(u, r)).catch(() => {})),
    ]);
    lib.downloads.add(track.id);
    rememberDownload(track);
    lib.saveLocal();
    if (!quiet) libraryChanged();
    // Ask the browser not to clear downloads when the device runs low on space
    navigator.storage?.persist?.()?.catch(() => {});
    return true;
  } catch (e) {
    console.warn('Download failed:', e);
    return false;
  } finally {
    downloading.delete(track.id);
    downloadingChanged();
  }
}

function addToHistory(track) {
  lib.history = [{ id: track.id, t: Date.now() }, ...lib.history.filter((h) => h.id !== track.id)].slice(0, 100);
  lib.plays[track.id] = (lib.plays[track.id] || 0) + 1;
  // Counts only for what history still holds (it keeps the last 100)
  const kept = new Set(lib.history.map((h) => h.id));
  Object.keys(lib.plays).forEach((id) => { if (!kept.has(id)) delete lib.plays[id]; });
  lib.saveLocal();
}

// Hidden: never suggested, skipped when reached; excluded: left out of their taste
function toggleHidden(track) {
  const hide = !lib.hidden.has(track.id);
  if (hide) lib.hidden.add(track.id); else lib.hidden.delete(track.id);
  lib.saveLocal();
  libraryChanged();
  toast(hide ? 'أُخفي المقطع، لن يُقترح عليك ولن يُشغَّل تلقائياً' : 'أُظهر المقطع');
}
function toggleExcluded(track) {
  const out = !lib.excluded.has(track.id);
  if (out) lib.excluded.add(track.id); else lib.excluded.delete(track.id);
  lib.saveLocal();
  libraryChanged();
  toast(out ? 'استُبعد المقطع من لمحة ذوقك' : 'أُعيد المقطع إلى لمحة ذوقك');
}
const visible = (list) => (lib.hidden.size ? list.filter((t) => !lib.hidden.has(t.id)) : list);
const NOT_SHARED = new Set(['المقاطع المخفية', 'المستبعدة من لمحة ذوقك']);
window.openHiddenPage = () => openListPage('المقاطع المخفية', () => [...lib.hidden].map((id) => trackById.get(id)).filter(Boolean), null, true);
window.openExcludedPage = () => openListPage('المستبعدة من لمحة ذوقك', () => [...lib.excluded].map((id) => trackById.get(id)).filter(Boolean), null, true);

// What they play again and again: the most played first, then the most recent
function mostPlayed(n = 30) {
  return visible(historyTracks()).map((t, i) => ({ t, i })).sort((a, b) => (lib.plays[b.t.id] || 1) - (lib.plays[a.t.id] || 1) || a.i - b.i)
    .map((x) => x.t).slice(0, n);
}
const historyTracks = () => lib.history.map((h) => trackById.get(h.id)).filter(Boolean);

// ═══ Recently played, taste, daily mixes, radios ═════════════════════════════
// As in the phone app. "Recently played" (Spotify's) holds not only tracks but
// what they were played from (a reciter, a playlist, the likes, a radio, a
// daily mix...); each opens its own page instead of playing at once.
let recentPlayed = store.get(own('sawt_recent_played'), []); // [{ kind, id }] newest first
let queueSource = null;   // what the queue was played from
let playingFrom = '';     // its name, under "now playing"
const sameSource = (a, b) => !!a && !!b && a.kind === b.kind && String(a.id) === String(b.id);

// What "recently played" keeps: tracks, playlists, radios and mixes (as the
// phone app's); played from anything else (a reciter, the likes, the
// downloads, a category...), the track itself
const RECENT_KINDS = new Set(['track', 'playlist', 'radio', 'mix']);
function rememberPlayedFrom(source, trackId = null) {
  const id = String(source.id ?? '');
  queueSource = { kind: source.kind, id };
  const kept = RECENT_KINDS.has(source.kind) ? queueSource : trackId != null ? { kind: 'track', id: String(trackId) } : null;
  if (!kept) return;
  recentPlayed = [kept, ...recentPlayed.filter((r) => !sameSource(r, kept))].slice(0, 40);
  store.set(own('sawt_recent_played'), recentPlayed);
}

function topTrackOf(name) {
  let best = null;
  for (const t of tracksOf(name)) if (!best || t.listens > best.listens) best = t;
  return best;
}
const reciterPhoto = (name) => reciterByName.get(name)?.image || topTrackOf(name)?.coverImage || '';

// A thing they played from, ready to show: its name, what it is, its picture
// (see artHtml) and the page it opens
function recentEntry(r) {
  switch (r.kind) {
    case 'track': {
      const t = trackById.get(r.id);
      return t && { key: `t:${t.id}`, title: t.title, subtitle: `مقطع • ${t.reciterName}`, art: { cover: t.coverImage }, open: () => openTrackDetail(t), more: () => openTrackOptions(t) };
    }
    case 'reciter':
      return tracksOf(r.id).length ? { key: `r:${r.id}`, title: r.id, subtitle: 'رادود', art: { cover: reciterPhoto(r.id), round: true }, open: () => openArtistDetail(r.id), more: () => openReciterOptions(r.id) } : null;
    case 'playlist': {
      const pl = lib.playlists.find((p) => p.id === r.id);
      return pl && { key: `p:${pl.id}`, title: pl.name, subtitle: `قائمة تشغيل • ${tracksCount(pl.tracks.length)}`, art: { covers: playlistTracks(pl).map((t) => t.coverImage) }, open: () => openPlaylistPage(pl) };
    }
    case 'likes':
      return { key: 'likes', title: 'المفضلة', subtitle: `قائمة تشغيل • ${tracksCount(likesCount())}`, art: { likes: true }, open: () => openLikesPage() };
    case 'downloads':
      return { key: 'downloads', title: 'التنزيلات', subtitle: `${tracksCount(lib.downloads.size)} على جهازك`, art: { downloads: true }, open: () => openDownloadsPage() };
    case 'radio': {
      const t = trackById.get(r.id);
      return t && { key: `radio:${t.id}`, title: `${t.title} الراديو`, subtitle: `راديو • ${t.reciterName}`, art: { cover: t.coverImage, radio: true }, open: () => openRadioPage(t) };
    }
    case 'mix': {
      const m = dailyMixes().find((x) => String(x.number) === r.id);
      return m && { key: `mix:${m.number}`, title: mixTitle(m), subtitle: mixReciters(m), art: { mix: m }, open: () => openMixPage(m.number) };
    }
    case 'category': {
      const c = CATEGORIES.find((x) => x.id === r.id);
      return c && { key: `c:${c.id}`, title: c.title, subtitle: 'تصنيف', art: { category: c }, open: () => openCategoryDetail(c) };
    }
    default: return null;
  }
}

// Newest first, only what still exists (a deleted playlist drops out); topped
// up with the tracks they played while the list is short
function recentEntries(n = 20) {
  const kept = recentPlayed.filter((r) => RECENT_KINDS.has(r.kind));
  const items = kept.length >= 8 ? kept : [...kept, ...lib.history.map((h) => ({ kind: 'track', id: h.id }))];
  const out = [];
  const seen = new Set();
  for (const r of items) {
    const e = recentEntry(r);
    if (!e || seen.has(e.key)) continue;
    seen.add(e.key);
    out.push(e);
    if (out.length >= n) break;
  }
  return out;
}

// The brand's S, drawn from the same outline as the phone app's logo
const S_PATH = 'M93.3,252.99 L82.96,252.8 L77.64,252.38 L65.03,250.75 L55.48,249.31 L44.16,247.12 L38.05,245.48 L34.51,244.27 L18.43,239.6 L2.22,233.56 L0.96,232.83 L0.23,231.84 L0,230.52 L0.21,228.9 L3.62,217.07 L6.68,208.63 L11.05,193.75 L14.13,185.08 L18.19,171.14 L20.92,163.63 L23.21,156.17 L23.69,155.15 L24.39,154.42 L25.48,154.05 L26.85,154.26 L46.71,161.82 L51.9,163.38 L61.25,165.53 L72.88,167.4 L87.17,168.29 L89.98,168.17 L96.03,167.47 L98.33,166.78 L100.55,165.5 L101.64,164.1 L102.14,162.16 L102.13,160.86 L101.86,159.42 L101.31,157.97 L100.56,156.72 L99.61,155.67 L98.11,154.43 L94.56,152.22 L91.71,151.07 L88.8,150.23 L71.92,147.36 L66.6,145.93 L56.41,142.87 L49.57,140.47 L39.26,135.27 L34.17,132.11 L27.4,126.63 L24.77,124.01 L22.46,121.32 L18.29,115.74 L15.82,110.97 L12.57,102.21 L11.25,97.02 L10.83,93.95 L10.56,89.48 L10.54,83.24 L10.7,78.89 L11.11,74.56 L12.79,66.24 L14.7,60.15 L16.48,55.43 L17.8,52.5 L19.33,49.78 L23.41,43.37 L25.94,39.89 L28.35,37.06 L33.08,32.04 L39.58,26.53 L47.57,21.02 L52.15,18.36 L57.8,15.5 L66.94,11.64 L71.15,10.1 L76.89,8.34 L83.35,6.55 L91.04,4.74 L101.42,2.87 L118.53,0.97 L127.22,0.4 L136.8,0 L160.31,0.02 L179.31,0.96 L192.75,2.04 L195.93,2.62 L196.93,3.36 L197.37,4.59 L197.36,6.09 L196.86,9.81 L195.38,16.08 L190.89,43.84 L186.98,64.43 L184.54,79.74 L184.12,81.32 L183.46,82.41 L182.19,83.08 L180.53,83.18 L176.17,82.6 L161.6,81.18 L143.65,80.1 L129.17,80.07 L122.53,80.48 L118.98,80.93 L116.29,81.49 L113.24,82.44 L111.4,83.35 L109.71,84.66 L108.63,86.08 L108.07,87.73 L107.98,89.63 L108.2,90.84 L108.68,92.1 L109.45,93.33 L110.41,94.37 L113.19,96.34 L117.26,98.27 L123.1,99.93 L138.45,102.33 L147.34,104.2 L154.31,105.97 L166.03,109.5 L175.41,113.12 L182.84,116.69 L189.94,120.85 L195.14,124.64 L200.62,129.42 L204.17,133.36 L206.15,135.88 L210.52,143.26 L212.75,148.28 L214.01,153.02 L214.55,155.73 L215.08,160.71 L215.4,167.35 L215.38,173.14 L214.94,179.39 L214.31,184.51 L212.98,190.68 L212.38,192.84 L210.85,196.8 L207.13,204.83 L205.21,208.16 L199.98,215.19 L196.64,218.85 L190.37,224.57 L183.8,229.25 L177.44,233.14 L167.43,238.13 L159.45,241.4 L150.58,244.28 L147.31,245.51 L141.68,247.13 L133.58,248.78 L121.26,250.71 L107.16,252.35 L101.33,252.76 L93.3,252.99 Z';
document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="logo-s" viewBox="0 0 215.4 253"><path fill="#F1592A" d="${S_PATH}"/></symbol></svg>`);
// The app's mark on a white disc whose edge breaks into splashes (the large
// cards): a wavy rim with sharp spikes, and drops thrown around it
const SPLASH_PATH = 'M36.7 0C36.6 1.5 35.3 3.1 34.7 4.6C34 6 31.7 6.7 32.7 8.8C33.8 11 40.2 14.7 40.8 16.9C41.5 19.1 38.9 20.3 36.5 21.1C34.1 21.9 28.6 19.4 27.7 21.3C26.8 23.1 32.5 30.1 31.4 31.4C30.4 32.8 24.3 28.5 22.1 28.8C20 29 19.9 31 19 32.8C17.9 34.8 18.1 39.2 16.4 39.5C14.6 39.8 11.4 35.4 9.3 34.5C7.3 33.7 6.1 34.4 4.5 34.5C3 34.5 1.5 34.8 0 34.7C-1.5 34.6 -3 34 -4.4 33.8C-5.9 33.5 -7.4 33.4 -8.9 33.2C-10.4 32.9 -12 32.9 -13.4 32.4C-14.8 31.9 -16 30.8 -17.3 30C-18.7 29.3 -20 28.6 -21.4 27.9C-22.8 27.1 -24.3 26.5 -25.5 25.5C-26.8 24.6 -26.7 22.7 -28.9 22.2C-31.2 21.6 -37.7 23.7 -38.5 22.2C-39.3 20.7 -34.1 16.2 -33.3 13.8C-32.5 11.6 -32.1 10.4 -33.9 9.1C-35.7 7.6 -43.5 7.4 -43.6 5.7C-43.7 4.1 -34.4 2.1 -34.3 0C-34.2 -2.1 -43 -4 -43.1 -5.7C-43.2 -7.4 -36.6 -7.8 -34.9 -9.4C-33.4 -10.8 -34.6 -12.6 -34 -14.1C-33.5 -15.6 -32.5 -16.9 -31.6 -18.3C-30.8 -19.6 -29.7 -20.8 -28.8 -22.1C-27.8 -23.3 -26.9 -24.7 -25.9 -25.9C-24.8 -27.1 -23.7 -28.3 -22.5 -29.3C-21.3 -30.4 -19.9 -31.3 -18.6 -32.1C-17.2 -33 -15.5 -32.9 -14.2 -34.4C-12.9 -36 -12.8 -41.1 -11 -41.1C-9.2 -41 -6.5 -35.1 -4.5 -34C-2.6 -33 -1.7 -33.6 -0 -34.9C1.8 -36.4 3.9 -42.3 5.5 -42.1C7.2 -41.8 7.6 -35.3 9 -33.5C10.3 -31.8 11.8 -32.4 13.2 -31.9C14.7 -31.4 15.5 -30.3 17.7 -30.6C20 -31 24.7 -34.9 26.1 -34C27.4 -33 23.6 -26.5 25.3 -25.3C26.9 -24 34.5 -28.5 35.3 -27.1C36.2 -25.7 30.6 -19.8 30.1 -17.4C29.5 -15.1 31.5 -14.7 32.1 -13.3C32.6 -11.9 32.9 -10.4 33.4 -8.9C33.9 -7.5 34.7 -6.1 35.3 -4.6C35.8 -3.2 36.8 -1.5 36.7 0Z';
const SPLASH_DROPS = [[41.3, 19.0, 1.7], [-14.8, -42.8, 2.5], [-17.5, 44.6, 2.4], [-45.8, 16.3, 2.8], [-28.5, 40.8, 1.8], [-36.4, -30.5, 1.6], [-11.3, 47.4, 1.9], [41.1, -23.7, 1.5], [-37.8, 26.9, 1.4]];
const splashBadge = `<svg class="splash-badge" viewBox="-55 -55 110 110" aria-hidden="true"><g fill="#fff"><path d="${SPLASH_PATH}"/>${SPLASH_DROPS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g><use href="#logo-s" x="-17" y="-20" width="34" height="40"/></svg>`;
const sLogo = (cls = 's-disc') => `<span class="${cls}"><svg viewBox="0 0 215.4 253" aria-hidden="true"><use href="#logo-s"/></svg></span>`;

// A picture for what they played from: a cover (round for a reciter, a label
// on a radio), four covers for a playlist, the likes' and the downloads' own,
// a mix's, a category's colour. `small`: a thumbnail (no labels).
function artHtml(art, { small = false, width = 320 } = {}) {
  const img = (url, w = width) => `<img src="${esc(thumb(url, w))}" alt="" loading="lazy" />`;
  if (art.cover !== undefined) {
    return `<div class="art${art.round ? ' round' : ''}">${img(art.cover)}${art.radio && !small ? '<span class="art-badge">راديو</span>' : ''}</div>`;
  }
  if (art.covers) {
    const distinct = [...new Set(art.covers.filter(Boolean))];
    return distinct.length < 4
      ? `<div class="art">${img(distinct[0] || '')}</div>`
      : `<div class="art mosaic">${distinct.slice(0, 4).map((c) => img(c, width / 2)).join('')}</div>`;
  }
  if (art.likes) return `<div class="art art-likes">${icon('heart', { fill: true })}</div>`;
  if (art.downloads) return `<div class="art art-downloads">${icon('download')}</div>`;
  if (art.mix) return mixCoverHtml(art.mix, width);
  if (art.category) return `<div class="art art-category" style="background:${art.category.color}">${small ? '' : `<span>${esc(art.category.title)}</span>`}</div>`;
  return '<div class="art"></div>';
}

// "Recently played" as the "most listened" section: short rows, five to a
// column, the columns scrolling sideways; a row opens its page, ⋮ gives a
// track's or a reciter's options
function recentColumns(entries) {
  const row = document.createElement('div');
  row.className = 'horizontal-scroller snap';
  for (let c = 0; c * 5 < entries.length && c < 5; c++) {
    const col = document.createElement('div');
    col.className = 'mini-col';
    entries.slice(c * 5, c * 5 + 5).forEach((e) => {
      const item = document.createElement('div');
      item.className = 'mini-row';
      item.innerHTML = `
        ${artHtml(e.art, { small: true, width: 48 })}
        <div class="mini-row-text"><div class="ellipsis">${esc(e.title)}</div><div class="ellipsis muted">${esc(e.subtitle)}</div></div>
        ${e.more ? `<button class="icon-btn row-more" aria-label="خيارات">${icon('more')}</button>` : '<span class="row-more-space"></span>'}`;
      clickable(item, e.open);
      if (e.more) item.querySelector('.row-more').onclick = (ev) => { ev.stopPropagation(); e.more(); };
      col.appendChild(item);
    });
    row.appendChild(col);
  }
  return row;
}

// ─── Taste: which reciters they love (what they play, more recent counts
// more; what they like; whom they follow) ───
function taste() {
  const w = new Map();
  const add = (name, v) => { if (name && name !== UNKNOWN_RECITER) w.set(name, (w.get(name) || 0) + v); };
  const skip = (id) => lib.excluded.has(id) || lib.hidden.has(id);
  lib.history.forEach((h, i) => { if (!skip(h.id)) add(trackById.get(h.id)?.reciterName, (1 + Math.log(lib.plays[h.id] || 1)) / (1 + i / 20)); });
  lib.likes.forEach((id) => { if (!skip(id)) add(trackById.get(id)?.reciterName, 1.5); });
  lib.follows.forEach((name) => add(name, 3));
  return w;
}
const topKeys = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);

function interleave(a, b, every) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    for (let k = 0; k < every && i < a.length; k++) out.push(a[i++]);
    if (j < b.length) out.push(b[j++]);
  }
  return out;
}
const uniqueById = (list) => { const seen = new Set(); return list.filter((t) => !seen.has(t.id) && seen.add(t.id)); };

// "Made for you" before there is enough for a mix: unheard work by the reciters they love
function madeForYou(n = 15) {
  const w = taste();
  if (!w.size) return [];
  const heard = new Set(lib.history.map((h) => h.id));
  const picks = topKeys(w, 5).flatMap((name) => visible(tracksOf(name)).filter((t) => !heard.has(t.id)).sort((a, b) => b.listens - a.listens).slice(0, 12));
  return seededShuffle(picks, todaySeed()).slice(0, n);
}

// ─── Daily mixes (Spotify's "made for you") ───
// One around each of the reciters they love most, with the reciters they play
// alongside them (or ones like them to discover); their favourites and work
// they haven't heard yet alternate. Made once a day, so a mix doesn't change
// while it plays; a new set comes the next day.
const MIX_COLORS = ['#22D3EE', '#F5E142', '#FF7EB6', '#8BE36B', '#FFA552', '#B79CFF'];
const mixColor = (n) => MIX_COLORS[(n - 1) % MIX_COLORS.length];
const mixTitle = (m) => `الميكس اليومي ${m.number}`;
// "علي بوحجو وسيد سلام الحسيني وحسين فيصل والمزيد"
const mixReciters = (m) => m.reciters.slice(0, 3).join(' و') + (m.reciters.length > 3 ? ' والمزيد' : '');
const mixTracks = (m) => visible(m.tracks.map((id) => trackById.get(id)).filter(Boolean));

// The mix's cover: the lead reciter's photo, the app's S in a corner, the coloured band with its name
function mixCoverHtml(m, width = 320) {
  return `<div class="art mix-cover"><img src="${esc(thumb(reciterPhoto(m.lead), width))}" alt="" loading="lazy" />
    ${sLogo('mix-logo')}<span class="mix-band" style="background:${mixColor(m.number)}">${esc(mixTitle(m))}</span></div>`;
}

function buildMixes(day, max = 6, size = 50) {
  const w = taste();
  if (!w.size) return [];
  const heard = new Set(lib.history.map((h) => h.id));
  // Who they play together: reciters heard within a few tracks of each other
  const names = lib.history.map((h) => trackById.get(h.id)?.reciterName).filter((n) => n && n !== UNKNOWN_RECITER);
  const near = new Map();
  const bump = (a, b) => { if (!near.has(a)) near.set(a, new Map()); near.get(a).set(b, (near.get(a).get(b) || 0) + 1); };
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j <= Math.min(i + 4, names.length - 1); j++) {
      if (names[i] !== names[j]) { bump(names[i], names[j]); bump(names[j], names[i]); }
    }
  }
  const leads = topKeys(w, max * 2).filter((name) => visible(tracksOf(name)).length >= 5).slice(0, max);
  const used = new Set();
  const mixes = [];
  leads.forEach((lead, i) => {
    // Up to three with them: the reciters they play with this one, then ones like them
    const score = (n) => (near.get(lead)?.get(n) || 0) * 2 + (w.get(n) || 0);
    const together = [...w.keys()].filter((n) => n !== lead && !leads.includes(n) && tracksOf(n).length).sort((a, b) => score(b) - score(a)).slice(0, 3);
    const top = topTrackOf(lead);
    const alike = top ? seededShuffle(
      [...new Set(similarTo(top, 200, { others: true }).map((t) => t.reciterName))].filter((n) => n !== UNKNOWN_RECITER && !leads.includes(n) && !together.includes(n)),
      day + i,
    ) : [];
    const members = [lead, ...[...together, ...alike].slice(0, 3)];
    // Each one's favourites and unheard work, alternating, in a new order each day
    const pools = members.map((name, k) => {
      const all = tracksOf(name).filter((t) => !used.has(t.id) && !lib.hidden.has(t.id));
      const known = all.filter((t) => lib.likes.has(t.id) || heard.has(t.id));
      const fresh = all.filter((t) => !lib.likes.has(t.id) && !heard.has(t.id)).sort((a, b) => b.listens - a.listens).slice(0, 30);
      return interleave(seededShuffle(known, day + i * 10 + k), seededShuffle(fresh, day * 7 + i * 10 + k), 1);
    });
    // Two of the lead's, then one of each of the others, and again
    const out = [];
    while (out.length < size && pools.some((p) => p.length)) {
      pools.forEach((pool, k) => {
        for (let r = 0; r < (k === 0 ? 2 : 1); r++) if (out.length < size && pool.length) out.push(pool.shift());
      });
    }
    if (out.length >= 8) {
      out.forEach((t) => used.add(t.id));
      mixes.push({ number: mixes.length + 1, lead, reciters: members.filter((m) => out.some((t) => t.reciterName === m)), tracks: out.map((t) => t.id) });
    }
  });
  return mixes;
}

let savedMixes = store.get(own('sawt_mixes'), null); // { day, mixes }: today's, once made from the whole library
let mixMemo = null;
function dailyMixes() {
  const day = todaySeed();
  if (savedMixes?.day === day && savedMixes.mixes?.length) return savedMixes.mixes;
  if (!allTracks.length) return [];
  const key = `${day}|${dataVersion}|${libVersion}|${lib.history.length}`;
  if (mixMemo?.key !== key) {
    const mixes = buildMixes(day);
    if (mixes.length && fullyLoaded) {
      savedMixes = { day, mixes };
      store.set(own('sawt_mixes'), savedMixes);
    }
    mixMemo = { key, mixes };
  }
  return mixMemo.mixes;
}

// ─── Song radio: the track, then its reciter's best work mixed with similar
// tracks by other reciters (the ones they like first, three each at most) ───
function radioOf(seed, n = 50) {
  const own = seededShuffle(visible(tracksOf(seed.reciterName)).filter((t) => t.id !== seed.id).sort((a, b) => b.listens - a.listens).slice(0, 25), Number(seed.id) || 1);
  const liked = taste();
  const each = new Map();
  const others = visible(similarTo(seed, 120, { others: true }))
    .filter((t) => t.reciterName !== UNKNOWN_RECITER && (each.set(t.reciterName, (each.get(t.reciterName) || 0) + 1).get(t.reciterName) <= 3))
    .sort((a, b) => (liked.get(b.reciterName) || 0) - (liked.get(a.reciterName) || 0));
  return uniqueById([seed, ...interleave(own, others, 1)]).slice(0, n);
}

// The reciters of a list, the most present first
function recitersOfList(list) {
  const count = new Map();
  list.forEach((t) => { if (t.reciterName !== UNKNOWN_RECITER) count.set(t.reciterName, (count.get(t.reciterName) || 0) + 1); });
  return topKeys(count, count.size);
}
// "حسين خميس، محمد الخياط، يوسف العاملي والمزيد"
const withMore = (names, shown = 3) => names.slice(0, shown).join('، ') + (names.length > shown ? ' والمزيد' : '');

// "37 دقيقة", "1 س و 12 د": a list's length, as Spotify shows it
function totalDuration(list) {
  const secs = list.reduce((sum, t) => sum + (t.duration ? t.duration.split(':').reduce((a, p) => a * 60 + Number(p), 0) : 0), 0);
  const min = Math.floor(secs / 60);
  return min >= 60 ? `${Math.floor(min / 60)} س و ${min % 60} د` : `${min} دقيقة`;
}
// "46.1 ألف", "1.2 مليون": a big count, short (Spotify's monthly listeners)
const oneDecimal = (x) => x.toFixed(1).replace(/\.0$/, '');
const compactCount = (n) => (n >= 1e6 ? `${oneDecimal(n / 1e6)} مليون` : n >= 1e4 ? `${oneDecimal(n / 1e3)} ألف` : formatCount(n));

// ═══ Navigation ══════════════════════════════════════════════════════════════
// Tabs are the four bottom-bar screens. Pages (reciter, category, track, list)
// and overlays (player, sheets, modals) go on a stack mirrored in browser
// history, so the phone's back button closes / goes back one step.
const TABS = { home: 'home-view', search: 'search-view', library: 'library-view', downloads: 'downloads-view', profile: 'profile-view' };
// The bottom bar's gold circle holds the open tab's icon (the library's filled, as on Spotify)
const TAB_ICONS = ['home', 'search', 'library', 'download', 'user'];
const mainNav = curvedNav($('main-nav'), (el, i) => setIcon(el, TAB_ICONS[i], { fill: TAB_ICONS[i] === 'library' }));
let currentTab = 'home';
let navStack = [];
let ignorePops = 0;
let afterPop = null;
// While a tab switch rewinds history, new pages/overlays wait for it to finish
let rewinding = false;
let waiting = [];
// Back returns to where the listener was: each page remembers its scroll, and
// is only redrawn if its view was reused since or the library changed
let dataVersion = 0;     // bumped when tracks load (first screen, then the whole library)
let libVersion = 0;      // bumped when likes, playlists, downloads or follows change
let tabScroll = 0;       // the tab's scroll when a page was opened over it
const viewShows = {};    // view id → the page entry whose content it holds
const tabDrawnAt = {};   // tab → what it was drawn from (see tabStamp)
const tabStamp = () => `${dataVersion}|${libVersion}|${lib.history[0]?.id || ''}|${recentPlayed[0]?.kind}:${recentPlayed[0]?.id}`;
const pageStamp = (e) => `${dataVersion}|${e.library ? libVersion : ''}`;
const mainEl = () => document.querySelector('.main-container');
const topPage = () => [...navStack].reverse().find((e) => e.type === 'page');

// The main tabs have no glow on top (as the phone app's); a list opened from a
// section glows in the colour of its first cover, bright (see paintGlow)
const GLOW_VIEWS = new Set(['playlist-detail-view']);

// The home, while another view is on screen, is kept laid out where the
// browser can (content-visibility: hidden, see #home-view.view-kept): shown
// again, it is only painted. Hidden with display: none, its 1,700 elements and
// 240 pictures were laid out anew at every return to it (a tab, back from a
// page). Elsewhere (Safari before 18), display: none as before
const KEEP_HOME = typeof CSS !== 'undefined' && CSS.supports?.('content-visibility', 'hidden');
const homeOnScreen = () => { const h = $('home-view'); return h.style.display !== 'none' && !h.classList.contains('view-kept'); };
function showView(viewId, scrollTop = 0) {
  document.querySelectorAll('.view').forEach((v) => {
    const on = v.id === viewId;
    if (v.id === 'home-view' && KEEP_HOME) { v.style.display = 'block'; v.classList.toggle('view-kept', !on); return; }
    v.style.display = on ? 'block' : 'none';
  });
  document.querySelector('.top-gradient').style.display = GLOW_VIEWS.has(viewId) ? 'block' : 'none';
  mainEl().scrollTo(0, scrollTop);
  startPageScroll(viewId);
  if (viewId === 'home-view') paintHomeBar();
}

// ─── Pages drawn from code (reciter, radio, daily mix) ───
// Each says what happens as it scrolls (its photo moving, its bar coming
// down); the bar is one for all of them, fixed at the top of the screen
const viewScroll = {};     // view id → the page's scroll handler
let onPageScroll = null;
let scrollFrame = 0;
function startPageScroll(viewId) {
  onPageScroll = viewScroll[viewId] || plainBar(viewId);
  $('page-bar').classList.remove('show', 'chrome');
  document.body.classList.remove('bar-shown');
  onPageScroll?.(mainEl().scrollTop, true);
}
// The library's bar: a hairline under it once the page has scrolled
mainEl().addEventListener('scroll', () => {
  const bar = $('lib-bar');
  if (bar.offsetParent) bar.classList.toggle('lined', mainEl().scrollTop > 4);
}, { passive: true });
mainEl().addEventListener('scroll', () => {
  if (!onPageScroll || scrollFrame) return;
  scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; onPageScroll?.(mainEl().scrollTop, false); });
}, { passive: true });

const barHeight = () => $('page-bar').offsetHeight || 56;
// How far down the page (scrolled to its top) `el`'s bottom is
const bottomInPage = (el) => el.getBoundingClientRect().bottom - mainEl().getBoundingClientRect().top + mainEl().scrollTop;

// Every page with a title of its own has the bar once that title has gone up
// under it (as the phone app's): a tab's (no back on it) or a plain page's, on
// the dark of the page; the home and the library have bars of their own
const BAR_TABS = new Set(['search-view', 'downloads-view', 'profile-view']);
function plainBar(viewId) {
  if (viewId !== 'page-view' && !BAR_TABS.has(viewId)) return null;
  const title = $(viewId).querySelector('header h1');
  if (!title) return null;
  return pageScroller({
    title: title.textContent.trim(), color: () => '#121212', back: !BAR_TABS.has(viewId),
    // Never at the page's top: a short header (back, title, a button) is already
    // under the bar's height there, and the bar has none of its buttons but back
    at: () => Math.max(0, bottomInPage(title) - barHeight()),
  });
}

// The bar: `title` on `color()`, shown once the page has scrolled past `at()`
// (or its cover is gone, or its play button has reached it);
// `back`: false on a tab, there being nowhere to go back to
// `play`: a play button for the page's list on the bar, `own`: the page's own.
// Spotify's: once the page's reaches the bar, the bar's takes its place, over the
// bar (so it never goes under it), the same size and where it was across; it goes
// on up with the page until its middle is on the bar's bottom edge, and stops there
// `shrink`: the page's cover, shrinking as the page goes up (see shrinkOnScroll);
// the bar comes as soon as it is gone
// `chrome`: the pages of a reciter, a radio or mix, an album, a playlist and a
// track (as the phone app's): back (→) and ⋮ over the page's top in dark circles,
// all along; as the page goes up (its top going under the bar, all of it once
// the page has scrolled `end()`), ⋮
// shrinks to 0.65, fades and rises 8px in the first 40% of the way, then takes
// no tap; then back's circle melts into a charcoal bar with the title.
// `more`: what ⋮ opens (its options, sharing among them)
function pageScroller({ title, color, at, play = null, own = null, extra = null, back = true, shrink = null, chrome = null }) {
  const bar = $('page-bar');
  const more = bar.querySelector('.page-bar-more');
  const handler = (top, init) => {
    if (init) {
      bar.querySelector('.page-bar-title').textContent = title;
      bar.style.background = chrome ? '' : color();
      bar.classList.toggle('no-back', !back);
      bar.classList.toggle('chrome', !!chrome);
      bar.querySelector('.page-bar-end').replaceChildren(...(play ? [play()] : []));
      more.hidden = !chrome?.more;
      more.onclick = chrome?.more ? (e) => { e.stopPropagation(); chrome.more(); } : null;
      if (chrome) bar.setAttribute('aria-hidden', 'false');
      bar.querySelector('.icon-btn').tabIndex = chrome ? 0 : -1;
    }
    const cover = shrink?.();
    const coverGone = cover ? shrinkOnScroll(cover, top) : false;
    const barPlay = bar.querySelector('.page-bar-end .big-play');
    const ownPlay = barPlay && own?.();
    // The bar is fixed at the top of the screen: its bottom edge is its height
    // (not its box, which slides a little while it comes and goes)
    const r = ownPlay?.getBoundingClientRect();
    const reached = !!r && r.width > 0 && r.top <= bar.offsetHeight;
    let show = top > at() || coverGone || reached;
    if (chrome) {
      const p = Math.min(Math.max(top / Math.max(chrome.end(), 1), 0), 1);
      const t = Math.min(p / 0.4, 1);
      const solid = Math.min(Math.max((p - 0.65) / 0.3, 0), 1);
      bar.style.setProperty('--more-t', t.toFixed(3));
      bar.style.setProperty('--bar-a', solid.toFixed(3));
      const gone = t >= 1;
      if (gone !== more.classList.contains('gone')) {
        more.classList.toggle('gone', gone);
        more.tabIndex = gone ? -1 : 0;
        more.setAttribute('aria-hidden', String(gone));
      }
      show = solid > 0.5 || reached;
    }
    if (show !== bar.classList.contains('show')) {
      bar.classList.toggle('show', show);
      if (!chrome) bar.setAttribute('aria-hidden', String(!show));
      document.body.classList.toggle('bar-shown', show); // the page's own back goes, the bar has one
    }
    if (barPlay) {
      const on = ownPlay ? reached : show;
      if (r?.width) {
        barPlay.style.left = `${r.left - bar.getBoundingClientRect().left}px`;
        barPlay.style.width = barPlay.style.height = `${r.width}px`;
        barPlay.style.top = `${Math.max(r.top, bar.offsetHeight - r.height / 2)}px`;
      }
      barPlay.classList.toggle('play-off', !on);
      ownPlay?.classList.toggle('play-off', on);
    }
    extra?.(top);
  };
  handler.recolor = () => { if (onPageScroll === handler && !chrome) bar.style.background = color(); };
  return handler;
}

// Spotify's cover at the top of a page, as the page goes up (`top`, scrolled):
// it goes up at half the page's speed and shrinks from its top by as much, so
// the gap down to the words under it stays the same; at about half its size it
// fades away (by then under the bar). As the phone app's. Whether it is gone
function shrinkOnScroll(el, top) {
  const h = el.offsetHeight;
  if (!h) return false;
  const up = Math.min(Math.max(top, 0), h * 1.2);
  const scale = Math.max(1 - up / (2 * h), 0.45);
  const opacity = Math.min(Math.max((scale - 0.45) / 0.15, 0), 1);
  el.style.transformOrigin = '50% 0';
  el.style.transform = up ? `translateY(${up / 2}px) scale(${scale})` : '';
  el.style.opacity = up ? String(opacity) : '';
  return opacity === 0;
}

// A copy for the bar of a page's own play button (one of the pages written in
// index.html): it presses that one, and shows what it shows (paintPlayButtons)
function mirrorPlay(own) {
  const b = document.createElement('button');
  b.className = 'big-play';
  b.setAttribute('aria-label', own.getAttribute('aria-label') || 'تشغيل');
  b.dataset.mirror = own.id;
  b.innerHTML = own.innerHTML;
  b.onclick = (e) => { e.stopPropagation(); own.click(); };
  return b;
}

function drawPage(entry) {
  entry.render();
  entry.drawn = pageStamp(entry);
  viewShows[entry.viewId] = entry;
  // Redrawn while on screen (a like, a follow): its scroll handler is a new one
  if ($(entry.viewId).style.display === 'block') startPageScroll(entry.viewId);
}

// `library`: the page shows the listener's own things (likes, a playlist, a
// track's like/download state) and is redrawn as soon as they change
function openPage(viewId, render, { library = false } = {}) {
  if (rewinding) { waiting.push(() => openPage(viewId, render, { library })); return; }
  // From the "اقرأ" part (a recording's reciter...): back to listening first
  if (readingDepth()) { closeReading(() => openPage(viewId, render, { library })); return; }
  // A page from a shared track's (a reciter's, an album...): the library now
  if (navStack.length) wantLibrary();
  const from = topPage();
  if (from) from.scrollTop = mainEl().scrollTop; else tabScroll = mainEl().scrollTop;
  const entry = { type: 'page', viewId, render, library };
  drawPage(entry);
  showView(viewId);
  navStack.push(entry);
  history.pushState({ depth: navStack.length }, '');
}

// `read`: one of the "اقرأ" part's (the part itself, a page in it): leaving
// the part takes them all away together (closeReading)
function openOverlay(show, hide, { read = false } = {}) {
  if (rewinding) { waiting.push(() => openOverlay(show, hide, { read })); return; }
  show();
  navStack.push({ type: 'overlay', hide, read });
  history.pushState({ depth: navStack.length }, '');
}

// Close the top `count` overlays in one step (each hidden as it goes), then fn
function dropOverlays(count, fn) {
  if (rewinding) { waiting.push(() => dropOverlays(count, fn)); return; }
  if (count <= 0) { fn?.(); return; }
  navStack.splice(-count).reverse().forEach((e) => e.hide?.());
  ignorePops = 1;
  rewinding = true;
  if (fn) waiting.push(fn);
  history.go(-count);
}

// How many entries, from the top, belong to the "اقرأ" part (with what is over it)
function readingDepth() {
  const first = navStack.findIndex((e) => e.read);
  return first < 0 ? 0 : navStack.length - first;
}
// Back to listening, where it was left: the "اقرأ" part and its pages closed together
function closeReading(fn) {
  dropOverlays(readingDepth(), fn);
}

// Close the top overlay, then run fn (e.g. open the next sheet)
function closeOverlayThen(fn) {
  afterPop = fn;
  history.back();
}

window.addEventListener('popstate', () => {
  if (ignorePops > 0) {
    ignorePops--;
    if (!ignorePops) {
      rewinding = false;
      const queued = waiting;
      waiting = [];
      queued.forEach((fn) => fn());
    }
    return;
  }
  // An entry left over from before a reload (this session starts from a clean
  // one, see Boot): step over it instead of a back press that does nothing
  if (!navStack.length && history.state?.depth) { history.back(); return; }
  const top = navStack.pop();
  if (top?.type === 'overlay') {
    top.hide();
  } else if (top?.type === 'page') {
    const prev = topPage();
    if (prev) {
      if (viewShows[prev.viewId] !== prev || prev.drawn !== pageStamp(prev)) drawPage(prev);
      showView(prev.viewId, prev.scrollTop || 0);
    } else {
      wantLibrary(); // back from a shared track's page to the home: the library now
      if (tabDrawnAt[currentTab] !== tabStamp()) renderTab();
      showView(TABS[currentTab], tabScroll);
    }
  }
  if (afterPop) { const fn = afterPop; afterPop = null; fn(); }
});

function goTab(tab) {
  wantLibrary();
  // Leave any open pages/overlays behind in one step
  navStack.filter((e) => e.type === 'overlay').forEach((e) => e.hide());
  if (navStack.length && !rewinding) {
    ignorePops = 1;
    rewinding = true;
    history.go(-navStack.length);
    navStack = [];
  }
  currentTab = tab;
  showView(TABS[tab]);
  // The bar holds home, search, the library, the downloads and the profile;
  // the open tab's icon is lit, the library's filled as on Spotify
  document.querySelectorAll('.nav-item').forEach((n, i) => {
    const open = Object.keys(TABS)[i] === tab;
    n.classList.toggle('active', open);
    const ic = n.querySelector('.ic');
    if (ic.dataset.icon === 'library') setIcon(ic, 'library', { fill: open });
  });
  mainNav.select(Object.keys(TABS).indexOf(tab));
}

window.goHome = () => { goTab('home'); refreshHome(); };
window.goSearch = () => { goTab('search'); renderTab(); };
window.goLibrary = () => { goTab('library'); renderTab(); };
window.goProfile = () => { goTab('profile'); renderTab(); };

function renderTab() {
  if (currentTab === 'home') refreshHome();
  else if (currentTab === 'library') renderLibrary();
  else if (currentTab === 'search') renderSearchHome();
  else if (currentTab === 'downloads') renderDownloadsTab();
  else if (currentTab === 'profile') updateProfileUI();
  tabDrawnAt[currentTab] = tabStamp();
}

function refreshOpenViews() {
  const top = topPage();
  if (top) drawPage(top); else renderTab();
}

// After a like, playlist, download or follow change: redraw the screens that
// list them (a long list elsewhere keeps its place; it's redrawn on return)
function libraryChanged() {
  libVersion++;
  const top = topPage();
  if (top?.library) drawPage(top);
  else if (!top && ['library', 'downloads', 'profile'].includes(currentTab)) renderTab();
}

// ═══ Shared list rendering ═══════════════════════════════════════════════════
// Track rows: tap plays the list from that row; ⋮ opens the options sheet.
// Long lists render in chunks as you scroll.
// `source`: what the list is (a reciter, a playlist...) for "recently played";
// `subtitle`: the line under the title; `likedMark`: a gold check on liked
// tracks; `playList`: the whole list a row plays from, when `list` is its start
function renderTrackList(container, list, { emptyText = 'لا توجد مقاطع هنا بعد', playlist = null, source = null, subtitle = null, likedMark = false, playList = null, onEdit = null } = {}) {
  container._io?.disconnect(); // the previous drawing's "load more" watcher
  container.innerHTML = '';
  if (!list.length) {
    container.innerHTML = `<div class="empty-state">${esc(emptyText)}</div>`;
    return;
  }
  let shown = 0;
  const addChunk = () => {
    const frag = document.createDocumentFragment();
    list.slice(shown, shown + 60).forEach((track, i) => {
      const index = shown + i;
      const el = document.createElement('div');
      el.className = 'track-item';
      el.dataset.trackId = track.id;
      const meta = subtitle ? esc(subtitle(track)) : [esc(track.reciterName), track.duration && `<span dir="ltr">${track.duration}</span>`].filter(Boolean).join(' • ');
      el.innerHTML = `
        ${rowCover(track, 50)}
        <div class="track-info">
          <div class="track-title">${esc(track.title)}</div>
          <div class="track-artist">${meta}</div>
        </div>
        ${likedMark && lib.likes.has(track.id) ? `<span class="liked-mark" aria-label="في المفضلة">${icon('tick')}</span>` : ''}
        ${onEdit ? `<button class="icon-btn row-edit" aria-label="تعديل المقطع">${icon('pencil')}</button>` : ''}
        <button class="icon-btn row-more" aria-label="خيارات">${icon('more')}</button>`;
      clickable(el, () => playFromList(playList || list, index, { source }));
      if (onEdit) el.querySelector('.row-edit').onclick = (e) => { e.stopPropagation(); onEdit(track); };
      el.querySelector('.row-more').onclick = (e) => { e.stopPropagation(); openTrackOptions(track, { playlist }); };
      frag.appendChild(el);
    });
    shown += 60;
    container.appendChild(frag);
    markPlayingRows();
    if (shown < list.length) {
      const sentinel = document.createElement('div');
      sentinel.className = 'list-sentinel';
      container.appendChild(sentinel);
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { io.disconnect(); sentinel.remove(); addChunk(); }
      }, { root: mainEl(), rootMargin: '600px' });
      io.observe(sentinel);
      container._io = io;
    }
  };
  addChunk();
}

function markPlayingRows() {
  const id = currentTrack?.id;
  document.querySelectorAll('.track-item').forEach((el) => el.classList.toggle('playing', !!id && el.dataset.trackId === id));
  document.querySelectorAll('[data-np]').forEach((el) => el.classList.toggle('np-on', !!id && el.dataset.np === id));
}

// A track's cover in a list. The one playing is dimmed under four gold bars that
// move while it plays and rest low while it is paused (body.np-playing), as in the
// phone app; markPlayingRows moves them to another track
const NP_BARS = '<span class="np-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
const npOn = (t) => (currentTrack?.id === t.id ? ' np-on' : '');
function rowCover(t, size, cls = 'track-img') {
  return `<span class="np-cover${npOn(t)}" data-np="${esc(t.id)}"><img src="${esc(thumb(t.coverImage, size))}"${cls ? ` class="${cls}"` : ''} alt="" loading="lazy" />${NP_BARS}</span>`;
}

const sectionTitle = (text, onMore) => {
  const head = document.createElement('div');
  head.className = 'section-head';
  head.innerHTML = `<h2 class="section-title">${esc(text)}</h2>${onMore ? '<button class="link-btn">عرض الكل</button>' : ''}`;
  if (onMore) head.querySelector('button').onclick = onMore;
  return head;
};

function squareCard(track, onClick) {
  const card = document.createElement('div');
  card.className = 'square-card';
  card.innerHTML = `
    <img src="${esc(thumb(track.coverImage, 190))}" alt="" class="square-cover" loading="lazy" />
    <div class="square-title">${esc(track.title)}</div>
    <div class="square-subtitle">${esc(track.reciterName)}</div>`;
  return clickable(card, onClick || (() => openTrackDetail(track)));
}

function reciterCard(r) {
  const card = document.createElement('div');
  card.className = 'square-card';
  card.innerHTML = `
    <img src="${esc(thumb(r.image, 190))}" alt="" class="square-cover round" loading="lazy" />
    <div class="square-title" style="text-align: center;">${esc(r.name)}</div>
    <div class="square-subtitle" style="text-align: center;">${tracksCount(r.count)}</div>`;
  return clickable(card, () => openArtistDetail(r.name));
}

// A row of cards across. A long one (a reciter's albums, a category's
// reciters: hundreds) draws its first cards, then the next ones as it is
// scrolled towards them: drawn all at once, a reciter's page held the screen
// for half a second on a phone
const ROW_AT_ONCE = 20; // up to this many cards, all at once
const ROW_STEP = 12;
function scroller(items, make) {
  const row = document.createElement('div');
  row.className = 'horizontal-scroller';
  if (items.length <= ROW_AT_ONCE || typeof IntersectionObserver === 'undefined') {
    items.forEach((it) => row.appendChild(make(it)));
    return row;
  }
  let at = 0;
  // The last card drawn coming within a row's width of sight: the next ones
  const near = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    near.disconnect();
    more();
  }, { root: row, rootMargin: '0px 100%' });
  const more = () => {
    for (const end = Math.min(at + ROW_STEP, items.length); at < end; at++) row.appendChild(make(items[at]));
    if (at < items.length) near.observe(row.lastElementChild);
  };
  more();
  return row;
}

function section(title, content, onMore) {
  const s = document.createElement('div');
  s.className = 'section animate-in';
  s.appendChild(sectionTitle(title, onMore));
  s.appendChild(content);
  return s;
}

// ═══ Home ════════════════════════════════════════════════════════════════════
function showLoading() {
  $('sections-container').innerHTML = `<div class="loading">${icon('spinner')}</div>`;
}

function renderHome() {
  const draw = homeDrawing();
  if (!draw) return;
  draw.order.forEach(draw.add);
  draw.done();
}

// The home shown again (its tab, or back to it from a page). When only the
// listening has changed since it was drawn (a track played: the same account,
// library, likes, follows and day), only its sections that come from what they
// listened to are drawn again, in place; anything else, the whole home, as
// before. Drawn whole after every track played, it held the screen for half a
// second on a phone each time they came back to it
const LISTENING_SECTIONS = ['quick', 'mixes', 'recents', 'radios', 'albums', 'return', 'similar', 'more'];
function refreshHome() {
  if (tabDrawnAt.home === tabStamp()) return;
  // A category's home, or not all drawn yet; or another account's (signed in,
  // out, switched: nothing of the one before shown a moment longer): drawn at once
  if (!homeDrawn || homeDrawn.user !== (currentUser?.id || '')) { renderHome(); return; }
  if (homeShape() !== homeDrawn.shape) { renderHomeInSlices({ behind: true }); return; }
  const parts = homeParts();
  const container = $('sections-container');
  let before = null; // the section the next one goes after
  for (const key of homeDrawn.order) {
    const old = container.querySelector(`:scope > [data-home="${key}"]`);
    if (!LISTENING_SECTIONS.includes(key)) { if (old) before = old; continue; }
    const el = parts.sections[key]();
    if (el) {
      el.dataset.home = key;
      el.classList.remove('animate-in'); // in place, as if it had been there
      if (old) old.replaceWith(el); else if (before) before.after(el); else container.prepend(el);
      before = el;
    } else if (old) {
      old.remove();
    }
  }
  tabDrawnAt.home = tabStamp();
}

// The home drawn a section per task, as it is once the library has come: a
// tap (play, pause) is answered between sections rather than after all of
// them. A drawing begun after it (renderHome) stops it
const SLICE_MS = 12;
// behind: drawn off screen, the home as it was kept on screen meanwhile, then
// shown at once (refreshHome: the whole home drawn again on a phone held the
// screen for half a second)
async function renderHomeInSlices({ behind = false } = {}) {
  const draw = homeDrawing({ behind });
  if (!draw) return;
  for (const key of draw.order) {
    // The theme playlists are the longest to work out: a few themes per task
    if (key === 'playlists') {
      while (!madePlaylists(SLICE_MS)) {
        await nextTask();
        if (draw.stale()) return;
      }
    }
    draw.add(key);
    await nextTask();
    if (draw.stale()) return;
  }
  draw.done();
}

// The home's sections, to be added in order: { order, add(key), stale() };
// null when there is nothing to draw, or the chosen category's home was drawn
let homeDrawings = 0;
let homeDrawn = null; // { order, shape, user } of the home on screen, all drawn (refreshHome); null: a category's, or being drawn
function homeDrawing({ behind = false } = {}) {
  const shown = $('sections-container');
  if (!allTracks.length) return null;
  const drawing = ++homeDrawings;
  tabDrawnAt.home = tabStamp();
  renderHomeBar();
  homeDrawn = null;

  // A category chosen in the top bar: its own home
  const chosen = CATEGORIES.find((c) => c.id === homeFilter);
  if (chosen) { shown.innerHTML = ''; renderCategoryHome(shown, chosen); return null; }

  // Behind: into a container off the page, put in place once all drawn
  const container = behind ? document.createElement('div') : shown;
  if (!behind) container.innerHTML = '';
  const { sections, order, shape } = homeParts();
  return {
    order,
    stale: () => drawing !== homeDrawings,
    add: (key) => {
      const el = sections[key]();
      if (!el) return;
      el.dataset.home = key;
      if (behind) el.classList.remove('animate-in'); // in place of the home shown, as if it had been there
      container.appendChild(el);
    },
    // All of it drawn (until then, refreshHome draws it whole)
    done: () => {
      if (drawing !== homeDrawings) return;
      if (behind) shown.replaceChildren(...container.childNodes);
      homeDrawn = { order, shape, user: currentUser?.id || '' };
    },
  };
}

// What the home is made of: its sections (each a function drawing it), their
// order, and its shape: what, other than what they listened to, it is drawn
// from (the same shape: refreshHome draws only the listening's sections again)
function homeParts() {
  const recent = historyTracks();
  const liked = likedTracks();
  // What they played from (a reciter, a playlist, the likes, a radio, a track...), newest first
  const recents = recentEntries(20);

  const newest = allTracks.slice(0, 15);
  const popularShown = popularTracks.slice(0, 25);
  const topReciters = reciters.filter((r) => r.count > 0).sort((a, b) => (b.hasPhoto - a.hasPhoto) || (b.count - a.count)).slice(0, 12);
  const returning = isReturning(recent);
  const w = taste();

  const sections = {
    // Their own playlists, the newest first (kept under their account: nobody
    // else's), as the library shows them (four covers in one card)
    mine: () => (lib.playlists.length
      ? section('قوائمك', scroller([...lib.playlists].reverse(), myPlaylistCard), openLibraryPlaylists) : null),

    // Quick grid (Spotify's, six cards): what they played from last, each
    // opening its page; otherwise the newest
    quick: () => {
      const quick = recents.length >= 4 ? recents.slice(0, 6)
        : allTracks.slice(0, 6).map((t) => ({ title: t.title, art: { cover: t.coverImage }, open: () => openTrackDetail(t) }));
      const grid = document.createElement('div');
      grid.className = 'recent-grid section animate-in';
      quick.forEach((e) => {
        const card = document.createElement('div');
        card.className = 'recent-card';
        card.innerHTML = `${artHtml(e.art, { small: true, width: 56 })}<div class="recent-title">${esc(e.title)}</div>`;
        grid.appendChild(clickable(card, e.open));
      });
      return grid;
    },

    // The hijri year's occasion today (or coming), and Thursday night / Friday
    occasion: occasionSection,
    friday: fridaySection,

    // Made for you: Spotify's daily mixes, from their taste (what they play,
    // like and follow); before there is enough for a mix, tracks picked for them
    mixes: () => {
      const mixes = dailyMixes();
      if (mixes.length) return section('مصممة من أجلك', scroller(mixes, mixCard));
      const picks = madeForYou(15);
      return picks.length >= 3 ? section('مصممة من أجلك', scroller(picks, (t) => squareCard(t))) : null;
    },

    // Recently played (Spotify's): tracks, reciters, playlists, the likes,
    // radios, mixes; each opens its own page instead of playing at once
    recents: () => (recents.length ? section('تم الاستماع إليه مؤخراً', recentColumns(recents), () => openListPage('تم الاستماع إليه مؤخراً', recent)) : null),

    followed: followedSection,

    // Newest uploads, as squares like the other rows (as in the Android app)
    newest: () => section('مضاف حديثاً', scroller(newest, (t) => squareCard(t)), () => openListPage('مضاف حديثاً', allTracks.slice(0, 100))),

    radios: () => radiosSection(w, topReciters, returning),

    // Liked or played often, not lately (other than the likes shown below)
    return: () => returnSection(new Set(liked.slice(0, 15).map((t) => t.id))),

    // Your likes
    likes: () => (liked.length ? section('استمع للقصائد التي أحببتها', scroller(liked.slice(0, 15), (t) => squareCard(t)), () => openLikesPage()) : null),

    similar: () => similarRecitersSection(w),

    // Most listened (real listen counts)
    popular: () => (popularShown.length ? section('الأكثر استماعاً', columnsScroller(popularShown), () => openListPage('الأكثر استماعاً', popularTracks)) : null),

    short: shortSection,

    // Playlists the app makes (a theme each), and albums (a reciter's work of one kind)
    playlists: () => {
      const lists = madePlaylists();
      return lists.length >= 3 ? section('قوائم التشغيل', scroller(lists, playlistCard)) : null;
    },
    albums: () => {
      const shown = albumsFor([...new Set([...lib.follows, ...topKeys(w, 10)])]);
      return shown.length >= 3 ? section('الألبومات', scroller(shown, albumCard)) : null;
    },

    // More from their favourite reciter (from their taste), or the most popular one
    more: () => {
      const focus = reciterByName.get(topKeys(w, 1)[0]) || topReciters[0];
      if (!focus) return null;
      const more = visible([...tracksOf(focus.name)]).sort((a, b) => b.listens - a.listens).slice(0, 15);
      return more.length >= 3 ? section(`المزيد من ${focus.name}`, scroller(more, (t) => squareCard(t)), () => openArtistDetail(focus.name)) : null;
    },

    // Top reciters (with a real photo first)
    reciters: () => section('أشهر الرواديد', scroller(topReciters, reciterCard), () => openAllReciters()),

    // Today's picks: the same all day, from the most listened, other than what
    // the newest and the most listened above already show
    daily: () => {
      const shown = new Set([...newest, ...popularShown].map((t) => t.id));
      const pool = [...allTracks].sort((a, b) => b.listens - a.listens).slice(0, 300).filter((t) => !shown.has(t.id));
      const daily = seededShuffle(visible(pool), todaySeed()).slice(0, 15);
      return daily.length >= 3 ? section('توصياتنا لك اليوم', scroller(daily, (t) => squareCard(t))) : null;
    },

    // Last: what they think of the app
    feedback: feedbackSection,
  };

  // What is theirs first for a listener who has played, liked or followed;
  // for a new one, what is new and most listened first
  const order = returning
    ? ['quick', 'newest', 'occasion', 'mine', 'friday', 'mixes', 'playlists', 'recents', 'followed', 'radios', 'albums', 'return', 'likes', 'similar', 'popular', 'short', 'more', 'reciters', 'daily', 'feedback']
    : ['quick', 'newest', 'occasion', 'mine', 'friday', 'playlists', 'reciters', 'popular', 'albums', 'radios', 'short', 'daily', 'more', 'feedback'];
  return { sections, order, shape: homeShape(returning) };
}
// A listener who has played, liked or followed (their home's order)
function isReturning(recent = historyTracks()) { return recent.length > 0 || lib.likes.size > 0 || lib.follows.size > 0; }
// The account, the library, their likes, playlists, follows and what they
// hid, the order, the day (today's picks, the occasion)
function homeShape(returning = isReturning()) { return [currentUser?.id || '', dataVersion, libVersion, lib.hidden.size, returning, todaySeed()].join('|'); }

// ═══ The home screen's last card: what the listeners think of the app ═══
// Stars (1–5), what they liked (or what should be better), a word, and a like
// of the app. The site keeps them (/api/feedback: one record per browser, a
// later one replacing it) and gives everyone the numbers; its admin reads
// them all (openFeedbackPage). The phone app has the same card.
const FEEDBACK_TAGS = [
  ['sound', 'جودة الصوت'], ['library', 'كثرة المقاطع'], ['easy', 'سهولة الاستخدام'],
  ['design', 'التصميم'], ['speed', 'السرعة'], ['offline', 'الاستماع دون إنترنت'],
];
const STAR_WORDS = ['', 'سيئ', 'مقبول', 'جيد', 'جيد جداً', 'ممتاز'];
// What this browser sent last, and everyone's numbers
const FEEDBACK_NONE = { stars: 0, liked: false, tags: [], comment: '', sent: false };
let feedback = store.get(own('sawt_feedback'), FEEDBACK_NONE);
let feedbackNumbers = store.get('sawt_feedback_numbers', null);
let feedbackNumbersAt = 0;

// "3 تقييمات", "11 تقييماً"…: the noun as Arabic counts it
const counted = (n, [one, two, few, many]) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${formatCount(n)} ${few}` : `${formatCount(n)} ${many}`);
const RATINGS = ['تقييم واحد', 'تقييمان', 'تقييمات', 'تقييماً'];
const LIKES = ['إعجاب واحد', 'إعجابان', 'إعجابات', 'إعجاباً'];
const starsSvg = (cls) => `<span class="${cls}">${iconSvg('star', { fill: true, strokeWidth: 1.5 }).repeat(5)}</span>`;

function feedbackSection() {
  const card = document.createElement('div');
  card.className = 'section fb-card animate-in';
  card.draft = { stars: feedback.stars, tags: [...feedback.tags], comment: feedback.comment, editing: false };
  paintFeedback(card);
  // Everyone's numbers, at most every five minutes
  if (Date.now() - feedbackNumbersAt > 5 * 60_000) {
    feedbackNumbersAt = Date.now();
    fetch(`${SITE_URL}/api/feedback`).then((r) => (r.ok ? r.json() : null)).then((n) => {
      if (typeof n?.ratings !== 'number') return;
      feedbackNumbers = n;
      store.set('sawt_feedback_numbers', n);
      document.querySelectorAll('.fb-card').forEach(paintFeedbackNumbers);
    }).catch(() => {});
  }
  return card;
}

function paintFeedback(card) {
  const d = card.draft;
  const thanks = feedback.sent && !d.editing;
  const open = d.stars > 0 && !thanks;
  const good = d.stars >= 4;
  card.innerHTML = `
    <svg class="fb-defs" aria-hidden="true"><defs><linearGradient id="fb-gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FBE88A"/><stop offset="0.5" stop-color="#E2B63C"/><stop offset="1" stop-color="#B8881A"/></linearGradient></defs></svg>
    <img class="fb-watermark" src="${CARDS}logo_gold_s.png" alt="" />
    <div class="fb-head">
      <span class="fb-mark"><img src="${CARDS}logo_gold_s.png" alt="" /></span>
      <div class="fb-heading"><span class="fb-eyebrow">رأيك يهمّنا</span><h2 class="fb-title">كيف تجد صوت الأحزان؟</h2></div>
    </div>
    <div class="fb-stats">
      <div class="fb-score"></div>
      <button class="fb-like${feedback.liked ? ' on' : ''}" aria-pressed="${feedback.liked}" aria-label="أعجبني التطبيق">${icon('heart', { fill: feedback.liked })}<span class="fb-like-n">أعجبني</span></button>
    </div>
    ${thanks ? '' : '<p class="fb-sub">قيّم تجربتك وشاركنا ما أعجبك وما تتمنى إضافته</p>'}
    <div class="fb-stars" role="radiogroup" aria-label="تقييمك">${[1, 2, 3, 4, 5].map((n) =>
      `<button class="fb-star${n <= d.stars ? ' on' : ''}" role="radio" aria-checked="${n === d.stars}" aria-label="${n} من 5" data-n="${n}">${iconSvg('star', { fill: true, strokeWidth: 1.5 })}</button>`).join('')}</div>
    <div class="fb-word">${d.stars ? STAR_WORDS[d.stars] : 'اختر عدد النجوم'}</div>
    ${open ? `<div class="fb-more">
      <div class="fb-q">${good ? 'ما الذي أعجبك؟' : 'ما الذي نحسّنه؟'}</div>
      <div class="fb-tags">${FEEDBACK_TAGS.map(([id, label]) =>
        `<button class="fb-tag${d.tags.includes(id) ? ' on' : ''}" data-tag="${id}" aria-pressed="${d.tags.includes(id)}">${label}</button>`).join('')}</div>
      <textarea class="fb-text" maxlength="1000" rows="3" placeholder="${good ? 'اكتب رأيك هنا… (اختياري)' : 'أخبرنا بما يزعجك أو بما تريد أن نضيفه… (اختياري)'}">${esc(d.comment)}</textarea>
      <button class="fb-send">${icon('send')}<span>${feedback.sent ? 'تحديث التقييم' : 'إرسال التقييم'}</span></button>
    </div>` : ''}
    ${thanks ? `<div class="fb-thanks"><span class="fb-check">${icon('tick')}</span>
      <div class="fb-thanks-text"><b>شكراً لك، وصل تقييمك</b><span>رأيك يساعدنا على تطوير التطبيق</span></div>
      <button class="fb-edit">تعديل</button></div>` : ''}
    ${isAdmin ? `<button class="fb-admin">${icon('message')}<span>آراء المستخدمين</span>${icon('chevron-left')}</button>
      <button class="fb-admin fb-empty-pages">${icon('trash')}<span>صفحات رواديد فارغة</span>${icon('chevron-left')}</button>` : ''}`;
  paintFeedbackNumbers(card);

  card.querySelectorAll('.fb-star').forEach((b) => {
    b.onclick = () => {
      d.comment = card.querySelector('.fb-text')?.value ?? d.comment;
      d.stars = Number(b.dataset.n);
      if (feedback.sent) d.editing = true;
      paintFeedback(card);
      card.querySelector(`.fb-star[data-n="${d.stars}"]`).classList.add('pop');
    };
  });
  card.querySelectorAll('.fb-tag').forEach((b) => {
    b.onclick = () => {
      const on = !d.tags.includes(b.dataset.tag);
      d.tags = on ? [...d.tags, b.dataset.tag] : d.tags.filter((t) => t !== b.dataset.tag);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    };
  });
  const text = card.querySelector('.fb-text');
  if (text) text.oninput = () => { d.comment = text.value; };
  const send = card.querySelector('.fb-send');
  if (send) {
    send.onclick = async () => {
      send.disabled = true;
      send.innerHTML = `${icon('spinner')}<span>جارٍ الإرسال…</span>`;
      const sent = { stars: d.stars, liked: feedback.liked, tags: d.tags, comment: d.comment.trim(), sent: true };
      if (await sendFeedback(sent)) {
        d.editing = false;
        paintFeedback(card);
        card.querySelector('.fb-thanks')?.classList.add('pop');
      } else {
        toast('تعذّر الإرسال، تحقق من الاتصال وحاول مجدداً');
        send.disabled = false;
        send.innerHTML = `${icon('send')}<span>${feedback.sent ? 'تحديث التقييم' : 'إرسال التقييم'}</span>`;
      }
    };
  }
  const edit = card.querySelector('.fb-edit');
  if (edit) edit.onclick = () => { d.editing = true; paintFeedback(card); };
  const like = card.querySelector('.fb-like');
  like.onclick = async () => {
    const liked = !feedback.liked;
    like.classList.toggle('on', liked);
    like.classList.add('pop');
    setIcon(like.querySelector('.ic'), 'heart', { fill: liked });
    const ok = await sendFeedback({ ...(feedback.sent ? feedback : { stars: 0, tags: [], comment: '', sent: false }), liked });
    if (!ok) { toast('تعذّر الإرسال، حاول مجدداً'); like.classList.toggle('on', feedback.liked); setIcon(like.querySelector('.ic'), 'heart', { fill: feedback.liked }); }
  };
  const admin = card.querySelector('.fb-admin:not(.fb-empty-pages)');
  if (admin) admin.onclick = () => openFeedbackPage();
  const empty = card.querySelector('.fb-empty-pages');
  if (empty) empty.onclick = () => window.openEmptyPages();
}

// Sends this browser's whole record; true once the site has it
async function sendFeedback(next) {
  // Whose it is when sent (the account may change while it goes)
  const who = owner;
  try {
    const res = await fetch(`${SITE_URL}/api/feedback`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ device: feedbackDevice(), stars: next.stars, liked: next.liked, tags: next.tags, comment: next.comment, platform: webPlatform(), version: BUILD.versionName }),
    });
    if (!res.ok) return false;
    const n = await res.json().catch(() => null);
    store.set(own('sawt_feedback', who), next);
    if (owner === who) feedback = next;
    if (typeof n?.ratings === 'number') { feedbackNumbers = n; store.set('sawt_feedback_numbers', n); }
    document.querySelectorAll('.fb-card').forEach(paintFeedbackNumbers);
    return true;
  } catch { return false; }
}

// The average and how many rated (from three ratings on), and the likes
function paintFeedbackNumbers(card) {
  const n = feedbackNumbers;
  const likes = card.querySelector('.fb-like-n');
  if (likes) likes.textContent = n?.likes ? formatCount(n.likes) : 'أعجبني';
  const score = card.querySelector('.fb-score');
  if (!score) return;
  if (!(n?.ratings >= 3)) { score.innerHTML = '<span class="fb-first">كن من أوائل المقيّمين</span>'; return; }
  score.innerHTML = `<b class="fb-avg">${n.average.toFixed(1)}</b>
    <div class="fb-avg-side"><span class="fb-mini" style="--p:${(n.average / 5) * 100}%">${starsSvg('fb-mini-base')}${starsSvg('fb-mini-fill')}</span>
    <span class="fb-count">${counted(n.ratings, RATINGS)}</span></div>`;
}

// The owner's page: everyone's numbers, and each listener's stars, picks and words
window.openFeedbackPage = openFeedbackPage;
function openFeedbackPage() {
  openPage('page-view', renderFeedbackPage);
}

async function renderFeedbackPage() {
  const view = $('page-view');
  const token = newPageToken(view);
  view.style.removeProperty('--tint');
  viewScroll['page-view'] = null;
  view.innerHTML = `
    <header class="page-header pv-plain up-head">
      <button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button>
      <h1 class="search-header" style="flex: 1;">آراء المستخدمين</h1>
    </header>
    <div class="fbp-body"><div class="loading">${icon('spinner')}</div></div>`;
  const body = view.querySelector('.fbp-body');
  let data = null;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${SITE_URL}/api/feedback`, {
      method: 'POST',
      headers: { authorization: `Bearer ${session?.access_token || ''}`, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'list' }),
    });
    data = res.ok ? await res.json() : null;
  } catch { data = null; }
  if (view._token !== token) return;
  // A reply without the summary (or no reply at all) ends on a message and a retry, never on the spinner
  const n = data?.summary;
  if (!n || !Array.isArray(n.stars)) {
    body.innerHTML = `<div class="fbp-empty"><p>${data ? 'تعذّر عرض الآراء: رد الخادم ناقص.' : 'تعذّر تحميل الآراء. تأكد أنك مسجّل بحساب صاحب التطبيق.'}</p>
      <button class="chip-btn" style="margin-top: 16px;">إعادة المحاولة</button></div>`;
    body.querySelector('button').onclick = () => { if (view._token === token) renderFeedbackPage(); };
    return;
  }
  const records = Array.isArray(data.records) ? data.records : [];
  const tagName = Object.fromEntries(FEEDBACK_TAGS);
  const most = Math.max(1, ...n.stars);
  const when = (iso) => new Date(iso).toLocaleDateString('ar-IQ-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' });
  const where = (r) => ({ android: 'أندرويد', 'android-play': 'أندرويد (Google Play)', 'web-iphone': 'ويب · آيفون', 'web-android': 'ويب · أندرويد', 'web-desktop': 'ويب · حاسوب' })[r.platform] || r.platform || '';
  body.innerHTML = `
    <div class="fbp-summary">
      <div class="fbp-big"><b class="fb-avg">${n.ratings ? n.average.toFixed(1) : '—'}</b>
        <span class="fb-mini" style="--p:${(n.average / 5) * 100}%">${starsSvg('fb-mini-base')}${starsSvg('fb-mini-fill')}</span>
        <span class="fb-count">${n.ratings ? counted(n.ratings, RATINGS) : 'لا تقييمات بعد'}</span>${n.likes ? `<span class="fb-count">${counted(n.likes, LIKES)}</span>` : ''}</div>
      <div class="fbp-bars">${[5, 4, 3, 2, 1].map((k) => `<div class="fbp-bar"><span>${k}</span><i><em style="width:${(n.stars[k - 1] / most) * 100}%"></em></i><span>${formatCount(n.stars[k - 1])}</span></div>`).join('')}</div>
    </div>
    ${records.length ? records.map((r) => `
      <article class="fbp-item">
        <div class="fbp-top">
          ${r.stars ? `<span class="fb-mini" style="--p:${r.stars * 20}%">${starsSvg('fb-mini-base')}${starsSvg('fb-mini-fill')}</span>` : '<span class="fbp-nostars">بلا تقييم</span>'}
          ${r.liked ? `<span class="fbp-liked">${icon('heart', { fill: true })}</span>` : ''}
          <span class="fbp-date">${esc(when(r.updated))}</span>
        </div>
        ${r.tags?.length ? `<div class="fbp-tags"><span>${r.stars && r.stars <= 3 ? 'يحتاج تحسيناً:' : 'أعجبه:'}</span>${r.tags.map((t) => `<em>${esc(tagName[t] || t)}</em>`).join('')}</div>` : ''}
        ${r.comment ? `<p class="fbp-comment">${esc(r.comment)}</p>` : ''}
        <div class="fbp-meta">${esc(where(r))}${r.version ? ` · ${esc(r.version)}` : ''}</div>
      </article>`).join('') : '<p class="fbp-empty">لا توجد آراء بعد.</p>'}`;
}

// ═══ The home screen's newer sections (the phone app's have the same rules) ═══

// ─── The hijri year's occasions ───
// What an occasion plays (mourning, joy or prayer), from which categories
const OCCASION_KINDS = {
  mourning: ['naei', 'hussainiya'],
  hussaini: ['hussainiya', 'naei'],
  joy: ['muwalid', 'nasheed'],
  prayer: ['dua', 'ziyarat'],
};
// Month 1 = Muharram. A season (the first nights of Muharram, Ramadan...) only
// counts on its own days; a day of its own also counts the day after, as the
// new moon is often seen a day later than the calendar says. `honor`: the
// blessing written small after the name; `line`: two lines under the title;
// `words`: what its tracks have in their titles
const OCCASIONS = (() => {
  const make = (season) => (month, from, to, kind, title, honor, line, words) => ({ month, from, to, kind, title, honor, line, words, season });
  const day = (month, d, ...rest) => make(false)(month, d, d, ...rest);
  const days = make(false);
  const season = make(true);
  const HE = 'عليه السلام';
  const SHE = 'عليها السلام';
  return [
    day(1, 10, 'hussaini', 'يوم عاشوراء', '', 'يومٌ بكت له السماء..\nوبقي الحسين نداءً لكل الأحرار.', ['عاشوراء', 'الحسين', 'حسين', 'كربلاء', 'الطف']),
    season(1, 1, 13, 'hussaini', 'ليالي محرم الحرام', '', 'عادت ليالي العزاء..\nفلبيك يا حسين في كل عام.', ['محرم', 'عاشوراء', 'الحسين', 'حسين', 'العباس', 'كربلاء']),
    day(1, 25, 'mourning', 'شهادة الإمام زين العابدين', HE, 'إمامٌ حمل كربلاء في قلبه..\nفكان دعاؤه نورًا للعارفين.', ['السجاد', 'زين العابدين']),
    day(2, 20, 'hussaini', 'أربعين الإمام الحسين', HE, 'أربعون يومًا على الفاجعة..\nوالقلوب ما زالت تسير إلى كربلاء.', ['الأربعين', 'اربعين', 'الحسين', 'حسين', 'كربلاء']),
    season(2, 13, 19, 'hussaini', 'على طريق الأربعين', '', 'خطى الزائرين تكتب العشق..\nعلى طريق الحسين إلى كربلاء.', ['الأربعين', 'اربعين', 'المشاية', 'مشاية', 'زوار', 'الحسين']),
    day(2, 28, 'mourning', 'وفاة النبي (ص) وشهادة الإمام الحسن (ع)', '', 'رحل المصطفى ومضى سبطه المجتبى..\nفاتشحت المدينة بالسواد.', ['النبي', 'الرسول', 'المصطفى', 'الحسن', 'المجتبى']),
    days(2, 29, 30, 'mourning', 'شهادة الإمام الرضا', HE, 'غريب طوس..\nشمسٌ أشرقت في أرض خراسان.', ['الرضا', 'غريب طوس']),
    day(3, 8, 'mourning', 'شهادة الإمام العسكري', HE, 'إمامٌ عاش في حصار سامراء..\nومضى صابرًا محتسبًا.', ['العسكري']),
    day(3, 17, 'joy', 'مولد النبي الأكرم (ص) والإمام الصادق (ع)', '', 'وُلد الهدى فالكائنات ضياء..\nوأشرق الصادق بعلوم آل محمد.', ['النبي', 'الرسول', 'المصطفى', 'محمد', 'الصادق']),
    day(4, 8, 'joy', 'مولد الإمام العسكري', HE, 'نورٌ جديد في بيت النبوة..\nأبو الإمام المنتظر.', ['العسكري']),
    day(5, 5, 'joy', 'مولد السيدة زينب', SHE, 'ميلاد نور في زمن الظلام..\nفكانت زينب، عنوان الصبر والكرامة.', ['زينب']),
    day(5, 13, 'mourning', 'الأيام الفاطمية', '', 'أيام الحزن على بضعة المصطفى..\nفاطمة الزهراء سيدة نساء العالمين.', ['الزهراء', 'فاطمة', 'فاطمية', 'الفاطمية']),
    day(6, 3, 'mourning', 'شهادة السيدة الزهراء', SHE, 'مضت الزهراء مظلومةً..\nوبقي قبرها سرًّا يشهد على المصاب.', ['الزهراء', 'فاطمة', 'فاطمية', 'الفاطمية']),
    day(6, 20, 'joy', 'مولد السيدة الزهراء', SHE, 'وُلدت الكوثر..\nفأشرق بيت النبوة بنور فاطمة.', ['الزهراء', 'فاطمة']),
    day(7, 1, 'joy', 'مولد الإمام الباقر', HE, 'باقر علوم الأولين والآخرين..\nوُلد فازدانت المدينة بنوره.', ['الباقر']),
    day(7, 3, 'mourning', 'شهادة الإمام الهادي', HE, 'إمامٌ صابرٌ في سامراء..\nمضى شهيدًا بعيدًا عن مدينة جده.', ['الهادي']),
    day(7, 10, 'joy', 'مولد الإمام الجواد', HE, 'جواد الأئمة..\nكرمٌ وعلمٌ منذ الصغر.', ['الجواد']),
    day(7, 13, 'joy', 'مولد أمير المؤمنين', HE, 'وُلد في جوف الكعبة..\nفكان عليٌّ ميزان الحق والعدل.', ['علي', 'أمير المؤمنين', 'حيدر', 'الكرار', 'الغدير']),
    day(7, 15, 'mourning', 'وفاة السيدة زينب', SHE, 'عقيلة بني هاشم..\nمضت بعد أن حملت رسالة كربلاء.', ['زينب']),
    day(7, 25, 'mourning', 'شهادة الإمام الكاظم', HE, 'باب الحوائج إلى الله..\nصبرٌ في ظلمات السجون.', ['الكاظم', 'موسى بن جعفر']),
    day(7, 27, 'joy', 'المبعث النبوي الشريف', '', 'أشرقت الرسالة..\nفكان محمدٌ رحمةً للعالمين.', ['المبعث', 'النبي', 'الرسول', 'المصطفى', 'محمد']),
    day(8, 3, 'joy', 'مولد الإمام الحسين', HE, 'وُلد الحسين..\nمصباح الهدى وسفينة النجاة.', ['الحسين', 'حسين']),
    day(8, 4, 'joy', 'مولد أبي الفضل العباس', HE, 'قمر بني هاشم..\nوُلد الوفاء بميلاد أبي الفضل.', ['العباس', 'أبو الفضل', 'ابا الفضل', 'أبي الفضل']),
    day(8, 5, 'joy', 'مولد الإمام زين العابدين', HE, 'زين العابدين وسيد الساجدين..\nوُلد إمام الدعاء والمناجاة.', ['السجاد', 'زين العابدين']),
    day(8, 11, 'joy', 'مولد علي الأكبر', HE, 'أشبه الناس برسول الله خَلقًا وخُلقًا..\nميلادٌ يملأ القلوب فرحًا.', ['الأكبر']),
    day(8, 15, 'joy', 'مولد الإمام المهدي', 'عجّل الله فرجه', 'ميلاد الأمل المنتظر..\nيملأ الأرض قسطًا وعدلًا.', ['المهدي', 'الحجة', 'صاحب الزمان', 'المنتظر', 'القائم']),
    day(9, 10, 'mourning', 'وفاة السيدة خديجة', SHE, 'أم المؤمنين..\nسند الرسالة في أيامها الأولى.', ['خديجة']),
    day(9, 15, 'joy', 'مولد الإمام الحسن المجتبى', HE, 'كريم أهل البيت..\nوُلد الحسن فأضاء بيت النبوة.', ['الحسن', 'المجتبى']),
    day(9, 21, 'mourning', 'شهادة أمير المؤمنين', HE, 'فزتُ وربِّ الكعبة..\nورحل أمير المؤمنين شهيد المحراب.', ['علي', 'أمير المؤمنين', 'حيدر', 'الكوفة', 'المحراب']),
    season(9, 19, 23, 'prayer', 'ليالي القدر', '', 'ليلةٌ خيرٌ من ألف شهر..\nفأحيوها بالدعاء والقرآن.', ['القدر', 'الجوشن', 'علي', 'أمير المؤمنين']),
    season(9, 1, 30, 'prayer', 'شهر رمضان المبارك', '', 'شهر الله..\nشهر الدعاء والقرآن والمغفرة.', ['رمضان', 'الافتتاح', 'السحر', 'أبو حمزة', 'الجوشن']),
    day(10, 1, 'joy', 'عيد الفطر المبارك', '', 'عيدٌ سعيد..\nتقبّل الله طاعاتكم.', ['العيد', 'عيد', 'الفطر']),
    day(10, 25, 'mourning', 'شهادة الإمام الصادق', HE, 'رئيس المذهب..\nمضى الصادق وبقيت علومه منارًا.', ['الصادق']),
    day(11, 1, 'joy', 'مولد السيدة المعصومة', SHE, 'كريمة أهل البيت..\nميلاد فاطمة المعصومة.', ['المعصومة']),
    day(11, 11, 'joy', 'مولد الإمام الرضا', HE, 'عالم آل محمد..\nوُلد الرضا فأشرقت المدينة.', ['الرضا']),
    days(11, 29, 30, 'mourning', 'شهادة الإمام الجواد', HE, 'مضى جواد الأئمة شابًّا..\nمسمومًا غريبًا في بغداد.', ['الجواد']),
    day(12, 7, 'mourning', 'شهادة الإمام الباقر', HE, 'باقر العلوم..\nمضى شهيدًا وبقي علمه نورًا.', ['الباقر']),
    day(12, 9, 'prayer', 'يوم عرفة', '', 'يوم الدعاء والمناجاة..\nيومٌ تُرجى فيه المغفرة.', ['عرفة', 'عرفه']),
    day(12, 10, 'joy', 'عيد الأضحى المبارك', '', 'عيد الأضحى المبارك..\nتقبّل الله أعمالكم.', ['العيد', 'عيد', 'الأضحى']),
    day(12, 15, 'joy', 'مولد الإمام الهادي', HE, 'الإمام علي الهادي..\nنورٌ من أنوار آل محمد.', ['الهادي']),
    day(12, 18, 'joy', 'عيد الغدير الأغر', '', 'من كنت مولاه فهذا عليٌّ مولاه..\nعيد الله الأكبر.', ['الغدير', 'علي', 'أمير المؤمنين', 'حيدر']),
    day(12, 24, 'joy', 'يوم المباهلة', '', 'يوم المباهلة..\nيومٌ تجلّى فيه فضل أهل البيت.', ['المباهلة', 'أهل البيت', 'الكساء']),
  ];
})();
// A short word about each occasion, shown on its page
const OCCASION_ABOUT = {
  "يوم عاشوراء":
    "العاشر من محرم سنة 61 للهجرة، يوم استشهد فيه الإمام الحسين بن علي (ع) مع أهل بيته وأصحابه في كربلاء بعد أن أبى البيعة ليزيد، فصار يومه رمزًا للتضحية والإباء ورفض الظلم.",
  "ليالي محرم الحرام":
    "في الليالي الأولى من محرم تُقام مجالس العزاء الحسيني، يُستذكر فيها مسير الإمام الحسين (ع) إلى كربلاء ومواقف أهل بيته وأصحابه ليلةً بعد ليلة حتى يوم العاشر.",
  "شهادة الإمام زين العابدين":
    "الإمام علي بن الحسين السجاد (ع)، رابع أئمة أهل البيت، شهد واقعة كربلاء وحمل رسالتها من بعدها، وترك للأمة الصحيفة السجادية. استشهد مسمومًا سنة 95 للهجرة على المشهور، ودُفن في البقيع.",
  "أربعين الإمام الحسين":
    "العشرون من صفر، بعد أربعين يومًا من عاشوراء، يقصد فيه الملايين كربلاء سيرًا على الأقدام لزيارة الإمام الحسين (ع)، وزيارة الأربعين من علامات المؤمن كما رُوي عن الإمام العسكري (ع).",
  "على طريق الأربعين":
    "في الأيام التي تسبق الأربعين يسير الزائرون من مدن العراق وخارجه إلى كربلاء مشيًا على الأقدام، وتنتشر على الطريق المواكب التي تخدمهم وتطعمهم حبًّا للحسين (ع).",
  "وفاة النبي (ص) وشهادة الإمام الحسن (ع)":
    "في الثامن والعشرين من صفر سنة 11 للهجرة رحل رسول الله محمد (ص)، وفي اليوم نفسه سنة 50 للهجرة على المشهور استشهد سبطه الإمام الحسن المجتبى (ع) مسمومًا، ودُفن في البقيع.",
  "شهادة الإمام الرضا":
    "الإمام علي بن موسى الرضا (ع)، ثامن أئمة أهل البيت، استشهد مسمومًا في طوس سنة 203 للهجرة، ومرقده في مشهد بخراسان يقصده الزائرون من كل مكان.",
  "شهادة الإمام العسكري":
    "الإمام الحسن بن علي العسكري (ع)، الحادي عشر من أئمة أهل البيت ووالد الإمام المهدي (عج)، عاش تحت رقابة العباسيين في سامراء، واستشهد سنة 260 للهجرة ودُفن فيها.",
  "مولد النبي الأكرم (ص) والإمام الصادق (ع)":
    "السابع عشر من ربيع الأول ذكرى مولد رسول الله محمد (ص) في مكة عام الفيل، وفيه وُلد حفيده الإمام جعفر الصادق (ع) سنة 83 للهجرة، الذي نشر علوم أهل البيت حتى عُرف المذهب باسمه.",
  "مولد الإمام العسكري":
    "في الثامن من ربيع الآخر سنة 232 للهجرة على المشهور وُلد الإمام الحسن العسكري (ع) في المدينة المنورة، وهو الحادي عشر من أئمة أهل البيت ووالد الإمام المهدي (عج).",
  "مولد السيدة زينب":
    "في الخامس من جمادى الأولى سنة 5 للهجرة وُلدت السيدة زينب بنت علي وفاطمة (ع)، عقيلة بني هاشم، التي شهدت كربلاء وحملت رسالتها بخطبها في الكوفة والشام.",
  "الأيام الفاطمية":
    "على رواية أن السيدة الزهراء (ع) بقيت بعد أبيها (ص) خمسة وسبعين يومًا، تبدأ في الثالث عشر من جمادى الأولى الأيام الفاطمية، تُقام فيها مجالس العزاء على بضعة المصطفى.",
  "شهادة السيدة الزهراء":
    "على الرواية المشهورة استشهدت السيدة فاطمة الزهراء (ع) في الثالث من جمادى الآخرة سنة 11 للهجرة، بعد خمسة وتسعين يومًا من رحيل أبيها (ص)، ودُفنت ليلًا وأُخفي قبرها بوصية منها.",
  "مولد السيدة الزهراء":
    "في العشرين من جمادى الآخرة وُلدت السيدة فاطمة الزهراء (ع)، بنت رسول الله (ص) وخديجة (ع)، سيدة نساء العالمين وأم الأئمة من أهل البيت.",
  "مولد الإمام الباقر":
    "في الأول من رجب سنة 57 للهجرة وُلد الإمام محمد بن علي الباقر (ع)، خامس أئمة أهل البيت، الذي بقر العلم أي شقّه وتوسّع فيه، وقد حضر كربلاء صغيرًا.",
  "شهادة الإمام الهادي":
    "الإمام علي بن محمد الهادي (ع)، عاشر أئمة أهل البيت، أُشخص من المدينة إلى سامراء وعاش فيها تحت رقابة العباسيين، واستشهد سنة 254 للهجرة، ومرقده فيها مع ابنه الإمام العسكري (ع).",
  "مولد الإمام الجواد":
    "في العاشر من رجب سنة 195 للهجرة وُلد الإمام محمد بن علي الجواد (ع)، تاسع أئمة أهل البيت، تولّى الإمامة صغيرًا وعُرف بعلمه وكرمه.",
  "مولد أمير المؤمنين":
    "في الثالث عشر من رجب، قبل البعثة بعشر سنين، وُلد الإمام علي بن أبي طالب (ع) في جوف الكعبة المشرفة، ولم يولد فيها أحد قبله ولا بعده.",
  "وفاة السيدة زينب":
    "على رواية مشهورة توفيت السيدة زينب (ع) في الخامس عشر من رجب سنة 62 للهجرة، بعد أن حملت رسالة كربلاء، ومرقدها في الشام يقصده الزائرون.",
  "شهادة الإمام الكاظم":
    "الإمام موسى بن جعفر الكاظم (ع)، سابع أئمة أهل البيت وباب الحوائج، قضى سنين طويلة في سجون هارون العباسي، واستشهد مسمومًا في سجن بغداد سنة 183 للهجرة، ومرقده في الكاظمية.",
  "المبعث النبوي الشريف":
    "في السابع والعشرين من رجب بُعث النبي محمد (ص) بالرسالة، ونزل عليه الوحي في غار حراء بأول آيات سورة العلق: «اقرأ باسم ربك الذي خلق».",
  "مولد الإمام الحسين":
    "في الثالث من شعبان سنة 4 للهجرة وُلد الإمام الحسين بن علي (ع) في المدينة المنورة، سبط رسول الله (ص) الذي قال فيه: «حسينٌ مني وأنا من حسين».",
  "مولد أبي الفضل العباس":
    "في الرابع من شعبان سنة 26 للهجرة وُلد أبو الفضل العباس بن علي (ع)، قمر بني هاشم وحامل لواء الحسين (ع) يوم عاشوراء، ورمز الوفاء والإيثار.",
  "مولد الإمام زين العابدين":
    "في الخامس من شعبان سنة 38 للهجرة على المشهور وُلد الإمام علي بن الحسين زين العابدين (ع)، رابع أئمة أهل البيت وصاحب الصحيفة السجادية.",
  "مولد علي الأكبر":
    "في الحادي عشر من شعبان وُلد علي الأكبر بن الإمام الحسين (ع)، أشبه الناس برسول الله (ص) خَلقًا وخُلقًا ومنطقًا، وأول من استشهد من بني هاشم يوم عاشوراء.",
  "مولد الإمام المهدي":
    "في النصف من شعبان سنة 255 للهجرة وُلد الإمام محمد بن الحسن المهدي (عج) في سامراء، الثاني عشر من أئمة أهل البيت، الذي يملأ الأرض قسطًا وعدلًا كما مُلئت ظلمًا وجورًا.",
  "وفاة السيدة خديجة":
    "في العاشر من رمضان، قبل الهجرة بثلاث سنين، توفيت أم المؤمنين خديجة بنت خويلد (ع)، أول من آمن برسول الله (ص) وبذلت مالها في سبيل الرسالة، وسُمّي عام وفاتها عام الحزن.",
  "مولد الإمام الحسن المجتبى":
    "في النصف من رمضان سنة 3 للهجرة وُلد الإمام الحسن بن علي المجتبى (ع) في المدينة المنورة، أول سبطي رسول الله (ص)، وعُرف بكريم أهل البيت.",
  "شهادة أمير المؤمنين":
    "ضُرب أمير المؤمنين علي (ع) في محراب مسجد الكوفة فجر التاسع عشر من رمضان سنة 40 للهجرة فقال: «فزتُ وربِّ الكعبة»، واستشهد في الحادي والعشرين منه، ودُفن في النجف.",
  "ليالي القدر":
    "ليالي التاسع عشر والحادي والعشرين والثالث والعشرين من رمضان، تُرجى فيها ليلة القدر التي هي خير من ألف شهر، فتُحيا بالدعاء وقراءة القرآن ودعاء الجوشن الكبير.",
  "شهر رمضان المبارك":
    "شهر الله الذي أُنزل فيه القرآن، أيامه صيام ولياليه قيام ودعاء، ومن أدعيته دعاء الافتتاح في لياليه ودعاء أبي حمزة الثمالي في أسحاره.",
  "عيد الفطر المبارك":
    "أول أيام شوال، يفطر فيه الصائمون بعد شهر رمضان، وتُخرج فيه زكاة الفطرة، وتُقام صلاة العيد شكرًا لله على التوفيق للطاعة.",
  "شهادة الإمام الصادق":
    "الإمام جعفر بن محمد الصادق (ع)، سادس أئمة أهل البيت، تتلمذ على يديه آلاف العلماء والرواة، واستشهد مسمومًا سنة 148 للهجرة، ودُفن في البقيع.",
  "مولد السيدة المعصومة":
    "في الأول من ذي القعدة سنة 173 للهجرة وُلدت السيدة فاطمة المعصومة (ع)، بنت الإمام موسى الكاظم (ع) وأخت الإمام الرضا (ع)، ومرقدها في قم.",
  "مولد الإمام الرضا":
    "في الحادي عشر من ذي القعدة سنة 148 للهجرة وُلد الإمام علي بن موسى الرضا (ع) في المدينة المنورة، ثامن أئمة أهل البيت، ولُقّب بعالم آل محمد.",
  "شهادة الإمام الجواد":
    "الإمام محمد الجواد (ع)، تاسع أئمة أهل البيت، استشهد مسمومًا في بغداد سنة 220 للهجرة وهو في الخامسة والعشرين من عمره، ودُفن إلى جوار جده الإمام الكاظم (ع) في الكاظمية.",
  "شهادة الإمام الباقر":
    "الإمام محمد الباقر (ع)، خامس أئمة أهل البيت، استشهد مسمومًا سنة 114 للهجرة، ودُفن في البقيع إلى جوار أبيه الإمام زين العابدين (ع).",
  "يوم عرفة":
    "اليوم التاسع من ذي الحجة، يقف فيه الحجاج على صعيد عرفات، وهو يوم دعاء ومغفرة، ومن أعماله دعاء الإمام الحسين (ع) في يوم عرفة وزيارته.",
  "عيد الأضحى المبارك":
    "العاشر من ذي الحجة، يوم النحر الذي يُتم فيه الحجاج مناسكهم، ويُستذكر فيه فداء إسماعيل (ع) بذبحٍ عظيم.",
  "مولد الإمام الهادي":
    "في النصف من ذي الحجة سنة 212 للهجرة وُلد الإمام علي بن محمد الهادي (ع) قرب المدينة المنورة، عاشر أئمة أهل البيت.",
  "عيد الغدير الأغر":
    "في الثامن عشر من ذي الحجة سنة 10 للهجرة، عند غدير خم في طريق العودة من حجة الوداع، أخذ رسول الله (ص) بيد علي (ع) وقال: «من كنت مولاه فهذا عليٌّ مولاه».",
  "يوم المباهلة":
    "في الرابع والعشرين من ذي الحجة خرج رسول الله (ص) لمباهلة نصارى نجران بأهل بيته: علي وفاطمة والحسن والحسين (ع)، فنزلت فيهم آية المباهلة، وامتنع النصارى عن المباهلة.",
};
const HIJRI_MONTHS = ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'];
const hijriText = (d) => `${d.day} ${HIJRI_MONTHS[d.month - 1]}`;

// The hijri date (Umm al-Qura) at `ms`, in the listener's time zone; null
// where the browser has no such calendar
let hijriFormat;
function hijriDate(ms) {
  if (hijriFormat === undefined) {
    try {
      const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric' });
      hijriFormat = f.resolvedOptions().calendar === 'islamic-umalqura' ? f : null;
    } catch { hijriFormat = null; }
  }
  if (!hijriFormat) return null;
  const parts = hijriFormat.formatToParts(new Date(ms));
  const n = (type) => Number(parts.find((p) => p.type === type)?.value);
  return { month: n('month'), day: n('day') };
}

const DAY_MS = 86400000;
const inOccasion = (o, d) => d.month === o.month && d.day >= o.from && d.day <= o.to;
// Today's occasion, or one coming in the next ten days: { occasion, date, inDays }
function currentOccasion(now = Date.now()) {
  const today = hijriDate(now);
  if (!today) return null;
  const yesterday = hijriDate(now - DAY_MS);
  let o = OCCASIONS.find((x) => !x.season && inOccasion(x, today));
  if (o) return { occasion: o, date: today, inDays: 0 };
  o = OCCASIONS.find((x) => !x.season && inOccasion(x, yesterday));
  if (o) return { occasion: o, date: yesterday, inDays: 0 };
  o = OCCASIONS.find((x) => x.season && inOccasion(x, today));
  if (o) return { occasion: o, date: today, inDays: 0 };
  for (let d = 1; d <= 10; d++) {
    const date = hijriDate(now + d * DAY_MS);
    o = OCCASIONS.find((x) => date.month === x.month && date.day === x.from);
    if (o) return { occasion: o, date, inDays: d };
  }
  return null;
}

// Any of [words] in a title, as a whole word: also with و ف ب ك ل يا before
// it, and "للحسين" for "الحسين". One pattern for all of a list's words: a
// title is read once, not once for each word
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function wordsPattern(words) {
  const forms = [];
  for (const word of words) {
    const w = normalize(word);
    forms.push(reEscape(w));
    if (w.startsWith('ال') && w.length > 3) forms.push(reEscape(`ل${w.slice(2)}`));
  }
  return new RegExp(`(?:^|[\\s\\p{P}])(?:و|ف|ب|ك|ل|يا)?(?:${forms.join('|')})(?=$|[\\s\\p{P}])`, 'u');
}
// The values of [cats] (category objects) as one set, and those of every category
const categoryValues = (cats) => new Set(cats.flatMap((c) => c.values));
const ANY_CATEGORY = categoryValues(CATEGORIES);

// ─── The home screen's playlists and albums (the phone app's rules) ───
// Playlists the app makes, a theme each (an occasion, a figure, a kind of
// work): [name, categories (none: all), words in their tracks' titles]
const THEMES = [
  ['عاشوراء', ['hussainiya', 'naei'], ['عاشوراء', 'محرم', 'الحسين', 'حسين', 'كربلاء', 'الطف']],
  ['الأربعين', ['hussainiya', 'naei'], ['الأربعين', 'اربعين', 'المشاية', 'مشاية', 'زوار', 'الزائر']],
  ['قمر بني هاشم', ['hussainiya', 'naei', 'muwalid'], ['العباس', 'أبو الفضل', 'ابا الفضل', 'أبي الفضل', 'قمر بني هاشم']],
  ['الزهراء (ع)', ['naei', 'hussainiya', 'muwalid'], ['الزهراء', 'فاطمة', 'فاطمية', 'الفاطمية']],
  ['أمير المؤمنين (ع)', ['hussainiya', 'naei', 'muwalid'], ['أمير المؤمنين', 'حيدر', 'الكرار', 'المحراب', 'الكوفة', 'يا علي']],
  ['السيدة زينب (ع)', ['hussainiya', 'naei', 'muwalid'], ['زينب', 'العقيلة']],
  ['مواليد أهل البيت', ['muwalid']],
  ['صاحب الزمان (عج)', ['muwalid', 'nasheed', 'dua'], ['المهدي', 'الحجة', 'صاحب الزمان', 'المنتظر', 'القائم']],
  ['عيد الغدير', ['muwalid', 'nasheed'], ['الغدير', 'غدير']],
  ['نعي وعزاء', ['naei']],
  ['أدعية ومناجاة', ['dua']],
  ['زيارات', ['ziyarat']],
  ['شهر رمضان', ['dua', 'quran'], ['رمضان', 'الافتتاح', 'السحر', 'أبو حمزة', 'الجوشن', 'القدر']],
  ['أناشيد', ['nasheed']],
  ['القرآن الكريم', ['quran']],
  ['الرسول الأعظم (ص)', ['muwalid', 'naei', 'nasheed', 'hussainiya'], ['النبي', 'الرسول', 'المصطفى', 'محمد']],
  ['الإمام الرضا (ع)', ['hussainiya', 'naei', 'muwalid', 'ziyarat'], ['الرضا', 'غريب طوس']],
  ['الإمام الكاظم (ع)', ['hussainiya', 'naei', 'muwalid'], ['الكاظم', 'موسى بن جعفر']],
  ['علي الأكبر (ع)', ['hussainiya', 'naei', 'muwalid'], ['الأكبر']],
  ['الأكثر استماعاً'],
];
const ROW = 15;
const collectionsCache = { key: '', lists: null, albums: null, making: null };
const collectionsKey = () => `${allTracks.length}:${lib.hidden.size}`;

// The first fifteen themes with eight tracks at least; each up to fifty, the most listened first.
// [budget] (ms): null when that time is up first; asked again, it goes on where it was
// (the home drawn in slices: renderHomeInSlices); at least one theme per call
function madePlaylists(budget = Infinity) {
  if (collectionsCache.key !== collectionsKey()) Object.assign(collectionsCache, { key: collectionsKey(), lists: null, albums: null, making: null });
  if (collectionsCache.lists) return collectionsCache.lists;
  const until = performance.now() + budget;
  const making = (collectionsCache.making ??= { at: 0, lists: [] });
  const shown = visible(allTracks);
  const more = () => making.at < THEMES.length && making.lists.length < ROW;
  while (more()) {
    const [title, catIds = [], words = []] = THEMES[making.at++];
    const cats = catIds.map((id) => CATEGORIES.find((c) => c.id === id)).filter(Boolean);
    const values = categoryValues(cats);
    const inCats = (t) => !cats.length || values.has(t.category);
    const pattern = words.length ? wordsPattern(words) : null;
    const list = (pattern ? shown.filter((t) => (inCats(t) || !ANY_CATEGORY.has(t.category)) && pattern.test(titleKey(t))) : shown.filter(inCats))
      .sort((a, b) => b.listens - a.listens).slice(0, 50);
    if (list.length >= 8) making.lists.push({ title, tracks: list });
    if (more() && performance.now() > until) return null;
  }
  collectionsCache.making = null;
  return (collectionsCache.lists = making.lists);
}

// A reciter's real albums (the release their tracks are from), the fullest first:
// [{ name, title, reciter, category, tracks, listens, real }]
const realAlbumsCache = { key: '', byReciter: null };
function realAlbums(reciter) {
  if (realAlbumsCache.key !== collectionsKey()) {
    const groups = new Map();
    for (const t of visible(allTracks)) {
      if (!t.album || t.reciterName === UNKNOWN_RECITER) continue;
      const k = `${t.reciterName}\u0000${t.album}`;
      if (!groups.has(k)) groups.set(k, { name: t.album, title: t.album, reciter: t.reciterName, tracks: [], real: true });
      groups.get(k).tracks.push(t);
    }
    const byReciter = new Map();
    for (const g of groups.values()) {
      g.tracks.sort((a, b) => b.listens - a.listens);
      g.listens = g.tracks.reduce((sum, t) => sum + t.listens, 0);
      // the record's label: the kind of work most of it is
      const counts = new Map();
      for (const t of g.tracks) { const c = categoryOf(t); if (c) counts.set(c, (counts.get(c) || 0) + 1); }
      g.category = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] || CATEGORIES[0];
      if (!byReciter.has(g.reciter)) byReciter.set(g.reciter, []);
      byReciter.get(g.reciter).push(g);
    }
    for (const list of byReciter.values()) list.sort((a, b) => (b.tracks.length - a.tracks.length) || (b.listens - a.listens));
    Object.assign(realAlbumsCache, { key: collectionsKey(), byReciter });
  }
  return realAlbumsCache.byReciter.get(reciter) || [];
}

// Albums: the reciters' real albums (three tracks at least), then a reciter's work of
// one kind (six tracks at least) of the tracks in no real album; the reciters they love first, then the most
// listened; one per reciter before a second of anyone's
function albumsFor(preferred) {
  if (collectionsCache.key !== collectionsKey()) Object.assign(collectionsCache, { key: collectionsKey(), lists: null, albums: null, making: null });
  if (!collectionsCache.albums) {
    const groups = new Map();
    for (const t of visible(allTracks)) {
      // (a track in a real album is in that one only)
      const c = !t.album && t.reciterName !== UNKNOWN_RECITER && categoryOf(t);
      if (!c) continue;
      const k = `${t.reciterName}\u0000${c.id}`;
      if (!groups.has(k)) groups.set(k, { reciter: t.reciterName, category: c, tracks: [] });
      groups.get(k).tracks.push(t);
    }
    const real = [...new Set(visible(allTracks).filter((t) => t.album).map((t) => t.reciterName))]
      .flatMap((n) => realAlbums(n)).filter((a) => a.tracks.length >= 3);
    collectionsCache.albums = [...real, ...[...groups.values()].filter((g) => g.tracks.length >= 6).flatMap((g) => {
      g.tracks.sort((a, b) => b.listens - a.listens);
      return byLength(g).map((part) => ({ ...part, title: `${part.label} – ${g.reciter}`, listens: part.tracks.reduce((sum, t) => sum + t.listens, 0) }));
    })];
  }
  const rank = new Map(preferred.map((n, i) => [n, i]));
  const ordered = [...collectionsCache.albums].sort((a, b) => ((rank.get(a.reciter) ?? 1e9) - (rank.get(b.reciter) ?? 1e9))
    || (Number(!!b.real) - Number(!!a.real)) || b.listens - a.listens);
  const seen = new Set();
  const firsts = ordered.filter((a) => !seen.has(a.reciter) && seen.add(a.reciter));
  return [...firsts, ...ordered.filter((a) => !firsts.includes(a))].slice(0, ROW);
}

// A reciter's work of one kind; when it is big (forty tracks or more), in two:
// the majalis (a quarter of an hour or longer) and the rest, each six at least
const seconds = (d) => String(d || '').split(':').reduce((a, x) => a * 60 + (Number(x) || 0), 0);
function byLength(g) {
  const long = g.tracks.filter((t) => seconds(t.duration) >= 15 * 60);
  const short = g.tracks.filter((t) => seconds(t.duration) < 15 * 60);
  if (g.tracks.length < 40 || long.length < 6 || short.length < 6) return [{ ...g, label: g.category.title }];
  const majalis = ['hussainiya', 'naei'].includes(g.category.id) ? 'مجالس حسينية' : `${g.category.title} – مجالس`;
  return [{ ...g, tracks: long, label: majalis }, { ...g, tracks: short, label: g.category.title }];
}

// "مع باسم الكربلائي، علي الدلفي والمزيد"
function withReciters(tracks) {
  const names = [...new Set(tracks.map((t) => t.reciterName).filter((n) => n !== UNKNOWN_RECITER))];
  if (!names.length) return 'صوت الأحزان';
  return names.length <= 2 ? `مع ${names.join(' و')}` : `مع ${names.slice(0, 2).join('، ')} والمزيد`;
}

// The pictures of the gold mark (public/cards)
const CARDS = `${import.meta.env.BASE_URL}cards/`;

// A playlist's card (as the phone app's): four of its covers in one square, its most
// listened tracks' (one while it has fewer than four), as the library shows their own;
// under it the name and who is in it
function playlistCard(list) {
  const card = document.createElement('div');
  card.className = 'square-card pl-square';
  card.innerHTML = `${artHtml({ covers: list.tracks.map((t) => t.coverImage) }, { width: 240 })}
    <div class="square-title pl-name">${esc(list.title)}</div>
    <div class="square-subtitle pl-reciters">${esc(withReciters(list.tracks))}</div>`;
  return clickable(card, () => openListPage(list.title, list.tracks));
}

// A listener's own playlist as the library shows it: four of its covers in one
// square (one while it has fewer), its name and how many tracks; it opens its page
function myPlaylistCard(pl) {
  const tracks = playlistTracks(pl);
  const card = document.createElement('div');
  card.className = 'square-card';
  card.innerHTML = `${artHtml({ covers: tracks.map((t) => t.coverImage) }, { width: 240 })}
    <div class="square-title">${esc(pl.name)}</div>
    <div class="square-subtitle">${tracksCount(fullyLoaded ? tracks.length : pl.tracks.length)}</div>`;
  return clickable(card, () => openPlaylistPage(pl));
}

// A size for a line of `text` on a poster card that fits it on one line: `most`
// at the largest, in hundredths of the card's width (as the phone app's)
const fitCqw = (text, most) => Math.max(6, Math.min(most, 150 / Math.max(String(text).length, 1)));

// An album's card, as Spotify's "This is": on white, the album's name in big
// letters, its best known cover, a band of the cover's colour across the bottom
// with its reciter on it; under it the album's name and its reciter (a real
// album), or the reciter and what kind of work
function albumCard(album) {
  const first = album.tracks.find((t) => t.coverImage) || album.tracks[0];
  const top = album.real ? album.name : (album.label || album.category.title);
  const card = document.createElement('div');
  card.className = 'square-card';
  card.innerHTML = `
    <div class="this-is">
      <div class="this-is-word ellipsis" style="font-size:${fitCqw(top, 12)}cqw">${esc(top)}</div>
      <div class="this-is-band"></div>
      <img src="${esc(thumb(first.coverImage, 240))}" alt="" loading="lazy" />
      <div class="this-is-name ellipsis" style="font-size:${fitCqw(album.reciter, 8.5)}cqw">${esc(album.reciter)}</div>
    </div>
    <div class="square-title">${esc(album.real ? album.name : album.reciter)}</div>
    <div class="square-subtitle album-meta">ألبوم • ${esc(album.real ? album.reciter : (album.label || album.category.title))} • ${formatCount(album.tracks.length)}</div>`;
  const band = card.querySelector('.this-is-band');
  withShades(first, (sh) => { band.style.background = sh.pastel; });
  return clickable(card, () => openAlbum(album));
}

// An album's page: its tracks, under its name (a real album's with its reciter's)
function openAlbum(album) {
  openListPage(album.real ? `${album.name} – ${album.reciter}` : album.title, album.tracks);
}

// Tracks for a time (`words` in their titles, from `categoryIds` or none), the
// most listened first; then the rest of those categories, in a new order every day
function tracksFor(categoryIds, words, n) {
  const cats = categoryIds.map((id) => CATEGORIES.find((c) => c.id === id)).filter(Boolean);
  const values = categoryValues(cats);
  const inCats = (t) => values.has(t.category);
  const pattern = words.length ? wordsPattern(words) : null;
  const shown = visible(allTracks);
  const matched = (pattern ? shown.filter((t) => (inCats(t) || !ANY_CATEGORY.has(t.category)) && pattern.test(titleKey(t))) : [])
    .sort((a, b) => b.listens - a.listens);
  const rest = seededShuffle(shown.filter(inCats).sort((a, b) => b.listens - a.listens).slice(0, 150), todaySeed());
  return uniqueById([...matched.slice(0, n), ...rest]).slice(0, n);
}

const inDaysText = (d) => (d === 1 ? 'غداً' : d === 2 ? 'بعد يومين' : d <= 10 ? `بعد ${d} أيام` : `بعد ${d} يوماً`);

// The occasion card's touches: the app's sound mark over its name, and the
// line with a flower under the title
const OCC_WAVE = '<svg class="occ-wave" viewBox="0 0 70 22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M1 11h11M58 11h11"/><circle cx="15" cy="11" r="2.4"/><circle cx="55" cy="11" r="2.4"/><path d="M22 7v8M28 4v14M42 4v14M48 7v8"/><rect x="31.5" y="1" width="7" height="20" rx="3.5"/></svg>';
// The line's gradients are named per drawing (occ-l-1, occ-r-1, …): the home's
// card and the occasion's page can be in the page together, and an id is one
let ornamentCount = 0;
const occOrnament = () => { const n = ++ornamentCount; return OCC_ORNAMENT.replace(/occ-([lr])\b/g, `occ-$1-${n}`); };
const OCC_ORNAMENT = '<svg class="occ-ornament" viewBox="0 0 240 24" aria-hidden="true"><defs><linearGradient id="occ-l" x1="0" x2="1"><stop offset="0" stop-color="#D9B46A" stop-opacity="0"/><stop offset="1" stop-color="#D9B46A"/></linearGradient><linearGradient id="occ-r" x1="1" x2="0"><stop offset="0" stop-color="#D9B46A" stop-opacity="0"/><stop offset="1" stop-color="#D9B46A"/></linearGradient></defs><path d="M0 12H100" stroke="url(#occ-l)" stroke-width="1"/><path d="M140 12H240" stroke="url(#occ-r)" stroke-width="1"/><g fill="#D9B46A"><path d="M104 12l3-3 3 3-3 3z"/><path d="M130 12l3-3 3 3-3 3z"/></g><g fill="none" stroke="#D9B46A" stroke-width="0.9" transform="translate(120 12)">' + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path d="M0-2.6C2.4-4.6 2.4-7.6 0-10.4C-2.4-7.6-2.4-4.6 0-2.6Z" transform="rotate(${a})"/>`).join('') + '<circle r="1.6"/></g></svg>';

// Letters drawn out with a tatweel between them, as on a poster: "مـنـاسـبـة"
const DUAL_JOINING = 'بتثجحخسشصضطظعغفقكلمنهيئىـ';
const stretched = (s) => [...s].map((c, i, a) => {
  const next = a[i + 1] || '';
  const joins = DUAL_JOINING.includes(c) && /[\u0621-\u064A]/.test(next) && !(c === 'ل' && 'اأإآ'.includes(next));
  return joins ? `${c}ـ` : c;
}).join('');

// The occasion's card, as on the app's posters: the shrine at night, the app's
// name, the date, the title in gold calligraphy with its blessing, two lines
// under it, and a button that plays it
function posterWords(now) {
  const o = now.occasion;
  const when = now.inDays ? `${inDaysText(now.inDays)} • ${hijriText(now.date)}` : hijriText(now.date);
  const size = o.title.length > 26 ? 'small' : o.title.length > 18 ? 'medium' : '';
  return `
    <div class="occ-inner">
      <div class="occ-brand">${OCC_WAVE}<div class="occ-name">صوت الأحزان</div><div class="occ-tag">منصة العزاء الحسيني</div></div>
      <div class="occ-when">${esc(stretched(when))}</div>
      <div class="occ-title ${size}">${esc(o.title)}${o.honor ? `<span class="occ-honor">${esc(o.honor)}</span>` : ''}</div>
      ${occOrnament()}
      <div class="occ-line">${esc(o.line)}</div>
    </div>`;
}
const occasionSource = (o) => ({ kind: 'occasion', id: `${o.month}-${o.from}` });

function occasionCard(now, tracks) {
  const o = now.occasion;
  const card = document.createElement('div');
  card.className = 'occasion-card';
  card.style.backgroundImage = `url("${occasionBg}")`;
  card.innerHTML = posterWords(now);
  card.appendChild(playAllButton(tracks, occasionSource(o), 'big-play occ-play'));
  return clickable(card, () => openOccasionPage(o.title));
}

// The occasion called `title`: today's, or when it next comes (within the year)
function occasionNamed(title, now = Date.now()) {
  const current = currentOccasion(now);
  if (current?.occasion.title === title) return current;
  const o = OCCASIONS.find((x) => x.title === title);
  if (!o) return null;
  const today = hijriDate(now);
  if (today && inOccasion(o, today)) return { occasion: o, date: today, inDays: 0 };
  if (today) {
    for (let d = 1; d <= 360; d++) {
      const date = hijriDate(now + d * DAY_MS);
      if (date.month === o.month && date.day === o.from) return { occasion: o, date, inDays: d };
    }
  }
  return { occasion: o, date: { month: o.month, day: o.from }, inDays: 0 };
}
const occasionTracks = (o) => tracksFor(OCCASION_KINDS[o.kind], o.words, 40);

// ═══ An occasion's page (as the radio's) ══════════════════════════════════════
// Its poster across the top (the shrine at night, the same words a size
// larger), who is in it, a word about the occasion, how long it is, the
// actions, then its tracks
const OCCASION_DEEP = '#3A2B14';
window.openOccasionPage = (title) => openPage('page-view', () => renderOccasionPage(title), { library: true });

function renderOccasionPage(title) {
  const view = $('page-view');
  newPageToken(view);
  view.style.removeProperty('--tint');
  const now = occasionNamed(title);
  if (!now) {
    view.innerHTML = `<header class="page-header pv-plain"><button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button></header>
      <div class="empty-state">هذه المناسبة غير متوفرة</div>`;
    viewScroll['page-view'] = null;
    return;
  }
  const o = now.occasion;
  const tracks = occasionTracks(o);
  const names = recitersOfList(tracks);
  const about = OCCASION_ABOUT[o.title] || '';
  const source = occasionSource(o);
  const name = [o.title, o.honor].filter(Boolean).join(' ');
  view.innerHTML = `
    <div class="occ-hero" style="background-image: url('${occasionBg}')">
      <button class="pv-round-back" onclick="history.back()" aria-label="رجوع">${icon('back')}</button>
      ${posterWords(now)}
    </div>
    <div class="pv-details occ-details">
      ${names.length ? `<div class="muted pv-line">مع ${esc(withMore(names))}</div>` : ''}
      <div class="made-for">${sLogo()} مختارة لهذه المناسبة</div>
      ${about ? `<p class="pv-about"><b>حول هذه المناسبة</b> ${esc(about)}</p>` : ''}
      ${tracks.length ? `<div class="muted pv-line">${totalDuration(tracks)} • ${tracksCount(tracks.length)}</div>` : ''}
    </div>
    <div class="pv-actions-slot"></div>
    <div class="track-list pv-list"></div>`;

  // Keep it in the library (as a playlist), download it, send it with a word about it
  const text = `${name}\n${about}\n\nقصائد المناسبة على صوت الأحزان:\n${tracks.slice(0, 10).map((t) => `• ${t.title} — ${t.reciterName}`).join('\n')}`;
  // Previews of its tracks: the tall thumbnail, the shrine's golden dome in it
  const occThumb = tracks.length ? [previewsThumb(occasionBg, { title: o.title, ids: tracks.map((t) => t.id) }, '#D9B46A')] : [];
  occThumb[0]?.classList.add('occ-thumb');
  view.querySelector('.pv-actions-slot').replaceWith(actionsRow([
    ...occThumb, keepButton(o.title, tracks, lib.playlists.find((p) => p.name === o.title)), downloadButton(tracks),
    iconButton('share-nodes', 'مشاركة', () => share(`${name} | صوت الأحزان`, text, APP_URL)),
  ], tracks, source));
  renderTrackList(view.querySelector('.pv-list'), tracks, { source, likedMark: true, emptyText: 'لا توجد قصائد لهذه المناسبة بعد' });

  // Scrolled: a bar in the poster's deep gold with its name; the poster darkens as it goes up
  const hero = view.querySelector('.occ-hero');
  viewScroll['page-view'] = pageScroller({
    title: o.title, color: () => OCCASION_DEEP, at: () => hero.offsetHeight - barHeight() * 1.4,
    play: () => playAllButton(tracks, source, 'big-play'),
    own: () => view.querySelector('.pv-actions .big-play'),
    extra: (top) => {
      hero.style.setProperty('--shift', `${Math.max(0, top) * 0.45}px`);
      hero.style.setProperty('--dim', Math.min(1, Math.max(0, top) / (hero.offsetHeight * 0.9)));
    },
  });
}

// Today's occasion (or the next one, ten days ahead): its card, then its tracks
function occasionSection() {
  const now = currentOccasion();
  if (!now) return null;
  const o = now.occasion;
  const tracks = tracksFor(OCCASION_KINDS[o.kind], o.words, 40);
  if (tracks.length < 3) return null;
  const content = document.createElement('div');
  content.append(occasionCard(now, tracks), scroller(tracks.slice(0, 15), (t) => squareCard(t)));
  return section(now.inDays ? 'مناسبة قادمة' : 'مناسبة اليوم', content);
}

// ─── Friday night ───
// "ليلة الجمعة" from Thursday afternoon, "يوم الجمعة" on Friday; null on other days
function fridayTitle(d = new Date()) {
  if (d.getDay() === 4) return d.getHours() >= 15 ? 'ليلة الجمعة' : null;
  return d.getDay() === 5 ? 'يوم الجمعة' : null;
}
const FRIDAY_WORDS = ['كميل', 'الندبة', 'السمات', 'وارث', 'عاشوراء', 'الجامعة', 'العهد', 'الفرج', 'الجمعة'];

// On Thursday night and Friday: Kumayl, the Nudba, Warith and the rest, in short rows that play
function fridaySection() {
  const title = fridayTitle();
  if (!title) return null;
  const tracks = tracksFor(['dua', 'ziyarat'], FRIDAY_WORDS, 25);
  if (tracks.length < 5) return null;
  return noteSection(title, 'دعاء كميل وزيارة وارث وأعمال الليلة', columnsScroller(tracks), () => openListPage(title, tracks));
}

// ─── From their taste ───
// What the reciters they follow added since their last visit, said when the
// app opens (the phone app tells it in a notification); nothing the first time
function announceFollowedNew() {
  const newest = allTracks.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0);
  const after = store.get(own('sawt_seen_after'), null);
  store.set(own('sawt_seen_after'), Math.max(newest, after || 0));
  if (after == null || !lib.follows.size) return;
  const fresh = visible(allTracks.filter((t) => Number(t.id) > after && lib.follows.has(t.reciterName)));
  if (!fresh.length) return;
  const reciters = [...new Set(fresh.map((t) => t.reciterName))];
  const n = fresh.length;
  const count = countOf(n, { one: 'مقطع جديد', two: 'مقطعان جديدان', few: 'مقاطع جديدة', many: 'مقطعاً جديداً', other: 'مقطع جديد' });
  toast(reciters.length === 1 ? `${count} من ${reciters[0]}` : `${count} ممن تتابعهم`);
}

// The newest tracks of the reciters they follow
function followedSection() {
  if (!lib.follows.size) return null;
  const tracks = visible(allTracks.filter((t) => lib.follows.has(t.reciterName))).slice(0, 100);
  if (!tracks.length) return null;
  return section('جديد من تتابعهم', scroller(tracks.slice(0, 15), (t) => squareCard(t)), () => openListPage('جديد من تتابعهم', tracks));
}

// A radio for each reciter they love (or the best known ones, for a new listener)
function radiosSection(w, topReciters, personal) {
  const names = (personal ? topKeys(w, 6) : []);
  const seeds = (names.length ? names : topReciters.map((r) => r.name))
    .filter((n) => n !== UNKNOWN_RECITER)
    .map((name) => {
      let best = null;
      for (const t of tracksOf(name)) if (!lib.hidden.has(t.id) && (!best || t.listens > best.listens)) best = t;
      return best && { name, t: best };
    })
    .filter(Boolean).slice(0, 6);
  if (seeds.length < 2) return null;
  return section(personal ? 'محطات راديو لك' : 'محطات الراديو', scroller(seeds, ({ name, t }) => radioCard(t, name)));
}

// Which categories they play most (as their taste in reciters, by category)
function tasteCategories() {
  const w = new Map();
  const skip = (id) => lib.excluded.has(id) || lib.hidden.has(id);
  const add = (t, v) => { const c = t && categoryOf(t); if (c) w.set(c.id, (w.get(c.id) || 0) + v); };
  lib.history.forEach((h, i) => { if (!skip(h.id)) add(trackById.get(h.id), (1 + Math.log(lib.plays[h.id] || 1)) / (1 + i / 20)); });
  lib.likes.forEach((id) => { if (!skip(id)) add(trackById.get(id), 1.5); });
  return w;
}

// Reciters they may like: the most listened in the categories they play, other
// than the ones they follow or play most; a new order every day
function similarRecitersSection(w) {
  const top = topKeys(w, 5);
  if (!top.length) return null;
  let catIds = topKeys(tasteCategories(), 2);
  if (!catIds.length) {
    const counts = new Map();
    top.flatMap((n) => tracksOf(n)).forEach((t) => { const c = categoryOf(t); if (c) counts.set(c.id, (counts.get(c.id) || 0) + 1); });
    catIds = topKeys(counts, 2);
  }
  const cats = catIds.map((id) => CATEGORIES.find((c) => c.id === id)).filter(Boolean);
  const skip = new Set([...lib.follows, ...top, UNKNOWN_RECITER]);
  const score = new Map();
  allTracks.forEach((t) => {
    if (skip.has(t.reciterName) || !cats.some((c) => c.values.includes(t.category))) return;
    score.set(t.reciterName, (score.get(t.reciterName) || 0) + t.listens + 1);
  });
  const ranked = topKeys(score, 30).map((n) => reciterByName.get(n)).filter(Boolean);
  const list = seededShuffle(ranked, todaySeed()).sort((a, b) => b.hasPhoto - a.hasPhoto).slice(0, 10);
  if (list.length < 3) return null;
  return noteSection('رواديد قد تعجبك', 'بناءً على ما تستمع إليه', scroller(list, reciterCard));
}

// Tracks to return to: liked or played more than once, but not lately (not in
// their last 30 plays), the most played first
function returnSection(skip) {
  const lately = new Set(lib.history.slice(0, 30).map((h) => h.id));
  const likes = [...lib.likes].reverse();
  const likeRank = new Map(likes.map((id, i) => [id, i]));
  const plays = lib.plays || {};
  const ids = [...new Set([...likes, ...Object.keys(plays).filter((id) => plays[id] >= 2)])];
  const tracks = ids.filter((id) => !lately.has(id) && !lib.hidden.has(id) && !skip.has(id))
    .map((id) => trackById.get(id)).filter(Boolean)
    .sort((a, b) => (plays[b.id] || 0) - (plays[a.id] || 0) || (likeRank.get(a.id) ?? 1e9) - (likeRank.get(b.id) ?? 1e9))
    .slice(0, 15);
  if (tracks.length < 4) return null;
  return noteSection('عُد إليها', 'قصائد أحببتها ولم تسمعها منذ مدة', scroller(tracks, (t) => squareCard(t)));
}

// "5:30" or "1:02:03" in seconds (0 when unknown)
const durationSec = (d) => {
  const parts = String(d || '').split(':').map(Number);
  return !d || parts.some((x) => !Number.isFinite(x)) ? 0 : parts.reduce((a, x) => a * 60 + x, 0);
};

// Short tracks (half a minute to five), the most listened, in a new order every day
function shortSection() {
  const pool = visible(allTracks).filter((t) => { const s = durationSec(t.duration); return s >= 30 && s <= 300; })
    .sort((a, b) => b.listens - a.listens).slice(0, 100);
  const tracks = seededShuffle(pool.slice(0, 60), todaySeed()).slice(0, 15);
  if (tracks.length < 6) return null;
  return noteSection('قصائد قصيرة', 'أقل من خمس دقائق', scroller(tracks.map((t, i) => ({ t, i })), ({ t, i }) => shortCard(tracks, i)), () => openListPage('قصائد قصيرة', pool));
}

// A short track's card: its cover fading into the dark card, the title and
// the reciter in the middle, and its length; a thin light edge around it.
// Tapping it plays it (or pauses it); the one playing shows in gold
function shortCard(list, i) {
  const t = list[i];
  const card = document.createElement('div');
  card.className = 'short-card';
  card.dataset.trackId = t.id;
  card.innerHTML = `
    <div class="short-art"><img src="${esc(thumb(t.coverImage, 190))}" alt="" loading="lazy" /></div>
    <div class="short-title ellipsis">${esc(t.title)}</div>
    <div class="short-sub ellipsis">${esc(t.reciterName)}</div>
    <div class="short-meta">${esc(t.duration || 'قصيرة')}</div>`;
  paintShortCard(card);
  return clickable(card, () => {
    if (currentTrack?.id === t.id) togglePlay();
    else playFromList(list, i);
  });
}
function paintShortCard(card) {
  const current = currentTrack?.id === card.dataset.trackId;
  const playing = current && !audio.paused;
  card.classList.toggle('current', current);
  card.setAttribute('aria-label', `${playing ? 'إيقاف' : 'تشغيل'} ${card.querySelector('.short-title').textContent}`);
}

// A section with a small grey line over its title (Spotify's "more like...")
function noteSection(title, note, content, onMore) {
  const s = section(title, content, onMore);
  const n = document.createElement('div');
  n.className = 'section-note';
  n.textContent = note;
  s.prepend(n);
  return s;
}

// A daily mix on the home screen: its cover, then who is in it
function mixCard(m) {
  const card = document.createElement('div');
  card.className = 'square-card';
  card.innerHTML = `${mixCoverHtml(m, 190)}<div class="square-subtitle mix-names">${esc(mixReciters(m))}</div>`;
  return clickable(card, () => openMixPage(m.number));
}

// A large card: the cover, the app's mark on a white splash, and the title
// and the reciter over a dark fade
function wideCard(t) {
  const card = document.createElement('div');
  card.className = 'wide-card';
  card.innerHTML = `
    <img src="${esc(thumb(t.coverImage, 320))}" alt="" loading="lazy" />
    ${splashBadge}
    <div class="wide-card-text"><div class="ellipsis wide-title">${esc(t.title)}</div><div class="ellipsis muted">${esc(t.reciterName)}</div></div>`;
  return clickable(card, () => openTrackDetail(t));
}

// ─── The home screen's top bar (Spotify's): "all" and the categories ───
// It stays on top as the page scrolls, on the page's dark ground once the
// header (اقرأ and the account) has gone up; a category chosen turns the home screen into its own
let homeFilter = null;
function renderHomeBar() {
  const bar = $('home-bar');
  const withTracks = allTracks.length ? browsableCategories() : [];
  if (homeFilter && !withTracks.some((c) => c.id === homeFilter)) homeFilter = null;
  const chip = (id, label) => {
    const b = document.createElement('button');
    b.className = `filter-chip${homeFilter === id ? ' active' : ''}`;
    b.textContent = label;
    b.onclick = () => {
      homeFilter = homeFilter === id && id ? null : id;
      renderHome();
      // Back to the top of the new feed, the bar still in view
      const header = document.querySelector('#home-view .home-header');
      if (mainEl().scrollTop > header.offsetHeight) mainEl().scrollTo(0, header.offsetHeight);
    };
    return b;
  };
  bar.replaceChildren(chip(null, 'الكل'), ...withTracks.map((c) => chip(c.id, c.title)));
  bar.style.display = '';
  paintHomeBar();
}
function paintHomeBar() {
  const bar = $('home-bar');
  if (bar.style.display === 'none' || !homeOnScreen()) return;
  bar.classList.toggle('stuck', bar.getBoundingClientRect().top <= mainEl().getBoundingClientRect().top + 1);
}
let homeBarFrame = 0;
mainEl().addEventListener('scroll', () => {
  if (homeBarFrame) return;
  homeBarFrame = requestAnimationFrame(() => { homeBarFrame = 0; paintHomeBar(); });
}, { passive: true });

// A category's own home: its newest, its most listened, its reciters, today's picks from it, and all of it
function renderCategoryHome(container, cat) {
  const tracks = visible(allTracks.filter((t) => cat.values.includes(t.category)));
  if (!tracks.length) {
    container.innerHTML = '<div class="empty-state">لا توجد مقاطع في هذا التصنيف بعد</div>';
    return;
  }
  const source = { kind: 'category', id: cat.id };
  container.appendChild(section(`الأحدث في ${cat.title}`, scroller(tracks.slice(0, 15), wideCard), () => openCategoryDetail(cat)));
  const popular = [...tracks].sort((a, b) => b.listens - a.listens).slice(0, 25);
  container.appendChild(section('الأكثر استماعاً', columnsScroller(popular, source)));
  const counts = new Map();
  tracks.forEach((t) => { if (t.reciterName !== UNKNOWN_RECITER) counts.set(t.reciterName, (counts.get(t.reciterName) || 0) + 1); });
  const catReciters = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => reciterByName.get(n)).filter(Boolean).slice(0, 12);
  if (catReciters.length) container.appendChild(section(`رواديد ${cat.title}`, scroller(catReciters, reciterCard)));
  container.appendChild(section('توصيات اليوم', scroller(seededShuffle(tracks, todaySeed()).slice(0, 15), (t) => squareCard(t))));
  const all = document.createElement('div');
  all.className = 'pv-center section';
  all.innerHTML = `<button class="pill-btn">عرض كل ${esc(cat.title)}</button>`;
  all.firstElementChild.onclick = () => openCategoryDetail(cat);
  container.appendChild(all);
}

// Several short rows per column, scrolling sideways; `source`: what they are (for "recently played")
function columnsScroller(list, source = null) {
  const row = document.createElement('div');
  row.className = 'horizontal-scroller snap';
  for (let c = 0; c * 5 < list.length && c < 5; c++) {
    const col = document.createElement('div');
    col.className = 'mini-col';
    list.slice(c * 5, c * 5 + 5).forEach((t, i) => {
      const item = document.createElement('div');
      item.className = 'mini-row';
      item.innerHTML = `
        ${rowCover(t, 48, '')}
        <div class="mini-row-text"><div class="ellipsis">${esc(t.title)}</div><div class="ellipsis muted">${esc(t.reciterName)}${t.listens ? ` • ${listensCount(t.listens)}` : ''}</div></div>
        <button class="icon-btn row-more" aria-label="خيارات">${icon('more')}</button>`;
      clickable(item, () => playFromList(list, c * 5 + i, { source }));
      item.querySelector('.row-more').onclick = (e) => { e.stopPropagation(); openTrackOptions(t); };
      col.appendChild(item);
    });
    row.appendChild(col);
  }
  return row;
}

// ═══ Pages ═══════════════════════════════════════════════════════════════════
let playlistPage = null; // { title, list, playlist?, source? }

// `source`: what the list is, for "recently played" (the likes, a playlist, a reciter...)
function openListPage(title, list, playlist = null, library = false, source = null) {
  // A home section's "show all" (and a reciter's lists): as a track's own page
  if (!playlist && !NOT_SHARED.has(title)) { openSectionPage(title, list, source); return; }
  openPage('playlist-detail-view', () => renderListPage(title, typeof list === 'function' ? list() : list, playlist, source), { library });
}

// ─── "Show all": a track page's layout ───
// The first cover as a card with its colour glowing down behind it, the
// title, whose it is and how long, then the actions (the previews' tall
// thumbnail, keep it, download, share, ⋮ ... shuffle, play) and the tracks;
// one reciter's list ends with their popular works and the reciters their
// listeners like. Scrolled, a bar keeps the title, and the play button once
// the actions' one has gone up under it (one at a time).
const sectionQueries = new Map(); // the page's title → what was searched in it
const coverOf = (list) => list.find((t) => t.coverImage) || list[0] || null;

function openSectionPage(title, list, source = null) {
  const tracks = typeof list === 'function' ? list : () => list;
  openPage('page-view', () => renderSectionPage(title, uniqueById(tracks()), source), { library: true });
}

// Heart: the list kept in their library as a playlist of its name, or let go again
function saveListButton(title, list) {
  const kept = lib.playlists.find((p) => p.name === title);
  const b = document.createElement('button');
  b.className = `icon-btn pv-icon${kept ? ' on' : ''}`;
  b.setAttribute('aria-label', kept ? 'في مكتبتك' : 'حفظ في مكتبتك');
  b.innerHTML = icon('heart', { fill: !!kept });
  b.onclick = () => toggleSavedList(title, list);
  return b;
}
async function toggleSavedList(title, list) {
  const kept = lib.playlists.find((p) => p.name === title);
  if (kept) { if (await deletePlaylist(kept)) toast('أُزيلت من مكتبتك'); }
  else { await createPlaylist(title, list.map((t) => t.id)); toast('حُفظت القائمة في مكتبتك'); }
}

// A whole list to the queue, after what is playing
function addAllToQueue(list) {
  if (!list.length) return;
  if (!currentTrack) { playFromList(list, 0); return; }
  queue.splice(queueIndex + 1, 0, ...list);
  toast(`أُضيف ${tracksCount(list.length)} إلى قائمة الانتظار`);
  updateQueueUI();
}

function renderSectionPage(title, list, source) {
  const view = $('page-view');
  const token = newPageToken(view);
  view.style.removeProperty('--tint');
  if (!list.length) {
    view.innerHTML = `<header class="page-header pv-plain"><button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button><h1 class="ellipsis">${esc(title)}</h1></header>
      <div class="empty-state">لا توجد مقاطع هنا بعد</div>`;
    viewScroll['page-view'] = null;
    return;
  }
  const cover = coverOf(list);
  // One reciter's list shows them (their photo, their page); the others are the app's
  const names = [...new Set(list.map((t) => t.reciterName))];
  const reciter = names.length === 1 ? reciterByName.get(names[0]) : null;
  view.innerHTML = `
    <div class="td-glow sl-glow"></div>
    <div class="sl-head">
      <img src="${esc(thumb(cover?.coverImage, 340))}" alt="" class="td-cover sl-cover" />
      <h1 class="td-title sl-title">${esc(title)}</h1>
      ${reciter
        ? `<div class="td-artist-row sl-whose" role="button" tabindex="0"><img src="${esc(thumb(reciter.image || cover?.coverImage, 32))}" alt="" /><div class="ellipsis">${esc(reciter.name)}</div></div>`
        : `<div class="td-artist-row sl-whose sl-app">${sLogo()}<div>صوت الأحزان</div></div>`}
      <div class="muted td-meta">${tracksCount(list.length)} • ${totalDuration(list)}</div>
    </div>
    <div class="pv-actions-slot"></div>
    ${list.length > 12 ? `<div class="sl-search"><div class="search-input-container">
      <input type="search" class="search-input dark" placeholder="ابحث في هذه القائمة" autocomplete="off" />
      <i class="ic search-icon" data-icon="search" style="color: rgba(255,255,255,0.6);"></i></div></div>` : ''}
    <div class="track-list pv-list sl-list pa-white"></div>
    <div class="sl-more"></div>`;
  if (reciter) clickable(view.querySelector('.sl-whose'), () => openArtistDetail(reciter.name));

  // Right to left: the previews, (+), download, share ... the gold shuffle and play (⋮ is over the top)
  view.querySelector('.pv-actions-slot').replaceWith(pageActions(previewsThumb(cover?.coverImage, { title, ids: list.map((t) => t.id) }), [
    addLibButton(`keep:${title}`, lib.playlists.some((p) => p.name === title), () => toggleSavedList(title, list)), downloadButton(list),
    iconButton('share-nodes', 'مشاركة', () => share(`${title} | صوت الأحزان`, playlistText(title, list), APP_URL)),
  ], list, source));

  // The tracks; a long list can be searched
  const box = view.querySelector('.sl-list');
  const paint = () => {
    const q = normalize((sectionQueries.get(title) || '').trim());
    const shown = q ? list.filter((t) => searchKey(t).includes(q)) : list;
    renderTrackList(box, shown, { source, emptyText: 'لا توجد نتائج' });
  };
  const input = view.querySelector('.sl-search input');
  if (input) {
    input.value = sectionQueries.get(title) || '';
    input.addEventListener('input', () => { sectionQueries.set(title, input.value); paint(); });
  }
  paint();

  // Under one reciter's list: their most listened not in it, and the reciters of the same kind of work
  if (reciter) {
    const ids = new Set(list.map((t) => t.id));
    const trending = visible(tracksOf(reciter.name)).filter((t) => !ids.has(t.id)).sort((a, b) => b.listens - a.listens).slice(0, 10);
    const top = list.reduce((best, t) => (!best || t.listens > best.listens ? t : best), null);
    const fans = top ? [...new Set(similarTo(top, 300, { others: true }).map((t) => t.reciterName))]
      .filter((n) => n !== UNKNOWN_RECITER && n !== reciter.name).map((n) => reciterByName.get(n)).filter(Boolean)
      .sort((a, b) => b.hasPhoto - a.hasPhoto).slice(0, 10) : [];
    const more = view.querySelector('.sl-more');
    const add = (heading, row) => {
      const box = document.createElement('section');
      box.className = 'pv-section rc-fans';
      box.innerHTML = `<h2 class="sub-title">${esc(heading)}</h2>`;
      box.appendChild(row);
      more.appendChild(box);
    };
    if (trending.length) add(`الأعمال الرائجة لـ ${reciter.name}`, scroller(trending, (t) => squareCard(t, () => openTrackDetail(t))));
    if (fans.length) add('المعجبون يحبون أيضاً', scroller(fans, reciterCard));
  }

  // The card's colour, bright, glowing down from the top and moving up with the page
  const glow = view.querySelector('.sl-glow');
  const head = view.querySelector('.sl-head');
  let color = '#4a4a4a';
  const handler = pageScroller({
    title, color: () => color, at: () => head.offsetHeight - barHeight() * 1.2,
    play: () => playAllButton(list, source, 'big-play'),
    own: () => view.querySelector('.pa-play'),
    shrink: () => view.querySelector('.sl-cover'),
    chrome: { end: () => head.offsetHeight - barHeight(), more: () => openListOptions(title, list) },
  });
  if (cover) withShades(cover, (sh) => {
    if (view._token !== token) return;
    glow.style.setProperty('--glow', sh.vivid);
    color = mixHex(sh.vivid, '#000000', 0.25);
    handler.recolor();
  });
  viewScroll['page-view'] = handler;
}

// ⋮ on a "show all" page: keep it, queue it whole, its radio, download, share
function openListOptions(title, list) {
  const kept = lib.playlists.some((p) => p.name === title);
  const sheet = $('action-sheet');
  sheet.innerHTML = `
    <div class="sheet-handle"></div>
    <div class="sheet-head">
      <img src="${esc(thumb(coverOf(list)?.coverImage, 55))}" alt="" />
      <div style="flex: 1; overflow: hidden;">
        <div class="ellipsis" style="font-size: 18px; font-weight: bold; margin-bottom: 4px;">${esc(title)}</div>
        <div class="muted" style="font-size: 14px;">قائمة • ${tracksCount(list.length)}</div>
      </div>
    </div>`;
  const item = (iconName, text, fn, cls = '') => sheetItem(sheet, iconName, text, () => closeOverlayThen(fn), cls);
  item(icon('heart', { fill: kept }), kept ? 'إزالة من مكتبتك' : 'حفظ في مكتبتك', () => toggleSavedList(title, list), kept ? 'gold' : '');
  item('queue', 'إضافة إلى قائمة الانتظار', () => addAllToQueue(list));
  if (list[0]) item('radio', 'الانتقال إلى الراديو', () => openRadioPage(list[0]));
  item('download', 'تنزيل القائمة', () => downloadAll(list));
  item('share-nodes', 'مشاركة', () => share(`${title} | صوت الأحزان`, playlistText(title, list), APP_URL));
  openSheet('action-modal');
}
const likedTracks = () => [...lib.likes].map((id) => trackById.get(id)).filter(Boolean).reverse();
// Once the whole library is in, likes of deleted tracks no longer count
const likesCount = () => (fullyLoaded ? likedTracks().length : lib.likes.size);
const playlistTracks = (pl) => pl.tracks.map((id) => trackById.get(id)).filter(Boolean);

// The list page's glow: the colour of `t`'s cover (a track, or a reciter's photo as one), bright
let glowFor = null;
function paintGlow(t) {
  const glow = document.querySelector('.top-gradient');
  glowFor = t;
  glow.style.visibility = t ? '' : 'hidden';
  if (t) withShades(t, (sh) => { if (glowFor === t) glow.style.setProperty('--glow', sh.vivid); });
}

// The list pages' bar (as the phone app's): the title once it has gone up under
// it, in the glow's colour made deeper, with the play button
function listBar(title, glowOf) {
  let color = '#121212';
  const handler = pageScroller({
    title, color: () => color, at: () => bottomInPage($('playlist-title')) - barHeight(),
    play: () => mirrorPlay($('playlist-play-all')), own: () => $('playlist-play-all'),
  });
  if (glowOf) withShades(glowOf, (sh) => { color = mixHex(sh.vivid, '#000000', 0.25); handler.recolor(); });
  viewScroll['playlist-detail-view'] = handler;
}

function renderListPage(title, list, playlist, source = null) {
  playlistPage = { title, list, playlist, source };
  paintGlow(list.find((x) => x.coverImage) || null);
  listBar(title, list.find((x) => x.coverImage) || null);
  $('playlist-tracks').className = 'track-list';
  $('playlist-search').parentElement.style.display = 'block';
  $('playlist-title').textContent = title;
  $('playlist-subtitle').textContent = tracksCount(list.length);
  $('playlist-search').value = '';
  renderTrackList($('playlist-tracks'), list, { playlist, source });
  $('playlist-play-all').onclick = () => playFromList(list, 0, { shuffleStart: isShuffle, source });
  // Share the list (not the hidden or the excluded: those are the listener's own settings)
  const shareBtn = $('playlist-share-btn');
  shareBtn.style.display = list.length && !NOT_SHARED.has(title) ? '' : 'none';
  shareBtn.onclick = () => share(`${title} | صوت الأحزان`, playlistText(title, list), APP_URL);
  const del = $('playlist-delete-btn');
  del.style.display = playlist ? 'flex' : 'none';
  del.onclick = () => {
    if (!playlist) return;
    openConfirm({
      title: `حذف قائمة "${playlist.name}"؟`, text: 'لا يمكن التراجع عن هذا.', okText: 'حذف',
      onConfirm: async () => {
        if (!(await deletePlaylist(playlist))) return;
        toast('حُذفت القائمة');
        history.back();
      },
    });
  };
}

$('playlist-search').addEventListener('input', (e) => {
  if (!playlistPage) return;
  const q = normalize(e.target.value.trim());
  const list = q ? playlistPage.list.filter((t) => searchKey(t).includes(q)) : playlistPage.list;
  renderTrackList($('playlist-tracks'), list, { playlist: playlistPage.playlist, source: playlistPage.source, emptyText: 'لا توجد نتائج' });
});

function openAllReciters() {
  openPage('playlist-detail-view', () => {
    playlistPage = null;
    const withTracks = reciters.filter((r) => r.count > 0);
    // The glow from the first reciter's photo
    const first = withTracks.find((r) => r.image);
    paintGlow(first ? { coverImage: first.image, reciterName: first.name } : null);
    listBar('كل الرواديد', first ? { coverImage: first.image, reciterName: first.name } : null);
    $('playlist-title').textContent = 'كل الرواديد';
    $('playlist-subtitle').textContent = countOf(withTracks.length, RECITERS);
    $('playlist-delete-btn').style.display = 'none';
    $('playlist-search').parentElement.style.display = 'none';
    const grid = $('playlist-tracks');
    grid.className = 'reciter-grid';
    grid.innerHTML = '';
    withTracks.forEach((r) => grid.appendChild(reciterCard(r)));
    $('playlist-play-all').onclick = () => playFromList(popularTracks, 0);
    $('playlist-share-btn').style.display = '';
    $('playlist-share-btn').onclick = () => share('رواديد صوت الأحزان', `رواديد صوت الأحزان:\n${withTracks.slice(0, 15).map((r) => `• ${r.name}`).join('\n')}`, APP_URL);
  });
}

// (redrawn when the library changes: its ♡ and download show what was kept)
// Each time the page is opened it shows all of the category; a reciter chosen
// on it stays chosen while it is redrawn (a like, the library refreshed)
window.openCategoryDetail = (cat) => {
  const ui = { reciter: null };
  openPage('category-view', () => renderCategory(cat, ui), { library: true });
};

// A category's reciters, the fullest first, without "مجهول"
function categoryReciters(list) {
  const counts = new Map();
  list.forEach((t) => {
    const name = (t.reciterName || '').trim();
    if (name && name !== UNKNOWN_RECITER) counts.set(name, (counts.get(name) || 0) + 1);
  });
  return [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'));
}

// "الرواديد" on a category's page: big square cards, sideways. A card chosen
// (a gold frame) shows only their tracks; tapped again, or «إلغاء الفلتر», all
function paintCategoryReciters(box, reciters, list, ui, onChange) {
  box.replaceChildren();
  box.hidden = !reciters.length;
  if (!reciters.length) return;
  const cover = new Map();
  list.forEach((t) => { const n = (t.reciterName || '').trim(); if (t.coverImage && !cover.has(n)) cover.set(n, t.coverImage); });
  const head = document.createElement('div');
  head.className = 'cat-rc-head';
  head.innerHTML = `<h2 class="section-title">الرواديد</h2><button class="cat-rc-clear">إلغاء الفلتر ${icon('close')}</button>`;
  const clear = head.querySelector('.cat-rc-clear');
  const row = document.createElement('div');
  row.className = 'horizontal-scroller cat-rc-row';
  const cards = reciters.map((r) => {
    const card = document.createElement('button');
    card.className = 'cat-rc-card';
    card.innerHTML = `<img src="${esc(thumb(reciterByName.get(r.name)?.image || cover.get(r.name), 160))}" alt="" loading="lazy" />
      <span class="cat-rc-text"><span class="cat-rc-name">${esc(r.name)}</span><span class="cat-rc-count">${tracksCount(r.count)}</span></span>`;
    card.onclick = () => choose(ui.reciter === r.name ? null : r.name);
    return card;
  });
  const paint = () => {
    cards.forEach((c, i) => {
      const on = reciters[i].name === ui.reciter;
      c.classList.toggle('chosen', on);
      c.setAttribute('aria-pressed', String(on));
    });
    clear.hidden = !ui.reciter;
  };
  const choose = (name) => { ui.reciter = name; paint(); onChange(); };
  clear.onclick = () => choose(null);
  row.append(...cards);
  box.append(head, row);
  paint();
}

function renderCategory(cat, ui = { reciter: null }) {
  const list = allTracks.filter((t) => cat.values.includes(t.category));
  $('category-detail-name').textContent = cat.title;
  $('category-detail-stats').textContent = tracksCount(list.length);
  $('category-detail-image').src = thumb(list[0]?.coverImage, 400);
  // Its picture as it is, the actions on the page's own dark: no colour from its cover
  // (that was the newest track's, and changed with each upload), as in the phone app
  const view = $('category-view');
  // The bar once the picture, and the name on it, have gone up under it
  viewScroll['category-view'] = pageScroller({
    title: cat.title, color: () => '#121212', at: () => view.querySelector('.hero-image').offsetHeight - barHeight() * 1.3,
    play: () => mirrorPlay($('category-play-all')), own: () => $('category-play-all'),
  });
  const source = { kind: 'category', id: cat.id };
  // Its reciters over its tracks; one chosen, its tracks are those listed and played
  const reciters = categoryReciters(list);
  if (!reciters.some((r) => r.name === ui.reciter)) ui.reciter = null; // gone from it since
  const shown = () => (ui.reciter ? list.filter((t) => (t.reciterName || '').trim() === ui.reciter) : list);
  const drawTracks = () => renderTrackList($('category-tracks'), shown(), { source, emptyText: 'لا توجد مقاطع في هذا التصنيف بعد' });
  paintCategoryReciters($('category-reciters'), reciters, list, ui, drawTracks);
  drawTracks();
  $('category-play-all').onclick = () => playFromList(shown(), 0, { shuffleStart: isShuffle, source });
  // ♡ keep, download, share, ⋮, as on a track's page and in the Android app; they act on
  // the newest hundred (a category holds thousands), in the track page's size
  const newest = list.slice(0, 100);
  const plain = (b) => { b.classList.remove('pv-icon'); return b; };
  $('category-actions-start').replaceChildren(...(list.length ? [
    saveListButton(cat.title, newest), downloadButton(newest),
    iconButton('share-nodes', 'مشاركة', () => share(`${cat.title} | صوت الأحزان`, playlistText(cat.title, list), APP_URL)),
    iconButton('more', 'خيارات', () => openListOptions(cat.title, newest)),
  ].map(plain) : []));
}

// ─── Shared by the reciter, radio and mix pages ───
// The cover's shades now (worked out before, or a stand-in), then `apply` again
// once they are read from the cover
function withShades(t, apply) {
  const known = t.coverImage && coverShades.get(t.coverImage);
  apply(known || fallbackShades(t));
  if (!known) coverShadesFor(t).then(apply);
}

// The page's play button: plays the list (from what it was played from), or
// pauses / resumes it when it is what is playing
function playAllButton(list, source, cls = 'big-play') {
  const b = document.createElement('button');
  b.className = cls;
  b.setAttribute('aria-label', 'تشغيل');
  b.dataset.plays = '';
  b._source = source;
  b.innerHTML = icon('play', { fill: true });
  b.onclick = (e) => {
    e.stopPropagation();
    if (sameSource(queueSource, source) && currentTrack && queue.some((t) => t.id === currentTrack.id)) togglePlay();
    else playFromList(list, 0, { shuffleStart: isShuffle, source });
  };
  paintPlayButton(b);
  return b;
}
function paintPlayButton(b) {
  const on = !audio.paused && sameSource(queueSource, b._source);
  setIcon(b.querySelector('.ic'), on ? 'pause' : 'play', { fill: true });
  b.setAttribute('aria-label', on ? 'إيقاف مؤقت' : 'تشغيل');
}

// The follow button: an outlined "متابعة"; once they follow, a smaller pill
// with a gold outline and Lucide's user-check
function followButton(reciter, { small = false } = {}) {
  const b = document.createElement('button');
  b.className = `follow-btn${small ? ' small' : ''}`;
  b.dataset.follow = reciter.name;
  b.onclick = (e) => { e.stopPropagation(); toggleFollow(reciter); };
  paintFollowButton(b);
  return b;
}

// The top of a radio page: three faces in circles, the biggest in the middle over
// the others in a ring of the colour behind it, the two others behind it on
// either side, whole (as the phone app's RadioCollageHeader)
const collageHtml = (urls) => `<div class="rd-collage">${[urls[1], urls[2], urls[0]].map((u, i) => (u !== undefined
  ? `<span class="rd-face ${['left', 'right', 'big'][i]}"><img src="${esc(thumb(u, i === 2 ? 360 : 240))}" alt="" /></span>` : '')).join('')}</div>`;

// Three faces in circles: the biggest in the middle, the others behind it on either side
const facesHtml = (urls) => `<div class="faces">${[urls[1], urls[2], urls[0]].map((u, i) => (u !== undefined
  ? `<img class="face ${['left', 'right', 'big'][i]}" src="${esc(thumb(u, i === 2 ? 240 : 160))}" alt="" loading="lazy" />` : '')).join('')}</div>`;
const facesOf = (names, list) => names.slice(0, 3).map((n) => reciterByName.get(n)?.image || list.find((t) => t.reciterName === n)?.coverImage || '');

// A radio to discover, as Spotify's card: its light colour and faces (the
// side ones whole at the card's very edges), "<track> الراديو", who is in it.
// `label`: a reciter's radio, their name large at the bottom instead
function radioCard(t, label = null) {
  const radio = radioOf(t, 20);
  const names = recitersOfList(radio);
  const card = document.createElement('div');
  card.className = 'radio-card';
  const size = label && (label.length > 16 ? ' s' : label.length > 12 ? ' m' : '');
  card.innerHTML = `
    <div class="radio-art">${facesHtml(facesOf(names, radio))}${sLogo('radio-logo')}
      ${label ? `<span class="radio-tag">راديو</span><span class="radio-label ellipsis${size}">${esc(label)}</span>` : '<span class="radio-word">الراديو</span>'}
    </div>
    ${label ? '' : `<div class="radio-card-title">${esc(t.title)} الراديو</div>`}
    <div class="square-subtitle">${esc(label ? withMore(names.filter((n) => n !== label), 3) : `مع ${withMore(names, 2)}`)}</div>`;
  withShades(t, (sh) => {
    const art = card.querySelector('.radio-art');
    art.style.background = sh.pastel;
    art.style.setProperty('--ring', sh.pastel);
  });
  return clickable(card, () => openRadioPage(t));
}

// The actions under a radio's or a mix's header: keep it in the library (as a
// playlist) or let it go, download it all, and more
function keepButton(title, list, kept) {
  const b = document.createElement('button');
  b.className = `icon-btn pv-icon${kept ? ' on' : ''}`;
  b.setAttribute('aria-label', kept ? 'في مكتبتك' : 'حفظ في مكتبتك');
  b.innerHTML = icon(kept ? 'check' : 'circle-plus');
  b.onclick = async () => {
    if (kept) { if (await deletePlaylist(kept)) toast('أُزيل من مكتبتك'); }
    else { await createPlaylist(title, list.map((t) => t.id)); toast('حُفظ في مكتبتك'); }
  };
  return b;
}
// The same, as the animated (+)
function keepAddButton(title, list, kept) {
  return addLibButton(`keep:${title}`, !!kept, async () => {
    if (kept) { if (await deletePlaylist(kept)) toast('أُزيل من مكتبتك'); }
    else { await createPlaylist(title, list.map((t) => t.id)); toast('حُفظ في مكتبتك'); }
  });
}
function downloadButton(list) {
  const all = list.length > 0 && list.every((t) => lib.downloads.has(t.id));
  const b = document.createElement('button');
  b.className = `icon-btn pv-icon${all ? ' on' : ''}`;
  b.setAttribute('aria-label', all ? 'منزّل' : 'تنزيل');
  b.innerHTML = icon(all ? 'check' : 'download');
  b.onclick = () => { if (!all) { setIcon(b.querySelector('.ic'), 'spinner'); downloadAll(list); } else toast('كل المقاطع منزّلة'); };
  return b;
}
function actionsRow(start, list, source, end = []) {
  const row = document.createElement('div');
  row.className = 'pv-actions';
  const shuffle = document.createElement('button');
  shuffle.className = `icon-btn pv-icon shuffle-toggle${isShuffle ? ' on' : ''}`;
  shuffle.setAttribute('aria-label', 'تشغيل عشوائي');
  shuffle.innerHTML = icon('shuffle');
  shuffle.onclick = () => toggleShuffle();
  const spacer = document.createElement('span');
  spacer.className = 'pv-spacer';
  row.append(...start, spacer, ...end, shuffle, playAllButton(list, source));
  return row;
}

// A page's row under its title (as the phone app's), right to left: the
// previews' thumbnail, then `tools` (white), and at the far left the gold
// shuffle (a gold dot under it while it is on) and, 14px on, the gold play
// button (58px). No ⋮ and nothing to share here on a reciter's: ⋮ is over the top
function pageActions(thumbEl, tools, list, source) {
  const row = document.createElement('div');
  row.className = 'pa-row';
  const shuffle = document.createElement('button');
  shuffle.className = `pa-shuffle shuffle-toggle${isShuffle ? ' on' : ''}`;
  shuffle.setAttribute('aria-label', 'تشغيل عشوائي');
  shuffle.setAttribute('aria-pressed', String(isShuffle));
  shuffle.innerHTML = icon('shuffle');
  shuffle.onclick = () => toggleShuffle();
  const box = document.createElement('div');
  box.className = 'pa-tools';
  box.append(...tools);
  row.append(...(thumbEl ? [thumbEl] : []), box, shuffle, playAllButton(list, source, 'big-play pa-play'));
  return row;
}

// Spotify's (+): a white outlined circle with a plus. Tapped, it draws in to
// 0.82 (a light tick on a phone that has one); on, the plus turns a quarter and
// fades, the circle fills gold with a bounce up to 1.18 and back, a dark ✓ is
// drawn in it and a gold halo spreads out and fades; off, it eases back to the
// outline. A page drawn again right after (it lists what changed) goes on with
// the same animation, where it had got to. `key`: what it keeps (one per page)
const ADD_LIB_ART = `<span class="al-halo"></span><svg class="al-art" viewBox="0 0 24 24" aria-hidden="true">
  <circle class="al-ring" cx="12" cy="12" r="10.1" /><circle class="al-fill" cx="12" cy="12" r="11" />
  <path class="al-plus" d="M7.6 12h8.8M12 7.6v8.8" /><path class="al-tick" d="M7.3 12.4l3.2 3.1 6.2-6.4" /></svg>`;
let addLibNow = null; // { key, on, at }: the last tap, for the button drawn again after it
function playAddLib(b, on, since = 0) {
  b.classList.remove('pop', 'unpop');
  b.style.setProperty('--al-t', `-${since}ms`);
  void b.offsetWidth; // restart the animation
  b.classList.add(on ? 'pop' : 'unpop');
}
function paintAddLib(b, on, labels) {
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? labels[1] : labels[0]);
}
function addLibButton(key, on, onToggle, labels = ['حفظ في مكتبتك', 'في مكتبتك']) {
  const b = document.createElement('button');
  b.className = 'add-lib';
  b.innerHTML = ADD_LIB_ART;
  paintAddLib(b, on, labels);
  const since = addLibNow?.key === key && addLibNow.on === on ? Date.now() - addLibNow.at : Infinity;
  if (since < 700) playAddLib(b, on, since);
  b.onclick = (e) => {
    e.stopPropagation();
    navigator.vibrate?.(8);
    on = !on;
    addLibNow = { key, on, at: Date.now() };
    paintAddLib(b, on, labels);
    playAddLib(b, on);
    onToggle();
  };
  return b;
}

// Follow on a reciter's page: a white one-line capsule, "متابعة" then "تتم المتابعة"
function followCapsule(reciter) {
  const b = followButton(reciter);
  b.classList.add('capsule');
  delete b.dataset.state;
  paintFollowButton(b);
  return b;
}
const iconButton = (name, label, onClick, cls = 'icon-btn pv-icon') => {
  const b = document.createElement('button');
  b.className = cls;
  b.setAttribute('aria-label', label);
  b.innerHTML = icon(name);
  b.onclick = onClick;
  return b;
};

// ═══ Reciter page (Spotify's artist page) ════════════════════════════════════
// The photo with the name over it, moving up slower than the page and
// darkening as it goes; listens, follow, shuffle and play; the
// popular tracks, the releases, "this is" and their radio, about, fans also like
const expandedReciters = new Set();
window.openArtistDetail = (name) => {
  const render = () => renderReciterPage(name);
  render.reciter = name; // whose page it is (left when the page is deleted: deletePageForGood)
  openPage('page-view', render, { library: true });
};

// Each drawing of the page view: a colour worked out for an earlier one is dropped
const newPageToken = (view) => (view._token = (view._token || 0) + 1);

// The circle turning while the library comes, in the gold gradient: its own
// gradient each time (one elsewhere may be in a hidden part, and then not drawn)
let goldSpinners = 0;
function goldSpinner() {
  const id = `lib-gold-${++goldSpinners}`;
  return `<svg class="lib-spin" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">`
    + '<stop offset="0" stop-color="#F6E073"/><stop offset="0.3" stop-color="#C28F1A"/><stop offset="0.55" stop-color="#F9E37A"/><stop offset="0.78" stop-color="#B78C1A"/><stop offset="1" stop-color="#F0D96C"/>'
    + `</linearGradient></defs><path d="M21 12a9 9 0 1 1-6.219-8.56" fill="none" stroke="url(#${id})" stroke-width="2.5" stroke-linecap="round"/></svg>`;
}
// A page that needs the library, opened before it has come: its title, and that it is coming
const libraryLoading = (title) => `
  <div class="sp-head"><button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button><h1 class="lib-loading-title">${esc(title)}</h1></div>
  <div class="empty-state lib-loading">${goldSpinner()}<span>جارٍ تحميل المكتبة…</span></div>`;

function renderReciterPage(name) {
  const view = $('page-view');
  const token = newPageToken(view);
  const r = reciterByName.get(name) || { name, dbId: null, image: '', count: 0, hasPhoto: false };
  const newest = tracksOf(name);
  const list = [...newest].sort((a, b) => b.listens - a.listens);
  const source = { kind: 'reciter', id: name };
  const photo = r.image || list[0]?.coverImage || '';
  const listens = `${compactCount(list.reduce((sum, t) => sum + t.listens, 0))} استماع`;
  const releases = newest.slice(0, 4);
  // Their albums with two tracks at least, the fullest first
  const albums = realAlbums(name).filter((a) => a.tracks.length >= 2);
  const radioSeed = list[0];
  // Fans also like: the reciters of the same kind of work, those with a photo first
  const fans = radioSeed ? [...new Set(similarTo(radioSeed, 300, { others: true }).map((t) => t.reciterName))]
    .filter((n) => n !== UNKNOWN_RECITER && n !== name).map((n) => reciterByName.get(n)).filter(Boolean)
    .sort((a, b) => b.hasPhoto - a.hasPhoto).slice(0, 10) : [];

  // Opened from a shared track's page before the library has come: drawn again with it
  if (libraryComing()) { viewScroll['page-view'] = null; view.innerHTML = libraryLoading(name); return; }
  view.innerHTML = `
    <div class="rc-hero">
      <div class="rc-photo"><img src="${esc(thumb(photo, 640))}" alt="" /></div>
      <div class="rc-shade"></div>
      <div class="rc-darken"></div>
      <h1 class="rc-name">${esc(name)}</h1>
    </div>
    <div class="rc-top">
      <div class="rc-listens">${esc(listens)}</div>
    </div>
    ${list.length ? `<section class="pv-section"><div class="pa-head"><h2>القصائد الرائجة</h2><button class="pa-all">عرض الكل</button></div><div class="track-list rc-popular pa-white"></div>
      ${list.length > 5 ? '<div class="pv-center"><button class="pill-btn rc-toggle"></button></div>' : ''}</section>` : '<div class="empty-state">لا توجد قصائد لهذا الرادود بعد</div>'}
    ${releases.length ? `<section class="pv-section rc-releases">
      <div class="section-head"><h2 class="section-title">الإصدارات الرائجة</h2><button class="link-btn rc-releases-all">عرض الكل</button></div>
      <div class="rc-release-list"></div>
      <div class="pv-center"><button class="pill-btn rc-recordings">الانتقال إلى التسجيلات</button></div>
    </section>` : ''}
    ${albums.length ? '<section class="pv-section rc-albums"><h2 class="sub-title">الألبومات</h2></section>' : ''}
    ${radioSeed ? `<section class="pv-section"><h2 class="sub-title">تضم ${esc(name)}</h2><div class="pv-pair rc-featuring"></div></section>` : ''}
    <section class="pv-section">
      <h2 class="sub-title">معلومات تعريفية</h2>
      <div class="rc-about">
        <img src="${esc(thumb(photo, 640))}" alt="" class="rc-about-photo" loading="lazy" />
        <div class="rc-about-body">
          <div class="rc-about-head">
            <div style="min-width: 0; flex: 1;">
              <div class="rc-about-name"><span class="ellipsis">${esc(name)}</span>${r.dbId ? `<span class="verified" aria-label="رادود موثّق">${icon('tick')}</span>` : ''}</div>
              <div class="muted rc-about-listens">${esc(listens)}</div>
            </div>
            <span class="rc-about-follow"></span>
          </div>
          <p class="rc-bio"></p>
        </div>
      </div>
    </section>
    ${fans.length ? '<section class="pv-section rc-fans"><h2 class="sub-title">المعجبون يحبون أيضاً</h2></section>' : ''}`;

  // Listens, then right to left: the previews, the follow capsule ... the gold shuffle and play
  // (sharing is in ⋮ over the photo)
  const actions = pageActions(list.length ? previewsThumb(photo, { title: name, reciter: name }) : null, [followCapsule(r)], list, source);
  // No tracks of theirs: nothing to shuffle or play, so neither button (the follow stays)
  if (!list.length) actions.querySelectorAll('.shuffle-toggle, .big-play').forEach((b) => b.remove());
  view.querySelector('.rc-top').appendChild(actions);
  view.querySelector('.pa-all')?.addEventListener('click', () => openSectionPage(`القصائد الرائجة لـ ${name}`, list, source));

  // Popular: how often each was heard, a check on the liked ones
  const paintPopular = () => {
    const open = expandedReciters.has(name);
    renderTrackList(view.querySelector('.rc-popular'), list.slice(0, open ? 10 : 5), {
      source, playList: list, likedMark: true, subtitle: (t) => formatCount(t.listens),
    });
    const toggle = view.querySelector('.rc-toggle');
    if (toggle) toggle.textContent = open ? 'عرض أقل' : 'عرض المزيد';
  };
  if (list.length) paintPopular();
  const toggle = view.querySelector('.rc-toggle');
  if (toggle) toggle.onclick = () => { if (!expandedReciters.delete(name)) expandedReciters.add(name); paintPopular(); };

  // Releases: the newest first ("latest release"), each with its year
  if (releases.length) {
    const box = view.querySelector('.rc-release-list');
    const paintReleases = () => box.replaceChildren(...releases.map((t, i) => {
      const year = /^\d{4}/.test(t.addedAt || '') ? t.addedAt.slice(0, 4) : '';
      const row = document.createElement('div');
      row.className = 'release-row';
      row.innerHTML = `
        <img src="${esc(thumb(t.coverImage, 84))}" alt="" loading="lazy" />
        <div style="min-width: 0; flex: 1;">
          ${i === 0 ? '<div class="muted release-latest">أحدث الإصدارات</div>' : ''}
          <div class="release-title">${esc(t.title)}</div>
          <div class="muted release-meta ellipsis">${esc([categoryOf(t)?.title || 'قصيدة', year].filter(Boolean).join(' • '))}</div>
        </div>`;
      return clickable(row, () => openTrackDetail(t));
    }));
    paintReleases();
    loadDates(releases).then(() => { if (box.isConnected) paintReleases(); });
    const all = () => openListPage(`إصدارات ${name}`, newest, null, false, source);
    view.querySelector('.rc-releases-all').onclick = all;
    view.querySelector('.rc-recordings').onclick = () => openListPage(`تسجيلات ${name}`, newest, null, false, source);
  }

  if (albums.length) view.querySelector('.rc-albums').appendChild(scroller(albums, albumCard));

  // Featuring them: "this is" (their best in one list) and their radio
  let pastel = fallbackShades({ reciterName: name }).pastel;
  if (radioSeed) {
    const thisIs = document.createElement('div');
    thisIs.className = 'radio-card';
    thisIs.innerHTML = `
      <div class="this-is">
        <div class="this-is-word">هذا هو</div>
        <div class="this-is-band"></div>
        <img src="${esc(thumb(photo, 240))}" alt="" loading="lazy" />
        <div class="this-is-name ellipsis">${esc(name)}</div>
      </div>
      <div class="square-subtitle">هذا هو ${esc(name)}. أبرز قصائده في قائمة واحدة</div>`;
    clickable(thisIs, () => openListPage(`هذا هو ${name}`, list.slice(0, 50), null, false, source));
    view.querySelector('.rc-featuring').append(thisIs, radioCard(radioSeed, name));
  }

  // About: the photo, the name, the listens, follow, and how many (the reciters table has no bio)
  view.querySelector('.rc-about-follow').appendChild(followCapsule(r));
  view.querySelector('.rc-bio').textContent = `قصائد ${name} على صوت الأحزان: ${formatCount(list.length)} قصيدة.`;

  if (fans.length) view.querySelector('.rc-fans').appendChild(scroller(fans, reciterCard));

  // The page's colour, from the photo: under the photo and in the bar on top
  const hero = view.querySelector('.rc-hero');
  let tint = '#121212';
  const handler = pageScroller({
    title: name,
    color: () => tint,
    at: () => hero.offsetHeight - barHeight(),
    play: list.length ? () => playAllButton(list, source, 'big-play') : null,
    own: () => view.querySelector('.pa-play'),
    chrome: { end: () => hero.offsetHeight - barHeight(), more: () => openReciterOptions(name) },
    extra: (top) => {
      const h = hero.offsetHeight || 1;
      view.querySelector('.rc-photo').style.transform = `translateY(${Math.min(top, h) * 0.5}px)`;
      view.querySelector('.rc-darken').style.opacity = String(Math.min(Math.max(top / h, 0), 1));
    },
  });
  withShades({ coverImage: photo, reciterName: name }, (sh) => {
    if (view._token !== token) return;
    tint = mixHex('#121212', sh.vivid, 0.84);
    pastel = sh.pastel;
    view.style.setProperty('--tint', tint);
    view.querySelector('.this-is-band')?.style.setProperty('background', pastel);
    handler.recolor();
  });
  viewScroll['page-view'] = handler;
}


// The years of a few tracks' releases, in one request
function loadDates(list) {
  const ids = list.filter((t) => t.addedAt === undefined).map((t) => Number(t.id));
  if (!ids.length) return Promise.resolve();
  return supabase.from('audio_library').select('id,created_at').in('id', ids)
    .then(({ data, error }) => {
      if (error) throw error;
      (data || []).forEach((row) => { const t = trackById.get(String(row.id)); if (t) t.addedAt = row.created_at || ''; });
    })
    .catch(() => {});
}

function openReciterOptions(name) {
  const r = reciterByName.get(name) || { name, dbId: null, image: '' };
  const tracks = [...tracksOf(name)].sort((a, b) => b.listens - a.listens);
  const following = lib.follows.has(name);
  const sheet = $('action-sheet');
  sheet.innerHTML = `
    <div class="sheet-handle"></div>
    <div class="sheet-head">
      <img src="${esc(thumb(reciterPhoto(name), 55))}" alt="" style="border-radius: 50%;" />
      <div style="flex: 1; overflow: hidden;">
        <div class="ellipsis" style="font-size: 18px; font-weight: bold; margin-bottom: 4px;">${esc(name)}</div>
        <div class="muted" style="font-size: 14px;">رادود • ${tracksCount(tracks.length)}</div>
      </div>
    </div>`;
  const item = (iconName, text, fn, cls = '') => {
    const b = document.createElement('button');
    b.className = `sheet-item ${cls}`;
    b.innerHTML = `${icon(iconName)}<span>${esc(text)}</span>`;
    b.onclick = () => closeOverlayThen(fn);
    sheet.appendChild(b);
  };
  item(following ? 'following' : 'follow', following ? 'إلغاء المتابعة' : 'متابعة', () => toggleFollow(r));
  if (tracks[0]) item('radio', 'الانتقال إلى راديو الرادود', () => openRadioPage(tracks[0]));
  item('playlist', 'عرض كل القصائد', () => openListPage(`قصائد ${name}`, tracksOf(name), null, false, { kind: 'reciter', id: name }));
  item('share-nodes', 'مشاركة', () => share(`${name} | صوت الأحزان`, `استمع إلى قصائد ${name}`, r.dbId ? `${SITE_URL}/reciter?id=${r.dbId}` : APP_URL));
  // An empty page (no track, never «مجهول»), the site's owner only, once the whole library is in (a
  // reciter whose tracks are still coming looks empty); the site checks again in the database
  if (fullyLoaded && mayDeletePage(r, isAdmin)) item('trash', 'حذف صفحة الرادود', () => confirmDeletePage(r), 'danger reciter-delete');
  openSheet('action-modal');
}

// ═══ The owner's deletes (src/admin_delete.js; the site: /api/admin/delete-track, /api/admin/reciter) ═══
// Each asked once more, plainly; done on the site; then gone from this visit at once

async function ownerToken() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token || null;
}

function confirmDeleteTrack(track) {
  openConfirm({
    title: 'حذف المقطع نهائياً؟',
    text: trackConfirmText(track),
    okText: 'حذف نهائياً',
    onConfirm: () => deleteTrackForGood(track),
  });
}

async function deleteTrackForGood(track) {
  const token = await ownerToken();
  if (!token) { toast(trackDeleteError(401)); return; }
  toast('جارٍ حذف المقطع…');
  const res = await adminPost(SITE_URL, '/api/admin/delete-track', { id: Number(track.id) }, token);
  // Not there any more (deleted already): gone here too
  if (!res.ok && res.status !== 404) { toast(trackDeleteError(res.status)); return; }
  dropTrackHere(track);
  toast(res.ok ? 'حُذف المقطع نهائياً' : trackDeleteError(404));
}

// The track gone from this visit: the player (when it plays), the queue, their
// likes, lists, history and download here, the library and what is on screen
function dropTrackHere(track) {
  const id = String(track.id);
  removedHere.tracks.add(id);
  const known = trackById.get(id) || track;
  const playing = currentTrack?.id === id;
  if (!playing) {
    const at = queue.findIndex((t) => t.id === id);
    if (at >= 0) { queue.splice(at, 1); if (at < queueIndex) queueIndex--; }
    if (queueOriginal) queueOriginal = queueOriginal.filter((t) => t.id !== id);
  }
  const likes = idsWithout(lib.likes, id);
  if (likes) lib.likes = new Set(likes);
  for (const pl of lib.playlists) {
    const kept = idsWithout(pl.tracks, id);
    if (kept) pl.tracks = kept;
  }
  lib.history = lib.history.filter((h) => String(h.id) !== id);
  if (lib.downloads.delete(id) && !listedAnywhere(id)) dropDownload(known);
  lib.saveLocal();
  allTracks = allTracks.filter((t) => t.id !== id);
  popularTracks = popularTracks.filter((t) => t.id !== id);
  trackById.delete(id);
  buildReciters(reciterRows);
  dataVersion++;
  libVersion++;
  const finish = () => { if (topPage()?.render?.trackId === id) history.back(); else refreshOpenViews(); };
  // Playing in the open full player: it closes first, then the player empties
  if (playing && $('full-player-view').classList.contains('open') && navStack.at(-1)?.type === 'overlay') {
    closeOverlayThen(() => { clearPlayer(); finish(); });
    return;
  }
  if (playing) clearPlayer();
  finish();
}

// The page asked about on the site first (its tracks, its followers), then confirmed with its followers counted
async function confirmDeletePage(r) {
  const token = await ownerToken();
  if (!token) { toast(pageDeleteError(401)); return; }
  const check = await adminPost(SITE_URL, '/api/admin/reciter', { action: 'empty-check', id: Number(r.dbId) }, token);
  if (!check.ok) { toast(pageDeleteError(check.status, check.body)); return; }
  if (!check.body?.deletable) { toast(pageNotDeletable(check.body)); return; }
  const followers = Number(check.body.followers) || 0;
  openConfirm({
    title: 'حذف صفحة الرادود؟',
    text: pageConfirmText(r.name, followers),
    okText: 'حذف الصفحة',
    onConfirm: () => deletePageForGood(r, followers),
  });
}

async function deletePageForGood(r, followers) {
  const token = await ownerToken();
  if (!token) { toast(pageDeleteError(401)); return; }
  toast('جارٍ حذف الصفحة…');
  // The count they were shown: more followers since stops it on the site
  const res = await adminPost(SITE_URL, '/api/admin/reciter', { action: 'delete-empty', id: Number(r.dbId), followers }, token);
  if (!res.ok && res.status !== 404) { toast(pageDeleteError(res.status, res.body)); return; }
  dropReciterHere(r);
  toast(res.ok ? 'حُذفت صفحة الرادود' : pageDeleteError(404));
}

function dropReciterHere(r) {
  const dbId = String(r.dbId);
  removedHere.reciters.add(dbId);
  reciterRows = reciterRows.filter((row) => String(row.id) !== dbId);
  if (lib.follows.delete(r.name)) lib.saveLocal();
  buildReciters(reciterRows);
  dataVersion++;
  libVersion++;
  paintFollowButtons();
  if (topPage()?.render?.reciter === r.name) history.back(); else refreshOpenViews();
}

// The owner's list of empty pages (beside the listeners' feedback): each with its delete
window.openEmptyPages = () => openPage('page-view', renderEmptyPages, { library: true });
function renderEmptyPages() {
  const view = $('page-view');
  newPageToken(view);
  view.style.removeProperty('--tint');
  viewScroll['page-view'] = null;
  const list = emptyPages(reciters, isAdmin);
  view.innerHTML = `
    <header class="page-header pv-plain up-head">
      <button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button>
      <h1 class="search-header" style="flex: 1;">صفحات رواديد فارغة</h1>
    </header>
    <p class="muted ep-note">${!isAdmin ? 'هذه الصفحة لصاحب التطبيق فقط.' : !fullyLoaded ? 'جارٍ تحميل المكتبة…'
      : list.length ? 'صفحات ليس فيها أي مقطع. يُفحص كل منها على الخادم قبل الحذف، ويظهر عدد متابعيه قبل التأكيد.' : 'لا توجد صفحات فارغة.'}</p>
    <div class="ep-list"></div>`;
  if (!isAdmin || !fullyLoaded) return;
  const box = view.querySelector('.ep-list');
  for (const r of list) {
    const row = document.createElement('div');
    row.className = 'ep-row';
    row.innerHTML = `<img src="${esc(thumb(reciterPhoto(r.name), 48))}" alt="" />
      <div class="ep-name"><div class="ellipsis" dir="auto">${esc(r.name)}</div><div class="muted">رقم الصفحة ${esc(r.dbId)}</div></div>
      <button class="danger-btn ep-delete">${icon('trash')}<span>حذف</span></button>`;
    row.querySelector('.ep-delete').onclick = () => confirmDeletePage(r);
    box.appendChild(row);
  }
}

// ═══ Radio page (Spotify's song radio) ═══════════════════════════════════════
// A light colour with the faces of its reciters, its name in big letters, who
// is in it (and who wrote it), "made for you", how long it is, the actions,
// the tracks, and more radios to discover
window.openRadioPage = (t) => openPage('page-view', () => renderRadioPage(t), { library: true });

function renderRadioPage(seed) {
  const view = $('page-view');
  const token = newPageToken(view);
  const radio = radioOf(seed, 50);
  const title = `${seed.title} الراديو`;
  const names = recitersOfList(radio);
  const source = { kind: 'radio', id: seed.id };
  const kept = lib.playlists.find((p) => p.name === title);
  // More radios: a track of each of the other reciters in this one
  const seen = new Set([seed.reciterName, UNKNOWN_RECITER]);
  const more = radio.slice(1).filter((t) => !seen.has(t.reciterName) && seen.add(t.reciterName)).slice(0, 6);

  view.innerHTML = `
    <div class="rd-top">
      ${collageHtml(facesOf(names, radio))}
      <h1 class="rd-title">${esc(title)}</h1>
    </div>
    <div class="pv-details rd-details">
      ${names.length ? `<div class="muted pv-line">مع ${esc(withMore(names))}</div>` : ''}
      <div class="muted pv-line rd-poets" style="display: none;"></div>
      <div class="made-for">${sLogo()} مُصمم من أجلك</div>
      <p class="pv-about"><b>حول هذا الراديو</b> مبني على «${esc(seed.title)}» لـ ${esc(seed.reciterName)}<span class="rd-seed-poet"></span>، ومرتّب حسب ذوقك.</p>
      <div class="muted pv-line">${totalDuration(radio)} • ${tracksCount(radio.length)}</div>
    </div>
    <div class="pv-actions-slot"></div>
    <div class="track-list pv-list pa-white"></div>
    ${more.length >= 2 ? '<section class="pv-section"><h2 class="pv-big-title">قد يعجبك أيضاً</h2><div class="pv-grid rd-more"></div></section>' : ''}`;

  // Right to left: the previews, (+), download, share ... the gold shuffle and play (⋮ is over the top)
  view.querySelector('.pv-actions-slot').replaceWith(pageActions(previewsThumb(seed.coverImage, { title, ids: radio.map((t) => t.id) }), [
    keepAddButton(title, radio, kept), downloadButton(radio),
    iconButton('share-nodes', 'مشاركة', () => share(`${title} | صوت الأحزان`, playlistText(title, radio), APP_URL)),
  ], radio, source));
  renderTrackList(view.querySelector('.pv-list'), radio, { source, likedMark: true });
  if (more.length >= 2) view.querySelector('.rd-more').append(...more.map((t) => radioCard(t)));

  // Who wrote the track it is built on, once its details are in
  loadDetails(seed).then(() => {
    const poet = seed.credits?.find((c) => c.role === 'الكلمات')?.name;
    if (!poet || view._token !== token) return;
    const line = view.querySelector('.rd-poets');
    if (line) { line.textContent = `كلمات: ${poet}`; line.style.display = ''; }
    const about = view.querySelector('.rd-seed-poet');
    if (about) about.textContent = `، كلمات ${poet}`;
  });

  const top = view.querySelector('.rd-top');
  const collage = view.querySelector('.rd-collage');
  let deep = '#121212';
  const handler = pageScroller({
    title, color: () => deep, at: () => top.offsetHeight - barHeight() * 1.4,
    play: () => playAllButton(radio, source, 'big-play'),
    own: () => view.querySelector('.pa-play'),
    chrome: { end: () => bottomInPage(view.querySelector('.rd-details')) - barHeight(), more: () => openListOptions(title, radio) },
    // The faces go up at half the page's speed
    extra: (y) => { collage.style.transform = y > 0 ? `translateY(${Math.min(y, top.offsetHeight) * 0.5}px)` : ''; },
  });
  withShades(seed, (sh) => {
    if (view._token !== token) return;
    deep = sh.vivid;
    view.style.setProperty('--pastel', sh.pastel);
    view.style.setProperty('--deep', sh.vivid);
    handler.recolor();
  });
  viewScroll['page-view'] = handler;
}

// ═══ Daily mix page ══════════════════════════════════════════════════════════
// Its colour, cover, who is in it, "made for you", how long it is, the
// actions and the tracks (a check on the ones they like), then their other mixes
window.openMixPage = (number) => openPage('page-view', () => renderMixPage(number), { library: true });

function renderMixPage(number) {
  const view = $('page-view');
  newPageToken(view);
  view.style.removeProperty('--tint');
  const mixes = dailyMixes();
  const mix = mixes.find((m) => m.number === number);
  if (!mix) {
    view.innerHTML = `<header class="page-header pv-plain"><button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button></header>
      <div class="empty-state">هذا الميكس لم يعد متوفراً، وتصلك ميكسات جديدة كل يوم</div>`;
    viewScroll['page-view'] = null;
    return;
  }
  const tracks = mixTracks(mix);
  const title = mixTitle(mix);
  const deep = mixHex(mixColor(mix.number), '#000000', 0.38);
  const source = { kind: 'mix', id: String(mix.number) };
  const others = mixes.filter((m) => m.number !== mix.number);
  view.style.setProperty('--deep', deep);
  view.innerHTML = `
    <div class="mx-top">
      <div class="mx-cover">${mixCoverHtml(mix, 300)}</div>
      <div class="pv-details mx-details">
        <div class="muted pv-line">${esc(mixReciters(mix))}</div>
        <div class="made-for">${sLogo()} مُصممة من أجلك</div>
        <p class="pv-about"><b>حول هذا الميكس</b> يجمع ${esc(mix.lead)} ومن تستمع إليهم معه، بين ما تحبه وما لم تسمعه بعد، ويتجدد كل يوم بحسب ما تستمع إليه.</p>
        <div class="muted pv-line">${totalDuration(tracks)} • ${tracksCount(tracks.length)}</div>
      </div>
    </div>
    <div class="pv-actions-slot"></div>
    <div class="track-list pv-list pa-white"></div>
    ${others.length ? '<section class="pv-section"><h2 class="pv-big-title">ميكسات أخرى من أجلك</h2><div class="pv-grid mx-others"></div></section>' : ''}`;

  // Right to left: the previews, (+), download, share ... the gold shuffle and play (⋮ is over the top)
  view.querySelector('.pv-actions-slot').replaceWith(pageActions(previewsThumb(tracks[0]?.coverImage, { title, ids: tracks.map((t) => t.id) }), [
    keepAddButton(title, tracks, lib.playlists.find((p) => p.name === title)), downloadButton(tracks),
    iconButton('share-nodes', 'مشاركة', () => share(`${title} | صوت الأحزان`, `${title} من صوت الأحزان: ${mixReciters(mix)}`, APP_URL)),
  ], tracks, source));
  renderTrackList(view.querySelector('.pv-list'), tracks, { source, likedMark: true });
  if (others.length) view.querySelector('.mx-others').append(...others.map(mixCard));

  const top = view.querySelector('.mx-top');
  viewScroll['page-view'] = pageScroller({
    title, color: () => deep, at: () => top.offsetHeight - barHeight() * 1.6,
    play: () => playAllButton(tracks, source, 'big-play'),
    own: () => view.querySelector('.pa-play'),
    shrink: () => view.querySelector('.mx-cover'),
    chrome: { end: () => top.offsetHeight - barHeight(), more: () => openListOptions(title, tracks) },
  });
}

// ═══ Previews (Spotify's) ═══════════════════════════════════════════════════
// From the tall thumbnail on a reciter's or a list's page: a full-screen feed
// of its tracks, one per screen, each playing half a minute of itself, over
// and over; swipe up for the next. The main player waits meanwhile.
const PREVIEW_S = 30;
// About a third into the track, where the recitation is under way
const previewStart = (t) => { const total = durationSec(t.duration); return total > 3 * PREVIEW_S ? total * 0.3 : 0; };

// What a feed holds: a reciter's best known tracks, then similar ones by
// others to keep discovering; a list's tracks, then suggestions based on them
function previewTracks(of) {
  let list;
  if (of.reciter) {
    const own = visible(tracksOf(of.reciter)).sort((a, b) => b.listens - a.listens).slice(0, 30);
    list = [...own, ...(own[0] ? radioOf(own[0], 40).filter((t) => t.reciterName !== of.reciter) : [])];
  } else {
    const own = of.ids.map((id) => trackById.get(String(id))).filter(Boolean);
    list = [...own, ...forList(own, 20)];
  }
  // A plain <audio> plays them (a streamed .m3u8 needs the player's own loader)
  return uniqueById(list).filter((t) => t.audioUrl && !/\.m3u8(\?|$)/i.test(t.audioUrl));
}

// The tall thumbnail itself: `cover` in a white-edged (or `ring`-coloured) frame
function previewsThumb(cover, of, ring = '') {
  const b = document.createElement('button');
  b.className = 'pv-thumb';
  b.setAttribute('aria-label', `معاينات ${of.title}`);
  if (ring) b.style.borderColor = ring;
  b.innerHTML = `<img src="${esc(thumb(cover, 64))}" alt="" />`;
  b.onclick = (e) => { e.stopPropagation(); openPreviews(of); };
  return b;
}

const paintLikeAdd = (b) => {
  const liked = lib.likes.has(b.dataset.likeAdd);
  b.classList.toggle('on', liked);
  b.setAttribute('aria-label', liked ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة');
  setIcon(b.querySelector('.ic'), liked ? 'check' : 'circle-plus');
};

let previewSound = null; // the previews' own player, once opened
function openPreviews(of) {
  const tracks = previewTracks(of);
  const view = document.createElement('div');
  view.className = 'pvw';
  view.setAttribute('role', 'dialog');
  view.setAttribute('aria-modal', 'true');
  view.setAttribute('aria-label', `معاينات ${of.title}`);
  view.innerHTML = `
    <div class="pvw-head">
      <button class="icon-btn pvw-back" aria-label="رجوع">${icon('back')}</button>
      <div class="pvw-title ellipsis">${esc(of.title)}</div>
      <button class="icon-btn pvw-mute" aria-label="كتم الصوت">${icon('volume')}</button>
    </div>
    <div class="pvw-feed"></div>`;
  view.querySelector('.pvw-back').onclick = () => history.back();
  const feed = view.querySelector('.pvw-feed');
  if (!tracks.length) {
    feed.innerHTML = '<div class="empty-state">لا توجد مقاطع هنا بعد</div>';
    openOverlay(() => document.body.appendChild(view), () => view.remove());
    return;
  }

  const player = new Audio();
  previewSound = player;
  player.preload = 'auto';
  const wasPlaying = !!currentTrack && !audio.paused;
  let startedFull = false;
  let pausedByUser = false;
  let active = -1;
  let start = 0;
  let hint = null;

  const cards = tracks.map((t, i) => {
    const card = document.createElement('article');
    card.className = 'pvw-card';
    const r = reciterByName.get(t.reciterName);
    const tags = [categoryOf(t)?.title, t.reciterName].filter(Boolean).map((x) => `#${x.replace(/ /g, '_')}`).join('   ');
    card.innerHTML = `
      <div class="pvw-stage">
        <div class="pvw-bars">${'<span></span>'.repeat(30)}</div>
        <button class="pvw-cover" aria-label="إيقاف مؤقت"><img src="${esc(thumb(t.coverImage, 400))}" alt="" loading="lazy" /></button>
      </div>
      <div class="pvw-reciter">
        <img src="${esc(thumb(reciterPhoto(t.reciterName), 44))}" alt="" loading="lazy" />
        <div class="pvw-reciter-text">
          <div class="pvw-reciter-name ellipsis">${esc(t.reciterName)}</div>
          <div class="muted ellipsis">${tracksCount(r?.count || tracksOf(t.reciterName).length)}</div>
        </div>
        <span class="pvw-follow"></span>
      </div>
      <div class="pvw-tags"><div class="ellipsis">${esc(tags)}</div></div>
      <div class="pvw-track" role="button" tabindex="0">
        <img src="${esc(thumb(t.coverImage, 64))}" alt="" loading="lazy" />
        <div class="pvw-track-text">
          <div class="pvw-track-title">${esc(t.title)}</div>
          <div class="muted ellipsis">${esc(t.reciterName)}</div>
        </div>
      </div>
      <div class="pvw-progress"><div></div></div>`;
    withShades(t, (sh) => { card.style.background = sh.mini; });
    // The reciter: follow and share; the tags and ⋮; the track plays whole, (+) likes it
    if (r) card.querySelector('.pvw-follow').appendChild(followButton(r, { small: true }));
    card.querySelector('.pvw-reciter').appendChild(iconButton('share-nodes', 'مشاركة', () => openShareSheet(t), 'icon-btn'));
    card.querySelector('.pvw-tags').appendChild(iconButton('more', 'خيارات', () => openTrackOptions(t), 'icon-btn'));
    const like = iconButton('circle-plus', 'إضافة إلى المفضلة', (e) => { e.stopPropagation(); toggleLike(t); }, 'icon-btn pvw-like');
    like.dataset.likeAdd = t.id;
    paintLikeAdd(like);
    card.querySelector('.pvw-track').appendChild(like);
    clickable(card.querySelector('.pvw-track'), () => {
      // The whole track, in the main player, with the rest of the feed after it
      startedFull = true;
      closeOverlayThen(() => playFromList(tracks, i));
    });
    card.querySelector('.pvw-cover').onclick = () => {
      if (player.paused) { pausedByUser = false; player.play().catch(() => {}); } else { pausedByUser = true; player.pause(); }
    };
    return card;
  });
  feed.append(...cards);

  const paintPlaying = () => cards.forEach((c, i) => {
    const on = i === active && !player.paused;
    c.classList.toggle('playing', on);
    c.querySelector('.pvw-cover').setAttribute('aria-label', on ? 'إيقاف مؤقت' : 'تشغيل');
  });
  player.addEventListener('play', paintPlaying);
  player.addEventListener('pause', paintPlaying);
  player.addEventListener('loadedmetadata', () => {
    if (start >= (player.duration || 0)) start = 0;
    player.currentTime = start;
  });
  player.addEventListener('timeupdate', () => {
    if (player.currentTime >= start + PREVIEW_S) player.currentTime = start;
    const bar = cards[active]?.querySelector('.pvw-progress > div');
    if (bar) bar.style.width = `${Math.min(Math.max((player.currentTime - start) / PREVIEW_S, 0), 1) * 100}%`;
  });
  // A track that ends before its half minute starts over
  player.addEventListener('ended', () => { player.currentTime = start; player.play().catch(() => {}); });

  // The card on screen plays its preview
  const settle = () => {
    const step = cards[1] ? cards[1].offsetTop - cards[0].offsetTop : feed.clientHeight;
    const i = Math.min(Math.max(Math.round(feed.scrollTop / (step || 1)), 0), cards.length - 1);
    if (i === active) return;
    if (active >= 0) cards[active].querySelector('.pvw-progress > div').style.width = '0';
    active = i;
    if (i > 0 && hint) dismissHint();
    const t = tracks[i];
    start = previewStart(t);
    pausedByUser = false;
    // Its download, if it has one (at once: some browsers let it play only straight from the tap)
    const saved = downloadedUrl(t.id, lib.downloads, downloadMeta);
    player.src = saved ? offlineUrl(saved, navigator.serviceWorker?.controller) : t.audioUrl;
    player.play().catch(() => {});
    paintPlaying();
  };
  let settleTimer = 0;
  feed.addEventListener('scroll', () => { clearTimeout(settleTimer); settleTimer = setTimeout(settle, 120); }, { passive: true });

  const mute = view.querySelector('.pvw-mute');
  mute.onclick = () => {
    player.muted = !player.muted;
    setIcon(mute.querySelector('.ic'), player.muted ? 'volume-off' : 'volume');
    mute.setAttribute('aria-label', player.muted ? 'تشغيل الصوت' : 'كتم الصوت');
  };
  // Silent while the app is in the background
  const onVisibility = () => {
    if (document.hidden) player.pause();
    else if (!pausedByUser) player.play().catch(() => {});
  };

  // "Swipe up for more": shown the first time, until they swipe or tap
  const dismissHint = () => { hint?.remove(); hint = null; store.set('sawt_previews_hint', true); };
  if (!store.get('sawt_previews_hint', false) && cards.length > 1) {
    hint = document.createElement('div');
    hint.className = 'pvw-hint';
    hint.innerHTML = `<div>${icon('pointer')}<p>التمرير لأعلى لعرض المزيد</p></div>`;
    hint.onclick = dismissHint;
    view.appendChild(hint);
  }

  openOverlay(() => {
    if (wasPlaying) audio.pause();
    document.body.appendChild(view);
    document.addEventListener('visibilitychange', onVisibility);
    settle();
  }, () => {
    document.removeEventListener('visibilitychange', onVisibility);
    clearTimeout(settleTimer);
    player.pause();
    player.removeAttribute('src');
    player.load();
    view.remove();
    // The main player carries on (unless a track was chosen to play whole)
    if (wasPlaying && !startedFull) audio.play().catch(() => {});
  });
}

// ═══ Collections: the likes, the downloads, a playlist (Spotify's playlist page) ═
// The page's colour fading down from the top, the cover (four covers for a
// playlist), the title, who made it and how long it is, the actions, the chips
// (add, edit, name, sort), the tracks, and tracks suggested from them
const TRACK_SORTS = { custom: 'ترتيب مخصص', title: 'العنوان', reciter: 'الرادود', popular: 'الأكثر استماعاً' };
const collectionUi = new Map(); // the page → { sort, editing, round }
const arabicOrder = new Intl.Collator('ar');

function sortTracks(list, sort) {
  if (sort === 'title') return [...list].sort((a, b) => arabicOrder.compare(a.title, b.title));
  if (sort === 'reciter') return [...list].sort((a, b) => arabicOrder.compare(a.reciterName, b.reciterName) || arabicOrder.compare(a.title, b.title));
  if (sort === 'popular') return [...list].sort((a, b) => b.listens - a.listens);
  return list;
}

// Suggestions for a list ("based on the tracks in this playlist"): the radios
// of its first tracks, minus what it already has; `round` gives another set
function forList(list, n = 10, round = 0) {
  if (!list.length) return madeForYou(n);
  const have = new Set(list.map((t) => t.id));
  const pool = uniqueById(list.slice(0, 6).flatMap((t) => radioOf(t, 30).slice(1))).filter((t) => !have.has(t.id) && !lib.hidden.has(t.id));
  return seededShuffle(pool, list.length * 31 + round).slice(0, n);
}

const playlistText = (title, list) => `قائمة «${title}» على صوت الأحزان:\n${list.slice(0, 15).map((t) => `• ${t.title} — ${t.reciterName}`).join('\n')}`;

function renamePlaylist(pl) {
  openPrompt({
    title: 'الاسم والتفاصيل', hint: 'اسم جديد لقائمة التشغيل.', value: pl.name,
    onSubmit: async (name) => { pl.name = name; await savePlaylist(pl); toast('تم تغيير الاسم'); },
  });
}

function confirmDeletePlaylist(pl, after = null) {
  openConfirm({
    title: `حذف قائمة "${pl.name}"؟`, text: 'لا يمكن التراجع عن هذا.', okText: 'حذف',
    onConfirm: async () => {
      if (!(await deletePlaylist(pl))) return;
      toast('حُذفت القائمة');
      after?.();
    },
  });
}

window.openLikesPage = () => openPage('page-view', () => renderCollection({ kind: 'likes' }), { library: true });
window.openDownloadsPage = () => openPage('page-view', () => renderCollection({ kind: 'downloads' }), { library: true });
window.openPlaylistPage = (pl) => openPage('page-view', () => renderCollection({ kind: 'playlist', id: pl.id }), { library: true });

function renderCollection(spec) {
  const view = $('page-view');
  const token = newPageToken(view);
  const pl = spec.kind === 'playlist' ? lib.playlists.find((p) => p.id === spec.id) : null;
  if (spec.kind === 'playlist' && !pl) {
    view.innerHTML = `<header class="page-header pv-plain"><button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button></header>
      <div class="empty-state">هذه القائمة لم تعد موجودة</div>`;
    viewScroll['page-view'] = null;
    return;
  }
  const key = pl ? `p:${pl.id}` : spec.kind;
  if (!collectionUi.has(key)) collectionUi.set(key, { sort: 'custom', editing: false, round: 0 });
  const ui = collectionUi.get(key);
  const title = pl ? pl.name : spec.kind === 'likes' ? 'المفضلة' : 'التنزيلات';
  const base = uniqueById(spec.kind === 'likes' ? likedTracks() : spec.kind === 'downloads' ? downloadedTracks().reverse() : playlistTracks(pl));
  const list = sortTracks(base, ui.sort);
  const source = pl ? { kind: 'playlist', id: pl.id } : { kind: spec.kind, id: '' };
  // The colour of the page, strong as Spotify's: the first cover's, gold for the likes
  let color = spec.kind === 'likes' ? '#9A7418' : spec.kind === 'downloads' ? '#5A5A5A' : '#4A4A4A';
  const cover = spec.kind === 'likes' ? artHtml({ likes: true }) : spec.kind === 'downloads' ? artHtml({ downloads: true })
    : artHtml({ covers: list.map((t) => t.coverImage) }, { width: 300 });

  view.innerHTML = `
    <div class="cl-top">
      <div class="cl-cover">${cover}</div>
      <h1 class="cl-title">${esc(title)}</h1>
      <div class="cl-owner"><span class="cl-owner-dot">${icon('user')}</span>${spec.kind === 'downloads' ? 'على هذا الجهاز' : 'أنت'}</div>
      <div class="muted cl-meta">${icon('clock')} ${tracksCount(list.length)} • ${totalDuration(list)}</div>
    </div>
    <div class="pv-actions-slot"></div>
    <div class="horizontal-scroller cl-chips"></div>
    <div class="track-list pv-list cl-list pa-white"></div>
    ${pl && base.length ? `<section class="pv-section cl-suggest">
      <div class="cl-suggest-head"><div><h2 class="pv-big-title" style="margin: 0;">المقاطع المقترحة</h2><div class="muted" style="font-size: 14px;">بناءً على المقاطع في هذه القائمة</div></div>
      <button class="link-btn cl-refresh">تحديث</button></div>
      <div class="track-list cl-suggestions"></div></section>` : ''}`;

  // Right to left: the previews, download, share ... the gold shuffle and play (the playlist's options in ⋮ over the top)
  const tools = list.length ? [downloadButton(list)] : [];
  tools.push(iconButton('share-nodes', 'مشاركة', () => share(`${title} | صوت الأحزان`, playlistText(title, list), APP_URL)));
  const actions = pageActions(list.length ? previewsThumb(list[0].coverImage, { title, ids: list.map((t) => t.id) }) : null, tools, list, source);
  if (!list.length) actions.querySelectorAll('.shuffle-toggle, .big-play').forEach((b) => b.remove());
  view.querySelector('.pv-actions-slot').replaceWith(actions);

  // Spotify's chips: add, edit, name and details, sort
  const chip = (iconName, text, onClick, active = false) => {
    const b = document.createElement('button');
    b.className = `page-chip${active ? ' on' : ''}`;
    b.innerHTML = `${icon(iconName)}<span>${esc(text)}</span>`;
    b.onclick = onClick;
    return b;
  };
  const chips = [];
  if (pl) {
    chips.push(chip('plus', 'إضافة', () => openAddTracks(pl)));
    chips.push(chip(ui.editing ? 'tick' : 'list', ui.editing ? 'تم' : 'تعديل', () => {
      ui.editing = !ui.editing;
      if (ui.editing) ui.sort = 'custom';
      renderCollection(spec);
    }, ui.editing));
    chips.push(chip('pencil', 'الاسم والتفاصيل', () => renamePlaylist(pl)));
  }
  chips.push(chip('sort', ui.sort === 'custom' ? 'ترتيب' : TRACK_SORTS[ui.sort], () => openChoices('ترتيب حسب', TRACK_SORTS, ui.sort, (s) => {
    ui.sort = s;
    if (s !== 'custom') ui.editing = false;
    renderCollection(spec);
  })));
  view.querySelector('.cl-chips').append(...chips);

  // The tracks; in "edit", remove and move instead of ⋮
  const box = view.querySelector('.cl-list');
  if (!list.length) {
    box.innerHTML = `<div class="empty-state">${spec.kind === 'likes' ? 'المقاطع التي تعجبك تظهر هنا. اضغط ♡ على أي مقطع.'
      : spec.kind === 'downloads' ? 'نزّل مقاطع لتسمعها بدون إنترنت.' : 'هذه القائمة فارغة. أضف إليها مقاطع.'}
      ${pl ? '<br/><button class="pill-btn" style="margin-top: 16px;">إضافة مقاطع</button>' : ''}</div>`;
    box.querySelector('button')?.addEventListener('click', () => openAddTracks(pl));
  } else if (ui.editing && pl) {
    list.forEach((t, i) => {
      const row = document.createElement('div');
      row.className = 'track-item editing';
      row.innerHTML = `
        <button class="icon-btn edit-remove" aria-label="إزالة">${icon('circle-minus')}</button>
        <img src="${esc(thumb(t.coverImage, 56))}" class="track-img" alt="" loading="lazy" />
        <div class="track-info"><div class="track-title">${esc(t.title)}</div><div class="track-artist">${esc(t.reciterName)}</div></div>
        <button class="icon-btn edit-move" aria-label="تحريك للأعلى"${i === 0 ? ' disabled' : ''}>${icon('arrow-up')}</button>
        <button class="icon-btn edit-move" aria-label="تحريك للأسفل"${i === list.length - 1 ? ' disabled' : ''}>${icon('arrow-down')}</button>`;
      row.querySelector('.edit-remove').onclick = async () => {
        pl.tracks = pl.tracks.filter((id) => id !== t.id);
        await savePlaylist(pl);
        toast('أُزيل من القائمة');
      };
      const move = (step) => {
        const other = list[i + step];
        if (!other) return;
        const a = pl.tracks.indexOf(t.id);
        const b = pl.tracks.indexOf(other.id);
        if (a < 0 || b < 0) return;
        [pl.tracks[a], pl.tracks[b]] = [pl.tracks[b], pl.tracks[a]];
        savePlaylist(pl);
      };
      const [up, down] = row.querySelectorAll('.edit-move');
      up.onclick = () => move(-1);
      down.onclick = () => move(1);
      box.appendChild(row);
    });
  } else {
    renderTrackList(box, list, { source, playlist: pl, subtitle: (t) => t.reciterName });
  }

  // Suggested from the playlist's own tracks, each with (+)
  if (pl && base.length) {
    const suggestions = forList(base, 10, ui.round);
    view.querySelector('.cl-suggestions').append(...suggestions.map((t) => addableRow(t, pl)));
    view.querySelector('.cl-refresh').onclick = () => { ui.round++; renderCollection(spec); };
  }

  const top = view.querySelector('.cl-top');
  const handler = pageScroller({
    title, color: () => color, at: () => top.offsetHeight - barHeight() * 1.6,
    play: list.length ? () => playAllButton(list, source, 'big-play') : null,
    own: () => view.querySelector('.pa-play'),
    shrink: () => view.querySelector('.cl-cover'),
    chrome: { end: () => top.offsetHeight - barHeight(), more: () => (pl ? openPlaylistOptions(pl) : openListOptions(title, list)) },
  });
  const paint = (c) => { color = c; view.style.setProperty('--deep', c); handler.recolor(); };
  if (pl && list[0]) withShades(list[0], (sh) => { if (view._token === token) paint(sh.vivid); });
  else paint(color);
  viewScroll['page-view'] = handler;
}

// A track that can be added to a playlist: (+), then ✓ once it is in
function addableRow(t, pl) {
  const row = document.createElement('div');
  row.className = 'track-item';
  row.dataset.trackId = t.id;
  const paint = () => {
    const added = pl.tracks.includes(t.id);
    const b = row.querySelector('.add-btn');
    b.classList.toggle('on', added);
    b.setAttribute('aria-label', added ? 'في القائمة' : 'إضافة');
    setIcon(b.querySelector('.ic'), added ? 'check' : 'circle-plus');
  };
  row.innerHTML = `
    ${rowCover(t, 56)}
    <div class="track-info"><div class="track-title">${esc(t.title)}</div><div class="track-artist">${esc(t.reciterName)}</div></div>
    <button class="icon-btn add-btn pv-icon">${icon('circle-plus')}</button>`;
  paint();
  row.querySelector('.add-btn').onclick = (e) => {
    e.stopPropagation();
    if (pl.tracks.includes(t.id)) return;
    pl.tracks.push(t.id);
    paint();
    savePlaylist(pl);
    toast(`أُضيف إلى «${pl.name}»`);
  };
  return clickable(row, () => playFromList([t], 0));
}

// Spotify's "add to this playlist": search the library, or take a suggestion
function openAddTracks(pl) {
  openPage('page-view', () => {
    const view = $('page-view');
    newPageToken(view);
    view.innerHTML = `
      <header class="page-header pv-plain"><button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button>
        <h1 class="search-header">إضافة إلى القائمة</h1></header>
      <div class="search-input-container" style="padding: 0 16px; margin-bottom: 16px;">
        <i class="ic search-icon" data-icon="search" style="color: rgba(255,255,255,0.6); right: 32px;"></i>
        <input type="search" class="search-input dark at-input" placeholder="ابحث عن مقاطع" autocomplete="off" />
      </div>
      <h2 class="sub-title at-title" style="padding: 0 16px; margin-bottom: 12px;"></h2>
      <div class="track-list pv-list at-list"></div>`;
    const input = view.querySelector('.at-input');
    const fill = () => {
      const words = normalize(input.value.trim()).split(/\s+/).filter(Boolean);
      const inList = playlistTracks(pl);
      const shown = words.length ? allTracks.filter((t) => words.every((w) => searchKey(t).includes(w))) : forList(inList, 25);
      view.querySelector('.at-title').textContent = words.length ? `النتائج (${formatCount(shown.length)})` : 'مقترحة لك';
      const box = view.querySelector('.at-list');
      if (!shown.length) box.innerHTML = `<div class="empty-state">${words.length ? 'لم يتم العثور على نتائج' : 'استمع إلى بعض المقاطع لتظهر لك اقتراحات'}</div>`;
      else box.replaceChildren(...shown.slice(0, 150).map((t) => addableRow(t, pl)));
    };
    let timer;
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(fill, 150); });
    fill();
    viewScroll['page-view'] = null;
  });
}

// A playlist's ⋮: add, rename, download, share, delete
function openPlaylistOptions(pl) {
  const tracks = playlistTracks(pl);
  const sheet = $('action-sheet');
  sheet.innerHTML = `
    <div class="sheet-handle"></div>
    <div class="sheet-head">
      <div class="sheet-art">${artHtml({ covers: tracks.map((t) => t.coverImage) }, { width: 54 })}</div>
      <div style="flex: 1; overflow: hidden;">
        <div class="ellipsis" style="font-size: 18px; font-weight: bold; margin-bottom: 4px;">${esc(pl.name)}</div>
        <div class="muted" style="font-size: 14px;">قائمة تشغيل • ${tracksCount(tracks.length)}</div>
      </div>
    </div>`;
  const item = (iconName, text, fn, cls = '') => sheetItem(sheet, iconName, text, () => closeOverlayThen(fn), cls);
  item('plus', 'إضافة مقاطع', () => openAddTracks(pl));
  item('pencil', 'تغيير الاسم', () => renamePlaylist(pl));
  item('download', 'تنزيل القائمة', () => downloadAll(tracks));
  item('share-nodes', 'مشاركة', () => share(`${pl.name} | صوت الأحزان`, playlistText(pl.name, tracks), APP_URL));
  item('trash', 'حذف القائمة', () => confirmDeletePlaylist(pl, () => history.back()), 'danger');
  openSheet('action-modal');
}

function sheetItem(sheet, iconName, text, onClick, cls = '', trailing = '') {
  const b = document.createElement('button');
  b.className = `sheet-item ${cls}`;
  b.innerHTML = `${typeof iconName === 'string' && !iconName.startsWith('<') ? icon(iconName) : iconName}<span style="flex: 1;">${esc(text)}</span>${trailing ? `<span class="muted sheet-trailing">${esc(trailing)}</span>` : ''}`;
  b.onclick = onClick;
  sheet.appendChild(b);
  return b;
}

// A choice from a few (a sort), as a sheet with the current one checked;
// [[value, label]] keeps its order where an object's number-like keys would not
function openChoices(title, choices, current, onPick) {
  const sheet = $('action-sheet');
  sheet.innerHTML = `<div class="sheet-handle"></div><h2 class="modal-title" style="border: none;">${esc(title)}</h2>`;
  (Array.isArray(choices) ? choices : Object.entries(choices)).forEach(([value, label]) => {
    const b = sheetItem(sheet, value === current ? 'tick' : '<span class="ic"></span>', label, () => closeOverlayThen(() => onPick(value)));
    if (value === current) b.classList.add('chosen');
  });
  openSheet('action-modal');
}

window.openTrackDetail = (trackOrId) => {
  const track = typeof trackOrId === 'object' ? trackOrId : trackById.get(String(trackOrId));
  if (!track) return;
  const render = () => renderTrackDetail(track);
  render.trackId = track.id; // whose page it is (left when the track is deleted: deleteTrackForGood)
  openPage('track-detail-view', render, { library: true });
};

function renderTrackDetail(track) {
  $('td-cover').src = thumb(track.coverImage, 350);
  $('td-title').textContent = track.title;
  $('td-artist').textContent = track.reciterName;
  const r = reciterOf(track);
  $('td-artist-img').src = thumb(r?.image || track.coverImage, 32);
  $('td-artist-row').onclick = () => openArtistDetail(track.reciterName);
  const cat = categoryOf(track);
  const album = track.album && realAlbums(track.reciterName).find((a) => a.name === track.album);
  $('td-meta').innerHTML = [album && `<button class="td-album">ألبوم ${esc(album.name)}</button>`, cat && esc(cat.title),
    track.duration && `<span dir="ltr">${track.duration}</span>`, listensCount(track.listens)].filter(Boolean).join(' • ');
  if (album) $('td-meta').querySelector('.td-album').onclick = () => openAlbum(album);

  // Who wrote the words, once the track's details are in. The words themselves are not on
  // this page, only in the big player (under its cover, and their own sheet)
  const paintDetails = () => {
    const poet = track.credits?.find((c) => c.role === 'الكلمات')?.name;
    $('td-poet').textContent = poet ? `كلمات: ${poet}` : '';
    $('td-poet').style.display = poet ? '' : 'none';
  };
  paintDetails();
  // Marked as this track's page first: the checks below ask whether it still is (a colour
  // already known is applied at once, and was skipped, leaving the page another colour)
  $('td-play-btn').dataset.trackId = track.id;
  const shown = () => $('td-play-btn').dataset.trackId === track.id;
  loadDetails(track).then(() => { if (shown()) paintDetails(); });
  // The cover's colour, bright, glowing down from the top; the bar's, deeper. As
  // the page goes up, the cover shrinks, then the bar comes with the title, and
  // the play button stays on its edge (Spotify's)
  let deep = '#121212';
  const handler = pageScroller({
    title: track.title, color: () => deep, at: () => bottomInPage($('td-title')) - barHeight(),
    play: () => mirrorPlay($('td-play-btn')), own: () => $('td-play-btn'), shrink: () => $('td-cover'),
    chrome: { end: () => bottomInPage($('td-meta')) - barHeight(), more: () => openTrackOptions(track) },
  });
  viewScroll['track-detail-view'] = handler;
  withShades(track, (sh) => {
    if (!shown()) return;
    $('td-glow').style.setProperty('--glow', sh.vivid);
    deep = mixHex(sh.vivid, '#000000', 0.25);
    handler.recolor();
  });

  const playBtn = $('td-play-btn');
  playBtn.dataset.trackId = track.id;
  playBtn.onclick = () => {
    if (currentTrack?.id === track.id) { togglePlay(); return; }
    if (libraryComing()) radioWaiting = track.id; // its radio once the library is in
    playFromList(radioOf(track, 50), 0); // the track, then its radio
  };
  paintPlayButtons();

  const like = $('td-like-btn');
  like.dataset.trackId = track.id;
  like.onclick = () => { navigator.vibrate?.(8); toggleLike(track); };
  const dl = $('td-download-btn');
  const paintDl = () => { dl.classList.toggle('on', lib.downloads.has(track.id)); setIcon(dl.querySelector('.ic'), lib.downloads.has(track.id) ? 'check' : 'download'); };
  paintDl();
  dl.onclick = async () => { setIcon(dl.querySelector('.ic'), 'spinner'); await toggleDownload(track); paintDl(); };
  $('td-share-btn').onclick = () => openShareSheet(track);
  refreshLikeButtons();

  const similar = visible(similarTo(track, 12)).slice(0, 6);
  // A shared track's page before the library: what is like it comes with it
  if (!libraryComing()) renderTrackList($('td-similar-list'), similar);
  else $('td-similar-list').innerHTML = `<div class="empty-state lib-loading">${goldSpinner()}<span>جارٍ تحميل المقاطع المشابهة…</span></div>`;
  // The previews: this track, then the similar ones
  $('td-thumb-img').src = thumb(track.coverImage, 64);
  $('td-thumb').onclick = (e) => { e.stopPropagation(); openPreviews({ title: track.title, ids: [track.id, ...similar.map((t) => t.id)] }); };

  const trending = visible(tracksOf(track.reciterName)).filter((t) => t.id !== track.id).sort((a, b) => b.listens - a.listens).slice(0, 10);
  $('td-trending-title').textContent = `الأعمال الرائجة لـ ${track.reciterName}`;
  $('td-trending-title').parentElement.style.display = trending.length ? 'block' : 'none';
  const tr = $('td-trending-list');
  tr.innerHTML = '';
  trending.forEach((t) => tr.appendChild(squareCard(t, () => openTrackDetail(t))));

  const fans = seededShuffle(reciters.filter((x) => x.name !== track.reciterName && x.count > 0).slice(0, 20), Number(track.id)).slice(0, 8);
  const fl = $('td-fans-like-list');
  fl.innerHTML = '';
  fans.forEach((x) => fl.appendChild(reciterCard(x)));
  fl.parentElement.style.display = fans.length ? 'block' : 'none';
}

// Same reciter first (unless `others`: other reciters only), then the same
// category (any of its Arabic or English values), in a fixed order per track
function similarTo(track, n, { others = false } = {}) {
  const same = others ? [] : tracksOf(track.reciterName).filter((t) => t.id !== track.id);
  const cat = categoryOf(track);
  const inCat = cat ? (t) => cat.values.includes(t.category) : (t) => !!track.category && t.category === track.category;
  const sameCat = allTracks.filter((t) => inCat(t) && t.reciterName !== track.reciterName);
  return [...seededShuffle(same, Number(track.id)), ...seededShuffle(sameCat.slice(0, 300), Number(track.id))].slice(0, n);
}

// ═══ Search ══════════════════════════════════════════════════════════════════
// The search tab's categories, counted once per library (categoryCounts)
const searchCounts = { key: '', counts: null };
function renderSearchHome() {
  const grid = $('genre-grid');
  // Drawn already from the same library: left as it is
  const key = `${dataVersion}:${allTracks.length}:${libraryComing()}`;
  if (grid.dataset.drawn === key && grid.children.length) return;
  grid.dataset.drawn = key;
  if (searchCounts.key !== key) Object.assign(searchCounts, { key, counts: categoryCounts(allTracks, CATEGORIES) });
  grid.innerHTML = '';
  // As browsableCategories: those with tracks, once there are tracks
  CATEGORIES.filter((cat) => !allTracks.length || searchCounts.counts.get(cat).count).forEach((cat) => {
    const { count, first } = searchCounts.counts.get(cat);
    const card = document.createElement('div');
    card.className = 'genre-card';
    card.style.backgroundColor = cat.color;
    card.innerHTML = `
      <div class="genre-card-title">${esc(cat.title)}<div class="genre-card-count">${libraryComing() ? '' : tracksCount(count)}</div></div>
      <img src="${esc(first ? thumb(first.coverImage, 65) : FALLBACK_COVER)}" class="genre-card-img" alt="" loading="lazy" />`;
    grid.appendChild(clickable(card, () => openCategoryDetail(cat)));
  });
}

// ─── The search page (Spotify's): what they searched for lately; while typing,
// words to search for and the best matches; then the results, with filters ───
const SEARCH_FILTERS = { all: 'الكل', tracks: 'المقاطع', reciters: 'الرواديد', playlists: 'قوائم التشغيل', categories: 'التصنيفات' };
const searchUi = { query: '', shownFor: null, filter: 'all' };
let recentSearches = store.get(own('sawt_recent_searches'), []); // [{ kind, id, title, subtitle, image }]

function addRecentSearch(r) {
  recentSearches = [r, ...recentSearches.filter((x) => x.kind !== r.kind || x.id !== r.id)].slice(0, 20);
  store.set(own('sawt_recent_searches'), recentSearches);
}
function removeRecentSearch(r) {
  recentSearches = recentSearches.filter((x) => x.kind !== r.kind || x.id !== r.id);
  store.set(own('sawt_recent_searches'), recentSearches);
}

// What a search finds, the best first: a name that starts with the words, then
// one that has them, then by how much it's listened to
function find(query) {
  const q = normalize(query.trim());
  const words = q.split(/\s+/).filter(Boolean);
  const has = (n) => words.every((w) => n.includes(w));
  const rank = (s) => { const n = normalize(s); return n.startsWith(q) ? 2 : n.includes(q) ? 1 : 0; };
  const tracks = visible(allTracks.filter((t) => has(searchKey(t))))
    .map((t) => ({ t, a: rank(t.title), b: rank(t.reciterName) }))
    .sort((x, y) => y.a - x.a || y.b - x.b || y.t.listens - x.t.listens).map((x) => x.t);
  const found = reciters.filter((r) => r.count > 0 && has(normalize(r.name))).sort((a, b) => rank(b.name) - rank(a.name) || b.count - a.count);
  const playlists = lib.playlists.filter((p) => normalize(p.name).includes(q));
  const categories = browsableCategories().filter((c) => normalize(c.title).includes(q));
  const suggestions = [...new Set([...found.map((r) => r.name), ...tracks.slice(0, 40).map((t) => t.title)])]
    .sort((a, b) => rank(b) - rank(a)).slice(0, 5);
  return { tracks, reciters: found, playlists, categories, suggestions, empty: !tracks.length && !found.length && !playlists.length && !categories.length };
}

window.openSearchPage = (query = '', show = false) => {
  searchUi.query = query;
  searchUi.shownFor = show ? query : null;
  searchUi.filter = 'all';
  openPage('page-view', () => renderSearchPage());
};

function renderSearchPage() {
  const view = $('page-view');
  const token = newPageToken(view);
  viewScroll['page-view'] = null;
  view.innerHTML = `
    <div class="sp-head">
      <button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button>
      <div class="sp-field">
        <input type="search" class="sp-input" placeholder="ماذا تريد أن تسمع؟" enterkeyhint="search" autocomplete="off" aria-label="البحث" />
        <button class="sp-clear" aria-label="مسح">${icon('close')}</button>
      </div>
    </div>
    <div class="horizontal-scroller sp-filters"></div>
    <div class="sp-body"></div>`;
  const input = view.querySelector('.sp-input');
  const clear = view.querySelector('.sp-clear');
  const body = view.querySelector('.sp-body');
  input.value = searchUi.query;

  const search = (words) => {
    searchUi.query = words;
    searchUi.shownFor = words;
    searchUi.filter = 'all';
    input.value = words;
    input.blur();
    addRecentSearch({ kind: 'query', id: words.trim(), title: words.trim() });
    paint();
  };
  // What opening a result does: a track plays (and its radio after it), the rest open
  const openTrack = (t) => {
    input.blur();
    addRecentSearch({ kind: 'track', id: t.id, title: t.title, subtitle: `مقطع • ${t.reciterName}`, image: t.coverImage });
    playFromList(radioOf(t, 50), 0);
  };
  const openReciter = (r) => { addRecentSearch({ kind: 'reciter', id: r.name, title: r.name, subtitle: 'رادود', image: r.image }); openArtistDetail(r.name); };
  const openCategory = (c) => { addRecentSearch({ kind: 'category', id: c.id, title: c.title, subtitle: 'تصنيف' }); openCategoryDetail(c); };
  const openPlaylist = (pl) => { addRecentSearch({ kind: 'playlist', id: pl.id, title: pl.name, subtitle: 'قائمة تشغيل' }); openPlaylistPage(pl); };

  // A row of the results: a picture, two lines, something at the end
  const row = (art, title, subtitle, onClick, end = []) => {
    const el = document.createElement('div');
    el.className = 'track-item sp-row';
    el.innerHTML = `${art}<div class="track-info"><div class="track-title">${esc(title)}</div><div class="track-artist">${esc(subtitle)}</div></div>`;
    el.append(...end);
    return clickable(el, onClick);
  };
  const catArt = (c) => `<div class="art sp-art" style="background:${c?.color || '#333'}">${icon('music')}</div>`;
  const trackRow = (t) => {
    const like = document.createElement('button');
    const paintLike = () => {
      const on = lib.likes.has(t.id);
      like.className = `icon-btn pv-icon sp-like${on ? ' on' : ''}`;
      like.setAttribute('aria-label', on ? 'في المفضلة' : 'إضافة إلى المفضلة');
      like.innerHTML = icon(on ? 'check' : 'circle-plus');
    };
    paintLike();
    like.onclick = async (e) => { e.stopPropagation(); await toggleLike(t); paintLike(); };
    const more = iconButton('more', 'خيارات', (e) => { e.stopPropagation(); openTrackOptions(t); }, 'icon-btn row-more');
    const el = row(`<div class="art sp-art${npOn(t)}" data-np="${esc(t.id)}"><img src="${esc(thumb(t.coverImage, 56))}" alt="" loading="lazy" />${NP_BARS}</div>`, t.title, `مقطع • ${t.reciterName}`, () => openTrack(t), [more, like]);
    el.dataset.trackId = t.id;
    return el;
  };
  const reciterRow = (r) => row(`<div class="art sp-art round"><img src="${esc(thumb(r.image, 56))}" alt="" loading="lazy" /></div>`, r.name, `رادود • ${tracksCount(r.count)}`, () => openReciter(r), [followButton(r)]);
  const playlistRow = (pl) => row(`<div class="sp-art">${artHtml({ covers: playlistTracks(pl).map((t) => t.coverImage) }, { width: 56 })}</div>`, pl.name, `قائمة تشغيل • ${tracksCount(pl.tracks.length)}`, () => openPlaylist(pl));
  const categoryRow = (c) => row(catArt(c), c.title, 'تصنيف', () => openCategory(c));
  const empty = (text) => { const d = document.createElement('div'); d.className = 'empty-state'; d.textContent = text; return d; };

  const paint = () => {
    const q = searchUi.query;
    clear.style.display = q ? '' : 'none';
    const showResults = !!q.trim() && searchUi.shownFor === q;
    const filters = view.querySelector('.sp-filters');
    filters.replaceChildren(...(showResults ? Object.entries(SEARCH_FILTERS).map(([k, label]) => {
      const b = document.createElement('button');
      b.className = `filter-chip${searchUi.filter === k ? ' active' : ''}`;
      b.textContent = label;
      b.onclick = () => { searchUi.filter = k; paint(); };
      return b;
    }) : []));
    filters.style.display = showResults ? '' : 'none';

    // Nothing typed: what they searched for lately
    if (!q.trim()) {
      if (!recentSearches.length) { body.replaceChildren(empty('ابحث عن مقطع أو رادود أو تصنيف')); return; }
      const head = document.createElement('h2');
      head.className = 'sub-title sp-title';
      head.textContent = 'عمليات البحث الأخيرة';
      const rows = recentSearches.map((r) => {
        const x = iconButton('close', 'إزالة', (e) => { e.stopPropagation(); removeRecentSearch(r); paint(); }, 'icon-btn row-more');
        const art = r.kind === 'query' ? `<div class="art sp-art">${icon('search')}</div>`
          : r.kind === 'category' ? catArt(CATEGORIES.find((c) => c.id === r.id))
          : r.kind === 'playlist' ? `<div class="sp-art">${artHtml({ covers: playlistTracks(lib.playlists.find((p) => p.id === r.id) || { tracks: [] }).map((t) => t.coverImage) }, { width: 56 })}</div>`
          : `<div class="art sp-art${r.kind === 'reciter' ? ' round' : ''}"><img src="${esc(thumb(r.image, 56))}" alt="" loading="lazy" /></div>`;
        return row(art, r.title, r.kind === 'query' ? 'بحث' : r.subtitle, () => {
          if (r.kind === 'query') search(r.title);
          else if (r.kind === 'track') { const t = trackById.get(r.id); if (t) openTrack(t); }
          else if (r.kind === 'reciter') openReciter(reciterByName.get(r.id) || { name: r.id, image: r.image });
          else if (r.kind === 'category') { const c = CATEGORIES.find((x) => x.id === r.id); if (c) openCategory(c); }
          else if (r.kind === 'playlist') { const pl = lib.playlists.find((p) => p.id === r.id); if (pl) openPlaylist(pl); }
        }, [x]);
      });
      const clearAll = document.createElement('div');
      clearAll.className = 'pv-center';
      clearAll.innerHTML = '<button class="pill-btn">مسح عمليات البحث الأخيرة</button>';
      clearAll.firstElementChild.onclick = () => { recentSearches = []; store.set(own('sawt_recent_searches'), []); paint(); };
      body.replaceChildren(head, ...rows, clearAll);
      return;
    }
    // Before the library has come (from a shared track's page): the results once it is in
    if (libraryComing()) {
      const wait = empty('جارٍ تحميل المكتبة، تظهر النتائج بعد لحظات…');
      wait.classList.add('lib-loading');
      wait.insertAdjacentHTML('afterbegin', goldSpinner());
      body.replaceChildren(wait);
      return;
    }
    const f = find(q);
    if (f.empty) { body.replaceChildren(empty(fullyLoaded ? `لم يتم العثور على نتائج لـ «${q}»` : 'لم يتم العثور على نتائج، ما زالت المكتبة تُحمَّل')); return; }
    // Typing: words to search for, and the best matches straight away
    if (!showResults) {
      const all = document.createElement('div');
      all.className = 'sp-all';
      all.innerHTML = `${icon('search')}<span>عرض كل النتائج لـ «${esc(q)}»</span>`;
      clickable(all, () => search(q));
      body.replaceChildren(
        ...f.suggestions.map((s) => { const el = row(`<span class="sp-suggest">${icon('search')}</span>`, s, '', () => search(s)); el.classList.add('sp-suggestion'); return el; }),
        ...f.reciters.slice(0, 2).map(reciterRow),
        ...f.tracks.slice(0, 6).map(trackRow),
        all,
      );
      paintFollowButtons();
      markPlayingRows();
      return;
    }
    // The results, as Spotify lists them
    const k = searchUi.filter;
    const out = [];
    if (k === 'all' || k === 'reciters') out.push(...(k === 'all' ? f.reciters.slice(0, 1) : f.reciters).map(reciterRow));
    if (k === 'all' || k === 'playlists') out.push(...f.playlists.map(playlistRow));
    if (k === 'all' || k === 'tracks') out.push(...f.tracks.slice(0, k === 'all' ? 40 : 200).map(trackRow));
    if (k === 'all' || k === 'categories') out.push(...f.categories.map(categoryRow));
    if (k === 'all') out.push(...f.reciters.slice(1, 12).map(reciterRow));
    body.replaceChildren(...(out.length ? out : [empty('لا توجد نتائج هنا')]));
    paintFollowButtons();
    markPlayingRows();
  };

  let timer;
  input.addEventListener('input', () => {
    searchUi.query = input.value;
    clearTimeout(timer);
    timer = setTimeout(paint, 120);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) search(input.value); });
  clear.onclick = () => { searchUi.query = ''; searchUi.shownFor = null; input.value = ''; paint(); input.focus(); };
  paint();
  // The library come while this is open: the results painted, the field (and the keyboard) kept
  view._libraryPaint = { token, fn: paint };
  if (searchUi.shownFor === null) setTimeout(() => { if (input.isConnected) input.focus(); }, 60);
}

// ═══ Downloads tab ═══════════════════════════════════════════════════════════
// What is saved here to hear with no connection: a gold card with how many
// and how long, the room they take (a gold bar) and the room left, shuffle and
// play; the reciters they come from (tap one to show only theirs); a sort and
// a search; what is downloading now; and liked tracks not downloaded yet (or
// the most listened), to save one by one or all at once
const DOWNLOAD_SORTS = { newest: 'الأحدث', title: 'العنوان', reciter: 'الرادود' };
const downloadsUi = { sort: 'newest', reciter: null, query: '' };

// "245 ميغابايت", "1.2 غيغابايت"
function formatBytes(bytes) {
  if (bytes >= 1e9) return `${oneDecimal(bytes / 1e9)} غيغابايت`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} ميغابايت`;
  return bytes > 0 ? `${Math.max(1, Math.round(bytes / 1e3))} كيلوبايت` : '0 ميغابايت';
}

window.goDownloads = () => { goTab('downloads'); renderTab(); };

function renderDownloadsTab() {
  const box = $('downloads-content');
  const newest = downloadedTracks().reverse();
  const source = { kind: 'downloads', id: '' };
  $('dl-search-btn').style.display = newest.length ? '' : 'none';
  const parts = [];

  if (!newest.length) {
    const empty = document.createElement('div');
    empty.className = 'dl-empty animate-in';
    empty.innerHTML = `
      <div class="dl-empty-ring"><span class="dl-empty-disc">${icon('download')}</span></div>
      <h2>لا توجد تنزيلات بعد</h2>
      <p class="muted">نزّل القصائد التي تحبها لتسمعها في أي مكان، حتى في الطريق أو بدون إنترنت.</p>
      <button class="pill-btn">تصفح القصائد</button>`;
    empty.querySelector('button').onclick = () => goHome();
    parts.push(empty);
  } else {
    // The card: a gold disc, how many and how long, the room they take, shuffle and play
    const card = document.createElement('div');
    card.className = 'dl-card animate-in';
    card.innerHTML = `
      <div class="dl-card-head">
        <span class="dl-disc">${icon('download')}</span>
        <div style="min-width: 0;"><div class="dl-card-title">مكتبتك بلا إنترنت</div>
        <div class="muted dl-card-sub">${tracksCount(newest.length)} • ${totalDuration(newest)}</div></div>
      </div>
      <div class="dl-bar"><span></span></div>
      <div class="dl-room muted"><span class="dl-used">…</span><span class="dl-free"></span></div>
      <div class="dl-card-actions">
        <span class="dl-offline">${icon('wifi-off')} تعمل بدون إنترنت</span>
        <span class="pv-spacer"></span>
      </div>`;
    const shuffle = iconButton('shuffle', 'تشغيل عشوائي', () => toggleShuffle(), `icon-btn pv-icon shuffle-toggle${isShuffle ? ' on' : ''}`);
    card.querySelector('.dl-card-actions').append(shuffle, playAllButton(newest, source));
    // The browser says how much it keeps for this app, and how much more it would
    navigator.storage?.estimate?.().then(({ usage = 0, quota = 0 }) => {
      card.querySelector('.dl-used').textContent = `تستخدم ${formatBytes(usage)}`;
      if (quota) card.querySelector('.dl-free').textContent = `${formatBytes(Math.max(quota - usage, 0))} متاحة`;
      card.querySelector('.dl-bar span').style.width = `${quota ? Math.max((usage / quota) * 100, 2) : 0}%`;
    }).catch(() => {});
    if (!navigator.storage?.estimate) card.querySelector('.dl-used').textContent = '';
    parts.push(card);
  }

  // Downloading now
  const now = [...downloading].map((id) => trackById.get(id)).filter(Boolean);
  if (now.length) {
    const list = document.createElement('div');
    list.className = 'track-list';
    now.forEach((t) => list.appendChild(downloadRow(t, t.reciterName, `<span class="dl-spin">${icon('spinner')}</span>`)));
    parts.push(section('جارٍ التنزيل', list));
  }

  if (newest.length) {
    // The reciters they come from: tap one to show only theirs
    const counts = new Map();
    newest.forEach((t) => counts.set(t.reciterName, (counts.get(t.reciterName) || 0) + 1));
    if (downloadsUi.reciter && !counts.has(downloadsUi.reciter)) downloadsUi.reciter = null;
    if (counts.size > 1) {
      const row = document.createElement('div');
      row.className = 'horizontal-scroller dl-reciters';
      [...counts.entries()].sort((a, b) => b[1] - a[1]).forEach(([name, n]) => {
        const chosen = downloadsUi.reciter === name;
        const el = document.createElement('div');
        el.className = `dl-reciter${chosen ? ' on' : ''}${downloadsUi.reciter && !chosen ? ' dim' : ''}`;
        el.innerHTML = `<span class="dl-reciter-photo"><img src="${esc(thumb(reciterPhoto(name), 76))}" alt="" loading="lazy" /></span>
          <div class="ellipsis dl-reciter-name">${esc(name)}</div><div class="muted dl-reciter-count">${tracksCount(n)}</div>`;
        row.appendChild(clickable(el, () => { downloadsUi.reciter = chosen ? null : name; renderDownloadsTab(); }));
      });
      parts.push(section('حسب الرادود', row));
    }

    // Sort
    const sorts = document.createElement('div');
    sorts.className = 'horizontal-scroller dl-sorts';
    Object.entries(DOWNLOAD_SORTS).forEach(([k, label]) => {
      const b = document.createElement('button');
      b.className = `filter-chip${downloadsUi.sort === k ? ' active' : ''}`;
      b.textContent = label;
      b.onclick = () => { downloadsUi.sort = k; renderDownloadsTab(); };
      sorts.appendChild(b);
    });
    parts.push(sorts);

    // The tracks
    const q = normalize(downloadsUi.query.trim());
    let shown = newest.filter((t) => (!downloadsUi.reciter || t.reciterName === downloadsUi.reciter) && (!q || searchKey(t).includes(q)));
    if (downloadsUi.sort === 'title') shown = [...shown].sort((a, b) => arabicOrder.compare(a.title, b.title));
    if (downloadsUi.sort === 'reciter') shown = [...shown].sort((a, b) => arabicOrder.compare(a.reciterName, b.reciterName) || arabicOrder.compare(a.title, b.title));
    const list = document.createElement('div');
    list.className = 'track-list dl-list';
    if (!shown.length) list.innerHTML = '<div class="empty-state">لا توجد نتائج</div>';
    shown.forEach((t, i) => {
      const more = iconButton('more', 'خيارات', (e) => { e.stopPropagation(); openTrackOptions(t); }, 'icon-btn row-more');
      const row = downloadRow(t, t.reciterName, '', true);
      row.appendChild(more);
      list.appendChild(clickable(row, () => playFromList(shown, i, { source })));
    });
    parts.push(list);
  }

  // Ready to save: their likes not downloaded yet, or else the most listened
  const free = (t) => !lib.downloads.has(t.id) && !downloading.has(t.id) && t.audioUrl;
  const liked = likedTracks().filter(free).slice(0, 8);
  const toSave = liked.length ? liked : popularTracks.filter(free).slice(0, 8);
  if (toSave.length) {
    const s = document.createElement('div');
    s.className = 'section dl-save';
    s.innerHTML = `<div class="cl-suggest-head"><div><h2 class="section-title">${liked.length ? 'من مفضلتك' : 'مقترحة للتنزيل'}</h2>
      <div class="muted" style="font-size: 13px;">${liked.length ? 'مقاطع تحبها ولم تنزّلها بعد' : 'الأكثر استماعاً، لتسمعها في أي مكان'}</div></div>
      <button class="link-btn">تنزيل الكل</button></div>`;
    s.querySelector('.link-btn').onclick = () => downloadAll(toSave);
    const list = document.createElement('div');
    list.className = 'track-list';
    toSave.forEach((t) => {
      const row = downloadRow(t, t.reciterName, '');
      const get = iconButton('download', 'تنزيل', (e) => { e.stopPropagation(); toggleDownload(t); }, 'icon-btn pv-icon dl-get');
      row.appendChild(get);
      list.appendChild(clickable(row, () => playFromList([t], 0)));
    });
    s.appendChild(list);
    parts.push(s);
  }
  box.replaceChildren(...parts);
  markPlayingRows();
}

// A track of this page: its cover, a gold sign when it is on the device, two lines
function downloadRow(t, subtitle, end = '', onDevice = false) {
  const row = document.createElement('div');
  row.className = 'track-item dl-row';
  row.dataset.trackId = t.id;
  row.innerHTML = `
    ${rowCover(t, 56)}
    <div class="track-info"><div class="track-title">${esc(t.title)}</div>
      <div class="track-artist">${onDevice ? `<span class="dl-mark" aria-label="منزّل">${icon('arrow-down')}</span>` : ''}${esc(subtitle)}</div></div>
    ${end}`;
  return row;
}

$('dl-search-btn').onclick = () => {
  const box = $('dl-search');
  const open = box.style.display === 'none';
  box.style.display = open ? '' : 'none';
  if (open) $('dl-search-input').focus();
  else { $('dl-search-input').value = ''; downloadsUi.query = ''; renderDownloadsTab(); }
};
$('dl-search-input').addEventListener('input', (e) => { downloadsUi.query = e.target.value; renderDownloadsTab(); });

// ═══ Library tab (Spotify's "Your Library") ══════════════════════════════════
// Filters, a sort, a grid (or a list) of their collections, the likes and the
// downloads pinned on top
const LIBRARY_FILTERS = { playlists: 'قوائم التشغيل', reciters: 'الرواديد', downloads: 'التنزيلات' };
const libraryUi = { filter: null, sort: 'recent', grid: store.get('sawt_library_grid', true), query: '' };
const playlistTime = (pl) => Number(String(pl.id).match(/\d{10,}/)?.[0] || 0);

function libraryEntries() {
  const all = [
    { key: 'likes', kind: 'likes', title: 'المفضلة', subtitle: `قائمة تشغيل • ${tracksCount(likesCount())}`, art: { likes: true }, pinned: true, time: 2, open: () => openLikesPage() },
    { key: 'downloads', kind: 'downloads', title: 'التنزيلات', subtitle: `${tracksCount(lib.downloads.size)} على الجهاز`, art: { downloads: true }, pinned: true, time: 1, open: () => goDownloads() },
    ...lib.playlists.map((pl) => {
      const tracks = playlistTracks(pl);
      return { key: `p:${pl.id}`, kind: 'playlist', pl, title: pl.name, subtitle: `قائمة تشغيل • ${tracksCount(fullyLoaded ? tracks.length : pl.tracks.length)}`,
        art: { covers: tracks.map((t) => t.coverImage) }, time: playlistTime(pl), open: () => openPlaylistPage(pl) };
    }),
    ...[...lib.follows].map((name, i) => ({ key: `r:${name}`, kind: 'reciter', title: name, subtitle: 'رادود', art: { cover: reciterPhoto(name), round: true }, time: i, open: () => openArtistDetail(name) })),
  ];
  const { filter, query, sort } = libraryUi;
  const q = normalize(query.trim());
  const shown = all.filter((e) => {
    if (filter === 'playlists' && e.kind !== 'likes' && e.kind !== 'playlist') return false;
    if (filter === 'reciters' && e.kind !== 'reciter') return false;
    if (filter === 'downloads' && e.kind !== 'downloads' && !(e.pl?.tracks.length && e.pl.tracks.every((id) => lib.downloads.has(id)))) return false;
    return !q || normalize(e.title).includes(q);
  });
  return shown.sort((a, b) => (!!b.pinned - !!a.pinned) || (sort === 'recent' ? b.time - a.time : arabicOrder.compare(a.title, b.title)));
}

function renderLibrary() {
  // Filters: once one is chosen, an ✕ to go back to all of it
  const chip = (key, active) => {
    const b = document.createElement('button');
    b.className = `filter-chip${active ? ' active' : ''}`;
    b.textContent = LIBRARY_FILTERS[key];
    b.onclick = () => { libraryUi.filter = active ? null : key; renderLibrary(); };
    return b;
  };
  if (libraryUi.filter) {
    const clear = document.createElement('button');
    clear.className = 'filter-clear';
    clear.setAttribute('aria-label', 'كل المكتبة');
    clear.innerHTML = icon('close');
    clear.onclick = () => { libraryUi.filter = null; renderLibrary(); };
    $('lib-filters').replaceChildren(clear, chip(libraryUi.filter, true));
  } else {
    $('lib-filters').replaceChildren(...Object.keys(LIBRARY_FILTERS).map((k) => chip(k, false)));
  }
  $('lib-sort').querySelector('span').textContent = libraryUi.sort === 'recent' ? 'مؤخراً' : 'أبجدياً';
  const layout = $('lib-layout');
  setIcon(layout.querySelector('.ic'), libraryUi.grid ? 'list' : 'grid');
  layout.setAttribute('aria-label', libraryUi.grid ? 'عرض كقائمة' : 'عرض كشبكة');

  const container = $('library-content');
  container.className = libraryUi.grid ? 'lib-grid' : 'lib-list';
  const entries = libraryEntries();
  if (!entries.length) {
    container.innerHTML = `<div class="empty-state">${libraryUi.query.trim() ? 'لا توجد نتائج' : 'لا يوجد شيء هنا بعد'}</div>`;
    return;
  }
  container.replaceChildren(...entries.map((e) => {
    const el = document.createElement('div');
    el.className = libraryUi.grid ? 'lib-tile' : 'lib-row';
    el.innerHTML = `${artHtml(e.art, { width: libraryUi.grid ? 120 : 64 })}
      <div class="lib-text"><div class="lib-title">${esc(e.title)}</div>
      <div class="lib-sub">${e.pinned ? `<span class="lib-pin">${icon('pin', { fill: true })}</span>` : ''}<span class="ellipsis">${libraryUi.grid ? esc(e.subtitle).replace(/ • /g, '<br/>') : esc(e.subtitle)}</span></div></div>`;
    return clickable(el, e.open);
  }));
}

$('lib-sort').onclick = () => { libraryUi.sort = libraryUi.sort === 'recent' ? 'alpha' : 'recent'; renderLibrary(); };
$('lib-layout').onclick = () => { libraryUi.grid = !libraryUi.grid; store.set('sawt_library_grid', libraryUi.grid); renderLibrary(); };
$('lib-search-btn').onclick = () => {
  const box = $('lib-search');
  const open = box.style.display === 'none';
  box.style.display = open ? '' : 'none';
  if (open) $('lib-search-input').focus();
  else { $('lib-search-input').value = ''; libraryUi.query = ''; renderLibrary(); }
};
$('lib-search-input').addEventListener('input', (e) => { libraryUi.query = e.target.value; renderLibrary(); });

// Create: a playlist, or one made from their taste or what they play most
window.openCreateSheet = () => {
  const sheet = $('action-sheet');
  sheet.innerHTML = '<div class="sheet-handle"></div>';
  const makeFrom = (name, tracks) => {
    if (!tracks.length) { toast('استمع إلى بعض المقاطع أولاً ليتعرّف التطبيق على ذوقك'); return; }
    closeOverlayThen(async () => {
      const pl = await createPlaylist(name, tracks.map((t) => t.id));
      openPlaylistPage(pl);
      toast('أُنشئت القائمة');
    });
  };
  const item = (iconName, title, sub, onClick) => {
    const b = document.createElement('button');
    b.className = 'create-item';
    b.innerHTML = `<span class="create-disc">${icon(iconName)}</span><span><b>${esc(title)}</b><span class="muted">${esc(sub)}</span></span>`;
    b.onclick = onClick;
    sheet.appendChild(b);
  };
  item('upload', 'رفع مقاطع صوتية', 'حتى عشرة مقاطع في المرة، بعناوينها وأغلفتها', () => closeOverlayThen(() => openUploadPage()));
  item('music', 'قائمة تشغيل', 'أنشئ قائمة للمقاطع التي تحبها', () => closeOverlayThen(() => promptCreatePlaylist()));
  item('blend', 'مزيج من ذوقك', 'قائمة جاهزة من مقاطع تناسب ذوقك', () => makeFrom('مزيج من ذوقك', madeForYou(30)));
  item('flame', 'الأكثر استماعاً لديك', 'المقاطع التي تكرر الاستماع إليها', () => makeFrom('الأكثر استماعاً لديك', mostPlayed(30)));
  openSheet('action-modal');
};

// ═══ Uploading their own tracks ═══════════════════════════════════════════════
// Up to ten at once, as the phone app's: each file read as it is chosen (its
// title, reciter, cover and length, see uploads.js), shown as a card to check
// and change, then sent with its own progress, two at a time: the audio and
// the cover to the site's storage (/api/upload), the row into audio_library
// under their account. The sent ones are in the library at once.
const MAX_UPLOADS = 10;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
let uploads = [];      // { key, file, mime, title, reciter, category, duration, cover, coverUrl, coverFromFile, fromTags, step, progress, error, trackId, notCopy }
let uploadKey = 0;
let uploadReading = 0; // files being read, before they show
const SENDING = ['waiting', 'uploading', 'saving'];
const uploadBusy = () => uploads.some((u) => SENDING.includes(u.step));
const uploadEditable = (u) => u.step === 'ready' || u.step === 'failed';
const uploadMissing = (u) => (!u.title.trim() && !u.reciter.trim() ? 'أضف العنوان واسم الرادود'
  : !u.title.trim() ? 'أضف عنوان المقطع' : !u.reciter.trim() ? 'أضف اسم الرادود'
    : u.file.size > MAX_UPLOAD_BYTES ? 'الملف أكبر من 100 ميغابايت' : null);
const signedInUser = () => (currentUser && !currentUser.is_anonymous ? currentUser : null);
// Theirs to change: they uploaded it; the site's admin (app_metadata.role, set on the server only) may change any
let isAdmin = false;
const mayEdit = (track) => {
  const me = signedInUser();
  return !!me && (isAdmin || me.app_metadata?.role === 'admin' || (trackById.get(track.id) || track).uploaderId === me.id);
};

// What each typed reciter is to the library (see checkReciter), kept while its reciters stay the same
let reciterChecks = new Map();
let reciterChecksFor = null;
function reciterCheck(typed) {
  if (reciterChecksFor !== reciters) { reciterChecks = new Map(); reciterChecksFor = reciters; }
  const name = String(typed || '').trim();
  if (!reciterChecks.has(name)) reciterChecks.set(name, checkReciter(name, reciters, translateReciterName));
  return reciterChecks.get(name);
}
// The library's track this file likely is, uploaded already: the same reciter's, as long (within
// seconds); null when none, or when they said it is another one (u.notCopy). A song uploaded under
// another name is not a second time (the same check as the phone app's Uploads.inLibrary).
function uploadCopy(u) {
  if (u.notCopy || !uploadEditable(u)) return null;
  const check = reciterCheck(u.reciter);
  const name = check.kind === 'known' ? check.reciters[0].name : u.reciter.trim();
  return copyIn(u.duration, tracksOf(name));
}
// What keeps a card from being sent: what it is missing, a reciter to choose from the library, or that it is there already
const uploadProblem = (u) => uploadMissing(u) || reciterProblem(reciterCheck(u.reciter), u.reciter, u.newReciter)
  || (uploadCopy(u) ? `هذا المقطع في المكتبة باسم «${uploadCopy(u).title}»` : null);

window.openUploadPage = () => openPage('page-view', renderUploadPage);
const onUploadPage = () => navStack.at(-1)?.render === renderUploadPage;
// The page's parts, while it is the one drawn (it is drawn before it is on the stack)
const uploadBody = () => $('page-view').querySelector(':scope > .up-body');

function renderUploadPage() {
  const view = $('page-view');
  newPageToken(view);
  view.style.removeProperty('--tint');
  viewScroll['page-view'] = null;
  view.innerHTML = `
    <header class="page-header pv-plain up-head">
      <button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button>
      <h1 class="search-header" style="flex: 1;">رفع مقاطع</h1>
      <span class="up-count"></span>
    </header>
    <div class="up-body"></div>
    <div class="up-bar"></div>
    <input type="file" class="up-files" accept="audio/*" multiple hidden />
    <input type="file" class="up-cover-file" accept="image/*" hidden />`;
  const files = view.querySelector('.up-files');
  files.onchange = () => { addUploads([...files.files]); files.value = ''; };
  const coverInput = view.querySelector('.up-cover-file');
  coverInput.onchange = async () => {
    const u = uploads.find((x) => x.key === Number(coverInput.dataset.key));
    const file = coverInput.files[0];
    coverInput.value = '';
    if (!u || !file) return;
    const cover = await shrinkCover(file);
    if (!cover) { toast('تعذّرت قراءة الصورة'); return; }
    setUploadCover(u, cover, false);
    paintUpload(u);
  };
  uploads.forEach((u) => { u.el = null; });
  paintUploadPage();
}

const pickUploadFiles = () => $('page-view').querySelector('.up-files')?.click();

async function addUploads(files) {
  const fresh = files.filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i.test(f.name));
  const room = Math.max(0, MAX_UPLOADS - uploads.length - uploadReading);
  const taken = fresh.slice(0, room);
  if (fresh.length > taken.length) toast(`تُرفع عشرة مقاطع في المرة الواحدة، لم يُضف منها ${fresh.length - taken.length}`);
  if (fresh.length < files.length) toast('اختر ملفات صوتية فقط');
  uploadReading += taken.length;
  paintUploadPage();
  for (const file of taken) {
    const item = await readUpload(file).catch(() => null);
    uploadReading--;
    if (item) uploads.push(item);
    else toast(`تعذّرت قراءة «${file.name}»`);
    paintUploadPage();
  }
}

// The file's tags, cover and length, and what is guessed from them
async function readUpload(file) {
  const [tags, length] = await Promise.all([readTags(file), readDuration(file)]);
  const g = guessUpload(file.name, fixTag(tags.title), fixTag(tags.artist) || fixTag(tags.albumArtist), fixTag(tags.album), fixTag(tags.genre), reciters, translateReciterName);
  const item = {
    key: ++uploadKey, file, mime: file.type.startsWith('audio/') ? file.type : 'audio/mpeg',
    title: g.title, reciter: g.reciter, category: g.category, duration: length,
    cover: null, coverUrl: null, coverFromFile: false, fromTags: g.fromTags, step: 'ready', progress: 0, error: null, trackId: null,
  };
  if (tags.cover?.bytes?.length) {
    const cover = await shrinkCover(new Blob([tags.cover.bytes], { type: tags.cover.mime }));
    if (cover) setUploadCover(item, cover, true);
  }
  return item;
}

function setUploadCover(u, cover, fromFile) {
  if (u.coverUrl) URL.revokeObjectURL(u.coverUrl);
  u.cover = cover;
  if (u.stored) u.stored.cover = null; // a new cover: the one sent before is not it
  u.coverUrl = URL.createObjectURL(cover);
  u.coverFromFile = fromFile;
}

function removeUpload(u) {
  if (!uploadEditable(u) && u.step !== 'done') return;
  if (u.coverUrl) URL.revokeObjectURL(u.coverUrl);
  u.stored = null;
  uploads = uploads.filter((x) => x !== u);
  u.el?.remove();
  paintUploadPage();
}

// The page: before any file, what it does and the button that picks them;
// then the cards, the files being read, "add more", and the bar at the bottom
function paintUploadPage() {
  const body = uploadBody();
  if (!body) return;
  const view = $('page-view');
  view.querySelector('.up-count').textContent = uploads.length ? `${uploads.length} / ${MAX_UPLOADS}` : '';
  view.querySelector('.up-count').style.display = uploads.length ? '' : 'none';
  if (!uploads.length && !uploadReading) {
    body.innerHTML = `
      <div class="up-pick">
        <div class="up-pick-disc">${icon('cloud-upload')}</div>
        <h2>ارفع مقاطعك الصوتية</h2>
        <p class="muted">اختر حتى عشرة مقاطع في المرة الواحدة</p>
        <ul>
          <li>${icon('sparkles')} يقرأ عنوان المقطع واسم الرادود من الملف نفسه</li>
          <li>${icon('sparkles')} ويأخذ صورة الغلاف المدمجة فيه</li>
          <li>${icon('sparkles')} ويقترح التصنيف من كلمات العنوان</li>
          <li>${icon('sparkles')} ويكتب اسم الرادود كما هو في المكتبة</li>
        </ul>
        <button class="up-gold">${icon('upload')} اختيار المقاطع</button>
        ${signedInUser() ? '' : '<p class="muted up-pick-note">ستحتاج إلى تسجيل الدخول قبل الرفع</p>'}
      </div>`;
    body.querySelector('.up-pick').onclick = pickUploadFiles;
    view.querySelector('.up-bar').innerHTML = '';
    return;
  }
  if (body.querySelector('.up-pick') || !body.querySelector('.up-cards')) {
    body.innerHTML = '<div class="up-note"></div><div class="up-cards"></div><div class="up-reading"></div><button class="up-more"></button>';
    body.querySelector('.up-more').onclick = pickUploadFiles;
  }
  // What was read; and, when one reciter is known, the same for the rest
  const known = [...new Set(uploads.map((u) => u.reciter.trim()).filter(Boolean))];
  const without = uploads.filter((u) => uploadEditable(u) && !u.reciter.trim()).length;
  const note = body.querySelector('.up-note');
  note.innerHTML = `<div class="up-smart">${icon('sparkles')}<span>قرأ التطبيق العناوين والرواديد والأغلفة من الملفات، راجعها قبل الرفع</span></div>
    ${known.length === 1 && without > 0 && uploads.length > 1 ? `<button class="up-all">${icon('user')} «${esc(known[0])}» لبقية المقاطع</button>` : ''}`;
  note.querySelector('.up-all')?.addEventListener('click', () => {
    uploads.forEach((u) => { if (uploadEditable(u) && !u.reciter.trim()) { u.reciter = known[0]; u.el = null; } });
    paintUploadPage();
  });
  const cards = body.querySelector('.up-cards');
  uploads.forEach((u) => {
    if (!u.el || !cards.contains(u.el)) {
      const old = u.el;
      u.el = uploadCard(u);
      if (old?.parentNode === cards) old.replaceWith(u.el); else cards.appendChild(u.el);
    }
    paintUpload(u);
  });
  body.querySelector('.up-reading').innerHTML = uploadReading
    ? `<div class="up-reading-row">${icon('spinner')}<span>${uploadReading === 1 ? 'جارٍ قراءة الملف…' : `جارٍ قراءة ${countWord(uploadReading)}…`}</span></div>` : '';
  const room = MAX_UPLOADS - uploads.length - uploadReading;
  const more = body.querySelector('.up-more');
  more.style.display = room > 0 && !uploadBusy() && !uploads.some((u) => u.step === 'done') ? '' : 'none';
  more.innerHTML = `${icon('plus')} إضافة مقاطع أخرى <span class="muted">(يتبقى ${room})</span>`;
  paintUploadBar();
}

// One track: its cover, title and reciter to change, its category, and how its sending goes
function uploadCard(u) {
  const card = document.createElement('div');
  card.className = 'up-card';
  card.innerHTML = `
    <div class="up-row">
      <button class="up-cover" aria-label="تغيير الغلاف"></button>
      <div class="up-fields">
        <div class="up-line">
          <input class="up-input up-title" placeholder="عنوان المقطع" maxlength="200" />
          <button class="icon-btn up-remove" aria-label="إزالة">${icon('close')}</button>
        </div>
        <input class="up-input up-reciter" placeholder="اسم الرادود" maxlength="100" />
        <div class="up-suggest"></div>
        <div class="up-meta"></div>
      </div>
    </div>
    <div class="up-cats horizontal-scroller"></div>
    <div class="up-status"></div>`;
  const title = card.querySelector('.up-title');
  const reciter = card.querySelector('.up-reciter');
  title.value = u.title;
  reciter.value = u.reciter;
  title.oninput = () => { u.title = title.value; paintUpload(u); paintUploadBar(); };
  reciter.oninput = () => { u.reciter = reciter.value; paintUpload(u); paintSuggestions(u); paintUploadBar(); };
  card.querySelector('.up-remove').onclick = () => removeUpload(u);
  card.querySelector('.up-cover').onclick = () => {
    if (!uploadEditable(u)) { if (u.trackId) openTrackById(u.trackId); return; }
    const input = $('page-view').querySelector('.up-cover-file');
    input.dataset.key = u.key;
    input.click();
  };
  const cats = card.querySelector('.up-cats');
  CATEGORIES.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'filter-chip up-cat';
    b.dataset.cat = c.id;
    b.textContent = c.title;
    b.onclick = () => { u.category = c.id; paintUpload(u); };
    cats.appendChild(b);
  });
  paintSuggestions(u, card);
  return card;
}

// Under a card's reciter: what the name is to the library (see paintReciterChoice)
function paintSuggestions(u, card = u.el) {
  const box = card?.querySelector('.up-suggest');
  if (!box) return;
  if (!uploadEditable(u)) { box.innerHTML = ''; return; }
  paintReciterChoice(box, u.reciter, u.newReciter, {
    onPick: (name) => {
      u.reciter = name;
      card.querySelector('.up-reciter').value = name;
      paintSuggestions(u);
      paintUploadPage();
    },
    onNew: () => { u.newReciter = u.reciter.trim(); paintSuggestions(u); paintUpload(u); paintUploadBar(); },
  });
}

// What the typed reciter is to the library, so one reciter never gets a second
// page: the same one written otherwise (to choose), ones like it (choose one,
// or say it is someone new), the library's names holding what is typed so
// far, or a new reciter, whose page the library will make
function paintReciterChoice(box, typed, newReciter, { onPick, onNew }) {
  const name = String(typed || '').trim();
  const check = reciterCheck(name);
  const line = (ic, text, cls = '') => `<div class="up-line-msg ${cls}">${icon(ic)}<span>${esc(text)}</span></div>`;
  const chips = (list, withNew = false) => `<div class="up-suggest-chips">${list.map((r) => `<button class="up-chip" data-name="${esc(r.name)}"><img src="${esc(thumb(r.image, 24))}" alt="" />${esc(r.name)}</button>`).join('')}${withNew ? '<button class="up-chip up-chip-new">لا، رادود جديد</button>' : ''}</div>`;
  const fresh = line('plus', 'رادود جديد، ستُنشأ له صفحة في المكتبة');
  let html = '';
  if (check.kind === 'known') html = line('check', 'من رواديد المكتبة', 'good');
  else if (check.kind === 'same') html = line('circle-x', check.reciters.length === 1 ? 'هذا الرادود موجود في المكتبة، اختره:' : 'هذا الرادود موجود في المكتبة، اختر اسمه:', 'bad') + chips(check.reciters);
  else if (check.kind === 'like') html = newReciter === name ? chips(check.reciters) + fresh : line('sparkles', 'هل تقصد أحد رواديد المكتبة؟', 'bad') + chips(check.reciters, true);
  else if (check.kind === 'new') {
    const hints = reciterSuggestions(name, reciters);
    html = (hints.length ? chips(hints) : '') + fresh;
  }
  box.innerHTML = html;
  box.querySelectorAll('.up-chip[data-name]').forEach((b) => { b.onclick = () => onPick(b.dataset.name); });
  box.querySelector('.up-chip-new')?.addEventListener('click', onNew);
}

function paintUpload(u) {
  const card = u.el;
  if (!card) return;
  const editable = uploadEditable(u);
  const done = u.step === 'done';
  card.classList.toggle('done', done);
  card.querySelectorAll('.up-input').forEach((i) => { i.disabled = !editable; });
  card.querySelector('.up-title').classList.toggle('empty', editable && !u.title.trim());
  card.querySelector('.up-reciter').classList.toggle('empty', editable && (!u.reciter.trim() || !!reciterProblem(reciterCheck(u.reciter), u.reciter, u.newReciter)));
  card.querySelector('.up-remove').style.display = editable || done ? '' : 'none';
  // The cover: the file's own, one they chose, or the reciter's photo (used when there is none)
  const photo = reciterByName.get(u.reciter.trim());
  const cover = card.querySelector('.up-cover');
  cover.innerHTML = u.coverUrl ? `<img src="${u.coverUrl}" alt="" />`
    : photo?.hasPhoto ? `<img src="${esc(thumb(photo.image, 88))}" alt="" /><span class="up-cover-tag">صورة الرادود</span>`
      : `${icon('image-plus')}<span>أضف غلافاً</span>`;
  if (editable && (u.coverUrl || photo?.hasPhoto)) cover.insertAdjacentHTML('beforeend', `<span class="up-camera">${icon('camera')}</span>`);
  const parts = [u.duration !== '0:00' ? u.duration : '', `${(u.file.size / 1048576).toFixed(1)} ميغا`].filter(Boolean);
  card.querySelector('.up-meta').innerHTML = `<span>${parts.join(' • ')}</span>${u.fromTags || u.coverFromFile ? `<span class="up-from">${icon('sparkles')} من بيانات الملف</span>` : ''}`;
  card.querySelector('.up-cats').style.display = editable ? '' : 'none';
  card.querySelectorAll('.up-cat').forEach((b) => b.classList.toggle('active', b.dataset.cat === u.category));
  const status = card.querySelector('.up-status');
  const missing = uploadMissing(u);
  const copy = uploadCopy(u);
  if (u.step === 'ready' && !missing && copy) {
    // It seems to be in the library already: not sent until they look, or say it is another one
    const length = copy.duration ? ` (${copy.duration})` : '';
    status.innerHTML = `<div class="up-line-msg bad">${icon('copy')} <span style="flex: 1;">يبدو أنه في المكتبة: «${esc(copy.title)}»${esc(length)}</span><button class="link-btn up-copy-open">افتحه</button><button class="link-btn up-copy-not">ليس هو، ارفعه</button></div>`;
    status.querySelector('.up-copy-open').onclick = () => openTrackById(copy.id);
    status.querySelector('.up-copy-not').onclick = () => { u.notCopy = true; paintUpload(u); paintUploadBar(); };
  } else if (u.step === 'ready') status.innerHTML = missing ? `<div class="up-line-msg bad">${icon('circle-x')} ${esc(missing)}</div>` : '';
  else if (u.step === 'waiting') status.innerHTML = `<div class="up-line-msg">${icon('clock')} في الانتظار…</div>`;
  else if (u.step === 'uploading' || u.step === 'saving') {
    status.innerHTML = `<div class="up-progress"><span style="width: ${Math.max(2, Math.round(u.progress * 100))}%"></span></div>
      <div class="up-line-msg">${u.step === 'saving' ? 'جارٍ الحفظ في المكتبة…' : `جارٍ الرفع ${Math.round(u.progress * 100)}%`}</div>`;
  } else if (done) {
    status.innerHTML = `<div class="up-line-msg good">${icon('check')} <span style="flex: 1;">تم الرفع، وهو الآن في المكتبة</span>${u.trackId ? '<button class="link-btn up-edit">تعديل</button><button class="link-btn up-open">فتح</button>' : ''}</div>`;
    status.querySelector('.up-open')?.addEventListener('click', () => openTrackById(u.trackId));
    status.querySelector('.up-edit')?.addEventListener('click', () => openEditTrack(u.trackId));
  } else {
    status.innerHTML = `<div class="up-line-msg bad">${icon('circle-x')} <span style="flex: 1;">${esc(u.error || 'تعذّر الرفع')}</span><button class="link-btn up-retry">إعادة المحاولة</button></div>`;
    status.querySelector('.up-retry').onclick = () => startUploads();
  }
}
// Not in the library on this device (deleted, or not loaded yet): say so, not nothing
const openTrackById = (id) => {
  const t = trackById.get(String(id));
  if (t) openTrackDetail(t);
  else toast('تعذّر فتح المقطع، ربما حُذف أو لم يُحمَّل بعد');
};

// At the bottom: send them (or sign in first), how the sending goes, or what next once all are sent
function paintUploadBar() {
  if (!uploadBody()) return;
  const bar = $('page-view').querySelector('.up-bar');
  const sent = uploads.filter((u) => u.step === 'done');
  const ready = uploads.filter((u) => uploadEditable(u) && !uploadProblem(u)).length;
  if (uploadBusy()) {
    const going = uploads.filter((u) => SENDING.includes(u.step)).length;
    bar.innerHTML = `<div class="up-bar-busy">${icon('spinner')}<span>جارٍ رفع ${countWord(going + sent.length)}… تم ${sent.length}</span></div>`;
  } else if (sent.length && !ready) {
    bar.innerHTML = '<div class="up-bar-pair"><button class="up-plain">رفع مقاطع أخرى</button><button class="up-gold">عرض المقاطع</button></div>';
    bar.querySelector('.up-plain').onclick = () => { uploads.forEach((u) => u.coverUrl && URL.revokeObjectURL(u.coverUrl)); uploads = []; paintUploadPage(); };
    bar.querySelector('.up-gold').onclick = () => openListPage('مقاطعك المرفوعة', sent.map((u) => trackById.get(String(u.trackId))).filter(Boolean));
  } else if (!signedInUser()) {
    bar.innerHTML = '<button class="up-gold">سجّل الدخول لرفع المقاطع</button>';
    bar.querySelector('button').onclick = () => askSignIn({ kind: 'upload' });
  } else if (!ready) {
    bar.innerHTML = '<div class="up-bar-off">أكمل بيانات المقاطع للرفع</div>';
  } else {
    bar.innerHTML = `<button class="up-gold">${icon('upload')} رفع ${countWord(ready)}</button>`;
    bar.querySelector('button').onclick = () => startUploads();
  }
}

// Sends every track ready to go, two at a time
async function startUploads() {
  if (uploadBusy()) return;
  const todo = uploads.filter((u) => uploadEditable(u) && !uploadProblem(u));
  if (!todo.length) return;
  todo.forEach((u) => { u.step = 'waiting'; u.progress = 0; u.error = null; paintUpload(u); });
  paintUploadPage();
  const queue = todo.slice();
  const rows = [];
  const worker = async () => {
    while (queue.length) {
      const row = await sendUpload(queue.shift());
      if (row) rows.push(row);
    }
  };
  await Promise.all([worker(), worker()]);
  if (rows.length) {
    // In the library at once: on top of the newest
    const fresh = rows.map(mapTrack);
    allTracks = [...new Set([...fresh, ...allTracks])];
    buildReciters(reciterRows);
    dataVersion++;
    toast(rows.length === todo.length ? `تم رفع ${countWord(rows.length)}` : `رُفع ${rows.length} من ${todo.length}، ويمكنك إعادة محاولة الباقي`);
  }
  paintUploadPage();
}

// What a card's files became in the site's storage on an earlier try (its audio,
// its cover): trying again after the saving failed sends only what is missing,
// not the same file a second time (a copy no track would point to). Kept for
// that file and that cover only, as long as the card is there to try again (the
// upload page closed and opened again too); forgotten once saved, or with the card
const storedFor = (u) => (u.stored?.file === u.file ? u.stored : (u.stored = { file: u.file }));

// A token for the site's storage: the client renews it itself when it is about
// to end (getSession), so each step asks for it afresh; none, they are signed out
async function uploadToken() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('انتهت الجلسة، سجّل الدخول مجدداً');
  return session.access_token;
}
// One file to the storage; turned back as signed out (401) on a long way, once more with a renewed token
async function storeWithToken(kind, ext, body, type, onProgress) {
  try {
    return await storeUpload(kind, ext, body, type, await uploadToken(), onProgress);
  } catch (err) {
    if (err.status !== 401) throw err;
    const { data } = await supabase.auth.refreshSession();
    if (!data?.session) throw err;
    return storeUpload(kind, ext, body, type, data.session.access_token, onProgress);
  }
}

async function sendUpload(u) {
  const step = (name, progress, error = null) => { u.step = name; u.progress = progress; u.error = error; paintUpload(u); paintUploadBar(); };
  try {
    step('uploading', 0.01);
    const user = signedInUser();
    if (!user) throw new Error('انتهت الجلسة، سجّل الدخول مجدداً');
    await uploadToken();
    const ext = extFor(u.file.name, u.mime);
    // The audio is most of the way; the cover and the saving the rest
    const audioShare = u.cover ? 0.86 : 0.92;
    const stored = storedFor(u);
    if (!stored.audio) stored.audio = await storeWithToken('audio', ext, u.file, u.mime, (p) => { u.progress = Math.max(u.progress, p * audioShare); paintUpload(u); });
    else { u.progress = audioShare; paintUpload(u); }
    if (u.cover && stored.cover?.blob !== u.cover) {
      const url = await storeWithToken('image', 'jpg', u.cover, 'image/jpeg', (p) => { u.progress = audioShare + p * (0.94 - audioShare); paintUpload(u); });
      stored.cover = { blob: u.cover, url };
      await storeSmallCopy(u.cover, url, await uploadToken());
    }
    const audioUrl = stored.audio;
    const coverUrl = u.cover ? stored.cover.url : null;
    step('saving', 0.96);
    // The database's requests carry the session themselves: still there (renewed if it was ending)?
    await uploadToken();
    const title = u.title.trim();
    const reciter = u.reciter.trim();
    const photo = reciterByName.get(reciter);
    // On the reciter's page from the start when they are in the reciters table
    const reciterId = reciterIdFor(reciter, reciterByName);
    const { data, error } = await supabase.from('audio_library').insert([{
      file_name: `${reciter} - ${title}.${ext}`,
      title,
      reciter_name: reciter,
      ...(reciterId ? { reciter_id: reciterId } : {}),
      file_url: audioUrl,
      // No cover of its own: the reciter's photo, else none (shown as the microphone)
      image_url: coverUrl || (photo?.hasPhoto ? photo.image : ''),
      user_id: user.id,
      duration: u.duration,
      status: 'public',
      category: dbCategory(u.category),
    }]).select(TRACK_COLUMNS);
    if (error || !data?.[0]) throw new Error('رُفع الملف لكن تعذّر حفظه في المكتبة');
    u.stored = null; // saved: nothing to keep
    u.trackId = String(data[0].id);
    step('done', 1);
    return data[0];
  } catch (err) {
    step('failed', 0, err.message || 'تعذّر الرفع، تأكد من اتصالك وحاول مجدداً');
    return null;
  }
}

// POST /api/upload: the file into the site's storage, its public address back (with the share sent so far).
// Given up when nothing has moved for UPLOAD_STALL_MS (a dropped or crawling connection),
// and after UPLOAD_MAX_MS whatever happens: the card then says why and can be sent again.
// A failure carries the answer's status (401: the token, see storeWithToken)
const UPLOAD_STALL_MS = 60 * 1000;
const UPLOAD_MAX_MS = 60 * 60 * 1000;
const UPLOAD_STALLED = 'توقف الرفع بسبب انقطاع الاتصال أو بطئه، تحقق من اتصالك وحاول مجدداً';
function storeUpload(kind, ext, body, type, token, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let stall = 0;
    let stalled = false;
    const watch = () => { clearTimeout(stall); stall = setTimeout(() => { stalled = true; xhr.abort(); }, UPLOAD_STALL_MS); };
    const fail = (message, status = 0) => { clearTimeout(stall); reject(Object.assign(new Error(message), { status })); };
    xhr.open('POST', `${SITE_URL}/api/upload?kind=${kind}&ext=${encodeURIComponent(ext)}`);
    xhr.timeout = UPLOAD_MAX_MS;
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', type);
    xhr.upload.onprogress = (e) => { watch(); if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.upload.onload = watch; // all sent: the answer has as long again to come
    xhr.onload = () => {
      clearTimeout(stall);
      let url = null;
      try { url = JSON.parse(xhr.responseText).url; } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && url) { resolve(url); return; }
      fail({
        401: 'انتهت الجلسة، سجّل الدخول مجدداً',
        403: 'حسابات الضيوف لا تستطيع الرفع، أنشئ حساباً أولاً',
        413: 'الملف كبير جداً',
        415: 'نوع الملف غير مدعوم',
        429: 'بلغت الحد اليومي للرفع، حاول مجدداً غداً',
      }[xhr.status] || `تعذّر الرفع (${xhr.status})`, xhr.status);
    };
    xhr.onerror = () => fail('تعذّر الرفع، تأكد من اتصالك وحاول مجدداً');
    xhr.ontimeout = () => fail(UPLOAD_STALLED);
    xhr.onabort = () => fail(stalled ? UPLOAD_STALLED : 'أُلغي الرفع');
    watch();
    xhr.send(body);
  });
}

// The 640 copy of a cover just stored (see src/cover_sizes.js: shorter side
// 640 px; WebP, or JPEG where the browser can't write WebP), sent beside it
// (the website's /api/thumbs) before the track is saved, so it is there
// before anyone sees the track. Nothing is lost when it fails: the website
// makes the missing ones every three hours.
async function storeSmallCopy(image, coverUrl, token) {
  try {
    const bitmap = await createImageBitmap(image);
    const scale = Math.min(1, SMALL_PX / Math.min(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const encode = (type, quality) => new Promise((done) => canvas.toBlob(done, type, quality));
    let small = await encode('image/webp', 0.82);
    if (!small || small.type !== 'image/webp') small = await encode('image/jpeg', 0.85);
    if (!small) return;
    await fetch(`${SITE_URL}/api/thumbs?for=${encodeURIComponent(new URL(coverUrl).href)}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': small.type },
      body: small,
    });
  } catch { /* made by the website later */ }
}

// ═══ Changing a track they uploaded ═══════════════════════════════════════════
// Its cover, title, reciter (the library's own when it has them, as on the
// upload cards), category and lyrics; saved through the website's
// /api/update-track (it checks the track is theirs) and shown at once.
let editDraft = null; // what they changed so far, kept while the page is open (it is redrawn on coming back)

window.openEditTrack = (id) => {
  const render = () => renderEditTrack(String(id));
  render.editId = String(id);
  openPage('page-view', render);
};
const onEditPage = (id) => navStack.at(-1)?.render?.editId === id;

function renderEditTrack(id) {
  const view = $('page-view');
  const token = newPageToken(view);
  view.style.removeProperty('--tint');
  viewScroll['page-view'] = null;
  const t = trackById.get(id);
  const me = signedInUser();
  const head = (save) => `
    <header class="page-header pv-plain up-head">
      <button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button>
      <h1 class="search-header" style="flex: 1;">تعديل المقطع</h1>
      ${save ? '<button class="ed-pill ed-save-top">حفظ</button>' : ''}
    </header>`;
  const blocked = !t ? 'هذا المقطع غير متوفر' : !me ? 'سجّل الدخول لتعديل مقاطعك'
    : !mayEdit(t) ? 'لا يمكنك تعديل هذا المقطع، فهو ليس من رفعك' : null;
  if (blocked) {
    view.innerHTML = `${head(false)}<div class="empty-state">${esc(blocked)}</div>${t && !me ? '<div class="pv-center"><button class="pill-btn ed-signin">تسجيل الدخول</button></div>' : ''}`;
    view.querySelector('.ed-signin')?.addEventListener('click', () => askSignIn({ kind: 'edit', id }));
    return;
  }
  const startCat = categoryOf(t)?.id || null;
  if (editDraft?.id !== id) {
    const lyrics = t.detailed ? t.lyrics || '' : null;
    editDraft = { id, title: t.rawTitle || t.title, reciter: t.reciterName, newReciter: null, category: startCat, album: t.album || '', lyrics, savedLyrics: lyrics, cover: null, coverUrl: null, saving: false, error: null, lyricsFailed: false };
  }
  const d = editDraft;
  view.innerHTML = `${head(true)}
    <div class="ed-body">
      <button class="ed-cover" aria-label="تغيير الغلاف"><img alt="" /><span class="ed-cover-tag">${icon('camera')} تغيير الغلاف</span></button>
      <label class="ed-label">عنوان المقطع</label>
      <input class="up-input up-title ed-title" maxlength="300" placeholder="عنوان المقطع" />
      <label class="ed-label">الرادود</label>
      <input class="up-input ed-reciter" maxlength="200" placeholder="اسم الرادود" />
      <div class="up-suggest ed-suggest"></div>
      <label class="ed-label">الألبوم</label>
      <input class="up-input ed-album" maxlength="300" placeholder="اسم الألبوم أو الإصدار (اختياري)" />
      <label class="ed-label">التصنيف</label>
      <div class="up-cats ed-cats horizontal-scroller"></div>
      <label class="ed-label">الكلمات</label>
      <textarea class="ed-lyrics" rows="8"></textarea>
      <div class="ed-msg"></div>
      <button class="up-gold ed-save"></button>
    </div>
    <input type="file" class="ed-cover-file" accept="image/*" hidden />`;
  const q = (sel) => view.querySelector(sel);
  const img = q('.ed-cover img');
  img.src = d.coverUrl || thumb(t.coverImage, 176);
  const fileInput = q('.ed-cover-file');
  q('.ed-cover').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    const cover = await shrinkCover(file);
    if (!cover) { toast('تعذّرت قراءة الصورة'); return; }
    if (d.coverUrl) URL.revokeObjectURL(d.coverUrl);
    d.cover = cover;
    d.coverUrl = URL.createObjectURL(cover);
    if (view._token === token) { img.src = d.coverUrl; paint(); }
  };
  const titleIn = q('.ed-title');
  const reciterIn = q('.ed-reciter');
  const lyricsIn = q('.ed-lyrics');
  titleIn.value = d.title;
  reciterIn.value = d.reciter;
  titleIn.oninput = () => { d.title = titleIn.value; paint(); };
  const albumIn = q('.ed-album');
  albumIn.value = d.album;
  albumIn.oninput = () => { d.album = albumIn.value; paint(); };
  reciterIn.oninput = () => { d.reciter = reciterIn.value; paint(); };
  lyricsIn.oninput = () => { d.lyrics = lyricsIn.value; paint(); };
  const cats = q('.ed-cats');
  CATEGORIES.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'filter-chip up-cat';
    b.dataset.cat = c.id;
    b.textContent = c.title;
    b.onclick = () => { d.category = c.id; paint(); };
    cats.appendChild(b);
  });
  const paintLyrics = () => {
    lyricsIn.disabled = d.lyrics === null;
    lyricsIn.placeholder = d.lyrics !== null ? 'اكتب كلمات القصيدة هنا (اختياري)' : d.lyricsFailed ? 'تعذّر تحميل الكلمات، يمكنك تعديل الباقي' : 'جارٍ تحميل الكلمات…';
    if (d.lyrics !== null && lyricsIn.value !== d.lyrics) lyricsIn.value = d.lyrics;
  };
  paintLyrics();
  if (d.lyrics === null) {
    loadDetails(t).then(() => {
      if (editDraft !== d) return;
      if (t.detailed) {
        d.savedLyrics = t.lyrics || '';
        if (d.lyrics === null) d.lyrics = d.savedLyrics;
      } else {
        d.lyricsFailed = true;
      }
      if (view._token === token) { paintLyrics(); paint(); }
    });
  }

  const state = () => {
    const name = d.reciter.trim();
    const reciterChanged = name !== t.reciterName;
    // A reciter changed must be the library's own when it has them (no second page for one reciter)
    const reciterIssue = reciterChanged ? reciterProblem(reciterCheck(d.reciter), d.reciter, d.newReciter) : null;
    const lyricsChanged = d.lyrics !== null && d.savedLyrics !== null && d.lyrics.trim() !== d.savedLyrics.trim();
    const albumChanged = d.album.trim() !== (t.album || '');
    const changed = d.title.trim() !== t.title || reciterChanged || d.category !== startCat || albumChanged || lyricsChanged || !!d.cover;
    const problem = !d.title.trim() ? 'أضف عنوان المقطع' : !name ? 'أضف اسم الرادود' : reciterIssue;
    return { name, reciterChanged, reciterIssue, albumChanged, lyricsChanged, changed, problem, can: changed && !problem && !d.saving };
  };
  function paint() {
    if (view._token !== token) return;
    const s = state();
    titleIn.classList.toggle('empty', !d.title.trim());
    reciterIn.classList.toggle('empty', !s.name || !!s.reciterIssue);
    const box = q('.ed-suggest');
    if (s.reciterChanged) {
      paintReciterChoice(box, d.reciter, d.newReciter, {
        onPick: (name) => { d.reciter = name; reciterIn.value = name; paint(); },
        onNew: () => { d.newReciter = d.reciter.trim(); paint(); },
      });
    } else {
      box.innerHTML = '';
    }
    cats.querySelectorAll('.up-cat').forEach((b) => b.classList.toggle('active', b.dataset.cat === d.category));
    const msg = d.error || (s.changed ? s.problem : null);
    q('.ed-msg').innerHTML = msg ? `<div class="up-line-msg bad">${icon('circle-x')}<span>${esc(msg)}</span></div>` : '';
    const save = q('.ed-save');
    save.disabled = !s.can;
    save.innerHTML = d.saving ? `${icon('spinner')} جارٍ الحفظ…` : s.changed ? 'حفظ التعديلات' : 'لا تعديلات بعد';
    save.classList.toggle('saving', d.saving);
    q('.ed-save-top').disabled = !s.can;
  }
  const save = async () => {
    const s = state();
    if (!s.can) return;
    d.saving = true;
    d.error = null;
    paint();
    try {
      const row = await saveTrackEdit(t, {
        title: d.title,
        reciter: d.reciter,
        category: d.category !== startCat ? d.category : null,
        album: s.albumChanged ? d.album : null,
        lyrics: s.lyricsChanged ? d.lyrics : null,
        cover: d.cover,
      });
      if (row) {
        mapTrack(row);
        allTracks = [...allTracks]; // the indexes built from the list (a reciter's tracks...) are made again
        buildReciters(reciterRows);
        dataVersion++;
      }
      if (s.lyricsChanged) forgetSynced(t);
      if (d.coverUrl) URL.revokeObjectURL(d.coverUrl);
      editDraft = null;
      toast('تم حفظ التعديلات');
      if (onEditPage(id)) history.back();
    } catch (err) {
      d.saving = false;
      d.error = err.message || 'تعذّر الحفظ، تأكد من اتصالك وحاول مجدداً';
      paint();
    }
  };
  q('.ed-save').onclick = save;
  q('.ed-save-top').onclick = save;
  paint();
}

// POST /api/update-track: only what changed (null: left as it was); the saved row back
async function saveTrackEdit(t, { title, reciter, category, album = null, lyrics, cover }) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('انتهت الجلسة، سجّل الدخول مجدداً');
  const fields = {};
  if (title.trim() !== t.title) fields.title = title.trim();
  if (reciter.trim() !== t.reciterName) fields.reciter_name = reciter.trim();
  if (category) fields.category = dbCategory(category);
  if (album !== null) fields.album = album.trim() || null; // emptied: cleared
  if (lyrics !== null) fields.lyrics = lyrics.trim() || null; // emptied: cleared
  if (cover) {
    fields.image_url = await storeUpload('image', 'jpg', cover, 'image/jpeg', session.access_token, () => {});
    await storeSmallCopy(cover, fields.image_url, session.access_token);
  }
  if (!Object.keys(fields).length) return null;
  let res;
  try {
    res = await fetch(`${SITE_URL}/api/update-track`, {
      method: 'POST',
      headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ id: Number(t.id), fields }),
    });
  } catch {
    throw new Error('تعذّر الحفظ، تأكد من اتصالك وحاول مجدداً');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error({
      401: 'انتهت الجلسة، سجّل الدخول مجدداً',
      403: 'لا يمكنك تعديل هذا المقطع، فهو ليس من رفعك',
      404: 'لم يعد هذا المقطع في المكتبة',
      400: 'تحقق من العنوان واسم الرادود وحاول مجدداً',
    }[res.status] || `تعذّر الحفظ (${res.status})`);
  }
  return body?.track || null;
}

// The tracks they uploaded, newest first, each with its pencil; and the way to send more
const myUploads = (uid) => allTracks.filter((t) => t.uploaderId === uid);
window.openMyUploads = () => openPage('page-view', renderMyUploads);
function renderMyUploads() {
  const view = $('page-view');
  newPageToken(view);
  view.style.removeProperty('--tint');
  viewScroll['page-view'] = null;
  const me = signedInUser();
  const list = me ? myUploads(me.id) : [];
  view.innerHTML = `
    <header class="page-header pv-plain up-head">
      <button class="icon-btn" onclick="history.back()" aria-label="رجوع">${icon('back')}</button>
      <h1 class="search-header" style="flex: 1;">مقاطعي المرفوعة</h1>
      ${me ? `<button class="ed-pill mu-upload">${icon('upload')} رفع</button>` : ''}
    </header>
    ${list.length ? `<p class="muted mu-note">${tracksCount(list.length)} • اضغط على القلم لتعديل أي مقطع</p>` : ''}
    <div class="mu-list"></div>`;
  view.querySelector('.mu-upload')?.addEventListener('click', () => openUploadPage());
  const box = view.querySelector('.mu-list');
  if (!me) {
    box.innerHTML = '<div class="empty-state">سجّل الدخول لترى مقاطعك</div><div class="pv-center"><button class="pill-btn">تسجيل الدخول</button></div>';
    box.querySelector('button').onclick = () => askSignIn({ kind: 'myUploads' });
    return;
  }
  if (!list.length && !fullyLoaded) {
    box.innerHTML = '<div class="empty-state">جارٍ تحميل المكتبة…</div>';
    return;
  }
  renderTrackList(box, list, { emptyText: 'لم ترفع مقاطع بعد', onEdit: (t) => openEditTrack(t.id) });
  if (!list.length) {
    box.insertAdjacentHTML('beforeend', '<div class="pv-center"><button class="pill-btn">رفع مقاطع</button></div>');
    box.querySelector('.pill-btn').onclick = () => openUploadPage();
  }
}

// ═══ Prompts, options, playlists ═════════════════════════════════════════════
// `waits`: closed by onSubmit's answer, not before it: saving meanwhile (the
// field and the button wait); none, done and closed; a message, it stays open
// with it in place of the hint, to try again. Closed meanwhile: the message as a toast
let promptSeq = 0;
function openPrompt({ title, hint = '', value = '', placeholder = '', type = 'text', minLength = 1, waits = false, onSubmit }) {
  const modal = $('prompt-modal');
  const hintEl = $('prompt-hint');
  const save = $('prompt-submit');
  const input = $('prompt-input');
  const seq = ++promptSeq;
  let open = true;
  const busy = (on) => {
    if (seq !== promptSeq) return; // another prompt is up by now: not this one's to change
    save.disabled = on;
    input.disabled = on;
    save.textContent = on ? 'جارٍ الحفظ…' : 'حفظ';
  };
  busy(false);
  $('prompt-title').textContent = title;
  hintEl.textContent = hint;
  hintEl.style.removeProperty('color');
  input.type = type;
  input.autocomplete = type === 'password' ? 'new-password' : 'off';
  input.dir = type === 'password' ? 'ltr' : 'auto';
  input.value = value;
  input.placeholder = placeholder;
  const submit = async () => {
    if (save.disabled) return;
    const v = type === 'password' ? input.value : input.value.trim();
    if (v.length < minLength) { input.focus(); return; }
    if (!waits) { closeOverlayThen(() => onSubmit(v)); return; }
    busy(true);
    const problem = await onSubmit(v);
    busy(false);
    if (!open) { if (problem) toast(problem); return; }
    if (!problem) { closeOverlayThen(() => {}); return; }
    hintEl.textContent = problem;
    hintEl.style.color = '#FF8A80'; // the sign-in card's error colour
    input.focus();
  };
  save.onclick = submit;
  input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  openOverlay(() => { modal.style.display = 'flex'; setTimeout(() => input.focus(), 50); }, () => { open = false; modal.style.display = 'none'; });
}

function openConfirm({ title, text = '', okText, onConfirm }) {
  const modal = $('confirm-modal');
  $('confirm-title').textContent = title;
  $('confirm-text').textContent = text;
  $('confirm-ok').textContent = okText;
  $('confirm-ok').onclick = () => closeOverlayThen(onConfirm);
  openOverlay(() => { modal.style.display = 'flex'; $('confirm-ok').focus(); }, () => { modal.style.display = 'none'; });
}

window.promptCreatePlaylist = (thenAddTrack = null) => {
  const run = () => openPrompt({
    title: 'إنشاء قائمة تشغيل', hint: 'أدخل اسماً لقائمة التشغيل الجديدة.', placeholder: 'مثال: قصائد للسيارة',
    onSubmit: async (name) => {
      const pl = await createPlaylist(name);
      if (thenAddTrack) { pl.tracks.push(thenAddTrack.id); await savePlaylist(pl); toast(`أُضيف إلى "${name}"`); }
      else toast('أُنشئت القائمة');
    },
  });
  if ($('playlist-modal').style.display === 'flex') closeOverlayThen(run); else run();
};

function openPlaylistPicker(track) {
  const modal = $('playlist-modal');
  const list = $('playlist-modal-list');
  list.innerHTML = '';
  if (!lib.playlists.length) list.innerHTML = '<div class="empty-state">لا توجد قوائم تشغيل. أنشئ واحدة أولاً.</div>';
  lib.playlists.forEach((pl) => {
    const item = document.createElement('button');
    item.className = 'sheet-item';
    const has = pl.tracks.includes(track.id);
    item.innerHTML = `${icon(has ? 'check' : 'playlist')}<span style="flex:1">${esc(pl.name)}</span><span class="muted" style="font-size:12px">${tracksCount(pl.tracks.length)}</span>`;
    item.onclick = () => {
      if (has) { toast('المقطع موجود في هذه القائمة'); return; }
      pl.tracks.push(track.id);
      savePlaylist(pl);
      toast(`أُضيف إلى "${pl.name}"`);
      history.back();
    };
    list.appendChild(item);
  });
  modal.querySelector('.secondary-btn').onclick = () => promptCreatePlaylist(track);
  openOverlay(() => { modal.style.display = 'flex'; }, () => { modal.style.display = 'none'; });
}

function openSheet(backdropId) {
  const modal = $(backdropId);
  const sheet = modal.querySelector('.sheet');
  openOverlay(
    () => { modal.style.display = 'flex'; void modal.offsetWidth; modal.classList.add('open'); sheet.classList.add('open'); },
    () => { modal.classList.remove('open'); sheet.classList.remove('open'); setTimeout(() => { modal.style.display = 'none'; }, 250); },
  );
}

// ═══ The listeners' side: likes, comments, who uploaded it ══════════════════
// (src/social.js; the database's functions in supabase/social.sql)
const SOCIAL_FRESH = 60 * 1000;
const socialKept = new Map();     // track id → { data, at, owner }
const socialRequests = new Map(); // track id and account → its request on the way
const likeSending = new Set();
// Uploaders found to be the library's own (the admin): their tracks say nothing of who sent
// them, so no line is kept free for it. Their ids are public in audio_library already.
const STAFF_KEY = 'sawt_staff_uploaders';
const staffUploaders = new Set(store.get(STAFF_KEY, []).filter((x) => typeof x === 'string').slice(-20));
function learnStaff(id) {
  if (!id || staffUploaders.has(id)) return;
  staffUploaders.add(id);
  store.set(STAFF_KEY, [...staffUploaders].slice(-20));
}
const socialOwner = () => signedInUser()?.id || null;
// What is known of a track (whether they liked it is the account's own: nothing of another's)
function socialOf(track) {
  const kept = track && socialKept.get(track.id);
  return kept && kept.owner === socialOwner() ? kept.data : null;
}
function keepSocial(track, data) {
  socialKept.set(track.id, { data, at: Date.now(), owner: socialOwner() });
}
function loadSocial(track, { fresh = false } = {}) {
  const kept = socialKept.get(track.id);
  const known = socialOf(track);
  if (known && !fresh && Date.now() - kept.at < SOCIAL_FRESH) return Promise.resolve(known);
  const key = `${track.id}|${socialOwner()}`;
  if (!socialRequests.has(key)) {
    const owner = socialOwner();
    socialRequests.set(key, supabase.rpc('track_social', { p_track_id: Number(track.id) })
      .then(({ data, error }) => {
        if (error) throw error;
        const social = readSocial(data);
        if (!social.byUser) learnStaff(track.uploaderId);
        if (socialOwner() === owner && !likeSending.has(track.id)) keepSocial(track, social);
        return socialOf(track) || social;
      })
      .catch(() => known) // offline or failed: what was known, else nothing
      .finally(() => socialRequests.delete(key)));
  }
  return socialRequests.get(key);
}

// The full player's like and comments, with their counts (none shown for 0)
function paintSocialButtons() {
  const t = currentTrack;
  const s = t ? socialOf(t) : null;
  const btn = $('fp-thumb-btn');
  const liked = !!s?.liked;
  btn.classList.toggle('liked', liked);
  btn.setAttribute('aria-pressed', String(liked));
  setIcon(btn.querySelector('.ic'), 'thumbs-up', { fill: liked });
  $('fp-thumb-count').textContent = smallCount(s?.likes);
  $('fp-comments-count').textContent = smallCount(s?.comments);
  btn.setAttribute('aria-label', s?.likes ? `إعجاب، ${s.likes}` : 'إعجاب');
  $('fp-comments-btn').setAttribute('aria-label', s?.comments ? `التعليقات، ${s.comments}` : 'التعليقات');
}
function refreshSocial(track) {
  loadSocial(track).then(() => { if (currentTrack === track) paintSocialButtons(); });
}

// A guest: what needs an account, and the sign-in window
function needAccount(what) {
  toast(`سجّل الدخول ${what}`);
  openAuthModal();
}

// The like's animation (style.css: thumbPop, thumbSpark), from the start at each press,
// with a short buzz when it is given
$('fp-thumb-btn').insertAdjacentHTML('beforeend', '<span class="thumb-burst" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>');
function playThumb(on) {
  const btn = $('fp-thumb-btn');
  btn.classList.remove('pop', 'unpop');
  void btn.offsetWidth; // so the same animation starts over
  btn.classList.add(on ? 'pop' : 'unpop');
  if (on) navigator.vibrate?.(10);
}
$('fp-thumb-btn').onclick = async () => {
  const t = currentTrack;
  if (!t) return;
  if (!signedInUser()) { needAccount('لتتمكن من الإعجاب بالمقاطع'); return; }
  if (likeSending.has(t.id)) return;
  const before = socialOf(t) || readSocial(null);
  const on = !before.liked;
  playThumb(on);
  // Shown at once; put back if the server says no
  keepSocial(t, { ...before, liked: on, likes: Math.max(0, before.likes + (on ? 1 : -1)) });
  paintSocialButtons();
  likeSending.add(t.id);
  const owner = socialOwner();
  let answer;
  try { answer = await supabase.rpc('set_track_like', { p_track_id: Number(t.id), p_on: on }); } catch (error) { answer = { error }; }
  likeSending.delete(t.id);
  if (socialOwner() !== owner) return; // another account by now: nothing of this one shows
  if (answer.error || !answer.data) {
    keepSocial(t, before);
    toast(socialError(answer.error, 'like'));
  } else {
    keepSocial(t, { ...(socialOf(t) || before), likes: readSocial({ likes: answer.data.likes }).likes, liked: answer.data.liked === true });
  }
  if (currentTrack === t) paintSocialButtons();
};
$('fp-comments-btn').onclick = () => { if (currentTrack) openComments(currentTrack); };

// The options' head: the day it went up, and "رفع بواسطة" when a listener sent it.
// The uploader's line is kept free (its height) while it may be a listener's track,
// so nothing moves when the answer comes; it is not there for the library's own.
let optionsTrack = null;
function paintUploaderLine(el, social) {
  const name = uploaderName(social);
  el.innerHTML = name ? `رفع بواسطة: <span dir="auto">${esc(name)}</span>` : '';
}
function paintOptionsMeta(track) {
  const date = $('track-options-date');
  const by = $('track-options-uploader');
  const paintDate = () => {
    const day = uploadDate(track.addedAt);
    date.textContent = day ? `تاريخ الرفع: ${day}` : '';
  };
  paintDate();
  if (track.addedAt === undefined) loadDates([track]).then(() => { if (optionsTrack === track) paintDate(); });
  const known = socialOf(track);
  by.hidden = known ? !known.byUser : mayBeListeners(track.uploaderId, staffUploaders) === 'no';
  paintUploaderLine(by, known);
  if (!by.hidden) loadSocial(track).then((s) => { if (optionsTrack === track && s) paintUploaderLine(by, s); });
}

// ─── The comments sheet ───────────────────────────────────────────────────────
let commentsFor = null; // the track whose comments are open
let commentsOldest = null; // the oldest comment's id shown: the next page is before it
let commentsTurn = 0; // each opening (or new account): an answer for an earlier one is dropped
function openComments(track) {
  commentsFor = track;
  commentsOldest = null;
  commentsTurn++;
  $('cm-track').textContent = `${track.title} — ${track.reciterName}`;
  $('cm-list').innerHTML = `<div class="cm-wait">${icon('spinner')}</div>`;
  paintCommentsCount();
  paintCompose();
  openSheet('comments-modal');
  loadCommentsPage(track);
  loadSocial(track).then(() => { if (commentsFor === track) paintCommentsCount(); });
}
const commentsOpen = () => $('comments-modal').style.display === 'flex';

// Signed in, out, or into another account: whether they liked it, and what they may write or delete
// (not when the same account's token is renewed)
let socialSeenOwner;
function socialAccountChanged() {
  const owner = socialOwner();
  if (owner === socialSeenOwner) return;
  socialSeenOwner = owner;
  paintSocialButtons();
  if (currentTrack) refreshSocial(currentTrack);
  if (commentsFor && commentsOpen()) {
    paintCompose();
    commentsOldest = null;
    commentsTurn++;
    $('cm-list').innerHTML = `<div class="cm-wait">${icon('spinner')}</div>`;
    loadCommentsPage(commentsFor);
  }
}
function paintCommentsCount() {
  const s = commentsFor && socialOf(commentsFor);
  $('cm-count').textContent = s?.comments ? formatCount(s.comments) : '';
}
// A change to a track's count of comments, wherever it shows
function countComment(track, by) {
  const s = socialOf(track);
  if (s) keepSocial(track, { ...s, comments: Math.max(0, s.comments + by) });
  if (commentsFor === track) paintCommentsCount();
  if (currentTrack === track) paintSocialButtons();
}

async function loadCommentsPage(track) {
  const list = $('cm-list');
  const more = list.querySelector('.cm-more');
  if (more) { more.disabled = true; more.innerHTML = icon('spinner'); }
  const turn = commentsTurn;
  let answer;
  try {
    answer = await supabase.rpc('track_comments_page', { p_track_id: Number(track.id), p_before: commentsOldest, p_limit: COMMENTS_PAGE });
  } catch (error) { answer = { error }; }
  if (commentsFor !== track || turn !== commentsTurn) return;
  list.querySelector('.cm-wait')?.remove();
  list.querySelector('.cm-more')?.remove();
  if (answer.error || !Array.isArray(answer.data)) {
    const retry = document.createElement('div');
    retry.className = 'cm-note';
    retry.innerHTML = `<span>${esc(socialError(answer.error, 'load'))}</span> <button class="link-btn">إعادة المحاولة</button>`;
    retry.querySelector('button').onclick = () => { retry.remove(); loadCommentsPage(track); };
    list.appendChild(retry);
    return;
  }
  const rows = answer.data;
  rows.forEach((c) => list.appendChild(commentRow(c)));
  if (rows.length) commentsOldest = rows[rows.length - 1].id;
  if (!list.querySelector('.cm-item')) {
    list.innerHTML = '<div class="cm-note cm-empty">لا تعليقات بعد. كن أول من يعلّق</div>';
  } else if (rows.length === COMMENTS_PAGE) {
    const b = document.createElement('button');
    b.className = 'outline-btn cm-more';
    b.textContent = 'تحميل المزيد';
    b.onclick = () => loadCommentsPage(track);
    list.appendChild(b);
  }
}

// A commenter's picture beside their name: their account's photo (the database's, or
// one's own for one's own comments), else their name's initial; a listener without a
// name, a plain figure. A photo that does not load gives way to the initial.
function commentPicture(c, named) {
  const photo = commentAvatar(c.avatar) || (c.mine && currentUser ? commentAvatar(avatarUrl()) : null);
  if (!photo && !named) return Object.assign(document.createElement('span'), { className: 'cm-avatar cm-avatar-none', innerHTML: icon('user') });
  const img = Object.assign(document.createElement('img'), { className: 'cm-avatar', alt: '', loading: 'lazy', decoding: 'async', referrerPolicy: 'no-referrer' });
  const initial = initialAvatar(named);
  img.onerror = () => { img.onerror = null; img.src = initial; img.dataset.photo = ''; };
  img.dataset.photo = photo ? '1' : '';
  img.src = photo || initial;
  return img;
}

function commentRow(c) {
  const row = document.createElement('div');
  row.className = 'cm-item';
  row.dataset.id = String(c.id);
  const named = cleanName(c.author);
  const name = named || SOME_LISTENER;
  row.innerHTML = `
    <div class="cm-main">
      <div class="cm-meta">
        <span class="cm-author ellipsis"><span dir="auto">${esc(name)}</span></span>
        <span class="cm-time muted">${esc(commentTime(c.created_at))}</span>
        ${c.can_delete ? `<button class="icon-btn cm-delete" aria-label="حذف التعليق">${icon('trash')}</button>` : ''}
      </div>
      <div class="cm-body" dir="auto"></div>
    </div>`;
  row.prepend(commentPicture(c, named));
  row.querySelector('.cm-body').textContent = String(c.body ?? '');
  row.querySelector('.cm-delete')?.addEventListener('click', () => confirmDeleteComment(c, row));
  return row;
}

function confirmDeleteComment(c, row) {
  const track = commentsFor;
  openConfirm({
    title: 'حذف التعليق؟', text: 'لا يمكن التراجع عن هذا.', okText: 'حذف',
    onConfirm: async () => {
      let answer;
      try { answer = await supabase.rpc('delete_track_comment', { p_id: Number(c.id) }); } catch (error) { answer = { error }; }
      if (answer.error) { toast(socialError(answer.error, 'delete')); return; }
      if (answer.data === true) countComment(track, -1);
      row.remove();
      if (commentsFor === track && !$('cm-list').querySelector('.cm-item, .cm-more')) {
        $('cm-list').innerHTML = '<div class="cm-note cm-empty">لا تعليقات بعد. كن أول من يعلّق</div>';
      }
      toast('حُذف التعليق');
    },
  });
}

// Where a comment is written: for an account; a guest is asked to sign in
function paintCompose() {
  const box = $('cm-compose');
  if (!signedInUser()) {
    box.innerHTML = `<div class="cm-guest"><span>سجّل الدخول لتكتب تعليقاً أو تعجب بالمقطع</span><button class="primary-btn cm-signin">تسجيل الدخول</button></div>`;
    // The sign-in card is under the sheets: the comments close first
    box.querySelector('.cm-signin').onclick = () => closeOverlayThen(() => openAuthModal());
    return;
  }
  box.innerHTML = `
    <div class="cm-write">
      <textarea class="text-input cm-input" rows="1" maxlength="${MAX_COMMENT}" dir="auto" placeholder="أضف تعليقاً…" aria-label="تعليقك"></textarea>
      <button class="icon-btn cm-send" aria-label="إرسال التعليق" disabled>${icon('send')}</button>
    </div>
    <div class="cm-left muted" aria-live="polite"></div>`;
  const input = box.querySelector('.cm-input');
  const send = box.querySelector('.cm-send');
  const left = box.querySelector('.cm-left');
  let busy = false;
  const paint = () => {
    const n = [...input.value].length;
    send.disabled = busy || !commentBody(input.value);
    left.textContent = n > MAX_COMMENT - 50 ? `${n}/${MAX_COMMENT}` : '';
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  };
  input.oninput = paint;
  send.onclick = async () => {
    const track = commentsFor;
    const body = commentBody(input.value);
    if (!track || !body || busy) return;
    busy = true;
    send.innerHTML = icon('spinner');
    paint();
    let answer;
    try { answer = await supabase.rpc('add_track_comment', { p_track_id: Number(track.id), p_body: body }); } catch (error) { answer = { error }; }
    busy = false;
    send.innerHTML = icon('send');
    const row = Array.isArray(answer.data) ? answer.data[0] : answer.data;
    if (answer.error || !row) { toast(socialError(answer.error, 'comment')); paint(); return; }
    input.value = '';
    paint();
    if (commentsFor !== track) return;
    const list = $('cm-list');
    list.querySelector('.cm-empty')?.remove();
    list.prepend(commentRow(row));
    list.scrollTop = 0;
    countComment(track, +1);
  };
  paint();
}

// The items of Spotify's menu, in its order
function openTrackOptions(track, { playlist = null } = {}) {
  optionsTrack = track;
  $('track-options-img').src = thumb(track.coverImage, 55);
  $('track-options-title').textContent = track.title;
  $('track-options-artist').textContent = track.reciterName;
  paintOptionsMeta(track);
  const box = $('track-options-items');
  box.innerHTML = '';
  const then = (fn) => () => closeOverlayThen(fn);
  // A page opens where the player was: the player closes first
  // A page opens under the full player or the previews: they close first
  const toPage = (fn) => () => closeOverlayThen(() => ($('full-player-view').classList.contains('open') || document.querySelector('.pvw') ? closeOverlayThen(fn) : fn()));
  const liked = lib.likes.has(track.id);
  const downloaded = lib.downloads.has(track.id);
  const cat = categoryOf(track);

  sheetItem(box, 'share-nodes', 'مشاركة', then(() => openShareSheet(track)));
  if (mayEdit(track)) sheetItem(box, 'pencil', 'تعديل المقطع', toPage(() => openEditTrack(track.id)));
  sheetItem(box, `<span class="liked-square">${icon('heart', { fill: true })}</span>`, liked ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة', then(() => toggleLike(track)));
  sheetItem(box, 'circle-plus', 'إضافة إلى قائمة تشغيل', then(() => openPlaylistPicker(track)));
  if (playlist) {
    sheetItem(box, 'trash', 'إزالة من هذه القائمة', then(async () => {
      playlist.tracks = playlist.tracks.filter((id) => id !== track.id);
      await savePlaylist(playlist);
      toast('أُزيل من القائمة');
    }));
  }
  sheetItem(box, 'close', lib.hidden.has(track.id) ? 'إظهار هذا المقطع' : 'إخفاء هذا المقطع', then(() => toggleHidden(track)));
  sheetItem(box, 'list-plus', 'إضافة إلى قائمة الانتظار', then(() => playNextInQueue(track)));
  if (currentTrack) sheetItem(box, 'queue', 'الذهاب إلى قائمة الانتظار', then(() => openQueue()));
  sheetItem(box, downloaded ? 'check' : 'download', downloaded ? 'حذف التنزيل' : 'تنزيل للاستماع بدون إنترنت', then(() => toggleDownload(track)), downloaded ? 'gold' : '');
  if (cat) sheetItem(box, 'circle-dot', `الانتقال إلى التصنيف: ${cat.title}`, toPage(() => openCategoryDetail(cat)));
  if (track.reciterName !== UNKNOWN_RECITER) sheetItem(box, 'mic-vocal', 'الانتقال إلى الرادود', toPage(() => openArtistDetail(track.reciterName)));
  sheetItem(box, 'circle-x', lib.excluded.has(track.id) ? 'إعادة المقطع إلى "لمحة عن ذوقك"' : 'استبعاد المقطع من "لمحة عن ذوقك"', then(() => toggleExcluded(track)));
  sheetItem(box, 'timer', 'مؤقت النوم', then(() => openSleepTimerSheet()), '', $('sleep-timer-label').textContent);
  sheetItem(box, 'clock', 'سرعة التشغيل', then(() => openSpeedSheet()), '', speedLabel(speed));
  sheetItem(box, 'radio', 'الانتقال إلى راديو المقطع', toPage(() => openRadioPage(track)));
  sheetItem(box, 'playlist', 'عرض لائحة الشكر للمقطع', then(() => Promise.all([loadDetails(track), loadSocial(track)]).then(() => openCredits(track, reciterForTrack(track)))));
  sheetItem(box, 'audio-lines', 'عرض رمز المقطع', then(() => openCodeSheet(track)));
  sheetItem(box, 'flag', 'الإبلاغ عن المقطع', then(() => openReport(track)));
  // The site's owner only (app_metadata.role, read from the server); the site checks again
  if (isAdmin) sheetItem(box, 'trash', 'حذف المقطع نهائياً', then(() => confirmDeleteTrack(track)), 'danger track-delete');
  openSheet('track-options-modal');
}

// The track's code (Spotify's): its cover on its colour, a QR code that opens
// it on any phone's camera, share and copy the link
async function openCodeSheet(t) {
  const url = `${SITE_URL}/track?id=${t.id}`;
  let qrSvg = '';
  try {
    const { default: qrcode } = await import('qrcode-generator');
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 1} ${r + 1}h1v1h-1z`;
    qrSvg = `<svg viewBox="0 0 ${n + 2} ${n + 2}" shape-rendering="crispEdges" aria-label="رمز QR للمقطع"><path fill="#121212" d="${d}"/></svg>`;
  } catch { /* offline: the code's script didn't load; the link still works */ }
  const sheet = $('action-sheet');
  sheet.innerHTML = `
    <div class="sheet-handle"></div>
    <h2 class="modal-title" style="border: none; text-align: center;">رمز المقطع</h2>
    <div class="code-card">
      <img src="${esc(thumb(t.coverImage, 320))}" alt="" class="code-cover" />
      <div class="code-row">
        ${qrSvg ? `<div class="code-qr">${qrSvg}</div>` : ''}
        <div style="min-width: 0;">
          <div class="code-title">${esc(t.title)}</div>
          <div class="code-reciter ellipsis">${esc(t.reciterName)}</div>
          <div class="code-hint">امسح الرمز بكاميرا أي هاتف لفتح المقطع</div>
        </div>
      </div>
    </div>
    <div class="code-actions">
      <button class="secondary-btn code-share">${icon('share-nodes')} مشاركة</button>
      <button class="secondary-btn code-copy">${icon('copy')} نسخ الرابط</button>
    </div>`;
  withShades(t, (sh) => { const card = sheet.querySelector('.code-card'); if (card) card.style.background = sh.top; });
  sheet.querySelector('.code-share').onclick = () => closeOverlayThen(() => openShareSheet(t));
  sheet.querySelector('.code-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(url); toast('تم نسخ الرابط'); } catch { prompt('انسخ الرابط:', url); }
  };
  openSheet('action-modal');
}

window.openCurrentTrackOptions = () => { if (currentTrack) openTrackOptions(currentTrack); };
window.shareCurrentTrack = () => { if (currentTrack) openShareSheet(currentTrack); };

// Shared links point at the website: it shows a preview in chats/search and
// sends phones back into this app on the same track.
async function share(title, text, url) {
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); } catch { /* cancelled */ }
    return;
  }
  try { await navigator.clipboard.writeText(url); toast('تم نسخ الرابط'); } catch { prompt('انسخ الرابط:', url); }
}

// ─── Share sheet (Spotify's): a story card of the track (its cover, name and
// reciter on the cover's colour, the app's logo), four backgrounds to choose
// from, then where to send it. The card goes as a picture where the browser
// can share files, with the track's link always ───
const CARD_STYLES = ['colour', 'fade', 'black', 'picture'];
let shareState = null; // { track, style, colour, cover }

const trackLink = (t) => `${SITE_URL}/track?id=${t.id}`;
const shareText = (t) => `استمع إلى ${t.title} بصوت ${t.reciterName}`;

// The cover, readable by the canvas (its pixels go into the picture): through
// the image service that allows it, else the file itself, else the app's icon
function loadCardCover(url) {
  const tryLoad = (src) => new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 8000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = src;
  });
  const sources = url ? [`https://wsrv.nl/?url=${encodeURIComponent(url)}&w=1080&h=1080&fit=cover&output=jpg&q=90`, url] : [];
  return sources.reduce((p, src) => p.then((img) => img || tryLoad(src)), Promise.resolve(null))
    .then((img) => img || tryLoad(FALLBACK_COVER));
}

// Lines of `text` that fit `width`, `max` at most (the last one cut with "…")
function wrapLines(ctx, text, width, max) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= width || !line) { line = next; continue; }
    lines.push(line);
    line = words[i];
    if (lines.length === max) { line = ''; break; }
  }
  if (line) lines.push(line);
  const shown = lines.slice(0, max);
  if (lines.length > max || words.join(' ') !== shown.join(' ')) {
    let last = shown[shown.length - 1] || '';
    while (last && ctx.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    shown[shown.length - 1] = `${last.trim()}…`;
  }
  return shown;
}

const roundRect = (ctx, x, y, w, h, r) => {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); // older browsers: square corners
};

function drawShareCard() {
  const { track: t, style, colour, cover } = shareState;
  const canvas = $('share-card');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  roundRect(ctx, 0, 0, W, H, W * 0.06);
  ctx.clip();
  // The background
  if (style === 'picture' && cover) {
    // The cover blurred: drawn tiny then stretched (works where canvas filters don't)
    const tiny = document.createElement('canvas');
    tiny.width = 12;
    tiny.height = 21;
    const s = Math.max(12 / cover.width, 21 / cover.height);
    tiny.getContext('2d').drawImage(cover, (12 - cover.width * s) / 2, (21 - cover.height * s) / 2, cover.width * s, cover.height * s);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(tiny, 0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0, 0, W, H);
  } else if (style === 'fade') {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, colour);
    g.addColorStop(1, '#0E0E0E');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = style === 'black' ? '#0E0E0E' : colour;
    ctx.fillRect(0, 0, W, H);
  }

  // The card: the cover, the name, the reciter, the app's logo
  const x = W * 0.07;
  const cw = W - 2 * x;
  const pad = W * 0.045;
  const inner = cw - 2 * pad;
  const titleSize = W * 0.062;
  const nameSize = W * 0.05;
  const logo = W * 0.075;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = `800 ${titleSize}px Rubik, sans-serif`;
  const titleLines = wrapLines(ctx, t.title, inner, 2);
  const ch = pad + inner + W * 0.045 + titleLines.length * titleSize * 1.25 + W * 0.012 + nameSize * 1.3 + W * 0.05 + logo + pad;
  const y = (H - ch) / 2;
  ctx.fillStyle = style === 'black' ? '#232323' : style === 'picture' ? 'rgba(0,0,0,0.55)' : mixHex(colour, '#000000', 0.62);
  roundRect(ctx, x, y, cw, ch, W * 0.035);
  ctx.fill();

  let cy = y + pad;
  ctx.save();
  roundRect(ctx, x + pad, cy, inner, inner, W * 0.025);
  ctx.clip();
  if (cover) {
    const s = Math.max(inner / cover.width, inner / cover.height);
    ctx.drawImage(cover, x + pad + (inner - cover.width * s) / 2, cy + (inner - cover.height * s) / 2, cover.width * s, cover.height * s);
  } else {
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(x + pad, cy, inner, inner);
  }
  ctx.restore();
  cy += inner + W * 0.045;

  const right = x + cw - pad;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${titleSize}px Rubik, sans-serif`;
  titleLines.forEach((line) => { ctx.fillText(line, right, cy); cy += titleSize * 1.25; });
  cy += W * 0.012;
  ctx.font = `500 ${nameSize}px Rubik, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText(wrapLines(ctx, t.reciterName, inner, 1)[0] || '', right, cy);
  cy += nameSize * 1.3 + W * 0.05;

  // The logo, where Spotify puts its own: the S in a dark circle, the app's name
  ctx.fillStyle = '#161B1F';
  ctx.beginPath();
  ctx.arc(right - logo / 2, cy + logo / 2, logo / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  const sh = logo * 0.62;
  const sc = sh / 253;
  ctx.translate(right - logo / 2 - (215.4 * sc) / 2, cy + (logo - sh) / 2);
  ctx.scale(sc, sc);
  ctx.fillStyle = '#F1592A';
  ctx.fill(new Path2D(S_PATH));
  ctx.restore();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${W * 0.045}px Rubik, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText('صوت الأحزان', right - logo - W * 0.02, cy + logo / 2);
  ctx.restore();
}

const cardBlob = () => new Promise((resolve) => {
  try { $('share-card').toBlob((b) => resolve(b), 'image/png'); } catch { resolve(null); } // a cover the canvas can't export
});

async function shareCardFile(t) {
  const blob = await cardBlob();
  if (!blob) return null;
  const file = new File([blob], 'sawt-alahzan.png', { type: 'image/png' });
  return navigator.canShare?.({ files: [file] }) ? file : null;
}

window.openShareSheet = (t) => {
  shareState = { track: t, style: 'colour', colour: fallbackShades(t).vivid, cover: null };
  const paintStyles = () => {
    $('share-styles').replaceChildren(...CARD_STYLES.map((style) => {
      const dot = document.createElement('button');
      dot.className = `style-dot${shareState.style === style ? ' on' : ''}`;
      dot.setAttribute('aria-label', { colour: 'لون الغلاف', fade: 'تدرّج', black: 'أسود', picture: 'صورة الغلاف' }[style]);
      dot.setAttribute('aria-pressed', String(shareState.style === style));
      dot.innerHTML = style === 'picture' ? `<span>${icon('image-down')}</span>` : '<span></span>';
      const fill = dot.firstElementChild;
      if (style === 'colour') fill.style.background = shareState.colour;
      if (style === 'fade') fill.style.background = `linear-gradient(180deg, ${shareState.colour}, #0E0E0E)`;
      if (style === 'black') fill.style.background = '#0E0E0E';
      dot.onclick = () => { shareState.style = style; paintStyles(); drawShareCard(); };
      return dot;
    }));
  };
  paintStyles();
  drawShareCard();
  coverShadesFor(t).then((sh) => {
    if (shareState?.track !== t) return;
    shareState.colour = sh.vivid;
    paintStyles();
    drawShareCard();
  });
  loadCardCover(t.coverImage).then((img) => {
    if (shareState?.track !== t) return;
    shareState.cover = img;
    drawShareCard();
  });
  document.fonts?.ready.then(() => { if (shareState?.track === t) drawShareCard(); });

  const link = trackLink(t);
  const text = shareText(t);
  const enc = encodeURIComponent;
  // Opened (or copied, or shared) straight from the tap, which browsers ask
  // for, then the sheet closes
  const openUrl = (url) => () => { window.open(url, '_blank', 'noopener'); history.back(); };
  const targets = [
    ['نسخ الرابط', 'link', '#2E2E2E', async () => {
      try { await navigator.clipboard.writeText(link); toast('تم نسخ الرابط'); } catch { prompt('انسخ الرابط:', link); }
      history.back();
    }],
    ['واتساب', 'whatsapp', '#25D366', openUrl(`https://wa.me/?text=${enc(`${text}\n${link}`)}`)],
    ['تيليجرام', 'send', '#229ED9', openUrl(`https://t.me/share/url?url=${enc(link)}&text=${enc(text)}`)],
    ['X', 'x', '#000000', openUrl(`https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(link)}`)],
    ['فيسبوك', 'facebook', '#1877F2', openUrl(`https://www.facebook.com/sharer/sharer.php?u=${enc(link)}`)],
    ['الرسائل', 'message', '#2E2E2E', () => { location.href = `sms:?&body=${enc(`${text}\n${link}`)}`; history.back(); }],
    ['حفظ الصورة', 'image-down', '#2E2E2E', async () => {
      const blob = await cardBlob();
      if (!blob) { toast('تعذر حفظ الصورة'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${t.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'sawt-alahzan'}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('حُفظت الصورة');
    }],
    ['عرض المزيد', 'ellipsis', '#2E2E2E', async () => {
      const file = await shareCardFile(t);
      let done = false;
      if (file) {
        try { await navigator.share({ files: [file], title: t.title, text: `${text}\n${link}` }); done = true; } catch (e) { done = e.name === 'AbortError'; }
      }
      if (!done) await share(t.title, text, link);
      if ($('share-modal').classList.contains('open')) history.back();
    }],
  ];
  $('share-targets').replaceChildren(...targets.map(([label, glyph, bg, fn]) => {
    const b = document.createElement('button');
    b.className = 'share-target';
    const mark = glyph === 'x' ? '<b class="brand-x">𝕏</b>' : glyph === 'facebook' ? '<b class="brand-f">f</b>' : icon(glyph);
    b.innerHTML = `<span class="share-disc" style="background:${bg}">${mark}</span><span class="share-label">${esc(label)}</span>`;
    b.onclick = fn;
    return b;
  }));
  openSheet('share-modal');
};

// ═══ Player ══════════════════════════════════════════════════════════════════
const audio = new Audio();
audio.preload = 'metadata';
let currentTrack = null;
let queue = [];
let queueIndex = 0;
let queueOriginal = null; // order before shuffling
let isShuffle = false;
let repeatMode = 'off';    // off → all → one
let isAutoplay = store.get('sawt_autoplay', true);
let countedListen = null;  // track id whose listen was already counted
let hls = null;
let wantsToPlay = false;   // false for a track restored paused at startup
let failedInARow = 0;

// A track whose connection drops before its end (audio_recovery.js): where it
// was, whether it must be asked for again, and the tries so far. Asking again
// is the same track: its listen is not counted again, nothing is added to the
// history, and it is not skipped for the next one
const rec = {
  pos: 0,            // seconds reached (kept while the file is read again)
  resumeAt: null,    // where to go back to once it is read again
  started: false,    // it played at all (a file that never could is skipped, as before)
  broken: false,     // stopped by the connection: play and seek read the file again
  interrupted: false, // it stopped while playing (not paused by the listener): goes on by itself
  attempts: 0,
  timer: 0,
  stall: 0,
  lastData: 0,
};
function clearRecoveryTimers() {
  clearTimeout(rec.timer);
  clearTimeout(rec.stall);
  rec.timer = 0;
  rec.stall = 0;
}
function resetRecovery() {
  clearRecoveryTimers();
  Object.assign(rec, { pos: 0, resumeAt: null, started: false, broken: false, interrupted: false, attempts: 0 });
}

// How fast it plays (1 = as recorded), kept for every track; a source's load
// sets playbackRate to defaultPlaybackRate, so both
const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
let speed = SPEEDS.includes(store.get('sawt_speed', 1)) ? store.get('sawt_speed', 1) : 1;
audio.defaultPlaybackRate = speed;
audio.playbackRate = speed;
// "1.25×" read left to right inside Arabic text (else "×1.25")
const speedLabel = (s) => `\u2066${s}×\u2069`;

function setSpeed(value) {
  speed = value;
  store.set('sawt_speed', value);
  audio.defaultPlaybackRate = value;
  audio.playbackRate = value;
  paintSpeed();
}

function paintSpeed() {
  const b = $('fp-speed-btn');
  if (!b) return;
  b.textContent = speedLabel(speed);
  b.classList.toggle('active', speed !== 1);
  b.setAttribute('aria-label', `سرعة التشغيل ${speedLabel(speed)}`);
}

window.openSpeedSheet = () => openChoices('سرعة التشغيل',
  SPEEDS.map((s) => [String(s), s === 1 ? 'عادية' : speedLabel(s)]), String(speed), (v) => setSpeed(Number(v)));

// Where each long track (a majlis, a lecture: ten minutes or more) was left,
// to carry on from there: the 200 left most recently, as [id, seconds]
const LONG_TRACK = 600;
const RESUME_FROM = 30;
const END_MARGIN = 60;
let resumeAt = new Map(store.get(own('sawt_resume'), []));

function setResume(id, t) {
  id = String(id);
  if (t == null && !resumeAt.has(id)) return;
  resumeAt.delete(id);
  if (t != null) resumeAt.set(id, t);
  while (resumeAt.size > 200) resumeAt.delete(resumeAt.keys().next().value);
  store.set(own('sawt_resume'), [...resumeAt]);
}

let loadToken = 0;
async function loadSource(url) {
  const token = ++loadToken;
  if (hls) { hls.destroy(); hls = null; }
  if (/\.m3u8(\?|$)/i.test(url) && !audio.canPlayType('application/vnd.apple.mpegurl')) {
    const { default: Hls } = await import('hls.js'); // only for the rare streamed track
    if (token !== loadToken) return; // another track was chosen meanwhile
    if (Hls.isSupported()) {
      hls = new Hls();
      hls.loadSource(url);
      hls.attachMedia(audio);
      return;
    }
  }
  audio.src = url;
}

async function playTrack(track, { autoplay = true, startAt = 0 } = {}) {
  if (!track.audioUrl) { toast('هذا المقطع لا يحتوي على ملف صوتي'); return; }
  // A long track left part way carries on there
  const resume = resumeAt.get(String(track.id));
  if (!startAt && resume) {
    startAt = resume;
    toast(`نكمل من حيث توقفت (${formatTime(resume)})`);
  }
  currentTrack = track;
  countedListen = null;
  wantsToPlay = autoplay;
  resetRecovery();
  const url = await playUrl(track);
  if (currentTrack !== track) return; // another track was chosen meanwhile
  await loadSource(url);
  if (currentTrack !== track) return; // another track was chosen meanwhile
  if (startAt) audio.addEventListener('loadedmetadata', () => { if (currentTrack === track) audio.currentTime = startAt; }, { once: true });
  updateNowPlaying();
  if (autoplay) {
    addToHistory(track);
    audio.play().catch((err) => { if (err.name !== 'AbortError') console.warn('play failed:', err); });
  }
}

// Play `list` starting at `index`; the list becomes the queue. `source` is
// what it was played from (a reciter, a playlist, a radio...), for "recently
// played" and the player's "playing from"; a single track otherwise.
function playFromList(list, index, { shuffleStart = false, source = null } = {}) {
  if (!list.length) return;
  queueOriginal = list.slice();
  if (isShuffle) {
    const start = shuffleStart ? Math.floor(Math.random() * list.length) : index;
    const first = list[start];
    queue = [first, ...shuffled(list.filter((_, i) => i !== start))];
    queueIndex = 0;
  } else {
    queue = list.slice();
    queueIndex = index;
  }
  const from = source || { kind: 'track', id: queue[queueIndex].id };
  rememberPlayedFrom(from, queue[queueIndex].id);
  playingFrom = source ? recentEntry(source)?.title || '' : '';
  playTrack(queue[queueIndex]);
}

function playNextInQueue(track) {
  if (!currentTrack) { playFromList([track], 0); return; }
  queue.splice(queueIndex + 1, 0, track);
  toast('سيُشغَّل بعد المقطع الحالي');
  updateQueueUI();
}

window.togglePlay = (event) => {
  event?.stopPropagation?.();
  if (!currentTrack) return;
  if (audio.paused) {
    // Stopped by the connection part way: the same file again, from where it was
    if (rec.broken || (audio.error && rec.started)) { rec.attempts = 0; reloadCurrent(true); }
    else if (!audio.currentSrc || audio.error) playTrack(currentTrack); // (re)load a file that failed
    else audio.play().catch(() => {});
  } else {
    rec.interrupted = false; // paused by the listener: it waits for them
    clearTimeout(rec.timer);
    rec.timer = 0;
    audio.pause();
  }
};
const togglePlay = window.togglePlay;

// Next track: from the queue; at its end repeat-all wraps, autoplay continues
// with similar tracks, otherwise playback stops. Returns whether a track started.
window.playNext = (fromEnded = false) => {
  // At the queue's end before the library has come (a shared track's page):
  // the track's radio comes with it, and the next track then
  if (libraryComing() && queueIndex >= queue.length - 1 && repeatMode !== 'all') { nextOnceLibrary(fromEnded); return false; }
  // Reached by itself, a hidden track is passed over (one picked by hand still plays)
  for (let tries = 0; tries <= queue.length; tries++) {
    if (!advanceQueue(fromEnded)) return false;
    if (!fromEnded || !lib.hidden.has(queue[queueIndex]?.id)) break;
  }
  playTrack(queue[queueIndex]);
  return true;
};

// "Next" (or a track's end) before the library has come: said, then done once it is in,
// when nothing else has been played meanwhile (pressed again, it still waits once)
let nextWaiting = false;
function nextOnceLibrary(fromEnded) {
  if (!fromEnded) toast('جارٍ تحميل المكتبة…');
  wantLibrary();
  if (nextWaiting) return;
  nextWaiting = true;
  const from = currentTrack?.id;
  dataReady.then(() => {
    nextWaiting = false;
    if (!currentTrack || currentTrack.id !== from || (fromEnded && !audio.ended)) return;
    playNext(fromEnded);
  });
}

// A track's radio asked for before the library came (its page's play button on
// a shared link): the track alone could be played; its radio now, after it
let radioWaiting = null; // the track's id
function radioAfterLibrary() {
  const id = radioWaiting;
  radioWaiting = null;
  if (!id || currentTrack?.id !== id || queue.length !== 1) return;
  const radio = radioOf(trackById.get(id) || currentTrack, 50);
  queueOriginal = radio.slice();
  queue = isShuffle ? [radio[0], ...shuffled(radio.slice(1))] : radio;
  queueIndex = 0;
  updateQueueUI();
}

// One step on in the queue (see playNext); false when there is nowhere to go
function advanceQueue(fromEnded) {
  if (queueIndex < queue.length - 1) {
    queueIndex++;
  } else if (repeatMode === 'all' && queue.length) {
    queueIndex = 0;
  } else if (isAutoplay && currentTrack) {
    const played = new Set(queue.map((t) => t.id));
    const more = visible(similarTo(currentTrack, 40)).filter((t) => !played.has(t.id));
    if (!more.length) return false;
    queue.push(...more.slice(0, 10));
    queueIndex++;
  } else {
    if (!fromEnded && queue.length) queueIndex = 0; else return false;
  }
  return true;
}

window.playPrev = () => {
  // Back to its start through seekAudio: after a dropped connection the file is
  // asked for again from 0. Where it is: while it is read again the element says 0
  if ((rec.resumeAt ?? audio.currentTime) > 3 || queueIndex === 0) { seekAudio(0); return; }
  queueIndex--;
  playTrack(queue[queueIndex]);
};

window.toggleShuffle = () => {
  isShuffle = !isShuffle;
  if (currentTrack && queue.length > 1) {
    if (isShuffle) {
      queueOriginal = queue.slice();
      queue = [...queue.slice(0, queueIndex + 1), ...shuffled(queue.slice(queueIndex + 1))];
    } else if (queueOriginal) {
      const i = queueOriginal.findIndex((t) => t.id === currentTrack.id);
      if (i !== -1) { queue = queueOriginal.slice(); queueIndex = i; }
    }
    updateQueueUI();
  }
  document.querySelectorAll('.shuffle-toggle').forEach((b) => { b.classList.toggle('on', isShuffle); b.setAttribute('aria-pressed', String(isShuffle)); });
  toast(isShuffle ? 'التشغيل العشوائي مفعّل' : 'التشغيل العشوائي متوقف');
};

window.toggleRepeat = () => {
  repeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
  const btn = $('fp-repeat-btn');
  btn.classList.toggle('on', repeatMode !== 'off');
  btn.setAttribute('aria-pressed', String(repeatMode !== 'off'));
  // What a screen reader says on the button: the mode it is in now
  btn.setAttribute('aria-label', { off: 'التكرار متوقف', all: 'تكرار الكل', one: 'تكرار المقطع' }[repeatMode]);
  setIcon(btn.querySelector('.ic'), repeatMode === 'one' ? 'repeat-one' : 'repeat');
  toast({ off: 'التكرار متوقف', all: 'تكرار القائمة', one: 'تكرار المقطع الحالي' }[repeatMode]);
};

window.toggleAutoplay = () => {
  isAutoplay = !isAutoplay;
  store.set('sawt_autoplay', isAutoplay);
  paintAutoplay();
};
function paintAutoplay() {
  const sw = $('fp-autoplay-switch');
  sw.classList.toggle('on', isAutoplay);
  sw.setAttribute('aria-checked', String(isAutoplay));
}

// Radio from the track playing: what follows it becomes its song radio
window.startRadio = () => {
  if (!currentTrack) return;
  queue = radioOf(currentTrack, 50);
  queueOriginal = null;
  queueIndex = 0;
  rememberPlayedFrom({ kind: 'radio', id: currentTrack.id });
  playingFrom = `${currentTrack.title} الراديو`;
  $('fp-context').textContent = playingFrom;
  updateQueueUI();
  paintPlayButtons();
  toast(playingFrom);
};

// Repeat-one replays here rather than with audio.loop, which never fires
// 'ended' and so kept the "end of current track" sleep timer from stopping
audio.addEventListener('ended', () => {
  if (currentTrack) setResume(currentTrack.id, null); // heard to the end
  if (sleepAtEnd) { setSleepTimer('off'); return; }
  if (repeatMode === 'one') { audio.currentTime = 0; audio.play().catch(() => {}); return; }
  playNext(true);
});
audio.addEventListener('play', () => { wantsToPlay = true; paintPlayButtons(); });
audio.addEventListener('pause', () => { paintPlayButtons(); saveLastPosition(); });
audio.addEventListener('playing', () => {
  failedInARow = 0;
  // Playing again: the connection is fine
  rec.started = true;
  rec.broken = false;
  rec.interrupted = false;
  rec.attempts = 0;
  clearRecoveryTimers();
  // One listen per play (same counter as the website and the phone app)
  if (currentTrack && countedListen !== currentTrack.id) {
    countedListen = currentTrack.id;
    currentTrack.listens++;
    supabase.rpc('increment_listens', { row_id: Number(currentTrack.id) }).then(({ error }) => {
      if (error) console.warn('increment_listens failed:', error.message);
    });
  }
});
// A file that won't play (missing, or offline and not downloaded) is skipped,
// a few in a row at most so a dead connection doesn't run through the queue
audio.addEventListener('error', () => {
  if (!currentTrack || !audio.error || !wantsToPlay) return; // a restored track reports when played
  // The connection dropped once the file had begun to come (a network error), or
  // part way through: the same track again from where it was, not the next one
  // (see "A track whose connection drops"). One that couldn't be had at all
  // (missing, or offline and not downloaded) is skipped as before
  if (shouldRetry(audio.error.code, rec.started)) { recoverAudio(); return; }
  if (failedInARow < 3 && playNext(true)) {
    failedInARow++;
    toast('تعذر تشغيل المقطع، انتقلنا إلى التالي');
  } else {
    failedInARow = 0;
    audio.pause(); // a failed load still counts as "playing": show the play button again
    toast(navigator.onLine ? 'تعذر تشغيل هذا المقطع' : 'لا يوجد اتصال، وهذا المقطع غير منزّل');
  }
});

// ─── A track whose connection drops ─────────────────────────────────────────
// The same file asked for again (a new connection), back where it was
async function reloadCurrent(play) {
  const track = currentTrack;
  if (!track) return;
  clearRecoveryTimers();
  rec.broken = false;
  rec.resumeAt = rec.pos;
  const url = await playUrl(track);
  if (currentTrack !== track) return; // another track was chosen meanwhile
  await loadSource(url);
  if (currentTrack !== track) return; // another track was chosen meanwhile
  if (play) audio.play().catch((err) => { if (err.name !== 'AbortError') console.warn('play failed:', err); });
}

// Stopped by the connection: tried again after a growing wait while it was
// meant to be playing; paused by the listener, it is read again when they press play
function recoverAudio() {
  clearRecoveryTimers();
  rec.broken = true;
  if (audio.paused && !rec.interrupted) return;
  rec.interrupted = true;
  if (rec.attempts >= MAX_ATTEMPTS) {
    audio.pause(); // the play button again: pressing it tries once more
    toast(navigator.onLine === false ? 'انقطع الاتصال، اضغط تشغيل للمتابعة حين يعود' : 'تعذر متابعة المقطع، اضغط تشغيل للمحاولة مجدداً');
    return;
  }
  rec.timer = setTimeout(() => {
    rec.timer = 0;
    if (navigator.onLine !== false) reloadCurrent(true); // offline: when it is back ('online' below)
  }, reconnectDelay(rec.attempts++));
}

// Where it is (not while the file is read again, when the element says 0)
const keepPosition = () => {
  if (rec.resumeAt == null && !audio.seeking && audio.readyState > 0) rec.pos = audio.currentTime;
};
audio.addEventListener('timeupdate', keepPosition);
audio.addEventListener('seeked', keepPosition);
// Moved elsewhere in it (from any control): that is where it is, even while its data is on the way
audio.addEventListener('seeking', () => { if (rec.resumeAt == null) rec.pos = audio.currentTime; });
audio.addEventListener('loadedmetadata', () => {
  if (rec.resumeAt == null) return;
  const at = rec.resumeAt;
  rec.resumeAt = null;
  if (at > 0 && !(audio.duration && at >= audio.duration)) audio.currentTime = at;
});
audio.addEventListener('progress', () => { rec.lastData = Date.now(); });

// Waiting for data that doesn't come, without an error (some browsers wait for
// good on a connection that is gone): a track that was playing stands still and
// no data at all comes in for a while. A slow connection that still brings some is left to go on
function watchStall() {
  if (!wantsToPlay || !rec.started || rec.stall || rec.broken || audio.paused) return;
  const at = audio.currentTime;
  const check = () => {
    rec.stall = 0;
    if (audio.paused || Math.abs(audio.currentTime - at) >= 0.5) return;
    if (Date.now() - rec.lastData < STALL_MS) { rec.stall = setTimeout(check, STALL_MS); return; }
    recoverAudio();
  };
  rec.stall = setTimeout(check, STALL_MS);
}
audio.addEventListener('waiting', watchStall);
audio.addEventListener('stalled', watchStall);

// Back online: what stopped for the connection while playing goes on at once
window.addEventListener('online', () => {
  if (!currentTrack || !rec.broken || !rec.interrupted) return;
  rec.attempts = 0;
  reloadCurrent(true);
});

// Moving in the track (the progress bar, the lock screen): after a dropped
// connection the file is read again from there
function seekAudio(t) {
  rec.pos = t;
  if (rec.resumeAt != null) rec.resumeAt = t; // being read again: it goes on from here, not where it was
  if (rec.broken || (audio.error && rec.started)) {
    rec.broken = true;
    if (!audio.paused || rec.interrupted) { rec.attempts = 0; reloadCurrent(true); }
    return;
  }
  audio.currentTime = t;
}

let lastSaved = 0;
audio.addEventListener('timeupdate', () => {
  updateProgressUI();
  if (Date.now() - lastSaved > 5000) saveLastPosition();
});
audio.addEventListener('loadedmetadata', updateProgressUI);

// The queue kept with it (as the phone app's): up to this many tracks round the
// one playing, so the app reopens on the whole list, not that track alone
const MAX_SAVED_QUEUE = 300;
let savedQueueKey = '';

function saveLastPosition() {
  if (!currentTrack) return;
  lastSaved = Date.now();
  // While the file is read again after a dropped connection, the element says 0: where it was
  const t = Math.floor(rec.resumeAt ?? (audio.currentTime || 0));
  store.set(own('sawt_last'), { id: currentTrack.id, t });
  const from = Math.max(0, queueIndex - 100);
  const ids = queue.slice(from, from + MAX_SAVED_QUEUE).map((x) => x.id);
  const key = `${own('')}|${ids.join(',')}|${queueSource?.kind}:${queueSource?.id}`;
  if (key !== savedQueueKey) {
    savedQueueKey = key;
    store.set(own('sawt_last_queue'), { ids, source: queueSource, from: playingFrom });
  }
  // A long track is carried on from here next time; heard to (nearly) the end, from the start.
  // Its length as the file says, else as the library has it ("1:02:03")
  const d = isFinite(audio.duration) && audio.duration > 0 ? audio.duration
    : String(currentTrack.duration || '').split(':').reduce((a, x) => a * 60 + (Number(x) || 0), 0);
  if (d >= LONG_TRACK) setResume(currentTrack.id, t >= RESUME_FROM && t < d - END_MARGIN ? t : null);
}

// Nothing playing and nothing queued, the mini player gone (another account's listening was)
function clearPlayer() {
  wantsToPlay = false;
  resetRecovery();
  audio.pause();
  loadToken++;
  if (hls) { hls.destroy(); hls = null; }
  audio.removeAttribute('src');
  audio.load();
  currentTrack = null;
  queue = [];
  queueIndex = 0;
  queueOriginal = null;
  queueSource = null;
  playingFrom = '';
  countedListen = null;
  const mini = $('mini-player');
  mini.classList.remove('active');
  mini.style.display = 'none';
  document.body.classList.remove('has-player');
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = null;
  paintPlayButtons();
}

// Reopening the app shows the last track, paused where it was left
function restoreLastTrack() {
  const last = store.get(own('sawt_last'), null);
  const track = last && trackById.get(String(last.id));
  if (!track || currentTrack) return;
  // With the queue it was played in, when that was kept with it
  const saved = store.get(own('sawt_last_queue'), null);
  const list = (saved?.ids || []).map((id) => trackById.get(String(id))).filter(Boolean);
  const at = list.findIndex((x) => x.id === track.id);
  if (at >= 0) {
    queue = list;
    queueIndex = at;
    queueSource = saved.source || null;
    playingFrom = saved.from || '';
  } else {
    queue = [track];
    queueIndex = 0;
  }
  playTrack(track, { autoplay: false, startAt: last.t || 0 });
}

function paintPlayButtons() {
  const playing = !audio.paused;
  document.body.classList.toggle('np-playing', playing);
  [$('mp-play-btn'), $('fp-play-btn')].forEach((b) => setIcon(b.querySelector('.ic'), playing ? 'pause' : 'play', { fill: true }));
  const td = $('td-play-btn');
  setIcon(td.querySelector('.ic'), playing && currentTrack?.id === td.dataset.trackId ? 'pause' : 'play', { fill: true });
  document.querySelectorAll('[data-plays]').forEach(paintPlayButton);
  document.querySelectorAll('[data-mirror]').forEach((b) => { b.innerHTML = $(b.dataset.mirror).innerHTML; });
  document.querySelectorAll('.short-card').forEach(paintShortCard);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}

let isDragging = false;
const RING = 2 * Math.PI * 21.75; // the ring's length (r = 21.75 in a 46 box)
// A text written only when it changes (the times, a few times a second while a
// track plays: the same text written again still had the page laid out again)
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
function updateProgressUI() {
  const d = audio.duration;
  if (!d || !isFinite(d)) return;
  const pct = (audio.currentTime / d) * 100;
  // The mini player's ring: its gold part grows round the play button
  $('mp-ring-fill').style.strokeDashoffset = String(RING * (1 - Math.min(pct, 100) / 100));
  if (!isDragging) {
    const range = $('fp-progress');
    range.value = pct;
    range.style.setProperty('--pct', `${pct}%`);
    setText($('fp-current-time'), formatTime(audio.currentTime));
  }
  setText($('fp-total-time'), formatTime(d));
  if ('mediaSession' in navigator && navigator.mediaSession.setPositionState) {
    try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: audio.playbackRate }); } catch { /* ignore */ }
  }
}

const progress = $('fp-progress');
progress.addEventListener('input', (e) => {
  isDragging = true;
  e.target.style.setProperty('--pct', `${e.target.value}%`);
  if (audio.duration) $('fp-current-time').textContent = formatTime((e.target.value / 100) * audio.duration);
});
progress.addEventListener('change', (e) => {
  isDragging = false;
  if (audio.duration && isFinite(audio.duration)) seekAudio((e.target.value / 100) * audio.duration);
});

function updateNowPlaying() {
  const t = currentTrack;
  const mini = $('mini-player');
  if (mini.style.display !== 'flex') { mini.style.display = 'flex'; void mini.offsetWidth; }
  if (!$('full-player-view').classList.contains('open')) mini.classList.add('active');
  document.body.classList.add('has-player');

  $('mp-cover').src = thumb(t.coverImage, 48);
  marquee($('mp-title'), t.title);
  marquee($('mp-reciter'), t.reciterName);
  $('mp-ring-fill').style.strokeDashoffset = String(RING);
  $('fp-context').textContent = playingFrom;
  $('fp-cover').src = thumb(t.coverImage, 400);
  paintPlayerColor(t);
  $('fp-title').textContent = t.title;
  $('fp-artist').textContent = t.reciterName;
  $('fp-artist').onclick = () => closeOverlayThen(() => openArtistDetail(t.reciterName));
  paintPlayerLyrics(t, lyricsLoading(t));
  paintPlayerExtras(t);
  paintSocialButtons();
  Promise.all([loadDetails(t), loadSynced(t)]).then(() => {
    if (currentTrack !== t) return;
    paintPlayerLyrics(t, false);
    if (syncedLyrics.get(t.id)?.state.status === 'processing') followLyrics(t);
  });
  // The credits once both are in (who uploaded it among them), drawn once
  Promise.all([loadDetails(t), loadSocial(t)]).then(() => {
    if (currentTrack !== t) return;
    paintCredits(t, reciterForTrack(t));
    paintSocialButtons();
  });
  $('ly-title').textContent = t.title;
  $('ly-artist').textContent = t.reciterName;
  $('mp-like-btn').dataset.trackId = t.id;
  $('fp-like-btn').dataset.trackId = t.id;
  $('fp-current-time').textContent = '0:00';
  $('fp-total-time').textContent = t.duration || '0:00';

  const similar = $('fp-similar-list');
  similar.innerHTML = '';
  // The reciter's own work is under "explore" above: similar = other reciters
  const others = similarTo(t, 40).filter((x) => x.reciterName !== t.reciterName);
  (others.length >= 3 ? others : similarTo(t, 8)).slice(0, 8)
    .forEach((x) => similar.appendChild(squareCard(x, () => playFromList([x, ...similarTo(x, 20)], 0))));
  updateQueueUI();
  refreshLikeButtons();
  paintPlayButtons();
  markPlayingRows();

  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.reciterName,
      album: 'صوت الأحزان',
      artwork: [96, 256, 512].map((s) => ({ src: thumb(t.coverImage, s / 2), sizes: `${s}x${s}` })),
    });
  }
}

// Names too long to show whole scroll by, again and again (Spotify's): two
// copies side by side, moving one copy's width plus the gap
function marquee(box, text) {
  box.classList.remove('moving');
  box.innerHTML = `<span class="mq">${esc(text)}</span>`;
  requestAnimationFrame(() => {
    const one = box.firstElementChild;
    if (!one || one.offsetWidth <= box.clientWidth + 1) return;
    const dist = one.offsetWidth + 40;
    box.innerHTML = `<span class="mq-track"><span class="mq">${esc(text)}</span><span class="mq" aria-hidden="true">${esc(text)}</span></span>`;
    box.style.setProperty('--mq-dist', `${dist}px`);
    box.style.setProperty('--mq-time', `${Math.max(dist / 32, 4) / 0.85}s`);
    box.classList.add('moving');
  });
}


// ─── Full player: about the reciter, credits, more of their work ───
const UNKNOWN_RECITER = 'مجهول';
const reciterForTrack = (t) => reciterOf(t) || { name: t.reciterName, dbId: t.reciterDbId, image: '', count: 0 };

function paintPlayerExtras(t) {
  const r = reciterForTrack(t);
  const known = r.name !== UNKNOWN_RECITER;
  const works = [...tracksOf(t.reciterName)].sort((a, b) => b.listens - a.listens);
  const openReciter = () => closeOverlayThen(() => openArtistDetail(t.reciterName));

  // 1. About the reciter: photo, numbers, their best-known work (the reciters table has no bio)
  $('fp-about').style.display = known ? '' : 'none';
  $('fp-about-img').src = thumb(r.image || t.coverImage, 400);
  $('fp-about-name').textContent = r.name;
  $('fp-about-stats').textContent = `${tracksCount(works.length)} • ${listensCount(works.reduce((sum, x) => sum + x.listens, 0))}`;
  const famous = works.slice(0, 3).map((x) => `«${x.title}»`).join('، ');
  const about = famous ? `أشهر أعماله في صوت الأحزان: ${famous}.` : '';
  $('fp-about-text').textContent = about;
  $('fp-about-text').style.display = about ? '' : 'none';
  $('fp-about').onclick = openReciter;
  $('fp-about-follow').replaceChildren(followButton(r));

  // 2. Credits
  paintCredits(t, r);

  // 3. Explore: the reciter's most listened work
  const explore = works.filter((x) => x.id !== t.id).slice(0, 10);
  $('fp-explore').style.display = known && explore.length >= 2 ? '' : 'none';
  $('fp-explore-title').textContent = `فلنستكشف الإبداعات: من ${r.name}`;
  $('fp-explore-all').onclick = openReciter;
  const list = $('fp-explore-list');
  list.innerHTML = '';
  list.scrollLeft = 0;
  explore.forEach((x, i) => list.appendChild(exploreCard(x, () => playFromList(explore, i))));
  paintFollowButtons();
}

function creditRow(name, role, reciter = null) {
  const row = document.createElement('div');
  row.className = 'credit-row';
  // The name in its own direction (a listener's may be in Latin letters), the row as the page
  row.innerHTML = `<div class="credit-text"><div class="credit-name ellipsis"><span dir="auto">${esc(name)}</span></div><div class="credit-role">${esc(role)}</div></div>`;
  if (reciter) row.appendChild(followButton(reciter, { small: true }));
  return row;
}

function paintCredits(t, r) {
  const box = $('fp-credits-list');
  box.innerHTML = '';
  if (r.name !== UNKNOWN_RECITER) box.appendChild(creditRow(r.name, 'الأداء • رادود رئيسي', r));
  (t.credits || []).forEach((c) => box.appendChild(creditRow(c.name, c.role)));
  const by = uploaderName(socialOf(t));
  if (by) box.appendChild(creditRow(by, 'رفع بواسطة'));
  box.appendChild(creditRow('صوت الأحزان', 'المصدر'));
  $('fp-credits-all').onclick = () => openCredits(t, r);
  paintFollowButtons();
}

// "Show all": every detail the library has about the track
function openCredits(t, r) {
  $('credits-track').textContent = `${t.title} — ${t.reciterName}`;
  const box = $('credits-full');
  box.innerHTML = '';
  const group = (title, rows) => {
    const g = document.createElement('div');
    g.className = 'credits-group';
    g.innerHTML = `<h3>${esc(title)}</h3>`;
    rows.forEach((row) => g.appendChild(row));
    box.appendChild(g);
  };
  if (r.name !== UNKNOWN_RECITER) group('الأداء', [creditRow(r.name, 'رادود رئيسي', r)]);
  const writers = t.credits || [];
  group('الكلمات والألحان', writers.length ? writers.map((c) => creditRow(c.name, c.role)) : [creditRow('غير مذكور', 'الشاعر • الملحّن')]);
  const cat = categoryOf(t);
  const about = [];
  if (cat) about.push(creditRow(cat.title, 'التصنيف'));
  if (t.duration) about.push(creditRow(t.duration, 'المدة'));
  if (uploadDate(t.addedAt)) about.push(creditRow(uploadDate(t.addedAt), 'تاريخ الرفع'));
  about.push(creditRow(formatCount(t.listens), 'مرات الاستماع'));
  group('عن المقطع', about);
  const by = uploaderName(socialOf(t));
  group('المصدر', [creditRow('صوت الأحزان', 'النشر'), ...(by ? [creditRow(by, 'رفع بواسطة')] : [])]);
  paintFollowButtons();
  openSheet('credits-modal');
}

function exploreCard(t, onClick) {
  const card = document.createElement('div');
  card.className = 'explore-card';
  const img = esc(thumb(t.coverImage, 160));
  card.innerHTML = `
    <img src="${img}" alt="" class="explore-bg" loading="lazy" />
    <img src="${img}" alt="" class="explore-cover" loading="lazy" />
    <div class="explore-shade"></div>
    <span class="explore-play">${icon('play', { fill: true })}</span>
    <div class="explore-text">
      <div class="explore-title">${esc(t.title)}</div>
      <div class="explore-sub">${t.listens ? listensCount(t.listens) : esc(t.reciterName)}</div>
    </div>`;
  return clickable(card, onClick);
}

// Every follow button on screen (reciter page, player, credits) shows the same state
function paintFollowButtons() {
  document.querySelectorAll('[data-follow]').forEach(paintFollowButton);
}
// "متابعة", or the gold outline with user-check; it draws in and pops when they follow
function paintFollowButton(b) {
  const on = lib.follows.has(b.dataset.follow);
  const was = b.dataset.state;
  b.dataset.state = on ? 'on' : 'off';
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? `تتابع ${b.dataset.follow}` : `متابعة ${b.dataset.follow}`);
  if (was === b.dataset.state) return;
  b.classList.toggle('on', on);
  b.innerHTML = b.classList.contains('capsule') ? `<span>${on ? 'تتم المتابعة' : 'متابعة'}</span>`
    : on ? icon('following') : '<span>متابعة</span>';
  const fresh = was === undefined && followedNow?.name === b.dataset.follow && Date.now() - followedNow.at < 500;
  if (on && (was === 'off' || fresh)) {
    b.classList.remove('pop');
    void b.offsetWidth; // restart the animation
    b.classList.add('pop');
  }
}

function updateQueueUI() {
  if ($('queue-modal').style.display === 'flex') renderQueueSheet();
  const box = $('fp-queue-list');
  box.innerHTML = '';
  const upcoming = queue.slice(queueIndex + 1, queueIndex + 6);
  if (!upcoming.length) {
    box.innerHTML = `<div class="muted" style="text-align: center; padding: 10px;">${isAutoplay ? 'ستُشغَّل مقاطع مشابهة تلقائياً' : 'لا توجد مقاطع تالية في القائمة'}</div>`;
    return;
  }
  upcoming.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'track-item';
    row.innerHTML = `
      <img src="${esc(thumb(t.coverImage, 45))}" class="track-img" style="width: 45px; height: 45px;" alt="" />
      <div class="track-info"><div class="track-title">${esc(t.title)}</div><div class="track-artist">${esc(t.reciterName)}</div></div>`;
    box.appendChild(clickable(row, () => { queueIndex += i + 1; playTrack(queue[queueIndex]); }));
  });
}

function refreshLikeButtons() {
  paintFollowButtons();
  document.querySelectorAll('[data-like-add]').forEach(paintLikeAdd);
  document.querySelectorAll('#fp-like-btn').forEach((btn) => {
    const liked = !!btn.dataset.trackId && lib.likes.has(btn.dataset.trackId);
    btn.classList.toggle('liked', liked);
    btn.setAttribute('aria-pressed', String(liked));
    setIcon(btn.querySelector('.ic'), 'heart', { fill: liked });
  });
  // The mini player's and the track page's (+): a gold ✓ once liked, with its animation when it changes
  document.querySelectorAll('#mp-like-btn, #td-like-btn').forEach((btn) => {
    const liked = !!btn.dataset.trackId && lib.likes.has(btn.dataset.trackId);
    const changed = btn.dataset.for === btn.dataset.trackId && btn.classList.contains('on') !== liked;
    btn.dataset.for = btn.dataset.trackId || '';
    btn.classList.toggle('liked', liked);
    paintAddLib(btn, liked, ['إضافة إلى المفضلة', 'في المفضلة']);
    if (changed) playAddLib(btn, liked);
    else btn.classList.remove('pop', 'unpop');
  });
}
$('mp-like-btn').innerHTML = ADD_LIB_ART;
$('td-like-btn').innerHTML = ADD_LIB_ART;
$('mp-like-btn').onclick = (e) => { e.stopPropagation(); navigator.vibrate?.(8); if (currentTrack) toggleLike(currentTrack); };
$('fp-like-btn').onclick = () => { if (currentTrack) toggleLike(currentTrack); };

// Lock screen / notification controls
if ('mediaSession' in navigator) {
  const ms = navigator.mediaSession;
  const set = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* unsupported */ } };
  // Play and pause as the app's own button (it reads a dropped file again)
  set('play', () => { if (audio.paused) togglePlay(); });
  set('pause', () => { if (!audio.paused) togglePlay(); });
  set('previoustrack', () => playPrev());
  set('nexttrack', () => playNext());
  set('seekbackward', (d) => { seekAudio(Math.max(0, audio.currentTime - (d.seekOffset || 10))); });
  set('seekforward', (d) => { seekAudio(Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10))); });
  set('seekto', (d) => { seekAudio(d.seekTime); });
}

// Full player and lyrics
function openFullPlayer() {
  if (!currentTrack) return;
  const fp = $('full-player-view');
  openOverlay(() => { fp.classList.add('open'); $('mini-player').classList.remove('active'); setThemeColor(nowShades?.vivid); },
    () => { fp.classList.remove('open'); if (currentTrack) $('mini-player').classList.add('active'); setThemeColor(); });
}
$('mini-player').addEventListener('click', (e) => { if (!e.target.closest('button')) openFullPlayer(); });

// ─── Lyrics ───
// The words written for the track playing, each line lit in gold as it is
// sung once the site has timed them (synced_lyrics.js); else as written. A
// signed-in listener who opens written words not yet timed has them timed (a
// minute or so), kept for everyone after. Nothing is asked for by itself as
// tracks play: only when the listener opens them (each account has 5 a day).
// A track nobody wrote words for shows no lyrics card at all.

const isNow = (t) => currentTrack?.id === t.id;
function setSynced(t, state) {
  syncedLyrics.set(t.id, { state, at: Date.now() });
  if (isNow(t)) paintPlayerLyrics(t, lyricsLoading(t));
}

function loadSynced(t, fresh = false) {
  const known = syncedLyrics.get(t.id);
  const keep = known && known.state.status !== 'processing' && known.state.reason !== 'offline'
    && (known.state.status === 'done' || Date.now() - known.at < LYRICS_FRESH_MS);
  if (keep && !fresh) return Promise.resolve(known.state);
  if (!lyricsReads.has(t.id)) {
    lyricsReads.set(t.id, readLyrics(SITE_URL, t.id)
      .then((state) => {
        // While this listener's request is out, only the lines themselves change what they see
        if (!lyricsAsks.has(t.id) || state.status === 'done') syncedLyrics.set(t.id, { state, at: Date.now() });
        return syncedLyrics.get(t.id)?.state || state;
      })
      .finally(() => lyricsReads.delete(t.id)));
  }
  return lyricsReads.get(t.id);
}

// Read again every few seconds while they are being timed (here or for another listener)
function followLyrics(t) {
  if (lyricsFollowed.has(t.id)) return;
  lyricsFollowed.add(t.id);
  let polls = 0;
  const next = () => setTimeout(async () => {
    polls++;
    await loadSynced(t, true);
    if (isNow(t)) paintPlayerLyrics(t, lyricsLoading(t));
    const writing = syncedLyrics.get(t.id)?.state.status === 'processing';
    if (writing && polls < MOST_POLLS && (isNow(t) || lyricsAsks.has(t.id))) next();
    else lyricsFollowed.delete(t.id);
  }, POLL_MS);
  next();
}

// Has the written words timed now: a signed-in listener (not a guest); never
// for a track with no words written
async function askLyrics(t) {
  if (lyricsAsks.has(t.id)) return;
  const text = writtenText(syncedLyrics.get(t.id)?.state, t.lyrics);
  if (!text) return;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token || !signedInUser()) {
    setSynced(t, { status: 'blocked', reason: currentUser ? 'guest' : 'sign-in', text });
    return;
  }
  const asking = requestLyrics(SITE_URL, t.id, session.access_token, text);
  lyricsAsks.set(t.id, asking);
  setSynced(t, { status: 'processing', text });
  followLyrics(t);
  const state = await asking;
  lyricsAsks.delete(t.id);
  if (syncedLyrics.get(t.id)?.state.status !== 'done') setSynced(t, state);
  if (state.status === 'processing') followLyrics(t); // the connection dropped: read on until they come
}

// The player's card: the line being sung (gold) and the two after it; else the
// written words; hidden when none were written
function paintPlayerLyrics(t, loading) {
  const synced = syncedLyrics.get(t.id)?.state || null;
  const card = loading && synced?.status !== 'done' ? { kind: 'note', text: 'جارٍ تحميل الكلمات...' }
    : cardFor(synced, t.lyrics);
  const preview = $('fp-lyrics-preview');
  $('fp-lyrics-box').style.display = card.kind === 'hidden' ? 'none' : '';
  preview.classList.toggle('synced', card.kind === 'lines');
  preview.classList.toggle('note', card.kind === 'note');
  previewLine = -2;
  // Under the cover: the same words, while they are there
  const under = $('fp-cover-lyrics');
  under.style.display = card.kind === 'lines' || card.kind === 'text' ? '' : 'none';
  under.classList.remove('moved');
  if (card.kind === 'lines') paintLyricsPreview();
  else {
    preview.textContent = card.text || '';
    // Written, not yet timed: its first two lines, as written
    under.innerHTML = card.kind === 'text'
      ? card.text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2).map((l) => `<div class="plain">${esc(l)}</div>`).join('')
      : '';
  }
  paintLyricsView();
}

function paintLyricsPreview() {
  const t = currentTrack;
  const s = t && syncedLyrics.get(t.id)?.state;
  if (s?.status !== 'done') return;
  const i = activeLine(s.lines, audio.currentTime || 0);
  if (i === previewLine) return;
  previewLine = i;
  const from = Math.max(i, 0);
  $('fp-lyrics-preview').innerHTML = s.lines.slice(from, from + 3)
    .map((l, k) => `<div class="${k === 0 && i >= 0 ? 'on' : ''}">${esc(l.text)}</div>`).join('');
  // Under the cover: the line sung and the next, coming up as the voice moves on
  const under = $('fp-cover-lyrics');
  under.innerHTML = s.lines.slice(from, from + 2)
    .map((l, k) => `<div class="${k === 0 && i >= 0 ? 'on' : ''}">${esc(l.text)}</div>`).join('');
  under.classList.remove('moved');
  if (i >= 0) { void under.offsetWidth; under.classList.add('moved'); }
}
audio.addEventListener('timeupdate', paintLyricsPreview);
audio.addEventListener('seeked', paintLyricsPreview);

// The lyrics view: the lines, the one sung lit and brought to the middle (left
// where the listener scrolled for a few seconds); a line pressed plays from it

function paintLyricsView() {
  const t = currentTrack;
  if (!t) return;
  const box = $('lyrics-content');
  const s = syncedLyrics.get(t.id)?.state || null;
  const text = writtenText(s, t.lyrics);
  if (s?.status === 'done') {
    const key = `${t.id}:lines`;
    if (viewDrawn === key) return;
    viewDrawn = key;
    viewLine = -2;
    box.classList.add('synced');
    box.innerHTML = s.lines.map((l, i) => `<button type="button" class="ly-line" data-i="${i}"><span class="ly-words">${esc(l.text)}</span></button>`).join('')
      + `<p class="ly-machine">${esc(MACHINE_NOTE)}</p>`;
    return;
  }
  let note = '';
  let more = '';
  let act = '';
  const reason = s?.status === 'blocked' ? s.reason : '';
  if (s?.status === 'processing' && text) { note = TIMING_SAID; more = TIMING_MORE; }
  else if (text && (s?.status === 'none' || reason === 'sign-in' || reason === 'guest')) {
    // Written, not yet timed: timed on request, for a listener who may ask
    if (signedInUser()) act = 'ask';
    else { note = BLOCKED_SAID[currentUser ? 'guest' : 'sign-in']; act = 'signin'; }
  } else if (text && ['limit-account', 'limit-site', 'too-long', 'busy'].includes(reason)) {
    note = BLOCKED_SAID[reason];
    if (reason === 'busy') act = 'retry';
  } else if (!text) {
    // Failed or not, the written words are shown as they are; without them there is nothing
    note = !s ? 'جارٍ تحميل الكلمات...' : reason === 'offline' ? BLOCKED_SAID.offline : s.status === 'none' ? NONE_SAID : NO_LYRICS;
    if (reason === 'offline') act = 'retry';
  }
  const key = `${t.id}:${note}:${act}:${text}`;
  if (viewDrawn === key) return;
  viewDrawn = key;
  box.classList.remove('synced');
  box.innerHTML = (note || act ? `<div class="ly-state${s?.status === 'processing' ? ' writing' : ''}" aria-live="polite">
      ${s?.status === 'processing' ? '<div class="ly-wave" aria-hidden="true"><span></span><span></span><span></span><span></span></div>' : ''}
      ${note ? `<p class="ly-said">${esc(note)}</p>` : ''}
      ${more ? `<p class="ly-more">${esc(more)}</p>` : ''}
      ${act ? `<button type="button" class="ly-act" data-act="${act}">${LYRICS_ACTS[act]}</button>` : ''}
    </div>` : '')
    + (text ? `<div class="ly-text">${esc(text)}</div>` : '');
}

function lightLine(i, instant) {
  viewLine = i;
  const lines = $('lyrics-content').querySelectorAll('.ly-line');
  lines.forEach((el, k) => { el.classList.toggle('on', k === i); el.classList.toggle('past', k < i); });
  if (Date.now() < heldUntil) return;
  const el = lines[Math.max(i, 0)];
  if (!el) return;
  const view = $('lyrics-view');
  const top = view.scrollTop + el.getBoundingClientRect().top - view.getBoundingClientRect().top - (view.clientHeight - el.offsetHeight) / 2;
  view.scrollTo({ top: Math.max(0, top), behavior: instant ? 'auto' : 'smooth' });
}

function lyricsTick() {
  lyricsFrame = 0;
  if (!$('lyrics-view').classList.contains('open')) return;
  const t = currentTrack;
  const s = t && syncedLyrics.get(t.id)?.state;
  if (s?.status === 'done' && viewDrawn === `${t.id}:lines`) {
    const i = activeLine(s.lines, audio.currentTime || 0);
    if (i !== viewLine) lightLine(i, viewLine === -2);
  }
  lyricsFrame = requestAnimationFrame(lyricsTick);
}

// Scrolled by the listener (not by the lines following the voice): left there a while
for (const type of ['wheel', 'touchmove', 'keydown']) {
  $('lyrics-view').addEventListener(type, () => { heldUntil = Date.now() + HOLD_MS; }, { passive: true });
}
$('lyrics-content').addEventListener('click', (e) => {
  const t = currentTrack;
  if (!t) return;
  const line = e.target.closest('.ly-line');
  if (line) {
    const s = syncedLyrics.get(t.id)?.state;
    const l = s?.status === 'done' ? s.lines[Number(line.dataset.i)] : null;
    if (!l) return;
    heldUntil = 0;
    seekAudio(l.time);
    if (audio.paused) togglePlay();
    return;
  }
  const act = e.target.closest('.ly-act')?.dataset.act;
  if (act === 'ask') askLyrics(t);
  else if (act === 'signin') closeOverlayThen(() => openAuthModal());
  else if (act === 'retry') {
    if (syncedLyrics.get(t.id)?.state.reason === 'busy') askLyrics(t);
    else loadSynced(t, true).then(() => { if (isNow(t)) paintPlayerLyrics(t, lyricsLoading(t)); });
  }
});

window.openLyricsView = () => {
  const view = $('lyrics-view');
  const t = currentTrack;
  heldUntil = 0;
  viewLine = -2;
  if (t) paintLyricsView();
  openOverlay(() => {
    view.style.display = 'block';
    // From the top, unless the lines follow the voice (a hidden view keeps no scroll of its own)
    if (!$('lyrics-content').classList.contains('synced')) view.scrollTop = 0;
    void view.offsetWidth;
    view.classList.add('open');
    if (!lyricsFrame) lyricsFrame = requestAnimationFrame(lyricsTick);
  }, () => {
    view.classList.remove('open');
    cancelAnimationFrame(lyricsFrame);
    lyricsFrame = 0;
    setTimeout(() => { view.style.display = 'none'; }, 350);
  });
  // Written words not yet timed: timed now, for a listener who may ask
  const s = t && syncedLyrics.get(t.id)?.state;
  if (t && s?.status === 'none' && writtenText(s, t.lyrics) && signedInUser()) askLyrics(t);
};

// Its words changed (the track was edited): what the site said of the old ones is read again
function forgetSynced(t) {
  syncedLyrics.delete(t.id);
  viewDrawn = '';
  if (!isNow(t)) return;
  paintPlayerLyrics(t, lyricsLoading(t));
  loadSynced(t).then(() => { if (isNow(t)) paintPlayerLyrics(t, lyricsLoading(t)); });
}

// ─── Now-playing colour ───
// Taken from the cover (see color.js) and laid behind the player as a gradient
// into the dark, as Spotify does; the mini player, the lyrics card and the
// phone's status bar take shades of it.
let nowShades = null;
let shadesFor = null;          // the track the colour is being worked out for

// Worked out once per cover and kept on the device
const COLOR_STORE = 'sawt_cover_colors_v4'; // v4: the cover's colour at its depth, rich (as the phone app's)
// The colours worked out the earlier ways, no longer read
['sawt_cover_colors', 'sawt_cover_colors_v2', 'sawt_cover_colors_v3'].forEach((k) => { try { localStorage.removeItem(k); } catch { /* blocked */ } });
const coverShades = new Map(Object.entries(store.get(COLOR_STORE, {})));
function rememberShades(url, shades) {
  coverShades.set(url, shades);
  while (coverShades.size > 500) coverShades.delete(coverShades.keys().next().value); // oldest first
  store.set(COLOR_STORE, Object.fromEntries(coverShades));
}

// Before the cover's colour is known, or when no copy of it can be read: a
// quiet dark grey (a colour made up from the reciter's name showed first, and
// stayed when the cover was slow: a page tinted with a colour not its own)
const fallbackShades = () => NEUTRAL_SHADES;

// Reading a cover's pixels needs its server to allow it (CORS). Small copies
// are tried in turn: a public image service that does (wsrv.nl), then the
// site's own resized one (soutalahzan.com does not allow it yet: asked first,
// it only failed, a wasted request for every cover)
function colorSampleUrls(url) {
  let own;
  try {
    own = IMAGE_HOSTS.has(new URL(url).hostname)
      ? `https://soutalahzan.com/cdn-cgi/image/width=48,quality=70,format=auto,fit=scale-down/${url}`
      : url;
  } catch { return []; } // not a full URL
  return [`https://wsrv.nl/?url=${encodeURIComponent(url)}&w=48&h=48&fit=cover&output=jpg&q=70`, own];
}

function readShades(src) {
  return new Promise((resolve) => {
    const img = new Image();
    const done = (value) => { clearTimeout(timer); img.onload = img.onerror = null; resolve(value); };
    const timer = setTimeout(() => done(null), 8000);
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try { const hsl = dominantHsl(img); done(hsl ? playerShades(hsl) : null); } catch { done(null); } // pixels not readable
    };
    img.onerror = () => done(null);
    img.src = src;
  });
}

const unreadableCovers = new Set(); // tried this session with no luck: not again until the next one
async function coverShadesFor(t) {
  const url = t.coverImage;
  if (!url || unreadableCovers.has(url)) return fallbackShades(t);
  if (coverShades.has(url)) return coverShades.get(url);
  for (const src of colorSampleUrls(url)) {
    const shades = await readShades(src);
    if (shades) { rememberShades(url, shades); return shades; }
  }
  unreadableCovers.add(url);
  return fallbackShades(t);
}

function paintPlayerColor(t) {
  shadesFor = t;
  coverShadesFor(t).then((sh) => {
    if (shadesFor !== t) return;
    nowShades = sh;
    const root = document.documentElement.style;
    root.setProperty('--np-top', sh.vivid);
    root.setProperty('--np-mini', sh.mini);
    root.setProperty('--np-card', sh.card);
    if ($('full-player-view').classList.contains('open')) setThemeColor(sh.vivid);
  });
}

function setThemeColor(color = '#121212') {
  document.querySelector('meta[name="theme-color"]').setAttribute('content', color || '#121212');
}

// ─── Listening queue ───
function queueRow(t, onClick) {
  const row = document.createElement('div');
  row.className = 'track-item';
  row.dataset.trackId = t.id;
  row.innerHTML = `
    <img src="${esc(thumb(t.coverImage, 45))}" class="track-img" alt="" />
    <div class="track-info"><div class="track-title">${esc(t.title)}</div><div class="track-artist">${esc(t.reciterName)}</div></div>`;
  return onClick ? clickable(row, onClick) : row;
}

function renderQueueSheet() {
  if (!currentTrack) return;
  $('queue-now').replaceChildren(queueRow(currentTrack));
  const box = $('queue-next');
  box.innerHTML = '';
  const upcoming = queue.slice(queueIndex + 1, queueIndex + 101);
  $('queue-next-label').textContent = upcoming.length ? `التالي (${formatCount(queue.length - queueIndex - 1)})` : 'التالي';
  if (!upcoming.length) {
    box.innerHTML = `<div class="muted" style="padding: 6px 0 12px;">${isAutoplay ? 'ستُشغَّل مقاطع مشابهة تلقائياً' : 'لا توجد مقاطع تالية'}</div>`;
  }
  upcoming.forEach((t, i) => box.appendChild(queueRow(t, () => { queueIndex += i + 1; playTrack(queue[queueIndex]); })));
  markPlayingRows();
}

window.openQueue = () => {
  if (!currentTrack) return;
  renderQueueSheet();
  openSheet('queue-modal');
};

// ─── Connect to a device: Cast (Chrome) or AirPlay (Safari) where offered ───
// Bluetooth needs nothing from the page: the phone routes the sound itself.
document.body.appendChild(audio); // remote playback needs the element in the page
audio.hidden = true;
audio.setAttribute('x-webkit-airplay', 'allow');
const remote = audio.remote;
let remoteOffered = !!audio.webkitShowPlaybackTargetPicker;
try {
  remote?.watchAvailability((available) => { remoteOffered = available; })
    .catch(() => { remoteOffered = true; }); // can't watch: a prompt may still find devices
} catch { /* no remote playback */ }

function paintRemote() {
  const connected = remote?.state === 'connected';
  $('fp-devices-btn').classList.toggle('on', connected);
  $('device-this').classList.toggle('current', !connected);
  $('device-this-sub').textContent = connected ? 'الصوت يُشغَّل على جهاز آخر' : 'يتم التشغيل عليه الآن';
  const other = $('device-remote');
  other.style.display = remoteOffered || connected ? 'flex' : 'none';
  other.classList.toggle('current', connected);
  $('device-remote-name').textContent = connected ? 'متصل بجهاز آخر' : 'البحث عن أجهزة قريبة';
  $('device-remote-sub').textContent = connected ? 'اضغط لقطع الاتصال أو اختيار جهاز آخر' : 'تلفاز أو سماعة ذكية على شبكة الـ Wi-Fi نفسها';
}
remote?.addEventListener?.('connect', () => { paintRemote(); toast('تم الاتصال بالجهاز'); });
remote?.addEventListener?.('disconnect', () => { paintRemote(); toast('عاد التشغيل إلى هذا الجهاز'); });

window.openDevices = () => { paintRemote(); openSheet('devices-modal'); };
$('device-remote').onclick = () => {
  if (audio.webkitShowPlaybackTargetPicker) { audio.webkitShowPlaybackTargetPicker(); return; }
  if (!remote) return;
  remote.prompt().catch((e) => {
    if (e.name === 'NotFoundError') toast('لم يُعثر على أجهزة قريبة');
    else if (e.name !== 'AbortError' && e.name !== 'NotAllowedError') toast('لا يمكن الاتصال بجهاز آخر من هذا المتصفح');
  });
};

// ═══ Sleep timer ═════════════════════════════════════════════════════════════
let sleepTimeout = null;
let sleepEndsAt = 0;
let sleepAtEnd = false;
let sleepTicker = null;

function setSleepTimer(value) {
  clearTimeout(sleepTimeout);
  clearInterval(sleepTicker);
  sleepTimeout = null;
  sleepEndsAt = 0;
  sleepAtEnd = false;
  if (value === 'off') {
    // cleared above
  } else if (value === 'end') {
    sleepAtEnd = true;
    toast('سيتوقف التشغيل بنهاية المقطع الحالي');
  } else {
    const minutes = Number(value);
    sleepEndsAt = Date.now() + minutes * 60000;
    sleepTimeout = setTimeout(() => { audio.pause(); setSleepTimer('off'); toast('توقف التشغيل (مؤقت النوم)'); }, minutes * 60000);
    sleepTicker = setInterval(paintSleepTimer, 15000);
    toast(`سيتوقف التشغيل بعد ${minutes === 60 ? 'ساعة' : `${minutes} دقيقة`}`);
  }
  paintSleepTimer();
}

function paintSleepTimer() {
  let label = '';
  if (sleepAtEnd) label = 'نهاية المقطع';
  else if (sleepEndsAt) label = `${Math.max(1, Math.ceil((sleepEndsAt - Date.now()) / 60000))} د`;
  $('sleep-timer-label').textContent = label || 'متوقف';
  const badge = $('fp-sleep-badge');
  badge.style.display = label ? 'flex' : 'none';
  badge.querySelector('span').textContent = label;
}

window.openSleepTimerSheet = () => openSheet('sleep-modal');
document.querySelectorAll('[data-sleep]').forEach((b) => {
  b.onclick = () => closeOverlayThen(() => setSleepTimer(b.dataset.sleep));
});
$('fp-sleep-badge').onclick = () => openSleepTimerSheet();
paintSpeed();

// ═══ Account ═════════════════════════════════════════════════════════════════
let authMode = 'login';
const displayName = () => profile?.display_name || currentUser?.user_metadata?.full_name || currentUser?.email?.split('@')[0] || '';
const avatarUrl = () => profile?.avatar_url || currentUser?.user_metadata?.custom_avatar_url
  || currentUser?.user_metadata?.avatar_url || initialAvatar(displayName());

async function loadProfile() {
  profile = null;
  isAdmin = false;
  if (!currentUser || currentUser.is_anonymous) return;
  const { data } = await supabase.from('profiles').select('display_name,avatar_url').eq('id', currentUser.id).maybeSingle();
  profile = data || null;
  // The admin role as the account has it now (it may be given after they signed in)
  const uid = currentUser.id;
  supabase.auth.getUser().then(({ data: fresh }) => {
    if (currentUser?.id === uid) isAdmin = fresh?.user?.app_metadata?.role === 'admin';
  }).catch(() => {});
}

async function initAuth() {
  const { data: { session } } = await supabase.auth.getSession();
  currentUser = session?.user ?? null;
  // The kept session may have ended meanwhile: the guest's then
  if (switchOwner(currentUser?.id)) ownerChanged();
  await loadProfile();
  updateProfileUI();
  if (currentUser) syncFromCloud();
  if (isPasswordRecovery && currentUser) askNewPassword();
  if (authLinkError) sayLinkError(authLinkError);
  // Back from Google or Facebook: what they were doing when they chose to sign in.
  // Not signed in now (they gave up there): forgotten
  if (signedInUser() && !isPasswordRecovery) resumeAfterSignIn();
  else clearAction(sessionStorage);

  supabase.auth.onAuthStateChange(async (event, s) => {
    const before = currentUser?.id;
    currentUser = s?.user ?? null;
    if (currentUser?.id === before) {
      if (event === 'USER_UPDATED') updateProfileUI(); // name or photo changed
      return;
    }
    // Signed in, out, or into another account: its own library and listening, nothing of the one before
    if (switchOwner(currentUser?.id)) ownerChanged();
    await loadProfile();
    updateProfileUI();
    socialAccountChanged();
    if (currentTrack) paintPlayerLyrics(currentTrack, lyricsLoading(currentTrack)); // whether they may have the lyrics written
    if (currentUser) syncFromCloud();
  });

  // A guest uses the app as it is: the sign-in window opens only when they
  // choose to sign in, or try something that needs an account (askSignIn)
}

// Something that needs an account (sending tracks, editing one, their uploads):
// the sign-in window, and the attempt kept to carry on once they have signed in
function askSignIn(action) {
  rememberAction(sessionStorage, action);
  openAuthModal();
}

// Signed in: the attempt they made, carried on (false when there was none)
async function resumeAfterSignIn() {
  const action = takeAction(sessionStorage);
  if (!action) return false;
  if (action.kind === 'upload') {
    if (onUploadPage()) refreshOpenViews(); else openUploadPage();
  } else if (action.kind === 'myUploads') {
    if (navStack.at(-1)?.render === renderMyUploads) refreshOpenViews(); else openMyUploads();
  } else if (action.kind === 'edit') {
    await dataReady; // the track is looked up in the library
    if (!signedInUser()) return true;
    if (onEditPage(action.id)) refreshOpenViews(); else openEditTrack(action.id);
  }
  return true;
}

// The account changed: this browser's listening becomes the new owner's own.
// What the one before was playing stops and goes, and its lists, history,
// searches and the rest are read again from the new owner's keys. False when
// it is the same owner.
function switchOwner(id) {
  id = id || null;
  if (id === owner) return false;
  owner = id;
  closeReciterPicker();
  clearPlayer();
  lib.likes = ownLikes();
  lib.playlists = ownPlaylists();
  lib.follows = ownFollows();
  lib.downloads = new Set(store.get(own('sawt_downloads'), []).map(String));
  lib.history = store.get(own('sawt_history'), []);
  lib.plays = store.get(own('sawt_plays'), {});
  lib.hidden = new Set(store.get(own('sawt_hidden'), []));
  lib.excluded = new Set(store.get(own('sawt_excluded'), []));
  recentPlayed = store.get(own('sawt_recent_played'), []);
  savedMixes = store.get(own('sawt_mixes'), null);
  mixMemo = null;
  recentSearches = store.get(own('sawt_recent_searches'), []);
  resumeAt = new Map(store.get(own('sawt_resume'), []));
  feedback = store.get(own('sawt_feedback'), FEEDBACK_NONE);
  libVersion++;
  return true;
}

// The screens drawn again for the new owner, with its own last track (paused) in the player
function ownerChanged() {
  refreshLikeButtons();
  if (!allTracks.length) return;
  restoreLastTrack();
  refreshOpenViews();
}

// The profile's playlists: a card to make a new one first (one made from here
// shows beside it, not off the row's edge), then theirs, the newest first;
// "عرض الكل" opens the library on its playlists
function paintProfilePlaylists() {
  const lists = [...lib.playlists].reverse();
  const row = scroller([null, ...lists], (pl) => {
    const card = document.createElement('div');
    card.className = 'square-card';
    if (!pl) {
      card.innerHTML = `<div class="new-pl-art"><span>${icon('plus')}</span></div>
        <div class="square-title">قائمة جديدة</div><div class="square-subtitle">أنشئ قائمة تشغيل</div>`;
      return clickable(card, () => promptCreatePlaylist());
    }
    return myPlaylistCard(pl);
  });
  const s = section('قوائم التشغيل', row, lists.length ? openLibraryPlaylists : null);
  s.classList.remove('animate-in'); // drawn again on every change to them
  if (!lists.length) {
    const note = document.createElement('div');
    note.className = 'profile-pl-note';
    note.textContent = 'اجمع المقاطع التي تحبها في قوائمك، وتظهر هنا';
    s.insertBefore(note, row);
  }
  $('profile-playlists').replaceChildren(s);
}

// The library, on its playlists (the profile's playlists count and "عرض الكل")
function openLibraryPlaylists() {
  libraryUi.filter = 'playlists';
  libraryUi.query = '';
  goLibrary();
}
window.openLibraryPlaylists = openLibraryPlaylists;

function updateProfileUI() {
  const signedIn = !!currentUser && !currentUser.is_anonymous;
  const name = signedIn ? displayName() || 'مستخدم' : 'ضيف';
  $('profile-display-name').textContent = name;
  $('profile-email').textContent = signedIn ? currentUser.email || '' : '';
  $('profile-signed-in').style.display = signedIn ? 'block' : 'none';
  $('profile-guest').style.display = signedIn ? 'none' : 'block';
  $('profile-logout').style.display = signedIn ? 'flex' : 'none';
  $('profile-delete-account').style.display = signedIn ? 'block' : 'none';
  $('profile-my-uploads').style.display = signedIn ? 'flex' : 'none';
  const mine = signedIn ? myUploads(currentUser.id).length : 0;
  $('my-uploads-count').textContent = mine ? formatCount(mine) : '';
  $('profile-avatar-img').src = signedIn ? avatarUrl() : `${import.meta.env.BASE_URL}app-icon-192.png`;
  document.querySelectorAll('.avatar-btn').forEach((b) => {
    b.innerHTML = signedIn ? `<img src="${esc(avatarUrl())}" alt="" />` : icon('user');
  });
  $('stat-listened').textContent = formatCount(lib.history.length);
  $('stat-likes').textContent = formatCount(likesCount());
  $('stat-playlists').textContent = formatCount(lib.playlists.length);
  paintProfilePlaylists();
  $('hidden-count').textContent = formatCount(lib.hidden.size);
  $('excluded-count').textContent = formatCount(lib.excluded.size);
  if (!updateChecking) $('app-version').textContent = BUILD.versionName;
  $('app-version-line').textContent = `صوت الأحزان • الإصدار ${BUILD.versionName}`;
  paintSleepTimer();
}

window.openAuthModal = () => {
  resetAuthForm();
  $('auth-modal').style.display = 'flex';
  void $('auth-modal').offsetWidth;
  $('auth-sheet').classList.add('open');
  paintTurnstile();
};

// ─── The robot check (Cloudflare Turnstile) in the sign-in card ───────────────
// Unseen while nothing is suspicious; its box once it must be passed (after five
// wrong passwords, see login.js). A token works once: each try asks for a new one.
let turnstileWidget = null;
let turnstileToken = '';
let turnstileShown = false;
let mustCheck = false;
let waitUntil = 0;
let turnstileLoading = null;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  turnstileLoading ??= new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => (window.turnstile ? done(window.turnstile) : fail(new Error('turnstile')));
    s.onerror = () => { turnstileLoading = null; fail(new Error('turnstile')); };
    document.head.appendChild(s);
  });
  return turnstileLoading;
}
function paintTurnstile() {
  const box = $('auth-turnstile');
  if (!box) return;
  loadTurnstile().then((ts) => {
    if (turnstileWidget && turnstileShown === mustCheck) return;
    if (turnstileWidget) ts.remove(turnstileWidget);
    turnstileShown = mustCheck;
    turnstileToken = '';
    box.classList.toggle('shown', mustCheck);
    turnstileWidget = ts.render(box, {
      sitekey: /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? TURNSTILE_TEST_KEY : TURNSTILE_SITE_KEY,
      language: 'ar',
      theme: 'dark',
      appearance: mustCheck ? 'always' : 'interaction-only',
      callback: (token) => { turnstileToken = token; },
      'expired-callback': () => { turnstileToken = ''; },
      'error-callback': () => { turnstileToken = ''; },
    });
  }).catch(() => {});
}
function freshTurnstile() {
  turnstileToken = '';
  if (turnstileWidget) window.turnstile?.reset(turnstileWidget);
}
const lockEnds = (until) => new Intl.DateTimeFormat('ar', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(new Date(until));
function closeAuthModal() {
  $('auth-sheet').classList.remove('open');
  setTimeout(() => { $('auth-modal').style.display = 'none'; }, 400);
}
$('auth-modal').addEventListener('click', (e) => { if (e.target.id === 'auth-modal') skipAuth(); });

// Closed without signing in: they go on as a guest, and the attempt is let go
window.skipAuth = () => { store.set('sawt_auth_skipped', true); clearAction(sessionStorage); closeAuthModal(); };

// The card's two faces: signing in (Google and Facebook too), and making an
// account (a name, the password twice, back to signing in)
function paintAuthMode() {
  const signup = authMode === 'signup';
  $('auth-sheet').classList.toggle('signup', signup);
  const show = (id, on) => { $(id).style.display = on ? '' : 'none'; };
  show('auth-name-field', signup);
  show('auth-confirm-field', signup);
  show('auth-back', signup);
  show('auth-note', signup);
  show('auth-forgot-btn', !signup);
  show('auth-social', !signup);
  show('auth-switch', !signup);
  show('auth-skip', !signup);
  $('auth-btn-text').textContent = signup ? 'إنشاء الحساب' : 'دخول';
  $('auth-title').textContent = signup ? 'إنشاء حساب' : 'تسجيل الدخول';
  $('auth-password').autocomplete = signup ? 'new-password' : 'current-password';
  $('auth-sheet').scrollTop = 0;
}
window.toggleAuthMode = () => { authMode = authMode === 'login' ? 'signup' : 'login'; paintAuthMode(); $('auth-message').style.display = 'none'; };

function resetAuthForm() {
  ['auth-email', 'auth-password', 'auth-confirm', 'auth-name'].forEach((id) => { $(id).value = ''; });
  $('auth-message').style.display = 'none';
  authMode = 'login';
  paintAuthMode();
}

function showAuthMessage(msg, isError = true) {
  const el = $('auth-message');
  el.textContent = msg;
  el.className = isError ? 'auth-msg error' : 'auth-msg ok';
  el.style.display = 'block';
}

function setAuthLoading(loading) {
  $('auth-submit-btn').disabled = loading;
  $('auth-btn-spinner').style.display = loading ? 'inline-flex' : 'none';
}

window.signInWithGoogle = async () => {
  $('auth-message').style.display = 'none';
  // Google's account chooser every time: without it Google signs the browser's last account in again
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: APP_URL, queryParams: { prompt: 'select_account' } } });
  if (error) { showAuthMessage('فشل تسجيل الدخول بواسطة جوجل'); console.error(error); }
};
window.signInWithFacebook = async () => {
  $('auth-message').style.display = 'none';
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'facebook', options: { redirectTo: APP_URL } });
  if (error) { showAuthMessage('فشل تسجيل الدخول بواسطة فيسبوك'); console.error(error); }
};

// Signed in: what they were trying to do carries on; otherwise the home screen
// (unless they signed in on the page to send their tracks: that page stays)
async function afterSignIn() {
  closeAuthModal();
  if (await resumeAfterSignIn()) return;
  if (!onUploadPage()) goHome();
}

// Supabase's messages are English: the listener gets the Arabic meaning
function authErrorText(err) {
  const m = (err?.message || '').toLowerCase();
  if (m.includes('invalid login')) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة';
  if (m.includes('already registered') || m.includes('already been registered')) return 'هذا البريد الإلكتروني مسجل مسبقاً، سجّل الدخول بدلاً من ذلك';
  if (m.includes('not confirmed')) return 'يرجى تأكيد البريد الإلكتروني أولاً من الرسالة التي وصلتك';
  if (m.includes('captcha')) return 'أكّد أنك لست روبوتاً، ثم حاول مجدداً';
  if (err?.status === 429 || m.includes('rate limit') || m.includes('security purposes')) return 'محاولات كثيرة، انتظر قليلاً ثم حاول مجدداً';
  if (m.includes('invalid format') || m.includes('valid email')) return 'صيغة البريد الإلكتروني غير صحيحة';
  if (err?.code === 'same_password' || m.includes('should be different')) return 'اختر كلمة مرور مختلفة عن السابقة';
  // Weak only when it is said so (short, guessable, missing a kind of character): not any message about a password
  if (err?.code === 'weak_password' || m.includes('should be at least') || m.includes('weak') || m.includes('should contain')) return 'كلمة المرور ضعيفة، اختر كلمة أطول وأقوى';
  // Changing it with the reset link's session gone (ended, or signed out meanwhile)
  if (err?.code === 'session_not_found' || m.includes('session missing') || m.includes('session not found') || m.includes('jwt expired')) return 'انتهت صلاحية الجلسة، اطلب رابطاً جديداً من «نسيت كلمة المرور؟»';
  if (m.includes('fetch') || m.includes('network')) return 'تعذر الاتصال، تحقق من الإنترنت';
  return 'حدث خطأ، يرجى المحاولة مجدداً';
}

window.forgotPassword = async () => {
  const email = $('auth-email').value.trim();
  if (!email) { showAuthMessage('اكتب بريدك الإلكتروني أولاً، ثم اضغط «نسيت كلمة المرور؟»'); $('auth-email').focus(); return; }
  setAuthLoading(true);
  // The button back as it was whatever happens: refused, no connection, or something unforeseen
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: APP_URL, captchaToken: turnstileToken || undefined });
    if (error) showAuthMessage(authErrorText(error));
    else showAuthMessage('أرسلنا إلى بريدك رابطاً لتعيين كلمة مرور جديدة', false);
  } catch (err) {
    showAuthMessage(authErrorText(err));
  } finally {
    setAuthLoading(false);
    freshTurnstile();
  }
};

// Opened from the reset e-mail's link: the listener is signed in and picks a new password.
// The card stays until it is changed: refused, it says why there, for another try
function askNewPassword() {
  openPrompt({
    title: 'كلمة مرور جديدة', hint: 'اختر كلمة مرور جديدة لحسابك (6 أحرف على الأقل).', type: 'password', minLength: 6, waits: true,
    onSubmit: async (password) => {
      try {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) return authErrorText(error);
      } catch (err) {
        return authErrorText(err);
      }
      toast('تم تغيير كلمة المرور');
      return null;
    },
  });
}

// Opened from a sign-in or reset link that no longer works (see supabaseClient.js):
// said, and how to get another; signed out, on the sign-in card where it is asked for
function sayLinkError({ code, description }) {
  const d = description.toLowerCase();
  const old = code === 'otp_expired' || d.includes('expired') || d.includes('invalid');
  if (signedInUser()) {
    toast(old ? 'الرابط منتهي الصلاحية أو غير صالح، اطلب رابطاً جديداً' : 'تعذّر إكمال الدخول من الرابط، حاول مجدداً');
    return;
  }
  window.openAuthModal();
  showAuthMessage(old
    ? 'الرابط منتهي الصلاحية أو غير صالح. لطلب رابط جديد اكتب بريدك الإلكتروني ثم اضغط «نسيت كلمة المرور؟»'
    : 'تعذّر إكمال الدخول من الرابط، حاول مجدداً');
}

window.submitAuth = async () => {
  const email = $('auth-email').value.trim();
  const password = $('auth-password').value;
  const name = $('auth-name').value.trim();
  if (!email || !password) { showAuthMessage('يرجى تعبئة جميع الحقول'); return; }
  if (password.length < 6) { showAuthMessage('كلمة المرور يجب أن تكون 6 أحرف على الأقل'); return; }
  if (authMode === 'signup' && password !== $('auth-confirm').value) { showAuthMessage('كلمتا المرور غير متطابقتين'); return; }
  if (authMode === 'login') {
    const left = Math.ceil((waitUntil - Date.now()) / 1000);
    if (left > 0) { showAuthMessage(`انتظر ${left} ثانية قبل المحاولة التالية`); return; }
    if (mustCheck && !turnstileToken) { showAuthMessage('أكّد أنك لست روبوتاً، ثم اضغط «دخول»'); return; }
  }

  setAuthLoading(true);
  $('auth-message').style.display = 'none';
  try {
    if (authMode === 'signup') {
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name || email.split('@')[0] }, captchaToken: turnstileToken || undefined } });
      freshTurnstile();
      if (error) throw error;
      // With e-mail confirmation on, Supabase answers an existing address with a
      // user that has no identities instead of an error
      if (data.user && !data.session && data.user.identities?.length === 0) throw new Error('already registered');
      if (data.session) { afterSignIn(); toast('أهلاً بك! تم إنشاء حسابك'); }
      else showAuthMessage('تم إنشاء الحساب! تفقد بريدك لتفعيله ثم سجّل الدخول.', false);
    } else {
      // Through the site's gate, which counts wrong passwords (login.js)
      const res = await fetch(LOGIN_GATE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, captchaToken: turnstileToken || undefined }),
      });
      const answer = gateAnswer(res.status, await res.json().catch(() => ({})));
      freshTurnstile();
      if (answer.ok) {
        const { error } = await supabase.auth.setSession(answer.session);
        if (error) throw error;
        afterSignIn();
        toast('تم تسجيل الدخول');
      } else {
        const said = gateMessage(answer, lockEnds);
        if (said.waitSeconds) waitUntil = Date.now() + said.waitSeconds * 1000;
        if (said.mustCheck && !mustCheck) { mustCheck = true; paintTurnstile(); }
        showAuthMessage(said.text);
      }
    }
  } catch (err) {
    showAuthMessage(authErrorText(err));
  }
  setAuthLoading(false);
};

// Signing out stops what is playing (it was theirs); then the home screen, as a guest
// (this browser only: the phone app and other browsers stay signed in)
window.doLogout = async () => {
  audio.pause();
  await supabase.auth.signOut({ scope: 'local' });
  toast('تم تسجيل الخروج');
  goHome();
};

// Deleting the account for good (the site's /api/delete-account: its likes,
// playlists, follows and profile go with it, its uploads stay without its
// name), then this device is a guest's again. Asked to confirm first; an
// error stays on the card.
window.confirmDeleteAccount = () => {
  const modal = $('delete-account-modal');
  const ok = $('delete-account-ok');
  const error = $('delete-account-error');
  let busy = false;
  error.style.display = 'none';
  ok.textContent = 'حذف الحساب';
  $('delete-account-cancel').onclick = () => { if (!busy) history.back(); };
  ok.onclick = async () => {
    if (busy) return;
    busy = true;
    ok.textContent = 'جارٍ الحذف…';
    error.style.display = 'none';
    const failed = await deleteAccount();
    busy = false;
    ok.textContent = 'حذف الحساب';
    if (!failed) { closeOverlayThen(() => goHome()); return; }
    error.textContent = failed;
    error.style.display = '';
  };
  openOverlay(() => { modal.style.display = 'flex'; }, () => { modal.style.display = 'none'; });
};

// Null once the account is gone, else what went wrong (as the phone app's)
async function deleteAccount() {
  const expired = 'انتهت الجلسة، سجّل الدخول مجدداً ثم احذف الحساب';
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return expired;
  let status;
  try {
    const res = await fetch(`${SITE_URL}/api/delete-account`, { method: 'POST', headers: { authorization: `Bearer ${session.access_token}` } });
    status = res.status;
  } catch { return 'تعذر الاتصال، تحقق من الإنترنت'; }
  if (status === 401) return expired;
  if (status < 200 || status > 299) return `تعذّر حذف الحساب (${status})، حاول لاحقاً أو راسلنا على support@soutalahzan.com`;
  audio.pause();
  // The account is gone on the server: only this device's session and what it kept here are left to forget
  const uid = session.user?.id;
  const { error } = await supabase.auth.signOut({ scope: 'local' }).catch((e) => ({ error: e }));
  if (error) Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k)).forEach((k) => localStorage.removeItem(k));
  if (switchOwner(null)) ownerChanged();
  if (uid) forgetOwner(uid);
  if (error) { location.reload(); return null; }
  toast('حُذف حسابك وكل بياناته');
  return null;
}

// Reporting a track: why (offensive, someone's rights, wrong details, not
// playing...), a word about it, and for a guest an e-mail to answer them; it
// reaches the site's support messages, which only its owner reads.
const REPORT_REASONS = [
  'محتوى مسيء أو غير لائق',
  'انتهاك حقوق الملكية',
  'معلومات خاطئة (العنوان أو الرادود أو التصنيف)',
  'المقطع لا يعمل أو صوته سيئ',
  'سبب آخر',
];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function openReport(track) {
  const modal = $('report-modal');
  const me = signedInUser();
  const note = $('report-note');
  const email = $('report-email');
  const error = $('report-error');
  const send = $('report-send');
  let reason = null;
  let busy = false;
  $('report-img').src = thumb(track.coverImage, 55);
  $('report-track-title').textContent = track.title;
  $('report-track-artist').textContent = track.reciterName;
  note.value = '';
  email.value = '';
  email.classList.remove('alert');
  email.style.display = me ? 'none' : '';
  error.style.display = 'none';
  send.textContent = 'إرسال البلاغ';
  const emailOk = () => !!me || EMAIL_RE.test(email.value.trim());
  const paint = () => {
    error.style.display = 'none';
    send.classList.toggle('ready', !!reason && emailOk());
    email.classList.toggle('alert', !me && !!email.value.trim() && !emailOk());
  };
  const box = $('report-reasons');
  box.innerHTML = '';
  REPORT_REASONS.forEach((r) => {
    const row = document.createElement('button');
    row.className = 'report-reason';
    row.setAttribute('role', 'radio');
    row.setAttribute('aria-checked', 'false');
    row.innerHTML = `<span class="dot"></span><span>${esc(r)}</span>`;
    row.onclick = () => {
      reason = r;
      box.querySelectorAll('.report-reason').forEach((b) => b.setAttribute('aria-checked', String(b === row)));
      paint();
    };
    box.appendChild(row);
  });
  email.oninput = paint;
  paint();
  const fail = (text) => { error.textContent = text; error.style.display = ''; };
  $('report-cancel').onclick = () => { if (!busy) history.back(); };
  send.onclick = async () => {
    if (busy) return;
    if (!reason) { fail('اختر سبب البلاغ'); return; }
    if (!emailOk()) { fail('اكتب بريداً صحيحاً لنتواصل معك'); email.focus(); return; }
    busy = true;
    error.style.display = 'none';
    send.textContent = 'جارٍ الإرسال…';
    const lines = [
      `المقطع: ${track.title} — ${track.reciterName}`,
      `رقم المقطع: ${track.id}`,
      `الرابط: ${SITE_URL}/track?id=${track.id}`,
      `السبب: ${reason}`,
    ];
    if (note.value.trim()) lines.push(`الملاحظة: ${note.value.trim()}`);
    lines.push(`أُرسل من تطبيق الويب ${BUILD.versionName}${me ? ` (الحساب: ${me.id})` : ''}`);
    const body = {
      kind: 'support',
      name: (me ? displayName() || 'مستخدم التطبيق' : 'زائر التطبيق').slice(0, 200),
      email: ((me && me.email) || email.value.trim() || 'support@soutalahzan.com').slice(0, 200),
      subject: `بلاغ عن مقطع: ${reason}`.slice(0, 300),
      message: lines.join('\n').slice(0, 5000),
    };
    let sent = false;
    try {
      const res = await fetch(`${SITE_URL}/api/contact`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      sent = res.ok;
    } catch { /* offline */ }
    busy = false;
    send.textContent = 'إرسال البلاغ';
    if (!sent) { fail('تعذّر إرسال البلاغ، تحقق من الإنترنت وحاول مجدداً'); return; }
    closeOverlayThen(() => toast('وصلنا بلاغك، شكراً لك. سنراجعه في أقرب وقت'));
  };
  openOverlay(() => { modal.style.display = 'flex'; }, () => { modal.style.display = 'none'; });
}

window.toggleAuthPasswordVisibility = () => {
  const show = $('auth-password').type === 'password';
  ['auth-password', 'auth-confirm'].forEach((id) => { $(id).type = show ? 'text' : 'password'; });
  setIcon($('auth-eye-icon'), show ? 'eye-off' : 'eye');
};

// The logo on the card: the S in the brand's gold
$('auth-logo').innerHTML = `<svg viewBox="0 0 215.4 253" aria-hidden="true"><defs><linearGradient id="auth-gold-s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F6E073"/><stop offset="0.28" stop-color="#C28F1A"/><stop offset="0.52" stop-color="#F9E37A"/><stop offset="0.76" stop-color="#B78C1A"/><stop offset="1" stop-color="#F0D96C"/></linearGradient></defs><path fill="url(#auth-gold-s)" d="${S_PATH}"/></svg>`;

// ═══ Updates (as the phone app's) ════════════════════════════════════════════
// Each release publishes version.json beside the page (its number and what is
// new). An app left open (or kept installed and come back to) reads it a little
// after it shows, at most a minute apart: a newer release is offered with what
// is new in it; "update now" loads it, "later" puts that one off for six hours.
// The owner's file on soutalahzan.com, read with it, may say this release can no
// longer be used (forced_update.js): then there is no "later" (showForcedUpdate).
const UPDATE_RECHECK = 60 * 1000;
const UPDATE_LATER = 6 * 60 * 60 * 1000;
let updateChecking = false; // the profile's own check, under way
let lastUpdateCheck = 0;

async function fetchNewest() {
  const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`version.json ${res.status}`);
  const release = await res.json();
  lastUpdateCheck = Date.now();
  return release;
}
// The newest release, and whether this one may no longer be used: { release, policy, forced }
async function checkRelease() {
  const [release, policy] = await Promise.all([fetchNewest(), policyFrom(fetch, Date.now())]);
  return { release, policy, forced: mustUpdate(policy, BUILD.versionName, release.versionName) };
}
const putOffUpdate = (r) => {
  const later = store.get('sawt_update_later', null);
  return later?.code === r.versionCode && Date.now() - later.at < UPDATE_LATER;
};

function autoCheckUpdate() {
  if (document.hidden || document.querySelector('.upd-forced') || Date.now() - lastUpdateCheck < UPDATE_RECHECK) return;
  lastUpdateCheck = Date.now();
  setTimeout(() => {
    checkRelease()
      .then(({ release: r, policy, forced }) => {
        if (forced) showForcedUpdate(r, policy);
        else if (r.versionCode > BUILD.versionCode && !putOffUpdate(r)) showUpdatePrompt(r);
      })
      .catch(() => {}); // offline: nothing to say
  }, 2500);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) autoCheckUpdate(); });

// The anonymous count of the app's users (as the phone app's Counter): the
// first time, a random id made in this browser (nothing about the listener),
// sent with the version once a day when the app is opened. The database counts
// the browsers it has seen and those it was opened in today, this week and
// this month (app_ping); the owner reads the numbers on stats/. Not counted:
// the preview copy and a page served from this computer.
const randomId = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

// This browser's random id (nothing about the listener), made the first time
function deviceId() {
  let id = store.get('sawt_device_id', null);
  if (!id) {
    id = randomId();
    store.set('sawt_device_id', id);
  }
  return id;
}

// Who rates the app from here: the guest as this browser, each account with a
// random id of its own on it (its rating and words are its own)
function feedbackDevice() {
  if (!owner) return deviceId();
  let id = store.get(own('sawt_feedback_device'), null);
  if (!id) {
    id = randomId();
    store.set(own('sawt_feedback_device'), id);
  }
  return id;
}
function webPlatform() {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'web-iphone'
    : /Android/.test(ua) ? 'web-android' : 'web-desktop';
}

function countOpening() {
  if (document.hidden || countOpening.busy || location.hostname === 'localhost' || import.meta.env.BASE_URL.includes('/preview/')) return;
  const day = new Date().toLocaleDateString('en-CA'); // 2026-10-15, by this device's clock
  if (store.get('sawt_counted_day', null) === day) return;
  countOpening.busy = true;
  supabase.rpc('app_ping', { p_id: deviceId(), p_platform: webPlatform(), p_version: BUILD.versionName }).then(
    ({ error }) => { countOpening.busy = false; if (!error) store.set('sawt_counted_day', day); },
    () => { countOpening.busy = false; }, // offline: the next opening tries again
  );
}
document.addEventListener('visibilitychange', countOpening);

// "التحقق من التحديثات" in the profile
window.checkForUpdate = async () => {
  if (updateChecking) return;
  updateChecking = true;
  const label = $('app-version');
  label.innerHTML = icon('spinner');
  try {
    const { release: r, policy, forced } = await checkRelease();
    if (forced) showForcedUpdate(r, policy);
    else if (r.versionCode > BUILD.versionCode) showUpdatePrompt(r);
    else toast(`أنت تستخدم أحدث إصدار (${BUILD.versionName})`);
  } catch {
    toast('تعذّر التحقق من التحديثات، تأكد من اتصالك');
  }
  updateChecking = false;
  label.textContent = BUILD.versionName;
};

// What both update messages show: the app's logo, a title, a line, what is new, "update now"
function updateCard({ title, line, notes, extra = '' }) {
  const view = document.createElement('div');
  view.className = 'upd';
  view.setAttribute('role', 'dialog');
  view.setAttribute('aria-modal', 'true');
  view.setAttribute('aria-label', title);
  view.innerHTML = `
    <div class="upd-card">
      <div class="upd-logo"><img src="${import.meta.env.BASE_URL}app-icon-192.png" alt="" /></div>
      <h2>${title}</h2>
      <p class="muted">${line}</p>
      ${notes.length ? `<div class="upd-notes"><div class="upd-notes-title">الجديد في هذا الإصدار</div>
        ${notes.map((n) => `<div class="upd-note"><span></span><div>${esc(n)}</div></div>`).join('')}</div>` : ''}
      <button class="upd-now">${icon('download')} تحديث الآن</button>
      ${extra}
    </div>`;
  return view;
}
function loadNewest(view) {
  const b = view.querySelector('.upd-now');
  b.disabled = true;
  b.innerHTML = `${icon('spinner')} جارٍ التحديث…`;
  location.reload();
}

// "A new update is ready", over everything: what is new, then "update now" or "later"
function showUpdatePrompt(release) {
  if (document.querySelector('.upd')) return;
  const view = updateCard({
    title: 'يتوفر تحديث جديد', line: `الإصدار ${esc(release.versionName)} من صوت الأحزان جاهز للتثبيت`,
    notes: noteLines(release.notes), extra: '<button class="upd-later">لاحقاً</button>',
  });
  let updating = false;
  view.querySelector('.upd-now').onclick = () => { updating = true; loadNewest(view); };
  view.querySelector('.upd-later').onclick = () => history.back();
  openOverlay(() => document.body.appendChild(view), () => {
    view.remove();
    if (!updating) store.set('sawt_update_later', { code: release.versionCode, at: Date.now() });
  });
}

// This release may no longer be used: a screen over everything with "update now"
// alone. No history entry of its own, so back does not close it; the page under it
// takes no touch or key, and its sound stops. An upload under way ends first (lost
// otherwise).
function showForcedUpdate(release, policy) {
  if (document.querySelector('.upd-forced')) return;
  if (uploadBusy()) { setTimeout(() => showForcedUpdate(release, policy), 2000); return; }
  const view = updateCard({
    title: 'يلزم تحديث التطبيق',
    line: `نسختك (${BUILD.versionName}) لم تعد مدعومة. حدّث إلى الإصدار ${esc(release.versionName)} لتتابع الاستماع، وتبقى مكتبتك وتنزيلاتك كما هي.`,
    notes: policy.changelog.length ? policy.changelog : noteLines(release.notes),
  });
  view.classList.add('upd-forced');
  view.querySelector('.upd-now').onclick = () => loadNewest(view);
  for (const el of document.body.children) el.inert = true;
  document.body.appendChild(view);
  window.addEventListener('keydown', (e) => { if (!view.contains(e.target) || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } }, true);
  // Nor from the lock screen or a headset, whose buttons play it
  for (const sound of [audio, previewSound]) {
    sound?.addEventListener('play', () => sound.pause());
    sound?.pause();
  }
  view.querySelector('.upd-now').focus();
}

// ═══ Links into the app ══════════════════════════════════════════════════════
// ?track=<id> | ?reciter=<id> | ?q=<search> (the website forwards phones here)
// The link the app was opened with (?track=, ?reciter=, ?q=), until it is followed
const linkOf = (p) => {
  const link = { trackId: p.get('track'), reciterId: p.get('reciter'), q: p.get('q') };
  return link.trackId || link.reciterId || link.q ? link : null;
};
let deepLink = linkOf(new URLSearchParams(location.search));
function takeDeepLink() {
  const link = deepLink;
  deepLink = null;
  if (link && location.search) history.replaceState(null, '', location.pathname); // don't reopen on refresh
  return link;
}

function handleDeepLink() {
  const link = takeDeepLink();
  if (!link) return;
  const { trackId, reciterId, q } = link;
  if (trackId) {
    const track = trackById.get(trackId);
    if (track) openTrackDetail(track);
    else {
      supabase.from('audio_library').select(TRACK_COLUMNS).eq('id', trackId).maybeSingle()
        .then(({ data }) => { if (data) openTrackDetail(mapTrack(data)); else toast('هذا المقطع غير موجود، ربما حُذف'); });
    }
  } else if (reciterId) {
    const r = reciters.find((x) => x.dbId === reciterId);
    if (r) openArtistDetail(r.name); else toast('هذا الرادود غير موجود');
  } else if (q) {
    openSearchPage(q, true);
  }
}

// A shared track (?track=…: the links the site and the share button give):
// its page at once from its own row, rather than after the whole library
// (15,000 tracks, then the home drawn: seconds on a phone). The library comes
// after (libraryWhenFree); what needs it meanwhile says it is coming
async function openSharedTrack() {
  const link = takeDeepLink();
  showLoading(); // the home under the page, until the library comes
  let row;
  try {
    const { data, error } = await supabase.from('audio_library').select(TRACK_COLUMNS).eq('id', link.trackId).maybeSingle();
    if (error) throw error;
    row = data;
  } catch (err) {
    // Not had on its own (the connection, the server): with the library, as before
    console.warn('The shared track could not be read on its own:', err);
    deepLink = link;
    if (loadState === 'ready') handleDeepLink(); else loadData();
    return;
  }
  if (!row) { toast('هذا المقطع غير موجود، ربما حُذف'); loadData(); return; }
  openTrackDetail(mapTrack(row));
  libraryWhenFree();
}

// The library for a shared track's page: once its sound has begun (the
// library's file would otherwise share the connection with the track's first
// seconds), or after a few seconds without play; sooner when something needs
// it (another page, a tab, the next track: wantLibrary)
const LIBRARY_AFTER_MS = 3000;
const LIBRARY_AT_MOST_MS = 12000;
function libraryWhenFree() {
  const since = Date.now();
  const check = () => {
    if (loadState !== 'idle') return;
    const starting = currentTrack && !audio.paused && audio.readyState < 3; // play pressed, the sound not begun
    if (starting && Date.now() - since < LIBRARY_AT_MOST_MS) { setTimeout(check, 500); return; }
    loadData();
  };
  setTimeout(check, LIBRARY_AFTER_MS);
}

// ═══ Keyboard ════════════════════════════════════════════════════════════════
document.addEventListener('keydown', (e) => {
  const t = e.target;
  const typing = t.matches?.('input, textarea, select, [contenteditable]');
  if ((e.key === 'Enter' || e.key === ' ') && t.matches?.('[role="button"]:not(button), [role="switch"]')) {
    e.preventDefault();
    t.click();
  } else if (e.key === 'Escape') {
    if ($('auth-modal').style.display === 'flex') skipAuth();
    else if (navStack.at(-1)?.type === 'overlay') history.back();
  } else if (e.key === ' ' && !typing && !t.closest?.('button, a, [role="button"], [role="switch"]') && currentTrack) {
    e.preventDefault(); // Space plays / pauses, as in other players
    togglePlay();
  }
});

// ═══ Boot ════════════════════════════════════════════════════════════════════
// A cover the server would not resize comes as stored; one that can't load at
// all (missing file, or offline) shows the microphone (and if even that can't,
// nothing, never the browser's broken-picture sign)
function coverFailed(img) {
  const src = img.getAttribute('src');
  if (!src) return;
  if (src === FALLBACK_COVER) { img.style.visibility = 'hidden'; return; }
  const next = afterSmallFailed(src);
  if (next) { img.src = next; return; }
  const stored = storedCover(src);
  if (stored) {
    rememberUnresized(stored);
    img.src = stored;
  } else {
    img.src = FALLBACK_COVER;
  }
}
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') coverFailed(e.target); }, true);
// A cover that failed before its card was put on the page never reaches the
// listener above (an error on an element not yet in the page goes nowhere):
// Safari keeps the server's refusal for a day and answers from it at once,
// so on a later visit the new covers stayed broken ("?"). Caught as they go in.
const brokenImg = (img) => img.complete && img.naturalWidth === 0 && !!img.getAttribute('src') && img.style.visibility !== 'hidden';
new MutationObserver((records) => {
  for (const r of records) {
    for (const n of r.addedNodes) {
      if (n.nodeType !== 1) continue;
      if (n.tagName === 'IMG') { if (brokenImg(n)) coverFailed(n); continue; }
      if (!n.firstElementChild) continue;
      for (const img of n.getElementsByTagName('img')) if (brokenImg(img)) coverFailed(img);
    }
  }
}).observe(document.body, { childList: true, subtree: true });

// A reload keeps the old page's history entries behind this one; marking this
// one clean lets the back button step over them (see popstate)
history.replaceState(null, '');
startIcons();
setupRead({ openOverlay, dropOverlays, closeReading: () => closeReading(), toast, playFromList, tracks: () => allTracks, esc, store });
paintAutoplay();
initAuth();
// Sound begun: the library may come now (see libraryWhenFree)
audio.addEventListener('playing', wantLibrary);
if (deepLink?.trackId) openSharedTrack(); else loadData();
autoCheckUpdate();
countOpening();
// The Android app's button: on Android phones only (an iPhone or a computer can't install it)
if (webPlatform() === 'web-android') $('android-dl').hidden = false;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}${WORKER}`).catch((e) => console.warn('SW registration failed:', e));
  });
}
