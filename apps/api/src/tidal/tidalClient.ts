import type {
  HydratedTidalTrack,
  RemoteTidalTrackSnapshot,
  TidalAccessType,
  TidalPlaylistSummary,
  TidalUserProfile,
  TidalWritableAccessType,
} from '@seiri/shared';
import type { TidalAuthManager } from './tidalAuth.ts';
import {
  buildIncludedIndex,
  extractCursorFromNextLink,
  resolvePlaylistFromJsonApi,
  resolveTrackFromJsonApi,
  toTidalPlaylistUrl,
  type JsonApiResourceObject,
} from './tidalJsonApi.ts';

const TIDAL_OPENAPI_BASE = 'https://openapi.tidal.com/v2';
export const TIDAL_BATCH_LIMIT = 20;

export class TidalBackendApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    message: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'TidalBackendApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface TidalApiGateway {
  getCurrentUser(): Promise<TidalUserProfile>;
  getCountryCode(): string;
  getAllPlaylists(countryCode?: string): Promise<TidalPlaylistSummary[]>;
  getPlaylist(
    playlistId: string,
    countryCode?: string,
  ): Promise<TidalPlaylistSummary | null>;
  getPlaylistTracks(
    playlistId: string,
    countryCode?: string,
  ): Promise<RemoteTidalTrackSnapshot[]>;
  getTracksByIds(
    ids: string[],
    countryCode?: string,
  ): Promise<Map<string, HydratedTidalTrack>>;
  lookupTracksByIsrc(
    isrcs: string[],
    countryCode?: string,
  ): Promise<Map<string, HydratedTidalTrack[]>>;
  searchTracks(
    query: string,
    countryCode?: string,
    limit?: number,
  ): Promise<HydratedTidalTrack[]>;
  createPlaylist(input: {
    name: string;
    description?: string;
    accessType?: TidalWritableAccessType;
  }): Promise<TidalPlaylistSummary>;
  updatePlaylistDetails(
    playlistId: string,
    input: {
      name?: string;
      description?: string;
      accessType?: TidalWritableAccessType;
    },
  ): Promise<void>;
  addTracks(playlistId: string, trackIds: string[]): Promise<void>;
  removeTracks(
    playlistId: string,
    items: Array<{ id: string; metaItemId: string }>,
  ): Promise<void>;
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
  parsed: Record<string, unknown> | null,
  status: number,
  statusText: string,
): string {
  if (parsed && Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    const first = parsed.errors[0] as {
      detail?: string;
      title?: string;
      code?: string;
    };
    if (first?.detail) return first.detail;
    if (first?.title) return first.title;
    if (first?.code) return `TIDAL error ${first.code}`;
  }
  return statusText || `TIDAL API request failed (${status})`;
}

interface JsonApiDoc<T = unknown> {
  data?: T;
  included?: JsonApiResourceObject[];
  links?: { next?: string | null };
  errors?: Array<{ detail?: string; title?: string; code?: string }>;
}

/**
 * Server-side TIDAL OpenAPI v2 JSON:API client with 20-item pagination,
 * 20-ISRC batched lookups, and retry with backoff.
 */
export class OfficialTidalClient implements TidalApiGateway {
  private readonly auth: TidalAuthManager;
  private readonly fetchImpl: typeof fetch;
  private readonly retryDelaysMs: number[];
  private cachedCountryCode = 'US';

  constructor(
    auth: TidalAuthManager,
    fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
    retryDelaysMs: number[] = [600, 1500, 3000],
  ) {
    this.auth = auth;
    this.fetchImpl = fetchImpl;
    this.retryDelaysMs = retryDelaysMs;
  }

  getCountryCode(): string {
    return this.auth.getStatus().user?.countryCode || this.cachedCountryCode;
  }

