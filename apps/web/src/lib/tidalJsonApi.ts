import type {
  CanonicalTrack,
  MatchConfidenceTier,
  RemoteTidalTrackSnapshot,
  TidalAccessType,
  TidalMatchCandidate,
  TidalPlaylistSummary,
} from '../types/playlist';
import { toTidalPlaylistUrl, toTidalTrackUrl } from './tidalConfig';

export interface JsonApiResourceIdentifier {
  id: string;
  type: string;
  meta?: Record<string, unknown>;
}

export interface JsonApiRelationship {
  data?: JsonApiResourceIdentifier | JsonApiResourceIdentifier[] | null;
}

export interface JsonApiResourceObject {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, JsonApiRelationship | undefined>;
}

export interface TidalArtworkFile {
  href: string;
  meta?: {
    width?: number;
    height?: number;
  };
}

export interface HydratedTidalTrack extends RemoteTidalTrackSnapshot {
  popularity: number;
}

export function parseTidalIsoDurationMs(
  iso: string | null | undefined,
): number {
  if (!iso) return 0;
  const match = iso.match(
    /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/,
  );
  if (!match) return 0;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  return Math.round(
    (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000,
  );
}

/**
 * Extracts `page[cursor]` from a TIDAL JSON:API `links.next` URI.
 */
export function extractCursorFromNextLink(
  nextLink: string | null | undefined,
): string | null {
  if (!nextLink) return null;
  try {
    const parsed = new URL(nextLink, 'https://openapi.tidal.com');
    const cursor = parsed.searchParams.get('page[cursor]');
    return cursor && cursor.trim() ? cursor : null;
  } catch {
    return null;
  }
}

export function buildIncludedIndex(
  included?: ReadonlyArray<JsonApiResourceObject>,
): Map<string, JsonApiResourceObject> {
  const index = new Map<string, JsonApiResourceObject>();
  if (!included) return index;
  for (const resource of included) {
    if (resource && resource.type && resource.id) {
      index.set(`${resource.type}:${resource.id}`, resource);
    }
  }
  return index;
}

function getRelationshipIdentifiers(
  resource: JsonApiResourceObject | undefined,
  relName: string,
): JsonApiResourceIdentifier[] {
  const data = resource?.relationships?.[relName]?.data;
  if (!data) return [];
  return Array.isArray(data) ? data : [data];
}

export function selectBestArtworkUrl(
  artworkResource: JsonApiResourceObject | undefined,
  preferredSize = 640,
): string | null {
  const attrs = artworkResource?.attributes as
    | { files?: TidalArtworkFile[]; mediaType?: string }
    | undefined;
  const files = attrs?.files;
  if (!Array.isArray(files) || files.length === 0) return null;

  const validFiles = files.filter((file) => typeof file?.href === 'string' && file.href);
  if (validFiles.length === 0) return null;

  const sorted = [...validFiles].sort((a, b) => {
    const aSize = a.meta?.width ?? a.meta?.height ?? 0;
    const bSize = b.meta?.width ?? b.meta?.height ?? 0;
    const aDist = Math.abs(aSize - preferredSize);
    const bDist = Math.abs(bSize - preferredSize);
    return aDist - bDist;
  });

  return sorted[0]?.href ?? null;
}

export function resolvePlaylistFromJsonApi(
  playlistObj: JsonApiResourceObject,
  includedIndex: Map<string, JsonApiResourceObject>,
): TidalPlaylistSummary {
  const attrs = (playlistObj.attributes ?? {}) as {
    name?: string;
    description?: string;
    accessType?: TidalAccessType;
    numberOfItems?: number;
    lastModifiedAt?: string;
  };

  const coverRef = getRelationshipIdentifiers(playlistObj, 'coverArt')[0];
  const coverResource = coverRef
    ? includedIndex.get(`${coverRef.type}:${coverRef.id}`) ??
      includedIndex.get(`artworks:${coverRef.id}`)
    : undefined;

  return {
    id: playlistObj.id,
    name: attrs.name?.trim() || 'Untitled TIDAL Playlist',
    description: attrs.description ?? '',
    accessType: attrs.accessType ?? 'UNLISTED',
    itemCount: typeof attrs.numberOfItems === 'number' ? attrs.numberOfItems : 0,
    coverImageUrl: selectBestArtworkUrl(coverResource),
    lastModifiedAt: attrs.lastModifiedAt ?? '',
    externalUrl: toTidalPlaylistUrl(playlistObj.id),
  };
}

export function resolveTrackFromJsonApi(
  trackObj: JsonApiResourceObject,
  includedIndex: Map<string, JsonApiResourceObject>,
  itemMeta?: { itemId?: string; addedAt?: string },
): HydratedTidalTrack {
  const attrs = (trackObj.attributes ?? {}) as {
    title?: string;
    version?: string;
    duration?: string;
    explicit?: boolean;
    isrc?: string;
    popularity?: number;
  };

  const rawTitle = attrs.title?.trim() || 'Untitled Track';
  const version = attrs.version?.trim() || null;
  const fullTitle =
    version && !rawTitle.toLowerCase().includes(version.toLowerCase())
      ? `${rawTitle} (${version})`
      : rawTitle;

  const artistRefs = getRelationshipIdentifiers(trackObj, 'artists');
  const artists = artistRefs
    .map((ref) => {
      const artistObj =
        includedIndex.get(`${ref.type}:${ref.id}`) ??
        includedIndex.get(`artists:${ref.id}`);
      const name = (artistObj?.attributes as { name?: string } | undefined)?.name;
      return name?.trim() ?? '';
    })
    .filter(Boolean);

  const albumRef = getRelationshipIdentifiers(trackObj, 'albums')[0];
  const albumObj = albumRef
    ? includedIndex.get(`${albumRef.type}:${albumRef.id}`) ??
      includedIndex.get(`albums:${albumRef.id}`)
    : undefined;
  const albumAttrs = (albumObj?.attributes ?? {}) as {
    title?: string;
    releaseDate?: string;
  };

  let artworkUrl: string | null = null;
  if (albumObj) {
    const coverRef = getRelationshipIdentifiers(albumObj, 'coverArt')[0];
    const coverObj = coverRef
      ? includedIndex.get(`${coverRef.type}:${coverRef.id}`) ??
        includedIndex.get(`artworks:${coverRef.id}`)
      : undefined;
    artworkUrl = selectBestArtworkUrl(coverObj);
  }

  return {
    id: trackObj.id,
    metaItemId: itemMeta?.itemId,
    title: fullTitle,
    version,
    artists: artists.length > 0 ? artists : ['Unknown Artist'],
    album: albumAttrs.title?.trim() ?? '',
    durationMs: parseTidalIsoDurationMs(attrs.duration),
    artworkUrl,
    explicit: Boolean(attrs.explicit),
    isrc: attrs.isrc ? attrs.isrc.trim().toUpperCase() : null,
    releaseDate: albumAttrs.releaseDate ?? null,
    addedAt: itemMeta?.addedAt ?? '',
    externalUrl: toTidalTrackUrl(trackObj.id),
    popularity: typeof attrs.popularity === 'number' ? attrs.popularity : 0,
  };
}

// ---- Catalog Candidate Scoring (ISRC-First + Metadata Scoring) ----

const VARIANT_PENALTY_TERMS = [
  'karaoke',
  'instrumental',
  'sped up',
  'slowed',
  'nightcore',
  '8d',
  'acoustic',
  'cover',
  'remix',
  'live',
  'a cappella',
  'acapella',
];

function cleanComparableTitle(raw: string): string {
  return raw
    .replace(
      /\s*[\(\[](?:remaster(?:ed)?(?:\s*\d{4})?|deluxe(?:\s*edition)?|radio\s*edit|explicit|clean|album\s*version|single\s*version|mono|stereo|feat\.?[^)\]]*|ft\.?[^)\]]*)[\)\]]/gi,
      '',
    )
    .replace(
      /\s*-\s*(?:remaster(?:ed)?(?:\s*\d{4})?|radio\s*edit|single\s*version|album\s*version).*$/gi,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeComparable(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function diceTokenOverlap(a: string, b: string): number {
  const tokensA = new Set(normalizeComparable(a).split(' ').filter(Boolean));
  const tokensB = new Set(normalizeComparable(b).split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let shared = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) shared += 1;
  }
  return (2 * shared) / (tokensA.size + tokensB.size);
}

function classifyConfidence(score: number): MatchConfidenceTier {
  if (score >= 0.92) return 'exact';
  if (score >= 0.78) return 'high';
  if (score >= 0.6) return 'medium';
  if (score >= 0.4) return 'low';
  return 'unmatched';
}

export function scoreTidalCandidate(
  track: CanonicalTrack,
  candidate: HydratedTidalTrack,
): TidalMatchCandidate {
  // Exact ISRC match is definitive across Spotify <-> Local <-> TIDAL
  if (
    track.isrc &&
    candidate.isrc &&
    track.isrc.trim().toUpperCase() === candidate.isrc.trim().toUpperCase()
  ) {
    return {
      id: candidate.id,
      title: candidate.title,
      artists: candidate.artists,
      album: candidate.album,
      durationMs: candidate.durationMs,
      artworkUrl: candidate.artworkUrl,
      externalUrl: candidate.externalUrl,
      isrc: candidate.isrc,
      explicit: candidate.explicit,
      popularity: candidate.popularity,
      score: 1,
      confidence: 'exact',
      reasons: ['exact ISRC match'],
    };
  }

  const reasons: string[] = [];
  const targetTitle = cleanComparableTitle(track.title);
  const candidateTitle = cleanComparableTitle(candidate.title);
  const targetTitleNorm = normalizeComparable(targetTitle);
  const candidateTitleNorm = normalizeComparable(candidateTitle);

  // 1. Title similarity (0 .. 0.44)
  let titleSim = diceTokenOverlap(targetTitle, candidateTitle);
  if (targetTitleNorm && targetTitleNorm === candidateTitleNorm) {
    titleSim = 1;
  } else if (
    targetTitleNorm &&
    candidateTitleNorm &&
    (candidateTitleNorm.includes(targetTitleNorm) ||
      targetTitleNorm.includes(candidateTitleNorm))
  ) {
    titleSim = Math.max(titleSim, 0.88);
  }
  const titleScore = titleSim * 0.44;
  if (titleSim >= 0.85) reasons.push('strong title match');

  // 2. Artist similarity (0 .. 0.30)
  const candArtistJoined = candidate.artists.join(' ');
  const candArtistNorm = normalizeComparable(candArtistJoined);
  let bestArtistSim = 0;
  for (const artist of track.artists) {
    const artistNorm = normalizeComparable(artist);
    if (!artistNorm) continue;
    if (candArtistNorm.includes(artistNorm)) {
      bestArtistSim = 1;
      break;
    }
    for (const candArtist of candidate.artists) {
      bestArtistSim = Math.max(
        bestArtistSim,
        diceTokenOverlap(artist, candArtist),
      );
    }
  }
  const artistScore = bestArtistSim * 0.3;
  if (bestArtistSim >= 0.8) reasons.push('artist match');

  // 3. Duration closeness (0 .. 0.18, or penalty)
  let durationScore = 0.08;
  if (track.durationMs > 0 && candidate.durationMs > 0) {
    const diffSec = Math.abs(track.durationMs - candidate.durationMs) / 1000;
    if (diffSec <= 3) {
      durationScore = 0.18;
      reasons.push(`duration within ${Math.round(diffSec)}s`);
    } else if (diffSec <= 8) {
      durationScore = 0.13;
      reasons.push(`duration ±${Math.round(diffSec)}s`);
    } else if (diffSec <= 20) {
      durationScore = 0.05;
    } else if (diffSec <= 45) {
      durationScore = -0.08;
      reasons.push(`duration differs by ${Math.round(diffSec)}s`);
    } else {
      durationScore = -0.22;
      reasons.push(`large duration mismatch (${Math.round(diffSec)}s)`);
    }
  }

  // 4. Album / Explicit / Popularity tie-breakers (0 .. 0.08)
  let bonus = 0;
  if (track.album && candidate.album) {
    const albumSim = diceTokenOverlap(
      cleanComparableTitle(track.album),
      cleanComparableTitle(candidate.album),
    );
    if (albumSim >= 0.7) {
      bonus += 0.05;
      reasons.push('album match');
    }
  }
  if (track.explicit === candidate.explicit) {
    bonus += 0.015;
  }
  if (candidate.popularity > 0) {
    bonus += Math.min(0.015, candidate.popularity * 0.015);
  }

  // 5. Variant penalty
  let penalty = 0;
  const trackLower = track.title.toLowerCase();
  const candLower = candidate.title.toLowerCase();
  for (const term of VARIANT_PENALTY_TERMS) {
    if (candLower.includes(term) && !trackLower.includes(term)) {
      penalty += 0.2;
      reasons.push(`unexpected "${term}"`);
    }
  }

  const rawScore = titleScore + artistScore + durationScore + bonus - penalty;
  const clamped = Math.max(0, Math.min(0.99, Number(rawScore.toFixed(3))));

  return {
    id: candidate.id,
    title: candidate.title,
    artists: candidate.artists,
    album: candidate.album,
    durationMs: candidate.durationMs,
    artworkUrl: candidate.artworkUrl,
    externalUrl: candidate.externalUrl,
    isrc: candidate.isrc,
    explicit: candidate.explicit,
    popularity: candidate.popularity,
    score: clamped,
    confidence: classifyConfidence(clamped),
    reasons,
  };
}

/**
 * Picks the best TIDAL edition when multiple tracks match the same ISRC
 * (preferring matching explicit flag, closest album title, and highest popularity).
 */
export function pickBestIsrcEdition(
  track: CanonicalTrack,
  editions: HydratedTidalTrack[],
): HydratedTidalTrack | null {
  if (editions.length === 0) return null;
  if (editions.length === 1) return editions[0];

  const ranked = [...editions].sort((a, b) => {
    const aExp = a.explicit === track.explicit ? 1 : 0;
    const bExp = b.explicit === track.explicit ? 1 : 0;
    if (aExp !== bExp) return bExp - aExp;

    if (track.album) {
      const aAlb = diceTokenOverlap(track.album, a.album);
      const bAlb = diceTokenOverlap(track.album, b.album);
      if (Math.abs(aAlb - bAlb) > 0.15) return bAlb - aAlb;
    }

    return b.popularity - a.popularity;
  });

  return ranked[0] ?? null;
}
