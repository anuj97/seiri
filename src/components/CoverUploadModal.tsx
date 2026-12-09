import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { ImagePlus, Upload, X } from 'lucide-react';
import {
  compressImageFileToSpotifyBase64Jpeg,
  type CompressedCoverImage,
} from '../lib/playlistUtils';

interface CoverUploadModalProps {
  open: boolean;
  playlistName: string;
  isUploading: boolean;
  onClose: () => void;
  onUpload: (base64Jpeg: string) => Promise<void>;
}

export function CoverUploadModal({
  open,
  playlistName,
  isUploading,
  onClose,
  onUpload,
}: CoverUploadModalProps) {
  const [prepared, setPrepared] = useState<CompressedCoverImage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const compressed = await compressImageFileToSpotifyBase64Jpeg(file);
      setPrepared(compressed);
    } catch (err) {
      setPrepared(null);
      setError(err instanceof Error ? err.message : 'Could not process image.');
    }
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    void handleFile(event.target.files?.[0]);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void handleFile(event.dataTransfer.files?.[0]);
  };

  const handleUpload = async () => {
    if (!prepared || isUploading) return;
    await onUpload(prepared.base64);
    setPrepared(null);
    setError(null);
  };

  const handleClose = () => {
    setPrepared(null);
    setError(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        onClick={handleClose}
      />

      <div className="relative z-10 w-full max-w-md rounded-2xl bg-[#141820] border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">
              Update Playlist Cover
            </h2>
            <p className="text-xs text-zinc-400 truncate mt-0.5">
              {playlistName}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => inputRef.current?.click()}
            className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-[#1ed760] bg-[#1ed760]/10'
                : 'border-white/15 hover:border-white/25 bg-[#0b0d10]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              onChange={handleInputChange}
              className="hidden"
            />

            {prepared ? (
              <div className="flex flex-col items-center gap-3">
                <img
                  src={prepared.dataUrl}
                  alt="Cover preview"
                  className="w-40 h-40 rounded-xl object-cover ring-1 ring-white/15 shadow-lg"
                />
                <div className="text-xs text-zinc-300 font-mono tabular-nums">
                  {prepared.width}×{prepared.height} JPEG ·{' '}
                  {Math.round(prepared.byteSize / 1024)} KB / 256 KB
                </div>
                <span className="text-[11px] text-zinc-500">
                  Click or drop another image to replace
                </span>
              </div>
            ) : (
              <div className="space-y-2 py-4">
                <ImagePlus className="w-8 h-8 text-zinc-500 mx-auto" />
                <p className="text-xs font-medium text-zinc-200">
                  Drop an image here or click to browse
                </p>
                <p className="text-[11px] text-zinc-500">
                  Automatically center-cropped and compressed to JPEG under
                  Spotify’s 256 KB limit.
                </p>
              </div>
            )}
          </div>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 text-xs font-medium text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!prepared || isUploading}
              onClick={handleUpload}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1ed760] hover:bg-[#22e668] disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Upload className="w-3.5 h-3.5" />
              {isUploading ? 'Uploading…' : 'Upload Cover'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
