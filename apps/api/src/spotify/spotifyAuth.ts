import crypto from 'node:crypto';
import type { SpotifyAccountProfile, SpotifyAuthStatus } from '@seiri/shared';
import type { LocalLibraryStore } from '../store/localStore.ts';

export const SPOTIFY_OAUTH_SCOPES = [
  'user-read-private',
  'user-read-email',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-public',
  'playlist-modify-private',
  'user-library-modify',
];

const SPOTIFY_ACCOUNTS_BASE = 'https://accounts.spotify.com';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

export interface SpotifyAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  webOrigin: string;
}

export class SpotifyAuthError extends Error {
  readonly code:
    | 'NOT_CONFIGURED'
    | 'NOT_CONNECTED'
    | 'TOKEN_EXPIRED'
    | 'INVALID_STATE';

  constructor(
    code:
      | 'NOT_CONFIGURED'
      | 'NOT_CONNECTED'
      | 'TOKEN_EXPIRED'
      | 'INVALID_STATE',
    message: string,
  ) {
    super(message);
    this.name = 'SpotifyAuthError';
    this.code = code;
  }
}

export function loadSpotifyAuthConfig(webOrigin: string): SpotifyAuthConfig {
  return {
    clientId: (process.env.SPOTIFY_CLIENT_ID ?? '').trim(),
    clientSecret: (process.env.SPOTIFY_CLIENT_SECRET ?? '').trim(),
    redirectUri:
      (process.env.SPOTIFY_REDIRECT_URI ?? '').trim() ||
      `${webOrigin.replace(/\/$/, '')}/api/spotify/auth/callback`,
    webOrigin,
  };
}

interface SpotifyTokenResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  expires_in?: number;
  refresh_token?: string;
  error?: string;
  error_description?: string;
}

export class SpotifyAuthManager {
  private readonly config: SpotifyAuthConfig;
  private readonly store: LocalLibraryStore;
  private readonly fetchImpl: typeof fetch;
  private readonly pendingStates = new Map<string, number>();

  constructor(
    config: SpotifyAuthConfig,
    store: LocalLibraryStore,
    fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  ) {
    this.config = config;
    this.store = store;
    this.fetchImpl = fetchImpl;
  }

  isConfigured(): boolean {
    return Boolean(this.config.clientId && this.config.clientSecret);
  }

  getRedirectUri(): string {
    return this.config.redirectUri;
  }

  getStatus(): SpotifyAuthStatus {
    const stored = this.store.getSpotifyAuth();
    const configured = this.isConfigured();

    if (!stored || !stored.tokens?.accessToken) {
      return {
        configured,
        connected: false,
        expired: false,
        user: null,
        redirectUri: this.config.redirectUri,
      };
    }

    const isExpiredWithoutRefresh =
      !stored.tokens.refreshToken &&
      stored.tokens.expiresAtMs > 0 &&
      stored.tokens.expiresAtMs <= Date.now() + 30_000;

    return {
      configured,
      connected: !isExpiredWithoutRefresh,
      expired: isExpiredWithoutRefresh,
      user: stored.user,
      redirectUri: this.config.redirectUri,
    };
  }

