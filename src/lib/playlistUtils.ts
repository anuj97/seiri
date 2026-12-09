import {
  SpotifyApiError,
  type DedupeMode,
  type DuplicateGroup,
  type ManagedTrackItem,
  type PlaylistSummary,
  type SortDirection,
  type SortField,
} from '../types/playlist';

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatTotalRuntime(totalMs: number): string {
  if (!Number.isFinite(totalMs) || totalMs <= 0) return '0 min';
  const totalSeconds = Math.floor(totalMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours} hr ${minutes} min`;
  }
  if (minutes > 0) {
    return `${minutes} min ${seconds} sec`;
  }
  return `${seconds} sec`;
}

export function formatAddedDate(iso: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime()) || parsed.getUTCFullYear() <= 1970) {
    return '—';
  }
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Extracts valid Spotify track and episode URIs from arbitrary pasted text
 * (Spotify URIs or open.spotify.com URLs, including regional `/intl-xx/` paths).
 */
export function parseSpotifyTrackUris(rawInput: string): string[] {
  const results: string[] = [];
  const seen = new Set<string>();

  const uriRegex = /\bspotify:(track|episode):([A-Za-z0-9]{22})\b/g;
  for (const match of rawInput.matchAll(uriRegex)) {
    const uri = `spotify:${match[1]}:${match[2]}`;
    if (!seen.has(uri)) {
      seen.add(uri);
      results.push(uri);
    }
  }

  const urlRegex =
    /https?:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|episode)\/([A-Za-z0-9]{22})(?:\b|\/|\?)/g;
  for (const match of rawInput.matchAll(urlRegex)) {
    const uri = `spotify:${match[1]}:${match[2]}`;
    if (!seen.has(uri)) {
      seen.add(uri);
      results.push(uri);
    }
  }

  return results;
}

/**
 * Converts a destination index `toIndex` into Spotify's `insert_before` index
 * when moving a single track from `fromIndex` to final zero-based index `toIndex`.
 */
export function computeSpotifyInsertBefore(
  fromIndex: number,
  toIndex: number,
): number {
  return fromIndex < toIndex ? toIndex + 1 : toIndex;
}

export function reorderArray<T>(
  list: readonly T[],
  fromIndex: number,
  toIndex: number,
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s*\((remaster(ed)?|deluxe|feat\.?[^)]*|radio edit|mono|stereo)[^)]*\)/gi, '')
    .replace(/\s*-\s*(remaster(ed)?|single version|radio edit|live).*$/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function findDuplicateGroups(
  items: readonly ManagedTrackItem[],
  mode: DedupeMode,
): DuplicateGroup[] {
  const groups = new Map<string, ManagedTrackItem[]>();

  for (const item of items) {
    const key =
      mode === 'exact-uri'
        ? item.uri
        : `${normalizeForMatch(item.name)}::${item.artists
            .map((artist) => normalizeForMatch(artist))
            .sort()
            .join(',')}`;

    const bucket = groups.get(key);
    if (bucket) {
      bucket.push(item);
    } else {
      groups.set(key, [item]);
    }
  }

  const duplicates: DuplicateGroup[] = [];
  for (const [key, bucket] of groups.entries()) {
    if (bucket.length > 1) {
      duplicates.push({
        key,
        kept: bucket[0],
        duplicates: bucket.slice(1),
      });
    }
  }

  return duplicates;
}

export function sortTracks(
  items: readonly ManagedTrackItem[],
  field: SortField,
  direction: SortDirection,
): ManagedTrackItem[] {
  const multiplier = direction === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'position':
        cmp = a.position - b.position;
        break;
      case 'name':
        cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        break;
      case 'artist':
        cmp = a.artists
          .join(', ')
          .localeCompare(b.artists.join(', '), undefined, {
            sensitivity: 'base',
          });
        break;
      case 'album':
        cmp = a.albumName.localeCompare(b.albumName, undefined, {
          sensitivity: 'base',
        });
        break;
      case 'duration':
        cmp = a.durationMs - b.durationMs;
        break;
      case 'addedAt':
        cmp =
          (Date.parse(a.addedAt) || 0) - (Date.parse(b.addedAt) || 0);
        break;
    }

    if (cmp !== 0) return cmp * multiplier;
    return a.position - b.position;
  });
}

export function filterTracks(
  items: readonly ManagedTrackItem[],
  query: string,
): ManagedTrackItem[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [...items];

  return items.filter(
    (item) =>
      item.name.toLowerCase().includes(trimmed) ||
      item.artists.some((artist) => artist.toLowerCase().includes(trimmed)) ||
      item.albumName.toLowerCase().includes(trimmed),
  );
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildExportCsv(items: readonly ManagedTrackItem[]): string {
  const header = [
    'Position',
    'Title',
    'Artists',
    'Album',
    'Duration',
    'Duration (ms)',
    'Added At',
    'Explicit',
    'Spotify URI',
    'Spotify URL',
  ];

  const rows = items.map((item) => [
    String(item.position + 1),
    item.name,
    item.artists.join('; '),
    item.albumName,
    formatDuration(item.durationMs),
    String(item.durationMs),
    item.addedAt,
    item.explicit ? 'Yes' : 'No',
    item.uri,
    item.externalUrl ?? '',
  ]);

  return [header, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
}

export function buildExportJson(
  playlist: PlaylistSummary,
  items: readonly ManagedTrackItem[],
): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      playlist: {
        id: playlist.id,
        uri: playlist.uri,
        name: playlist.name,
        description: playlist.description,
        owner: playlist.ownerName,
        public: playlist.public,
        collaborative: playlist.collaborative,
        totalTracks: items.length,
        externalUrl: playlist.externalUrl,
      },
      tracks: items.map((item) => ({
        position: item.position + 1,
        name: item.name,
        artists: item.artists,
        album: item.albumName,
        durationMs: item.durationMs,
        addedAt: item.addedAt,
        explicit: item.explicit,
        uri: item.uri,
        externalUrl: item.externalUrl,
      })),
    },
    null,
    2,
  );
}

export function triggerTextDownload(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'spotify-playlist';
}

const MAX_SPOTIFY_COVER_BASE64_BYTES = 248 * 1024;

export interface CompressedCoverImage {
  base64: string;
  dataUrl: string;
  byteSize: number;
  width: number;
  height: number;
}

/**
 * Center-crops and compresses a user-selected image file into a square JPEG
 * whose Base64 payload fits strictly within Spotify's 256 KB upload limit.
 */
export async function compressImageFileToSpotifyBase64Jpeg(
  file: File,
): Promise<CompressedCoverImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
    img.src = dataUrl;
  });

  const minEdge = Math.min(image.naturalWidth, image.naturalHeight);
  const srcX = Math.floor((image.naturalWidth - minEdge) / 2);
  const srcY = Math.floor((image.naturalHeight - minEdge) / 2);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas context is unavailable.');
  }

  const candidateSizes = [640, 512, 400, 300];
  const candidateQualities = [0.88, 0.78, 0.68, 0.56, 0.45];

  for (const size of candidateSizes) {
    const dimension = Math.min(size, minEdge);
    canvas.width = dimension;
    canvas.height = dimension;
    ctx.clearRect(0, 0, dimension, dimension);
    ctx.fillStyle = '#0b0d10';
    ctx.fillRect(0, 0, dimension, dimension);
    ctx.drawImage(image, srcX, srcY, minEdge, minEdge, 0, 0, dimension, dimension);

    for (const quality of candidateQualities) {
      const outputDataUrl = canvas.toDataURL('image/jpeg', quality);
      const base64 = outputDataUrl.split(';base64,')[1] ?? '';
      if (base64.length > 0 && base64.length <= MAX_SPOTIFY_COVER_BASE64_BYTES) {
        return {
          base64,
          dataUrl: outputDataUrl,
          byteSize: base64.length,
          width: dimension,
          height: dimension,
        };
      }
    }
  }

  throw new Error(
    'Image could not be compressed under Spotify’s 256 KB JPEG limit. Try a simpler image.',
  );
}

export function formatSpotifyError(error: unknown): {
  title: string;
  detail: string;
  status?: number;
} {
  if (error instanceof SpotifyApiError) {
    if (error.status === 401) {
      return {
        status: 401,
        title: 'Spotify session expired',
        detail: 'Please sign out and reconnect with Spotify to refresh your access token.',
      };
    }
    if (error.status === 403) {
      return {
        status: 403,
        title: 'Spotify access restricted (403)',
        detail:
          error.message ||
          'Spotify Development Mode restricts reading or editing playlists you do not own, or requires your account to be listed under User Management (with Spotify Premium).',
      };
    }
    if (error.status === 429) {
      const retryNote = error.retryAfterSeconds
        ? ` Try again in ${error.retryAfterSeconds}s.`
        : ' Please wait a moment and try again.';
      return {
        status: 429,
        title: 'Spotify rate limit reached',
        detail: `Too many requests in a short window.${retryNote}`,
      };
    }
    return {
      status: error.status,
      title: `Spotify API error (${error.status})`,
      detail: error.message,
    };
  }

  if (error instanceof Error) {
    return {
      title: 'Action failed',
      detail: error.message,
    };
  }

  return {
    title: 'Unexpected error',
    detail: 'An unknown error occurred while communicating with Spotify.',
  };
}
