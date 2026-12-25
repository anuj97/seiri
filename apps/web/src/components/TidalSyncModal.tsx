import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { TidalIcon } from './TidalIcon';
import { seiriApi } from '../lib/seiriApiClient';
import { parseTidalTrackId } from '../lib/tidalConfig';
import {
  pickBestIsrcEdition,
  scoreTidalCandidate,
  type HydratedTidalTrack,
} from '../lib/tidalJsonApi';
import type { TidalPlaylistService } from '../lib/tidalService';
import type {
  CanonicalTrack,
  HydratedLocalPlaylist,
  RemoteTidalTrackSnapshot,
  SyncDirection,
  TidalMatchCandidate,
  TidalPlaylistSummary,
  TidalSyncPlan,
  TidalUserProfile,
  TidalWritableAccessType,
} from '../types/playlist';

interface TidalSyncModalProps {
  open: boolean;
  initialDirection: SyncDirection;
  playlist: HydratedLocalPlaylist;
  tidalService: TidalPlaylistService;
  tidalUser: TidalUserProfile;
  tidalPlaylists: TidalPlaylistSummary[];
  onClose: () => void;
  onSyncCompleted: (updatedPlaylist: HydratedLocalPlaylist) => Promise<void>;
}

interface ReviewItem {
  track: CanonicalTrack;
  candidates: TidalMatchCandidate[];
  selectedCandidateId: string | null;
}

