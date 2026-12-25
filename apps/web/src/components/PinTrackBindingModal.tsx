import { useState, type FormEvent } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { YouTubeIcon } from './YouTubeIcon';
import { TidalIcon } from './TidalIcon';
import { AppleMusicIcon } from './AppleMusicIcon';
import { formatDuration } from '../lib/playlistUtils';
import type { HydratedAppleMusicTrack } from '../lib/appleMusicService';
import type {
  CanonicalTrack,
  HydratedTidalTrack,
  SearchTrackResult,
  SearchTracksPage,
} from '../types/playlist';

interface PinTrackBindingModalProps {
  track: CanonicalTrack | null;
  spotifyConnected: boolean;
  youtubeConnected: boolean;
  tidalConnected: boolean;
  appleMusicConnected?: boolean;
  onClose: () => void;
  onPinYouTube: (trackId: string, urlOrVideoId: string) => Promise<void>;
  onSearchSpotify?: (query: string) => Promise<SearchTracksPage>;
  onPinSpotify: (trackId: string, match: SearchTrackResult) => Promise<void>;
  onPinTidalByUrlOrId?: (trackId: string, urlOrId: string) => Promise<void>;
  onSearchTidal?: (query: string) => Promise<HydratedTidalTrack[]>;
  onPinTidalTrack?: (
    trackId: string,
    match: HydratedTidalTrack,
  ) => Promise<void>;
  onPinAppleMusicByUrlOrId?: (trackId: string, urlOrId: string) => Promise<void>;
  onSearchAppleMusic?: (query: string) => Promise<HydratedAppleMusicTrack[]>;
  onPinAppleMusicTrack?: (
    trackId: string,
    match: HydratedAppleMusicTrack,
  ) => Promise<void>;
}

