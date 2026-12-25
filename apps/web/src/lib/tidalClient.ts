import {
  credentialsProvider,
  finalizeLogin,
  init,
  initializeLogin,
  logout,
} from '@tidal-music/auth';
import { createAPIClient } from '@tidal-music/api';
import {
  getTidalRedirectUri,
  TIDAL_CREDENTIALS_STORAGE_KEY,
  TIDAL_REQUIRED_SCOPES,
} from './tidalConfig';

let initializedClientId: string | null = null;
const pendingFinalizeByQuery = new Map<string, Promise<void>>();

export function isTidalCallbackPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname === '/callback/tidal';
}

export function consumeTidalOAuthErrorFromUrl(): string | null {
  if (!isTidalCallbackPath()) return null;
  const url = new URL(window.location.href);
  const error =
    url.searchParams.get('error_description') || url.searchParams.get('error');
  if (!error) return null;

  url.pathname = '/';
  url.searchParams.delete('error');
  url.searchParams.delete('error_description');
  url.searchParams.delete('state');
  window.history.replaceState({}, document.title, url.pathname + url.search);
  return error;
}

export function getTidalOAuthCallbackQuery(): string | null {
  if (!isTidalCallbackPath()) return null;
  const params = new URLSearchParams(window.location.search);
  return params.has('code') ? window.location.search : null;
}

export function cleanTidalCallbackUrl(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.pathname === '/callback/tidal') {
    url.pathname = '/';
    url.searchParams.delete('code');
    url.searchParams.delete('state');
    url.searchParams.delete('error');
    url.searchParams.delete('error_description');
    window.history.replaceState({}, document.title, url.pathname + url.search);
  }
}

/**
 * Ensures `@tidal-music/auth` is initialized for the requested Client ID.
 * If switching to a different Client ID, clears any prior session first so
 * `@tidal-music/auth` does not attempt an `update_client` token upgrade.
 */
export async function ensureTidalAuthInitialized(
  clientId: string,
): Promise<void> {
  const trimmed = clientId.trim();
  if (!trimmed) {
    throw new Error('TIDAL Client ID is required.');
  }

  if (initializedClientId && initializedClientId !== trimmed) {
    try {
      logout();
    } catch {
      // Ignore logout errors if state was already cleared
    }
  }

  if (initializedClientId !== trimmed) {
    await init({
      clientId: trimmed,
      credentialsStorageKey: TIDAL_CREDENTIALS_STORAGE_KEY,
      scopes: TIDAL_REQUIRED_SCOPES,
    });
    initializedClientId = trimmed;
  }
}

/**
 * Starts the official TIDAL OAuth 2.1 PKCE login flow and returns the
 * TIDAL authorization URL to redirect the browser to.
 */
export async function startTidalLogin(clientId: string): Promise<string> {
  await ensureTidalAuthInitialized(clientId);
  return initializeLogin({
    redirectUri: getTidalRedirectUri(),
  });
}

/**
 * StrictMode-safe callback finalizer: deduplicates `finalizeLogin(search)` by
 * query string so React 19 development double-effects never exchange the
 * single-use OAuth authorization code twice.
 */
export async function finalizeTidalLoginOnce(
  clientId: string,
  loginResponseQuery: string,
): Promise<void> {
  const existing = pendingFinalizeByQuery.get(loginResponseQuery);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    await ensureTidalAuthInitialized(clientId);
    await finalizeLogin(loginResponseQuery);
    cleanTidalCallbackUrl();
  })().finally(() => {
    pendingFinalizeByQuery.delete(loginResponseQuery);
  });

  pendingFinalizeByQuery.set(loginResponseQuery, promise);
  return promise;
}

/**
 * Checks whether `@tidal-music/auth` holds a valid (or refreshable) user token.
 * With PKCE (no client secret), returns `false` without network traffic when logged out.
 */
export async function hasCachedTidalSession(
  clientId: string,
): Promise<boolean> {
  try {
    await ensureTidalAuthInitialized(clientId);
    const creds = await credentialsProvider.getCredentials();
    return Boolean(creds.token);
  } catch {
    return false;
  }
}

export function signOutTidal(): void {
  try {
    if (initializedClientId) {
      logout();
    }
  } catch {
    // Ignore if auth was not initialized yet
  }
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(TIDAL_CREDENTIALS_STORAGE_KEY);
  }
  initializedClientId = null;
}

export type TidalApiClient = ReturnType<typeof createAPIClient>;

export function createTidalApiClient(): TidalApiClient {
  return createAPIClient(credentialsProvider);
}
