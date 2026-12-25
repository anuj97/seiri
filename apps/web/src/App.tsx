import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SpotifyApi } from '@spotify/web-api-ts-sdk';
import {
  Cloud,
  Database,
  Disc3,
  Download,
  Plus,
} from 'lucide-react';
import { YouTubeIcon } from './components/YouTubeIcon';
import { TidalIcon } from './components/TidalIcon';
import { AppleMusicIcon } from './components/AppleMusicIcon';
import {
  auth,
  clearPendingSignInEmail,
  completeEmailLinkSignIn,
  formatFirebaseAuthError,
  getFirebaseIdToken,
  getPendingSignInEmail,
  isCurrentUrlEmailSignInLink,
  onAuthStateChanged,
  sendEmailLoginLink,
  signOutFirebase,
  syncUserProfileToFirestore,
  type User as FirebaseAuthUser,
} from './lib/firebase';
import {
  authenticateWithSdk,
  consumeOAuthErrorFromUrl,
  createSpotifySdk,
  getOAuthCodeFromUrl,
  hasCachedSpotifySession,
  signOutSpotifySdk,
} from './lib/spotifyClient';
import {
  getStoredClientId,
  isValidSpotifyClientId,
} from './lib/spotifyConfig';
import {
  consumeTidalOAuthErrorFromUrl,
  createTidalApiClient,
  finalizeTidalLoginOnce,
  getTidalOAuthCallbackQuery,
  hasCachedTidalSession,
  signOutTidal,
  startTidalLogin,
} from './lib/tidalClient';
import {
  getStoredTidalClientId,
  isValidTidalClientId,
  parseTidalTrackId,
} from './lib/tidalConfig';
import type { HydratedTidalTrack } from './lib/tidalJsonApi';
import { TidalPlaylistService } from './lib/tidalService';
import {
  authorizeAppleMusic,
  getCachedAppleMusicSession,
  signOutAppleMusic,
} from './lib/appleMusicClient';
import { parseAppleMusicTrackId } from './lib/appleMusicConfig';
import {
  AppleMusicPlaylistService,
  type HydratedAppleMusicTrack,
} from './lib/appleMusicService';
import { SpotifyPlaylistService } from './lib/playlistService';
import {
  seiriApi,
  setAuthTokenProvider,
  type ServerAuthConfig,
} from './lib/seiriApiClient';
import {
  formatDuration,
  formatSpotifyError,
  reorderArray,
  sanitizeFilename,
  triggerTextDownload,
} from './lib/playlistUtils';
import type {
  AppleMusicPlaylistSummary,
  AppleMusicUserProfile,
  CanonicalTrack,
  CanonicalTrackInput,
  CreateLocalPlaylistInput,
  HydratedLocalPlaylist,
  LocalPlaylistSummary,
  PlaylistSummary,
  PublicPlaylistView as PublicPlaylistData,
  QuotaStatus,
  RemoteSpotifyTrackSnapshot,
  SearchTrackResult,
  SyncDirection,
  SyncProvider,
  TidalPlaylistSummary,
  TidalUserProfile,
  ToastMessage,
  UserProfile,
  YouTubeAuthStatus,
  YouTubePlaylistSummary,
} from './types/playlist';
import { TopBar, type AccountUserSummary } from './components/TopBar';
import { LandingPage } from './components/LandingPage';
import { PublicPlaylistView } from './components/PublicPlaylistView';
import { PlaylistSidebar } from './components/PlaylistSidebar';
import { PlaylistHeader } from './components/PlaylistHeader';
import { TrackTable } from './components/TrackTable';
import { AddTracksDrawer } from './components/AddTracksDrawer';
import { PlaylistFormModal } from './components/PlaylistFormModal';
import { DedupeModal } from './components/DedupeModal';
import { TransferTracksModal } from './components/TransferTracksModal';
import { ConfirmModal } from './components/ConfirmModal';
import { ToastStack } from './components/ToastStack';
import { ProviderConnectModal } from './components/ProviderConnectModal';
import { ImportPlaylistsModal } from './components/ImportPlaylistsModal';
import { YouTubeSyncModal } from './components/YouTubeSyncModal';
import { SpotifySyncModal } from './components/SpotifySyncModal';
import { TidalSyncModal } from './components/TidalSyncModal';
import { AppleMusicSyncModal } from './components/AppleMusicSyncModal';
import { PinTrackBindingModal } from './components/PinTrackBindingModal';

const APPLE_MUSIC_SESSION_FLAG = 'seiri.appleMusic.wasConnected';

function parsePublicShareIdFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/p\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function consumeYouTubeCallbackParams(): {
  connected: boolean;
  error: string | null;
} {
  if (typeof window === 'undefined') return { connected: false, error: null };
  const url = new URL(window.location.href);
  const connected = url.searchParams.get('yt_connected') === '1';
  const error = url.searchParams.get('yt_error');
  if (connected || error) {
    url.searchParams.delete('yt_connected');
    url.searchParams.delete('yt_error');
    window.history.replaceState({}, document.title, url.pathname + url.search);
  }
  return { connected, error };
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function buildLocalExportCsv(playlist: HydratedLocalPlaylist): string {
  const header = [
    'Position',
    'Title',
    'Artists',
    'Album',
    'Duration',
    'ISRC',
    'Spotify URI',
    'YouTube URL',
    'TIDAL URL',
    'Apple Music URL',
    'Added At',
  ];
  const rows = playlist.hydratedItems.map((entry) => [
    String(entry.position + 1),
    entry.track.title,
    entry.track.artists.join('; '),
    entry.track.album,
    formatDuration(entry.track.durationMs),
    entry.track.isrc ?? '',
    entry.track.spotify?.uri ?? '',
    entry.track.youtube?.externalUrl ?? '',
    entry.track.tidal?.externalUrl ?? '',
    entry.track.appleMusic?.externalUrl ?? '',
    entry.addedAt,
  ]);
  return [header, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
}

export function App() {
  // Hosted Firebase Auth & Storage Mode State
  const [serverAuthConfig, setServerAuthConfig] =
    useState<ServerAuthConfig | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseAuthUser | null>(
    null,
  );
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [emailLinkSentTo, setEmailLinkSentTo] = useState<string | null>(null);
  const [needsEmailConfirmation, setNeedsEmailConfirmation] = useState(false);
  const [authBannerError, setAuthBannerError] = useState<string | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  // Public Shared Playlist Route (/p/:shareId)
  const [publicShareId, setPublicShareId] = useState<string | null>(() =>
    parsePublicShareIdFromLocation(),
  );
  const [publicPlaylist, setPublicPlaylist] =
    useState<PublicPlaylistData | null>(null);
  const [isLoadingPublicPlaylist, setIsLoadingPublicPlaylist] = useState(() =>
    Boolean(parsePublicShareIdFromLocation()),
  );
  const [publicPlaylistError, setPublicPlaylistError] = useState<string | null>(
    null,
  );
  const [isCloningPublic, setIsCloningPublic] = useState(false);

  // Local Canonical Library State (Source of Truth)
  const [playlists, setPlaylists] = useState<LocalPlaylistSummary[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    null,
  );
  const [activePlaylist, setActivePlaylist] =
    useState<HydratedLocalPlaylist | null>(null);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(true);
  const [isLoadingActive, setIsLoadingActive] = useState(false);
  const [isMutating, setIsMutating] = useState(false);

  // Selection state
  const [selectedEntryIds, setSelectedEntryIds] = useState<Set<string>>(
    new Set(),
  );
  const lastSelectedRef = useRef<string | null>(null);
  const loadReqIdRef = useRef(0);

  // Spotify Connection State
  const [spotifySdk, setSpotifySdk] = useState<SpotifyApi | null>(null);
  const [spotifyService, setSpotifyService] =
    useState<SpotifyPlaylistService | null>(null);
  const [spotifyUser, setSpotifyUser] = useState<UserProfile | null>(null);
  const [isConnectingSpotify, setIsConnectingSpotify] = useState(false);
  const [remoteSpotifyPlaylists, setRemoteSpotifyPlaylists] = useState<
    PlaylistSummary[]
  >([]);

  // YouTube Official API Connection State
  const [youtubeAuth, setYoutubeAuth] = useState<YouTubeAuthStatus | null>(
    null,
  );
  const [quotaStatus, setQuotaStatus] = useState<QuotaStatus | null>(null);
  const [isConnectingYouTube, setIsConnectingYouTube] = useState(false);
  const [remoteYouTubePlaylists, setRemoteYouTubePlaylists] = useState<
    YouTubePlaylistSummary[]
  >([]);

  // TIDAL Connection State
  const [tidalService, setTidalService] = useState<TidalPlaylistService | null>(
    null,
  );
  const [tidalUser, setTidalUser] = useState<TidalUserProfile | null>(null);
  const [isConnectingTidal, setIsConnectingTidal] = useState(false);
  const [remoteTidalPlaylists, setRemoteTidalPlaylists] = useState<
    TidalPlaylistSummary[]
  >([]);

  // Apple Music Connection State
  const [appleMusicService, setAppleMusicService] =
    useState<AppleMusicPlaylistService | null>(null);
  const [appleMusicUser, setAppleMusicUser] =
    useState<AppleMusicUserProfile | null>(null);
  const [isConnectingAppleMusic, setIsConnectingAppleMusic] = useState(false);
  const [remoteAppleMusicPlaylists, setRemoteAppleMusicPlaylists] = useState<
    AppleMusicPlaylistSummary[]
  >([]);

  // Modals & Drawers
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [connectModal, setConnectModal] = useState<'youtube' | null>(null);
  const [importModal, setImportModal] = useState<SyncProvider | null>(null);
  const [isLoadingRemoteList, setIsLoadingRemoteList] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);

  const [addTracksOpen, setAddTracksOpen] = useState(false);
  const [playlistModal, setPlaylistModal] = useState<'create' | 'edit' | null>(
    null,
  );
  const [dedupeModalOpen, setDedupeModalOpen] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [pinTrackTarget, setPinTrackTarget] = useState<CanonicalTrack | null>(
    null,
  );

  const [youtubeSyncModal, setYoutubeSyncModal] = useState<{
    open: boolean;
    direction: SyncDirection;
  }>({ open: false, direction: 'push' });
  const [spotifySyncModal, setSpotifySyncModal] = useState<{
    open: boolean;
    direction: SyncDirection;
  }>({ open: false, direction: 'push' });
  const [tidalSyncModal, setTidalSyncModal] = useState<{
    open: boolean;
    direction: SyncDirection;
  }>({ open: false, direction: 'push' });
  const [appleMusicSyncModal, setAppleMusicSyncModal] = useState<{
    open: boolean;
    direction: SyncDirection;
  }>({ open: false, direction: 'push' });

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback(
    (kind: ToastMessage['kind'], title: string, detail?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, detail }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4800);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const authRequired = serverAuthConfig?.authRequired ?? false;
  const storageMode = serverAuthConfig?.storageMode ?? 'local';
  const accountUser: AccountUserSummary | null = useMemo(() => {
    if (!firebaseUser) return null;
    return {
      uid: firebaseUser.uid,
      displayName:
        firebaseUser.displayName?.trim() ||
        firebaseUser.email?.split('@')[0] ||
        'Seiri User',
      email: firebaseUser.email,
      photoURL: firebaseUser.photoURL,
    };
  }, [firebaseUser]);

  const focusEmailSignIn = useCallback(() => {
    emailInputRef.current?.focus();
    emailInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const handleSendEmailLink = useCallback(
    async (email: string) => {
      setIsSigningIn(true);
      setAuthBannerError(null);
      try {
        const sentEmail = await sendEmailLoginLink(email);
        setEmailLinkSentTo(sentEmail);
        setNeedsEmailConfirmation(false);
        pushToast(
          'success',
          'Login link sent',
          `Check ${sentEmail} for your one-time sign-in link.`,
        );
      } catch (err) {
        const message = formatFirebaseAuthError(err);
        setAuthBannerError(message);
        pushToast('error', 'Could not send login link', message);
      } finally {
        setIsSigningIn(false);
      }
    },
    [pushToast],
  );

  const handleConfirmEmailLink = useCallback(
    async (email: string) => {
      setIsSigningIn(true);
      setAuthBannerError(null);
      try {
        const user = await completeEmailLinkSignIn(email);
        setAuthTokenProvider(getFirebaseIdToken);
        setFirebaseUser(user);
        setNeedsEmailConfirmation(false);
        setEmailLinkSentTo(null);
        pushToast('success', 'Signed in', user.email ?? undefined);
      } catch (err) {
        const message = formatFirebaseAuthError(err);
        setAuthBannerError(message);
        pushToast('error', 'Sign-in link failed', message);
      } finally {
        setIsSigningIn(false);
      }
    },
    [pushToast],
  );

  const handleFirebaseSignOut = useCallback(async () => {
    try {
      await signOutFirebase();
      setAuthTokenProvider(null);
      setFirebaseUser(null);
      setEmailLinkSentTo(null);
      setNeedsEmailConfirmation(false);
      setAuthBannerError(null);
      setPlaylists([]);
      setSelectedPlaylistId(null);
      setActivePlaylist(null);
      setYoutubeAuth(null);
      setQuotaStatus(null);
      pushToast('info', 'Signed out');
    } catch (err) {
      pushToast(
        'error',
        'Sign-out failed',
        err instanceof Error ? err.message : undefined,
      );
    }
  }, [pushToast]);

  const runWhenSignedIn = useCallback(
    (action: () => void) => {
      if (!authRequired || firebaseUser) {
        action();
        return;
      }
      pushToast(
        'info',
        'Sign in with email first',
        'Enter your email address to receive a passwordless login link.',
      );
      focusEmailSignIn();
    },
    [authRequired, firebaseUser, focusEmailSignIn, pushToast],
  );

  const selectedSummary = useMemo(
    () => playlists.find((pl) => pl.id === selectedPlaylistId) ?? null,
    [playlists, selectedPlaylistId],
  );

  const exactDuplicateCount = useMemo(() => {
    if (!activePlaylist) return 0;
    const seen = new Set<string>();
    let dups = 0;
    for (const entry of activePlaylist.hydratedItems) {
      if (seen.has(entry.trackId)) dups += 1;
      else seen.add(entry.trackId);
    }
    return dups;
  }, [activePlaylist]);

  // ---- Load Local Library & Provider Status ----

  const refreshLocalLibrary = useCallback(
    async (preferredPlaylistId?: string | null) => {
      setIsLoadingLibrary(true);
      try {
        const list = await seiriApi.listLocalPlaylists();
        setPlaylists(list);
        setSelectedPlaylistId((current) => {
          const desired = preferredPlaylistId ?? current;
          if (desired && list.some((pl) => pl.id === desired)) {
            return desired;
          }
          return list[0]?.id ?? null;
        });
      } catch (err) {
        pushToast(
          'error',
          storageMode === 'firestore'
            ? 'Could not load cloud library'
            : 'Local API unavailable',
          err instanceof Error
            ? err.message
            : 'Make sure @seiri/api is running via `pnpm dev`.',
        );
      } finally {
        setIsLoadingLibrary(false);
      }
    },
    [pushToast, storageMode],
  );

  const loadActivePlaylist = useCallback(
    async (playlistId: string) => {
      const reqId = ++loadReqIdRef.current;
      setIsLoadingActive(true);
      setSelectedEntryIds(new Set());
      lastSelectedRef.current = null;
      try {
        const res = await seiriApi.getLocalPlaylist(playlistId);
        if (loadReqIdRef.current !== reqId) return;
        setActivePlaylist(res.playlist);
        setPlaylists((prev) =>
          prev.map((pl) => (pl.id === playlistId ? res.summary : pl)),
        );
      } catch (err) {
        if (loadReqIdRef.current !== reqId) return;
        pushToast(
          'error',
          'Could not load playlist',
          err instanceof Error ? err.message : undefined,
        );
      } finally {
        if (loadReqIdRef.current === reqId) setIsLoadingActive(false);
      }
    },
    [pushToast],
  );

  const refreshYouTubeStatus = useCallback(async () => {
    try {
      const [status, quota] = await Promise.all([
        seiriApi.getYouTubeAuthStatus(),
        seiriApi.getQuotaStatus(),
      ]);
      setYoutubeAuth(status);
      setQuotaStatus(quota);
    } catch {
      // API server may not be started yet or user is signed out
    }
  }, []);

  // Track Firebase Auth session, complete email login links, & fetch server auth config
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!active) return;
      setFirebaseUser(user);
      setAuthTokenProvider(user ? getFirebaseIdToken : null);
      setAuthReady(true);
      if (user) {
        setNeedsEmailConfirmation(false);
        setEmailLinkSentTo(null);
        void syncUserProfileToFirestore(user).catch((err) => {
          console.error('Could not sync user profile to Firestore:', err);
        });
      }
    });

    if (isCurrentUrlEmailSignInLink()) {
      const savedEmail = getPendingSignInEmail();
      if (savedEmail) {
        setIsSigningIn(true);
        void completeEmailLinkSignIn(savedEmail)
          .then((user) => {
            if (!active) return;
            setAuthTokenProvider(getFirebaseIdToken);
            setFirebaseUser(user);
            pushToast('success', 'Signed in', user.email ?? undefined);
          })
          .catch((err) => {
            if (!active) return;
            const message = formatFirebaseAuthError(err);
            setAuthBannerError(message);
            pushToast('error', 'Sign-in link failed', message);
          })
          .finally(() => {
            if (active) setIsSigningIn(false);
          });
      } else {
        setNeedsEmailConfirmation(true);
      }
    }

    void seiriApi.getAuthConfig().then((cfg) => {
      if (active) setServerAuthConfig(cfg);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [pushToast]);

  // Track browser navigation for /p/:shareId public share routes
  useEffect(() => {
    const onPopState = () => {
      setPublicShareId(parsePublicShareIdFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Fetch public shared playlist when on /p/:shareId
  useEffect(() => {
    if (!publicShareId) {
      setPublicPlaylist(null);
      setPublicPlaylistError(null);
      setIsLoadingPublicPlaylist(false);
      return;
    }
    let active = true;
    setIsLoadingPublicPlaylist(true);
    setPublicPlaylistError(null);
    void seiriApi
      .getPublicPlaylist(publicShareId)
      .then((data) => {
        if (!active) return;
        setPublicPlaylist(data);
        document.title = `${data.name} — Seiri`;
      })
      .catch((err) => {
        if (!active) return;
        setPublicPlaylist(null);
        setPublicPlaylistError(
          err instanceof Error
            ? err.message
            : 'Shared playlist not found or is private.',
        );
      })
      .finally(() => {
        if (active) setIsLoadingPublicPlaylist(false);
      });
    return () => {
      active = false;
    };
  }, [publicShareId]);

  // Load library once server auth config and Firebase auth state are resolved
  useEffect(() => {
    if (publicShareId) return;
    if (!serverAuthConfig) return;
    if (serverAuthConfig.authRequired) {
      if (!authReady) return;
      if (!firebaseUser) {
        setIsLoadingLibrary(false);
        return;
      }
    }
    void refreshLocalLibrary();
    void refreshYouTubeStatus();
  }, [
    publicShareId,
    serverAuthConfig,
    authReady,
    firebaseUser,
    refreshLocalLibrary,
    refreshYouTubeStatus,
  ]);

  // Bootstrap Spotify & YouTube OAuth callbacks on mount
  useEffect(() => {
    let active = true;

    const ytCallback = consumeYouTubeCallbackParams();
    if (ytCallback.connected) {
      pushToast('success', 'YouTube connected', 'Ready to import and sync playlists.');
    } else if (ytCallback.error) {
      pushToast('error', 'YouTube sign-in failed', ytCallback.error);
    }

    async function bootstrapSpotify() {
      const oauthError = consumeOAuthErrorFromUrl();
      if (oauthError) {
        if (active) {
          pushToast(
            'error',
            'Spotify sign-in failed',
            oauthError === 'access_denied'
              ? 'Spotify authorization was cancelled.'
              : oauthError,
          );
        }
        return;
      }

      const clientId = getStoredClientId();
      if (!clientId) return;

      const sdk = createSpotifySdk(clientId);
      const oauthCode = getOAuthCodeFromUrl();
      const hasSession = await hasCachedSpotifySession(sdk);
      if (!oauthCode && !hasSession) return;

      try {
        const authResult = await authenticateWithSdk(
          sdk,
          oauthCode ? `code:${oauthCode}` : 'cached-session',
        );
        if (!active || !authResult.authenticated) return;

        const service = new SpotifyPlaylistService(sdk);
        const profile = await service.getCurrentUser();
        if (!active) return;

        setSpotifySdk(sdk);
        setSpotifyService(service);
        setSpotifyUser(profile);
      } catch (err) {
        if (!active) return;
        signOutSpotifySdk(sdk);
        if (oauthCode) {
          pushToast(
            'error',
            'Spotify sign-in failed',
            err instanceof Error ? err.message : 'Spotify session expired.',
          );
        }
      }
    }

    void bootstrapSpotify();

    async function bootstrapTidal() {
      const oauthError = consumeTidalOAuthErrorFromUrl();
      if (oauthError) {
        if (active) {
          pushToast(
            'error',
            'TIDAL sign-in failed',
            oauthError === 'access_denied'
              ? 'TIDAL authorization was cancelled.'
              : oauthError,
          );
        }
        return;
      }

      const clientId = getStoredTidalClientId();
      if (!clientId) return;

      const callbackQuery = getTidalOAuthCallbackQuery();
      try {
        if (callbackQuery) {
          await finalizeTidalLoginOnce(clientId, callbackQuery);
        } else {
          const hasSession = await hasCachedTidalSession(clientId);
          if (!hasSession) return;
        }

        const service = new TidalPlaylistService(createTidalApiClient());
        const profile = await service.getCurrentUser();
        if (!active) return;

        setTidalService(service);
        setTidalUser(profile);
        if (callbackQuery) {
          pushToast(
            'success',
            'TIDAL connected',
            `Signed in as ${profile.username} (${profile.countryCode}).`,
          );
        }
      } catch (err) {
        if (!active) return;
        signOutTidal();
        const message =
          err instanceof Error ? err.message : 'TIDAL session expired.';
        if (callbackQuery) {
          pushToast('error', 'TIDAL sign-in failed', message);
        }
      }
    }

    void bootstrapTidal();

    async function bootstrapAppleMusic() {
      if (typeof window === 'undefined') return;
      if (window.localStorage.getItem(APPLE_MUSIC_SESSION_FLAG) !== '1') return;
      try {
        const tokenRes = await seiriApi.getAppleMusicDeveloperToken();
        if (!active || !tokenRes.configured || !tokenRes.developerToken) return;
        const session = await getCachedAppleMusicSession(tokenRes.developerToken);
        if (!active || !session) return;
        const service = new AppleMusicPlaylistService(session);
        const profile = await service.getCurrentUser();
        if (!active) return;
        setAppleMusicService(service);
        setAppleMusicUser(profile);
      } catch {
        // Ignore silent Apple Music session restore failures
      }
    }

    void bootstrapAppleMusic();

    return () => {
      active = false;
    };
  }, [refreshLocalLibrary, refreshYouTubeStatus, pushToast]);

  useEffect(() => {
    if (!selectedPlaylistId) {
      setActivePlaylist(null);
      return;
    }
    void loadActivePlaylist(selectedPlaylistId);
  }, [selectedPlaylistId, loadActivePlaylist]);

  // ---- Provider Connect / Disconnect ----

  const handleConnectSpotify = async () => {
    if (isConnectingSpotify) return;
    const clientId = getStoredClientId();
    if (!isValidSpotifyClientId(clientId)) {
      pushToast(
        'info',
        'Spotify isn’t connected yet',
        'Spotify integration is not configured on this Seiri instance yet.',
      );
      return;
    }

    setIsConnectingSpotify(true);
    try {
      const sdk = createSpotifySdk(clientId);
      const result = await authenticateWithSdk(sdk, 'manual-connect');
      if (result.authenticated) {
        const service = new SpotifyPlaylistService(sdk);
        const profile = await service.getCurrentUser();
        setSpotifySdk(sdk);
        setSpotifyService(service);
        setSpotifyUser(profile);
        pushToast('success', 'Spotify connected', `Signed in as ${profile.display_name}.`);
      }
    } catch (err) {
      pushToast(
        'error',
        'Spotify connection failed',
        err instanceof Error ? err.message : 'Spotify authorization failed.',
      );
    } finally {
      setIsConnectingSpotify(false);
    }
  };

  const handleDisconnectSpotify = () => {
    if (spotifySdk) signOutSpotifySdk(spotifySdk);
    setSpotifySdk(null);
    setSpotifyService(null);
    setSpotifyUser(null);
    setRemoteSpotifyPlaylists([]);
    pushToast('info', 'Spotify disconnected', 'Your local playlists remain intact.');
  };

  const handleConnectYouTube = async () => {
    setIsConnectingYouTube(true);
    try {
      const { url } = await seiriApi.getYouTubeAuthUrl();
      window.location.href = url;
    } catch (err) {
      pushToast(
        'error',
        'Could not start Google OAuth',
        err instanceof Error ? err.message : undefined,
      );
      setIsConnectingYouTube(false);
    }
  };

  const handleDisconnectYouTube = async () => {
    try {
      await seiriApi.disconnectYouTube();
      setRemoteYouTubePlaylists([]);
      await refreshYouTubeStatus();
      pushToast('info', 'YouTube disconnected', 'Your local playlists remain intact.');
    } catch (err) {
      pushToast(
        'error',
        'Disconnect failed',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handleConnectTidal = async () => {
    if (isConnectingTidal) return;
    const clientId = getStoredTidalClientId();
    if (!isValidTidalClientId(clientId)) {
      pushToast(
        'info',
        'TIDAL isn’t connected yet',
        'TIDAL integration is not configured on this Seiri instance yet.',
      );
      return;
    }

    setIsConnectingTidal(true);
    try {
      const authUrl = await startTidalLogin(clientId);
      window.location.href = authUrl;
    } catch (err) {
      pushToast(
        'error',
        'TIDAL connection failed',
        err instanceof Error ? err.message : 'TIDAL authorization failed.',
      );
      setIsConnectingTidal(false);
    }
  };

  const handleDisconnectTidal = () => {
    signOutTidal();
    setTidalService(null);
    setTidalUser(null);
    setRemoteTidalPlaylists([]);
    pushToast(
      'info',
      'TIDAL disconnected',
      'Your local playlists remain intact.',
    );
  };

  const handleConnectAppleMusic = async () => {
    if (isConnectingAppleMusic) return;
    setIsConnectingAppleMusic(true);
    try {
      const tokenRes = await seiriApi.getAppleMusicDeveloperToken();
      if (!tokenRes.configured || !tokenRes.developerToken) {
        pushToast(
          'info',
          'Apple Music isn’t connected yet',
          'Apple Music isn’t configured on this Seiri instance yet.',
        );
        return;
      }

      const session = await authorizeAppleMusic(tokenRes.developerToken);
      const service = new AppleMusicPlaylistService(session);
      const profile = await service.getCurrentUser();
      try {
        window.localStorage.setItem(APPLE_MUSIC_SESSION_FLAG, '1');
      } catch {
        // ignore storage errors
      }
      setAppleMusicService(service);
      setAppleMusicUser(profile);
      pushToast(
        'success',
        'Apple Music connected',
        `Storefront ${profile.storefront.toUpperCase()} ready to import & sync.`,
      );
    } catch (err) {
      pushToast(
        'error',
        'Apple Music connection failed',
        err instanceof Error
          ? err.message
          : 'Apple Music authorization failed.',
      );
    } finally {
      setIsConnectingAppleMusic(false);
    }
  };

  const handleDisconnectAppleMusic = async () => {
    await signOutAppleMusic();
    try {
      window.localStorage.removeItem(APPLE_MUSIC_SESSION_FLAG);
    } catch {
      // ignore storage errors
    }
    setAppleMusicService(null);
    setAppleMusicUser(null);
    setRemoteAppleMusicPlaylists([]);
    pushToast(
      'info',
      'Apple Music disconnected',
      'Your local playlists remain intact.',
    );
  };

  // ---- Import Modals ----

  const openImportSpotify = async () => {
    if (!spotifyService) {
      await handleConnectSpotify();
      return;
    }
    setImportModal('spotify');
    setIsLoadingRemoteList(true);
    try {
      const list = await spotifyService.getAllPlaylists();
      setRemoteSpotifyPlaylists(list);
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsLoadingRemoteList(false);
    }
  };

  const openImportYouTube = async () => {
    if (!youtubeAuth?.connected) {
      setConnectModal('youtube');
      return;
    }
    setImportModal('youtube');
    setIsLoadingRemoteList(true);
    try {
      const res = await seiriApi.listYouTubePlaylists();
      setRemoteYouTubePlaylists(res.playlists);
      setQuotaStatus(res.quotaStatus);
    } catch (err) {
      pushToast(
        'error',
        'Could not load YouTube playlists',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsLoadingRemoteList(false);
    }
  };

  const openImportTidal = async () => {
    if (!tidalService || !tidalUser) {
      await handleConnectTidal();
      return;
    }
    setImportModal('tidal');
    setIsLoadingRemoteList(true);
    try {
      const list = await tidalService.getAllPlaylists(tidalUser.countryCode);
      setRemoteTidalPlaylists(list);
    } catch (err) {
      pushToast(
        'error',
        'Could not load TIDAL playlists',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsLoadingRemoteList(false);
    }
  };

  const openImportAppleMusic = async () => {
    if (!appleMusicService || !appleMusicUser) {
      await handleConnectAppleMusic();
      return;
    }
    setImportModal('apple-music');
    setIsLoadingRemoteList(true);
    try {
      const list = await appleMusicService.getAllPlaylists();
      setRemoteAppleMusicPlaylists(list);
    } catch (err) {
      pushToast(
        'error',
        'Could not load Apple Music playlists',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsLoadingRemoteList(false);
    }
  };

  const handleImportSpotifyPlaylist = async (
    pl: PlaylistSummary,
    linkToActiveLocal: boolean,
  ) => {
    if (!spotifyService) return;
    setImportingId(pl.id);
    try {
      const tracksRes = await spotifyService.getPlaylistTracks(pl.id);
      const snapshots: RemoteSpotifyTrackSnapshot[] = tracksRes.items
        .filter((item) => !item.isLocal)
        .map((item) => ({
          uri: item.uri,
          id: item.id,
          title: item.name,
          artists: item.artists,
          album: item.albumName,
          durationMs: item.durationMs,
          artworkUrl: item.albumImage,
          explicit: item.explicit,
          isrc: item.isrc ?? null,
          releaseDate: item.releaseDate,
          addedAt: item.addedAt,
          externalUrl: item.externalUrl,
        }));

      const res = await seiriApi.importSpotifyPlaylist({
        spotifyPlaylistId: pl.id,
        uri: pl.uri,
        name: pl.name,
        description: pl.description,
        isPublic: pl.public,
        canEdit: pl.canEdit,
        snapshotId: tracksRes.snapshotId || pl.snapshotId,
        coverImageUrl: pl.images[0]?.url ?? null,
        externalUrl: pl.externalUrl,
        tracks: snapshots,
        linkToLocalPlaylistId:
          linkToActiveLocal && activePlaylist ? activePlaylist.id : undefined,
      });

      await refreshLocalLibrary(res.playlist.id);
      setActivePlaylist(res.playlist);
      setImportModal(null);
      pushToast(
        'success',
        linkToActiveLocal ? 'Spotify playlist linked' : 'Imported from Spotify',
        `“${res.playlist.name}” (${res.playlist.hydratedItems.length} tracks) is saved locally.`,
      );
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setImportingId(null);
    }
  };

  const handleImportYouTubePlaylist = async (
    ytPl: YouTubePlaylistSummary,
    linkToActiveLocal: boolean,
  ) => {
    setImportingId(ytPl.id);
    try {
      const res = await seiriApi.importYouTubePlaylist({
        youtubePlaylistId: ytPl.id,
        linkToLocalPlaylistId:
          linkToActiveLocal && activePlaylist ? activePlaylist.id : undefined,
      });

      await refreshLocalLibrary(res.playlist.id);
      setActivePlaylist(res.playlist);
      await refreshYouTubeStatus();
      setImportModal(null);
      pushToast(
        'success',
        linkToActiveLocal ? 'YouTube playlist linked' : 'Imported from YouTube',
        linkToActiveLocal
          ? `Linked “${ytPl.title}” — cross-matched ${res.crossLinkedCount} tracks with 0 search quota.`
          : `Imported “${res.playlist.name}” (${res.playlist.hydratedItems.length} videos) into Local.`,
      );
    } catch (err) {
      pushToast(
        'error',
        'YouTube import failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setImportingId(null);
    }
  };

  const handleImportTidalPlaylist = async (
    tdPl: TidalPlaylistSummary,
    linkToActiveLocal: boolean,
  ) => {
    if (!tidalService || !tidalUser) return;
    setImportingId(tdPl.id);
    try {
      const tracks = await tidalService.getPlaylistTracks(
        tdPl.id,
        tidalUser.countryCode,
      );

      const res = await seiriApi.importTidalPlaylist({
        tidalPlaylistId: tdPl.id,
        name: tdPl.name,
        description: tdPl.description,
        accessType: tdPl.accessType,
        lastModifiedAt: tdPl.lastModifiedAt,
        coverImageUrl: tdPl.coverImageUrl,
        externalUrl: tdPl.externalUrl,
        tracks,
        linkToLocalPlaylistId:
          linkToActiveLocal && activePlaylist ? activePlaylist.id : undefined,
      });

      await refreshLocalLibrary(res.playlist.id);
      setActivePlaylist(res.playlist);
      setImportModal(null);
      pushToast(
        'success',
        linkToActiveLocal ? 'TIDAL playlist linked' : 'Imported from TIDAL',
        linkToActiveLocal
          ? `Linked “${tdPl.name}” — cross-matched ${res.crossLinkedCount} tracks via ISRC & metadata.`
          : `“${res.playlist.name}” (${res.playlist.hydratedItems.length} tracks) is saved locally.`,
      );
    } catch (err) {
      pushToast(
        'error',
        'TIDAL import failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setImportingId(null);
    }
  };

  const handleImportAppleMusicPlaylist = async (
    amPl: AppleMusicPlaylistSummary,
    linkToActiveLocal: boolean,
  ) => {
    if (!appleMusicService || !appleMusicUser) return;
    setImportingId(amPl.id);
    try {
      const tracks = await appleMusicService.getPlaylistTracks(amPl.id);

      const res = await seiriApi.importAppleMusicPlaylist({
        appleMusicPlaylistId: amPl.id,
        globalId: amPl.globalId,
        name: amPl.name,
        description: amPl.description,
        canEdit: amPl.canEdit,
        createdBySeiri: false,
        isPublic: amPl.isPublic,
        storefront: appleMusicUser.storefront,
        lastModifiedAt: amPl.lastModifiedAt,
        coverImageUrl: amPl.coverImageUrl,
        externalUrl: amPl.externalUrl,
        tracks,
        linkToLocalPlaylistId:
          linkToActiveLocal && activePlaylist ? activePlaylist.id : undefined,
      });

      await refreshLocalLibrary(res.playlist.id);
      setActivePlaylist(res.playlist);
      setImportModal(null);
      pushToast(
        'success',
        linkToActiveLocal
          ? 'Apple Music playlist linked'
          : 'Imported from Apple Music',
        linkToActiveLocal
          ? `Linked “${amPl.name}” — cross-matched ${res.crossLinkedCount} tracks via ISRC & metadata.`
          : `“${res.playlist.name}” (${res.playlist.hydratedItems.length} tracks) is saved locally.`,
      );
    } catch (err) {
      pushToast(
        'error',
        'Apple Music import failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setImportingId(null);
    }
  };

  // ---- Open Sync Modals ----

  const handleOpenSpotifySync = async (direction: SyncDirection) => {
    if (!spotifyService || !spotifyUser) {
      await handleConnectSpotify();
      return;
    }
    try {
      const list = await spotifyService.getAllPlaylists();
      setRemoteSpotifyPlaylists(list);
      setSpotifySyncModal({ open: true, direction });
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    }
  };

  const handleOpenYouTubeSync = async (direction: SyncDirection) => {
    if (!youtubeAuth?.connected) {
      setConnectModal('youtube');
      return;
    }
    try {
      const res = await seiriApi.listYouTubePlaylists();
      setRemoteYouTubePlaylists(res.playlists);
      setQuotaStatus(res.quotaStatus);
      setYoutubeSyncModal({ open: true, direction });
    } catch (err) {
      pushToast(
        'error',
        'Could not fetch YouTube playlists',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handleOpenTidalSync = async (direction: SyncDirection) => {
    if (!tidalService || !tidalUser) {
      await handleConnectTidal();
      return;
    }
    try {
      const list = await tidalService.getAllPlaylists(tidalUser.countryCode);
      setRemoteTidalPlaylists(list);
      setTidalSyncModal({ open: true, direction });
    } catch (err) {
      pushToast(
        'error',
        'Could not fetch TIDAL playlists',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handleOpenAppleMusicSync = async (direction: SyncDirection) => {
    if (!appleMusicService || !appleMusicUser) {
      await handleConnectAppleMusic();
      return;
    }
    try {
      const list = await appleMusicService.getAllPlaylists();
      setRemoteAppleMusicPlaylists(list);
      setAppleMusicSyncModal({ open: true, direction });
    } catch (err) {
      pushToast(
        'error',
        'Could not fetch Apple Music playlists',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  // ---- Local Playlist CRUD ----

  const applyPlaylistMutationResult = (res: {
    playlist: HydratedLocalPlaylist;
    summary: LocalPlaylistSummary;
  }) => {
    setActivePlaylist(res.playlist);
    setPlaylists((prev) => {
      const exists = prev.some((p) => p.id === res.summary.id);
      if (exists) {
        return prev.map((p) => (p.id === res.summary.id ? res.summary : p));
      }
      return [res.summary, ...prev];
    });
  };

  const handleSavePlaylistForm = async (values: CreateLocalPlaylistInput) => {
    setIsMutating(true);
    try {
      if (playlistModal === 'create') {
        const res = await seiriApi.createLocalPlaylist(values);
        applyPlaylistMutationResult(res);
        setSelectedPlaylistId(res.playlist.id);
        setPlaylistModal(null);
        pushToast('success', 'Local playlist created', `“${res.playlist.name}”`);
      } else if (playlistModal === 'edit' && activePlaylist) {
        const res = await seiriApi.updateLocalPlaylist(activePlaylist.id, values);
        applyPlaylistMutationResult(res);
        setPlaylistModal(null);
        pushToast('success', 'Local playlist updated');
      }
    } catch (err) {
      pushToast(
        'error',
        'Save failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleTogglePlaylistVisibility = async (
    nextVisibility: 'private' | 'public',
  ) => {
    if (!activePlaylist || activePlaylist.visibility === nextVisibility) return;
    setIsMutating(true);
    try {
      const res = await seiriApi.updateLocalPlaylist(activePlaylist.id, {
        visibility: nextVisibility,
      });
      applyPlaylistMutationResult(res);
      pushToast(
        'success',
        nextVisibility === 'public'
          ? 'Playlist is now public'
          : 'Playlist is now private',
        nextVisibility === 'public'
          ? 'Anyone with the share link can view this playlist.'
          : 'The public share link has been disabled.',
      );
    } catch (err) {
      pushToast(
        'error',
        'Could not update visibility',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleRotateShareLink = async () => {
    if (!activePlaylist) return;
    setIsMutating(true);
    try {
      const res = await seiriApi.rotateShareLink(activePlaylist.id);
      applyPlaylistMutationResult(res);
      pushToast(
        'success',
        'Share link reset',
        'The previous link no longer works. Copy your new link to share.',
      );
    } catch (err) {
      pushToast(
        'error',
        'Could not reset share link',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleCopyShareLink = () => {
    pushToast('info', 'Share link copied to clipboard');
  };

  const handleOpenStudioFromPublic = () => {
    window.history.pushState({}, 'Seiri', '/');
    document.title = 'Seiri';
    setPublicShareId(null);
  };

  const handleClonePublicPlaylist = async () => {
    if (!publicShareId) return;
    setIsCloningPublic(true);
    try {
      const res = await seiriApi.clonePublicPlaylist(publicShareId);
      applyPlaylistMutationResult(res);
      setSelectedPlaylistId(res.playlist.id);
      window.history.pushState({}, 'Seiri', '/');
      document.title = 'Seiri';
      setPublicShareId(null);
      pushToast(
        'success',
        'Saved to your library',
        `“${res.playlist.name}” was saved as a private playlist.`,
      );
    } catch (err) {
      pushToast(
        'error',
        'Could not save playlist',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsCloningPublic(false);
    }
  };

  const handleAddTracks = async (
    tracks: CanonicalTrackInput[],
    position?: number,
  ) => {
    if (!activePlaylist) return;
    setIsMutating(true);
    try {
      const res = await seiriApi.addTracksToLocalPlaylist(activePlaylist.id, {
        tracks,
        position,
      });
      applyPlaylistMutationResult(res);
      pushToast(
        'success',
        `Added ${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'} locally`,
      );
    } catch (err) {
      pushToast(
        'error',
        'Could not add track',
        err instanceof Error ? err.message : undefined,
      );
      throw err;
    } finally {
      setIsMutating(false);
    }
  };

  const handleRemoveEntries = async (entryIds: string[]) => {
    if (!activePlaylist || entryIds.length === 0) return;
    setIsMutating(true);
    try {
      const res = await seiriApi.removeEntriesFromLocalPlaylist(
        activePlaylist.id,
        entryIds,
      );
      applyPlaylistMutationResult(res);
      setSelectedEntryIds(new Set());
      pushToast(
        'success',
        `Removed ${entryIds.length} ${
          entryIds.length === 1 ? 'track' : 'tracks'
        }`,
      );
    } catch (err) {
      pushToast(
        'error',
        'Remove failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleReorderEntry = async (fromIndex: number, toIndex: number) => {
    if (!activePlaylist || fromIndex === toIndex) return;
    const previous = activePlaylist;
    const optimisticItems = reorderArray(
      activePlaylist.hydratedItems,
      fromIndex,
      toIndex,
    ).map((entry, idx) => ({ ...entry, position: idx }));
    setActivePlaylist({ ...activePlaylist, hydratedItems: optimisticItems });

    setIsMutating(true);
    try {
      const res = await seiriApi.reorderLocalPlaylistItem(
        activePlaylist.id,
        fromIndex,
        toIndex,
      );
      applyPlaylistMutationResult(res);
    } catch (err) {
      setActivePlaylist(previous);
      pushToast(
        'error',
        'Reorder failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleCommitLocalOrder = async (orderedEntryIds: string[]) => {
    if (!activePlaylist) return;
    setIsMutating(true);
    try {
      const res = await seiriApi.replaceLocalPlaylistOrder(
        activePlaylist.id,
        orderedEntryIds,
      );
      applyPlaylistMutationResult(res);
      pushToast(
        'success',
        'Local track order saved',
        'Push to Spotify, YouTube Music, or TIDAL whenever ready.',
      );
    } catch (err) {
      pushToast(
        'error',
        'Save order failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleTransferTracks = async (
    targetPlaylistId: string,
    move: boolean,
  ) => {
    if (!activePlaylist) return;
    const chosen = activePlaylist.hydratedItems.filter((entry) =>
      selectedEntryIds.has(entry.entryId),
    );
    if (chosen.length === 0) return;

    setIsMutating(true);
    try {
      const targetRes = await seiriApi.addTracksToLocalPlaylist(
        targetPlaylistId,
        { trackIds: chosen.map((c) => c.trackId) },
      );
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === targetPlaylistId ? targetRes.summary : pl,
        ),
      );

      if (move) {
        const srcRes = await seiriApi.removeEntriesFromLocalPlaylist(
          activePlaylist.id,
          chosen.map((c) => c.entryId),
        );
        applyPlaylistMutationResult(srcRes);
      }

      setSelectedEntryIds(new Set());
      pushToast(
        'success',
        move ? 'Tracks moved locally' : 'Tracks copied locally',
        `${chosen.length} tracks → “${targetRes.playlist.name}”.`,
      );
    } catch (err) {
      pushToast(
        'error',
        'Transfer failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleClonePlaylist = async () => {
    if (!activePlaylist) return;
    setIsMutating(true);
    try {
      const res = await seiriApi.cloneLocalPlaylist(activePlaylist.id);
      applyPlaylistMutationResult(res);
      setSelectedPlaylistId(res.playlist.id);
      pushToast('success', 'Local playlist cloned', `Created “${res.playlist.name}”.`);
    } catch (err) {
      pushToast(
        'error',
        'Clone failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!activePlaylist) return;
    const target = activePlaylist;
    setIsMutating(true);
    try {
      await seiriApi.deleteLocalPlaylist(target.id);
      const remaining = playlists.filter((pl) => pl.id !== target.id);
      setPlaylists(remaining);
      setSelectedPlaylistId(remaining[0]?.id ?? null);
      setDeleteConfirmOpen(false);
      pushToast(
        'success',
        'Local playlist deleted',
        `Deleted “${target.name}” locally (remote Spotify/YouTube/TIDAL/Apple Music playlists were untouched).`,
      );
    } catch (err) {
      pushToast(
        'error',
        'Delete failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleUnlinkProvider = async (provider: SyncProvider) => {
    if (!activePlaylist) return;
    setIsMutating(true);
    try {
      const res = await seiriApi.unlinkProvider(activePlaylist.id, provider);
      applyPlaylistMutationResult(res);
      const providerLabel =
        provider === 'spotify'
          ? 'Spotify'
          : provider === 'tidal'
            ? 'TIDAL'
            : provider === 'apple-music'
              ? 'Apple Music'
              : 'YouTube';
      pushToast(
        'info',
        `Unlinked ${providerLabel}`,
        'Local playlist and tracks remain intact.',
      );
    } catch (err) {
      pushToast(
        'error',
        'Unlink failed',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setIsMutating(false);
    }
  };

  // Pin individual track binding
  const handlePinYouTubeBinding = async (
    trackId: string,
    urlOrVideoId: string,
  ) => {
    const updatedTrack = await seiriApi.pinYouTubeToTrack(
      trackId,
      urlOrVideoId,
    );
    setPinTrackTarget(updatedTrack);
    if (activePlaylist) {
      await loadActivePlaylist(activePlaylist.id);
    }
    await refreshYouTubeStatus();
    pushToast('success', 'YouTube video pinned to track');
  };

  const handlePinSpotifyBinding = async (
    trackId: string,
    result: SearchTrackResult,
  ) => {
    const updatedTrack = await seiriApi.pinSpotifyToTrack({
      trackId,
      uri: result.uri,
      id: result.id,
      externalUrl: result.externalUrl,
      album: result.albumName,
      artworkUrl: result.albumImage,
      durationMs: result.durationMs,
      artists: result.artists,
      title: result.name,
    });
    setPinTrackTarget(updatedTrack);
    if (activePlaylist) {
      await loadActivePlaylist(activePlaylist.id);
    }
    pushToast('success', 'Spotify track pinned');
  };

  const handlePinTidalByUrlOrId = async (trackId: string, urlOrId: string) => {
    const parsedId = parseTidalTrackId(urlOrId);
    if (!parsedId) {
      throw new Error(
        'Invalid TIDAL track URL or ID (expected https://listen.tidal.com/track/<id> or numeric ID).',
      );
    }

    let hydrated: HydratedTidalTrack | undefined;
    if (tidalService && tidalUser) {
      const fetched = await tidalService.getTracksByIds(
        [parsedId],
        tidalUser.countryCode,
      );
      hydrated = fetched.get(parsedId);
    }

    const updatedTrack = await seiriApi.pinTidalToTrack({
      trackId,
      id: parsedId,
      title: hydrated?.title,
      artists: hydrated?.artists,
      album: hydrated?.album,
      durationMs: hydrated?.durationMs,
      isrc: hydrated?.isrc,
      artworkUrl: hydrated?.artworkUrl,
      externalUrl: hydrated?.externalUrl,
      matchedBy: 'manual',
      confidence: 1,
    });
    setPinTrackTarget(updatedTrack);
    if (activePlaylist) {
      await loadActivePlaylist(activePlaylist.id);
    }
    pushToast('success', 'TIDAL track pinned');
  };

  const handlePinTidalMatch = async (
    trackId: string,
    match: HydratedTidalTrack,
  ) => {
    const updatedTrack = await seiriApi.pinTidalToTrack({
      trackId,
      id: match.id,
      title: match.title,
      artists: match.artists,
      album: match.album,
      durationMs: match.durationMs,
      isrc: match.isrc,
      artworkUrl: match.artworkUrl,
      externalUrl: match.externalUrl,
      matchedBy: 'manual',
      confidence: 1,
    });
    setPinTrackTarget(updatedTrack);
    if (activePlaylist) {
      await loadActivePlaylist(activePlaylist.id);
    }
    pushToast('success', 'TIDAL track pinned');
  };

  const handlePinAppleMusicByUrlOrId = async (
    trackId: string,
    urlOrId: string,
  ) => {
    const parsedId = parseAppleMusicTrackId(urlOrId);
    if (!parsedId) {
      throw new Error(
        'Invalid Apple Music song URL or catalog ID (expected https://music.apple.com/.../song/.../<id> or numeric ID).',
      );
    }

    const storefront = appleMusicUser?.storefront ?? 'us';
    let hydrated: HydratedAppleMusicTrack | undefined;
    if (appleMusicService && appleMusicUser) {
      const fetched = await appleMusicService.getSongsByIds(
        [parsedId],
        storefront,
      );
      hydrated = fetched.get(parsedId);
    }

    const updatedTrack = await seiriApi.pinAppleMusicToTrack({
      trackId,
      catalogId: parsedId,
      storefront,
      title: hydrated?.title,
      artists: hydrated?.artists,
      album: hydrated?.album,
      durationMs: hydrated?.durationMs,
      isrc: hydrated?.isrc,
      artworkUrl: hydrated?.artworkUrl,
      externalUrl: hydrated?.externalUrl,
      matchedBy: 'manual',
      confidence: 1,
    });
    setPinTrackTarget(updatedTrack);
    if (activePlaylist) {
      await loadActivePlaylist(activePlaylist.id);
    }
    pushToast('success', 'Apple Music track pinned');
  };

  const handlePinAppleMusicMatch = async (
    trackId: string,
    match: HydratedAppleMusicTrack,
  ) => {
    const updatedTrack = await seiriApi.pinAppleMusicToTrack({
      trackId,
      catalogId: match.catalogId,
      storefront: appleMusicUser?.storefront ?? 'us',
      title: match.title,
      artists: match.artists,
      album: match.album,
      durationMs: match.durationMs,
      isrc: match.isrc,
      artworkUrl: match.artworkUrl,
      externalUrl: match.externalUrl,
      matchedBy: 'manual',
      confidence: 1,
    });
    setPinTrackTarget(updatedTrack);
    if (activePlaylist) {
      await loadActivePlaylist(activePlaylist.id);
    }
    pushToast('success', 'Apple Music track pinned');
  };

  // Selection with Shift+Click
  const handleToggleSelectRow = (
    entryId: string,
    shiftKey: boolean,
    visibleIds: string[],
  ) => {
    setSelectedEntryIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedRef.current) {
        const start = visibleIds.indexOf(lastSelectedRef.current);
        const end = visibleIds.indexOf(entryId);
        if (start !== -1 && end !== -1) {
          const [low, high] = start < end ? [start, end] : [end, start];
          for (let idx = low; idx <= high; idx += 1) {
            next.add(visibleIds[idx]);
          }
          return next;
        }
      }
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      lastSelectedRef.current = entryId;
      return next;
    });
  };

  // Export CSV / JSON
  const handleExportCsv = () => {
    if (!activePlaylist) return;
    triggerTextDownload(
      `${sanitizeFilename(activePlaylist.name)}.csv`,
      buildLocalExportCsv(activePlaylist),
      'text/csv;charset=utf-8',
    );
    pushToast('info', 'CSV exported');
  };

  const handleExportJson = () => {
    if (!activePlaylist) return;
    triggerTextDownload(
      `${sanitizeFilename(activePlaylist.name)}.json`,
      JSON.stringify(activePlaylist, null, 2),
      'application/json;charset=utf-8',
    );
    pushToast('info', 'JSON exported');
  };

  if (publicShareId) {
    return (
      <>
        <PublicPlaylistView
          shareId={publicShareId}
          playlist={publicPlaylist}
          isLoading={isLoadingPublicPlaylist}
          errorMessage={publicPlaylistError}
          isSignedIn={Boolean(firebaseUser)}
          authRequired={authRequired}
          isCloning={isCloningPublic}
          isSigningIn={isSigningIn}
          emailLinkSentTo={emailLinkSentTo}
          needsEmailConfirmation={needsEmailConfirmation}
          authError={authBannerError}
          onSendEmailLink={handleSendEmailLink}
          onConfirmEmailLink={handleConfirmEmailLink}
          onResetEmailState={() => {
            clearPendingSignInEmail();
            setEmailLinkSentTo(null);
            setNeedsEmailConfirmation(false);
            setAuthBannerError(null);
          }}
          onCloneToLibrary={handleClonePublicPlaylist}
          onOpenStudio={handleOpenStudioFromPublic}
        />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!serverAuthConfig) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#0b0d10] text-[#f3f5f7] p-8">
        <div className="w-11 h-11 rounded-xl bg-[#1ed760]/12 border border-white/10 flex items-center justify-center text-[#1ed760] mb-3">
          <Disc3 className="w-5 h-5 animate-spin" />
        </div>
        <p className="text-xs text-zinc-500">Loading Seiri…</p>
      </div>
    );
  }

  if (authRequired && (!authReady || !firebaseUser)) {
    return (
      <>
        <LandingPage
          emailInputRef={emailInputRef}
          isAuthLoading={!authReady}
          isSubmitting={isSigningIn}
          sentToEmail={emailLinkSentTo}
          needsEmailConfirmation={needsEmailConfirmation}
          errorMessage={authBannerError}
          onSendEmailLink={handleSendEmailLink}
          onConfirmEmailLink={handleConfirmEmailLink}
          onResetEmailState={() => {
            clearPendingSignInEmail();
            setEmailLinkSentTo(null);
            setNeedsEmailConfirmation(false);
            setAuthBannerError(null);
          }}
          onFocusSignIn={focusEmailSignIn}
        />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#0b0d10] text-[#f3f5f7] overflow-hidden">
      <TopBar
        authRequired={authRequired}
        storageMode={storageMode}
        accountUser={accountUser}
        isSigningIn={isSigningIn}
        onSignIn={focusEmailSignIn}
        onSignOut={() => void handleFirebaseSignOut()}
        spotifyUser={spotifyUser}
        youtubeAuth={youtubeAuth}
        tidalUser={tidalUser}
        appleMusicUser={appleMusicUser}
        quotaStatus={quotaStatus}
        isRefreshing={isLoadingLibrary || isLoadingActive}
        onRefresh={() => {
          if (authRequired && !firebaseUser) return;
          void refreshLocalLibrary(selectedPlaylistId);
          if (selectedPlaylistId) void loadActivePlaylist(selectedPlaylistId);
          void refreshYouTubeStatus();
        }}
        onOpenConnectSpotify={() => void handleConnectSpotify()}
        onDisconnectSpotify={handleDisconnectSpotify}
        onOpenConnectYouTube={() => {
          runWhenSignedIn(() => setConnectModal('youtube'));
        }}
        onDisconnectYouTube={() => void handleDisconnectYouTube()}
        onOpenConnectTidal={() => void handleConnectTidal()}
        onDisconnectTidal={handleDisconnectTidal}
        onOpenConnectAppleMusic={() => void handleConnectAppleMusic()}
        onDisconnectAppleMusic={() => void handleDisconnectAppleMusic()}
        onToggleMobileSidebar={() => setMobileSidebarOpen((v) => !v)}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <PlaylistSidebar
          playlists={playlists}
          selectedPlaylistId={selectedPlaylistId}
          isLoading={isLoadingLibrary}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onSelectPlaylist={(id) => setSelectedPlaylistId(id)}
          onCreateNew={() => runWhenSignedIn(() => setPlaylistModal('create'))}
          onImportSpotify={() =>
            runWhenSignedIn(() => void openImportSpotify())
          }
          onImportYouTube={() =>
            runWhenSignedIn(() => void openImportYouTube())
          }
          onImportTidal={() => runWhenSignedIn(() => void openImportTidal())}
          onImportAppleMusic={() =>
            runWhenSignedIn(() => void openImportAppleMusic())
          }
        />

        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0b0d10]">
          {activePlaylist ? (
            <>
              <PlaylistHeader
                playlist={activePlaylist}
                summary={selectedSummary}
                duplicateCount={exactDuplicateCount}
                isBusy={isMutating || isLoadingActive}
                onOpenAddTracks={() => setAddTracksOpen(true)}
                onOpenEditDetails={() => setPlaylistModal('edit')}
                onOpenDedupe={() => setDedupeModalOpen(true)}
                onClonePlaylist={() => void handleClonePlaylist()}
                onExportCsv={handleExportCsv}
                onExportJson={handleExportJson}
                onRequestDelete={() => setDeleteConfirmOpen(true)}
                onOpenSpotifySync={(dir) => void handleOpenSpotifySync(dir)}
                onOpenYouTubeSync={(dir) => void handleOpenYouTubeSync(dir)}
                onOpenTidalSync={(dir) => void handleOpenTidalSync(dir)}
                onOpenAppleMusicSync={(dir) =>
                  void handleOpenAppleMusicSync(dir)
                }
                onUnlinkProvider={(provider) =>
                  void handleUnlinkProvider(provider)
                }
                onToggleVisibility={(vis) =>
                  void handleTogglePlaylistVisibility(vis)
                }
                onRotateShareLink={() => void handleRotateShareLink()}
                onCopyShareLink={handleCopyShareLink}
              />

              <TrackTable
                playlist={activePlaylist}
                isLoading={isLoadingActive}
                selectedEntryIds={selectedEntryIds}
                isMutating={isMutating}
                onToggleSelectRow={handleToggleSelectRow}
                onSelectAllVisible={(ids) => setSelectedEntryIds(new Set(ids))}
                onClearSelection={() => setSelectedEntryIds(new Set())}
                onRemoveEntries={(ids) => void handleRemoveEntries(ids)}
                onReorderEntry={(from, to) => void handleReorderEntry(from, to)}
                onCommitLocalOrder={(ids) => void handleCommitLocalOrder(ids)}
                onOpenTransferModal={() => setTransferModalOpen(true)}
                onOpenAddTracks={() => setAddTracksOpen(true)}
                onInspectTrackBindings={(track) => setPinTrackTarget(track)}
              />
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="max-w-2xl w-full space-y-5">
                <div className="w-14 h-14 rounded-2xl bg-[#1ed760]/12 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760] mx-auto">
                  {isLoadingLibrary ? (
                    <Disc3 className="w-7 h-7 animate-spin" />
                  ) : storageMode === 'firestore' ? (
                    <Cloud className="w-7 h-7" />
                  ) : (
                    <Database className="w-7 h-7" />
                  )}
                </div>

                <div>
                  <h2 className="text-xl font-semibold text-white">
                    {isLoadingLibrary
                      ? storageMode === 'firestore'
                        ? 'Loading your cloud library…'
                        : 'Loading your local library…'
                      : storageMode === 'firestore'
                        ? 'Cloud Playlist Studio'
                        : 'Local-First Playlist Studio'}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                    {storageMode === 'firestore' ? (
                      <>
                        Your canonical playlists are saved to your Seiri account
                        in{' '}
                        <code className="font-mono text-zinc-300">
                          Cloud Firestore
                        </code>
                        . Create a new playlist, keep it private or share via
                        public link, and sync with Spotify, YouTube Music,
                        TIDAL, or Apple Music anytime.
                      </>
                    ) : (
                      <>
                        Your canonical playlists live locally on disk in{' '}
                        <code className="font-mono text-zinc-300">
                          apps/api/.data/
                        </code>
                        . Import from Spotify, YouTube Music, TIDAL, or Apple
                        Music, edit locally, and push or pull whenever you
                        choose.
                      </>
                    )}
                  </p>
                </div>

                {!isLoadingLibrary && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          runWhenSignedIn(() => setPlaylistModal('create'))
                        }
                        className="flex flex-col items-center gap-2 p-4 rounded-2xl bg-[#141820] hover:bg-[#191f2a] border border-white/10 text-xs font-semibold text-white cursor-pointer transition-colors"
                      >
                        <Plus className="w-5 h-5 text-[#1ed760]" />
                        {storageMode === 'firestore'
                          ? 'New Playlist'
                          : 'New Local Playlist'}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runWhenSignedIn(() => void openImportSpotify())
                        }
                        className="flex flex-col items-center gap-2 p-4 rounded-2xl bg-[#141820] hover:bg-[#191f2a] border border-[#1ed760]/25 text-xs font-semibold text-[#1ed760] cursor-pointer transition-colors"
                      >
                        <Download className="w-5 h-5" />
                        Import from Spotify
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runWhenSignedIn(() => void openImportYouTube())
                        }
                        className="flex flex-col items-center gap-2 p-4 rounded-2xl bg-[#141820] hover:bg-[#191f2a] border border-rose-500/25 text-xs font-semibold text-rose-300 cursor-pointer transition-colors"
                      >
                        <YouTubeIcon className="w-5 h-5" />
                        Import from YouTube
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runWhenSignedIn(() => void openImportTidal())
                        }
                        className="flex flex-col items-center gap-2 p-4 rounded-2xl bg-[#141820] hover:bg-[#191f2a] border border-cyan-400/25 text-xs font-semibold text-cyan-300 cursor-pointer transition-colors"
                      >
                        <TidalIcon className="w-5 h-5" />
                        Import from TIDAL
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runWhenSignedIn(() => void openImportAppleMusic())
                        }
                        className="flex flex-col items-center gap-2 p-4 rounded-2xl bg-[#141820] hover:bg-[#191f2a] border border-[#fa233b]/30 text-xs font-semibold text-[#ff5c70] cursor-pointer transition-colors"
                      >
                        <AppleMusicIcon className="w-5 h-5" />
                        Import from Apple Music
                      </button>
                    </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <ProviderConnectModal
        open={connectModal}
        youtubeAuth={youtubeAuth}
        isConnectingYouTube={isConnectingYouTube}
        onClose={() => setConnectModal(null)}
        onConnectYouTube={() => void handleConnectYouTube()}
        onRefreshYouTubeStatus={() => void refreshYouTubeStatus()}
      />

      <ImportPlaylistsModal
        open={importModal}
        activeLocalPlaylistName={activePlaylist?.name ?? null}
        spotifyPlaylists={remoteSpotifyPlaylists}
        youtubePlaylists={remoteYouTubePlaylists}
        tidalPlaylists={remoteTidalPlaylists}
        appleMusicPlaylists={remoteAppleMusicPlaylists}
        isLoadingRemote={isLoadingRemoteList}
        importingId={importingId}
        onClose={() => setImportModal(null)}
        onImportSpotify={handleImportSpotifyPlaylist}
        onImportYouTube={handleImportYouTubePlaylist}
        onImportTidal={handleImportTidalPlaylist}
        onImportAppleMusic={handleImportAppleMusicPlaylist}
      />

      {activePlaylist && (
        <>
          <AddTracksDrawer
            open={addTracksOpen}
            playlistName={activePlaylist.name}
            spotifyConnected={Boolean(spotifyService)}
            tidalConnected={Boolean(tidalService)}
            appleMusicConnected={Boolean(appleMusicService)}
            appleMusicStorefront={appleMusicUser?.storefront ?? 'us'}
            onClose={() => setAddTracksOpen(false)}
            onConnectSpotify={() => {
              setAddTracksOpen(false);
              void handleConnectSpotify();
            }}
            onConnectTidal={() => {
              setAddTracksOpen(false);
              void handleConnectTidal();
            }}
            onConnectAppleMusic={() => {
              setAddTracksOpen(false);
              void handleConnectAppleMusic();
            }}
            onSearchSpotify={
              spotifyService
                ? (q, offset) => spotifyService.searchTracks(q, offset)
                : undefined
            }
            onSearchTidal={
              tidalService && tidalUser
                ? (q) => tidalService.searchTracks(q, tidalUser.countryCode)
                : undefined
            }
            onSearchAppleMusic={
              appleMusicService && appleMusicUser
                ? (q) =>
                    appleMusicService.searchSongs(q, appleMusicUser.storefront)
                : undefined
            }
            onAddTracks={handleAddTracks}
          />

          <DedupeModal
            open={dedupeModalOpen}
            playlistName={activePlaylist.name}
            entries={activePlaylist.hydratedItems}
            isProcessing={isMutating}
            onClose={() => setDedupeModalOpen(false)}
            onConfirmDedupe={handleRemoveEntries}
          />

          <TransferTracksModal
            open={transferModalOpen}
            sourcePlaylistId={activePlaylist.id}
            sourcePlaylistName={activePlaylist.name}
            allPlaylists={playlists}
            selectedCount={selectedEntryIds.size}
            isProcessing={isMutating}
            onClose={() => setTransferModalOpen(false)}
            onConfirm={handleTransferTracks}
          />

          <ConfirmModal
            open={deleteConfirmOpen}
            title="Delete local playlist?"
            description={`“${activePlaylist.name}” will be removed from your local library. Linked Spotify, YouTube Music, TIDAL, or Apple Music playlists will NOT be deleted remotely.`}
            confirmLabel="Delete Local Playlist"
            destructive
            isBusy={isMutating}
            onCancel={() => setDeleteConfirmOpen(false)}
            onConfirm={() => void handleConfirmDelete()}
          />

          <YouTubeSyncModal
            open={youtubeSyncModal.open}
            initialDirection={youtubeSyncModal.direction}
            playlist={activePlaylist}
            youtubeAuth={youtubeAuth}
            youtubePlaylists={remoteYouTubePlaylists}
            onClose={() =>
              setYoutubeSyncModal((prev) => ({ ...prev, open: false }))
            }
            onSyncCompleted={async (updated, nextQuota) => {
              if (nextQuota) setQuotaStatus(nextQuota);
              if (updated) {
                setActivePlaylist(updated);
              } else {
                await loadActivePlaylist(activePlaylist.id);
              }
              await refreshLocalLibrary(activePlaylist.id);
              await refreshYouTubeStatus();
            }}
          />

          {spotifyService && spotifyUser && (
            <SpotifySyncModal
              open={spotifySyncModal.open}
              initialDirection={spotifySyncModal.direction}
              playlist={activePlaylist}
              spotifyService={spotifyService}
              spotifyUser={spotifyUser}
              spotifyPlaylists={remoteSpotifyPlaylists}
              onClose={() =>
                setSpotifySyncModal((prev) => ({ ...prev, open: false }))
              }
              onSyncCompleted={async (updated) => {
                setActivePlaylist(updated);
                await refreshLocalLibrary(updated.id);
                pushToast('success', 'Spotify sync completed');
              }}
            />
          )}

          {tidalService && tidalUser && (
            <TidalSyncModal
              open={tidalSyncModal.open}
              initialDirection={tidalSyncModal.direction}
              playlist={activePlaylist}
              tidalService={tidalService}
              tidalUser={tidalUser}
              tidalPlaylists={remoteTidalPlaylists}
              onClose={() =>
                setTidalSyncModal((prev) => ({ ...prev, open: false }))
              }
              onSyncCompleted={async (updated) => {
                setActivePlaylist(updated);
                await refreshLocalLibrary(updated.id);
                pushToast('success', 'TIDAL sync completed');
              }}
            />
          )}

          {appleMusicService && appleMusicUser && (
            <AppleMusicSyncModal
              open={appleMusicSyncModal.open}
              initialDirection={appleMusicSyncModal.direction}
              playlist={activePlaylist}
              appleMusicService={appleMusicService}
              appleMusicUser={appleMusicUser}
              appleMusicPlaylists={remoteAppleMusicPlaylists}
              onClose={() =>
                setAppleMusicSyncModal((prev) => ({ ...prev, open: false }))
              }
              onSyncCompleted={async (updated) => {
                setActivePlaylist(updated);
                await refreshLocalLibrary(updated.id);
                pushToast('success', 'Apple Music sync completed');
              }}
            />
          )}
        </>
      )}

      <PlaylistFormModal
        open={playlistModal !== null}
        mode={playlistModal ?? 'create'}
        initialValues={
          playlistModal === 'edit' && activePlaylist
            ? {
                name: activePlaylist.name,
                description: activePlaylist.description,
                visibility: activePlaylist.visibility,
              }
            : undefined
        }
        isSubmitting={isMutating}
        onClose={() => setPlaylistModal(null)}
        onSubmit={handleSavePlaylistForm}
      />

      <PinTrackBindingModal
        track={pinTrackTarget}
        spotifyConnected={Boolean(spotifyService)}
        youtubeConnected={Boolean(youtubeAuth?.connected)}
        tidalConnected={Boolean(tidalService)}
        appleMusicConnected={Boolean(appleMusicService)}
        onClose={() => setPinTrackTarget(null)}
        onPinYouTube={handlePinYouTubeBinding}
        onSearchSpotify={
          spotifyService
            ? (q) => spotifyService.searchTracks(q, 0)
            : undefined
        }
        onPinSpotify={handlePinSpotifyBinding}
        onPinTidalByUrlOrId={handlePinTidalByUrlOrId}
        onSearchTidal={
          tidalService && tidalUser
            ? (q) => tidalService.searchTracks(q, tidalUser.countryCode)
            : undefined
        }
        onPinTidalTrack={handlePinTidalMatch}
        onPinAppleMusicByUrlOrId={handlePinAppleMusicByUrlOrId}
        onSearchAppleMusic={
          appleMusicService && appleMusicUser
            ? (q) => appleMusicService.searchSongs(q, appleMusicUser.storefront)
            : undefined
        }
        onPinAppleMusicTrack={handlePinAppleMusicMatch}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
