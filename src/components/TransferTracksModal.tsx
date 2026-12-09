import { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Copy, Music2, X } from 'lucide-react';
import type { PlaylistSummary } from '../types/playlist';

interface TransferTracksModalProps {
  open: boolean;
  sourcePlaylist: PlaylistSummary;
  allPlaylists: PlaylistSummary[];
  selectedCount: number;
  isProcessing: boolean;
  onClose: () => void;
  onConfirm: (targetPlaylistId: string, move: boolean) => Promise<void>;
}

export function TransferTracksModal({
  open,
  sourcePlaylist,
  allPlaylists,
  selectedCount,
  isProcessing,
  onClose,
  onConfirm,
}: TransferTracksModalProps) {
  const destinations = useMemo(
    () =>
      allPlaylists.filter(
        (pl) => pl.canEdit && pl.id !== sourcePlaylist.id,
      ),
    [allPlaylists, sourcePlaylist.id],
  );

  const [targetId, setTargetId] = useState('');
  const [moveTracks, setMoveTracks] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTargetId(destinations[0]?.id ?? '');
    setMoveTracks(false);
  }, [open, destinations]);

  if (!open) return null;

  const canMove = sourcePlaylist.canEdit;

  const handleConfirm = async () => {
    if (!targetId || isProcessing) return;
    await onConfirm(targetId, canMove && moveTracks);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl bg-[#141820] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">
              Copy or Move Tracks
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
              {selectedCount} {selectedCount === 1 ? 'track' : 'tracks'} from{' '}
              <span className="text-zinc-200">{sourcePlaylist.name}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Action toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMoveTracks(false)}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                !moveTracks
                  ? 'bg-white/12 border-white/25 text-white'
                  : 'bg-[#0b0d10] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Copy className="w-3.5 h-3.5" />
              Copy tracks
            </button>
            <button
              type="button"
              disabled={!canMove}
              onClick={() => setMoveTracks(true)}
              className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                moveTracks && canMove
                  ? 'bg-white/12 border-white/25 text-white'
                  : 'bg-[#0b0d10] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              Move tracks
            </button>
          </div>

          {/* Destination picker */}
          <div>
            <p className="text-xs font-medium text-zinc-300 mb-2">
              Destination playlist
            </p>
            {destinations.length === 0 ? (
              <p className="text-xs text-zinc-500 p-4 rounded-xl bg-[#0b0d10] border border-white/[0.07] text-center">
                No other editable playlists available. Create another playlist
                first.
              </p>
            ) : (
              <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                {destinations.map((pl) => {
                  const selected = pl.id === targetId;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setTargetId(pl.id)}
                      className={`w-full flex items-center gap-3 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#1ed760]/12 border-[#1ed760]/40 text-white'
                          : 'bg-[#0b0d10] border-white/[0.06] hover:bg-white/[0.04] text-zinc-300'
                      }`}
                    >
                      {pl.images[0]?.url ? (
                        <img
                          src={pl.images[0].url}
                          alt=""
                          className="w-9 h-9 rounded-md object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-md bg-zinc-800 flex items-center justify-center text-zinc-500 shrink-0">
                          <Music2 className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium truncate">
                          {pl.name}
                        </p>
                        <p className="text-[11px] text-zinc-500 tabular-nums">
                          {pl.trackCount} tracks
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!targetId || isProcessing}
              onClick={handleConfirm}
              className="px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {isProcessing
                ? 'Transferring…'
                : moveTracks
                  ? `Move ${selectedCount} ${selectedCount === 1 ? 'Track' : 'Tracks'}`
                  : `Copy ${selectedCount} ${selectedCount === 1 ? 'Track' : 'Tracks'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
