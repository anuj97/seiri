import { describe, expect, it, vi } from 'vitest';
import type { CanonicalTrack } from '../types/playlist';
import {
  formatAppleMusicArtworkUrl,
  parseAppleMusicTrackId,
} from '../lib/appleMusicConfig';
import {
  AppleMusicPlaylistService,
  scoreAppleMusicCandidate,
} from '../lib/appleMusicService';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('appleMusicConfig helpers', () => {
  it('parses bare catalog IDs, /song URLs, and /album?i= URLs', () => {
    expect(parseAppleMusicTrackId('1440857781')).toBe('1440857781');
    expect(
      parseAppleMusicTrackId(
        'https://music.apple.com/us/song/midnight-city/1440857781',
      ),
    ).toBe('1440857781');
    expect(
      parseAppleMusicTrackId(
        'https://music.apple.com/jp/album/hurry-up-were-dreaming/1440857700?i=1440857781',
      ),
    ).toBe('1440857781');
    expect(parseAppleMusicTrackId('https://open.spotify.com/track/abc')).toBeNull();
    expect(parseAppleMusicTrackId('not-a-valid-id')).toBeNull();
  });

  it('replaces {w} and {h} artwork template placeholders', () => {
    expect(
      formatAppleMusicArtworkUrl(
        'https://is1-ssl.mzstatic.com/image/thumb/Music/{w}x{h}bb.jpg',
        300,
      ),
    ).toBe('https://is1-ssl.mzstatic.com/image/thumb/Music/300x300bb.jpg');
    expect(formatAppleMusicArtworkUrl(null)).toBeNull();
  });
});

