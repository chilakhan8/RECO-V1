import { useEffect, useRef, useState } from 'react';
import {
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  Send,
  Shrink,
  SwitchCamera,
  UserPlus,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import type { SocialUserProfile, VoiceCallSession } from '../types';

export interface CallChatMessage {
  id: string;
  senderName: string;
  text: string;
  isMine: boolean;
  createdAt: string;
}

interface VoiceCallOverlayProps {
  call: VoiceCallSession | null;
  waitingCall?: VoiceCallSession | null;
  friends?: SocialUserProfile[];
  micMuted: boolean;
  cameraOff: boolean;
  facingMode?: 'user' | 'environment';
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  remoteStreams?: Record<string, MediaStream>;
  minimized: boolean;
  callMessages?: CallChatMessage[];
  onSendCallMessage?: (text: string) => Promise<void> | void;
  onSetMinimized: (minimized: boolean) => void;
  onAccept: () => void;
  onDeclineOrEnd: () => void;
  onAcceptWaitingCall?: () => void;
  onDeclineWaitingCall?: () => void;
  onAddCallParticipant?: (peer: SocialUserProfile) => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onSwitchCamera?: () => void;
  bottomOffsetClass?: string;
}

function formatCallDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

function RemoteVideoTile({
  participant,
  stream,
}: {
  participant: SocialUserProfile;
  stream?: MediaStream;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasVideo = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live')
  );

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream ?? null;
    }
  }, [stream]);

  return (
    <div className="relative w-full h-full bg-[#0E0E14] rounded-2xl overflow-hidden flex items-center justify-center border border-white/10">
      {hasVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center gap-2 p-4">
          <img
            src={participant.avatarUrl}
            alt={participant.displayName}
            referrerPolicy="no-referrer"
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover ring-2 ring-white/25"
          />
          <p className="text-xs font-semibold text-white truncate max-w-[140px]">
            {participant.displayName}
          </p>
        </div>
      )}
      <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-md text-[11px] font-semibold text-white truncate max-w-[80%]">
        {participant.displayName}
      </div>
    </div>
  );
}

