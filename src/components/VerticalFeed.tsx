import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Heart,
  ListPlus,
  Loader2,
  MessageCircle,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Share2,
  SkipForward,
  SlidersHorizontal,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../lib/api';
import { backgroundKeepAlive } from '../lib/backgroundKeepAlive';
import { formatCompactNumber } from '../lib/downloadTrack';
import { getOfflineAudioUrl } from '../lib/offlineStorage';
import type { CommentItem, Track, UserSettings } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

interface VerticalFeedProps {
  isVisible: boolean;
  onReturnHome: () => void;
  tracks: Track[];
  feedTitle: string;
  loading: boolean;
  loadingMore: boolean;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onLoadMore: () => void;
  onRegenerate: () => void;
  likedIds: Set<string>;
  savedIds: Set<string>;
  downloadedIds: Set<string>;
  downloadingIds: Set<string>;
  commentsByVideo: Record<string, CommentItem[]>;
  settings: UserSettings;
  externalPauseSeq: number;
  playRequestSeq: number;
  onToggleLike: (track: Track) => void;
  onToggleSave: (track: Track) => void;
  onDownloadTrack: (track: Track) => Promise<void>;
  onOpenComments: (track: Track) => void;
  onOpenShare: (track: Track) => void;
  onOpenPlaylistPicker: (track: Track) => void;
  onOpenFeedSetup: () => void;
  onArtistClick: (artistName: string) => void;
  onTrackPlayed: (track: Track) => void;
  onNotify: (msg: string) => void;
  suppressMiniPlayer?: boolean;
  suspendMediaSession?: boolean;
  onMiniPlayerVisibleChange?: (visible: boolean) => void;
}

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function getTodayDayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function VerticalFeed({
  isVisible,
  onReturnHome,
  tracks,
  feedTitle,
  loading,
  loadingMore,
  activeIndex,
  onActiveIndexChange,
  onLoadMore,
  onRegenerate,
  likedIds,
  savedIds,
  downloadedIds,
  downloadingIds,
  commentsByVideo,
  settings,
  externalPauseSeq,
  playRequestSeq,
  onToggleLike,
  onToggleSave,
  onDownloadTrack,
  onOpenComments,
  onOpenShare,
  onOpenPlaylistPicker,
  onOpenFeedSetup,
  onArtistClick,
  onTrackPlayed,
  onNotify,
  suppressMiniPlayer = false,
  suspendMediaSession = false,
  onMiniPlayerVisibleChange,
}: VerticalFeedProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recordedRef = useRef<Set<string>>(new Set());
  const pendingPlayRef = useRef<boolean>(false);
  const userWantsPlayingRef = useRef<boolean>(false);
  const bgResumeAttemptsRef = useRef<number>(0);
  const autoAdvancePlayRef = useRef<boolean>(false);
  const autoPlaySettingRef = useRef<boolean>(settings.autoPlay);
  autoPlaySettingRef.current = settings.autoPlay;
  const autoAdvanceSettingRef = useRef<boolean>(settings.autoAdvance);
  autoAdvanceSettingRef.current = settings.autoAdvance;
  const prevPauseSeqRef = useRef<number>(externalPauseSeq);
  const prevPlayReqSeqRef = useRef<number>(playRequestSeq);
  const prevActiveTrackKeyRef = useRef<string>('');

  const [isPlaying, setIsPlaying] = useState(false);
  const [videoVisible, setVideoVisible] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [playerMounted, setPlayerMounted] = useState(false);
  const [isMuted, setIsMuted] = useState(settings.startMuted);
  const [volume, setVolume] = useState(settings.defaultVolume);
  const [showVolumePopover, setShowVolumePopover] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [offlineAudioUrl, setOfflineAudioUrl] = useState<string | null>(null);
  const [usingOfflineAudio, setUsingOfflineAudio] = useState(false);

  const activeTrack = tracks[activeIndex] || null;
  const isUploadedTrack = Boolean((activeTrack?.isUploaded || activeTrack?.isCutout) && activeTrack?.audioUrl);
  const isBrowserOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const wantsOfflineFirst = Boolean(
    activeTrack &&
      !isUploadedTrack &&
      (activeTrack.preferOfflineAudio || (isBrowserOffline && downloadedIds.has(activeTrack.videoId)))
  );
  const activeAudioSrc = isUploadedTrack
    ? activeTrack?.audioUrl || null
    : usingOfflineAudio
      ? offlineAudioUrl
      : null;
  const useHtmlAudio = Boolean(activeAudioSrc);

  // Sync default volume setting when updated
  useEffect(() => {
    setVolume(settings.defaultVolume);
    if (playerRef.current && typeof playerRef.current.setVolume === 'function') {
      playerRef.current.setVolume(settings.defaultVolume);
    }
    if (audioRef.current) {
      audioRef.current.volume = Math.min(Math.max(settings.defaultVolume / 100, 0), 1);
    }
  }, [settings.defaultVolume]);

  const scrollToIndex = useCallback(
    (targetIdx: number, continuePlaying = false) => {
      if (targetIdx < 0 || targetIdx >= tracks.length) return;
      if (continuePlaying) {
        autoAdvancePlayRef.current = true;
      }
      if (isVisible) {
        const el = slideRefs.current[targetIdx];
        if (el) {
          if (typeof document !== 'undefined' && document.hidden && containerRef.current) {
            containerRef.current.scrollTop = el.offsetTop;
          } else {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }
      }
      onActiveIndexChange(targetIdx);
    },
    [tracks.length, onActiveIndexChange, isVisible]
  );

  const prevVisibleRef = useRef<boolean>(isVisible);

  // Sync scroll position inside feed container only when returning to Home tab from another page
  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = isVisible;
    if (!wasVisible && isVisible) {
      const root = containerRef.current;
      const el = slideRefs.current[activeIndex];
      if (root && el) {
        root.scrollTop = el.offsetTop;
      }
    }
  }, [isVisible, activeIndex]);

  // Observe visible slide during vertical scroll (only when Home feed is visible)
  useEffect(() => {
    if (!isVisible) return;
    const root = containerRef.current;
    if (!root || tracks.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            const idxAttr = entry.target.getAttribute('data-slide-index');
            const idx = idxAttr ? Number(idxAttr) : -1;
            if (idx >= 0) {
              bestRatio = entry.intersectionRatio;
              bestIdx = idx;
            }
          }
        }
        if (bestIdx >= 0 && bestIdx !== activeIndex) {
          onActiveIndexChange(bestIdx);
        }
      },
      { root, threshold: [0.6, 0.8] }
    );

    slideRefs.current.forEach((node) => {
      if (node) observer.observe(node);
    });

    return () => observer.disconnect();
  }, [isVisible, tracks.length, activeIndex, onActiveIndexChange]);

  // Trigger infinite feed loading when approaching end of list
  useEffect(() => {
    if (tracks.length > 0 && activeIndex >= tracks.length - 3 && !loadingMore) {
      onLoadMore();
    }
  }, [activeIndex, tracks.length, loadingMore, onLoadMore]);

  // External pause request (e.g. when opening the header microphone to Listen to Song)
  useEffect(() => {
    if (externalPauseSeq === prevPauseSeqRef.current) return;
    prevPauseSeqRef.current = externalPauseSeq;
    pendingPlayRef.current = false;
    userWantsPlayingRef.current = false;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    if (playerRef.current) {
      try {
        playerRef.current.pauseVideo();
      } catch {
        // ignore if player not ready
      }
    }
    setIsPlaying(false);
  }, [externalPauseSeq]);

  // Reset per-slide playback & resolve offline IndexedDB audio when active track changes or explicit Play request fires.
  useEffect(() => {
    const trackKey = activeTrack ? `${activeTrack.videoId}:${activeTrack.preferOfflineAudio ? 'off' : 'on'}` : '';
    const isExplicitPlay = playRequestSeq !== prevPlayReqSeqRef.current;
    prevPlayReqSeqRef.current = playRequestSeq;

    const trackChanged = trackKey !== prevActiveTrackKeyRef.current;
    prevActiveTrackKeyRef.current = trackKey;

    if (!activeTrack) {
      setIsPlaying(false);
      setPlayerMounted(false);
      setUsingOfflineAudio(false);
      setOfflineAudioUrl(null);
      return;
    }

    if (!trackChanged) {
      // Same track was explicitly requested to play again (e.g. clicking Play Now from Listen to Song or Library)
      if (isExplicitPlay) {
        pendingPlayRef.current = true;
        userWantsPlayingRef.current = true;
        backgroundKeepAlive.primeFromUserGesture();
        if (useHtmlAudio && audioRef.current) {
          audioRef.current.play().catch(() => {
            setIsPlaying(false);
          });
        } else if (!isUploadedTrack && !usingOfflineAudio) {
          if (!playerMounted) {
            setPlayerMounted(true);
          } else if (playerRef.current && playerReady) {
            playerRef.current.playVideo();
            setIsPlaying(true);
            pendingPlayRef.current = false;
          }
        }
      }
      return;
    }

    const shouldContinue = autoAdvancePlayRef.current;
    autoAdvancePlayRef.current = false;
    const shouldAutoStart = autoPlaySettingRef.current || shouldContinue || isExplicitPlay;

    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setVideoVisible(false);
    setPlayerReady(false);
    setUsingOfflineAudio(false);
    setOfflineAudioUrl(null);
    pendingPlayRef.current = shouldAutoStart;
    if (shouldAutoStart) {
      userWantsPlayingRef.current = true;
    }

    if (isUploadedTrack) {
      setPlayerMounted(false);
      return;
    }

    let cancelled = false;
    if (wantsOfflineFirst) {
      setPlayerMounted(false);
      getOfflineAudioUrl(activeTrack.videoId)
        .then((cached) => {
          if (cancelled) return;
          if (cached) {
            setOfflineAudioUrl(cached.url);
            setUsingOfflineAudio(true);
          } else if (!isBrowserOffline) {
            // Fall back to YouTube if online and local blob is missing
            setPlayerMounted(shouldAutoStart);
          } else {
            onNotify('Offline audio file not cached for this track');
          }
        })
        .catch(() => {
          if (!cancelled && !isBrowserOffline) {
            setPlayerMounted(shouldAutoStart);
          }
        });
      return () => {
        cancelled = true;
      };
    }

    setPlayerMounted(shouldAutoStart);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrack?.videoId, activeTrack?.preferOfflineAudio, isUploadedTrack, wantsOfflineFirst, playRequestSeq]);

  // Mount YouTube IFrame Player ONLY when explicitly triggered (Play / Video toggle / Auto-Play ON)
  useEffect(() => {
    if (!activeTrack || isUploadedTrack || usingOfflineAudio || !playerMounted) return;
    let cancelled = false;
    let pollId: number | null = null;

    const mountPlayer = async () => {
      await loadYouTubeIframeApi();
      if (cancelled || !window.YT || !playerContainerRef.current) return;

      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }

      playerContainerRef.current.innerHTML = '';
      const mountNode = document.createElement('div');
      mountNode.className = 'w-full h-full';
      playerContainerRef.current.appendChild(mountNode);

      const player = new window.YT.Player(mountNode, {
        videoId: activeTrack.videoId,
        playerVars: {
          autoplay: 0,
          playsinline: 1,
          controls: 0,
          modestbranding: 1,
          rel: 0,
          iv_load_policy: 3,
          fs: 0,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            setPlayerReady(true);
            e.target.setVolume(volume);
            if (isMuted) {
              e.target.mute();
            } else {
              e.target.unMute();
            }
            const d = e.target.getDuration();
            if (d > 0) setDuration(d);

            if (pendingPlayRef.current) {
              pendingPlayRef.current = false;
              e.target.playVideo();
            }
          },
          onStateChange: (e) => {
            if (cancelled || !window.YT) return;
            const state = e.data;
            if (state === window.YT.PlayerState.PLAYING) {
              bgResumeAttemptsRef.current = 0;
              userWantsPlayingRef.current = true;
              setIsPlaying(true);
              const d = e.target.getDuration();
              if (d > 0) setDuration(d);
              const historyKey = `${activeTrack.videoId}:${getTodayDayKey()}`;
              if (!recordedRef.current.has(historyKey)) {
                recordedRef.current.add(historyKey);
                onTrackPlayed(activeTrack);
              }
            } else if (state === window.YT.PlayerState.PAUSED) {
              if (
                typeof document !== 'undefined' &&
                document.hidden &&
                userWantsPlayingRef.current &&
                bgResumeAttemptsRef.current < 2
              ) {
                bgResumeAttemptsRef.current += 1;
                backgroundKeepAlive.ensureAudioAnchorPlaying();
                window.setTimeout(() => {
                  if (!cancelled && userWantsPlayingRef.current && playerRef.current) {
                    try {
                      playerRef.current.playVideo();
                    } catch {
                      setIsPlaying(false);
                    }
                  }
                }, 180);
                return;
              }
              setIsPlaying(false);
            } else if (state === window.YT.PlayerState.ENDED) {
              setIsPlaying(false);
              if (autoAdvanceSettingRef.current && activeIndex + 1 < tracks.length) {
                scrollToIndex(activeIndex + 1, true);
              } else {
                userWantsPlayingRef.current = false;
              }
            }
          },
          onError: () => {
            if (cancelled) return;
            setIsPlaying(false);
            // If this track was downloaded into RECO Pro, fall back to offline IndexedDB audio cleanly
            getOfflineAudioUrl(activeTrack.videoId)
              .then((cached) => {
                if (cancelled) return;
                if (cached) {
                  pendingPlayRef.current = true;
                  setPlayerMounted(false);
                  setOfflineAudioUrl(cached.url);
                  setUsingOfflineAudio(true);
                  onNotify('Playing offline from RECO Pro Downloads');
                } else if (activeIndex + 1 < tracks.length) {
                  onNotify('Skipping unavailable video…');
                  window.setTimeout(() => {
                    if (!cancelled) scrollToIndex(activeIndex + 1, true);
                  }, 700);
                }
              })
              .catch(() => {
                if (!cancelled && activeIndex + 1 < tracks.length) {
                  onNotify('Skipping unavailable video…');
                  window.setTimeout(() => {
                    if (!cancelled) scrollToIndex(activeIndex + 1, true);
                  }, 700);
                }
              });
          },
        },
      });

      playerRef.current = player;

      pollId = window.setInterval(() => {
        if (!playerRef.current) return;
        try {
          const cur = playerRef.current.getCurrentTime();
          const dur = playerRef.current.getDuration();
          if (Number.isFinite(cur)) setCurrentTime(cur);
          if (Number.isFinite(dur) && dur > 0) setDuration(dur);
        } catch {
          // ignore
        }
      }, 500);
    };

    mountPlayer();

    return () => {
      cancelled = true;
      if (pollId !== null) window.clearInterval(pollId);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
    // Re-init only when active track or mount trigger changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrack?.videoId, playerMounted, isUploadedTrack, usingOfflineAudio]);

  // Handle HTML5 Audio playback for uploaded local audio tracks & offline downloaded tracks
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !activeAudioSrc) return;
    audio.volume = Math.min(Math.max(volume / 100, 0), 1);
    audio.muted = isMuted;
    if (pendingPlayRef.current) {
      pendingPlayRef.current = false;
      audio.play().catch(() => {
        setIsPlaying(false);
      });
    }
    return () => {
      audio.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrack?.videoId, activeAudioSrc]);

  const handleTogglePlayPause = useCallback(() => {
    if (!activeTrack) return;

    if (useHtmlAudio) {
      const audio = audioRef.current;
      if (!audio) return;
      if (audio.paused) {
        userWantsPlayingRef.current = true;
        bgResumeAttemptsRef.current = 0;
        backgroundKeepAlive.primeFromUserGesture();
        audio.play().catch(() => {
          userWantsPlayingRef.current = false;
          onNotify('Tap again to start audio playback');
        });
      } else {
        userWantsPlayingRef.current = false;
        audio.pause();
      }
      return;
    }

    if (wantsOfflineFirst && !offlineAudioUrl) {
      // Offline audio blob is still loading from IndexedDB
      pendingPlayRef.current = true;
      userWantsPlayingRef.current = true;
      backgroundKeepAlive.primeFromUserGesture();
      return;
    }

    // Mount YouTube player lazily on first user Play tap
    if (!playerMounted) {
      pendingPlayRef.current = true;
      userWantsPlayingRef.current = true;
      backgroundKeepAlive.primeFromUserGesture();
      setPlayerMounted(true);
      return;
    }

    const p = playerRef.current;
    if (!p || !playerReady) {
      pendingPlayRef.current = true;
      userWantsPlayingRef.current = true;
      backgroundKeepAlive.primeFromUserGesture();
      return;
    }

    if (isPlaying) {
      userWantsPlayingRef.current = false;
      p.pauseVideo();
      setIsPlaying(false);
    } else {
      userWantsPlayingRef.current = true;
      bgResumeAttemptsRef.current = 0;
      backgroundKeepAlive.primeFromUserGesture();
      p.playVideo();
      setIsPlaying(true);
    }
  }, [activeTrack, useHtmlAudio, wantsOfflineFirst, offlineAudioUrl, playerMounted, playerReady, isPlaying, onNotify]);

  // Selective Video Viewing Toggle Button
  const handleToggleVideoView = useCallback(() => {
    if (!activeTrack || isUploadedTrack || usingOfflineAudio) return;

    if (!videoVisible) {
      setVideoVisible(true);
      if (!playerMounted) {
        pendingPlayRef.current = true;
        setPlayerMounted(true);
      } else if (playerRef.current && playerReady && !isPlaying) {
        playerRef.current.playVideo();
      }
      if (settings.dataSaver) {
        onNotify('Video enabled for this track (Data Saver active)');
      }
    } else {
      setVideoVisible(false);
    }
  }, [activeTrack, isUploadedTrack, usingOfflineAudio, videoVisible, playerMounted, playerReady, isPlaying, settings.dataSaver, onNotify]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);

    if (useHtmlAudio && audioRef.current) {
      audioRef.current.muted = nextMuted;
      if (!nextMuted && volume === 0) {
        setVolume(75);
        audioRef.current.volume = 0.75;
      }
      return;
    }

    const p = playerRef.current;
    if (p) {
      if (nextMuted) {
        p.mute();
      } else {
        p.unMute();
        p.setVolume(volume > 0 ? volume : 75);
        if (volume === 0) setVolume(75);
      }
    }
  }, [isMuted, useHtmlAudio, volume]);

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    if (useHtmlAudio && audioRef.current) {
      audioRef.current.volume = val / 100;
      audioRef.current.muted = val === 0;
      setIsMuted(val === 0);
      return;
    }
    const p = playerRef.current;
    if (val === 0) {
      setIsMuted(true);
      p?.mute();
    } else {
      setIsMuted(false);
      p?.unMute();
      p?.setVolume(val);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sec = Number(e.target.value);
    setCurrentTime(sec);
    if (useHtmlAudio && audioRef.current) {
      audioRef.current.currentTime = sec;
    } else {
      playerRef.current?.seekTo(sec, true);
    }
  };

  const handleSeekBy = useCallback(
    (deltaSec: number) => {
      if (!activeTrack) return;
      let cur = currentTime;
      let dur = duration;

      if (useHtmlAudio && audioRef.current) {
        if (Number.isFinite(audioRef.current.currentTime)) cur = audioRef.current.currentTime;
        if (Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
          dur = audioRef.current.duration;
        }
        const target = Math.max(0, dur > 0 ? Math.min(dur, cur + deltaSec) : cur + deltaSec);
        audioRef.current.currentTime = target;
        setCurrentTime(target);
        return;
      }

      if (!playerMounted) {
        pendingPlayRef.current = true;
        setPlayerMounted(true);
        return;
      }

      const p = playerRef.current;
      if (p) {
        try {
          const liveCur = p.getCurrentTime();
          const liveDur = p.getDuration();
          if (Number.isFinite(liveCur)) cur = liveCur;
          if (Number.isFinite(liveDur) && liveDur > 0) dur = liveDur;
        } catch {
          // fallback to tracked state
        }
        const target = Math.max(0, dur > 0 ? Math.min(dur, cur + deltaSec) : cur + deltaSec);
        try {
          p.seekTo(target, true);
        } catch {
          // ignore if player still initializing
        }
        setCurrentTime(target);
      }
    },
    [activeTrack, currentTime, duration, useHtmlAudio, playerMounted]
  );

  // Keyboard navigation shortcuts (ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Space, M, V) — active only on Home feed
  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeekBy(-10);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeekBy(10);
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlayPause();
      } else if (e.key === 'm' || e.key === 'M') {
        handleToggleMute();
      } else if (e.key === 'v' || e.key === 'V') {
        handleToggleVideoView();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, activeIndex, scrollToIndex, handleSeekBy, handleTogglePlayPause, handleToggleMute, handleToggleVideoView]);

  const showMiniPlayer =
    !isVisible &&
    !suppressMiniPlayer &&
    Boolean(activeTrack) &&
    tracks.length > 0 &&
    (isPlaying || playerMounted || currentTime > 0);

  useEffect(() => {
    onMiniPlayerVisibleChange?.(showMiniPlayer);
  }, [showMiniPlayer, onMiniPlayerVisibleChange]);

  // Keep background audio anchor, wake-lock, and involuntary-pause recovery active when minimized
  useEffect(() => {
    if (isPlaying && !suspendMediaSession) {
      backgroundKeepAlive.acquire('feed_playback');
      return () => backgroundKeepAlive.release('feed_playback');
    }
    backgroundKeepAlive.release('feed_playback');
    return undefined;
  }, [isPlaying, suspendMediaSession]);

  useEffect(() => {
    if (typeof document === 'undefined' || suspendMediaSession) return undefined;
    let resumeTimer: number | null = null;
    const onVisibility = () => {
      bgResumeAttemptsRef.current = 0;
      if (document.visibilityState === 'hidden' && userWantsPlayingRef.current) {
        backgroundKeepAlive.ensureAudioAnchorPlaying();
        resumeTimer = window.setTimeout(() => {
          if (!userWantsPlayingRef.current || suspendMediaSession) return;
          if (useHtmlAudio && audioRef.current && audioRef.current.paused) {
            audioRef.current.play().catch(() => {});
          } else if (!useHtmlAudio && playerRef.current) {
            try {
              const st = playerRef.current.getPlayerState?.();
              if (typeof window.YT !== 'undefined' && st === window.YT.PlayerState.PAUSED) {
                playerRef.current.playVideo();
              }
            } catch {
              // ignore if player unavailable
            }
          }
        }, 350);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (resumeTimer !== null) window.clearTimeout(resumeTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [useHtmlAudio, suspendMediaSession]);

  // Full OS Media Session notification & lock-screen controls (Play, Pause, ±10s Seek, Next/Prev)
  useEffect(() => {
    if (suspendMediaSession || !activeTrack) return;
    const seekAbsolute = (targetSec: number) => {
      const clamped = Math.max(0, duration > 0 ? Math.min(duration, targetSec) : targetSec);
      setCurrentTime(clamped);
      if (useHtmlAudio && audioRef.current) {
        audioRef.current.currentTime = clamped;
      } else {
        playerRef.current?.seekTo(clamped, true);
      }
    };
    backgroundKeepAlive.updateMediaSession({
      title: activeTrack.title,
      artist: activeTrack.artist || 'RECO Pro',
      album: feedTitle || 'RECO Pro',
      artworkUrl: activeTrack.thumbnail,
      playbackState: isPlaying ? 'playing' : 'paused',
      onPlay: () => {
        userWantsPlayingRef.current = true;
        backgroundKeepAlive.ensureAudioAnchorPlaying();
        if (!isPlaying) handleTogglePlayPause();
      },
      onPause: () => {
        userWantsPlayingRef.current = false;
        if (isPlaying) handleTogglePlayPause();
      },
      onStop: () => {
        userWantsPlayingRef.current = false;
        if (isPlaying) handleTogglePlayPause();
      },
      onNextTrack: () => scrollToIndex(activeIndex + 1, isPlaying || userWantsPlayingRef.current),
      onPreviousTrack: () => scrollToIndex(activeIndex - 1, isPlaying || userWantsPlayingRef.current),
      onSeekBackward: (offset) => handleSeekBy(-(offset ?? 10)),
      onSeekForward: (offset) => handleSeekBy(offset ?? 10),
      onSeekTo: seekAbsolute,
    });
  }, [
    suspendMediaSession,
    activeTrack,
    feedTitle,
    isPlaying,
    activeIndex,
    duration,
    useHtmlAudio,
    handleTogglePlayPause,
    handleSeekBy,
    scrollToIndex,
  ]);

  // Sync live timeline progress to OS media notification scrubber
  useEffect(() => {
    if (suspendMediaSession || !activeTrack || duration <= 0) return;
    backgroundKeepAlive.updatePositionState(currentTime, duration, 1);
  }, [suspendMediaSession, activeTrack, currentTime, duration]);

  if (loading && tracks.length === 0) {
    if (!isVisible) return null;
    return (
      <div className="h-[calc(100dvh-7rem)] flex items-center justify-center bg-[#0A0A0C] text-zinc-300">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 rounded-full border-2 border-white/15 border-t-[#FF3B5C] animate-spin mx-auto" />
          <p className="text-sm font-medium text-zinc-200">
            Personalizing your vertical music feed…
          </p>
        </div>
      </div>
    );
  }

  if (!loading && tracks.length === 0) {
    if (!isVisible) return null;
    return (
      <div className="h-[calc(100dvh-7rem)] flex items-center justify-center px-6 text-center">
        <div className="max-w-sm space-y-4">
          <h2 className="font-display text-xl font-bold text-[#111114] dark:text-white">
            No tracks loaded yet
          </h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Tap below to regenerate a fresh vertical discovery feed from YouTube.
          </p>
          <button
            type="button"
            onClick={onRegenerate}
            className="px-5 py-2.5 rounded-xl bg-[#FF3B5C] text-white text-sm font-medium hover:bg-[#e82d4d] transition-colors"
          >
            Generate Fresh Mix
          </button>
        </div>
      </div>
    );
  }

  const presetLabels: Record<UserSettings['audioPreset'], string> = {
    studio: 'Studio Flat',
    vinyl: 'Warm Vinyl',
    bass: 'Deep Bass',
    vocal: 'Vocal Clarity',
  };

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <>
      <div
        aria-hidden={!isVisible}
        className={
          isVisible
            ? 'relative h-[calc(100dvh-7rem)] w-full overflow-hidden bg-[#0A0A0C] flex'
            : 'fixed top-14 left-0 right-0 h-[calc(100dvh-7rem)] overflow-hidden bg-[#0A0A0C] flex opacity-0 pointer-events-none z-0'
        }
      >
        {/* Ambient Blurred Backdrop (disabled when Data Saver is active) */}
        {activeTrack && !settings.dataSaver && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <img
              src={activeTrack.thumbnail}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover scale-110 blur-3xl opacity-25 transition-opacity duration-500"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/40 to-black/80" />
          </div>
        )}

        {/* Hidden HTML5 Audio element for uploaded local audio tracks & offline downloaded songs */}
        {activeTrack && activeAudioSrc && (
          <audio
            ref={audioRef}
            src={activeAudioSrc}
            playsInline
            onPlay={() => {
              bgResumeAttemptsRef.current = 0;
              userWantsPlayingRef.current = true;
              setIsPlaying(true);
              const historyKey = `${activeTrack.videoId}:${getTodayDayKey()}`;
              if (!recordedRef.current.has(historyKey)) {
                recordedRef.current.add(historyKey);
                onTrackPlayed(activeTrack);
              }
            }}
            onPause={() => {
              if (
                typeof document !== 'undefined' &&
                document.hidden &&
                userWantsPlayingRef.current &&
                bgResumeAttemptsRef.current < 2
              ) {
                bgResumeAttemptsRef.current += 1;
                backgroundKeepAlive.ensureAudioAnchorPlaying();
                window.setTimeout(() => {
                  if (userWantsPlayingRef.current && audioRef.current && audioRef.current.paused) {
                    audioRef.current.play().catch(() => setIsPlaying(false));
                  }
                }, 150);
                return;
              }
              setIsPlaying(false);
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
            onEnded={() => {
              setIsPlaying(false);
              if (autoAdvanceSettingRef.current && activeIndex + 1 < tracks.length) {
                scrollToIndex(activeIndex + 1, true);
              } else {
                userWantsPlayingRef.current = false;
              }
            }}
          />
        )}

      {/* Main Vertical Scrolling Video / Audio Feed */}
      <div
        ref={containerRef}
        className="relative z-10 flex-1 h-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
      >
        {tracks.map((track, idx) => {
          const isActive = idx === activeIndex;
          const isLiked = likedIds.has(track.videoId);
          const isSaved = savedIds.has(track.videoId);
          const isDownloaded = downloadedIds.has(track.videoId);
          const isDownloading = downloadingIds.has(track.videoId);
          const commentCount = (commentsByVideo[track.videoId] || []).length;
          const displayLikes = (track.likeCount || 1200) + (isLiked ? 1 : 0);
          const trackIsUpload = Boolean((track.isUploaded || track.isCutout) && track.audioUrl);
          const trackIsOfflineNow = isActive && usingOfflineAudio;
          const showingVideoNow = isActive && videoVisible && !trackIsUpload && !trackIsOfflineNow;

          return (
            <section
              key={`${track.videoId}-${idx}`}
              ref={(el) => {
                slideRefs.current[idx] = el as HTMLDivElement | null;
              }}
              data-slide-index={idx}
              className="relative h-full w-full snap-start snap-always flex items-center justify-center lg:py-4 lg:px-6"
            >
              {/* Player Stage Frame */}
              <div className="relative w-full h-full lg:max-w-[820px] lg:rounded-2xl overflow-hidden bg-[#101014] lg:border lg:border-white/10 lg:shadow-2xl flex items-center justify-center">
                {/* Underlying YouTube IFrame Player (only mounted when played/video enabled; visually revealed only when videoVisible is true) */}
                {isActive && !trackIsUpload && !trackIsOfflineNow && playerMounted && (
                  <div
                    ref={playerContainerRef}
                    className={`absolute inset-0 w-full h-full [&>iframe]:w-full [&>iframe]:h-full transition-opacity duration-300 ${
                      showingVideoNow ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'
                    }`}
                  />
                )}

                {/* Audio-First Editorial Artwork Poster Stage (shown whenever video viewing is OFF) */}
                <div
                  className={`absolute inset-0 w-full h-full transition-opacity duration-300 ${
                    showingVideoNow ? 'opacity-0 pointer-events-none' : 'opacity-100 z-10'
                  }`}
                >
                  <TrackThumbnail
                    src={track.thumbnail}
                    alt={track.title}
                    className={`w-full h-full object-cover ${
                      settings.dataSaver ? 'opacity-70' : 'opacity-45 scale-105 blur-md'
                    }`}
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-[#0A0A0C]/65 to-black/92" />

                  {/* Centered Album Artwork Card */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center px-16 pb-20 pointer-events-none">
                    <div className="relative w-52 h-52 sm:w-64 sm:h-64 rounded-2xl overflow-hidden shadow-2xl border border-white/15 bg-[#16161B]">
                      <TrackThumbnail
                        src={track.thumbnail}
                        alt={track.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="mt-4 text-xs text-white/65 tracking-wide">
                      {isActive && isPlaying
                        ? trackIsOfflineNow
                          ? 'Playing offline from RECO Pro Downloads'
                          : trackIsUpload
                            ? track.isCutout
                              ? 'Playing Cutout Music · Vocals removed'
                              : 'Playing local audio'
                            : 'Playing audio · Tap Show Video to watch'
                        : trackIsOfflineNow
                          ? 'Offline ready · Tap play to listen without internet'
                          : 'Paused · Tap play to listen'}
                    </p>
                  </div>
                </div>

                {/* Clickable Center Transport Overlay: -10s | Play / Pause | +10s */}
                {isActive && (
                  <div
                    onClick={handleTogglePlayPause}
                    className="absolute left-0 right-16 sm:right-20 top-16 bottom-44 z-20 flex items-center justify-center group cursor-pointer"
                  >
                    <div
                      className={`flex items-center gap-5 sm:gap-7 transition-all duration-150 ${
                        isPlaying && showingVideoNow
                          ? 'opacity-0 group-hover:opacity-100 scale-95 group-hover:scale-100'
                          : 'opacity-100'
                      }`}
                    >
                      {/* Rewind 10 seconds */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSeekBy(-10);
                        }}
                        aria-label="Rewind 10 seconds"
                        title="Back 10 seconds"
                        className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-black/60 hover:bg-black/80 active:scale-90 backdrop-blur-md border border-white/25 text-white flex flex-col items-center justify-center transition-all shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span className="text-[10px] font-mono font-bold leading-none mt-0.5">10s</span>
                      </button>

                      {/* Center Play / Pause */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleTogglePlayPause();
                        }}
                        aria-label={isPlaying ? 'Pause playback' : 'Play track'}
                        className={`w-16 h-16 rounded-full bg-black/65 backdrop-blur-md border border-white/25 text-white flex items-center justify-center transition-all duration-150 active:scale-95 shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                          isPlaying
                            ? 'hover:bg-black/80'
                            : 'hover:bg-[#FF3B5C] hover:border-[#FF3B5C]'
                        }`}
                      >
                        {isPlaying ? (
                          <Pause className="w-7 h-7" />
                        ) : (
                          <Play className="w-7 h-7 ml-0.5 fill-current" />
                        )}
                      </button>

                      {/* Forward 10 seconds */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSeekBy(10);
                        }}
                        aria-label="Forward 10 seconds"
                        title="Forward 10 seconds"
                        className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-black/60 hover:bg-black/80 active:scale-90 backdrop-blur-md border border-white/25 text-white flex flex-col items-center justify-center transition-all shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                      >
                        <RotateCw className="w-4 h-4" />
                        <span className="text-[10px] font-mono font-bold leading-none mt-0.5">10s</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Top Context Strip + Tune Feed + Selective Video Viewing Toggle Button */}
                <div className="absolute top-0 inset-x-0 z-30 px-4 py-3.5 bg-gradient-to-b from-black/80 via-black/35 to-transparent flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 text-xs text-white/85 min-w-0">
                    <span className="font-medium truncate">{feedTitle}</span>
                    <span aria-hidden="true" className="text-white/45">·</span>
                    <span className="font-mono tabular-nums text-white/70 shrink-0">
                      {idx + 1} / {tracks.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isActive && (
                      <button
                        type="button"
                        onClick={onOpenFeedSetup}
                        aria-label="Open Home Feed Setup"
                        className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border border-white/20 bg-black/55 hover:bg-black/75 text-white backdrop-blur-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Tune Feed</span>
                      </button>
                    )}

                    {/* Selective Video Viewing Toggle */}
                    {isActive && !trackIsUpload && !trackIsOfflineNow && (
                      <button
                        type="button"
                        onClick={handleToggleVideoView}
                        aria-pressed={videoVisible}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-1.5 border backdrop-blur-md transition-colors whitespace-nowrap shrink-0 ${
                          videoVisible
                            ? 'bg-[#FF3B5C] text-white border-[#FF3B5C] hover:bg-[#e82d4d]'
                            : 'bg-black/55 text-white border-white/20 hover:bg-black/75'
                        }`}
                      >
                        {videoVisible ? (
                          <>
                            <VideoOff className="w-3.5 h-3.5" />
                            <span>Hide Video</span>
                          </>
                        ) : (
                          <>
                            <Video className="w-3.5 h-3.5" />
                            <span>Show Video</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Bottom Measured Scrim + Track Details + Timeline Scrubber */}
                <div className="absolute bottom-0 inset-x-0 z-20 pl-3.5 pr-[4.75rem] sm:pl-6 sm:pr-24 pb-4 pt-14 bg-gradient-to-t from-black/92 via-black/55 to-transparent">
                  {track.matchReason && (
                    <p className="text-[11px] font-medium text-[#FF6B85] mb-1 truncate">
                      {track.matchReason}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => onArtistClick(track.artist)}
                    className="text-xs sm:text-sm font-semibold text-white/90 hover:text-[#FF3B5C] transition-colors text-left truncate max-w-full block"
                  >
                    {track.artist}
                  </button>
                  <h2 className="font-display text-lg sm:text-2xl font-bold text-white leading-snug line-clamp-2 mt-0.5">
                    {track.title}
                  </h2>

                  {/* Clean unboxed metadata separated by typographic middots */}
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-white/70 mt-1.5">
                    {track.viewCount && (
                      <span className="font-mono tabular-nums">{track.viewCount} views</span>
                    )}
                    {track.duration && (
                      <>
                        {track.viewCount && <span aria-hidden="true">·</span>}
                        <span className="font-mono tabular-nums">{track.duration}</span>
                      </>
                    )}
                    {track.language && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{track.language}</span>
                      </>
                    )}
                    {track.genre && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{track.genre}</span>
                      </>
                    )}
                    {settings.studioPro && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300">Studio Pro ({presetLabels[settings.audioPreset]})</span>
                      </>
                    )}
                  </div>

                  {/* Real Playback Progress Scrubber */}
                  {isActive && (
                    <div className="mt-3 flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleTogglePlayPause}
                        aria-label={isPlaying ? 'Pause' : 'Play'}
                        className="w-9 h-9 flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
                      >
                        {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                      </button>
                      <span className="font-mono tabular-nums text-[11px] text-white/75 w-9 shrink-0">
                        {formatSeconds(currentTime)}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={duration > 0 ? duration : 100}
                        value={duration > 0 ? Math.min(currentTime, duration) : 0}
                        onChange={handleSeek}
                        aria-label="Track playback position"
                        className="reco-slider flex-1"
                      />
                      <span className="font-mono tabular-nums text-[11px] text-white/60 w-9 text-right shrink-0">
                        {duration > 0 ? formatSeconds(duration) : track.duration || '—'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Right-Hand Action Column Overlay (bounded below top strip so buttons never collide) */}
                <div className="absolute right-2.5 sm:right-4 top-16 bottom-4 z-30 flex flex-col items-center justify-end gap-1.5 overflow-y-auto no-scrollbar pointer-events-auto">
                  {/* Previous / Next Track Controls */}
                  <div className="flex flex-col items-center bg-black/50 backdrop-blur-md rounded-2xl border border-white/10 p-0.5 mb-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => scrollToIndex(idx - 1)}
                      aria-label="Previous track"
                      className="w-10 h-10 flex items-center justify-center rounded-xl text-white hover:bg-white/15 disabled:opacity-30 transition-colors"
                    >
                      <ChevronUp className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx >= tracks.length - 1}
                      onClick={() => scrollToIndex(idx + 1)}
                      aria-label="Next track"
                      className="w-10 h-10 flex items-center justify-center rounded-xl text-white hover:bg-white/15 disabled:opacity-30 transition-colors"
                    >
                      <ChevronDown className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Like */}
                  <button
                    type="button"
                    onClick={() => onToggleLike(track)}
                    aria-label={isLiked ? 'Unlike track' : 'Like track'}
                    className="flex flex-col items-center justify-center min-w-[46px] min-h-[46px] rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 text-white hover:bg-black/65 transition-colors px-1.5 py-1.5"
                  >
                    <Heart
                      className={`w-5 h-5 transition-transform duration-150 ${
                        isLiked ? 'fill-[#FF3B5C] text-[#FF3B5C] scale-110' : 'text-white'
                      }`}
                    />
                    <span className="text-[10px] font-mono tabular-nums text-white/85 mt-0.5">
                      {formatCompactNumber(displayLikes)}
                    </span>
                  </button>

                  {/* Comment */}
                  <button
                    type="button"
                    onClick={() => onOpenComments(track)}
                    aria-label="Open comments"
                    className="flex flex-col items-center justify-center min-w-[46px] min-h-[46px] rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 text-white hover:bg-black/65 transition-colors px-1.5 py-1.5"
                  >
                    <MessageCircle className="w-5 h-5" />
                    <span className="text-[10px] font-mono tabular-nums text-white/85 mt-0.5">
                      {commentCount}
                    </span>
                  </button>

                  {/* Save + Add to Playlist */}
                  <button
                    type="button"
                    onClick={() => onToggleSave(track)}
                    aria-label={isSaved ? 'Remove from saved library' : 'Save track'}
                    className="flex flex-col items-center justify-center min-w-[46px] min-h-[46px] rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 text-white hover:bg-black/65 transition-colors px-1.5 py-1.5"
                  >
                    <Bookmark
                      className={`w-5 h-5 ${isSaved ? 'fill-amber-400 text-amber-400' : 'text-white'}`}
                    />
                    <span className="text-[10px] text-white/80 mt-0.5">{isSaved ? 'Saved' : 'Save'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenPlaylistPicker(track)}
                    aria-label="Add to playlist"
                    title="Add to playlist"
                    className="flex flex-col items-center justify-center min-w-[46px] min-h-[46px] rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 text-white hover:bg-black/65 transition-colors px-1.5 py-1.5"
                  >
                    <ListPlus className="w-5 h-5" />
                    <span className="text-[10px] text-white/80 mt-0.5">Playlist</span>
                  </button>

                  {/* Share */}
                  <button
                    type="button"
                    onClick={() => onOpenShare(track)}
                    aria-label="Share track to phone apps"
                    title="Share to phone apps"
                    className="flex flex-col items-center justify-center min-w-[46px] min-h-[46px] rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 text-white hover:bg-black/65 transition-colors px-1.5 py-1.5"
                  >
                    <Share2 className="w-5 h-5" />
                    <span className="text-[10px] text-white/80 mt-0.5">Share</span>
                  </button>

                  {/* Offline Download into RECO Pro App */}
                  <button
                    type="button"
                    disabled={isDownloading}
                    onClick={() => {
                      void onDownloadTrack(track);
                    }}
                    aria-label={
                      isDownloading
                        ? `Downloading ${track.title} to RECO Pro`
                        : isDownloaded
                          ? `${track.title} downloaded for offline listening`
                          : `Download ${track.title} for offline listening in RECO Pro`
                    }
                    title={
                      isDownloading
                        ? 'Downloading to RECO Pro…'
                        : isDownloaded
                          ? 'Stored in Library · Downloads (available offline)'
                          : 'Download song inside RECO Pro for offline listening'
                    }
                    className={`flex flex-col items-center justify-center min-w-[46px] min-h-[46px] rounded-2xl backdrop-blur-md border transition-colors px-1.5 py-1.5 disabled:opacity-70 ${
                      isDownloaded
                        ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/30'
                        : 'bg-black/45 border-white/10 text-white hover:bg-black/65'
                    }`}
                  >
                    {isDownloading ? (
                      <Loader2 className="w-5 h-5 animate-spin text-[#FF3B5C]" />
                    ) : isDownloaded ? (
                      <Check className="w-5 h-5 text-emerald-400" />
                    ) : (
                      <Download className="w-5 h-5" />
                    )}
                    <span className="text-[10px] text-white/80 mt-0.5">
                      {isDownloading ? 'Saving' : isDownloaded ? 'Offline' : 'Get'}
                    </span>
                  </button>

                  {/* Volume Control with interactive slider popover */}
                  <div className="relative">
                    {showVolumePopover && isActive && (
                      <div className="absolute right-13 bottom-0 p-3 rounded-2xl bg-[#141418]/95 backdrop-blur-md border border-white/15 flex items-center gap-3 shadow-xl">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={isMuted ? 0 : volume}
                          onChange={(e) => handleVolumeChange(Number(e.target.value))}
                          aria-label="Volume level"
                          className="reco-slider w-24"
                        />
                        <span className="font-mono tabular-nums text-xs text-white w-8 text-right">
                          {isMuted ? 0 : volume}%
                        </span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (showVolumePopover) {
                          handleToggleMute();
                        } else {
                          setShowVolumePopover(true);
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setShowVolumePopover((v) => !v);
                      }}
                      aria-label="Volume control"
                      title="Click to open volume slider, click again to mute"
                      className="flex items-center justify-center w-11 h-11 rounded-2xl bg-black/45 backdrop-blur-md border border-white/10 text-white hover:bg-black/65 transition-colors"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="w-5 h-5 text-[#FF3B5C]" />
                      ) : (
                        <Volume2 className="w-5 h-5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </section>
          );
        })}

        {loadingMore && (
          <div className="py-6 flex items-center justify-center text-xs text-zinc-400">
            Loading more tracks…
          </div>
        )}
      </div>

      {/* Desktop Right-Side Queue Rail */}
      <aside className="hidden xl:flex relative z-10 w-84 h-full flex-col border-l border-white/[0.08] bg-[#0D0D10]/90 backdrop-blur-md">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-sm font-bold text-white truncate">Up Next</h3>
            <p className="text-xs text-zinc-400 truncate mt-0.5">{feedTitle}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenFeedSetup}
              title="Configure Home feed signals"
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Setup</span>
            </button>
            <button
              type="button"
              onClick={onRegenerate}
              title="Regenerate fresh session mix"
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Mix</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {tracks.map((t, i) => {
            const active = i === activeIndex;
            return (
              <button
                key={`q-${t.videoId}-${i}`}
                type="button"
                onClick={() => scrollToIndex(i)}
                className={`w-full p-2.5 rounded-xl flex items-center gap-3 text-left transition-colors ${
                  active ? 'bg-white/[0.1] text-white' : 'text-zinc-300 hover:bg-white/[0.05]'
                }`}
              >
                <div className="relative w-12 h-9 rounded-lg overflow-hidden shrink-0">
                  <TrackThumbnail src={t.thumbnail} alt={t.title} className="w-full h-full object-cover" />
                  {active && (
                    <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                      <Play className="w-3.5 h-3.5 text-[#FF3B5C] fill-[#FF3B5C]" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className={`text-xs font-semibold truncate ${active ? 'text-[#FF3B5C]' : 'text-white'}`}>
                    {t.title}
                  </p>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {t.artist}
                    {t.language ? ` · ${t.language}` : ''}
                    {t.duration ? ` · ${t.duration}` : ''}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </aside>
      </div>

      {/* Persistent Background Now-Playing Mini-Bar when browsing Explore, Artists, Library, or Profile */}
      {showMiniPlayer && activeTrack && (
        <div className="fixed bottom-14 inset-x-0 z-30 px-3 sm:px-6 pb-2 pointer-events-none">
          <div className="max-w-2xl mx-auto pointer-events-auto relative rounded-2xl overflow-hidden bg-white/95 dark:bg-[#141418]/95 backdrop-blur-md border border-black/[0.1] dark:border-white/[0.12] shadow-xl">
            <div className="h-[2px] w-full bg-black/[0.06] dark:bg-white/[0.08]">
              <div
                className="h-full bg-[#FF3B5C] transition-[width] duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="px-3 py-2 flex items-center gap-3">
              <button
                type="button"
                onClick={onReturnHome}
                className="flex items-center gap-3 min-w-0 flex-1 text-left group focus-visible:outline-none"
                aria-label={`Return to Home player for ${activeTrack.title}`}
              >
                <div className="w-10 h-10 rounded-xl overflow-hidden bg-zinc-900 shrink-0">
                  <TrackThumbnail
                    src={activeTrack.thumbnail}
                    alt={activeTrack.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-semibold text-[#111114] dark:text-white truncate group-hover:text-[#FF3B5C] transition-colors">
                    {activeTrack.title}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {activeTrack.artist}
                    {duration > 0 ? ` · ${formatSeconds(currentTime)} / ${formatSeconds(duration)}` : ''}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  aria-label={isPlaying ? 'Pause music' : 'Play music'}
                  className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white transition-colors"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5 fill-current" />}
                </button>
                <button
                  type="button"
                  disabled={activeIndex >= tracks.length - 1}
                  onClick={() => scrollToIndex(activeIndex + 1, isPlaying)}
                  aria-label="Next track"
                  className="w-10 h-10 flex items-center justify-center rounded-xl text-zinc-700 dark:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30 transition-colors"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
