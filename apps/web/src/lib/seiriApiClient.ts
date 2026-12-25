import type {
  AppleMusicSyncPlan,
  CanonicalTrack,
  CanonicalTrackInput,
  CreateLocalPlaylistInput,
  HydratedLocalPlaylist,
  HydratedTidalTrack,
  LocalPlaylistSummary,
  PlaylistSummary,
  PublicPlaylistView,
  QuotaStatus,
  RemoteAppleMusicTrackSnapshot,
  RemoteSpotifyTrackSnapshot,
  RemoteTidalTrackSnapshot,
  SearchTracksPage,
  SpotifyAuthStatus,
  SpotifySyncPlan,
  SyncJobEvent,
  SyncProvider,
  TidalAccessType,
  TidalAuthStatus,
  TidalPlaylistSummary,
  TidalResolveReviewItem,
  TidalSyncPlan,
  TidalWritableAccessType,
  TrackBindingSource,
  UpdateLocalPlaylistInput,
  YouTubeAuthStatus,
  YouTubePlaylistItem,
  YouTubePlaylistSummary,
  YouTubePrivacyStatus,
  YouTubeSyncPlan,
} from '../types/playlist';

export class SeiriApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'SeiriApiError';
    this.status = status;
  }
}

export interface ServerAuthConfig {
  authRequired: boolean;
  storageMode: 'firestore' | 'local';
}

type AuthTokenProvider = () => Promise<string | null>;

let authTokenProvider: AuthTokenProvider | null = null;
let lastKnownToken: string | null = null;

export function setAuthTokenProvider(provider: AuthTokenProvider | null): void {
  authTokenProvider = provider;
  if (!provider) {
    lastKnownToken = null;
  }
}

async function resolveAuthHeader(): Promise<Record<string, string>> {
  if (!authTokenProvider) return {};
  try {
    const token = await authTokenProvider();
    lastKnownToken = token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const authHeaders = await resolveAuthHeader();
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...(init.headers ?? {}),
    },
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }
  }

  if (!response.ok) {
    const errMsg =
      (parsed as { error?: string } | null)?.error ??
      `API request failed (${response.status})`;
    throw new SeiriApiError(response.status, errMsg);
  }

  return parsed as T;
}

