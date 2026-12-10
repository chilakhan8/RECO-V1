import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  Radio,
  RefreshCw,
  Shield,
  Users,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import { ApiError, checkLiveRoomApi, createLiveRoomApi, joinLiveRoomApi } from '../lib/api';
import type { CreateRoomPayload, LiveRoomState, RoomPlaybackMode } from '../types';

interface JoinRoomModalProps {
  open: boolean;
  initialRoomId?: string;
  onClose: () => void;
  onRoomJoined: (room: LiveRoomState) => void;
}

export function JoinRoomModal({ open, initialRoomId, onClose, onRoomJoined }: JoinRoomModalProps) {
  const [step, setStep] = useState<'id' | 'password'>('id');
  const [roomId, setRoomId] = useState('');
  const [roomNameHint, setRoomNameHint] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; isNetwork?: boolean } | null>(null);

  useEffect(() => {
    if (open && initialRoomId) {
      const clean = initialRoomId.replace(/\D/g, '').slice(0, 8);
      if (clean.length === 8) {
        setRoomId(clean);
      }
    }
  }, [open, initialRoomId]);

  if (!open) return null;

  const resetAndClose = () => {
    setStep('id');
    setRoomId('');
    setRoomNameHint('');
    setPassword('');
    setError(null);
    setLoading(false);
    onClose();
  };

  const handleCheckOrDirectJoin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanId = roomId.replace(/\D/g, '').slice(0, 8);
    if (cleanId.length !== 8) {
      setError({ message: 'Please enter a complete 8-digit Room ID.' });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const check = await checkLiveRoomApi(cleanId);
      if (!check.exists) {
        setError({
          message: `No active Live Room found for #${cleanId}. Verify the Room ID is still open.`,
        });
        return;
      }
      if (check.isBlocked) {
        setError({ message: 'You have been blocked from rejoining this Room ID.' });
        return;
      }
      if (check.hasPassword) {
        setRoomId(cleanId);
        setRoomNameHint(check.roomName || `Room #${cleanId}`);
        setStep('password');
        return;
      }
      // Unsecured or host-invited room -> enter immediately
      const res = await joinLiveRoomApi(cleanId);
      resetAndClose();
      onRoomJoined(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        setError({
          message: 'Network fluctuation detected while checking the room. Tap Retry to try again.',
          isNetwork: true,
        });
      } else {
        setError({
          message: err instanceof Error ? err.message : 'Unable to join room right now.',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanPw = password.replace(/\D/g, '').trim();
    if (!cleanPw) {
      setError({ message: 'Please enter the numeric Room Password.' });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await joinLiveRoomApi(roomId, cleanPw);
      resetAndClose();
      onRoomJoined(res.room);
    } catch (err) {
      if (err instanceof ApiError && err.isNetworkError) {
        setError({
          message: 'Connection interrupted while verifying password. Tap Retry to continue.',
          isNetwork: true,
        });
      } else {
        setError({
          message: err instanceof Error ? err.message : 'Incorrect room password. Entry restricted.',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Join Live Room"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) resetAndClose();
      }}
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] flex flex-col rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center">
              {step === 'id' ? <Radio className="w-5 h-5" /> : <KeyRound className="w-5 h-5" />}
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-[#111114] dark:text-white">
                {step === 'id' ? 'Join Room' : 'Enter Room Password'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {step === 'id'
                  ? 'Enter or paste an 8-digit Room ID to join live'
                  : `${roomNameHint} · Room #${roomId}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Close modal"
            className="w-9 h-9 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-zinc-500 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {step === 'id' ? (
          <form onSubmit={handleCheckOrDirectJoin} className="p-5 space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label
                  htmlFor="join-room-id-input"
                  className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
                >
                  Enter Room ID
                </label>
                <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                  {roomId.length}/8 digits
                </span>
              </div>
              <input
                id="join-room-id-input"
                type="text"
                inputMode="numeric"
                autoFocus
                value={roomId}
                onChange={(e) => {
                  // Cleanly accepts pasted "ID #48291037" or "4829 1037"
                  setRoomId(e.target.value.replace(/\D/g, '').slice(0, 8));
                  setError(null);
                }}
                placeholder="e.g. 48291037"
                className="w-full h-12 px-4 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] font-mono text-lg tracking-[0.25em] text-center text-[#111114] dark:text-white placeholder:tracking-normal placeholder:text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
              />
            </div>

            {error && (
              <div
                className={`text-xs font-medium px-3 py-2.5 rounded-xl flex items-start justify-between gap-2.5 ${
                  error.isNetwork
                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25'
                    : 'bg-[#FF3B5C]/10 text-[#FF3B5C]'
                }`}
              >
                <div className="flex items-start gap-2">
                  {error.isNetwork && <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />}
                  <span>{error.message}</span>
                </div>
                {error.isNetwork && (
                  <button
                    type="button"
                    onClick={() => void handleCheckOrDirectJoin()}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetAndClose}
                className="min-h-[42px] px-4 rounded-xl text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || roomId.length !== 8}
                className="min-h-[42px] px-5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-45 transition-colors"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Connecting…</span>
                  </>
                ) : (
                  <>
                    <span>Continue</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handlePasswordSubmit} className="p-5 space-y-4">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center gap-2.5 text-xs text-amber-700 dark:text-amber-300">
              <Lock className="w-4 h-4 shrink-0" />
              <span>This room is secured. Enter the numeric room password to enter.</span>
            </div>

            <div>
              <label
                htmlFor="join-room-pw-input"
                className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2"
              >
                Enter Room Password
              </label>
              <input
                id="join-room-pw-input"
                type="password"
                inputMode="numeric"
                autoFocus
                maxLength={12}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value.replace(/\D/g, '').slice(0, 12));
                  setError(null);
                }}
                placeholder="Numeric entry key"
                className="w-full h-12 px-4 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] font-mono text-lg tracking-[0.25em] text-center text-[#111114] dark:text-white placeholder:tracking-normal placeholder:text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
              />
            </div>

            {error && (
              <div
                className={`text-xs font-medium px-3 py-2.5 rounded-xl flex items-start justify-between gap-2.5 ${
                  error.isNetwork
                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25'
                    : 'bg-[#FF3B5C]/10 text-[#FF3B5C]'
                }`}
              >
                <div className="flex items-start gap-2">
                  {error.isNetwork && <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />}
                  <span>{error.message}</span>
                </div>
                {error.isNetwork && (
                  <button
                    type="button"
                    onClick={() => void handlePasswordSubmit()}
                    className="px-2.5 py-1 rounded-lg bg-amber-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setStep('id');
                  setPassword('');
                  setError(null);
                }}
                className="min-h-[42px] px-3 rounded-xl text-xs font-semibold text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
              >
                Change Room ID
              </button>
              <button
                type="submit"
                disabled={loading || !password.trim()}
                className="min-h-[42px] px-5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-45 transition-colors"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying…</span>
                  </>
                ) : (
                  <>
                    <span>Enter Room</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

interface CreateRoomModalProps {
  open: boolean;
  onClose: () => void;
  onRoomCreated: (room: LiveRoomState) => void;
}

const PLAYBACK_MODE_OPTIONS: Array<{
  id: RoomPlaybackMode;
  label: string;
  description: string;
}> = [
  {
    id: 'selected',
    label: 'Host Selection Permission',
    description: 'Designate specific members as authorized DJs & speakers, or keep control for yourself.',
  },
  {
    id: 'public',
    label: 'Public Playback',
    description: 'All room attendees can queue and play tracks.',
  },
];

export function CreateRoomModal({ open, onClose, onRoomCreated }: CreateRoomModalProps) {
  const [name, setName] = useState('');
  const [maxMembers, setMaxMembers] = useState(30);
  const [playbackMode, setPlaybackMode] = useState<RoomPlaybackMode>('selected');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [smsEnabled, setSmsEnabled] = useState(true);
  const [hasPassword, setHasPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanPw = password.replace(/\D/g, '').trim();
    if (hasPassword && (cleanPw.length < 4 || cleanPw.length > 12)) {
      setError('Set Password requires a 4 to 12 digit numeric key.');
      return;
    }

    const payload: CreateRoomPayload = {
      name: name.trim() || undefined,
      maxMembers: Math.max(2, Math.min(30, maxMembers)),
      playbackMode,
      voiceEnabled,
      hostSelectionVoice: playbackMode === 'selected',
      videoEnabled,
      smsEnabled,
      hasPassword,
      ...(hasPassword ? { password: cleanPw } : {}),
    };

    setLoading(true);
    try {
      const res = await createLiveRoomApi(payload);
      setName('');
      setPassword('');
      setHasPassword(false);
      setError(null);
      onClose();
      onRoomCreated(res.room);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start room right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create Live Room"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.1] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center">
              <Radio className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-[#111114] dark:text-white">
                Create Live Room
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Configure capacity, playback permissions, voice, and security
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create room modal"
            className="w-9 h-9 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-zinc-500 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Optional Room Title */}
          <div>
            <label
              htmlFor="create-room-name"
              className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-1.5"
            >
              Room Name (Optional)
            </label>
            <input
              id="create-room-name"
              type="text"
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Late Night Lo-Fi Lounge"
              className="w-full h-11 px-3.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-sm text-[#111114] dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
          </div>

          {/* Capacity Management (Default 30, customizable downward) */}
          <div className="p-4 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#FF3B5C]" />
                <span className="text-sm font-semibold text-[#111114] dark:text-white">
                  Max Participants
                </span>
              </div>
              <span className="font-mono text-sm font-bold text-[#FF3B5C] tabular-nums">
                {maxMembers} / 30
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={30}
              step={1}
              value={maxMembers}
              onChange={(e) => setMaxMembers(Number(e.target.value))}
              aria-label="Maximum room participants"
              className="w-full accent-[#FF3B5C] cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono text-zinc-500">
              <span>2 min</span>
              <span>Default: 30 max</span>
            </div>
          </div>

          {/* Host Permission Toggles (Mutually Exclusive Playback States) */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Playback Control Permission
            </p>
            <div className="grid grid-cols-1 gap-2">
              {PLAYBACK_MODE_OPTIONS.map((opt) => {
                const selected = playbackMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setPlaybackMode(opt.id)}
                    className={`w-full p-3 rounded-xl border text-left flex items-start gap-3 transition-colors ${
                      selected
                        ? 'border-[#FF3B5C] bg-[#FF3B5C]/[0.08]'
                        : 'border-black/[0.08] dark:border-white/[0.08] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        selected ? 'border-[#FF3B5C]' : 'border-zinc-400'
                      }`}
                    >
                      {selected && <span className="w-2 h-2 rounded-full bg-[#FF3B5C]" />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111114] dark:text-white">
                        {opt.label}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {opt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Communication Controls */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Communication Controls
            </p>

            {/* Voice Conversation */}
            <div className="p-3.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Mic className="w-4 h-4 text-[#FF3B5C] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#111114] dark:text-white">
                    Voice Conversation
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Allow in-room live microphone routing
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={voiceEnabled}
                aria-label="Toggle Voice Conversation"
                onClick={() => setVoiceEnabled((v) => !v)}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                  voiceEnabled ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    voiceEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Video Call & Screen Sharing Toggle (positioned between Voice and Room SMS) */}
            <div className="p-3.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Video className="w-4 h-4 text-[#FF3B5C] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#111114] dark:text-white">
                    Video &amp; Screen Sharing
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    3×3 live video grid plus screen sharing in room
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={videoEnabled}
                aria-label="Toggle Video and Screen Sharing"
                onClick={() => setVideoEnabled((v) => !v)}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                  videoEnabled ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    videoEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Room SMS */}
            <div className="p-3.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <MessageSquare className="w-4 h-4 text-[#FF3B5C] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#111114] dark:text-white">
                    Room SMS
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Enable in-room text messaging tab
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={smsEnabled}
                aria-label="Toggle Room SMS"
                onClick={() => setSmsEnabled((v) => !v)}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                  smsEnabled ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    smsEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Security Setup: Set Password */}
          <div className="p-3.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Shield className="w-4 h-4 text-[#FF3B5C] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#111114] dark:text-white">
                    Set Password
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Require a numeric entry key for attendees
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={hasPassword}
                onClick={() => {
                  setHasPassword((v) => !v);
                  setError(null);
                }}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                  hasPassword ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    hasPassword ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {hasPassword && (
              <div>
                <label
                  htmlFor="create-room-password"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5"
                >
                  Mandatory Numeric Entry Key (4–12 digits)
                </label>
                <input
                  id="create-room-password"
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value.replace(/\D/g, '').slice(0, 12));
                    setError(null);
                  }}
                  placeholder="e.g. 2580"
                  className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.14] font-mono text-base tracking-[0.2em] text-[#111114] dark:text-white placeholder:tracking-normal placeholder:text-sm placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                />
              </div>
            )}
          </div>

          </div>

          <div className="shrink-0 px-5 py-3.5 border-t border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#141418] space-y-2.5">
            {error && (
              <p className="text-xs font-medium text-[#FF3B5C] bg-[#FF3B5C]/10 px-3 py-2 rounded-xl">
                {error}
              </p>
            )}

            {/* Prominent Start Room Button (always visible & clickable in pinned footer) */}
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white font-display text-base font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-[#FF3B5C]/25 disabled:opacity-50 transition-colors"
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Starting Room…</span>
                </>
              ) : (
                <>
                  <Radio className="w-5 h-5" />
                  <span>Start Room</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
