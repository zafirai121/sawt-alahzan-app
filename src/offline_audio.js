// Which address a downloaded track plays from. A download is kept in the
// offline cache under the address the track had when it was downloaded
// (sawt_download_meta keeps it). The library may give the track another
// address later: its MP3 made a smaller AAC copy (X.mp3 → X.m4a) by the
// site. The download is still the same recording, so it keeps playing from
// the cache, with no connection, until the listener deletes it; deleting it
// removes it under both addresses.
// (tests: tests/offline_audio.test.mjs)

// The service worker as the page registers it. The one of the release before
// (sw.js) may still be in charge of the page for a while: until a track that
// streams through it ends
export const WORKER = 'sw.js?marks';

/**
 * A download's address with the mark [worker] (the one in charge of the page)
 * answers from the cache, where the file is kept without it; it leaves every
 * other track's sound to the browser. The one of the release before answers
 * them all by their plain address, and knows no mark.
 */
export const offlineUrl = (url, worker) => (worker?.scriptURL?.endsWith(WORKER) ? `${url}${url.includes('?') ? '&' : '?'}offline=1` : url);

/** The address [id]'s download is kept under, when it is downloaded; null otherwise. */
export function downloadedUrl(id, downloads, meta) {
  if (!downloads?.has?.(id)) return null;
  const url = meta?.[id]?.audioUrl;
  return typeof url === 'string' && url ? url : null;
}

/**
 * Where [track] plays from: its download (when [isCached] says the file is in
 * the cache), marked for [worker]; otherwise the library's address.
 */
export async function playableUrl(track, downloads, meta, isCached, worker) {
  const saved = downloadedUrl(track.id, downloads, meta);
  if (!saved) return track.audioUrl;
  try {
    return (await isCached(saved)) ? offlineUrl(saved, worker) : track.audioUrl;
  } catch {
    return track.audioUrl;
  }
}

/** Every address [track]'s download may be kept under (the one it was downloaded at, the one it has now). */
export function downloadUrls(track, meta) {
  return [...new Set([meta?.[track.id]?.audioUrl, track.audioUrl].filter((u) => typeof u === 'string' && u))];
}
