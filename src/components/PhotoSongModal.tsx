import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Check,
  Copy,
  Heart,
  ImagePlus,
  Loader2,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';
import { matchSongsFromImageApi } from '../lib/api';
import type { ImageSongMatchResponse, Track } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

interface PhotoSongModalProps {
  open: boolean;
  likedIds: Set<string>;
  savedIds: Set<string>;
  onClose: () => void;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  onToggleLike: (track: Track) => void;
  onToggleSave: (track: Track) => void;
  onNotify: (msg: string) => void;
}

const PHOTO_LANGUAGES = [
  { id: 'Auto', label: 'Auto Mix' },
  { id: 'Hindi', label: 'Hindi' },
  { id: 'Bengali', label: 'Bangla' },
  { id: 'English', label: 'English' },
  { id: 'Punjabi', label: 'Punjabi' },
  { id: 'Telugu', label: 'Telugu' },
  { id: 'Marathi', label: 'Marathi' },
  { id: 'Tamil', label: 'Tamil' },
];

const MAX_DIMENSION = 640;

function resizeImageToJpegBase64(file: File): Promise<{ base64: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
          const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Could not process this image.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.76);
        URL.revokeObjectURL(objectUrl);
        const commaIdx = dataUrl.indexOf(',');
        const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        resolve({ base64, previewUrl: dataUrl });
      } catch {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not prepare photo for analysis.'));
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Invalid image file. Please select a JPEG, PNG, or WebP photo.'));
    };
    img.src = objectUrl;
  });
}

