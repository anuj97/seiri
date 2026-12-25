import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import type {
  CanonicalTrackInput,
  CreateLocalPlaylistInput,
  HealthResponse,
  PublicPlaylistView,
  RemoteAppleMusicTrackSnapshot,
  RemoteSpotifyTrackSnapshot,
  RemoteTidalTrackSnapshot,
  SyncProvider,
  TidalAccessType,
  TrackBindingSource,
  UpdateLocalPlaylistInput,
  YouTubePrivacyStatus,
} from '@seiri/shared';
import {
  HttpError,
  readJsonBody,
  sendError,
  sendJson,
  sendRedirect,
} from './httpUtils.ts';
import { LocalLibraryStore } from './store/localStore.ts';
import { QuotaLedger } from './store/quotaLedger.ts';
import {
  FirestoreBackend,
  loadFirebaseRuntimeConfig,
  type AuthenticatedUser,
  type UserStorePersistence,
} from './store/firestoreRuntime.ts';
import {
  escapeHtmlAttr,
  injectHtmlHeadTags,
  resolveStaticDir,
  tryServeStatic,
} from './staticFiles.ts';
import { AppleMusicTokenManager } from './appleMusic/developerToken.ts';
import {
  loadYouTubeAuthConfig,
  YouTubeAuthError,
  YouTubeAuthManager,
} from './youtube/youtubeAuth.ts';
import {
  OfficialYouTubeClient,
  YouTubeQuotaExceededError,
  type YouTubeApiGateway,
} from './youtube/youtubeClient.ts';
import { OfficialYouTubeMatcher } from './sync/officialYouTubeMatcher.ts';
import { SyncCoordinator } from './sync/syncCoordinator.ts';

export interface ApiServerOptions {
  webOrigin?: string;
  dataDir?: string;
  staticDir?: string | null;
  persistence?: UserStorePersistence | null;
  youtubeAuth?: YouTubeAuthManager;
  youtubeClient?: YouTubeApiGateway;
  quotaLedger?: QuotaLedger;
  youtubeRetryDelaysMs?: number[];
  appleMusicTokens?: AppleMusicTokenManager;
}

interface UserRuntimeContext {
  uid: string | null;
  store: LocalLibraryStore;
  quota: QuotaLedger;
  youtubeAuth: YouTubeAuthManager;
  youtubeClient: YouTubeApiGateway;
  matcher: OfficialYouTubeMatcher;
  syncCoordinator: SyncCoordinator;
  loadedAt: number;
}

function matchPath(
  pathname: string,
  pattern: RegExp,
): RegExpMatchArray | null {
  return pathname.match(pattern);
}

function extractRequestOrigin(
  req: IncomingMessage,
  fallbackOrigin: string,
): string {
  const host = req.headers['x-forwarded-host'] ?? req.headers.host;
  if (typeof host === 'string' && host.trim()) {
    const rawProto = req.headers['x-forwarded-proto'];
    const proto =
      typeof rawProto === 'string' && rawProto.trim()
        ? rawProto.split(',')[0].trim()
        : host.includes('127.0.0.1') || host.includes('localhost')
          ? 'http'
          : 'https';
    return `${proto}://${host.split(',')[0].trim()}`;
  }
  return fallbackOrigin;
}

function extractBearerToken(
  req: IncomingMessage,
  requestUrl: URL,
  allowQueryToken: boolean,
): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return token;
  }
  if (allowQueryToken) {
    const qToken = requestUrl.searchParams.get('token')?.trim();
    if (qToken) return qToken;
  }
  return null;
}

