import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  ExternalLink,
  Loader2,
  PauseCircle,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import { YouTubeIcon } from './YouTubeIcon';
import { seiriApi } from '../lib/seiriApiClient';
import { formatDuration } from '../lib/playlistUtils';
import type {
  HydratedLocalPlaylist,
  QuotaStatus,
  SyncDirection,
  SyncJobEvent,
  YouTubeAuthStatus,
  YouTubePlaylistSummary,
  YouTubePrivacyStatus,
  YouTubeSyncPlan,
} from '../types/playlist';

interface YouTubeSyncModalProps {
  open: boolean;
  initialDirection: SyncDirection;
  playlist: HydratedLocalPlaylist;
  youtubeAuth: YouTubeAuthStatus | null;
  youtubePlaylists: YouTubePlaylistSummary[];
  onClose: () => void;
  onSyncCompleted: (
    updatedPlaylist: HydratedLocalPlaylist | null,
    quotaStatus?: QuotaStatus,
  ) => Promise<void>;
}

export function YouTubeSyncModal({
  open,
  initialDirection,
  playlist,
  youtubeAuth,
  youtubePlaylists,
  onClose,
  onSyncCompleted,
}: YouTubeSyncModalProps) {
  const [direction, setDirection] = useState<SyncDirection>(initialDirection);
  const [targetPlaylistId, setTargetPlaylistId] = useState<string>(
    playlist.links.youtube?.playlistId ?? '__new__',
  );
  const [privacyStatus, setPrivacyStatus] = useState<YouTubePrivacyStatus>(
    playlist.visibility === 'public' ? 'public' : 'private',
  );
  const [removeMissingRemote, setRemoveMissingRemote] = useState(true);
  const [syncOrderOptIn, setSyncOrderOptIn] = useState(false);

  // Plan state
  const [plan, setPlan] = useState<YouTubeSyncPlan | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  // Match review selections (trackId -> videoId) & manual URL inputs
  const [selectedMatches, setSelectedMatches] = useState<
    Record<string, string>
  >({});
  const [manualUrlByTrack, setManualUrlByTrack] = useState<
    Record<string, string>
  >({});
  const [pinningTrackId, setPinningTrackId] = useState<string | null>(null);

  // Pull selections
  const [selectedPullAddIds, setSelectedPullAddIds] = useState<Set<string>>(
    new Set(),
  );
  const [selectedPullRemoveEntryIds, setSelectedPullRemoveEntryIds] = useState<
    Set<string>
  >(new Set());

  // Live execution state
  const [jobEvent, setJobEvent] = useState<SyncJobEvent | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDirection(initialDirection);
    setTargetPlaylistId(playlist.links.youtube?.playlistId ?? '__new__');
    setPrivacyStatus(playlist.visibility === 'public' ? 'public' : 'private');
    setSyncOrderOptIn(false);
    setPlan(null);
    setPlanError(null);
    setJobEvent(null);
    setIsExecuting(false);
  }, [open, initialDirection, playlist.id, playlist.links.youtube?.playlistId, playlist.visibility]);

  const computePlan = useCallback(
    async (runOfficialSearch: boolean, rematchNonAudioTracks = false) => {
      setIsPlanning(true);
      setPlanError(null);
      try {
        const isNew = targetPlaylistId === '__new__';
        const nextPlan = await seiriApi.planYouTubeSync({
          localPlaylistId: playlist.id,
          direction,
          targetYouTubePlaylistId: isNew ? undefined : targetPlaylistId,
          createNewPlaylist: isNew,
          resolveMissingViaSearch: direction === 'push' && runOfficialSearch,
          rematchNonAudioTracks: direction === 'push' && rematchNonAudioTracks,
          syncOrderOptIn,
        });
        setPlan(nextPlan);

        const defaults: Record<string, string> = {};
        for (const item of nextPlan.unresolvedTracks) {
          if (item.selectedVideoId) {
            defaults[item.trackId] = item.selectedVideoId;
          }
        }
        setSelectedMatches(defaults);

        setSelectedPullAddIds(
          new Set(
            nextPlan.diff.toPullAdd
              .map((item) => item.remoteTrackId)
              .filter((id): id is string => Boolean(id)),
          ),
        );
        // Local is source of truth -> remote deletions are opt-in on Pull
        setSelectedPullRemoveEntryIds(new Set());
      } catch (err) {
        setPlanError(
          err instanceof Error ? err.message : 'Failed to build sync plan.',
        );
      } finally {
        setIsPlanning(false);
      }
    },
    [playlist.id, direction, targetPlaylistId, syncOrderOptIn],
  );

  // Auto-run dry-run preview without spending search calls first (so user sees exact cost before searching!)
  useEffect(() => {
    if (!open) return;
    void computePlan(false);
  }, [open, computePlan]);

  if (!open) return null;

  const handlePinManualUrl = async (trackId: string) => {
    const raw = manualUrlByTrack[trackId]?.trim();
    if (!raw) return;
    setPinningTrackId(trackId);
    setPlanError(null);
    try {
      await seiriApi.pinYouTubeToTrack(trackId, raw);
      setManualUrlByTrack((prev) => ({ ...prev, [trackId]: '' }));
      await computePlan(false);
    } catch (err) {
      setPlanError(
        err instanceof Error ? err.message : 'Could not verify YouTube URL.',
      );
    } finally {
      setPinningTrackId(null);
    }
  };

  const handleExecutePull = async () => {
    if (!plan || !plan.targetPlaylist || isExecuting) return;
    setIsExecuting(true);
    setPlanError(null);
    try {
      const result = await seiriApi.applyYouTubePull({
        localPlaylistId: playlist.id,
        youtubePlaylistId: plan.targetPlaylist.id,
        addVideoIds: Array.from(selectedPullAddIds),
        removeEntryIds: Array.from(selectedPullRemoveEntryIds),
      });
      await onSyncCompleted(result.playlist, result.quotaStatus);
      onClose();
    } catch (err) {
      setPlanError(
        err instanceof Error ? err.message : 'YouTube pull failed.',
      );
    } finally {
      setIsExecuting(false);
    }
  };

  const handleExecutePush = async (resumeCheckpoint = false) => {
    if (!plan || isExecuting) return;
    setIsExecuting(true);
    setPlanError(null);
    try {
      const isNew = targetPlaylistId === '__new__';
      const { jobId } = await seiriApi.startYouTubePush({
        localPlaylistId: playlist.id,
        targetYouTubePlaylistId: isNew ? undefined : targetPlaylistId,
        createNewPlaylist: isNew,
        privacyStatus,
        removeMissingRemote,
        syncOrder: syncOrderOptIn,
        approvedMatches: selectedMatches,
        resumeCheckpoint,
      });

      seiriApi.streamSyncJob(
        jobId,
        (event) => {
          setJobEvent(event);
          if (event.status !== 'running') {
            setIsExecuting(false);
            void onSyncCompleted(null, event.quotaStatus);
          }
        },
        () => {
          setIsExecuting(false);
        },
      );
    } catch (err) {
      setPlanError(
        err instanceof Error ? err.message : 'Failed to start YouTube push.',
      );
      setIsExecuting(false);
    }
  };

  const unsearchedCount =
    plan?.unresolvedTracks.filter((item) => item.candidates.length === 0)
      .length ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={isExecuting ? undefined : onClose}
      />

      <div className="relative z-10 w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[90dvh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
              <YouTubeIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                Sync with YouTube Music · {playlist.name}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                Official YouTube Data API v3 · Tuned for YouTube Music official
                audio (ATV)
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            aria-label="Close YouTube sync modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer disabled:opacity-30 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Direction + Target Controls */}
        <div className="px-4 sm:px-5 py-3 sm:py-3.5 bg-[#0e1116] border-b border-white/[0.06] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="grid grid-cols-2 sm:flex gap-1 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.07] w-full sm:w-fit">
              <button
                type="button"
                disabled={isExecuting}
                onClick={() => setDirection('push')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  direction === 'push'
                    ? 'bg-rose-500 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Push (Local → YouTube)</span>
              </button>
              <button
                type="button"
                disabled={isExecuting}
                onClick={() => setDirection('pull')}
                className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  direction === 'pull'
                    ? 'bg-rose-500 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Pull (YouTube → Local)</span>
              </button>
            </div>

            {plan && (
              <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                Quota left today: {plan.quotaStatus.searchCallsRemaining}/
                {plan.quotaStatus.searchCallsLimit} searches ·{' '}
                {plan.quotaStatus.generalUnitsRemaining.toLocaleString()}/
                {plan.quotaStatus.generalUnitsLimit.toLocaleString()} units
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={targetPlaylistId}
              disabled={isExecuting}
              onChange={(e) => setTargetPlaylistId(e.target.value)}
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 text-base sm:text-xs text-white focus:outline-none focus:border-rose-400/60"
            >
              {direction === 'push' && (
                <option value="__new__">
                  + Create new YouTube playlist (“{playlist.name}”)
                </option>
              )}
              {youtubePlaylists.map((yt) => (
                <option key={yt.id} value={yt.id}>
                  {yt.title} ({yt.itemCount} videos · {yt.privacyStatus})
                </option>
              ))}
            </select>

            {direction === 'push' && targetPlaylistId === '__new__' && (
              <select
                value={privacyStatus}
                disabled={isExecuting}
                onChange={(e) =>
                  setPrivacyStatus(e.target.value as YouTubePrivacyStatus)
                }
                className="w-full sm:w-auto px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 text-base sm:text-xs text-zinc-200"
              >
                <option value="private">Private</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
            )}
          </div>

          {direction === 'push' && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeMissingRemote}
                  disabled={isExecuting}
                  onChange={(e) => setRemoveMissingRemote(e.target.checked)}
                  className="accent-rose-500 cursor-pointer"
                />
                Mirror removals (remove YouTube items not in Local)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncOrderOptIn}
                  disabled={isExecuting}
                  onChange={(e) => setSyncOrderOptIn(e.target.checked)}
                  className="accent-rose-500 cursor-pointer"
                />
                <span>
                  Mirror exact track order{' '}
                  <span className="text-zinc-500 font-mono text-[11px]">
                    (opt-in · 50 units/move)
                  </span>
                </span>
              </label>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {planError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{planError}</span>
            </div>
          )}

          {/* Channel / Brand Account verification strip */}
          {youtubeAuth?.channelTitle && (
            <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span>
                Authorized channel:{' '}
                <strong className="text-zinc-200">
                  {youtubeAuth.channelTitle}
                </strong>{' '}
                — ensure{' '}
                <code className="font-mono text-zinc-300">
                  music.youtube.com
                </code>{' '}
                is switched to this same channel under Switch Account.
              </span>
              {(plan?.targetPlaylist?.externalUrl ||
                playlist.links.youtube?.externalUrl) && (
                <a
                  href={
                    plan?.targetPlaylist?.externalUrl ??
                    playlist.links.youtube?.externalUrl
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 inline-flex items-center gap-1 text-rose-300 hover:text-rose-200 font-medium"
                >
                  Open in YouTube Music
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {/* Live Job Execution Panel */}
          {jobEvent && (
            <div
              className={`rounded-xl border p-4 space-y-2.5 ${
                jobEvent.status === 'completed'
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : jobEvent.status === 'paused-quota'
                    ? 'bg-amber-500/10 border-amber-400/35'
                    : jobEvent.status === 'failed'
                      ? 'bg-rose-500/10 border-rose-500/35'
                      : 'bg-white/[0.04] border-white/10'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-2 text-white">
                  {jobEvent.status === 'running' && (
                    <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
                  )}
                  {jobEvent.status === 'completed' && (
                    <CheckCircle2 className="w-4 h-4 text-[#1ed760]" />
                  )}
                  {jobEvent.status === 'paused-quota' && (
                    <PauseCircle className="w-4 h-4 text-amber-400" />
                  )}
                  {jobEvent.status === 'failed' && (
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                  )}
                  {jobEvent.message || jobEvent.error || jobEvent.status}
                </span>
                {jobEvent.total > 0 && (
                  <span className="font-mono text-zinc-300 tabular-nums">
                    {jobEvent.completed} / {jobEvent.total}
                  </span>
                )}
              </div>
              {jobEvent.total > 0 && (
                <div className="h-1.5 rounded-full bg-black/40 overflow-hidden">
                  <div
                    className="h-full bg-rose-500 transition-all duration-200"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((jobEvent.completed / jobEvent.total) * 100),
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {isPlanning && !plan ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-rose-400" />
              Comparing Local playlist against YouTube…
            </div>
          ) : plan ? (
            <>
              {/* Paused Checkpoint Banner */}
              {plan.checkpoint && (
                <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3.5 flex items-center justify-between gap-3 text-xs">
                  <div className="text-amber-100">
                    <p className="font-semibold">
                      Paused sync checkpoint saved ({plan.checkpoint.pendingAddTrackIds.length}{' '}
                      adds, {plan.checkpoint.pendingRemovePlaylistItemIds.length} removes left)
                    </p>
                    <p className="text-amber-200/80 text-[11px] mt-0.5">
                      {plan.checkpoint.pausedReason}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isExecuting}
                    onClick={() => void handleExecutePush(true)}
                    className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Resume
                  </button>
                </div>
              )}

              {/* Summary Stats */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] p-3">
                  <p className="text-lg font-bold text-white tabular-nums">
                    {plan.diff.inSyncCount}
                  </p>
                  <p className="text-[11px] text-zinc-400">In Sync</p>
                </div>
                <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] p-3">
                  <p className="text-lg font-bold text-[#1ed760] tabular-nums">
                    +
                    {direction === 'push'
                      ? plan.diff.toPushAdd.length
                      : plan.diff.toPullAdd.length}
                  </p>
                  <p className="text-[11px] text-zinc-400">To Add</p>
                </div>
                <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] p-3">
                  <p className="text-lg font-bold text-rose-300 tabular-nums">
                    -
                    {direction === 'push'
                      ? removeMissingRemote
                        ? plan.diff.toPushRemove.length
                        : 0
                      : selectedPullRemoveEntryIds.size}
                  </p>
                  <p className="text-[11px] text-zinc-400">To Remove</p>
                </div>
                <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] p-3">
                  <p className="text-lg font-bold text-amber-300 tabular-nums">
                    {plan.quotaEstimate.generalUnitsNeeded.toLocaleString()}
                  </p>
                  <p className="text-[11px] text-zinc-400">Est. YT Units</p>
                </div>
              </div>

              {plan.quotaEstimate.resumableNote && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 text-xs text-amber-200">
                  {plan.quotaEstimate.resumableNote}
                </div>
              )}

              {/* ATV Official Song vs Video quality summary */}
              {direction === 'push' &&
                (plan.officialAudioTrackCount > 0 ||
                  plan.videoTrackCount > 0) && (
                  <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2 py-0.5 rounded-full bg-[#1ed760]/15 border border-[#1ed760]/30 text-[#1ed760] font-medium tabular-nums">
                        {plan.officialAudioTrackCount} Official YT Music Songs
                        (ATV)
                      </span>
                      {plan.videoTrackCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-200 font-medium tabular-nums">
                          {plan.videoTrackCount} Music Videos
                        </span>
                      )}
                    </div>
                    {plan.videoTrackCount > 0 && (
                      <button
                        type="button"
                        disabled={isPlanning || isExecuting}
                        onClick={() => void computePlan(true, true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/12 text-[11px] font-medium text-zinc-200 cursor-pointer disabled:opacity-40"
                      >
                        <Sparkles className="w-3 h-3 text-amber-300" />
                        Try upgrading videos to ATV audio
                      </button>
                    )}
                  </div>
                )}

              {/* PUSH: Official Search & Match Review */}
              {direction === 'push' && plan.unresolvedTracks.length > 0 && (
                <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-white">
                        {plan.unresolvedTracks.length}{' '}
                        {plan.unresolvedTracks.length === 1
                          ? 'track needs'
                          : 'tracks need'}{' '}
                        a YouTube match
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Cached: {plan.cachedTrackCount} · Cross-linked:{' '}
                        {plan.crossLinkedCount} · Auto-matched:{' '}
                        {plan.newlyResolvedCount}
                      </p>
                    </div>

                    {unsearchedCount > 0 && (
                      <button
                        type="button"
                        disabled={isPlanning || isExecuting}
                        onClick={() => void computePlan(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/35 text-xs font-semibold text-rose-200 cursor-pointer disabled:opacity-40"
                      >
                        {isPlanning ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        Run Official Search ({unsearchedCount} calls)
                      </button>
                    )}
                  </div>

                  <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                    {plan.unresolvedTracks.map((item) => (
                      <div
                        key={item.trackId}
                        className="rounded-lg bg-[#141820] border border-white/[0.07] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-white truncate">
                              {item.track.title}
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {item.track.artists.join(', ')} ·{' '}
                              {formatDuration(item.track.durationMs)}
                            </p>
                          </div>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.06] text-zinc-300 shrink-0">
                            {item.status}
                          </span>
                        </div>

                        {item.candidates.length > 0 && (
                          <div className="space-y-1">
                            {item.candidates.slice(0, 3).map((cand) => {
                              const picked =
                                selectedMatches[item.trackId] === cand.videoId;
                              return (
                                <button
                                  key={cand.videoId}
                                  type="button"
                                  onClick={() =>
                                    setSelectedMatches((prev) => ({
                                      ...prev,
                                      [item.trackId]: picked
                                        ? ''
                                        : cand.videoId,
                                    }))
                                  }
                                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-left text-[11px] cursor-pointer ${
                                    picked
                                      ? 'bg-[#1ed760]/12 border-[#1ed760]/40 text-white'
                                      : 'bg-[#0b0d10] border-white/[0.06] text-zinc-300 hover:bg-white/[0.04]'
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <p className="truncate font-medium">
                                        {cand.title}
                                      </p>
                                      {cand.isAutoGeneratedMusic ? (
                                        <span className="shrink-0 px-1.5 py-0.2 rounded text-[9px] font-semibold bg-[#1ed760]/15 text-[#1ed760] border border-[#1ed760]/30">
                                          ATV Song
                                        </span>
                                      ) : (
                                        <span className="shrink-0 px-1.5 py-0.2 rounded text-[9px] font-medium bg-amber-500/15 text-amber-300 border border-amber-400/25">
                                          Video
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                                      {cand.channelTitle} ·{' '}
                                      {formatDuration(cand.durationMs)} · score{' '}
                                      {Math.round(cand.score * 100)}%
                                    </p>
                                  </div>
                                  <a
                                    href={cand.externalUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-zinc-400 hover:text-white shrink-0"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Manual URL override (0 search quota!) */}
                        <div className="flex gap-1.5 pt-1">
                          <input
                            type="text"
                            value={manualUrlByTrack[item.trackId] ?? ''}
                            onChange={(e) =>
                              setManualUrlByTrack((prev) => ({
                                ...prev,
                                [item.trackId]: e.target.value,
                              }))
                            }
                            placeholder="Or paste YouTube URL / ID (0 search quota)…"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0b0d10] border border-white/10 text-base sm:text-[11px] font-mono text-zinc-200 placeholder:text-zinc-600"
                          />
                          <button
                            type="button"
                            disabled={
                              !manualUrlByTrack[item.trackId]?.trim() ||
                              pinningTrackId === item.trackId
                            }
                            onClick={() => void handlePinManualUrl(item.trackId)}
                            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-medium text-white disabled:opacity-40 cursor-pointer"
                          >
                            {pinningTrackId === item.trackId ? '…' : 'Pin'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* PULL: Remote additions & opt-in removals */}
              {direction === 'pull' && (
                <div className="space-y-3">
                  {!plan.targetPlaylist ? (
                    <p className="text-xs text-zinc-400 text-center py-6">
                      Select an existing YouTube playlist above to pull changes
                      into Local.
                    </p>
                  ) : plan.diff.toPullAdd.length === 0 &&
                    plan.diff.toPullRemove.length === 0 ? (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-4 text-center text-xs text-emerald-200">
                      Local already contains all videos from “
                      {plan.targetPlaylist.title}”.
                    </div>
                  ) : (
                    <>
                      {plan.diff.toPullAdd.length > 0 && (
                        <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-3.5 space-y-2">
                          <p className="text-xs font-semibold text-white">
                            New on YouTube ({plan.diff.toPullAdd.length})
                          </p>
                          <div className="space-y-1 max-h-44 overflow-y-auto">
                            {plan.diff.toPullAdd.map((item) => {
                              const vid = item.remoteTrackId ?? '';
                              const checked = selectedPullAddIds.has(vid);
                              return (
                                <label
                                  key={item.key}
                                  className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-white/[0.04] text-xs cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setSelectedPullAddIds((prev) => {
                                        const next = new Set(prev);
                                        if (e.target.checked) next.add(vid);
                                        else next.delete(vid);
                                        return next;
                                      });
                                    }}
                                    className="accent-[#1ed760]"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <p className="text-zinc-100 truncate">
                                      {item.remoteTitle}
                                    </p>
                                    <p className="text-[11px] text-zinc-400 truncate">
                                      {item.remoteSubtitle}
                                    </p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {plan.diff.toPullRemove.length > 0 && (
                        <div className="rounded-xl bg-[#0b0d10] border border-amber-500/25 p-3.5 space-y-2">
                          <p className="text-xs font-semibold text-amber-200">
                            Removed on YouTube since last sync (opt-in — Local
                            wins by default)
                          </p>
                          <div className="space-y-1 max-h-36 overflow-y-auto">
                            {plan.diff.toPullRemove.map((item) => {
                              const entryId = item.key.replace('pull-remove:', '');
                              const checked =
                                selectedPullRemoveEntryIds.has(entryId);
                              return (
                                <label
                                  key={item.key}
                                  className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-white/[0.04] text-xs cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setSelectedPullRemoveEntryIds((prev) => {
                                        const next = new Set(prev);
                                        if (e.target.checked) next.add(entryId);
                                        else next.delete(entryId);
                                        return next;
                                      });
                                    }}
                                    className="accent-rose-500"
                                  />
                                  <span className="text-zinc-200 truncate">
                                    Remove “{item.track?.title ?? item.trackId}”
                                    from Local
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-white/[0.08] bg-[#0e1116] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
          <span className="text-[11px] text-zinc-500">
            All matches are cached locally in <code className="font-mono">apps/api/.data/</code>
          </span>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isExecuting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer disabled:opacity-40"
            >
              Close
            </button>
            {direction === 'push' ? (
              <button
                type="button"
                disabled={!plan || isPlanning || isExecuting}
                onClick={() => void handleExecutePush(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
              >
                {isExecuting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Pushing…
                  </>
                ) : (
                  <>
                    <ArrowUpFromLine className="w-3.5 h-3.5" />
                    Push Local → YouTube
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={
                  !plan?.targetPlaylist ||
                  isPlanning ||
                  isExecuting ||
                  (selectedPullAddIds.size === 0 &&
                    selectedPullRemoveEntryIds.size === 0)
                }
                onClick={() => void handleExecutePull()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
              >
                {isExecuting ? 'Pulling…' : 'Apply Pull to Local'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
