import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Disc3,
  ExternalLink,
  Info,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  getDefaultRedirectUri,
  getLoopbackOriginUrl,
  isInsecureHttpOrigin,
  isLocalhostOrigin,
  isValidSpotifyClientId,
} from '../lib/spotifyConfig';

interface ConnectScreenProps {
  initialClientId: string;
  authError: string | null;
  isConnecting: boolean;
  onConnect: (clientId: string) => void;
  onEnterDemo: () => void;
}

export function ConnectScreen({
  initialClientId,
  authError,
  isConnecting,
  onConnect,
  onEnterDemo,
}: ConnectScreenProps) {
  const [clientId, setClientId] = useState(initialClientId);
  const [copiedUri, setCopiedUri] = useState(false);
  const [showPolicyDetails, setShowPolicyDetails] = useState(false);

  const redirectUri = getDefaultRedirectUri();
  const onLocalhost = isLocalhostOrigin();
  const onInsecureHttp = isInsecureHttpOrigin();
  const needsOriginSwitch = onLocalhost || onInsecureHttp;
  const trimmed = clientId.trim();
  const isValid = isValidSpotifyClientId(trimmed);

  const handleCopyUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      // Clipboard blocked in non-secure context
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!isValid || needsOriginSwitch || isConnecting) return;
    onConnect(trimmed);
  };

  return (
    <div className="min-h-screen bg-[#0b0d10] text-[#f3f5f7] flex flex-col justify-between relative overflow-hidden">
      {/* Ambient studio radial glow */}
      <div
        className="pointer-events-none fixed inset-0 opacity-50"
        style={{
          background:
            'radial-gradient(60% 45% at 50% 0%, rgba(30, 215, 96, 0.14) 0%, rgba(11, 13, 16, 0) 70%)',
        }}
      />

      <main className="relative z-10 max-w-4xl w-full mx-auto px-6 py-12 flex-1 flex flex-col justify-center">
        {/* Header */}
        <div className="flex items-center justify-between mb-10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760]">
              <Disc3 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight text-white">
                  Seiri
                </h1>
                <span className="text-[11px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-zinc-400">
                  Local Studio
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Local-only TypeScript playlist manager · Official{' '}
                <code className="font-mono text-zinc-300">
                  @spotify/web-api-ts-sdk
                </code>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onEnterDemo}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#1ed760]" />
            Try interactive preview
          </button>
        </div>

        {/* Localhost / HTTP origin guard banner */}
        {needsOriginSwitch && (
          <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold text-amber-200">
                  Switch to <code className="font-mono">https://127.0.0.1:5173</code>
                </p>
                <p className="text-amber-200/80 mt-0.5">
                  The OAuth callback is configured for{' '}
                  <code className="font-mono">{redirectUri}</code>. Open this
                  local app over HTTPS on{' '}
                  <code className="font-mono">127.0.0.1</code> before signing in.
                </p>
              </div>
            </div>
            <a
              href={getLoopbackOriginUrl()}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-xs transition-colors"
            >
              Open HTTPS
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {/* OAuth error alert */}
        {authError && (
          <div className="mb-6 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-rose-100">
                Spotify authentication did not complete
              </p>
              <p className="text-rose-200/80 text-xs mt-0.5">{authError}</p>
            </div>
          </div>
        )}

        {/* Two-column main card */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Connect Form */}
          <div className="lg:col-span-7 rounded-2xl bg-[#12151b] border border-white/[0.08] p-6 sm:p-7 shadow-2xl shadow-black/40">
            <div className="mb-6">
              <h2 className="text-2xl font-semibold tracking-tight text-white">
                Connect your Spotify account
              </h2>
              <p className="text-sm text-zinc-400 mt-1.5 leading-relaxed">
                Authenticates directly with Spotify via{' '}
                <span className="text-zinc-200 font-medium">
                  Authorization Code + PKCE
                </span>
                . Your tokens stay strictly in your browser—no backend server or
                Client Secret is ever used.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="spotify-client-id"
                  className="flex items-center justify-between text-xs font-medium text-zinc-300 mb-2"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#1ed760]" />
                    Spotify App Client ID
                  </span>
                  <span className="text-zinc-500 font-mono">
                    32 hex characters
                  </span>
                </label>
                <input
                  id="spotify-client-id"
                  type="text"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="e.g. 4a9c8e12b7d0412f9a3e5c6b1f8a2d4e"
                  spellCheck={false}
                  autoComplete="off"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none focus:ring-2 focus:ring-[#1ed760]/20 text-sm font-mono text-white placeholder:text-zinc-600 transition-all"
                />
                {trimmed.length > 0 && !isValid && (
                  <p className="mt-1.5 text-xs text-amber-400">
                    Spotify Client IDs are 32 hexadecimal characters (letters
                    a–f and digits 0–9).
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-medium text-zinc-300 mb-2">
                  <span>Redirect URI to register in Spotify Dashboard</span>
                  <span className="text-[11px] text-emerald-400 font-mono">
                    HTTPS loopback
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0b0d10] border border-white/10 font-mono text-xs text-zinc-200 truncate select-all">
                    {redirectUri}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyUri}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                  >
                    {copiedUri ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#1ed760]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={!isValid || needsOriginSwitch || isConnecting}
                className="w-full py-3 px-4 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed shadow-lg shadow-[#1ed760]/15 disabled:shadow-none"
              >
                {isConnecting ? (
                  'Redirecting to Spotify…'
                ) : (
                  <>
                    Connect with Spotify
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {/* Local privacy guarantees */}
            <div className="mt-6 pt-5 border-t border-white/[0.06] grid grid-cols-2 gap-3 text-xs text-zinc-400">
              <div className="flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span>Zero server · Local PKCE only</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span>2026 Web API compat enabled</span>
              </div>
            </div>
          </div>

          {/* Right: 3-Step Dashboard Checklist */}
          <div className="lg:col-span-5 rounded-2xl bg-[#12151b]/70 border border-white/[0.07] p-6 flex flex-col justify-between">
            <div>
              <h3 className="text-sm font-semibold text-white mb-4">
                30-second Spotify App setup
              </h3>

              <ol className="space-y-4 text-xs text-zinc-300 leading-relaxed">
                <li className="flex gap-3">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <div>
                    Open the{' '}
                    <a
                      href="https://developer.spotify.com/dashboard"
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#1ed760] hover:underline inline-flex items-center gap-0.5 font-medium"
                    >
                      Spotify Developer Dashboard
                      <ExternalLink className="w-3 h-3" />
                    </a>{' '}
                    and click <strong className="text-white">Create app</strong>.
                  </div>
                </li>

                <li className="flex gap-3">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <div>
                    Under <strong className="text-white">Redirect URIs</strong>,
                    add{' '}
                    <code className="font-mono text-zinc-100 bg-white/5 px-1.5 py-0.5 rounded">
                      {redirectUri}
                    </code>{' '}
                    and check <strong className="text-white">Web API</strong>.
                  </div>
                </li>

                <li className="flex gap-3">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-white font-mono text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <div>
                    Copy your <strong className="text-white">Client ID</strong>{' '}
                    from App Settings and paste it on the left (or set{' '}
                    <code className="font-mono text-zinc-200">
                      VITE_SPOTIFY_CLIENT_ID
                    </code>{' '}
                    in <code className="font-mono text-zinc-200">.env.local</code>
                    ).
                  </div>
                </li>
              </ol>
            </div>

            <div className="mt-6 pt-4 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => setShowPolicyDetails((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-medium text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 text-zinc-500" />
                  Spotify 2026 Development Mode notes
                </span>
                <span className="font-mono text-[11px]">
                  {showPolicyDetails ? 'Hide' : 'Show'}
                </span>
              </button>

              {showPolicyDetails && (
                <ul className="mt-3 space-y-2 text-[11px] text-zinc-400 leading-relaxed list-disc pl-4">
                  <li>
                    Spotify requires an active{' '}
                    <strong className="text-zinc-200">Spotify Premium</strong>{' '}
                    account to create and use Development Mode apps.
                  </li>
                  <li>
                    Playlists you own or collaborate on can be freely read,
                    reordered, deduplicated, and edited. Followed playlists from
                    other users may return 403 in Development Mode.
                  </li>
                  <li>
                    This app routes official SDK calls through a local 2026
                    compatibility adapter (<code className="font-mono">/me/playlists</code>,{' '}
                    <code className="font-mono">/playlists/:id/items</code>,{' '}
                    <code className="font-mono">/me/library</code>, and search{' '}
                    <code className="font-mono">limit ≤ 10</code>).
                  </li>
                </ul>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 text-center py-4 text-[11px] text-zinc-500">
        Runs 100% locally on your machine · Built with TypeScript &amp;{' '}
        <span className="font-mono text-zinc-400">@spotify/web-api-ts-sdk</span>
      </footer>
    </div>
  );
}
