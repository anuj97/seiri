import { describe, expect, it, vi } from 'vitest';
import { SpotifyApi } from '@spotify/web-api-ts-sdk';
import { createSpotify2026CompatFetch } from '../lib/spotifyCompatFetch';
import { SpotifyPlaylistService } from '../lib/playlistService';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('SpotifyPlaylistService with official @spotify/web-api-ts-sdk', () => {
  it('routes official SDK playlist calls through 2026 endpoints and normalizes 2026 payloads', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body });

      if (url.endsWith('/v1/me') && method === 'GET') {
        return jsonResponse({
          id: 'user-1',
          display_name: 'Anuj',
          email: 'anuj@example.com',
          country: 'US',
          product: 'premium',
          images: [],
          external_urls: { spotify: 'https://open.spotify.com/user/user-1' },
          followers: { href: null, total: 5 },
          href: 'https://api.spotify.com/v1/users/user-1',
          type: 'user',
          uri: 'spotify:user:user-1',
          explicit_content: { filter_enabled: false, filter_locked: false },
        });
      }

      if (url.includes('/v1/me/playlists') && method === 'POST') {
        return jsonResponse(
          {
            id: 'pl-new',
            uri: 'spotify:playlist:pl-new',
            type: 'playlist',
            name: 'Synth Night',
            description: 'Curated locally',
            public: false,
            collaborative: false,
            snapshot_id: 'snap-1',
            owner: { id: 'user-1', display_name: 'Anuj' },
            images: [],
            external_urls: { spotify: 'https://open.spotify.com/playlist/pl-new' },
            items: { href: 'https://api.spotify.com/v1/playlists/pl-new/items', total: 0, items: [] },
          },
          201,
        );
      }

      if (url.includes('/v1/playlists/pl-new/items') && method === 'GET') {
        return jsonResponse({
          href: url,
          limit: 50,
          offset: 0,
          next: null,
          previous: null,
          total: 1,
          items: [
            {
              added_at: '2026-04-01T12:00:00Z',
              added_by: { id: 'user-1' },
              is_local: false,
              item: {
                id: '4PTG3Z6ehGkBFwjybzWkR8',
                uri: 'spotify:track:4PTG3Z6ehGkBFwjybzWkR8',
                type: 'track',
                name: 'Midnight City',
                artists: [{ name: 'M83' }],
                album: { name: "Hurry Up, We're Dreaming", images: [], release_date: '2011-10-18' },
                duration_ms: 243960,
                explicit: false,
                is_local: false,
                external_urls: { spotify: 'https://open.spotify.com/track/4PTG3Z6ehGkBFwjybzWkR8' },
                popularity: 82,
              },
            },
          ],
        });
      }

      if (url.includes('/v1/playlists/pl-new') && method === 'GET') {
        return jsonResponse({
          id: 'pl-new',
          type: 'playlist',
          snapshot_id: 'snap-2',
        });
      }

      if (url.includes('/v1/playlists/pl-new/items') && method === 'DELETE') {
        return jsonResponse({ snapshot_id: 'snap-3' });
      }

      return jsonResponse({});
    });

    const sdk = SpotifyApi.withAccessToken(
      '0123456789abcdef0123456789abcdef',
      {
        access_token: 'test-token',
        token_type: 'Bearer',
        expires_in: 3600,
        refresh_token: 'test-refresh',
      },
      {
        fetch: createSpotify2026CompatFetch(mockFetch),
      },
    );

    const service = new SpotifyPlaylistService(sdk);
    const profile = await service.getCurrentUser();
    expect(profile.id).toBe('user-1');

    const created = await service.createPlaylist('user-1', {
      name: 'Synth Night',
      description: 'Curated locally',
      isPublic: false,
      collaborative: false,
    });
    expect(created.id).toBe('pl-new');
    expect(created.canEdit).toBe(true);

    const fetched = await service.getPlaylistTracks('pl-new');
    expect(fetched.items).toHaveLength(1);
    expect(fetched.items[0].name).toBe('Midnight City');
    expect(fetched.snapshotId).toBe('snap-2');

    await service.removeTracksByPosition(
      'pl-new',
      fetched.items,
      new Set([fetched.items[0].rowKey]),
      fetched.snapshotId,
    );

    const createCall = calls.find((c) => c.method === 'POST');
    expect(createCall?.url).toBe('https://api.spotify.com/v1/me/playlists');

    const deleteCall = calls.find((c) => c.method === 'DELETE');
    expect(deleteCall?.url).toBe(
      'https://api.spotify.com/v1/playlists/pl-new/items',
    );
    expect(JSON.parse(deleteCall?.body ?? '{}')).toEqual({
      items: [{ uri: 'spotify:track:4PTG3Z6ehGkBFwjybzWkR8' }],
      snapshot_id: 'snap-2',
    });
  });
});
