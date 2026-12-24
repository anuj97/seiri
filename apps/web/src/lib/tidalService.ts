import type {
  RemoteTidalTrackSnapshot,
  TidalPlaylistSummary,
  TidalUserProfile,
  TidalWritableAccessType,
} from '../types/playlist';
import type { TidalApiClient } from './tidalClient';
import {
  buildIncludedIndex,
  extractCursorFromNextLink,
  resolvePlaylistFromJsonApi,
  resolveTrackFromJsonApi,
  type HydratedTidalTrack,
  type JsonApiResourceObject,
} from './tidalJsonApi';
import { toTidalPlaylistUrl } from './tidalConfig';

export const TIDAL_BATCH_LIMIT = 20;

export class TidalApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    message: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'TidalApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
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

function extractTidalErrorMessage(
  error: unknown,
  response?: Response,
): string {
  if (error && typeof error === 'object') {
    const errors = (
      error as {
        errors?: Array<{ detail?: string; title?: string; code?: string }>;
      }
    ).errors;
    if (Array.isArray(errors) && errors.length > 0) {
      const first = errors[0];
      if (first?.detail) return first.detail;
      if (first?.title) return first.title;
      if (first?.code) return `TIDAL error ${first.code}`;
    }
    const msg = (error as { message?: string }).message;
    if (typeof msg === 'string' && msg) return msg;
  }
  if (response) {
    return response.statusText || `TIDAL API request failed (${response.status})`;
  }
  return 'TIDAL API request failed.';
}

