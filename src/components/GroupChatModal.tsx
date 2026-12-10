import { useState } from 'react';
import { Check, Loader2, Users, X } from 'lucide-react';
import type { GroupChat, SocialUserProfile } from '../types';

interface GroupChatModalProps {
  open: boolean;
  friends: SocialUserProfile[];
  onClose: () => void;
  onCreateGroup: (name: string, memberScopeKeys: string[]) => Promise<GroupChat | null>;
  onCreated?: (group: GroupChat) => void;
}

export function GroupChatModal({
  open,
  friends,
  onClose,
  onCreateGroup,
  onCreated,
}: GroupChatModalProps) {
  const [groupName, setGroupName] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const toggleFriend = (scopeKey: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(scopeKey)) {
        next.delete(scopeKey);
      } else {
        next.add(scopeKey);
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = groupName.trim();
    if (!cleanName || selectedKeys.size === 0 || submitting) return;
    setSubmitting(true);
    try {
      const created = await onCreateGroup(cleanName, Array.from(selectedKeys));
      if (created) {
        setGroupName('');
        setSelectedKeys(new Set());
        onClose();
        onCreated?.(created);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create group chat"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.12] shadow-2xl overflow-hidden flex flex-col max-h-[85dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-black/[0.07] dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#FF3B5C]/15 text-[#FF3B5C] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[#111114] dark:text-white truncate">
                Create Group Chat
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Text, voice &amp; video calls with your squad
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create group modal"
            className="w-9 h-9 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <div className="space-y-1.5">
            <label
              htmlFor="group-name-input"
              className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
            >
              Group Name
            </label>
            <input
              id="group-name-input"
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              maxLength={48}
              required
              placeholder="e.g., Night Vibes Squad"
              className="w-full h-11 px-3.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-sm text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Invite Friends
              </p>
              <span className="text-xs font-mono text-[#FF3B5C] font-semibold">
                {selectedKeys.size} selected
              </span>
            </div>

            {friends.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400 rounded-xl bg-black/[0.03] dark:bg-white/[0.04]">
                Add friends first to invite them into a group chat.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {friends.map((friend) => {
                  const checked = selectedKeys.has(friend.scopeKey);
                  return (
                    <button
                      key={friend.scopeKey}
                      type="button"
                      onClick={() => toggleFriend(friend.scopeKey)}
                      className={`w-full p-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors ${
                        checked
                          ? 'bg-[#FF3B5C]/10 border-[#FF3B5C]/40'
                          : 'bg-black/[0.025] dark:bg-white/[0.04] border-black/[0.06] dark:border-white/[0.07] hover:bg-black/[0.05] dark:hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="relative shrink-0">
                          <img
                            src={friend.avatarUrl}
                            alt={friend.displayName}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-full object-cover"
                          />
                          {friend.online && (
                            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#141418]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                            {friend.displayName}
                          </p>
                          <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                            {friend.online ? 'Online' : `ID: ${friend.publicId}`}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                          checked
                            ? 'bg-[#FF3B5C] border-[#FF3B5C] text-white'
                            : 'border-zinc-400/50 dark:border-white/25'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={!groupName.trim() || selectedKeys.size === 0 || submitting}
            className="w-full min-h-[46px] rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] disabled:opacity-45 text-white font-display text-sm font-bold inline-flex items-center justify-center gap-2 shadow-md shadow-[#FF3B5C]/20 transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Users className="w-4 h-4" />
            )}
            <span>{submitting ? 'Creating Group…' : 'Create Group'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
