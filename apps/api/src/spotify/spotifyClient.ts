import type {
  PlaylistRole,
  PlaylistSummary,
  RemoteSpotifyTrackSnapshot,
  SearchTrackResult,
  SearchTracksPage,
  SpotifyAccountProfile,
} from '@seiri/shared';
import type { SpotifyAuthManager } from './spotifyAuth.ts';

const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const PLAYLIST_PAGE_LIMIT = 50;
const WRITE_BATCH_SIZE = 100;
const MAX_SEARCH_LIMIT_2026 = 10;

export class SpotifyBackendApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    message: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'SpotifyBackendApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface SpotifyApiGateway {
  getCurrentUser(): Promise<SpotifyAccountProfile>;
  getAllPlaylists(): Promise<PlaylistSummary[]>;
  getPlaylistTracks(playlistId: string): Promise<{
    snapshotId: string;
    tracks: RemoteSpotifyTrackSnapshot[];
  }>;
  searchTracks(query: string, offset?: number): Promise<SearchTracksPage>;
  createPlaylist(input: {
    name: string;
    description: string;
    isPublic: boolean;
    collaborative?: boolean;
  }): Promise<PlaylistSummary>;
  updatePlaylistDetails(
    playlistId: string,
    input: {
      name: string;
      description: string;
      isPublic: boolean;
      collaborative?: boolean;
    },
  ): Promise<void>;
  replacePlaylistOrder(
    playlistId: string,
    orderedUris: string[],
  ): Promise<string>;
}

