import { describe, expect, it, vi } from 'vitest';
import {
  createSpotify2026CompatFetch,
  normalizeSpotifyPayload,
  rewriteSpotifyRequest,
} from '../lib/spotifyCompatFetch';

describe('rewriteSpotifyRequest', () => {
  it('rewrites POST /v1/users/{id}/playlists to POST /v1/me/playlists', () => {
    const rewritten = rewriteSpotifyRequest(
      'https://api.spotify.com/v1/users/anuj123/playlists',
      {
        method: 'POST',
        body: JSON.stringify({ name: 'Test', public: false }),
      },
    );

    expect(rewritten.url).toBe('https://api.spotify.com/v1/me/playlists');
    expect(rewritten.init.body).toBe(
      JSON.stringify({ name: 'Test', public: false }),
    );
  });

  it('rewrites GET /v1/playlists/{id}/tracks to /items while preserving query params', () => {
    const rewritten = rewriteSpotifyRequest(
      'https://api.spotify.com/v1/playlists/pl123/tracks?limit=50&offset=100&additional_types=episode',
      { method: 'GET' },
    );

    expect(rewritten.url).toBe(
      'https://api.spotify.com/v1/playlists/pl123/items?limit=50&offset=100&additional_types=episode',
    );
    expect(rewritten.fallbackUrl).toContain('/tracks');
  });

  it('rewrites DELETE /v1/playlists/{id}/tracks path and body key tracks -> items', () => {
    const rewritten = rewriteSpotifyRequest(
      'https://api.spotify.com/v1/playlists/pl123/tracks',
      {
        method: 'DELETE',
        body: JSON.stringify({
          tracks: [{ uri: 'spotify:track:abc' }],
          snapshot_id: 'snap-99',
        }),
      },
    );

    expect(rewritten.url).toBe(
      'https://api.spotify.com/v1/playlists/pl123/items',
    );
    expect(JSON.parse(String(rewritten.init.body))).toEqual({
      items: [{ uri: 'spotify:track:abc' }],
      snapshot_id: 'snap-99',
    });
  });

  it('rewrites DELETE /v1/playlists/{id}/followers to /v1/me/library with playlist URI', () => {
    const rewritten = rewriteSpotifyRequest(
      'https://api.spotify.com/v1/playlists/pl456/followers',
      { method: 'DELETE' },
    );

    const parsed = new URL(rewritten.url);
    expect(parsed.pathname).toBe('/v1/me/library');
    expect(parsed.searchParams.get('uris')).toBe('spotify:playlist:pl456');
    expect(rewritten.fallbackUrl).toBe(
      'https://api.spotify.com/v1/playlists/pl456/followers',
    );
  });

  it('clamps GET /v1/search limit to <= 10', () => {
    const rewritten = rewriteSpotifyRequest(
      'https://api.spotify.com/v1/search?q=daft+punk&type=track&limit=25&offset=0',
      { method: 'GET' },
    );
    const parsed = new URL(rewritten.url);
    expect(parsed.searchParams.get('limit')).toBe('10');
    expect(parsed.searchParams.get('q')).toBe('daft punk');
  });

  it('leaves non-Spotify API origins untouched', () => {
    const rewritten = rewriteSpotifyRequest(
      'https://accounts.spotify.com/api/token',
      { method: 'POST' },
    );
    expect(rewritten.url).toBe('https://accounts.spotify.com/api/token');
  });
});

describe('normalizeSpotifyPayload', () => {
  it('aliases 2026 playlist.items to playlist.tracks on /me/playlists pages', () => {
    const payload = {
      items: [
        {
          id: 'pl1',
          type: 'playlist',
          name: 'Focus',
          items: { href: 'https://api.spotify.com/v1/playlists/pl1/items', total: 12 },
        },
      ],
      total: 1,
    };

    const normalized = normalizeSpotifyPayload(payload) as {
      items: Array<{ tracks?: { total: number } }>;
    };
    expect(normalized.items[0].tracks?.total).toBe(12);
  });

  it('aliases 2026 entry.item to entry.track on playlist items pages', () => {
    const payload = {
      items: [
        {
          added_at: '2026-03-01T00:00:00Z',
          is_local: false,
          item: {
            id: 'trk1',
            uri: 'spotify:track:trk1',
            name: 'Veridis Quo',
            type: 'track',
          },
        },
      ],
      total: 1,
    };

    const normalized = normalizeSpotifyPayload(payload) as {
      items: Array<{ track?: { name: string } }>;
    };
    expect(normalized.items[0].track?.name).toBe('Veridis Quo');
  });
});

describe('createSpotify2026CompatFetch', () => {
  it('falls back to legacy URL if 2026 endpoint returns 404', async () => {
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ snapshot_id: 'legacy-snap' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const compatFetch = createSpotify2026CompatFetch(mockFetch);
    const res = await compatFetch(
      'https://api.spotify.com/v1/playlists/pl9/followers',
      { method: 'DELETE' },
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0][0]).toContain('/v1/me/library');
    expect(mockFetch.mock.calls[1][0]).toBe(
      'https://api.spotify.com/v1/playlists/pl9/followers',
    );
    expect(res.status).toBe(200);
  });
});