  getAuthorizeUrl(): { url: string; state: string } {
    if (!this.isConfigured()) {
      throw new SpotifyAuthError(
        'NOT_CONFIGURED',
        'Spotify integration is not configured on this Seiri instance yet.',
      );
    }

    const state = crypto.randomBytes(24).toString('base64url');
    this.pendingStates.set(state, Date.now() + 10 * 60 * 1000);
    for (const [k, exp] of this.pendingStates.entries()) {
      if (exp < Date.now()) this.pendingStates.delete(k);
    }

    const url = new URL(`${SPOTIFY_ACCOUNTS_BASE}/authorize`);
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('redirect_uri', this.config.redirectUri);
    url.searchParams.set('scope', SPOTIFY_OAUTH_SCOPES.join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('show_dialog', 'false');

    return { url: url.toString(), state };
  }

  private basicAuthHeader(): string {
    const raw = `${this.config.clientId}:${this.config.clientSecret}`;
    return `Basic ${Buffer.from(raw, 'utf8').toString('base64')}`;
  }

  private async requestToken(
    form: Record<string, string>,
  ): Promise<SpotifyTokenResponse> {
    const response = await this.fetchImpl(`${SPOTIFY_ACCOUNTS_BASE}/api/token`, {
      method: 'POST',
      headers: {
        Authorization: this.basicAuthHeader(),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(form).toString(),
    });

    const parsed = (await response
      .json()
      .catch(() => ({}))) as SpotifyTokenResponse;

    if (!response.ok || !parsed.access_token) {
      const msg =
        parsed.error_description ||
        parsed.error ||
        `Spotify token exchange failed (${response.status})`;
      throw new SpotifyAuthError('TOKEN_EXPIRED', msg);
    }

    return parsed;
  }

  private async fetchProfile(
    accessToken: string,
  ): Promise<SpotifyAccountProfile> {
    const response = await this.fetchImpl(`${SPOTIFY_API_BASE}/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      return { id: 'me', displayName: 'Spotify User' };
    }
    const data = (await response.json()) as {
      id?: string;
      display_name?: string | null;
      email?: string;
      images?: Array<{ url?: string }>;
    };
    const id = data.id || 'me';
    return {
      id,
      displayName: data.display_name?.trim() || id,
      ...(data.email ? { email: data.email } : {}),
      imageUrl: data.images?.[0]?.url ?? null,
    };
  }

  async handleCallback(
    code: string,
    state: string,
    options?: { skipStateValidation?: boolean },
  ): Promise<SpotifyAuthStatus> {
    if (!this.isConfigured()) {
      throw new SpotifyAuthError(
        'NOT_CONFIGURED',
        'Spotify integration is not configured on this Seiri instance yet.',
      );
    }

    if (!options?.skipStateValidation) {
      const expiresAt = this.pendingStates.get(state);
      if (!state || !expiresAt || expiresAt < Date.now()) {
        throw new SpotifyAuthError(
          'INVALID_STATE',
          'OAuth state expired or invalid. Please retry connecting Spotify.',
        );
      }
      this.pendingStates.delete(state);
    }

    if (!code) {
      throw new SpotifyAuthError(
        'INVALID_STATE',
        'Missing OAuth authorization code from Spotify.',
      );
    }

    const tokenRes = await this.requestToken({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.config.redirectUri,
    });

    const accessToken = tokenRes.access_token!;
    const expiresInSec =
      typeof tokenRes.expires_in === 'number' && tokenRes.expires_in > 0
        ? tokenRes.expires_in
        : 3600;
    const expiresAtMs = Date.now() + expiresInSec * 1000;
    const user = await this.fetchProfile(accessToken);

    this.store.saveSpotifyAuth({
      tokens: {
        accessToken,
        refreshToken: tokenRes.refresh_token ?? null,
        expiresAtMs,
        scope: tokenRes.scope,
      },
      user,
      updatedAt: new Date().toISOString(),
    });

    return this.getStatus();
  }

  async getValidAccessToken(): Promise<string> {
    if (!this.isConfigured()) {
      throw new SpotifyAuthError(
        'NOT_CONFIGURED',
        'Spotify integration is not configured on this Seiri instance yet.',
      );
    }

    const stored = this.store.getSpotifyAuth();
    if (!stored || !stored.tokens?.accessToken) {
      throw new SpotifyAuthError(
        'NOT_CONNECTED',
        'Spotify is not connected. Connect Spotify to continue.',
      );
    }

    // Still valid with 60s safety margin
    if (stored.tokens.expiresAtMs > Date.now() + 60_000) {
      return stored.tokens.accessToken;
    }

    if (!stored.tokens.refreshToken) {
      throw new SpotifyAuthError(
        'TOKEN_EXPIRED',
        'Spotify session expired. Please reconnect Spotify.',
      );
    }

    const refreshed = await this.requestToken({
      grant_type: 'refresh_token',
      refresh_token: stored.tokens.refreshToken,
    });

    const accessToken = refreshed.access_token!;
    const expiresInSec =
      typeof refreshed.expires_in === 'number' && refreshed.expires_in > 0
        ? refreshed.expires_in
        : 3600;

    this.store.saveSpotifyAuth({
      ...stored,
      tokens: {
        accessToken,
        refreshToken: refreshed.refresh_token || stored.tokens.refreshToken,
        expiresAtMs: Date.now() + expiresInSec * 1000,
        scope: refreshed.scope || stored.tokens.scope,
      },
      updatedAt: new Date().toISOString(),
    });

    return accessToken;
  }

  disconnect(): void {
    this.store.clearSpotifyAuth();
  }
}