  private async requestJsonApi<T>(
    pathWithQuery: string,
    init: RequestInit = {},
    allowRetry = true,
  ): Promise<{ status: number; body: JsonApiDoc<T> }> {
    const token = await this.auth.getValidAccessToken();
    const url = pathWithQuery.startsWith('http')
      ? pathWithQuery
      : `${TIDAL_OPENAPI_BASE}${pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`}`;
    const maxAttempts = allowRetry ? this.retryDelaysMs.length + 1 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const response = await this.fetchImpl(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.api+json',
          ...(init.body
            ? { 'Content-Type': 'application/vnd.api+json' }
            : {}),
          ...(init.headers ?? {}),
        },
      });

      if (response.status === 204) {
        return { status: 204, body: {} };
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
        return { status: response.status, body: (parsed ?? {}) as JsonApiDoc<T> };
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
        allowRetry &&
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

      throw new TidalBackendApiError(
        response.status,
        extractTidalErrorMessage(parsed, response.status, response.statusText),
        retryAfterSeconds,
      );
    }

    throw new TidalBackendApiError(500, 'TIDAL API request failed.');
  }

  async getCurrentUser(): Promise<TidalUserProfile> {
    const { body } = await this.requestJsonApi<{
      id: string;
      attributes?: { username?: string; country?: string; email?: string };
    }>('/users/me');

    if (!body.data) {
      throw new TidalBackendApiError(500, 'TIDAL did not return user profile.');
    }

    const cc = body.data.attributes?.country?.trim().toUpperCase() || 'US';
    this.cachedCountryCode = cc;
    return {
      id: body.data.id,
      username: body.data.attributes?.username || body.data.id,
      countryCode: cc,
      ...(body.data.attributes?.email
        ? { email: body.data.attributes.email }
        : {}),
    };
  }

  async getAllPlaylists(countryCode?: string): Promise<TidalPlaylistSummary[]> {
    const cc = countryCode || this.getCountryCode();
    const results: TidalPlaylistSummary[] = [];
    let cursor: string | undefined;
    const seenCursors = new Set<string>();

    do {
      const params = new URLSearchParams({
        countryCode: cc,
        'filter[owners.id]': 'me',
        include: 'coverArt',
        sort: '-lastModifiedAt',
      });
      if (cursor) params.set('page[cursor]', cursor);

      const { body } = await this.requestJsonApi<JsonApiResourceObject[]>(
        `/playlists?${params.toString()}`,
      );

      const includedIndex = buildIncludedIndex(body.included);
      for (const pl of body.data ?? []) {
        results.push(resolvePlaylistFromJsonApi(pl, includedIndex));
      }

      const nextCursor = extractCursorFromNextLink(body.links?.next);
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
    const cc = countryCode || this.getCountryCode();
    const params = new URLSearchParams({
      countryCode: cc,
      include: 'coverArt',
    });
    try {
      const { body } = await this.requestJsonApi<JsonApiResourceObject>(
        `/playlists/${encodeURIComponent(playlistId)}?${params.toString()}`,
      );
      if (!body.data) return null;
      return resolvePlaylistFromJsonApi(
        body.data,
        buildIncludedIndex(body.included),
      );
    } catch (err) {
      if (err instanceof TidalBackendApiError && err.status === 404) {
        return null;
      }
      throw err;
    }
  }

  async getPlaylistTracks(
    playlistId: string,
    countryCode?: string,
  ): Promise<RemoteTidalTrackSnapshot[]> {
    const cc = countryCode || this.getCountryCode();
    const orderedRefs: Array<{
      id: string;
      metaItemId?: string;
      addedAt?: string;
    }> = [];
    const fallbackTracksById = new Map<string, HydratedTidalTrack>();
    let cursor: string | undefined;
    const seenCursors = new Set<string>();

    do {
      const params = new URLSearchParams({
        countryCode: cc,
        include: 'items',
      });
      if (cursor) params.set('page[cursor]', cursor);

      const { body } = await this.requestJsonApi<
        Array<{
          id: string;
          type: string;
          meta?: { itemId?: string; addedAt?: string };
        }>
      >(
        `/playlists/${encodeURIComponent(playlistId)}/relationships/items?${params.toString()}`,
      );

      const includedIndex = buildIncludedIndex(body.included);
      for (const item of body.data ?? []) {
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

      const nextCursor = extractCursorFromNextLink(body.links?.next);
      if (nextCursor && !seenCursors.has(nextCursor)) {
        seenCursors.add(nextCursor);
        cursor = nextCursor;
      } else {
        cursor = undefined;
      }
    } while (cursor);

    if (orderedRefs.length === 0) return [];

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

  private async fetchTracksBatch(
    filterKey: 'filter[id]' | 'filter[isrc]',
    values: string[],
    countryCode: string,
  ): Promise<{
    data: JsonApiResourceObject[];
    included: JsonApiResourceObject[];
  }> {
    const buildParams = (include: string) => {
      const params = new URLSearchParams({
        countryCode,
        include,
      });
      for (const v of values) {
        params.append(filterKey, v);
      }
      return params.toString();
    };

    try {
      const { body } = await this.requestJsonApi<JsonApiResourceObject[]>(
        `/tracks?${buildParams('artists,albums,albums.coverArt')}`,
      );
      return {
        data: body.data ?? [],
        included: body.included ?? [],
      };
    } catch (err) {
      if (err instanceof TidalBackendApiError && err.status === 400) {
        const { body } = await this.requestJsonApi<JsonApiResourceObject[]>(
          `/tracks?${buildParams('artists,albums')}`,
        );
        return {
          data: body.data ?? [],
          included: body.included ?? [],
        };
      }
      throw err;
    }
  }

  async getTracksByIds(
    ids: string[],
    countryCode?: string,
  ): Promise<Map<string, HydratedTidalTrack>> {
    const cc = countryCode || this.getCountryCode();
    const uniqueIds = Array.from(
      new Set(ids.map((id) => id.trim()).filter(Boolean)),
    );
    const results = new Map<string, HydratedTidalTrack>();
    if (uniqueIds.length === 0) return results;

    for (const chunk of chunkArray(uniqueIds, TIDAL_BATCH_LIMIT)) {
      const doc = await this.fetchTracksBatch('filter[id]', chunk, cc);
      const includedIndex = buildIncludedIndex(doc.included);
      for (const trackObj of doc.data) {
        const resolved = resolveTrackFromJsonApi(trackObj, includedIndex);
        results.set(resolved.id, resolved);
      }
    }

    return results;
  }

  async lookupTracksByIsrc(
    isrcs: string[],
    countryCode?: string,
  ): Promise<Map<string, HydratedTidalTrack[]>> {
    const cc = countryCode || this.getCountryCode();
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
      const doc = await this.fetchTracksBatch('filter[isrc]', chunk, cc);
      const includedIndex = buildIncludedIndex(doc.included);
      for (const trackObj of doc.data) {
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

  async searchTracks(
    query: string,
    countryCode?: string,
    limit = 10,
  ): Promise<HydratedTidalTrack[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const cc = countryCode || this.getCountryCode();

    const buildSearchUrl = (include: string) => {
      const params = new URLSearchParams({
        'filter[query]': trimmed,
        countryCode: cc,
        include,
      });
      return `/searchResults?${params.toString()}`;
    };

    let body: JsonApiDoc<JsonApiResourceObject[]>;
    try {
      ({ body } = await this.requestJsonApi<JsonApiResourceObject[]>(
        buildSearchUrl('tracks,tracks.artists,tracks.albums'),
      ));
    } catch (err) {
      if (err instanceof TidalBackendApiError && err.status === 400) {
        ({ body } = await this.requestJsonApi<JsonApiResourceObject[]>(
          buildSearchUrl('tracks'),
        ));
      } else {
        throw err;
      }
    }

    const searchDoc = body.data?.[0] ?? null;
    const includedIndex = buildIncludedIndex(body.included);
    const trackRefs = searchDoc?.relationships?.tracks?.data;
    const orderedIds = Array.isArray(trackRefs)
      ? trackRefs.map((ref) => ref.id).slice(0, limit)
      : [];

    if (orderedIds.length === 0) {
      const fallback: HydratedTidalTrack[] = [];
      for (const res of includedIndex.values()) {
        if (res.type === 'tracks') {
          fallback.push(resolveTrackFromJsonApi(res, includedIndex));
        }
      }
      return fallback.slice(0, limit);
    }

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
    const { body } = await this.requestJsonApi<{
      id: string;
      attributes?: {
        name?: string;
        description?: string;
        accessType?: TidalAccessType;
        numberOfItems?: number;
        lastModifiedAt?: string;
      };
    }>('/playlists', {
      method: 'POST',
      body: JSON.stringify({
        data: {
          type: 'playlists',
          attributes: {
            name: input.name.trim() || 'Untitled Playlist',
            description: input.description ?? '',
            accessType: input.accessType ?? 'UNLISTED',
          },
        },
      }),
    });

    const created = body.data;
    if (!created?.id) {
      throw new TidalBackendApiError(
        500,
        'TIDAL did not return the created playlist.',
      );
    }

    return {
      id: created.id,
      name: created.attributes?.name ?? input.name,
      description: created.attributes?.description ?? input.description ?? '',
      accessType:
        created.attributes?.accessType ?? input.accessType ?? 'UNLISTED',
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
    await this.requestJsonApi(
      `/playlists/${encodeURIComponent(playlistId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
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
        }),
      },
    );
  }

  async addTracks(playlistId: string, trackIds: string[]): Promise<void> {
    if (trackIds.length === 0) return;
    for (const chunk of chunkArray(trackIds, TIDAL_BATCH_LIMIT)) {
      await this.requestJsonApi(
        `/playlists/${encodeURIComponent(playlistId)}/relationships/items`,
        {
          method: 'POST',
          body: JSON.stringify({
            data: chunk.map((id) => ({ id, type: 'tracks' })),
            meta: { onDuplicates: 'ADD' },
          }),
        },
      );
    }
  }

  async removeTracks(
    playlistId: string,
    items: Array<{ id: string; metaItemId: string }>,
  ): Promise<void> {
    if (items.length === 0) return;
    for (const chunk of chunkArray(items, TIDAL_BATCH_LIMIT)) {
      await this.requestJsonApi(
        `/playlists/${encodeURIComponent(playlistId)}/relationships/items`,
        {
          method: 'DELETE',
          body: JSON.stringify({
            data: chunk.map((item) => ({
              id: item.id,
              type: 'tracks',
              meta: { itemId: item.metaItemId },
            })),
          }),
        },
      );
    }
  }
}
