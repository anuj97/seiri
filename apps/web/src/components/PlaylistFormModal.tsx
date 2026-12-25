import { useEffect, useState, type FormEvent } from 'react';
import { Globe, Lock, X } from 'lucide-react';
import type { CreateLocalPlaylistInput } from '../types/playlist';

interface PlaylistFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialValues?: CreateLocalPlaylistInput;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (values: CreateLocalPlaylistInput) => Promise<void>;
}

const DEFAULT_VALUES: CreateLocalPlaylistInput = {
  name: '',
  description: '',
  visibility: 'private',
};

export function PlaylistFormModal({
  open,
  mode,
  initialValues,
  isSubmitting,
  onClose,
  onSubmit,
}: PlaylistFormModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');

  useEffect(() => {
    if (!open) return;
    const vals = initialValues ?? DEFAULT_VALUES;
    setName(vals.name);
    setDescription(vals.description ?? '');
    setVisibility(vals.visibility ?? 'private');
  }, [open, initialValues]);

  if (!open) return null;

  const canSubmit = name.trim().length > 0 && !isSubmitting;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    await onSubmit({
      name: name.trim(),
      description: description.trim(),
      visibility,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#141820] border-t sm:border border-white/10 shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col">
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <h2 className="text-base font-semibold text-white">
            {mode === 'create'
              ? 'Create Local Playlist'
              : 'Edit Local Playlist'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5 space-y-4 overflow-y-auto"
        >
          <div>
            <label
              htmlFor="pl-name"
              className="block text-xs font-medium text-zinc-300 mb-1.5"
            >
              Playlist name
            </label>
            <input
              id="pl-name"
              type="text"
              autoFocus
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Late Night Focus"
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-600"
            />
          </div>

          <div>
            <label
              htmlFor="pl-desc"
              className="block text-xs font-medium text-zinc-300 mb-1.5"
            >
              Description
            </label>
            <textarea
              id="pl-desc"
              rows={3}
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional notes, mood, or genres…"
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-base sm:text-sm text-white placeholder:text-zinc-600 resize-none"
            />
          </div>

          <div>
            <p className="text-xs font-medium text-zinc-300 mb-1.5">
              Visibility &amp; sharing
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVisibility('private')}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                  visibility === 'private'
                    ? 'bg-white/10 border-white/25 text-white'
                    : 'bg-[#0b0d10] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Lock className="w-4 h-4 shrink-0" />
                Private
              </button>
              <button
                type="button"
                onClick={() => setVisibility('public')}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                  visibility === 'public'
                    ? 'bg-sky-500/15 border-sky-400/40 text-sky-100'
                    : 'bg-[#0b0d10] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Globe className="w-4 h-4 shrink-0 text-sky-400" />
                Public
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 mt-1.5">
              {visibility === 'public'
                ? 'Generates a shareable Seiri link anyone can view without signing in (and defaults to public on provider sync).'
                : 'Visible only to your Seiri account. You can switch to Public anytime to get a share link.'}
            </p>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs cursor-pointer"
            >
              {isSubmitting
                ? 'Saving…'
                : mode === 'create'
                  ? 'Create Local Playlist'
                  : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
