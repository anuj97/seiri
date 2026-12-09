import type {
  CreatePlaylistInput,
  ManagedTrackItem,
  PlaylistSummary,
  PlaylistTracksResult,
  SearchTracksPage,
  UpdatePlaylistInput,
  UserProfile,
} from '@seiri/shared';

export {
  SpotifyApiError,
  type ApiErrorResponse,
  type CreatePlaylistInput,
  type Episode,
  type HealthResponse,
  type Image,
  type ManagedTrackItem,
  type Playlist,
  type PlaylistedTrack,
  type PlaylistRole,
  type PlaylistSummary,
  type PlaylistTracksResult,
  type SearchTrackResult,
  type SearchTracksPage,
  type SimplifiedPlaylist,
  type Track,
  type TrackItem,
  type UpdatePlaylistInput,
  type UserProfile,
} from '@seiri/shared';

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
