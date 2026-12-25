import crypto from 'node:crypto';
import type { TidalAuthStatus, TidalUserProfile } from '@seiri/shared';
import type { LocalLibraryStore } from '../store/localStore.ts';

export const TIDAL_OAUTH_SCOPES = [
  'user.read',
  'playlists.read',
  'playlists.write',
  'search.read',
];

const TIDAL_LOGIN_URL = 'https://login.tidal.com/authorize';
const TIDAL_TOKEN_URL = 'https://auth.tidal.com/v1/oauth2/token';
const TIDAL_OPENAPI_BASE = 'https://openapi.tidal.com/v2';

export interface TidalAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  webOrigin: string;
}

export class TidalAuthError extends Error {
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
    this.name = 'TidalAuthError';
    this.code = code;
  }
}

export function loadTidalAuthConfig(webOrigin: string): TidalAuthConfig {
  return {
    clientId: (process.env.TIDAL_CLIENT_ID ?? '').trim(),
    clientSecret: (process.env.TIDAL_CLIENT_SECRET ?? '').trim(),
    redirectUri:
      (process.env.TIDAL_REDIRECT_URI ?? '').trim() ||
      `${webOrigin.replace(/\/$/, '')}/api/tidal/auth/callback`,
    webOrigin,
  };
}

interface TidalTokenResponse {
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
  scope?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

function sha256Base64Url(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('base64url');
}

export class TidalAuthManager {
  private readonly config: TidalAuthConfig;
  private readonly store: LocalLibraryStore;
  private readonly fetchImpl: typeof fetch;
  private readonly pendingStates = new Map<
    string,
    { expiresAtMs: number; codeVerifier: string }
  >();

  constructor(
    config: TidalAuthConfig,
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

  getStatus(): TidalAuthStatus {
    const stored = this.store.getTidalAuth();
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

  getAuthorizeUrl(): { url: string; state: string; codeVerifier: string } {
    if (!this.isConfigured()) {
      throw new TidalAuthError(
        'NOT_CONFIGURED',
        'TIDAL integration is not configured on this Seiri instance yet.',
      );
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = sha256Base64Url(codeVerifier);

    this.pendingStates.set(state, {
      expiresAtMs: Date.now() + 10 * 60 * 1000,
      codeVerifier,
    });
    for (const [k, entry] of this.pendingStates.entries()) {
      if (entry.expiresAtMs < Date.now()) this.pendingStates.delete(k);
    }

    const url = new URL(TIDAL_LOGIN_URL);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.config.clientId);
    url.searchParams.set('redirect_uri', this.config.redirectUri);
    url.searchParams.set('scope', TIDAL_OAUTH_SCOPES.join(' '));
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('state', state);

    return { url: url.toString(), state, codeVerifier };
  }

  private async requestToken(
    form: Record<string, string>,
  ): Promise<TidalTokenResponse> {
    const body = new URLSearchParams({
      ...form,
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
    });

    const response = await this.fetchImpl(TIDAL_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    const parsed = (await response
      .json()
      .catch(() => ({}))) as TidalTokenResponse;

    if (!response.ok || !parsed.access_token) {
      const msg =
        parsed.error_description ||
        parsed.error ||
        `TIDAL token exchange failed (${response.status})`;
      throw new TidalAuthError('TOKEN_EXPIRED', msg);
    }

    return parsed;
  }

  private async fetchProfile(accessToken: string): Promise<TidalUserProfile> {
    const response = await this.fetchImpl(`${TIDAL_OPENAPI_BASE}/users/me`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.api+json',
      },
    });

    if (!response.ok) {
      return { id: 'me', username: 'TIDAL User', countryCode: 'US' };
    }

    const parsed = (await response.json()) as {
      data?: {
        id?: string;
        attributes?: {
          username?: string;
          country?: string;
          email?: string;
        };
      };
    };

    const id = parsed.data?.id || 'me';
    const attrs = parsed.data?.attributes;
    return {
      id,
      username: attrs?.username || id,
      countryCode: attrs?.country?.trim().toUpperCase() || 'US',
      ...(attrs?.email ? { email: attrs.email } : {}),
    };
  }

  async handleCallback(
    code: string,
    state: string,
    options?: { skipStateValidation?: boolean; codeVerifier?: string },
  ): Promise<TidalAuthStatus> {
    if (!this.isConfigured()) {
      throw new TidalAuthError(
        'NOT_CONFIGURED',
        'TIDAL integration is not configured on this Seiri instance yet.',
      );
    }

    let verifier = options?.codeVerifier;
    if (!options?.skipStateValidation) {
      const pending = this.pendingStates.get(state);
      if (!state || !pending || pending.expiresAtMs < Date.now()) {
        throw new TidalAuthError(
          'INVALID_STATE',
          'OAuth state expired or invalid. Please retry connecting TIDAL.',
        );
      }
      verifier = pending.codeVerifier;
      this.pendingStates.delete(state);
    } else if (!verifier) {
      const pending = this.pendingStates.get(state);
      if (pending) {
        verifier = pending.codeVerifier;
        this.pendingStates.delete(state);
      }
    }

    if (!code) {
      throw new TidalAuthError(
        'INVALID_STATE',
        'Missing OAuth authorization code from TIDAL.',
      );
    }

    const tokenRes = await this.requestToken({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.config.redirectUri,
      ...(verifier ? { code_verifier: verifier } : {}),
    });

    const accessToken = tokenRes.access_token!;
    const expiresInSec =
      typeof tokenRes.expires_in === 'number' && tokenRes.expires_in > 0
        ? tokenRes.expires_in
        : 86_400;
    const user = await this.fetchProfile(accessToken);

    this.store.saveTidalAuth({
      tokens: {
        accessToken,
        refreshToken: tokenRes.refresh_token ?? null,
        expiresAtMs: Date.now() + expiresInSec * 1000,
        scope: tokenRes.scope,
      },
      user,
      updatedAt: new Date().toISOString(),
    });

    return this.getStatus();
  }

  async getValidAccessToken(): Promise<string> {
    if (!this.isConfigured()) {
      throw new TidalAuthError(
        'NOT_CONFIGURED',
        'TIDAL integration is not configured on this Seiri instance yet.',
      );
    }

    const stored = this.store.getTidalAuth();
    if (!stored || !stored.tokens?.accessToken) {
      throw new TidalAuthError(
        'NOT_CONNECTED',
        'TIDAL is not connected. Connect TIDAL to continue.',
      );
    }

    if (stored.tokens.expiresAtMs > Date.now() + 60_000) {
      return stored.tokens.accessToken;
    }

    if (!stored.tokens.refreshToken) {
      throw new TidalAuthError(
        'TOKEN_EXPIRED',
        'TIDAL session expired. Please reconnect TIDAL.',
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
        : 86_400;

    this.store.saveTidalAuth({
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
    this.store.clearTidalAuth();
  }
}
