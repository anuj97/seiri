import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  CheckCircle2,
  CopyPlus,
  ExternalLink,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { AppleMusicIcon } from './AppleMusicIcon';
import { seiriApi } from '../lib/seiriApiClient';
import { parseAppleMusicTrackId } from '../lib/appleMusicConfig';
import type {
  AppleMusicPlaylistService,
  HydratedAppleMusicTrack,
} from '../lib/appleMusicService';
import type {
  AppleMusicFreshCopyReason,
  AppleMusicMatchCandidate,
  AppleMusicPlaylistSummary,
  AppleMusicSyncPlan,
  AppleMusicUserProfile,
  CanonicalTrack,
  HydratedLocalPlaylist,
  RemoteAppleMusicTrackSnapshot,
  SyncDirection,
} from '../types/playlist';

interface AppleMusicSyncModalProps {
  open: boolean;
  initialDirection: SyncDirection;
  playlist: HydratedLocalPlaylist;
  appleMusicService: AppleMusicPlaylistService;
  appleMusicUser: AppleMusicUserProfile;
  appleMusicPlaylists: AppleMusicPlaylistSummary[];
  onClose: () => void;
  onSyncCompleted: (updatedPlaylist: HydratedLocalPlaylist) => Promise<void>;
}

interface ReviewItem {
  track: CanonicalTrack;
  candidates: AppleMusicMatchCandidate[];
}

function freshCopyReasonText(
  reason: AppleMusicFreshCopyReason | null | undefined,
): string {
  switch (reason) {
    case 'not-editable':
      return 'Apple Music only lets third-party apps add songs to playlists they created. Publishing a synced copy will create a Seiri-managed playlist in Apple Music and link it here.';
    case 'has-removals':
      return 'Apple Music’s API is append-only and cannot remove tracks from an existing playlist. Publish a fresh synced copy to reflect your removals, or append new tracks only.';
    case 'order-changed':
      return 'Apple Music’s API cannot reorder tracks in an existing playlist. Publish a fresh synced copy to preserve your exact track order, or append new tracks only.';
    default:
      return 'Apple Music’s API is append-only. Publish a fresh synced copy to mirror your exact local playlist.';
  }
}

