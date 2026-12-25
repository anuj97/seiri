import crypto from 'node:crypto';
import { OAuth2Client, type Credentials } from 'google-auth-library';
import { youtube } from '@googleapis/youtube';
import type { YouTubeAuthStatus } from '@seiri/shared';
import type { LocalLibraryStore } from '../store/localStore.ts';
import type { QuotaLedger } from '../store/quotaLedger.ts';

export const YOUTUBE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/youtube',
];

export interface YouTubeAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  webOrigin: string;
}

export class YouTubeAuthError extends Error {
  readonly code: 'NOT_CONFIGURED' | 'NOT_CONNECTED' | 'TOKEN_EXPIRED' | 'INVALID_STATE';

  constructor(
    code: 'NOT_CONFIGURED' | 'NOT_CONNECTED' | 'TOKEN_EXPIRED' | 'INVALID_STATE',
    message: string,
  ) {
    super(message);
    this.name = 'YouTubeAuthError';
    this.code = code;
  }
}

export function loadYouTubeAuthConfig(webOrigin: string): YouTubeAuthConfig {
  return {
    clientId: (process.env.GOOGLE_CLIENT_ID ?? '').trim(),
    clientSecret: (process.env.GOOGLE_CLIENT_SECRET ?? '').trim(),
    redirectUri:
      (process.env.GOOGLE_REDIRECT_URI ?? '').trim() ||
      `${webOrigin.replace(/\/$/, '')}/api/youtube/auth/callback`,
    webOrigin,
  };
}

export class YouTubeAuthManager {
  private readonly config: YouTubeAuthConfig;
  private readonly store: LocalLibraryStore;
  private readonly quota: QuotaLedger;
  private readonly pendingStates = new Map<string, number>();

  constructor(
    config: YouTubeAuthConfig,
    store: LocalLibraryStore,
    quota: QuotaLedger,
  ) {
    this.config = config;
    this.store = store;
    this.quota = quota;
  }

  isConfigured(): boolean {
    return Boolean(this.config.clientId && this.config.clientSecret);
  }

  getRedirectUri(): string {
    return this.config.redirectUri;
  }

  private createBaseOAuthClient(): OAuth2Client {
    if (!this.isConfigured()) {
      throw new YouTubeAuthError(
        'NOT_CONFIGURED',
        'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in apps/api/.env to connect YouTube.',
      );
    }
    return new OAuth2Client(
      this.config.clientId,
      this.config.clientSecret,
      this.config.redirectUri,
    );
  }