export function TidalSyncModal({
  open,
  initialDirection,
  playlist,
  tidalService,
  tidalUser,
  tidalPlaylists,
  onClose,
  onSyncCompleted,
}: TidalSyncModalProps) {
  const [direction, setDirection] = useState<SyncDirection>(initialDirection);
  const [targetPlaylistId, setTargetPlaylistId] = useState<string>(
    playlist.links.tidal?.playlistId ?? '__new__',
  );
  const [newAccessType, setNewAccessType] = useState<TidalWritableAccessType>(
    playlist.visibility === 'public' ? 'PUBLIC' : 'UNLISTED',
  );
  const [removeMissingRemote, setRemoveMissingRemote] = useState(true);

  const [plan, setPlan] = useState<TidalSyncPlan | null>(null);
  const [remoteTracks, setRemoteTracks] = useState<RemoteTidalTrackSnapshot[]>(
    [],
  );
  const [remoteLastModifiedAt, setRemoteLastModifiedAt] = useState('');
  const [isPlanning, setIsPlanning] = useState(false);
  const [isResolvingTidal, setIsResolvingTidal] = useState(false);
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
    setTargetPlaylistId(playlist.links.tidal?.playlistId ?? '__new__');
    setNewAccessType(playlist.visibility === 'public' ? 'PUBLIC' : 'UNLISTED');
    setRemoveMissingRemote(true);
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
    playlist.visibility,
    playlist.links.tidal?.playlistId,
  ]);

  const computePlan = useCallback(async () => {
    setIsPlanning(true);
    setError(null);
    try {
      const isNew = targetPlaylistId === '__new__';
      const targetMeta = isNew
        ? null
        : tidalPlaylists.find((p) => p.id === targetPlaylistId) ?? null;

      let fetchedRemote: RemoteTidalTrackSnapshot[] = [];
      let modifiedAt = targetMeta?.lastModifiedAt ?? '';
      if (!isNew && targetPlaylistId) {
        fetchedRemote = await tidalService.getPlaylistTracks(
          targetPlaylistId,
          tidalUser.countryCode,
        );
      }

      setRemoteTracks(fetchedRemote);
      setRemoteLastModifiedAt(modifiedAt);

      const nextPlan = await seiriApi.planTidalSync({
        localPlaylistId: playlist.id,
        direction,
        tidalPlaylistId: isNew ? null : targetPlaylistId,
        tidalPlaylistName: targetMeta?.name ?? null,
        remoteTracks: fetchedRemote,
      });

      setPlan(nextPlan);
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
        err instanceof Error ? err.message : 'Failed to build TIDAL sync plan.',
      );
    } finally {
      setIsPlanning(false);
    }
  }, [
    playlist.id,
    direction,
    targetPlaylistId,
    tidalPlaylists,
    tidalService,
    tidalUser.countryCode,
  ]);

  useEffect(() => {
    if (!open) return;
    void computePlan();
  }, [open, computePlan]);

  if (!open) return null;

  const pinHydratedTidalTrack = async (
    trackId: string,
    match: HydratedTidalTrack | TidalMatchCandidate,
    matchedBy: 'cross-link' | 'search' | 'manual',
    confidence: number,
  ) => {
    await seiriApi.pinTidalToTrack({
      trackId,
      id: match.id,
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
   * 2-stage official TIDAL track resolution:
   * 1) Batched ISRC lookup (`GET /tracks?filter[isrc]=...`, 20 ISRCs/req) -> 100% exact matches!
   * 2) Official catalog search (`GET /searchResults`) + metadata scoring for tracks without ISRC hits.
   */
  const handleResolveUnmappedViaTidal = async () => {
    if (!plan || plan.unmappedLocalTracks.length === 0 || isResolvingTidal) {
      return;
    }

    setIsResolvingTidal(true);
    setError(null);
    setResolveSummary(null);

    try {
      const unmapped = plan.unmappedLocalTracks;
      const isrcs = unmapped
        .map((track) => track.isrc?.trim().toUpperCase())
        .filter((code): code is string => Boolean(code && code.length >= 8));

      let isrcMatchedCount = 0;
      let searchMatchedCount = 0;
      const remainingForSearch: CanonicalTrack[] = [];

      // Stage 1: Batched ISRC lookup
      const isrcMap =
        isrcs.length > 0
          ? await tidalService.lookupTracksByIsrc(isrcs, tidalUser.countryCode)
          : new Map<string, HydratedTidalTrack[]>();

      for (const track of unmapped) {
        const key = track.isrc?.trim().toUpperCase();
        const editions = key ? isrcMap.get(key) : undefined;
        const bestEdition = editions
          ? pickBestIsrcEdition(track, editions)
          : null;

        if (bestEdition) {
          await pinHydratedTidalTrack(track.id, bestEdition, 'cross-link', 1);
          isrcMatchedCount += 1;
        } else {
          remainingForSearch.push(track);
        }
      }

      // Stage 2: Official catalog search fallback for tracks without an ISRC match
      const needsReview: ReviewItem[] = [];
      for (const track of remainingForSearch) {
        const query = `${track.artists[0] ?? ''} ${track.title}`.trim();
        if (!query) {
          needsReview.push({
            track,
            candidates: [],
            selectedCandidateId: null,
          });
          continue;
        }

        const rawCandidates = await tidalService.searchTracks(
          query,
          tidalUser.countryCode,
          5,
        );
        const scored = rawCandidates
          .map((cand) => scoreTidalCandidate(track, cand))
          .sort((a, b) => b.score - a.score);

        const top = scored[0];
        if (top && top.score >= 0.78) {
          await pinHydratedTidalTrack(track.id, top, 'search', top.score);
          searchMatchedCount += 1;
        } else {
          needsReview.push({
            track,
            candidates: scored.slice(0, 4),
            selectedCandidateId: top && top.score >= 0.5 ? top.id : null,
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
        err instanceof Error ? err.message : 'TIDAL track matching failed.',
      );
    } finally {
      setIsResolvingTidal(false);
    }
  };

  const handlePinReviewCandidate = async (
    trackId: string,
    candidate: TidalMatchCandidate,
  ) => {
    setPinningTrackId(trackId);
    setError(null);
    try {
      await pinHydratedTidalTrack(trackId, candidate, 'manual', candidate.score);
      setReviewItems((prev) => prev.filter((item) => item.track.id !== trackId));
      await computePlan();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to pin TIDAL track.',
      );
    } finally {
      setPinningTrackId(null);
    }
  };

  const handlePinManualTidalUrl = async (trackId: string) => {
    const raw = manualInputs[trackId]?.trim();
    if (!raw) return;
    const parsedId = parseTidalTrackId(raw);
    if (!parsedId) {
      setError(
        'Enter a valid TIDAL track URL (e.g. https://listen.tidal.com/track/123456) or numeric track ID.',
      );
      return;
    }

    setPinningTrackId(trackId);
    setError(null);
    try {
      const map = await tidalService.getTracksByIds(
        [parsedId],
        tidalUser.countryCode,
      );
      const found = map.get(parsedId);
      if (found) {
        await pinHydratedTidalTrack(trackId, found, 'manual', 1);
      } else {
        await seiriApi.pinTidalToTrack({
          trackId,
          id: parsedId,
          matchedBy: 'manual',
          confidence: 1,
        });
      }
      setReviewItems((prev) => prev.filter((item) => item.track.id !== trackId));
      setManualInputs((prev) => ({ ...prev, [trackId]: '' }));
      await computePlan();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not verify TIDAL track ID.',
      );
    } finally {
      setPinningTrackId(null);
    }
  };

  const handleExecutePush = async () => {
    if (!plan || isExecuting) return;
    setIsExecuting(true);
    setError(null);
    setProgressText('Preparing TIDAL push…');

    try {
      const isNew = targetPlaylistId === '__new__';
      let targetMeta = isNew
        ? null
        : tidalPlaylists.find((p) => p.id === targetPlaylistId) ?? null;

      if (!targetMeta) {
        setProgressText(`Creating TIDAL playlist “${playlist.name}”…`);
        targetMeta = await tidalService.createPlaylist({
          name: playlist.name,
          description: playlist.description,
          accessType: newAccessType,
        });
      } else if (
        targetMeta.name !== playlist.name ||
        targetMeta.description !== playlist.description
      ) {
        setProgressText('Updating TIDAL playlist details…');
        await tidalService.updatePlaylistDetails(targetMeta.id, {
          name: playlist.name,
          description: playlist.description,
        });
      }

      // 1. Remove remote items not in Local (using exact TIDAL meta.itemId)
      if (!isNew && removeMissingRemote && plan.diff.toPushRemove.length > 0) {
        const remoteByMetaItemId = new Map(
          remoteTracks
            .filter((t) => Boolean(t.metaItemId))
            .map((t) => [t.metaItemId!, t]),
        );

        const toRemove = plan.diff.toPushRemove
          .map((item) => {
            if (!item.remoteTrackId || !item.remoteItemId) return null;
            // Ensure we have a real TIDAL meta.itemId rather than a synthetic fallback
            const verified = remoteByMetaItemId.get(item.remoteItemId);
            if (!verified?.metaItemId) return null;
            return {
              id: verified.id,
              metaItemId: verified.metaItemId,
            };
          })
          .filter(
            (entry): entry is { id: string; metaItemId: string } =>
              Boolean(entry),
          );

        if (toRemove.length > 0) {
          setProgressText(`Removing ${toRemove.length} tracks from TIDAL…`);
          await tidalService.removeTracks(
            targetMeta.id,
            toRemove,
            (done, total) =>
              setProgressText(`Removed ${done}/${total} tracks from TIDAL…`),
          );
        }
      }

      // 2. Add missing Local tracks in 20-track official batches
      const idsToAdd = isNew
        ? playlist.hydratedItems
            .map(
              (entry) =>
                plan.resolvedLocalTidalIds[entry.trackId] ??
                entry.track.tidal?.id ??
                null,
            )
            .filter((id): id is string => Boolean(id))
        : plan.diff.toPushAdd
            .map((item) =>
              item.trackId
                ? (plan.resolvedLocalTidalIds[item.trackId] ??
                  item.track?.tidal?.id ??
                  null)
                : null,
            )
            .filter((id): id is string => Boolean(id));

      if (idsToAdd.length > 0) {
        setProgressText(`Adding ${idsToAdd.length} tracks to TIDAL…`);
        await tidalService.addTracks(targetMeta.id, idsToAdd, (done, total) =>
          setProgressText(`Added ${done}/${total} tracks to TIDAL…`),
        );
      }

      // 3. Re-read final remote state (with safe fallback) and commit sync baseline locally
      setProgressText('Recording sync checkpoint locally…');
      let finalMeta = targetMeta;
      let finalTrackIds: string[] = [];

      try {
        const refreshedMeta = await tidalService.getPlaylist(
          targetMeta.id,
          tidalUser.countryCode,
        );
        if (refreshedMeta) finalMeta = refreshedMeta;
        const finalTracks = await tidalService.getPlaylistTracks(
          targetMeta.id,
          tidalUser.countryCode,
        );
        finalTrackIds = finalTracks.map((t) => t.id);
      } catch {
        // Fall back to expected local resolved track IDs
      }

      if (finalTrackIds.length === 0) {
        finalTrackIds = playlist.hydratedItems
          .map(
            (entry) =>
              plan.resolvedLocalTidalIds[entry.trackId] ??
              entry.track.tidal?.id ??
              null,
          )
          .filter((id): id is string => Boolean(id));
      }

      const committed = await seiriApi.commitTidalPush({
        localPlaylistId: playlist.id,
        tidalPlaylistId: targetMeta.id,
        tidalName: playlist.name,
        externalUrl: finalMeta.externalUrl,
        accessType: finalMeta.accessType,
        lastModifiedAt: finalMeta.lastModifiedAt || new Date().toISOString(),
        pushedTrackIds: finalTrackIds,
      });

      await onSyncCompleted(committed.playlist);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'TIDAL push failed.');
    } finally {
      setIsExecuting(false);
      setProgressText(null);
    }
  };

  const handleExecutePull = async () => {
    if (!plan || !plan.tidalPlaylistId || isExecuting) return;
    const targetMeta = tidalPlaylists.find(
      (p) => p.id === plan.tidalPlaylistId,
    );
    if (!targetMeta) return;

    setIsExecuting(true);
    setError(null);
    try {
      const tracksToAdd = remoteTracks.filter((track) =>
        selectedPullAddIds.has(track.id),
      );
      const committed = await seiriApi.commitTidalPull({
        localPlaylistId: playlist.id,
        tidalPlaylistId: targetMeta.id,
        tidalName: targetMeta.name,
        externalUrl: targetMeta.externalUrl,
        accessType: targetMeta.accessType,
        lastModifiedAt:
          remoteLastModifiedAt ||
          targetMeta.lastModifiedAt ||
          new Date().toISOString(),
        addTracks: tracksToAdd,
        removeEntryIds: Array.from(selectedPullRemoveEntryIds),
        allRemoteTrackIds: remoteTracks.map((t) => t.id),
      });

      await onSyncCompleted(committed.playlist);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'TIDAL pull failed.');
    } finally {
      setIsExecuting(false);
    }
  };

  const isrcEligibleCount =
    plan?.unmappedLocalTracks.filter((t) => Boolean(t.isrc)).length ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={isExecuting ? undefined : onClose}
      />

      <div className="relative z-10 w-full max-w-2xl rounded-2xl bg-[#141820] border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 flex items-center justify-center shrink-0">
              <TidalIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                Sync with TIDAL · {playlist.name}
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Official <code className="font-mono">@tidal-music/api</code> ·{' '}
                Region <span className="font-mono text-zinc-300">{tidalUser.countryCode}</span>{' '}
                · Local is source of truth
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            aria-label="Close TIDAL sync modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3.5 bg-[#0e1116] border-b border-white/[0.06] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.07] w-fit">
              <button
                type="button"
                disabled={isExecuting}
                onClick={() => setDirection('push')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  direction === 'push'
                    ? 'bg-cyan-400 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                Push (Local → TIDAL)
              </button>
              <button
                type="button"
                disabled={isExecuting}
                onClick={() => setDirection('pull')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                  direction === 'pull'
                    ? 'bg-cyan-400 text-zinc-950 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                Pull (TIDAL → Local)
              </button>
            </div>

            {direction === 'push' && targetPlaylistId === '__new__' && (
              <div className="flex items-center gap-2 text-xs">
                <label
                  htmlFor="tidal-access-type"
                  className="text-zinc-400 text-[11px]"
                >
                  Visibility:
                </label>
                <select
                  id="tidal-access-type"
                  value={newAccessType}
                  disabled={isExecuting}
                  onChange={(e) =>
                    setNewAccessType(e.target.value as TidalWritableAccessType)
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#0b0d10] border border-white/10 text-xs text-zinc-200 focus:outline-none focus:border-cyan-400/60"
                >
                  <option value="UNLISTED">Unlisted (link-only)</option>
                  <option value="PUBLIC">Public</option>
                </select>
              </div>
            )}
          </div>

          <select
            value={targetPlaylistId}
            disabled={isExecuting}
            onChange={(e) => setTargetPlaylistId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400/60"
          >
            {direction === 'push' && (
              <option value="__new__">
                + Create new TIDAL playlist (“{playlist.name}”)
              </option>
            )}
            {tidalPlaylists.map((td) => (
              <option key={td.id} value={td.id}>
                {td.name} ({td.itemCount} tracks · {td.accessType})
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {progressText && (
            <div className="rounded-xl bg-cyan-500/10 border border-cyan-400/30 p-3 text-xs text-cyan-200 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{progressText}</span>
            </div>
          )}

          {isPlanning && !plan ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-cyan-300" />
              Comparing Local playlist against TIDAL…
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
                  <p className="text-lg font-bold text-cyan-300 tabular-nums">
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
              </div>

              {plan.diff.crossLinkedMatches.length > 0 && (
                <div className="rounded-xl bg-cyan-500/[0.08] border border-cyan-400/25 px-3.5 py-2.5 text-xs text-cyan-100">
                  Auto-linked{' '}
                  <strong>{plan.diff.crossLinkedMatches.length}</strong> tracks
                  already present on TIDAL via ISRC / metadata with zero search
                  calls.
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
                        no TIDAL track ID yet
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        {isrcEligibleCount > 0
                          ? `${isrcEligibleCount} have ISRCs for instant batched exact lookup; the rest use official TIDAL search.`
                          : 'Match them via official TIDAL catalog search or paste a track URL.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isResolvingTidal || isExecuting}
                      onClick={() => void handleResolveUnmappedViaTidal()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-zinc-950 font-semibold text-xs cursor-pointer disabled:opacity-40"
                    >
                      {isResolvingTidal ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {isResolvingTidal ? 'Matching…' : 'Match on TIDAL'}
                    </button>
                  </div>

                  {resolveSummary && (
                    <p className="text-[11px] text-cyan-200 font-medium">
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
                                  key={cand.id}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#0b0d10] text-xs"
                                >
                                  <div className="min-w-0">
                                    <p className="text-zinc-100 truncate">
                                      {cand.title}
                                    </p>
                                    <p className="text-[10px] text-zinc-400 truncate">
                                      {cand.artists.join(', ')} ·{' '}
                                      {Math.round(cand.score * 100)}% match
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
                                      title="Preview on TIDAL"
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
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-500/20 hover:bg-cyan-400 text-cyan-200 hover:text-zinc-950 text-[11px] font-semibold cursor-pointer"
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
                              placeholder="Or paste TIDAL track URL / ID…"
                              className="flex-1 px-2.5 py-1.5 rounded-md bg-[#0b0d10] border border-white/10 text-[11px] font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-cyan-400/60"
                            />
                            <button
                              type="button"
                              disabled={
                                pinningTrackId === item.track.id ||
                                !(manualInputs[item.track.id]?.trim())
                              }
                              onClick={() =>
                                void handlePinManualTidalUrl(item.track.id)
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

              {direction === 'push' &&
                targetPlaylistId !== '__new__' &&
                plan.diff.toPushRemove.length > 0 && (
                  <label className="flex items-center gap-2.5 rounded-xl bg-[#0b0d10] border border-white/[0.08] px-3.5 py-2.5 text-xs text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={removeMissingRemote}
                      onChange={(e) => setRemoveMissingRemote(e.target.checked)}
                      className="accent-cyan-400"
                    />
                    <span>
                      Remove {plan.diff.toPushRemove.length} remote{' '}
                      {plan.diff.toPushRemove.length === 1
                        ? 'track'
                        : 'tracks'}{' '}
                      not present in Local (Local wins)
                    </span>
                  </label>
                )}

              {direction === 'pull' && plan.tidalPlaylistId && (
                <div className="space-y-3">
                  {plan.diff.toPullAdd.length === 0 &&
                  plan.diff.toPullRemove.length === 0 ? (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-4 text-center text-xs text-emerald-200 flex items-center justify-center gap-2">
                      <CheckCircle2 className="w-4 h-4" />
                      Local is already up to date with TIDAL.
                    </div>
                  ) : (
                    <>
                      {plan.diff.toPullAdd.length > 0 && (
                        <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-3.5 space-y-2">
                          <p className="text-xs font-semibold text-white">
                            New on TIDAL ({plan.diff.toPullAdd.length})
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
                                    className="accent-cyan-400"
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
                            Removed on TIDAL since last sync (opt-in — Local
                            wins by default)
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

        <div className="px-5 py-4 border-t border-white/[0.08] bg-[#0e1116] flex items-center justify-end gap-2">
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
              disabled={!plan || isPlanning || isExecuting || isResolvingTidal}
              onClick={() => void handleExecutePush()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {isExecuting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Pushing…
                </>
              ) : (
                <>
                  <ArrowUpFromLine className="w-3.5 h-3.5" />
                  Push Local → TIDAL
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={
                !plan?.tidalPlaylistId ||
                isPlanning ||
                isExecuting ||
                (selectedPullAddIds.size === 0 &&
                  selectedPullRemoveEntryIds.size === 0)
              }
              onClick={() => void handleExecutePull()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {isExecuting ? 'Pulling…' : 'Apply Pull to Local'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
