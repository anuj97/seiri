import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SpotifyApi } from '@spotify/web-api-ts-sdk';
import { Disc3, Plus } from 'lucide-react';
import {
  authenticateWithSdk,
  consumeOAuthErrorFromUrl,
  createSpotifySdk,
  getOAuthCodeFromUrl,
  hasCachedSpotifySession,
  signOutSpotifySdk,
} from './lib/spotifyClient';
import { getStoredClientId, saveClientId } from './lib/spotifyConfig';
import { SpotifyPlaylistService } from './lib/playlistService';
import { MockPlaylistService } from './lib/mockPlaylistService';
import {
  buildExportCsv,
  buildExportJson,
  findDuplicateGroups,
  formatSpotifyError,
  reorderArray,
  sanitizeFilename,
  triggerTextDownload,
} from './lib/playlistUtils';
import type {
  CreatePlaylistInput,
  ManagedTrackItem,
  PlaylistManagerBackend,
  PlaylistSummary,
  ToastMessage,
  UserProfile,
} from './types/playlist';
import { ConnectScreen } from './components/ConnectScreen';
import { TopBar } from './components/TopBar';
import { PlaylistSidebar } from './components/PlaylistSidebar';
import { PlaylistHeader } from './components/PlaylistHeader';
import { TrackTable } from './components/TrackTable';
import { AddTracksDrawer } from './components/AddTracksDrawer';
import { PlaylistFormModal } from './components/PlaylistFormModal';
import { CoverUploadModal } from './components/CoverUploadModal';
import { DedupeModal } from './components/DedupeModal';
import { TransferTracksModal } from './components/TransferTracksModal';
import { ConfirmModal } from './components/ConfirmModal';
import { ToastStack } from './components/ToastStack';

