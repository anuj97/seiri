import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CanonicalTrack,
  CanonicalTrackInput,
  CreateLocalPlaylistInput,
  HydratedLocalPlaylist,
  HydratedLocalTrackEntry,
  LocalPlaylist,
  LocalPlaylistEntry,
  LocalPlaylistSummary,
  ProviderSyncState,
  SpotifyPlaylistLink,
  SpotifyTrackBinding,
  SyncCheckpoint,
  SyncProvider,
  TidalPlaylistLink,
  TidalTrackBinding,
  UpdateLocalPlaylistInput,
  YouTubePlaylistLink,
  YouTubeTrackBinding,
} from '@seiri/shared';
import { normalizeYouTubeMusicUrl } from '../matching/metadataNormalizer.ts';

export interface StoredYouTubeAuth {
  tokens: {
    access_token?: string | null;
    refresh_token?: string | null;
    scope?: string;
    token_type?: string | null;
    expiry_date?: number | null;
  };
  channelId?: string;
  channelTitle?: string;
  channelThumbnail?: string;
  updatedAt: string;
}

export interface StoreSnapshot {
  tracks: Record<string, CanonicalTrack>;
  playlists: Record<string, LocalPlaylist>;
  checkpoints: Record<string, SyncCheckpoint>;
  youtubeAuth?: StoredYouTubeAuth | null;
}

export interface StoreDirtyFlags {
  tracks: boolean;
  playlists: boolean;
  checkpoints: boolean;
  youtubeAuth: boolean;
}

export interface LocalLibraryStoreMemoryOptions {
  mode: 'memory';
  initialState?: Partial<StoreSnapshot>;
}

function normalizeLookupKey(title: string, primaryArtist: string): string {
  const norm = (value: string) =>
    value
      .toLowerCase()
      .replace(/\s*\((remaster(ed)?|deluxe|feat\.?[^)]*|radio edit|official[^)]*)[^)]*\)/gi, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  return `${norm(title)}::${norm(primaryArtist)}`;
}

function writeJsonAtomic(filePath: string, data: unknown, mode?: number): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), {
    encoding: 'utf8',
    mode,
  });
  fs.renameSync(tmpPath, filePath);
}

