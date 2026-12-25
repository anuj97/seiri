import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type {
  CanonicalTrack,
  LocalPlaylist,
  PublicPlaylistView,
  SyncCheckpoint,
} from '@seiri/shared';
import {
  LocalLibraryStore,
  type StoredSpotifyAuth,
  type StoredTidalAuth,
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

export interface ConsumedOAuthState {
  uid: string;
  codeVerifier?: string;
}

export interface UserStorePersistence {
  loadUserStore(uid: string): Promise<LocalLibraryStore>;
  flushUserStore(
    uid: string,
    store: LocalLibraryStore,
    ownerDisplayName?: string,
  ): Promise<void>;
  ensureUserProfile(user: AuthenticatedUser): Promise<void>;
  getPublicPlaylist(shareId: string): Promise<PublicPlaylistView | null>;
  saveOAuthState(
    state: string,
    uid: string,
    expiresAtMs: number,
    codeVerifier?: string,
  ): Promise<void>;
  consumeOAuthState(state: string): Promise<string | null>;
  consumeOAuthStateDetail?(state: string): Promise<ConsumedOAuthState | null>;
  loadQuotaLedger(): Promise<QuotaLedger>;
  flushQuotaLedger(quota: QuotaLedger): Promise<void>;
  verifyIdToken(token: string): Promise<AuthenticatedUser>;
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
  private readonly ensuredProfiles = new Set<string>();
  private readonly userDisplayNames = new Map<string, string>();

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
    const trimmedName = displayName.slice(0, 120);
    this.userDisplayNames.set(decoded.uid, trimmedName);
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : null,
      displayName: trimmedName,
      photoURL: typeof decoded.picture === 'string' ? decoded.picture : null,
      emailVerified: Boolean(decoded.email_verified),
    };
  }

  async ensureUserProfile(user: AuthenticatedUser): Promise<void> {
    this.userDisplayNames.set(user.uid, user.displayName.slice(0, 120));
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
    const [
      profileSnap,
      tracksSnap,
      playlistsSnap,
      checkpointsSnap,
      ytAuthSnap,
      spAuthSnap,
      tdAuthSnap,
    ] = await Promise.all([
      userDoc.get(),
      userDoc.collection('tracks').get(),
      userDoc.collection('playlists').get(),
      userDoc.collection('checkpoints').get(),
      this.db.collection('server_youtube_auth').doc(uid).get(),
      this.db.collection('server_spotify_auth').doc(uid).get(),
      this.db.collection('server_tidal_auth').doc(uid).get(),
    ]);

    if (profileSnap.exists) {
      const storedName = profileSnap.get('displayName');
      if (typeof storedName === 'string' && storedName.trim()) {
        this.userDisplayNames.set(uid, storedName.trim().slice(0, 120));
      }
    }

    const tracks: Record<string, CanonicalTrack> = {};
    for (const doc of tracksSnap.docs) {
      tracks[doc.id] = withoutOwnerId(doc.data()) as unknown as CanonicalTrack;
    }

    const playlists: Record<string, LocalPlaylist> = {};
    for (const doc of playlistsSnap.docs) {
      playlists[doc.id] = withoutOwnerId(
        doc.data(),
      ) as unknown as LocalPlaylist;
    }

    const checkpoints: Record<string, SyncCheckpoint> = {};
    for (const doc of checkpointsSnap.docs) {
      checkpoints[doc.id] = withoutOwnerId(
        doc.data(),
      ) as unknown as SyncCheckpoint;
    }

    const youtubeAuth = ytAuthSnap.exists
      ? (ytAuthSnap.data() as StoredYouTubeAuth)
      : null;
    const spotifyAuth = spAuthSnap.exists
      ? (spAuthSnap.data() as StoredSpotifyAuth)
      : null;
    const tidalAuth = tdAuthSnap.exists
      ? (tdAuthSnap.data() as StoredTidalAuth)
      : null;

    const store = new LocalLibraryStore({
      mode: 'memory',
      initialState: {
        tracks,
        playlists,
        checkpoints,
        youtubeAuth,
        spotifyAuth,
        tidalAuth,
      },
    });
    // Clear initial normalization dirty flags unless something actually normalized
    store.consumeDirtyFlags();
    return store;
  }

  async flushUserStore(
    uid: string,
    store: LocalLibraryStore,
    ownerDisplayName?: string,
  ): Promise<void> {
    const dirty = store.consumeDirtyFlags();
    if (
      !dirty.tracks &&
      !dirty.playlists &&
      !dirty.checkpoints &&
      !dirty.youtubeAuth &&
      !dirty.spotifyAuth &&
      !dirty.tidalAuth &&
      dirty.retiredShareIds.length === 0
    ) {
      return;
    }

    if (ownerDisplayName?.trim()) {
      this.userDisplayNames.set(uid, ownerDisplayName.trim().slice(0, 120));
    }
    const resolvedDisplayName =
      this.userDisplayNames.get(uid) ?? 'Seiri Curator';

    const snapshot = store.getSnapshot();
    const userDoc = this.db.collection('users').doc(uid);
    const publicCol = this.db.collection('public_playlists');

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
      for (const trackId of dirty.dirtyTrackIds) {
        const track = snapshot.tracks[trackId];
        if (!track) continue;
        ops.push({
          kind: 'set',
          ref: col.doc(trackId),
          data: stripUndefinedDeep({ ...track, ownerId: uid }),
        });
      }
      for (const deletedId of dirty.deletedTrackIds) {
        ops.push({ kind: 'delete', ref: col.doc(deletedId) });
      }
    }

    if (dirty.playlists) {
      const col = userDoc.collection('playlists');
      for (const playlistId of dirty.dirtyPlaylistIds) {
        const playlist = snapshot.playlists[playlistId];
        if (!playlist) continue;
        ops.push({
          kind: 'set',
          ref: col.doc(playlistId),
          data: stripUndefinedDeep({ ...playlist, ownerId: uid }),
        });
      }
      for (const deletedId of dirty.deletedPlaylistIds) {
        ops.push({ kind: 'delete', ref: col.doc(deletedId) });
      }
    }

    if (dirty.checkpoints) {
      const col = userDoc.collection('checkpoints');
      for (const key of dirty.dirtyCheckpointIds) {
        const checkpoint = snapshot.checkpoints[key];
        if (!checkpoint) continue;
        ops.push({
          kind: 'set',
          ref: col.doc(key),
          data: stripUndefinedDeep({ ...checkpoint, id: key, ownerId: uid }),
        });
      }
      for (const deletedKey of dirty.deletedCheckpointIds) {
        ops.push({ kind: 'delete', ref: col.doc(deletedKey) });
      }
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

    if (dirty.spotifyAuth) {
      const authRef = this.db.collection('server_spotify_auth').doc(uid);
      if (snapshot.spotifyAuth) {
        ops.push({
          kind: 'set',
          ref: authRef,
          data: stripUndefinedDeep({
            ...snapshot.spotifyAuth,
            updatedAt: snapshot.spotifyAuth.updatedAt || new Date().toISOString(),
          }),
        });
      } else {
        ops.push({ kind: 'delete', ref: authRef });
      }
    }

    if (dirty.tidalAuth) {
      const authRef = this.db.collection('server_tidal_auth').doc(uid);
      if (snapshot.tidalAuth) {
        ops.push({
          kind: 'set',
          ref: authRef,
          data: stripUndefinedDeep({
            ...snapshot.tidalAuth,
            updatedAt: snapshot.tidalAuth.updatedAt || new Date().toISOString(),
          }),
        });
      } else {
        ops.push({ kind: 'delete', ref: authRef });
      }
    }

    // Reconcile /public_playlists/{shareId} projections
    const playlistsToPublish = new Set<string>();
    for (const playlistId of dirty.dirtyPlaylistIds) {
      const playlist = snapshot.playlists[playlistId];
      if (playlist?.visibility === 'public' && playlist.shareId) {
        playlistsToPublish.add(playlistId);
      }
    }
    if (dirty.dirtyTrackIds.length > 0) {
      const dirtyTrackSet = new Set(dirty.dirtyTrackIds);
      for (const playlist of Object.values(snapshot.playlists)) {
        if (playlist.visibility !== 'public' || !playlist.shareId) continue;
        if (playlist.items.some((entry) => dirtyTrackSet.has(entry.trackId))) {
          playlistsToPublish.add(playlist.id);
        }
      }
    }

    const activeShareIdsBeingWritten = new Set<string>();
    for (const playlistId of playlistsToPublish) {
      const view = store.buildPublicPlaylistView(
        playlistId,
        resolvedDisplayName,
      );
      if (!view) continue;
      activeShareIdsBeingWritten.add(view.shareId);
      ops.push({
        kind: 'set',
        ref: publicCol.doc(view.shareId),
        data: stripUndefinedDeep({
          ...view,
          ownerId: uid,
          playlistId,
        }),
      });
    }

    for (const retiredShareId of dirty.retiredShareIds) {
      if (!retiredShareId || activeShareIdsBeingWritten.has(retiredShareId)) {
        continue;
      }
      ops.push({
        kind: 'delete',
        ref: publicCol.doc(retiredShareId),
      });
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

  async getPublicPlaylist(shareId: string): Promise<PublicPlaylistView | null> {
    const trimmed = shareId.trim();
    if (!trimmed || trimmed.length > 64 || !/^[A-Za-z0-9_-]+$/.test(trimmed)) {
      return null;
    }
    const snap = await this.db.collection('public_playlists').doc(trimmed).get();
    if (!snap.exists) return null;
    const raw = snap.data() as Record<string, unknown> | undefined;
    if (!raw) return null;

    // Strip internal owner/playlist identifiers before returning publicly
    const sanitized = { ...raw };
    delete sanitized.ownerId;
    delete sanitized.playlistId;
    return sanitized as unknown as PublicPlaylistView;
  }

  async saveOAuthState(
    state: string,
    uid: string,
    expiresAtMs: number,
    codeVerifier?: string,
  ): Promise<void> {
    await this.db
      .collection('server_oauth_states')
      .doc(state)
      .set(
        stripUndefinedDeep({
          uid,
          expiresAtMs,
          ...(codeVerifier ? { codeVerifier } : {}),
          updatedAt: new Date().toISOString(),
        }),
      );
  }

  async consumeOAuthStateDetail(
    state: string,
  ): Promise<ConsumedOAuthState | null> {
    if (!state) return null;
    const ref = this.db.collection('server_oauth_states').doc(state);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.delete();
    const data = snap.data() as
      | { uid?: string; expiresAtMs?: number; codeVerifier?: string }
      | undefined;
    if (
      !data?.uid ||
      typeof data.expiresAtMs !== 'number' ||
      data.expiresAtMs < Date.now()
    ) {
      return null;
    }
    return {
      uid: data.uid,
      ...(typeof data.codeVerifier === 'string' && data.codeVerifier
        ? { codeVerifier: data.codeVerifier }
        : {}),
    };
  }

  async consumeOAuthState(state: string): Promise<string | null> {
    const detail = await this.consumeOAuthStateDetail(state);
    return detail?.uid ?? null;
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
