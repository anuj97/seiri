import {
  SpotifyApi,
  type AuthenticationResponse,
  type IValidateResponses,
} from '@spotify/web-api-ts-sdk';
import { createSpotify2026CompatFetch } from './spotifyCompatFetch';
import {
  getDefaultRedirectUri,
  SPOTIFY_REQUIRED_SCOPES,
} from './spotifyConfig';
import { SpotifyApiError } from '../types/playlist';

const VERIFIER_CACHE_KEY = 'spotify-sdk:verifier';

class TypedSpotifyResponseValidator implements IValidateResponses {
  async validateResponse(response: Response): Promise<void> {
    if (response.status >= 200 && response.status < 300) {
      return;
    }

    const rawBody = await response.text();
    let parsedMessage = response.statusText || `HTTP ${response.status}`;

    if (rawBody) {
      try {
        const parsed = JSON.parse(rawBody) as {
          error?: { message?: string } | string;
          error_description?: string;
        };
        if (typeof parsed.error === 'object' && parsed.error?.message) {
          parsedMessage = parsed.error.message;
        } else if (typeof parsed.error_description === 'string') {
          parsedMessage = parsed.error_description;
        } else if (typeof parsed.error === 'string') {
          parsedMessage = parsed.error;
        }
      } catch {
        parsedMessage = rawBody.slice(0, 200);
      }
    }

    const retryAfterHeader = response.headers.get('Retry-After');
    const retryAfterSeconds = retryAfterHeader
      ? Number.parseInt(retryAfterHeader, 10)
      : null;

    throw new SpotifyApiError(
      response.status,
      parsedMessage,
      rawBody,
      Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : null,
    );
  }
}

/**
 * Deduplicates in-flight `sdk.authenticate()` calls keyed by OAuth code so
 * React StrictMode's double `useEffect` in development never consumes the
 * SDK's single-use PKCE verifier twice.
 */
const pendingAuthByKey = new Map<string, Promise<AuthenticationResponse>>();

export function createSpotifySdk(clientId: string): SpotifyApi {
  return SpotifyApi.withUserAuthorization(
    clientId.trim(),
    getDefaultRedirectUri(),
    SPOTIFY_REQUIRED_SCOPES,
    {
      fetch: createSpotify2026CompatFetch(),
      responseValidator: new TypedSpotifyResponseValidator(),
    },
  );
}

export function consumeOAuthErrorFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  if (url.pathname.startsWith('/callback/tidal')) return null;
  const error = url.searchParams.get('error');
  if (!error) return null;

  url.searchParams.delete('error');
  url.searchParams.delete('state');
  const cleanPath = url.pathname === '/callback' ? '/' : url.pathname;
  window.history.replaceState({}, document.title, cleanPath + url.search);
  return error;
}

export function getOAuthCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  if (window.location.pathname.startsWith('/callback/tidal')) return null;
  return new URLSearchParams(window.location.search).get('code');
}

export function cleanCallbackPathname(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.pathname === '/callback' || url.searchParams.has('code')) {
    url.pathname = '/';
    url.searchParams.delete('code');
    url.searchParams.delete('state');
    window.history.replaceState({}, document.title, url.pathname + url.search);
  }
}

export async function authenticateWithSdk(
  sdk: SpotifyApi,
  dedupeKey = 'default',
): Promise<AuthenticationResponse> {
  const existing = pendingAuthByKey.get(dedupeKey);
  if (existing) {
    return existing;
  }

  const promise = sdk
    .authenticate()
    .then((result) => {
      if (result.authenticated) {
        cleanCallbackPathname();
      }
      return result;
    })
    .finally(() => {
      pendingAuthByKey.delete(dedupeKey);
    });

  pendingAuthByKey.set(dedupeKey, promise);
  return promise;
}

export async function hasCachedSpotifySession(
  sdk: SpotifyApi,
): Promise<boolean> {
  const token = await sdk.getAccessToken();
  return Boolean(token && token.access_token);
}

export function signOutSpotifySdk(sdk: SpotifyApi): void {
  sdk.logOut();
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(VERIFIER_CACHE_KEY);
  }
}
