// Synced lyrics: the words a person wrote for a track (its lyrics), line by
// line, each with the second the reciter starts it. Read from the website's
// /api/lyrics (sout_al_ahzan_web, functions/api/lyrics.js), which also has the
// written words timed by Gemini for a signed-in listener and keeps them for
// everyone after. Words are never written from the audio: a track nobody
// wrote words for has none to show.
// (tests: tests/synced_lyrics.test.mjs; the page: main.js, "Lyrics")

/** While they are being timed, asked again this often, at most this many times (about 5 minutes) */
export const POLL_MS = 4000;
export const MOST_POLLS = 75;
/** After the listener scrolls the words themselves, they are left there this long */
export const HOLD_MS = 4000;
/** Lines light up this much before their time: the eye reads a little ahead of the voice */
const LEAD = 0.15;

/**
 * The index of the line being sung at [time] seconds: the last that has
 * started (of several at the same second, the last of them); -1 before the first.
 */
export function activeLine(lines, time) {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= time + LEAD) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

const asLines = (value) =>
  Array.isArray(value)
    ? value
      .filter((l) => typeof l?.time === 'number' && Number.isFinite(l.time) && typeof l?.text === 'string' && l.text.trim())
      .map((l) => ({ time: l.time, text: l.text.trim() }))
    : [];
const textOf = (body, fallback = '') => (typeof body?.text === 'string' ? body.text.trim() : fallback);

/**
 * The site's answer as one of:
 *   { status: 'done', lines }
 *   { status: 'processing', text }             being timed
 *   { status: 'none' | 'failed', text }        not timed (text: the written words; '' when none were written)
 *   { status: 'blocked', reason, text }        can't be had now (BLOCKED_SAID says why)
 */
export function readAnswer(httpStatus, body, text = '') {
  if (httpStatus === 202) return { status: 'processing', text: textOf(body, text) };
  // Nobody wrote its words (or they were taken away): nothing to time
  if (httpStatus === 422 && body?.error === 'no text') return { status: 'none', text: '' };
  if (httpStatus >= 200 && httpStatus < 300) {
    if (body?.status === 'done') {
      const lines = asLines(body.lines);
      if (lines.length) return { status: 'done', lines };
    }
    if (body?.status === 'none' || body?.status === 'failed') return { status: body.status, text: textOf(body, text) };
    // An answer the site doesn't give (an older site, before /api/lyrics): none to be had
    return { status: 'blocked', reason: 'unavailable', text };
  }
  const reason = httpStatus === 401 ? 'sign-in'
    : httpStatus === 403 ? 'guest'
      : httpStatus === 413 ? 'too-long'
        : httpStatus === 429 ? (body?.limit === 'site' ? 'limit-site' : 'limit-account')
          : httpStatus === 503 && body?.error === 'busy' ? 'busy'
            : 'unavailable';
  return { status: 'blocked', reason, text };
}

/** What there is for a track, as anyone may read it */
export async function readLyrics(site, trackId, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`${site}/api/lyrics?id=${encodeURIComponent(trackId)}`, { cache: 'no-store' });
    return readAnswer(res.status, await res.json().catch(() => null));
  } catch {
    return { status: 'blocked', reason: 'offline', text: '' };
  }
}

/** Asks for a track's written words to be timed now; the answer comes when they are (a minute or so) */
export async function requestLyrics(site, trackId, accessToken, text = '', fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`${site}/api/lyrics`, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ id: Number(trackId) }),
    });
    return readAnswer(res.status, await res.json().catch(() => null), text);
  } catch {
    // The connection dropped: it may still be timed; the page asks again
    return { status: 'processing', text };
  }
}

/** What the listener is told when the lines can't be had now */
export const BLOCKED_SAID = {
  'sign-in': 'سجّل الدخول لمزامنة هذه الكلمات مع صوت الرادود، وتُحفظ بعدها لكل المستمعين.',
  guest: 'أنشئ حساباً لمزامنة هذه الكلمات مع صوت الرادود، وتُحفظ بعدها لكل المستمعين.',
  'limit-account': 'زامنت كلمات ٥ مقاطع اليوم، وهو الحد اليومي. جرّب غداً.',
  'limit-site': 'بلغ التطبيق حد مزامنة الكلمات لهذا اليوم. جرّب غداً.',
  'too-long': 'هذا المقطع أطول من ٣٠ دقيقة، وتُزامَن كلمات المقاطع الطويلة لاحقاً.',
  busy: 'خدمة المزامنة مشغولة الآن. حاول بعد قليل.',
  offline: 'تعذّر الاتصال. تحقّق من الإنترنت وحاول مجدداً.',
  unavailable: 'الكلمات المتزامنة غير متاحة حالياً.',
};
export const NONE_SAID = 'لم تُكتب كلمات هذا المقطع بعد.';
export const TIMING_SAID = 'نزامن الكلمات مع صوت الرادود…';
export const TIMING_MORE = 'قد يستغرق ذلك دقيقة أو دقيقتين، ويمكنك متابعة الاستماع. تُحفظ بعدها لكل المستمعين.';
export const MACHINE_NOTE = 'وُقّتت هذه الكلمات آلياً مع صوت الرادود، وقد يسبق السطرُ الصوتَ أو يتأخر عنه قليلاً.';

/** The words written for a track: its own lyrics, else those the site gave */
export const writtenText = (state, plainText) => (plainText || (state && typeof state.text === 'string' ? state.text : '') || '').trim();

/**
 * What the player's lyrics card shows for a track: the timed lines when there
 * are some; else the written words; else nothing (hidden), as for any track
 * nobody wrote words for.
 */
export function cardFor(state, plainText) {
  if (state?.status === 'done') return { kind: 'lines' };
  const text = writtenText(state, plainText);
  return text ? { kind: 'text', text } : { kind: 'hidden' };
}
