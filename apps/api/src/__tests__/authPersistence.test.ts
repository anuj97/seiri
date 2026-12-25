import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { PublicPlaylistView } from '@seiri/shared';
import { createApiServer } from '../app.ts';
import {
  LocalLibraryStore,
  type StoreDirtyFlags,
  type StoreSnapshot,
} from '../store/localStore.ts';
import { QuotaLedger } from '../store/quotaLedger.ts';
import type {
  AuthenticatedUser,
  UserStorePersistence,
} from '../store/firestoreRuntime.ts';

function createInMemoryPersistence(): UserStorePersistence & {
  userSnapshots: Map<string, StoreSnapshot>;
  publicPlaylists: Map<string, PublicPlaylistView>;
  ensuredUsers: string[];
  flushHistory: StoreDirtyFlags[];
} {
  const userSnapshots = new Map<string, StoreSnapshot>();
  const publicPlaylists = new Map<string, PublicPlaylistView>();
  const oauthStates = new Map<string, string>();
  const ensuredUsers: string[] = [];
  const flushHistory: StoreDirtyFlags[] = [];

  const users: Record<string, AuthenticatedUser> = {
    'token-alice': {
      uid: 'uid-alice',
      email: 'alice@example.com',
      displayName: 'Alice',
      photoURL: null,
      emailVerified: true,
    },
    'token-bob': {
      uid: 'uid-bob',
      email: 'bob@example.com',
      displayName: 'Bob',
      photoURL: null,
      emailVerified: true,
    },
  };

  return {
    userSnapshots,
    publicPlaylists,
    ensuredUsers,
    flushHistory,
    async verifyIdToken(token: string) {
      const user = users[token];
      if (!user) throw new Error('Invalid token');
      return user;
    },
    async ensureUserProfile(user: AuthenticatedUser) {
      if (!ensuredUsers.includes(user.uid)) {
        ensuredUsers.push(user.uid);
      }
    },
    async loadUserStore(uid: string) {
      const existing = userSnapshots.get(uid);
      const store = new LocalLibraryStore({
        mode: 'memory',
        initialState: existing,
      });
      store.consumeDirtyFlags();
      return store;
    },
    async flushUserStore(
      uid: string,
      store: LocalLibraryStore,
      ownerDisplayName?: string,
    ) {
      const dirty = store.consumeDirtyFlags();
      if (
        !dirty.tracks &&
        !dirty.playlists &&
        !dirty.checkpoints &&
        !dirty.youtubeAuth &&
        dirty.retiredShareIds.length === 0
      ) {
        return;
      }
      flushHistory.push(dirty);
      const snapshot = structuredClone(store.getSnapshot());
      userSnapshots.set(uid, snapshot);

      const toPublish = new Set<string>();
      for (const pid of dirty.dirtyPlaylistIds) {
        const pl = snapshot.playlists[pid];
        if (pl?.visibility === 'public' && pl.shareId) {
          toPublish.add(pid);
        }
      }
      if (dirty.dirtyTrackIds.length > 0) {
        const dirtyTrackSet = new Set(dirty.dirtyTrackIds);
        for (const pl of Object.values(snapshot.playlists)) {
          if (pl.visibility === 'public' && pl.shareId) {
            if (pl.items.some((e) => dirtyTrackSet.has(e.trackId))) {
              toPublish.add(pl.id);
            }
          }
        }
      }

      const writtenShares = new Set<string>();
      for (const pid of toPublish) {
        const view = store.buildPublicPlaylistView(
          pid,
          ownerDisplayName ?? 'Seiri Curator',
        );
        if (view) {
          writtenShares.add(view.shareId);
          publicPlaylists.set(view.shareId, structuredClone(view));
        }
      }
      for (const retired of dirty.retiredShareIds) {
        if (!writtenShares.has(retired)) {
          publicPlaylists.delete(retired);
        }
      }
    },
    async getPublicPlaylist(shareId: string) {
      return publicPlaylists.get(shareId) ?? null;
    },
    async saveOAuthState(state: string, uid: string) {
      oauthStates.set(state, uid);
    },
    async consumeOAuthState(state: string) {
      const uid = oauthStates.get(state) ?? null;
      oauthStates.delete(state);
      return uid;
    },
    async loadQuotaLedger() {
      return new QuotaLedger(null);
    },
    async flushQuotaLedger() {},
  };
}

