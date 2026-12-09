import { reorderArray } from './playlistUtils';
import type {
  CreatePlaylistInput,
  ManagedTrackItem,
  PlaylistManagerBackend,
  PlaylistSummary,
  PlaylistTracksResult,
  SearchTrackResult,
  SearchTracksPage,
  UpdatePlaylistInput,
  UserProfile,
} from '../types/playlist';

interface SeedTrack {
  id: string;
  name: string;
  artists: string[];
  albumName: string;
  durationMs: number;
  explicit: boolean;
  releaseDate: string;
  hue: string;
}

function makeArtworkDataUri(label: string, from: string, to: string): string {
  const safeLabel = label.replace(/[<>&"]/g, '').slice(0, 14);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${from}"/><stop offset="100%" stop-color="${to}"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><circle cx="240" cy="70" r="90" fill="rgba(255,255,255,0.08)"/><circle cx="65" cy="245" r="70" fill="rgba(0,0,0,0.18)"/><text x="24" y="268" fill="rgba(255,255,255,0.92)" font-family="system-ui,sans-serif" font-size="24" font-weight="700">${safeLabel}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const CATALOG: SeedTrack[] = [
  {
    id: '4PTG3Z6ehGkBFwjybzWkR8',
    name: 'Midnight City',
    artists: ['M83'],
    albumName: "Hurry Up, We're Dreaming",
    durationMs: 243960,
    explicit: false,
    releaseDate: '2011-10-18',
    hue: '#4f46e5',
  },
  {
    id: '2Fxmhks0bxGSBdJ92vM42m',
    name: 'Veridis Quo',
    artists: ['Daft Punk'],
    albumName: 'Discovery',
    durationMs: 345186,
    explicit: false,
    releaseDate: '2001-03-12',
    hue: '#0ea5e9',
  },
  {
    id: '0VjIjW4GlUZAMYd2vXMi3b',
    name: 'Nangs',
    artists: ['Tame Impala'],
    albumName: 'Currents',
    durationMs: 107533,
    explicit: false,
    releaseDate: '2015-07-17',
    hue: '#9333ea',
  },
  {
    id: '3n3Ppam7vgaVa1iaRUc9Lp',
    name: 'Teardrop',
    artists: ['Massive Attack'],
    albumName: 'Mezzanine',
    durationMs: 330773,
    explicit: false,
    releaseDate: '1998-04-20',
    hue: '#0f766e',
  },
  {
    id: '7qiZfU4dY1lWllzX7mPBI3',
    name: 'Everything In Its Right Place',
    artists: ['Radiohead'],
    albumName: 'Kid A',
    durationMs: 251426,
    explicit: false,
    releaseDate: '2000-10-02',
    hue: '#be123c',
  },
  {
    id: '6habFhsOp2NvshLv26DqMb',
    name: 'Kiara',
    artists: ['Bonobo'],
    albumName: 'Black Sands',
    durationMs: 230520,
    explicit: false,
    releaseDate: '2010-03-29',
    hue: '#b45309',
  },
  {
    id: '1BxfuPKGuaTgP7aM0Bbdwr',
    name: 'Dayvan Cowboy',
    artists: ['Boards of Canada'],
    albumName: 'The Campfire Headphase',
    durationMs: 300160,
    explicit: false,
    releaseDate: '2005-10-17',
    hue: '#047857',
  },
  {
    id: '5ChkMS8OtdzJeqyybCc9R5',
    name: 'Windowlicker',
    artists: ['Aphex Twin'],
    albumName: 'Windowlicker',
    durationMs: 367466,
    explicit: true,
    releaseDate: '1999-03-22',
    hue: '#334155',
  },
  {
    id: '3AJwUDP919kvQ9QcozQPxg',
    name: 'Opal - Four Tet Remix',
    artists: ['Bicep', 'Four Tet'],
    albumName: 'Opal',
    durationMs: 494640,
    explicit: false,
    releaseDate: '2018-04-20',
    hue: '#15803d',
  },
  {
    id: '0e7ipj03S05BNilyu5bRzt',
    name: 'A Walk',
    artists: ['Tycho'],
    albumName: 'Dive',
    durationMs: 316933,
    explicit: false,
    releaseDate: '2011-11-08',
    hue: '#c2410c',
  },
  {
    id: '4cOdK2wGLETKBW3PvgPWqT',
    name: 'Genesis',
    artists: ['Grimes'],
    albumName: 'Visions',
    durationMs: 255466,
    explicit: false,
    releaseDate: '2012-01-31',
    hue: '#7c3aed',
  },
  {
    id: '2takcwOaAZWiXQijPHIx7B',
    name: 'Breathe',
    artists: ['Télépopmusik', 'Angela McCluskey'],
    albumName: 'Genetic World',
    durationMs: 279666,
    explicit: false,
    releaseDate: '2001-06-18',
    hue: '#0369a1',
  },
];

function seedToManagedItem(
  seed: SeedTrack,
  position: number,
  addedDaysAgo: number,
): ManagedTrackItem {
  const addedAt = new Date(Date.now() - addedDaysAgo * 86_400_000).toISOString();
  return {
    rowKey: `demo:${position}:${seed.id}:${addedDaysAgo}`,
    position,
    id: seed.id,
    uri: `spotify:track:${seed.id}`,
    name: seed.name,
    artists: seed.artists,
    albumName: seed.albumName,
    albumImage: makeArtworkDataUri(seed.albumName, seed.hue, '#0b0d10'),
    durationMs: seed.durationMs,
    addedAt,
    addedById: 'demo-user',
    explicit: seed.explicit,
    isLocal: false,
    isEpisode: false,
    externalUrl: `https://open.spotify.com/track/${seed.id}`,
    popularity: 76,
    releaseDate: seed.releaseDate,
  };
}

function reindexItems(items: ManagedTrackItem[]): ManagedTrackItem[] {
  return items.map((item, idx) => ({
    ...item,
    position: idx,
  }));
}

/**
 * In-memory preview backend using the exact same `PlaylistManagerBackend`
 * contract as `SpotifyPlaylistService` so users can explore the UI before
 * entering a Spotify Client ID.
 */
export class MockPlaylistService implements PlaylistManagerBackend {
  readonly mode = 'demo' as const;

  private readonly profile: UserProfile = {
    id: 'demo-user',
    display_name: 'Studio Preview',
    email: 'preview@local.seiri',
    country: 'US',
    product: 'premium',
    type: 'user',
    uri: 'spotify:user:demo-user',
    href: 'https://api.spotify.com/v1/users/demo-user',
    external_urls: { spotify: 'https://open.spotify.com' },
    followers: { href: null, total: 14 },
    images: [],
    explicit_content: { filter_enabled: false, filter_locked: false },
  };

  private playlists: PlaylistSummary[];
  private tracksByPlaylistId = new Map<string, ManagedTrackItem[]>();

  constructor() {
    this.playlists = [
      {
        id: 'demo-pl-1',
        uri: 'spotify:playlist:demo-pl-1',
        name: 'Late Night Focus',
        description:
          'Analog synths, warm breaks, and deep-work electronics. Includes 1 intentional duplicate so you can test Dedupe.',
        public: false,
        collaborative: false,
        snapshotId: 'snap-1',
        trackCount: 7,
        ownerId: 'demo-user',
        ownerName: 'Studio Preview',
        images: [
          {
            url: makeArtworkDataUri('LATE NIGHT', '#065f46', '#0f172a'),
            width: 300,
            height: 300,
          },
        ],
        externalUrl: 'https://open.spotify.com',
        role: 'owned',
        canEdit: true,
        canEditDetails: true,
      },
      {
        id: 'demo-pl-2',
        uri: 'spotify:playlist:demo-pl-2',
        name: 'Weekend Crate Digs',
        description: 'Collaborative rotation shared with friends.',
        public: false,
        collaborative: true,
        snapshotId: 'snap-2',
        trackCount: 4,
        ownerId: 'friend-alex',
        ownerName: 'Alex Mercer',
        images: [
          {
            url: makeArtworkDataUri('CRATE DIGS', '#7c2d12', '#1e1b4b'),
            width: 300,
            height: 300,
          },
        ],
        externalUrl: 'https://open.spotify.com',
        role: 'collaborative',
        canEdit: true,
        canEditDetails: false,
      },
      {
        id: 'demo-pl-3',
        uri: 'spotify:playlist:demo-pl-3',
        name: 'Ambient Architecture',
        description: 'Followed editorial reference playlist (read-only).',
        public: true,
        collaborative: false,
        snapshotId: 'snap-3',
        trackCount: 3,
        ownerId: 'curator-other',
        ownerName: 'Soundscapes Archive',
        images: [
          {
            url: makeArtworkDataUri('AMBIENT', '#1e3a8a', '#09090b'),
            width: 300,
            height: 300,
          },
        ],
        externalUrl: 'https://open.spotify.com',
        role: 'followed',
        canEdit: false,
        canEditDetails: false,
      },
    ];

    this.tracksByPlaylistId.set('demo-pl-1', [
      seedToManagedItem(CATALOG[0], 0, 22),
      seedToManagedItem(CATALOG[1], 1, 18),
      seedToManagedItem(CATALOG[2], 2, 14),
      seedToManagedItem(CATALOG[3], 3, 12),
      seedToManagedItem(CATALOG[1], 4, 7), // Intentional duplicate!
      seedToManagedItem(CATALOG[5], 5, 4),
      seedToManagedItem(CATALOG[6], 6, 1),
    ]);

    this.tracksByPlaylistId.set('demo-pl-2', [
      seedToManagedItem(CATALOG[4], 0, 30),
      seedToManagedItem(CATALOG[7], 1, 21),
      seedToManagedItem(CATALOG[8], 2, 10),
      seedToManagedItem(CATALOG[9], 3, 2),
    ]);

    this.tracksByPlaylistId.set('demo-pl-3', [
      seedToManagedItem(CATALOG[9], 0, 45),
      seedToManagedItem(CATALOG[10], 1, 40),
      seedToManagedItem(CATALOG[11], 2, 32),
    ]);
  }

  private syncCount(playlistId: string): void {
    const items = this.tracksByPlaylistId.get(playlistId) ?? [];
    this.playlists = this.playlists.map((pl) =>
      pl.id === playlistId
        ? {
            ...pl,
            trackCount: items.length,
            snapshotId: `snap-${Date.now()}`,
          }
        : pl,
    );
  }

  async getCurrentUser(): Promise<UserProfile> {
    return this.profile;
  }

  async getAllPlaylists(): Promise<PlaylistSummary[]> {
    return this.playlists.map((pl) => ({ ...pl }));
  }

  async getPlaylistTracks(
    playlistId: string,
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<PlaylistTracksResult> {
    const items = this.tracksByPlaylistId.get(playlistId) ?? [];
    onProgress?.(items.length, items.length);
    const pl = this.playlists.find((p) => p.id === playlistId);
    return {
      items: items.map((item) => ({ ...item })),
      snapshotId: pl?.snapshotId ?? 'snap',
      total: items.length,
    };
  }

  async createPlaylist(
    _userId: string,
    input: CreatePlaylistInput,
  ): Promise<PlaylistSummary> {
    const id = `demo-pl-${Date.now()}`;
    const created: PlaylistSummary = {
      id,
      uri: `spotify:playlist:${id}`,
      name: input.name.trim(),
      description: input.description.trim(),
      public: input.collaborative ? false : input.isPublic,
      collaborative: input.collaborative,
      snapshotId: `snap-${Date.now()}`,
      trackCount: 0,
      ownerId: this.profile.id,
      ownerName: this.profile.display_name,
      images: [
        {
          url: makeArtworkDataUri(input.name.toUpperCase(), '#15803d', '#0b0d10'),
          width: 300,
          height: 300,
        },
      ],
      externalUrl: 'https://open.spotify.com',
      role: 'owned',
      canEdit: true,
      canEditDetails: true,
    };
    this.playlists = [created, ...this.playlists];
    this.tracksByPlaylistId.set(id, []);
    return created;
  }

  async updatePlaylistDetails(
    playlistId: string,
    input: UpdatePlaylistInput,
  ): Promise<void> {
    this.playlists = this.playlists.map((pl) =>
      pl.id === playlistId
        ? {
            ...pl,
            name: input.name.trim(),
            description: input.description.trim(),
            public: input.collaborative ? false : input.isPublic,
            collaborative: input.collaborative,
          }
        : pl,
    );
  }

  async unfollowPlaylist(playlistId: string): Promise<void> {
    this.playlists = this.playlists.filter((pl) => pl.id !== playlistId);
    this.tracksByPlaylistId.delete(playlistId);
  }

  async uploadPlaylistCover(
    playlistId: string,
    base64Jpeg: string,
  ): Promise<void> {
    const dataUrl = `data:image/jpeg;base64,${base64Jpeg}`;
    this.playlists = this.playlists.map((pl) =>
      pl.id === playlistId
        ? { ...pl, images: [{ url: dataUrl, width: 512, height: 512 }] }
        : pl,
    );
  }

  async addTracks(
    playlistId: string,
    uris: string[],
    position?: number,
  ): Promise<void> {
    const current = this.tracksByPlaylistId.get(playlistId) ?? [];
    const additions: ManagedTrackItem[] = uris.map((uri, idx) => {
      const id = uri.split(':')[2] ?? `custom-${Date.now()}-${idx}`;
      const match = CATALOG.find((item) => item.id === id);
      if (match) {
        return {
          ...seedToManagedItem(match, current.length + idx, 0),
          rowKey: `demo:${Date.now()}:${idx}:${uri}`,
        };
      }
      return {
        rowKey: `demo:${Date.now()}:${idx}:${uri}`,
        position: current.length + idx,
        id,
        uri,
        name: `Track ${id.slice(0, 8)}`,
        artists: ['Spotify URI'],
        albumName: 'Added by URI',
        albumImage: makeArtworkDataUri('TRACK', '#1f2937', '#0b0d10'),
        durationMs: 210000,
        addedAt: new Date().toISOString(),
        addedById: this.profile.id,
        explicit: false,
        isLocal: false,
        isEpisode: uri.startsWith('spotify:episode:'),
        externalUrl: `https://open.spotify.com/track/${id}`,
        popularity: 60,
        releaseDate: null,
      };
    });

    const next = [...current];
    if (typeof position === 'number') {
      next.splice(Math.max(0, Math.min(position, next.length)), 0, ...additions);
    } else {
      next.push(...additions);
    }

    this.tracksByPlaylistId.set(playlistId, reindexItems(next));
    this.syncCount(playlistId);
  }

  async removeTracksByPosition(
    playlistId: string,
    _allCurrentItems: ManagedTrackItem[],
    rowKeysToRemove: Set<string>,
  ): Promise<void> {
    const current = this.tracksByPlaylistId.get(playlistId) ?? [];
    const next = current.filter((item) => !rowKeysToRemove.has(item.rowKey));
    this.tracksByPlaylistId.set(playlistId, reindexItems(next));
    this.syncCount(playlistId);
  }

  async reorderTrack(
    playlistId: string,
    fromIndex: number,
    toIndex: number,
  ): Promise<string> {
    const current = this.tracksByPlaylistId.get(playlistId) ?? [];
    const next = reindexItems(reorderArray(current, fromIndex, toIndex));
    this.tracksByPlaylistId.set(playlistId, next);
    const snap = `snap-${Date.now()}`;
    this.syncCount(playlistId);
    return snap;
  }

  async replacePlaylistOrder(
    playlistId: string,
    orderedUris: string[],
  ): Promise<void> {
    const current = this.tracksByPlaylistId.get(playlistId) ?? [];
    const pool = [...current];
    const next: ManagedTrackItem[] = [];

    for (const uri of orderedUris) {
      const idx = pool.findIndex((item) => item.uri === uri);
      if (idx !== -1) {
        const [taken] = pool.splice(idx, 1);
        next.push(taken);
      } else {
        const id = uri.split(':')[2] ?? '';
        const seed = CATALOG.find((c) => c.id === id);
        if (seed) {
          next.push(seedToManagedItem(seed, next.length, 0));
        }
      }
    }

    this.tracksByPlaylistId.set(playlistId, reindexItems(next));
    this.syncCount(playlistId);
  }

  async duplicatePlaylist(
    userId: string,
    source: PlaylistSummary,
    items: ManagedTrackItem[],
    newName: string,
  ): Promise<PlaylistSummary> {
    const created = await this.createPlaylist(userId, {
      name: newName,
      description: source.description
        ? `${source.description} (Copy)`
        : `Cloned from "${source.name}"`,
      isPublic: false,
      collaborative: false,
    });
    const clonedItems = items.map((item, idx) => ({
      ...item,
      position: idx,
      rowKey: `demo-clone:${created.id}:${idx}:${item.uri}`,
    }));
    this.tracksByPlaylistId.set(created.id, clonedItems);
    this.syncCount(created.id);
    return { ...created, trackCount: clonedItems.length };
  }

  async searchTracks(query: string, offset = 0): Promise<SearchTracksPage> {
    const q = query.trim().toLowerCase();
    const matches: SearchTrackResult[] = CATALOG.filter(
      (item) =>
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.artists.some((artist) => artist.toLowerCase().includes(q)) ||
        item.albumName.toLowerCase().includes(q),
    ).map((seed) => ({
      id: seed.id,
      uri: `spotify:track:${seed.id}`,
      name: seed.name,
      artists: seed.artists,
      albumName: seed.albumName,
      albumImage: makeArtworkDataUri(seed.albumName, seed.hue, '#0b0d10'),
      durationMs: seed.durationMs,
      explicit: seed.explicit,
      externalUrl: `https://open.spotify.com/track/${seed.id}`,
      releaseDate: seed.releaseDate,
    }));

    const limit = 10;
    const sliced = matches.slice(offset, offset + limit);
    return {
      items: sliced,
      total: matches.length,
      offset,
      limit,
      hasMore: offset + sliced.length < matches.length,
    };
  }
}
