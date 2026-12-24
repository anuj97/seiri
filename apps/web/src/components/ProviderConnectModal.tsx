import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  ShieldCheck,
  X,
} from 'lucide-react';
import { YouTubeIcon } from './YouTubeIcon';
import { TidalIcon } from './TidalIcon';
import {
  getDefaultRedirectUri,
  getLoopbackOriginUrl,
  isInsecureHttpOrigin,
  isLocalhostOrigin,
  isValidSpotifyClientId,
} from '../lib/spotifyConfig';
import {
  getTidalRedirectUri,
  isValidTidalClientId,
  TIDAL_REQUIRED_SCOPES,
} from '../lib/tidalConfig';
import type { SyncProvider, YouTubeAuthStatus } from '../types/playlist';

interface ProviderConnectModalProps {
  open: SyncProvider | null;
  initialSpotifyClientId: string;
  spotifyError: string | null;
  isConnectingSpotify: boolean;
  youtubeAuth: YouTubeAuthStatus | null;
  isConnectingYouTube: boolean;
  initialTidalClientId: string;
  tidalError: string | null;
  isConnectingTidal: boolean;
  onClose: () => void;
  onConnectSpotify: (clientId: string) => void;
  onConnectYouTube: () => void;
  onRefreshYouTubeStatus: () => void;
  onConnectTidal: (clientId: string) => void;
}

