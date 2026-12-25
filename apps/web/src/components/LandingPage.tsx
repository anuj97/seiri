import type { RefObject } from 'react';
import { ArrowRight, Disc3, Globe, Lock } from 'lucide-react';
import { EmailSignInCard } from './EmailSignInCard';

interface LandingPageProps {
  emailInputRef?: RefObject<HTMLInputElement | null>;
  isAuthLoading: boolean;
  isSubmitting: boolean;
  sentToEmail: string | null;
  needsEmailConfirmation: boolean;
  errorMessage: string | null;
  onSendEmailLink: (email: string) => Promise<void>;
  onConfirmEmailLink: (email: string) => Promise<void>;
  onResetEmailState: () => void;
  onFocusSignIn: () => void;
}

const SPECIMEN_TRACKS = [
  {
    index: '01',
    title: 'Plastic Love',
    artist: 'Mariya Takeuchi',
    album: 'Variety',
    duration: '4:53',
    services: ['SP', 'YT', 'TD', 'AM'],
  },
  {
    index: '02',
    title: 'Midnight Pretenders',
    artist: 'Tomoko Aran',
    album: 'Fuyu-Kukan',
    duration: '5:47',
    services: ['SP', 'YT', 'TD', 'AM'],
  },
  {
    index: '03',
    title: 'Stay With Me',
    artist: 'Miki Matsubara',
    album: 'Pocket Park',
    duration: '5:12',
    services: ['SP', 'YT', 'TD', 'AM'],
  },
  {
    index: '04',
    title: 'Sparkle',
    artist: 'Tatsuro Yamashita',
    album: 'For You',
    duration: '4:13',
    services: ['SP', 'YT', 'AM'],
  },
  {
    index: '05',
    title: 'Bay City',
    artist: 'Junko Yagami',
    album: 'Full Moon',
    duration: '4:17',
    services: ['SP', 'YT', 'TD', 'AM'],
  },
];

