import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Cloud,
  Database,
  Disc3,
  LogOut,
  Mail,
  Menu,
  Plug,
  RefreshCw,
  X,
} from 'lucide-react';
import { YouTubeIcon } from './YouTubeIcon';
import { TidalIcon } from './TidalIcon';
import { AppleMusicIcon } from './AppleMusicIcon';
import type {
  AppleMusicUserProfile,
  QuotaStatus,
  SpotifyAuthStatus,
  TidalAuthStatus,
  YouTubeAuthStatus,
} from '../types/playlist';

export interface AccountUserSummary {
  uid: string;
  displayName: string;
  email: string | null;
  photoURL: string | null;
}

interface TopBarProps {
  authRequired?: boolean;
  storageMode?: 'firestore' | 'local';
  accountUser?: AccountUserSummary | null;
  isSigningIn?: boolean;
  onSignIn?: () => void;
  onSignOut?: () => void;
  spotifyAuth: SpotifyAuthStatus | null;
  youtubeAuth: YouTubeAuthStatus | null;
  tidalAuth: TidalAuthStatus | null;
  appleMusicUser?: AppleMusicUserProfile | null;
  quotaStatus: QuotaStatus | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenConnectSpotify: () => void;
  onDisconnectSpotify: () => void;
  onOpenConnectYouTube: () => void;
  onDisconnectYouTube: () => void;
  onOpenConnectTidal: () => void;
  onDisconnectTidal: () => void;
  onOpenConnectAppleMusic?: () => void;
  onDisconnectAppleMusic?: () => void;
  onToggleMobileSidebar: () => void;
}