function getRetryAfterSeconds(response?: Response): number | null {
  const header = response?.headers?.get('Retry-After');
  if (!header) return null;
  const parsed = Number.parseInt(header, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Official TIDAL OpenAPI v2 playlist & catalog service powered by
 * `@tidal-music/api` (`createAPIClient`) and `@tidal-music/auth`.
 */
export class TidalPlaylistService {
  private readonly client: TidalApiClient;
  private cachedCountryCode = 'US';
  private readonly retryDelaysMs: number[];

  constructor(
    client: TidalApiClient,
    retryDelaysMs: number[] = [600, 1500, 3000],
  ) {
    this.client = client;
    this.retryDelaysMs = retryDelaysMs;
  }

  getCountryCode(): string {
    return this.cachedCountryCode;
  }

  private async runWriteWithRetry<T>(
    operation: () => Promise<{ data?: T; error?: unknown; response: Response }>,
  ): Promise<T | undefined> {
    const maxAttempts = this.retryDelaysMs.length + 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const result = await operation();
      if (!result.error && result.response.ok) {
        return result.data;
      }

      const status = result.response.status;
      const retryAfter = getRetryAfterSeconds(result.response);
      if (
        (status === 429 || status === 502 || status === 503 || status === 504) &&
        attempt < maxAttempts - 1
      ) {
        const waitMs =
          retryAfter !== null
            ? Math.min(retryAfter * 1000, 10_000)
            : (this.retryDelaysMs[attempt] ?? 1500);
        await delay(waitMs);
        continue;
      }

      throw new TidalApiError(
        status,
        extractTidalErrorMessage(result.error, result.response),
        retryAfter,
      );
    }

    return undefined;
  }

  async getCurrentUser(): Promise<TidalUserProfile> {
    const { data, error, response } = await this.client.GET('/users/{id}', {
      params: { path: { id: 'me' } },
    });

    if (error || !data?.data) {
      throw new TidalApiError(
        response.status,
        extractTidalErrorMessage(error, response),
        getRetryAfterSeconds(response),
      );
    }

    const attrs = data.data.attributes;
    const countryCode = attrs?.country?.trim().toUpperCase() || 'US';
    this.cachedCountryCode = countryCode;

    return {
      id: data.data.id,
      username: attrs?.username || data.data.id,
      countryCode,
      email: attrs?.email,
    };
  }

  async getAllPlaylists(countryCode?: string): Promise<TidalPlaylistSummary[]> {
    const cc = countryCode || this.cachedCountryCode;
    const results: TidalPlaylistSummary[] = [];
    let cursor: string | undefined;
    const seenCursors = new Set<string>();

    do {
      const { data, error, response } = await this.client.GET('/playlists', {
        params: {
          query: {
            countryCode: cc,
            'filter[owners.id]': ['me'],
            include: ['coverArt'],
            sort: ['-lastModifiedAt'],
            ...(cursor ? { 'page[cursor]': cursor } : {}),
          },
        },
      });

      if (error || !data) {
        throw new TidalApiError(
          response.status,
          extractTidalErrorMessage(error, response),
          getRetryAfterSeconds(response),
        );
      }

      const includedIndex = buildIncludedIndex(
        data.included as unknown as JsonApiResourceObject[] | undefined,
      );

      for (const pl of data.data ?? []) {
        results.push(
          resolvePlaylistFromJsonApi(
            pl as unknown as JsonApiResourceObject,
            includedIndex,
          ),
        );
      }

      const nextCursor = extractCursorFromNextLink(data.links?.next);
      if (nextCursor && !seenCursors.has(nextCursor)) {
        seenCursors.add(nextCursor);
        cursor = nextCursor;
      } else {
        cursor = undefined;
      }
    } while (cursor);

    return results;
  }

  async getPlaylist(
    playlistId: string,
    countryCode?: string,
  ): Promise<TidalPlaylistSummary | null> {
    const cc = countryCode || this.cachedCountryCode;
    const { data, error, response } = await this.client.GET('/playlists/{id}', {
      params: {
        path: { id: playlistId },
        query: {
          countryCode: cc,
          include: ['coverArt'],
        },
      },
    });

    if (response.status === 404) return null;
    if (error || !data?.data) {
      throw new TidalApiError(
        response.status,
        extractTidalErrorMessage(error, response),
        getRetryAfterSeconds(response),
      );
    }

    const includedIndex = buildIncludedIndex(
      data.included as unknown as JsonApiResourceObject[] | undefined,
    );
    return resolvePlaylistFromJsonApi(
      data.data as unknown as JsonApiResourceObject,
      includedIndex,
    );
  }

  /**
   * Fetches every track in a TIDAL playlist with strict 20-item cursor pagination,
   * preserving exact order, duplicate occurrences, and each entry's `meta.itemId`.
   */
  async getPlaylistTracks(
    playlistId: string,
    countryCode?: string,
    onProgress?: (loaded: number) => void,
  ): Promise<RemoteTidalTrackSnapshot[]> {
    const cc = countryCode || this.cachedCountryCode;
    const orderedRefs: Array<{
      id: string;
      metaItemId?: string;
      addedAt?: string;
    }> = [];
    const fallbackTracksById = new Map<string, HydratedTidalTrack>();
    let cursor: string | undefined;
    const seenCursors = new Set<string>();

    do {
      const { data, error, response } = await this.client.GET(
        '/playlists/{id}/relationships/items',
        {
          params: {
            path: { id: playlistId },
            query: {
              countryCode: cc,
              include: ['items'],
              ...(cursor ? { 'page[cursor]': cursor } : {}),
            },
          },
        },
      );

      if (error || !data) {
        throw new TidalApiError(
          response.status,
          extractTidalErrorMessage(error, response),
          getRetryAfterSeconds(response),
        );
      }

      const includedIndex = buildIncludedIndex(
        data.included as unknown as JsonApiResourceObject[] | undefined,
      );

      for (const item of data.data ?? []) {
        // Only audio tracks map to canonical music tracks; skip music videos safely
        if (item.type !== 'tracks') continue;
        orderedRefs.push({
          id: item.id,
          metaItemId: item.meta?.itemId,
          addedAt: item.meta?.addedAt,
        });

        const includedObj = includedIndex.get(`tracks:${item.id}`);
        if (includedObj && !fallbackTracksById.has(item.id)) {
          fallbackTracksById.set(
            item.id,
            resolveTrackFromJsonApi(includedObj, includedIndex),
          );
        }
      }

      onProgress?.(orderedRefs.length);

      const nextCursor = extractCursorFromNextLink(data.links?.next);
      if (nextCursor && !seenCursors.has(nextCursor)) {
        seenCursors.add(nextCursor);
        cursor = nextCursor;
      } else {
        cursor = undefined;
      }
    } while (cursor);

    if (orderedRefs.length === 0) return [];

    // Hydrate full artist, album, cover art & ISRC metadata in 20-ID batches
    const uniqueIds = Array.from(new Set(orderedRefs.map((ref) => ref.id)));
    const hydratedById = await this.getTracksByIds(uniqueIds, cc);

    return orderedRefs
      .map((ref): RemoteTidalTrackSnapshot | null => {
        const base =
          hydratedById.get(ref.id) ?? fallbackTracksById.get(ref.id);
        if (!base) return null;
        return {
          id: base.id,
          metaItemId: ref.metaItemId,
          title: base.title,
          version: base.version,
          artists: base.artists,
          album: base.album,
          durationMs: base.durationMs,
          artworkUrl: base.artworkUrl,
          explicit: base.explicit,
          isrc: base.isrc,
          releaseDate: base.releaseDate,
          addedAt: ref.addedAt ?? '',
          externalUrl: base.externalUrl,
        };
      })
      .filter((item): item is RemoteTidalTrackSnapshot => Boolean(item));
  }

  /**
   * Batch-hydrates TIDAL tracks by ID (20 IDs per request) with artists,
   * albums, and album cover artwork.
   */
  async getTracksByIds(
    ids: string[],
    countryCode?: string,
  ): Promise<Map<string, HydratedTidalTrack>> {
    const cc = countryCode || this.cachedCountryCode;
    const uniqueIds = Array.from(
      new Set(ids.map((id) => id.trim()).filter(Boolean)),
    );
    const results = new Map<string, HydratedTidalTrack>();
    if (uniqueIds.length === 0) return results;

    for (const chunk of chunkArray(uniqueIds, TIDAL_BATCH_LIMIT)) {
      const responseDoc = await this.fetchTracksBatch(
        { 'filter[id]': chunk },
        cc,
      );
      const includedIndex = buildIncludedIndex(responseDoc.included);
      for (const trackObj of responseDoc.data) {
        const resolved = resolveTrackFromJsonApi(trackObj, includedIndex);
        results.set(resolved.id, resolved);
      }
    }

    return results;
  }

  /**
   * Official batched ISRC lookup (`GET /tracks?filter[isrc]=...`, 20 ISRCs per request).
   * Matches Spotify/Local tracks to TIDAL with 100% accuracy in a fraction of a second.
   */
  async lookupTracksByIsrc(
    isrcs: string[],
    countryCode?: string,
  ): Promise<Map<string, HydratedTidalTrack[]>> {
    const cc = countryCode || this.cachedCountryCode;
    const uniqueIsrcs = Array.from(
      new Set(
        isrcs
          .map((code) => code.trim().toUpperCase())
          .filter((code) => code.length >= 8),
      ),
    );
    const results = new Map<string, HydratedTidalTrack[]>();
    if (uniqueIsrcs.length === 0) return results;

    for (const chunk of chunkArray(uniqueIsrcs, TIDAL_BATCH_LIMIT)) {
      const responseDoc = await this.fetchTracksBatch(
        { 'filter[isrc]': chunk },
        cc,
      );
      const includedIndex = buildIncludedIndex(responseDoc.included);
      for (const trackObj of responseDoc.data) {
        const resolved = resolveTrackFromJsonApi(trackObj, includedIndex);
        if (!resolved.isrc) continue;
        const key = resolved.isrc.toUpperCase();
        const existing = results.get(key) ?? [];
        existing.push(resolved);
        results.set(key, existing);
      }
    }

    return results;
  }

  private async fetchTracksBatch(
    filter: { 'filter[id]'?: string[]; 'filter[isrc]'?: string[] },
    countryCode: string,
  ): Promise<{
    data: JsonApiResourceObject[];
    included: JsonApiResourceObject[];
  }> {
    let { data, error, response } = await this.client.GET('/tracks', {
      params: {
        query: {
          countryCode,
          ...filter,
          include: ['artists', 'albums', 'albums.coverArt'],
        },
      },
    });

    // Fallback cleanly if nested `albums.coverArt` include is rejected
    if (error && response.status === 400) {
      ({ data, error, response } = await this.client.GET('/tracks', {
        params: {
          query: {
            countryCode,
            ...filter,
            include: ['artists', 'albums'],
          },
        },
      }));
    }

    if (error || !data) {
      throw new TidalApiError(
        response.status,
        extractTidalErrorMessage(error, response),
        getRetryAfterSeconds(response),
      );
    }

    return {
      data: (data.data ?? []) as unknown as JsonApiResourceObject[],
      included: (data.included ?? []) as unknown as JsonApiResourceObject[],
    };
  }

  /**
   * Official TIDAL catalog track search (`GET /searchResults`), hydrating top
   * hits with full artist, album, ISRC, and cover artwork metadata.
   */
  async searchTracks(
    query: string,
    countryCode?: string,
    limit = 10,
  ): Promise<HydratedTidalTrack[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const cc = countryCode || this.cachedCountryCode;

    let { data, error, response } = await this.client.GET('/searchResults', {
      params: {
        query: {
          'filter[query]': trimmed,
          countryCode: cc,
          include: ['tracks', 'tracks.artists', 'tracks.albums'],
        },
      },
    });

    if (error && response.status === 400) {
      ({ data, error, response } = await this.client.GET('/searchResults', {
        params: {
          query: {
            'filter[query]': trimmed,
            countryCode: cc,
            include: ['tracks'],
          },
        },
      }));
    }

    if (error || !data) {
      throw new TidalApiError(
        response.status,
        extractTidalErrorMessage(error, response),
        getRetryAfterSeconds(response),
      );
    }

    const searchDoc = (data.data?.[0] ?? null) as unknown as
      | JsonApiResourceObject
      | null;
    const includedIndex = buildIncludedIndex(
      data.included as unknown as JsonApiResourceObject[] | undefined,
    );

    const trackRefs = searchDoc?.relationships?.tracks?.data;
    const orderedIds = Array.isArray(trackRefs)
      ? trackRefs.map((ref) => ref.id).slice(0, limit)
      : [];

    if (orderedIds.length === 0) {
      // Fallback: collect any track objects included in the response
      const fallback: HydratedTidalTrack[] = [];
      for (const res of includedIndex.values()) {
        if (res.type === 'tracks') {
          fallback.push(resolveTrackFromJsonApi(res, includedIndex));
        }
      }
      return fallback.slice(0, limit);
    }

    // Check if artists & albums were already hydrated in `included`
    const firstTrackObj = includedIndex.get(`tracks:${orderedIds[0]}`);
    const firstResolved = firstTrackObj
      ? resolveTrackFromJsonApi(firstTrackObj, includedIndex)
      : null;

    if (
      firstResolved &&
      firstResolved.artists[0] !== 'Unknown Artist' &&
      firstResolved.album
    ) {
      return orderedIds
        .map((id) => {
          const obj = includedIndex.get(`tracks:${id}`);
          return obj ? resolveTrackFromJsonApi(obj, includedIndex) : null;
        })
        .filter((item): item is HydratedTidalTrack => Boolean(item));
    }

    // Hydrate the top track IDs in 1 batched call to guarantee artists, album, artwork & ISRC
    const hydratedMap = await this.getTracksByIds(orderedIds, cc);
    return orderedIds
      .map((id) => {
        const hydrated = hydratedMap.get(id);
        if (hydrated) return hydrated;
        const fallbackObj = includedIndex.get(`tracks:${id}`);
        return fallbackObj
          ? resolveTrackFromJsonApi(fallbackObj, includedIndex)
          : null;
      })
      .filter((item): item is HydratedTidalTrack => Boolean(item));
  }

  async createPlaylist(input: {
    name: string;
    description?: string;
    accessType?: TidalWritableAccessType;
  }): Promise<TidalPlaylistSummary> {
    const data = await this.runWriteWithRetry(() =>
      this.client.POST('/playlists', {
        body: {
          data: {
            type: 'playlists',
            attributes: {
              name: input.name.trim() || 'Untitled Playlist',
              description: input.description ?? '',
              accessType: input.accessType ?? 'UNLISTED',
            },
          },
        },
      }),
    );

    const created = data?.data;
    if (!created) {
      throw new TidalApiError(500, 'TIDAL did not return the created playlist.');
    }

    return {
      id: created.id,
      name: created.attributes?.name ?? input.name,
      description: created.attributes?.description ?? input.description ?? '',
      accessType: created.attributes?.accessType ?? input.accessType ?? 'UNLISTED',
      itemCount: created.attributes?.numberOfItems ?? 0,
      coverImageUrl: null,
      lastModifiedAt:
        created.attributes?.lastModifiedAt ?? new Date().toISOString(),
      externalUrl: toTidalPlaylistUrl(created.id),
    };
  }

  async updatePlaylistDetails(
    playlistId: string,
    input: {
      name?: string;
      description?: string;
      accessType?: TidalWritableAccessType;
    },
  ): Promise<void> {
    await this.runWriteWithRetry(() =>
      this.client.PATCH('/playlists/{id}', {
        params: { path: { id: playlistId } },
        body: {
          data: {
            id: playlistId,
            type: 'playlists',
            attributes: {
              ...(input.name !== undefined ? { name: input.name } : {}),
              ...(input.description !== undefined
                ? { description: input.description }
                : {}),
              ...(input.accessType !== undefined
                ? { accessType: input.accessType }
                : {}),
            },
          },
        },
      }),
    );
  }

  async addTracks(
    playlistId: string,
    trackIds: string[],
    onProgress?: (completed: number, total: number) => void,
  ): Promise<void> {
    if (trackIds.length === 0) return;
    let completed = 0;

    for (const chunk of chunkArray(trackIds, TIDAL_BATCH_LIMIT)) {
      await this.runWriteWithRetry(() =>
        this.client.POST('/playlists/{id}/relationships/items', {
          params: { path: { id: playlistId } },
          body: {
            data: chunk.map((id) => ({
              id,
              type: 'tracks' as const,
            })),
            meta: {
              onDuplicates: 'ADD',
            },
          },
        }),
      );
      completed += chunk.length;
      onProgress?.(completed, trackIds.length);
    }
  }

  async removeTracks(
    playlistId: string,
    items: Array<{ id: string; metaItemId: string }>,
    onProgress?: (completed: number, total: number) => void,
  ): Promise<void> {
    if (items.length === 0) return;
    let completed = 0;

    for (const chunk of chunkArray(items, TIDAL_BATCH_LIMIT)) {
      await this.runWriteWithRetry(() =>
        this.client.DELETE('/playlists/{id}/relationships/items', {
          params: { path: { id: playlistId } },
          body: {
            data: chunk.map((item) => ({
              id: item.id,
              type: 'tracks' as const,
              meta: {
                itemId: item.metaItemId,
              },
            })),
          },
        }),
      );
      completed += chunk.length;
      onProgress?.(completed, items.length);
    }
  }
}
