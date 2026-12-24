import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  isSignInWithEmailLink,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getFirestore,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps()[0] ?? initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const PENDING_EMAIL_STORAGE_KEY = 'seiri.pendingSignInEmail';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const u = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
      isAnonymous: u?.isAnonymous,
      tenantId: u?.tenantId,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getPendingSignInEmail(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem(PENDING_EMAIL_STORAGE_KEY);
    return saved?.trim() || null;
  } catch {
    return null;
  }
}

export function clearPendingSignInEmail(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PENDING_EMAIL_STORAGE_KEY);
  } catch {
    // ignore storage failures
  }
}

function getEmailContinueUrl(): string {
  if (typeof window === 'undefined') return 'http://localhost:5173/';
  const url = new URL(
    window.location.origin + (window.location.pathname || '/'),
  );
  if (url.hostname === '127.0.0.1') {
    url.hostname = 'localhost';
  }
  return url.toString();
}

export async function sendEmailLoginLink(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('Please enter a valid email address.');
  }

  await sendSignInLinkToEmail(auth, normalized, {
    url: getEmailContinueUrl(),
    handleCodeInApp: true,
  });

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PENDING_EMAIL_STORAGE_KEY, normalized);
    } catch {
      // ignore storage failures
    }
  }
  return normalized;
}

export function isCurrentUrlEmailSignInLink(): boolean {
  if (typeof window === 'undefined') return false;
  return isSignInWithEmailLink(auth, window.location.href);
}

export async function completeEmailLinkSignIn(email: string): Promise<User> {
  if (typeof window === 'undefined') {
    throw new Error('Email link sign-in requires a browser environment.');
  }
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new Error('Please enter the email address that received this link.');
  }
  const result = await signInWithEmailLink(
    auth,
    normalized,
    window.location.href,
  );
  clearPendingSignInEmail();

  // Remove Firebase email-link query params from the address bar
  const cleanUrl = new URL(window.location.href);
  for (const key of ['apiKey', 'oobCode', 'mode', 'lang', 'continueUrl']) {
    cleanUrl.searchParams.delete(key);
  }
  window.history.replaceState(
    {},
    document.title,
    cleanUrl.pathname + cleanUrl.search,
  );

  return result.user;
}

export function formatFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/expired-action-code':
      return 'This sign-in link has expired. Request a fresh link below.';
    case 'auth/invalid-action-code':
      return 'This sign-in link is invalid or has already been used. Request a fresh link below.';
    case 'auth/too-many-requests':
      return 'Too many sign-in link requests. Please wait a minute before trying again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for email sign-in links yet. Try reloading in a moment.';
    default:
      return err instanceof Error ? err.message : 'Email sign-in failed.';
  }
}

export async function signOutFirebase(): Promise<void> {
  clearPendingSignInEmail();
  await signOut(auth);
}

export async function getFirebaseIdToken(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
}

export async function syncUserProfileToFirestore(user: User): Promise<void> {
  const now = new Date().toISOString();
  const profilePath = `users/${user.uid}`;
  const profileRef = doc(db, 'users', user.uid);
  let createdAt = now;
  try {
    const existing = await getDoc(profileRef);
    if (existing.exists()) {
      const existingCreated = existing.data()?.createdAt;
      if (typeof existingCreated === 'string' && existingCreated.length >= 10) {
        createdAt = existingCreated;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, profilePath);
  }

  const displayName = (
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    'Seiri User'
  ).slice(0, 120);

  try {
    await setDoc(profileRef, {
      uid: user.uid,
      displayName,
      photoURL: user.photoURL ?? null,
      createdAt,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }

  if (user.email) {
    const privatePath = `users_private/${user.uid}`;
    const privateRef = doc(db, 'users_private', user.uid);
    try {
      await setDoc(privateRef, {
        uid: user.uid,
        email: user.email,
        updatedAt: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, privatePath);
    }
  }
}

export { onAuthStateChanged, type User };
