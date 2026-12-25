import { useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Clock,
  FolderInput,
  GripVertical,
  Link2,
  ListMusic,
  Music2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatAddedDate, formatDuration } from '../lib/playlistUtils';
import { useMediaQuery } from '../lib/useMediaQuery';
import type {
  CanonicalTrack,
  HydratedLocalPlaylist,
  HydratedLocalTrackEntry,
  SortDirection,
  SortField,
} from '../types/playlist';

interface TrackTableProps {
  playlist: HydratedLocalPlaylist;
  isLoading: boolean;
  selectedEntryIds: Set<string>;
  isMutating: boolean;
  onToggleSelectRow: (
    entryId: string,
    shiftKey: boolean,
    visibleIds: string[],
  ) => void;
  onSelectAllVisible: (visibleIds: string[]) => void;
  onClearSelection: () => void;
  onRemoveEntries: (entryIds: string[]) => void;
  onReorderEntry: (fromIndex: number, toIndex: number) => void;
  onCommitLocalOrder: (orderedEntryIds: string[]) => void;
  onOpenTransferModal: () => void;
  onOpenAddTracks: () => void;
  onInspectTrackBindings: (track: CanonicalTrack) => void;
}

const SORT_OPTIONS: Array<{ value: SortField; label: string }> = [
  { value: 'position', label: 'Custom order' },
  { value: 'name', label: 'Title' },
  { value: 'artist', label: 'Artist' },
  { value: 'album', label: 'Album' },
  { value: 'duration', label: 'Duration' },
  { value: 'addedAt', label: 'Date added' },
];

function sortLocalEntries(
  items: readonly HydratedLocalTrackEntry[],
  field: SortField,
  direction: SortDirection,
): HydratedLocalTrackEntry[] {
  const mult = direction === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'position':
        cmp = a.position - b.position;
        break;
      case 'name':
        cmp = a.track.title.localeCompare(b.track.title, undefined, {
          sensitivity: 'base',
        });
        break;
      case 'artist':
        cmp = a.track.artists
          .join(', ')
          .localeCompare(b.track.artists.join(', '), undefined, {
            sensitivity: 'base',
          });
        break;
      case 'album':
        cmp = a.track.album.localeCompare(b.track.album, undefined, {
          sensitivity: 'base',
        });
        break;
      case 'duration':
        cmp = a.track.durationMs - b.track.durationMs;
        break;
      case 'addedAt':
        cmp = (Date.parse(a.addedAt) || 0) - (Date.parse(b.addedAt) || 0);
        break;
    }
    if (cmp !== 0) return cmp * mult;
    return a.position - b.position;
  });
}

