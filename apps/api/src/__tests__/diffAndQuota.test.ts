import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { CanonicalTrack } from '@seiri/shared';
import { computeThreeWayDiff } from '../sync/diffEngine.ts';
import { QuotaLedger } from '../store/quotaLedger.ts';

function makeTrack(id: string, title: string): CanonicalTrack {
  return {
    id,
    title,
    artists: ['Artist'],
    album: 'Album',
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
    isrc: null,
    releaseDate: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

describe('computeThreeWayDiff', () => {
  it('distinguishes local additions, local deletions, remote additions, and remote deletions', () => {
    const tA = makeTrack('trk_a', 'Track A (Kept)');
    const tB = makeTrack('trk_b', 'Track B (Deleted on Remote)');
    const tC = makeTrack('trk_c', 'Track C (Added Locally)');

    const diff = computeThreeWayDiff({
      localEntries: [
        { entryId: 'e1', trackId: 'trk_a', track: tA },
        { entryId: 'e2', trackId: 'trk_b', track: tB },
        { entryId: 'e3', trackId: 'trk_c', track: tC },
      ],
      remoteItems: [
        {
          remoteItemId: 'rem_a',
          remoteTrackId: 'vid_a',
          resolvedTrackId: 'trk_a',
          title: 'Track A',
          subtitle: 'Artist',
          durationMs: 200_000,
        },
        {
          remoteItemId: 'rem_d',
          remoteTrackId: 'vid_d',
          resolvedTrackId: 'trk_d', // Was in baseline, deleted locally!
          title: 'Track D',
          subtitle: 'Artist',
          durationMs: 200_000,
        },
        {
          remoteItemId: 'rem_e',
          remoteTrackId: 'vid_e',
          resolvedTrackId: null, // Brand new on remote!
          title: 'Track E',
          subtitle: 'Artist',
          durationMs: 200_000,
        },
      ],
      lastSyncedTrackIds: ['trk_a', 'trk_b', 'trk_d'],
    });

    expect(diff.inSyncCount).toBe(1);
    expect(diff.toPushAdd.map((x) => x.trackId)).toEqual(['trk_b', 'trk_c']);
    expect(diff.toPushRemove.map((x) => x.remoteItemId)).toEqual([
      'rem_d',
      'rem_e',
    ]);
    // Track D was deleted locally -> NOT proposed as a new pull add! Only Track E is new on remote.
    expect(diff.toPullAdd.map((x) => x.remoteTrackId)).toEqual(['vid_e']);
    // Track B was deleted remotely since last sync -> opt-in pull removal
    expect(diff.toPullRemove.map((x) => x.trackId)).toEqual(['trk_b']);
    expect(diff.conflicts).toHaveLength(2);
  });

  it('detects relative track order differences', () => {
    const tA = makeTrack('trk_a', 'A');
    const tB = makeTrack('trk_b', 'B');
    const diff = computeThreeWayDiff({
      localEntries: [
        { entryId: 'e1', trackId: 'trk_a', track: tA },
        { entryId: 'e2', trackId: 'trk_b', track: tB },
      ],
      remoteItems: [
        {
          remoteItemId: 'r1',
          remoteTrackId: 'vB',
          resolvedTrackId: 'trk_b',
          title: 'B',
          subtitle: 'Artist',
          durationMs: 200_000,
        },
        {
          remoteItemId: 'r2',
          remoteTrackId: 'vA',
          resolvedTrackId: 'trk_a',
          title: 'A',
          subtitle: 'Artist',
          durationMs: 200_000,
        },
      ],
      lastSyncedTrackIds: ['trk_a', 'trk_b'],
    });

    expect(diff.inSyncCount).toBe(2);
    expect(diff.orderDiffers).toBe(true);
  });
});

describe('QuotaLedger', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tracks search and general buckets independently and estimates budget limits', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seiri-quota-'));
    dirs.push(dir);

    const ledger = new QuotaLedger(dir, 100, 10_000);
    ledger.recordSearch(5);
    ledger.recordWrite(50);
    ledger.recordRead(2);

    const status = ledger.getStatus();
    expect(status.searchCallsUsed).toBe(5);
    expect(status.searchCallsRemaining).toBe(95);
    expect(status.generalUnitsUsed).toBe(52);
    expect(status.generalUnitsRemaining).toBe(9_948);

    const okEstimate = ledger.estimate(10, 500);
    expect(okEstimate.canCompleteToday).toBe(true);

    const overEstimate = ledger.estimate(120, 12_000);
    expect(overEstimate.canCompleteToday).toBe(false);
    expect(overEstimate.exceedsSearchBudget).toBe(true);
    expect(overEstimate.exceedsGeneralBudget).toBe(true);
    expect(overEstimate.resumableNote).toContain('checkpoint');
  });
});
