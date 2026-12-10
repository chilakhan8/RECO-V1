import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Disc3,
  Edit3,
  Hand,
  Headphones,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Mic,
  MicOff,
  Music2,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  ShieldCheck,
  SkipForward,
  Sparkles,
  SwitchCamera,
  User,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { backgroundKeepAlive } from '../lib/backgroundKeepAlive';
import {
  fetchRoomRecommendationsApi,
  fetchTrendingReelsApi,
  loadYouTubeIframeApi,
  parseTrackDurationSeconds,
  type YTPlayerInstance,
} from '../lib/api';
import type {
  LiveRoomState,
  RoomNowPlaying,
  RoomParticipant,
  SocialUserProfile,
  TimeOfDaySlot,
  Track,
} from '../types';
import { TrackThumbnail } from './TrackThumbnail';

export interface RoomWebRtcSignalEvent {
  roomId: string;
  fromScopeKey: string;
  signal: unknown;
}

interface LiveRoomViewProps {
  room: LiveRoomState;
  friends: SocialUserProfile[];
  myScopeKey: string;
  myAvatarUrl: string;
  activeTimeOfDay?: TimeOfDaySlot;
  onExitRoom: () => void;
  onCloseRoom: () => void;
  onPlayNow: (roomId: string, track: Track) => void;
  onQueueTrack: (roomId: string, track: Track) => void;
  onTogglePlayback: (roomId: string) => void;
  onSeekTrack: (roomId: string, positionSec: number, durationSec?: number) => void;
  onNextTrack: (roomId: string) => void;
  onChangeVolume: (roomId: string, volume: number) => void;
  onSendRoomSms: (roomId: string, text: string) => void;
  onRenameRoom?: (roomId: string, name: string) => void;
  onUpdateMicState: (roomId: string, micMuted: boolean, isSpeaking: boolean) => void;
  onRaiseHand: (roomId: string, raised: boolean) => void;
  onToggleSpeakerPermission: (roomId: string, targetScopeKey: string, allowed?: boolean) => void;
  onToggleVoiceSelectionMode: (roomId: string, hostSelectionVoice: boolean) => void;
  onUpdateMediaState: (
    roomId: string,
    media: { videoEnabled?: boolean; screenSharing?: boolean }
  ) => void;
  onSendRoomSignal: (roomId: string, toScopeKey: string, signal: unknown) => void;
  onRegisterSignalListener: (fn: ((ev: RoomWebRtcSignalEvent) => void) | null) => void;
  onToggleDjPermission: (roomId: string, targetScopeKey: string) => void;
  onHostMuteUser: (roomId: string, targetScopeKey: string, muted: boolean) => void;
  onSendRoomInvite: (roomId: string, targetScopeKey: string) => Promise<boolean>;
  onKickUser: (roomId: string, targetScopeKey: string) => void;
  onBlockUser: (roomId: string, targetScopeKey: string) => void;
  onViewParticipantProfile: (scopeKey: string) => void;
  onPauseFeedPlayback: () => void;
  onNotify: (msg: string) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function formatMsgTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function formatTrackSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  }
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function computeServerTrackPos(np: RoomNowPlaying | null): number {
  if (!np) return 0;
  const basePos = typeof np.positionSec === 'number' ? np.positionSec : 0;
  const refMs = typeof np.updatedAtMs === 'number' ? np.updatedAtMs : np.startedAtMs;
  if (np.paused) return Math.max(0, basePos);
  return Math.max(0, basePos + (Date.now() - refMs) / 1000);
}

function buildFallbackAudioUrl(track: Track): string {
  if (track.isUploaded && track.audioUrl) return track.audioUrl;
  const sp = new URLSearchParams({
    videoId: track.videoId,
    title: track.title,
    artist: track.artist,
  });
  return `/api/offline/audio?${sp.toString()}`;
}

