import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Link2,
  Loader2,
  Music2,
  Search,
  X,
} from 'lucide-react';
import { YouTubeIcon } from './YouTubeIcon';
import { TidalIcon } from './TidalIcon';
import { AppleMusicIcon } from './AppleMusicIcon';
import type {
  AppleMusicPlaylistSummary,
  PlaylistSummary,
  SyncProvider,
  TidalPlaylistSummary,
  YouTubePlaylistSummary,
} from '../types/playlist';

interface ImportPlaylistsModalProps {
  open: SyncProvider | null;
  activeLocalPlaylistName: string | null;
  spotifyPlaylists: PlaylistSummary[];
  youtubePlaylists: YouTubePlaylistSummary[];
  tidalPlaylists: TidalPlaylistSummary[];
  appleMusicPlaylists?: AppleMusicPlaylistSummary[];
  isLoadingRemote: boolean;
  importingId: string | null;
  onClose: () => void;
  onImportSpotify: (
    playlist: PlaylistSummary,
    linkToActiveLocal: boolean,
  ) => Promise<void>;
  onImportYouTube: (
    playlist: YouTubePlaylistSummary,
    linkToActiveLocal: boolean,
  ) => Promise<void>;
  onImportTidal: (
    playlist: TidalPlaylistSummary,
    linkToActiveLocal: boolean,
  ) => Promise<void>;
  onImportAppleMusic?: (
    playlist: AppleMusicPlaylistSummary,
    linkToActiveLocal: boolean,
  ) => Promise<void>;
}

