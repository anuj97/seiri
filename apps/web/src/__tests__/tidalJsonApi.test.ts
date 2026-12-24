import { describe, expect, it } from 'vitest';
import {
  buildIncludedIndex,
  extractCursorFromNextLink,
  parseTidalIsoDurationMs,
  pickBestIsrcEdition,
  resolvePlaylistFromJsonApi,
  resolveTrackFromJsonApi,
  scoreTidalCandidate,
  type HydratedTidalTrack,
} from '../lib/tidalJsonApi';
import { parseTidalTrackId } from '../lib/tidalConfig';
import type { CanonicalTrack } from '../types/playlist';

const sampleCanonicalTrack: CanonicalTrack = {
  id: 'trk_1',
  title: 'Midnight City',
  artists: ['M83'],
  album: "Hurry Up, We're Dreaming",
  durationMs: 243_960,
  artworkUrl: null,
  explicit: false,
  isrc: 'FR9W11102203',
  releaseDate: '2011-10-18',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

describe('TIDAL config & JSON:API helpers', () => {
  it('parses TIDAL track IDs from URLs and bare numeric strings', () => {
    expect(parseTidalTrackId('123456789')).toBe('123456789');
    expect(parseTidalTrackId('https://listen.tidal.com/track/98765432')).toBe(
      '98765432',
    );
    expect(
      parseTidalTrackId('https://tidal.com/browse/track/55566677?u'),
    ).toBe('55566677');
    expect(
      parseTidalTrackId('https://listen.tidal.com/album/1111/track/22223333'),
    ).toBe('22223333');
    expect(parseTidalTrackId('https://open.spotify.com/track/abc')).toBeNull();
    expect(parseTidalTrackId('not-an-id')).toBeNull();
  });

  it('parses ISO-8601 durations and extracts pagination cursors', () => {
    expect(parseTidalIsoDurationMs('PT4M3S')).toBe(243_000);
    expect(parseTidalIsoDurationMs('PT1H2M5.5S')).toBe(3_725_500);
    expect(parseTidalIsoDurationMs('PT45S')).toBe(45_000);
    expect(parseTidalIsoDurationMs(null)).toBe(0);

    expect(
      extractCursorFromNextLink(
        '/playlists/abc/relationships/items?countryCode=US&page%5Bcursor%5D=nextToken123',
      ),
    ).toBe('nextToken123');
    expect(extractCursorFromNextLink(undefined)).toBeNull();
  });

  it('hydrates playlists and tracks from JSON:API included resources', () => {
    const includedIndex = buildIncludedIndex([
      {
        id: 'art_1',
        type: 'artists',
        attributes: { name: 'M83' },
      },
      {
        id: 'alb_1',
        type: 'albums',
        attributes: {
          title: "Hurry Up, We're Dreaming",
          releaseDate: '2011-10-18',
        },
        relationships: {
          coverArt: { data: [{ id: 'img_1', type: 'artworks' }] },
        },
      },
      {
        id: 'img_1',
        type: 'artworks',
        attributes: {
          mediaType: 'IMAGE',
          files: [
            {
              href: 'https://resources.tidal.com/80x80.jpg',
              meta: { width: 80, height: 80 },
            },
            {
              href: 'https://resources.tidal.com/640x640.jpg',
              meta: { width: 640, height: 640 },
            },
            {
              href: 'https://resources.tidal.com/1280x1280.jpg',
              meta: { width: 1280, height: 1280 },
            },
          ],
        },
      },
    ]);

    const pl = resolvePlaylistFromJsonApi(
      {
        id: 'pl-uuid-1',
        type: 'playlists',
        attributes: {
          name: 'Night Drive',
          description: 'Synth',
          accessType: 'PUBLIC',
          numberOfItems: 12,
          lastModifiedAt: '2026-06-01T00:00:00Z',
        },
        relationships: {
          coverArt: { data: [{ id: 'img_1', type: 'artworks' }] },
        },
      },
      includedIndex,
    );
    expect(pl.coverImageUrl).toBe('https://resources.tidal.com/640x640.jpg');
    expect(pl.externalUrl).toBe('https://listen.tidal.com/playlist/pl-uuid-1');

    const track = resolveTrackFromJsonApi(
      {
        id: '888001',
        type: 'tracks',
        attributes: {
          title: 'Midnight City',
          version: 'Remastered',
          duration: 'PT4M4S',
          explicit: false,
          isrc: 'fr9w11102203',
          popularity: 0.85,
        },
        relationships: {
          artists: { data: [{ id: 'art_1', type: 'artists' }] },
          albums: { data: [{ id: 'alb_1', type: 'albums' }] },
        },
      },
      includedIndex,
      { itemId: 'meta-item-1', addedAt: '2026-06-01T10:00:00Z' },
    );

    expect(track.title).toBe('Midnight City (Remastered)');
    expect(track.artists).toEqual(['M83']);
    expect(track.album).toBe("Hurry Up, We're Dreaming");
    expect(track.artworkUrl).toBe('https://resources.tidal.com/640x640.jpg');
    expect(track.isrc).toBe('FR9W11102203');
    expect(track.durationMs).toBe(244_000);
    expect(track.metaItemId).toBe('meta-item-1');
  });

  it('scores exact ISRC matches at 1.0 and penalizes unwanted remix/karaoke variants', () => {
    const exactCand: HydratedTidalTrack = {
      id: '101',
      title: 'Midnight City',
      artists: ['M83'],
      album: "Hurry Up, We're Dreaming",
      durationMs: 244_000,
      artworkUrl: null,
      explicit: false,
      isrc: 'FR9W11102203',
      releaseDate: '2011-10-18',
      addedAt: '',
      externalUrl: 'https://listen.tidal.com/track/101',
      popularity: 0.9,
    };

    const karaokeCand: HydratedTidalTrack = {
      ...exactCand,
      id: '102',
      title: 'Midnight City (Karaoke Instrumental)',
      isrc: 'XX9999999999',
      durationMs: 200_000,
    };

    const exactScore = scoreTidalCandidate(sampleCanonicalTrack, exactCand);
    expect(exactScore.score).toBe(1);
    expect(exactScore.confidence).toBe('exact');

    const karaokeScore = scoreTidalCandidate(sampleCanonicalTrack, karaokeCand);
    expect(karaokeScore.score).toBeLessThan(0.5);

    // ISRC edition tie-breaker prefers matching explicit flag & higher popularity
    const explicitEdition: HydratedTidalTrack = {
      ...exactCand,
      id: '103',
      explicit: true,
      popularity: 0.95,
    };
    const picked = pickBestIsrcEdition(sampleCanonicalTrack, [
      explicitEdition,
      exactCand,
    ]);
    expect(picked?.id).toBe('101');
  });
});
