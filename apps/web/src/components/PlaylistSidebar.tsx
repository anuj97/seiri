import { useMemo, useState } from 'react';
import {
  Download,
  Globe,
  Lock,
  Music2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { YouTubeIcon } from './YouTubeIcon';
import { TidalIcon } from './TidalIcon';
import { AppleMusicIcon } from './AppleMusicIcon';
import type {
  LocalPlaylistSummary,
  ProviderSyncState,
  SyncProvider,
} from '../types/playlist';

type LocalSidebarFilter =
  | 'all'
  | 'spotify'
  | 'youtube'
  | 'tidal'
  | 'apple-music'
  | 'unsynced';

interface PlaylistSidebarProps {
  playlists: LocalPlaylistSummary[];
  selectedPlaylistId: string | null;
  isLoading: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectPlaylist: (playlistId: string) => void;
  onCreateNew: () => void;
  onImportSpotify: () => void;
  onImportYouTube: () => void;
  onImportTidal: () => void;
  onImportAppleMusic?: () => void;
}

const FILTER_TABS: Array<{ id: LocalSidebarFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'spotify', label: 'SP' },
  { id: 'youtube', label: 'YT' },
  { id: 'tidal', label: 'TD' },
  { id: 'apple-music', label: 'AM' },
  { id: 'unsynced', label: 'Pending' },
];

function syncBadgeClasses(
  state: ProviderSyncState,
  provider: SyncProvider,
): string {
  if (state === 'paused-quota') {
    return 'bg-amber-500/20 text-amber-300 border-amber-400/40';
  }
  if (state === 'local-ahead') {
    return 'bg-amber-500/15 text-amber-200 border-amber-400/30';
  }
  if (state === 'in-sync') {
    if (provider === 'spotify') {
      return 'bg-[#1ed760]/15 text-[#1ed760] border-[#1ed760]/30';
    }
    if (provider === 'tidal') {
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30';
    }
    if (provider === 'apple-music') {
      return 'bg-[#fa233b]/15 text-[#ff5c70] border-[#fa233b]/35';
    }
    return 'bg-rose-500/15 text-rose-300 border-rose-400/30';
  }
  return 'bg-white/[0.04] text-zinc-500 border-white/[0.06]';
}