  generateAuthUrl(): { url: string; state: string } {
    const client = this.createBaseOAuthClient();
    const state = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    this.pendingStates.set(state, now + 10 * 60 * 1000);

    // Prune expired states
    for (const [key, expiresAt] of this.pendingStates.entries()) {
      if (expiresAt < now) this.pendingStates.delete(key);
    }

    const url = client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: YOUTUBE_OAUTH_SCOPES,
      state,
      include_granted_scopes: true,
    });

    return { url, state };
  }

  async handleCallback(
    code: string,
    state: string,
    options?: { skipStateValidation?: boolean },
  ): Promise<YouTubeAuthStatus> {
    if (!options?.skipStateValidation) {
      const expiresAt = this.pendingStates.get(state);
      this.pendingStates.delete(state);
      if (!expiresAt || expiresAt < Date.now()) {
        throw new YouTubeAuthError(
          'INVALID_STATE',
          'OAuth state expired or invalid. Please retry connecting YouTube.',
        );
      }
    }

    const client = this.createBaseOAuthClient();
    const { tokens } = await client.getToken(code);
    client.setCredentials(tokens);

    // Fetch channel title/avatar via official channels.list (1 quota unit)
    let channelId: string | undefined;
    let channelTitle: string | undefined;
    let channelThumbnail: string | undefined;
    try {
      const yt = youtube({ version: 'v3', auth: client });
      const res = await yt.channels.list({
        part: ['snippet'],
        mine: true,
      });
      this.quota.recordRead(1);
      const channel = res.data.items?.[0];
      channelId = channel?.id ?? undefined;
      channelTitle = channel?.snippet?.title ?? undefined;
      channelThumbnail =
        channel?.snippet?.thumbnails?.default?.url ??
        channel?.snippet?.thumbnails?.medium?.url ??
        undefined;
    } catch {
      // Connected even if user has not created a public YouTube channel profile yet
    }

    const existing = this.store.getYouTubeAuth();
    this.store.saveYouTubeAuth({
      tokens: {
        access_token: tokens.access_token ?? existing?.tokens.access_token ?? null,
        refresh_token:
          tokens.refresh_token ?? existing?.tokens.refresh_token ?? null,
        scope: tokens.scope ?? existing?.tokens.scope,
        token_type: tokens.token_type ?? existing?.tokens.token_type ?? null,
        expiry_date: tokens.expiry_date ?? existing?.tokens.expiry_date ?? null,
      },
      channelId,
      channelTitle,
      channelThumbnail,
      updatedAt: new Date().toISOString(),
    });

    return this.getStatus();
  }

  getStatus(): YouTubeAuthStatus {
    const configured = this.isConfigured();
    const stored = this.store.getYouTubeAuth();

    if (!configured) {
      return {
        configured: false,
        connected: false,
        expired: false,
        redirectUri: this.config.redirectUri,
        setupHint:
          'Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to apps/api/.env and register the redirect URI in Google Cloud Console.',
      };
    }

    if (!stored || (!stored.tokens.access_token && !stored.tokens.refresh_token)) {
      return {
        configured: true,
        connected: false,
        expired: false,
        redirectUri: this.config.redirectUri,
      };
    }

    const hasRefresh = Boolean(stored.tokens.refresh_token);
    const expiredWithoutRefresh =
      !hasRefresh &&
      typeof stored.tokens.expiry_date === 'number' &&
      stored.tokens.expiry_date <= Date.now();

    return {
      configured: true,
      connected: !expiredWithoutRefresh,
      expired: expiredWithoutRefresh,
      channelId: stored.channelId,
      channelTitle: stored.channelTitle,
      channelThumbnail: stored.channelThumbnail,
      redirectUri: this.config.redirectUri,
    };
  }

  /**
   * Returns an authenticated official `OAuth2Client` wired to persist refreshed tokens.
   */
  async getAuthorizedClient(): Promise<OAuth2Client> {
    const client = this.createBaseOAuthClient();
    const stored = this.store.getYouTubeAuth();
    if (!stored || (!stored.tokens.access_token && !stored.tokens.refresh_token)) {
      throw new YouTubeAuthError(
        'NOT_CONNECTED',
        'Connect your YouTube account before syncing.',
      );
    }

    client.setCredentials(stored.tokens as Credentials);
    client.on('tokens', (newTokens) => {
      const latest = this.store.getYouTubeAuth();
      this.store.saveYouTubeAuth({
        tokens: {
          access_token:
            newTokens.access_token ?? latest?.tokens.access_token ?? null,
          refresh_token:
            newTokens.refresh_token ?? latest?.tokens.refresh_token ?? null,
          scope: newTokens.scope ?? latest?.tokens.scope,
          token_type: newTokens.token_type ?? latest?.tokens.token_type ?? null,
          expiry_date:
            newTokens.expiry_date ?? latest?.tokens.expiry_date ?? null,
        },
        channelId: latest?.channelId,
        channelTitle: latest?.channelTitle,
        channelThumbnail: latest?.channelThumbnail,
        updatedAt: new Date().toISOString(),
      });
    });

    // Proactively verify/refresh token if close to expiry
    const expiry = stored.tokens.expiry_date ?? 0;
    if (!stored.tokens.access_token || expiry <= Date.now() + 60_000) {
      try {
        await client.getAccessToken();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/invalid_grant/i.test(msg)) {
          this.store.clearYouTubeAuth();
          throw new YouTubeAuthError(
            'TOKEN_EXPIRED',
            'Your Google OAuth refresh token expired (Testing mode tokens expire every 7 days). Please reconnect YouTube.',
          );
        }
        throw err;
      }
    }

    return client;
  }

  disconnect(): void {
    this.store.clearYouTubeAuth();
  }
}
