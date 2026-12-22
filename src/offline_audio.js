// Which address a downloaded track plays from. A download is kept in the
// offline cache under the address the track had when it was downloaded
// (sawt_download_meta keeps it). The library may give the track another
// address later: its MP3 made a smaller AAC copy (X.mp3 → X.m4a) by the
// site. The download is still the same recording, so it keeps playing from
// the cache, with no connection, until the listener deletes it; deleting it
// removes it under both addresses.
// (tests: tests/offline_audio.test.mjs)

/** The address [id]'s download is kept under, when it is downloaded; null otherwise. */
export function downloadedUrl(id, downloads, meta) {
  if (!downloads?.has?.(id)) return null;
  const url = meta?.[id]?.audioUrl;
  return typeof url === 'string' && url ? url : null;
}

/**
 * Where [track] plays from: its download (when [isCached] says the file is in
 * the cache), otherwise the library's address.
 */
export async function playableUrl(track, downloads, meta, isCached) {
  const saved = downloadedUrl(track.id, downloads, meta);
  if (!saved || saved === track.audioUrl) return track.audioUrl;
  try {
    return (await isCached(saved)) ? saved : track.audioUrl;
  } catch {
    return track.audioUrl;
  }
}

/** Every address [track]'s download may be kept under (the one it was downloaded at, the one it has now). */
export function downloadUrls(track, meta) {
  return [...new Set([meta?.[track.id]?.audioUrl, track.audioUrl].filter((u) => typeof u === 'string' && u))];
}
