import type {
  Episode,
  Playlist,
  PlaylistedTrack,
  SimplifiedPlaylist,
  SpotifyApi,
  Track,
  TrackItem,
  UserProfile,
} from '@spotify/web-api-ts-sdk';
import {
  computeSpotifyInsertBefore,
} from './playlistUtils';
import type {
  CreatePlaylistInput,
  ManagedTrackItem,
  PlaylistManagerBackend,
  PlaylistRole,
  PlaylistSummary,
  PlaylistTracksResult,
  SearchTrackResult,
  SearchTracksPage,
  UpdatePlaylistInput,
} from '../types/playlist';

const PLAYLIST_PAGE_LIMIT = 50;
const WRITE_BATCH_SIZE = 100;
const SEARCH_LIMIT_2026 = 10;

function isEpisodeItem(item: TrackItem): item is Episode {
  return item.type === 'episode' || 'show' in item;
}

function decodeHtmlEntities(text: string): string {
  if (!text || !text.includes('&')) return text;
  if (typeof document !== 'undefined') {
    const textarea = document.createElement('textarea');
    textarea.innerHTML = text;
    return textarea.value;
  }
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function toPlaylistSummary(
  playlist: SimplifiedPlaylist | Playlist<TrackItem>,
  currentUserId: string,
): PlaylistSummary {
  const ownerId = playlist.owner?.id ?? '';
  const isOwned = Boolean(currentUserId) && ownerId === currentUserId;
  const isCollaborative = Boolean(playlist.collaborative);

  let role: PlaylistRole = 'followed';
  if (isOwned) {
    role = 'owned';
  } else if (isCollaborative) {
    role = 'collaborative';
  }

  return {
    id: playlist.id,
    uri: playlist.uri,
    name: playlist.name,
    description: decodeHtmlEntities(playlist.description ?? ''),
    public: Boolean(playlist.public),
    collaborative: isCollaborative,
    snapshotId: playlist.snapshot_id ?? '',
    trackCount: playlist.tracks?.total ?? 0,
    ownerId,
    ownerName: playlist.owner?.display_name || ownerId || 'Spotify',
    images: playlist.images ?? [],
    externalUrl:
      playlist.external_urls?.spotify ??
      `https://open.spotify.com/playlist/${playlist.id}`,
    role,
    canEdit: isOwned || isCollaborative,
    canEditDetails: isOwned,
  };
}

function toManagedTrackItem(
  entry: PlaylistedTrack<TrackItem>,
  position: number,
): ManagedTrackItem | null {
  const item = entry.track;
  if (!item) return null;

  if (isEpisodeItem(item)) {
    return {
      rowKey: `${position}:${item.uri}:${entry.added_at ?? ''}`,
      position,
      id: item.id || null,
      uri: item.uri,
      name: item.name || 'Untitled Episode',
      artists: [item.show?.publisher || item.show?.name || 'Podcast'],
      albumName: item.show?.name || 'Podcast Episode',
      albumImage: item.images?.[item.images.length - 1]?.url ?? item.images?.[0]?.url ?? null,
      durationMs: item.duration_ms ?? 0,
      addedAt: entry.added_at ?? '',
      addedById: entry.added_by?.id ?? '',
      explicit: Boolean(item.explicit),
      isLocal: Boolean(entry.is_local),
      isEpisode: true,
      externalUrl: item.external_urls?.spotify ?? null,
      popularity: null,
      releaseDate: item.release_date ?? null,
    };
  }

  const track = item as Track;
  const images = track.album?.images ?? [];
  const thumbnail =
    images.find((img) => img.width && img.width <= 300)?.url ??
    images[images.length - 1]?.url ??
    images[0]?.url ??
    null;

  return {
    rowKey: `${position}:${track.uri}:${entry.added_at ?? ''}`,
    position,
    id: track.id || null,
    uri: track.uri,
    name: track.name || 'Untitled Track',
    artists: (track.artists ?? []).map((artist) => artist.name).filter(Boolean),
    albumName: track.album?.name || 'Unknown Album',
    albumImage: thumbnail,
    durationMs: track.duration_ms ?? 0,
    addedAt: entry.added_at ?? '',
    addedById: entry.added_by?.id ?? '',
    explicit: Boolean(track.explicit),
    isLocal: Boolean(entry.is_local || track.is_local),
    isEpisode: false,
    externalUrl: track.external_urls?.spotify ?? null,
    popularity: typeof track.popularity === 'number' ? track.popularity : null,
    releaseDate: track.album?.release_date ?? null,
    isrc: track.external_ids?.isrc ?? null,
  };
}

function toSearchTrackResult(track: Track): SearchTrackResult {
  const images = track.album?.images ?? [];
  const thumbnail =
    images.find((img) => img.width && img.width <= 300)?.url ??
    images[images.length - 1]?.url ??
    images[0]?.url ??
    null;

  return {
    id: track.id,
    uri: track.uri,
    name: track.name,
    artists: track.artists.map((artist) => artist.name),
    albumName: track.album?.name ?? 'Unknown Album',
    albumImage: thumbnail,
    durationMs: track.duration_ms,
    explicit: track.explicit,
    externalUrl: track.external_urls?.spotify ?? null,
    releaseDate: track.album?.release_date ?? null,
  };
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Live Spotify playlist manager powered directly by the official
 * `@spotify/web-api-ts-sdk` (`SpotifyApi`).
 */
export class SpotifyPlaylistService implements PlaylistManagerBackend {
  readonly mode = 'spotify' as const;
  private readonly sdk: SpotifyApi;
  private cachedUserId = '';

  constructor(sdk: SpotifyApi) {
    this.sdk = sdk;
  }

  async getCurrentUser(): Promise<UserProfile> {
    const profile = await this.sdk.currentUser.profile();
    this.cachedUserId = profile.id;
    return profile;
  }

  async getAllPlaylists(): Promise<PlaylistSummary[]> {
    if (!this.cachedUserId) {
      await this.getCurrentUser();
    }

    const playlists: PlaylistSummary[] = [];
    let offset = 0;

    while (true) {
      const page = await this.sdk.currentUser.playlists.playlists(
        PLAYLIST_PAGE_LIMIT,
        offset,
      );

      for (const item of page.items) {
        if (!item) continue;
        playlists.push(toPlaylistSummary(item, this.cachedUserId));
      }

      if (!page.next || page.items.length < PLAYLIST_PAGE_LIMIT) {
        break;
      }
      offset += page.items.length;
    }

    return playlists;
  }

  async getPlaylistTracks(
    playlistId: string,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<PlaylistTracksResult> {
    const items: ManagedTrackItem[] = [];
    let offset = 0;
    let total = 0;
    let snapshotId = '';

    // Fetch playlist header first for up-to-date snapshot_id
    try {
      const header = await this.sdk.playlists.getPlaylist(
        playlistId,
        undefined,
        'snapshot_id',
      );
      snapshotId = header.snapshot_id ?? '';
    } catch {
      // Proceed to fetch items directly even if lightweight header call fails
    }

    while (true) {
      const page = await this.sdk.playlists.getPlaylistItems(
        playlistId,
        undefined,
        undefined,
        PLAYLIST_PAGE_LIMIT,
        offset,
        ['episode'],
      );

      total = page.total;
      page.items.forEach((entry, idx) => {
        const mapped = toManagedTrackItem(entry, offset + idx);
        if (mapped) {
          items.push(mapped);
        }
      });

      onProgress?.(Math.min(offset + page.items.length, total), total);

      if (!page.next || page.items.length === 0) {
        break;
      }
      offset += page.items.length;
    }

    return { items, snapshotId, total };
  }

  async createPlaylist(
    userId: string,
    input: CreatePlaylistInput,
  ): Promise<PlaylistSummary> {
    const created = await this.sdk.playlists.createPlaylist(userId, {
      name: input.name.trim(),
      description: input.description.trim(),
      public: input.collaborative ? false : input.isPublic,
      collaborative: input.collaborative,
    });
    return toPlaylistSummary(created, this.cachedUserId || userId);
  }

  async updatePlaylistDetails(
    playlistId: string,
    input: UpdatePlaylistInput,
  ): Promise<void> {
    await this.sdk.playlists.changePlaylistDetails(playlistId, {
      name: input.name.trim(),
      description: input.description.trim(),
      public: input.collaborative ? false : input.isPublic,
      collaborative: input.collaborative,
    });
  }

  async unfollowPlaylist(playlistId: string): Promise<void> {
    await this.sdk.currentUser.playlists.unfollow(playlistId);
  }

  async uploadPlaylistCover(
    playlistId: string,
    base64Jpeg: string,
  ): Promise<void> {
    // Use addCustomPlaylistCoverImageFromBase64String to avoid the Node-only
    // `instanceof Buffer` check inside addCustomPlaylistCoverImage.
    await this.sdk.playlists.addCustomPlaylistCoverImageFromBase64String(
      playlistId,
      base64Jpeg,
    );
  }

  async addTracks(
    playlistId: string,
    uris: string[],
    position?: number,
  ): Promise<void> {
    const validUris = uris.filter(
      (uri) => uri.startsWith('spotify:track:') || uri.startsWith('spotify:episode:'),
    );
    if (validUris.length === 0) return;

    const batches = chunkArray(validUris, WRITE_BATCH_SIZE);
    let nextPosition = position;

    for (const batch of batches) {
      await this.sdk.playlists.addItemsToPlaylist(
        playlistId,
        batch,
        nextPosition,
      );
      if (typeof nextPosition === 'number') {
        nextPosition += batch.length;
      }
    }
  }

  async removeTracksByPosition(
    playlistId: string,
    allCurrentItems: ManagedTrackItem[],
    rowKeysToRemove: Set<string>,
    snapshotId?: string,
  ): Promise<void> {
    if (rowKeysToRemove.size === 0) return;

    const toRemove = allCurrentItems.filter((item) =>
      rowKeysToRemove.has(item.rowKey),
    );
    const remaining = allCurrentItems.filter(
      (item) => !rowKeysToRemove.has(item.rowKey),
    );

    const remainingUris = new Set(remaining.map((item) => item.uri));
    const hasPartialDuplicateRemoval = toRemove.some((item) =>
      remainingUris.has(item.uri),
    );

    // Spotify's DELETE /items removes *every* occurrence of each URI in the
    // request body. When the user removes only a duplicate copy while keeping
    // another occurrence of the same URI, replace the playlist with the exact
    // surviving URI sequence so kept copies are preserved in-place.
    if (hasPartialDuplicateRemoval) {
      const hasLocalFiles = remaining.some((item) => item.isLocal);
      if (!hasLocalFiles) {
        await this.replacePlaylistOrder(
          playlistId,
          remaining.map((item) => item.uri),
        );
        return;
      }
    }

    const uniqueUris = Array.from(
      new Set(
        toRemove
          .filter((item) => !item.isLocal)
          .map((item) => item.uri),
      ),
    );

    const batches = chunkArray(uniqueUris, WRITE_BATCH_SIZE);
    for (let index = 0; index < batches.length; index += 1) {
      const batch = batches[index];
      await this.sdk.playlists.removeItemsFromPlaylist(playlistId, {
        tracks: batch.map((uri) => ({ uri })),
        snapshot_id: index === 0 && snapshotId ? snapshotId : undefined,
      });
    }
  }

  async reorderTrack(
    playlistId: string,
    fromIndex: number,
    toIndex: number,
    snapshotId?: string,
  ): Promise<string> {
    const insertBefore = computeSpotifyInsertBefore(fromIndex, toIndex);
    const response = await this.sdk.playlists.updatePlaylistItems(playlistId, {
      range_start: fromIndex,
      range_length: 1,
      insert_before: insertBefore,
      snapshot_id: snapshotId || undefined,
    });
    return response?.snapshot_id ?? '';
  }

  async replacePlaylistOrder(
    playlistId: string,
    orderedUris: string[],
  ): Promise<void> {
    const validUris = orderedUris.filter(
      (uri) => uri.startsWith('spotify:track:') || uri.startsWith('spotify:episode:'),
    );

    const firstBatch = validUris.slice(0, WRITE_BATCH_SIZE);
    await this.sdk.playlists.updatePlaylistItems(playlistId, {
      uris: firstBatch,
    });

    const remainder = validUris.slice(WRITE_BATCH_SIZE);
    if (remainder.length > 0) {
      await this.addTracks(playlistId, remainder);
    }
  }

  async duplicatePlaylist(
    userId: string,
    source: PlaylistSummary,
    items: ManagedTrackItem[],
    newName: string,
  ): Promise<PlaylistSummary> {
    const created = await this.createPlaylist(userId, {
      name: newName,
      description: source.description
        ? `${source.description} (Copy)`
        : `Cloned from "${source.name}"`,
      isPublic: false,
      collaborative: false,
    });

    const copyableUris = items
      .filter((item) => !item.isLocal)
      .map((item) => item.uri);

    if (copyableUris.length > 0) {
      await this.addTracks(created.id, copyableUris);
    }

    return {
      ...created,
      trackCount: copyableUris.length,
    };
  }

  async searchTracks(query: string, offset = 0): Promise<SearchTracksPage> {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        items: [],
        total: 0,
        offset: 0,
        limit: SEARCH_LIMIT_2026,
        hasMore: false,
      };
    }

    const result = await this.sdk.search(
      trimmed,
      ['track'],
      undefined,
      SEARCH_LIMIT_2026,
      offset,
    );

    const page = result.tracks;
    const mapped = page.items.map(toSearchTrackResult);
    return {
      items: mapped,
      total: page.total,
      offset: page.offset,
      limit: page.limit,
      hasMore: Boolean(page.next) && page.offset + mapped.length < page.total,
    };
  }
}
