import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  CanonicalTrack,
  HydratedTidalTrack,
  PlaylistSummary,
  RemoteSpotifyTrackSnapshot,
  RemoteTidalTrackSnapshot,
  TidalPlaylistSummary,
} from '@seiri/shared';
import { createApiServer } from '../app.ts';
import { LocalLibraryStore } from '../store/localStore.ts';
import { SpotifyAuthManager } from '../spotify/spotifyAuth.ts';
import {
  OfficialSpotifyClient,
  type SpotifyApiGateway,
} from '../spotify/spotifyClient.ts';
import { TidalAuthManager } from '../tidal/tidalAuth.ts';
import {
  OfficialTidalClient,
  type TidalApiGateway,
} from '../tidal/tidalClient.ts';
import {
  parseTidalIsoDurationMs,
  parseTidalTrackId,
  pickBestIsrcEdition,
  scoreTidalCandidate,
} from '../tidal/tidalJsonApi.ts';

const tempDirs: string[] = [];
const openServers: http.Server[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seiri-sp-td-test-'));
  tempDirs.push(dir);
  return dir;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function startServer(server: http.Server): Promise<string> {
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Server failed to bind');
  }
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  while (openServers.length > 0) {
    const s = openServers.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Backend SpotifyAuthManager & OfficialSpotifyClient', () => {
  it('handles OAuth authorize, callback token exchange, auto-refresh, and disconnect', async () => {
    const store = new LocalLibraryStore(makeTempDir());
    let refreshCount = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://accounts.spotify.com/api/token') {
        const params = new URLSearchParams(String(init?.body ?? ''));
        if (params.get('grant_type') === 'authorization_code') {
          expect(init?.headers).toMatchObject({
            Authorization: `Basic ${Buffer.from('sp_cid:sp_secret').toString('base64')}`,
          });
          return jsonResponse({
            access_token: 'sp_access_1',
            refresh_token: 'sp_refresh_1',
            expires_in: 10, // short expiry to trigger refresh
            scope: 'playlist-read-private',
          });
        }
        if (params.get('grant_type') === 'refresh_token') {
          refreshCount += 1;
          expect(params.get('refresh_token')).toBe('sp_refresh_1');
          return jsonResponse({
            access_token: 'sp_access_2',
            refresh_token: 'sp_refresh_2',
            expires_in: 3600,
          });
        }
      }
      if (url === 'https://api.spotify.com/v1/me') {
        return jsonResponse({
          id: 'sp_user_1',
          display_name: 'Anuj',
          email: 'anuj@example.com',
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    };

    const auth = new SpotifyAuthManager(
      {
        clientId: 'sp_cid',
        clientSecret: 'sp_secret',
        redirectUri: 'https://seiristudio.cloud.run/api/spotify/auth/callback',
        webOrigin: 'https://seiristudio.cloud.run',
      },
      store,
      mockFetch,
    );

    expect(auth.getStatus().configured).toBe(true);
    expect(auth.getStatus().connected).toBe(false);

    const { url, state } = auth.getAuthorizeUrl();
    expect(url).toContain('accounts.spotify.com/authorize');
    expect(url).toContain('client_id=sp_cid');

    const status = await auth.handleCallback('auth_code_123', state);
    expect(status.connected).toBe(true);
    expect(status.user?.displayName).toBe('Anuj');

    // Because expires_in was 10s (< 60s safety margin), getValidAccessToken auto-refreshes
    const token = await auth.getValidAccessToken();
    expect(token).toBe('sp_access_2');
    expect(refreshCount).toBe(1);
    expect(store.getSpotifyAuth()?.tokens.refreshToken).toBe('sp_refresh_2');

    // Second call uses cached refreshed token without hitting token endpoint again
    const tokenAgain = await auth.getValidAccessToken();
    expect(tokenAgain).toBe('sp_access_2');
    expect(refreshCount).toBe(1);

    auth.disconnect();
    expect(auth.getStatus().connected).toBe(false);
  });

  it('uses 2026 Spotify endpoints with /tracks fallback, limit=10 search, and 100-item write chunking', async () => {
    const store = new LocalLibraryStore(makeTempDir());
    store.saveSpotifyAuth({
      tokens: {
        accessToken: 'sp_live_token',
        refreshToken: 'sp_r',
        expiresAtMs: Date.now() + 3600_000,
      },
      user: { id: 'owner_1', displayName: 'Owner' },
      updatedAt: new Date().toISOString(),
    });

    const auth = new SpotifyAuthManager(
      {
        clientId: 'sp_cid',
        clientSecret: 'sp_secret',
        redirectUri: 'https://seiristudio.cloud.run/api/spotify/auth/callback',
        webOrigin: 'https://seiristudio.cloud.run',
      },
      store,
    );

    const seenRequests: Array<{ method: string; url: string; body?: unknown }> =
      [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      seenRequests.push({ method, url, body });

      if (url.includes('/me/playlists?')) {
        return jsonResponse({
          items: [
            {
              id: 'pl_1',
              uri: 'spotify:playlist:pl_1',
              name: 'Late Night &amp; Chill',
              description: 'Synth &amp; bass',
              public: true,
              collaborative: false,
              snapshot_id: 'snap_1',
              owner: { id: 'owner_1', display_name: 'Owner' },
              images: [{ url: 'https://img/cover.jpg', width: 300, height: 300 }],
              items: { total: 2 },
            },
          ],
          next: null,
        });
      }
      if (url.includes('/playlists/pl_1?fields=snapshot_id')) {
        return jsonResponse({ snapshot_id: 'snap_2' });
      }
      if (url.includes('/playlists/pl_1/items?')) {
        return jsonResponse({ error: { message: 'Not Found' } }, 404);
      }
      if (url.includes('/playlists/pl_1/tracks?')) {
        return jsonResponse({
          items: [
            {
              added_at: '2026-01-01T00:00:00Z',
              item: {
                id: 'trk_sp_1',
                uri: 'spotify:track:trk_sp_1',
                type: 'track',
                name: 'Midnight City',
                artists: [{ name: 'M83' }],
                album: { name: 'Hurry Up', images: [] },
                duration_ms: 243000,
                external_ids: { isrc: 'FRZ111100123' },
              },
            },
          ],
          next: null,
        });
      }
      if (url.includes('/search?')) {
        expect(url).toContain('limit=10');
        return jsonResponse({
          tracks: {
            items: [
              {
                id: 'trk_sp_2',
                uri: 'spotify:track:trk_sp_2',
                name: 'Nightcall',
                artists: [{ name: 'Kavinsky' }],
                album: { name: 'OutRun', images: [] },
                duration_ms: 258000,
              },
            ],
            total: 1,
            offset: 0,
            next: null,
          },
        });
      }
      if (url.includes('/playlists/pl_1/items') && (method === 'PUT' || method === 'POST')) {
        return jsonResponse({ snapshot_id: `snap_${method}` });
      }
      return jsonResponse({}, 404);
    };

    const client = new OfficialSpotifyClient(auth, mockFetch, [1]);
    const playlists = await client.getAllPlaylists();
    expect(playlists).toHaveLength(1);
    expect(playlists[0].description).toBe('Synth & bass');
    expect(playlists[0].trackCount).toBe(2);

    const tracksRes = await client.getPlaylistTracks('pl_1');
    expect(tracksRes.snapshotId).toBe('snap_2');
    expect(tracksRes.tracks).toHaveLength(1);
    expect(tracksRes.tracks[0].isrc).toBe('FRZ111100123');

    const search = await client.searchTracks('Kavinsky Nightcall');
    expect(search.items[0].name).toBe('Nightcall');

    const uris = Array.from({ length: 120 }, (_, i) => `spotify:track:t${i}`);
    const snap = await client.replacePlaylistOrder('pl_1', uris);
    expect(snap).toBe('snap_POST');
    const writeCalls = seenRequests.filter(
      (r) => r.method === 'PUT' || r.method === 'POST',
    );
    expect(writeCalls).toHaveLength(2);
    expect((writeCalls[0].body as { uris: string[] }).uris).toHaveLength(100);
    expect((writeCalls[1].body as { uris: string[] }).uris).toHaveLength(20);
  });
});

describe('Backend TidalAuthManager, OfficialTidalClient & tidalJsonApi', () => {
  it('generates PKCE S256 authorize URL, exchanges code with client_secret + code_verifier, and refreshes', async () => {
    const store = new LocalLibraryStore(makeTempDir());
    let seenCodeVerifier = '';

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://auth.tidal.com/v1/oauth2/token') {
        const params = new URLSearchParams(String(init?.body ?? ''));
        expect(params.get('client_id')).toBe('td_cid');
        expect(params.get('client_secret')).toBe('td_secret');
        if (params.get('grant_type') === 'authorization_code') {
          seenCodeVerifier = params.get('code_verifier') ?? '';
          return jsonResponse({
            access_token: 'td_access_1',
            refresh_token: 'td_refresh_1',
            expires_in: 10,
          });
        }
        if (params.get('grant_type') === 'refresh_token') {
          return jsonResponse({
            access_token: 'td_access_2',
            refresh_token: 'td_refresh_2',
            expires_in: 86400,
          });
        }
      }
      if (url === 'https://openapi.tidal.com/v2/users/me') {
        return jsonResponse({
          data: {
            id: 'td_u1',
            attributes: { username: 'anuj_tidal', country: 'in' },
          },
        });
      }
      return jsonResponse({}, 404);
    };

    const auth = new TidalAuthManager(
      {
        clientId: 'td_cid',
        clientSecret: 'td_secret',
        redirectUri: 'https://seiristudio.cloud.run/api/tidal/auth/callback',
        webOrigin: 'https://seiristudio.cloud.run',
      },
      store,
      mockFetch,
    );

    const { url, state, codeVerifier } = auth.getAuthorizeUrl();
    expect(url).toContain('login.tidal.com/authorize');
    expect(url).toContain('code_challenge_method=S256');
    expect(codeVerifier.length).toBeGreaterThan(20);

    const status = await auth.handleCallback('td_code', state);
    expect(seenCodeVerifier).toBe(codeVerifier);
    expect(status.connected).toBe(true);
    expect(status.user).toEqual({
      id: 'td_u1',
      username: 'anuj_tidal',
      countryCode: 'IN',
    });

    const refreshed = await auth.getValidAccessToken();
    expect(refreshed).toBe('td_access_2');

    auth.disconnect();
    expect(auth.getStatus().connected).toBe(false);
  });

  it('parses TIDAL URLs/durations and scores ISRC + metadata candidates accurately', () => {
    expect(parseTidalTrackId('https://listen.tidal.com/track/123456789')).toBe(
      '123456789',
    );
    expect(parseTidalTrackId('987654321')).toBe('987654321');
    expect(parseTidalTrackId('not-a-tidal-id')).toBeNull();
    expect(parseTidalIsoDurationMs('PT4M3.5S')).toBe(243_500);

    const now = new Date().toISOString();
    const localTrack: CanonicalTrack = {
      id: 'trk_1',
      title: 'Midnight City',
      artists: ['M83'],
      album: 'Hurry Up',
      durationMs: 244_000,
      artworkUrl: null,
      explicit: false,
      isrc: 'FRZ111100123',
      releaseDate: null,
      createdAt: now,
      updatedAt: now,
    };

    const exactCand: HydratedTidalTrack = {
      id: '555',
      title: 'Midnight City',
      version: null,
      artists: ['M83'],
      album: 'Hurry Up',
      durationMs: 244_000,
      artworkUrl: null,
      explicit: false,
      isrc: 'FRZ111100123',
      releaseDate: null,
      addedAt: '',
      externalUrl: 'https://listen.tidal.com/track/555',
      popularity: 0.9,
    };

    const remixCand: HydratedTidalTrack = {
      ...exactCand,
      id: '556',
      title: 'Midnight City (Karaoke Remix)',
      album: 'Karaoke Hits Vol. 1',
      popularity: 0.2,
      isrc: null,
      durationMs: 310_000,
    };

    expect(scoreTidalCandidate(localTrack, exactCand).score).toBe(1);
    expect(scoreTidalCandidate(localTrack, remixCand).score).toBeLessThan(0.5);
    expect(pickBestIsrcEdition(localTrack, [remixCand, exactCand])?.id).toBe(
      '555',
    );
  });

  it('batches 20-ISRC lookups and handles albums.coverArt 400 fallback in OfficialTidalClient', async () => {
    const store = new LocalLibraryStore(makeTempDir());
    store.saveTidalAuth({
      tokens: {
        accessToken: 'td_tok',
        refreshToken: 'td_ref',
        expiresAtMs: Date.now() + 3600_000,
      },
      user: { id: 'u1', username: 'u1', countryCode: 'US' },
      updatedAt: new Date().toISOString(),
    });
    const auth = new TidalAuthManager(
      {
        clientId: 'td_cid',
        clientSecret: 'td_secret',
        redirectUri: 'https://seiristudio.cloud.run/api/tidal/auth/callback',
        webOrigin: 'https://seiristudio.cloud.run',
      },
      store,
    );

    let batchCalls = 0;
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('albums.coverArt')) {
        return jsonResponse({ errors: [{ detail: 'Invalid include' }] }, 400);
      }
      if (url.includes('/tracks?') && url.includes('filter%5Bisrc%5D')) {
        batchCalls += 1;
        const parsed = new URL(url);
        const isrcs = parsed.searchParams.getAll('filter[isrc]');
        return jsonResponse({
          data: isrcs.map((code, idx) => ({
            id: `${batchCalls}_${idx}`,
            type: 'tracks',
            attributes: {
              title: `Song ${code}`,
              duration: 'PT3M0S',
              isrc: code,
            },
          })),
        });
      }
      return jsonResponse({}, 404);
    };

    const client = new OfficialTidalClient(auth, mockFetch, [1]);
    const isrcs = Array.from(
      { length: 25 },
      (_, i) => `USRC1760${String(i).padStart(4, '0')}`,
    );
    const map = await client.lookupTracksByIsrc(isrcs);
    expect(batchCalls).toBe(2);
    expect(map.size).toBe(25);
  });
});

