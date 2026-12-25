import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  ShieldCheck,
  X,
} from 'lucide-react';
import { YouTubeIcon } from './YouTubeIcon';
import type { YouTubeAuthStatus } from '../types/playlist';

interface ProviderConnectModalProps {
  open: 'youtube' | null;
  youtubeAuth: YouTubeAuthStatus | null;
  isConnectingYouTube: boolean;
  onClose: () => void;
  onConnectYouTube: () => void;
  onRefreshYouTubeStatus: () => void;
}

export function ProviderConnectModal({
  open,
  youtubeAuth,
  isConnectingYouTube,
  onClose,
  onConnectYouTube,
  onRefreshYouTubeStatus,
}: ProviderConnectModalProps) {
  const [copiedUri, setCopiedUri] = useState(false);

  useEffect(() => {
    setCopiedUri(false);
  }, [open]);

  if (open !== 'youtube') return null;

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUri(true);
      setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const ytRedirectUri =
    youtubeAuth?.redirectUri ??
    'https://127.0.0.1:5173/api/youtube/auth/callback';
  const ytConfigured = Boolean(youtubeAuth?.configured);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/10 shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
              <YouTubeIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white truncate">
                Connect YouTube (Official Data API v3)
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5 truncate">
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
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 space-y-4 overflow-y-auto">
          {!ytConfigured ? (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-2.5 text-xs text-amber-100">
              <p className="font-semibold flex items-center gap-1.5 text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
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
              <div className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0b0d10] border border-white/10 font-mono text-xs text-zinc-200 truncate select-all">
                {ytRedirectUri}
              </div>
              <button
                type="button"
                onClick={() => void copyText(ytRedirectUri)}
                className="shrink-0 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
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

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1">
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
            <div className="flex items-center justify-end gap-2">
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
