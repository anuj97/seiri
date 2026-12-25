import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { seiriApi } from '../lib/seiriApiClient';
import type {
  HydratedLocalPlaylist,
  PlaylistSummary,
  SpotifySyncPlan,
  SyncDirection,
} from '../types/playlist';

interface SpotifySyncModalProps {
  open: boolean;
  initialDirection: SyncDirection;
  playlist: HydratedLocalPlaylist;
  spotifyPlaylists: PlaylistSummary[];
  onClose: () => void;
  onSyncCompleted: (updatedPlaylist: HydratedLocalPlaylist) => Promise<void>;
}

export function SpotifySyncModal({
  open,
  initialDirection,
  playlist,
  spotifyPlaylists,
  onClose,
  onSyncCompleted,
}: SpotifySyncModalProps) {
  const [direction, setDirection] = useState<SyncDirection>(initialDirection);
  const [targetPlaylistId, setTargetPlaylistId] = useState<string>(
    playlist.links.spotify?.playlistId ?? '__new__',
  );

  const [plan, setPlan] = useState<SpotifySyncPlan | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isResolvingSpotify, setIsResolvingSpotify] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedPullAddUris, setSelectedPullAddUris] = useState<Set<string>>(
    new Set(),
  );
  const [selectedPullRemoveEntryIds, setSelectedPullRemoveEntryIds] = useState<
    Set<string>
  >(new Set());

  useEffect(() => {
    if (!open) return;
    setDirection(initialDirection);
    setTargetPlaylistId(playlist.links.spotify?.playlistId ?? '__new__');
    setPlan(null);
    setError(null);
  }, [open, initialDirection, playlist.id, playlist.links.spotify?.playlistId]);

  const computePlan = useCallback(async () => {
    setIsPlanning(true);
    setError(null);
    try {
      const isNew = targetPlaylistId === '__new__';
      const targetMeta = isNew
        ? null
        : spotifyPlaylists.find((p) => p.id === targetPlaylistId) ?? null;

      const nextPlan = await seiriApi.planSpotifySync({
        localPlaylistId: playlist.id,
        direction,
        spotifyPlaylistId: isNew ? null : targetPlaylistId,
        spotifyPlaylistName: targetMeta?.name ?? null,
      });

      setPlan(nextPlan);
      setSelectedPullAddUris(
        new Set(
          nextPlan.diff.toPullAdd
            .map((item) => item.remoteTrackId)
            .filter((uri): uri is string => Boolean(uri)),
        ),
      );
      setSelectedPullRemoveEntryIds(new Set());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to build Spotify sync plan.',
      );
    } finally {
      setIsPlanning(false);
    }
  }, [playlist.id, direction, targetPlaylistId, spotifyPlaylists]);

  useEffect(() => {
    if (!open) return;
    void computePlan();
  }, [open, computePlan]);

  if (!open) return null;

  const handleResolveUnmappedViaSpotify = async () => {
    if (!plan || plan.unmappedLocalTracks.length === 0) return;
    setIsResolvingSpotify(true);
    setError(null);
    try {
      await seiriApi.resolveUnmappedSpotifyTracks(playlist.id);
      await computePlan();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Spotify catalog matching failed.',
      );
    } finally {
      setIsResolvingSpotify(false);
    }
  };

  const handleExecutePush = async () => {
    if (!plan || isExecuting) return;
    setIsExecuting(true);
    setError(null);
    try {
      const committed = await seiriApi.pushSpotifySync({
        localPlaylistId: playlist.id,
        targetSpotifyPlaylistId:
          targetPlaylistId === '__new__' ? null : targetPlaylistId,
      });
      await onSyncCompleted(committed.playlist);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Spotify push failed.');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleExecutePull = async () => {
    if (!plan || !plan.spotifyPlaylistId || isExecuting) return;
    setIsExecuting(true);
    setError(null);
    try {
      const committed = await seiriApi.pullSpotifySync({
        localPlaylistId: playlist.id,
        spotifyPlaylistId: plan.spotifyPlaylistId,
        addTrackUris: Array.from(selectedPullAddUris),
        removeEntryIds: Array.from(selectedPullRemoveEntryIds),
      });
      await onSyncCompleted(committed.playlist);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Spotify pull failed.');
    } finally {
      setIsExecuting(false);
    }
  };

  const editableSpotifyPlaylists = spotifyPlaylists.filter((p) =>
    direction === 'push' ? p.canEdit : true,
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={isExecuting ? undefined : onClose}
      />

      <div className="relative z-10 w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[88dvh] pb-[env(safe-area-inset-bottom)]">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white truncate">
              Sync with Spotify · {playlist.name}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Official Spotify Web API · Local is source of truth
            </p>
          </div>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            aria-label="Close Spotify sync modal"
            className="p-2 sm:p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 sm:px-5 py-3.5 bg-[#0e1116] border-b border-white/[0.06] space-y-3">
          <div className="grid grid-cols-2 sm:flex gap-1 bg-[#0b0d10] p-1 rounded-lg border border-white/[0.07] w-full sm:w-fit">
            <button
              type="button"
              disabled={isExecuting}
              onClick={() => setDirection('push')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                direction === 'push'
                  ? 'bg-[#1ed760] text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Push (Local → Spotify)</span>
            </button>
            <button
              type="button"
              disabled={isExecuting}
              onClick={() => setDirection('pull')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                direction === 'pull'
                  ? 'bg-[#1ed760] text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Pull (Spotify → Local)</span>
            </button>
          </div>

          <select
            value={targetPlaylistId}
            disabled={isExecuting}
            onChange={(e) => setTargetPlaylistId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 text-base sm:text-xs text-white focus:outline-none focus:border-[#1ed760]/60"
          >
            {direction === 'push' && (
              <option value="__new__">
                + Create new Spotify playlist (“{playlist.name}”)
              </option>
            )}
            {editableSpotifyPlaylists.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.name} ({sp.trackCount} tracks · {sp.role})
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

          {isPlanning && !plan ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-5 h-5 animate-spin text-[#1ed760]" />
              Comparing Local playlist against Spotify…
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
                      ? plan.diff.toPushRemove.length
                      : selectedPullRemoveEntryIds.size}
                  </p>
                  <p className="text-[11px] text-zinc-400">To Remove</p>
                </div>
              </div>

              {direction === 'push' && plan.unmappedLocalTracks.length > 0 && (
                <div className="rounded-xl bg-[#0b0d10] border border-amber-400/30 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs">
                      <p className="font-semibold text-amber-200">
                        {plan.unmappedLocalTracks.length} local{' '}
                        {plan.unmappedLocalTracks.length === 1
                          ? 'track has'
                          : 'tracks have'}{' '}
                        no Spotify URI yet
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        Match them against Spotify’s official catalog before
                        pushing.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isResolvingSpotify}
                      onClick={() => void handleResolveUnmappedViaSpotify()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs cursor-pointer disabled:opacity-40"
                    >
                      {isResolvingSpotify ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      Match on Spotify
                    </button>
                  </div>
                </div>
              )}

              {direction === 'pull' && plan.spotifyPlaylistId && (
                <div className="space-y-3">
                  {plan.diff.toPullAdd.length === 0 &&
                  plan.diff.toPullRemove.length === 0 ? (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-4 text-center text-xs text-emerald-200 flex items-center justify-center gap-2">
                      <CheckCircle2 className="w-4 h-4" />
                      Local is already up to date with Spotify.
                    </div>
                  ) : (
                    <>
                      {plan.diff.toPullAdd.length > 0 && (
                        <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-3.5 space-y-2">
                          <p className="text-xs font-semibold text-white">
                            New on Spotify ({plan.diff.toPullAdd.length})
                          </p>
                          <div className="space-y-1 max-h-48 overflow-y-auto">
                            {plan.diff.toPullAdd.map((item) => {
                              const uri = item.remoteTrackId ?? '';
                              const checked = selectedPullAddUris.has(uri);
                              return (
                                <label
                                  key={item.key}
                                  className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-white/[0.04] text-xs cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      setSelectedPullAddUris((prev) => {
                                        const next = new Set(prev);
                                        if (e.target.checked) next.add(uri);
                                        else next.delete(uri);
                                        return next;
                                      });
                                    }}
                                    className="accent-[#1ed760]"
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
                            Removed on Spotify since last sync (opt-in — Local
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
              disabled={!plan || isPlanning || isExecuting}
              onClick={() => void handleExecutePush()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
            >
              {isExecuting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Pushing…
                </>
              ) : (
                <>
                  <ArrowUpFromLine className="w-3.5 h-3.5" />
                  Push Local → Spotify
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              disabled={
                !plan?.spotifyPlaylistId ||
                isPlanning ||
                isExecuting ||
                (selectedPullAddUris.size === 0 &&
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
  );
}
