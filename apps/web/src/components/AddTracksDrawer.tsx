import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Loader2,
  Music2,
  PenLine,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { formatDuration } from '../lib/playlistUtils';
import { TidalIcon } from './TidalIcon';
import { AppleMusicIcon } from './AppleMusicIcon';
import type { HydratedAppleMusicTrack } from '../lib/appleMusicService';
import type {
  CanonicalTrackInput,
  HydratedTidalTrack,
  SearchTrackResult,
  SearchTracksPage,
} from '../types/playlist';

interface AddTracksDrawerProps {
  open: boolean;
  playlistName: string;
  spotifyConnected: boolean;
  tidalConnected: boolean;
  appleMusicConnected?: boolean;
  appleMusicStorefront?: string;
  onClose: () => void;
  onConnectSpotify: () => void;
  onConnectTidal: () => void;
  onConnectAppleMusic?: () => void;
  onSearchSpotify?: (query: string, offset?: number) => Promise<SearchTracksPage>;
  onSearchTidal?: (query: string) => Promise<HydratedTidalTrack[]>;
  onSearchAppleMusic?: (query: string) => Promise<HydratedAppleMusicTrack[]>;
  onAddTracks: (tracks: CanonicalTrackInput[], position?: number) => Promise<void>;
}

export function AddTracksDrawer({
  open,
  playlistName,
  spotifyConnected,
  tidalConnected,
  appleMusicConnected = false,
  appleMusicStorefront = 'us',
  onClose,
  onConnectSpotify,
  onConnectTidal,
  onConnectAppleMusic,
  onSearchSpotify,
  onSearchTidal,
  onSearchAppleMusic,
  onAddTracks,
}: AddTracksDrawerProps) {
  const [tab, setTab] = useState<'spotify' | 'tidal' | 'apple-music' | 'manual'>(
    spotifyConnected
      ? 'spotify'
      : tidalConnected
        ? 'tidal'
        : appleMusicConnected
          ? 'apple-music'
          : 'manual',
  );
  const [insertAtTop, setInsertAtTop] = useState(false);

  // Spotify search state
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchTrackResult[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [addingUri, setAddingUri] = useState<string | null>(null);
  const [addedUris, setAddedUris] = useState<Set<string>>(new Set());

  // TIDAL search state
  const [tidalQuery, setTidalQuery] = useState('');
  const [tidalResults, setTidalResults] = useState<HydratedTidalTrack[]>([]);
  const [isSearchingTidal, setIsSearchingTidal] = useState(false);
  const [tidalSearchError, setTidalSearchError] = useState<string | null>(null);
  const [addingTidalId, setAddingTidalId] = useState<string | null>(null);
  const [addedTidalIds, setAddedTidalIds] = useState<Set<string>>(new Set());

  // Apple Music search state
  const [amQuery, setAmQuery] = useState('');
  const [amResults, setAmResults] = useState<HydratedAppleMusicTrack[]>([]);
  const [isSearchingAm, setIsSearchingAm] = useState(false);
  const [amSearchError, setAmSearchError] = useState<string | null>(null);
  const [addingAmId, setAddingAmId] = useState<string | null>(null);
  const [addedAmIds, setAddedAmIds] = useState<Set<string>>(new Set());

  // Manual entry state (works 100% offline against local source of truth!)
  const [manualTitle, setManualTitle] = useState('');
  const [manualArtist, setManualArtist] = useState('');
  const [manualAlbum, setManualAlbum] = useState('');
  const [isAddingManual, setIsAddingManual] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(
        spotifyConnected
          ? 'spotify'
          : tidalConnected
            ? 'tidal'
            : appleMusicConnected
              ? 'apple-music'
              : 'manual',
      );
      setAddedUris(new Set());
      setAddedTidalIds(new Set());
      setAddedAmIds(new Set());
      setSearchError(null);
      setTidalSearchError(null);
      setAmSearchError(null);
    }
  }, [open, spotifyConnected, tidalConnected, appleMusicConnected]);

  useEffect(() => {
    if (!open || tab !== 'spotify' || !onSearchSpotify) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setTotal(0);
      setHasMore(false);
      setSearchError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const page = await onSearchSpotify(trimmed, 0);
        if (!cancelled) {
          setResults(page.items);
          setTotal(page.total);
          setHasMore(page.hasMore);
        }
      } catch (err) {
        if (!cancelled) {
          setSearchError(
            err instanceof Error ? err.message : 'Spotify search failed.',
          );
        }
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, tab, query, onSearchSpotify]);

  useEffect(() => {
    if (!open || tab !== 'tidal' || !onSearchTidal) return;
    const trimmed = tidalQuery.trim();
    if (!trimmed) {
      setTidalResults([]);
      setTidalSearchError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingTidal(true);
      setTidalSearchError(null);
      try {
        const items = await onSearchTidal(trimmed);
        if (!cancelled) {
          setTidalResults(items);
        }
      } catch (err) {
        if (!cancelled) {
          setTidalSearchError(
            err instanceof Error ? err.message : 'TIDAL search failed.',
          );
        }
      } finally {
        if (!cancelled) setIsSearchingTidal(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, tab, tidalQuery, onSearchTidal]);

  useEffect(() => {
    if (!open || tab !== 'apple-music' || !onSearchAppleMusic) return;
    const trimmed = amQuery.trim();
    if (!trimmed) {
      setAmResults([]);
      setAmSearchError(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearchingAm(true);
      setAmSearchError(null);
      try {
        const items = await onSearchAppleMusic(trimmed);
        if (!cancelled) {
          setAmResults(items);
        }
      } catch (err) {
        if (!cancelled) {
          setAmSearchError(
            err instanceof Error ? err.message : 'Apple Music search failed.',
          );
        }
      } finally {
        if (!cancelled) setIsSearchingAm(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, tab, amQuery, onSearchAppleMusic]);

  if (!open) return null;

  const handleLoadMore = async () => {
    if (!onSearchSpotify || isSearching || !hasMore) return;
    setIsSearching(true);
    try {
      const page = await onSearchSpotify(query.trim(), results.length);
      setResults((prev) => [...prev, ...page.items]);
      setTotal(page.total);
      setHasMore(page.hasMore);
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : 'Could not load more results.',
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleAddSpotifyResult = async (track: SearchTrackResult) => {
    setAddingUri(track.uri);
    try {
      await onAddTracks(
        [
          {
            title: track.name,
            artists: track.artists,
            album: track.albumName,
            durationMs: track.durationMs,
            artworkUrl: track.albumImage,
            explicit: track.explicit,
            releaseDate: track.releaseDate,
            spotify: {
              uri: track.uri,
              id: track.id,
              externalUrl: track.externalUrl,
              matchedBy: 'native',
              confidence: 1,
            },
          },
        ],
        insertAtTop ? 0 : undefined,
      );
      setAddedUris((prev) => new Set(prev).add(track.uri));
    } finally {
      setAddingUri(null);
    }
  };

  const handleAddTidalResult = async (track: HydratedTidalTrack) => {
    setAddingTidalId(track.id);
    try {
      await onAddTracks(
        [
          {
            title: track.title,
            artists: track.artists,
            album: track.album,
            durationMs: track.durationMs,
            artworkUrl: track.artworkUrl,
            explicit: track.explicit,
            isrc: track.isrc,
            releaseDate: track.releaseDate,
            tidal: {
              id: track.id,
              title: track.title,
              artists: track.artists,
              album: track.album,
              durationMs: track.durationMs,
              isrc: track.isrc,
              artworkUrl: track.artworkUrl,
              externalUrl: track.externalUrl,
              matchedBy: 'native',
              confidence: 1,
            },
          },
        ],
        insertAtTop ? 0 : undefined,
      );
      setAddedTidalIds((prev) => new Set(prev).add(track.id));
    } finally {
      setAddingTidalId(null);
    }
  };

  const handleAddAppleMusicResult = async (track: HydratedAppleMusicTrack) => {
    setAddingAmId(track.catalogId);
    try {
      await onAddTracks(
        [
          {
            title: track.title,
            artists: track.artists,
            album: track.album,
            durationMs: track.durationMs,
            artworkUrl: track.artworkUrl,
            explicit: track.explicit,
            isrc: track.isrc,
            releaseDate: track.releaseDate,
            appleMusic: {
              catalogId: track.catalogId,
              libraryId: null,
              storefront: appleMusicStorefront,
              title: track.title,
              artists: track.artists,
              album: track.album,
              durationMs: track.durationMs,
              isrc: track.isrc,
              artworkUrl: track.artworkUrl,
              externalUrl: track.externalUrl,
              matchedBy: 'native',
              confidence: 1,
            },
          },
        ],
        insertAtTop ? 0 : undefined,
      );
      setAddedAmIds((prev) => new Set(prev).add(track.catalogId));
    } finally {
      setAddingAmId(null);
    }
  };

  const handleAddManual = async (event: FormEvent) => {
    event.preventDefault();
    if (!manualTitle.trim() || !manualArtist.trim() || isAddingManual) return;
    setIsAddingManual(true);
    try {
      await onAddTracks(
        [
          {
            title: manualTitle.trim(),
            artists: manualArtist
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
            album: manualAlbum.trim(),
          },
        ],
        insertAtTop ? 0 : undefined,
      );
      setManualTitle('');
      setManualArtist('');
      setManualAlbum('');
    } finally {
      setIsAddingManual(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end h-dvh">
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full sm:max-w-lg h-full bg-[#11151b] sm:border-l border-white/10 shadow-2xl flex flex-col pb-[env(safe-area-inset-bottom)]">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white">
              Add Tracks to Local Playlist
            </h2>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              Target: <span className="text-zinc-200">{playlistName}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add tracks drawer"
            className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-3 border-b border-white/[0.06] flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 bg-[#0e1116]">
          <div className="flex items-center gap-1 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.07] overflow-x-auto">
            <button
              type="button"
              onClick={() => setTab('spotify')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'spotify'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Spotify
            </button>
            <button
              type="button"
              onClick={() => setTab('tidal')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'tidal'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <TidalIcon className="w-3.5 h-3.5 text-cyan-300" />
              TIDAL
            </button>
            <button
              type="button"
              onClick={() => setTab('apple-music')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'apple-music'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <AppleMusicIcon className="w-3.5 h-3.5 text-[#ff4d62]" />
              Apple Music
            </button>
            <button
              type="button"
              onClick={() => setTab('manual')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                tab === 'manual'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <PenLine className="w-3.5 h-3.5" />
              Manual
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={insertAtTop}
              onChange={(e) => setInsertAtTop(e.target.checked)}
              className="accent-[#1ed760] rounded cursor-pointer"
            />
            Insert at top
          </label>
        </div>

        {tab === 'spotify' ? (
          !spotifyConnected ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Search className="w-8 h-8 text-zinc-500" />
              <p className="text-sm font-semibold text-white">
                Connect Spotify to search the catalog
              </p>
              <p className="text-xs text-zinc-400 max-w-xs">
                Or switch to “Manual” to add songs locally right now and resolve
                them when pushing to Spotify, YouTube Music, TIDAL, or Apple Music.
              </p>
              <button
                type="button"
                onClick={onConnectSpotify}
                className="px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                Connect Spotify
              </button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="p-4 border-b border-white/[0.06]">
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search Spotify songs, artists, or albums…"
                    className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-500"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-1">
                {searchError && (
                  <div className="m-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                    {searchError}
                  </div>
                )}

                {!query.trim() && (
                  <div className="py-16 text-center text-xs text-zinc-500">
                    Type a track title or artist name to search Spotify.
                  </div>
                )}

                {results.map((track) => {
                  const isAdded = addedUris.has(track.uri);
                  const isAdding = addingUri === track.uri;

                  return (
                    <div
                      key={track.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/[0.04] transition-colors"
                    >
                      {track.albumImage ? (
                        <img
                          src={track.albumImage}
                          alt=""
                          className="w-11 h-11 rounded-lg object-cover bg-zinc-900 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-500 shrink-0">
                          <Music2 className="w-4 h-4" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-zinc-100 truncate">
                          {track.name}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {track.artists.join(', ')} · {track.albumName}
                        </p>
                      </div>

                      <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0">
                        {formatDuration(track.durationMs)}
                      </span>

                      <button
                        type="button"
                        disabled={isAdding}
                        onClick={() => void handleAddSpotifyResult(track)}
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          isAdded
                            ? 'bg-[#1ed760]/15 text-[#1ed760] border border-[#1ed760]/30'
                            : 'bg-white/10 hover:bg-[#1ed760] text-zinc-100 hover:text-zinc-950'
                        }`}
                      >
                        {isAdding ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Added
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            Add
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}

                {isSearching && (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-[#1ed760]" />
                    Searching Spotify…
                  </div>
                )}

                {hasMore && !isSearching && (
                  <div className="pt-2 pb-4 text-center">
                    <button
                      type="button"
                      onClick={() => void handleLoadMore()}
                      className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-zinc-200 cursor-pointer"
                    >
                      Load more ({results.length} of {total.toLocaleString()})
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        ) : tab === 'tidal' ? (
          !tidalConnected ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <TidalIcon className="w-8 h-8 text-cyan-300" />
              <p className="text-sm font-semibold text-white">
                Connect TIDAL to search the catalog
              </p>
              <p className="text-xs text-zinc-400 max-w-xs">
                Tracks added from TIDAL automatically preserve ISRCs for exact
                cross-platform sync to Spotify, YouTube Music &amp; Apple Music.
              </p>
              <button
                type="button"
                onClick={onConnectTidal}
                className="px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                Connect TIDAL
              </button>
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="p-4 border-b border-white/[0.06]">
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={tidalQuery}
                    onChange={(e) => setTidalQuery(e.target.value)}
                    placeholder="Search TIDAL songs, artists, or albums…"
                    className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-cyan-400/70 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-500"
                  />
                  {tidalQuery && (
                    <button
                      type="button"
                      onClick={() => setTidalQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-1">
                {tidalSearchError && (
                  <div className="m-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                    {tidalSearchError}
                  </div>
                )}

                {!tidalQuery.trim() && (
                  <div className="py-16 text-center text-xs text-zinc-500">
                    Type a track title or artist name to search TIDAL.
                  </div>
                )}

                {tidalResults.map((track) => {
                  const isAdded = addedTidalIds.has(track.id);
                  const isAdding = addingTidalId === track.id;

                  return (
                    <div
                      key={track.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/[0.04] transition-colors"
                    >
                      {track.artworkUrl ? (
                        <img
                          src={track.artworkUrl}
                          alt=""
                          className="w-11 h-11 rounded-lg object-cover bg-zinc-900 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-500 shrink-0">
                          <Music2 className="w-4 h-4" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-zinc-100 truncate">
                          {track.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {track.artists.join(', ')}
                          {track.album ? ` · ${track.album}` : ''}
                        </p>
                      </div>

                      <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0">
                        {formatDuration(track.durationMs)}
                      </span>

                      <button
                        type="button"
                        disabled={isAdding}
                        onClick={() => void handleAddTidalResult(track)}
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          isAdded
                            ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-400/30'
                            : 'bg-white/10 hover:bg-cyan-400 text-zinc-100 hover:text-zinc-950'
                        }`}
                      >
                        {isAdding ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Added
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            Add
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}

                {isSearchingTidal && (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-cyan-300" />
                    Searching TIDAL…
                  </div>
                )}
              </div>
            </div>
          )
        ) : tab === 'apple-music' ? (
          !appleMusicConnected ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <AppleMusicIcon className="w-8 h-8 text-[#ff4d62]" />
              <p className="text-sm font-semibold text-white">
                Connect Apple Music to search the catalog
              </p>
              <p className="text-xs text-zinc-400 max-w-xs">
                Tracks added from Apple Music preserve ISRCs for exact
                cross-platform sync to Spotify, YouTube Music &amp; TIDAL.
              </p>
              {onConnectAppleMusic && (
                <button
                  type="button"
                  onClick={onConnectAppleMusic}
                  className="px-4 py-2 rounded-xl bg-[#fa233b] hover:bg-[#ff3b52] text-white font-semibold text-xs cursor-pointer"
                >
                  Connect Apple Music
                </button>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="p-4 border-b border-white/[0.06]">
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={amQuery}
                    onChange={(e) => setAmQuery(e.target.value)}
                    placeholder="Search Apple Music songs, artists, or albums…"
                    className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#fa233b]/70 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-500"
                  />
                  {amQuery && (
                    <button
                      type="button"
                      onClick={() => setAmQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-1">
                {amSearchError && (
                  <div className="m-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
                    {amSearchError}
                  </div>
                )}

                {!amQuery.trim() && (
                  <div className="py-16 text-center text-xs text-zinc-500">
                    Type a track title or artist name to search Apple Music.
                  </div>
                )}

                {amResults.map((track) => {
                  const isAdded = addedAmIds.has(track.catalogId);
                  const isAdding = addingAmId === track.catalogId;

                  return (
                    <div
                      key={track.catalogId}
                      className="flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/[0.04] transition-colors"
                    >
                      {track.artworkUrl ? (
                        <img
                          src={track.artworkUrl}
                          alt=""
                          className="w-11 h-11 rounded-lg object-cover bg-zinc-900 shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-500 shrink-0">
                          <Music2 className="w-4 h-4" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-zinc-100 truncate">
                          {track.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {track.artists.join(', ')}
                          {track.album ? ` · ${track.album}` : ''}
                        </p>
                      </div>

                      <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0">
                        {formatDuration(track.durationMs)}
                      </span>

                      <button
                        type="button"
                        disabled={isAdding}
                        onClick={() => void handleAddAppleMusicResult(track)}
                        className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                          isAdded
                            ? 'bg-[#fa233b]/15 text-[#ff5c70] border border-[#fa233b]/35'
                            : 'bg-white/10 hover:bg-[#fa233b] text-zinc-100 hover:text-white'
                        }`}
                      >
                        {isAdding ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Added
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            Add
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}

                {isSearchingAm && (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-[#ff4d62]" />
                    Searching Apple Music…
                  </div>
                )}
              </div>
            </div>
          )
        ) : (
          <form
            onSubmit={handleAddManual}
            className="flex-1 overflow-y-auto p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 space-y-4"
          >
            <p className="text-xs text-zinc-400 leading-relaxed">
              Add a canonical track directly to your local playlist. When you
              push to Spotify, YouTube Music, TIDAL, or Apple Music, Seiri will
              match it via each platform’s official API.
            </p>
            <div>
              <label
                htmlFor="manual-title"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Track title
              </label>
              <input
                id="manual-title"
                type="text"
                required
                autoFocus
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="e.g. Midnight City"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-600"
              />
            </div>

            <div>
              <label
                htmlFor="manual-artist"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Artist(s) <span className="text-zinc-500">(comma-separated)</span>
              </label>
              <input
                id="manual-artist"
                type="text"
                required
                value={manualArtist}
                onChange={(e) => setManualArtist(e.target.value)}
                placeholder="e.g. M83"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-600"
              />
            </div>

            <div>
              <label
                htmlFor="manual-album"
                className="block text-xs font-medium text-zinc-300 mb-1.5"
              >
                Album <span className="text-zinc-500">(optional)</span>
              </label>
              <input
                id="manual-album"
                type="text"
                value={manualAlbum}
                onChange={(e) => setManualAlbum(e.target.value)}
                placeholder="e.g. Hurry Up, We're Dreaming"
                className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-600"
              />
            </div>

            <button
              type="submit"
              disabled={!manualTitle.trim() || !manualArtist.trim() || isAddingManual}
              className="w-full py-2.5 px-4 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-sm cursor-pointer disabled:cursor-not-allowed"
            >
              {isAddingManual ? 'Adding…' : 'Add to Local Playlist'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
