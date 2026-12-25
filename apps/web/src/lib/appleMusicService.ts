import type {
  AppleMusicMatchCandidate,
  AppleMusicPlaylistSummary,
  AppleMusicUserProfile,
  CanonicalTrack,
  MatchConfidenceTier,
  RemoteAppleMusicTrackSnapshot,
} from '../types/playlist';
import {
  formatAppleMusicArtworkUrl,
  toAppleMusicPlaylistUrl,
  toAppleMusicSongUrl,
} from './appleMusicConfig';

const APPLE_MUSIC_API_BASE = 'https://api.music.apple.com';
export const APPLE_MUSIC_ISRC_BATCH_LIMIT = 25;
export const APPLE_MUSIC_WRITE_BATCH_LIMIT = 100;

export class AppleMusicApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AppleMusicApiError';
    this.status = status;
  }
}

export interface HydratedAppleMusicTrack {
  catalogId: string;
  title: string;
  artists: string[];
  album: string;
  durationMs: number;
  isrc: string | null;
  artworkUrl: string | null;
  explicit: boolean;
  releaseDate: string | null;
  externalUrl: string;
}

interface AppleMusicResource<A = Record<string, unknown>, R = Record<string, unknown>> {
  id: string;
  type: string;
  attributes?: A;
  relationships?: R;
}