describe('Authenticated multi-user persistence & public sharing', () => {
  const servers: Array<ReturnType<typeof createApiServer>> = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
          }),
      ),
    );
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects unauthenticated library calls and isolates playlists per user', async () => {
    const persistence = createInMemoryPersistence();
    const server = createApiServer({ persistence, staticDir: null });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    // Public auth config succeeds without token
    const cfgRes = await fetch(`${base}/api/auth/config`);
    expect(cfgRes.status).toBe(200);
    expect(await cfgRes.json()).toEqual({
      authRequired: true,
      storageMode: 'firestore',
    });

    // Unauthenticated library access fails with 401
    const unauthRes = await fetch(`${base}/api/library/playlists`);
    expect(unauthRes.status).toBe(401);

    // Alice creates a private playlist
    const createRes = await fetch(`${base}/api/library/playlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-alice',
      },
      body: JSON.stringify({ name: 'Alice Late Night' }),
    });
    expect(createRes.status).toBe(201);
    expect(persistence.ensuredUsers).toContain('uid-alice');
    expect(
      Object.keys(persistence.userSnapshots.get('uid-alice')?.playlists ?? {}),
    ).toHaveLength(1);
    expect(persistence.publicPlaylists.size).toBe(0);

    // Bob sees an empty library (full isolation)
    const bobListRes = await fetch(`${base}/api/library/playlists`, {
      headers: { Authorization: 'Bearer token-bob' },
    });
    expect(bobListRes.status).toBe(200);
    expect(await bobListRes.json()).toEqual({ playlists: [] });

    // Alice sees her playlist
    const aliceListRes = await fetch(`${base}/api/library/playlists`, {
      headers: { Authorization: 'Bearer token-alice' },
    });
    expect(aliceListRes.status).toBe(200);
    const aliceData = (await aliceListRes.json()) as {
      playlists: Array<{ name: string; visibility: string; shareId: string | null }>;
    };
    expect(aliceData.playlists).toHaveLength(1);
    expect(aliceData.playlists[0].name).toBe('Alice Late Night');
    expect(aliceData.playlists[0].visibility).toBe('private');
    expect(aliceData.playlists[0].shareId).toBeNull();
  });

  it('publishes shareable public links, supports delta flushes, link rotation, cloning, and OG tags', async () => {
    const staticDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seiri-og-test-'));
    tempDirs.push(staticDir);
    fs.writeFileSync(
      path.join(staticDir, 'index.html'),
      '<!doctype html><html><head><title>Seiri</title></head><body><div id="root"></div></body></html>',
      'utf8',
    );

    const persistence = createInMemoryPersistence();
    const server = createApiServer({ persistence, staticDir });
    servers.push(server);

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${port}`;

    // Alice creates two playlists (one private, one to share)
    const p1Res = await fetch(`${base}/api/library/playlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-alice',
      },
      body: JSON.stringify({
        name: 'Private Vault',
        visibility: 'private',
      }),
    });
    expect(p1Res.status).toBe(201);

    const p2Res = await fetch(`${base}/api/library/playlists`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-alice',
      },
      body: JSON.stringify({
        name: 'Tokyo Midnight',
        description: 'City pop & jazz fusion',
        visibility: 'public',
        coverImageUrl: 'https://images.example.com/tokyo.jpg',
      }),
    });
    expect(p2Res.status).toBe(201);
    const p2Json = (await p2Res.json()) as {
      playlist: { id: string; shareId: string; visibility: string };
    };
    const playlistId = p2Json.playlist.id;
    const firstShareId = p2Json.playlist.shareId;
    expect(firstShareId).toBeTruthy();

    // Verify delta flush only marked playlist 2 dirty (not playlist 1)
    const lastFlush = persistence.flushHistory.at(-1)!;
    expect(lastFlush.dirtyPlaylistIds).toEqual([playlistId]);

    // Add a track to the public playlist
    const addTrackRes = await fetch(
      `${base}/api/library/playlists/${encodeURIComponent(playlistId)}/items`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-alice',
        },
        body: JSON.stringify({
          tracks: [
            {
              title: 'Plastic Love',
              artists: ['Mariya Takeuchi'],
              album: 'Variety',
              durationMs: 293000,
              isrc: 'JPWP08400001',
            },
          ],
        }),
      },
    );
    expect(addTrackRes.status).toBe(200);

    // Anyone (no auth) can fetch the public playlist and never sees owner email
    const publicRes = await fetch(
      `${base}/api/public/playlists/${encodeURIComponent(firstShareId)}`,
    );
    expect(publicRes.status).toBe(200);
    const publicBody = (await publicRes.json()) as {
      playlist: PublicPlaylistView;
    };
    expect(publicBody.playlist.name).toBe('Tokyo Midnight');
    expect(publicBody.playlist.ownerDisplayName).toBe('Alice');
    expect(publicBody.playlist.trackCount).toBe(1);
    expect(publicBody.playlist.tracks[0].title).toBe('Plastic Love');
    expect(JSON.stringify(publicBody)).not.toContain('alice@example.com');
    expect(JSON.stringify(publicBody)).not.toContain('uid-alice');

    // Server-side Open Graph tags injected on /p/:shareId
    const ogRes = await fetch(`${base}/p/${encodeURIComponent(firstShareId)}`);
    expect(ogRes.status).toBe(200);
    const ogHtml = await ogRes.text();
    expect(ogHtml).toContain('<title>Tokyo Midnight — Seiri</title>');
    expect(ogHtml).toContain('property="og:title" content="Tokyo Midnight — Seiri"');
    expect(ogHtml).toContain('https://images.example.com/tokyo.jpg');

    // Bob (signed in) clones Alice's public playlist into his own private library
    const cloneRes = await fetch(
      `${base}/api/public/playlists/${encodeURIComponent(firstShareId)}/clone`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-bob',
        },
        body: JSON.stringify({}),
      },
    );
    expect(cloneRes.status).toBe(201);
    const cloneJson = (await cloneRes.json()) as {
      playlist: { name: string; visibility: string; hydratedItems: unknown[] };
    };
    expect(cloneJson.playlist.name).toBe('Tokyo Midnight');
    expect(cloneJson.playlist.visibility).toBe('private');
    expect(cloneJson.playlist.hydratedItems).toHaveLength(1);

    // Switching playlist to private immediately disables the public link
    const makePrivateRes = await fetch(
      `${base}/api/library/playlists/${encodeURIComponent(playlistId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-alice',
        },
        body: JSON.stringify({ visibility: 'private' }),
      },
    );
    expect(makePrivateRes.status).toBe(200);

    const disabledRes = await fetch(
      `${base}/api/public/playlists/${encodeURIComponent(firstShareId)}`,
    );
    expect(disabledRes.status).toBe(404);

    // Re-publishing restores the SAME shareId
    const republishRes = await fetch(
      `${base}/api/library/playlists/${encodeURIComponent(playlistId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-alice',
        },
        body: JSON.stringify({ visibility: 'public' }),
      },
    );
    expect(republishRes.status).toBe(200);
    const republishJson = (await republishRes.json()) as {
      playlist: { shareId: string };
    };
    expect(republishJson.playlist.shareId).toBe(firstShareId);

    const restoredRes = await fetch(
      `${base}/api/public/playlists/${encodeURIComponent(firstShareId)}`,
    );
    expect(restoredRes.status).toBe(200);

    // Rotating the link invalidates firstShareId and serves newShareId
    const rotateRes = await fetch(
      `${base}/api/library/playlists/${encodeURIComponent(playlistId)}/share/rotate`,
      {
        method: 'POST',
        headers: { Authorization: 'Bearer token-alice' },
      },
    );
    expect(rotateRes.status).toBe(200);
    const rotateJson = (await rotateRes.json()) as {
      playlist: { shareId: string };
    };
    const newShareId = rotateJson.playlist.shareId;
    expect(newShareId).toBeTruthy();
    expect(newShareId).not.toBe(firstShareId);

    const oldLinkRes = await fetch(
      `${base}/api/public/playlists/${encodeURIComponent(firstShareId)}`,
    );
    expect(oldLinkRes.status).toBe(404);

    const newLinkRes = await fetch(
      `${base}/api/public/playlists/${encodeURIComponent(newShareId)}`,
    );
    expect(newLinkRes.status).toBe(200);
  });
});