export function AppleMusicSyncModal({
  open,
  initialDirection,
  playlist,
  appleMusicService,
  appleMusicUser,
  appleMusicPlaylists,
  onClose,
  onSyncCompleted,
}: AppleMusicSyncModalProps) {
  const [direction, setDirection] = useState<SyncDirection>(initialDirection);
  const [targetPlaylistId, setTargetPlaylistId] = useState<string>(
    playlist.links.appleMusic?.playlistId ?? '__new__',
  );
  const [publishFreshCopy, setPublishFreshCopy] = useState(false);

  const [plan, setPlan] = useState<AppleMusicSyncPlan | null>(null);
  const [remoteTracks, setRemoteTracks] = useState<
    RemoteAppleMusicTrackSnapshot[]
  >([]);
  const [remoteLastModifiedAt, setRemoteLastModifiedAt] = useState('');
  const [isPlanning, setIsPlanning] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [resolveSummary, setResolveSummary] = useState<string | null>(null);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [manualInputs, setManualInputs] = useState<Record<string, string>>({});
  const [pinningTrackId, setPinningTrackId] = useState<string | null>(null);

  const [isExecuting, setIsExecuting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [selectedPullAddIds, setSelectedPullAddIds] = useState<Set<string>>(
    new Set(),
  );
  const [selectedPullRemoveEntryIds, setSelectedPullRemoveEntryIds] = useState<
    Set<string>
  >(new Set());

  useEffect(() => {
    if (!open) return;
    setDirection(initialDirection);
    setTargetPlaylistId(playlist.links.appleMusic?.playlistId ?? '__new__');
    setPublishFreshCopy(false);
    setPlan(null);
    setError(null);
    setResolveSummary(null);
    setReviewItems([]);
    setManualInputs({});
    setProgressText(null);
  }, [
    open,
    initialDirection,
    playlist.id,
    playlist.links.appleMusic?.playlistId,
  ]);

  const computePlan = useCallback(async () => {
    setIsPlanning(true);
    setError(null);
    try {
      const isNew = targetPlaylistId === '__new__';
      const targetMeta = isNew
        ? null
        : appleMusicPlaylists.find((p) => p.id === targetPlaylistId) ?? null;

      let fetchedRemote: RemoteAppleMusicTrackSnapshot[] = [];
      const modifiedAt = targetMeta?.lastModifiedAt ?? '';
      if (!isNew && targetPlaylistId) {
        fetchedRemote = await appleMusicService.getPlaylistTracks(
          targetPlaylistId,
        );
      }

      setRemoteTracks(fetchedRemote);
      setRemoteLastModifiedAt(modifiedAt);

      const linkedMatchesTarget =
        !isNew && playlist.links.appleMusic?.playlistId === targetPlaylistId;
      const createdBySeiri = linkedMatchesTarget
        ? Boolean(playlist.links.appleMusic?.createdBySeiri)
        : false;

      const nextPlan = await seiriApi.planAppleMusicSync({
        localPlaylistId: playlist.id,
        direction,
        appleMusicPlaylistId: isNew ? null : targetPlaylistId,
        appleMusicPlaylistName: targetMeta?.name ?? null,
        canEditTarget: isNew ? true : Boolean(targetMeta?.canEdit),
        createdBySeiri: isNew ? true : createdBySeiri,
        storefront: appleMusicUser.storefront,
        remoteTracks: fetchedRemote,
      });

      setPlan(nextPlan);
      setPublishFreshCopy(!isNew && nextPlan.requiresFreshCopy);
      setSelectedPullAddIds(
        new Set(
          nextPlan.diff.toPullAdd
            .map((item) => item.remoteTrackId)
            .filter((id): id is string => Boolean(id)),
        ),
      );
      setSelectedPullRemoveEntryIds(new Set());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to build Apple Music sync plan.',
      );
    } finally {
      setIsPlanning(false);
    }
  }, [
    playlist.id,
    playlist.links.appleMusic?.playlistId,
    playlist.links.appleMusic?.createdBySeiri,
    direction,
    targetPlaylistId,
    appleMusicPlaylists,
    appleMusicService,
    appleMusicUser.storefront,
  ]);

  useEffect(() => {
    if (!open) return;
    void computePlan();
  }, [open, computePlan]);

  if (!open) return null;

  const pinAppleMusicTrack = async (
    trackId: string,
    match: HydratedAppleMusicTrack | AppleMusicMatchCandidate,
    matchedBy: 'cross-link' | 'search' | 'manual',
    confidence: number,
  ) => {
    await seiriApi.pinAppleMusicToTrack({
      trackId,
      catalogId: match.catalogId,
      storefront: appleMusicUser.storefront,
      title: match.title,
      artists: match.artists,
      album: match.album,
      durationMs: match.durationMs,
      isrc: match.isrc,
      artworkUrl: match.artworkUrl,
      externalUrl: match.externalUrl,
      matchedBy,
      confidence,
    });
  };

  /**
   * 2-stage Apple Music catalog resolution:
   * 1) Batched ISRC lookup (25 ISRCs/request)
   * 2) Space-separated catalog search + metadata scoring
   */
  const handleResolveUnmapped = async () => {
    if (!plan || plan.unmappedLocalTracks.length === 0 || isResolving) {
      return;
    }

    setIsResolving(true);
    setError(null);
    setResolveSummary(null);

    try {
      const candidateMap =
        await appleMusicService.resolveMatchesForLocalTracks(
          plan.unmappedLocalTracks,
        );

      let isrcMatchedCount = 0;
      let searchMatchedCount = 0;
      const needsReview: ReviewItem[] = [];

      for (const track of plan.unmappedLocalTracks) {
        const candidates = candidateMap[track.id] ?? [];
        const top = candidates[0];
        if (top && top.score >= 70) {
          const isExactIsrc = top.reasons.includes('Exact ISRC');
          await pinAppleMusicTrack(
            track.id,
            top,
            isExactIsrc ? 'cross-link' : 'search',
            top.score / 100,
          );
          if (isExactIsrc) isrcMatchedCount += 1;
          else searchMatchedCount += 1;
        } else {
          needsReview.push({
            track,
            candidates: candidates.slice(0, 4),
          });
        }
      }

      setReviewItems(needsReview);
      const summaryParts: string[] = [];
      if (isrcMatchedCount > 0) {
        summaryParts.push(`${isrcMatchedCount} exact ISRC`);
      }
      if (searchMatchedCount > 0) {
        summaryParts.push(`${searchMatchedCount} catalog search`);
      }
      if (needsReview.length > 0) {
        summaryParts.push(`${needsReview.length} need review`);
      }
      setResolveSummary(
        summaryParts.length > 0
          ? `Resolved: ${summaryParts.join(' · ')}`
          : 'No additional tracks matched.',
      );

      await computePlan();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Apple Music track matching failed.',
      );
    } finally {
      setIsResolving(false);
    }
  };

  const handlePinReviewCandidate = async (
    trackId: string,
    candidate: AppleMusicMatchCandidate,
  ) => {
    setPinningTrackId(trackId);
    setError(null);
    try {
      await pinAppleMusicTrack(
        trackId,
        candidate,
        'manual',
        candidate.score / 100,
      );
      setReviewItems((prev) => prev.filter((item) => item.track.id !== trackId));
      await computePlan();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to pin Apple Music track.',
      );
    } finally {
      setPinningTrackId(null);
    }
  };

  const handlePinManualUrl = async (trackId: string) => {
    const raw = manualInputs[trackId]?.trim();
    if (!raw) return;
    const parsedId = parseAppleMusicTrackId(raw);
    if (!parsedId) {
      setError(
        'Enter a valid Apple Music song URL (e.g. https://music.apple.com/us/song/.../1234567890) or numeric catalog ID.',
      );
      return;
    }

    setPinningTrackId(trackId);
    setError(null);
    try {
      const map = await appleMusicService.getSongsByIds(
        [parsedId],
        appleMusicUser.storefront,
      );
      const found = map.get(parsedId);
      if (found) {
        await pinAppleMusicTrack(trackId, found, 'manual', 1);
      } else {
        await seiriApi.pinAppleMusicToTrack({
          trackId,
          catalogId: parsedId,
          storefront: appleMusicUser.storefront,
          matchedBy: 'manual',
          confidence: 1,
        });
      }
      setReviewItems((prev) => prev.filter((item) => item.track.id !== trackId));
      setManualInputs((prev) => ({ ...prev, [trackId]: '' }));
      await computePlan();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not verify Apple Music track ID.',
      );
    } finally {
      setPinningTrackId(null);
    }
  };

  const handleExecutePush = async () => {
    if (!plan || isExecuting) return;
    setIsExecuting(true);
    setError(null);
    setProgressText('Preparing Apple Music push…');

    try {
      const isNew = targetPlaylistId === '__new__';
      const shouldCreateFresh = isNew || publishFreshCopy || !plan.canEditTarget;

      const allLocalCatalogIds = playlist.hydratedItems
        .map(
          (entry) =>
            plan.resolvedLocalCatalogIds[entry.trackId] ??
            entry.track.appleMusic?.catalogId ??
            null,
        )
        .filter((id): id is string => Boolean(id));

      let targetMeta = isNew
        ? null
        : appleMusicPlaylists.find((p) => p.id === targetPlaylistId) ?? null;

      let pushedCatalogIds: string[];

      if (shouldCreateFresh || !targetMeta) {
        setProgressText(
          `Creating Apple Music playlist “${playlist.name}” (${allLocalCatalogIds.length} tracks)…`,
        );
        targetMeta = await appleMusicService.createPlaylist({
          name: playlist.name,
          description: playlist.description,
          catalogSongIds: allLocalCatalogIds,
        });
        pushedCatalogIds = allLocalCatalogIds;
      } else {
        const idsToAppend = plan.diff.toPushAdd
          .map((item) =>
            item.trackId
              ? (plan.resolvedLocalCatalogIds[item.trackId] ??
                item.track?.appleMusic?.catalogId ??
                null)
              : null,
          )
          .filter((id): id is string => Boolean(id));

        if (idsToAppend.length > 0) {
          setProgressText(
            `Appending ${idsToAppend.length} tracks to Apple Music…`,
          );
          await appleMusicService.addTracksToPlaylist(
            targetMeta.id,
            idsToAppend,
          );
        }

        const existingIds = remoteTracks.map((t) => t.catalogId);
        pushedCatalogIds = [...existingIds, ...idsToAppend];
      }

      setProgressText('Recording sync checkpoint locally…');
      const committed = await seiriApi.commitAppleMusicPush({
        localPlaylistId: playlist.id,
        appleMusicPlaylistId: targetMeta.id,
        globalId: targetMeta.globalId,
        appleMusicName: targetMeta.name || playlist.name,
        externalUrl: targetMeta.externalUrl,
        canEdit: true,
        createdBySeiri: true,
        storefront: appleMusicUser.storefront,
        lastModifiedAt: targetMeta.lastModifiedAt || new Date().toISOString(),
        pushedCatalogIds,
      });

      await onSyncCompleted(committed.playlist);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Apple Music push failed.',
      );
    } finally {
      setIsExecuting(false);
      setProgressText(null);
    }
  };

  const handleExecutePull = async () => {
    if (!plan || !plan.appleMusicPlaylistId || isExecuting) return;
    const targetMeta = appleMusicPlaylists.find(
      (p) => p.id === plan.appleMusicPlaylistId,
    );
    if (!targetMeta) return;

    setIsExecuting(true);
    setError(null);
    try {
      const tracksToAdd = remoteTracks.filter((track) =>
        selectedPullAddIds.has(track.catalogId),
      );
      const linkedMatchesTarget =
        playlist.links.appleMusic?.playlistId === targetMeta.id;

      const committed = await seiriApi.commitAppleMusicPull({
        localPlaylistId: playlist.id,
        appleMusicPlaylistId: targetMeta.id,
        globalId: targetMeta.globalId,
        appleMusicName: targetMeta.name,
        externalUrl: targetMeta.externalUrl,
        canEdit: targetMeta.canEdit,
        createdBySeiri: linkedMatchesTarget
          ? Boolean(playlist.links.appleMusic?.createdBySeiri)
          : false,
        storefront: appleMusicUser.storefront,
        lastModifiedAt:
          remoteLastModifiedAt ||
          targetMeta.lastModifiedAt ||
          new Date().toISOString(),
        addTracks: tracksToAdd,
        removeEntryIds: Array.from(selectedPullRemoveEntryIds),
        allRemoteCatalogIds: remoteTracks.map((t) => t.catalogId),
      });

      await onSyncCompleted(committed.playlist);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Apple Music pull failed.',
      );
    } finally {
      setIsExecuting(false);
    }
  };

  const isrcEligibleCount =
    plan?.unmappedLocalTracks.filter((t) => Boolean(t.isrc)).length ?? 0;

  const isCreatingOrFreshCopy =
    targetPlaylistId === '__new__' ||
    publishFreshCopy ||
    Boolean(plan && !plan.canEditTarget);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={isExecuting ? undefined : onClose}
      />

      <div className="relative z-10 w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[88dvh]">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#fa233b]/15 border border-[#fa233b]/35 text-[#ff4d62] flex items-center justify-center shrink-0">
              <AppleMusicIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                Sync with Apple Music · {playlist.name}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
                MusicKit v3 · Storefront{' '}
                <span className="font-mono text-zinc-300 uppercase">
                  {appleMusicUser.storefront}
                </span>{' '}
                · Local is source of truth
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            aria-label="Close Apple Music sync modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-3 sm:py-3.5 bg-[#0e1116] border-b border-white/[0.06] space-y-3">
          <div className="grid grid-cols-2 sm:flex gap-1 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.07] w-full sm:w-fit">
            <button
              type="button"
              disabled={isExecuting}
              onClick={() => setDirection('push')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                direction === 'push'
                  ? 'bg-[#fa233b] text-white font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Push (Local → Apple Music)</span>
            </button>
            <button
              type="button"
              disabled={isExecuting}
              onClick={() => setDirection('pull')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                direction === 'pull'
                  ? 'bg-[#fa233b] text-white font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Pull (Apple Music → Local)</span>
            </button>
          </div>

          <select
            value={targetPlaylistId}
            disabled={isExecuting}
            onChange={(e) => setTargetPlaylistId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 text-base sm:text-xs text-white focus:outline-none focus:border-[#fa233b]/60"
          >
            {direction === 'push' && (
              <option value="__new__">
                + Create new Apple Music playlist (“{playlist.name}”)
              </option>
            )}
            {appleMusicPlaylists.map((am) => (
              <option key={am.id} value={am.id}>
                {am.name}
                {am.itemCount > 0 ? ` (${am.itemCount} tracks)` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {progressText && (
            <div className="rounded-xl bg-[#fa233b]/10 border border-[#fa233b]/35 p-3 text-xs text-rose-100 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-[#ff4d62]" />
              <span>{progressText}</span>
            </div>
          )}

          {isPlanning && !plan ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#ff4d62]" />
              Comparing Local playlist against Apple Music…
            </div>
          ) : plan ? (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] p-3">
                  <p className="text-lg font-bold text-white tabular-nums">
                    {plan.diff.inSyncCount}
                  </p>
                  <p className="text-[11px] text-zinc-400">In Sync</p>
                </div>
                <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] p-3">
                  <p className="text-lg font-bold text-[#ff4d62] tabular-nums">
                    +
                    {direction === 'push'
                      ? plan.diff.toPushAdd.length
                      : plan.diff.toPullAdd.length}
                  </p>
                  <p className="text-[11px] text-zinc-400">To Add</p>
                </div>
                <div className="rounded-xl bg-[#0b0d10] border border-white/[0.07] p-3">
                  <p className="text-lg font-bold text-amber-300 tabular-nums">
                    -
                    {direction === 'push'
                      ? isCreatingOrFreshCopy
                        ? plan.diff.toPushRemove.length
                        : 0
                      : selectedPullRemoveEntryIds.size}
                  </p>
                  <p className="text-[11px] text-zinc-400">To Remove</p>
                </div>
              </div>

              {plan.diff.crossLinkedMatches.length > 0 && (
                <div className="rounded-xl bg-[#fa233b]/[0.08] border border-[#fa233b]/25 px-3.5 py-2.5 text-xs text-rose-100">
                  Auto-linked{' '}
                  <strong>{plan.diff.crossLinkedMatches.length}</strong> tracks
                  already present on Apple Music via ISRC / metadata with zero
                  search calls.
                </div>
              )}

              {/* Apple Music Append-Only Notice & Fresh Copy Toggle */}
              {direction === 'push' &&
                targetPlaylistId !== '__new__' &&
                plan.requiresFreshCopy && (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start gap-2 text-amber-200">
                      <CopyPlus className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                      <div className="space-y-1">
                        <p className="font-semibold">
                          Apple Music append-only notice
                        </p>
                        <p className="text-[11px] text-amber-100/80 leading-relaxed">
                          {freshCopyReasonText(plan.freshCopyReason)}
                        </p>
                      </div>
                    </div>

                    {plan.canEditTarget && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setPublishFreshCopy(true)}
                          className={`text-left px-3 py-2 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                            publishFreshCopy
                              ? 'bg-[#fa233b]/20 border-[#fa233b]/60 text-white'
                              : 'bg-[#0b0d10] border-white/10 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <p className="font-semibold">
                            Publish updated copy &amp; re-link (Recommended)
                          </p>
                          <p className="text-[10px] opacity-80 mt-0.5">
                            Mirrors removals and exact track order cleanly.
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPublishFreshCopy(false)}
                          className={`text-left px-3 py-2 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                            !publishFreshCopy
                              ? 'bg-white/10 border-white/25 text-white'
                              : 'bg-[#0b0d10] border-white/10 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <p className="font-semibold">Append new tracks only</p>
                          <p className="text-[10px] opacity-80 mt-0.5">
                            Adds +{plan.diff.toPushAdd.length} songs in place
                            without removing old ones.
                          </p>
                        </button>
                      </div>
                    )}
                  </div>
                )}

              {direction === 'push' && plan.unmappedLocalTracks.length > 0 && (
                <div className="rounded-xl bg-[#0b0d10] border border-amber-400/30 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <p className="font-semibold text-amber-200">
                        {plan.unmappedLocalTracks.length} local{' '}
                        {plan.unmappedLocalTracks.length === 1
                          ? 'track has'
                          : 'tracks have'}{' '}
                        no Apple Music catalog ID yet
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        {isrcEligibleCount > 0
                          ? `${isrcEligibleCount} have ISRCs for instant 25-track batched lookup; the rest use Apple Music catalog search.`
                          : 'Match them via Apple Music catalog search or paste an Apple Music song URL.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isResolving || isExecuting}
                      onClick={() => void handleResolveUnmapped()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#fa233b] hover:bg-[#ff3b52] text-white font-semibold text-xs cursor-pointer disabled:opacity-40"
                    >
                      {isResolving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {isResolving ? 'Matching…' : 'Match on Apple Music'}
                    </button>
                  </div>

                  {resolveSummary && (
                    <p className="text-[11px] text-rose-200 font-medium">
                      {resolveSummary}
                    </p>
                  )}

                  {reviewItems.length > 0 && (
                    <div className="space-y-2.5 pt-1 border-t border-white/[0.06] max-h-64 overflow-y-auto">
                      {reviewItems.map((item) => (
                        <div
                          key={item.track.id}
                          className="rounded-lg bg-[#141820] border border-white/[0.07] p-3 space-y-2"
                        >
                          <div className="text-xs">
                            <p className="font-semibold text-white truncate">
                              {item.track.title}
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {item.track.artists.join(', ')}
                              {item.track.isrc
                                ? ` · ISRC ${item.track.isrc}`
                                : ''}
                            </p>
                          </div>

                          {item.candidates.length > 0 && (
                            <div className="space-y-1">
                              {item.candidates.map((cand) => (
                                <div
                                  key={cand.catalogId}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#0b0d10] text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="text-zinc-100 truncate">
                                      {cand.title}
                                    </p>
                                    <p className="text-[10px] text-zinc-400 truncate">
                                      {cand.artists.join(', ')} ·{' '}
                                      {Math.round(cand.score)}% match
                                      {cand.reasons.length > 0
                                        ? ` (${cand.reasons.slice(0, 2).join(', ')})`
                                        : ''}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <a
                                      href={cand.externalUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1 text-zinc-400 hover:text-white"
                                      title="Preview on Apple Music"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                    <button
                                      type="button"
                                      disabled={pinningTrackId === item.track.id}
                                      onClick={() =>
                                        void handlePinReviewCandidate(
                                          item.track.id,
                                          cand,
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#fa233b]/20 hover:bg-[#fa233b] text-rose-200 hover:text-white text-[11px] font-semibold cursor-pointer"
                                    >
                                      <Check className="w-3 h-3" />
                                      Use
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={manualInputs[item.track.id] ?? ''}
                              onChange={(e) =>
                                setManualInputs((prev) => ({
                                  ...prev,
                                  [item.track.id]: e.target.value,
                                }))
                              }
                              placeholder="Or paste Apple Music song URL / catalog ID…"
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-md bg-[#0b0d10] border border-white/10 text-base sm:text-[11px] font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#fa233b]/60"
                            />
                            <button
                              type="button"
                              disabled={
                                pinningTrackId === item.track.id ||
                                !(manualInputs[item.track.id]?.trim())
                              }
                              onClick={() =>
                                void handlePinManualUrl(item.track.id)
                              }
                              className="px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/15 disabled:opacity-40 text-[11px] font-medium text-zinc-200 cursor-pointer"
                            >
                              Pin ID
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {direction === 'pull' && plan.appleMusicPlaylistId && (
                <div className="space-y-3">
                  {plan.diff.toPullAdd.length === 0 &&
                  plan.diff.toPullRemove.length === 0 ? (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-4 text-center text-xs text-emerald-200 flex items-center justify-center gap-2">
                      <CheckCircle2 className="w-4 h-4" />
                      Local is already up to date with Apple Music.
                    </div>
                  ) : (
                    <>
                      {plan.diff.toPullAdd.length > 0 && (
                        <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-3.5 space-y-2">
                          <p className="text-xs font-semibold text-white">
                            New on Apple Music ({plan.diff.toPullAdd.length})
                          </p>
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {plan.diff.toPullAdd.map((item) => {
                              const id = item.remoteTrackId ?? '';
                              const checked = selectedPullAddIds.has(id);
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
                                        if (e.target.checked) next.add(id);
                                        else next.delete(id);
                                        return next;
                                      });
                                    }}
                                    className="accent-[#fa233b]"
                                  />
                                  <div className="min-w-0">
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
                            Removed on Apple Music since last sync (opt-in —
                            Local wins by default)
                          </p>
                          <div className="space-y-1 max-h-36 overflow-y-auto">
                            {plan.diff.toPullRemove.map((item) => {
                              const entryId = item.key.replace(
                                'pull-remove:',
                                '',
                              );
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

        <div className="px-4 sm:px-5 py-3.5 sm:py-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:pb-4 border-t border-white/[0.08] bg-[#0e1116] flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
          >
            Cancel
          </button>
          {direction === 'push' ? (
            <button
              type="button"
              disabled={!plan || isPlanning || isExecuting || isResolving}
              onClick={() => void handleExecutePush()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#fa233b] hover:bg-[#ff3b52] disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {isExecuting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Pushing…
                </>
              ) : isCreatingOrFreshCopy && targetPlaylistId !== '__new__' ? (
                <>
                  <CopyPlus className="w-3.5 h-3.5" />
                  Publish Synced Copy &amp; Re-link
                </>
              ) : (
                <>
                  <ArrowUpFromLine className="w-3.5 h-3.5" />
                  Push Local → Apple Music
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={
                !plan?.appleMusicPlaylistId ||
                isPlanning ||
                isExecuting ||
                (selectedPullAddIds.size === 0 &&
                  selectedPullRemoveEntryIds.size === 0)
              }
              onClick={() => void handleExecutePull()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#fa233b] hover:bg-[#ff3b52] disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {isExecuting ? 'Pulling…' : 'Apply Pull to Local'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
