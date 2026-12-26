// The owner's two delete buttons (the site's admin role only, checked again on
// the server for every request): a track deleted for good, and a reciter's page
// that holds no track. What each asks, what it says back, and the request to the
// site (web.soutalahzan.com /api/admin/delete-track and /api/admin/reciter).
// (tests: tests/admin_delete.test.mjs)
import { countOf } from './counts.js';

// «مجهول»: the uploads filed under no reciter, a page of the library's own
export const UNKNOWN_RECITER = 'مجهول';
export const UNKNOWN_PAGE_ID = '225';

export const FOLLOWERS = { one: 'متابع واحد', two: 'متابعان', few: 'متابعين', many: 'متابعاً', other: 'متابع' };
/** "متابع واحد", "متابعان", "3 متابعين", "11 متابعاً", "100 متابع" */
export const followersCount = (n) => countOf(n, FOLLOWERS);

/**
 * Whether the owner is offered "حذف صفحة الرادود" for [r] (one of the app's
 * reciters: { name, dbId, count }): a page of the reciters table with no track
 * the app knows of, never «مجهول». The server checks again, in the database.
 */
export function mayDeletePage(r, owner) {
  return !!owner && !!r?.dbId && Number(r.count) === 0
    && String(r.name ?? '').trim() !== UNKNOWN_RECITER && String(r.dbId) !== UNKNOWN_PAGE_ID;
}

/** The pages the owner may delete, by name. */
export const emptyPages = (reciters, owner) => (owner ? reciters.filter((r) => mayDeletePage(r, true)) : [])
  .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

/** What the owner reads before a track goes for good. */
export function trackConfirmText(track) {
  return `سيُحذف «${track.title}» (${track.reciterName}) من المكتبة نهائياً: ملفه الصوتي، `
    + 'وغلافه إن لم يستخدمه مقطع أو رادود آخر، وإعجاباته وتعليقاته، ويُزال من قوائم التشغيل. '
    + 'تُحفظ نسخة من بيانات المقطع وحده قبل الحذف، ولا يمكن التراجع من التطبيق.';
}

/**
 * What the owner reads before an empty page goes: its followers counted on a
 * line of their own (the number kept with its word), plainly.
 */
export function pageConfirmText(name, followers) {
  const n = Number(followers) || 0;
  const who = n
    ? `عدد المتابعين: ${followersCount(n).replace(' ', '\u00A0')}\nستُحذف متابعاتهم مع الصفحة، ولن تنتقل إلى صفحة أخرى.`
    : 'عدد المتابعين: لا أحد';
  return `ستُحذف صفحة «${name}» نهائياً، وليس فيها أي مقطع.\n\n${who}`;
}

/** The site's answer to a track's delete, as the owner reads it. */
export function trackDeleteError(status) {
  return {
    0: 'تعذّر الحذف، تأكد من اتصالك وحاول مجدداً',
    401: 'انتهت الجلسة، سجّل الدخول مجدداً',
    403: 'الحذف لصاحب التطبيق فقط',
    404: 'لم يعد هذا المقطع في المكتبة',
    400: 'رقم المقطع غير صالح',
  }[status] || `تعذّر الحذف (${status})`;
}

/** The site's answer to an empty page's check or delete, as the owner reads it. */
export function pageDeleteError(status, body) {
  if (status === 409 && Number.isInteger(body?.followers)) {
    return `تغيّر عدد المتابعين إلى ${followersCount(body.followers)}، فلم تُحذف الصفحة. أعد المحاولة لترى العدد الجديد`;
  }
  return {
    0: 'تعذّر الحذف، تأكد من اتصالك وحاول مجدداً',
    401: 'انتهت الجلسة، سجّل الدخول مجدداً',
    403: 'الحذف لصاحب التطبيق فقط',
    404: 'لم تعد هذه الصفحة موجودة',
    409: 'في هذه الصفحة مقاطع، فلم تُحذف',
    400: 'لا يمكن حذف هذه الصفحة',
  }[status] || `تعذّر الحذف (${status})`;
}

/** Why the server would not delete a page it checked, as the owner reads it. */
export function pageNotDeletable(check) {
  if (!check?.empty) return 'في هذه الصفحة مقاطع (برقمها أو باسمها)، فلا تُحذف';
  return 'لا يمكن حذف هذه الصفحة';
}

/**
 * POST [path] on the site with the owner's session: { ok, status, body }.
 * status 0: no answer (offline, the site unreachable).
 */
export async function adminPost(siteUrl, path, body, token, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`${siteUrl}${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

/** A list of track ids (a playlist's, the likes) without [id], or null when it was not in it. */
export function idsWithout(ids, id) {
  const list = [...ids];
  const kept = list.filter((x) => String(x) !== String(id));
  return kept.length === list.length ? null : kept;
}