export function VoiceCallOverlay({
  call,
  waitingCall = null,
  friends = [],
  micMuted,
  cameraOff,
  facingMode = 'user',
  localStream,
  remoteStream,
  remoteStreams = {},
  minimized,
  callMessages = [],
  onSendCallMessage,
  onSetMinimized,
  onAccept,
  onDeclineOrEnd,
  onAcceptWaitingCall,
  onDeclineWaitingCall,
  onAddCallParticipant,
  onToggleMic,
  onToggleCamera,
  onSwitchCamera,
  bottomOffsetClass = 'bottom-16',
}: VoiceCallOverlayProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [fullScreen, setFullScreen] = useState(false);
  const [addCallOpen, setAddCallOpen] = useState(false);
  const [chatExpanded, setChatExpanded] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const miniRemoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Reset fullscreen & picker when call ends
  useEffect(() => {
    if (!call) {
      setFullScreen(false);
      setAddCallOpen(false);
      setChatExpanded(false);
      setChatDraft('');
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => null);
      }
    }
  }, [call?.callId]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [callMessages.length, chatExpanded]);

  // Live timer during active voice/video call
  useEffect(() => {
    if (!call || call.status !== 'active') {
      setElapsedMs(0);
      return;
    }
    const start = call.startedAt || Date.now();
    setElapsedMs(Date.now() - start);
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - start);
    }, 500);
    return () => window.clearInterval(id);
  }, [call?.callId, call?.status, call?.startedAt]);

  // Attach WebRTC video streams seamlessly across expanded, fullscreen & minimized PiP views
  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (miniRemoteVideoRef.current) {
      miniRemoteVideoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream, minimized, fullScreen, call?.status, call?.mode]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, minimized, fullScreen, call?.status, call?.mode, cameraOff]);

  // Subtle Web Audio ringing tone while ringing (or when a waiting call arrives)
  useEffect(() => {
    const shouldRing = Boolean(
      (call && call.status === 'ringing') || (waitingCall && waitingCall.status === 'ringing')
    );
    if (!shouldRing) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioCtx();
    } catch {
      return;
    }

    const isIncoming = Boolean(waitingCall) || call?.direction === 'incoming';
    const playChime = () => {
      if (!ctx || ctx.state === 'closed') return;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => null);
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isIncoming ? 587.33 : 440, now);
      osc.frequency.setValueAtTime(isIncoming ? 659.25 : 480, now + 0.18);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(waitingCall ? 0.04 : 0.06, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.55);
    };

    playChime();
    const interval = window.setInterval(playChime, 2200);
    return () => {
      window.clearInterval(interval);
      if (ctx) {
        void ctx.close().catch(() => null);
      }
    };
  }, [call?.callId, call?.status, call?.direction, waitingCall?.callId]);

  const toggleFullScreen = () => {
    setFullScreen((prev) => {
      const next = !prev;
      try {
        if (next && containerRef.current?.requestFullscreen) {
          void containerRef.current.requestFullscreen().catch(() => null);
        } else if (!next && document.fullscreenElement) {
          void document.exitFullscreen().catch(() => null);
        }
      } catch {
        // Iframe-safe fallback: CSS full-viewport still applies cleanly
      }
      return next;
    });
  };

  if (!call) return null;

  const remoteParticipants =
    call.participants && call.participants.length > 0 ? call.participants : [call.peer];
  const isMultiParty = remoteParticipants.length > 1;
  const isVideo = call.mode === 'video';
  const isIncomingRinging = call.direction === 'incoming' && call.status === 'ringing';
  const isOutgoingRinging = call.direction === 'outgoing' && call.status === 'ringing';
  const isActive = call.status === 'active';
  const callTitle = call.groupName
    ? call.groupName
    : isMultiParty
      ? `${call.peer.displayName} + ${remoteParticipants.length - 1}`
      : call.peer.displayName;

  const hasRemoteVideo = Boolean(
    remoteStream && remoteStream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const hasLocalVideo = Boolean(
    call.mode === 'video' &&
      !cameraOff &&
      localStream &&
      localStream.getVideoTracks().some((t) => t.readyState === 'live')
  );

  const handleSubmitChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatDraft.trim();
    if (!text || !onSendCallMessage || sendingChat) return;
    setSendingChat(true);
    try {
      await onSendCallMessage(text);
      setChatDraft('');
      setChatExpanded(true);
    } finally {
      setSendingChat(false);
    }
  };

  // Friends eligible for "Add Call" (online & not already in the current call)
  const existingScopeKeys = new Set(remoteParticipants.map((p) => p.scopeKey));
  const invitableFriends = friends.filter(
    (f) => f.online && !existingScopeKeys.has(f.scopeKey)
  );

  // Shared Call Waiting Banner (shown while already in conversation when another friend calls)
  const waitingBanner = waitingCall ? (
    <div
      role="alert"
      aria-label="Incoming call waiting"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[75] w-[min(94vw,26rem)] rounded-2xl bg-[#181820]/98 backdrop-blur-xl border border-emerald-400/35 text-white shadow-2xl p-3 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <img
          src={waitingCall.peer.avatarUrl}
          alt={waitingCall.peer.displayName}
          referrerPolicy="no-referrer"
          className="w-10 h-10 rounded-full object-cover shrink-0 ring-2 ring-emerald-400/70"
        />
        <div className="min-w-0 text-left">
          <p className="text-xs font-bold truncate">
            {waitingCall.peer.displayName}
          </p>
          <p className="text-[11px] text-emerald-300 truncate">
            Incoming {waitingCall.mode === 'video' ? 'video' : 'voice'} call
            {waitingCall.isGroupInvite ? ' · Group invite' : ''}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onDeclineWaitingCall}
          aria-label="Decline incoming call"
          className="min-h-[38px] px-3 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
        >
          <PhoneOff className="w-3.5 h-3.5" />
          <span>Decline</span>
        </button>
        <button
          type="button"
          onClick={onAcceptWaitingCall}
          aria-label="Accept incoming call"
          className="min-h-[38px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
        >
          <Phone className="w-3.5 h-3.5" />
          <span>Accept</span>
        </button>
      </div>
    </div>
  ) : null;

  // Minimized Persistent Background Bar / Floating PiP (continues seamlessly across all screens!)
  if (minimized && !isIncomingRinging) {
    return (
      <>
        {waitingBanner}
        <div
          role="region"
          aria-label={`Active ${isVideo ? 'video' : 'voice'} call in background`}
          className={`fixed ${bottomOffsetClass} right-3 left-3 sm:left-auto sm:w-84 z-[55] rounded-2xl bg-[#14141A]/95 backdrop-blur-xl border border-white/15 text-white shadow-2xl p-2.5 flex items-center gap-3`}
        >
          <button
            type="button"
            onClick={() => onSetMinimized(false)}
            className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 ring-2 ring-emerald-400/70 bg-black"
            title="Expand call"
          >
            {hasRemoteVideo ? (
              <video
                ref={miniRemoteVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={call.peer.avatarUrl}
                alt={call.peer.displayName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
            <span className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#14141A]" />
          </button>

          <button
            type="button"
            onClick={() => onSetMinimized(false)}
            className="min-w-0 flex-1 text-left"
          >
            <p className="text-xs font-bold truncate">{callTitle}</p>
            <p className="text-[11px] text-emerald-300 font-mono tabular-nums truncate">
              {isActive
                ? `${isVideo ? 'Video' : 'Voice'} · ${formatCallDuration(elapsedMs)}`
                : 'Ringing…'}
            </p>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {isActive && (
              <button
                type="button"
                onClick={onToggleMic}
                aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${
                  micMuted ? 'bg-white text-[#111114]' : 'bg-white/15 hover:bg-white/25 text-white'
                }`}
              >
                {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => onSetMinimized(false)}
              aria-label="Expand call view"
              className="w-10 h-10 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onDeclineOrEnd}
              aria-label="End call"
              className="w-10 h-10 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white flex items-center justify-center"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {waitingBanner}
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={isVideo ? 'In-app video call' : 'In-app voice call'}
        className={`fixed inset-0 z-[60] flex items-center justify-center bg-black/85 backdrop-blur-md ${
          fullScreen ? 'p-0' : 'p-4'
        }`}
      >
        <div
          className={`relative w-full flex flex-col bg-[#14141A] text-center text-white shadow-2xl overflow-hidden ${
            fullScreen
              ? 'h-full max-w-none rounded-none border-0'
              : `${isVideo && isActive ? 'max-w-xl' : 'max-w-sm'} rounded-3xl border border-white/15`
          }`}
        >
          {/* Top-right Window Controls: Full-Screen Toggle & Minimize */}
          {!isIncomingRinging && (
            <div className="absolute top-3.5 right-3.5 z-30 flex items-center gap-1.5">
              {isActive && (
                <button
                  type="button"
                  onClick={toggleFullScreen}
                  aria-label={fullScreen ? 'Exit full screen' : 'Full screen'}
                  title={fullScreen ? 'Exit Full Screen' : 'Full Screen'}
                  className="min-h-[38px] px-2.5 rounded-xl bg-black/55 hover:bg-black/75 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 backdrop-blur-md transition-colors whitespace-nowrap"
                >
                  {fullScreen ? (
                    <Shrink className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">{fullScreen ? 'Exit' : 'Full Screen'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setFullScreen(false);
                  onSetMinimized(true);
                }}
                aria-label="Minimize call"
                title="Continue call in background while browsing"
                className="min-h-[38px] px-2.5 rounded-xl bg-black/55 hover:bg-black/75 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 backdrop-blur-md transition-colors whitespace-nowrap"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Minimize</span>
              </button>
            </div>
          )}

          {/* Active Video / Multi-Party / Screen-Share Stage */}
          {isVideo && isActive ? (
            <div
              className={`relative w-full bg-[#0A0A0E] flex items-center justify-center overflow-hidden ${
                fullScreen ? 'flex-1' : 'aspect-[3/4] sm:aspect-video'
              }`}
            >
              {isMultiParty ? (
                <div
                  className={`w-full h-full p-3 pt-14 grid gap-2 ${
                    remoteParticipants.length <= 2
                      ? 'grid-cols-2'
                      : remoteParticipants.length <= 4
                        ? 'grid-cols-2 grid-rows-2'
                        : 'grid-cols-3'
                  }`}
                >
                  {remoteParticipants.map((p) => (
                    <RemoteVideoTile
                      key={p.scopeKey}
                      participant={p}
                      stream={remoteStreams[p.scopeKey]}
                    />
                  ))}
                </div>
              ) : hasRemoteVideo ? (
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 p-6">
                  <img
                    src={call.peer.avatarUrl}
                    alt={call.peer.displayName}
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 rounded-full object-cover ring-2 ring-white/25"
                  />
                  <p className="text-xs text-zinc-400">Waiting for peer video…</p>
                </div>
              )}

              {/* Local Self-View PiP */}
              {hasLocalVideo && (
                <div className="absolute bottom-3 right-3 z-20 w-24 h-32 sm:w-36 sm:h-24 rounded-2xl overflow-hidden ring-2 ring-white/30 shadow-xl bg-black">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      facingMode === 'user' ? 'scale-x-[-1]' : ''
                    }`}
                  />
                </div>
              )}

              <div className="absolute top-3.5 left-3.5 z-20 px-3 py-1.5 rounded-xl bg-black/55 backdrop-blur-md text-left">
                <p className="text-xs font-bold leading-tight">{callTitle}</p>
                <p className="text-[11px] font-mono text-emerald-300 tabular-nums">
                  {formatCallDuration(elapsedMs)}
                </p>
              </div>
            </div>
          ) : (
            <div className={`px-7 space-y-5 ${fullScreen ? 'flex-1 flex flex-col justify-center' : 'pt-10'}`}>
              <div className="relative w-28 h-28 mx-auto flex items-center justify-center">
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-full border-2 pointer-events-none reco-status-ripple ${
                    isActive ? 'border-emerald-400/60' : 'border-[#FF3B5C]/70'
                  }`}
                />
                <span
                  aria-hidden="true"
                  className={`absolute -inset-2 rounded-full blur-lg pointer-events-none reco-status-halo ${
                    isActive
                      ? 'bg-emerald-500/30'
                      : call.mode === 'video'
                        ? 'bg-gradient-to-tr from-indigo-500/45 to-[#A855F7]/40'
                        : 'bg-gradient-to-tr from-[#FF3B5C]/40 to-[#A855F7]/35'
                  }`}
                />
                <img
                  src={call.peer.avatarUrl}
                  alt={call.peer.displayName}
                  referrerPolicy="no-referrer"
                  className="relative z-10 w-24 h-24 rounded-full object-cover ring-2 ring-white/25"
                />
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">
                  {isIncomingRinging
                    ? call.isGroupInvite
                      ? `Group ${call.mode === 'video' ? 'Video' : 'Voice'} Invite`
                      : call.mode === 'video'
                        ? 'Incoming Video Call'
                        : 'Incoming Voice Call'
                    : isOutgoingRinging
                      ? call.mode === 'video'
                        ? 'Calling Video…'
                        : 'Ringing…'
                      : isMultiParty
                        ? `Group Voice Call · ${remoteParticipants.length + 1} Live`
                        : 'In-App Voice Session'}
                </p>
                <h2 className="font-display text-2xl font-bold truncate">
                  {isMultiParty
                    ? `${call.peer.displayName} + ${remoteParticipants.length - 1}`
                    : call.peer.displayName}
                </h2>
                <p className="text-xs font-mono text-zinc-400 tabular-nums">
                  {isActive ? formatCallDuration(elapsedMs) : `ID: ${call.peer.publicId}`}
                </p>
              </div>

              {isMultiParty && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {remoteParticipants.map((p) => (
                    <div
                      key={p.scopeKey}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/10 text-xs text-white"
                    >
                      <img
                        src={p.avatarUrl}
                        alt={p.displayName}
                        referrerPolicy="no-referrer"
                        className="w-5 h-5 rounded-full object-cover"
                      />
                      <span className="truncate max-w-[100px]">{p.displayName}</span>
                    </div>
                  ))}
                </div>
              )}

              {isActive && (
                <div className="inline-flex items-center justify-center gap-2 text-emerald-300 text-xs font-medium mx-auto">
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Connected · Live Audio</span>
                </div>
              )}
            </div>
          )}

          {/* Add Call (Invite Online Friend into Active Voice/Video Session) Sheet */}
          {addCallOpen && isActive && (
            <div className="mx-4 mt-3 p-3 rounded-2xl bg-white/[0.07] border border-white/15 text-left space-y-2.5 max-h-48 overflow-y-auto">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                  Add Friend to Call
                </p>
                <button
                  type="button"
                  onClick={() => setAddCallOpen(false)}
                  aria-label="Close add call picker"
                  className="w-7 h-7 rounded-lg hover:bg-white/10 text-zinc-400 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {invitableFriends.length === 0 ? (
                <p className="text-xs text-zinc-400 py-2">
                  No other online friends available to add right now.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {invitableFriends.map((friend) => (
                    <div
                      key={friend.scopeKey}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-black/30"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <img
                          src={friend.avatarUrl}
                          alt={friend.displayName}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-full object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">
                            {friend.displayName}
                          </p>
                          <p className="text-[10px] text-emerald-300">Online</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onAddCallParticipant?.(friend);
                          setAddCallOpen(false);
                        }}
                        className="min-h-[34px] px-3 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        Add
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Call Controls Bar */}
          <div className="p-5 flex flex-wrap items-center justify-center gap-3 shrink-0">
            {isIncomingRinging ? (
              <>
                <button
                  type="button"
                  onClick={onDeclineOrEnd}
                  aria-label="Decline call"
                  className="w-14 h-14 rounded-full bg-[#FF3B5C] hover:bg-[#e82d4d] text-white flex items-center justify-center shadow-lg transition-transform hover:scale-105"
                >
                  <PhoneOff className="w-6 h-6" />
                </button>
                <button
                  type="button"
                  onClick={onAccept}
                  aria-label={call.mode === 'video' ? 'Accept video call' : 'Accept voice call'}
                  className={`w-14 h-14 rounded-full text-white flex items-center justify-center shadow-lg transition-transform hover:scale-105 ${
                    call.mode === 'video'
                      ? 'bg-indigo-500 hover:bg-indigo-600'
                      : 'bg-emerald-500 hover:bg-emerald-600'
                  }`}
                >
                  {call.mode === 'video' ? (
                    <Video className="w-6 h-6" />
                  ) : (
                    <Phone className="w-6 h-6" />
                  )}
                </button>
              </>
            ) : (
              <>
                {isActive && (
                  <button
                    type="button"
                    onClick={onToggleMic}
                    aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                    title={micMuted ? 'Unmute' : 'Mute'}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                      micMuted
                        ? 'bg-white text-[#111114]'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    {micMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  </button>
                )}

                {isActive && call.mode === 'video' && (
                  <button
                    type="button"
                    onClick={onToggleCamera}
                    aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                    title={cameraOff ? 'Camera On' : 'Camera Off'}
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                      cameraOff
                        ? 'bg-white text-[#111114]'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                  </button>
                )}

                {/* Switch Camera Front / Back */}
                {isActive && call.mode === 'video' && onSwitchCamera && (
                  <button
                    type="button"
                    onClick={onSwitchCamera}
                    disabled={cameraOff}
                    aria-label="Switch front or back camera"
                    title={
                      facingMode === 'user' ? 'Switch to Back Camera' : 'Switch to Front Camera'
                    }
                    className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors disabled:opacity-40"
                  >
                    <SwitchCamera className="w-5 h-5" />
                  </button>
                )}

                {/* Toggle In-Call Chat Preview */}
                {!isIncomingRinging && onSendCallMessage && (
                  <button
                    type="button"
                    onClick={() => setChatExpanded((v) => !v)}
                    aria-label="Toggle call messages"
                    title="Call Chat"
                    className={`relative w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                      chatExpanded
                        ? 'bg-white text-[#111114]'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    <MessageSquare className="w-5 h-5" />
                    {callMessages.length > 0 && !chatExpanded && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF3B5C] text-[10px] font-bold text-white flex items-center justify-center">
                        {Math.min(callMessages.length, 99)}
                      </span>
                    )}
                  </button>
                )}

                {/* Add Call (Invite Friends) */}
                {isActive && onAddCallParticipant && (
                  <button
                    type="button"
                    onClick={() => setAddCallOpen((v) => !v)}
                    aria-label="Add friend to call"
                    title="Add Call"
                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                      addCallOpen
                        ? 'bg-white text-[#111114]'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    <UserPlus className="w-5 h-5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onDeclineOrEnd}
                  aria-label="End call"
                  className="w-13 h-13 rounded-full bg-[#FF3B5C] hover:bg-[#e82d4d] text-white flex items-center justify-center shadow-lg transition-transform hover:scale-105"
                >
                  <PhoneOff className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Persistent In-Call Typing Bar (accessible during both Voice & Video calls) */}
          {!isIncomingRinging && onSendCallMessage && (
            <div className="border-t border-white/10 bg-black/35 px-3.5 py-2.5 text-left space-y-2 shrink-0">
              {chatExpanded && (
                <div
                  ref={chatScrollRef}
                  className="max-h-28 overflow-y-auto space-y-1.5 pr-1 text-xs"
                >
                  {callMessages.length === 0 ? (
                    <p className="text-[11px] text-zinc-400">
                      Send a quick message while staying on the call.
                    </p>
                  ) : (
                    callMessages.slice(-20).map((m) => (
                      <div
                        key={m.id}
                        className={`flex ${m.isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[85%] px-2.5 py-1.5 rounded-xl text-[11px] leading-snug ${
                            m.isMine
                              ? 'bg-[#FF3B5C] text-white'
                              : 'bg-white/12 text-zinc-100'
                          }`}
                        >
                          {!m.isMine && (
                            <span className="font-bold text-zinc-300 mr-1.5">{m.senderName}:</span>
                          )}
                          <span>{m.text}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
              <form onSubmit={handleSubmitChat} className="flex items-center gap-2">
                <input
                  type="text"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  onFocus={() => setChatExpanded(true)}
                  placeholder={`Message ${callTitle}…`}
                  className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]/70"
                />
                <button
                  type="submit"
                  disabled={!chatDraft.trim() || sendingChat}
                  aria-label="Send in-call message"
                  className="w-10 h-10 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
