import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  MessageCircle,
  Music2,
  Pause,
  Phone,
  Play,
  Radio,
  UserMinus,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../lib/api';
import { formatLastSeen } from '../lib/clientCache';
import type { SocialUserProfile, Track } from '../types';
import { ArtistAvatar } from './ArtistAvatar';
import { formatClipTime, resolveStatusEndSec } from './StatusClipModal';
import { TrackThumbnail } from './TrackThumbnail';

interface FriendProfileViewProps {
  user: SocialUserProfile;
  defaultVolume: number;
  suspendStatusPlayback?: boolean;
  onBack: () => void;
  onToggleFriend: (targetScopeKey: string, action: 'add' | 'remove') => Promise<void>;
  onOpenDm: (user: SocialUserProfile) => void;
  onStartVoiceCall: (user: SocialUserProfile) => void;
  onStartVideoCall: (user: SocialUserProfile) => void;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, title: string) => void;
  onSelectArtist: (artistName: string) => void;
  onPauseOtherPlayback: () => void;
  onNotify: (msg: string) => void;
}

export function FriendProfileView({
  user,
  defaultVolume,
  suspendStatusPlayback = false,
  onBack,
  onToggleFriend,
  onOpenDm,
  onStartVoiceCall,
  onStartVideoCall,
  onPlayTrackInFeed,
  onSelectArtist,
  onPauseOtherPlayback,
  onNotify,
}: FriendProfileViewProps) {
  const [friendBusy, setFriendBusy] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [songBioOpen, setSongBioOpen] = useState(true);
  const [artistsOpen, setArtistsOpen] = useState(false);

  // Status Sync Preview Player (streams user's active songStatus or first songBio track for a full 1 minute)
  const effectiveStatus = useMemo(() => {
    if (user.songStatus?.track?.videoId) {
      return {
        track: user.songStatus.track,
        startSec: user.songStatus.startSec,
        endSec: resolveStatusEndSec(
          user.songStatus.startSec,
          user.songStatus.endSec,
          user.songStatus.track.duration
        ),
        label: user.songStatus.label,
      };
    }
    if (user.songBioTracks && user.songBioTracks.length > 0) {
      const bioTrack = user.songBioTracks[0];
      return {
        track: bioTrack,
        startSec: 0,
        endSec: resolveStatusEndSec(0, 60, bioTrack.duration),
        label: 'Song Bio Status',
      };
    }
    return null;
  }, [user.songStatus, user.songBioTracks]);

  const [isPlayingStatus, setIsPlayingStatus] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusElapsedSec, setStatusElapsedSec] = useState(0);
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const statusRef = useRef(effectiveStatus);
  statusRef.current = effectiveStatus;
  const volRef = useRef(defaultVolume);
  volRef.current = defaultVolume;
  const pauseOtherRef = useRef(onPauseOtherPlayback);
  pauseOtherRef.current = onPauseOtherPlayback;

  const isUploadedStatus = Boolean(
    effectiveStatus?.track.isUploaded && effectiveStatus?.track.audioUrl
  );

  // Auto-stream friend's status song when viewing their profile (suspended during active voice/video calls)
  useEffect(() => {
    setIsPlayingStatus(false);
    if (!effectiveStatus || suspendStatusPlayback) {
      setStatusLoading(false);
      return;
    }

    pauseOtherRef.current();

    if (isUploadedStatus && effectiveStatus.track.audioUrl) {
      const audio = audioRef.current;
      if (!audio) return;
      setStatusLoading(true);
      audio.volume = Math.max(0.1, Math.min(1, (volRef.current || 80) / 100));
      audio.currentTime = effectiveStatus.startSec;
      void audio
        .play()
        .then(() => {
          setIsPlayingStatus(true);
          setStatusLoading(false);
        })
        .catch(() => {
          setIsPlayingStatus(false);
          setStatusLoading(false);
        });
      return () => {
        try {
          audio.pause();
        } catch {
          // ignore
        }
      };
    }

    let cancelled = false;
    setStatusLoading(true);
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

      ytPlayerRef.current = new window.YT.Player(mountNode, {
        videoId: effectiveStatus.track.videoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          start: Math.floor(effectiveStatus.startSec),
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            try {
              pauseOtherRef.current();
              e.target.unMute();
              e.target.setVolume(Math.max(10, Math.min(100, volRef.current || 80)));
              e.target.seekTo(effectiveStatus.startSec, true);
              e.target.playVideo();
            } catch {
              setStatusLoading(false);
            }
          },
          onStateChange: (e) => {
            if (cancelled || !window.YT?.PlayerState) return;
            if (e.data === window.YT.PlayerState.PLAYING) {
              setIsPlayingStatus(true);
              setStatusLoading(false);
            } else if (e.data === window.YT.PlayerState.PAUSED) {
              setIsPlayingStatus(false);
              setStatusLoading(false);
            } else if (e.data === window.YT.PlayerState.ENDED && statusRef.current) {
              try {
                e.target.seekTo(statusRef.current.startSec, true);
                e.target.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onError: () => {
            if (!cancelled) {
              setIsPlayingStatus(false);
              setStatusLoading(false);
            }
          },
        },
      });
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
      setIsPlayingStatus(false);
    };
  }, [
    effectiveStatus?.track.videoId,
    effectiveStatus?.startSec,
    effectiveStatus?.endSec,
    isUploadedStatus,
    suspendStatusPlayback,
  ]);

  // Loop 1-minute status highlight seamlessly & track progress
  useEffect(() => {
    if (!effectiveStatus || !isPlayingStatus) return;
    const timer = window.setInterval(() => {
      const st = statusRef.current;
      if (!st) return;
      if (isUploadedStatus && audioRef.current) {
        const cur = audioRef.current.currentTime;
        if (cur >= st.endSec || audioRef.current.ended) {
          audioRef.current.currentTime = st.startSec;
          void audioRef.current.play().catch(() => null);
          setStatusElapsedSec(0);
        } else {
          setStatusElapsedSec(Math.max(0, cur - st.startSec));
        }
      } else if (ytPlayerRef.current?.getCurrentTime) {
        try {
          const cur = ytPlayerRef.current.getCurrentTime();
          if (Number.isFinite(cur)) {
            if (cur >= st.endSec) {
              ytPlayerRef.current.seekTo(st.startSec, true);
              setStatusElapsedSec(0);
            } else {
              setStatusElapsedSec(Math.max(0, cur - st.startSec));
            }
          }
        } catch {
          // ignore
        }
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [effectiveStatus, isPlayingStatus, isUploadedStatus]);

  const handleTogglePreview = () => {
    if (!effectiveStatus) return;
    if (isPlayingStatus) {
      setIsPlayingStatus(false);
      if (isUploadedStatus && audioRef.current) {
        audioRef.current.pause();
      } else if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.pauseVideo();
        } catch {
          // ignore
        }
      }
      return;
    }

    pauseOtherRef.current();
    if (isUploadedStatus && audioRef.current) {
      const audio = audioRef.current;
      if (audio.currentTime < effectiveStatus.startSec || audio.currentTime >= effectiveStatus.endSec) {
        audio.currentTime = effectiveStatus.startSec;
      }
      void audio.play().then(() => setIsPlayingStatus(true)).catch(() => setIsPlayingStatus(false));
    } else if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.unMute();
        ytPlayerRef.current.setVolume(Math.max(10, Math.min(100, volRef.current || 80)));
        ytPlayerRef.current.playVideo();
        setIsPlayingStatus(true);
      } catch {
        // ignore
      }
    }
  };

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(user.publicId);
      setCopiedId(true);
      onNotify(`Copied ID: ${user.publicId}`);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      onNotify(`User ID: ${user.publicId}`);
    }
  };

  const handleFriendAction = async () => {
    if (friendBusy) return;
    setFriendBusy(true);
    try {
      await onToggleFriend(user.scopeKey, user.isFriend ? 'remove' : 'add');
    } finally {
      setFriendBusy(false);
    }
  };

  const visualizerSpokes = useMemo(
    () =>
      Array.from({ length: 24 }, (_, idx) => ({
        angle: idx * 15,
        delay: `${((idx % 6) * 0.11).toFixed(2)}s`,
        height: idx % 3 === 0 ? 11 : idx % 2 === 0 ? 8 : 6,
      })),
    []
  );

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-20 space-y-5">
      {/* Hidden audio engine for friend's status sync preview */}
      <div
        ref={ytHostRef}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none overflow-hidden"
      />
      {isUploadedStatus && effectiveStatus?.track.audioUrl && (
        <audio ref={audioRef} src={effectiveStatus.track.audioUrl} preload="auto" className="hidden" />
      )}

      {/* Top Back Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-sm font-medium text-[#111114] dark:text-white inline-flex items-center gap-2 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Chat</span>
        </button>
        {user.online ? (
          <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Online</span>
          </span>
        ) : (
          <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            {formatLastSeen(user.lastSeenAt)}
          </span>
        )}
      </div>

      {/* Friend Profile Card with Persistent Status Sync Visualizer Ring */}
      <section className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start gap-5">
          {/* Avatar + Animated Status Ring (Click to Pause/Resume Preview) */}
          <div className="relative w-28 h-28 flex items-center justify-center shrink-0 self-center sm:self-start">
            {effectiveStatus && (
              <>
                {isPlayingStatus && (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full border-2 border-[#FF3B5C]/55 reco-status-ripple pointer-events-none"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute -inset-1 rounded-full bg-gradient-to-tr from-[#FF3B5C]/35 via-[#FF7A45]/30 to-[#A855F7]/35 blur-md reco-status-halo pointer-events-none"
                    />
                  </>
                )}
                <svg
                  viewBox="0 0 128 128"
                  aria-hidden="true"
                  className={`absolute -inset-1.5 w-[calc(100%+12px)] h-[calc(100%+12px)] pointer-events-none transition-opacity ${
                    isPlayingStatus ? 'opacity-100' : 'opacity-45'
                  }`}
                >
                  <defs>
                    <linearGradient id="friendStatusSpectrumGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#FF3B5C" />
                      <stop offset="50%" stopColor="#FF7A45" />
                      <stop offset="100%" stopColor="#A855F7" />
                    </linearGradient>
                  </defs>
                  {visualizerSpokes.map((spoke) => (
                    <g key={spoke.angle} transform={`rotate(${spoke.angle} 64 64)`}>
                      <rect
                        x="62.5"
                        y={12 - spoke.height}
                        width="3"
                        height={spoke.height}
                        rx="1.5"
                        fill="url(#friendStatusSpectrumGrad)"
                        className={isPlayingStatus ? 'reco-radial-spoke' : ''}
                        style={
                          isPlayingStatus
                            ? { animationDelay: spoke.delay, transformOrigin: '64px 12px' }
                            : undefined
                        }
                      />
                    </g>
                  ))}
                </svg>
                <span
                  aria-hidden="true"
                  className={`absolute inset-1 rounded-full p-[3.5px] bg-[conic-gradient(from_0deg,#FF3B5C,#FF7A45,#A855F7,#38BDF8,#FF3B5C)] pointer-events-none ${
                    isPlayingStatus ? 'reco-status-ring-spin' : 'opacity-80'
                  }`}
                >
                  <span className="block w-full h-full rounded-full bg-white dark:bg-[#141418]" />
                </span>
              </>
            )}

            <button
              type="button"
              onClick={effectiveStatus ? handleTogglePreview : undefined}
              disabled={!effectiveStatus}
              aria-label={
                effectiveStatus
                  ? isPlayingStatus
                    ? `Pause ${user.displayName}'s status song`
                    : `Play ${user.displayName}'s status song`
                  : user.displayName
              }
              className={`relative z-10 w-24 h-24 rounded-full overflow-hidden ${
                effectiveStatus
                  ? 'cursor-pointer ring-2 ring-white dark:ring-[#141418]'
                  : 'cursor-default ring-2 ring-black/10 dark:ring-white/15'
              }`}
            >
              <img
                src={user.avatarUrl}
                alt={user.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </button>

            {user.online && (
              <span
                aria-label="Online"
                className="absolute top-1.5 right-1.5 z-20 w-4 h-4 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#141418]"
              />
            )}

            {effectiveStatus && (
              <button
                type="button"
                onClick={handleTogglePreview}
                aria-label={isPlayingStatus ? 'Pause status preview' : 'Play status preview'}
                className="absolute bottom-1 right-1 z-20 w-8 h-8 rounded-full bg-gradient-to-tr from-[#FF3B5C] to-[#A855F7] text-white shadow-md ring-2 ring-white dark:ring-[#141418] flex items-center justify-center"
              >
                {statusLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isPlayingStatus ? (
                  <Pause className="w-3.5 h-3.5 fill-white" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                )}
              </button>
            )}
          </div>

          {/* Identity & Bio */}
          <div className="flex-1 min-w-0 text-center sm:text-left">
            <h1 className="font-display text-2xl font-bold text-[#111114] dark:text-white truncate">
              {user.displayName}
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {user.handle}
            </p>

            {/* Unique User ID Chip */}
            <div className="mt-2.5 flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <button
                type="button"
                onClick={() => void handleCopyId()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-xs transition-colors"
              >
                <span className="text-zinc-500 dark:text-zinc-400 font-medium">ID:</span>
                <span className="font-mono font-bold text-[#111114] dark:text-white">
                  {user.publicId}
                </span>
                {copiedId ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </button>
            </div>

            {/* Active Status Song Strip (1-Minute Highlight Playback) */}
            {effectiveStatus && (() => {
              const spanSec = Math.max(1, effectiveStatus.endSec - effectiveStatus.startSec);
              const pct = isPlayingStatus ? Math.min(100, (statusElapsedSec / spanSec) * 100) : 0;
              return (
                <button
                  type="button"
                  onClick={handleTogglePreview}
                  className="mt-3 w-full sm:w-auto max-w-md px-3 py-2 rounded-xl bg-gradient-to-r from-[#FF3B5C]/[0.09] to-[#A855F7]/[0.1] border border-[#FF3B5C]/25 text-left transition-colors hover:border-[#FF3B5C]/45 space-y-1.5"
                >
                  <div className="flex items-center gap-2.5">
                    <Radio className="w-4 h-4 text-[#FF3B5C] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                        {effectiveStatus.track.title} · {effectiveStatus.track.artist}
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {effectiveStatus.label} ({formatClipTime(effectiveStatus.startSec)}–
                        {formatClipTime(effectiveStatus.endSec)}) ·{' '}
                        {isPlayingStatus
                          ? `${formatClipTime(statusElapsedSec)} / ${formatClipTime(spanSec)} · Tap to pause`
                          : 'Paused · Tap to play'}
                      </p>
                    </div>
                  </div>
                  <div className="h-1 w-full rounded-full bg-black/[0.08] dark:bg-white/[0.12] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#FF3B5C] via-[#FF7A45] to-[#A855F7] transition-[width] duration-200"
                      style={{ width: `${isPlayingStatus ? Math.max(4, pct) : 0}%` }}
                    />
                  </div>
                </button>
              );
            })()}

            {/* Custom Bio */}
            <p className="mt-3 text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
              {user.bio?.trim() || 'Music lover on RECO Pro.'}
            </p>
          </div>
        </div>

        {/* Action Buttons: Add/Remove Friend, Message (1-on-1 SMS), Direct Voice Call */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
          <button
            type="button"
            disabled={friendBusy}
            onClick={() => void handleFriendAction()}
            className={`flex-1 sm:flex-none min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
              user.isFriend
                ? 'bg-black/[0.06] dark:bg-white/[0.1] hover:bg-red-500/15 hover:text-[#FF3B5C] text-[#111114] dark:text-white'
                : 'bg-[#FF3B5C] hover:bg-[#e82d4d] text-white'
            }`}
          >
            {user.isFriend ? (
              <>
                <UserMinus className="w-4 h-4" />
                <span>{friendBusy ? 'Updating…' : 'Remove Friend'}</span>
              </>
            ) : (
              <>
                <UserPlus className="w-4 h-4" />
                <span>{friendBusy ? 'Adding…' : 'Add Friend'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onOpenDm(user)}
            className="flex-1 sm:flex-none min-h-[44px] px-5 py-2 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] hover:opacity-90 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-opacity"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Message</span>
          </button>

          <button
            type="button"
            disabled={!user.online}
            onClick={() => onStartVoiceCall(user)}
            title={
              user.online
                ? `Start live voice call with ${user.displayName}`
                : 'Voice calling is available when this friend is Online'
            }
            className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
              user.online
                ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                : 'bg-black/[0.04] dark:bg-white/[0.06] text-zinc-400 cursor-not-allowed'
            }`}
          >
            <Phone className="w-4 h-4" />
            <span>{user.online ? 'Voice Call' : 'Offline'}</span>
          </button>

          <button
            type="button"
            disabled={!user.online}
            onClick={() => onStartVideoCall(user)}
            title={
              user.online
                ? `Start live video call with ${user.displayName}`
                : 'Video calling is available when this friend is Online'
            }
            className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
              user.online
                ? 'bg-indigo-500 hover:bg-indigo-600 text-white'
                : 'bg-black/[0.04] dark:bg-white/[0.06] text-zinc-400 cursor-not-allowed'
            }`}
          >
            <Video className="w-4 h-4" />
            <span>Video Call</span>
          </button>
        </div>
      </section>

      {/* Accordion 1: Song Bio Showcase */}
      <section className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] overflow-hidden">
        <button
          type="button"
          onClick={() => setSongBioOpen((v) => !v)}
          aria-expanded={songBioOpen}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Music2 className="w-5 h-5 text-[#FF3B5C] shrink-0" />
            <span className="font-display text-base font-bold text-[#111114] dark:text-white">
              Song Bio
            </span>
            <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              ({user.songBioTracks.length})
            </span>
          </div>
          <ChevronDown
            className={`w-5 h-5 text-zinc-500 transition-transform duration-200 ${
              songBioOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {songBioOpen && (
          <div className="px-5 pb-5 pt-1 border-t border-black/[0.06] dark:border-white/[0.06]">
            {user.songBioTracks.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4 text-center">
                No songs pinned to Song Bio yet.
              </p>
            ) : (
              <div className="space-y-2 mt-3">
                {user.songBioTracks.map((track, idx) => (
                  <button
                    key={`friend-bio-${track.videoId}`}
                    type="button"
                    onClick={() =>
                      onPlayTrackInFeed(user.songBioTracks, idx, `${user.displayName}'s Song Bio`)
                    }
                    className="w-full p-2.5 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] flex items-center gap-3 text-left transition-colors"
                  >
                    <TrackThumbnail
                      src={track.thumbnail}
                      alt={track.title}
                      className="w-11 h-11 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                        {track.title}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                        {track.artist}
                      </p>
                    </div>
                    <span className="w-9 h-9 rounded-full bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center shrink-0">
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Accordion 2: Following Artists Grid */}
      <section className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] overflow-hidden">
        <button
          type="button"
          onClick={() => setArtistsOpen((v) => !v)}
          aria-expanded={artistsOpen}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Users className="w-5 h-5 text-[#FF3B5C] shrink-0" />
            <span className="font-display text-base font-bold text-[#111114] dark:text-white">
              Following Artists
            </span>
            <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              ({user.followedArtists.length})
            </span>
          </div>
          <ChevronDown
            className={`w-5 h-5 text-zinc-500 transition-transform duration-200 ${
              artistsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {artistsOpen && (
          <div className="px-5 pb-5 pt-3 border-t border-black/[0.06] dark:border-white/[0.06]">
            {user.followedArtists.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 py-4 text-center">
                Not following any artists yet.
              </p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                {user.followedArtists.map((artist) => (
                  <button
                    key={artist.id || artist.name}
                    type="button"
                    onClick={() => onSelectArtist(artist.name)}
                    className="p-3 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] flex flex-col items-center text-center transition-colors"
                  >
                    <div className="w-14 h-14 rounded-full overflow-hidden ring-1 ring-black/10 dark:ring-white/15 shrink-0">
                      <ArtistAvatar
                        name={artist.name}
                        avatarUrl={artist.avatarUrl}
                        sampleVideoId={artist.sampleVideoId}
                        accentHex={artist.accentHex}
                        size="sm"
                      />
                    </div>
                    <p className="text-xs font-semibold text-[#111114] dark:text-white mt-2 truncate max-w-full">
                      {artist.name}
                    </p>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate max-w-full">
                      {artist.genre}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