function decodeHtmlEntities(text: string): string {
  if (!text || !text.includes('&')) return text;
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface RawSpotifyImage {
  url: string;
  width?: number | null;
  height?: number | null;
}

interface RawSpotifyPlaylist {
  id: string;
  uri: string;
  name: string;
  description?: string | null;
  public?: boolean | null;
  collaborative?: boolean;
  snapshot_id?: string;
  owner?: { id?: string; display_name?: string | null };
  images?: RawSpotifyImage[] | null;
  external_urls?: { spotify?: string };
  tracks?: { total?: number };
  items?: { total?: number };
}

interface RawSpotifyTrack {
  id?: string | null;
  uri?: string;
  type?: string;
  name?: string;
  artists?: Array<{ name?: string }>;
  album?: {
    name?: string;
    images?: RawSpotifyImage[];
    release_date?: string | null;
  };
  duration_ms?: number;
  explicit?: boolean;
  is_local?: boolean;
  external_urls?: { spotify?: string };
  external_ids?: { isrc?: string };
}

interface RawSpotifyPlaylistEntry {
  added_at?: string;
  is_local?: boolean;
  track?: RawSpotifyTrack | null;
  item?: RawSpotifyTrack | null;
}

function pickThumbnail(images?: RawSpotifyImage[] | null): string | null {
  if (!Array.isArray(images) || images.length === 0) return null;
  return (
    images.find((img) => img.width && img.width <= 300)?.url ??
    images[images.length - 1]?.url ??
    images[0]?.url ??
    null
  );
}

function toPlaylistSummary(
  playlist: RawSpotifyPlaylist,
  currentUserId: string,
): PlaylistSummary {
  const ownerId = playlist.owner?.id ?? '';
  const isOwned = Boolean(currentUserId) && ownerId === currentUserId;
  const isCollaborative = Boolean(playlist.collaborative);

  let role: PlaylistRole = 'followed';
  if (isOwned) role = 'owned';
  else if (isCollaborative) role = 'collaborative';

  const totalCount = playlist.tracks?.total ?? playlist.items?.total ?? 0;

  return {
    id: playlist.id,
    uri: playlist.uri || `spotify:playlist:${playlist.id}`,
    name: playlist.name || 'Untitled Playlist',
    description: decodeHtmlEntities(playlist.description ?? ''),
    public: Boolean(playlist.public),
    collaborative: isCollaborative,
    snapshotId: playlist.snapshot_id ?? '',
    trackCount: totalCount,
    ownerId,
    ownerName: playlist.owner?.display_name || ownerId || 'Spotify',
    images: (playlist.images ?? []).map((img) => ({
      url: img.url,
      width: img.width ?? 0,
      height: img.height ?? 0,
    })),
    externalUrl:
      playlist.external_urls?.spotify ??
      `https://open.spotify.com/playlist/${playlist.id}`,
    role,
    canEdit: isOwned || isCollaborative,
    canEditDetails: isOwned,
  };
}

function toTrackSnapshot(
  entry: RawSpotifyPlaylistEntry,
): RemoteSpotifyTrackSnapshot | null {
  const raw = entry.track ?? entry.item;
  if (!raw || !raw.uri) return null;
  if (entry.is_local || raw.is_local) return null;
  if (raw.type === 'episode') return null;

  return {
    uri: raw.uri,
    id: raw.id ?? null,
    title: raw.name || 'Untitled Track',
    artists: (raw.artists ?? [])
      .map((a) => a.name ?? '')
      .filter(Boolean),
    album: raw.album?.name || 'Unknown Album',
    durationMs: raw.duration_ms ?? 0,
    artworkUrl: pickThumbnail(raw.album?.images),
    explicit: Boolean(raw.explicit),
    isrc: raw.external_ids?.isrc ?? null,
    releaseDate: raw.album?.release_date ?? null,
    addedAt: entry.added_at ?? '',
    externalUrl: raw.external_urls?.spotify ?? null,
  };
}

function toSearchTrackResult(track: RawSpotifyTrack): SearchTrackResult {
  return {
    id: track.id ?? '',
    uri: track.uri ?? '',
    name: track.name ?? 'Untitled Track',
    artists: (track.artists ?? [])
      .map((a) => a.name ?? '')
      .filter(Boolean),
    albumName: track.album?.name ?? 'Unknown Album',
    albumImage: pickThumbnail(track.album?.images),
    durationMs: track.duration_ms ?? 0,
    explicit: Boolean(track.explicit),
    externalUrl: track.external_urls?.spotify ?? null,
    releaseDate: track.album?.release_date ?? null,
  };
}

/**
 * Server-side Spotify Web API client using Spotify's 2026 endpoints
 * (`/v1/me/playlists`, `/v1/playlists/{id}/items` with `/tracks` fallback,
 * `limit <= 10` on `/v1/search`).
 */
export class OfficialSpotifyClient implements SpotifyApiGateway {
  private readonly auth: SpotifyAuthManager;
  private readonly fetchImpl: typeof fetch;
  private readonly retryDelaysMs: number[];

  constructor(
    auth: SpotifyAuthManager,
    fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
    retryDelaysMs: number[] = [600, 1500, 3000],
  ) {
    this.auth = auth;
    this.fetchImpl = fetchImpl;
    this.retryDelaysMs = retryDelaysMs;
  }

  private async requestJson<T>(
    pathOrUrl: string,
    init: RequestInit = {},
    options?: { fallbackPath?: string; allowRetry?: boolean },
  ): Promise<T> {
    const token = await this.auth.getValidAccessToken();
    const primaryUrl = pathOrUrl.startsWith('http')
      ? pathOrUrl
      : `${SPOTIFY_API_BASE}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
    const fallbackUrl = options?.fallbackPath
      ? `${SPOTIFY_API_BASE}${options.fallbackPath.startsWith('/') ? options.fallbackPath : `/${options.fallbackPath}`}`
      : undefined;

    const maxAttempts = options?.allowRetry ? this.retryDelaysMs.length + 1 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      let response = await this.fetchImpl(primaryUrl, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers ?? {}),
        },
      });

      if (
        fallbackUrl &&
        (response.status === 404 || response.status === 405)
      ) {
        response = await this.fetchImpl(fallbackUrl, {
          ...init,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
            ...(init.headers ?? {}),
          },
        });
      }

      if (response.status === 204 || response.status === 202) {
        return {} as T;
      }

      const rawText = await response.text();
      let parsed: Record<string, unknown> | null = null;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      if (response.ok) {
        return (parsed ?? {}) as T;
      }

      const retryAfterRaw = response.headers.get('Retry-After');
      const retryAfterSec = retryAfterRaw
        ? Number.parseInt(retryAfterRaw, 10)
        : Number.NaN;
      const retryAfterSeconds =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec
          : null;

      if (
        options?.allowRetry &&
        (response.status === 429 ||
          response.status === 502 ||
          response.status === 503 ||
          response.status === 504) &&
        attempt < maxAttempts - 1
      ) {
        const waitMs =
          retryAfterSeconds !== null
            ? Math.min(retryAfterSeconds * 1000, 10_000)
            : (this.retryDelaysMs[attempt] ?? 1500);
        await delay(waitMs);
        continue;
      }

      const errField = parsed?.error;
      const errMsg =
        (typeof errField === 'object' &&
        errField !== null &&
        typeof (errField as { message?: string }).message === 'string'
          ? (errField as { message: string }).message
          : typeof errField === 'string'
            ? errField
            : typeof parsed?.error_description === 'string'
              ? parsed.error_description
              : null) ??
        response.statusText ??
        `Spotify API request failed (${response.status})`;

      throw new SpotifyBackendApiError(
        response.status,
        errMsg,
        retryAfterSeconds,
      );
    }

    throw new SpotifyBackendApiError(500, 'Spotify API request failed.');
  }

  async getCurrentUser(): Promise<SpotifyAccountProfile> {
    const data = await this.requestJson<{
      id?: string;
      display_name?: string | null;
      email?: string;
      images?: RawSpotifyImage[];
    }>('/me', {}, { allowRetry: true });
    const id = data.id || 'me';
    return {
      id,
      displayName: data.display_name?.trim() || id,
      ...(data.email ? { email: data.email } : {}),
      imageUrl: data.images?.[0]?.url ?? null,
    };
  }

  async getAllPlaylists(): Promise<PlaylistSummary[]> {
    const statusUser = this.auth.getStatus().user;
    const currentUserId =
      statusUser?.id || (await this.getCurrentUser()).id;

    const playlists: PlaylistSummary[] = [];
    let offset = 0;

    while (true) {
      const page = await this.requestJson<{
        items?: Array<RawSpotifyPlaylist | null>;
        next?: string | null;
      }>(
        `/me/playlists?limit=${PLAYLIST_PAGE_LIMIT}&offset=${offset}`,
        {},
        { allowRetry: true },
      );

      const items = page.items ?? [];
      for (const item of items) {
        if (!item) continue;
        playlists.push(toPlaylistSummary(item, currentUserId));
      }

      if (!page.next || items.length < PLAYLIST_PAGE_LIMIT) {
        break;
      }
      offset += items.length;
    }

    return playlists;
  }

  async getPlaylistTracks(playlistId: string): Promise<{
    snapshotId: string;
    tracks: RemoteSpotifyTrackSnapshot[];
  }> {
    let snapshotId = '';
    try {
      const header = await this.requestJson<{ snapshot_id?: string }>(
        `/playlists/${encodeURIComponent(playlistId)}?fields=snapshot_id`,
        {},
        { allowRetry: true },
      );
      snapshotId = header.snapshot_id ?? '';
    } catch {
      // Proceed to fetch items directly
    }

    const tracks: RemoteSpotifyTrackSnapshot[] = [];
    let offset = 0;

    while (true) {
      const encodedId = encodeURIComponent(playlistId);
      const query = `limit=${PLAYLIST_PAGE_LIMIT}&offset=${offset}&additional_types=track`;
      const page = await this.requestJson<{
        items?: RawSpotifyPlaylistEntry[];
        next?: string | null;
      }>(
        `/playlists/${encodedId}/items?${query}`,
        {},
        {
          fallbackPath: `/playlists/${encodedId}/tracks?${query}`,
          allowRetry: true,
        },
      );

      const entries = page.items ?? [];
      for (const entry of entries) {
        const snap = toTrackSnapshot(entry);
        if (snap) tracks.push(snap);
      }

      if (!page.next || entries.length < PLAYLIST_PAGE_LIMIT) {
        break;
      }
      offset += entries.length;
    }

    return { snapshotId, tracks };
  }

  async searchTracks(
    query: string,
    offset = 0,
  ): Promise<SearchTracksPage> {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        items: [],
        total: 0,
        limit: MAX_SEARCH_LIMIT_2026,
        offset: 0,
        hasMore: false,
      };
    }

    const params = new URLSearchParams({
      q: trimmed,
      type: 'track',
      limit: String(MAX_SEARCH_LIMIT_2026),
      offset: String(Math.max(0, offset)),
    });
    const res = await this.requestJson<{
      tracks?: {
        items?: RawSpotifyTrack[];
        total?: number;
        limit?: number;
        offset?: number;
        next?: string | null;
      };
    }>(`/search?${params.toString()}`, {}, { allowRetry: true });

    const items = (res.tracks?.items ?? []).map(toSearchTrackResult);
    return {
      items,
      total: res.tracks?.total ?? items.length,
      limit: res.tracks?.limit ?? MAX_SEARCH_LIMIT_2026,
      offset: res.tracks?.offset ?? offset,
      hasMore: Boolean(res.tracks?.next),
    };
  }

  async createPlaylist(input: {
    name: string;
    description: string;
    isPublic: boolean;
    collaborative?: boolean;
  }): Promise<PlaylistSummary> {
    const statusUser = this.auth.getStatus().user;
    const currentUserId =
      statusUser?.id || (await this.getCurrentUser()).id;

    const created = await this.requestJson<RawSpotifyPlaylist>(
      '/me/playlists',
      {
        method: 'POST',
        body: JSON.stringify({
          name: input.name.trim() || 'Untitled Playlist',
          description: input.description.trim(),
          public: input.collaborative ? false : input.isPublic,
          collaborative: Boolean(input.collaborative),
        }),
      },
      {
        fallbackPath: `/users/${encodeURIComponent(currentUserId)}/playlists`,
      },
    );

    return toPlaylistSummary(created, currentUserId);
  }

  async updatePlaylistDetails(
    playlistId: string,
    input: {
      name: string;
      description: string;
      isPublic: boolean;
      collaborative?: boolean;
    },
  ): Promise<void> {
    await this.requestJson(
      `/playlists/${encodeURIComponent(playlistId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          name: input.name.trim() || 'Untitled Playlist',
          description: input.description.trim(),
          public: input.collaborative ? false : input.isPublic,
          collaborative: Boolean(input.collaborative),
        }),
      },
    );
  }

  async replacePlaylistOrder(
    playlistId: string,
    orderedUris: string[],
  ): Promise<string> {
    const encodedId = encodeURIComponent(playlistId);
    const firstChunk = orderedUris.slice(0, WRITE_BATCH_SIZE);
    const remaining = orderedUris.slice(WRITE_BATCH_SIZE);

    let snapshotId = '';
    const putRes = await this.requestJson<{ snapshot_id?: string }>(
      `/playlists/${encodedId}/items`,
      {
        method: 'PUT',
        body: JSON.stringify({ uris: firstChunk }),
      },
      { fallbackPath: `/playlists/${encodedId}/tracks` },
    );
    snapshotId = putRes.snapshot_id ?? '';

    for (const batch of chunkArray(remaining, WRITE_BATCH_SIZE)) {
      const postRes = await this.requestJson<{ snapshot_id?: string }>(
        `/playlists/${encodedId}/items`,
        {
          method: 'POST',
          body: JSON.stringify({ uris: batch }),
        },
        { fallbackPath: `/playlists/${encodedId}/tracks` },
      );
      if (postRes.snapshot_id) snapshotId = postRes.snapshot_id;
    }

    return snapshotId;
  }
}
