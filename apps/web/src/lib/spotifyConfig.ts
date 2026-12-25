import { Scopes } from '@spotify/web-api-ts-sdk';

export const CLIENT_ID_STORAGE_KEY = 'seiri:spotify-client-id';
const LEGACY_CLIENT_ID_STORAGE_KEY = 'crate:spotify-client-id';

/**
 * Required OAuth scopes for full playlist curation, cover uploads,
 * and 2026 unified `/me/library` playlist unfollow support.
 */
export const SPOTIFY_REQUIRED_SCOPES: string[] = Array.from(
  new Set([
    ...Scopes.userDetails,
    ...Scopes.playlist,
    ...Scopes.userLibraryModify,
  ]),
);

/**
 * Spotify prohibits `localhost` in OAuth redirect URIs (enforced 2025/2026).
 * Uses explicit IPv4 loopback over HTTPS: `https://127.0.0.1:5173/callback`.
 */
export function getDefaultRedirectUri(): string {
  const envRedirect = import.meta.env.VITE_SPOTIFY_REDIRECT_URI?.trim();
  if (envRedirect) {
    return envRedirect;
  }

  if (typeof window !== 'undefined') {
    const rawHost = window.location.hostname || '127.0.0.1';
    const isLoopback = rawHost === 'localhost' || rawHost === '127.0.0.1';
    const host = rawHost === 'localhost' ? '127.0.0.1' : rawHost;
    const port = window.location.port || (isLoopback ? '5173' : '');
    return `https://${host}${port ? `:${port}` : ''}/callback`;
  }

  return 'https://127.0.0.1:5173/callback';
}

export function isLocalhostOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === 'localhost';
}

export function isInsecureHttpOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol !== 'https:';
}

export function getLoopbackOriginUrl(): string {
  if (typeof window === 'undefined') return 'https://127.0.0.1:5173';
  const url = new URL(window.location.href);
  url.protocol = 'https:';
  url.hostname = '127.0.0.1';
  if (!url.port) {
    url.port = '5173';
  }
  return url.toString();
}

export function getEnvClientId(): string {
  return import.meta.env.VITE_SPOTIFY_CLIENT_ID?.trim() ?? '';
}

export function getStoredClientId(): string {
  if (typeof window !== 'undefined') {
    const stored = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY)?.trim();
    if (stored) return stored;

    const legacy = window.localStorage
      .getItem(LEGACY_CLIENT_ID_STORAGE_KEY)
      ?.trim();
    if (legacy) {
      window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, legacy);
      window.localStorage.removeItem(LEGACY_CLIENT_ID_STORAGE_KEY);
      return legacy;
    }
  }
  return getEnvClientId();
}

export function saveClientId(clientId: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = clientId.trim();
  window.localStorage.removeItem(LEGACY_CLIENT_ID_STORAGE_KEY);
  if (trimmed) {
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(CLIENT_ID_STORAGE_KEY);
  }
}

export function isValidSpotifyClientId(value: string): boolean {
  const trimmed = value.trim();
  return /^[a-fA-F0-9]{32}$/.test(trimmed);
}
