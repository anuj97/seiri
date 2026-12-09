import { useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Clock,
  ExternalLink,
  FolderInput,
  GripVertical,
  ListMusic,
  Lock,
  Music2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  filterTracks,
  formatAddedDate,
  formatDuration,
  sortTracks,
} from '../lib/playlistUtils';
import type {
  ManagedTrackItem,
  PlaylistSummary,
  SortDirection,
  SortField,
} from '../types/playlist';

interface TrackTableProps {
  playlist: PlaylistSummary;
  tracks: ManagedTrackItem[];
  isLoading: boolean;
  loadProgress: { loaded: number; total: number } | null;
  tracksError: { status?: number; title: string; detail: string } | null;
  selectedRowKeys: Set<string>;
  isMutating: boolean;
  onToggleSelectRow: (rowKey: string, shiftKey: boolean, visibleKeys: string[]) => void;
  onSelectAllVisible: (visibleKeys: string[]) => void;
  onClearSelection: () => void;
  onRemoveRows: (rowKeys: Set<string>) => void;
  onReorderTrack: (fromIndex: number, toIndex: number) => void;
  onCommitOrder: (orderedUris: string[]) => void;
  onOpenTransferModal: () => void;
  onOpenAddTracks: () => void;
  onRetryLoad: () => void;
}

const SORT_OPTIONS: Array<{ value: SortField; label: string }> = [
  { value: 'position', label: 'Custom order' },
  { value: 'name', label: 'Title' },
  { value: 'artist', label: 'Artist' },
  { value: 'album', label: 'Album' },
  { value: 'duration', label: 'Duration' },
  { value: 'addedAt', label: 'Date added' },
];

