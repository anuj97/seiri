export const TIDAL_CLIENT_ID_STORAGE_KEY = 'seiri:tidal-client-id';
export const TIDAL_CREDENTIALS_STORAGE_KEY = 'seiri:tidal-auth-credentials';

/**
 * Required OAuth 2.1 PKCE scopes for TIDAL OpenAPI v2 playlist sync,
 * user country detection, batched ISRC lookup, and catalog search.
 */
export const TIDAL_REQUIRED_SCOPES: string[] = [
  'user.read',
  'playlists.read',
  'playlists.write',
  'search.read',
];

export function getTidalRedirectUri(): string {
  const envRedirect = import.meta.env.VITE_TIDAL_REDIRECT_URI?.trim();
  if (envRedirect) {
    return envRedirect;
  }

  if (typeof window !== 'undefined') {
    const rawHost = window.location.hostname || '127.0.0.1';
    const isLoopback = rawHost === 'localhost' || rawHost === '127.0.0.1';
    const host = rawHost === 'localhost' ? '127.0.0.1' : rawHost;
    const port = window.location.port || (isLoopback ? '5173' : '');
    return `https://${host}${port ? `:${port}` : ''}/callback/tidal`;
  }

  return 'https://127.0.0.1:5173/callback/tidal';
}

export function getEnvTidalClientId(): string {
  return import.meta.env.VITE_TIDAL_CLIENT_ID?.trim() ?? '';
}

export function getStoredTidalClientId(): string {
  if (typeof window !== 'undefined') {
    const stored = window.localStorage
      .getItem(TIDAL_CLIENT_ID_STORAGE_KEY)
      ?.trim();
    if (stored) return stored;
  }
  return getEnvTidalClientId();
}

export function saveTidalClientId(clientId: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = clientId.trim();
  if (trimmed) {
    window.localStorage.setItem(TIDAL_CLIENT_ID_STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(TIDAL_CLIENT_ID_STORAGE_KEY);
  }
}

export function isValidTidalClientId(value: string): boolean {
  const trimmed = value.trim();
  return /^[A-Za-z0-9._-]{6,128}$/.test(trimmed);
}

export function toTidalPlaylistUrl(playlistId: string): string {
  return `https://listen.tidal.com/playlist/${playlistId}`;
}

export function toTidalTrackUrl(trackId: string): string {
  return `https://listen.tidal.com/track/${trackId}`;
}

/**
 * Extracts a numeric TIDAL track ID from a bare ID or a TIDAL web URL
 * (e.g. `https://listen.tidal.com/track/123456`, `https://tidal.com/browse/track/123456`,
 * `https://listen.tidal.com/album/999/track/123456`).
 */
export function parseTidalTrackId(input: string): string | null {
  const trimmed = input.trim();
  if (/^\d{4,16}$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (
      host === 'tidal.com' ||
      host === 'listen.tidal.com' ||
      host === 'desktop.tidal.com'
    ) {
      const match = url.pathname.match(/\/track\/(\d{4,16})(?:\/|$)/i);
      if (match) return match[1];
    }
  } catch {
    // Not a valid URL
  }
  return null;
}
