import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  HydratedLocalPlaylist,
  LocalPlaylistSummary,
} from '../types/playlist';
import { TrackTable } from '../components/TrackTable';
import { App } from '../App';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Seiri Local-First App UI', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders local-first studio, creates a local playlist, adds a track, and shows YouTube OAuth setup', async () => {
    const playlists: LocalPlaylistSummary[] = [];
    const hydratedById = new Map<string, HydratedLocalPlaylist>();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url === '/api/youtube/auth/status') {
        return jsonRes({
          configured: false,
          connected: false,
          expired: false,
          redirectUri: 'https://127.0.0.1:5173/api/youtube/auth/callback',
        });
      }

      if (url === '/api/spotify/auth/status') {
        return jsonRes({
          configured: false,
          connected: false,
          expired: false,
          user: null,
          redirectUri: 'https://127.0.0.1:5173/api/spotify/auth/callback',
        });
      }

      if (url === '/api/tidal/auth/status') {
        return jsonRes({
          configured: false,
          connected: false,
          expired: false,
          user: null,
          redirectUri: 'https://127.0.0.1:5173/api/tidal/auth/callback',
        });
      }

      if (url === '/api/sync/quota') {
        return jsonRes({
          datePt: '2026-12-16',
          resetsAtIso: '2026-12-17T08:00:00.000Z',
          searchCallsUsed: 0,
          searchCallsLimit: 100,
          searchCallsRemaining: 100,
          generalUnitsUsed: 0,
          generalUnitsLimit: 10_000,
          generalUnitsRemaining: 10_000,
        });
      }

      if (url === '/api/apple-music/developer-token') {
        return jsonRes({
          configured: false,
          developerToken: null,
          expiresAt: null,
        });
      }

      if (url === '/api/library/playlists' && method === 'GET') {
        return jsonRes({ playlists });
      }

      if (url === '/api/library/playlists' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          name: string;
          description?: string;
        };
        const now = new Date().toISOString();
        const hydrated: HydratedLocalPlaylist = {
          id: 'pl_test_1',
          name: body.name,
          description: body.description ?? '',
          visibility: 'private',
          coverImageUrl: null,
          revision: 1,
          items: [],
          hydratedItems: [],
          totalDurationMs: 0,
          links: {},
          createdAt: now,
          updatedAt: now,
        };
        const summary: LocalPlaylistSummary = {
          id: hydrated.id,
          name: hydrated.name,
          description: hydrated.description,
          visibility: hydrated.visibility,
          coverImageUrl: null,
          revision: 1,
          trackCount: 0,
          links: {},
          spotifySyncState: 'unlinked',
          youtubeSyncState: 'unlinked',
          tidalSyncState: 'unlinked',
          appleMusicSyncState: 'unlinked',
          hasPausedCheckpoint: false,
          createdAt: now,
          updatedAt: now,
        };
        playlists.unshift(summary);
        hydratedById.set(hydrated.id, hydrated);
        return jsonRes({ playlist: hydrated, summary }, 201);
      }

      if (url === '/api/library/playlists/pl_test_1' && method === 'GET') {
        const hydrated = hydratedById.get('pl_test_1')!;
        const summary = playlists.find((p) => p.id === 'pl_test_1')!;
        return jsonRes({ playlist: hydrated, summary });
      }

      if (url === '/api/library/playlists/pl_test_1/items' && method === 'POST') {
        const current = hydratedById.get('pl_test_1')!;
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          tracks: Array<{ title: string; artists: string[]; album?: string }>;
        };
        const added = body.tracks[0];
        const now = new Date().toISOString();
        const nextHydrated: HydratedLocalPlaylist = {
          ...current,
          revision: current.revision + 1,
          hydratedItems: [
            ...current.hydratedItems,
            {
              entryId: 'ent_1',
              trackId: 'trk_1',
              position: current.hydratedItems.length,
              addedAt: now,
              track: {
                id: 'trk_1',
                title: added.title,
                artists: added.artists,
                album: added.album ?? '',
                durationMs: 243_960,
                artworkUrl: null,
                explicit: false,
                isrc: null,
                releaseDate: null,
                createdAt: now,
                updatedAt: now,
              },
            },
          ],
          totalDurationMs: 243_960,
        };
        hydratedById.set('pl_test_1', nextHydrated);
        const summary: LocalPlaylistSummary = {
          ...playlists[0],
          revision: nextHydrated.revision,
          trackCount: nextHydrated.hydratedItems.length,
        };
        playlists[0] = summary;
        return jsonRes({ playlist: nextHydrated, summary });
      }

      return jsonRes({});
    });

    render(<App />);

    // 1. Verify Local-First Studio empty screen & TopBar provider pills
    expect(await screen.findByText('Local-First Playlist Studio')).toBeTruthy();
    expect(screen.getByText('Local Source of Truth')).toBeTruthy();
    expect(screen.getByText('Connect Spotify')).toBeTruthy();
    expect(screen.getByText('Connect YouTube')).toBeTruthy();
    expect(screen.getByText('Connect TIDAL')).toBeTruthy();
    expect(screen.getByText('Connect Apple Music')).toBeTruthy();

    // 1b. Mobile/tablet Services sheet opens and lists all 4 providers
    fireEvent.click(screen.getByLabelText('Manage connected music services'));
    expect(screen.getByText('Connected Music Services')).toBeTruthy();
    expect(screen.getByText('YouTube Music')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close services sheet'));
    expect(screen.queryByText('Connected Music Services')).toBeNull();

    // 2. Open Connect YouTube modal and verify official OAuth callback URI
    fireEvent.click(screen.getByText('Connect YouTube'));
    expect(
      await screen.findByText('Connect YouTube (Official Data API v3)'),
    ).toBeTruthy();
    expect(
      screen.getByText('https://127.0.0.1:5173/api/youtube/auth/callback'),
    ).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close YouTube connect modal'));

    // 2b. Clicking Connect Spotify, TIDAL, or Apple Music never opens developer SDK setup popups
    fireEvent.click(screen.getByText('Connect Spotify'));
    expect(screen.queryByText('Connect Spotify (Official SDK)')).toBeNull();
    fireEvent.click(screen.getByText('Connect TIDAL'));
    expect(screen.queryByText('Connect TIDAL (Official SDK)')).toBeNull();
    fireEvent.click(screen.getByText('Connect Apple Music'));
    expect(await screen.findByText(/Apple Music isn’t configured/i)).toBeTruthy();

    // 3. Create a local playlist
    fireEvent.click(screen.getByText('New Local Playlist'));
    fireEvent.change(screen.getByLabelText('Playlist name'), {
      target: { value: 'Night Drive' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Create Local Playlist' }),
    );

    expect(await screen.findByText('Local rev #1')).toBeTruthy();
    expect(screen.getAllByText('Push / Link')).toHaveLength(4);

    // 4. Add a manual local track
    fireEvent.click(screen.getAllByText('Add Tracks')[0]);
    fireEvent.change(screen.getByLabelText('Track title'), {
      target: { value: 'Midnight City' },
    });
    fireEvent.change(screen.getByLabelText(/Artist\(s\)/i), {
      target: { value: 'M83' },
    });
    fireEvent.click(screen.getByText('Add to Local Playlist'));

    await waitFor(() => {
      expect(screen.getByText('Local rev #2')).toBeTruthy();
    });
    expect(screen.getByText('Midnight City')).toBeTruthy();
    expect(screen.getByText('M83')).toBeTruthy();
  });

  it('renders touch-friendly mobile track cards when viewport is under 768px', () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(max-width: 767px)',
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      const now = new Date().toISOString();
      const onReorderEntry = vi.fn();
      const onInspectTrackBindings = vi.fn();

      const { container } = render(
        <TrackTable
          playlist={{
            id: 'pl_mobile_1',
            name: 'Tokyo Midnight',
            description: 'City pop classics',
            visibility: 'private',
            coverImageUrl: null,
            revision: 1,
            items: [],
            hydratedItems: [
              {
                entryId: 'ent_1',
                trackId: 'trk_1',
                position: 0,
                addedAt: now,
                track: {
                  id: 'trk_1',
                  title: 'Plastic Love',
                  artists: ['Mariya Takeuchi'],
                  album: 'Variety',
                  durationMs: 293_000,
                  artworkUrl: null,
                  explicit: false,
                  isrc: 'JPWP08400001',
                  releaseDate: null,
                  createdAt: now,
                  updatedAt: now,
                },
              },
              {
                entryId: 'ent_2',
                trackId: 'trk_2',
                position: 1,
                addedAt: now,
                track: {
                  id: 'trk_2',
                  title: 'Stay With Me',
                  artists: ['Miki Matsubara'],
                  album: 'Pocket Park',
                  durationMs: 312_000,
                  artworkUrl: null,
                  explicit: false,
                  isrc: null,
                  releaseDate: null,
                  createdAt: now,
                  updatedAt: now,
                },
              },
            ],
            totalDurationMs: 605_000,
            links: {},
            createdAt: now,
            updatedAt: now,
          }}
          isLoading={false}
          isMutating={false}
          selectedEntryIds={new Set()}
          onToggleSelectRow={vi.fn()}
          onSelectAllVisible={vi.fn()}
          onClearSelection={vi.fn()}
          onReorderEntry={onReorderEntry}
          onCommitLocalOrder={vi.fn()}
          onRemoveEntries={vi.fn()}
          onOpenTransferModal={vi.fn()}
          onInspectTrackBindings={onInspectTrackBindings}
          onOpenAddTracks={vi.fn()}
        />,
      );

      // Mobile view should render card list instead of desktop table
      expect(container.querySelector('table')).toBeNull();
      expect(screen.getByText('Plastic Love')).toBeTruthy();
      expect(screen.getByText('Stay With Me')).toBeTruthy();
      expect(screen.getByText('Select all')).toBeTruthy();

      // Touch reorder button moves second track up
      fireEvent.click(screen.getByLabelText('Move Stay With Me up'));
      expect(onReorderEntry).toHaveBeenCalledWith(1, 0);

      // Cross-platform binding button opens inspector for the track
      fireEvent.click(
        screen.getAllByTitle(
          'Inspect or pin Spotify, YouTube, TIDAL & Apple Music track bindings',
        )[0],
      );
      expect(onInspectTrackBindings).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'trk_1', title: 'Plastic Love' }),
      );
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });
});