interface AppleMusicCollectionResponse<A = Record<string, unknown>, R = Record<string, unknown>> {
  data?: AppleMusicResource<A, R>[];
  next?: string;
  errors?: Array<{ detail?: string; title?: string; status?: string }>;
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

function normalizeMatchText(value: string): string {
  return value
    .toLowerCase()
    .replace(
      /\s*[([]\s*(remaster(ed)?|deluxe|feat\.?[^)\]]*|ft\.?[^)\]]*|radio edit|explicit|clean|bonus track)[^)\]]*[)\]]/gi,
      '',
    )
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function splitArtistNames(artistName: string): string[] {
  const trimmed = artistName.trim();
  if (!trimmed) return ['Unknown Artist'];
  return trimmed
    .split(/\s*(?:,|&|feat\.?|ft\.?|x)\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseCatalogSong(
  resource: AppleMusicResource<Record<string, unknown>>,
  storefront: string,
): HydratedAppleMusicTrack {
  const attrs = resource.attributes ?? {};
  const title = typeof attrs.name === 'string' ? attrs.name : 'Untitled Track';
  const artistRaw =
    typeof attrs.artistName === 'string' ? attrs.artistName : 'Unknown Artist';
  const album = typeof attrs.albumName === 'string' ? attrs.albumName : '';
  const durationMs =
    typeof attrs.durationInMillis === 'number' ? attrs.durationInMillis : 0;
  const isrc = typeof attrs.isrc === 'string' && attrs.isrc.trim() ? attrs.isrc.trim() : null;
  const artworkObj = attrs.artwork as { url?: string } | undefined;
  const artworkUrl = formatAppleMusicArtworkUrl(artworkObj?.url, 300);
  const explicit = attrs.contentRating === 'explicit';
  const releaseDate =
    typeof attrs.releaseDate === 'string' ? attrs.releaseDate : null;
  const externalUrl =
    typeof attrs.url === 'string' && attrs.url
      ? attrs.url
      : toAppleMusicSongUrl(storefront, resource.id);

  return {
    catalogId: resource.id,
    title,
    artists: splitArtistNames(artistRaw),
    album,
    durationMs,
    isrc,
    artworkUrl,
    explicit,
    releaseDate,
    externalUrl,
  };
}

export function scoreAppleMusicCandidate(
  localTrack: CanonicalTrack,
  candidate: HydratedAppleMusicTrack,
): AppleMusicMatchCandidate {
  let score = 0;
  const reasons: string[] = [];

  if (
    localTrack.isrc &&
    candidate.isrc &&
    localTrack.isrc.trim().toUpperCase() === candidate.isrc.trim().toUpperCase()
  ) {
    score += 70;
    reasons.push('Exact ISRC');
  }

  const localTitle = normalizeMatchText(localTrack.title);
  const candTitle = normalizeMatchText(candidate.title);
  if (localTitle && candTitle) {
    if (localTitle === candTitle) {
      score += 20;
      reasons.push('Exact title');
    } else if (candTitle.includes(localTitle) || localTitle.includes(candTitle)) {
      score += 12;
      reasons.push('Close title');
    }
  }

  const localArtist = normalizeMatchText(localTrack.artists[0] ?? '');
  const candArtists = candidate.artists.map(normalizeMatchText);
  if (
    localArtist &&
    candArtists.some((a) => a === localArtist || a.includes(localArtist) || localArtist.includes(a))
  ) {
    score += 15;
    reasons.push('Artist match');
  }

  const localAlbum = normalizeMatchText(localTrack.album);
  const candAlbum = normalizeMatchText(candidate.album);
  if (localAlbum && candAlbum && (localAlbum === candAlbum || candAlbum.includes(localAlbum))) {
    score += 10;
    reasons.push('Album match');
  }

  if (localTrack.durationMs > 0 && candidate.durationMs > 0) {
    const deltaMs = Math.abs(localTrack.durationMs - candidate.durationMs);
    if (deltaMs <= 2000) {
      score += 10;
      reasons.push('Exact duration');
    } else if (deltaMs <= 6000) {
      score += 5;
      reasons.push('Close duration');
    } else if (deltaMs > 20_000) {
      score -= 15;
      reasons.push('Duration mismatch');
    }
  }

  // Penalize unintended live/karaoke/instrumental takes unless requested by local title
  const rawCandLower = candidate.title.toLowerCase();
  const rawLocalLower = localTrack.title.toLowerCase();
  for (const tag of ['live', 'karaoke', 'instrumental', 'sped up', 'slowed']) {
    if (rawCandLower.includes(tag) && !rawLocalLower.includes(tag)) {
      score -= 20;
      reasons.push(`Version penalty (${tag})`);
    }
  }

  const boundedScore = Math.max(0, Math.min(100, score));
  let confidence: MatchConfidenceTier = 'unmatched';
  if (boundedScore >= 85) confidence = 'exact';
  else if (boundedScore >= 65) confidence = 'high';
  else if (boundedScore >= 45) confidence = 'medium';
  else if (boundedScore >= 25) confidence = 'low';

  return {
    catalogId: candidate.catalogId,
    title: candidate.title,
    artists: candidate.artists,
    album: candidate.album,
    durationMs: candidate.durationMs,
    artworkUrl: candidate.artworkUrl,
    externalUrl: candidate.externalUrl,
    isrc: candidate.isrc,
    explicit: candidate.explicit,
    releaseDate: candidate.releaseDate,
    score: boundedScore,
    confidence,
    reasons,
  };
}

/**
 * Official Apple Music API v1 playlist & catalog client.
 * Note: Apple's official v1 API is append-only for library playlists;
 * removals/reorders or non-Seiri playlists use a fresh synced copy flow.
 */
export class AppleMusicPlaylistService {
  private readonly developerToken: string;
  private readonly musicUserToken: string;
  private storefront: string;
  private readonly fetchImpl: typeof fetch;
  private readonly retryDelaysMs: number[];

  constructor(params: {
    developerToken: string;
    musicUserToken: string;
    storefront?: string;
    fetchImpl?: typeof fetch;
    retryDelaysMs?: number[];
  }) {
    this.developerToken = params.developerToken;
    this.musicUserToken = params.musicUserToken;
    this.storefront = (params.storefront || 'us').trim().toLowerCase();
    this.fetchImpl = params.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.retryDelaysMs = params.retryDelaysMs ?? [600, 1500, 3000];
  }

  getStorefrontCode(): string {
    return this.storefront;
  }

  private async requestJson<T>(
    pathOrUrl: string,
    init: RequestInit = {},
    allowRetry = false,
  ): Promise<T> {
    const url = pathOrUrl.startsWith('http')
      ? pathOrUrl
      : `${APPLE_MUSIC_API_BASE}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
    const maxAttempts = allowRetry ? this.retryDelaysMs.length + 1 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const response = await this.fetchImpl(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.developerToken}`,
          'Music-User-Token': this.musicUserToken,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers ?? {}),
        },
      });

      if (response.status === 204) {
        return {} as T;
      }

      const text = await response.text();
      let parsed: Record<string, unknown> | null = null;
      if (text) {
        try {
          parsed = JSON.parse(text) as Record<string, unknown>;
        } catch {
          parsed = null;
        }
      }

      if (response.ok) {
        return (parsed ?? {}) as T;
      }

      if (
        allowRetry &&
        (response.status === 429 ||
          response.status === 502 ||
          response.status === 503 ||
          response.status === 504) &&
        attempt < maxAttempts - 1
      ) {
        const retryAfter = Number.parseInt(
          response.headers.get('Retry-After') ?? '',
          10,
        );
        const waitMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 10_000)
            : (this.retryDelaysMs[attempt] ?? 1500);
        await delay(waitMs);
        continue;
      }

      const firstError = Array.isArray(parsed?.errors)
        ? (parsed?.errors[0] as { detail?: string; title?: string } | undefined)
        : undefined;
      const message =
        firstError?.detail ||
        firstError?.title ||
        `Apple Music API request failed (${response.status})`;
      throw new AppleMusicApiError(response.status, message);
    }

    throw new AppleMusicApiError(500, 'Apple Music API request failed.');
  }

  async getCurrentUser(): Promise<AppleMusicUserProfile> {
    try {
      const res = await this.requestJson<
        AppleMusicCollectionResponse<{ name?: string }>
      >('/v1/me/storefront', {}, true);
      const first = res.data?.[0];
      if (first?.id) {
        this.storefront = first.id.trim().toLowerCase();
      }
      const regionName = first?.attributes?.name || this.storefront.toUpperCase();
      return {
        storefront: this.storefront,
        displayName: `Apple Music (${regionName})`,
      };
    } catch {
      return {
        storefront: this.storefront,
        displayName: `Apple Music (${this.storefront.toUpperCase()})`,
      };
    }
  }

  async getAllPlaylists(): Promise<AppleMusicPlaylistSummary[]> {
    const results: AppleMusicPlaylistSummary[] = [];
    let nextPath: string | undefined = '/v1/me/library/playlists?limit=100';
    const seen = new Set<string>();

    while (nextPath && !seen.has(nextPath)) {
      seen.add(nextPath);
      const page: AppleMusicCollectionResponse<Record<string, unknown>> =
        await this.requestJson(nextPath, {}, true);

      for (const item of page.data ?? []) {
        const attrs = item.attributes ?? {};
        const playParams = attrs.playParams as { globalId?: string } | undefined;
        const globalId =
          typeof playParams?.globalId === 'string' ? playParams.globalId : null;
        const descObj = attrs.description as { standard?: string } | string | undefined;
        const description =
          typeof descObj === 'string'
            ? descObj
            : typeof descObj?.standard === 'string'
              ? descObj.standard
              : '';
        const artworkObj = attrs.artwork as { url?: string } | undefined;
        const lastModifiedAt =
          typeof attrs.lastModifiedDate === 'string'
            ? attrs.lastModifiedDate
            : typeof attrs.dateAdded === 'string'
              ? attrs.dateAdded
              : new Date().toISOString();

        results.push({
          id: item.id,
          globalId,
          name: typeof attrs.name === 'string' ? attrs.name : 'Untitled Playlist',
          description,
          canEdit: Boolean(attrs.canEdit),
          isPublic: Boolean(attrs.isPublic),
          itemCount:
            typeof attrs.trackCount === 'number' ? attrs.trackCount : 0,
          coverImageUrl: formatAppleMusicArtworkUrl(artworkObj?.url, 300),
          lastModifiedAt,
          externalUrl: toAppleMusicPlaylistUrl(this.storefront, item.id, globalId),
        });
      }

      nextPath = page.next;
    }

    return results;
  }

  async getPlaylistTracks(
    playlistId: string,
  ): Promise<RemoteAppleMusicTrackSnapshot[]> {
    const results: RemoteAppleMusicTrackSnapshot[] = [];
    let nextPath: string | undefined =
      `/v1/me/library/playlists/${encodeURIComponent(playlistId)}/tracks?limit=100&include=catalog`;
    const seen = new Set<string>();

    while (nextPath && !seen.has(nextPath)) {
      seen.add(nextPath);
      let page: AppleMusicCollectionResponse<Record<string, unknown>, Record<string, unknown>>;
      try {
        page = await this.requestJson(nextPath, {}, true);
      } catch (err) {
        // Apple Music returns 404 when a newly created library playlist has 0 tracks
        if (err instanceof AppleMusicApiError && err.status === 404 && results.length === 0) {
          return [];
        }
        throw err;
      }

      for (const item of page.data ?? []) {
        const attrs = item.attributes ?? {};
        const playParams = attrs.playParams as
          | { catalogId?: string; id?: string }
          | undefined;
        const catalogRel = item.relationships?.catalog as
          | { data?: AppleMusicResource<Record<string, unknown>>[] }
          | undefined;
        const catalogEntry = catalogRel?.data?.[0];
        const catalogAttrs = catalogEntry?.attributes ?? {};

        const catalogId =
          catalogEntry?.id ||
          (typeof playParams?.catalogId === 'string' ? playParams.catalogId : '') ||
          item.id;
        const title =
          (typeof catalogAttrs.name === 'string' && catalogAttrs.name) ||
          (typeof attrs.name === 'string' ? attrs.name : 'Untitled Track');
        const artistRaw =
          (typeof catalogAttrs.artistName === 'string' && catalogAttrs.artistName) ||
          (typeof attrs.artistName === 'string' ? attrs.artistName : 'Unknown Artist');
        const album =
          (typeof catalogAttrs.albumName === 'string' && catalogAttrs.albumName) ||
          (typeof attrs.albumName === 'string' ? attrs.albumName : '');
        const durationMs =
          (typeof catalogAttrs.durationInMillis === 'number'
            ? catalogAttrs.durationInMillis
            : typeof attrs.durationInMillis === 'number'
              ? attrs.durationInMillis
              : 0);
        const isrc =
          typeof catalogAttrs.isrc === 'string' && catalogAttrs.isrc.trim()
            ? catalogAttrs.isrc.trim()
            : null;
        const artworkObj = (catalogAttrs.artwork ?? attrs.artwork) as
          | { url?: string }
          | undefined;
        const externalUrl =
          typeof catalogAttrs.url === 'string' && catalogAttrs.url
            ? catalogAttrs.url
            : toAppleMusicSongUrl(this.storefront, catalogId);

        results.push({
          catalogId,
          libraryId: item.id,
          title,
          artists: splitArtistNames(artistRaw),
          album,
          durationMs,
          artworkUrl: formatAppleMusicArtworkUrl(artworkObj?.url, 300),
          explicit:
            (catalogAttrs.contentRating ?? attrs.contentRating) === 'explicit',
          isrc,
          releaseDate:
            typeof catalogAttrs.releaseDate === 'string'
              ? catalogAttrs.releaseDate
              : typeof attrs.releaseDate === 'string'
                ? attrs.releaseDate
                : null,
          addedAt:
            typeof attrs.dateAdded === 'string'
              ? attrs.dateAdded
              : new Date().toISOString(),
          externalUrl,
        });
      }

      nextPath = page.next;
    }

    return results;
  }

  async getSongsByIsrc(
    isrcs: string[],
    storefront = this.storefront,
  ): Promise<Map<string, HydratedAppleMusicTrack[]>> {
    const sf = storefront.trim().toLowerCase() || this.storefront;
    const uniqueIsrcs = Array.from(
      new Set(isrcs.map((i) => i.trim().toUpperCase()).filter(Boolean)),
    );
    const byIsrc = new Map<string, HydratedAppleMusicTrack[]>();

    for (const batch of chunkArray(uniqueIsrcs, APPLE_MUSIC_ISRC_BATCH_LIMIT)) {
      const query = encodeURIComponent(batch.join(','));
      const res = await this.requestJson<
        AppleMusicCollectionResponse<Record<string, unknown>>
      >(`/v1/catalog/${encodeURIComponent(sf)}/songs?filter[isrc]=${query}`, {}, true);

      for (const item of res.data ?? []) {
        const track = parseCatalogSong(item, sf);
        if (!track.isrc) continue;
        const key = track.isrc.toUpperCase();
        const list = byIsrc.get(key) ?? [];
        list.push(track);
        byIsrc.set(key, list);
      }
    }

    return byIsrc;
  }

  async getSongsByIds(
    catalogIds: string[],
    storefront = this.storefront,
  ): Promise<Map<string, HydratedAppleMusicTrack>> {
    const sf = storefront.trim().toLowerCase() || this.storefront;
    const uniqueIds = Array.from(new Set(catalogIds.map((id) => id.trim()).filter(Boolean)));
    const byId = new Map<string, HydratedAppleMusicTrack>();

    for (const batch of chunkArray(uniqueIds, 100)) {
      const query = encodeURIComponent(batch.join(','));
      const res = await this.requestJson<
        AppleMusicCollectionResponse<Record<string, unknown>>
      >(`/v1/catalog/${encodeURIComponent(sf)}/songs?ids=${query}`, {}, true);

      for (const item of res.data ?? []) {
        const track = parseCatalogSong(item, sf);
        byId.set(track.catalogId, track);
      }
    }

    return byId;
  }

  async searchSongs(
    query: string,
    storefront = this.storefront,
    limit = 10,
  ): Promise<HydratedAppleMusicTrack[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const sf = storefront.trim().toLowerCase() || this.storefront;
    const res = await this.requestJson<{
      results?: {
        songs?: { data?: AppleMusicResource<Record<string, unknown>>[] };
      };
    }>(
      `/v1/catalog/${encodeURIComponent(sf)}/search?types=songs&limit=${Math.min(Math.max(limit, 1), 25)}&term=${encodeURIComponent(trimmed)}`,
      {},
      true,
    );

    return (res.results?.songs?.data ?? []).map((item) =>
      parseCatalogSong(item, sf),
    );
  }

  async createPlaylist(params: {
    name: string;
    description?: string;
    catalogSongIds?: string[];
  }): Promise<AppleMusicPlaylistSummary> {
    const initialIds = (params.catalogSongIds ?? []).slice(
      0,
      APPLE_MUSIC_WRITE_BATCH_LIMIT,
    );
    const remainingIds = (params.catalogSongIds ?? []).slice(
      APPLE_MUSIC_WRITE_BATCH_LIMIT,
    );

    const payload: Record<string, unknown> = {
      attributes: {
        name: params.name.trim() || 'Untitled Playlist',
        ...(params.description?.trim()
          ? { description: params.description.trim() }
          : {}),
      },
    };
    if (initialIds.length > 0) {
      payload.relationships = {
        tracks: {
          data: initialIds.map((id) => ({ id, type: 'songs' })),
        },
      };
    }

    // Never auto-retry POST writes to prevent duplicate playlists/tracks
    const res = await this.requestJson<
      AppleMusicCollectionResponse<Record<string, unknown>>
    >(
      '/v1/me/library/playlists',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      false,
    );

    const created = res.data?.[0];
    if (!created?.id) {
      throw new AppleMusicApiError(500, 'Apple Music did not return a playlist ID.');
    }

    if (remainingIds.length > 0) {
      await this.addTracksToPlaylist(created.id, remainingIds);
    }

    const attrs = created.attributes ?? {};
    const playParams = attrs.playParams as { globalId?: string } | undefined;
    const globalId =
      typeof playParams?.globalId === 'string' ? playParams.globalId : null;

    return {
      id: created.id,
      globalId,
      name: typeof attrs.name === 'string' ? attrs.name : params.name,
      description: params.description ?? '',
      canEdit: true,
      isPublic: Boolean(attrs.isPublic),
      itemCount: (params.catalogSongIds ?? []).length,
      coverImageUrl: null,
      lastModifiedAt: new Date().toISOString(),
      externalUrl: toAppleMusicPlaylistUrl(this.storefront, created.id, globalId),
    };
  }

  async addTracksToPlaylist(
    playlistId: string,
    catalogSongIds: string[],
  ): Promise<void> {
    const cleanIds = catalogSongIds.map((id) => id.trim()).filter(Boolean);
    if (cleanIds.length === 0) return;

    for (const batch of chunkArray(cleanIds, APPLE_MUSIC_WRITE_BATCH_LIMIT)) {
      await this.requestJson(
        `/v1/me/library/playlists/${encodeURIComponent(playlistId)}/tracks`,
        {
          method: 'POST',
          body: JSON.stringify({
            data: batch.map((id) => ({ id, type: 'songs' })),
          }),
        },
        false,
      );
    }
  }

  /**
   * Resolves Apple Music catalog matches for unmapped Seiri tracks:
   * 1) Batch ISRC lookup (25 ISRCs/request) with multi-release scoring
   * 2) Space-separated catalog search fallback for tracks without ISRC hits
   */
  async resolveMatchesForLocalTracks(
    tracks: CanonicalTrack[],
  ): Promise<Record<string, AppleMusicMatchCandidate[]>> {
    const results: Record<string, AppleMusicMatchCandidate[]> = {};
    if (tracks.length === 0) return results;

    const isrcsToFetch = tracks
      .map((t) => t.isrc?.trim().toUpperCase())
      .filter((v): v is string => Boolean(v));
    const isrcMap =
      isrcsToFetch.length > 0
        ? await this.getSongsByIsrc(isrcsToFetch, this.storefront)
        : new Map<string, HydratedAppleMusicTrack[]>();

    for (const track of tracks) {
      const isrcHits = track.isrc
        ? (isrcMap.get(track.isrc.trim().toUpperCase()) ?? [])
        : [];
      if (isrcHits.length > 0) {
        results[track.id] = isrcHits
          .map((hit) => scoreAppleMusicCandidate(track, hit))
          .sort((a, b) => b.score - a.score);
        continue;
      }

      // Space-separated search (avoids "Title - Artist" punctuation skew)
      const query = `${track.title} ${track.artists[0] ?? ''}`.trim();
      try {
        const searchHits = await this.searchSongs(query, this.storefront, 8);
        results[track.id] = searchHits
          .map((hit) => scoreAppleMusicCandidate(track, hit))
          .sort((a, b) => b.score - a.score);
      } catch {
        results[track.id] = [];
      }
    }

    return results;
  }
}
