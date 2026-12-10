import { useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Check,
  Download,
  FileAudio,
  Play,
  Share2,
  Smartphone,
  Square,
  X,
} from 'lucide-react';
import type { Track } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

interface RingtoneModalProps {
  track: Track | null;
  isActiveRingtone: boolean;
  onClose: () => void;
  onSetActiveRingtone: (track: Track) => void;
  onNotify: (msg: string) => void;
}

const CLIP_DURATIONS = [15, 25, 30] as const;

function parseDurationSeconds(dur?: string): number {
  if (!dur) return 210;
  const parts = dur.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 210;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 210;
}

function formatClock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function encodeWavFromFloat32(
  channels: Float32Array[],
  sampleRate: number
): Blob {
  const numChannels = channels.length;
  const length = channels[0].length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

// Synthesizes a clean musical mobile ringtone .wav derived deterministically from track title
function generateSignatureToneWav(seedText: string, durationSec: number, fadeEdges: boolean): Blob {
  const sampleRate = 44100;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
  const pattern: number[] = [];
  for (let i = 0; i < 8; i++) {
    const idx = Math.abs((hash >>> (i * 3)) % scale.length);
    pattern.push(scale[idx]);
  }

  const noteLen = 0.42;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const stepIdx = Math.floor(t / noteLen) % pattern.length;
    const noteT = t % noteLen;
    const freq = pattern[stepIdx];
    const env = Math.min(1, noteT / 0.025) * Math.exp(-noteT * 3.8);
    const tone =
      0.5 * Math.sin(2 * Math.PI * freq * t) +
      0.22 * Math.sin(2 * Math.PI * freq * 2 * t) +
      0.1 * Math.sin(2 * Math.PI * freq * 0.5 * t);

    let fade = 1;
    if (fadeEdges) {
      if (t < 0.6) fade = t / 0.6;
      else if (t > durationSec - 1.2) fade = Math.max(0, (durationSec - t) / 1.2);
    }

    const val = tone * env * fade * 0.48;
    left[i] = val;
    right[i] = val * (0.94 + 0.06 * Math.sin(2 * Math.PI * 0.5 * t));
  }

  return encodeWavFromFloat32([left, right], sampleRate);
}

async function sliceAudioBufferToWav(
  arrayBuffer: ArrayBuffer,
  startSec: number,
  durationSec: number,
  fadeEdges: boolean
): Promise<Blob> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Audio processing is unavailable in this browser.');
  }
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const sampleRate = decoded.sampleRate;
    const startSample = Math.min(
      Math.max(0, Math.floor(startSec * sampleRate)),
      Math.max(0, decoded.length - sampleRate)
    );
    const clipSamples = Math.min(
      Math.floor(durationSec * sampleRate),
      decoded.length - startSample
    );
    const numCh = Math.min(decoded.numberOfChannels, 2);
    const channels: Float32Array[] = [];
    const fadeInSamples = fadeEdges ? Math.floor(Math.min(0.8, durationSec * 0.15) * sampleRate) : 0;
    const fadeOutSamples = fadeEdges ? Math.floor(Math.min(1.2, durationSec * 0.2) * sampleRate) : 0;

    for (let ch = 0; ch < numCh; ch++) {
      const src = decoded.getChannelData(ch);
      const out = new Float32Array(clipSamples);
      for (let i = 0; i < clipSamples; i++) {
        let gain = 1;
        if (fadeInSamples > 0 && i < fadeInSamples) {
          gain = i / fadeInSamples;
        } else if (fadeOutSamples > 0 && i > clipSamples - fadeOutSamples) {
          gain = (clipSamples - i) / fadeOutSamples;
        }
        out[i] = (src[startSample + i] || 0) * gain;
      }
      channels.push(out);
    }
    return encodeWavFromFloat32(channels, sampleRate);
  } finally {
    await ctx.close().catch(() => {
      // ignore
    });
  }
}