export function createApiServer(options: ApiServerOptions = {}): http.Server {
  const configuredWebOrigin =
    options.webOrigin ?? process.env.WEB_ORIGIN?.trim() ?? '';
  const defaultWebOrigin = configuredWebOrigin || 'https://127.0.0.1:5173';
  const envDataDir = process.env.SEIRI_DATA_DIR?.trim();
  const staticDir = resolveStaticDir(options.staticDir);
  const appleMusicTokens =
    options.appleMusicTokens ?? new AppleMusicTokenManager();

  let persistence: UserStorePersistence | null = null;
  if (options.persistence !== undefined) {
    persistence = options.persistence;
  } else if (
    !options.dataDir &&
    !options.youtubeAuth &&
    !options.youtubeClient &&
    (process.env.SEIRI_STORAGE_MODE === 'firestore' ||
      Boolean(process.env.K_SERVICE))
  ) {
    const firebaseConfig = loadFirebaseRuntimeConfig();
    if (firebaseConfig) {
      persistence = new FirestoreBackend(firebaseConfig);
    }
  }

  let localContext: UserRuntimeContext | null = null;
  if (!persistence) {
    const dataDir =
      options.dataDir ||
      envDataDir ||
      path.resolve(import.meta.dirname, '..', '.data');
    const store = new LocalLibraryStore(dataDir);
    const quota = options.quotaLedger ?? new QuotaLedger(dataDir);
    const youtubeAuth =
      options.youtubeAuth ??
      new YouTubeAuthManager(
        loadYouTubeAuthConfig(defaultWebOrigin),
        store,
        quota,
      );
    const youtubeClient =
      options.youtubeClient ?? new OfficialYouTubeClient(youtubeAuth, quota);
    const matcher = new OfficialYouTubeMatcher(store, youtubeClient, quota);
    const syncCoordinator = new SyncCoordinator(
      store,
      youtubeClient,
      matcher,
      quota,
      options.youtubeRetryDelaysMs,
    );
    localContext = {
      uid: null,
      store,
      quota,
      youtubeAuth,
      youtubeClient,
      matcher,
      syncCoordinator,
      loadedAt: Date.now(),
    };
  }

  const userContexts = new Map<string, UserRuntimeContext>();
  let sharedQuotaPromise: Promise<QuotaLedger> | null = null;

  async function getSharedQuota(): Promise<QuotaLedger> {
    if (!persistence) {
      return localContext!.quota;
    }
    if (!sharedQuotaPromise) {
      sharedQuotaPromise = persistence.loadQuotaLedger();
    }
    return sharedQuotaPromise;
  }

  async function getUserContext(
    uid: string,
    effectiveOrigin: string,
  ): Promise<UserRuntimeContext> {
    const existing = userContexts.get(uid);
    if (existing) {
      return existing;
    }
    const [store, quota] = await Promise.all([
      persistence!.loadUserStore(uid),
      getSharedQuota(),
    ]);
    const youtubeAuth = new YouTubeAuthManager(
      loadYouTubeAuthConfig(configuredWebOrigin || effectiveOrigin),
      store,
      quota,
    );
    const youtubeClient = new OfficialYouTubeClient(youtubeAuth, quota);
    const matcher = new OfficialYouTubeMatcher(store, youtubeClient, quota);
    const syncCoordinator = new SyncCoordinator(
      store,
      youtubeClient,
      matcher,
      quota,
      options.youtubeRetryDelaysMs,
    );
    const ctx: UserRuntimeContext = {
      uid,
      store,
      quota,
      youtubeAuth,
      youtubeClient,
      matcher,
      syncCoordinator,
      loadedAt: Date.now(),
    };
    if (userContexts.size >= 100) {
      const oldestKey = userContexts.keys().next().value;
      if (oldestKey) userContexts.delete(oldestKey);
    }
    userContexts.set(uid, ctx);
    return ctx;
  }

  async function flushContext(
    ctx: UserRuntimeContext,
    ownerDisplayName?: string,
  ): Promise<void> {
    if (!persistence || !ctx.uid) return;
    await Promise.all([
      persistence.flushUserStore(ctx.uid, ctx.store, ownerDisplayName),
      persistence.flushQuotaLedger(ctx.quota),
    ]);
  }

  async function resolvePublicPlaylist(
    shareId: string,
  ): Promise<PublicPlaylistView | null> {
    const trimmed = shareId.trim();
    if (!trimmed || trimmed.length > 64 || !/^[A-Za-z0-9_-]+$/.test(trimmed)) {
      return null;
    }
    if (persistence) {
      return persistence.getPublicPlaylist(trimmed);
    }
    const found = localContext!.store.findPlaylistByShareId(trimmed);
    if (!found) return null;
    return localContext!.store.buildPublicPlaylistView(
      found.id,
      'Seiri Curator',
    );
  }

  function buildPublicOgTransform(
    playlist: PublicPlaylistView,
    pageUrl: string,
  ): (html: string) => string {
    const safeTitle = escapeHtmlAttr(`${playlist.name} — Seiri`);
    const trackWord = playlist.trackCount === 1 ? 'track' : 'tracks';
    const rawDescription = playlist.description.trim()
      ? `${playlist.description.trim()} (${playlist.trackCount} ${trackWord} · curated by ${playlist.ownerDisplayName})`
      : `${playlist.trackCount} ${trackWord} curated by ${playlist.ownerDisplayName} on Seiri.`;
    const safeDesc = escapeHtmlAttr(rawDescription.slice(0, 280));
    const safeUrl = escapeHtmlAttr(pageUrl);
    const imageTag =
      playlist.coverImageUrl && /^https?:\/\//i.test(playlist.coverImageUrl)
        ? `\n    <meta property="og:image" content="${escapeHtmlAttr(playlist.coverImageUrl)}" />`
        : '';
    const extraHead = [
      `    <meta name="description" content="${safeDesc}" />`,
      `    <meta property="og:type" content="music.playlist" />`,
      `    <meta property="og:site_name" content="Seiri" />`,
      `    <meta property="og:title" content="${safeTitle}" />`,
      `    <meta property="og:description" content="${safeDesc}" />`,
      `    <meta property="og:url" content="${safeUrl}" />${imageTag}`,
      `    <meta name="twitter:card" content="${imageTag ? 'summary_large_image' : 'summary'}" />`,
      `    <meta name="twitter:title" content="${safeTitle}" />`,
      `    <meta name="twitter:description" content="${safeDesc}" />`,
    ].join('\n');

    return (html: string) => {
      const withTitle = html.replace(
        /<title>[^<]*<\/title>/i,
        `<title>${safeTitle}</title>`,
      );
      return injectHtmlHeadTags(withTitle, extraHead);
    };
  }

  async function handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const effectiveOrigin = extractRequestOrigin(req, defaultWebOrigin);
    const corsOrigin = configuredWebOrigin || effectiveOrigin;

    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization',
    );

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = requestUrl.pathname;

    // ---- Serve static frontend bundle for non-API routes (Cloud Run single-service mode) ----
    if (!pathname.startsWith('/api/')) {
      if (staticDir) {
        let htmlTransform: ((html: string) => string) | undefined;
        const publicPageMatch = matchPath(pathname, /^\/p\/([^/]+)$/);
        if (publicPageMatch && (method === 'GET' || method === 'HEAD')) {
          try {
            const shareId = decodeURIComponent(publicPageMatch[1]);
            const publicPlaylist = await resolvePublicPlaylist(shareId);
            if (publicPlaylist) {
              const pageUrl = `${effectiveOrigin.replace(/\/$/, '')}/p/${encodeURIComponent(shareId)}`;
              htmlTransform = buildPublicOgTransform(publicPlaylist, pageUrl);
            }
          } catch {
            // Never block SPA rendering if OG lookup fails
          }
        }
        if (
          tryServeStatic(staticDir, req, res, pathname, { htmlTransform })
        ) {
          return;
        }
      }
      sendError(res, 404, `Route not found: ${method} ${pathname}`);
      return;
    }

    // ---- Public Health & Auth Config ----
    if (method === 'GET' && pathname === '/api/health') {
      const health: HealthResponse & {
        storageMode?: 'firestore' | 'local';
        authRequired?: boolean;
      } = {
        status: 'ok',
        service: '@seiri/api',
        timestamp: new Date().toISOString(),
        storageMode: persistence ? 'firestore' : 'local',
        authRequired: Boolean(persistence),
      };
      sendJson(res, 200, health);
      return;
    }

    if (method === 'GET' && pathname === '/api/auth/config') {
      sendJson(res, 200, {
        authRequired: Boolean(persistence),
        storageMode: persistence ? 'firestore' : 'local',
      });
      return;
    }

    // ---- Public Shareable Playlist Read Route (no auth required) ----
    const publicPlaylistGetMatch = matchPath(
      pathname,
      /^\/api\/public\/playlists\/([^/]+)$/,
    );
    if (method === 'GET' && publicPlaylistGetMatch) {
      const shareId = decodeURIComponent(publicPlaylistGetMatch[1]);
      const playlist = await resolvePublicPlaylist(shareId);
      if (!playlist) {
        throw new HttpError(404, 'Shared playlist not found or is private.');
      }
      res.setHeader(
        'Cache-Control',
        'public, max-age=30, stale-while-revalidate=60',
      );
      sendJson(res, 200, { playlist });
      return;
    }

    // ---- Public YouTube OAuth Callback (resolves user via durable OAuth state) ----
    if (method === 'GET' && pathname === '/api/youtube/auth/callback') {
      const errorParam = requestUrl.searchParams.get('error');
      const baseRedirect = (configuredWebOrigin || effectiveOrigin).replace(
        /\/$/,
        '',
      );
      if (errorParam) {
        sendRedirect(
          res,
          `${baseRedirect}/?yt_error=${encodeURIComponent(errorParam)}`,
        );
        return;
      }

      const code = requestUrl.searchParams.get('code') ?? '';
      const state = requestUrl.searchParams.get('state') ?? '';
      try {
        if (persistence) {
          const uid = await persistence.consumeOAuthState(state);
          if (!uid) {
            throw new YouTubeAuthError(
              'INVALID_STATE',
              'OAuth state expired or invalid. Please retry connecting YouTube.',
            );
          }
          const ctx = await getUserContext(uid, effectiveOrigin);
          await ctx.youtubeAuth.handleCallback(code, state, {
            skipStateValidation: true,
          });
          await flushContext(ctx);
        } else {
          await localContext!.youtubeAuth.handleCallback(code, state);
        }
        sendRedirect(res, `${baseRedirect}/?yt_connected=1`);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'YouTube OAuth callback failed.';
        sendRedirect(
          res,
          `${baseRedirect}/?yt_error=${encodeURIComponent(message)}`,
        );
      }
      return;
    }

    // ---- Authenticate User & Resolve Context ----
    let authUser: AuthenticatedUser | null = null;
    let ctx: UserRuntimeContext;
    if (persistence) {
      const isSseRoute =
        method === 'GET' &&
        /^\/api\/sync\/jobs\/([^/]+)\/events$/.test(pathname);
      const token = extractBearerToken(req, requestUrl, isSseRoute);
      if (!token) {
        throw new HttpError(401, 'Authentication required. Please sign in.');
      }
      try {
        authUser = await persistence.verifyIdToken(token);
      } catch {
        throw new HttpError(
          401,
          'Invalid or expired sign-in session. Please sign in again.',
        );
      }
      await persistence.ensureUserProfile(authUser);
      ctx = await getUserContext(authUser.uid, effectiveOrigin);
    } else {
      ctx = localContext!;
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      sendJson(res, 200, {
        authenticated: Boolean(authUser),
        user: authUser,
        storageMode: persistence ? 'firestore' : 'local',
      });
      return;
    }

    const { store, quota, youtubeAuth, youtubeClient, matcher, syncCoordinator } =
      ctx;

    try {
      await handleAuthenticatedApiRoute({
        req,
        res,
        method,
        pathname,
        store,
        quota,
        youtubeAuth,
        youtubeClient,
        matcher,
        syncCoordinator,
        resolvePublicPlaylist,
        onOAuthStateCreated:
          persistence && ctx.uid
            ? async (state: string) => {
                await persistence!.saveOAuthState(
                  state,
                  ctx.uid!,
                  Date.now() + 10 * 60 * 1000,
                );
              }
            : undefined,
        onBackgroundJobStarted:
          persistence && ctx.uid
            ? (jobId: string) => {
                const { unsubscribe } = syncCoordinator.subscribeJob(
                  jobId,
                  (event) => {
                    if (event.status !== 'running') {
                      unsubscribe();
                      void flushContext(ctx, authUser?.displayName).catch(
                        (err) => {
                          console.error(
                            'Failed to flush background job state:',
                            err,
                          );
                        },
                      );
                    }
                  },
                );
              }
            : undefined,
      });
    } finally {
      await flushContext(ctx, authUser?.displayName);
    }
  }

  async function handleAuthenticatedApiRoute(params: {
    req: IncomingMessage;
    res: ServerResponse;
    method: string;
    pathname: string;
    store: LocalLibraryStore;
    quota: QuotaLedger;
    youtubeAuth: YouTubeAuthManager;
    youtubeClient: YouTubeApiGateway;
    matcher: OfficialYouTubeMatcher;
    syncCoordinator: SyncCoordinator;
    resolvePublicPlaylist: (
      shareId: string,
    ) => Promise<PublicPlaylistView | null>;
    onOAuthStateCreated?: (state: string) => Promise<void>;
    onBackgroundJobStarted?: (jobId: string) => void;
  }): Promise<void> {
    const {
      req,
      res,
      method,
      pathname,
      store,
      quota,
      youtubeAuth,
      youtubeClient,
      matcher,
      syncCoordinator,
      resolvePublicPlaylist: lookupPublicPlaylist,
      onOAuthStateCreated,
      onBackgroundJobStarted,
    } = params;

    // ---- Local Canonical Library Routes ----
    if (method === 'GET' && pathname === '/api/library/playlists') {
      sendJson(res, 200, { playlists: store.listPlaylists() });
      return;
    }

    if (method === 'POST' && pathname === '/api/library/playlists') {
      const body = await readJsonBody<CreateLocalPlaylistInput>(req);
      if (!body.name || !body.name.trim()) {
        throw new HttpError(400, 'Playlist name is required.');
      }
      const created = store.createPlaylist(body);
      sendJson(res, 201, {
        playlist: store.hydratePlaylist(created.id),
        summary: store.toSummary(created),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/library/import/spotify') {
      const body = await readJsonBody<{
        spotifyPlaylistId: string;
        uri: string;
        name: string;
        description: string;
        isPublic: boolean;
        canEdit: boolean;
        snapshotId: string;
        coverImageUrl: string | null;
        externalUrl: string;
        tracks: RemoteSpotifyTrackSnapshot[];
        linkToLocalPlaylistId?: string;
      }>(req);
      if (!body.spotifyPlaylistId || !body.name) {
        throw new HttpError(400, 'spotifyPlaylistId and name are required.');
      }
      const playlist = syncCoordinator.importSpotifyPlaylist(body);
      sendJson(res, 201, {
        playlist,
        summary: store.toSummary(store.getPlaylist(playlist.id)!),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/library/import/youtube') {
      const body = await readJsonBody<{
        youtubePlaylistId: string;
        linkToLocalPlaylistId?: string;
      }>(req);
      if (!body.youtubePlaylistId) {
        throw new HttpError(400, 'youtubePlaylistId is required.');
      }
      const result = await syncCoordinator.importYouTubePlaylist(body);
      sendJson(res, 201, {
        playlist: result.playlist,
        summary: store.toSummary(store.getPlaylist(result.playlist.id)!),
        crossLinkedCount: result.crossLinkedCount,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/library/import/tidal') {
      const body = await readJsonBody<{
        tidalPlaylistId: string;
        name: string;
        description: string;
        accessType: TidalAccessType;
        lastModifiedAt: string;
        coverImageUrl: string | null;
        externalUrl: string;
        tracks: RemoteTidalTrackSnapshot[];
        linkToLocalPlaylistId?: string;
      }>(req);
      if (!body.tidalPlaylistId || !body.name) {
        throw new HttpError(400, 'tidalPlaylistId and name are required.');
      }
      const result = syncCoordinator.importTidalPlaylist({
        ...body,
        tracks: body.tracks ?? [],
      });
      sendJson(res, 201, {
        playlist: result.playlist,
        summary: store.toSummary(store.getPlaylist(result.playlist.id)!),
        crossLinkedCount: result.crossLinkedCount,
      });
      return;
    }

    // Pin manual YouTube URL/ID or Spotify binding on a canonical track
    if (method === 'POST' && pathname === '/api/library/tracks/pin-youtube') {
      const body = await readJsonBody<{
        trackId: string;
        urlOrVideoId: string;
      }>(req);
      if (!body.trackId || !body.urlOrVideoId) {
        throw new HttpError(400, 'trackId and urlOrVideoId are required.');
      }
      const track = await matcher.pinManualYouTubeVideo(
        body.trackId,
        body.urlOrVideoId,
      );
      sendJson(res, 200, { track });
      return;
    }

    if (method === 'POST' && pathname === '/api/library/tracks/pin-spotify') {
      const body = await readJsonBody<{
        trackId: string;
        uri: string;
        id: string;
        externalUrl?: string | null;
        isrc?: string | null;
        album?: string;
        artworkUrl?: string | null;
        durationMs?: number;
        artists?: string[];
        title?: string;
      }>(req);
      if (!body.trackId || !body.uri) {
        throw new HttpError(400, 'trackId and uri are required.');
      }
      const track = store.bindSpotifyToTrack(
        body.trackId,
        {
          uri: body.uri,
          id: body.id || body.uri.split(':')[2] || body.uri,
          externalUrl: body.externalUrl ?? null,
          matchedBy: 'manual',
          confidence: 1,
        },
        {
          isrc: body.isrc,
          album: body.album,
          artworkUrl: body.artworkUrl,
          durationMs: body.durationMs,
          artists: body.artists,
          title: body.title,
        },
      );
      if (!track) throw new HttpError(404, 'Track not found.');
      sendJson(res, 200, { track });
      return;
    }

    if (method === 'POST' && pathname === '/api/library/tracks/pin-tidal') {
      const body = await readJsonBody<{
        trackId: string;
        id: string;
        title?: string;
        artists?: string[];
        album?: string;
        durationMs?: number;
        isrc?: string | null;
        artworkUrl?: string | null;
        externalUrl?: string;
        matchedBy?: TrackBindingSource;
        confidence?: number;
      }>(req);
      if (!body.trackId || !body.id) {
        throw new HttpError(400, 'trackId and id are required.');
      }
      const existingTrack = store.getTrack(body.trackId);
      if (!existingTrack) throw new HttpError(404, 'Track not found.');
      const track = store.bindTidalToTrack(
        body.trackId,
        {
          id: body.id,
          title: body.title || existingTrack.title,
          artists:
            body.artists && body.artists.length > 0
              ? body.artists
              : existingTrack.artists,
          album: body.album ?? existingTrack.album,
          durationMs: body.durationMs ?? existingTrack.durationMs,
          isrc: body.isrc ?? existingTrack.isrc,
          artworkUrl: body.artworkUrl ?? existingTrack.artworkUrl,
          externalUrl:
            body.externalUrl || `https://listen.tidal.com/track/${body.id}`,
          matchedBy: body.matchedBy ?? 'manual',
          confidence: body.confidence ?? 1,
        },
        {
          isrc: body.isrc,
          album: body.album,
          artworkUrl: body.artworkUrl,
          durationMs: body.durationMs,
          artists: body.artists,
          title: body.title,
        },
      );
      if (!track) throw new HttpError(404, 'Track not found.');
      sendJson(res, 200, { track });
      return;
    }

    if (method === 'POST' && pathname === '/api/library/import/apple-music') {
      const body = await readJsonBody<{
        appleMusicPlaylistId: string;
        globalId?: string | null;
        name: string;
        description: string;
        canEdit: boolean;
        createdBySeiri?: boolean;
        isPublic?: boolean;
        storefront: string;
        lastModifiedAt: string;
        coverImageUrl: string | null;
        externalUrl: string;
        tracks: RemoteAppleMusicTrackSnapshot[];
        linkToLocalPlaylistId?: string;
      }>(req);
      if (!body.appleMusicPlaylistId || !body.name) {
        throw new HttpError(
          400,
          'appleMusicPlaylistId and name are required.',
        );
      }
      const result = syncCoordinator.importAppleMusicPlaylist({
        ...body,
        storefront: body.storefront || 'us',
        tracks: body.tracks ?? [],
      });
      sendJson(res, 201, {
        playlist: result.playlist,
        summary: store.toSummary(store.getPlaylist(result.playlist.id)!),
        crossLinkedCount: result.crossLinkedCount,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/library/tracks/pin-apple-music') {
      const body = await readJsonBody<{
        trackId: string;
        catalogId: string;
        libraryId?: string | null;
        storefront?: string;
        title?: string;
        artists?: string[];
        album?: string;
        durationMs?: number;
        isrc?: string | null;
        artworkUrl?: string | null;
        externalUrl?: string;
        matchedBy?: TrackBindingSource;
        confidence?: number;
      }>(req);
      if (!body.trackId || !body.catalogId) {
        throw new HttpError(400, 'trackId and catalogId are required.');
      }
      const existingTrack = store.getTrack(body.trackId);
      if (!existingTrack) throw new HttpError(404, 'Track not found.');
      const storefront = (body.storefront ?? 'us').trim().toLowerCase() || 'us';
      const track = store.bindAppleMusicToTrack(
        body.trackId,
        {
          catalogId: body.catalogId,
          libraryId: body.libraryId ?? null,
          storefront,
          title: body.title || existingTrack.title,
          artists:
            body.artists && body.artists.length > 0
              ? body.artists
              : existingTrack.artists,
          album: body.album ?? existingTrack.album,
          durationMs: body.durationMs ?? existingTrack.durationMs,
          isrc: body.isrc ?? existingTrack.isrc,
          artworkUrl: body.artworkUrl ?? existingTrack.artworkUrl,
          externalUrl:
            body.externalUrl ||
            `https://music.apple.com/${storefront}/song/${body.catalogId}`,
          matchedBy: body.matchedBy ?? 'manual',
          confidence: body.confidence ?? 1,
        },
        {
          isrc: body.isrc,
          album: body.album,
          artworkUrl: body.artworkUrl,
          durationMs: body.durationMs,
          artists: body.artists,
          title: body.title,
        },
      );
      if (!track) throw new HttpError(404, 'Track not found.');
      sendJson(res, 200, { track });
      return;
    }

    // Single Local Playlist CRUD
    const singlePlaylistMatch = matchPath(
      pathname,
      /^\/api\/library\/playlists\/([^/]+)$/,
    );
    if (singlePlaylistMatch) {
      const playlistId = decodeURIComponent(singlePlaylistMatch[1]);

      if (method === 'GET') {
        const hydrated = store.hydratePlaylist(playlistId);
        if (!hydrated) throw new HttpError(404, 'Local playlist not found.');
        sendJson(res, 200, {
          playlist: hydrated,
          summary: store.toSummary(store.getPlaylist(playlistId)!),
        });
        return;
      }

      if (method === 'PATCH') {
        const body = await readJsonBody<UpdateLocalPlaylistInput>(req);
        const updated = store.updatePlaylist(playlistId, body);
        if (!updated) throw new HttpError(404, 'Local playlist not found.');
        sendJson(res, 200, {
          playlist: store.hydratePlaylist(playlistId),
          summary: store.toSummary(updated),
        });
        return;
      }

      if (method === 'DELETE') {
        const deleted = store.deletePlaylist(playlistId);
        if (!deleted) throw new HttpError(404, 'Local playlist not found.');
        sendJson(res, 200, { deleted: true });
        return;
      }
    }

    // Rotate shareable link for a playlist (invalidates old shareId, issues new one)
    const rotateShareMatch = matchPath(
      pathname,
      /^\/api\/library\/playlists\/([^/]+)\/share\/rotate$/,
    );
    if (method === 'POST' && rotateShareMatch) {
      const playlistId = decodeURIComponent(rotateShareMatch[1]);
      const updated = store.rotatePlaylistShareId(playlistId);
      if (!updated) throw new HttpError(404, 'Local playlist not found.');
      sendJson(res, 200, {
        playlist: store.hydratePlaylist(playlistId),
        summary: store.toSummary(updated),
      });
      return;
    }

    // Clone a public shared playlist into the signed-in user's own private library
    const publicCloneMatch = matchPath(
      pathname,
      /^\/api\/public\/playlists\/([^/]+)\/clone$/,
    );
    if (method === 'POST' && publicCloneMatch) {
      const shareId = decodeURIComponent(publicCloneMatch[1]);
      const publicView = await lookupPublicPlaylist(shareId);
      if (!publicView) {
        throw new HttpError(404, 'Shared playlist not found or is private.');
      }
      const body = await readJsonBody<{ name?: string }>(req).catch(
        () => ({}) as { name?: string },
      );
      const cloned = store.cloneFromPublicView(publicView, body.name);
      sendJson(res, 201, {
        playlist: cloned,
        summary: store.toSummary(store.getPlaylist(cloned.id)!),
      });
      return;
    }

    // Local Playlist Items
    const playlistItemsMatch = matchPath(
      pathname,
      /^\/api\/library\/playlists\/([^/]+)\/items$/,
    );
    if (playlistItemsMatch) {
      const playlistId = decodeURIComponent(playlistItemsMatch[1]);

      if (method === 'POST') {
        const body = await readJsonBody<{
          tracks?: CanonicalTrackInput[];
          trackIds?: string[];
          position?: number;
        }>(req);

        const hydrated =
          body.trackIds && body.trackIds.length > 0
            ? store.addTrackIdsToPlaylist(
                playlistId,
                body.trackIds,
                body.position,
              )
            : store.addTracksToPlaylist(
                playlistId,
                body.tracks ?? [],
                body.position,
              );

        if (!hydrated) throw new HttpError(404, 'Local playlist not found.');
        sendJson(res, 200, {
          playlist: hydrated,
          summary: store.toSummary(store.getPlaylist(playlistId)!),
        });
        return;
      }

      if (method === 'DELETE') {
        const body = await readJsonBody<{ entryIds: string[] }>(req);
        const hydrated = store.removeEntriesFromPlaylist(
          playlistId,
          body.entryIds ?? [],
        );
        if (!hydrated) throw new HttpError(404, 'Local playlist not found.');
        sendJson(res, 200, {
          playlist: hydrated,
          summary: store.toSummary(store.getPlaylist(playlistId)!),
        });
        return;
      }
    }

    const playlistReorderMatch = matchPath(
      pathname,
      /^\/api\/library\/playlists\/([^/]+)\/reorder$/,
    );
    if (playlistReorderMatch && method === 'POST') {
      const playlistId = decodeURIComponent(playlistReorderMatch[1]);
      const body = await readJsonBody<{ fromIndex: number; toIndex: number }>(
        req,
      );
      const hydrated = store.reorderPlaylistItem(
        playlistId,
        body.fromIndex,
        body.toIndex,
      );
      if (!hydrated) throw new HttpError(404, 'Local playlist not found.');
      sendJson(res, 200, {
        playlist: hydrated,
        summary: store.toSummary(store.getPlaylist(playlistId)!),
      });
      return;
    }

    const playlistOrderMatch = matchPath(
      pathname,
      /^\/api\/library\/playlists\/([^/]+)\/order$/,
    );
    if (playlistOrderMatch && method === 'PUT') {
      const playlistId = decodeURIComponent(playlistOrderMatch[1]);
      const body = await readJsonBody<{ orderedEntryIds: string[] }>(req);
      const hydrated = store.replacePlaylistEntryOrder(
        playlistId,
        body.orderedEntryIds ?? [],
      );
      if (!hydrated) throw new HttpError(404, 'Local playlist not found.');
      sendJson(res, 200, {
        playlist: hydrated,
        summary: store.toSummary(store.getPlaylist(playlistId)!),
      });
      return;
    }

    const playlistCloneMatch = matchPath(
      pathname,
      /^\/api\/library\/playlists\/([^/]+)\/clone$/,
    );
    if (playlistCloneMatch && method === 'POST') {
      const playlistId = decodeURIComponent(playlistCloneMatch[1]);
      const body = await readJsonBody<{ name?: string }>(req);
      const hydrated = store.clonePlaylist(playlistId, body.name);
      if (!hydrated) throw new HttpError(404, 'Local playlist not found.');
      sendJson(res, 201, {
        playlist: hydrated,
        summary: store.toSummary(store.getPlaylist(hydrated.id)!),
      });
      return;
    }

    const unlinkMatch = matchPath(
      pathname,
      /^\/api\/library\/playlists\/([^/]+)\/links\/(spotify|youtube|tidal|apple-music)$/,
    );
    if (unlinkMatch && method === 'DELETE') {
      const playlistId = decodeURIComponent(unlinkMatch[1]);
      const provider = unlinkMatch[2] as SyncProvider;
      const updated =
        provider === 'spotify'
          ? store.setSpotifyLink(playlistId, undefined)
          : provider === 'youtube'
            ? store.setYouTubeLink(playlistId, undefined)
            : provider === 'tidal'
              ? store.setTidalLink(playlistId, undefined)
              : store.setAppleMusicLink(playlistId, undefined);
      if (!updated) throw new HttpError(404, 'Local playlist not found.');
      store.clearCheckpoint(playlistId, provider);
      sendJson(res, 200, {
        playlist: store.hydratePlaylist(playlistId),
        summary: store.toSummary(updated),
      });
      return;
    }

    // ---- Official Google OAuth & YouTube Data API v3 Routes ----
    if (method === 'GET' && pathname === '/api/youtube/auth/status') {
      sendJson(res, 200, youtubeAuth.getStatus());
      return;
    }

    if (method === 'GET' && pathname === '/api/youtube/auth/url') {
      const { url, state } = youtubeAuth.generateAuthUrl();
      if (onOAuthStateCreated) {
        await onOAuthStateCreated(state);
      }
      sendJson(res, 200, { url });
      return;
    }

    if (method === 'POST' && pathname === '/api/youtube/auth/disconnect') {
      youtubeAuth.disconnect();
      sendJson(res, 200, { disconnected: true });
      return;
    }

    if (method === 'GET' && pathname === '/api/youtube/playlists') {
      const playlists = await youtubeClient.listMyPlaylists();
      sendJson(res, 200, { playlists, quotaStatus: quota.getStatus() });
      return;
    }

    const ytItemsMatch = matchPath(
      pathname,
      /^\/api\/youtube\/playlists\/([^/]+)\/items$/,
    );
    if (ytItemsMatch && method === 'GET') {
      const ytPlaylistId = decodeURIComponent(ytItemsMatch[1]);
      const items = await youtubeClient.getPlaylistItemsWithMetadata(
        ytPlaylistId,
      );
      sendJson(res, 200, { items, quotaStatus: quota.getStatus() });
      return;
    }

    // ---- Sync & Quota Routes ----
    if (method === 'GET' && pathname === '/api/sync/quota') {
      sendJson(res, 200, quota.getStatus());
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/youtube/plan') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        direction: 'push' | 'pull';
        targetYouTubePlaylistId?: string;
        createNewPlaylist?: boolean;
        resolveMissingViaSearch?: boolean;
        rematchNonAudioTracks?: boolean;
        syncOrderOptIn?: boolean;
      }>(req);
      if (!body.localPlaylistId || !body.direction) {
        throw new HttpError(400, 'localPlaylistId and direction are required.');
      }
      const plan = await syncCoordinator.planYouTubeSync(body);
      sendJson(res, 200, plan);
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/youtube/pull') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        youtubePlaylistId: string;
        addVideoIds: string[];
        removeEntryIds: string[];
      }>(req);
      if (!body.localPlaylistId || !body.youtubePlaylistId) {
        throw new HttpError(
          400,
          'localPlaylistId and youtubePlaylistId are required.',
        );
      }
      const playlist = await syncCoordinator.applyYouTubePull({
        localPlaylistId: body.localPlaylistId,
        youtubePlaylistId: body.youtubePlaylistId,
        addVideoIds: body.addVideoIds ?? [],
        removeEntryIds: body.removeEntryIds ?? [],
      });
      sendJson(res, 200, {
        playlist,
        summary: store.toSummary(store.getPlaylist(playlist.id)!),
        quotaStatus: quota.getStatus(),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/youtube/push') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        targetYouTubePlaylistId?: string;
        createNewPlaylist?: boolean;
        privacyStatus?: YouTubePrivacyStatus;
        removeMissingRemote?: boolean;
        syncOrder?: boolean;
        approvedMatches?: Record<string, string>;
        resumeCheckpoint?: boolean;
      }>(req);
      if (!body.localPlaylistId) {
        throw new HttpError(400, 'localPlaylistId is required.');
      }
      const started = syncCoordinator.startYouTubePush(body);
      onBackgroundJobStarted?.(started.jobId);
      sendJson(res, 202, started);
      return;
    }

    const jobEventsMatch = matchPath(
      pathname,
      /^\/api\/sync\/jobs\/([^/]+)\/events$/,
    );
    if (jobEventsMatch && method === 'GET') {
      const jobId = decodeURIComponent(jobEventsMatch[1]);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });

      const writeEvent = (event: unknown) => {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      };

      const { history, unsubscribe } = syncCoordinator.subscribeJob(
        jobId,
        (event) => {
          writeEvent(event);
          if (event.status !== 'running') {
            res.end();
          }
        },
      );

      for (const pastEvent of history) {
        writeEvent(pastEvent);
      }
      const last = history[history.length - 1];
      if (last && last.status !== 'running') {
        res.end();
        return;
      }

      req.on('close', () => {
        unsubscribe();
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/spotify/plan') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        direction: 'push' | 'pull';
        spotifyPlaylistId: string | null;
        spotifyPlaylistName: string | null;
        remoteTracks: RemoteSpotifyTrackSnapshot[];
      }>(req);
      if (!body.localPlaylistId || !body.direction) {
        throw new HttpError(400, 'localPlaylistId and direction are required.');
      }
      const plan = syncCoordinator.planSpotifySync({
        ...body,
        remoteTracks: body.remoteTracks ?? [],
      });
      sendJson(res, 200, plan);
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/spotify/commit-pull') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        spotifyPlaylistId: string;
        spotifyUri: string;
        spotifyName: string;
        externalUrl: string;
        canEdit: boolean;
        snapshotId: string;
        addTracks: RemoteSpotifyTrackSnapshot[];
        removeEntryIds: string[];
        allRemoteTrackUris: string[];
      }>(req);
      const playlist = syncCoordinator.commitSpotifyPull(body);
      sendJson(res, 200, {
        playlist,
        summary: store.toSummary(store.getPlaylist(playlist.id)!),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/spotify/commit-push') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        spotifyPlaylistId: string;
        spotifyUri: string;
        spotifyName: string;
        externalUrl: string;
        canEdit: boolean;
        snapshotId: string;
        pushedTrackUris: string[];
      }>(req);
      const playlist = syncCoordinator.commitSpotifyPush(body);
      sendJson(res, 200, {
        playlist,
        summary: store.toSummary(store.getPlaylist(playlist.id)!),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/tidal/plan') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        direction: 'push' | 'pull';
        tidalPlaylistId: string | null;
        tidalPlaylistName: string | null;
        remoteTracks: RemoteTidalTrackSnapshot[];
      }>(req);
      if (!body.localPlaylistId || !body.direction) {
        throw new HttpError(400, 'localPlaylistId and direction are required.');
      }
      const plan = syncCoordinator.planTidalSync({
        ...body,
        remoteTracks: body.remoteTracks ?? [],
      });
      sendJson(res, 200, plan);
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/tidal/commit-pull') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        tidalPlaylistId: string;
        tidalName: string;
        externalUrl: string;
        accessType: TidalAccessType;
        lastModifiedAt: string;
        addTracks: RemoteTidalTrackSnapshot[];
        removeEntryIds: string[];
        allRemoteTrackIds: string[];
      }>(req);
      if (!body.localPlaylistId || !body.tidalPlaylistId) {
        throw new HttpError(
          400,
          'localPlaylistId and tidalPlaylistId are required.',
        );
      }
      const playlist = syncCoordinator.commitTidalPull({
        ...body,
        addTracks: body.addTracks ?? [],
        removeEntryIds: body.removeEntryIds ?? [],
        allRemoteTrackIds: body.allRemoteTrackIds ?? [],
      });
      sendJson(res, 200, {
        playlist,
        summary: store.toSummary(store.getPlaylist(playlist.id)!),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/tidal/commit-push') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        tidalPlaylistId: string;
        tidalName: string;
        externalUrl: string;
        accessType: TidalAccessType;
        lastModifiedAt: string;
        pushedTrackIds: string[];
      }>(req);
      if (!body.localPlaylistId || !body.tidalPlaylistId) {
        throw new HttpError(
          400,
          'localPlaylistId and tidalPlaylistId are required.',
        );
      }
      const playlist = syncCoordinator.commitTidalPush({
        ...body,
        pushedTrackIds: body.pushedTrackIds ?? [],
      });
      sendJson(res, 200, {
        playlist,
        summary: store.toSummary(store.getPlaylist(playlist.id)!),
      });
      return;
    }

    // ---- Apple Music Developer Token & Sync Routes ----
    if (method === 'GET' && pathname === '/api/apple-music/developer-token') {
      const token = appleMusicTokens.getDeveloperToken();
      if (!token) {
        sendJson(res, 200, {
          configured: false,
          developerToken: null,
          expiresAt: null,
        });
        return;
      }
      sendJson(res, 200, {
        configured: true,
        developerToken: token.developerToken,
        expiresAt: token.expiresAt,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/apple-music/plan') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        direction: 'push' | 'pull';
        appleMusicPlaylistId: string | null;
        appleMusicPlaylistName: string | null;
        canEditTarget?: boolean;
        createdBySeiri?: boolean;
        storefront?: string;
        remoteTracks: RemoteAppleMusicTrackSnapshot[];
      }>(req);
      if (!body.localPlaylistId || !body.direction) {
        throw new HttpError(400, 'localPlaylistId and direction are required.');
      }
      const plan = syncCoordinator.planAppleMusicSync({
        ...body,
        remoteTracks: body.remoteTracks ?? [],
      });
      sendJson(res, 200, plan);
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/apple-music/commit-pull') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        appleMusicPlaylistId: string;
        globalId?: string | null;
        appleMusicName: string;
        externalUrl: string;
        canEdit: boolean;
        createdBySeiri?: boolean;
        storefront: string;
        lastModifiedAt: string;
        addTracks: RemoteAppleMusicTrackSnapshot[];
        removeEntryIds: string[];
        allRemoteCatalogIds: string[];
      }>(req);
      if (!body.localPlaylistId || !body.appleMusicPlaylistId) {
        throw new HttpError(
          400,
          'localPlaylistId and appleMusicPlaylistId are required.',
        );
      }
      const playlist = syncCoordinator.commitAppleMusicPull({
        ...body,
        storefront: body.storefront || 'us',
        addTracks: body.addTracks ?? [],
        removeEntryIds: body.removeEntryIds ?? [],
        allRemoteCatalogIds: body.allRemoteCatalogIds ?? [],
      });
      sendJson(res, 200, {
        playlist,
        summary: store.toSummary(store.getPlaylist(playlist.id)!),
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/sync/apple-music/commit-push') {
      const body = await readJsonBody<{
        localPlaylistId: string;
        appleMusicPlaylistId: string;
        globalId?: string | null;
        appleMusicName: string;
        externalUrl: string;
        canEdit: boolean;
        createdBySeiri: boolean;
        storefront: string;
        lastModifiedAt: string;
        pushedCatalogIds: string[];
      }>(req);
      if (!body.localPlaylistId || !body.appleMusicPlaylistId) {
        throw new HttpError(
          400,
          'localPlaylistId and appleMusicPlaylistId are required.',
        );
      }
      const playlist = syncCoordinator.commitAppleMusicPush({
        ...body,
        storefront: body.storefront || 'us',
        pushedCatalogIds: body.pushedCatalogIds ?? [],
      });
      sendJson(res, 200, {
        playlist,
        summary: store.toSummary(store.getPlaylist(playlist.id)!),
      });
      return;
    }

    sendError(res, 404, `Route not found: ${method} ${pathname}`);
  }

  return http.createServer((req, res) => {
    void handleRequest(req, res).catch((err: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      if (err instanceof HttpError) {
        sendError(res, err.statusCode, err.message);
        return;
      }
      if (err instanceof YouTubeAuthError) {
        const status =
          err.code === 'NOT_CONFIGURED'
            ? 503
            : err.code === 'INVALID_STATE'
              ? 400
              : 401;
        sendError(res, status, err.message);
        return;
      }
      if (err instanceof YouTubeQuotaExceededError) {
        sendError(res, 429, err.message);
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Internal server error.';
      sendError(res, 500, message);
    });
  });
}
