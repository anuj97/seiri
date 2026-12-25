import {
  AlertTriangle,
  Cloud,
  Database,
  Disc3,
  LogOut,
  Mail,
  Menu,
  RefreshCw,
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
  return (
    <header className="h-14 shrink-0 border-b border-white/[0.07] bg-[#0e1116]/95 backdrop-blur-md px-4 flex items-center justify-between gap-3 z-20">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          aria-label="Toggle playlists sidebar"
          className="lg:hidden p-2 -ml-1 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760]">
            <Disc3 className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2">
            <span className="font-semibold tracking-tight text-white text-sm">
              Seiri
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/10 text-zinc-300">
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

      <div className="flex items-center gap-2">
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1ed760] text-[#0b0d10] hover:bg-[#1fdf64] text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
            {isSigningIn ? 'Signing in…' : 'Sign in with Email'}
          </button>
        ) : null}

        {/* Spotify Connection Pill */}
        {spotifyAuth?.connected ? (
          <div className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-[#1ed760]/10 border border-[#1ed760]/25 text-xs">
            <span className="w-2 h-2 rounded-full bg-[#1ed760] shrink-0" />
            <span className="text-[#1ed760] font-medium hidden md:inline">
              Spotify
            </span>
            {spotifyAuth.user && (
              <span className="text-zinc-200 max-w-[100px] truncate hidden lg:inline">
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
            <span className="text-rose-200 font-medium hidden md:inline">
              YouTube
            </span>
            {youtubeAuth.channelTitle && (
              <span className="text-zinc-300 max-w-[100px] truncate hidden xl:inline">
                · {youtubeAuth.channelTitle}
              </span>
            )}
            {quotaStatus && (
              <span className="hidden lg:inline font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-black/30 text-zinc-300 tabular-nums">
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
            <span className="text-cyan-200 font-medium hidden md:inline">
              TIDAL
            </span>
            {tidalAuth.user && (
              <>
                <span className="text-zinc-300 max-w-[100px] truncate hidden xl:inline">
                  · {tidalAuth.user.username}
                </span>
                <span className="hidden lg:inline font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-black/30 text-zinc-300">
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
            <span className="text-rose-200 font-medium hidden md:inline">
              Apple Music
            </span>
            <span className="hidden lg:inline font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-black/30 text-zinc-300 uppercase">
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

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="Refresh local library"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#1ed760]' : ''}`}
          />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>
    </header>
  );
}
