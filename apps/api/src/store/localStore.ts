import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppleMusicPlaylistLink,
  AppleMusicTrackBinding,
  CanonicalTrack,
  CanonicalTrackInput,
  CreateLocalPlaylistInput,
  HydratedLocalPlaylist,
  HydratedLocalTrackEntry,
  LocalPlaylist,
  LocalPlaylistEntry,
  LocalPlaylistSummary,
  ProviderSyncState,
  PublicPlaylistView,
  PublicTrackSummary,
  SpotifyAccountProfile,
  SpotifyPlaylistLink,
  SpotifyTrackBinding,
  SyncCheckpoint,
  SyncProvider,
  TidalPlaylistLink,
  TidalTrackBinding,
  TidalUserProfile,
  UpdateLocalPlaylistInput,
  YouTubePlaylistLink,
  YouTubeTrackBinding,
} from '@seiri/shared';
import { normalizeYouTubeMusicUrl } from '../matching/metadataNormalizer.ts';

export const MAX_PUBLIC_PLAYLIST_TRACKS = 2000;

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

export interface StoredSpotifyAuth {
  tokens: {
    accessToken: string;
    refreshToken?: string | null;
    expiresAtMs: number;
    scope?: string;
  };
  user: SpotifyAccountProfile;
  updatedAt: string;
}

export interface StoredTidalAuth {
  tokens: {
    accessToken: string;
    refreshToken?: string | null;
    expiresAtMs: number;
    scope?: string;
  };
  user: TidalUserProfile;
  updatedAt: string;
}

export interface StoreSnapshot {
  tracks: Record<string, CanonicalTrack>;
  playlists: Record<string, LocalPlaylist>;
  checkpoints: Record<string, SyncCheckpoint>;
  youtubeAuth?: StoredYouTubeAuth | null;
  spotifyAuth?: StoredSpotifyAuth | null;
  tidalAuth?: StoredTidalAuth | null;
}

export interface StoreDirtyFlags {
  tracks: boolean;
  playlists: boolean;
  checkpoints: boolean;
  youtubeAuth: boolean;
  spotifyAuth: boolean;
  tidalAuth: boolean;
  dirtyTrackIds: string[];
  deletedTrackIds: string[];
  dirtyPlaylistIds: string[];
  deletedPlaylistIds: string[];
  dirtyCheckpointIds: string[];
  deletedCheckpointIds: string[];
  retiredShareIds: string[];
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
  private readonly spotifyAuthPath: string;
  private readonly tidalAuthPath: string;

  private state: StoreSnapshot;
  private dirtyTrackIds = new Set<string>();
  private deletedTrackIds = new Set<string>();
  private dirtyPlaylistIds = new Set<string>();
  private deletedPlaylistIds = new Set<string>();
  private dirtyCheckpointIds = new Set<string>();
  private deletedCheckpointIds = new Set<string>();
  private retiredShareIds = new Set<string>();
  private youtubeAuthDirty = false;
  private spotifyAuthDirty = false;
  private tidalAuthDirty = false;
  private spotifyUriIndex = new Map<string, string>();
  private isrcIndex = new Map<string, string>();
  private youtubeVideoIndex = new Map<string, string>();
  private tidalTrackIdIndex = new Map<string, string>();
  private appleMusicCatalogIdIndex = new Map<string, string>();
  private titleArtistIndex = new Map<string, string>();

