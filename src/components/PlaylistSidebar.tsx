import { useMemo, useState } from 'react';
import {
  Globe,
  Lock,
  Music2,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { PlaylistFilter, PlaylistSummary } from '../types/playlist';

interface PlaylistSidebarProps {
  playlists: PlaylistSummary[];
  selectedPlaylistId: string | null;
  isLoading: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectPlaylist: (playlistId: string) => void;
  onCreateNew: () => void;
}

const FILTER_TABS: Array<{ id: PlaylistFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'owned', label: 'Mine' },
  { id: 'collaborative', label: 'Collab' },
  { id: 'followed', label: 'Followed' },
];

export function PlaylistSidebar({
  playlists,
  selectedPlaylistId,
  isLoading,
  mobileOpen,
  onCloseMobile,
  onSelectPlaylist,
  onCreateNew,
}: PlaylistSidebarProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PlaylistFilter>('all');

  const counts = useMemo(() => {
    return {
      all: playlists.length,
      owned: playlists.filter((p) => p.role === 'owned').length,
      collaborative: playlists.filter((p) => p.role === 'collaborative').length,
      followed: playlists.filter((p) => p.role === 'followed').length,
    };
  }, [playlists]);

  const filteredPlaylists = useMemo(() => {
    const q = search.trim().toLowerCase();
    return playlists.filter((pl) => {
      if (filter !== 'all' && pl.role !== filter) return false;
      if (!q) return true;
      return (
        pl.name.toLowerCase().includes(q) ||
        pl.description.toLowerCase().includes(q) ||
        pl.ownerName.toLowerCase().includes(q)
      );
    });
  }, [playlists, search, filter]);

  const totalTracks = useMemo(
    () => playlists.reduce((sum, pl) => sum + pl.trackCount, 0),
    [playlists],
  );

  const sidebarBody = (
    <aside className="w-[304px] h-full bg-[#0e1116] border-r border-white/[0.07] flex flex-col shrink-0">
      {/* Top Action + Search */}
      <div className="p-3.5 space-y-3 border-b border-white/[0.06]">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Your Library
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              New Playlist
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

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter playlists…"
            className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#0b0d10] border border-white/[0.08] focus:border-[#1ed760]/60 focus:outline-none text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors"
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

        <div className="flex items-center gap-1 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.05]">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`flex-auto py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white/12 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab.label}
                <span className="ml-1 text-[10px] opacity-60 tabular-nums">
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
            {Array.from({ length: 7 }).map((_, idx) => (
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
              No playlists match
            </p>
            <p className="text-[11px] text-zinc-500 mt-1">
              {search
                ? 'Try clearing your filter or search term.'
                : 'Create your first playlist to start curating.'}
            </p>
          </div>
        ) : (
          filteredPlaylists.map((playlist) => {
            const isSelected = playlist.id === selectedPlaylistId;
            const cover = playlist.images[0]?.url;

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

                {cover ? (
                  <img
                    src={cover}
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
                      isSelected ? 'text-white' : 'text-zinc-200 group-hover:text-white'
                    }`}
                  >
                    {playlist.name}
                  </p>
                  <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 mt-0.5">
                    {playlist.collaborative ? (
                      <Users className="w-3 h-3 text-sky-400 shrink-0" />
                    ) : playlist.public ? (
                      <Globe className="w-3 h-3 text-zinc-500 shrink-0" />
                    ) : (
                      <Lock className="w-3 h-3 text-zinc-500 shrink-0" />
                    )}
                    <span className="tabular-nums shrink-0">
                      {playlist.trackCount}{' '}
                      {playlist.trackCount === 1 ? 'track' : 'tracks'}
                    </span>
                    <span className="text-zinc-600">·</span>
                    <span className="truncate text-zinc-500">
                      {playlist.role === 'owned' ? 'You' : playlist.ownerName}
                    </span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Footer summary */}
      <div className="px-4 py-2.5 border-t border-white/[0.06] bg-[#0b0d10]/70 flex items-center justify-between text-[11px] text-zinc-500 tabular-nums">
        <span>{playlists.length} playlists</span>
        <span>{totalTracks.toLocaleString()} tracks total</span>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:block h-full">{sidebarBody}</div>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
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
