import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CopyPlus,
  Download,
  ExternalLink,
  Globe,
  Layers2,
  Lock,
  Music2,
  Pencil,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { formatTotalRuntime } from '../lib/playlistUtils';
import type { ManagedTrackItem, PlaylistSummary } from '../types/playlist';

interface PlaylistHeaderProps {
  playlist: PlaylistSummary;
  tracks: ManagedTrackItem[];
  duplicateCount: number;
  isBusy: boolean;
  onOpenAddTracks: () => void;
  onOpenEditDetails: () => void;
  onOpenCoverUpload: () => void;
  onOpenDedupe: () => void;
  onDuplicatePlaylist: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onRequestUnfollow: () => void;
}

export function PlaylistHeader({
  playlist,
  tracks,
  duplicateCount,
  isBusy,
  onOpenAddTracks,
  onOpenEditDetails,
  onOpenCoverUpload,
  onOpenDedupe,
  onDuplicatePlaylist,
  onExportCsv,
  onExportJson,
  onRequestUnfollow,
}: PlaylistHeaderProps) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [exportMenuOpen]);

  const coverUrl = playlist.images[0]?.url;
  const totalDurationMs = tracks.reduce((sum, item) => sum + item.durationMs, 0);
  const trackCountDisplay = tracks.length > 0 ? tracks.length : playlist.trackCount;

  return (
    <section className="relative border-b border-white/[0.07] bg-gradient-to-b from-[#161b23] via-[#11151b] to-[#0b0d10] px-6 pt-6 pb-5">
      <div className="flex flex-col md:flex-row md:items-end gap-5">
        {/* Cover Art */}
        <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-2xl overflow-hidden bg-zinc-900 ring-1 ring-white/10 shadow-xl shadow-black/50 shrink-0 group">
          {coverUrl ? (
            <img
              src={coverUrl}
              alt={playlist.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-zinc-600 bg-gradient-to-br from-zinc-800 to-zinc-900">
              <Music2 className="w-10 h-10" />
            </div>
          )}

          {playlist.canEditDetails && (
            <button
              type="button"
              onClick={onOpenCoverUpload}
              disabled={isBusy}
              className="absolute inset-0 bg-black/65 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-xs font-medium text-white cursor-pointer"
            >
              <Camera className="w-5 h-5" />
              <span>Change cover</span>
            </button>
          )}
        </div>

        {/* Metadata */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
            {playlist.role === 'owned' && (
              <span className="px-2 py-0.5 rounded-full bg-[#1ed760]/15 border border-[#1ed760]/30 text-[#1ed760]">
                Owned
              </span>
            )}
            {playlist.role === 'collaborative' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-300">
                <Users className="w-3 h-3" />
                Collaborative
              </span>
            )}
            {playlist.role === 'followed' && (
              <span className="px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-zinc-300">
                Followed · Read-only
              </span>
            )}

            <span className="inline-flex items-center gap-1 text-zinc-400">
              {playlist.public ? (
                <>
                  <Globe className="w-3 h-3" /> Public
                </>
              ) : (
                <>
                  <Lock className="w-3 h-3" /> Private
                </>
              )}
            </span>

            <span className="text-zinc-600">·</span>
            <span className="text-zinc-400">By {playlist.ownerName}</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white truncate">
            {playlist.name}
          </h1>

          {playlist.description && (
            <p className="text-sm text-zinc-400 line-clamp-2 max-w-3xl leading-relaxed">
              {playlist.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400 pt-0.5 tabular-nums">
            <span className="text-zinc-200 font-medium">
              {trackCountDisplay.toLocaleString()}{' '}
              {trackCountDisplay === 1 ? 'track' : 'tracks'}
            </span>
            {totalDurationMs > 0 && (
              <>
                <span className="text-zinc-600">·</span>
                <span>{formatTotalRuntime(totalDurationMs)}</span>
              </>
            )}
            {duplicateCount > 0 && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="text-amber-300">
                  {duplicateCount}{' '}
                  {duplicateCount === 1 ? 'duplicate detected' : 'duplicates detected'}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {playlist.canEdit && (
          <button
            type="button"
            onClick={onOpenAddTracks}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:opacity-50 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            Add Tracks
          </button>
        )}

        {playlist.canEditDetails && (
          <button
            type="button"
            onClick={onOpenEditDetails}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
            Edit Details
          </button>
        )}

        {playlist.canEdit && (
          <button
            type="button"
            onClick={onOpenDedupe}
            disabled={isBusy || tracks.length < 2}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              duplicateCount > 0
                ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/35 text-amber-200'
                : 'bg-white/[0.05] hover:bg-white/[0.09] border-white/[0.08] text-zinc-200'
            }`}
          >
            <Layers2 className="w-3.5 h-3.5" />
            Deduplicate
            {duplicateCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-amber-400/25 text-amber-200 font-mono text-[10px] tabular-nums">
                {duplicateCount}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onDuplicatePlaylist}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
        >
          <CopyPlus className="w-3.5 h-3.5" />
          Clone
        </button>

        {/* Export Dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setExportMenuOpen((v) => !v)}
            disabled={tracks.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            Export
          </button>

          {exportMenuOpen && (
            <div className="absolute left-0 mt-1.5 w-44 rounded-xl bg-[#181c24] border border-white/12 shadow-xl shadow-black/50 py-1 z-30">
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportCsv();
                }}
                className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
              >
                Download CSV (.csv)
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportJson();
                }}
                className="w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
              >
                Download JSON (.json)
              </button>
            </div>
          )}
        </div>

        <a
          href={playlist.externalUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-xs font-medium text-zinc-300 hover:text-white transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          Spotify
        </a>

        <button
          type="button"
          onClick={onRequestUnfollow}
          disabled={isBusy}
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs font-medium text-rose-300 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          {playlist.role === 'owned' ? 'Delete' : 'Unfollow'}
        </button>
      </div>
    </section>
  );
}
