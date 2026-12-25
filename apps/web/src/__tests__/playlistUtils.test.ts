import { describe, expect, it } from 'vitest';
import {
  buildExportCsv,
  computeSpotifyInsertBefore,
  findDuplicateGroups,
  formatDuration,
  formatTotalRuntime,
  parseSpotifyTrackUris,
  reorderArray,
  sortTracks,
} from '../lib/playlistUtils';
import type { ManagedTrackItem } from '../types/playlist';

function makeTrack(
  overrides: Partial<ManagedTrackItem> & { position: number; uri: string; name: string },
): ManagedTrackItem {
  return {
    rowKey: `row-${overrides.position}-${overrides.uri}`,
    id: overrides.uri.split(':')[2] ?? null,
    artists: ['Artist A'],
    albumName: 'Album A',
    albumImage: null,
    durationMs: 180_000,
    addedAt: '2026-01-10T00:00:00Z',
    addedById: 'u1',
    explicit: false,
    isLocal: false,
    isEpisode: false,
    externalUrl: null,
    popularity: 50,
    releaseDate: '2020-01-01',
    ...overrides,
  };
}

describe('playlistUtils', () => {
  it('formats track durations and total runtimes', () => {
    expect(formatDuration(243_960)).toBe('4:03');
    expect(formatDuration(3_723_000)).toBe('1:02:03');
    expect(formatTotalRuntime(5_040_000)).toBe('1 hr 24 min');
    expect(formatTotalRuntime(125_000)).toBe('2 min 5 sec');
  });

  it('extracts deduplicated Spotify URIs from mixed URLs and URIs', () => {
    const raw = `
      https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8?si=abc123
      https://open.spotify.com/intl-en/track/2Fxmhks0bxGSBdJ92vM42m
      spotify:track:4PTG3Z6ehGkBFwjybzWkR8
      spotify:episode:512ojhOuo1ktJprKbVcKyQ
      not-a-valid-link
    `;

    expect(parseSpotifyTrackUris(raw)).toEqual([
      'spotify:track:4PTG3Z6ehGkBFwjybzWkR8',
      'spotify:episode:512ojhOuo1ktJprKbVcKyQ',
      'spotify:track:2Fxmhks0bxGSBdJ92vM42m',
    ]);
  });

  it('computes Spotify insert_before accurately for moving up and moving down', () => {
    // Moving item 0 to final index 2 in [A, B, C, D] -> insert_before 3
    expect(computeSpotifyInsertBefore(0, 2)).toBe(3);
    // Moving item 3 to final index 1 in [A, B, C, D] -> insert_before 1
    expect(computeSpotifyInsertBefore(3, 1)).toBe(1);
    expect(reorderArray(['A', 'B', 'C', 'D'], 0, 2)).toEqual(['B', 'C', 'A', 'D']);
    expect(reorderArray(['A', 'B', 'C', 'D'], 3, 1)).toEqual(['A', 'D', 'B', 'C']);
  });

  it('detects exact URI duplicates and normalized Title+Artist duplicates', () => {
    const items: ManagedTrackItem[] = [
      makeTrack({
        position: 0,
        uri: 'spotify:track:1111111111111111111111',
        name: 'Teardrop',
        artists: ['Massive Attack'],
      }),
      makeTrack({
        position: 1,
        uri: 'spotify:track:2222222222222222222222',
        name: 'Teardrop (Remastered 2019)',
        artists: ['Massive Attack'],
      }),
      makeTrack({
        position: 2,
        uri: 'spotify:track:1111111111111111111111',
        name: 'Teardrop',
        artists: ['Massive Attack'],
      }),
    ];

    const exact = findDuplicateGroups(items, 'exact-uri');
    expect(exact).toHaveLength(1);
    expect(exact[0].kept.position).toBe(0);
    expect(exact[0].duplicates.map((d) => d.position)).toEqual([2]);

    const fuzzy = findDuplicateGroups(items, 'title-artist');
    expect(fuzzy).toHaveLength(1);
    expect(fuzzy[0].duplicates.map((d) => d.position)).toEqual([1, 2]);
  });

  it('sorts tracks deterministically and exports RFC-4180 CSV', () => {
    const items = [
      makeTrack({
        position: 0,
        uri: 'spotify:track:aaaaaaaaaaaaaaaaaaaaaa',
        name: 'Zebra, "Live"',
        durationMs: 300_000,
      }),
      makeTrack({
        position: 1,
        uri: 'spotify:track:bbbbbbbbbbbbbbbbbbbbbb',
        name: 'Alpha',
        durationMs: 120_000,
      }),
    ];

    const byName = sortTracks(items, 'name', 'asc');
    expect(byName.map((t) => t.name)).toEqual(['Alpha', 'Zebra, "Live"']);

    const csv = buildExportCsv(items);
    expect(csv).toContain('"Zebra, ""Live"""');
    expect(csv.split('\r\n')).toHaveLength(3);
  });
});
