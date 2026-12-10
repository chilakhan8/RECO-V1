import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Loader2, Phone, Send, Users, Video } from 'lucide-react';
import type { CallMode, GroupChat, GroupMessage } from '../types';

interface GroupChatViewProps {
  group: GroupChat;
  myScopeKey: string;
  messages: GroupMessage[];
  onBack: () => void;
  onLoadMessages: (groupId: string) => Promise<void>;
  onSendMessage: (groupId: string, text: string) => Promise<void>;
  onStartGroupCall: (group: GroupChat, mode: CallMode) => void;
  hasBottomMiniPlayer?: boolean;
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function GroupChatView({
  group,
  myScopeKey,
  messages,
  onBack,
  onLoadMessages,
  onSendMessage,
  onStartGroupCall,
  hasBottomMiniPlayer = false,
}: GroupChatViewProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void onLoadMessages(group.groupId).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [group.groupId, onLoadMessages]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending) return;
    setSending(true);
    try {
      await onSendMessage(group.groupId, clean);
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  const onlineCount = group.members.filter((m) => m.online).length;

  return (
    <div
      className={`max-w-3xl mx-auto px-3 sm:px-4 pt-3 flex flex-col ${
        hasBottomMiniPlayer
          ? 'h-[calc(100dvh-12.5rem)] pb-2'
          : 'h-[calc(100dvh-8rem)] pb-2'
      }`}
    >
      <div className="flex-1 min-h-0 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] flex flex-col overflow-hidden shadow-sm">
        {/* Header */}
        <header className="px-3.5 py-3 border-b border-black/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to friends list"
              className="w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-[#111114] dark:text-white flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FF3B5C] to-indigo-500 text-white flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white truncate">
                {group.name}
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {group.members.length} members · {onlineCount} online
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onStartGroupCall(group, 'voice')}
              aria-label="Start group voice call"
              title="Group Voice Call"
              className="w-10 h-10 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center transition-colors"
            >
              <Phone className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onStartGroupCall(group, 'video')}
              aria-label="Start group video call"
              title="Group Video Call"
              className="w-10 h-10 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-400 flex items-center justify-center transition-colors"
            >
              <Video className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Member Avatars Strip */}
        <div className="px-3.5 py-2 border-b border-black/[0.05] dark:border-white/[0.06] bg-black/[0.02] dark:bg-white/[0.02] flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
          {group.members.map((member) => (
            <div
              key={member.scopeKey}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/[0.07] shrink-0"
            >
              <span className="relative">
                <img
                  src={member.avatarUrl}
                  alt={member.displayName}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 rounded-full object-cover"
                />
                {member.online && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-[#141418]" />
                )}
              </span>
              <span className="text-[11px] font-medium text-[#111114] dark:text-zinc-200 max-w-[90px] truncate">
                {member.displayName}
              </span>
            </div>
          ))}
        </div>

        {/* Messages Feed */}
        <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5">
          {loading && messages.length === 0 ? (
            <div className="h-full flex items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#FF3B5C]" />
              <span>Loading group messages…</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-1.5">
              <Users className="w-8 h-8 text-zinc-400" />
              <p className="text-sm font-semibold text-[#111114] dark:text-white">
                Welcome to {group.name}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Start chatting or launch a group voice or video call from the top bar.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isMine = msg.senderScopeKey === myScopeKey;
              return (
                <div
                  key={msg.id}
                  className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
                >
                  {!isMine && (
                    <img
                      src={msg.senderAvatar}
                      alt={msg.senderName}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover shrink-0 mb-1"
                    />
                  )}
                  <div
                    className={`max-w-[78%] rounded-2xl px-3.5 py-2 space-y-0.5 ${
                      isMine
                        ? 'bg-[#FF3B5C] text-white rounded-br-sm'
                        : 'bg-black/[0.05] dark:bg-white/[0.08] text-[#111114] dark:text-white rounded-bl-sm'
                    }`}
                  >
                    {!isMine && (
                      <p className="text-[10px] font-bold text-[#FF3B5C] dark:text-rose-300">
                        {msg.senderName}
                      </p>
                    )}
                    <p className="text-sm leading-snug whitespace-pre-wrap break-words">
                      {msg.text}
                    </p>
                    <p
                      className={`text-[10px] text-right ${
                        isMine ? 'text-white/75' : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {formatMessageTime(msg.createdAt)}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Message Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-black/[0.07] dark:border-white/[0.08] flex items-center gap-2 shrink-0 bg-white dark:bg-[#141418]"
        >
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Message ${group.name}…`}
            className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.08] border border-black/[0.08] dark:border-white/[0.1] text-sm text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
          />
          <button
            type="submit"
            disabled={!draft.trim() || sending}
            aria-label="Send group message"
            className="w-11 h-11 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
