import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  CopyPlus,
  Disc3,
  Download,
  ExternalLink,
  Globe,
  Lock,
  Music2,
  Search,
  User,
} from 'lucide-react';
import {
  formatDuration,
  formatTotalRuntime,
  sanitizeFilename,
  triggerTextDownload,
} from '../lib/playlistUtils';
import type { PublicPlaylistView as PublicPlaylistData } from '../types/playlist';
import { YouTubeIcon } from './YouTubeIcon';
import { TidalIcon } from './TidalIcon';
import { AppleMusicIcon } from './AppleMusicIcon';
import { EmailSignInCard } from './EmailSignInCard';

interface PublicPlaylistViewProps {
  shareId: string;
  playlist: PublicPlaylistData | null;
  isLoading: boolean;
  errorMessage: string | null;
  isSignedIn: boolean;
  authRequired: boolean;
  isCloning: boolean;
  isSigningIn: boolean;
  emailLinkSentTo: string | null;
  needsEmailConfirmation: boolean;
  authError: string | null;
  onSendEmailLink: (email: string) => Promise<void>;
  onConfirmEmailLink: (email: string) => Promise<void>;
  onResetEmailState: () => void;
  onCloneToLibrary: () => Promise<void>;
  onOpenStudio: () => void;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function buildPublicCsv(playlist: PublicPlaylistData): string {
  const header = [
    'Position',
    'Title',
    'Artists',
    'Album',
    'Duration',
    'ISRC',
    'Spotify URL',
    'YouTube URL',
    'TIDAL URL',
    'Apple Music URL',
    'Added At',
  ];
  const rows = playlist.tracks.map((trk) => [
    String(trk.position + 1),
    trk.title,
    trk.artists.join('; '),
    trk.album,
    formatDuration(trk.durationMs),
    trk.isrc ?? '',
    trk.spotifyUrl ?? '',
    trk.youtubeUrl ?? '',
    trk.tidalUrl ?? '',
    trk.appleMusicUrl ?? '',
    trk.addedAt,
  ]);
  return [header, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
}

export function PublicPlaylistView({
  shareId,
  playlist,
  isLoading,
  errorMessage,
  isSignedIn,
  authRequired,
  isCloning,
  isSigningIn,
  emailLinkSentTo,
  needsEmailConfirmation,
  authError,
  onSendEmailLink,
  onConfirmEmailLink,
  onResetEmailState,
  onCloneToLibrary,
  onOpenStudio,
}: PublicPlaylistViewProps) {
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);
  const [showSignInPrompt, setShowSignInPrompt] = useState(false);

  const filteredTracks = useMemo(() => {
    if (!playlist) return [];
    const q = search.trim().toLowerCase();
    if (!q) return playlist.tracks;
    return playlist.tracks.filter(
      (trk) =>
        trk.title.toLowerCase().includes(q) ||
        trk.album.toLowerCase().includes(q) ||
        trk.artists.some((a) => a.toLowerCase().includes(q)),
    );
  }, [playlist, search]);

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/p/${encodeURIComponent(shareId)}`
      : `/p/${encodeURIComponent(shareId)}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  const handleCloneClick = () => {
    if (authRequired && !isSignedIn) {
      setShowSignInPrompt(true);
      return;
    }
    void onCloneToLibrary();
  };

  const handleExportCsv = () => {
    if (!playlist) return;
    triggerTextDownload(
      `${sanitizeFilename(playlist.name)}.csv`,
      buildPublicCsv(playlist),
      'text/csv;charset=utf-8',
    );
  };

  const handleExportJson = () => {
    if (!playlist) return;
    triggerTextDownload(
      `${sanitizeFilename(playlist.name)}.json`,
      JSON.stringify(playlist, null, 2),
      'application/json;charset=utf-8',
    );
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#0b0d10] text-[#f3f5f7]">
      {/* Header Bar */}
      <header className="h-14 border-b border-white/[0.07] bg-[#0e1116]/95 backdrop-blur-md px-3.5 sm:px-6 flex items-center justify-between gap-2.5 sticky top-0 z-20">
        <button
          type="button"
          onClick={onOpenStudio}
          className="flex items-center gap-2 sm:gap-2.5 cursor-pointer group min-w-0"
        >
          <div className="w-8 h-8 rounded-lg bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760] shrink-0">
            <Disc3 className="w-4 h-4" />
          </div>
          <span className="font-semibold tracking-tight text-white text-sm group-hover:text-[#1ed760] transition-colors">
            Seiri
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-500/12 border border-sky-400/25 text-sky-300">
            <Globe className="w-3 h-3" />
            Shared Playlist
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenStudio}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-zinc-200 transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Open Seiri Studio</span>
          <span className="sm:hidden">Studio</span>
        </button>
      </header>

      {isLoading ? (
        <main className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <Disc3 className="w-8 h-8 text-[#1ed760] animate-spin mb-3" />
          <p className="text-sm text-zinc-400">Loading shared playlist…</p>
        </main>
      ) : !playlist ? (
        <main className="flex-1 flex flex-col items-center justify-center p-6 sm:p-8 text-center">
          <div className="max-w-md w-full rounded-2xl bg-[#141820] border border-white/10 p-6 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-400 mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-white">
                Playlist unavailable
              </h1>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                {errorMessage ??
                  'This playlist is either private, its share link was reset, or it no longer exists.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenStudio}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              Go to Seiri Studio
            </button>
          </div>
        </main>
      ) : (
        <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-5 sm:space-y-6">
          {/* Hero */}
          <section className="rounded-2xl border border-white/[0.08] bg-gradient-to-b from-[#161b23] to-[#10141a] p-4 sm:p-6 space-y-4 sm:space-y-5">
            <div className="flex items-start sm:items-end gap-4 sm:gap-5">
              <div className="w-20 h-20 sm:w-32 sm:h-32 rounded-xl sm:rounded-2xl overflow-hidden bg-zinc-900 ring-1 ring-white/10 shadow-xl shrink-0">
                {playlist.coverImageUrl ? (
                  <img
                    src={playlist.coverImageUrl}
                    alt={playlist.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-zinc-600 bg-gradient-to-br from-zinc-800 to-zinc-900">
                    <Music2 className="w-8 h-8 sm:w-10 sm:h-10" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1.5 sm:space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-200">
                    <Globe className="w-3 h-3" /> Public Playlist
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-400 min-w-0">
                    <User className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      Curated by{' '}
                      <span className="text-zinc-200">
                        {playlist.ownerDisplayName}
                      </span>
                    </span>
                  </span>
                </div>

                <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-white break-words">
                  {playlist.name}
                </h1>

                {playlist.description && (
                  <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-3xl">
                    {playlist.description}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400 tabular-nums pt-0.5">
                  <span className="text-zinc-200 font-medium">
                    {playlist.trackCount.toLocaleString()}{' '}
                    {playlist.trackCount === 1 ? 'track' : 'tracks'}
                  </span>
                  {playlist.totalDurationMs > 0 && (
                    <>
                      <span className="text-zinc-600">·</span>
                      <span>{formatTotalRuntime(playlist.totalDurationMs)}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Action & Outbound Links Bar */}
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/[0.07]">
              <button
                type="button"
                onClick={handleCloneClick}
                disabled={isCloning}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:opacity-50 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                {isCloning ? 'Saving copy…' : 'Save Copy to My Library'}
              </button>

              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#1ed760]" />
                    Link Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Link
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleExportCsv}
                disabled={playlist.tracks.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                disabled={playlist.tracks.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-zinc-200 transition-colors cursor-pointer disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                JSON
              </button>

              <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                {playlist.externalLinks.spotifyUrl && (
                  <a
                    href={playlist.externalLinks.spotifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1ed760]/12 hover:bg-[#1ed760]/22 border border-[#1ed760]/30 text-[11px] font-semibold text-[#1ed760]"
                  >
                    Spotify
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {playlist.externalLinks.youtubeUrl && (
                  <a
                    href={playlist.externalLinks.youtubeUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/22 border border-rose-500/30 text-[11px] font-semibold text-rose-300"
                  >
                    <YouTubeIcon className="w-3.5 h-3.5" />
                    YouTube Music
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {playlist.externalLinks.tidalUrl && (
                  <a
                    href={playlist.externalLinks.tidalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-500/12 hover:bg-cyan-500/22 border border-cyan-400/30 text-[11px] font-semibold text-cyan-200"
                  >
                    <TidalIcon className="w-3.5 h-3.5" />
                    TIDAL
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                {playlist.externalLinks.appleMusicUrl && (
                  <a
                    href={playlist.externalLinks.appleMusicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#fa233b]/12 hover:bg-[#fa233b]/22 border border-[#fa233b]/35 text-[11px] font-semibold text-[#ff5c70]"
                  >
                    <AppleMusicIcon className="w-3.5 h-3.5" />
                    Apple Music
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          </section>

          {/* Inline Email Sign-In prompt if visitor clicked Clone while signed out */}
          {showSignInPrompt && authRequired && !isSignedIn && (
            <section className="rounded-2xl border border-[#1ed760]/30 bg-[#12161e] p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white">
                  Sign in with your email to save a copy to your Seiri library
                </p>
                <button
                  type="button"
                  onClick={() => setShowSignInPrompt(false)}
                  className="text-xs text-zinc-400 hover:text-white cursor-pointer shrink-0"
                >
                  Close
                </button>
              </div>
              <EmailSignInCard
                isSubmitting={isSigningIn}
                sentToEmail={emailLinkSentTo}
                needsEmailConfirmation={needsEmailConfirmation}
                errorMessage={authError}
                onSendLink={onSendEmailLink}
                onConfirmEmailLink={onConfirmEmailLink}
                onResetSentState={onResetEmailState}
              />
            </section>
          )}

          {playlist.truncated && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 px-4 py-2.5 text-xs text-amber-200">
              Showing the first {playlist.tracks.length.toLocaleString()} of{' '}
              {playlist.trackCount.toLocaleString()} tracks in this shared view.
            </div>
          )}

          {/* Track List */}
          <section className="rounded-2xl border border-white/[0.07] bg-[#101319] overflow-hidden">
            <div className="px-3.5 sm:px-4 py-3 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2.5">
              <div className="relative flex-1 min-w-[200px] sm:max-w-sm">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter tracks, artists, or albums…"
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/50 focus:outline-none text-base sm:text-xs text-white placeholder:text-zinc-500"
                />
              </div>
              <span className="text-[11px] text-zinc-500 tabular-nums">
                {filteredTracks.length.toLocaleString()} of{' '}
                {playlist.tracks.length.toLocaleString()} shown
              </span>
            </div>

            {filteredTracks.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500">
                {playlist.tracks.length === 0
                  ? 'This playlist has no tracks yet.'
                  : 'No tracks match your filter.'}
              </div>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {filteredTracks.map((trk) => (
                  <div
                    key={`${trk.position}-${trk.title}-${trk.addedAt}`}
                    className="px-3.5 sm:px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-x-2.5 sm:gap-x-3 gap-y-1.5 hover:bg-white/[0.03] transition-colors"
                  >
                    <span className="w-6 sm:w-7 text-right text-xs text-zinc-500 font-mono tabular-nums shrink-0">
                      {trk.position + 1}
                    </span>

                    {trk.artworkUrl ? (
                      <img
                        src={trk.artworkUrl}
                        alt=""
                        loading="lazy"
                        className="w-9 h-9 rounded-md object-cover bg-zinc-900 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-md bg-zinc-800/80 flex items-center justify-center text-zinc-600 shrink-0">
                        <Music2 className="w-4 h-4" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium text-zinc-100 truncate">
                          {trk.title}
                        </span>
                        {trk.explicit && (
                          <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-zinc-700 text-zinc-300 shrink-0">
                            E
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 truncate">
                        {trk.artists.join(', ')}
                        {trk.album ? ` · ${trk.album}` : ''}
                      </p>
                    </div>

                    <div className="order-last sm:order-none w-full sm:w-auto pl-[4.25rem] sm:pl-0 flex flex-wrap items-center gap-1.5 shrink-0 empty:hidden">
                      {trk.spotifyUrl && (
                        <a
                          href={trk.spotifyUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open in Spotify"
                          className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#1ed760]/12 hover:bg-[#1ed760]/25 text-[#1ed760]"
                        >
                          SP
                        </a>
                      )}
                      {trk.youtubeUrl && (
                        <a
                          href={trk.youtubeUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open in YouTube Music"
                          className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-rose-500/12 hover:bg-rose-500/25 text-rose-300"
                        >
                          YT
                        </a>
                      )}
                      {trk.tidalUrl && (
                        <a
                          href={trk.tidalUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open in TIDAL"
                          className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-cyan-500/12 hover:bg-cyan-500/25 text-cyan-200"
                        >
                          TD
                        </a>
                      )}
                      {trk.appleMusicUrl && (
                        <a
                          href={trk.appleMusicUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open in Apple Music"
                          className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#fa233b]/15 hover:bg-[#fa233b]/25 text-[#ff5c70]"
                        >
                          AM
                        </a>
                      )}
                    </div>

                    <span className="w-11 sm:w-12 text-right text-xs text-zinc-500 font-mono tabular-nums shrink-0">
                      {formatDuration(trk.durationMs)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
