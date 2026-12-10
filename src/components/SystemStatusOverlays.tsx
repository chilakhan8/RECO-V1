import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Headphones,
  Loader2,
  Megaphone,
  MessageSquare,
  Send,
  ShieldAlert,
  Volume2,
  X,
} from 'lucide-react';
import {
  fetchMyHelplineApi,
  fetchMyWarningsApi,
  sendMyHelplineApi,
} from '../lib/api';
import type {
  AdminWarningMessage,
  HelpSmsMessage,
  MaintenanceState,
  NoticeBoardState,
  UserSuspensionRecord,
} from '../types';

export function playVoiceAlert(text: string) {
  if (typeof window === 'undefined') return;
  // Subtle pleasant chime via Web Audio API
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(528, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
      window.setTimeout(() => void ctx.close().catch(() => {}), 500);
    }
  } catch {
    // ignore audio policy block
  }

  try {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 0.96;
      utter.pitch = 1.0;
      utter.volume = 1.0;
      window.speechSynthesis.speak(utter);
    }
  } catch {
    // ignore speech synthesis restrictions
  }
}

function formatLiveCountdown(iso: string | null | undefined, nowMs: number): {
  label: string;
  expired: boolean;
} {
  if (!iso) return { label: 'Permanent Suspension', expired: false };
  const diff = new Date(iso).getTime() - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return { label: '00:00:00', expired: true };
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return { label: `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`, expired: false };
  }
  return { label: `${pad(hours)} : ${pad(mins)} : ${pad(secs)}`, expired: false };
}