  constructor(dataDirOrOptions: string | LocalLibraryStoreMemoryOptions) {
    if (typeof dataDirOrOptions === 'string') {
      this.memoryOnly = false;
      this.dataDir = dataDirOrOptions;
      this.tracksPath = path.join(dataDirOrOptions, 'tracks.json');
      this.playlistsPath = path.join(dataDirOrOptions, 'playlists.json');
      this.checkpointsPath = path.join(dataDirOrOptions, 'checkpoints.json');
      this.youtubeAuthPath = path.join(dataDirOrOptions, 'youtube-auth.json');
      this.spotifyAuthPath = path.join(dataDirOrOptions, 'spotify-auth.json');
      this.tidalAuthPath = path.join(dataDirOrOptions, 'tidal-auth.json');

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
      this.spotifyAuthPath = '';
      this.tidalAuthPath = '';
      this.state = {
        tracks: { ...(dataDirOrOptions.initialState?.tracks ?? {}) },
        playlists: { ...(dataDirOrOptions.initialState?.playlists ?? {}) },
        checkpoints: { ...(dataDirOrOptions.initialState?.checkpoints ?? {}) },
        youtubeAuth: dataDirOrOptions.initialState?.youtubeAuth ?? null,
        spotifyAuth: dataDirOrOptions.initialState?.spotifyAuth ?? null,
        tidalAuth: dataDirOrOptions.initialState?.tidalAuth ?? null,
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
      spotifyAuth: this.state.spotifyAuth ?? null,
      tidalAuth: this.state.tidalAuth ?? null,
    };
  }

  consumeDirtyFlags(): StoreDirtyFlags {
    const dirtyTrackIds = Array.from(this.dirtyTrackIds);
    const deletedTrackIds = Array.from(this.deletedTrackIds);
    const dirtyPlaylistIds = Array.from(this.dirtyPlaylistIds);
    const deletedPlaylistIds = Array.from(this.deletedPlaylistIds);
    const dirtyCheckpointIds = Array.from(this.dirtyCheckpointIds);
    const deletedCheckpointIds = Array.from(this.deletedCheckpointIds);
    const retiredShareIds = Array.from(this.retiredShareIds);
    const youtubeAuth = this.youtubeAuthDirty;
    const spotifyAuth = this.spotifyAuthDirty;
    const tidalAuth = this.tidalAuthDirty;

    this.dirtyTrackIds.clear();
    this.deletedTrackIds.clear();
    this.dirtyPlaylistIds.clear();
    this.deletedPlaylistIds.clear();
    this.dirtyCheckpointIds.clear();
    this.deletedCheckpointIds.clear();
    this.retiredShareIds.clear();
    this.youtubeAuthDirty = false;
    this.spotifyAuthDirty = false;
    this.tidalAuthDirty = false;

    return {
      tracks: dirtyTrackIds.length > 0 || deletedTrackIds.length > 0,
      playlists: dirtyPlaylistIds.length > 0 || deletedPlaylistIds.length > 0,
      checkpoints:
        dirtyCheckpointIds.length > 0 || deletedCheckpointIds.length > 0,
      youtubeAuth,
      spotifyAuth,
      tidalAuth,
      dirtyTrackIds,
      deletedTrackIds,
      dirtyPlaylistIds,
      deletedPlaylistIds,
      dirtyCheckpointIds,
      deletedCheckpointIds,
      retiredShareIds,
    };
  }

  private normalizeStoredYouTubeUrls(): void {
    const changedTrackIds: string[] = [];
    for (const track of Object.values(this.state.tracks)) {
      if (track.youtube?.externalUrl) {
        const nextUrl = normalizeYouTubeMusicUrl(track.youtube.externalUrl);
        if (nextUrl !== track.youtube.externalUrl) {
          track.youtube = { ...track.youtube, externalUrl: nextUrl };
          changedTrackIds.push(track.id);
        }
      }
    }

    const changedPlaylistIds: string[] = [];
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
          changedPlaylistIds.push(playlist.id);
        }
      }
    }

    if (changedTrackIds.length > 0) this.persistTracks(changedTrackIds);
    if (changedPlaylistIds.length > 0) this.persistPlaylists(changedPlaylistIds);
  }

  private rebuildIndexes(): void {
    this.spotifyUriIndex.clear();
    this.isrcIndex.clear();
    this.youtubeVideoIndex.clear();
    this.tidalTrackIdIndex.clear();
    this.appleMusicCatalogIdIndex.clear();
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
    if (track.appleMusic?.catalogId) {
      this.appleMusicCatalogIdIndex.set(track.appleMusic.catalogId, track.id);
    }
    const primaryArtist = track.artists[0] ?? '';
    if (track.title && primaryArtist) {
      const key = normalizeLookupKey(track.title, primaryArtist);
      if (key !== '::' && !this.titleArtistIndex.has(key)) {
        this.titleArtistIndex.set(key, track.id);
      }
    }
  }

  private persistTracks(trackIds?: string | string[]): void {
    if (typeof trackIds === 'string') {
      this.dirtyTrackIds.add(trackIds);
      this.deletedTrackIds.delete(trackIds);
    } else if (Array.isArray(trackIds)) {
      for (const id of trackIds) {
        this.dirtyTrackIds.add(id);
        this.deletedTrackIds.delete(id);
      }
    }
    if (!this.memoryOnly) {
      writeJsonAtomic(this.tracksPath, this.state.tracks);
    }
  }

  private persistPlaylists(
    playlistIds?: string | string[],
    deletedId?: string,
  ): void {
    if (typeof playlistIds === 'string') {
      this.dirtyPlaylistIds.add(playlistIds);
      this.deletedPlaylistIds.delete(playlistIds);
    } else if (Array.isArray(playlistIds)) {
      for (const id of playlistIds) {
        this.dirtyPlaylistIds.add(id);
        this.deletedPlaylistIds.delete(id);
      }
    }
    if (deletedId) {
      this.dirtyPlaylistIds.delete(deletedId);
      this.deletedPlaylistIds.add(deletedId);
    }
    if (!this.memoryOnly) {
      writeJsonAtomic(this.playlistsPath, this.state.playlists);
    }
  }

  private persistCheckpoints(key?: string, deleted = false): void {
    if (key) {
      if (deleted) {
        this.dirtyCheckpointIds.delete(key);
        this.deletedCheckpointIds.add(key);
      } else {
        this.dirtyCheckpointIds.add(key);
        this.deletedCheckpointIds.delete(key);
      }
    }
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
    this.youtubeAuthDirty = true;
    if (this.memoryOnly) {
      this.state.youtubeAuth = auth;
      return;
    }
    writeJsonAtomic(this.youtubeAuthPath, auth, 0o600);
  }

  clearYouTubeAuth(): void {
    this.youtubeAuthDirty = true;
    if (this.memoryOnly) {
      this.state.youtubeAuth = null;
      return;
    }
    if (fs.existsSync(this.youtubeAuthPath)) {
      fs.unlinkSync(this.youtubeAuthPath);
    }
  }

  // ---- Spotify OAuth Token Storage (strictly 0600 local file or server-only Firestore) ----

  getSpotifyAuth(): StoredSpotifyAuth | null {
    if (this.memoryOnly) {
      return this.state.spotifyAuth ?? null;
    }
    return readJsonIfExists<StoredSpotifyAuth | null>(
      this.spotifyAuthPath,
      null,
    );
  }

  saveSpotifyAuth(auth: StoredSpotifyAuth): void {
    this.spotifyAuthDirty = true;
    if (this.memoryOnly) {
      this.state.spotifyAuth = auth;
      return;
    }
    writeJsonAtomic(this.spotifyAuthPath, auth, 0o600);
  }

  clearSpotifyAuth(): void {
    this.spotifyAuthDirty = true;
    if (this.memoryOnly) {
      this.state.spotifyAuth = null;
      return;
    }
    if (fs.existsSync(this.spotifyAuthPath)) {
      fs.unlinkSync(this.spotifyAuthPath);
    }
  }

  // ---- TIDAL OAuth Token Storage (strictly 0600 local file or server-only Firestore) ----

  getTidalAuth(): StoredTidalAuth | null {
    if (this.memoryOnly) {
      return this.state.tidalAuth ?? null;
    }
    return readJsonIfExists<StoredTidalAuth | null>(
      this.tidalAuthPath,
      null,
    );
  }

  saveTidalAuth(auth: StoredTidalAuth): void {
    this.tidalAuthDirty = true;
    if (this.memoryOnly) {
      this.state.tidalAuth = auth;
      return;
    }
    writeJsonAtomic(this.tidalAuthPath, auth, 0o600);
  }

  clearTidalAuth(): void {
    this.tidalAuthDirty = true;
    if (this.memoryOnly) {
      this.state.tidalAuth = null;
      return;
    }
    if (fs.existsSync(this.tidalAuthPath)) {
      fs.unlinkSync(this.tidalAuthPath);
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

  findTrackByAppleMusicCatalogId(catalogId: string): CanonicalTrack | null {
    const id = this.appleMusicCatalogIdIndex.get(catalogId);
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
   * 1) Spotify URI, 2) TIDAL track ID, 3) Apple Music catalog ID, 4) YouTube videoId, 5) ISRC, 6) normalized title+artist.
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
    if (!existing && input.appleMusic?.catalogId) {
      existing = this.findTrackByAppleMusicCatalogId(input.appleMusic.catalogId);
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
        const appleMusicConflict =
          Boolean(input.appleMusic?.catalogId) &&
          Boolean(candidate.appleMusic?.catalogId) &&
          input.appleMusic?.catalogId !== candidate.appleMusic?.catalogId;

        if (
          durationCompatible &&
          !spotifyConflict &&
          !youtubeConflict &&
          !tidalConflict &&
          !appleMusicConflict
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
        appleMusic: input.appleMusic
          ? {
              ...input.appleMusic,
              matchedAt: input.appleMusic.matchedAt ?? now,
            }
          : existing.appleMusic,
        updatedAt: now,
      };
      this.state.tracks[updated.id] = updated;
      this.indexTrack(updated);
      this.persistTracks(updated.id);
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
      appleMusic: input.appleMusic
        ? { ...input.appleMusic, matchedAt: input.appleMusic.matchedAt ?? now }
        : undefined,
      createdAt: now,
      updatedAt: now,
    };

    this.state.tracks[created.id] = created;
    this.indexTrack(created);
    this.persistTracks(created.id);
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
    this.persistTracks(trackId);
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
    this.persistTracks(trackId);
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
    this.persistTracks(trackId);
    return updated;
  }

  bindAppleMusicToTrack(
    trackId: string,
    binding: Omit<AppleMusicTrackBinding, 'matchedAt'> & { matchedAt?: string },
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
      appleMusic: {
        ...binding,
        matchedAt: binding.matchedAt ?? now,
      },
      updatedAt: now,
    };
    this.state.tracks[trackId] = updated;
    this.rebuildIndexes();
    this.persistTracks(trackId);
    return updated;
  }

  // ---- Local Canonical Playlists ----

  private computeSyncState(
    playlist: LocalPlaylist,
    provider: SyncProvider,
  ): ProviderSyncState {
    const checkpoint = this.getCheckpoint(playlist.id, provider);
    if (checkpoint) return 'paused-quota';

    const link =
      provider === 'apple-music'
        ? playlist.links.appleMusic
        : playlist.links[provider];
    if (!link) return 'unlinked';

    if (link.lastSyncedRevision >= playlist.revision) {
      return 'in-sync';
    }
    return 'local-ahead';
  }

  private generateShareId(): string {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = crypto.randomBytes(8).toString('base64url');
      const collision = Object.values(this.state.playlists).some(
        (pl) => pl.shareId === candidate,
      );
      if (!collision) return candidate;
    }
    return crypto.randomBytes(12).toString('base64url');
  }

  toSummary(playlist: LocalPlaylist): LocalPlaylistSummary {
    const spotifySyncState = this.computeSyncState(playlist, 'spotify');
    const youtubeSyncState = this.computeSyncState(playlist, 'youtube');
    const tidalSyncState = this.computeSyncState(playlist, 'tidal');
    const appleMusicSyncState = this.computeSyncState(playlist, 'apple-music');
    const firstTrackArt =
      playlist.items
        .map((entry) => this.state.tracks[entry.trackId]?.artworkUrl)
        .find(Boolean) ?? null;

    return {
      id: playlist.id,
      name: playlist.name,
      description: playlist.description,
      visibility: playlist.visibility,
      shareId: playlist.shareId ?? null,
      sharedAt: playlist.sharedAt ?? null,
      coverImageUrl: playlist.coverImageUrl ?? firstTrackArt,
      revision: playlist.revision,
      trackCount: playlist.items.length,
      links: playlist.links,
      spotifySyncState,
      youtubeSyncState,
      tidalSyncState,
      appleMusicSyncState,
      hasPausedCheckpoint:
        spotifySyncState === 'paused-quota' ||
        youtubeSyncState === 'paused-quota' ||
        tidalSyncState === 'paused-quota' ||
        appleMusicSyncState === 'paused-quota',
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

  findPlaylistByShareId(shareId: string): LocalPlaylist | null {
    const trimmed = shareId.trim();
    if (!trimmed) return null;
    return (
      Object.values(this.state.playlists).find(
        (pl) => pl.visibility === 'public' && pl.shareId === trimmed,
      ) ?? null
    );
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

  findPlaylistByAppleMusicId(appleMusicPlaylistId: string): LocalPlaylist | null {
    return (
      Object.values(this.state.playlists).find(
        (pl) => pl.links.appleMusic?.playlistId === appleMusicPlaylistId,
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
      shareId: playlist.shareId ?? null,
      sharedAt: playlist.sharedAt ?? null,
      coverImageUrl: playlist.coverImageUrl ?? fallbackArt,
      hydratedItems,
      totalDurationMs,
    };
  }

  buildPublicPlaylistView(
    playlistId: string,
    ownerDisplayName: string,
  ): PublicPlaylistView | null {
    const hydrated = this.hydratePlaylist(playlistId);
    if (!hydrated || hydrated.visibility !== 'public' || !hydrated.shareId) {
      return null;
    }

    const truncated = hydrated.hydratedItems.length > MAX_PUBLIC_PLAYLIST_TRACKS;
    const limitedItems = truncated
      ? hydrated.hydratedItems.slice(0, MAX_PUBLIC_PLAYLIST_TRACKS)
      : hydrated.hydratedItems;

    const tracks: PublicTrackSummary[] = limitedItems.map((entry, idx) => ({
      position: idx,
      title: entry.track.title,
      artists: entry.track.artists,
      album: entry.track.album,
      durationMs: entry.track.durationMs,
      artworkUrl: entry.track.artworkUrl,
      explicit: entry.track.explicit,
      isrc: entry.track.isrc,
      addedAt: entry.addedAt,
      spotifyUrl: entry.track.spotify?.externalUrl ?? null,
      youtubeUrl: entry.track.youtube?.externalUrl ?? null,
      tidalUrl: entry.track.tidal?.externalUrl ?? null,
      appleMusicUrl: entry.track.appleMusic?.externalUrl ?? null,
    }));

    const externalLinks: PublicPlaylistView['externalLinks'] = {};
    if (hydrated.links.spotify?.externalUrl) {
      externalLinks.spotifyUrl = hydrated.links.spotify.externalUrl;
    }
    if (hydrated.links.youtube?.externalUrl) {
      externalLinks.youtubeUrl = hydrated.links.youtube.externalUrl;
    }
    if (hydrated.links.tidal?.externalUrl) {
      externalLinks.tidalUrl = hydrated.links.tidal.externalUrl;
    }
    if (hydrated.links.appleMusic?.externalUrl) {
      externalLinks.appleMusicUrl = hydrated.links.appleMusic.externalUrl;
    }

    return {
      shareId: hydrated.shareId,
      name: hydrated.name,
      description: hydrated.description,
      coverImageUrl: hydrated.coverImageUrl,
      ownerDisplayName: (ownerDisplayName.trim() || 'Seiri Curator').slice(
        0,
        120,
      ),
      trackCount: hydrated.hydratedItems.length,
      totalDurationMs: hydrated.totalDurationMs,
      externalLinks,
      tracks,
      ...(truncated ? { truncated: true } : {}),
      updatedAt: hydrated.updatedAt,
      publishedAt: hydrated.sharedAt ?? hydrated.updatedAt,
    };
  }

  createPlaylist(input: CreateLocalPlaylistInput): LocalPlaylist {
    const now = new Date().toISOString();
    const visibility = input.visibility ?? 'private';
    const created: LocalPlaylist = {
      id: `pl_${crypto.randomUUID()}`,
      name: input.name.trim() || 'Untitled Playlist',
      description: (input.description ?? '').trim(),
      visibility,
      shareId: visibility === 'public' ? this.generateShareId() : null,
      sharedAt: visibility === 'public' ? now : null,
      coverImageUrl: input.coverImageUrl ?? null,
      revision: 1,
      items: [],
      links: {},
      createdAt: now,
      updatedAt: now,
    };
    this.state.playlists[created.id] = created;
    this.persistPlaylists(created.id);
    return created;
  }

  updatePlaylist(
    playlistId: string,
    input: UpdateLocalPlaylistInput,
  ): LocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextVisibility = input.visibility ?? existing.visibility;
    let nextShareId = existing.shareId ?? null;
    let nextSharedAt = existing.sharedAt ?? null;

    if (nextVisibility === 'public') {
      if (!nextShareId) {
        nextShareId = this.generateShareId();
      }
      if (!nextSharedAt) {
        nextSharedAt = now;
      }
      this.retiredShareIds.delete(nextShareId);
    } else if (existing.visibility === 'public' && existing.shareId) {
      // Keep shareId stored on the private doc so re-publishing restores the
      // same link unless explicitly rotated, while retiring the live public doc.
      this.retiredShareIds.add(existing.shareId);
    }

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
      visibility: nextVisibility,
      shareId: nextShareId,
      sharedAt: nextSharedAt,
      coverImageUrl:
        input.coverImageUrl !== undefined
          ? input.coverImageUrl
          : existing.coverImageUrl,
      revision: existing.revision + 1,
      updatedAt: now,
    };
    this.state.playlists[playlistId] = updated;
    this.persistPlaylists(playlistId);
    return updated;
  }

  rotatePlaylistShareId(playlistId: string): LocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;

    const now = new Date().toISOString();
    if (existing.shareId) {
      this.retiredShareIds.add(existing.shareId);
    }
    const nextShareId = this.generateShareId();
    this.retiredShareIds.delete(nextShareId);

    const updated: LocalPlaylist = {
      ...existing,
      visibility: 'public',
      shareId: nextShareId,
      sharedAt: now,
      updatedAt: now,
    };
    this.state.playlists[playlistId] = updated;
    this.persistPlaylists(playlistId);
    return updated;
  }

  deletePlaylist(playlistId: string): boolean {
    const existing = this.state.playlists[playlistId];
    if (!existing) return false;
    if (existing.shareId) {
      this.retiredShareIds.add(existing.shareId);
    }
    delete this.state.playlists[playlistId];
    this.clearCheckpoint(playlistId, 'spotify');
    this.clearCheckpoint(playlistId, 'youtube');
    this.clearCheckpoint(playlistId, 'tidal');
    this.clearCheckpoint(playlistId, 'apple-music');
    this.persistPlaylists(undefined, playlistId);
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
    this.persistPlaylists(playlistId);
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
    this.persistPlaylists(playlistId);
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
    this.persistPlaylists(playlistId);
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
    this.persistPlaylists(playlistId);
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
    this.persistPlaylists(playlistId);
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
    this.persistPlaylists(playlistId);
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
      shareId: null,
      sharedAt: null,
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
    this.persistPlaylists(cloned.id);
    return this.hydratePlaylist(cloned.id);
  }

  cloneFromPublicView(
    publicView: PublicPlaylistView,
    newName?: string,
  ): HydratedLocalPlaylist {
    const created = this.createPlaylist({
      name: (newName ?? publicView.name).trim() || 'Shared Playlist',
      description: publicView.description,
      visibility: 'private',
      coverImageUrl: publicView.coverImageUrl,
    });
    if (publicView.tracks.length === 0) {
      return this.hydratePlaylist(created.id)!;
    }
    const trackInputs: CanonicalTrackInput[] = publicView.tracks.map((trk) => ({
      title: trk.title,
      artists: trk.artists,
      album: trk.album,
      durationMs: trk.durationMs,
      artworkUrl: trk.artworkUrl,
      explicit: trk.explicit,
      isrc: trk.isrc,
    }));
    return this.addTracksToPlaylist(created.id, trackInputs)!;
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
    this.persistPlaylists(playlistId);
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
    this.persistPlaylists(playlistId);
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
    this.persistPlaylists(playlistId);
    return updated;
  }

  setAppleMusicLink(
    playlistId: string,
    link: AppleMusicPlaylistLink | undefined,
  ): LocalPlaylist | null {
    const existing = this.state.playlists[playlistId];
    if (!existing) return null;
    const nextLinks = { ...existing.links };
    if (link) {
      nextLinks.appleMusic = link;
    } else {
      delete nextLinks.appleMusic;
    }
    const updated: LocalPlaylist = {
      ...existing,
      links: nextLinks,
      updatedAt: new Date().toISOString(),
    };
    this.state.playlists[playlistId] = updated;
    this.persistPlaylists(playlistId);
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
    const key = this.checkpointKey(
      checkpoint.localPlaylistId,
      checkpoint.provider,
    );
    this.state.checkpoints[key] = checkpoint;
    this.persistCheckpoints(key, false);
  }

  clearCheckpoint(
    localPlaylistId: string,
    provider: SyncProvider,
  ): void {
    const key = this.checkpointKey(localPlaylistId, provider);
    if (this.state.checkpoints[key]) {
      delete this.state.checkpoints[key];
      this.persistCheckpoints(key, true);
    }
  }
}
