import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Link2,
  Loader2,
  Music2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { formatDuration, parseSpotifyTrackUris } from '../lib/playlistUtils';
import type { SearchTrackResult, SearchTracksPage } from '../types/playlist';

interface AddTracksDrawerProps {
  open: boolean;
  playlistName: string;
  onClose: () => void;
  onSearch: (query: string, offset?: number) => Promise<SearchTracksPage>;
  onAddUris: (uris: string[], position?: number) => Promise<void>;
}

export function AddTracksDrawer({
  open,
  playlistName,
  onClose,
  onSearch,
  onAddUris,
}: AddTracksDrawerProps) {
  const [tab, setTab] = useState<'search' | 'paste'>('search');
  const [insertAtTop, setInsertAtTop] = useState(false);

  // Search state
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchTrackResult[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [addingUri, setAddingUri] = useState<string | null>(null);
  const [addedUris, setAddedUris] = useState<Set<string>>(new Set());

  // Paste URIs state
  const [pasteText, setPasteText] = useState('');
  const [isAddingBatch, setIsAddingBatch] = useState(false);

  const parsedUris = useMemo(
    () => parseSpotifyTrackUris(pasteText),
    [pasteText],
  );

  // Reset added feedback when reopened
  useEffect(() => {
    if (open) {
      setAddedUris(new Set());
      setSearchError(null);
    }
  }, [open]);

  // Debounced search
  useEffect(() => {
    if (!open || tab !== 'search') return;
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
        const page = await onSearch(trimmed, 0);
        if (!cancelled) {
          setResults(page.items);
          setTotal(page.total);
          setHasMore(page.hasMore);
        }
      } catch (err) {
        if (!cancelled) {
          setSearchError(
            err instanceof Error ? err.message : 'Search request failed.',
          );
        }
      } finally {
        if (!cancelled) {
          setIsSearching(false);
        }
      }
    }, 320);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, tab, query, onSearch]);

  if (!open) return null;

  const handleLoadMore = async () => {
    if (isSearching || !hasMore) return;
    setIsSearching(true);
    try {
      const page = await onSearch(query.trim(), results.length);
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

  const handleAddSingle = async (uri: string) => {
    setAddingUri(uri);
    try {
      await onAddUris([uri], insertAtTop ? 0 : undefined);
      setAddedUris((prev) => new Set(prev).add(uri));
    } finally {
      setAddingUri(null);
    }
  };

  const handleBatchAdd = async () => {
    if (parsedUris.length === 0 || isAddingBatch) return;
    setIsAddingBatch(true);
    try {
      await onAddUris(parsedUris, insertAtTop ? 0 : undefined);
      setPasteText('');
      onClose();
    } finally {
      setIsAddingBatch(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/65 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-lg h-full bg-[#11151b] border-l border-white/10 shadow-2xl flex flex-col">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white">Add Tracks</h2>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              Target: <span className="text-zinc-200">{playlistName}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add tracks drawer"
            className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs + Insert Position */}
        <div className="px-5 py-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3 bg-[#0e1116]">
          <div className="flex gap-1 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.07]">
            <button
              type="button"
              onClick={() => setTab('search')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                tab === 'search'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Search Catalog
            </button>
            <button
              type="button"
              onClick={() => setTab('paste')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                tab === 'paste'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Paste URLs / URIs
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

        {/* Tab Body */}
        {tab === 'search' ? (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="p-4 border-b border-white/[0.06]">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search songs, artists, or albums…"
                  className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-sm text-white placeholder:text-zinc-500"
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
              <p className="text-[11px] text-zinc-500 mt-2">
                Queries Spotify’s catalog in batches of 10 (2026 Web API limit).
              </p>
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

              {query.trim() && !isSearching && results.length === 0 && !searchError && (
                <div className="py-16 text-center text-xs text-zinc-400">
                  No tracks found for <span className="text-white">“{query}”</span>.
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
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-semibold text-zinc-100 truncate">
                          {track.name}
                        </p>
                        {track.explicit && (
                          <span className="px-1 rounded text-[9px] font-bold bg-zinc-700 text-zinc-300">
                            E
                          </span>
                        )}
                      </div>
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
                      onClick={() => handleAddSingle(track.uri)}
                      className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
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
                    onClick={handleLoadMore}
                    className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                  >
                    Load more ({results.length} of {total.toLocaleString()})
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col p-5 gap-4">
            <div>
              <label
                htmlFor="paste-spotify-uris"
                className="block text-xs font-medium text-zinc-300 mb-2"
              >
                Paste Spotify track or episode URLs / URIs
              </label>
              <textarea
                id="paste-spotify-uris"
                rows={9}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={
                  'https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8\nspotify:track:2Fxmhks0bxGSBdJ92vM42m\n\nPaste links from Spotify, CSV exports, or notes—valid IDs are extracted automatically.'
                }
                className="w-full p-3.5 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-xs font-mono text-zinc-200 placeholder:text-zinc-600 resize-none leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400 tabular-nums">
                {parsedUris.length === 0
                  ? 'No valid Spotify track/episode links detected yet'
                  : `${parsedUris.length} unique ${
                      parsedUris.length === 1 ? 'item' : 'items'
                    } ready to add`}
              </span>
              {pasteText && (
                <button
                  type="button"
                  onClick={() => setPasteText('')}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={parsedUris.length === 0 || isAddingBatch}
              onClick={handleBatchAdd}
              className="mt-auto w-full py-2.5 px-4 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {isAddingBatch
                ? 'Adding items…'
                : `Add ${parsedUris.length || ''} ${
                    parsedUris.length === 1 ? 'Item' : 'Items'
                  } to Playlist`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