export function ImportPlaylistsModal({
  open,
  activeLocalPlaylistName,
  spotifyPlaylists,
  youtubePlaylists,
  tidalPlaylists,
  appleMusicPlaylists = [],
  isLoadingRemote,
  importingId,
  onClose,
  onImportSpotify,
  onImportYouTube,
  onImportTidal,
  onImportAppleMusic,
}: ImportPlaylistsModalProps) {
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (open) setSearch('');
  }, [open]);

  const filteredSpotify = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return spotifyPlaylists;
    return spotifyPlaylists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(q) ||
        pl.description.toLowerCase().includes(q),
    );
  }, [spotifyPlaylists, search]);

  const filteredYouTube = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return youtubePlaylists;
    return youtubePlaylists.filter(
      (pl) =>
        pl.title.toLowerCase().includes(q) ||
        pl.description.toLowerCase().includes(q),
    );
  }, [youtubePlaylists, search]);

  const filteredTidal = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tidalPlaylists;
    return tidalPlaylists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(q) ||
        pl.description.toLowerCase().includes(q),
    );
  }, [tidalPlaylists, search]);

  const filteredAppleMusic = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return appleMusicPlaylists;
    return appleMusicPlaylists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(q) ||
        pl.description.toLowerCase().includes(q),
    );
  }, [appleMusicPlaylists, search]);

  if (!open) return null;

  const isSpotify = open === 'spotify';
  const isTidal = open === 'tidal';
  const isAppleMusic = open === 'apple-music';
  const providerLabel = isSpotify
    ? 'Spotify'
    : isTidal
      ? 'TIDAL'
      : isAppleMusic
        ? 'Apple Music'
        : 'YouTube';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[85dvh] pb-[env(safe-area-inset-bottom)]">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {isSpotify ? (
              <div className="w-8 h-8 rounded-lg bg-[#1ed760]/15 border border-[#1ed760]/30 text-[#1ed760] flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </div>
            ) : isTidal ? (
              <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 flex items-center justify-center shrink-0">
                <TidalIcon className="w-4 h-4" />
              </div>
            ) : isAppleMusic ? (
              <div className="w-8 h-8 rounded-lg bg-[#fa233b]/15 border border-[#fa233b]/35 text-[#ff4d62] flex items-center justify-center shrink-0">
                <AppleMusicIcon className="w-4 h-4" />
              </div>
            ) : (
              <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                <YouTubeIcon className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                Import or Link {providerLabel} Playlists
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 line-clamp-2">
                {isSpotify
                  ? 'Pull Spotify playlists into your canonical local library.'
                  : isTidal
                    ? 'Pull TIDAL playlists (with ISRCs) into Local or link to an existing local playlist.'
                    : isAppleMusic
                      ? 'Pull Apple Music playlists (with catalog ISRCs) into Local or link to an existing local playlist.'
                      : 'Import into Local or link to an existing local playlist (zero-quota cross-matching).'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-2 sm:p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-white/[0.06] bg-[#0e1116]">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search your ${providerLabel} playlists…`}
              className="w-full pl-9 pr-4 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/60 focus:outline-none text-base sm:text-xs text-white placeholder:text-zinc-500"
            />
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-2">
          {isLoadingRemote ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#1ed760]" />
              Loading playlists from {providerLabel}…
            </div>
          ) : isSpotify ? (
            filteredSpotify.length === 0 ? (
              <p className="py-14 text-center text-xs text-zinc-500">
                No Spotify playlists found.
              </p>
            ) : (
              filteredSpotify.map((pl) => {
                const busy = importingId === pl.id;
                return (
                  <div
                    key={pl.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-[#0b0d10] border border-white/[0.07]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {pl.images[0]?.url ? (
                        <img
                          src={pl.images[0].url}
                          alt=""
                          className="w-11 h-11 rounded-lg object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-500 shrink-0">
                          <Music2 className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {pl.name}
                        </p>
                        <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                          {pl.trackCount} tracks · {pl.role} ·{' '}
                          {pl.public ? 'Public' : 'Private'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {activeLocalPlaylistName && (
                        <button
                          type="button"
                          disabled={importingId !== null}
                          onClick={() => void onImportSpotify(pl, true)}
                          title={`Link to current local playlist "${activeLocalPlaylistName}"`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          Link to Active
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={importingId !== null}
                        onClick={() => void onImportSpotify(pl, false)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1ed760] hover:bg-[#22e668] disabled:opacity-40 text-zinc-950 font-semibold text-xs cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {busy ? 'Importing…' : 'Import'}
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : isTidal ? (
            filteredTidal.length === 0 ? (
              <p className="py-14 text-center text-xs text-zinc-500">
                No TIDAL playlists found on your connected TIDAL account.
              </p>
            ) : (
              filteredTidal.map((pl) => {
                const busy = importingId === pl.id;
                return (
                  <div
                    key={pl.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-[#0b0d10] border border-white/[0.07]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {pl.coverImageUrl ? (
                        <img
                          src={pl.coverImageUrl}
                          alt=""
                          className="w-11 h-11 rounded-lg object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-cyan-300/70 shrink-0">
                          <TidalIcon className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {pl.name}
                        </p>
                        <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                          {pl.itemCount} tracks · {pl.accessType}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {activeLocalPlaylistName && (
                        <button
                          type="button"
                          disabled={importingId !== null}
                          onClick={() => void onImportTidal(pl, true)}
                          title={`Link to current local playlist "${activeLocalPlaylistName}" with ISRC cross-matching`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          Link to Active
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={importingId !== null}
                        onClick={() => void onImportTidal(pl, false)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-zinc-950 font-semibold text-xs cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        {busy ? 'Importing…' : 'Import'}
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : isAppleMusic ? (
            filteredAppleMusic.length === 0 ? (
              <p className="py-14 text-center text-xs text-zinc-500">
                No Apple Music library playlists found.
              </p>
            ) : (
              filteredAppleMusic.map((pl) => {
                const busy = importingId === pl.id;
                return (
                  <div
                    key={pl.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-[#0b0d10] border border-white/[0.07]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {pl.coverImageUrl ? (
                        <img
                          src={pl.coverImageUrl}
                          alt=""
                          className="w-11 h-11 rounded-lg object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-[#ff4d62]/80 shrink-0">
                          <AppleMusicIcon className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {pl.name}
                        </p>
                        <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                          {pl.itemCount > 0 ? `${pl.itemCount} tracks · ` : ''}
                          {pl.isPublic ? 'Public' : 'Library'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {activeLocalPlaylistName && onImportAppleMusic && (
                        <button
                          type="button"
                          disabled={importingId !== null}
                          onClick={() => void onImportAppleMusic(pl, true)}
                          title={`Link to current local playlist "${activeLocalPlaylistName}" with ISRC cross-matching`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          Link to Active
                        </button>
                      )}
                      {onImportAppleMusic && (
                        <button
                          type="button"
                          disabled={importingId !== null}
                          onClick={() => void onImportAppleMusic(pl, false)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#fa233b] hover:bg-[#ff3b52] disabled:opacity-40 text-white font-semibold text-xs cursor-pointer"
                        >
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          {busy ? 'Importing…' : 'Import'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )
          ) : filteredYouTube.length === 0 ? (
            <p className="py-14 text-center text-xs text-zinc-500">
              No YouTube playlists found on your connected Google account.
            </p>
          ) : (
            filteredYouTube.map((pl) => {
              const busy = importingId === pl.id;
              return (
                <div
                  key={pl.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-[#0b0d10] border border-white/[0.07]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {pl.thumbnailUrl ? (
                      <img
                        src={pl.thumbnailUrl}
                        alt=""
                        className="w-11 h-11 rounded-lg object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-500 shrink-0">
                        <YouTubeIcon className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {pl.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5 tabular-nums">
                        {pl.itemCount} videos · {pl.privacyStatus}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeLocalPlaylistName && (
                      <button
                        type="button"
                        disabled={importingId !== null}
                        onClick={() => void onImportYouTube(pl, true)}
                        title={`Link to "${activeLocalPlaylistName}" with zero-quota cross-matching`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        Link to Active
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={importingId !== null}
                      onClick={() => void onImportYouTube(pl, false)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:opacity-40 text-white font-semibold text-xs cursor-pointer"
                    >
                      {busy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      {busy ? 'Importing…' : 'Import'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
