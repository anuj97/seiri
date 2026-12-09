import type {
  Episode,
  Image,
  Playlist,
  PlaylistedTrack,
  SimplifiedPlaylist,
  Track,
  TrackItem,
  UserProfile,
} from '@spotify/web-api-ts-sdk';

export type {
  Episode,
  Image,
  Playlist,
  PlaylistedTrack,
  SimplifiedPlaylist,
  Track,
  TrackItem,
  UserProfile,
};

export type PlaylistRole = 'owned' | 'collaborative' | 'followed';

export interface PlaylistSummary {
  id: string;
  uri: string;
  name: string;
  description: string;
  public: boolean;
  collaborative: boolean;
  snapshotId: string;
  trackCount: number;
  ownerId: string;
  ownerName: string;
  images: Image[];
  externalUrl: string;
  role: PlaylistRole;
  canEdit: boolean;
  canEditDetails: boolean;
}

export interface ManagedTrackItem {
  /** Stable unique row key for React rendering & selection even when duplicate URIs exist */
  rowKey: string;
  /** Zero-based index inside the playlist on Spotify */
  position: number;
  id: string | null;
  uri: string;
  name: string;
  artists: string[];
  albumName: string;
  albumImage: string | null;
  durationMs: number;
  addedAt: string;
  addedById: string;
  explicit: boolean;
  isLocal: boolean;
  isEpisode: boolean;
  externalUrl: string | null;
  popularity: number | null;
  releaseDate: string | null;
}

export interface SearchTrackResult {
  id: string;
  uri: string;
  name: string;
  artists: string[];
  albumName: string;
  albumImage: string | null;
  durationMs: number;
  explicit: boolean;
  externalUrl: string | null;
  releaseDate: string | null;
}

export interface SearchTracksPage {
  items: SearchTrackResult[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface CreatePlaylistInput {
  name: string;
  description: string;
  isPublic: boolean;
  collaborative: boolean;
}

export interface UpdatePlaylistInput {
  name: string;
  description: string;
  isPublic: boolean;
  collaborative: boolean;
}

export type PlaylistFilter = 'all' | 'owned' | 'collaborative' | 'followed';

export type SortField =
  | 'position'
  | 'name'
  | 'artist'
  | 'album'
  | 'duration'
  | 'addedAt';

export type SortDirection = 'asc' | 'desc';

export type DedupeMode = 'exact-uri' | 'title-artist';

export interface DuplicateGroup {
  key: string;
  kept: ManagedTrackItem;
  duplicates: ManagedTrackItem[];
}

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  title: string;
  detail?: string;
}

export class SpotifyApiError extends Error {
  readonly status: number;
  readonly rawBody: string;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    message: string,
    rawBody = '',
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
    this.rawBody = rawBody;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface PlaylistTracksResult {
  items: ManagedTrackItem[];
  snapshotId: string;
  total: number;
}

export interface PlaylistManagerBackend {
  readonly mode: 'spotify' | 'demo';
  getCurrentUser(): Promise<UserProfile>;
  getAllPlaylists(): Promise<PlaylistSummary[]>;
  getPlaylistTracks(
    playlistId: string,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<PlaylistTracksResult>;
  createPlaylist(
    userId: string,
    input: CreatePlaylistInput,
  ): Promise<PlaylistSummary>;
  updatePlaylistDetails(
    playlistId: string,
    input: UpdatePlaylistInput,
  ): Promise<void>;
  unfollowPlaylist(playlistId: string): Promise<void>;
  uploadPlaylistCover(
    playlistId: string,
    base64Jpeg: string,
  ): Promise<void>;
  addTracks(
    playlistId: string,
    uris: string[],
    position?: number,
  ): Promise<void>;
  removeTracksByPosition(
    playlistId: string,
    allCurrentItems: ManagedTrackItem[],
    rowKeysToRemove: Set<string>,
    snapshotId?: string,
  ): Promise<void>;
  reorderTrack(
    playlistId: string,
    fromIndex: number,
    toIndex: number,
    snapshotId?: string,
  ): Promise<string>;
  replacePlaylistOrder(
    playlistId: string,
    orderedUris: string[],
  ): Promise<void>;
  duplicatePlaylist(
    userId: string,
    source: PlaylistSummary,
    items: ManagedTrackItem[],
    newName: string,
  ): Promise<PlaylistSummary>;
  searchTracks(query: string, offset?: number): Promise<SearchTracksPage>;
}
