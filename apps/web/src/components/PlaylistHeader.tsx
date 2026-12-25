import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  ChevronDown,
  Copy,
  CopyPlus,
  Database,
  Download,
  ExternalLink,
  Globe,
  Layers2,
  Link2Off,
  Lock,
  MoreHorizontal,
  Music2,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react';
import { YouTubeIcon } from './YouTubeIcon';
import { TidalIcon } from './TidalIcon';
import { AppleMusicIcon } from './AppleMusicIcon';
import { formatTotalRuntime } from '../lib/playlistUtils';
import type {
  HydratedLocalPlaylist,
  LocalPlaylistSummary,
  ProviderSyncState,
  SyncProvider,
} from '../types/playlist';

interface PlaylistHeaderProps {
  playlist: HydratedLocalPlaylist;
  summary: LocalPlaylistSummary | null;
  duplicateCount: number;
  isBusy: boolean;
  onOpenAddTracks: () => void;
  onOpenEditDetails: () => void;
  onOpenDedupe: () => void;
  onClonePlaylist: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onRequestDelete: () => void;
  onOpenSpotifySync: (direction: 'push' | 'pull') => void;
  onOpenYouTubeSync: (direction: 'push' | 'pull') => void;
  onOpenTidalSync: (direction: 'push' | 'pull') => void;
  onOpenAppleMusicSync?: (direction: 'push' | 'pull') => void;
  onUnlinkProvider: (provider: SyncProvider) => void;
  onToggleVisibility?: (visibility: 'private' | 'public') => void;
  onRotateShareLink?: () => void;
  onCopyShareLink?: (url: string) => void;
}

function stateLabel(state: ProviderSyncState): string {
  switch (state) {
    case 'in-sync':
      return 'In sync';
    case 'local-ahead':
      return 'Local edits pending';
    case 'paused-quota':
      return 'Paused (quota)';
    case 'unlinked':
      return 'Not linked';
  }
}