function readJsonIfExists<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export class LocalLibraryStore {
  readonly dataDir: string;
  private readonly memoryOnly: boolean;
  private readonly tracksPath: string;
  private readonly playlistsPath: string;
  private readonly checkpointsPath: string;
  private readonly youtubeAuthPath: string;

  private state: StoreSnapshot;
  private dirty: StoreDirtyFlags = {
    tracks: false,
    playlists: false,
    checkpoints: false,
    youtubeAuth: false,
  };
  private spotifyUriIndex = new Map<string, string>();
  private isrcIndex = new Map<string, string>();
  private youtubeVideoIndex = new Map<string, string>();
  private tidalTrackIdIndex = new Map<string, string>();
  private titleArtistIndex = new Map<string, string>();

  constructor(dataDirOrOptions: string | LocalLibraryStoreMemoryOptions) {
    if (typeof dataDirOrOptions === 'string') {
      this.memoryOnly = false;
      this.dataDir = dataDirOrOptions;
      this.tracksPath = path.join(dataDirOrOptions, 'tracks.json');
      this.playlistsPath = path.join(dataDirOrOptions, 'playlists.json');
      this.checkpointsPath = path.join(dataDirOrOptions, 'checkpoints.json');
      this.youtubeAuthPath = path.join(dataDirOrOptions, 'youtube-auth.json');

      this.state = {
        tracks: readJsonIfExists<Record<string, CanonicalTrack>>(
          this.tracksPath,
          {},
        ),
        playlists: readJsonIfExists<Record<string, LocalPlaylist>>(
          this.playlistsPath,
          {},
        ),
        checkpoints: readJsonIfExists<Record<string, SyncCheckpoint>>(
          this.checkpointsPath,
          {},
        ),
      };
    } else {
      this.memoryOnly = true;
      this.dataDir = '';
      this.tracksPath = '';
      this.playlistsPath = '';
      this.checkpointsPath = '';
      this.youtubeAuthPath = '';
      this.state = {
        tracks: { ...(dataDirOrOptions.initialState?.tracks ?? {}) },
        playlists: { ...(dataDirOrOptions.initialState?.playlists ?? {}) },
        checkpoints: { ...(dataDirOrOptions.initialState?.checkpoints ?? {}) },
        youtubeAuth: dataDirOrOptions.initialState?.youtubeAuth ?? null,
      };
    }
    this.normalizeStoredYouTubeUrls();
    this.rebuildIndexes();
  }

  getSnapshot(): StoreSnapshot {
    return {
      tracks: this.state.tracks,
      playlists: this.state.playlists,
      checkpoints: this.state.checkpoints,
      youtubeAuth: this.state.youtubeAuth ?? null,
    };
  }

  consumeDirtyFlags(): StoreDirtyFlags {
    const current = { ...this.dirty };
    this.dirty = {
      tracks: false,
      playlists: false,
      checkpoints: false,
      youtubeAuth: false,
    };
    return current;
  }

  private normalizeStoredYouTubeUrls(): void {
    let tracksChanged = false;
    for (const track of Object.values(this.state.tracks)) {
      if (track.youtube?.externalUrl) {
        const nextUrl = normalizeYouTubeMusicUrl(track.youtube.externalUrl);
        if (nextUrl !== track.youtube.externalUrl) {
          track.youtube = { ...track.youtube, externalUrl: nextUrl };
          tracksChanged = true;
        }
      }
    }

    let playlistsChanged = false;
    for (const playlist of Object.values(this.state.playlists)) {
      if (playlist.links.youtube?.externalUrl) {
        const nextUrl = normalizeYouTubeMusicUrl(
          playlist.links.youtube.externalUrl,
        );
        if (nextUrl !== playlist.links.youtube.externalUrl) {
          playlist.links = {
            ...playlist.links,
            youtube: { ...playlist.links.youtube, externalUrl: nextUrl },
          };
          playlistsChanged = true;
        }
      }
    }

    if (tracksChanged) this.persistTracks();
    if (playlistsChanged) this.persistPlaylists();
  }

  private rebuildIndexes(): void {
    this.spotifyUriIndex.clear();
    this.isrcIndex.clear();
    this.youtubeVideoIndex.clear();
    this.tidalTrackIdIndex.clear();
    this.titleArtistIndex.clear();

    for (const track of Object.values(this.state.tracks)) {
      this.indexTrack(track);
    }
  }

  private indexTrack(track: CanonicalTrack): void {
    if (track.spotify?.uri) {
      this.spotifyUriIndex.set(track.spotify.uri, track.id);
    }
    if (track.isrc) {
      this.isrcIndex.set(track.isrc.toUpperCase(), track.id);
    }
    if (track.youtube?.videoId) {
      this.youtubeVideoIndex.set(track.youtube.videoId, track.id);
    }
    if (track.tidal?.id) {
      this.tidalTrackIdIndex.set(track.tidal.id, track.id);
    }
    const primaryArtist = track.artists[0] ?? '';
    if (track.title && primaryArtist) {
      const key = normalizeLookupKey(track.title, primaryArtist);
      if (key !== '::' && !this.titleArtistIndex.has(key)) {
        this.titleArtistIndex.set(key, track.id);
      }
    }
  }

  private persistTracks(): void {
    this.dirty.tracks = true;
    if (!this.memoryOnly) {
      writeJsonAtomic(this.tracksPath, this.state.tracks);
    }
  }

  private persistPlaylists(): void {
    this.dirty.playlists = true;
    if (!this.memoryOnly) {
      writeJsonAtomic(this.playlistsPath, this.state.playlists);
    }
  }

  private persistCheckpoints(): void {
    this.dirty.checkpoints = true;
    if (!this.memoryOnly) {
      writeJsonAtomic(this.checkpointsPath, this.state.checkpoints);
    }
  }

  // ---- YouTube OAuth Token Storage (strictly 0600 local file or server-only Firestore) ----

  getYouTubeAuth(): StoredYouTubeAuth | null {
    if (this.memoryOnly) {
      return this.state.youtubeAuth ?? null;
    }
    return readJsonIfExists<StoredYouTubeAuth | null>(
      this.youtubeAuthPath,
      null,
    );
  }

  saveYouTubeAuth(auth: StoredYouTubeAuth): void {
    this.dirty.youtubeAuth = true;
    if (this.memoryOnly) {
      this.state.youtubeAuth = auth;
      return;
    }
    writeJsonAtomic(this.youtubeAuthPath, auth, 0o600);
  }

  clearYouTubeAuth(): void {
    this.dirty.youtubeAuth = true;
    if (this.memoryOnly) {
      this.state.youtubeAuth = null;
      return;
    }
    if (fs.existsSync(this.youtubeAuthPath)) {
      fs.unlinkSync(this.youtubeAuthPath);
    }
  }

  // ---- Canonical Track Registry ----

  getTrack(trackId: string): CanonicalTrack | null {
    return this.state.tracks[trackId] ?? null;
  }

  getAllTracks(): CanonicalTrack[] {
    return Object.values(this.state.tracks);
  }

  findTrackBySpotifyUri(uri: string): CanonicalTrack | null {
    const id = this.spotifyUriIndex.get(uri);
    return id ? (this.state.tracks[id] ?? null) : null;
  }

  findTrackByIsrc(isrc: string): CanonicalTrack | null {
    const id = this.isrcIndex.get(isrc.toUpperCase());
    return id ? (this.state.tracks[id] ?? null) : null;
  }

  findTrackByYouTubeVideoId(videoId: string): CanonicalTrack | null {
    const id = this.youtubeVideoIndex.get(videoId);
    return id ? (this.state.tracks[id] ?? null) : null;
  }

  findTrackByTidalId(tidalId: string): CanonicalTrack | null {
    const id = this.tidalTrackIdIndex.get(tidalId);
    return id ? (this.state.tracks[id] ?? null) : null;
  }

  findTrackByTitleAndArtist(
    title: string,
    primaryArtist: string,
  ): CanonicalTrack | null {
    const key = normalizeLookupKey(title, primaryArtist);
    const id = this.titleArtistIndex.get(key);
    return id ? (this.state.tracks[id] ?? null) : null;
  }

  /**
   * Upserts a canonical track using deterministic identity precedence:
   * 1) Spotify URI, 2) TIDAL track ID, 3) YouTube videoId, 4) ISRC, 5) normalized title+artist (when binding missing).
   */
  upsertTrack(input: CanonicalTrackInput): CanonicalTrack {
    const now = new Date().toISOString();
    let existing: CanonicalTrack | null = null;

    if (input.spotify?.uri) {
      existing = this.findTrackBySpotifyUri(input.spotify.uri);
    }
    if (!existing && input.tidal?.id) {
      existing = this.findTrackByTidalId(input.tidal.id);
    }
    if (!existing && input.youtube?.videoId) {
      existing = this.findTrackByYouTubeVideoId(input.youtube.videoId);
    }
    if (!existing && input.isrc) {
      existing = this.findTrackByIsrc(input.isrc);
    }
    if (!existing && input.artists[0]) {
      const candidate = this.findTrackByTitleAndArtist(
        input.title,
        input.artists[0],
      );
      // Only auto-merge by title+artist if durations are compatible (or unknown)
      // and it won't overwrite a different existing binding on the same provider.
      if (candidate) {
        const durationCompatible =
          !input.durationMs ||
          !candidate.durationMs ||
          Math.abs(input.durationMs - candidate.durationMs) <= 8_000;
        const spotifyConflict =
          Boolean(input.spotify?.uri) &&
          Boolean(candidate.spotify?.uri) &&
          input.spotify?.uri !== candidate.spotify?.uri;
        const youtubeConflict =
          Boolean(input.youtube?.videoId) &&
          Boolean(candidate.youtube?.videoId) &&
          input.youtube?.videoId !== candidate.youtube?.videoId;
        const tidalConflict =
          Boolean(input.tidal?.id) &&
          Boolean(candidate.tidal?.id) &&
          input.tidal?.id !== candidate.tidal?.id;

        if (
          durationCompatible &&
          !spotifyConflict &&
          !youtubeConflict &&
          !tidalConflict
        ) {
          existing = candidate;
        }
      }
    }

    if (existing) {
      const updated: CanonicalTrack = {
        ...existing,
        title: input.title || existing.title,
        artists:
          input.artists.length > 0 ? input.artists : existing.artists,
        album: input.album || existing.album,
        durationMs: input.durationMs || existing.durationMs,
        artworkUrl: input.artworkUrl ?? existing.artworkUrl,
        explicit: input.explicit ?? existing.explicit,
        isrc: input.isrc ?? existing.isrc,
        releaseDate: input.releaseDate ?? existing.releaseDate,
        spotify: input.spotify
          ? {
              ...input.spotify,
              matchedAt: input.spotify.matchedAt ?? now,
            }
          : existing.spotify,
        youtube: input.youtube
          ? {
              ...input.youtube,
              matchedAt: input.youtube.matchedAt ?? now,
            }
          : existing.youtube,
        tidal: input.tidal
          ? {
              ...input.tidal,
              matchedAt: input.tidal.matchedAt ?? now,
            }
          : existing.tidal,
        updatedAt: now,
      };
      this.state.tracks[updated.id] = updated;
      this.indexTrack(updated);
      this.persistTracks();
      return updated;
    }

    const created: CanonicalTrack = {
      id: `trk_${crypto.randomUUID()}`,
      title: input.title.trim() || 'Untitled Track',
      artists:
        input.artists.length > 0 ? input.artists : ['Unknown Artist'],
      album: input.album?.trim() || '',
      durationMs: input.durationMs ?? 0,
      artworkUrl: input.artworkUrl ?? null,
      explicit: Boolean(input.explicit),
      isrc: input.isrc ?? null,
      releaseDate: input.releaseDate ?? null,
      spotify: input.spotify
        ? { ...input.spotify, matchedAt: input.spotify.matchedAt ?? now }
        : undefined,
      youtube: input.youtube
        ? { ...input.youtube, matchedAt: input.youtube.matchedAt ?? now }
        : undefined,
      tidal: input.tidal
        ? { ...input.tidal, matchedAt: input.tidal.matchedAt ?? now }
        : undefined,
      createdAt: now,
      updatedAt: now,
    };

    this.state.tracks[created.id] = created;
    this.indexTrack(created);
    this.persistTracks();
    return created;
  }

  bindYouTubeToTrack(
    trackId: string,
    binding: Omit<YouTubeTrackBinding, 'matchedAt'> & { matchedAt?: string },
  ): CanonicalTrack | null {
    const existing = this.state.tracks[trackId];
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: CanonicalTrack = {
      ...existing,
      youtube: {
        ...binding,
        matchedAt: binding.matchedAt ?? now,
      },
      updatedAt: now,
    };
    this.state.tracks[trackId] = updated;
    this.rebuildIndexes();
    this.persistTracks();
    return updated;
  }

  bindSpotifyToTrack(
    trackId: string,
    binding: Omit<SpotifyTrackBinding, 'matchedAt'> & { matchedAt?: string },
    metadataPatch?: {
      isrc?: string | null;
      album?: string;
      artworkUrl?: string | null;
      durationMs?: number;
      artists?: string[];
      title?: string;
    },
  ): CanonicalTrack | null {
    const existing = this.state.tracks[trackId];
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: CanonicalTrack = {
      ...existing,
      title: metadataPatch?.title || existing.title,
      artists:
        metadataPatch?.artists && metadataPatch.artists.length > 0
          ? metadataPatch.artists
          : existing.artists,
      album: metadataPatch?.album || existing.album,
      artworkUrl: metadataPatch?.artworkUrl ?? existing.artworkUrl,
      durationMs: metadataPatch?.durationMs || existing.durationMs,
      isrc: metadataPatch?.isrc ?? existing.isrc,
      spotify: {
        ...binding,
        matchedAt: binding.matchedAt ?? now,
      },
      updatedAt: now,
    };
    this.state.tracks[trackId] = updated;
    this.rebuildIndexes();
    this.persistTracks();
    return updated;
  }

  bindTidalToTrack(
    trackId: string,
    binding: Omit<TidalTrackBinding, 'matchedAt'> & { matchedAt?: string },
    metadataPatch?: {
      isrc?: string | null;
      album?: string;
      artworkUrl?: string | null;
      durationMs?: number;
      artists?: string[];
      title?: string;
    },
  ): CanonicalTrack | null {
    const existing = this.state.tracks[trackId];
    if (!existing) return null;
    const now = new Date().toISOString();
    const updated: CanonicalTrack = {
      ...existing,
      title: metadataPatch?.title || existing.title,
      artists:
        metadataPatch?.artists && metadataPatch.artists.length > 0
          ? metadataPatch.artists
          : existing.artists,
      album: metadataPatch?.album || existing.album,
      artworkUrl: metadataPatch?.artworkUrl ?? existing.artworkUrl,
      durationMs: metadataPatch?.durationMs || existing.durationMs,
      isrc: metadataPatch?.isrc ?? existing.isrc,
      tidal: {
        ...binding,
        matchedAt: binding.matchedAt ?? now,
      },
      updatedAt: now,
    };
    this.state.tracks[trackId] = updated;
    this.rebuildIndexes();
    this.persistTracks();
    return updated;
  }

  // ---- Local Canonical Playlists ----

  private computeSyncState(
    playlist: LocalPlaylist,
    provider: SyncProvider,
  ): ProviderSyncState {
    const checkpoint = this.getCheckpoint(playlist.id, provider);
    if (checkpoint) return 'paused-quota';

    const link = playlist.links[provider];
    if (!link) return 'unlinked';

    if (link.lastSyncedRevision >= playlist.revision) {
      return 'in-sync';
    }
    return 'local-ahead';
  }

  toSummary(playlist: LocalPlaylist): LocalPlaylistSummary {
    const spotifySyncState = this.computeSyncState(playlist, 'spotify');
    const youtubeSyncState = this.computeSyncState(playlist, 'youtube');
    const tidalSyncState = this.computeSyncState(playlist, 'tidal');
    const firstTrackArt =
      playlist.items
        .map((entry) => this.state.tracks[entry.trackId]?.artworkUrl)
        .find(Boolean) ?? null;

    return {
      id: playlist.id,
      name: playlist.name,
      description: playlist.description,
      visibility: playlist.visibility,
      coverImageUrl: playlist.coverImageUrl ?? firstTrackArt,
      revision: playlist.revision,
      trackCount: playlist.items.length,
      links: playlist.links,
      spotifySyncState,
      youtubeSyncState,
      tidalSyncState,
      hasPausedCheckpoint:
        spotifySyncState === 'paused-quota' ||
        youtubeSyncState === 'paused-quota' ||
        tidalSyncState === 'paused-quota',
      createdAt: playlist.createdAt,
      updatedAt: playlist.updatedAt,
    };
  }

  listPlaylists(): LocalPlaylistSummary[] {
    return Object.values(this.state.playlists)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map((pl) => this.toSummary(pl));
  }

  getPlaylist(playlistId: string): LocalPlaylist | null {
    return this.state.playlists[playlistId] ?? null;
  }

  findPlaylistBySpotifyId(spotifyPlaylistId: string): LocalPlaylist | null {
    return (
      Object.values(this.state.playlists).find(
        (pl) => pl.links.spotify?.playlistId === spotifyPlaylistId,
      ) ?? null
    );
  }

  findPlaylistByYouTubeId(youtubePlaylistId: string): LocalPlaylist | null {
    return (
      Object.values(this.state.playlists).find(
        (pl) => pl.links.youtube?.playlistId === youtubePlaylistId,
      ) ?? null
    );
  }

  findPlaylistByTidalId(tidalPlaylistId: string): LocalPlaylist | null {
    return (
      Object.values(this.state.playlists).find(
        (pl) => pl.links.tidal?.playlistId === tidalPlaylistId,
      ) ?? null
    );
  }

  hydratePlaylist(playlistId: string): HydratedLocalPlaylist | null {
    const playlist = this.state.playlists[playlistId];
    if (!playlist) return null;

    const hydratedItems: HydratedLocalTrackEntry[] = [];
    let totalDurationMs = 0;

    playlist.items.forEach((entry, idx) => {
      const track = this.state.tracks[entry.trackId];
      if (!track) return;
      totalDurationMs += track.durationMs;
      hydratedItems.push({
        ...entry,
        position: idx,
        track,
      });
    });

    const fallbackArt =
      hydratedItems.find((item) => item.track.artworkUrl)?.track.artworkUrl ??
      null;

    return {
      ...playlist,
      coverImageUrl: playlist.coverImageUrl ?? fallbackArt,
      hydratedItems,
      totalDurationMs,
    };
  }

  createPlaylist(input: CreateLocalPlaylistInput): LocalPlaylist {
    const now = new Date().toISOString();
    const created: LocalPlaylist = {
      id: `pl_${crypto.randomUUID()}`,
      name: input.name.trim() || 'Untitled Playlist',
      description: (input.description ?? '').trim(),
      visibility: input.visibility ?? 'private',
      coverImageUrl: input.coverImageUrl ?? null,
      revision: 1,
      items: [],
      links: {},
      createdAt: now,
      updatedAt: now,
    };
    this.state.playlists[created.id] = created;
    this.persistPlaylists();
    return created;
  }

  updatePlaylist(
    playlistId: string,
    input: UpdateLocalPlaylistInput,
  ): LocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    const updated: LocalPlaylist = {
      ...existing,
      name:
        input.name !== undefined
          ? input.name.trim() || existing.name
          : existing.name,
      description:
        input.description !== undefined
          ? input.description.trim()
          : existing.description,
      visibility: input.visibility ?? existing.visibility,
      coverImageUrl:
        input.coverImageUrl !== undefined
          ? input.coverImageUrl
          : existing.coverImageUrl,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    this.state.playlists[playlistId] = updated;
    this.persistPlaylists();
    return updated;
  }

  deletePlaylist(playlistId: string): boolean {
    if (!this.state.playlists[playlistId]) return false;
    delete this.state.playlists[playlistId];
    this.clearCheckpoint(playlistId, 'spotify');
    this.clearCheckpoint(playlistId, 'youtube');
    this.clearCheckpoint(playlistId, 'tidal');
    this.persistPlaylists();
    return true;
  }

  addTracksToPlaylist(
    playlistId: string,
    inputs: CanonicalTrackInput[],
    position?: number,
  ): HydratedLocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    const now = new Date().toISOString();
    const newEntries: LocalPlaylistEntry[] = inputs.map((input) => {
      const track = this.upsertTrack(input);
      return {
        entryId: `ent_${crypto.randomUUID()}`,
        trackId: track.id,
        addedAt: now,
      };
    });

    const nextItems = [...existing.items];
    if (
      typeof position === 'number' &&
      Number.isInteger(position) &&
      position >= 0 &&
      position <= nextItems.length
    ) {
      nextItems.splice(position, 0, ...newEntries);
    } else {
      nextItems.push(...newEntries);
    }

    this.state.playlists[playlistId] = {
      ...existing,
      items: nextItems,
      revision: existing.revision + 1,
      updatedAt: now,
    };
    this.persistPlaylists();
    return this.hydratePlaylist(playlistId);
  }

  addTrackIdsToPlaylist(
    playlistId: string,
    trackIds: string[],
    position?: number,
  ): HydratedLocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    const now = new Date().toISOString();
    const validIds = trackIds.filter((id) => Boolean(this.state.tracks[id]));
    const newEntries: LocalPlaylistEntry[] = validIds.map((trackId) => ({
      entryId: `ent_${crypto.randomUUID()}`,
      trackId,
      addedAt: now,
    }));

    const nextItems = [...existing.items];
    if (
      typeof position === 'number' &&
      Number.isInteger(position) &&
      position >= 0 &&
      position <= nextItems.length
    ) {
      nextItems.splice(position, 0, ...newEntries);
    } else {
      nextItems.push(...newEntries);
    }

    this.state.playlists[playlistId] = {
      ...existing,
      items: nextItems,
      revision: existing.revision + 1,
      updatedAt: now,
    };
    this.persistPlaylists();
    return this.hydratePlaylist(playlistId);
  }

  removeEntriesFromPlaylist(
    playlistId: string,
    entryIds: string[],
  ): HydratedLocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    const removeSet = new Set(entryIds);
    const nextItems = existing.items.filter(
      (entry) => !removeSet.has(entry.entryId),
    );
    if (nextItems.length === existing.items.length) {
      return this.hydratePlaylist(playlistId);
    }

    this.state.playlists[playlistId] = {
      ...existing,
      items: nextItems,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    this.persistPlaylists();
    return this.hydratePlaylist(playlistId);
  }

  reorderPlaylistItem(
    playlistId: string,
    fromIndex: number,
    toIndex: number,
  ): HydratedLocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= existing.items.length ||
      toIndex >= existing.items.length
    ) {
      return this.hydratePlaylist(playlistId);
    }

    const nextItems = [...existing.items];
    const [moved] = nextItems.splice(fromIndex, 1);
    nextItems.splice(toIndex, 0, moved);

    this.state.playlists[playlistId] = {
      ...existing,
      items: nextItems,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    this.persistPlaylists();
    return this.hydratePlaylist(playlistId);
  }

  replacePlaylistEntryOrder(
    playlistId: string,
    orderedEntryIds: string[],
  ): HydratedLocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    const byId = new Map(existing.items.map((entry) => [entry.entryId, entry]));
    const nextItems: LocalPlaylistEntry[] = [];
    for (const id of orderedEntryIds) {
      const found = byId.get(id);
      if (found) {
        nextItems.push(found);
        byId.delete(id);
      }
    }
    // Preserve any entries omitted accidentally
    for (const leftover of byId.values()) {
      nextItems.push(leftover);
    }

    this.state.playlists[playlistId] = {
      ...existing,
      items: nextItems,
      revision: existing.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    this.persistPlaylists();
    return this.hydratePlaylist(playlistId);
  }

  replacePlaylistEntries(
    playlistId: string,
    entries: LocalPlaylistEntry[],
    bumpRevision = true,
  ): HydratedLocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    this.state.playlists[playlistId] = {
      ...existing,
      items: entries,
      revision: bumpRevision ? existing.revision + 1 : existing.revision,
      updatedAt: new Date().toISOString(),
    };
    this.persistPlaylists();
    return this.hydratePlaylist(playlistId);
  }

  clonePlaylist(playlistId: string, newName?: string): HydratedLocalPlaylist | null {
    const source = this.state.playlists[playlistId];
    if (!source) return null;
    const now = new Date().toISOString();
    const cloned: LocalPlaylist = {
      id: `pl_${crypto.randomUUID()}`,
      name: (newName ?? `${source.name} (Copy)`).trim(),
      description: source.description,
      visibility: 'private',
      coverImageUrl: source.coverImageUrl,
      revision: 1,
      items: source.items.map((item) => ({
        entryId: `ent_${crypto.randomUUID()}`,
        trackId: item.trackId,
        addedAt: now,
      })),
      links: {},
      createdAt: now,
      updatedAt: now,
    };
    this.state.playlists[cloned.id] = cloned;
    this.persistPlaylists();
    return this.hydratePlaylist(cloned.id);
  }

  setSpotifyLink(
    playlistId: string,
    link: SpotifyPlaylistLink | undefined,
  ): LocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;
    const nextLinks = { ...existing.links };
    if (link) {
      nextLinks.spotify = link;
    } else {
      delete nextLinks.spotify;
    }
    const updated: LocalPlaylist = {
      ...existing,
      links: nextLinks,
      updatedAt: new Date().toISOString(),
    };
    this.state.playlists[playlistId] = updated;
    this.persistPlaylists();
    return updated;
  }

  setYouTubeLink(
    playlistId: string,
    link: YouTubePlaylistLink | undefined,
  ): LocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;
    const nextLinks = { ...existing.links };
    if (link) {
      nextLinks.youtube = link;
    } else {
      delete nextLinks.youtube;
    }
    const updated: LocalPlaylist = {
      ...existing,
      links: nextLinks,
      updatedAt: new Date().toISOString(),
    };
    this.state.playlists[playlistId] = updated;
    this.persistPlaylists();
    return updated;
  }

  setTidalLink(
    playlistId: string,
    link: TidalPlaylistLink | undefined,
  ): LocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;
    const nextLinks = { ...existing.links };
    if (link) {
      nextLinks.tidal = link;
    } else {
      delete nextLinks.tidal;
    }
    const updated: LocalPlaylist = {
      ...existing,
      links: nextLinks,
      updatedAt: new Date().toISOString(),
    };
    this.state.playlists[playlistId] = updated;
    this.persistPlaylists();
    return updated;
  }

  // ---- Checkpoints (for quota-resumable sync jobs) ----

  private checkpointKey(
    localPlaylistId: string,
    provider: SyncProvider,
  ): string {
    return `${localPlaylistId}::${provider}`;
  }

  getCheckpoint(
    localPlaylistId: string,
    provider: SyncProvider,
  ): SyncCheckpoint | null {
    return (
      this.state.checkpoints[this.checkpointKey(localPlaylistId, provider)] ??
      null
    );
  }

  saveCheckpoint(checkpoint: SyncCheckpoint): void {
    this.state.checkpoints[
      this.checkpointKey(checkpoint.localPlaylistId, checkpoint.provider)
    ] = checkpoint;
    this.persistCheckpoints();
  }

  clearCheckpoint(
    localPlaylistId: string,
    provider: SyncProvider,
  ): void {
    const key = this.checkpointKey(localPlaylistId, provider);
    if (this.state.checkpoints[key]) {
      delete this.state.checkpoints[key];
      this.persistCheckpoints();
    }
  }
}
