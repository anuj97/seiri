import type {
  CanonicalTrack,
  CrossLinkMatch,
  ThreeWayDiffItem,
  ThreeWayDiffSummary,
} from '@seiri/shared';

export interface DiffLocalEntry {
  entryId: string;
  trackId: string;
  track: CanonicalTrack;
}

export interface DiffRemoteItem {
  remoteItemId: string;
  remoteTrackId: string;
  resolvedTrackId: string | null;
  title: string;
  subtitle: string;
  durationMs: number;
}

function buildCountMap(ids: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const id of ids) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

function computeRelativeOrderDiffers(
  localTrackIds: readonly string[],
  remoteResolvedIds: readonly string[],
): boolean {
  const sharedSet = new Set(
    localTrackIds.filter((id) => remoteResolvedIds.includes(id)),
  );
  if (sharedSet.size <= 1) return false;

  const localShared = localTrackIds.filter((id) => sharedSet.has(id));
  const remoteShared = remoteResolvedIds.filter((id) => sharedSet.has(id));
  if (localShared.length !== remoteShared.length) return true;

  for (let i = 0; i < localShared.length; i += 1) {
    if (localShared[i] !== remoteShared[i]) return true;
  }
  return false;
}

/**
 * Pure 3-way diff comparing Local (source of truth), Remote (Spotify or YouTube),
 * and the last synced baseline track IDs (if previously synced).
 */
export function computeThreeWayDiff(params: {
  localEntries: DiffLocalEntry[];
  remoteItems: DiffRemoteItem[];
  lastSyncedTrackIds: string[] | null;
  crossLinkedMatches?: CrossLinkMatch[];
}): ThreeWayDiffSummary {
  const {
    localEntries,
    remoteItems,
    lastSyncedTrackIds,
    crossLinkedMatches = [],
  } = params;

  const localTrackIds = localEntries.map((entry) => entry.trackId);
  const localCounts = buildCountMap(localTrackIds);
  const baselineCounts = lastSyncedTrackIds
    ? buildCountMap(lastSyncedTrackIds)
    : null;

  const remoteResolvedIds = remoteItems
    .map((item) => item.resolvedTrackId)
    .filter((id): id is string => Boolean(id));
  const remoteCounts = buildCountMap(remoteResolvedIds);

  // Track which remote occurrences are paired with local occurrences
  const remainingRemoteCounts = new Map(remoteCounts);
  const toPushAdd: ThreeWayDiffItem[] = [];
  const toPullRemove: ThreeWayDiffItem[] = [];
  const conflicts: ThreeWayDiffItem[] = [];
  let inSyncCount = 0;

  for (const entry of localEntries) {
    const remoteAvail = remainingRemoteCounts.get(entry.trackId) ?? 0;
    if (remoteAvail > 0) {
      remainingRemoteCounts.set(entry.trackId, remoteAvail - 1);
      inSyncCount += 1;
      continue;
    }

    const wasInBaseline = (baselineCounts?.get(entry.trackId) ?? 0) > 0;
    if (wasInBaseline) {
      // Existed at last sync, still in Local, removed on Remote
      const item: ThreeWayDiffItem = {
        key: `push-add:${entry.entryId}`,
        trackId: entry.trackId,
        track: entry.track,
        reason: 'conflict-remote-removed-local-kept',
      };
      toPushAdd.push(item);
      toPullRemove.push({
        ...item,
        key: `pull-remove:${entry.entryId}`,
        reason: 'remote-removed',
      });
      conflicts.push({
        ...item,
        key: `conflict-remote-del:${entry.entryId}`,
      });
    } else {
      toPushAdd.push({
        key: `push-add:${entry.entryId}`,
        trackId: entry.trackId,
        track: entry.track,
        reason: 'local-added',
      });
    }
  }

  // Remaining remote items not present in Local
  const remainingLocalCounts = new Map(localCounts);
  const toPushRemove: ThreeWayDiffItem[] = [];
  const toPullAdd: ThreeWayDiffItem[] = [];

  for (const remote of remoteItems) {
    if (remote.resolvedTrackId) {
      const localAvail = remainingLocalCounts.get(remote.resolvedTrackId) ?? 0;
      if (localAvail > 0) {
        remainingLocalCounts.set(remote.resolvedTrackId, localAvail - 1);
        continue;
      }
    }

    const wasInBaseline =
      remote.resolvedTrackId !== null &&
      (baselineCounts?.get(remote.resolvedTrackId) ?? 0) > 0;

    if (wasInBaseline) {
      // Existed at last sync, deleted in Local, still on Remote -> Local wins on push
      toPushRemove.push({
        key: `push-remove:${remote.remoteItemId}`,
        trackId: remote.resolvedTrackId ?? undefined,
        remoteItemId: remote.remoteItemId,
        remoteTrackId: remote.remoteTrackId,
        remoteTitle: remote.title,
        remoteSubtitle: remote.subtitle,
        remoteDurationMs: remote.durationMs,
        reason: 'local-removed',
      });
      conflicts.push({
        key: `conflict-local-del:${remote.remoteItemId}`,
        trackId: remote.resolvedTrackId ?? undefined,
        remoteItemId: remote.remoteItemId,
        remoteTrackId: remote.remoteTrackId,
        remoteTitle: remote.title,
        remoteSubtitle: remote.subtitle,
        remoteDurationMs: remote.durationMs,
        reason: 'conflict-local-removed-remote-kept',
      });
    } else {
      // New on Remote since last sync (or unlinked first sync)
      toPullAdd.push({
        key: `pull-add:${remote.remoteItemId}`,
        trackId: remote.resolvedTrackId ?? undefined,
        remoteItemId: remote.remoteItemId,
        remoteTrackId: remote.remoteTrackId,
        remoteTitle: remote.title,
        remoteSubtitle: remote.subtitle,
        remoteDurationMs: remote.durationMs,
        reason: 'remote-added',
      });
      toPushRemove.push({
        key: `push-remove:${remote.remoteItemId}`,
        trackId: remote.resolvedTrackId ?? undefined,
        remoteItemId: remote.remoteItemId,
        remoteTrackId: remote.remoteTrackId,
        remoteTitle: remote.title,
        remoteSubtitle: remote.subtitle,
        remoteDurationMs: remote.durationMs,
        reason: 'remote-added',
      });
    }
  }

  const orderDiffers = computeRelativeOrderDiffers(
    localTrackIds,
    remoteResolvedIds,
  );

  return {
    toPushAdd,
    toPushRemove,
    toPullAdd,
    toPullRemove,
    conflicts,
    crossLinkedMatches,
    inSyncCount,
    orderDiffers,
  };
}