export function PinTrackBindingModal({
  track,
  spotifyConnected,
  youtubeConnected,
  tidalConnected,
  appleMusicConnected = false,
  onClose,
  onPinYouTube,
  onSearchSpotify,
  onPinSpotify,
  onPinTidalByUrlOrId,
  onSearchTidal,
  onPinTidalTrack,
  onPinAppleMusicByUrlOrId,
  onSearchAppleMusic,
  onPinAppleMusicTrack,
}: PinTrackBindingModalProps) {
  const [ytInput, setYtInput] = useState('');
  const [isPinningYt, setIsPinningYt] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);

  const [spQuery, setSpQuery] = useState('');
  const [spResults, setSpResults] = useState<SearchTrackResult[]>([]);
  const [isSearchingSp, setIsSearchingSp] = useState(false);
  const [pinningSpUri, setPinningSpUri] = useState<string | null>(null);

  const [tdInput, setTdInput] = useState('');
  const [isPinningTdUrl, setIsPinningTdUrl] = useState(false);
  const [tdError, setTdError] = useState<string | null>(null);
  const [tdQuery, setTdQuery] = useState('');
  const [tdResults, setTdResults] = useState<HydratedTidalTrack[]>([]);
  const [isSearchingTd, setIsSearchingTd] = useState(false);
  const [pinningTdId, setPinningTdId] = useState<string | null>(null);

  const [amInput, setAmInput] = useState('');
  const [isPinningAmUrl, setIsPinningAmUrl] = useState(false);
  const [amError, setAmError] = useState<string | null>(null);
  const [amQuery, setAmQuery] = useState('');
  const [amResults, setAmResults] = useState<HydratedAppleMusicTrack[]>([]);
  const [isSearchingAm, setIsSearchingAm] = useState(false);
  const [pinningAmId, setPinningAmId] = useState<string | null>(null);

  if (!track) return null;

  const handlePinYouTube = async (event: FormEvent) => {
    event.preventDefault();
    if (!ytInput.trim() || isPinningYt) return;
    setIsPinningYt(true);
    setYtError(null);
    try {
      await onPinYouTube(track.id, ytInput.trim());
      setYtInput('');
    } catch (err) {
      setYtError(err instanceof Error ? err.message : 'Failed to pin video.');
    } finally {
      setIsPinningYt(false);
    }
  };

  const handleSearchSpotify = async (event: FormEvent) => {
    event.preventDefault();
    if (!onSearchSpotify) return;
    const q = (spQuery.trim() || `${track.artists[0] ?? ''} ${track.title}`).trim();
    if (!q) return;
    setIsSearchingSp(true);
    try {
      const page = await onSearchSpotify(q);
      setSpResults(page.items);
    } finally {
      setIsSearchingSp(false);
    }
  };

  const handlePinSpotify = async (result: SearchTrackResult) => {
    setPinningSpUri(result.uri);
    try {
      await onPinSpotify(track.id, result);
      setSpResults([]);
    } finally {
      setPinningSpUri(null);
    }
  };

  const handlePinTidalUrl = async (event: FormEvent) => {
    event.preventDefault();
    if (!onPinTidalByUrlOrId || !tdInput.trim() || isPinningTdUrl) return;
    setIsPinningTdUrl(true);
    setTdError(null);
    try {
      await onPinTidalByUrlOrId(track.id, tdInput.trim());
      setTdInput('');
    } catch (err) {
      setTdError(
        err instanceof Error ? err.message : 'Failed to pin TIDAL track.',
      );
    } finally {
      setIsPinningTdUrl(false);
    }
  };

  const handleSearchTidal = async (event: FormEvent) => {
    event.preventDefault();
    if (!onSearchTidal) return;
    const q = (tdQuery.trim() || `${track.artists[0] ?? ''} ${track.title}`).trim();
    if (!q) return;
    setIsSearchingTd(true);
    setTdError(null);
    try {
      const items = await onSearchTidal(q);
      setTdResults(items);
    } catch (err) {
      setTdError(
        err instanceof Error ? err.message : 'TIDAL catalog search failed.',
      );
    } finally {
      setIsSearchingTd(false);
    }
  };

  const handlePinTidalMatch = async (match: HydratedTidalTrack) => {
    if (!onPinTidalTrack) return;
    setPinningTdId(match.id);
    setTdError(null);
    try {
      await onPinTidalTrack(track.id, match);
      setTdResults([]);
    } catch (err) {
      setTdError(
        err instanceof Error ? err.message : 'Failed to pin TIDAL track.',
      );
    } finally {
      setPinningTdId(null);
    }
  };

  const handlePinAppleMusicUrl = async (event: FormEvent) => {
    event.preventDefault();
    if (!onPinAppleMusicByUrlOrId || !amInput.trim() || isPinningAmUrl) return;
    setIsPinningAmUrl(true);
    setAmError(null);
    try {
      await onPinAppleMusicByUrlOrId(track.id, amInput.trim());
      setAmInput('');
    } catch (err) {
      setAmError(
        err instanceof Error ? err.message : 'Failed to pin Apple Music track.',
      );
    } finally {
      setIsPinningAmUrl(false);
    }
  };

  const handleSearchAppleMusic = async (event: FormEvent) => {
    event.preventDefault();
    if (!onSearchAppleMusic) return;
    const q = (amQuery.trim() || `${track.title} ${track.artists[0] ?? ''}`).trim();
    if (!q) return;
    setIsSearchingAm(true);
    setAmError(null);
    try {
      const items = await onSearchAppleMusic(q);
      setAmResults(items);
    } catch (err) {
      setAmError(
        err instanceof Error
          ? err.message
          : 'Apple Music catalog search failed.',
      );
    } finally {
      setIsSearchingAm(false);
    }
  };

  const handlePinAppleMusicMatch = async (match: HydratedAppleMusicTrack) => {
    if (!onPinAppleMusicTrack) return;
    setPinningAmId(match.catalogId);
    setAmError(null);
    try {
      await onPinAppleMusicTrack(track.id, match);
      setAmResults([]);
    } catch (err) {
      setAmError(
        err instanceof Error ? err.message : 'Failed to pin Apple Music track.',
      );
    } finally {
      setPinningAmId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/10 shadow-2xl overflow-hidden max-h-[92dvh] sm:max-h-[88dvh] flex flex-col">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-white truncate">
              Track Cross-Platform Links
            </h2>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {track.title} · {track.artists.join(', ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close track links modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 space-y-5 overflow-y-auto">
          {/* YouTube Binding */}
          <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                <YouTubeIcon className="w-4 h-4" />
                YouTube / YouTube Music
              </span>
              {track.youtube ? (
                <a
                  href={track.youtube.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-zinc-300 hover:text-white inline-flex items-center gap-1"
                >
                  Open in YT Music
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-[11px] text-zinc-500">Not linked</span>
              )}
            </div>

            {track.youtube && (
              <div className="text-xs text-zinc-300 bg-white/[0.03] rounded-lg px-3 py-2 border border-white/[0.06]">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium text-white truncate">
                    {track.youtube.title}
                  </p>
                  {track.youtube.isAutoGeneratedMusic ? (
                    <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[#1ed760]/15 text-[#1ed760] border border-[#1ed760]/30">
                      ATV Song
                    </span>
                  ) : (
                    <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-medium bg-amber-500/15 text-amber-300 border border-amber-400/25">
                      Video
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  {track.youtube.channelTitle} ·{' '}
                  {formatDuration(track.youtube.durationMs)} · matched via{' '}
                  <span className="font-mono">{track.youtube.matchedBy}</span>
                </p>
              </div>
            )}

            <form onSubmit={handlePinYouTube} className="space-y-2">
              <label className="block text-[11px] text-zinc-400">
                Pin a YouTube URL or 11-char video ID (uses 1 general unit, 0
                search quota)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={ytInput}
                  onChange={(e) => setYtInput(e.target.value)}
                  placeholder="https://music.youtube.com/watch?v=..."
                  disabled={!youtubeConnected}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#141820] border border-white/10 focus:border-rose-400/60 focus:outline-none text-base sm:text-xs min-w-0 font-mono text-white placeholder:text-zinc-600 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!youtubeConnected || !ytInput.trim() || isPinningYt}
                  className="px-3 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                >
                  {isPinningYt ? 'Verifying…' : 'Pin Video'}
                </button>
              </div>
              {!youtubeConnected && (
                <p className="text-[11px] text-zinc-500">
                  Connect YouTube to verify and pin video URLs via official{' '}
                  <code className="font-mono">videos.list</code>.
                </p>
              )}
              {ytError && <p className="text-[11px] text-rose-300">{ytError}</p>}
            </form>
          </div>

          {/* Spotify Binding */}
          <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1ed760]">
                <span className="w-2 h-2 rounded-full bg-[#1ed760]" />
                Spotify
              </span>
              {track.spotify?.externalUrl ? (
                <a
                  href={track.spotify.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-zinc-300 hover:text-white inline-flex items-center gap-1"
                >
                  Open track
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-[11px] text-zinc-500">Not linked</span>
              )}
            </div>

            {track.spotify && (
              <div className="text-xs text-zinc-300 bg-white/[0.03] rounded-lg px-3 py-2 border border-white/[0.06] font-mono">
                {track.spotify.uri}
              </div>
            )}

            <form onSubmit={handleSearchSpotify} className="space-y-2">
              <label className="block text-[11px] text-zinc-400">
                Search official Spotify catalog to pin or replace binding
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={spQuery}
                  onChange={(e) => setSpQuery(e.target.value)}
                  placeholder={`${track.artists[0] ?? ''} ${track.title}`.trim()}
                  disabled={!spotifyConnected}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#141820] border border-white/10 focus:border-[#1ed760]/60 focus:outline-none text-base sm:text-xs min-w-0 text-white placeholder:text-zinc-500 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!spotifyConnected || isSearchingSp}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                >
                  {isSearchingSp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  Search
                </button>
              </div>
            </form>

            {spResults.length > 0 && (
              <div className="space-y-1 max-h-44 overflow-y-auto pt-1">
                {spResults.map((res) => (
                  <div
                    key={res.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-white truncate">
                        {res.name}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {res.artists.join(', ')} · {formatDuration(res.durationMs)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pinningSpUri === res.uri}
                      onClick={() => void handlePinSpotify(res)}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1ed760]/15 hover:bg-[#1ed760] text-[#1ed760] hover:text-zinc-950 font-medium transition-colors cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      Pin
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* TIDAL Binding */}
          <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                <TidalIcon className="w-4 h-4" />
                TIDAL
              </span>
              {track.tidal?.externalUrl ? (
                <a
                  href={track.tidal.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-zinc-300 hover:text-white inline-flex items-center gap-1"
                >
                  Open in TIDAL
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-[11px] text-zinc-500">Not linked</span>
              )}
            </div>

            {track.tidal && (
              <div className="text-xs text-zinc-300 bg-white/[0.03] rounded-lg px-3 py-2 border border-white/[0.06]">
                <p className="font-medium text-white truncate">
                  {track.tidal.title}
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  {track.tidal.artists.join(', ')} ·{' '}
                  {formatDuration(track.tidal.durationMs)} · ID{' '}
                  <span className="font-mono">{track.tidal.id}</span>
                  {track.tidal.isrc ? ` · ISRC ${track.tidal.isrc}` : ''}
                </p>
              </div>
            )}

            <form onSubmit={handlePinTidalUrl} className="space-y-2">
              <label className="block text-[11px] text-zinc-400">
                Pin a TIDAL track URL or numeric track ID
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={tdInput}
                  onChange={(e) => setTdInput(e.target.value)}
                  placeholder="https://listen.tidal.com/track/123456789"
                  className="flex-1 px-3 py-2 rounded-lg bg-[#141820] border border-white/10 focus:border-cyan-400/60 focus:outline-none text-base sm:text-xs min-w-0 font-mono text-white placeholder:text-zinc-600"
                />
                <button
                  type="submit"
                  disabled={!tdInput.trim() || isPinningTdUrl}
                  className="px-3 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                >
                  {isPinningTdUrl ? 'Pinning…' : 'Pin ID'}
                </button>
              </div>
            </form>

            <form onSubmit={handleSearchTidal} className="space-y-2">
              <label className="block text-[11px] text-zinc-400">
                Or search official TIDAL catalog
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={tdQuery}
                  onChange={(e) => setTdQuery(e.target.value)}
                  placeholder={`${track.artists[0] ?? ''} ${track.title}`.trim()}
                  disabled={!tidalConnected}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#141820] border border-white/10 focus:border-cyan-400/60 focus:outline-none text-base sm:text-xs min-w-0 text-white placeholder:text-zinc-500 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!tidalConnected || isSearchingTd}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                >
                  {isSearchingTd ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  Search
                </button>
              </div>
              {!tidalConnected && (
                <p className="text-[11px] text-zinc-500">
                  Connect TIDAL to search the official catalog or verify track
                  metadata automatically.
                </p>
              )}
              {tdError && <p className="text-[11px] text-rose-300">{tdError}</p>}
            </form>

            {tdResults.length > 0 && (
              <div className="space-y-1 max-h-44 overflow-y-auto pt-1">
                {tdResults.map((res) => (
                  <div
                    key={res.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-white truncate">
                        {res.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {res.artists.join(', ')} ·{' '}
                        {formatDuration(res.durationMs)}
                        {res.isrc ? ` · ${res.isrc}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pinningTdId === res.id}
                      onClick={() => void handlePinTidalMatch(res)}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-400 text-cyan-300 hover:text-zinc-950 font-medium transition-colors cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      Pin
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Apple Music Binding */}
          <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#ff5c70]">
                <AppleMusicIcon className="w-4 h-4" />
                Apple Music
              </span>
              {track.appleMusic?.externalUrl ? (
                <a
                  href={track.appleMusic.externalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-zinc-300 hover:text-white inline-flex items-center gap-1"
                >
                  Open in Apple Music
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-[11px] text-zinc-500">Not linked</span>
              )}
            </div>

            {track.appleMusic && (
              <div className="text-xs text-zinc-300 bg-white/[0.03] rounded-lg px-3 py-2 border border-white/[0.06]">
                <p className="font-medium text-white truncate">
                  {track.appleMusic.title}
                </p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  {track.appleMusic.artists.join(', ')} ·{' '}
                  {formatDuration(track.appleMusic.durationMs)} · ID{' '}
                  <span className="font-mono">
                    {track.appleMusic.catalogId}
                  </span>
                  {track.appleMusic.isrc
                    ? ` · ISRC ${track.appleMusic.isrc}`
                    : ''}
                </p>
              </div>
            )}

            <form onSubmit={handlePinAppleMusicUrl} className="space-y-2">
              <label className="block text-[11px] text-zinc-400">
                Pin an Apple Music song URL or numeric catalog ID
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={amInput}
                  onChange={(e) => setAmInput(e.target.value)}
                  placeholder="https://music.apple.com/us/song/.../1234567890"
                  className="flex-1 px-3 py-2 rounded-lg bg-[#141820] border border-white/10 focus:border-[#fa233b]/60 focus:outline-none text-base sm:text-xs min-w-0 font-mono text-white placeholder:text-zinc-600"
                />
                <button
                  type="submit"
                  disabled={!amInput.trim() || isPinningAmUrl}
                  className="px-3 py-2 rounded-lg bg-[#fa233b] hover:bg-[#ff3b52] disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                >
                  {isPinningAmUrl ? 'Pinning…' : 'Pin ID'}
                </button>
              </div>
            </form>

            <form onSubmit={handleSearchAppleMusic} className="space-y-2">
              <label className="block text-[11px] text-zinc-400">
                Or search official Apple Music catalog
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={amQuery}
                  onChange={(e) => setAmQuery(e.target.value)}
                  placeholder={`${track.title} ${track.artists[0] ?? ''}`.trim()}
                  disabled={!appleMusicConnected}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#141820] border border-white/10 focus:border-[#fa233b]/60 focus:outline-none text-base sm:text-xs min-w-0 text-white placeholder:text-zinc-500 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!appleMusicConnected || isSearchingAm}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#fa233b] hover:bg-[#ff3b52] disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                >
                  {isSearchingAm ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5" />
                  )}
                  Search
                </button>
              </div>
              {!appleMusicConnected && (
                <p className="text-[11px] text-zinc-500">
                  Connect Apple Music to search the official catalog or verify
                  track metadata automatically.
                </p>
              )}
              {amError && <p className="text-[11px] text-rose-300">{amError}</p>}
            </form>

            {amResults.length > 0 && (
              <div className="space-y-1 max-h-44 overflow-y-auto pt-1">
                {amResults.map((res) => (
                  <div
                    key={res.catalogId}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.06] text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-white truncate">
                        {res.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {res.artists.join(', ')} ·{' '}
                        {formatDuration(res.durationMs)}
                        {res.isrc ? ` · ${res.isrc}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pinningAmId === res.catalogId}
                      onClick={() => void handlePinAppleMusicMatch(res)}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#fa233b]/15 hover:bg-[#fa233b] text-[#ff5c70] hover:text-white font-medium transition-colors cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      Pin
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