function NamasteLogoSvg({ className = 'w-16 h-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Radiating warm aura rays */}
      <path
        d="M32 6V12M16 12L20 16M48 12L44 16M10 26H15M54 26H49"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity="0.7"
      />
      {/* Left folded palm */}
      <path
        d="M31.5 18C30 18 28.5 19.6 27.6 22.4L21.5 38.5C20.6 40.9 21.8 43.6 24.2 44.6L30.5 47.2C31.2 47.5 31.5 47.1 31.5 46.2V18Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* Right folded palm */}
      <path
        d="M32.5 18C34 18 35.5 19.6 36.4 22.4L42.5 38.5C43.4 40.9 42.2 43.6 39.8 44.6L33.5 47.2C32.8 47.5 32.5 47.1 32.5 46.2V18Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      {/* Wrists / base */}
      <path
        d="M23 45L19 54H29L31.5 47.5M41 45L45 54H35L32.5 47.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ==================== Owner Support Helpline (Text-Only Drawer) ==================== */

export function OwnerSupportHelplineModal({
  open,
  helpNonce,
  onClose,
  onMessagesRead,
  onNotify,
}: {
  open: boolean;
  helpNonce: number;
  onClose: () => void;
  onMessagesRead?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [messages, setMessages] = useState<HelpSmsMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchMyHelplineApi();
      setMessages(res.messages);
      onMessagesRead?.();
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [onMessagesRead]);

  useEffect(() => {
    if (!open) return;
    void loadMessages();
  }, [open, helpNonce, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, open]);

  if (!open) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const res = await sendMyHelplineApi(text.trim());
      setMessages(res.messages);
      setText('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send help request.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Owner Support Helpline"
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md h-[78dvh] rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#FF3B5C]/15 text-[#FF3B5C] flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-[#111114] dark:text-white truncate">
                Owner Support Helpline
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Text-only direct helpline &amp; suspension appeal SMS
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Support Helpline"
            className="w-8 h-8 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-zinc-500 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading && messages.length === 0 ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading conversation…</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-zinc-400 mx-auto" />
              <p className="text-xs font-semibold text-[#111114] dark:text-white">
                Send a text message to RECO Pro Owner Support
              </p>
              <p className="text-[11px] text-zinc-500 max-w-xs mx-auto">
                Describe your issue or submit a suspension appeal. This channel is text-only.
              </p>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.from === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-xs leading-relaxed ${
                    m.from === 'user'
                      ? 'bg-[#FF3B5C] text-white'
                      : 'bg-black/[0.06] dark:bg-white/[0.1] text-[#111114] dark:text-white'
                  }`}
                >
                  {m.from === 'admin' && (
                    <span className="block text-[10px] font-bold text-[#FF3B5C] mb-0.5">
                      Owner Support
                    </span>
                  )}
                  {m.text}
                </div>
                <span className="text-[9px] text-zinc-400 mt-0.5 px-1">
                  {new Date(m.createdAt).toLocaleTimeString(undefined, {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={handleSend}
          className="p-3 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2"
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={800}
            placeholder="Write a text-only help SMS..."
            className="flex-1 h-10 px-3.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.08] text-xs text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="h-10 px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}

/* ==================== Warning Management Thread (Member View) ==================== */

export function WarningManagementModal({
  open,
  warningNonce,
  onClose,
  onWarningsRead,
}: {
  open: boolean;
  warningNonce: number;
  onClose: () => void;
  onWarningsRead?: () => void;
}) {
  const [warnings, setWarnings] = useState<AdminWarningMessage[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchMyWarningsApi()
      .then((res) => {
        setWarnings(res.warnings);
        onWarningsRead?.();
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [open, warningNonce, onWarningsRead]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Warning Management"
      className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[78dvh] rounded-2xl bg-white dark:bg-[#14141A] border border-amber-500/30 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 bg-amber-500/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-[#111114] dark:text-white truncate">
                Warning Management
              </h3>
              <p className="text-[11px] text-zinc-600 dark:text-zinc-300">
                Official account moderation notices from RECO Pro Admin
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Warning Management"
            className="w-8 h-8 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-zinc-500 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading notices…</span>
            </div>
          ) : warnings.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <p className="text-xs font-semibold text-[#111114] dark:text-white">
                Your account is in good standing
              </p>
              <p className="text-[11px] text-zinc-500">
                No official warnings have been issued to your account.
              </p>
            </div>
          ) : (
            warnings.map((w) => (
              <div
                key={w.id}
                className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300">
                    Official Admin Warning
                  </span>
                  <span className="text-[10px] text-zinc-400">
                    {new Date(w.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-[#111114] dark:text-white leading-relaxed">{w.text}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* ==================== Global Blurred Overlays (Maintenance & Suspended) ==================== */

export function SystemStatusOverlays({
  isOwner,
  maintenance,
  suspension,
  noticeBoard,
  helpNonce,
  onOpenAdminPanel,
  onRefreshStatus,
  onNotify,
}: {
  isOwner: boolean;
  maintenance: MaintenanceState;
  suspension: UserSuspensionRecord | null;
  noticeBoard?: NoticeBoardState;
  helpNonce: number;
  onOpenAdminPanel: () => void;
  onRefreshStatus: () => void;
  onNotify: (msg: string) => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [helplineOpen, setHelplineOpen] = useState(false);
  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<string[]>(() => {
    try {
      const raw = window.sessionStorage.getItem('reco_dismissed_notice_ids');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  const playedMaintVoiceRef = useRef(false);
  const playedSuspVoiceRef = useRef(false);

  const showSuspended = !isOwner && Boolean(suspension);
  const showMaintenance = !isOwner && !showSuspended && Boolean(maintenance.enabled);

  const hasNoticeContent = Boolean(
    noticeBoard?.enabled &&
      (noticeBoard.title?.trim() ||
        noticeBoard.text?.trim() ||
        noticeBoard.imageDataUrl ||
        noticeBoard.voiceDataUrl)
  );
  const noticeKey = noticeBoard?.id || noticeBoard?.updatedAt || 'default-notice';
  const showNoticeBoard =
    hasNoticeContent && !showSuspended && !showMaintenance && !dismissedNoticeIds.includes(noticeKey);

  const handleDismissNotice = useCallback(() => {
    setDismissedNoticeIds((prev) => {
      if (prev.includes(noticeKey)) return prev;
      const next = [...prev, noticeKey];
      try {
        window.sessionStorage.setItem('reco_dismissed_notice_ids', JSON.stringify(next));
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, [noticeKey]);

  useEffect(() => {
    if (!showSuspended && !showMaintenance && !(isOwner && maintenance.enabled)) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [showSuspended, showMaintenance, isOwner, maintenance.enabled]);

  // Trigger voice alert when Maintenance Mode activates for non-owner
  useEffect(() => {
    if (showMaintenance && !playedMaintVoiceRef.current) {
      playedMaintVoiceRef.current = true;
      playVoiceAlert(
        'Namaste. RECO Pro is currently under scheduled maintenance. Please check the countdown timer and return shortly.'
      );
    } else if (!showMaintenance) {
      playedMaintVoiceRef.current = false;
    }
  }, [showMaintenance]);

  // Trigger voice alert when Suspended Screen appears
  useEffect(() => {
    if (showSuspended && !playedSuspVoiceRef.current) {
      playedSuspVoiceRef.current = true;
      const durationText = suspension?.permanent
        ? 'permanently'
        : `until ${suspension?.untilAt ? new Date(suspension.untilAt).toLocaleString() : 'further notice'}`;
      playVoiceAlert(
        `Attention. Your account is suspended ${durationText}. You may tap the Owner Support Helpline button to submit an appeal.`
      );
    } else if (!showSuspended) {
      playedSuspVoiceRef.current = false;
    }
  }, [showSuspended, suspension?.permanent, suspension?.untilAt]);

  // Auto-refresh status once countdown hits zero
  const maintCountdown = formatLiveCountdown(maintenance.endsAt, nowMs);
  const suspCountdown = formatLiveCountdown(suspension?.untilAt, nowMs);

  useEffect(() => {
    if ((showMaintenance && maintCountdown.expired) || (showSuspended && suspCountdown.expired)) {
      onRefreshStatus();
    }
  }, [showMaintenance, maintCountdown.expired, showSuspended, suspCountdown.expired, onRefreshStatus]);

  return (
    <>
      {/* Compact Non-Blocking Banner for Owner while Maintenance Mode is Active */}
      {isOwner && maintenance.enabled && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[65] px-3.5 py-1.5 rounded-b-xl bg-amber-500 text-black text-xs font-bold shadow-lg flex items-center gap-2.5">
          <span>Maintenance Mode ACTIVE ({maintCountdown.label})</span>
          <button
            type="button"
            onClick={onOpenAdminPanel}
            className="px-2 py-0.5 rounded-md bg-black/15 hover:bg-black/25 text-[11px] font-bold"
          >
            Manage
          </button>
        </div>
      )}

      {/* Maintenance Mode Full-Screen Blurred Overlay */}
      {showMaintenance && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Maintenance Mode"
          className="fixed inset-0 z-[90] backdrop-blur-2xl bg-black/75 flex items-center justify-center p-5 text-white"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#14141A]/90 border border-amber-400/30 shadow-2xl p-7 text-center space-y-5">
            <div className="w-24 h-24 mx-auto rounded-full bg-gradient-to-br from-amber-400/25 via-[#FF3B5C]/25 to-purple-500/25 border border-amber-300/40 flex items-center justify-center text-amber-300 shadow-lg">
              <NamasteLogoSvg className="w-16 h-16" />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">
                Namaste · Scheduled Maintenance
              </p>
              <h2 className="font-display text-2xl font-bold text-white">
                We&apos;ll Be Right Back
              </h2>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {maintenance.message ||
                  'We are upgrading RECO Pro to serve you better. Thank you for your patience.'}
              </p>
            </div>

            <div className="rounded-2xl bg-white/[0.06] border border-white/10 py-4 px-5 space-y-1">
              <p className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold flex items-center justify-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-300" />
                <span>Estimated Time Remaining</span>
              </p>
              <p className="font-mono text-3xl font-bold tracking-wider text-amber-300 tabular-nums">
                {maintCountdown.label}
              </p>
            </div>

            <button
              type="button"
              onClick={() =>
                playVoiceAlert(
                  `Namaste. RECO Pro is under maintenance. Remaining time is ${maintCountdown.label}.`
                )
              }
              className="w-full min-h-[42px] rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold text-white inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Volume2 className="w-4 h-4 text-amber-300" />
              <span>Play Voice Announcement</span>
            </button>
          </div>
        </div>
      )}

      {/* Suspended Account Full-Screen Blurred Overlay */}
      {showSuspended && suspension && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Account Suspended"
          className="fixed inset-0 z-[95] backdrop-blur-2xl bg-black/80 flex items-center justify-center p-5 text-white"
        >
          <div className="w-full max-w-md rounded-3xl bg-[#14141A]/95 border border-[#FF3B5C]/40 shadow-2xl p-7 text-center space-y-5">
            <div className="w-20 h-20 mx-auto rounded-full bg-[#FF3B5C]/20 border border-[#FF3B5C]/40 flex items-center justify-center text-[#FF3B5C]">
              <ShieldAlert className="w-10 h-10" />
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold text-white">
                Your Account is Suspended
              </h2>
              <p className="text-xs text-zinc-300 leading-relaxed">{suspension.reason}</p>
            </div>

            <div className="rounded-2xl bg-[#FF3B5C]/10 border border-[#FF3B5C]/25 py-4 px-5 space-y-1">
              <p className="text-[11px] uppercase tracking-wider text-zinc-300 font-semibold">
                Suspension Duration Remaining
              </p>
              <p className="font-mono text-2xl font-bold text-[#FF3B5C] tabular-nums">
                {suspension.permanent ? 'Permanent Suspension' : suspCountdown.label}
              </p>
              {!suspension.permanent && suspension.untilAt && (
                <p className="text-[11px] text-zinc-400">
                  Lifts on {new Date(suspension.untilAt).toLocaleString()}
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => setHelplineOpen(true)}
                className="w-full min-h-[46px] rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg transition-colors"
              >
                <Headphones className="w-4 h-4" />
                <span>Contact Owner Support Helpline to Appeal</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  playVoiceAlert(
                    `Your account is suspended. ${suspension.permanent ? 'This suspension is permanent.' : `Time remaining is ${suspCountdown.label}.`} Tap the helpline button to submit an appeal.`
                  )
                }
                className="w-full min-h-[40px] rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold text-zinc-200 inline-flex items-center justify-center gap-2"
              >
                <Volume2 className="w-4 h-4 text-[#FF3B5C]" />
                <span>Replay Voice Alert</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Launch Notice Board Announcement Pop-up */}
      {showNoticeBoard && noticeBoard && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Notice Board"
          className="fixed inset-0 z-[72] bg-black/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleDismissNotice();
          }}
        >
          <div className="w-full max-w-md max-h-[88dvh] rounded-3xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-black/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-3 bg-gradient-to-r from-[#FF3B5C]/12 via-amber-500/8 to-transparent">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#FF3B5C] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#FF3B5C]/25">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#FF3B5C]">
                    Official Notice Board
                  </p>
                  <h2 className="font-display text-base font-bold text-[#111114] dark:text-white truncate">
                    {noticeBoard.title || 'Announcement from RECO Pro'}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={handleDismissNotice}
                aria-label="Close notice"
                className="w-11 h-11 rounded-xl hover:bg-black/[0.06] dark:hover:bg-white/[0.1] flex items-center justify-center text-zinc-500 dark:text-zinc-300 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {noticeBoard.imageDataUrl && (
                <div className="rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.1] bg-black/5">
                  <img
                    src={noticeBoard.imageDataUrl}
                    alt={noticeBoard.title || 'Notice image'}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-64 object-cover"
                  />
                </div>
              )}

              {noticeBoard.text && (
                <p className="text-sm text-[#111114] dark:text-zinc-100 leading-relaxed whitespace-pre-wrap">
                  {noticeBoard.text}
                </p>
              )}

              {noticeBoard.voiceDataUrl && (
                <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.07] dark:border-white/[0.1] p-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#111114] dark:text-white">
                    <Volume2 className="w-4 h-4 text-[#FF3B5C]" />
                    <span>Voice Notice Message</span>
                  </div>
                  <audio
                    controls
                    src={noticeBoard.voiceDataUrl}
                    className="w-full h-10"
                    preload="metadata"
                  />
                </div>
              )}

              {noticeBoard.updatedAt && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Posted {new Date(noticeBoard.updatedAt).toLocaleString()}
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-black/[0.07] dark:border-white/[0.08] flex justify-end">
              <button
                type="button"
                onClick={handleDismissNotice}
                className="min-h-[44px] px-5 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] text-sm font-bold hover:opacity-90 transition-opacity"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Appeal Support Helpline Drawer accessible directly from the Suspended Screen */}
      <OwnerSupportHelplineModal
        open={helplineOpen}
        helpNonce={helpNonce}
        onClose={() => setHelplineOpen(false)}
        onNotify={onNotify}
      />
    </>
  );
}