export function LandingPage({
  emailInputRef,
  isAuthLoading,
  isSubmitting,
  sentToEmail,
  needsEmailConfirmation,
  errorMessage,
  onSendEmailLink,
  onConfirmEmailLink,
  onResetEmailState,
  onFocusSignIn,
}: LandingPageProps) {
  return (
    <div className="seiri-landing-shell flex flex-col">
      {/* Minimal Header */}
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between border-b border-white/[0.07]">
        <a
          id="landing-brand-link"
          href="/"
          className="inline-flex items-center gap-2.5 group"
        >
          <span className="w-8 h-8 rounded-lg bg-[#1ed760]/12 border border-white/12 flex items-center justify-center text-[#1ed760] transition-transform duration-200 group-hover:rotate-12">
            <Disc3 className="w-4 h-4" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight text-[#f3f2ee]">
            Seiri
          </span>
          <span className="text-[11px] font-mono text-zinc-500 tracking-wider">
            整理
          </span>
        </a>

        <nav aria-label="Primary" className="flex items-center gap-6">
          <a
            href="#how-it-works"
            className="hidden sm:inline text-xs font-medium text-zinc-400 hover:text-[#f3f2ee] transition-colors"
          >
            How it works
          </a>
          <button
            id="landing-header-signin-btn"
            type="button"
            onClick={onFocusSignIn}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/12 text-xs font-semibold text-[#f3f2ee] transition-colors cursor-pointer"
          >
            Sign in
            <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
          </button>
        </nav>
      </header>

      {/* Main Editorial Hero */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-16 lg:py-20 space-y-12 sm:space-y-20">
        <section
          aria-labelledby="landing-hero-heading"
          className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start"
        >
          {/* Left: Headline + Passwordless Email Login */}
          <div className="lg:col-span-6 space-y-6 sm:space-y-7 seiri-fade-up">
            <div className="space-y-3.5 sm:space-y-4">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-zinc-500">
                Canonical Playlist Studio
              </p>
              <h1
                id="landing-hero-heading"
                className="seiri-display-heading text-4xl sm:text-6xl text-[#f3f2ee] font-normal"
              >
                One quiet home for every playlist you keep.
              </h1>
              <p className="text-sm sm:text-[15px] text-zinc-400 leading-relaxed max-w-lg">
                Curate, reorder, and deduplicate your tracklists once in Seiri.
                Keep them private to your account, share public collections with
                a clean link, and sync with Spotify, YouTube Music, TIDAL, or
                Apple Music on your terms.
              </p>
            </div>

            <div id="landing-signin-panel" className="pt-1 max-w-md">
              {isAuthLoading ? (
                <div className="rounded-2xl bg-[#141820] border border-white/10 p-6 flex items-center gap-3 text-xs text-zinc-400">
                  <Disc3 className="w-4 h-4 text-[#1ed760] animate-spin shrink-0" />
                  <span>Checking your session…</span>
                </div>
              ) : (
                <EmailSignInCard
                  inputRef={emailInputRef}
                  isSubmitting={isSubmitting}
                  sentToEmail={sentToEmail}
                  needsEmailConfirmation={needsEmailConfirmation}
                  errorMessage={errorMessage}
                  onSendLink={onSendEmailLink}
                  onConfirmEmailLink={onConfirmEmailLink}
                  onResetSentState={onResetEmailState}
                />
              )}
              <p className="text-[11px] text-zinc-500 mt-3 leading-relaxed">
                Passwordless sign-in via one-time email link. Your playlists are
                stored privately in your account until you choose to publish a
                share link.
              </p>
            </div>
          </div>

          {/* Right: Editorial Tracklist Specimen */}
          <div className="lg:col-span-6 lg:pt-4 seiri-fade-up-delayed">
            <figure
              aria-label="Example Seiri playlist specimen"
              className="seiri-specimen-sheet rounded-2xl overflow-hidden"
            >
              {/* Specimen Header */}
              <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.07] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-zinc-500">
                    Specimen · Side A
                  </p>
                  <p className="text-lg font-semibold text-[#f3f2ee] tracking-tight truncate mt-0.5">
                    Tokyo Midnight
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-300 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/10 shrink-0">
                  <Globe className="w-3 h-3 text-[#1ed760]" />
                  Public Link
                </span>
              </div>

              {/* Specimen Rows */}
              <div className="divide-y divide-white/[0.05]">
                {SPECIMEN_TRACKS.map((track) => (
                  <div
                    key={track.index}
                    className="px-4 sm:px-5 py-3 flex items-center gap-2.5 sm:gap-3.5 hover:bg-white/[0.025] transition-colors"
                  >
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums w-5 shrink-0">
                      {track.index}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-[#f3f2ee] truncate">
                        {track.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {track.artist} · {track.album}
                      </p>
                    </div>
                    <div className="hidden sm:flex items-center gap-1 shrink-0">
                      {track.services.map((svc) => (
                        <span
                          key={svc}
                          className="font-mono text-[9px] font-medium px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-400"
                        >
                          {svc}
                        </span>
                      ))}
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums w-9 text-right shrink-0">
                      {track.duration}
                    </span>
                  </div>
                ))}
              </div>

              {/* Specimen Footer */}
              <figcaption className="px-4 sm:px-5 py-3 border-t border-white/[0.07] bg-black/25 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span className="font-mono truncate text-zinc-300">
                  seiristudio.cloud.run/p/tokyo-midnight
                </span>
                <span className="inline-flex items-center gap-1.5 text-zinc-500">
                  <Lock className="w-3 h-3" />
                  Switch private anytime
                </span>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* Three-Column Editorial Principles */}
        <section
          id="how-it-works"
          aria-label="How Seiri works"
          className="border-t border-white/[0.08] pt-10 sm:pt-12 grid grid-cols-1 md:grid-cols-3 gap-8 sm:gap-10"
        >
          <article className="space-y-2.5">
            <p className="font-mono text-[11px] text-zinc-500 tracking-wider">
              01
            </p>
            <h2 className="text-base font-semibold text-[#f3f2ee] tracking-tight">
              One master library
            </h2>
            <p className="text-xs sm:text-[13px] text-zinc-400 leading-relaxed">
              Every playlist lives in your personal Seiri archive with revision
              tracking, exact deduplication, drag-and-drop ordering, and instant
              CSV or JSON export.
            </p>
          </article>

          <article className="space-y-2.5">
            <p className="font-mono text-[11px] text-zinc-500 tracking-wider">
              02
            </p>
            <h2 className="text-base font-semibold text-[#f3f2ee] tracking-tight">
              Private or shareable by link
            </h2>
            <p className="text-xs sm:text-[13px] text-zinc-400 leading-relaxed">
              Playlists start private to your account. Flip any collection to
              public to generate a clean, read-only share page that anyone can
              browse or save to their own library.
            </p>
          </article>

          <article className="space-y-2.5">
            <p className="font-mono text-[11px] text-zinc-500 tracking-wider">
              03
            </p>
            <h2 className="text-base font-semibold text-[#f3f2ee] tracking-tight">
              Built for cross-platform listeners
            </h2>
            <p className="text-xs sm:text-[13px] text-zinc-400 leading-relaxed">
              Preserve ISRCs and per-track links across Spotify, YouTube Music,
              TIDAL, and Apple Music so moving or mirroring a playlist never
              starts from scratch.
            </p>
          </article>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>Seiri · Playlist Studio</span>
        <span>Passwordless email sign-in · Private by default</span>
      </footer>
    </div>
  );
}
