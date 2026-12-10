import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Pause,
  Play,
  Radio,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../lib/api';
import { getOfflineAudioUrl } from '../lib/offlineStorage';
import type { SongStatus, Track } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

export interface HighlightClip {
  id: string;
  label: string;
  subtitle: string;
  startSec: number;
  endSec: number;
}

interface StatusClipModalProps {
  track: Track | null;
  currentStatus: SongStatus | null;
  defaultVolume: number;
  onBeforePreviewPlay: () => void;
  onSelectStatus: (payload: {
    track: Track;
    startSec: number;
    endSec: number;
    label: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const STATUS_CLIP_SECONDS = 60;

function parseDurationToSeconds(duration?: string): number {
  if (!duration) return 210;
  const parts = duration
    .trim()
    .split(':')
    .map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 210;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 210;
}

export function resolveStatusEndSec(
  startSec: number,
  endSec?: number,
  trackDuration?: string
): number {
  const safeStart = Math.max(0, Math.floor(Number.isFinite(startSec) ? startSec : 0));
  const targetEnd = safeStart + STATUS_CLIP_SECONDS;
  const parsedTotal = trackDuration ? parseDurationToSeconds(trackDuration) : 0;
  const maxAllowed =
    parsedTotal > safeStart + 5 ? Math.min(parsedTotal, targetEnd) : targetEnd;
  if (Number.isFinite(endSec) && (endSec as number) >= maxAllowed) {
    return Math.min(Math.floor(endSec as number), targetEnd);
  }
  return maxAllowed;
}

export function formatClipTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

const HIGHLIGHT_META: Array<{ label: string; subtitle: string }> = [
  { label: 'Intro Hook', subtitle: 'Opening melody & buildup' },
  { label: 'First Verse', subtitle: 'Early groove & vocals' },
  { label: 'Main Chorus', subtitle: 'Signature catchy hook' },
  { label: 'Peak Vibe', subtitle: 'High-energy centerpiece' },
  { label: 'Bridge & Drop', subtitle: 'Emotional turn & beat switch' },
  { label: 'Finale Highlight', subtitle: 'Memorable closing chorus' },
];

function buildHighlightClips(totalSec: number): HighlightClip[] {
  const safeTotal = Math.max(15, Math.min(900, Math.floor(totalSec || 210)));
  const clipLen = Math.min(STATUS_CLIP_SECONDS, safeTotal);
  const maxStart = Math.max(0, safeTotal - clipLen);

  // Build up to 6 distinct 1-minute (60-second) highlights across the track
  const desiredStarts: number[] = [];
  if (safeTotal <= 75) {
    desiredStarts.push(0);
  } else if (safeTotal <= 135) {
    desiredStarts.push(0, Math.min(30, maxStart), maxStart);
  } else if (safeTotal <= 210) {
    const step = Math.max(25, Math.floor(maxStart / 4 / 5) * 5);
    for (let i = 0; i < 4; i++) {
      desiredStarts.push(Math.min(i * step, maxStart));
    }
    desiredStarts.push(maxStart);
  } else {
    // Longer track: evenly spaced 1-minute highlights across intro, verses, chorus, bridge, finale
    const step = Math.max(30, Math.floor(maxStart / 5 / 5) * 5);
    for (let i = 0; i < 5; i++) {
      desiredStarts.push(Math.min(i * step, maxStart));
    }
    desiredStarts.push(maxStart);
  }

  const seen = new Set<number>();
  const uniqueStarts = desiredStarts.filter((s) => {
    const rounded = Math.max(0, Math.min(maxStart, Math.floor(s)));
    if (seen.has(rounded)) return false;
    seen.add(rounded);
    return true;
  });

  return uniqueStarts.slice(0, 6).map((startSec, idx) => {
    const endSec = Math.min(safeTotal, startSec + clipLen);
    const meta = HIGHLIGHT_META[idx] || {
      label: `Highlight ${idx + 1}`,
      subtitle: '1-minute song preview',
    };
    return {
      id: `clip-${startSec}-${endSec}`,
      label: meta.label,
      subtitle: meta.subtitle,
      startSec,
      endSec,
    };
  });
}

export function StatusClipModal({
  track,
  currentStatus,
  defaultVolume,
  onBeforePreviewPlay,
  onSelectStatus,
  onClose,
}: StatusClipModalProps) {
  const [detectedDuration, setDetectedDuration] = useState<number>(() =>
    parseDurationToSeconds(track?.duration)
  );
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [loadingClipId, setLoadingClipId] = useState<string | null>(null);
  const [clipProgressSec, setClipProgressSec] = useState<number>(0);
  const [savingClipId, setSavingClipId] = useState<string | null>(null);
  const [localAudioUrl, setLocalAudioUrl] = useState<string | null>(null);
  const [ytReady, setYtReady] = useState<boolean>(false);

  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeClipRef = useRef<HighlightClip | null>(null);
  const pendingClipRef = useRef<HighlightClip | null>(null);
  const volumeRef = useRef<number>(defaultVolume);
  volumeRef.current = defaultVolume;

  const clips = useMemo(() => buildHighlightClips(detectedDuration), [detectedDuration]);

  // Reset state whenever a new track opens
  useEffect(() => {
    if (!track) return;
    setDetectedDuration(parseDurationToSeconds(track.duration));
    setPlayingClipId(null);
    setLoadingClipId(null);
    setClipProgressSec(0);
    setSavingClipId(null);
    setYtReady(false);
    activeClipRef.current = null;
    pendingClipRef.current = null;
  }, [track]);

  // Resolve uploaded or offline audio if available
  useEffect(() => {
    if (!track) {
      setLocalAudioUrl(null);
      return;
    }
    let cancelled = false;
    if (track.isUploaded && track.audioUrl) {
      setLocalAudioUrl(track.audioUrl);
      return;
    }
    setLocalAudioUrl(null);
    getOfflineAudioUrl(track.videoId)
      .then((res) => {
        if (!cancelled && res?.url) {
          setLocalAudioUrl(res.url);
        }
      })
      .catch(() => {
        // Fallback cleanly to YouTube IFrame API
      });
    return () => {
      cancelled = true;
    };
  }, [track]);

  const stopAllPreviews = useCallback(() => {
    activeClipRef.current = null;
    pendingClipRef.current = null;
    setPlayingClipId(null);
    setLoadingClipId(null);
    setClipProgressSec(0);
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch {
        // ignore
      }
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // ignore
      }
    }
  }, []);

  const startClipOnYtPlayer = useCallback(
    (player: YTPlayerInstance, clip: HighlightClip) => {
      activeClipRef.current = clip;
      pendingClipRef.current = null;
      setLoadingClipId(clip.id);
      setClipProgressSec(0);
      try {
        player.unMute();
        player.setVolume(Math.max(10, Math.min(100, volumeRef.current || 80)));
        player.seekTo(clip.startSec, true);
        player.playVideo();
      } catch {
        setLoadingClipId(null);
      }
    },
    []
  );

  // Mount hidden YouTube player when previewing non-local YouTube tracks
  useEffect(() => {
    if (!track || localAudioUrl) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      setYtReady(false);
      return;
    }

    let cancelled = false;

    loadYouTubeIframeApi().then(() => {
      if (cancelled || !ytHostRef.current || !window.YT?.Player) return;
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }

      const mountNode = document.createElement('div');
      ytHostRef.current.innerHTML = '';
      ytHostRef.current.appendChild(mountNode);

      const player = new window.YT.Player(mountNode, {
        videoId: track.videoId,
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            setYtReady(true);
            try {
              const realDur = e.target.getDuration();
              if (Number.isFinite(realDur) && realDur >= 30 && realDur <= 1200) {
                setDetectedDuration(Math.floor(realDur));
              }
            } catch {
              // ignore
            }
            if (pendingClipRef.current) {
              startClipOnYtPlayer(e.target, pendingClipRef.current);
            }
          },
          onStateChange: (e) => {
            if (cancelled || !window.YT?.PlayerState) return;
            const st = e.data;
            if (st === window.YT.PlayerState.PLAYING) {
              if (activeClipRef.current) {
                setPlayingClipId(activeClipRef.current.id);
                setLoadingClipId(null);
              }
            } else if (st === window.YT.PlayerState.PAUSED) {
              setPlayingClipId(null);
              setLoadingClipId(null);
            } else if (st === window.YT.PlayerState.ENDED && activeClipRef.current) {
              try {
                e.target.seekTo(activeClipRef.current.startSec, true);
                e.target.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onError: () => {
            if (!cancelled) {
              setLoadingClipId(null);
              setPlayingClipId(null);
            }
          },
        },
      });
      ytPlayerRef.current = player;
    });

    return () => {
      cancelled = true;
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
    };
  }, [track, localAudioUrl, startClipOnYtPlayer]);