export function TopBar({
  authRequired = false,
  storageMode = 'local',
  accountUser = null,
  isSigningIn = false,
  onSignIn,
  onSignOut,
  spotifyAuth,
  youtubeAuth,
  tidalAuth,
  appleMusicUser = null,
  quotaStatus,
  isRefreshing,
  onRefresh,
  onOpenConnectSpotify,
  onDisconnectSpotify,
  onOpenConnectYouTube,
  onDisconnectYouTube,
  onOpenConnectTidal,
  onDisconnectTidal,
  onOpenConnectAppleMusic,
  onDisconnectAppleMusic,
  onToggleMobileSidebar,
}: TopBarProps) {
  const [servicesOpen, setServicesOpen] = useState(false);
  const servicesMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!servicesOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (
        servicesMenuRef.current &&
        !servicesMenuRef.current.contains(event.target as Node)
      ) {
        setServicesOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [servicesOpen]);

  const connectedCount = [
    Boolean(spotifyAuth?.connected),
    Boolean(youtubeAuth?.connected),
    Boolean(tidalAuth?.connected),
    Boolean(appleMusicUser),
  ].filter(Boolean).length;

  const hasExpiredProvider = Boolean(
    spotifyAuth?.expired || youtubeAuth?.expired || tidalAuth?.expired,
  );

  return (
    <>
      <header className="h-14 shrink-0 border-b border-white/[0.07] bg-[#0e1116]/95 backdrop-blur-md px-3 sm:px-4 flex items-center justify-between gap-2 sm:gap-3 z-20">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onToggleMobileSidebar}
            aria-label="Toggle playlists sidebar"
            className="lg:hidden p-2 -ml-1 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760] shrink-0">
              <Disc3 className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-semibold tracking-tight text-white text-sm">
                Seiri
              </span>
              <span className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-zinc-300 shrink-0">
                {storageMode === 'firestore' ? (
                  <>
                    <Cloud className="w-3 h-3 text-sky-400" />
                    Cloud Library (Firestore)
                  </>
                ) : (
                  <>
                    <Database className="w-3 h-3 text-[#1ed760]" />
                    Local Source of Truth
                  </>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Compact Mobile & Tablet Services Trigger (< xl) */}
          <div className="relative xl:hidden" ref={servicesMenuRef}>
            <button
              type="button"
              onClick={() => setServicesOpen((v) => !v)}
              aria-expanded={servicesOpen}
              aria-label="Manage connected music services"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                hasExpiredProvider
                  ? 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                  : connectedCount > 0
                    ? 'bg-white/[0.06] hover:bg-white/[0.1] border-white/15 text-zinc-100'
                    : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.09] text-zinc-300'
              }`}
            >
              {hasExpiredProvider ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              ) : (
                <Plug className="w-3.5 h-3.5 text-[#1ed760] shrink-0" />
              )}
              <span>Services</span>
              <span className="inline-flex items-center gap-0.5 ml-0.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    spotifyAuth?.connected ? 'bg-[#1ed760]' : 'bg-zinc-600'
                  }`}
                />
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    youtubeAuth?.connected ? 'bg-rose-400' : 'bg-zinc-600'
                  }`}
                />
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    tidalAuth?.connected ? 'bg-cyan-300' : 'bg-zinc-600'
                  }`}
                />
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    appleMusicUser ? 'bg-[#ff4d62]' : 'bg-zinc-600'
                  }`}
                />
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-zinc-400 transition-transform hidden sm:inline ${
                  servicesOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          {/* Account Auth Pill */}
          {accountUser ? (
            <div
              title={accountUser.email ?? accountUser.displayName}
              className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-1 rounded-full bg-white/[0.06] border border-white/15 text-xs"
            >
              {accountUser.photoURL ? (
                <img
                  src={accountUser.photoURL}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="w-4 h-4 rounded-full object-cover"
                />
              ) : (
                <span className="w-4 h-4 rounded-full bg-sky-500/30 text-sky-200 text-[10px] font-bold flex items-center justify-center">
                  {accountUser.displayName.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="text-zinc-200 font-medium max-w-[110px] truncate hidden md:inline">
                {accountUser.displayName}
              </span>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  title="Sign out"
                  aria-label="Sign out"
                  className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              )}
            </div>
          ) : authRequired && onSignIn ? (
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#1ed760] text-[#0b0d10] hover:bg-[#1fdf64] text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {isSigningIn ? 'Signing in…' : 'Sign in with Email'}
              </span>
              <span className="sm:hidden">Sign in</span>
            </button>
          ) : null}

          {/* Desktop Inline Provider Pills (xl+) */}
          <div className="hidden xl:flex items-center gap-2">
            {/* Spotify Connection Pill */}
            {spotifyAuth?.connected ? (
              <div className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-[#1ed760]/10 border border-[#1ed760]/25 text-xs">
                <span className="w-2 h-2 rounded-full bg-[#1ed760] shrink-0" />
                <span className="text-[#1ed760] font-medium">Spotify</span>
                {spotifyAuth.user && (
                  <span className="text-zinc-200 max-w-[100px] truncate">
                    · {spotifyAuth.user.displayName || spotifyAuth.user.id}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onDisconnectSpotify}
                  title="Disconnect Spotify"
                  className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              </div>
            ) : spotifyAuth?.expired ? (
              <button
                type="button"
                onClick={onOpenConnectSpotify}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-xs font-semibold text-amber-200 transition-colors cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Reconnect Spotify
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenConnectSpotify}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1ed760]/15 hover:bg-[#1ed760]/25 border border-[#1ed760]/35 text-xs font-semibold text-[#1ed760] transition-colors cursor-pointer"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#1ed760]" />
                Connect Spotify
              </button>
            )}

            {/* YouTube Connection Pill */}
            {youtubeAuth?.connected ? (
              <div
                title={
                  quotaStatus
                    ? `YouTube Official Quota Today: ${quotaStatus.searchCallsRemaining}/${quotaStatus.searchCallsLimit} searches · ${quotaStatus.generalUnitsRemaining.toLocaleString()}/${quotaStatus.generalUnitsLimit.toLocaleString()} units left`
                    : 'YouTube connected via official Data API v3'
                }
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-rose-500/12 border border-rose-500/30 text-xs"
              >
                <YouTubeIcon className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="text-rose-200 font-medium">YouTube</span>
                {youtubeAuth.channelTitle && (
                  <span className="text-zinc-300 max-w-[100px] truncate hidden 2xl:inline">
                    · {youtubeAuth.channelTitle}
                  </span>
                )}
                {quotaStatus && (
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-black/30 text-zinc-300 tabular-nums">
                    {quotaStatus.searchCallsRemaining}s ·{' '}
                    {Math.round(quotaStatus.generalUnitsRemaining / 1000)}k
                  </span>
                )}
                <button
                  type="button"
                  onClick={onDisconnectYouTube}
                  title="Disconnect YouTube"
                  className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              </div>
            ) : youtubeAuth?.expired ? (
              <button
                type="button"
                onClick={onOpenConnectYouTube}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-xs font-semibold text-amber-200 transition-colors cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Reconnect YouTube
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenConnectYouTube}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/22 border border-rose-500/30 text-xs font-semibold text-rose-300 transition-colors cursor-pointer"
              >
                <YouTubeIcon className="w-3.5 h-3.5" />
                Connect YouTube
              </button>
            )}

            {/* TIDAL Connection Pill */}
            {tidalAuth?.connected ? (
              <div
                title={`TIDAL connected via official OpenAPI v2 (${tidalAuth.user?.countryCode ?? 'US'})`}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-cyan-500/12 border border-cyan-400/30 text-xs"
              >
                <TidalIcon className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span className="text-cyan-200 font-medium">TIDAL</span>
                {tidalAuth.user && (
                  <>
                    <span className="text-zinc-300 max-w-[100px] truncate hidden 2xl:inline">
                      · {tidalAuth.user.username}
                    </span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-black/30 text-zinc-300">
                      {tidalAuth.user.countryCode}
                    </span>
                  </>
                )}
                <button
                  type="button"
                  onClick={onDisconnectTidal}
                  title="Disconnect TIDAL"
                  className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              </div>
            ) : tidalAuth?.expired ? (
              <button
                type="button"
                onClick={onOpenConnectTidal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-xs font-semibold text-amber-200 transition-colors cursor-pointer"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Reconnect TIDAL
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenConnectTidal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/12 hover:bg-cyan-500/22 border border-cyan-400/30 text-xs font-semibold text-cyan-300 transition-colors cursor-pointer"
              >
                <TidalIcon className="w-3.5 h-3.5" />
                Connect TIDAL
              </button>
            )}

            {/* Apple Music Connection Pill */}
            {appleMusicUser ? (
              <div
                title={`Apple Music connected via MusicKit (${appleMusicUser.storefront.toUpperCase()})`}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-[#fa233b]/12 border border-[#fa233b]/35 text-xs"
              >
                <AppleMusicIcon className="w-3.5 h-3.5 text-[#ff4d62] shrink-0" />
                <span className="text-rose-200 font-medium">Apple Music</span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-black/30 text-zinc-300 uppercase">
                  {appleMusicUser.storefront}
                </span>
                {onDisconnectAppleMusic && (
                  <button
                    type="button"
                    onClick={onDisconnectAppleMusic}
                    title="Disconnect Apple Music"
                    className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                  </button>
                )}
              </div>
            ) : onOpenConnectAppleMusic ? (
              <button
                type="button"
                onClick={onOpenConnectAppleMusic}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#fa233b]/12 hover:bg-[#fa233b]/22 border border-[#fa233b]/35 text-xs font-semibold text-[#ff5c70] transition-colors cursor-pointer"
              >
                <AppleMusicIcon className="w-3.5 h-3.5" />
                Connect Apple Music
              </button>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            title="Refresh library"
            aria-label="Refresh library"
            className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#1ed760]' : ''}`}
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </header>

      {/* Mobile & Tablet Connected Services Bottom Sheet (< xl) */}
      {servicesOpen && (
        <div className="xl:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setServicesOpen(false)}
          />
          <div className="relative z-10 w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/12 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)]">
            <div className="px-4 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Connected Music Services
                </h2>
                <p className="text-[11px] text-zinc-400">
                  {connectedCount} of 4 services connected
                </p>
              </div>
              <button
                type="button"
                onClick={() => setServicesOpen(false)}
                aria-label="Close services sheet"
                className="p-2 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-2.5">
              {/* Spotify Row */}
              <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#1ed760] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">Spotify</p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {spotifyAuth?.connected
                        ? spotifyAuth.user?.displayName || 'Connected'
                        : spotifyAuth?.expired
                          ? 'Session expired'
                          : 'Not connected'}
                    </p>
                  </div>
                </div>
                {spotifyAuth?.connected ? (
                  <button
                    type="button"
                    onClick={() => {
                      setServicesOpen(false);
                      onDisconnectSpotify();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-xs font-medium text-zinc-300 hover:text-rose-200 cursor-pointer shrink-0"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setServicesOpen(false);
                      onOpenConnectSpotify();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#1ed760]/15 hover:bg-[#1ed760]/25 border border-[#1ed760]/35 text-xs font-semibold text-[#1ed760] cursor-pointer shrink-0"
                  >
                    {spotifyAuth?.expired ? 'Reconnect' : 'Connect'}
                  </button>
                )}
              </div>

              {/* YouTube Row */}
              <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <YouTubeIcon className="w-4 h-4 text-rose-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">
                      YouTube Music
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {youtubeAuth?.connected
                        ? `${youtubeAuth.channelTitle || 'Connected'}${
                            quotaStatus
                              ? ` · ${quotaStatus.searchCallsRemaining} searches left`
                              : ''
                          }`
                        : youtubeAuth?.expired
                          ? 'Session expired'
                          : 'Not connected'}
                    </p>
                  </div>
                </div>
                {youtubeAuth?.connected ? (
                  <button
                    type="button"
                    onClick={() => {
                      setServicesOpen(false);
                      onDisconnectYouTube();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-xs font-medium text-zinc-300 hover:text-rose-200 cursor-pointer shrink-0"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setServicesOpen(false);
                      onOpenConnectYouTube();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-xs font-semibold text-rose-300 cursor-pointer shrink-0"
                  >
                    {youtubeAuth?.expired ? 'Reconnect' : 'Connect'}
                  </button>
                )}
              </div>

              {/* TIDAL Row */}
              <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <TidalIcon className="w-4 h-4 text-cyan-300 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">TIDAL</p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {tidalAuth?.connected
                        ? `${tidalAuth.user?.username || 'Connected'} (${tidalAuth.user?.countryCode ?? 'US'})`
                        : tidalAuth?.expired
                          ? 'Session expired'
                          : 'Not connected'}
                    </p>
                  </div>
                </div>
                {tidalAuth?.connected ? (
                  <button
                    type="button"
                    onClick={() => {
                      setServicesOpen(false);
                      onDisconnectTidal();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-xs font-medium text-zinc-300 hover:text-rose-200 cursor-pointer shrink-0"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setServicesOpen(false);
                      onOpenConnectTidal();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-xs font-semibold text-cyan-300 cursor-pointer shrink-0"
                  >
                    {tidalAuth?.expired ? 'Reconnect' : 'Connect'}
                  </button>
                )}
              </div>

              {/* Apple Music Row */}
              <div className="rounded-xl bg-[#0b0d10] border border-white/[0.08] px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AppleMusicIcon className="w-4 h-4 text-[#ff4d62] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white">
                      Apple Music
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {appleMusicUser
                        ? `Storefront ${appleMusicUser.storefront.toUpperCase()}`
                        : 'Not connected'}
                    </p>
                  </div>
                </div>
                {appleMusicUser ? (
                  onDisconnectAppleMusic && (
                    <button
                      type="button"
                      onClick={() => {
                        setServicesOpen(false);
                        onDisconnectAppleMusic();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-xs font-medium text-zinc-300 hover:text-rose-200 cursor-pointer shrink-0"
                    >
                      Disconnect
                    </button>
                  )
                ) : onOpenConnectAppleMusic ? (
                  <button
                    type="button"
                    onClick={() => {
                      setServicesOpen(false);
                      onOpenConnectAppleMusic();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#fa233b]/15 hover:bg-[#fa233b]/25 border border-[#fa233b]/35 text-xs font-semibold text-[#ff5c70] cursor-pointer shrink-0"
                  >
                    Connect
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
