import { useEffect, useState, type FormEvent } from 'react';
import { Globe, Lock, Users, X } from 'lucide-react';
import type { CreatePlaylistInput } from '../types/playlist';

interface PlaylistFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialValues?: CreatePlaylistInput;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (values: CreatePlaylistInput) => Promise<void>;
}

const DEFAULT_VALUES: CreatePlaylistInput = {
  name: '',
  description: '',
  isPublic: false,
  collaborative: false,
};

export function PlaylistFormModal({
  open,
  mode,
  initialValues,
  isSubmitting,
  onClose,
  onSubmit,
}: PlaylistFormModalProps) {
  const [name, setName] = useState(DEFAULT_VALUES.name);
  const [description, setDescription] = useState(DEFAULT_VALUES.description);
  const [isPublic, setIsPublic] = useState(DEFAULT_VALUES.isPublic);
  const [collaborative, setCollaborative] = useState(DEFAULT_VALUES.collaborative);

  useEffect(() => {
    if (!open) return;
    const values = initialValues ?? DEFAULT_VALUES;
    setName(values.name);
    setDescription(values.description);
    setIsPublic(values.collaborative ? false : values.isPublic);
    setCollaborative(values.collaborative);
  }, [open, initialValues]);

  if (!open) return null;

  const canSubmit = name.trim().length > 0 && !isSubmitting;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) return;
    await onSubmit({
      name: name.trim(),
      description: description.trim(),
      isPublic: collaborative ? false : isPublic,
      collaborative,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl bg-[#141820] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-base font-semibold text-white">
            {mode === 'create' ? 'Create New Playlist' : 'Edit Playlist Details'}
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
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
              placeholder="e.g. Late Night Modular"
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-sm text-white placeholder:text-zinc-600"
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
              placeholder="Optional mood notes, genres, or context…"
              className="w-full px-3.5 py-2 rounded-xl bg-[#0b0d10] border border-white/10 focus:border-[#1ed760]/70 focus:outline-none text-sm text-white placeholder:text-zinc-600 resize-none"
            />
          </div>

          <div className="space-y-2.5 pt-1">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={collaborative}
                onClick={() => setIsPublic(false)}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                  !isPublic || collaborative
                    ? 'bg-white/10 border-white/25 text-white'
                    : 'bg-[#0b0d10] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Lock className="w-4 h-4 shrink-0" />
                Private
              </button>
              <button
                type="button"
                disabled={collaborative}
                onClick={() => setIsPublic(true)}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                  isPublic && !collaborative
                    ? 'bg-white/10 border-white/25 text-white'
                    : 'bg-[#0b0d10] border-white/[0.07] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Globe className="w-4 h-4 shrink-0" />
                Public
              </button>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#0b0d10] border border-white/[0.07] cursor-pointer">
              <input
                type="checkbox"
                checked={collaborative}
                onChange={(e) => {
                  const next = e.target.checked;
                  setCollaborative(next);
                  if (next) setIsPublic(false);
                }}
                className="mt-0.5 accent-[#1ed760] cursor-pointer"
              />
              <div className="text-xs">
                <span className="font-medium text-zinc-200 inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-sky-400" />
                  Collaborative playlist
                </span>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Spotify requires collaborative playlists to be set to Private.
                </p>
              </div>
            </label>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
            >
              {isSubmitting
                ? 'Saving…'
                : mode === 'create'
                  ? 'Create Playlist'
                  : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