export const seiriApi = {
  async getAuthConfig(): Promise<ServerAuthConfig> {
    try {
      const response = await fetch('/api/auth/config');
      if (!response.ok) {
        return { authRequired: false, storageMode: 'local' };
      }
      const data = (await response.json()) as Partial<ServerAuthConfig>;
      return {
        authRequired: Boolean(data.authRequired),
        storageMode: data.storageMode === 'firestore' ? 'firestore' : 'local',
      };
    } catch {
      return { authRequired: false, storageMode: 'local' };
    }
  },

  // ---- Local Canonical Library ----
  async listLocalPlaylists(): Promise<LocalPlaylistSummary[]> {
    const res = await apiRequest<{ playlists: LocalPlaylistSummary[] }>(
      '/api/library/playlists',
    );
    return res.playlists;
  },

  async getLocalPlaylist(
    playlistId: string,
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}`,
    );
  },

  async createLocalPlaylist(
    input: CreateLocalPlaylistInput,
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/library/playlists', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async updateLocalPlaylist(
    playlistId: string,
    input: UpdateLocalPlaylistInput,
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    );
  },

  async deleteLocalPlaylist(playlistId: string): Promise<void> {
    await apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}`,
      { method: 'DELETE' },
    );
  },

  async rotateShareLink(
    playlistId: string,
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}/share/rotate`,
      { method: 'POST' },
    );
  },

  async getPublicPlaylist(shareId: string): Promise<PublicPlaylistView> {
    const response = await fetch(
      `/api/public/playlists/${encodeURIComponent(shareId)}`,
    );
    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { error: text };
      }
    }
    if (!response.ok) {
      const errMsg =
        (parsed as { error?: string } | null)?.error ??
        `Shared playlist unavailable (${response.status})`;
      throw new SeiriApiError(response.status, errMsg);
    }
    return (parsed as { playlist: PublicPlaylistView }).playlist;
  },

  async clonePublicPlaylist(
    shareId: string,
    name?: string,
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/public/playlists/${encodeURIComponent(shareId)}/clone`,
      {
        method: 'POST',
        body: JSON.stringify(name ? { name } : {}),
      },
    );
  },

  async addTracksToLocalPlaylist(
    playlistId: string,
    params: {
      tracks?: CanonicalTrackInput[];
      trackIds?: string[];
      position?: number;
    },
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}/items`,
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
  },

  async removeEntriesFromLocalPlaylist(
    playlistId: string,
    entryIds: string[],
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}/items`,
      {
        method: 'DELETE',
        body: JSON.stringify({ entryIds }),
      },
    );
  },

  async reorderLocalPlaylistItem(
    playlistId: string,
    fromIndex: number,
    toIndex: number,
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}/reorder`,
      {
        method: 'POST',
        body: JSON.stringify({ fromIndex, toIndex }),
      },
    );
  },

  async replaceLocalPlaylistOrder(
    playlistId: string,
    orderedEntryIds: string[],
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}/order`,
      {
        method: 'PUT',
        body: JSON.stringify({ orderedEntryIds }),
      },
    );
  },

  async cloneLocalPlaylist(
    playlistId: string,
    name?: string,
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}/clone`,
      {
        method: 'POST',
        body: JSON.stringify({ name }),
      },
    );
  },

  async unlinkProvider(
    playlistId: string,
    provider: SyncProvider,
  ): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest(
      `/api/library/playlists/${encodeURIComponent(playlistId)}/links/${provider}`,
      { method: 'DELETE' },
    );
  },

  async pinYouTubeToTrack(
    trackId: string,
    urlOrVideoId: string,
  ): Promise<CanonicalTrack> {
    const res = await apiRequest<{ track: CanonicalTrack }>(
      '/api/library/tracks/pin-youtube',
      {
        method: 'POST',
        body: JSON.stringify({ trackId, urlOrVideoId }),
      },
    );
    return res.track;
  },

  async pinSpotifyToTrack(params: {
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
  }): Promise<CanonicalTrack> {
    const res = await apiRequest<{ track: CanonicalTrack }>(
      '/api/library/tracks/pin-spotify',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
    return res.track;
  },

  async pinTidalToTrack(params: {
    trackId: string;
    id?: string;
    urlOrId?: string;
    title?: string;
    artists?: string[];
    album?: string;
    durationMs?: number;
    isrc?: string | null;
    artworkUrl?: string | null;
    externalUrl?: string;
    matchedBy?: TrackBindingSource;
    confidence?: number;
  }): Promise<CanonicalTrack> {
    const res = await apiRequest<{ track: CanonicalTrack }>(
      '/api/library/tracks/pin-tidal',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
    return res.track;
  },

  // ---- Import ----
  async importSpotifyPlaylist(params: {
    spotifyPlaylistId: string;
    uri?: string;
    name?: string;
    description?: string;
    isPublic?: boolean;
    canEdit?: boolean;
    snapshotId?: string;
    coverImageUrl?: string | null;
    externalUrl?: string;
    tracks?: RemoteSpotifyTrackSnapshot[];
    linkToLocalPlaylistId?: string;
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/library/import/spotify', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async importYouTubePlaylist(params: {
    youtubePlaylistId: string;
    linkToLocalPlaylistId?: string;
  }): Promise<{
    playlist: HydratedLocalPlaylist;
    summary: LocalPlaylistSummary;
    crossLinkedCount: number;
  }> {
    return apiRequest('/api/library/import/youtube', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async importTidalPlaylist(params: {
    tidalPlaylistId: string;
    name?: string;
    description?: string;
    accessType?: TidalAccessType;
    lastModifiedAt?: string;
    coverImageUrl?: string | null;
    externalUrl?: string;
    tracks?: RemoteTidalTrackSnapshot[];
    linkToLocalPlaylistId?: string;
  }): Promise<{
    playlist: HydratedLocalPlaylist;
    summary: LocalPlaylistSummary;
    crossLinkedCount: number;
  }> {
    return apiRequest('/api/library/import/tidal', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  // ---- Spotify OAuth & Catalog (Backend Proxy) ----
  async getSpotifyAuthStatus(): Promise<SpotifyAuthStatus> {
    return apiRequest('/api/spotify/auth/status');
  },

  async getSpotifyAuthUrl(): Promise<{ url: string }> {
    return apiRequest('/api/spotify/auth/url');
  },

  async disconnectSpotify(): Promise<void> {
    await apiRequest('/api/spotify/auth/disconnect', { method: 'POST' });
  },

  async listSpotifyPlaylists(): Promise<{ playlists: PlaylistSummary[] }> {
    return apiRequest('/api/spotify/playlists');
  },

  async searchSpotifyTracks(
    query: string,
    offset = 0,
  ): Promise<SearchTracksPage> {
    const params = new URLSearchParams({
      q: query,
      offset: String(Math.max(0, offset)),
    });
    return apiRequest(`/api/spotify/search?${params.toString()}`);
  },

  // ---- TIDAL OAuth 2.1 & Catalog (Backend Proxy) ----
  async getTidalAuthStatus(): Promise<TidalAuthStatus> {
    return apiRequest('/api/tidal/auth/status');
  },

  async getTidalAuthUrl(): Promise<{ url: string }> {
    return apiRequest('/api/tidal/auth/url');
  },

  async disconnectTidal(): Promise<void> {
    await apiRequest('/api/tidal/auth/disconnect', { method: 'POST' });
  },

  async listTidalPlaylists(): Promise<{ playlists: TidalPlaylistSummary[] }> {
    return apiRequest('/api/tidal/playlists');
  },

  async searchTidalTracks(
    query: string,
    limit = 10,
  ): Promise<{ items: HydratedTidalTrack[] }> {
    const params = new URLSearchParams({
      q: query,
      limit: String(limit),
    });
    return apiRequest(`/api/tidal/search?${params.toString()}`);
  },

  // ---- YouTube OAuth & Playlists ----
  async getYouTubeAuthStatus(): Promise<YouTubeAuthStatus> {
    return apiRequest('/api/youtube/auth/status');
  },

  async getYouTubeAuthUrl(): Promise<{ url: string }> {
    return apiRequest('/api/youtube/auth/url');
  },

  async disconnectYouTube(): Promise<void> {
    await apiRequest('/api/youtube/auth/disconnect', { method: 'POST' });
  },

  async listYouTubePlaylists(): Promise<{
    playlists: YouTubePlaylistSummary[];
    quotaStatus: QuotaStatus;
  }> {
    return apiRequest('/api/youtube/playlists');
  },

  async getYouTubePlaylistItems(
    ytPlaylistId: string,
  ): Promise<{ items: YouTubePlaylistItem[]; quotaStatus: QuotaStatus }> {
    return apiRequest(
      `/api/youtube/playlists/${encodeURIComponent(ytPlaylistId)}/items`,
    );
  },

  // ---- Quota & Sync ----
  async getQuotaStatus(): Promise<QuotaStatus> {
    return apiRequest('/api/sync/quota');
  },

  async planYouTubeSync(params: {
    localPlaylistId: string;
    direction: 'push' | 'pull';
    targetYouTubePlaylistId?: string;
    createNewPlaylist?: boolean;
    resolveMissingViaSearch?: boolean;
    rematchNonAudioTracks?: boolean;
    syncOrderOptIn?: boolean;
  }): Promise<YouTubeSyncPlan> {
    return apiRequest('/api/sync/youtube/plan', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async applyYouTubePull(params: {
    localPlaylistId: string;
    youtubePlaylistId: string;
    addVideoIds: string[];
    removeEntryIds: string[];
  }): Promise<{
    playlist: HydratedLocalPlaylist;
    summary: LocalPlaylistSummary;
    quotaStatus: QuotaStatus;
  }> {
    return apiRequest('/api/sync/youtube/pull', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async startYouTubePush(params: {
    localPlaylistId: string;
    targetYouTubePlaylistId?: string;
    createNewPlaylist?: boolean;
    privacyStatus?: YouTubePrivacyStatus;
    removeMissingRemote?: boolean;
    syncOrder?: boolean;
    approvedMatches?: Record<string, string>;
    resumeCheckpoint?: boolean;
  }): Promise<{ jobId: string }> {
    return apiRequest('/api/sync/youtube/push', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  streamSyncJob(
    jobId: string,
    onEvent: (event: SyncJobEvent) => void,
    onError?: () => void,
  ): () => void {
    const query = lastKnownToken
      ? `?token=${encodeURIComponent(lastKnownToken)}`
      : '';
    const source = new EventSource(
      `/api/sync/jobs/${encodeURIComponent(jobId)}/events${query}`,
    );
    source.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as SyncJobEvent;
        onEvent(parsed);
        if (parsed.status !== 'running') {
          source.close();
        }
      } catch {
        // Ignore malformed frame
      }
    };
    source.onerror = () => {
      source.close();
      onError?.();
    };
    return () => source.close();
  },

  async planSpotifySync(params: {
    localPlaylistId: string;
    direction: 'push' | 'pull';
    spotifyPlaylistId: string | null;
    spotifyPlaylistName: string | null;
    remoteTracks?: RemoteSpotifyTrackSnapshot[];
  }): Promise<SpotifySyncPlan> {
    return apiRequest('/api/sync/spotify/plan', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async resolveUnmappedSpotifyTracks(localPlaylistId: string): Promise<{
    matchedCount: number;
    unresolvedCount: number;
  }> {
    return apiRequest('/api/sync/spotify/resolve-unmapped', {
      method: 'POST',
      body: JSON.stringify({ localPlaylistId }),
    });
  },

  async pushSpotifySync(params: {
    localPlaylistId: string;
    targetSpotifyPlaylistId?: string | null;
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/spotify/push', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async pullSpotifySync(params: {
    localPlaylistId: string;
    spotifyPlaylistId: string;
    addTrackUris: string[];
    removeEntryIds: string[];
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/spotify/pull', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async commitSpotifyPull(params: {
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
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/spotify/commit-pull', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async commitSpotifyPush(params: {
    localPlaylistId: string;
    spotifyPlaylistId: string;
    spotifyUri: string;
    spotifyName: string;
    externalUrl: string;
    canEdit: boolean;
    snapshotId: string;
    pushedTrackUris: string[];
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/spotify/commit-push', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async planTidalSync(params: {
    localPlaylistId: string;
    direction: 'push' | 'pull';
    tidalPlaylistId: string | null;
    tidalPlaylistName: string | null;
    remoteTracks?: RemoteTidalTrackSnapshot[];
  }): Promise<TidalSyncPlan> {
    return apiRequest('/api/sync/tidal/plan', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async resolveUnmappedTidalTracks(localPlaylistId: string): Promise<{
    isrcMatchedCount: number;
    searchMatchedCount: number;
    reviewItems: TidalResolveReviewItem[];
  }> {
    return apiRequest('/api/sync/tidal/resolve-unmapped', {
      method: 'POST',
      body: JSON.stringify({ localPlaylistId }),
    });
  },

  async pushTidalSync(params: {
    localPlaylistId: string;
    targetTidalPlaylistId?: string | null;
    accessType?: TidalWritableAccessType;
    removeMissingRemote?: boolean;
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/tidal/push', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async pullTidalSync(params: {
    localPlaylistId: string;
    tidalPlaylistId: string;
    addTrackIds: string[];
    removeEntryIds: string[];
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/tidal/pull', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async commitTidalPull(params: {
    localPlaylistId: string;
    tidalPlaylistId: string;
    tidalName: string;
    externalUrl: string;
    accessType: TidalAccessType;
    lastModifiedAt: string;
    addTracks: RemoteTidalTrackSnapshot[];
    removeEntryIds: string[];
    allRemoteTrackIds: string[];
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/tidal/commit-pull', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async commitTidalPush(params: {
    localPlaylistId: string;
    tidalPlaylistId: string;
    tidalName: string;
    externalUrl: string;
    accessType: TidalAccessType;
    lastModifiedAt: string;
    pushedTrackIds: string[];
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/tidal/commit-push', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  // ---- Apple Music ----
  async getAppleMusicDeveloperToken(): Promise<{
    configured: boolean;
    developerToken: string | null;
    expiresAt: string | null;
  }> {
    return apiRequest('/api/apple-music/developer-token');
  },

  async importAppleMusicPlaylist(params: {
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
  }): Promise<{
    playlist: HydratedLocalPlaylist;
    summary: LocalPlaylistSummary;
    crossLinkedCount: number;
  }> {
    return apiRequest('/api/library/import/apple-music', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async pinAppleMusicToTrack(params: {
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
  }): Promise<CanonicalTrack> {
    const res = await apiRequest<{ track: CanonicalTrack }>(
      '/api/library/tracks/pin-apple-music',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
    return res.track;
  },

  async planAppleMusicSync(params: {
    localPlaylistId: string;
    direction: 'push' | 'pull';
    appleMusicPlaylistId: string | null;
    appleMusicPlaylistName: string | null;
    canEditTarget?: boolean;
    createdBySeiri?: boolean;
    storefront?: string;
    remoteTracks: RemoteAppleMusicTrackSnapshot[];
  }): Promise<AppleMusicSyncPlan> {
    return apiRequest('/api/sync/apple-music/plan', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async commitAppleMusicPull(params: {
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
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/apple-music/commit-pull', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  async commitAppleMusicPush(params: {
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
  }): Promise<{ playlist: HydratedLocalPlaylist; summary: LocalPlaylistSummary }> {
    return apiRequest('/api/sync/apple-music/commit-push', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },
};