describe('scoreAppleMusicCandidate', () => {
  const localTrack: CanonicalTrack = {
    id: 'trk_1',
    title: 'Midnight City',
    artists: ['M83'],
    album: "Hurry Up, We're Dreaming",
    durationMs: 243_000,
    artworkUrl: null,
    explicit: false,
    isrc: 'USM831100001',
    releaseDate: '2011-10-18',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  it('ranks an exact ISRC studio match above a live version', () => {
    const studio = scoreAppleMusicCandidate(localTrack, {
      catalogId: '101',
      title: 'Midnight City',
      artists: ['M83'],
      album: "Hurry Up, We're Dreaming",
      durationMs: 243_500,
      isrc: 'USM831100001',
      artworkUrl: null,
      explicit: false,
      releaseDate: '2011-10-18',
      externalUrl: 'https://music.apple.com/us/song/101',
    });

    const live = scoreAppleMusicCandidate(localTrack, {
      catalogId: '102',
      title: 'Midnight City (Live)',
      artists: ['M83'],
      album: 'Live in Paris',
      durationMs: 280_000,
      isrc: 'USM831299999',
      artworkUrl: null,
      explicit: false,
      releaseDate: '2012-05-01',
      externalUrl: 'https://music.apple.com/us/song/102',
    });

    expect(studio.confidence).toBe('exact');
    expect(studio.score).toBe(100);
    expect(studio.reasons).toContain('Exact ISRC');
    expect(live.score).toBeLessThan(studio.score);
    expect(live.reasons.some((r) => r.includes('live'))).toBe(true);
  });
});

describe('AppleMusicPlaylistService', () => {
  it('batches ISRC lookups in chunks of 25', async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      return jsonRes({
        data: [
          {
            id: '555',
            type: 'songs',
            attributes: {
              name: 'Song A',
              artistName: 'Artist A',
              albumName: 'Album A',
              durationInMillis: 200_000,
              isrc: 'USABC0000001',
              url: 'https://music.apple.com/us/song/555',
            },
          },
        ],
      });
    });

    const service = new AppleMusicPlaylistService({
      developerToken: 'dev-jwt',
      musicUserToken: 'user-tok',
      storefront: 'us',
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryDelaysMs: [1],
    });

    const isrcs = Array.from({ length: 27 }, (_, i) =>
      `USABC${String(i + 1).padStart(7, '0')}`,
    );
    const map = await service.getSongsByIsrc(isrcs);

    expect(requestedUrls).toHaveLength(2);
    expect(requestedUrls[0]).toContain('/v1/catalog/us/songs?filter[isrc]=');
    expect(map.get('USABC0000001')?.[0]?.catalogId).toBe('555');
  });

  it('returns an empty list cleanly when Apple Music returns 404 on an empty library playlist', async () => {
    const fetchMock = vi.fn(async () =>
      jsonRes({ errors: [{ title: 'Resource Not Found' }] }, 404),
    );
    const service = new AppleMusicPlaylistService({
      developerToken: 'dev-jwt',
      musicUserToken: 'user-tok',
      storefront: 'us',
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryDelaysMs: [1],
    });

    const tracks = await service.getPlaylistTracks('p.empty123');
    expect(tracks).toEqual([]);
  });

  it('hydrates catalog ISRC and artwork from relationships.catalog when fetching playlist tracks', async () => {
    const fetchMock = vi.fn(async () =>
      jsonRes({
        data: [
          {
            id: 'i.libSong1',
            type: 'library-songs',
            attributes: {
              name: 'Plastic Love',
              artistName: 'Mariya Takeuchi',
              albumName: 'Variety',
              durationInMillis: 293_000,
              dateAdded: '2026-12-25T00:00:00Z',
            },
            relationships: {
              catalog: {
                data: [
                  {
                    id: '1440857781',
                    type: 'songs',
                    attributes: {
                      name: 'Plastic Love',
                      artistName: 'Mariya Takeuchi',
                      albumName: 'Variety',
                      durationInMillis: 293_000,
                      isrc: 'JPWP08400001',
                      artwork: {
                        url: 'https://example.com/{w}x{h}bb.jpg',
                      },
                      url: 'https://music.apple.com/us/song/1440857781',
                    },
                  },
                ],
              },
            },
          },
        ],
      }),
    );

    const service = new AppleMusicPlaylistService({
      developerToken: 'dev-jwt',
      musicUserToken: 'user-tok',
      storefront: 'us',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const tracks = await service.getPlaylistTracks('p.abc');
    expect(tracks).toHaveLength(1);
    expect(tracks[0].catalogId).toBe('1440857781');
    expect(tracks[0].libraryId).toBe('i.libSong1');
    expect(tracks[0].isrc).toBe('JPWP08400001');
    expect(tracks[0].artworkUrl).toBe('https://example.com/300x300bb.jpg');
  });

  it('chunks createPlaylist + addTracksToPlaylist at 100 tracks per POST', async () => {
    const calls: Array<{ url: string; count: number }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const parsed = JSON.parse(String(init?.body ?? '{}')) as {
        relationships?: { tracks?: { data?: unknown[] } };
        data?: unknown[];
      };
      const count =
        parsed.relationships?.tracks?.data?.length ?? parsed.data?.length ?? 0;
      calls.push({ url, count });
      if (url.endsWith('/v1/me/library/playlists')) {
        return jsonRes({
          data: [
            {
              id: 'p.created1',
              type: 'library-playlists',
              attributes: { name: 'Big Mix', canEdit: true },
            },
          ],
        });
      }
      return new Response(null, { status: 204 });
    });

    const service = new AppleMusicPlaylistService({
      developerToken: 'dev-jwt',
      musicUserToken: 'user-tok',
      storefront: 'us',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const songIds = Array.from({ length: 125 }, (_, i) => String(10_000 + i));
    const created = await service.createPlaylist({
      name: 'Big Mix',
      catalogSongIds: songIds,
    });

    expect(created.id).toBe('p.created1');
    expect(calls).toEqual([
      { url: 'https://api.music.apple.com/v1/me/library/playlists', count: 100 },
      {
        url: 'https://api.music.apple.com/v1/me/library/playlists/p.created1/tracks',
        count: 25,
      },
    ]);
  });
});
