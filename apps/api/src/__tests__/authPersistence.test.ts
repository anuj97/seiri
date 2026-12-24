import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiServer } from '../app.ts';
import { LocalLibraryStore, type StoreSnapshot } from '../store/localStore.ts';
import { QuotaLedger } from '../store/quotaLedger.ts';
import type {
  AuthenticatedUser,
  UserStorePersistence,
} from '../store/firestoreRuntime.ts';

function createInMemoryPersistence(): UserStorePersistence & {
  userSnapshots: Map<string, StoreSnapshot>;
  ensuredUsers: string[];
} {
  const userSnapshots = new Map<string, StoreSnapshot>();
  const oauthStates = new Map<string, string>();
  const ensuredUsers: string[] = [];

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
    ensuredUsers,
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
      return new LocalLibraryStore({
        mode: 'memory',
        initialState: existing,
      });
    },
    async flushUserStore(uid: string, store: LocalLibraryStore) {
      const dirty = store.consumeDirtyFlags();
      if (dirty.tracks || dirty.playlists || dirty.checkpoints || dirty.youtubeAuth) {
        userSnapshots.set(uid, structuredClone(store.getSnapshot()));
      }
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

describe('Authenticated multi-user persistence mode', () => {
  const servers: Array<ReturnType<typeof createApiServer>> = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
          }),
      ),
    );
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

    // Alice creates a playlist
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
      playlists: Array<{ name: string }>;
    };
    expect(aliceData.playlists).toHaveLength(1);
    expect(aliceData.playlists[0].name).toBe('Alice Late Night');
  });
});
