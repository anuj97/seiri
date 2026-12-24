import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type {
  CanonicalTrack,
  LocalPlaylist,
  SyncCheckpoint,
} from '@seiri/shared';
import {
  LocalLibraryStore,
  type StoredYouTubeAuth,
} from './localStore.ts';
import { QuotaLedger, type QuotaLedgerFile } from './quotaLedger.ts';

export interface FirebaseRuntimeConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

export interface AuthenticatedUser {
  uid: string;
  email: string | null;
  displayName: string;
  photoURL: string | null;
  emailVerified: boolean;
}

export interface UserStorePersistence {
  loadUserStore(uid: string): Promise<LocalLibraryStore>;
  flushUserStore(uid: string, store: LocalLibraryStore): Promise<void>;
  ensureUserProfile(user: AuthenticatedUser): Promise<void>;
  saveOAuthState(state: string, uid: string, expiresAtMs: number): Promise<void>;
  consumeOAuthState(state: string): Promise<string | null>;
  loadQuotaLedger(): Promise<QuotaLedger>;
  flushQuotaLedger(quota: QuotaLedger): Promise<void>;
  verifyIdToken(token: string): Promise<AuthenticatedUser>;
}

interface KnownDocIds {
  tracks: Set<string>;
  playlists: Set<string>;
  checkpoints: Set<string>;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function withoutOwnerId<T extends Record<string, unknown>>(doc: T): Omit<T, 'ownerId'> {
  const copy = { ...doc };
  delete copy.ownerId;
  return copy;
}

export function loadFirebaseRuntimeConfig(): FirebaseRuntimeConfig | null {
  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ??
    process.env.GOOGLE_CLOUD_PROJECT ??
    process.env.GCLOUD_PROJECT ??
    ''
  ).trim();
  const envDatabaseId = (process.env.FIRESTORE_DATABASE_ID ?? '').trim();

  if (envProjectId && envDatabaseId) {
    return {
      projectId: envProjectId,
      firestoreDatabaseId: envDatabaseId,
    };
  }

  const candidatePaths = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(import.meta.dirname, '..', '..', '..', '..', 'firebase-applet-config.json'),
    path.resolve(import.meta.dirname, '..', '..', 'firebase-applet-config.json'),
  ];

  for (const configPath of candidatePaths) {
    try {
      if (!fs.existsSync(configPath)) continue;
      const parsed = JSON.parse(
        fs.readFileSync(configPath, 'utf8'),
      ) as Partial<{
        projectId: string;
        firestoreDatabaseId: string;
      }>;
      const projectId = envProjectId || (parsed.projectId ?? '').trim();
      const firestoreDatabaseId =
        envDatabaseId || (parsed.firestoreDatabaseId ?? '').trim();
      if (projectId && firestoreDatabaseId) {
        return { projectId, firestoreDatabaseId };
      }
    } catch {
      // Try next candidate path
    }
  }

  return null;
}

export class FirestoreBackend implements UserStorePersistence {
  private readonly app: App;
  private readonly auth: Auth;
  private readonly db: Firestore;
  private readonly knownDocIds = new Map<string, KnownDocIds>();
  private readonly ensuredProfiles = new Set<string>();

  constructor(config: FirebaseRuntimeConfig) {
    const existing = getApps()[0];
    this.app = existing ?? initializeApp({ projectId: config.projectId });
    this.auth = getAuth(this.app);
    this.db = getFirestore(this.app, config.firestoreDatabaseId);
    try {
      this.db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // settings() may only be called once per Firestore instance
    }
  }