export function TrackTable({
  playlist,
  isLoading,
  selectedEntryIds,
  isMutating,
  onToggleSelectRow,
  onSelectAllVisible,
  onClearSelection,
  onRemoveEntries,
  onReorderEntry,
  onCommitLocalOrder,
  onOpenTransferModal,
  onOpenAddTracks,
  onInspectTrackBindings,
}: TrackTableProps) {
  const isMobile = useMediaQuery('(max-width: 767px)');
  const [filterQuery, setFilterQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('position');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [dragFromIndex, setDragFromIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const prevPlaylistIdRef = useRef(playlist.id);
  if (prevPlaylistIdRef.current !== playlist.id) {
    prevPlaylistIdRef.current = playlist.id;
    if (filterQuery) setFilterQuery('');
    if (sortField !== 'position') setSortField('position');
    if (sortDirection !== 'asc') setSortDirection('asc');
  }

  const items = playlist.hydratedItems;

  const sortedAll = useMemo(
    () => sortLocalEntries(items, sortField, sortDirection),
    [items, sortField, sortDirection],
  );

  const visibleItems = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return sortedAll;
    return sortedAll.filter(
      (entry) =>
        entry.track.title.toLowerCase().includes(q) ||
        entry.track.artists.some((a) => a.toLowerCase().includes(q)) ||
        entry.track.album.toLowerCase().includes(q),
    );
  }, [sortedAll, filterQuery]);

  const visibleIds = useMemo(
    () => visibleItems.map((entry) => entry.entryId),
    [visibleItems],
  );

  const allVisibleSelected =
    visibleItems.length > 0 &&
    visibleItems.every((entry) => selectedEntryIds.has(entry.entryId));

  const isCustomOrder = sortField === 'position' && sortDirection === 'asc';
  const canDragReorder =
    isCustomOrder && filterQuery.trim() === '' && !isMutating;

  const hasOrderChanged = useMemo(() => {
    if (isCustomOrder) return false;
    return sortedAll.some((entry, idx) => entry.position !== idx);
  }, [isCustomOrder, sortedAll]);

  const handleHeaderSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const handleDragStart = (
    event: DragEvent<HTMLTableRowElement>,
    position: number,
  ) => {
    if (!canDragReorder) return;
    setDragFromIndex(position);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(position));
  };

  const handleDragOver = (
    event: DragEvent<HTMLTableRowElement>,
    position: number,
  ) => {
    if (!canDragReorder || dragFromIndex === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== position) setDragOverIndex(position);
  };

  const handleDrop = (
    event: DragEvent<HTMLTableRowElement>,
    targetPosition: number,
  ) => {
    event.preventDefault();
    if (!canDragReorder || dragFromIndex === null) return;
    const from = dragFromIndex;
    setDragFromIndex(null);
    setDragOverIndex(null);
    if (from !== targetPosition) {
      onReorderEntry(from, targetPosition);
    }
  };

  const handleDragEnd = () => {
    setDragFromIndex(null);
    setDragOverIndex(null);
  };

  const handleRowCheckboxClick = (
    event: MouseEvent<HTMLButtonElement>,
    entryId: string,
  ) => {
    event.stopPropagation();
    onToggleSelectRow(entryId, event.shiftKey, visibleIds);
  };

  if (isLoading && items.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
        <div className="w-9 h-9 rounded-full border-2 border-[#1ed760]/25 border-t-[#1ed760] animate-spin mb-3" />
        <p className="text-xs font-medium text-zinc-300">
          Loading local playlist…
        </p>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="max-w-sm text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-500 mx-auto">
            <ListMusic className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-white">
            This local playlist is empty
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Add tracks from Spotify or TIDAL search, enter songs manually, or
            pull from a linked Spotify, YouTube Music, or TIDAL playlist above.
          </p>
          <button
            type="button"
            onClick={onOpenAddTracks}
            className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            Add Tracks
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col lg:min-h-0">
      {/* Toolbar */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-white/[0.06] bg-[#0d1015] flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 flex-1 min-w-0 sm:min-w-[220px]">
          <div className="relative w-full sm:flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter tracks, artists, albums…"
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#0b0d10] border border-white/[0.08] focus:border-[#1ed760]/60 focus:outline-none text-base sm:text-xs text-zinc-100 placeholder:text-zinc-500"
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                aria-label="Clear track filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-start gap-2">
            {isMobile && visibleItems.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  allVisibleSelected
                    ? onClearSelection()
                    : onSelectAllVisible(visibleIds)
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0b0d10] border border-white/[0.08] text-xs text-zinc-300 cursor-pointer"
              >
                <span
                  className={`w-3.5 h-3.5 rounded border flex items-center justify-center ${
                    allVisibleSelected
                      ? 'bg-[#1ed760] border-[#1ed760] text-zinc-950'
                      : 'border-zinc-600'
                  }`}
                >
                  {allVisibleSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </span>
                <span>{allVisibleSelected ? 'Deselect all' : 'Select all'}</span>
              </button>
            )}

            <div className="flex items-center gap-1.5 ml-auto sm:ml-0">
              <label htmlFor="track-sort" className="text-[11px] text-zinc-500">
                Sort:
              </label>
              <select
                id="track-sort"
                value={sortField}
                onChange={(e) => {
                  setSortField(e.target.value as SortField);
                  setSortDirection('asc');
                }}
                className="px-2.5 py-1.5 rounded-lg bg-[#0b0d10] border border-white/[0.08] text-base sm:text-xs text-zinc-200 focus:outline-none focus:border-[#1ed760]/60 cursor-pointer"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() =>
                  setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'))
                }
                title="Toggle sort direction"
                aria-label="Toggle sort direction"
                className="p-2 sm:p-1.5 rounded-lg bg-[#0b0d10] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 transition-colors cursor-pointer"
              >
                {sortDirection === 'asc' ? (
                  <ArrowUp className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasOrderChanged && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSortField('position');
                  setSortDirection('asc');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] text-xs text-zinc-300 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset view
              </button>
              <button
                type="button"
                disabled={isMutating}
                onClick={() => {
                  onCommitLocalOrder(sortedAll.map((entry) => entry.entryId));
                  setSortField('position');
                  setSortDirection('asc');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1ed760] hover:bg-[#22e668] disabled:opacity-40 text-zinc-950 font-semibold text-xs cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Local Order
              </button>
            </>
          )}

          {canDragReorder && selectedEntryIds.size === 0 && (
            <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
              <GripVertical className="w-3.5 h-3.5" />
              Drag rows to reorder
            </span>
          )}
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {selectedEntryIds.size > 0 && (
        <div className="px-4 sm:px-6 py-2.5 bg-[#1ed760]/10 border-b border-[#1ed760]/25 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="font-semibold text-[#1ed760] tabular-nums">
              {selectedEntryIds.size}{' '}
              {selectedEntryIds.size === 1 ? 'track' : 'tracks'} selected
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-zinc-300 hover:text-white underline underline-offset-2 cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenTransferModal}
              disabled={isMutating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Copy / Move to Playlist…</span>
              <span className="sm:hidden">Copy / Move</span>
            </button>

            <button
              type="button"
              onClick={() => onRemoveEntries(Array.from(selectedEntryIds))}
              disabled={isMutating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-xs font-medium text-rose-200 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Remove Selected</span>
              <span className="sm:hidden">Remove</span>
            </button>
          </div>
        </div>
      )}

      {/* Track List (Mobile Cards vs Desktop Table) */}
      <div className="lg:flex-1 lg:overflow-auto pb-[max(1rem,env(safe-area-inset-bottom))] lg:pb-0">
        {visibleItems.length === 0 ? (
          <div className="py-16 text-center text-xs text-zinc-400">
            No tracks match <span className="text-white">“{filterQuery}”</span>.
          </div>
        ) : isMobile ? (
          <div className="divide-y divide-white/[0.06]">
            {visibleItems.map((entry) => {
              const { track } = entry;
              const isSelected = selectedEntryIds.has(entry.entryId);
              return (
                <div
                  key={entry.entryId}
                  className={`px-4 py-3 space-y-2 transition-colors ${
                    isSelected ? 'bg-[#1ed760]/[0.08]' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      aria-label={`Select ${track.title}`}
                      onClick={(e) => handleRowCheckboxClick(e, entry.entryId)}
                      className="p-1 -ml-1 flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'bg-[#1ed760] border-[#1ed760] text-zinc-950'
                            : 'border-zinc-600'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>

                    {track.artworkUrl ? (
                      <img
                        src={track.artworkUrl}
                        alt=""
                        loading="lazy"
                        className="w-10 h-10 rounded-md object-cover bg-zinc-900 shrink-0 ring-1 ring-white/10"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-md bg-zinc-800/90 flex items-center justify-center text-zinc-500 shrink-0">
                        <Music2 className="w-4 h-4" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[10px] text-zinc-500 tabular-nums shrink-0">
                          {entry.position + 1}
                        </span>
                        <span className="text-[13px] font-medium text-zinc-100 truncate">
                          {track.title}
                        </span>
                        {track.explicit && (
                          <span className="px-1 rounded text-[9px] font-bold bg-zinc-700/80 text-zinc-300 shrink-0">
                            E
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">
                        {track.artists.join(', ') || 'Unknown Artist'}
                        {track.album ? ` · ${track.album}` : ''}
                      </p>
                    </div>

                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums shrink-0">
                      {formatDuration(track.durationMs)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pl-7">
                    <button
                      type="button"
                      onClick={() => onInspectTrackBindings(track)}
                      title="Inspect or pin Spotify, YouTube, TIDAL & Apple Music track bindings"
                      className="inline-flex items-center gap-1 py-1 cursor-pointer"
                    >
                      <span
                        className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                          track.spotify
                            ? 'bg-[#1ed760]/15 border-[#1ed760]/30 text-[#1ed760]'
                            : 'bg-white/[0.03] border-white/[0.08] text-zinc-500'
                        }`}
                      >
                        SP
                      </span>
                      <span
                        className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                          track.youtube
                            ? 'bg-rose-500/15 border-rose-400/35 text-rose-300'
                            : 'bg-white/[0.03] border-white/[0.08] text-zinc-500'
                        }`}
                      >
                        YT
                      </span>
                      <span
                        className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                          track.tidal
                            ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300'
                            : 'bg-white/[0.03] border-white/[0.08] text-zinc-500'
                        }`}
                      >
                        TD
                      </span>
                      <span
                        className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
                          track.appleMusic
                            ? 'bg-[#fa233b]/15 border-[#fa233b]/35 text-[#ff5c70]'
                            : 'bg-white/[0.03] border-white/[0.08] text-zinc-500'
                        }`}
                      >
                        AM
                      </span>
                    </button>

                    <div className="inline-flex items-center gap-1">
                      {canDragReorder && (
                        <>
                          <button
                            type="button"
                            disabled={entry.position === 0}
                            onClick={() =>
                              onReorderEntry(entry.position, entry.position - 1)
                            }
                            aria-label={`Move ${track.title} up`}
                            className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/10 text-zinc-300 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={entry.position === items.length - 1}
                            onClick={() =>
                              onReorderEntry(entry.position, entry.position + 1)
                            }
                            aria-label={`Move ${track.title} down`}
                            className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/10 text-zinc-300 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => onInspectTrackBindings(track)}
                        aria-label={`Edit links for ${track.title}`}
                        className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/10 text-zinc-300 cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={() => onRemoveEntries([entry.entryId])}
                        aria-label={`Remove ${track.title}`}
                        className="p-2 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 text-zinc-300 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#0b0d10]/95 backdrop-blur-md border-b border-white/[0.07] text-[11px] font-medium uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="w-10 pl-4 pr-1 py-2.5">
                  <button
                    type="button"
                    aria-label={
                      allVisibleSelected
                        ? 'Deselect all visible tracks'
                        : 'Select all visible tracks'
                    }
                    onClick={() =>
                      allVisibleSelected
                        ? onClearSelection()
                        : onSelectAllVisible(visibleIds)
                    }
                    className={`w-4 h-4 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                      allVisibleSelected
                        ? 'bg-[#1ed760] border-[#1ed760] text-zinc-950'
                        : 'border-zinc-600 hover:border-zinc-400'
                    }`}
                  >
                    {allVisibleSelected && (
                      <Check className="w-3 h-3 stroke-[3]" />
                    )}
                  </button>
                </th>
                <th className="w-12 px-2 py-2.5 font-mono">#</th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('name')}
                    className="inline-flex items-center gap-1 hover:text-zinc-200 cursor-pointer uppercase"
                  >
                    Title
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="hidden md:table-cell px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('album')}
                    className="inline-flex items-center gap-1 hover:text-zinc-200 cursor-pointer uppercase"
                  >
                    Album
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="w-28 px-2 py-2.5">Links</th>
                <th className="hidden xl:table-cell w-28 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('addedAt')}
                    className="inline-flex items-center gap-1 hover:text-zinc-200 cursor-pointer uppercase"
                  >
                    Added
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="w-20 px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('duration')}
                    className="inline-flex items-center gap-1 hover:text-zinc-200 cursor-pointer ml-auto"
                    title="Sort by duration"
                  >
                    <Clock className="w-3.5 h-3.5" />
                  </button>
                </th>
                <th className="w-28 pr-4 pl-2 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04] text-sm">
              {visibleItems.map((entry) => {
                const { track } = entry;
                const isSelected = selectedEntryIds.has(entry.entryId);
                const isDragTarget =
                  dragOverIndex === entry.position &&
                  dragFromIndex !== null &&
                  dragFromIndex !== entry.position;

                return (
                  <tr
                    key={entry.entryId}
                    draggable={canDragReorder}
                    onDragStart={(e) => handleDragStart(e, entry.position)}
                    onDragOver={(e) => handleDragOver(e, entry.position)}
                    onDrop={(e) => handleDrop(e, entry.position)}
                    onDragEnd={handleDragEnd}
                    className={`group transition-colors ${
                      isSelected
                        ? 'bg-[#1ed760]/[0.08]'
                        : 'hover:bg-white/[0.03]'
                    } ${dragFromIndex === entry.position ? 'opacity-40' : ''} ${
                      isDragTarget ? 'ring-2 ring-inset ring-[#1ed760]/70' : ''
                    }`}
                  >
                    <td className="pl-4 pr-1 py-2.5 align-middle">
                      <button
                        type="button"
                        aria-label={`Select ${track.title}`}
                        onClick={(e) => handleRowCheckboxClick(e, entry.entryId)}
                        className={`w-4 h-4 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#1ed760] border-[#1ed760] text-zinc-950'
                            : 'border-zinc-700 group-hover:border-zinc-500'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </button>
                    </td>

                    <td className="px-2 py-2.5 align-middle font-mono text-xs text-zinc-500 tabular-nums">
                      <div className="flex items-center gap-1">
                        {canDragReorder && (
                          <GripVertical className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-400 cursor-grab active:cursor-grabbing shrink-0" />
                        )}
                        <span>{entry.position + 1}</span>
                      </div>
                    </td>

                    <td className="px-3 py-2.5 align-middle max-w-[320px]">
                      <div className="flex items-center gap-3 min-w-0">
                        {track.artworkUrl ? (
                          <img
                            src={track.artworkUrl}
                            alt=""
                            loading="lazy"
                            className="w-10 h-10 rounded-md object-cover bg-zinc-900 shrink-0 ring-1 ring-white/10"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-md bg-zinc-800/90 flex items-center justify-center text-zinc-500 shrink-0">
                            <Music2 className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[13px] font-medium text-zinc-100 truncate">
                              {track.title}
                            </span>
                            {track.explicit && (
                              <span className="px-1 rounded text-[9px] font-bold bg-zinc-700/80 text-zinc-300 shrink-0">
                                E
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-400 truncate mt-0.5">
                            {track.artists.join(', ') || 'Unknown Artist'}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="hidden md:table-cell px-3 py-2.5 align-middle max-w-[200px]">
                      <span className="text-xs text-zinc-400 truncate block">
                        {track.album || '—'}
                      </span>
                    </td>

                    {/* Cross-platform binding badges */}
                    <td className="px-2 py-2.5 align-middle">
                      <button
                        type="button"
                        onClick={() => onInspectTrackBindings(track)}
                        title="Inspect or pin Spotify, YouTube, TIDAL & Apple Music track bindings"
                        className="inline-flex items-center gap-1 cursor-pointer group/link"
                      >
                        <span
                          className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border transition-colors ${
                            track.spotify
                              ? 'bg-[#1ed760]/15 border-[#1ed760]/30 text-[#1ed760]'
                              : 'bg-white/[0.03] border-white/[0.08] text-zinc-600 group-hover/link:text-zinc-300'
                          }`}
                        >
                          SP
                        </span>
                        <span
                          className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border transition-colors ${
                            track.youtube
                              ? 'bg-rose-500/15 border-rose-400/35 text-rose-300'
                              : 'bg-white/[0.03] border-white/[0.08] text-zinc-600 group-hover/link:text-zinc-300'
                          }`}
                        >
                          YT
                        </span>
                        <span
                          className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border transition-colors ${
                            track.tidal
                              ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300'
                              : 'bg-white/[0.03] border-white/[0.08] text-zinc-600 group-hover/link:text-zinc-300'
                          }`}
                        >
                          TD
                        </span>
                        <span
                          className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border transition-colors ${
                            track.appleMusic
                              ? 'bg-[#fa233b]/15 border-[#fa233b]/35 text-[#ff5c70]'
                              : 'bg-white/[0.03] border-white/[0.08] text-zinc-600 group-hover/link:text-zinc-300'
                          }`}
                        >
                          AM
                        </span>
                      </button>
                    </td>

                    <td className="hidden xl:table-cell px-3 py-2.5 align-middle text-xs text-zinc-500 whitespace-nowrap tabular-nums">
                      {formatAddedDate(entry.addedAt)}
                    </td>

                    <td className="px-3 py-2.5 align-middle text-right font-mono text-xs text-zinc-400 tabular-nums">
                      {formatDuration(track.durationMs)}
                    </td>

                    <td className="pr-4 pl-2 py-2.5 align-middle text-right">
                      <div className="inline-flex items-center justify-end gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                        {canDragReorder && (
                          <>
                            <button
                              type="button"
                              disabled={entry.position === 0}
                              onClick={() =>
                                onReorderEntry(
                                  entry.position,
                                  entry.position - 1,
                                )
                              }
                              title="Move track up"
                              className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={entry.position === items.length - 1}
                              onClick={() =>
                                onReorderEntry(
                                  entry.position,
                                  entry.position + 1,
                                )
                              }
                              title="Move track down"
                              className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => onInspectTrackBindings(track)}
                          title="Edit track platform links"
                          className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => onRemoveEntries([entry.entryId])}
                          title="Remove from local playlist"
                          className="p-1.5 rounded-md hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