export function PhotoSongModal({
  open,
  likedIds,
  savedIds,
  onClose,
  onPlayTrackInFeed,
  onToggleLike,
  onToggleSave,
  onNotify,
}: PhotoSongModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestSeqRef = useRef(0);
  const [preferredLang, setPreferredLang] = useState('Auto');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImageSongMatchResponse | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const runAnalysis = async (b64: string, lang: string) => {
    const seq = ++requestSeqRef.current;
    setAnalyzing(true);
    setError(null);
    try {
      const data = await matchSongsFromImageApi(b64, 'image/jpeg', lang);
      if (seq !== requestSeqRef.current) return;
      setResult(data);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Could not analyze photo right now.');
    } finally {
      if (seq === requestSeqRef.current) {
        setAnalyzing(false);
      }
    }
  };

  const handlePhotoChosen = async (file: File | undefined | null) => {
    if (!file) return;
    setError(null);
    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name);
    if (!isImage) {
      setError('Please select a photo image file.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('Photo is too large. Please select an image under 20 MB.');
      return;
    }
    try {
      const { base64, previewUrl: url } = await resizeImageToJpegBase64(file);
      setPreviewUrl(url);
      setImageBase64(base64);
      setResult(null);
      await runAnalysis(base64, preferredLang);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load photo.');
    }
  };

  const handleReset = () => {
    setPreviewUrl(null);
    setImageBase64(null);
    setResult(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCopyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      onNotify(label);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      onNotify('Could not copy to clipboard');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Photo status song matcher"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-2xl max-h-[90dvh] rounded-2xl bg-white dark:bg-[#141418] border border-black/10 dark:border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => {
            void handlePhotoChosen(e.target.files?.[0]);
            e.target.value = '';
          }}
          className="hidden"
          aria-label="Upload photo for song matching"
        />

        {/* Header */}
        <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[#111114] dark:text-white truncate">
              Photo Status Song Finder
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Upload a picture — we analyze the environment and match songs for your status
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo song finder"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {/* Language Filter Selector */}
          <div>
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
              Preferred status song language
            </p>
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {PHOTO_LANGUAGES.map((lang) => {
                const active = preferredLang === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    disabled={analyzing}
                    onClick={() => {
                      setPreferredLang(lang.id);
                      if (imageBase64) {
                        void runAnalysis(imageBase64, lang.id);
                      }
                    }}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-50 ${
                      active
                        ? 'bg-[#FF3B5C] text-white'
                        : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                    }`}
                  >
                    {lang.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Upload Zone (when no photo chosen yet) */}
          {!previewUrl && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handlePhotoChosen(e.dataTransfer.files?.[0]);
              }}
              className={`rounded-2xl border border-dashed p-8 sm:p-10 text-center transition-colors ${
                isDragging
                  ? 'border-[#FF3B5C] bg-[#FF3B5C]/5'
                  : 'border-black/15 dark:border-white/15 bg-black/[0.02] dark:bg-white/[0.02]'
              }`}
            >
              <div className="w-14 h-14 rounded-2xl bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center mx-auto mb-4">
                <ImagePlus className="w-7 h-7" />
              </div>
              <p className="font-display text-base font-bold text-[#111114] dark:text-white">
                Upload a photo to match status songs
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5 max-w-sm mx-auto leading-relaxed">
                Drop a picture of a sunset, rainy window, road trip, cafe, portrait, or night city. We read the scene lighting, weather, and mood to find fitting songs.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Camera className="w-4 h-4" />
                  <span>Choose Photo</span>
                </button>
              </div>
            </div>
          )}

          {/* Photo Preview + Environment Analysis */}
          {previewUrl && (
            <div className="rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.07] dark:border-white/[0.08] p-4 flex flex-col sm:flex-row gap-4">
              <div className="relative w-full sm:w-40 h-44 sm:h-40 rounded-xl overflow-hidden bg-zinc-900 shrink-0">
                <img
                  src={previewUrl}
                  alt="Uploaded status photo"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={analyzing}
                  className="absolute bottom-2 right-2 min-h-[34px] px-2.5 rounded-lg bg-black/70 backdrop-blur-xs text-white text-[11px] font-medium hover:bg-black/85 transition-colors"
                >
                  Change
                </button>
              </div>

              <div className="min-w-0 flex-1 flex flex-col justify-between">
                {analyzing ? (
                  <div className="py-6 flex flex-col items-start justify-center gap-2">
                    <div className="inline-flex items-center gap-2 text-[#FF3B5C] text-sm font-semibold">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Studying photo environment &amp; finding songs…</span>
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Reading lighting, setting, weather, and mood to pick status-ready tracks.
                    </p>
                  </div>
                ) : result ? (
                  <div className="space-y-2.5">
                    <div>
                      <p className="text-xs font-medium text-[#FF3B5C]">
                        {result.environment} · {result.mood}
                      </p>
                      <p className="text-sm text-[#111114] dark:text-zinc-100 leading-relaxed mt-1">
                        {result.sceneSummary}
                      </p>
                    </div>

                    {result.vibeKeywords.length > 0 && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {result.vibeKeywords.join(' · ')}
                      </p>
                    )}

                    {result.suggestedCaption && (
                      <div className="pt-2 border-t border-black/[0.07] dark:border-white/[0.07] flex items-center justify-between gap-2">
                        <p className="text-xs italic text-zinc-700 dark:text-zinc-300 truncate">
                          “{result.suggestedCaption}”
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText('caption', result.suggestedCaption, 'Status caption copied')
                          }
                          className="min-h-[34px] px-2.5 rounded-lg bg-black/[0.06] dark:bg-white/[0.08] text-[11px] font-medium text-[#111114] dark:text-white inline-flex items-center gap-1.5 shrink-0 hover:bg-black/[0.1] dark:hover:bg-white/[0.14]"
                        >
                          {copiedId === 'caption' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>Copy Caption</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-4">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Photo ready. Tap retry if analysis was interrupted.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[#FF3B5C]/10 border border-[#FF3B5C]/25 px-4 py-3 flex items-center justify-between gap-3">
              <p role="alert" className="text-xs font-medium text-[#FF3B5C]">
                {error}
              </p>
              {imageBase64 && (
                <button
                  type="button"
                  onClick={() => void runAnalysis(imageBase64, preferredLang)}
                  className="min-h-[36px] px-3 rounded-lg bg-[#FF3B5C] text-white text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          {/* Matched Status Songs List */}
          {result && result.tracks.length > 0 && !analyzing && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#111114] dark:text-white">
                    Songs for Your Status
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {result.tracks.length} tracks matched to {result.environment.toLowerCase()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onPlayTrackInFeed(result.tracks, 0, `Photo Mix · ${result.environment}`);
                    onClose();
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play All in Feed</span>
                </button>
              </div>

              <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
                {result.tracks.map((track, idx) => {
                  const isLiked = likedIds.has(track.videoId);
                  const isSaved = savedIds.has(track.videoId);
                  const statusLine = `${result.suggestedCaption} — ♫ ${track.title} (${track.artist})`;

                  return (
                    <div key={`${track.videoId}-${idx}`} className="py-3 flex items-center gap-3 group">
                      <button
                        type="button"
                        onClick={() => {
                          onPlayTrackInFeed(result.tracks, idx, `Photo Mix · ${result.environment}`);
                          onClose();
                        }}
                        aria-label={`Play ${track.title}`}
                        className="relative w-14 h-11 rounded-lg overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                      >
                        <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
                        <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <Play className="w-4 h-4 text-white fill-white" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            onPlayTrackInFeed(result.tracks, idx, `Photo Mix · ${result.environment}`);
                            onClose();
                          }}
                          className="text-sm font-semibold text-[#111114] dark:text-white hover:text-[#FF3B5C] transition-colors truncate block text-left w-full"
                        >
                          {track.title}
                        </button>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {track.artist}
                          {track.duration ? ` · ${track.duration}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyText(track.videoId, statusLine, 'Status song & caption copied')
                          }
                          aria-label={`Copy status line with ${track.title}`}
                          title="Copy status caption + song"
                          className="min-h-[38px] px-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-[11px] font-medium text-[#111114] dark:text-white inline-flex items-center gap-1"
                        >
                          {copiedId === track.videoId ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span className="hidden sm:inline">Status</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleLike(track)}
                          aria-label={isLiked ? 'Unlike' : 'Like'}
                          className="w-9 h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#FF3B5C] text-[#FF3B5C]' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleSave(track)}
                          aria-label={isSaved ? 'Remove save' : 'Save'}
                          className="w-9 h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-amber-400 hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-amber-400 text-amber-400' : ''}`} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          {previewUrl ? (
            <button
              type="button"
              onClick={handleReset}
              disabled={analyzing}
              className="min-h-[40px] px-3.5 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>Analyze Another Photo</span>
            </button>
          ) : (
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Supports JPEG, PNG, and WebP photos
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl text-xs font-medium text-zinc-500 hover:bg-black/5 dark:hover:bg-white/5"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