export function App() {
  // Connection & session state
  const [storedClientId, setStoredClientId] = useState<string>(() =>
    getStoredClientId(),
  );
  const [backend, setBackend] = useState<PlaylistManagerBackend | null>(null);
  const [sdkInstance, setSdkInstance] = useState<SpotifyApi | null>(null);
  const [isInitializingAuth, setIsInitializingAuth] = useState(true);
  const [isConnecting, setIsConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Library state
  const [user, setUser] = useState<UserProfile | null>(null);
  const [playlists, setPlaylists] = useState<PlaylistSummary[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(
    null,
  );

  // Selected playlist track state
  const [tracks, setTracks] = useState<ManagedTrackItem[]>([]);
  const [snapshotId, setSnapshotId] = useState('');
  const [isLoadingTracks, setIsLoadingTracks] = useState(false);
  const [loadProgress, setLoadProgress] = useState<{
    loaded: number;
    total: number;
  } | null>(null);
  const [tracksError, setTracksError] = useState<{
    status?: number;
    title: string;
    detail: string;
  } | null>(null);

  // Selection & mutation state
  const [selectedRowKeys, setSelectedRowKeys] = useState<Set<string>>(new Set());
  const lastSelectedRowKeyRef = useRef<string | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  // Modals & drawers
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [addTracksOpen, setAddTracksOpen] = useState(false);
  const [playlistModal, setPlaylistModal] = useState<'create' | 'edit' | null>(
    null,
  );
  const [coverModalOpen, setCoverModalOpen] = useState(false);
  const [dedupeModalOpen, setDedupeModalOpen] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [unfollowConfirmOpen, setUnfollowConfirmOpen] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const tracksReqIdRef = useRef(0);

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

  const selectedPlaylist = useMemo(
    () => playlists.find((pl) => pl.id === selectedPlaylistId) ?? null,
    [playlists, selectedPlaylistId],
  );

  const exactDuplicateCount = useMemo(() => {
    const groups = findDuplicateGroups(tracks, 'exact-uri');
    return groups.reduce((sum, g) => sum + g.duplicates.length, 0);
  }, [tracks]);

  // Load user + all playlists for active backend
  const loadLibrary = useCallback(
    async (
      activeBackend: PlaylistManagerBackend,
      preferredPlaylistId?: string | null,
    ) => {
      setIsLoadingLibrary(true);
      try {
        const [profile, allPlaylists] = await Promise.all([
          activeBackend.getCurrentUser(),
          activeBackend.getAllPlaylists(),
        ]);
        setUser(profile);
        setPlaylists(allPlaylists);

        setSelectedPlaylistId((current) => {
          const desired = preferredPlaylistId ?? current;
          if (desired && allPlaylists.some((pl) => pl.id === desired)) {
            return desired;
          }
          const firstEditable = allPlaylists.find((pl) => pl.canEdit);
          return firstEditable?.id ?? allPlaylists[0]?.id ?? null;
        });
      } catch (err) {
        const formatted = formatSpotifyError(err);
        pushToast('error', formatted.title, formatted.detail);
      } finally {
        setIsLoadingLibrary(false);
      }
    },
    [pushToast],
  );

  // Load tracks for a playlist with stale-request protection
  const loadTracksForPlaylist = useCallback(
    async (activeBackend: PlaylistManagerBackend, playlistId: string) => {
      const reqId = ++tracksReqIdRef.current;
      setIsLoadingTracks(true);
      setTracksError(null);
      setLoadProgress(null);
      setSelectedRowKeys(new Set());
      lastSelectedRowKeyRef.current = null;

      try {
        const result = await activeBackend.getPlaylistTracks(
          playlistId,
          (loaded, total) => {
            if (tracksReqIdRef.current === reqId) {
              setLoadProgress({ loaded, total });
            }
          },
        );

        if (tracksReqIdRef.current !== reqId) return;
        setTracks(result.items);
        setSnapshotId(result.snapshotId);
        setPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === playlistId
              ? {
                  ...pl,
                  trackCount: result.items.length,
                  snapshotId: result.snapshotId || pl.snapshotId,
                }
              : pl,
          ),
        );
      } catch (err) {
        if (tracksReqIdRef.current !== reqId) return;
        setTracks([]);
        setTracksError(formatSpotifyError(err));
      } finally {
        if (tracksReqIdRef.current === reqId) {
          setIsLoadingTracks(false);
          setLoadProgress(null);
        }
      }
    },
    [],
  );

  // Bootstrap Spotify PKCE callback or existing cached session on mount
  useEffect(() => {
    let active = true;

    async function bootstrapAuth() {
      const oauthError = consumeOAuthErrorFromUrl();
      if (oauthError) {
        if (active) {
          setAuthError(
            oauthError === 'access_denied'
              ? 'Spotify authorization was cancelled before granting access.'
              : `Spotify returned OAuth error: ${oauthError}`,
          );
          setIsInitializingAuth(false);
        }
        return;
      }

      const clientId = getStoredClientId();
      if (!clientId) {
        if (active) setIsInitializingAuth(false);
        return;
      }

      const sdk = createSpotifySdk(clientId);
      const oauthCode = getOAuthCodeFromUrl();
      const hasSession = await hasCachedSpotifySession(sdk);

      if (!oauthCode && !hasSession) {
        if (active) setIsInitializingAuth(false);
        return;
      }

      try {
        const authResult = await authenticateWithSdk(
          sdk,
          oauthCode ? `code:${oauthCode}` : 'cached-session',
        );
        if (!active) return;

        if (authResult.authenticated) {
          const service = new SpotifyPlaylistService(sdk);
          setSdkInstance(sdk);
          setBackend(service);
          setAuthError(null);
          void loadLibrary(service);
        }
      } catch (err) {
        if (!active) return;
        signOutSpotifySdk(sdk);
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Could not complete Spotify PKCE authentication.',
        );
      } finally {
        if (active) setIsInitializingAuth(false);
      }
    }

    void bootstrapAuth();

    return () => {
      active = false;
    };
  }, [loadLibrary]);

  // Fetch tracks whenever active playlist or backend changes
  useEffect(() => {
    if (!backend || !selectedPlaylistId) {
      setTracks([]);
      setTracksError(null);
      return;
    }
    void loadTracksForPlaylist(backend, selectedPlaylistId);
  }, [backend, selectedPlaylistId, loadTracksForPlaylist]);

  // Connect live Spotify account via official SDK PKCE flow
  const handleConnectSpotify = async (clientId: string) => {
    setIsConnecting(true);
    setAuthError(null);
    saveClientId(clientId);
    setStoredClientId(clientId);

    try {
      const sdk = createSpotifySdk(clientId);
      const result = await authenticateWithSdk(sdk, 'manual-connect');
      if (result.authenticated) {
        const service = new SpotifyPlaylistService(sdk);
        setSdkInstance(sdk);
        setBackend(service);
        await loadLibrary(service);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Failed to start Spotify authorization.',
      );
      setIsConnecting(false);
    }
  };

  // Enter local sample preview mode
  const handleEnterDemo = () => {
    const demo = new MockPlaylistService();
    setSdkInstance(null);
    setBackend(demo);
    setAuthError(null);
    void loadLibrary(demo);
  };

  // Sign out or exit preview
  const handleSignOut = () => {
    if (sdkInstance) {
      signOutSpotifySdk(sdkInstance);
    }
    setSdkInstance(null);
    setBackend(null);
    setUser(null);
    setPlaylists([]);
    setSelectedPlaylistId(null);
    setTracks([]);
    setSelectedRowKeys(new Set());
    setIsConnecting(false);
  };

  // Refresh library and active playlist
  const handleRefreshAll = async () => {
    if (!backend) return;
    await loadLibrary(backend, selectedPlaylistId);
    if (selectedPlaylistId) {
      await loadTracksForPlaylist(backend, selectedPlaylistId);
    }
    pushToast('info', 'Library synced');
  };

  // Row selection (with Shift+Click range selection)
  const handleToggleSelectRow = (
    rowKey: string,
    shiftKey: boolean,
    visibleKeys: string[],
  ) => {
    setSelectedRowKeys((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedRowKeyRef.current) {
        const start = visibleKeys.indexOf(lastSelectedRowKeyRef.current);
        const end = visibleKeys.indexOf(rowKey);
        if (start !== -1 && end !== -1) {
          const [low, high] = start < end ? [start, end] : [end, start];
          for (let idx = low; idx <= high; idx += 1) {
            next.add(visibleKeys[idx]);
          }
          return next;
        }
      }

      if (next.has(rowKey)) {
        next.delete(rowKey);
      } else {
        next.add(rowKey);
      }
      lastSelectedRowKeyRef.current = rowKey;
      return next;
    });
  };

  const handleSelectAllVisible = (visibleKeys: string[]) => {
    setSelectedRowKeys(new Set(visibleKeys));
  };

  // Create or Edit playlist
  const handleSavePlaylistForm = async (values: CreatePlaylistInput) => {
    if (!backend || !user) return;
    setIsMutating(true);
    try {
      if (playlistModal === 'create') {
        const created = await backend.createPlaylist(user.id, values);
        setPlaylists((prev) => [created, ...prev]);
        setSelectedPlaylistId(created.id);
        setPlaylistModal(null);
        pushToast('success', 'Playlist created', `“${created.name}” is ready.`);
      } else if (playlistModal === 'edit' && selectedPlaylist) {
        await backend.updatePlaylistDetails(selectedPlaylist.id, values);
        setPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === selectedPlaylist.id
              ? {
                  ...pl,
                  name: values.name,
                  description: values.description,
                  public: values.collaborative ? false : values.isPublic,
                  collaborative: values.collaborative,
                }
              : pl,
          ),
        );
        setPlaylistModal(null);
        pushToast('success', 'Playlist details updated');
      }
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsMutating(false);
    }
  };

  // Upload custom cover
  const handleUploadCover = async (base64Jpeg: string) => {
    if (!backend || !selectedPlaylist) return;
    setIsMutating(true);
    try {
      await backend.uploadPlaylistCover(selectedPlaylist.id, base64Jpeg);
      const previewUrl = `data:image/jpeg;base64,${base64Jpeg}`;
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === selectedPlaylist.id
            ? { ...pl, images: [{ url: previewUrl, width: 512, height: 512 }] }
            : pl,
        ),
      );
      setCoverModalOpen(false);
      pushToast(
        'success',
        'Cover image uploaded',
        backend.mode === 'spotify'
          ? 'Spotify may take a few seconds to propagate new artwork across clients.'
          : undefined,
      );
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsMutating(false);
    }
  };

  // Add tracks (from search or URI paste)
  const handleAddUris = async (uris: string[], position?: number) => {
    if (!backend || !selectedPlaylist) return;
    setIsMutating(true);
    try {
      await backend.addTracks(selectedPlaylist.id, uris, position);
      await loadTracksForPlaylist(backend, selectedPlaylist.id);
      pushToast(
        'success',
        `Added ${uris.length} ${uris.length === 1 ? 'track' : 'tracks'}`,
        `Updated “${selectedPlaylist.name}”.`,
      );
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
      throw err;
    } finally {
      setIsMutating(false);
    }
  };

  // Remove selected rows (or single row, or duplicates)
  const handleRemoveRows = async (rowKeysToRemove: Set<string>) => {
    if (!backend || !selectedPlaylist || rowKeysToRemove.size === 0) return;
    setIsMutating(true);
    try {
      await backend.removeTracksByPosition(
        selectedPlaylist.id,
        tracks,
        rowKeysToRemove,
        snapshotId || undefined,
      );
      setSelectedRowKeys(new Set());
      await loadTracksForPlaylist(backend, selectedPlaylist.id);
      pushToast(
        'success',
        `Removed ${rowKeysToRemove.size} ${
          rowKeysToRemove.size === 1 ? 'track' : 'tracks'
        }`,
      );
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsMutating(false);
    }
  };

  // Drag-and-drop or Up/Down single-track reorder (optimistic with rollback)
  const handleReorderTrack = async (fromIndex: number, toIndex: number) => {
    if (!backend || !selectedPlaylist || fromIndex === toIndex) return;
    const previousTracks = tracks;
    const optimistic = reorderArray(tracks, fromIndex, toIndex).map(
      (item, idx) => ({ ...item, position: idx }),
    );
    setTracks(optimistic);
    setIsMutating(true);

    try {
      const nextSnap = await backend.reorderTrack(
        selectedPlaylist.id,
        fromIndex,
        toIndex,
        snapshotId || undefined,
      );
      if (nextSnap) setSnapshotId(nextSnap);
    } catch (err) {
      setTracks(previousTracks);
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsMutating(false);
    }
  };

  // Persist current sorted view back to Spotify
  const handleCommitOrder = async (orderedUris: string[]) => {
    if (!backend || !selectedPlaylist) return;
    setIsMutating(true);
    try {
      await backend.replacePlaylistOrder(selectedPlaylist.id, orderedUris);
      await loadTracksForPlaylist(backend, selectedPlaylist.id);
      pushToast(
        'success',
        'Playlist order saved',
        `Updated track order in “${selectedPlaylist.name}”.`,
      );
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsMutating(false);
    }
  };

  // Copy or Move selected tracks to another editable playlist
  const handleTransferTracks = async (
    targetPlaylistId: string,
    move: boolean,
  ) => {
    if (!backend || !selectedPlaylist) return;
    const chosen = tracks.filter((item) => selectedRowKeys.has(item.rowKey));
    const uris = chosen
      .filter((item) => !item.isLocal)
      .map((item) => item.uri);

    if (uris.length === 0) {
      pushToast(
        'error',
        'No transferable tracks selected',
        'Local audio files cannot be transferred via the Spotify Web API.',
      );
      return;
    }

    const targetPlaylist = playlists.find((pl) => pl.id === targetPlaylistId);
    setIsMutating(true);
    try {
      await backend.addTracks(targetPlaylistId, uris);
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === targetPlaylistId
            ? { ...pl, trackCount: pl.trackCount + uris.length }
            : pl,
        ),
      );

      if (move && selectedPlaylist.canEdit) {
        await backend.removeTracksByPosition(
          selectedPlaylist.id,
          tracks,
          selectedRowKeys,
          snapshotId || undefined,
        );
        await loadTracksForPlaylist(backend, selectedPlaylist.id);
      }

      setSelectedRowKeys(new Set());
      pushToast(
        'success',
        move ? 'Tracks moved' : 'Tracks copied',
        `${uris.length} ${uris.length === 1 ? 'track' : 'tracks'} → “${
          targetPlaylist?.name ?? 'destination playlist'
        }”.`,
      );
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsMutating(false);
    }
  };

  // Clone entire playlist
  const handleDuplicatePlaylist = async () => {
    if (!backend || !user || !selectedPlaylist) return;
    setIsMutating(true);
    try {
      const copyName = `${selectedPlaylist.name} (Copy)`;
      const created = await backend.duplicatePlaylist(
        user.id,
        selectedPlaylist,
        tracks,
        copyName,
      );
      setPlaylists((prev) => [created, ...prev]);
      setSelectedPlaylistId(created.id);
      pushToast(
        'success',
        'Playlist cloned',
        `Created “${created.name}” with ${created.trackCount} tracks.`,
      );
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsMutating(false);
    }
  };

  // Unfollow / Delete playlist
  const handleConfirmUnfollow = async () => {
    if (!backend || !selectedPlaylist) return;
    const removed = selectedPlaylist;
    setIsMutating(true);
    try {
      await backend.unfollowPlaylist(removed.id);
      const remaining = playlists.filter((pl) => pl.id !== removed.id);
      setPlaylists(remaining);
      setSelectedPlaylistId(remaining[0]?.id ?? null);
      setUnfollowConfirmOpen(false);
      pushToast(
        'success',
        removed.role === 'owned' ? 'Playlist removed' : 'Playlist unfollowed',
        `Removed “${removed.name}” from your library.`,
      );
    } catch (err) {
      const formatted = formatSpotifyError(err);
      pushToast('error', formatted.title, formatted.detail);
    } finally {
      setIsMutating(false);
    }
  };

  // Export CSV / JSON
  const handleExportCsv = () => {
    if (!selectedPlaylist || tracks.length === 0) return;
    const csv = buildExportCsv(tracks);
    triggerTextDownload(
      `${sanitizeFilename(selectedPlaylist.name)}.csv`,
      csv,
      'text/csv;charset=utf-8',
    );
    pushToast('info', 'CSV exported', `${tracks.length} tracks saved locally.`);
  };

  const handleExportJson = () => {
    if (!selectedPlaylist || tracks.length === 0) return;
    const json = buildExportJson(selectedPlaylist, tracks);
    triggerTextDownload(
      `${sanitizeFilename(selectedPlaylist.name)}.json`,
      json,
      'application/json;charset=utf-8',
    );
    pushToast('info', 'JSON exported', `${tracks.length} tracks saved locally.`);
  };

  // Initial auth check spinner
  if (isInitializingAuth) {
    return (
      <div className="min-h-screen bg-[#0b0d10] flex flex-col items-center justify-center gap-3 text-zinc-400">
        <div className="w-10 h-10 rounded-xl bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760] animate-pulse">
          <Disc3 className="w-5 h-5" />
        </div>
        <p className="text-xs font-medium">Checking Spotify session…</p>
      </div>
    );
  }

  // Unauthenticated onboarding screen
  if (!backend) {
    return (
      <>
        <ConnectScreen
          initialClientId={storedClientId}
          authError={authError}
          isConnecting={isConnecting}
          onConnect={handleConnectSpotify}
          onEnterDemo={handleEnterDemo}
        />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#0b0d10] text-[#f3f5f7] overflow-hidden">
      <TopBar
        mode={backend.mode}
        user={user}
        isRefreshing={isLoadingLibrary || isLoadingTracks}
        onRefresh={() => void handleRefreshAll()}
        onSignOut={handleSignOut}
        onConnectRealSpotify={handleSignOut}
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
          onCreateNew={() => setPlaylistModal('create')}
        />

        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0b0d10]">
          {selectedPlaylist ? (
            <>
              <PlaylistHeader
                playlist={selectedPlaylist}
                tracks={tracks}
                duplicateCount={exactDuplicateCount}
                isBusy={isMutating || isLoadingTracks}
                onOpenAddTracks={() => setAddTracksOpen(true)}
                onOpenEditDetails={() => setPlaylistModal('edit')}
                onOpenCoverUpload={() => setCoverModalOpen(true)}
                onOpenDedupe={() => setDedupeModalOpen(true)}
                onDuplicatePlaylist={() => void handleDuplicatePlaylist()}
                onExportCsv={handleExportCsv}
                onExportJson={handleExportJson}
                onRequestUnfollow={() => setUnfollowConfirmOpen(true)}
              />

              <TrackTable
                playlist={selectedPlaylist}
                tracks={tracks}
                isLoading={isLoadingTracks}
                loadProgress={loadProgress}
                tracksError={tracksError}
                selectedRowKeys={selectedRowKeys}
                isMutating={isMutating}
                onToggleSelectRow={handleToggleSelectRow}
                onSelectAllVisible={handleSelectAllVisible}
                onClearSelection={() => setSelectedRowKeys(new Set())}
                onRemoveRows={(keys) => void handleRemoveRows(keys)}
                onReorderTrack={(from, to) => void handleReorderTrack(from, to)}
                onCommitOrder={(uris) => void handleCommitOrder(uris)}
                onOpenTransferModal={() => setTransferModalOpen(true)}
                onOpenAddTracks={() => setAddTracksOpen(true)}
                onRetryLoad={() =>
                  void loadTracksForPlaylist(backend, selectedPlaylist.id)
                }
              />
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-500">
                <Disc3 className="w-7 h-7" />
              </div>
              <h2 className="text-lg font-semibold text-white">
                {isLoadingLibrary
                  ? 'Loading your Spotify library…'
                  : 'Select or create a playlist'}
              </h2>
              {!isLoadingLibrary && (
                <>
                  <p className="text-xs text-zinc-400 max-w-sm">
                    Pick a playlist from the sidebar to manage tracks, or create
                    a brand new one directly in your Spotify account.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPlaylistModal('create')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs cursor-pointer"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    New Playlist
                  </button>
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Drawers & Modals */}
      {selectedPlaylist && (
        <>
          <AddTracksDrawer
            open={addTracksOpen}
            playlistName={selectedPlaylist.name}
            onClose={() => setAddTracksOpen(false)}
            onSearch={(q, offset) => backend.searchTracks(q, offset)}
            onAddUris={handleAddUris}
          />

          <CoverUploadModal
            open={coverModalOpen}
            playlistName={selectedPlaylist.name}
            isUploading={isMutating}
            onClose={() => setCoverModalOpen(false)}
            onUpload={handleUploadCover}
          />

          <DedupeModal
            open={dedupeModalOpen}
            playlistName={selectedPlaylist.name}
            tracks={tracks}
            isProcessing={isMutating}
            onClose={() => setDedupeModalOpen(false)}
            onConfirmDedupe={handleRemoveRows}
          />

          <TransferTracksModal
            open={transferModalOpen}
            sourcePlaylist={selectedPlaylist}
            allPlaylists={playlists}
            selectedCount={selectedRowKeys.size}
            isProcessing={isMutating}
            onClose={() => setTransferModalOpen(false)}
            onConfirm={handleTransferTracks}
          />

          <ConfirmModal
            open={unfollowConfirmOpen}
            title={
              selectedPlaylist.role === 'owned'
                ? 'Remove playlist from library?'
                : 'Unfollow playlist?'
            }
            description={
              selectedPlaylist.role === 'owned'
                ? `Spotify removes “${selectedPlaylist.name}” from your library by unfollowing it. You can recover recently deleted playlists from your Spotify account page.`
                : `“${selectedPlaylist.name}” will be removed from your saved playlists.`
            }
            confirmLabel={
              selectedPlaylist.role === 'owned'
                ? 'Remove Playlist'
                : 'Unfollow'
            }
            destructive
            isBusy={isMutating}
            onCancel={() => setUnfollowConfirmOpen(false)}
            onConfirm={() => void handleConfirmUnfollow()}
          />
        </>
      )}

      <PlaylistFormModal
        open={playlistModal !== null}
        mode={playlistModal ?? 'create'}
        initialValues={
          playlistModal === 'edit' && selectedPlaylist
            ? {
                name: selectedPlaylist.name,
                description: selectedPlaylist.description,
                isPublic: selectedPlaylist.public,
                collaborative: selectedPlaylist.collaborative,
              }
            : undefined
        }
        isSubmitting={isMutating}
        onClose={() => setPlaylistModal(null)}
        onSubmit={handleSavePlaylistForm}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