  async verifyIdToken(token: string): Promise<AuthenticatedUser> {
    const decoded = await this.auth.verifyIdToken(token);
    const displayName =
      (typeof decoded.name === 'string' && decoded.name.trim()) ||
      (typeof decoded.email === 'string' && decoded.email.split('@')[0]) ||
      'Seiri User';
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : null,
      displayName: displayName.slice(0, 120),
      photoURL: typeof decoded.picture === 'string' ? decoded.picture : null,
      emailVerified: Boolean(decoded.email_verified),
    };
  }

  async ensureUserProfile(user: AuthenticatedUser): Promise<void> {
    if (this.ensuredProfiles.has(user.uid)) return;
    const now = new Date().toISOString();
    const userRef = this.db.collection('users').doc(user.uid);
    const snap = await userRef.get();
    const existingCreatedAt =
      snap.exists && typeof snap.get('createdAt') === 'string'
        ? (snap.get('createdAt') as string)
        : now;

    const batch = this.db.batch();
    batch.set(
      userRef,
      stripUndefinedDeep({
        uid: user.uid,
        displayName: user.displayName.slice(0, 120),
        photoURL: user.photoURL ?? null,
        createdAt: existingCreatedAt,
        updatedAt: now,
      }),
    );

    if (user.email) {
      const privRef = this.db.collection('users_private').doc(user.uid);
      batch.set(privRef, {
        uid: user.uid,
        email: user.email,
        updatedAt: now,
      });
    }

    await batch.commit();
    this.ensuredProfiles.add(user.uid);
  }

  async loadUserStore(uid: string): Promise<LocalLibraryStore> {
    const userDoc = this.db.collection('users').doc(uid);
    const [tracksSnap, playlistsSnap, checkpointsSnap, ytAuthSnap] =
      await Promise.all([
        userDoc.collection('tracks').get(),
        userDoc.collection('playlists').get(),
        userDoc.collection('checkpoints').get(),
        this.db.collection('server_youtube_auth').doc(uid).get(),
      ]);

    const tracks: Record<string, CanonicalTrack> = {};
    const trackIds = new Set<string>();
    for (const doc of tracksSnap.docs) {
      tracks[doc.id] = withoutOwnerId(doc.data()) as unknown as CanonicalTrack;
      trackIds.add(doc.id);
    }

    const playlists: Record<string, LocalPlaylist> = {};
    const playlistIds = new Set<string>();
    for (const doc of playlistsSnap.docs) {
      playlists[doc.id] = withoutOwnerId(
        doc.data(),
      ) as unknown as LocalPlaylist;
      playlistIds.add(doc.id);
    }

    const checkpoints: Record<string, SyncCheckpoint> = {};
    const checkpointIds = new Set<string>();
    for (const doc of checkpointsSnap.docs) {
      checkpoints[doc.id] = withoutOwnerId(
        doc.data(),
      ) as unknown as SyncCheckpoint;
      checkpointIds.add(doc.id);
    }

    const youtubeAuth = ytAuthSnap.exists
      ? (ytAuthSnap.data() as StoredYouTubeAuth)
      : null;

    this.knownDocIds.set(uid, {
      tracks: trackIds,
      playlists: playlistIds,
      checkpoints: checkpointIds,
    });

    const store = new LocalLibraryStore({
      mode: 'memory',
      initialState: {
        tracks,
        playlists,
        checkpoints,
        youtubeAuth,
      },
    });
    // Clear initial normalization dirty flags unless something actually normalized
    store.consumeDirtyFlags();
    return store;
  }

  async flushUserStore(uid: string, store: LocalLibraryStore): Promise<void> {
    const dirty = store.consumeDirtyFlags();
    if (
      !dirty.tracks &&
      !dirty.playlists &&
      !dirty.checkpoints &&
      !dirty.youtubeAuth
    ) {
      return;
    }

    const snapshot = store.getSnapshot();
    const known = this.knownDocIds.get(uid) ?? {
      tracks: new Set<string>(),
      playlists: new Set<string>(),
      checkpoints: new Set<string>(),
    };
    this.knownDocIds.set(uid, known);

    const userDoc = this.db.collection('users').doc(uid);
    type BatchOp =
      | {
          kind: 'set';
          ref: FirebaseFirestore.DocumentReference;
          data: Record<string, unknown>;
        }
      | { kind: 'delete'; ref: FirebaseFirestore.DocumentReference };
    const ops: BatchOp[] = [];

    if (dirty.tracks) {
      const col = userDoc.collection('tracks');
      const nextIds = new Set<string>();
      for (const [id, track] of Object.entries(snapshot.tracks)) {
        nextIds.add(id);
        ops.push({
          kind: 'set',
          ref: col.doc(id),
          data: stripUndefinedDeep({ ...track, ownerId: uid }),
        });
      }
      for (const prevId of known.tracks) {
        if (!nextIds.has(prevId)) {
          ops.push({ kind: 'delete', ref: col.doc(prevId) });
        }
      }
      known.tracks = nextIds;
    }

    if (dirty.playlists) {
      const col = userDoc.collection('playlists');
      const nextIds = new Set<string>();
      for (const [id, playlist] of Object.entries(snapshot.playlists)) {
        nextIds.add(id);
        ops.push({
          kind: 'set',
          ref: col.doc(id),
          data: stripUndefinedDeep({ ...playlist, ownerId: uid }),
        });
      }
      for (const prevId of known.playlists) {
        if (!nextIds.has(prevId)) {
          ops.push({ kind: 'delete', ref: col.doc(prevId) });
        }
      }
      known.playlists = nextIds;
    }

    if (dirty.checkpoints) {
      const col = userDoc.collection('checkpoints');
      const nextIds = new Set<string>();
      for (const [key, checkpoint] of Object.entries(snapshot.checkpoints)) {
        nextIds.add(key);
        ops.push({
          kind: 'set',
          ref: col.doc(key),
          data: stripUndefinedDeep({ ...checkpoint, id: key, ownerId: uid }),
        });
      }
      for (const prevId of known.checkpoints) {
        if (!nextIds.has(prevId)) {
          ops.push({ kind: 'delete', ref: col.doc(prevId) });
        }
      }
      known.checkpoints = nextIds;
    }

    if (dirty.youtubeAuth) {
      const authRef = this.db.collection('server_youtube_auth').doc(uid);
      if (snapshot.youtubeAuth) {
        ops.push({
          kind: 'set',
          ref: authRef,
          data: stripUndefinedDeep({
            ...snapshot.youtubeAuth,
            updatedAt: snapshot.youtubeAuth.updatedAt || new Date().toISOString(),
          }),
        });
      } else {
        ops.push({ kind: 'delete', ref: authRef });
      }
    }

    const CHUNK_SIZE = 450;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = this.db.batch();
      const slice = ops.slice(i, i + CHUNK_SIZE);
      for (const op of slice) {
        if (op.kind === 'set') {
          batch.set(op.ref, op.data);
        } else {
          batch.delete(op.ref);
        }
      }
      await batch.commit();
    }
  }

  async saveOAuthState(
    state: string,
    uid: string,
    expiresAtMs: number,
  ): Promise<void> {
    await this.db.collection('server_oauth_states').doc(state).set({
      uid,
      expiresAtMs,
      updatedAt: new Date().toISOString(),
    });
  }

  async consumeOAuthState(state: string): Promise<string | null> {
    if (!state) return null;
    const ref = this.db.collection('server_oauth_states').doc(state);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.delete();
    const data = snap.data() as
      | { uid?: string; expiresAtMs?: number }
      | undefined;
    if (
      !data?.uid ||
      typeof data.expiresAtMs !== 'number' ||
      data.expiresAtMs < Date.now()
    ) {
      return null;
    }
    return data.uid;
  }

  async loadQuotaLedger(): Promise<QuotaLedger> {
    const snap = await this.db
      .collection('server_meta')
      .doc('youtube_quota')
      .get();
    const raw = snap.exists
      ? (snap.data() as Partial<QuotaLedgerFile>)
      : null;
    return new QuotaLedger(null, undefined, undefined, raw);
  }

  async flushQuotaLedger(quota: QuotaLedger): Promise<void> {
    if (!quota.consumeDirty()) return;
    const raw = quota.getRawState();
    await this.db
      .collection('server_meta')
      .doc('youtube_quota')
      .set({
        ...raw,
        updatedAt: new Date().toISOString(),
      });
  }
}
