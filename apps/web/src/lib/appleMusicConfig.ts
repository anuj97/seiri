/**
 * Apple Music URL, artwork, and storefront helpers for MusicKit JS v3 & Apple Music API v1.
 */

export function formatAppleMusicArtworkUrl(
  urlTemplate?: string | null,
  size = 300,
): string | null {
  if (!urlTemplate || !urlTemplate.trim()) return null;
  return urlTemplate
    .replace(/\{w\}/gi, String(size))
    .replace(/\{h\}/gi, String(size));
}

export function toAppleMusicSongUrl(
  storefront: string,
  catalogId: string,
): string {
  const sf = storefront.trim().toLowerCase() || 'us';
  return `https://music.apple.com/${sf}/song/${catalogId}`;
}

export function toAppleMusicPlaylistUrl(
  storefront: string,
  playlistId: string,
  globalId?: string | null,
): string {
  const sf = storefront.trim().toLowerCase() || 'us';
  if (globalId && globalId.trim()) {
    return `https://music.apple.com/${sf}/playlist/${encodeURIComponent(globalId.trim())}`;
  }
  return `https://music.apple.com/library/playlist/${encodeURIComponent(playlistId)}`;
}

/**
 * Extracts a numeric Apple Music catalog song ID from:
 * - A bare numeric ID (`1613600188`)
 * - A song URL (`https://music.apple.com/us/song/plastic-love/1613600188`)
 * - An album track URL (`https://music.apple.com/us/album/variety/1613600180?i=1613600188`)
 */
export function parseAppleMusicTrackId(input: string): string | null {
  const trimmed = input.trim();
  if (/^\d{4,16}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (
      host === 'music.apple.com' ||
      host === 'itunes.apple.com' ||
      host === 'beta.music.apple.com'
    ) {
      const iParam = url.searchParams.get('i')?.trim();
      if (iParam && /^\d{4,16}$/.test(iParam)) {
        return iParam;
      }
      const songMatch = url.pathname.match(/\/song\/(?:[^/]+\/)?(\d{4,16})(?:\/|$)/i);
      if (songMatch) {
        return songMatch[1];
      }
    }
  } catch {
    // Not a valid URL
  }
  return null;
}