export function TrackTable({
  playlist,
  tracks,
  isLoading,
  loadProgress,
  tracksError,
  selectedRowKeys,
  isMutating,
  onToggleSelectRow,
  onSelectAllVisible,
  onClearSelection,
  onRemoveRows,
  onReorderTrack,
  onCommitOrder,
  onOpenTransferModal,
  onOpenAddTracks,
  onRetryLoad,
}: TrackTableProps) {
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

  const sortedAll = useMemo(
    () => sortTracks(tracks, sortField, sortDirection),
    [tracks, sortField, sortDirection],
  );

  const visibleTracks = useMemo(
    () => filterTracks(sortedAll, filterQuery),
    [sortedAll, filterQuery],
  );

  const visibleKeys = useMemo(
    () => visibleTracks.map((item) => item.rowKey),
    [visibleTracks],
  );

  const allVisibleSelected =
    visibleTracks.length > 0 &&
    visibleTracks.every((item) => selectedRowKeys.has(item.rowKey));

  const isCustomOrder = sortField === 'position' && sortDirection === 'asc';
  const canDragReorder =
    playlist.canEdit &&
    isCustomOrder &&
    filterQuery.trim() === '' &&
    !isMutating;

  const hasOrderChanged = useMemo(() => {
    if (isCustomOrder) return false;
    return sortedAll.some((item, idx) => item.position !== idx);
  }, [isCustomOrder, sortedAll]);

  const hasLocalFiles = useMemo(
    () => tracks.some((item) => item.isLocal),
    [tracks],
  );

  const handleHeaderSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((dir) => (dir === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const handleDragStart = (event: DragEvent<HTMLTableRowElement>, position: number) => {
    if (!canDragReorder) return;
    setDragFromIndex(position);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(position));
  };

  const handleDragOver = (event: DragEvent<HTMLTableRowElement>, position: number) => {
    if (!canDragReorder || dragFromIndex === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== position) {
      setDragOverIndex(position);
    }
  };

  const handleDrop = (event: DragEvent<HTMLTableRowElement>, targetPosition: number) => {
    event.preventDefault();
    if (!canDragReorder || dragFromIndex === null) return;
    const from = dragFromIndex;
    setDragFromIndex(null);
    setDragOverIndex(null);
    if (from !== targetPosition) {
      onReorderTrack(from, targetPosition);
    }
  };

  const handleDragEnd = () => {
    setDragFromIndex(null);
    setDragOverIndex(null);
  };

  const handleRowCheckboxClick = (
    event: MouseEvent<HTMLButtonElement>,
    rowKey: string,
  ) => {
    event.stopPropagation();
    onToggleSelectRow(rowKey, event.shiftKey, visibleKeys);
  };

  // Loading state
  if (isLoading && tracks.length === 0) {
    const pct =
      loadProgress && loadProgress.total > 0
        ? Math.min(100, Math.round((loadProgress.loaded / loadProgress.total) * 100))
        : null;

    return (
      <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
        <div className="w-10 h-10 rounded-full border-2 border-[#1ed760]/25 border-t-[#1ed760] animate-spin mb-4" />
        <p className="text-sm font-medium text-zinc-200">
          Loading playlist tracks…
        </p>
        {loadProgress && loadProgress.total > 0 && (
          <div className="mt-3 w-56 space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#1ed760] transition-all duration-200"
                style={{ width: `${pct ?? 0}%` }}
              />
            </div>
            <p className="text-[11px] font-mono text-zinc-400 tabular-nums">
              {loadProgress.loaded.toLocaleString()} /{' '}
              {loadProgress.total.toLocaleString()} tracks
            </p>
          </div>
        )}
      </div>
    );
  }

  // Error state (including tailored Spotify 2026 403 explanation for followed playlists)
  if (tracksError) {
    const isForbiddenFollowed =
      tracksError.status === 403 && !playlist.canEdit;

    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="max-w-md w-full rounded-2xl bg-[#12151b] border border-white/[0.08] p-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-300 flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h3 className="text-base font-semibold text-white">
            {isForbiddenFollowed
              ? 'Tracks restricted by Spotify Development Mode'
              : tracksError.title}
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            {isForbiddenFollowed
              ? 'In Spotify’s 2026 Web API, Development Mode apps can only inspect track lists for playlists you own or collaborate on. Public or editorial playlists owned by other accounts return 403 Forbidden.'
              : tracksError.detail}
          </p>
          <div className="pt-2 flex items-center justify-center gap-2">
            <a
              href={playlist.externalUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open in Spotify
            </a>
            {!isForbiddenFollowed && (
              <button
                type="button"
                onClick={onRetryLoad}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Empty playlist state
  if (tracks.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="max-w-sm text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-500 mx-auto">
            <ListMusic className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-white">
            This playlist is empty
          </h3>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Search the Spotify catalog or paste track URLs and URIs to start
            building this playlist.
          </p>
          {playlist.canEdit && (
            <button
              type="button"
              onClick={onOpenAddTracks}
              className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              Add Tracks
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Toolbar */}
      <div className="px-6 py-3 border-b border-white/[0.06] bg-[#0d1015] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter tracks, artists, albums…"
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#0b0d10] border border-white/[0.08] focus:border-[#1ed760]/60 focus:outline-none text-xs text-zinc-100 placeholder:text-zinc-500"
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

          <div className="flex items-center gap-1.5">
            <label htmlFor="track-sort" className="text-[11px] text-zinc-500">
              Sort:
            </label>
            <select
              id="track-sort"
              value={sortField}
              onChange={(e) => {
                const next = e.target.value as SortField;
                setSortField(next);
                setSortDirection('asc');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#0b0d10] border border-white/[0.08] text-xs text-zinc-200 focus:outline-none focus:border-[#1ed760]/60 cursor-pointer"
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
              title={
                sortDirection === 'asc'
                  ? 'Ascending order (click to flip)'
                  : 'Descending order (click to flip)'
              }
              className="p-1.5 rounded-lg bg-[#0b0d10] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 transition-colors cursor-pointer"
            >
              {sortDirection === 'asc' ? (
                <ArrowUp className="w-3.5 h-3.5" />
              ) : (
                <ArrowDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Right contextual controls */}
        <div className="flex items-center gap-2">
          {hasOrderChanged && playlist.canEdit && (
            <>
              <button
                type="button"
                onClick={() => {
                  setSortField('position');
                  setSortDirection('asc');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] text-xs text-zinc-300 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset view
              </button>
              <button
                type="button"
                disabled={isMutating || hasLocalFiles}
                title={
                  hasLocalFiles
                    ? 'Spotify Web API cannot rewrite playlists containing local files'
                    : 'Persist this sorted order to your Spotify playlist'
                }
                onClick={() => {
                  onCommitOrder(sortedAll.map((item) => item.uri));
                  setSortField('position');
                  setSortDirection('asc');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1ed760] hover:bg-[#22e668] disabled:opacity-40 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Order to Spotify
              </button>
            </>
          )}

          {canDragReorder && selectedRowKeys.size === 0 && (
            <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
              <GripVertical className="w-3.5 h-3.5" />
              Drag rows to reorder
            </span>
          )}
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {selectedRowKeys.size > 0 && (
        <div className="px-6 py-2.5 bg-[#1ed760]/10 border-b border-[#1ed760]/25 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="font-semibold text-[#1ed760] tabular-nums">
              {selectedRowKeys.size}{' '}
              {selectedRowKeys.size === 1 ? 'track' : 'tracks'} selected
            </span>
            <button
              type="button"
              onClick={onClearSelection}
              className="text-zinc-300 hover:text-white underline underline-offset-2 cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenTransferModal}
              disabled={isMutating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" />
              Copy / Move to Playlist…
            </button>

            {playlist.canEdit && (
              <button
                type="button"
                onClick={() => onRemoveRows(selectedRowKeys)}
                disabled={isMutating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-xs font-medium text-rose-200 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Selected
              </button>
            )}
          </div>
        </div>
      )}

      {/* Table */}
      <div className="flex-1 overflow-auto">
        {visibleTracks.length === 0 ? (
          <div className="py-16 text-center text-xs text-zinc-400">
            No tracks match <span className="text-white">“{filterQuery}”</span>.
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
                        : onSelectAllVisible(visibleKeys)
                    }
                    className={`w-4 h-4 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                      allVisibleSelected
                        ? 'bg-[#1ed760] border-[#1ed760] text-zinc-950'
                        : 'border-zinc-600 hover:border-zinc-400'
                    }`}
                  >
                    {allVisibleSelected && <Check className="w-3 h-3 stroke-[3]" />}
                  </button>
                </th>
                <th className="w-12 px-2 py-2.5 font-mono">#</th>
                <th className="px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('name')}
                    className="inline-flex items-center gap-1 hover:text-zinc-200 transition-colors cursor-pointer uppercase"
                  >
                    Title
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="hidden md:table-cell px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('album')}
                    className="inline-flex items-center gap-1 hover:text-zinc-200 transition-colors cursor-pointer uppercase"
                  >
                    Album
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="hidden lg:table-cell w-32 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('addedAt')}
                    className="inline-flex items-center gap-1 hover:text-zinc-200 transition-colors cursor-pointer uppercase"
                  >
                    Added
                    <ArrowUpDown className="w-3 h-3 opacity-60" />
                  </button>
                </th>
                <th className="w-20 px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleHeaderSort('duration')}
                    className="inline-flex items-center gap-1 hover:text-zinc-200 transition-colors cursor-pointer ml-auto"
                    title="Sort by duration"
                  >
                    <Clock className="w-3.5 h-3.5" />
                  </button>
                </th>
                <th className="w-28 pr-4 pl-2 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04] text-sm">
              {visibleTracks.map((track) => {
                const isSelected = selectedRowKeys.has(track.rowKey);
                const isDragTarget =
                  dragOverIndex === track.position &&
                  dragFromIndex !== null &&
                  dragFromIndex !== track.position;

                return (
                  <tr
                    key={track.rowKey}
                    draggable={canDragReorder}
                    onDragStart={(e) => handleDragStart(e, track.position)}
                    onDragOver={(e) => handleDragOver(e, track.position)}
                    onDrop={(e) => handleDrop(e, track.position)}
                    onDragEnd={handleDragEnd}
                    className={`group transition-colors ${
                      isSelected
                        ? 'bg-[#1ed760]/[0.08]'
                        : 'hover:bg-white/[0.03]'
                    } ${
                      dragFromIndex === track.position ? 'opacity-40' : ''
                    } ${
                      isDragTarget ? 'ring-2 ring-inset ring-[#1ed760]/70' : ''
                    }`}
                  >
                    {/* Checkbox */}
                    <td className="pl-4 pr-1 py-2.5 align-middle">
                      <button
                        type="button"
                        aria-label={`Select ${track.name}`}
                        onClick={(e) => handleRowCheckboxClick(e, track.rowKey)}
                        className={`w-4 h-4 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#1ed760] border-[#1ed760] text-zinc-950'
                            : 'border-zinc-700 group-hover:border-zinc-500'
                        }`}
                      >
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </button>
                    </td>

                    {/* Position & drag grip */}
                    <td className="px-2 py-2.5 align-middle font-mono text-xs text-zinc-500 tabular-nums">
                      <div className="flex items-center gap-1">
                        {canDragReorder && (
                          <GripVertical className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-400 cursor-grab active:cursor-grabbing shrink-0" />
                        )}
                        <span>{track.position + 1}</span>
                      </div>
                    </td>

                    {/* Track Title + Cover + Artists */}
                    <td className="px-3 py-2.5 align-middle max-w-[340px]">
                      <div className="flex items-center gap-3 min-w-0">
                        {track.albumImage ? (
                          <img
                            src={track.albumImage}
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
                              {track.name}
                            </span>
                            {track.explicit && (
                              <span
                                title="Explicit"
                                className="px-1 py-0.2 rounded text-[9px] font-bold bg-zinc-700/80 text-zinc-300 shrink-0"
                              >
                                E
                              </span>
                            )}
                            {track.isLocal && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-medium bg-amber-500/20 text-amber-300 shrink-0">
                                Local
                              </span>
                            )}
                            {track.isEpisode && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-medium bg-sky-500/20 text-sky-300 shrink-0">
                                Podcast
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-zinc-400 truncate mt-0.5">
                            {track.artists.join(', ') || 'Unknown Artist'}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Album */}
                    <td className="hidden md:table-cell px-3 py-2.5 align-middle max-w-[220px]">
                      <span className="text-xs text-zinc-400 truncate block">
                        {track.albumName}
                      </span>
                    </td>

                    {/* Added date */}
                    <td className="hidden lg:table-cell px-3 py-2.5 align-middle text-xs text-zinc-500 whitespace-nowrap tabular-nums">
                      {formatAddedDate(track.addedAt)}
                    </td>

                    {/* Duration */}
                    <td className="px-3 py-2.5 align-middle text-right font-mono text-xs text-zinc-400 tabular-nums">
                      {formatDuration(track.durationMs)}
                    </td>

                    {/* Quick row actions */}
                    <td className="pr-4 pl-2 py-2.5 align-middle text-right">
                      <div className="inline-flex items-center justify-end gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                        {canDragReorder && (
                          <>
                            <button
                              type="button"
                              disabled={track.position === 0}
                              onClick={() =>
                                onReorderTrack(track.position, track.position - 1)
                              }
                              title="Move track up"
                              className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={track.position === tracks.length - 1}
                              onClick={() =>
                                onReorderTrack(track.position, track.position + 1)
                              }
                              title="Move track down"
                              className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}

                        {track.externalUrl && (
                          <a
                            href={track.externalUrl}
                            target="_blank"
                            rel="noreferrer"
                            title="Open track in Spotify"
                            className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}

                        {playlist.canEdit && (
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => onRemoveRows(new Set([track.rowKey]))}
                            title="Remove from playlist"
                            className="p-1.5 rounded-md hover:bg-rose-500/20 text-zinc-400 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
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
