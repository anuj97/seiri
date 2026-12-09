import {
  Disc3,
  LogOut,
  Menu,
  RefreshCw,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import type { UserProfile } from '../types/playlist';

interface TopBarProps {
  mode: 'spotify' | 'demo';
  user: UserProfile | null;
  isRefreshing: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
  onConnectRealSpotify: () => void;
  onToggleMobileSidebar: () => void;
}

export function TopBar({
  mode,
  user,
  isRefreshing,
  onRefresh,
  onSignOut,
  onConnectRealSpotify,
  onToggleMobileSidebar,
}: TopBarProps) {
  const avatarUrl = user?.images?.[0]?.url ?? null;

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
            {mode === 'spotify' ? (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#1ed760]/10 border border-[#1ed760]/25 text-[#1ed760]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#1ed760]" />
                Spotify SDK Live
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300">
                <Sparkles className="w-3 h-3" />
                Local Preview Mode
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {mode === 'demo' && (
          <button
            type="button"
            onClick={onConnectRealSpotify}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-[#1ed760] hover:bg-[#22e668] text-zinc-950 transition-colors cursor-pointer"
          >
            Connect Spotify
          </button>
        )}

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="Sync library from Spotify"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-medium text-zinc-300 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#1ed760]' : ''}`}
          />
          <span className="hidden sm:inline">Sync</span>
        </button>

        {user && (
          <div className="hidden md:flex items-center gap-2 pl-2 pr-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={user.display_name}
                className="w-5 h-5 rounded-full object-cover"
              />
            ) : (
              <div className="w-5 h-5 rounded-full bg-zinc-800 flex items-center justify-center text-zinc-400">
                <UserIcon className="w-3 h-3" />
              </div>
            )}
            <span className="text-xs font-medium text-zinc-200 max-w-[140px] truncate">
              {user.display_name || user.id}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={onSignOut}
          title={mode === 'demo' ? 'Exit preview' : 'Sign out of Spotify'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] text-xs font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {mode === 'demo' ? 'Exit' : 'Sign out'}
          </span>
        </button>
      </div>
    </header>
  );
}