function RoomVideoTile({
  participant,
  stream,
  isSelf,
  isActiveDj,
  isSpeaking,
  mirrorSelf,
  compact = false,
  onClick,
}: {
  participant: RoomParticipant;
  stream?: MediaStream | null;
  isSelf: boolean;
  isActiveDj: boolean;
  isSpeaking: boolean;
  mirrorSelf: boolean;
  compact?: boolean;
  onClick?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasLiveVideo = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
  );

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = hasLiveVideo && stream ? stream : null;
    }
  }, [stream, hasLiveVideo]);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative rounded-2xl overflow-hidden bg-[#101016] text-left group transition-all border ${
        compact ? 'w-24 h-24 shrink-0' : 'aspect-square sm:aspect-[4/3] w-full'
      } ${
        isSpeaking
          ? 'border-emerald-400 ring-2 ring-emerald-400/70'
          : isActiveDj
            ? 'border-[#FF3B5C] ring-2 ring-[#FF3B5C]/50'
            : 'border-white/10 hover:border-white/25'
      } ${isSelf ? 'cursor-default' : 'cursor-pointer'}`}
    >
      {hasLiveVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${mirrorSelf ? 'scale-x-[-1]' : ''}`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[#1B1B24] to-[#111117] p-2">
          <img
            src={participant.avatarUrl}
            alt={participant.displayName}
            referrerPolicy="no-referrer"
            className={`${
              compact ? 'w-11 h-11' : 'w-14 h-14 sm:w-16 sm:h-16'
            } rounded-full object-cover ring-2 ${
              isSpeaking ? 'ring-emerald-400' : 'ring-white/20'
            }`}
          />
        </div>
      )}

      {/* Top indicators: Host Crown / DJ / Hand Raised */}
      <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
        <div className="flex items-center gap-1">
          {participant.isHost && (
            <span className="w-5 h-5 rounded-full bg-amber-400 text-[#111114] flex items-center justify-center shadow">
              <Crown className="w-3 h-3" />
            </span>
          )}
          {isActiveDj && !compact && (
            <span className="px-1.5 py-0.5 rounded-md bg-[#FF3B5C] text-white text-[9px] font-bold">
              DJ
            </span>
          )}
        </div>
        {participant.handRaised && (
          <span
            title="Hand Raised"
            className="w-6 h-6 rounded-full bg-amber-400 text-[#111114] flex items-center justify-center shadow"
          >
            <Hand className="w-3.5 h-3.5" />
          </span>
        )}
      </div>

      {/* Bottom name + mic indicator */}
      <div className="absolute inset-x-0 bottom-0 px-2 py-1.5 bg-gradient-to-t from-black/85 via-black/45 to-transparent flex items-center justify-between gap-1">
        <span className="text-[10px] sm:text-[11px] font-semibold text-white truncate">
          {isSelf ? `${participant.displayName} (You)` : participant.displayName}
        </span>
        <span
          className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
            participant.hostMuted
              ? 'bg-[#FF3B5C] text-white'
              : participant.micMuted
                ? 'bg-black/60 text-zinc-300'
                : 'bg-emerald-500 text-white'
          }`}
        >
          {participant.micMuted || participant.hostMuted ? (
            <MicOff className="w-2.5 h-2.5" />
          ) : (
            <Mic className="w-2.5 h-2.5" />
          )}
        </span>
      </div>
    </button>
  );
}

export function LiveRoomView({
  room,
  friends,
  myScopeKey,
  activeTimeOfDay,
  onExitRoom,
  onCloseRoom,
  onPlayNow,
  onQueueTrack,
  onTogglePlayback,
  onSeekTrack,
  onNextTrack,
  onChangeVolume,
  onSendRoomSms,
  onRenameRoom,
  onUpdateMicState,
  onRaiseHand,
  onToggleSpeakerPermission,
  onToggleVoiceSelectionMode,
  onUpdateMediaState,
  onSendRoomSignal,
  onRegisterSignalListener,
  onToggleDjPermission,
  onHostMuteUser,
  onSendRoomInvite,
  onKickUser,
  onBlockUser,
  onViewParticipantProfile,
  onPauseFeedPlayback,
  onNotify,
}: LiveRoomViewProps) {
  const isHost = room.hostScopeKey === myScopeKey;
  const meParticipant = room.participants.find((p) => p.scopeKey === myScopeKey);
  const isHostMuted = Boolean(meParticipant?.hostMuted);
  const canSpeak = Boolean(meParticipant?.canSpeak ?? (isHost || !room.hostSelectionVoice));
  const myHandRaised = Boolean(meParticipant?.handRaised);
  const canControlPlayback = Boolean(meParticipant?.canControlPlayback || isHost);
  const canControlVolume = isHost || room.activeDjScopeKey === myScopeKey;

  const [copiedRoomId, setCopiedRoomId] = useState(false);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [selectedParticipant, setSelectedParticipant] = useState<RoomParticipant | null>(null);

  // Editable Room Name (Host inline rename)
  const [editingRoomName, setEditingRoomName] = useState(false);
  const [roomNameDraft, setRoomNameDraft] = useState(room.name);
  useEffect(() => {
    if (!editingRoomName) {
      setRoomNameDraft(room.name);
    }
  }, [room.name, editingRoomName]);

  // Song Bar Drawer (Trending Instagram Reel Songs Search & Refresh)
  const [songDrawerOpen, setSongDrawerOpen] = useState(false);
  const [reelsQuery, setReelsQuery] = useState('');
  const [reelsSeed, setReelsSeed] = useState(() => `reels-${Date.now()}`);
  const [reelsTracks, setReelsTracks] = useState<Track[]>([]);
  const [reelsLoading, setReelsLoading] = useState(false);

  // Video Call Stage & Auto-Shuffling 6-Stream Spotlight
  const [videoModeOverride, setVideoModeOverride] = useState(false);
  const [localCameraOn, setLocalCameraOn] = useState(false);
  const [roomFacingMode, setRoomFacingMode] = useState<'user' | 'environment'>('user');
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [remoteMediaStreams, setRemoteMediaStreams] = useState<Record<string, MediaStream>>({});
  const [shuffleTick, setShuffleTick] = useState(0);

  // Zero-latency Master Volume Slider state
  const [localVolume, setLocalVolume] = useState<number>(room.masterVolume);
  const isDraggingVolumeRef = useRef(false);
  const volumeThrottleTimerRef = useRef<number | null>(null);
  const pendingVolumeRef = useRef<number | null>(null);

  // Invite Friends Modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteSearch, setInviteSearch] = useState('');
  const [sendingInviteTo, setSendingInviteTo] = useState<string | null>(null);
  const [invitedKeys, setInvitedKeys] = useState<Set<string>>(() => new Set());

  // Live audio controls
  const [micMuted, setMicMuted] = useState(true);
  const [incomingMuted, setIncomingMuted] = useState(false);
  const incomingMutedRef = useRef(incomingMuted);
  incomingMutedRef.current = incomingMuted;

  // Resilient synchronized room music state
  const [useFallbackAudio, setUseFallbackAudio] = useState(false);
  const [audioStatus, setAudioStatus] = useState<
    'idle' | 'loading' | 'playing' | 'paused' | 'autoplay_blocked' | 'error'
  >('idle');
  const [audioRetrySeq, setAudioRetrySeq] = useState(0);

  // Live Room Track Timeline state (current time + duration + drag guard)
  const [trackCurrentTime, setTrackCurrentTime] = useState(0);
  const [trackDuration, setTrackDuration] = useState(0);
  const isDraggingTimelineRef = useRef(false);
  const lastAppliedSeekSeqRef = useRef<number>(-1);

  // Detect whether room is currently showing Video Call Layout vs Voice Call 5-per-row Layout
  const hasAnyVideoParticipant = useMemo(
    () =>
      localCameraOn ||
      room.participants.some((p) => p.videoEnabled) ||
      Object.values(remoteMediaStreams).some((s) =>
        s.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
      ),
    [localCameraOn, room.participants, remoteMediaStreams]
  );
  const isVideoLayout = room.videoEnabled && (videoModeOverride || hasAnyVideoParticipant);

  // Auto-shuffle spotlight grid every 8s when there are > 6 participants in Video Call mode
  useEffect(() => {
    if (!isVideoLayout || room.participants.length <= 6) return;
    const timer = window.setInterval(() => {
      setShuffleTick((t) => t + 1);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [isVideoLayout, room.participants.length]);

  // Dynamic 6-Stream Spotlight Grid (prioritizing active speakers + live video, auto-shuffling overflow)
  const { spotlightVideoParticipants, sideBlockParticipants } = useMemo(() => {
    const scored = [...room.participants].sort((a, b) => {
      const aSpeaking = a.isSpeaking && !a.micMuted ? 100 : 0;
      const bSpeaking = b.isSpeaking && !b.micMuted ? 100 : 0;
      const aVideo = a.videoEnabled || (a.scopeKey === myScopeKey && localCameraOn) ? 50 : 0;
      const bVideo = b.videoEnabled || (b.scopeKey === myScopeKey && localCameraOn) ? 50 : 0;
      const aHost = a.isHost ? 20 : 0;
      const bHost = b.isHost ? 20 : 0;
      const diff = bSpeaking + bVideo + bHost - (aSpeaking + aVideo + aHost);
      if (diff !== 0) return diff;
      // Rotate tie-breaker smoothly across shuffleTick for non-speaking participants
      const aIdx = (room.participants.indexOf(a) + shuffleTick) % Math.max(1, room.participants.length);
      const bIdx = (room.participants.indexOf(b) + shuffleTick) % Math.max(1, room.participants.length);
      return aIdx - bIdx;
    });
    return {
      spotlightVideoParticipants: scored.slice(0, 6),
      sideBlockParticipants: scored.slice(6),
    };
  }, [room.participants, myScopeKey, localCameraOn, shuffleTick]);

  const raisedHandParticipants = useMemo(
    () => room.participants.filter((p) => p.handRaised && !p.isHost),
    [room.participants]
  );

  // Load Trending Instagram Reel Songs for the clickable Song Bar
  const loadTrendingReels = useCallback(
    async (query: string, seed: string) => {
      setReelsLoading(true);
      try {
        const res = await fetchTrendingReelsApi(query.trim() || undefined, seed, 24);
        setReelsTracks(res.tracks || []);
      } catch {
        try {
          const fallback = await fetchRoomRecommendationsApi(room.roomId, activeTimeOfDay);
          setReelsTracks(fallback.tracks || []);
        } catch {
          setReelsTracks([]);
        }
      } finally {
        setReelsLoading(false);
      }
    },
    [room.roomId, activeTimeOfDay]
  );

  useEffect(() => {
    void loadTrendingReels('', reelsSeed);
  }, [room.roomId]);

  // Room SMS composer
  const [smsDraft, setSmsDraft] = useState('');
  const smsEndRef = useRef<HTMLDivElement | null>(null);

  // Synchronized Room Music Engine (YouTube IFrame + resilient HTML5 Audio fallback)
  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const htmlAudioRef = useRef<HTMLAudioElement | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const canControlPlaybackRef = useRef(canControlPlayback);
  canControlPlaybackRef.current = canControlPlayback;
  const pauseFeedRef = useRef(onPauseFeedPlayback);
  pauseFeedRef.current = onPauseFeedPlayback;
  const nextTrackRef = useRef(onNextTrack);
  nextTrackRef.current = onNextTrack;

  // Room Voice & Video WebRTC mesh + local streams
  const localMicStreamRef = useRef<MediaStream | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const lastSpeakingRef = useRef(false);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());

  // Sync external volume updates only when the local user is NOT actively dragging the slider
  useEffect(() => {
    if (!isDraggingVolumeRef.current) {
      setLocalVolume(room.masterVolume);
    }
  }, [room.masterVolume]);

  // Scroll Room SMS to latest message
  useEffect(() => {
    smsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room.messages.length]);

  /* ---------------- Synchronized Room Music Playback (with Automatic Fallback) ---------------- */
  const nowPlayingTrack = room.nowPlaying?.track || null;
  const nowPlayingStartedAt = room.nowPlaying?.startedAtMs || 0;
  const isNowPlayingPaused = Boolean(room.nowPlaying?.paused);
  const isUploadedTrack = Boolean(nowPlayingTrack?.isUploaded && nowPlayingTrack?.audioUrl);
  const shouldUseHtmlAudio = isUploadedTrack || useFallbackAudio;
  const fallbackAudioSrc = useMemo(
    () => (nowPlayingTrack ? buildFallbackAudioUrl(nowPlayingTrack) : ''),
    [nowPlayingTrack?.videoId, nowPlayingTrack?.audioUrl, nowPlayingTrack?.title, nowPlayingTrack?.artist]
  );

  // Reset fallback preference & initialize timeline whenever a fresh track begins
  useEffect(() => {
    setUseFallbackAudio(false);
    setAudioStatus(nowPlayingTrack ? 'loading' : 'idle');
    isDraggingTimelineRef.current = false;
    lastAppliedSeekSeqRef.current = roomRef.current.nowPlaying?.seekSeq ?? 0;
    const parsedDur = parseTrackDurationSeconds(nowPlayingTrack?.duration) ?? 0;
    setTrackDuration(parsedDur);
    setTrackCurrentTime(computeServerTrackPos(roomRef.current.nowPlaying));
  }, [nowPlayingTrack?.videoId, nowPlayingStartedAt, nowPlayingTrack?.duration]);

  useEffect(() => {
    if (!nowPlayingTrack) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      if (htmlAudioRef.current) {
        htmlAudioRef.current.pause();
      }
      setAudioStatus('idle');
      setTrackCurrentTime(0);
      setTrackDuration(0);
      return;
    }

    pauseFeedRef.current();

    const elapsedSec = Math.floor(computeServerTrackPos(roomRef.current.nowPlaying));

    if (shouldUseHtmlAudio) {
      // Tear down YT iframe if switching to direct audio stream fallback
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
      const audio = htmlAudioRef.current;
      if (!audio) return;
      setAudioStatus('loading');
      audio.volume = Math.max(0, Math.min(1, roomRef.current.masterVolume / 100));
      audio.load();
      if (!roomRef.current.nowPlaying?.paused) {
        void audio
          .play()
          .then(() => {
            if (elapsedSec > 2 && Number.isFinite(audio.duration) && elapsedSec < audio.duration - 2) {
              try {
                audio.currentTime = elapsedSec;
              } catch {
                // ignore seek race
              }
            }
            setAudioStatus('playing');
          })
          .catch((err: unknown) => {
            const name = (err as { name?: string })?.name || '';
            if (name === 'NotAllowedError') {
              setAudioStatus('autoplay_blocked');
            } else {
              setAudioStatus('error');
            }
          });
      } else {
        audio.pause();
        setAudioStatus('paused');
      }
      return;
    }

    // Primary engine: YouTube IFrame API with stall watchdog + automatic fallback on embed error
    let cancelled = false;
    let startedPlaying = false;
    setAudioStatus('loading');

    const stallTimer = window.setTimeout(() => {
      if (cancelled || startedPlaying || roomRef.current.nowPlaying?.paused) return;
      try {
        const state = ytPlayerRef.current?.getPlayerState?.();
        if (state === window.YT?.PlayerState?.PLAYING) {
          startedPlaying = true;
          setAudioStatus('playing');
          return;
        }
        if (state === window.YT?.PlayerState?.UNSTARTED || state === window.YT?.PlayerState?.CUED) {
          setAudioStatus('autoplay_blocked');
          return;
        }
      } catch {
        // fall through to fallback
      }
      setUseFallbackAudio(true);
    }, 6500);

    loadYouTubeIframeApi()
      .then(() => {
        if (cancelled || !ytHostRef.current || !window.YT?.Player) return;
        if (ytPlayerRef.current) {
          try {
            ytPlayerRef.current.destroy();
          } catch {
            // ignore
          }
          ytPlayerRef.current = null;
        }
        const node = document.createElement('div');
        ytHostRef.current.innerHTML = '';
        ytHostRef.current.appendChild(node);

        ytPlayerRef.current = new window.YT.Player(node, {
          videoId: nowPlayingTrack.videoId,
          playerVars: {
            autoplay: roomRef.current.nowPlaying?.paused ? 0 : 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            start: elapsedSec > 3 ? elapsedSec : 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (cancelled) return;
              try {
                e.target.unMute();
                e.target.setVolume(Math.max(0, Math.min(100, roomRef.current.masterVolume)));
                if (roomRef.current.nowPlaying?.paused) {
                  e.target.pauseVideo();
                  setAudioStatus('paused');
                } else {
                  e.target.playVideo();
                }
              } catch {
                setUseFallbackAudio(true);
              }
            },
            onStateChange: (e) => {
              if (cancelled || !window.YT?.PlayerState) return;
              if (e.data === window.YT.PlayerState.PLAYING) {
                startedPlaying = true;
                setAudioStatus('playing');
              } else if (e.data === window.YT.PlayerState.PAUSED) {
                setAudioStatus('paused');
              } else if (e.data === window.YT.PlayerState.ENDED && canControlPlaybackRef.current) {
                nextTrackRef.current(roomRef.current.roomId);
              }
            },
            onError: () => {
              if (!cancelled) {
                // Seamlessly fall back to direct server-resolved audio stream instead of failing!
                setUseFallbackAudio(true);
              }
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) setUseFallbackAudio(true);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(stallTimer);
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        ytPlayerRef.current = null;
      }
    };
  }, [nowPlayingTrack?.videoId, nowPlayingStartedAt, shouldUseHtmlAudio, audioRetrySeq]);

  // Poll live timeline progress smoothly while a track is active in the room
  useEffect(() => {
    if (!nowPlayingTrack) return;
    const interval = window.setInterval(() => {
      if (isDraggingTimelineRef.current) return;
      if (shouldUseHtmlAudio && htmlAudioRef.current) {
        const audio = htmlAudioRef.current;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setTrackDuration(audio.duration);
        }
        if (Number.isFinite(audio.currentTime)) {
          setTrackCurrentTime(audio.currentTime);
        }
        return;
      }
      if (ytPlayerRef.current) {
        try {
          const cur = ytPlayerRef.current.getCurrentTime();
          const dur = ytPlayerRef.current.getDuration();
          if (Number.isFinite(dur) && dur > 0) {
            setTrackDuration(dur);
          }
          if (Number.isFinite(cur) && cur >= 0) {
            setTrackCurrentTime(cur);
            return;
          }
        } catch {
          // fallback to authoritative clock
        }
      }
      const fallbackPos = computeServerTrackPos(roomRef.current.nowPlaying);
      setTrackCurrentTime(fallbackPos);
    }, 300);
    return () => window.clearInterval(interval);
  }, [nowPlayingTrack?.videoId, shouldUseHtmlAudio]);

  // Apply authoritative room seek updates from Host / DJ without reloading the player
  const nowPlayingSeekSeq = room.nowPlaying?.seekSeq ?? 0;
  useEffect(() => {
    if (!nowPlayingTrack) return;
    if (nowPlayingSeekSeq === lastAppliedSeekSeqRef.current) return;
    lastAppliedSeekSeqRef.current = nowPlayingSeekSeq;
    const targetSec = computeServerTrackPos(room.nowPlaying);
    if (!isDraggingTimelineRef.current) {
      setTrackCurrentTime(targetSec);
    }
    if (shouldUseHtmlAudio && htmlAudioRef.current) {
      try {
        const audio = htmlAudioRef.current;
        const maxDur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : targetSec;
        audio.currentTime = Math.max(0, Math.min(maxDur, targetSec));
      } catch {
        // ignore seek race
      }
      return;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.seekTo(targetSec, true);
      } catch {
        // ignore
      }
    }
  }, [nowPlayingSeekSeq, nowPlayingTrack?.videoId, room.nowPlaying, shouldUseHtmlAudio]);

  const effectiveTrackDuration = useMemo(() => {
    if (trackDuration > 0) return trackDuration;
    return parseTrackDurationSeconds(nowPlayingTrack?.duration) ?? 0;
  }, [trackDuration, nowPlayingTrack?.duration]);

  const applyLocalPlayerSeek = useCallback(
    (targetSec: number) => {
      const maxDur = effectiveTrackDuration > 0 ? effectiveTrackDuration : 14400;
      const clamped = Math.max(0, Math.min(maxDur, targetSec));
      setTrackCurrentTime(clamped);
      if (shouldUseHtmlAudio && htmlAudioRef.current) {
        try {
          htmlAudioRef.current.currentTime = clamped;
        } catch {
          // ignore
        }
      } else if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.seekTo(clamped, true);
        } catch {
          // ignore
        }
      }
      return clamped;
    },
    [effectiveTrackDuration, shouldUseHtmlAudio]
  );

  const handleRoomSeekBy = useCallback(
    (deltaSec: number) => {
      if (!canControlPlayback || !nowPlayingTrack) return;
      let cur = trackCurrentTime;
      if (shouldUseHtmlAudio && htmlAudioRef.current && Number.isFinite(htmlAudioRef.current.currentTime)) {
        cur = htmlAudioRef.current.currentTime;
      } else if (ytPlayerRef.current) {
        try {
          const liveCur = ytPlayerRef.current.getCurrentTime();
          if (Number.isFinite(liveCur)) cur = liveCur;
        } catch {
          // fallback to tracked state
        }
      }
      const clamped = applyLocalPlayerSeek(cur + deltaSec);
      onSeekTrack(
        roomRef.current.roomId,
        clamped,
        effectiveTrackDuration > 0 ? effectiveTrackDuration : undefined
      );
    },
    [
      canControlPlayback,
      nowPlayingTrack,
      trackCurrentTime,
      shouldUseHtmlAudio,
      applyLocalPlayerSeek,
      onSeekTrack,
      effectiveTrackDuration,
    ]
  );

  const handleTimelineScrubChange = useCallback((nextSec: number) => {
    isDraggingTimelineRef.current = true;
    setTrackCurrentTime(nextSec);
  }, []);

  const handleTimelineScrubCommit = useCallback(
    (nextSec: number) => {
      isDraggingTimelineRef.current = false;
      if (!canControlPlayback || !nowPlayingTrack) return;
      const clamped = applyLocalPlayerSeek(nextSec);
      onSeekTrack(
        roomRef.current.roomId,
        clamped,
        effectiveTrackDuration > 0 ? effectiveTrackDuration : undefined
      );
    },
    [canControlPlayback, nowPlayingTrack, applyLocalPlayerSeek, onSeekTrack, effectiveTrackDuration]
  );

  const applyLocalPlayerVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(100, vol));
    if (htmlAudioRef.current) {
      htmlAudioRef.current.volume = clamped / 100;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(clamped);
      } catch {
        // ignore
      }
    }
  }, []);

  const handleVolumeSliderChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
      isDraggingVolumeRef.current = true;
      // 0ms immediate UI + local audio update (eliminates slider lag completely)
      setLocalVolume(clamped);
      applyLocalPlayerVolume(clamped);
      pendingVolumeRef.current = clamped;

      if (volumeThrottleTimerRef.current === null) {
        onChangeVolume(roomRef.current.roomId, clamped);
        pendingVolumeRef.current = null;
        volumeThrottleTimerRef.current = window.setTimeout(() => {
          volumeThrottleTimerRef.current = null;
          if (pendingVolumeRef.current !== null) {
            onChangeVolume(roomRef.current.roomId, pendingVolumeRef.current);
            pendingVolumeRef.current = null;
          }
        }, 65);
      }
    },
    [applyLocalPlayerVolume, onChangeVolume]
  );

  const handleVolumeSliderCommit = useCallback(() => {
    isDraggingVolumeRef.current = false;
    if (volumeThrottleTimerRef.current !== null) {
      window.clearTimeout(volumeThrottleTimerRef.current);
      volumeThrottleTimerRef.current = null;
    }
    if (pendingVolumeRef.current !== null) {
      onChangeVolume(roomRef.current.roomId, pendingVolumeRef.current);
      pendingVolumeRef.current = null;
    }
  }, [onChangeVolume]);

  useEffect(() => {
    return () => {
      if (volumeThrottleTimerRef.current !== null) {
        window.clearTimeout(volumeThrottleTimerRef.current);
      }
    };
  }, []);

  // Sync Pause / Play & Master Volume updates live without tearing down the player
  useEffect(() => {
    if (!nowPlayingTrack) return;
    const effectiveVol = isDraggingVolumeRef.current ? localVolume : room.masterVolume;
    if (shouldUseHtmlAudio && htmlAudioRef.current) {
      htmlAudioRef.current.volume = Math.max(0, Math.min(1, effectiveVol / 100));
      if (isNowPlayingPaused) {
        htmlAudioRef.current.pause();
        setAudioStatus('paused');
      } else {
        void htmlAudioRef.current
          .play()
          .then(() => setAudioStatus('playing'))
          .catch(() => setAudioStatus('autoplay_blocked'));
      }
      return;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.setVolume(Math.max(0, Math.min(100, effectiveVol)));
        if (isNowPlayingPaused) {
          ytPlayerRef.current.pauseVideo();
          setAudioStatus('paused');
        } else {
          ytPlayerRef.current.unMute();
          ytPlayerRef.current.playVideo();
        }
      } catch {
        // ignore
      }
    }
  }, [room.masterVolume, localVolume, isNowPlayingPaused, nowPlayingTrack, shouldUseHtmlAudio]);

  // Keep Live Room audio active when the app is minimized on mobile
  useEffect(() => {
    if (typeof document === 'undefined' || !nowPlayingTrack) return undefined;
    let timer: number | null = null;
    const onVis = () => {
      if (document.visibilityState === 'hidden' && !isNowPlayingPaused) {
        backgroundKeepAlive.ensureAudioAnchorPlaying();
        timer = window.setTimeout(() => {
          if (isNowPlayingPaused) return;
          if (shouldUseHtmlAudio && htmlAudioRef.current && htmlAudioRef.current.paused) {
            htmlAudioRef.current.play().catch(() => {});
          } else if (!shouldUseHtmlAudio && ytPlayerRef.current) {
            try {
              const st = ytPlayerRef.current.getPlayerState?.();
              if (typeof window.YT !== 'undefined' && st === window.YT.PlayerState.PAUSED) {
                ytPlayerRef.current.playVideo();
              }
            } catch {
              // ignore
            }
          }
        }, 350);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [nowPlayingTrack, isNowPlayingPaused, shouldUseHtmlAudio]);

  const handleManualSyncAudio = () => {
    if (!nowPlayingTrack) return;
    backgroundKeepAlive.primeFromUserGesture();
    pauseFeedRef.current();
    if (shouldUseHtmlAudio && htmlAudioRef.current) {
      htmlAudioRef.current.volume = Math.max(0, Math.min(1, room.masterVolume / 100));
      void htmlAudioRef.current
        .play()
        .then(() => setAudioStatus('playing'))
        .catch(() => {
          setAudioRetrySeq((n) => n + 1);
        });
      return;
    }
    if (ytPlayerRef.current) {
      try {
        ytPlayerRef.current.unMute();
        ytPlayerRef.current.setVolume(Math.max(0, Math.min(100, room.masterVolume)));
        ytPlayerRef.current.playVideo();
        setAudioStatus('playing');
      } catch {
        setUseFallbackAudio(true);
      }
    } else {
      setAudioRetrySeq((n) => n + 1);
    }
  };

  /* ---------------- Live Room WebRTC Voice, Video & Screen-Share Mesh ---------------- */
  const cleanupAllVoiceResources = useCallback(() => {
    if (speakingTimerRef.current !== null) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => null);
      audioCtxRef.current = null;
    }
    if (localMicStreamRef.current) {
      localMicStreamRef.current.getTracks().forEach((t) => t.stop());
      localMicStreamRef.current = null;
    }
    if (localVideoStreamRef.current) {
      localVideoStreamRef.current.getTracks().forEach((t) => t.stop());
      localVideoStreamRef.current = null;
    }
    setLocalVideoStream(null);
    setLocalCameraOn(false);
    for (const pc of peerConnectionsRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    peerConnectionsRef.current.clear();
    for (const audio of remoteAudiosRef.current.values()) {
      try {
        audio.pause();
        audio.srcObject = null;
      } catch {
        // ignore
      }
    }
    remoteAudiosRef.current.clear();
    setRemoteMediaStreams({});
  }, []);

  useEffect(() => {
    return () => {
      cleanupAllVoiceResources();
    };
  }, [cleanupAllVoiceResources]);

  // Apply Incoming Audio Mute toggle ONLY to incoming peer voice streams (never music)
  useEffect(() => {
    for (const audio of remoteAudiosRef.current.values()) {
      audio.muted = incomingMuted;
    }
  }, [incomingMuted]);

  const getOrCreateRoomPeerConnection = useCallback(
    (peerScopeKey: string): RTCPeerConnection => {
      const existing = peerConnectionsRef.current.get(peerScopeKey);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          onSendRoomSignal(roomRef.current.roomId, peerScopeKey, {
            kind: 'ice',
            candidate: e.candidate,
          });
        }
      };
      pc.ontrack = (e) => {
        const stream = e.streams[0] || new MediaStream([e.track]);
        setRemoteMediaStreams((prev) => ({ ...prev, [peerScopeKey]: stream }));
        if (e.track.kind === 'audio' || stream.getAudioTracks().length > 0) {
          let audio = remoteAudiosRef.current.get(peerScopeKey);
          if (!audio) {
            audio = new Audio();
            audio.autoplay = true;
            remoteAudiosRef.current.set(peerScopeKey, audio);
          }
          audio.muted = incomingMutedRef.current;
          audio.srcObject = stream;
          void audio.play().catch(() => null);
        }
      };

      if (localMicStreamRef.current) {
        for (const track of localMicStreamRef.current.getTracks()) {
          pc.addTrack(track, localMicStreamRef.current);
        }
      }
      if (localVideoStreamRef.current) {
        for (const track of localVideoStreamRef.current.getVideoTracks()) {
          pc.addTrack(track, localVideoStreamRef.current);
        }
      }

      peerConnectionsRef.current.set(peerScopeKey, pc);
      return pc;
    },
    [onSendRoomSignal]
  );

  const broadcastVideoTrackToPeers = useCallback(
    async (videoTrack: MediaStreamTrack | null, stream: MediaStream | null) => {
      for (const p of roomRef.current.participants) {
        if (p.scopeKey === myScopeKey) continue;
        const pc = getOrCreateRoomPeerConnection(p.scopeKey);
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        let needsOffer = false;
        if (videoSender) {
          await videoSender.replaceTrack(videoTrack).catch(() => null);
        } else if (videoTrack && stream) {
          pc.addTrack(videoTrack, stream);
          needsOffer = true;
        }
        if (needsOffer) {
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            onSendRoomSignal(roomRef.current.roomId, p.scopeKey, { kind: 'offer', sdp: offer });
          } catch {
            // ignore peer negotiation race
          }
        }
      }
    },
    [getOrCreateRoomPeerConnection, myScopeKey, onSendRoomSignal]
  );

  const stopRoomVideo = useCallback(async () => {
    if (localVideoStreamRef.current) {
      localVideoStreamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      localVideoStreamRef.current = null;
    }
    setLocalVideoStream(null);
    setLocalCameraOn(false);
    await broadcastVideoTrackToPeers(null, null);
    onUpdateMediaState(roomRef.current.roomId, { videoEnabled: false, screenSharing: false });
  }, [broadcastVideoTrackToPeers, onUpdateMediaState]);

  const handleToggleRoomCamera = async () => {
    if (!room.videoEnabled) {
      onNotify('Video is disabled in this room.');
      return;
    }
    if (localCameraOn) {
      await stopRoomVideo();
      return;
    }
    try {
      if (localVideoStreamRef.current) {
        localVideoStreamRef.current.getTracks().forEach((t) => {
          t.onended = null;
          t.stop();
        });
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: roomFacingMode }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      setLocalCameraOn(true);
      setVideoModeOverride(true);
      await broadcastVideoTrackToPeers(track, stream);
      onUpdateMediaState(room.roomId, { videoEnabled: true, screenSharing: false });
    } catch {
      onNotify('Camera access is unavailable on this device.');
    }
  };

  const handleSwitchRoomCamera = async () => {
    if (!localCameraOn) return;
    const nextFacing: 'user' | 'environment' =
      roomFacingMode === 'user' ? 'environment' : 'user';
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: nextFacing }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      if (localVideoStreamRef.current) {
        localVideoStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      localVideoStreamRef.current = stream;
      setLocalVideoStream(stream);
      setRoomFacingMode(nextFacing);
      await broadcastVideoTrackToPeers(track, stream);
      onNotify(nextFacing === 'environment' ? 'Switched to back camera' : 'Switched to front camera');
    } catch {
      onNotify('Could not switch camera.');
    }
  };

  // Register incoming WebRTC signaling listener for room voice + video/screen
  useEffect(() => {
    onRegisterSignalListener(async (ev) => {
      if (
        ev.roomId !== roomRef.current.roomId ||
        (!roomRef.current.voiceEnabled && !roomRef.current.videoEnabled)
      ) {
        return;
      }
      const sig = ev.signal as {
        kind?: string;
        sdp?: RTCSessionDescriptionInit;
        candidate?: RTCIceCandidateInit;
      };
      if (!sig || !sig.kind) return;
      const pc = getOrCreateRoomPeerConnection(ev.fromScopeKey);
      try {
        if (sig.kind === 'offer' && sig.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          onSendRoomSignal(ev.roomId, ev.fromScopeKey, { kind: 'answer', sdp: answer });
        } else if (sig.kind === 'answer' && sig.sdp) {
          await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        } else if (sig.kind === 'ice' && sig.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(sig.candidate));
        }
      } catch {
        // ignore transient WebRTC negotiation race
      }
    });
    return () => {
      onRegisterSignalListener(null);
    };
  }, [getOrCreateRoomPeerConnection, onRegisterSignalListener, onSendRoomSignal]);

  const handleToggleMic = async () => {
    if (!room.voiceEnabled) {
      onNotify('Voice conversation is disabled by the Room Host.');
      return;
    }
    if (isHostMuted) {
      onNotify('Your microphone was muted by the Room Host.');
      return;
    }
    if (!canSpeak) {
      onNotify('Host Selection Permission is active — tap Raise Hand to request speaking.');
      return;
    }

    if (!micMuted) {
      setMicMuted(true);
      lastSpeakingRef.current = false;
      onUpdateMicState(room.roomId, true, false);
      if (speakingTimerRef.current !== null) {
        window.clearInterval(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      if (localMicStreamRef.current) {
        localMicStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      return;
    }

    try {
      let stream = localMicStreamRef.current;
      if (!stream) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        localMicStreamRef.current = stream;
      }
      stream.getAudioTracks().forEach((t) => {
        t.enabled = true;
      });
      setMicMuted(false);
      onUpdateMicState(room.roomId, false, false);

      for (const p of room.participants) {
        if (p.scopeKey === myScopeKey) continue;
        const pc = getOrCreateRoomPeerConnection(p.scopeKey);
        const existingSenders = pc.getSenders().map((s) => s.track?.id);
        for (const track of stream.getAudioTracks()) {
          if (!existingSenders.includes(track.id)) {
            pc.addTrack(track, stream);
          }
        }
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          onSendRoomSignal(room.roomId, p.scopeKey, { kind: 'offer', sdp: offer });
        } catch {
          // ignore if peer not ready
        }
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        if (audioCtxRef.current) {
          void audioCtxRef.current.close().catch(() => null);
        }
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        if (speakingTimerRef.current !== null) {
          window.clearInterval(speakingTimerRef.current);
        }
        speakingTimerRef.current = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          const speakingNow = avg > 18;
          if (speakingNow !== lastSpeakingRef.current) {
            lastSpeakingRef.current = speakingNow;
            onUpdateMicState(roomRef.current.roomId, false, speakingNow);
          }
        }, 220);
      }
    } catch {
      onNotify('Microphone permission is required for live room voice chat.');
      setMicMuted(true);
    }
  };

  /* ---------------- Helpers ---------------- */
  const handleCopyRoomId = async () => {
    try {
      await navigator.clipboard.writeText(room.roomId);
      setCopiedRoomId(true);
      onNotify(`Copied Room ID: ${room.roomId}`);
      window.setTimeout(() => setCopiedRoomId(false), 1800);
    } catch {
      onNotify(`Room ID: ${room.roomId}`);
    }
  };

  const handleCopyInviteText = async () => {
    const shareText = `Join my RECO Pro Live Room "${room.name}"! Room ID: ${room.roomId}${
      isHost && room.hasPassword && room.password ? ` · Password: ${room.password}` : ''
    }`;
    try {
      await navigator.clipboard.writeText(shareText);
      onNotify('Copied Live Room invite details');
    } catch {
      onNotify(`Room ID: ${room.roomId}`);
    }
  };

  const handleInviteFriend = async (friend: SocialUserProfile) => {
    if (sendingInviteTo) return;
    setSendingInviteTo(friend.scopeKey);
    try {
      const ok = await onSendRoomInvite(room.roomId, friend.scopeKey);
      if (ok) {
        setInvitedKeys((prev) => {
          const next = new Set(prev);
          next.add(friend.scopeKey);
          return next;
        });
      }
    } finally {
      setSendingInviteTo(null);
    }
  };

  const handleReelsSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextSeed = `search-${Date.now()}`;
    setReelsSeed(nextSeed);
    void loadTrendingReels(reelsQuery, nextSeed);
  };

  const handleRefreshReels = () => {
    const nextSeed = `refresh-${Date.now()}`;
    setReelsSeed(nextSeed);
    void loadTrendingReels(reelsQuery, nextSeed);
  };

  const handleSaveRoomName = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = roomNameDraft.trim();
    if (!clean) return;
    onRenameRoom?.(room.roomId, clean);
    setEditingRoomName(false);
    onNotify(`Room renamed to "${clean}"`);
  };

  const handleSmsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = smsDraft.trim();
    if (!clean || !room.smsEnabled) return;
    onSendRoomSms(room.roomId, clean);
    setSmsDraft('');
  };

  const participantScopeSet = useMemo(
    () => new Set(room.participants.map((p) => p.scopeKey)),
    [room.participants]
  );

  const filteredInviteFriends = useMemo(() => {
    const q = inviteSearch.trim().toLowerCase();
    const list = q
      ? friends.filter(
          (f) =>
            f.displayName.toLowerCase().includes(q) ||
            f.publicId.toLowerCase().includes(q) ||
            f.handle.toLowerCase().includes(q)
        )
      : friends;
    return [...list].sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [friends, inviteSearch]);

  // Pause global home feed whenever entering Live Room
  useEffect(() => {
    pauseFeedRef.current();
  }, [room.roomId]);

  // Immediately silence local microphone if Host muted or revoked speaking permission
  useEffect(() => {
    if (isHostMuted || !canSpeak) {
      setMicMuted(true);
      lastSpeakingRef.current = false;
      if (speakingTimerRef.current !== null) {
        window.clearInterval(speakingTimerRef.current);
        speakingTimerRef.current = null;
      }
      if (localMicStreamRef.current) {
        localMicStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
    }
  }, [isHostMuted, canSpeak]);

  const activeDjName =
    room.nowPlaying?.djName ||
    room.participants.find((p) => p.scopeKey === room.activeDjScopeKey)?.displayName ||
    'Room DJ';

  return (
    <div className="max-w-6xl mx-auto px-2.5 sm:px-4 pt-2.5 pb-24 space-y-3">
      {/* Hidden synchronized audio engine (YouTube IFrame + resilient server audio fallback) */}
      <div
        ref={ytHostRef}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none overflow-hidden"
      />
      {shouldUseHtmlAudio && fallbackAudioSrc && (
        <audio
          ref={htmlAudioRef}
          src={fallbackAudioSrc}
          preload="auto"
          onPlaying={() => setAudioStatus('playing')}
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
              setTrackDuration(e.currentTarget.duration);
            }
          }}
          onTimeUpdate={(e) => {
            if (!isDraggingTimelineRef.current && Number.isFinite(e.currentTarget.currentTime)) {
              setTrackCurrentTime(e.currentTarget.currentTime);
            }
          }}
          onPause={() => {
            if (roomRef.current.nowPlaying?.paused) setAudioStatus('paused');
          }}
          onError={() => setAudioStatus('error')}
          onEnded={() => {
            if (canControlPlaybackRef.current) nextTrackRef.current(roomRef.current.roomId);
          }}
          className="hidden"
        />
      )}

      {/* 1. TOP BAR (Free Fire Custom Room Style): Exit (Top-Left) + Close Room + Room ID + Invite */}
      <header className="rounded-2xl bg-[#11131C] text-white border border-amber-400/25 shadow-lg px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              cleanupAllVoiceResources();
              onExitRoom();
            }}
            title={
              isHost
                ? 'Exit room and transfer Host control to another member'
                : 'Leave Live Room'
            }
            className="min-h-[40px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors border border-white/10"
          >
            <LogOut className="w-4 h-4 text-amber-400" />
            <span>Exit</span>
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => setConfirmCloseOpen(true)}
              title="Close the entire Live Room for all participants"
              className="min-h-[40px] px-3.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Power className="w-4 h-4" />
              <span>Close Room</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyRoomId()}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-xl bg-amber-400/15 text-amber-300 border border-amber-400/30 font-mono text-xs font-bold tracking-wider hover:bg-amber-400/25 transition-colors"
          >
            <span>ROOM #{room.roomId}</span>
            {copiedRoomId ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>

          {isHost && room.hasPassword && room.password && (
            <span className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 rounded-xl bg-white/10 text-amber-200 font-mono text-xs font-bold">
              <Lock className="w-3.5 h-3.5" />
              <span>{room.password}</span>
            </span>
          )}

          <span className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 rounded-xl bg-white/10 text-zinc-200 text-xs font-mono font-semibold">
            <Users className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {room.participants.length}/{room.maxMembers}
            </span>
          </span>

          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="min-h-[38px] px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            <span>Invite</span>
          </button>
        </div>
      </header>

      {/* 2. LANDSCAPE CUSTOM ROOM ARENA */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* LEFT / UPPER AREA: Room Name Field, Clickable Song Bar, Playback Controls, Volume Bar & Tactical Room Controls */}
        <div className="lg:col-span-5 space-y-3">
          <section className="rounded-2xl bg-[#141722] text-white border border-white/10 p-3.5 space-y-3 shadow-md">
            {/* Room Name Field */}
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
              {editingRoomName && isHost ? (
                <form onSubmit={handleSaveRoomName} className="flex items-center gap-1.5 flex-1">
                  <input
                    type="text"
                    value={roomNameDraft}
                    onChange={(e) => setRoomNameDraft(e.target.value)}
                    maxLength={48}
                    autoFocus
                    className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-white/10 border border-amber-400/40 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3 rounded-lg bg-amber-400 text-[#111114] text-xs font-bold"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRoomName(false)}
                    className="h-9 w-9 rounded-lg bg-white/10 text-zinc-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-amber-400/90">
                      Custom Room
                    </p>
                    <h1 className="font-display text-base sm:text-lg font-bold text-white truncate">
                      {room.name}
                    </h1>
                  </div>
                  {isHost && onRenameRoom && (
                    <button
                      type="button"
                      onClick={() => {
                        setRoomNameDraft(room.name);
                        setEditingRoomName(true);
                      }}
                      title="Edit Room Name"
                      className="min-h-[34px] px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1 shrink-0"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                      <span>Rename</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Clickable Song Bar -> Reveals Search & Refresh for Trending Instagram Reel Songs */}
            <button
              type="button"
              onClick={() => setSongDrawerOpen((v) => !v)}
              className="w-full p-2.5 rounded-xl bg-gradient-to-r from-[#FF3B5C]/20 via-[#1E2233] to-indigo-500/20 hover:from-[#FF3B5C]/30 hover:to-indigo-500/30 border border-[#FF3B5C]/35 flex items-center gap-3 text-left transition-all"
            >
              {nowPlayingTrack ? (
                <TrackThumbnail
                  src={nowPlayingTrack.thumbnail}
                  alt={nowPlayingTrack.title}
                  className="w-12 h-12 rounded-xl object-cover shrink-0 ring-1 ring-white/20"
                />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                  <Disc3 className="w-6 h-6 text-[#FF3B5C]" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-rose-300 flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>
                    {nowPlayingTrack
                      ? `Now Playing · DJ ${activeDjName}`
                      : 'Tap Song Bar · Trending Reels'}
                  </span>
                </p>
                <p className="text-sm font-bold text-white truncate">
                  {nowPlayingTrack ? nowPlayingTrack.title : 'Pick a Trending Instagram Reel Song'}
                </p>
                <p className="text-[11px] text-zinc-300 truncate">
                  {nowPlayingTrack ? nowPlayingTrack.artist : 'Search & refresh viral full tracks'}
                </p>
              </div>
              <span className="w-8 h-8 rounded-lg bg-black/35 text-white flex items-center justify-center shrink-0">
                {songDrawerOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </span>
            </button>

            {nowPlayingTrack && (audioStatus === 'autoplay_blocked' || audioStatus === 'error') && (
              <button
                type="button"
                onClick={handleManualSyncAudio}
                className="w-full py-2 px-3 rounded-xl bg-amber-400 text-[#111114] text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Volume2 className="w-4 h-4" />
                <span>Tap to Sync Room Audio</span>
              </button>
            )}

            {/* Playback Controls & Volume Bar */}
            <div className="space-y-2">
              {nowPlayingTrack && (
                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(effectiveTrackDuration, Math.ceil(trackCurrentTime), 1)}
                    value={Math.min(
                      trackCurrentTime,
                      Math.max(effectiveTrackDuration, Math.ceil(trackCurrentTime), 1)
                    )}
                    disabled={!canControlPlayback}
                    onChange={(e) => handleTimelineScrubChange(Number(e.target.value))}
                    onMouseUp={(e) => handleTimelineScrubCommit(Number(e.currentTarget.value))}
                    onTouchEnd={(e) => handleTimelineScrubCommit(Number(e.currentTarget.value))}
                    aria-label="Room song progress"
                    className="w-full h-1.5 accent-[#FF3B5C] cursor-pointer disabled:cursor-default"
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 tabular-nums">
                    <span>{formatTrackSec(trackCurrentTime)}</span>
                    <span>
                      {effectiveTrackDuration > 0
                        ? formatTrackSec(effectiveTrackDuration)
                        : nowPlayingTrack.duration || '--:--'}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!canControlPlayback || !nowPlayingTrack}
                    onClick={() => handleRoomSeekBy(-10)}
                    aria-label="Rewind 10 seconds"
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white flex items-center justify-center"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!canControlPlayback || !nowPlayingTrack}
                    onClick={() => {
                      backgroundKeepAlive.primeFromUserGesture();
                      onTogglePlayback(room.roomId);
                    }}
                    aria-label={isNowPlayingPaused ? 'Resume song' : 'Pause song'}
                    className="w-10 h-10 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] disabled:opacity-40 text-white flex items-center justify-center shadow"
                  >
                    {isNowPlayingPaused || !nowPlayingTrack ? (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    ) : (
                      <Pause className="w-4 h-4 fill-current" />
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={!canControlPlayback || !nowPlayingTrack}
                    onClick={() => handleRoomSeekBy(10)}
                    aria-label="Forward 10 seconds"
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white flex items-center justify-center"
                  >
                    <RotateCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!canControlPlayback || room.queue.length === 0}
                    onClick={() => onNextTrack(room.roomId)}
                    aria-label="Next track"
                    className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 text-white flex items-center justify-center"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>

                {/* Master Volume Bar */}
                <div className="flex items-center gap-2 flex-1 max-w-[175px] bg-white/[0.06] px-2.5 py-1.5 rounded-xl">
                  <Volume2 className="w-4 h-4 text-amber-400 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={localVolume}
                    disabled={!canControlVolume}
                    onChange={(e) => handleVolumeSliderChange(Number(e.target.value))}
                    onMouseUp={handleVolumeSliderCommit}
                    onTouchEnd={handleVolumeSliderCommit}
                    aria-label="Room music volume"
                    className="w-full h-1.5 accent-amber-400 cursor-pointer disabled:opacity-50"
                  />
                  <span className="text-[10px] font-mono text-zinc-300 w-7 text-right tabular-nums">
                    {localVolume}%
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Expandable Trending Instagram Reel Songs Drawer */}
          {songDrawerOpen && (
            <section className="rounded-2xl bg-[#141722] text-white border border-amber-400/30 p-3.5 space-y-3 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Music2 className="w-4 h-4 text-[#FF3B5C]" />
                  <h2 className="font-display text-sm font-bold">Trending Instagram Reel Songs</h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleRefreshReels}
                    disabled={reelsLoading}
                    aria-label="Refresh trending reel songs"
                    className="h-8 px-2.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 text-amber-300 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${reelsLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSongDrawerOpen(false)}
                    aria-label="Close song drawer"
                    className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <form onSubmit={handleReelsSearchSubmit} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={reelsQuery}
                    onChange={(e) => setReelsQuery(e.target.value)}
                    placeholder="Search viral reels or any full song..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                  />
                </div>
                <button
                  type="submit"
                  className="h-10 px-3.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-bold shrink-0"
                >
                  Search
                </button>
              </form>

              <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                {reelsLoading ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="w-4 h-4 animate-spin text-[#FF3B5C]" />
                    <span>Loading trending reel tracks…</span>
                  </div>
                ) : reelsTracks.length === 0 ? (
                  <p className="py-6 text-center text-xs text-zinc-400">
                    No matching songs found. Tap Refresh to reload trending tracks.
                  </p>
                ) : (
                  reelsTracks.map((track, idx) => (
                    <div
                      key={`${track.videoId}-${idx}`}
                      className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.07] flex items-center gap-2.5"
                    >
                      <span className="w-6 text-center font-mono text-xs font-bold text-amber-400 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <TrackThumbnail
                        src={track.thumbnail}
                        alt={track.title}
                        className="w-10 h-10 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{track.title}</p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {track.artist}
                          {track.duration ? ` · ${track.duration}` : ''}
                        </p>
                      </div>
                      {canControlPlayback && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              backgroundKeepAlive.primeFromUserGesture();
                              onPlayNow(room.roomId, track);
                            }}
                            title="Play Now"
                            className="h-8 px-2.5 rounded-lg bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>Play</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onQueueTrack(room.roomId, track)}
                            title="Add to Queue"
                            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {/* Tactical Controls Section: Voice-on, Video-on, Mute, Host Selection Permission (NO Screen Share) */}
          <section className="rounded-2xl bg-[#141722] text-white border border-white/10 p-3 space-y-2.5 shadow-md">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                Room Controls
              </p>
              {room.videoEnabled && (
                <button
                  type="button"
                  onClick={() => setVideoModeOverride((v) => !v)}
                  className="text-[11px] font-semibold text-amber-300 hover:text-amber-200"
                >
                  {isVideoLayout ? 'Voice List View' : 'Video Grid View'}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                disabled={!room.voiceEnabled || isHostMuted || !canSpeak}
                onClick={() => void handleToggleMic()}
                className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  !room.voiceEnabled || isHostMuted || !canSpeak
                    ? 'bg-white/5 text-zinc-500 cursor-not-allowed'
                    : micMuted
                      ? 'bg-white/10 hover:bg-white/20 text-white'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-white shadow'
                }`}
              >
                {micMuted || isHostMuted || !canSpeak ? (
                  <MicOff className="w-4 h-4 shrink-0" />
                ) : (
                  <Mic className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">{micMuted ? 'Voice Off' : 'Voice On'}</span>
              </button>

              <button
                type="button"
                disabled={!room.videoEnabled}
                onClick={() => void handleToggleRoomCamera()}
                className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  !room.videoEnabled
                    ? 'bg-white/5 text-zinc-500 cursor-not-allowed'
                    : localCameraOn
                      ? 'bg-indigo-500 hover:bg-indigo-600 text-white shadow'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                {localCameraOn ? (
                  <Video className="w-4 h-4 shrink-0" />
                ) : (
                  <VideoOff className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">{localCameraOn ? 'Video On' : 'Video Off'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIncomingMuted((m) => !m)}
                className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  incomingMuted
                    ? 'bg-[#FF3B5C] text-white'
                    : 'bg-white/10 hover:bg-white/20 text-white'
                }`}
              >
                {incomingMuted ? (
                  <VolumeX className="w-4 h-4 shrink-0" />
                ) : (
                  <Headphones className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">{incomingMuted ? 'Muted' : 'Mute'}</span>
              </button>

              {isHost ? (
                <button
                  type="button"
                  onClick={() =>
                    onToggleVoiceSelectionMode(room.roomId, !room.hostSelectionVoice)
                  }
                  title="Toggle Host Selection Voice Permission"
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    room.hostSelectionVoice
                      ? 'bg-amber-400 text-[#111114]'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {room.hostSelectionVoice ? 'Host Select' : 'Open Mic'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!room.voiceEnabled}
                  onClick={() => onRaiseHand(room.roomId, !myHandRaised)}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    myHandRaised
                      ? 'bg-amber-400 text-[#111114]'
                      : 'bg-white/10 hover:bg-white/20 text-white disabled:opacity-40'
                  }`}
                >
                  <Hand className="w-4 h-4 shrink-0" />
                  <span className="truncate">{myHandRaised ? 'Hand Up' : 'Raise Hand'}</span>
                </button>
              )}
            </div>

            {localCameraOn && (
              <button
                type="button"
                onClick={() => void handleSwitchRoomCamera()}
                className="w-full min-h-[36px] rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-zinc-200 inline-flex items-center justify-center gap-1.5"
              >
                <SwitchCamera className="w-3.5 h-3.5" />
                <span>
                  {roomFacingMode === 'user' ? 'Switch to Back Camera' : 'Switch to Front Camera'}
                </span>
              </button>
            )}

            {isHost && raisedHandParticipants.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Raised Hands ({raisedHandParticipants.length})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {raisedHandParticipants.map((p) => (
                    <button
                      key={p.scopeKey}
                      type="button"
                      onClick={() => onToggleSpeakerPermission(room.roomId, p.scopeKey, true)}
                      className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/35 text-amber-200 text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <UserCheck className="w-3 h-3" />
                      <span>Allow {p.displayName}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT / MAIN ARENA: Member Display Grid (5/row Voice OR 6-Stream Spotlight Video + Side Blocks) + Bottom-Right SMS & Song Bar */}
        <div className="lg:col-span-7 space-y-3">
          <section className="rounded-2xl bg-[#141722] text-white border border-white/10 p-3.5 space-y-3 shadow-md">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                <h2 className="font-display text-sm font-bold uppercase tracking-wide">
                  {isVideoLayout
                    ? `Video Arena · Top ${spotlightVideoParticipants.length} Spotlight`
                    : `Squad Members · ${room.participants.length} Live`}
                </h2>
              </div>
              <span className="text-[11px] text-zinc-400">
                {isVideoLayout ? 'Active speakers auto-prioritized' : '5 per row · Tap to manage'}
              </span>
            </div>

            {isVideoLayout ? (
              /* VIDEO CALL: Up to 6 Highlighted Streams (prioritizing active speakers, auto-shuffling) + Remaining in Smaller Side Blocks */
              <div className="flex flex-col lg:flex-row gap-2.5">
                <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {spotlightVideoParticipants.map((p) => {
                    const isSelf = p.scopeKey === myScopeKey;
                    const stream = isSelf ? localVideoStream : remoteMediaStreams[p.scopeKey];
                    return (
                      <RoomVideoTile
                        key={p.scopeKey}
                        participant={p}
                        stream={stream}
                        isSelf={isSelf}
                        isActiveDj={room.activeDjScopeKey === p.scopeKey}
                        isSpeaking={Boolean(p.isSpeaking && !p.micMuted && !p.hostMuted)}
                        mirrorSelf={isSelf && localCameraOn && roomFacingMode === 'user'}
                        onClick={() => {
                          if (!isSelf) setSelectedParticipant(p);
                        }}
                      />
                    );
                  })}
                </div>

                {sideBlockParticipants.length > 0 && (
                  <div className="lg:w-44 shrink-0 rounded-xl bg-black/30 border border-white/10 p-2 space-y-1.5 max-h-80 overflow-y-auto">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 px-1">
                      Side Blocks ({sideBlockParticipants.length})
                    </p>
                    <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-1 gap-1.5">
                      {sideBlockParticipants.map((p) => {
                        const isSelf = p.scopeKey === myScopeKey;
                        const speaking = Boolean(p.isSpeaking && !p.micMuted && !p.hostMuted);
                        return (
                          <button
                            key={p.scopeKey}
                            type="button"
                            onClick={() => {
                              if (!isSelf) setSelectedParticipant(p);
                            }}
                            className={`p-1.5 rounded-lg border text-left flex items-center gap-2 transition-colors ${
                              speaking
                                ? 'bg-emerald-500/20 border-emerald-400'
                                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10'
                            }`}
                          >
                            <img
                              src={p.avatarUrl}
                              alt={p.displayName}
                              referrerPolicy="no-referrer"
                              className="w-7 h-7 rounded-full object-cover shrink-0"
                            />
                            <span className="text-[11px] font-semibold text-white truncate flex-1">
                              {p.displayName}
                            </span>
                            {p.micMuted || p.hostMuted ? (
                              <MicOff className="w-3 h-3 text-zinc-400 shrink-0" />
                            ) : (
                              <Mic className="w-3 h-3 text-emerald-400 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* VOICE CALL: Clean List Format — 5 Names Per Row */
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {room.participants.map((p) => {
                  const isSelf = p.scopeKey === myScopeKey;
                  const speaking = Boolean(p.isSpeaking && !p.micMuted && !p.hostMuted);
                  const isActiveDj = room.activeDjScopeKey === p.scopeKey;
                  return (
                    <button
                      key={p.scopeKey}
                      type="button"
                      onClick={() => {
                        if (!isSelf) setSelectedParticipant(p);
                      }}
                      className={`p-2 rounded-xl border text-center flex flex-col items-center gap-1.5 transition-all ${
                        speaking
                          ? 'bg-emerald-500/20 border-emerald-400 ring-1 ring-emerald-400/60'
                          : isActiveDj
                            ? 'bg-[#FF3B5C]/15 border-[#FF3B5C]/50'
                            : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10'
                      }`}
                    >
                      <div className="relative">
                        <img
                          src={p.avatarUrl}
                          alt={p.displayName}
                          referrerPolicy="no-referrer"
                          className={`w-10 h-10 rounded-full object-cover ring-2 ${
                            speaking ? 'ring-emerald-400' : 'ring-white/20'
                          }`}
                        />
                        {p.isHost && (
                          <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-400 text-[#111114] flex items-center justify-center shadow">
                            <Crown className="w-2.5 h-2.5" />
                          </span>
                        )}
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center ${
                            p.hostMuted
                              ? 'bg-[#FF3B5C] text-white'
                              : p.micMuted
                                ? 'bg-zinc-700 text-zinc-300'
                                : 'bg-emerald-500 text-white'
                          }`}
                        >
                          {p.micMuted || p.hostMuted ? (
                            <MicOff className="w-2.5 h-2.5" />
                          ) : (
                            <Mic className="w-2.5 h-2.5" />
                          )}
                        </span>
                      </div>
                      <p className="text-[11px] font-semibold text-white truncate w-full leading-tight">
                        {isSelf ? `${p.displayName} (You)` : p.displayName}
                      </p>
                      {p.handRaised && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 text-[9px] font-bold">
                          Hand Up
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* BOTTOM RIGHT: SMS & SONG BAR */}
          <section className="rounded-2xl bg-[#141722] text-white border border-white/10 p-3.5 space-y-2.5 shadow-md">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-amber-400" />
                <h2 className="font-display text-sm font-bold">Room SMS</h2>
              </div>
              <button
                type="button"
                onClick={() => setSongDrawerOpen((v) => !v)}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#FF3B5C]/20 hover:bg-[#FF3B5C]/30 border border-[#FF3B5C]/40 text-rose-200 text-[11px] font-bold inline-flex items-center gap-1.5"
              >
                <Music2 className="w-3.5 h-3.5" />
                <span>{songDrawerOpen ? 'Hide Song Bar' : 'Song Bar'}</span>
              </button>
            </div>

            <div className="h-44 overflow-y-auto space-y-1.5 pr-1 bg-black/25 rounded-xl p-2.5 border border-white/[0.06]">
              {room.messages.length === 0 ? (
                <p className="text-xs text-zinc-400 text-center py-12">
                  No room messages yet. Say hello to the squad!
                </p>
              ) : (
                room.messages.slice(-80).map((msg) => {
                  const isMine = msg.senderScopeKey === myScopeKey;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-xl px-2.5 py-1.5 text-xs ${
                          isMine ? 'bg-[#FF3B5C] text-white' : 'bg-white/10 text-zinc-100'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className="text-[10px] font-bold opacity-85">{msg.senderName}</span>
                          <span className="text-[9px] opacity-65">
                            {formatMsgTime(msg.createdAt)}
                          </span>
                        </div>
                        <p className="leading-snug break-words">{msg.text}</p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={smsEndRef} />
            </div>

            <form onSubmit={handleSmsSubmit} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSongDrawerOpen((v) => !v)}
                aria-label="Open Trending Reel Songs"
                title="Trending Reel Songs"
                className="w-11 h-11 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-amber-300 flex items-center justify-center shrink-0"
              >
                <Disc3 className="w-5 h-5" />
              </button>
              <input
                type="text"
                value={smsDraft}
                onChange={(e) => setSmsDraft(e.target.value)}
                disabled={!room.smsEnabled}
                placeholder={room.smsEnabled ? 'Send room SMS…' : 'Room SMS disabled by Host'}
                className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C] disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!room.smsEnabled || !smsDraft.trim()}
                aria-label="Send Room SMS"
                className="w-11 h-11 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* 6. Invite Friends Modal */}
      {inviteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Invite friends to Live Room"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInviteOpen(false);
          }}
        >
          <div className="w-full max-w-md max-h-[82dvh] flex flex-col rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between shrink-0">
              <div>
                <h2 className="font-display text-base font-bold text-[#111114] dark:text-white">
                  Invite Friends to Room
                </h2>
                <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                  Room #{room.roomId} · {room.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite modal"
                className="w-9 h-9 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-zinc-500 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto">
              <button
                type="button"
                onClick={() => void handleCopyInviteText()}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#FF3B5C]/10 hover:bg-[#FF3B5C]/16 text-[#FF3B5C] text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <Copy className="w-4 h-4" />
                <span>Copy Room ID &amp; Invite Details</span>
              </button>

              {friends.length > 4 && (
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={inviteSearch}
                    onChange={(e) => setInviteSearch(e.target.value)}
                    placeholder="Filter friends..."
                    className="w-full h-10 pl-9 pr-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] text-xs text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                  />
                </div>
              )}

              {filteredInviteFriends.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  {friends.length === 0
                    ? 'Add friends in the Chat tab to send instant Live Room invites.'
                    : 'No matching friends found.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredInviteFriends.map((friend) => {
                    const alreadyIn = participantScopeSet.has(friend.scopeKey);
                    const wasSent = invitedKeys.has(friend.scopeKey);
                    const isSending = sendingInviteTo === friend.scopeKey;
                    return (
                      <div
                        key={`inv-${friend.scopeKey}`}
                        className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="relative shrink-0">
                            <img
                              src={friend.avatarUrl}
                              alt={friend.displayName}
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
                            />
                            {friend.online && (
                              <span
                                aria-label="Online"
                                className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#141418]"
                              />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                              {friend.displayName}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                              {friend.online ? 'Online' : 'Offline'} · {friend.publicId}
                            </p>
                          </div>
                        </div>

                        {alreadyIn ? (
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold shrink-0">
                            In Room
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isSending}
                            onClick={() => void handleInviteFriend(friend)}
                            className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                              wasSent
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-[#FF3B5C] hover:bg-[#e82d4d] text-white'
                            }`}
                          >
                            {isSending ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : wasSent ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Invited</span>
                              </>
                            ) : (
                              <>
                                <Send className="w-3.5 h-3.5" />
                                <span>Invite</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 7. Participant Tap / Host Moderation Popover (Remote Mic Mute, Selected DJ, Kick, Block, Profile) */}
      {selectedParticipant && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Manage ${selectedParticipant.displayName}`}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedParticipant(null);
          }}
        >
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.12] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <img
                src={selectedParticipant.avatarUrl}
                alt={selectedParticipant.displayName}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[#111114] dark:text-white truncate">
                  {selectedParticipant.displayName}
                </p>
                <p className="text-xs font-mono text-zinc-500 truncate">
                  ID: {selectedParticipant.publicId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedParticipant(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-zinc-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  const target = selectedParticipant.scopeKey;
                  setSelectedParticipant(null);
                  onViewParticipantProfile(target);
                }}
                className="w-full min-h-[42px] px-3.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-sm font-semibold text-[#111114] dark:text-white flex items-center gap-2.5"
              >
                <User className="w-4 h-4 text-[#FF3B5C]" />
                <span>View Profile</span>
              </button>

              {isHost && !selectedParticipant.isHost && (
                <>
                  {/* Host Selection Permission: Grant / Revoke Speaking Access */}
                  {room.voiceEnabled && room.hostSelectionVoice && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleSpeakerPermission(
                          room.roomId,
                          selectedParticipant.scopeKey,
                          !selectedParticipant.canSpeak
                        );
                        setSelectedParticipant(null);
                      }}
                      className={`w-full min-h-[42px] px-3.5 rounded-xl text-sm font-semibold flex items-center gap-2.5 ${
                        selectedParticipant.canSpeak
                          ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      <UserCheck className="w-4 h-4" />
                      <div className="text-left">
                        <span className="block leading-tight">
                          {selectedParticipant.canSpeak
                            ? 'Revoke Speaking Permission'
                            : 'Allow to Speak'}
                        </span>
                        <span className="block text-[10px] font-normal opacity-80">
                          {selectedParticipant.canSpeak
                            ? 'Remove from selected speakers'
                            : 'Grant microphone permission'}
                        </span>
                      </div>
                    </button>
                  )}

                  {/* Host Authority: Remotely Mute / Allow Participant Microphone */}
                  <button
                    type="button"
                    onClick={() => {
                      onHostMuteUser(
                        room.roomId,
                        selectedParticipant.scopeKey,
                        !selectedParticipant.hostMuted
                      );
                      setSelectedParticipant(null);
                    }}
                    className={`w-full min-h-[42px] px-3.5 rounded-xl text-sm font-semibold flex items-center gap-2.5 ${
                      selectedParticipant.hostMuted
                        ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                        : 'bg-violet-500/15 hover:bg-violet-500/25 text-violet-700 dark:text-violet-300'
                    }`}
                  >
                    {selectedParticipant.hostMuted ? (
                      <Mic className="w-4 h-4" />
                    ) : (
                      <MicOff className="w-4 h-4" />
                    )}
                    <div className="text-left">
                      <span className="block leading-tight">
                        {selectedParticipant.hostMuted ? 'Allow Microphone' : 'Mute Microphone'}
                      </span>
                      <span className="block text-[10px] font-normal opacity-80">
                        {selectedParticipant.hostMuted
                          ? 'Let participant unmute again'
                          : 'Remotely silence participant mic'}
                      </span>
                    </div>
                  </button>

                  {room.playbackMode === 'selected' && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleDjPermission(room.roomId, selectedParticipant.scopeKey);
                        setSelectedParticipant(null);
                      }}
                      className="w-full min-h-[42px] px-3.5 rounded-xl bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 text-sm font-semibold flex items-center gap-2.5"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>
                        {selectedParticipant.canControlPlayback
                          ? 'Revoke DJ Permission'
                          : 'Grant DJ Permission'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onKickUser(room.roomId, selectedParticipant.scopeKey);
                      setSelectedParticipant(null);
                    }}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-sm font-semibold flex items-center gap-2.5"
                  >
                    <UserX className="w-4 h-4" />
                    <div className="text-left">
                      <span className="block leading-tight">Kick from Room</span>
                      <span className="block text-[10px] font-normal opacity-80">
                        Ejects user; may rejoin with ID / Password
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onBlockUser(room.roomId, selectedParticipant.scopeKey);
                      setSelectedParticipant(null);
                    }}
                    className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#FF3B5C]/15 hover:bg-[#FF3B5C]/25 text-[#FF3B5C] text-sm font-semibold flex items-center gap-2.5"
                  >
                    <Ban className="w-4 h-4" />
                    <div className="text-left">
                      <span className="block leading-tight">Block from Room</span>
                      <span className="block text-[10px] font-normal opacity-80">
                        Ejects user &amp; bans rejoining Room #{room.roomId}
                      </span>
                    </div>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Host Confirmation Dialog for Closing the Entire Room */}
      {isHost && confirmCloseOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Close Live Room"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmCloseOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.1] shadow-2xl overflow-hidden p-5 space-y-4">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-[#FF3B5C]/15 text-[#FF3B5C] flex items-center justify-center shrink-0">
                <Power className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-[#111114] dark:text-white">
                  Close Entire Room?
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  Closing will immediately end <span className="font-semibold text-[#111114] dark:text-white">{room.name}</span> and disconnect all {room.participants.length}{' '}
                  {room.participants.length === 1 ? 'member' : 'members'}. Use <span className="font-semibold">Exit</span> instead if you want to leave and pass Host control to another member.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmCloseOpen(false)}
                className="min-h-[40px] px-4 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmCloseOpen(false);
                  cleanupAllVoiceResources();
                  onCloseRoom();
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Power className="w-3.5 h-3.5" />
                <span>Close Room</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