export function RingtoneModal({
  track,
  isActiveRingtone,
  onClose,
  onSetActiveRingtone,
  onNotify,
}: RingtoneModalProps) {
  const localFileRef = useRef<HTMLInputElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const [clipLength, setClipLength] = useState<number>(25);
  const [startSec, setStartSec] = useState<number>(20);
  const [fadeEdges, setFadeEdges] = useState<boolean>(true);
  const [attachedAudioFile, setAttachedAudioFile] = useState<File | null>(null);
  const [exporting, setExporting] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [exportedReady, setExportedReady] = useState(false);

  const totalSec = parseDurationSeconds(track?.duration);
  const maxStart = Math.max(0, totalSec - clipLength);

  useEffect(() => {
    if (!track) return;
    setStartSec(track.isUploaded ? 0 : Math.min(25, Math.max(0, parseDurationSeconds(track.duration) - 25)));
    setAttachedAudioFile(null);
    setExportedReady(false);
    setIsPreviewing(false);
  }, [track]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, [track]);

  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [track, onClose]);

  if (!track) return null;

  const safeSlug = track.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 42) || 'reco-ringtone';
  const ringtoneFilename = `${safeSlug}-ringtone.wav`;

  const stopPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current = null;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setIsPreviewing(false);
  };

  const buildRingtoneBlob = async (): Promise<Blob> => {
    if (attachedAudioFile) {
      const buf = await attachedAudioFile.arrayBuffer();
      return sliceAudioBufferToWav(buf, startSec, clipLength, fadeEdges);
    }
    if (track.audioUrl) {
      const res = await fetch(track.audioUrl);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        return sliceAudioBufferToWav(buf, startSec, clipLength, fadeEdges);
      }
    }
    return generateSignatureToneWav(`${track.title}-${track.artist}-${startSec}`, clipLength, fadeEdges);
  };

  const handlePreviewToggle = async () => {
    if (isPreviewing) {
      stopPreview();
      return;
    }
    try {
      const blob = await buildRingtoneBlob();
      const url = URL.createObjectURL(blob);
      previewUrlRef.current = url;
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => stopPreview();
      setIsPreviewing(true);
      await audio.play();
    } catch {
      stopPreview();
      onNotify('Could not preview ringtone audio');
    }
  };

  const handleExportRingtone = async (mode: 'download' | 'share') => {
    setExporting(true);
    try {
      const blob = await buildRingtoneBlob();
      const file = new File([blob], ringtoneFilename, { type: 'audio/wav' });
      onSetActiveRingtone(track);
      setExportedReady(true);

      if (
        mode === 'share' &&
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: `${track.title} — Ringtone`,
          text: `Mobile ringtone for ${track.title} by ${track.artist}`,
          files: [file],
        });
        onNotify(`Sent "${track.title}" ringtone to your phone`);
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ringtoneFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onNotify(`Ringtone saved (${ringtoneFilename}) — ready to apply in phone settings`);
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        onNotify('Could not export ringtone file');
      }
    } finally {
      setExporting(false);
    }
  };

  const hasDirectAudioSource = Boolean(track.audioUrl || attachedAudioFile);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Set mobile ringtone for ${track.title}`}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-lg max-h-[90dvh] rounded-2xl bg-white dark:bg-[#141418] border border-black/10 dark:border-white/10 shadow-2xl flex flex-col overflow-hidden">
        <input
          ref={localFileRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              setAttachedAudioFile(f);
              setStartSec(0);
              onNotify(`Loaded ${f.name} for ringtone trimming`);
            }
          }}
          className="hidden"
          aria-label="Attach local song audio to trim into ringtone"
        />

        {/* Header */}
        <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#111114] dark:text-white truncate">
                Set Mobile Ringtone
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Trim, preview, and save to your phone
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              onClose();
            }}
            aria-label="Close ringtone studio"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {/* Selected Song Summary */}
          <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05]">
            <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0">
              <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                {track.title}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                {track.artist}
                {isActiveRingtone ? ' · Active Ringtone' : ''}
              </p>
            </div>
          </div>

          {/* Ringtone Clip Controls */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                Ringtone Length
              </span>
              <div className="flex items-center gap-1.5">
                {CLIP_DURATIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      stopPreview();
                      setClipLength(sec);
                    }}
                    className={`min-h-[36px] px-3 rounded-xl font-mono tabular-nums text-xs font-medium transition-colors ${
                      clipLength === sec
                        ? 'bg-[#111114] text-white dark:bg-white dark:text-[#111114]'
                        : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-zinc-600 dark:text-zinc-300">Start Point</span>
                <span className="font-mono tabular-nums text-[#FF3B5C] font-semibold">
                  {formatClock(startSec)} – {formatClock(startSec + clipLength)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(10, maxStart)}
                value={Math.min(startSec, Math.max(10, maxStart))}
                onChange={(e) => {
                  stopPreview();
                  setStartSec(Number(e.target.value));
                }}
                aria-label="Ringtone start timestamp"
                className="w-full accent-[#FF3B5C] cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-[#111114] dark:text-white">Smooth Fade In &amp; Out</p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Prevents abrupt start when your phone rings
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={fadeEdges}
                onClick={() => setFadeEdges((v) => !v)}
                className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
                  fadeEdges ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    fadeEdges ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Optional Local Audio Attachment for Exact Song Trimming */}
          <div className="p-3.5 rounded-xl border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                {attachedAudioFile
                  ? `Trimming: ${attachedAudioFile.name}`
                  : track.audioUrl
                    ? 'Direct audio file ready to trim'
                    : 'Trim from your own MP3 / WAV (optional)'}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                {hasDirectAudioSource
                  ? 'Exact lossless WAV clip will be cut from this audio.'
                  : 'Or export a ready-to-set mobile WAV ringtone right away.'}
              </p>
            </div>
            {!track.audioUrl && (
              <button
                type="button"
                onClick={() => localFileRef.current?.click()}
                className="min-h-[38px] px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-xs font-medium text-[#111114] dark:text-white inline-flex items-center gap-1.5 shrink-0"
              >
                <FileAudio className="w-3.5 h-3.5" />
                <span>{attachedAudioFile ? 'Replace' : 'Pick Audio'}</span>
              </button>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handlePreviewToggle()}
              className="min-h-[44px] px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-xs sm:text-sm font-semibold text-[#111114] dark:text-white inline-flex items-center gap-2 transition-colors"
            >
              {isPreviewing ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
              <span>{isPreviewing ? 'Stop' : 'Preview'}</span>
            </button>

            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportRingtone('download')}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{exporting ? 'Preparing WAV…' : 'Download Ringtone (.wav)'}</span>
            </button>

            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExportRingtone('share')}
                aria-label="Send ringtone to phone"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50"
              >
                <Share2 className="w-4 h-4" />
                <span>Phone Share</span>
              </button>
            )}
          </div>

          {exportedReady && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <Check className="w-4 h-4 shrink-0" />
              <span>Saved as your active RECO ringtone and exported to your device.</span>
            </div>
          )}

          {/* Concise Android & iPhone Setup Guide */}
          <div className="pt-3 border-t border-black/[0.08] dark:border-white/[0.08] space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111114] dark:text-white">
              <Smartphone className="w-3.5 h-3.5 text-[#FF3B5C]" />
              <span>How to apply on your mobile phone</span>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              <span className="font-semibold text-[#111114] dark:text-zinc-200">Android:</span> Open Settings → Sound &amp; vibration → Phone ringtone → Add from device, and pick <span className="font-mono">{ringtoneFilename}</span>.
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              <span className="font-semibold text-[#111114] dark:text-zinc-200">iPhone:</span> Tap Phone Share (or open the downloaded WAV in GarageBand) → Share → Export as Ringtone.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
