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
  type AppleMusicFreshCopyReason,
  type AppleMusicMatchCandidate,
  type AppleMusicPlaylistLink,
  type AppleMusicPlaylistSummary,
  type AppleMusicSyncPlan,
  type AppleMusicTrackBinding,
  type AppleMusicUserProfile,
  type CanonicalTrack,
  type CanonicalTrackInput,
  type CreateLocalPlaylistInput,
  type CreatePlaylistInput,
  type CrossLinkMatch,
  type Episode,
  type HealthResponse,
  type HydratedLocalPlaylist,
  type HydratedLocalTrackEntry,
  type HydratedTidalTrack,
  type Image,
  type LocalPlaylist,
  type LocalPlaylistEntry,
  type LocalPlaylistLinks,
  type LocalPlaylistSummary,
  type ManagedTrackItem,
  type MatchConfidenceTier,
  type Playlist,
  type PlaylistedTrack,
  type PlaylistRole,
  type PlaylistSummary,
  type PlaylistTracksResult,
  type ProviderSyncState,
  type PublicPlaylistExternalLinks,
  type PublicPlaylistView,
  type PublicTrackSummary,
  type QuotaEstimate,
  type QuotaStatus,
  type RemoteAppleMusicTrackSnapshot,
  type RemoteSpotifyTrackSnapshot,
  type RemoteTidalTrackSnapshot,
  type SearchTrackResult,
  type SearchTracksPage,
  type SimplifiedPlaylist,
  type SpotifyAccountProfile,
  type SpotifyAuthStatus,
  type SpotifyMatchCandidate,
  type SpotifyPlaylistLink,
  type SpotifySyncPlan,
  type SpotifyTrackBinding,
  type SyncCheckpoint,
  type SyncDirection,
  type SyncJobEvent,
  type SyncProvider,
  type ThreeWayDiffItem,
  type ThreeWayDiffReason,
  type ThreeWayDiffSummary,
  type TidalAccessType,
  type TidalAuthStatus,
  type TidalMatchCandidate,
  type TidalPlaylistLink,
  type TidalPlaylistSummary,
  type TidalResolveReviewItem,
  type TidalSyncPlan,
  type TidalTrackBinding,
  type TidalUserProfile,
  type TidalWritableAccessType,
  type Track,
  type TrackBindingSource,
  type TrackItem,
  type UnresolvedYouTubeTrack,
  type UpdateLocalPlaylistInput,
  type UpdatePlaylistInput,
  type UserProfile,
  type YouTubeAuthStatus,
  type YouTubeMatchCandidate,
  type YouTubePlaylistItem,
  type YouTubePlaylistLink,
  type YouTubePlaylistSummary,
  type YouTubePrivacyStatus,
  type YouTubeSyncPlan,
  type YouTubeTrackBinding,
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