export function PlaylistHeader({
  playlist,
  summary,
  duplicateCount,
  isBusy,
  onOpenAddTracks,
  onOpenEditDetails,
  onOpenDedupe,
  onClonePlaylist,
  onExportCsv,
  onExportJson,
  onRequestDelete,
  onOpenSpotifySync,
  onOpenYouTubeSync,
  onOpenTidalSync,
  onOpenAppleMusicSync,
  onUnlinkProvider,
  onToggleVisibility,
  onRotateShareLink,
  onCopyShareLink,
}: PlaylistHeaderProps) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [syncStripExpanded, setSyncStripExpanded] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const shareMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportMenuOpen && !shareMenuOpen && !moreMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        exportMenuOpen &&
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        setExportMenuOpen(false);
      }
      if (
        shareMenuOpen &&
        shareMenuRef.current &&
        !shareMenuRef.current.contains(event.target as Node)
      ) {
        setShareMenuOpen(false);
      }
      if (
        moreMenuOpen &&
        moreMenuRef.current &&
        !moreMenuRef.current.contains(event.target as Node)
      ) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [exportMenuOpen, shareMenuOpen, moreMenuOpen]);

  const isPublic = playlist.visibility === 'public';
  const shareUrl =
    isPublic && playlist.shareId
      ? `${typeof window !== 'undefined' ? window.location.origin : ''}/p/${encodeURIComponent(playlist.shareId)}`
      : null;

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // ignore clipboard errors in restricted environments
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
    onCopyShareLink?.(shareUrl);
  };

  const spState: ProviderSyncState =
    summary?.spotifySyncState ??
    (playlist.links.spotify ? 'local-ahead' : 'unlinked');
  const ytState: ProviderSyncState =
    summary?.youtubeSyncState ??
    (playlist.links.youtube ? 'local-ahead' : 'unlinked');
  const tdState: ProviderSyncState =
    summary?.tidalSyncState ??
    (playlist.links.tidal ? 'local-ahead' : 'unlinked');
  const amState: ProviderSyncState =
    summary?.appleMusicSyncState ??
    (playlist.links.appleMusic ? 'local-ahead' : 'unlinked');

  const linkedProviderCount = [
    playlist.links.spotify,
    playlist.links.youtube,
    playlist.links.tidal,
    playlist.links.appleMusic,
  ].filter(Boolean).length;

  return (
    <section className="relative border-b border-white/[0.07] bg-gradient-to-b from-[#161b23] via-[#11151b] to-[#0b0d10] px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4 shrink-0">
      <div className="flex flex-row items-center sm:items-end gap-3.5 sm:gap-5">
        {/* Cover Art */}
        <div className="relative w-16 h-16 sm:w-24 sm:h-24 md:w-28 md:h-28 rounded-xl sm:rounded-2xl overflow-hidden bg-zinc-900 ring-1 ring-white/10 shadow-xl shadow-black/50 shrink-0">
          {playlist.coverImageUrl ? (
            <img
              src={playlist.coverImageUrl}
              alt={playlist.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-zinc-600 bg-gradient-to-br from-zinc-800 to-zinc-900">
              <Music2 className="w-7 h-7 sm:w-9 sm:h-9" />
            </div>
          )}
        </div>

        {/* Metadata */}
        <div className="min-w-0 flex-1 space-y-1 sm:space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] font-medium">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/12 text-zinc-200">
              <Database className="w-3 h-3 text-[#1ed760]" />
              Local rev #{playlist.revision}
            </span>
            <button
              type="button"
              onClick={() => setShareMenuOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition-colors cursor-pointer ${
                isPublic
                  ? 'bg-sky-500/15 border-sky-400/35 text-sky-200 hover:bg-sky-500/25'
                  : 'bg-white/[0.04] border-white/10 text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.08]'
              }`}
            >
              {isPublic ? (
                <>
                  <Globe className="w-3 h-3 text-sky-400" /> Public
                </>
              ) : (
                <>
                  <Lock className="w-3 h-3" /> Private
                </>
              )}
            </button>
          </div>

          <h1 className="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight text-white truncate">
            {playlist.name}
          </h1>

          {playlist.description && (
            <p className="text-xs sm:text-sm text-zinc-400 line-clamp-2 max-w-3xl leading-relaxed">
              {playlist.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-2.5 sm:gap-x-3 gap-y-0.5 text-xs text-zinc-400 pt-0.5 tabular-nums">
            <span className="text-zinc-200 font-medium">
              {playlist.hydratedItems.length.toLocaleString()}{' '}
              {playlist.hydratedItems.length === 1 ? 'track' : 'tracks'}
            </span>
            {playlist.totalDurationMs > 0 && (
              <>
                <span className="text-zinc-600">·</span>
                <span>{formatTotalRuntime(playlist.totalDurationMs)}</span>
              </>
            )}
            {duplicateCount > 0 && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="text-amber-300">
                  {duplicateCount}{' '}
                  {duplicateCount === 1
                    ? 'duplicate detected'
                    : 'duplicates detected'}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Collapsible Sync Strip Trigger (< md) */}
      <button
        type="button"
        onClick={() => setSyncStripExpanded((v) => !v)}
        aria-expanded={syncStripExpanded}
        className="mt-3 md:hidden w-full rounded-xl bg-[#0c0f14] border border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2 text-xs font-medium text-zinc-200 cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-white font-semibold">Sync Providers</span>
          <span className="text-[11px] text-zinc-400">
            {linkedProviderCount > 0
              ? `${linkedProviderCount} linked`
              : 'Not linked'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
              playlist.links.spotify
                ? 'bg-[#1ed760]/15 border-[#1ed760]/30 text-[#1ed760]'
                : 'bg-white/[0.03] border-white/[0.08] text-zinc-500'
            }`}
          >
            SP
          </span>
          <span
            className={`text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
              playlist.links.youtube
                ? 'bg-rose-500/15 border-rose-400/35 text-rose-300'
                : 'bg-white/[0.03] border-white/[0.08] text-zinc-500'
            }`}
          >
            YT
          </span>
          <span
            className={`text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
              playlist.links.tidal
                ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300'
                : 'bg-white/[0.03] border-white/[0.08] text-zinc-500'
            }`}
          >
            TD
          </span>
          <span
            className={`text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded border ${
              playlist.links.appleMusic
                ? 'bg-[#fa233b]/15 border-[#fa233b]/35 text-[#ff5c70]'
                : 'bg-white/[0.03] border-white/[0.08] text-zinc-500'
            }`}
          >
            AM
          </span>
          <ChevronDown
            className={`w-4 h-4 text-zinc-400 transition-transform ${
              syncStripExpanded ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {/* Multi-Provider Sync Strip (Spotify <-> Local <-> YouTube Music <-> TIDAL <-> Apple Music) */}
      <div
        className={`${
          syncStripExpanded ? 'grid' : 'hidden md:grid'
        } mt-2.5 md:mt-4 grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-2.5`}
      >
        {/* Spotify Sync Card */}
        <div className="rounded-xl bg-[#0c0f14] border border-white/[0.08] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#1ed760] shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <span>Spotify</span>
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.2 rounded-full ${
                    spState === 'in-sync'
                      ? 'bg-[#1ed760]/15 text-[#1ed760]'
                      : spState === 'local-ahead'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-white/[0.06] text-zinc-400'
                  }`}
                >
                  {stateLabel(spState)}
                </span>
              </div>
              {playlist.links.spotify && (
                <p className="text-[11px] text-zinc-400 truncate max-w-[220px]">
                  Linked: {playlist.links.spotify.name}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onOpenSpotifySync('push')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1ed760]/15 hover:bg-[#1ed760]/25 border border-[#1ed760]/30 text-[11px] font-semibold text-[#1ed760] cursor-pointer disabled:opacity-40"
            >
              <ArrowUpFromLine className="w-3 h-3" />
              {playlist.links.spotify ? 'Push' : 'Push / Link'}
            </button>
            {playlist.links.spotify && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onOpenSpotifySync('pull')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                >
                  <ArrowDownToLine className="w-3 h-3" />
                  Pull
                </button>
                <a
                  href={playlist.links.spotify.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open linked Spotify playlist"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => onUnlinkProvider('spotify')}
                  title="Unlink Spotify playlist (keeps local playlist)"
                  className="p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-500 hover:text-rose-300 cursor-pointer"
                >
                  <Link2Off className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* YouTube Sync Card */}
        <div className="rounded-xl bg-[#0c0f14] border border-white/[0.08] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <YouTubeIcon className="w-4 h-4 text-rose-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <span>YouTube Music</span>
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.2 rounded-full ${
                    ytState === 'in-sync'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : ytState === 'local-ahead' || ytState === 'paused-quota'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-white/[0.06] text-zinc-400'
                  }`}
                >
                  {stateLabel(ytState)}
                </span>
              </div>
              {playlist.links.youtube && (
                <p className="text-[11px] text-zinc-400 truncate max-w-[220px]">
                  Linked: {playlist.links.youtube.title}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onOpenYouTubeSync('push')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-[11px] font-semibold text-rose-200 cursor-pointer disabled:opacity-40"
            >
              <ArrowUpFromLine className="w-3 h-3" />
              {ytState === 'paused-quota'
                ? 'Resume Push'
                : playlist.links.youtube
                  ? 'Push'
                  : 'Push / Link'}
            </button>
            {playlist.links.youtube && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onOpenYouTubeSync('pull')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                >
                  <ArrowDownToLine className="w-3 h-3" />
                  Pull
                </button>
                <a
                  href={playlist.links.youtube.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open in YouTube Music"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => onUnlinkProvider('youtube')}
                  title="Unlink YouTube playlist (keeps local playlist)"
                  className="p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-500 hover:text-rose-300 cursor-pointer"
                >
                  <Link2Off className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* TIDAL Sync Card */}
        <div className="rounded-xl bg-[#0c0f14] border border-white/[0.08] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <TidalIcon className="w-4 h-4 text-cyan-300 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <span>TIDAL</span>
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.2 rounded-full ${
                    tdState === 'in-sync'
                      ? 'bg-cyan-500/15 text-cyan-300'
                      : tdState === 'local-ahead'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-white/[0.06] text-zinc-400'
                  }`}
                >
                  {stateLabel(tdState)}
                </span>
              </div>
              {playlist.links.tidal && (
                <p className="text-[11px] text-zinc-400 truncate max-w-[200px]">
                  Linked: {playlist.links.tidal.name}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onOpenTidalSync('push')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-[11px] font-semibold text-cyan-200 cursor-pointer disabled:opacity-40"
            >
              <ArrowUpFromLine className="w-3 h-3" />
              {playlist.links.tidal ? 'Push' : 'Push / Link'}
            </button>
            {playlist.links.tidal && (
              <>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onOpenTidalSync('pull')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                >
                  <ArrowDownToLine className="w-3 h-3" />
                  Pull
                </button>
                <a
                  href={playlist.links.tidal.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open in TIDAL"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => onUnlinkProvider('tidal')}
                  title="Unlink TIDAL playlist (keeps local playlist)"
                  className="p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-500 hover:text-rose-300 cursor-pointer"
                >
                  <Link2Off className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Apple Music Sync Card */}
        <div className="rounded-xl bg-[#0c0f14] border border-white/[0.08] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AppleMusicIcon className="w-4 h-4 text-[#ff4d62] shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <span>Apple Music</span>
                <span
                  className={`text-[10px] font-medium px-1.5 py-0.2 rounded-full ${
                    amState === 'in-sync'
                      ? 'bg-[#fa233b]/15 text-[#ff5c70]'
                      : amState === 'local-ahead'
                        ? 'bg-amber-500/15 text-amber-300'
                        : 'bg-white/[0.06] text-zinc-400'
                  }`}
                >
                  {stateLabel(amState)}
                </span>
              </div>
              {playlist.links.appleMusic && (
                <p className="text-[11px] text-zinc-400 truncate max-w-[200px]">
                  Linked: {playlist.links.appleMusic.name}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy || !onOpenAppleMusicSync}
              onClick={() => onOpenAppleMusicSync?.('push')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#fa233b]/15 hover:bg-[#fa233b]/25 border border-[#fa233b]/35 text-[11px] font-semibold text-[#ff5c70] cursor-pointer disabled:opacity-40"
            >
              <ArrowUpFromLine className="w-3 h-3" />
              {playlist.links.appleMusic ? 'Push' : 'Push / Link'}
            </button>
            {playlist.links.appleMusic && (
              <>
                <button
                  type="button"
                  disabled={isBusy || !onOpenAppleMusicSync}
                  onClick={() => onOpenAppleMusicSync?.('pull')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                >
                  <ArrowDownToLine className="w-3 h-3" />
                  Pull
                </button>
                <a
                  href={playlist.links.appleMusic.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Open in Apple Music"
                  className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => onUnlinkProvider('apple-music')}
                  title="Unlink Apple Music playlist (keeps local playlist)"
                  className="p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-500 hover:text-rose-300 cursor-pointer"
                >
                  <Link2Off className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Local Curation Action Bar */}
      <div className="mt-3 sm:mt-3.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenAddTracks}
          disabled={isBusy}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:opacity-50 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          Add Tracks
        </button>

        <button
          type="button"
          onClick={onOpenEditDetails}
          disabled={isBusy}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
        >
          <Pencil className="w-3.5 h-3.5" />
          Edit Details
        </button>

        {/* Share & Visibility Popover */}
        <div className="relative" ref={shareMenuRef}>
          <button
            type="button"
            onClick={() => setShareMenuOpen((v) => !v)}
            disabled={isBusy}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
              isPublic
                ? 'bg-sky-500/15 hover:bg-sky-500/25 border-sky-400/35 text-sky-200'
                : 'bg-white/[0.06] hover:bg-white/[0.1] border-white/[0.09] text-zinc-200'
            }`}
          >
            <Share2 className="w-3.5 h-3.5" />
            {isPublic ? 'Share Link' : 'Share'}
          </button>

          {shareMenuOpen && (
            <div className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] sm:absolute sm:inset-auto sm:left-0 sm:mt-1.5 sm:w-80 rounded-2xl bg-[#181c24] border border-white/12 shadow-2xl shadow-black/70 p-4 space-y-3 z-40">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  Playlist visibility
                </span>
                <span className="text-[11px] text-zinc-400">
                  {isPublic ? 'Anyone with link' : 'Only you'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={isBusy || !isPublic}
                  onClick={() => onToggleVisibility?.('private')}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:cursor-default ${
                    !isPublic
                      ? 'bg-white/12 border-white/25 text-white'
                      : 'bg-[#0e1116] border-white/[0.08] text-zinc-400 hover:text-white'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  Private
                </button>
                <button
                  type="button"
                  disabled={isBusy || isPublic}
                  onClick={() => onToggleVisibility?.('public')}
                  className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:cursor-default ${
                    isPublic
                      ? 'bg-sky-500/20 border-sky-400/40 text-sky-100'
                      : 'bg-[#0e1116] border-white/[0.08] text-zinc-400 hover:text-white'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 text-sky-400" />
                  Public
                </button>
              </div>

              {isPublic && shareUrl ? (
                <div className="space-y-2.5 pt-1 border-t border-white/[0.08]">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      aria-label="Public share link"
                      value={shareUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0b0d10] border border-white/10 text-xs font-mono text-zinc-200 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-[11px] shrink-0 cursor-pointer"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open public page
                    </a>

                    {onRotateShareLink && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={onRotateShareLink}
                        className="inline-flex items-center gap-1 text-zinc-400 hover:text-amber-300 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Reset link
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Switch to <span className="text-sky-300 font-medium">Public</span> to
                  generate a read-only shareable link anyone can view.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Mobile "More" Overflow Menu (< sm) */}
        <div className="relative sm:hidden ml-auto" ref={moreMenuRef}>
          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            disabled={isBusy}
            aria-expanded={moreMenuOpen}
            aria-label="More playlist actions"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.09] text-xs font-medium text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
          >
            <MoreHorizontal className="w-4 h-4" />
            More
          </button>

          {moreMenuOpen && (
            <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-[#181c24] border border-white/12 shadow-2xl shadow-black/60 py-1.5 z-40">
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  onOpenEditDetails();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-zinc-400" />
                Edit Details
              </button>
              <button
                type="button"
                disabled={playlist.hydratedItems.length < 2}
                onClick={() => {
                  setMoreMenuOpen(false);
                  onOpenDedupe();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-40 flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2.5">
                  <Layers2 className="w-3.5 h-3.5 text-zinc-400" />
                  Deduplicate
                </span>
                {duplicateCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-amber-400/25 text-amber-200 font-mono text-[10px]">
                    {duplicateCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  onClonePlaylist();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
              >
                <CopyPlus className="w-3.5 h-3.5 text-zinc-400" />
                Clone Playlist
              </button>
              <div className="my-1 border-t border-white/[0.07]" />
              <button
                type="button"
                disabled={playlist.hydratedItems.length === 0}
                onClick={() => {
                  setMoreMenuOpen(false);
                  onExportCsv();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-40 flex items-center gap-2.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-zinc-400" />
                Download CSV (.csv)
              </button>
              <button
                type="button"
                disabled={playlist.hydratedItems.length === 0}
                onClick={() => {
                  setMoreMenuOpen(false);
                  onExportJson();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-40 flex items-center gap-2.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-zinc-400" />
                Download JSON (.json)
              </button>
              <div className="my-1 border-t border-white/[0.07]" />
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  onRequestDelete();
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs text-rose-300 hover:bg-rose-500/15 flex items-center gap-2.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Local
              </button>
            </div>
          )}
        </div>

        {/* Desktop & Tablet Inline Secondary Actions (sm+) */}
        <button
          type="button"
          onClick={onOpenDedupe}
          disabled={isBusy || playlist.hydratedItems.length < 2}
          className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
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

        <button
          type="button"
          onClick={onClonePlaylist}
          disabled={isBusy}
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
        >
          <CopyPlus className="w-3.5 h-3.5" />
          Clone
        </button>

        {/* Export Dropdown (sm+) */}
        <div className="relative hidden sm:block" ref={menuRef}>
          <button
            type="button"
            onClick={() => setExportMenuOpen((v) => !v)}
            disabled={playlist.hydratedItems.length === 0}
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

        <button
          type="button"
          onClick={onRequestDelete}
          disabled={isBusy}
          className="hidden sm:inline-flex ml-auto items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs font-medium text-rose-300 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Delete Local
        </button>
      </div>
    </section>
  );
}
