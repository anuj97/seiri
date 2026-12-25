import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AppleMusicSyncPlan,
  CanonicalTrack,
  HydratedLocalPlaylist,
  LocalPlaylistSummary,
  PublicPlaylistView,
} from '@seiri/shared';
import { createApiServer } from '../app.ts';
import {
  AppleMusicTokenManager,
  signAppleMusicDeveloperToken,
} from '../appleMusic/developerToken.ts';

async function startTestServer(options?: {
  appleMusicTokens?: AppleMusicTokenManager;
}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seiri-am-test-'));
  const server = createApiServer({
    dataDir,
    appleMusicTokens: options?.appleMusicTokens ?? new AppleMusicTokenManager(null),
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    dataDir,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

async function reqJson<T>(
  baseUrl: string,
  route: string,
  init: RequestInit = {},
): Promise<{ status: number; body: T }> {
  const res = await fetch(`${baseUrl}${route}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
  const body = (await res.json()) as T;
  return { status: res.status, body };
}

describe('Apple Music Developer Token (ES256)', () => {
  it('signs a valid RFC 7515 ES256 JWT verifiable with the EC P-256 public key', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const nowSec = 1_766_640_000;
    const signed = signAppleMusicDeveloperToken(
      {
        teamId: 'TEAM123456',
        keyId: 'KEY9876543',
        privateKeyPem: privatePem,
        origin: 'https://seiristudio.cloud.run',
      },
      nowSec,
      3600,
    );

    const parts = signed.developerToken.split('.');
    expect(parts).toHaveLength(3);

    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    expect(header).toEqual({ alg: 'ES256', kid: 'KEY9876543' });
    expect(payload).toEqual({
      iss: 'TEAM123456',
      iat: nowSec,
      exp: nowSec + 3600,
      origin: ['https://seiristudio.cloud.run'],
    });

    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = Buffer.from(parts[2], 'base64url');
    const verified = crypto.verify(
      'sha256',
      signingInput,
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      signature,
    );
    expect(verified).toBe(true);
  });
});

describe('Apple Music API routes & sync coordinator', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const close = closers.pop();
      if (close) await close();
    }
  });

  it('returns configured: false when Apple Music credentials are absent and signs a token when configured', async () => {
    const unconfigured = await startTestServer();
    closers.push(unconfigured.close);

    const resUnconf = await reqJson<{
      configured: boolean;
      developerToken: string | null;
      expiresAt: string | null;
    }>(unconfigured.baseUrl, '/api/apple-music/developer-token');
    expect(resUnconf.status).toBe(200);
    expect(resUnconf.body).toEqual({
      configured: false,
      developerToken: null,
      expiresAt: null,
    });

    const { privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    const manager = new AppleMusicTokenManager({
      teamId: 'TEAMABC123',
      keyId: 'KEYXYZ7890',
      privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    });
    const configured = await startTestServer({ appleMusicTokens: manager });
    closers.push(configured.close);

    const resConf = await reqJson<{
      configured: boolean;
      developerToken: string | null;
      expiresAt: string | null;
    }>(configured.baseUrl, '/api/apple-music/developer-token');
    expect(resConf.status).toBe(200);
    expect(resConf.body.configured).toBe(true);
    expect(resConf.body.developerToken?.split('.')).toHaveLength(3);
    expect(resConf.body.expiresAt).toBeTruthy();
  });

  it('imports, cross-links via ISRC, detects append-only vs fresh-copy cases, commits push/pull, pins tracks, and exposes appleMusicUrl on public views', async () => {
    const srv = await startTestServer();
    closers.push(srv.close);

    // 1. Import an Apple Music playlist
    const imported = await reqJson<{
      playlist: HydratedLocalPlaylist;
      summary: LocalPlaylistSummary;
      crossLinkedCount: number;
    }>(srv.baseUrl, '/api/library/import/apple-music', {
      method: 'POST',
      body: JSON.stringify({
        appleMusicPlaylistId: 'p.orig123',
        globalId: 'pl.u-global123',
        name: 'Tokyo Drive',
        description: 'City pop essentials',
        canEdit: true,
        createdBySeiri: false,
        isPublic: false,
        storefront: 'us',
        lastModifiedAt: '2026-12-25T00:00:00.000Z',
        coverImageUrl: null,
        externalUrl: 'https://music.apple.com/us/playlist/pl.u-global123',
        tracks: [
          {
            catalogId: '100001',
            libraryId: 'i.lib1',
            title: 'Plastic Love',
            artists: ['Mariya Takeuchi'],
            album: 'Variety',
            durationMs: 293_000,
            artworkUrl: null,
            explicit: false,
            isrc: 'JPWP08400001',
            releaseDate: '1984-04-25',
            addedAt: '2026-12-25T00:00:00.000Z',
            externalUrl: 'https://music.apple.com/us/song/100001',
          },
          {
            catalogId: '100002',
            libraryId: 'i.lib2',
            title: 'Stay With Me',
            artists: ['Miki Matsubara'],
            album: 'Pocket Park',
            durationMs: 312_000,
            artworkUrl: null,
            explicit: false,
            isrc: 'JPP017900002',
            releaseDate: '1979-11-05',
            addedAt: '2026-12-25T00:00:00.000Z',
            externalUrl: 'https://music.apple.com/us/song/100002',
          },
        ],
      }),
    });

    expect(imported.status).toBe(201);
    const localId = imported.body.playlist.id;
    expect(imported.body.playlist.hydratedItems).toHaveLength(2);
    expect(imported.body.summary.appleMusicSyncState).toBe('in-sync');

    // 2. Plan push against non-Seiri playlist -> requiresFreshCopy: true ('not-editable')
    const remoteSnapshots = imported.body.playlist.hydratedItems.map((e) => ({
      catalogId: e.track.appleMusic!.catalogId,
      libraryId: e.track.appleMusic!.libraryId,
      title: e.track.title,
      artists: e.track.artists,
      album: e.track.album,
      durationMs: e.track.durationMs,
      artworkUrl: null,
      explicit: false,
      isrc: e.track.isrc,
      releaseDate: e.track.releaseDate,
      addedAt: e.addedAt,
      externalUrl: e.track.appleMusic!.externalUrl,
    }));

    const nonSeiriPlan = await reqJson<AppleMusicSyncPlan>(
      srv.baseUrl,
      '/api/sync/apple-music/plan',
      {
        method: 'POST',
        body: JSON.stringify({
          localPlaylistId: localId,
          direction: 'push',
          appleMusicPlaylistId: 'p.orig123',
          appleMusicPlaylistName: 'Tokyo Drive',
          canEditTarget: true,
          createdBySeiri: false,
          storefront: 'us',
          remoteTracks: remoteSnapshots,
        }),
      },
    );
    expect(nonSeiriPlan.status).toBe(200);
    expect(nonSeiriPlan.body.requiresFreshCopy).toBe(true);
    expect(nonSeiriPlan.body.freshCopyReason).toBe('not-editable');

    // 3. Commit push to a new Seiri-created playlist -> marks createdBySeiri: true
    const pushed = await reqJson<{
      playlist: HydratedLocalPlaylist;
      summary: LocalPlaylistSummary;
    }>(srv.baseUrl, '/api/sync/apple-music/commit-push', {
      method: 'POST',
      body: JSON.stringify({
        localPlaylistId: localId,
        appleMusicPlaylistId: 'p.seiri999',
        globalId: 'pl.u-seiri999',
        appleMusicName: 'Tokyo Drive',
        externalUrl: 'https://music.apple.com/us/playlist/pl.u-seiri999',
        canEdit: true,
        createdBySeiri: true,
        storefront: 'us',
        lastModifiedAt: '2026-12-25T01:00:00.000Z',
        pushedCatalogIds: ['100001', '100002'],
      }),
    });
    expect(pushed.status).toBe(200);
    expect(pushed.body.summary.appleMusicSyncState).toBe('in-sync');
    expect(pushed.body.playlist.links.appleMusic?.createdBySeiri).toBe(true);

    // 4. Add a 3rd track locally (unmapped), then pin Apple Music ID -> append-only plan (requiresFreshCopy: false!)
    const added = await reqJson<{ playlist: HydratedLocalPlaylist }>(
      srv.baseUrl,
      `/api/library/playlists/${localId}/items`,
      {
        method: 'POST',
        body: JSON.stringify({
          tracks: [
            {
              title: 'Bay City',
              artists: ['Junko Yagami'],
              album: 'Full Moon',
              durationMs: 257_000,
            },
          ],
        }),
      },
    );
    const thirdTrackId = added.body.playlist.hydratedItems[2].trackId;

    const pinned = await reqJson<{ track: CanonicalTrack }>(
      srv.baseUrl,
      '/api/library/tracks/pin-apple-music',
      {
        method: 'POST',
        body: JSON.stringify({
          trackId: thirdTrackId,
          catalogId: '100003',
          storefront: 'us',
        }),
      },
    );
    expect(pinned.status).toBe(200);
    expect(pinned.body.track.appleMusic?.catalogId).toBe('100003');

    const appendPlan = await reqJson<AppleMusicSyncPlan>(
      srv.baseUrl,
      '/api/sync/apple-music/plan',
      {
        method: 'POST',
        body: JSON.stringify({
          localPlaylistId: localId,
          direction: 'push',
          appleMusicPlaylistId: 'p.seiri999',
          appleMusicPlaylistName: 'Tokyo Drive',
          canEditTarget: true,
          createdBySeiri: true,
          storefront: 'us',
          remoteTracks: remoteSnapshots,
        }),
      },
    );
    expect(appendPlan.body.requiresFreshCopy).toBe(false);
    expect(appendPlan.body.freshCopyReason).toBeUndefined();
    expect(appendPlan.body.diff.toPushAdd).toHaveLength(1);

    // 5. Reorder first two tracks locally -> detects 'order-changed'
    await reqJson(srv.baseUrl, `/api/library/playlists/${localId}/reorder`, {
      method: 'POST',
      body: JSON.stringify({ fromIndex: 0, toIndex: 1 }),
    });
    const reorderPlan = await reqJson<AppleMusicSyncPlan>(
      srv.baseUrl,
      '/api/sync/apple-music/plan',
      {
        method: 'POST',
        body: JSON.stringify({
          localPlaylistId: localId,
          direction: 'push',
          appleMusicPlaylistId: 'p.seiri999',
          appleMusicPlaylistName: 'Tokyo Drive',
          canEditTarget: true,
          createdBySeiri: true,
          storefront: 'us',
          remoteTracks: remoteSnapshots,
        }),
      },
    );
    expect(reorderPlan.body.requiresFreshCopy).toBe(true);
    expect(reorderPlan.body.freshCopyReason).toBe('order-changed');

    // 6. Remove a remote-present track locally -> detects 'has-removals'
    const entryToRemove = added.body.playlist.hydratedItems[0].entryId;
    await reqJson(srv.baseUrl, `/api/library/playlists/${localId}/items`, {
      method: 'DELETE',
      body: JSON.stringify({ entryIds: [entryToRemove] }),
    });
    const removalPlan = await reqJson<AppleMusicSyncPlan>(
      srv.baseUrl,
      '/api/sync/apple-music/plan',
      {
        method: 'POST',
        body: JSON.stringify({
          localPlaylistId: localId,
          direction: 'push',
          appleMusicPlaylistId: 'p.seiri999',
          appleMusicPlaylistName: 'Tokyo Drive',
          canEditTarget: true,
          createdBySeiri: true,
          storefront: 'us',
          remoteTracks: remoteSnapshots,
        }),
      },
    );
    expect(removalPlan.body.requiresFreshCopy).toBe(true);
    expect(removalPlan.body.freshCopyReason).toBe('has-removals');

    // 7. Publish playlist & verify PublicPlaylistView exposes appleMusicUrl
    const pubUpdate = await reqJson<{ playlist: HydratedLocalPlaylist }>(
      srv.baseUrl,
      `/api/library/playlists/${localId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ visibility: 'public' }),
      },
    );
    const shareId = pubUpdate.body.playlist.shareId!;
    const pubView = await reqJson<{ playlist: PublicPlaylistView }>(
      srv.baseUrl,
      `/api/public/playlists/${encodeURIComponent(shareId)}`,
    );
    expect(pubView.status).toBe(200);
    expect(pubView.body.playlist.externalLinks.appleMusicUrl).toBe(
      'https://music.apple.com/us/playlist/pl.u-seiri999',
    );
    expect(pubView.body.playlist.tracks[0].appleMusicUrl).toContain(
      'https://music.apple.com/us/song/',
    );

    // 8. Pull commit & unlink
    const pulled = await reqJson<{
      playlist: HydratedLocalPlaylist;
      summary: LocalPlaylistSummary;
    }>(srv.baseUrl, '/api/sync/apple-music/commit-pull', {
      method: 'POST',
      body: JSON.stringify({
        localPlaylistId: localId,
        appleMusicPlaylistId: 'p.seiri999',
        appleMusicName: 'Tokyo Drive',
        externalUrl: 'https://music.apple.com/us/playlist/pl.u-seiri999',
        canEdit: true,
        createdBySeiri: true,
        storefront: 'us',
        lastModifiedAt: '2026-12-25T02:00:00.000Z',
        addTracks: [remoteSnapshots[0]],
        removeEntryIds: [],
        allRemoteCatalogIds: ['100001', '100002', '100003'],
      }),
    });
    expect(pulled.status).toBe(200);
    expect(pulled.body.playlist.hydratedItems).toHaveLength(3);

    const unlinked = await reqJson<{
      playlist: HydratedLocalPlaylist;
      summary: LocalPlaylistSummary;
    }>(srv.baseUrl, `/api/library/playlists/${localId}/links/apple-music`, {
      method: 'DELETE',
    });
    expect(unlinked.status).toBe(200);
    expect(unlinked.body.playlist.links.appleMusic).toBeUndefined();
    expect(unlinked.body.summary.appleMusicSyncState).toBe('unlinked');
  });
});