export function PlaylistSidebar({
  playlists,
  selectedPlaylistId,
  isLoading,
  mobileOpen,
  onCloseMobile,
  onSelectPlaylist,
  onCreateNew,
  onImportSpotify,
  onImportYouTube,
  onImportTidal,
  onImportAppleMusic,
}: PlaylistSidebarProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<LocalSidebarFilter>('all');

  const counts = useMemo(
    () => ({
      all: playlists.length,
      spotify: playlists.filter((p) => Boolean(p.links.spotify)).length,
      youtube: playlists.filter((p) => Boolean(p.links.youtube)).length,
      tidal: playlists.filter((p) => Boolean(p.links.tidal)).length,
      'apple-music': playlists.filter((p) => Boolean(p.links.appleMusic))
        .length,
      unsynced: playlists.filter(
        (p) =>
          p.spotifySyncState === 'local-ahead' ||
          p.youtubeSyncState === 'local-ahead' ||
          p.tidalSyncState === 'local-ahead' ||
          p.appleMusicSyncState === 'local-ahead' ||
          p.hasPausedCheckpoint,
      ).length,
    }),
    [playlists],
  );

  const filteredPlaylists = useMemo(() => {
    const q = search.trim().toLowerCase();
    return playlists.filter((pl) => {
      if (filter === 'spotify' && !pl.links.spotify) return false;
      if (filter === 'youtube' && !pl.links.youtube) return false;
      if (filter === 'tidal' && !pl.links.tidal) return false;
      if (filter === 'apple-music' && !pl.links.appleMusic) return false;
      if (
        filter === 'unsynced' &&
        pl.spotifySyncState !== 'local-ahead' &&
        pl.youtubeSyncState !== 'local-ahead' &&
        pl.tidalSyncState !== 'local-ahead' &&
        pl.appleMusicSyncState !== 'local-ahead' &&
        !pl.hasPausedCheckpoint
      ) {
        return false;
      }
      if (!q) return true;
      return (
        pl.name.toLowerCase().includes(q) ||
        pl.description.toLowerCase().includes(q)
      );
    });
  }, [playlists, search, filter]);

  const totalTracks = useMemo(
    () => playlists.reduce((sum, pl) => sum + pl.trackCount, 0),
    [playlists],
  );

  const sidebarBody = (
    <aside className="w-[min(86vw,312px)] lg:w-[312px] h-full bg-[#0e1116] border-r border-white/[0.07] flex flex-col shrink-0">
      <div className="p-3.5 space-y-2.5 border-b border-white/[0.06]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Local Library
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                onCreateNew();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              New
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close library drawer"
              className="lg:hidden p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Import Quick Triggers */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onImportSpotify();
            }}
            title="Import or link playlists from Spotify"
            className="inline-flex items-center justify-center gap-1 py-2 lg:py-1.5 px-2 rounded-lg bg-[#1ed760]/10 hover:bg-[#1ed760]/20 border border-[#1ed760]/25 text-[11px] font-medium text-[#1ed760] transition-colors cursor-pointer"
          >
            <Download className="w-3 h-3 shrink-0" />
            Spotify
          </button>
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onImportYouTube();
            }}
            title="Import or link playlists from YouTube Music"
            className="inline-flex items-center justify-center gap-1 py-2 lg:py-1.5 px-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-[11px] font-medium text-rose-300 transition-colors cursor-pointer"
          >
            <YouTubeIcon className="w-3.5 h-3.5 shrink-0" />
            YouTube
          </button>
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onImportTidal();
            }}
            title="Import or link playlists from TIDAL"
            className="inline-flex items-center justify-center gap-1 py-2 lg:py-1.5 px-2 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-400/25 text-[11px] font-medium text-cyan-300 transition-colors cursor-pointer"
          >
            <TidalIcon className="w-3.5 h-3.5 shrink-0" />
            TIDAL
          </button>
          {onImportAppleMusic && (
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                onImportAppleMusic();
              }}
              title="Import or link playlists from Apple Music"
              className="inline-flex items-center justify-center gap-1 py-2 lg:py-1.5 px-2 rounded-lg bg-[#fa233b]/10 hover:bg-[#fa233b]/20 border border-[#fa233b]/30 text-[11px] font-medium text-[#ff5c70] transition-colors cursor-pointer"
            >
              <AppleMusicIcon className="w-3.5 h-3.5 shrink-0" />
              Apple Music
            </button>
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter local playlists…"
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#0b0d10] border border-white/[0.08] focus:border-[#1ed760]/60 focus:outline-none text-base sm:text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear playlist search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-0.5 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.05] overflow-x-auto">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`flex-auto py-1 px-1.5 rounded-md text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white/12 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
                <span className="ml-0.5 text-[9px] opacity-60 tabular-nums">
                  {counts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Playlist List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {isLoading && playlists.length === 0 ? (
          <div className="space-y-2 p-1.5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 p-2 rounded-xl bg-white/[0.02] animate-pulse"
              >
                <div className="w-11 h-11 rounded-lg bg-white/[0.06] shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-3/4 rounded bg-white/[0.06]" />
                  <div className="h-2.5 w-1/2 rounded bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredPlaylists.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <Music2 className="w-7 h-7 text-zinc-600 mx-auto mb-2" />
            <p className="text-xs font-medium text-zinc-300">
              {playlists.length === 0
                ? 'Your local library is empty'
                : 'No playlists match'}
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">
              {playlists.length === 0
                ? 'Create a local playlist or import from Spotify, YouTube, TIDAL, or Apple Music.'
                : 'Try clearing your filter or search term.'}
            </p>
          </div>
        ) : (
          filteredPlaylists.map((playlist) => {
            const isSelected = playlist.id === selectedPlaylistId;
            return (
              <button
                key={playlist.id}
                type="button"
                onClick={() => {
                  onSelectPlaylist(playlist.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center gap-3 p-2 rounded-xl text-left transition-all cursor-pointer relative group ${
                  isSelected
                    ? 'bg-white/[0.08] text-white'
                    : 'hover:bg-white/[0.04] text-zinc-300'
                }`}
              >
                {isSelected && (
                  <span className="absolute left-0 top-2.5 bottom-2.5 w-0.5 rounded-full bg-[#1ed760]" />
                )}

                {playlist.coverImageUrl ? (
                  <img
                    src={playlist.coverImageUrl}
                    alt=""
                    loading="lazy"
                    className="w-11 h-11 rounded-lg object-cover bg-zinc-900 shrink-0 ring-1 ring-white/10"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-lg bg-zinc-800/80 border border-white/[0.06] flex items-center justify-center text-zinc-500 shrink-0">
                    <Music2 className="w-5 h-5" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p
                    className={`text-[13px] font-medium truncate ${
                      isSelected
                        ? 'text-white'
                        : 'text-zinc-200 group-hover:text-white'
                    }`}
                  >
                    {playlist.name}
                  </p>
                  <div className="flex items-center justify-between gap-1.5 mt-0.5">
                    <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                      {playlist.visibility === 'public' ? (
                        <span
                          title="Public — shareable via link"
                          className="inline-flex items-center"
                        >
                          <Globe className="w-3 h-3 text-sky-400 shrink-0" />
                        </span>
                      ) : (
                        <Lock className="w-3 h-3 text-zinc-500 shrink-0" />
                      )}
                      <span className="tabular-nums">
                        {playlist.trackCount}{' '}
                        {playlist.trackCount === 1 ? 'track' : 'tracks'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {playlist.links.spotify && (
                        <span
                          title={`Spotify: ${playlist.spotifySyncState}`}
                          className={`text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded border ${syncBadgeClasses(
                            playlist.spotifySyncState,
                            'spotify',
                          )}`}
                        >
                          SP
                        </span>
                      )}
                      {playlist.links.youtube && (
                        <span
                          title={`YouTube: ${playlist.youtubeSyncState}`}
                          className={`text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded border ${syncBadgeClasses(
                            playlist.youtubeSyncState,
                            'youtube',
                          )}`}
                        >
                          YT
                        </span>
                      )}
                      {playlist.links.tidal && (
                        <span
                          title={`TIDAL: ${playlist.tidalSyncState}`}
                          className={`text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded border ${syncBadgeClasses(
                            playlist.tidalSyncState,
                            'tidal',
                          )}`}
                        >
                          TD
                        </span>
                      )}
                      {playlist.links.appleMusic && (
                        <span
                          title={`Apple Music: ${playlist.appleMusicSyncState}`}
                          className={`text-[9px] font-mono font-semibold px-1.5 py-0.2 rounded border ${syncBadgeClasses(
                            playlist.appleMusicSyncState,
                            'apple-music',
                          )}`}
                        >
                          AM
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-white/[0.06] bg-[#0b0d10]/70 flex items-center justify-between text-[11px] text-zinc-500 tabular-nums">
        <span>{playlists.length} local playlists</span>
        <span>{totalTracks.toLocaleString()} tracks</span>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-full">{sidebarBody}</div>
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex h-dvh">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{sidebarBody}</div>
        </div>
      )}
    </>
  );
}