export function ProviderConnectModal({
  open,
  initialSpotifyClientId,
  spotifyError,
  isConnectingSpotify,
  youtubeAuth,
  isConnectingYouTube,
  initialTidalClientId,
  tidalError,
  isConnectingTidal,
  onClose,
  onConnectSpotify,
  onConnectYouTube,
  onRefreshYouTubeStatus,
  onConnectTidal,
}: ProviderConnectModalProps) {
  const [clientId, setClientId] = useState(initialSpotifyClientId);
  const [tidalClientId, setTidalClientId] = useState(initialTidalClientId);
  const [copiedUri, setCopiedUri] = useState(false);

  useEffect(() => {
    if (open === 'spotify') setClientId(initialSpotifyClientId);
    if (open === 'tidal') setTidalClientId(initialTidalClientId);
    setCopiedUri(false);
  }, [open, initialSpotifyClientId, initialTidalClientId]);

  if (!open) return null;

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUri(true);
      setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (open === 'spotify') {
    const redirectUri = getDefaultRedirectUri();
    const needsOriginSwitch = isLocalhostOrigin() || isInsecureHttpOrigin();
    const trimmed = clientId.trim();
    const isValid = isValidSpotifyClientId(trimmed);

    const handleSubmit = (event: FormEvent) => {
      event.preventDefault();
      if (!isValid || needsOriginSwitch || isConnectingSpotify) return;
      onConnectSpotify(trimmed);
    };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-xs"
          onClick={onClose}
        />
        <div className="relative z-10 w-full max-w-lg rounded-2xl bg-[#141820] border border-white/10 shadow-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">
                Connect Spotify (Official SDK)
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                PKCE OAuth runs locally in your browser via{' '}
                <code className="font-mono text-zinc-300">
                  @spotify/web-api-ts-sdk
                </code>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Spotify connect modal"
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            {needsOriginSwitch && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center justify-between gap-3">
                <span>
                  Open Seiri over <code className="font-mono">https://127.0.0.1:5173</code>{' '}
                  before signing in.
                </span>
                <a
                  href={getLoopbackOriginUrl()}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold"
                >
                  Switch
                </a>
              </div>
            )}

            {spotifyError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{spotifyError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="modal-spotify-client-id"
                  className="flex items-center justify-between text-xs font-medium text-zinc-300 mb-1.5"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#1ed760]" />
                    Spotify App Client ID
                  </span>
                  <a
                    href="https://developer.spotify.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#1ed760] hover:underline inline-flex items-center gap-1"
                  >
                    Dashboard
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </label>
                <input
                  id="modal-spotify-client-id"
                  type="text"
                  autoFocus
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="32-character hex Client ID"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-sm font-mono text-white placeholder:text-zinc-600"
                />
              </div>

              <div>
                <p className="text-xs font-medium text-zinc-300 mb-1.5">
                  Redirect URI to register in Spotify Dashboard
                </p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 font-mono text-xs text-zinc-200 truncate select-all">
                    {redirectUri}
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(redirectUri)}
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedUri ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#1ed760]" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!isValid || needsOriginSwitch || isConnectingSpotify}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
                >
                  {isConnectingSpotify ? 'Redirecting…' : 'Connect Spotify'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (open === 'tidal') {
    const tidalRedirectUri = getTidalRedirectUri();
    const needsOriginSwitch = isLocalhostOrigin() || isInsecureHttpOrigin();
    const trimmed = tidalClientId.trim();
    const isValid = isValidTidalClientId(trimmed);

    const handleTidalSubmit = (event: FormEvent) => {
      event.preventDefault();
      if (!isValid || needsOriginSwitch || isConnectingTidal) return;
      onConnectTidal(trimmed);
    };

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-xs"
          onClick={onClose}
        />
        <div className="relative z-10 w-full max-w-lg rounded-2xl bg-[#141820] border border-white/10 shadow-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 flex items-center justify-center">
                <TidalIcon className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">
                  Connect TIDAL (Official SDK)
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  OAuth 2.1 PKCE via{' '}
                  <code className="font-mono text-zinc-300">
                    @tidal-music/auth
                  </code>{' '}
                  &amp;{' '}
                  <code className="font-mono text-zinc-300">
                    @tidal-music/api
                  </code>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close TIDAL connect modal"
              className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            {needsOriginSwitch && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center justify-between gap-3">
                <span>
                  Open Seiri over{' '}
                  <code className="font-mono">https://127.0.0.1:5173</code>{' '}
                  before signing in.
                </span>
                <a
                  href={getLoopbackOriginUrl()}
                  className="shrink-0 px-2.5 py-1.5 rounded-lg bg-amber-400 text-zinc-950 font-semibold"
                >
                  Switch
                </a>
              </div>
            )}

            {tidalError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{tidalError}</span>
              </div>
            )}

            <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/[0.07] p-3 text-xs text-zinc-300 leading-relaxed">
              No Client Secret is needed — PKCE runs strictly in your browser.
              In the TIDAL Developer Dashboard, enable scopes:{' '}
              <span className="font-mono text-cyan-200">
                {TIDAL_REQUIRED_SCOPES.join(', ')}
              </span>
              .
            </div>

            <form onSubmit={handleTidalSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="modal-tidal-client-id"
                  className="flex items-center justify-between text-xs font-medium text-zinc-300 mb-1.5"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-cyan-300" />
                    TIDAL App Client ID
                  </span>
                  <a
                    href="https://developer.tidal.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="text-cyan-300 hover:underline inline-flex items-center gap-1"
                  >
                    Developer Dashboard
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </label>
                <input
                  id="modal-tidal-client-id"
                  type="text"
                  autoFocus
                  value={tidalClientId}
                  onChange={(e) => setTidalClientId(e.target.value)}
                  placeholder="Enter your TIDAL Developer Client ID"
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-cyan-400/70 focus:outline-none text-sm font-mono text-white placeholder:text-zinc-600"
                />
              </div>

              <div>
                <p className="text-xs font-medium text-zinc-300 mb-1.5">
                  Redirect URI to register in TIDAL Developer Dashboard
                </p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 font-mono text-xs text-zinc-200 truncate select-all">
                    {tidalRedirectUri}
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyText(tidalRedirectUri)}
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedUri ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-cyan-300" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" /> Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!isValid || needsOriginSwitch || isConnectingTidal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
                >
                  {isConnectingTidal ? 'Redirecting…' : 'Connect TIDAL'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // YouTube Connect Modal
  const ytRedirectUri =
    youtubeAuth?.redirectUri ??
    'https://127.0.0.1:5173/api/youtube/auth/callback';
  const ytConfigured = Boolean(youtubeAuth?.configured);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-lg rounded-2xl bg-[#141820] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center">
              <YouTubeIcon className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Connect YouTube (Official Data API v3)
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Syncs YouTube &amp; YouTube Music playlists via{' '}
                <code className="font-mono text-zinc-300">
                  @googleapis/youtube
                </code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close YouTube connect modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!ytConfigured ? (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2.5 text-xs text-amber-100">
              <p className="font-semibold flex items-center gap-1.5 text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                Add Google OAuth credentials to apps/api/.env
              </p>
              <ol className="list-decimal pl-4 space-y-1.5 text-amber-100/90 leading-relaxed">
                <li>
                  In{' '}
                  <a
                    href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
                    target="_blank"
                    rel="noreferrer"
                    className="underline font-medium text-white inline-flex items-center gap-0.5"
                  >
                    Google Cloud Console
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  , enable <strong>YouTube Data API v3</strong>.
                </li>
                <li>
                  Create an <strong>OAuth 2.0 Client ID (Web application)</strong>{' '}
                  and add the Authorized Redirect URI below.
                </li>
                <li>
                  Set <code className="font-mono">GOOGLE_CLIENT_ID</code> and{' '}
                  <code className="font-mono">GOOGLE_CLIENT_SECRET</code> in{' '}
                  <code className="font-mono">apps/api/.env</code> and restart{' '}
                  <code className="font-mono">pnpm dev</code>.
                </li>
              </ol>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs text-emerald-100 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#1ed760] shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-white">
                  Google OAuth credentials detected in local API
                </p>
                <p className="text-zinc-300 mt-0.5">
                  Your OAuth tokens are stored strictly in{' '}
                  <code className="font-mono">apps/api/.data/</code> (file mode
                  0600) and never leave your machine.
                </p>
              </div>
            </div>
          )}

          <div>
            <p className="text-xs font-medium text-zinc-300 mb-1.5">
              Authorized Redirect URI for Google Cloud Console
            </p>
            <div className="flex items-center gap-2">
              <div className="flex-1 px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 font-mono text-xs text-zinc-200 truncate select-all">
                {ytRedirectUri}
              </div>
              <button
                type="button"
                onClick={() => void copyText(ytRedirectUri)}
                className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedUri ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#1ed760]" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> Copy
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {!ytConfigured ? (
              <button
                type="button"
                onClick={onRefreshYouTubeStatus}
                className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-200 cursor-pointer"
              >
                Re-check .env
              </button>
            ) : (
              <span className="text-[11px] text-zinc-500">
                Scope: <code className="font-mono">youtube</code>
              </span>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!ytConfigured || isConnectingYouTube}
                onClick={onConnectYouTube}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white font-semibold text-xs cursor-pointer disabled:cursor-not-allowed"
              >
                {isConnectingYouTube ? 'Redirecting…' : 'Sign in with Google'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