describe('HTTP API Server Spotify & TIDAL Backend Proxy Routes', () => {
  it('supports server-side Spotify & TIDAL import, pin-tidal by URL, resolve-unmapped, plan, push, and pull', async () => {
    const dataDir = makeTempDir();
    const store = new LocalLibraryStore(dataDir);
    store.saveSpotifyAuth({
      tokens: {
        accessToken: 'sp_tok',
        refreshToken: 'sp_ref',
        expiresAtMs: Date.now() + 3600_000,
      },
      user: { id: 'sp_u1', displayName: 'Spotify Curator' },
      updatedAt: new Date().toISOString(),
    });
    store.saveTidalAuth({
      tokens: {
        accessToken: 'td_tok',
        refreshToken: 'td_ref',
        expiresAtMs: Date.now() + 3600_000,
      },
      user: { id: 'td_u1', username: 'TidalCurator', countryCode: 'US' },
      updatedAt: new Date().toISOString(),
    });

    const spotifyAuth = new SpotifyAuthManager(
      {
        clientId: 'sp_cid',
        clientSecret: 'sp_sec',
        redirectUri: 'http://127.0.0.1/api/spotify/auth/callback',
        webOrigin: 'http://127.0.0.1',
      },
      store,
    );
    const tidalAuth = new TidalAuthManager(
      {
        clientId: 'td_cid',
        clientSecret: 'td_sec',
        redirectUri: 'http://127.0.0.1/api/tidal/auth/callback',
        webOrigin: 'http://127.0.0.1',
      },
      store,
    );

    const spTrack: RemoteSpotifyTrackSnapshot = {
      uri: 'spotify:track:sp1',
      id: 'sp1',
      title: 'Midnight City',
      artists: ['M83'],
      album: 'Hurry Up',
      durationMs: 244_000,
      artworkUrl: null,
      explicit: false,
      isrc: 'FRZ111100123',
      releaseDate: '2011-10-18',
      addedAt: '2026-01-01T00:00:00Z',
      externalUrl: 'https://open.spotify.com/track/sp1',
    };

    const spPlaylist: PlaylistSummary = {
      id: 'sp_pl_1',
      uri: 'spotify:playlist:sp_pl_1',
      name: 'Synthwave',
      description: 'Night drives',
      public: false,
      collaborative: false,
      snapshotId: 'snap_1',
      trackCount: 1,
      ownerId: 'sp_u1',
      ownerName: 'Spotify Curator',
      images: [],
      externalUrl: 'https://open.spotify.com/playlist/sp_pl_1',
      role: 'owned',
      canEdit: true,
      canEditDetails: true,
    };

    const tdTrack: HydratedTidalTrack = {
      id: '777777',
      title: 'Midnight City',
      version: null,
      artists: ['M83'],
      album: 'Hurry Up',
      durationMs: 244_000,
      artworkUrl: null,
      explicit: false,
      isrc: 'FRZ111100123',
      releaseDate: '2011-10-18',
      addedAt: '',
      externalUrl: 'https://listen.tidal.com/track/777777',
      popularity: 0.9,
    };

    const tdPlaylist: TidalPlaylistSummary = {
      id: 'td_pl_1',
      name: 'Synthwave',
      description: 'Night drives',
      accessType: 'UNLISTED',
      itemCount: 0,
      coverImageUrl: null,
      lastModifiedAt: '2026-01-01T00:00:00Z',
      externalUrl: 'https://listen.tidal.com/playlist/td_pl_1',
    };

    const pushedSpotifyUris: string[] = [];
    const addedTidalIds: string[] = [];

    const mockSpotifyClient: SpotifyApiGateway = {
      async getCurrentUser() {
        return { id: 'sp_u1', displayName: 'Spotify Curator' };
      },
      async getAllPlaylists() {
        return [spPlaylist];
      },
      async getPlaylistTracks() {
        return { snapshotId: 'snap_1', tracks: [spTrack] };
      },
      async searchTracks() {
        return {
          items: [
            {
              id: 'sp1',
              uri: 'spotify:track:sp1',
              name: 'Midnight City',
              artists: ['M83'],
              albumName: 'Hurry Up',
              albumImage: null,
              durationMs: 244_000,
              explicit: false,
              externalUrl: 'https://open.spotify.com/track/sp1',
              releaseDate: '2011-10-18',
            },
          ],
          total: 1,
          limit: 10,
          offset: 0,
          hasMore: false,
        };
      },
      async createPlaylist() {
        return spPlaylist;
      },
      async updatePlaylistDetails() {},
      async replacePlaylistOrder(_id, uris) {
        pushedSpotifyUris.push(...uris);
        return 'snap_2';
      },
    };

    const mockTidalClient: TidalApiGateway = {
      async getCurrentUser() {
        return { id: 'td_u1', username: 'TidalCurator', countryCode: 'US' };
      },
      getCountryCode() {
        return 'US';
      },
      async getAllPlaylists() {
        return [tdPlaylist];
      },
      async getPlaylist() {
        return tdPlaylist;
      },
      async getPlaylistTracks(): Promise<RemoteTidalTrackSnapshot[]> {
        return [];
      },
      async getTracksByIds(ids) {
        const m = new Map<string, HydratedTidalTrack>();
        if (ids.includes('777777')) m.set('777777', tdTrack);
        return m;
      },
      async lookupTracksByIsrc(isrcs) {
        const m = new Map<string, HydratedTidalTrack[]>();
        if (isrcs.includes('FRZ111100123')) m.set('FRZ111100123', [tdTrack]);
        return m;
      },
      async searchTracks() {
        return [tdTrack];
      },
      async createPlaylist() {
        return tdPlaylist;
      },
      async updatePlaylistDetails() {},
      async addTracks(_id, ids) {
        addedTidalIds.push(...ids);
      },
      async removeTracks() {},
    };

    const server = createApiServer({
      dataDir,
      staticDir: null,
      persistence: null,
      spotifyAuth,
      spotifyClient: mockSpotifyClient,
      tidalAuth,
      tidalClient: mockTidalClient,
    });
    const baseUrl = await startServer(server);

    // 1. Auth status routes
    const spStatus = (await (
      await fetch(`${baseUrl}/api/spotify/auth/status`)
    ).json()) as {
      connected: boolean;
      user: { displayName: string } | null;
    };
    expect(spStatus.connected).toBe(true);
    expect(spStatus.user?.displayName).toBe('Spotify Curator');

    const tdStatus = (await (
      await fetch(`${baseUrl}/api/tidal/auth/status`)
    ).json()) as {
      connected: boolean;
      user: { username: string } | null;
    };
    expect(tdStatus.connected).toBe(true);
    expect(tdStatus.user?.username).toBe('TidalCurator');

    // 2. Server-side Spotify import (no tracks passed from client!)
    const importRes = await fetch(`${baseUrl}/api/library/import/spotify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spotifyPlaylistId: 'sp_pl_1' }),
    });
    expect(importRes.status).toBe(201);
    const imported = (await importRes.json()) as {
      playlist: { id: string; hydratedItems: Array<{ trackId: string }> };
    };
    expect(imported.playlist.hydratedItems).toHaveLength(1);
    const localPlaylistId = imported.playlist.id;

    // 3. Server-side TIDAL resolve-unmapped via ISRC -> matches Midnight City
    const resolveTd = (await (
      await fetch(`${baseUrl}/api/sync/tidal/resolve-unmapped`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ localPlaylistId }),
      })
    ).json()) as {
      isrcMatchedCount: number;
      reviewItems: unknown[];
    };
    expect(resolveTd.isrcMatchedCount).toBe(1);
    expect(resolveTd.reviewItems).toHaveLength(0);

    // 4. Server-side TIDAL push creates/pushes track 777777
    const pushTd = await fetch(`${baseUrl}/api/sync/tidal/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ localPlaylistId }),
    });
    expect(pushTd.status).toBe(200);
    expect(addedTidalIds).toEqual(['777777']);

    // 5. Server-side Spotify push replaces track order
    const pushSp = await fetch(`${baseUrl}/api/sync/spotify/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        localPlaylistId,
        targetSpotifyPlaylistId: 'sp_pl_1',
      }),
    });
    expect(pushSp.status).toBe(200);
    expect(pushedSpotifyUris).toEqual(['spotify:track:sp1']);

    // 6. pin-tidal accepts a raw TIDAL URL and enriches metadata via backend client
    const trackId = imported.playlist.hydratedItems[0].trackId;
    const pinRes = await fetch(`${baseUrl}/api/library/tracks/pin-tidal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackId,
        urlOrId: 'https://listen.tidal.com/track/777777',
      }),
    });
    expect(pinRes.status).toBe(200);
    const pinned = (await pinRes.json()) as {
      track: { tidal?: { id: string; title: string } };
    };
    expect(pinned.track.tidal?.id).toBe('777777');
    expect(pinned.track.tidal?.title).toBe('Midnight City');
  });
});
