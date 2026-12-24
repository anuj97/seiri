import { describe, expect, it, vi } from 'vitest';
import type { TidalApiClient } from '../lib/tidalClient';
import { TidalPlaylistService } from '../lib/tidalService';

function okResponse(status = 200): Response {
  return new Response(null, { status });
}

describe('TidalPlaylistService (official @tidal-music/api client)', () => {
  it('fetches user profile, paginates playlists & items, preserves duplicate meta.itemId, and batches ISRC lookups by 20', async () => {
    const getMock = vi.fn(async (path: string, opts?: { params?: Record<string, unknown> }) => {
      if (path === '/users/{id}') {
        return {
          data: {
            data: {
              id: 'user_42',
              type: 'users',
              attributes: {
                username: 'audiophile',
                country: 'GB',
              },
            },
          },
          response: okResponse(),
        };
      }

      if (path === '/playlists') {
        const query = (opts?.params?.query ?? {}) as Record<string, unknown>;
        if (!query['page[cursor]']) {
          return {
            data: {
              data: [
                {
                  id: 'pl_1',
                  type: 'playlists',
                  attributes: {
                    name: 'Page 1 Mix',
                    accessType: 'PUBLIC',
                    numberOfItems: 2,
                    lastModifiedAt: '2026-06-01T00:00:00Z',
                  },
                },
              ],
              links: {
                self: '/playlists',
                next: '/playlists?page[cursor]=cursor-2',
              },
            },
            response: okResponse(),
          };
        }
        return {
          data: {
            data: [
              {
                id: 'pl_2',
                type: 'playlists',
                attributes: {
                  name: 'Page 2 Mix',
                  accessType: 'UNLISTED',
                  numberOfItems: 1,
                  lastModifiedAt: '2026-06-02T00:00:00Z',
                },
              },
            ],
            links: { self: '/playlists?page[cursor]=cursor-2' },
          },
          response: okResponse(),
        };
      }

      if (path === '/playlists/{id}/relationships/items') {
        return {
          data: {
            data: [
              {
                id: '1001',
                type: 'tracks',
                meta: { itemId: 'item-a', addedAt: '2026-06-01T00:00:00Z' },
              },
              {
                id: 'vid_9',
                type: 'videos',
                meta: { itemId: 'item-vid' },
              },
              {
                id: '1001',
                type: 'tracks',
                meta: { itemId: 'item-b', addedAt: '2026-06-02T00:00:00Z' },
              },
            ],
            links: { self: '/playlists/pl_1/relationships/items' },
          },
          response: okResponse(),
        };
      }

      if (path === '/tracks') {
        const query = (opts?.params?.query ?? {}) as Record<string, unknown>;
        const ids = query['filter[id]'] as string[] | undefined;
        const isrcs = query['filter[isrc]'] as string[] | undefined;

        if (ids) {
          return {
            data: {
              data: ids.map((id) => ({
                id,
                type: 'tracks',
                attributes: {
                  title: `Track ${id}`,
                  duration: 'PT3M30S',
                  explicit: false,
                  isrc: `USRC0000${id}`,
                  popularity: 0.7,
                },
                relationships: {
                  artists: { data: [{ id: 'ar_1', type: 'artists' }] },
                },
              })),
              included: [
                { id: 'ar_1', type: 'artists', attributes: { name: 'Daft Punk' } },
              ],
            },
            response: okResponse(),
          };
        }

        if (isrcs) {
          return {
            data: {
              data: isrcs.map((code, idx) => ({
                id: `tid_${idx}_${code}`,
                type: 'tracks',
                attributes: {
                  title: `Song ${code}`,
                  duration: 'PT3M0S',
                  explicit: false,
                  isrc: code,
                  popularity: 0.5,
                },
              })),
              included: [],
            },
            response: okResponse(),
          };
        }
      }

      throw new Error(`Unexpected GET ${path}`);
    });

    let addAttempts = 0;
    const postMock = vi.fn(
      async (
        _path: string,
        _opts: {
          params?: Record<string, unknown>;
          body: { data: unknown[]; meta?: unknown };
        },
      ) => {
        addAttempts += 1;
        if (addAttempts === 1) {
          return {
            error: { errors: [{ detail: 'Rate limited' }] },
            response: new Response(null, { status: 429 }),
          };
        }
        return { data: { data: [] }, response: okResponse(200) };
      },
    );

    const deleteMock = vi.fn(
      async (
        _path: string,
        _opts: {
          params?: Record<string, unknown>;
          body: { data: unknown[] };
        },
      ) => ({
        data: {},
        response: okResponse(200),
      }),
    );

    const fakeClient = {
      GET: getMock,
      POST: postMock,
      DELETE: deleteMock,
      PATCH: vi.fn(),
    } as unknown as TidalApiClient;

    const service = new TidalPlaylistService(fakeClient, [1, 2]);

    // 1. User profile caches countryCode 'GB'
    const user = await service.getCurrentUser();
    expect(user).toEqual({
      id: 'user_42',
      username: 'audiophile',
      countryCode: 'GB',
      email: undefined,
    });

    // 2. Cursor-paginated playlists
    const playlists = await service.getAllPlaylists();
    expect(playlists.map((p) => p.id)).toEqual(['pl_1', 'pl_2']);

    // 3. Playlist tracks skip videos, preserve duplicate occurrences and distinct metaItemIds
    const tracks = await service.getPlaylistTracks('pl_1');
    expect(tracks).toHaveLength(2);
    expect(tracks[0].metaItemId).toBe('item-a');
    expect(tracks[1].metaItemId).toBe('item-b');
    expect(tracks[0].artists).toEqual(['Daft Punk']);

    // 4. Batched ISRC lookup chunks 25 ISRCs into 2 calls (20 + 5)
    const isrcs = Array.from({ length: 25 }, (_, i) =>
      `USRC1000${String(i).padStart(4, '0')}`,
    );
    const isrcMap = await service.lookupTracksByIsrc(isrcs);
    expect(isrcMap.size).toBe(25);
    const isrcCalls = getMock.mock.calls.filter(
      ([p, o]) =>
        p === '/tracks' &&
        Boolean((o?.params?.query as Record<string, unknown>)?.['filter[isrc]']),
    );
    expect(isrcCalls).toHaveLength(2);

    // 5. addTracks retries 429 and batches 22 tracks into 2 chunks with onDuplicates: 'ADD'
    const trackIds = Array.from({ length: 22 }, (_, i) => String(5000 + i));
    await service.addTracks('pl_1', trackIds);
    // 1st call returned 429, retried (call 2 succeeded for 20), call 3 succeeded for 2
    expect(postMock).toHaveBeenCalledTimes(3);
    expect(postMock.mock.calls[1][1].body.data).toHaveLength(20);
    expect(postMock.mock.calls[1][1].body.meta).toEqual({ onDuplicates: 'ADD' });
    expect(postMock.mock.calls[2][1].body.data).toHaveLength(2);

    // 6. removeTracks passes exact meta.itemId
    await service.removeTracks('pl_1', [{ id: '1001', metaItemId: 'item-b' }]);
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(deleteMock.mock.calls[0][1].body.data).toEqual([
      { id: '1001', type: 'tracks', meta: { itemId: 'item-b' } },
    ]);
  });
});
