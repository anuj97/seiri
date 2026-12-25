import { useMemo, useState } from 'react';
import { CheckCircle2, Layers2, Trash2, X } from 'lucide-react';
import type { DedupeMode, HydratedLocalTrackEntry } from '../types/playlist';

interface DedupeModalProps {
  open: boolean;
  playlistName: string;
  entries: HydratedLocalTrackEntry[];
  isProcessing: boolean;
  onClose: () => void;
  onConfirmDedupe: (entryIdsToRemove: string[]) => Promise<void>;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s*\((remaster(ed)?|deluxe|feat\.?[^)]*|radio edit)[^)]*\)/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function DedupeModal({
  open,
  playlistName,
  entries,
  isProcessing,
  onClose,
  onConfirmDedupe,
}: DedupeModalProps) {
  const [mode, setMode] = useState<DedupeMode>('exact-uri');

  const groups = useMemo(() => {
    const map = new Map<string, HydratedLocalTrackEntry[]>();
    for (const entry of entries) {
      const key =
        mode === 'exact-uri'
          ? entry.trackId
          : `${normalizeText(entry.track.title)}::${entry.track.artists
              .map(normalizeText)
              .sort()
              .join(',')}`;
      const list = map.get(key);
      if (list) list.push(entry);
      else map.set(key, [entry]);
    }

    return Array.from(map.entries())
      .filter(([, list]) => list.length > 1)
      .map(([key, list]) => ({
        key,
        kept: list[0],
        duplicates: list.slice(1),
      }));
  }, [entries, mode]);

  const removableIds = useMemo(
    () => groups.flatMap((g) => g.duplicates.map((d) => d.entryId)),
    [groups],
  );

  if (!open) return null;

  const handleConfirm = async () => {
    if (removableIds.length === 0 || isProcessing) return;
    await onConfirmDedupe(removableIds);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[85dvh] pb-[env(safe-area-inset-bottom)]">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-400/25 text-amber-300 flex items-center justify-center shrink-0">
              <Layers2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                Deduplicate Local Playlist
              </h2>
              <p className="text-xs text-zinc-400 truncate">{playlistName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 sm:p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-3 bg-[#0e1116] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
          <div className="grid grid-cols-2 sm:flex gap-1 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.07] w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setMode('exact-uri')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md text-xs font-medium cursor-pointer truncate ${
                mode === 'exact-uri'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Exact Canonical Track
            </button>
            <button
              type="button"
              onClick={() => setMode('title-artist')}
              className={`px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md text-xs font-medium cursor-pointer truncate ${
                mode === 'title-artist'
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Same Title + Artist
            </button>
          </div>
          <span className="text-xs text-zinc-400 tabular-nums">
            {removableIds.length}{' '}
            {removableIds.length === 1 ? 'duplicate' : 'duplicates'} found
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {groups.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <CheckCircle2 className="w-9 h-9 text-[#1ed760] mx-auto" />
              <p className="text-sm font-semibold text-white">
                No duplicates found
              </p>
              <p className="text-xs text-zinc-400 max-w-xs mx-auto">
                Every track in this local playlist is unique.
              </p>
            </div>
          ) : (
            groups.map((group) => (
              <div
                key={group.key}
                className="rounded-xl bg-[#0b0d10] border border-white/[0.07] p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {group.kept.track.title}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {group.kept.track.artists.join(', ')}
                    </p>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#1ed760]/15 text-[#1ed760] shrink-0">
                    Keep #{group.kept.position + 1}
                  </span>
                </div>

                <div className="pt-1.5 border-t border-white/[0.05] space-y-1">
                  {group.duplicates.map((dup) => (
                    <div
                      key={dup.entryId}
                      className="flex items-center justify-between text-[11px] text-zinc-400"
                    >
                      <span className="truncate">
                        {dup.track.album || 'Local track'}
                      </span>
                      <span className="font-mono text-rose-300 shrink-0 ml-2">
                        Remove #{dup.position + 1}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-t border-white/[0.08] bg-[#0e1116] flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-[11px] text-zinc-500">
            Updates local source of truth; push to providers anytime.
          </p>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={removableIds.length === 0 || isProcessing}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {isProcessing
                ? 'Removing…'
                : `Remove ${removableIds.length} ${
                    removableIds.length === 1 ? 'Duplicate' : 'Duplicates'
                  }`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
