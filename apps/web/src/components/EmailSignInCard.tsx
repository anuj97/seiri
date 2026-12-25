import { useState, type FormEvent, type RefObject } from 'react';
import { CheckCircle2, Mail, RefreshCw, Send } from 'lucide-react';

interface EmailSignInCardProps {
  inputRef?: RefObject<HTMLInputElement | null>;
  isSubmitting: boolean;
  sentToEmail: string | null;
  needsEmailConfirmation: boolean;
  errorMessage: string | null;
  onSendLink: (email: string) => Promise<void>;
  onConfirmEmailLink: (email: string) => Promise<void>;
  onResetSentState: () => void;
}

export function EmailSignInCard({
  inputRef,
  isSubmitting,
  sentToEmail,
  needsEmailConfirmation,
  errorMessage,
  onSendLink,
  onConfirmEmailLink,
  onResetSentState,
}: EmailSignInCardProps) {
  const [email, setEmail] = useState(sentToEmail ?? '');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || isSubmitting) return;
    if (needsEmailConfirmation) {
      void onConfirmEmailLink(email);
    } else {
      void onSendLink(email);
    }
  };

  if (sentToEmail && !needsEmailConfirmation) {
    return (
      <div className="w-full max-w-md mx-auto rounded-2xl bg-[#141820] border border-[#1ed760]/30 p-5 text-left space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#1ed760]/15 border border-[#1ed760]/30 flex items-center justify-center text-[#1ed760] shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white">
              Check your email for a login link
            </h3>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              We sent a one-time passwordless sign-in link to{' '}
              <span className="text-zinc-100 font-medium break-all">
                {sentToEmail}
              </span>
              . Click the link in that email to sign in to Seiri.
            </p>
          </div>
        </div>

        {errorMessage && (
          <p
            role="alert"
            className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2"
          >
            {errorMessage}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => void onSendLink(sentToEmail)}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-zinc-200 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSubmitting ? 'animate-spin' : ''}`}
            />
            {isSubmitting ? 'Resending…' : 'Resend link'}
          </button>

          <button
            type="button"
            onClick={() => {
              onResetSentState();
              setEmail('');
            }}
            className="text-xs text-zinc-400 hover:text-white underline underline-offset-4 cursor-pointer"
          >
            Use a different email
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="w-full max-w-md mx-auto rounded-2xl bg-[#141820] border border-white/10 p-5 text-left space-y-3.5"
    >
      <div className="space-y-1">
        <label
          htmlFor="seiri-email-signin"
          className="block text-xs font-semibold text-zinc-200"
        >
          {needsEmailConfirmation
            ? 'Confirm your email to complete sign-in'
            : 'Email address'}
        </label>
        <p className="text-[11px] text-zinc-400">
          {needsEmailConfirmation
            ? 'You opened this sign-in link on a different browser or device. Re-enter the email address that received it.'
            : 'We’ll email you a one-time passwordless login link. No password required.'}
        </p>
      </div>

      <div className="relative">
        <Mail className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          id="seiri-email-signin"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          disabled={isSubmitting}
          className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#0b0d10] border border-white/15 focus:border-[#1ed760]/60 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-500 disabled:opacity-60"
        />
      </div>

      {errorMessage && (
        <p
          role="alert"
          className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2"
        >
          {errorMessage}
        </p>
      )}

      <button
        type="submit"
        disabled={isSubmitting || !email.trim()}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1ed760] hover:bg-[#1fdf64] text-[#0b0d10] text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
      >
        <Send className="w-4 h-4" />
        {isSubmitting
          ? needsEmailConfirmation
            ? 'Completing sign-in…'
            : 'Sending login link…'
          : needsEmailConfirmation
            ? 'Complete Sign-In'
            : 'Send Login Link'}
      </button>
    </form>
  );
}
