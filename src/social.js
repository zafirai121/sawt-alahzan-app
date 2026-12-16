// A track's listeners' side: its likes, its comments, and who uploaded it, as the
// database's functions give them (supabase/social.sql: track_social,
// set_track_like, track_comments_page, add_track_comment, delete_track_comment).
// What is shown is worked out here, apart from the page. (tests: tests/social.test.mjs)

/** The longest comment (characters, as the database counts them) */
export const MAX_COMMENT = 500;
/** Comments read at a time */
export const COMMENTS_PAGE = 20;
/** Said instead of a listener's name when they have none fit to show */
export const SOME_LISTENER = 'أحد المستمعين';
/** The longest name shown (the database cuts at 40 too) */
const MAX_NAME = 40;

// Numbers in Western digits, as the rest of the app; the Gregorian calendar whatever the device's
const compact = new Intl.NumberFormat('ar-u-nu-latn', { notation: 'compact', maximumFractionDigits: 1 });
const dayMonthYear = new Intl.DateTimeFormat('ar-u-ca-gregory-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' });
const dayMonth = new Intl.DateTimeFormat('ar-u-ca-gregory-nu-latn', { month: 'long', day: 'numeric' });
const relative = new Intl.RelativeTimeFormat('ar-u-nu-latn', { numeric: 'auto' });

const count = (n) => Math.max(0, Math.floor(Number(n) || 0));
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F‎‏‪-‮⁦-⁩]/g;

/** track_social's answer as the page uses it */
export function readSocial(row) {
  const byUser = row?.by_user === true;
  return {
    byUser,
    uploader: byUser ? cleanName(row?.uploader) : null,
    likes: count(row?.likes),
    comments: count(row?.comments),
    liked: row?.liked === true,
  };
}

/** A listener's name fit to show: one line, no direction marks, never an address; null when none */
export function cleanName(name) {
  if (typeof name !== 'string') return null;
  const clean = name.replace(CONTROL, '').replace(/\s+/g, ' ').trim();
  if (!clean || clean.includes('@')) return null;
  const chars = [...clean];
  return chars.length > MAX_NAME ? `${chars.slice(0, MAX_NAME).join('').trim()}…` : clean;
}

/** A commenter's photo as the database gives it (comment_avatars.sql): an https address
    and nothing else, else null (their initial shows in its place) */
export function commentAvatar(url) {
  if (typeof url !== 'string') return null;
  const u = url.trim();
  return u.length <= 1000 && /^https:\/\/[^\s"'<>\\]+$/i.test(u) ? u : null;
}

/** Who it is "رفع بواسطة": their name, else «أحد المستمعين»; null for the library's own tracks */
export function uploaderName(social) {
  if (!social?.byUser) return null;
  return social.uploader || SOME_LISTENER;
}

/** The small number under a button: '' for none, "12", "1.2 ألف" */
export function smallCount(n) {
  const v = count(n);
  if (!v) return '';
  return v < 1000 ? String(v) : compact.format(v);
}

/** The day a track went up: "14 ديسمبر 2026"; '' when unknown */
export function uploadDate(iso) {
  const t = Date.parse(iso || '');
  return Number.isNaN(t) ? '' : dayMonthYear.format(new Date(t));
}

/** When a comment was written: "الآن", "قبل 5 دقائق", "أمس", then the day ("3 ديسمبر", with the year when another) */
export function commentTime(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (Number.isNaN(t)) return '';
  const seconds = Math.max(0, (now - t) / 1000);
  if (seconds < 60) return 'الآن';
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), 'minute');
  if (seconds < 86400) return relative.format(-Math.floor(seconds / 3600), 'hour');
  if (seconds < 7 * 86400) return relative.format(-Math.floor(seconds / 86400), 'day');
  const date = new Date(t);
  return date.getFullYear() === new Date(now).getFullYear() ? dayMonth.format(date) : dayMonthYear.format(date);
}

/** A comment as it is sent: its ends trimmed, Windows line ends made plain; null when empty or too long */
export function commentBody(text) {
  const clean = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return null;
  return [...clean].length <= MAX_COMMENT ? clean : null;
}

/** What the listener is told when the database answered no (its codes in supabase/social.sql) */
export function socialError(err, doing = 'comment') {
  const code = String(err?.code || '');
  if (code === '42501') return 'سجّل الدخول أولاً';
  if (code === '54000') return 'أرسلت تعليقات كثيرة، انتظر قليلاً ثم حاول مجدداً';
  if (code === '22001') return `اكتب تعليقاً بين حرف و${MAX_COMMENT} حرف`;
  if (code === 'P0002') return 'هذا المقطع لم يعد في المكتبة';
  return {
    like: 'تعذّر حفظ الإعجاب، تأكد من اتصالك وحاول مجدداً',
    load: 'تعذّر تحميل التعليقات، تأكد من اتصالك',
    delete: 'تعذّر حذف التعليق، تأكد من اتصالك وحاول مجدداً',
  }[doing] || 'تعذّر إرسال التعليق، تأكد من اتصالك وحاول مجدداً';
}

/**
 * Whether a track may show "رفع بواسطة" before the database says so: 'no' when
 * it has no uploader or theirs is one already known to be the library's own
 * (the admin's), 'maybe' otherwise (its line is kept free until the answer comes).
 */
export function mayBeListeners(uploaderId, staff) {
  return !uploaderId || staff?.has(uploaderId) ? 'no' : 'maybe';
}
