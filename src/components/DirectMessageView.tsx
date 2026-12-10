import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Loader2,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Send,
  User,
  Video,
} from 'lucide-react';
import { formatLastSeen } from '../lib/clientCache';
import type { DirectMessage, SocialUserProfile } from '../types';

interface DirectMessageViewProps {
  myScopeKey: string;
  myAvatarUrl: string;
  peer: SocialUserProfile;
  messages: DirectMessage[];
  loading: boolean;
  onBack: () => void;
  onViewProfile: (peer: SocialUserProfile) => void;
  onSendMessage: (peerScopeKey: string, text: string) => Promise<void>;
  onStartVoiceCall: (peer: SocialUserProfile) => void;
  onStartVideoCall: (peer: SocialUserProfile) => void;
  hasBottomMiniPlayer?: boolean;
}

function formatMessageTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (sameDay) {
    return dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDuration(sec: number): string {
  const total = Math.max(0, Math.floor(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function DirectMessageView({
  myScopeKey,
  myAvatarUrl,
  peer,
  messages,
  loading,
  onBack,
  onViewProfile,
  onSendMessage,
  onStartVoiceCall,
  onStartVideoCall,
  hasBottomMiniPlayer = false,
}: DirectMessageViewProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, peer.scopeKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending) return;
    setSending(true);
    try {
      await onSendMessage(peer.scopeKey, clean);
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className={`max-w-3xl mx-auto flex flex-col px-3 sm:px-6 py-3 ${
        hasBottomMiniPlayer ? 'h-[calc(100dvh-11.5rem)]' : 'h-[calc(100dvh-7rem)]'
      }`}
    >
      {/* DM Thread Header */}
      <div className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-3 shrink-0 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Chat"
            className="w-9 h-9 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => onViewProfile(peer)}
            className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-90 transition-opacity"
          >
            <span className="relative shrink-0">
              <img
                src={peer.avatarUrl}
                alt={peer.displayName}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
              />
              {peer.online && (
                <span
                  aria-label="Online"
                  className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#141418]"
                />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#111114] dark:text-white truncate">
                {peer.displayName}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {peer.online ? 'Online · Tap for profile' : formatLastSeen(peer.lastSeenAt)}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onViewProfile(peer)}
            aria-label={`View ${peer.displayName}'s profile`}
            title="View Profile"
            className="w-9 h-9 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-zinc-700 dark:text-zinc-200 flex items-center justify-center transition-colors"
          >
            <User className="w-4 h-4" />
          </button>

          {/* Direct Voice Calling Button — active ONLY when recipient is Online */}
          <button
            type="button"
            disabled={!peer.online}
            onClick={() => onStartVoiceCall(peer)}
            aria-label={
              peer.online
                ? `Start voice call with ${peer.displayName}`
                : `${peer.displayName} is offline`
            }
            title={
              peer.online
                ? `Voice call ${peer.displayName}`
                : 'Direct voice calling is only available when your friend is Online'
            }
            className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              peer.online
                ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-xs'
                : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-400 cursor-not-allowed'
            }`}
          >
            <Phone className="w-4 h-4" />
            <span className="hidden sm:inline">{peer.online ? 'Call' : 'Offline'}</span>
          </button>

          {/* Direct Video Calling Button — active ONLY when recipient is Online */}
          <button
            type="button"
            disabled={!peer.online}
            onClick={() => onStartVideoCall(peer)}
            aria-label={
              peer.online
                ? `Start video call with ${peer.displayName}`
                : `${peer.displayName} is offline`
            }
            title={
              peer.online
                ? `Video call ${peer.displayName}`
                : 'Direct video calling is only available when your friend is Online'
            }
            className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              peer.online
                ? 'bg-indigo-500 hover:bg-indigo-600 text-white shadow-xs'
                : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-400 cursor-not-allowed'
            }`}
          >
            <Video className="w-4 h-4" />
            <span className="hidden sm:inline">Video</span>
          </button>
        </div>
      </div>

      {/* Chronological 1-on-1 Message & Permanent Call History Stream */}
      <div className="flex-1 overflow-y-auto py-4 px-1 space-y-3">
        {loading && messages.length === 0 ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#FF3B5C]" />
            <span>Loading conversation…</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-14 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[#111114] dark:text-white">
              Start chatting with {peer.displayName}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Send a 1-on-1 message or start a voice or video call whenever they are online.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isMine = m.fromScopeKey === myScopeKey;

            // Permanent Voice / Video Call History Card inline in chat thread
            if (m.kind === 'call' && m.callMeta) {
              const isVideoCall = m.callMeta.mode === 'video';
              const isMissedOrDeclined =
                m.callMeta.outcome === 'missed' ||
                m.callMeta.outcome === 'declined' ||
                m.callMeta.outcome === 'cancelled';
              const titleText = isMine
                ? isVideoCall
                  ? 'Outgoing Video Call'
                  : 'Outgoing Voice Call'
                : isMissedOrDeclined && m.callMeta.outcome !== 'declined'
                  ? isVideoCall
                    ? 'Missed Video Call'
                    : 'Missed Voice Call'
                  : isVideoCall
                    ? 'Incoming Video Call'
                    : 'Incoming Voice Call';

              const detailText =
                m.callMeta.durationSec > 0
                  ? formatDuration(m.callMeta.durationSec)
                  : m.callMeta.outcome === 'declined'
                    ? 'Declined'
                    : m.callMeta.outcome === 'cancelled'
                      ? isMine
                        ? 'Cancelled'
                        : 'Missed'
                      : 'No answer';

              return (
                <div
                  key={m.id}
                  className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
                >
                  {!isMine && (
                    <img
                      src={m.senderAvatar || peer.avatarUrl}
                      alt={m.senderName}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover shrink-0 mb-0.5 ring-1 ring-black/10 dark:ring-white/10"
                    />
                  )}
                  <div
                    className={`min-w-[215px] max-w-[82%] rounded-2xl px-3.5 py-2.5 border shadow-xs flex items-center gap-3 ${
                      isMine
                        ? 'bg-white dark:bg-[#1B1B24] border-black/[0.08] dark:border-white/[0.1] rounded-br-md'
                        : 'bg-white dark:bg-[#1B1B24] border-black/[0.08] dark:border-white/[0.1] rounded-bl-md'
                    }`}
                  >
                    <span
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isMissedOrDeclined
                          ? 'bg-[#FF3B5C]/12 text-[#FF3B5C]'
                          : isVideoCall
                            ? 'bg-indigo-500/15 text-indigo-500 dark:text-indigo-400'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {isVideoCall ? (
                        <Video className="w-4 h-4" />
                      ) : isMissedOrDeclined && !isMine ? (
                        <PhoneMissed className="w-4 h-4" />
                      ) : isMine ? (
                        <PhoneOutgoing className="w-4 h-4" />
                      ) : (
                        <PhoneIncoming className="w-4 h-4" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#111114] dark:text-white truncate">
                        {titleText}
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                        {detailText} · {formatMessageTime(m.createdAt)}
                      </p>
                    </div>

                    {peer.online && (
                      <button
                        type="button"
                        onClick={() =>
                          isVideoCall ? onStartVideoCall(peer) : onStartVoiceCall(peer)
                        }
                        aria-label={isVideoCall ? 'Video call back' : 'Voice call back'}
                        title={isVideoCall ? 'Video call back' : 'Voice call back'}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                          isVideoCall
                            ? 'bg-indigo-500/12 hover:bg-indigo-500 text-indigo-500 hover:text-white'
                            : 'bg-emerald-500/12 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white'
                        }`}
                      >
                        {isVideoCall ? (
                          <Video className="w-3.5 h-3.5" />
                        ) : (
                          <Phone className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                  {isMine && (
                    <img
                      src={myAvatarUrl}
                      alt="You"
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover shrink-0 mb-0.5 ring-1 ring-black/10 dark:ring-white/10"
                    />
                  )}
                </div>
              );
            }

            return (
              <div
                key={m.id}
                className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                {!isMine && (
                  <img
                    src={m.senderAvatar || peer.avatarUrl}
                    alt={m.senderName}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover shrink-0 mb-0.5 ring-1 ring-black/10 dark:ring-white/10"
                  />
                )}
                <div
                  className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-xs ${
                    isMine
                      ? 'bg-[#FF3B5C] text-white rounded-br-md'
                      : 'bg-white dark:bg-[#1B1B22] text-[#111114] dark:text-white border border-black/[0.07] dark:border-white/[0.08] rounded-bl-md'
                  }`}
                >
                  <p className="break-words whitespace-pre-wrap">{m.text}</p>
                  <p
                    className={`text-[10px] mt-1 font-mono tabular-nums ${
                      isMine ? 'text-white/75 text-right' : 'text-zinc-400 text-left'
                    }`}
                  >
                    {formatMessageTime(m.createdAt)}
                  </p>
                </div>
                {isMine && (
                  <img
                    src={myAvatarUrl}
                    alt="You"
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover shrink-0 mb-0.5 ring-1 ring-black/10 dark:ring-white/10"
                  />
                )}
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Message Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] p-2 flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={1000}
          placeholder={`Message ${peer.displayName}...`}
          className="flex-1 h-10 px-3 rounded-xl text-sm bg-black/[0.04] dark:bg-white/[0.07] text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          aria-label="Send message"
          className="min-w-[44px] h-10 px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 transition-colors shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}