  // Poll playback progress & seamlessly loop the active 30-second highlight
  useEffect(() => {
    if (!track || !playingClipId) return;
    const timer = window.setInterval(() => {
      const clip = activeClipRef.current;
      if (!clip) return;

      if (localAudioUrl && audioRef.current) {
        const cur = audioRef.current.currentTime;
        if (cur >= clip.endSec || audioRef.current.ended) {
          audioRef.current.currentTime = clip.startSec;
          void audioRef.current.play().catch(() => null);
          setClipProgressSec(0);
        } else {
          setClipProgressSec(Math.max(0, cur - clip.startSec));
        }
        return;
      }

      if (ytPlayerRef.current && typeof ytPlayerRef.current.getCurrentTime === 'function') {
        try {
          const cur = ytPlayerRef.current.getCurrentTime();
          if (Number.isFinite(cur)) {
            if (cur >= clip.endSec) {
              ytPlayerRef.current.seekTo(clip.startSec, true);
              setClipProgressSec(0);
            } else {
              setClipProgressSec(Math.max(0, cur - clip.startSec));
            }
          }
        } catch {
          // ignore
        }
      }
    }, 200);

    return () => window.clearInterval(timer);
  }, [track, playingClipId, localAudioUrl]);

  // Escape key closes cleanly
  useEffect(() => {
    if (!track) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAllPreviews();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [track, stopAllPreviews, onClose]);

  if (!track) return null;

  const handleTogglePreview = async (clip: HighlightClip) => {
    // Clicking the currently playing clip pauses it
    if (playingClipId === clip.id || loadingClipId === clip.id) {
      stopAllPreviews();
      return;
    }

    // Pause any active feed playback before auditioning a highlight clip
    onBeforePreviewPlay();
    setClipProgressSec(0);

    if (localAudioUrl && audioRef.current) {
      const audio = audioRef.current;
      activeClipRef.current = clip;
      setLoadingClipId(clip.id);
      try {
        audio.volume = Math.max(0.1, Math.min(1, (defaultVolume || 80) / 100));
        audio.currentTime = clip.startSec;
        await audio.play();
        setPlayingClipId(clip.id);
        setLoadingClipId(null);
      } catch {
        setLoadingClipId(null);
        setPlayingClipId(null);
      }
      return;
    }

    if (ytPlayerRef.current && ytReady) {
      startClipOnYtPlayer(ytPlayerRef.current, clip);
    } else {
      pendingClipRef.current = clip;
      activeClipRef.current = clip;
      setLoadingClipId(clip.id);
    }
  };

  const handleConfirmStatus = async (clip: HighlightClip) => {
    if (savingClipId) return;
    setSavingClipId(clip.id);
    stopAllPreviews();
    try {
      await onSelectStatus({
        track,
        startSec: clip.startSec,
        endSec: clip.endSec,
        label: clip.label,
      });
      onClose();
    } finally {
      setSavingClipId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4">
      <button
        type="button"
        aria-label="Close status highlights"
        onClick={() => {
          stopAllPreviews();
          onClose();
        }}
        className="fixed inset-0 cursor-default"
      />

      {/* Hidden audio engines for instant 1-minute clip previews */}
      <div
        ref={ytHostRef}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none overflow-hidden"
      />
      {localAudioUrl && (
        <audio
          ref={audioRef}
          src={localAudioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur >= 15 && dur <= 1200) {
              setDetectedDuration(Math.floor(dur));
            }
          }}
          className="hidden"
        />
      )}

      <div className="relative z-10 w-full sm:max-w-lg max-h-[88dvh] flex flex-col bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-2xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3 sm:hidden shrink-0" />

        {/* Modal Header */}
        <div className="px-5 pt-4 pb-3.5 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#FF3B5C] via-[#FF7A45] to-[#A855F7] text-white flex items-center justify-center shrink-0 shadow-sm">
              <Radio className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#111114] dark:text-white leading-tight">
                Set Profile Song Status
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                Preview 1-minute highlights &amp; tap Set Status on your favorite part
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopAllPreviews();
              onClose();
            }}
            aria-label="Close status clip picker"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Selected Song Strip */}
        <div className="px-5 py-3 bg-black/[0.025] dark:bg-white/[0.03] border-b border-black/[0.06] dark:border-white/[0.07] flex items-center gap-3 shrink-0">
          <TrackThumbnail
            src={track.thumbnail}
            alt={track.title}
            className="w-12 h-12 rounded-xl object-cover shrink-0 ring-1 ring-black/10 dark:ring-white/15"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
              {track.title}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {track.artist} · {formatClipTime(detectedDuration)} total
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FF3B5C]/12 text-[#FF3B5C] text-[11px] font-semibold shrink-0">
            <Sparkles className="w-3 h-3" />
            <span>1m Clips</span>
          </span>
        </div>

        {/* 30-Second Highlight Clips List */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-2.5">
          {clips.map((clip) => {
            const isPlaying = playingClipId === clip.id;
            const isLoading = loadingClipId === clip.id;
            const isSaving = savingClipId === clip.id;
            const isAlreadyActive =
              currentStatus?.track.videoId === track.videoId &&
              currentStatus.startSec === clip.startSec;
            const span = Math.max(1, clip.endSec - clip.startSec);
            const pct = isPlaying ? Math.min(100, (clipProgressSec / span) * 100) : 0;

            return (
              <div
                key={clip.id}
                className={`rounded-2xl border p-3.5 transition-all ${
                  isPlaying
                    ? 'bg-[#FF3B5C]/[0.07] dark:bg-[#FF3B5C]/[0.12] border-[#FF3B5C]/45 shadow-sm'
                    : isAlreadyActive
                      ? 'bg-emerald-500/[0.06] dark:bg-emerald-500/[0.1] border-emerald-500/35'
                      : 'bg-black/[0.025] dark:bg-white/[0.04] border-black/[0.07] dark:border-white/[0.08] hover:border-black/15 dark:hover:border-white/20'
                }`}
              >
                <div className="flex items-center gap-3">
                  {/* Listen / Pause 30s Preview Button */}
                  <button
                    type="button"
                    onClick={() => void handleTogglePreview(clip)}
                    aria-label={
                      isPlaying
                        ? `Pause ${clip.label} preview`
                        : `Listen to ${clip.label} (${formatClipTime(clip.startSec)} to ${formatClipTime(clip.endSec)})`
                    }
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-all ${
                      isPlaying
                        ? 'bg-[#FF3B5C] text-white shadow-md scale-[1.02]'
                        : 'bg-white dark:bg-[#1E1E24] text-[#111114] dark:text-white border border-black/[0.08] dark:border-white/[0.1] hover:border-[#FF3B5C]/50 hover:text-[#FF3B5C]'
                    }`}
                  >
                    {isLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>

                  {/* Clip Metadata + Range */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                        {clip.label}
                      </p>
                      <span className="text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-black/[0.06] dark:bg-white/[0.1] text-zinc-700 dark:text-zinc-200 shrink-0">
                        {formatClipTime(clip.startSec)} – {formatClipTime(clip.endSec)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      {isPlaying ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#FF3B5C]">
                          <span className="inline-flex items-end gap-[2px] h-3" aria-hidden="true">
                            <span className="w-[2.5px] bg-[#FF3B5C] rounded-full reco-eq-bar-1" />
                            <span className="w-[2.5px] bg-[#FF3B5C] rounded-full reco-eq-bar-2" />
                            <span className="w-[2.5px] bg-[#FF3B5C] rounded-full reco-eq-bar-3" />
                            <span className="w-[2.5px] bg-[#FF3B5C] rounded-full reco-eq-bar-4" />
                          </span>
                          <span className="font-mono tabular-nums">
                            Playing {formatClipTime(clipProgressSec)} / {formatClipTime(span)}
                          </span>
                        </span>
                      ) : (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {clip.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Set Status Action Button right next to preview */}
                  <button
                    type="button"
                    disabled={Boolean(savingClipId)}
                    onClick={() => void handleConfirmStatus(clip)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors disabled:opacity-50 ${
                      isAlreadyActive
                        ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                        : 'bg-[#FF3B5C] hover:bg-[#e82d4d] text-white'
                    }`}
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Setting…</span>
                      </>
                    ) : isAlreadyActive ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Active</span>
                      </>
                    ) : (
                      <span>Set Status</span>
                    )}
                  </button>
                </div>

                {/* Live 30-Second Clip Progress Bar */}
                {isPlaying && (
                  <div className="mt-2.5 h-1.5 w-full rounded-full bg-black/[0.08] dark:bg-white/[0.12] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#FF3B5C] via-[#FF7A45] to-[#A855F7] transition-[width] duration-200"
                      style={{ width: `${Math.max(3, pct)}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer Tip */}
        <div className="px-5 py-3 border-t border-black/[0.08] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.02] flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <Volume2 className="w-3.5 h-3.5 text-[#FF3B5C] shrink-0" />
            <span>Plays automatically with an animated ring around your profile photo</span>
          </span>
        </div>
      </div>
    </div>
  );
}
