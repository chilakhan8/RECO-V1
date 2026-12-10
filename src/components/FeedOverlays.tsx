import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  ExternalLink,
  ListPlus,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Moon,
  Music2,
  Plus,
  Radio,
  RefreshCw,
  Scissors,
  Send,
  Share2,
  Smartphone,
  Sun,
  User,
  X,
} from 'lucide-react';
import { MAX_CUTOUT_DURATION_SECONDS, parseTrackDurationSeconds } from '../lib/api';
import { formatRelativeTime } from '../lib/downloadTrack';
import type { AuthAccount, CommentItem, Playlist, SongStatus, Track, UserProfile, UserSettings } from '../types';
import { PWAInstallSettingsCard } from './PWAInstallControls';
import { TrackThumbnail } from './TrackThumbnail';

/* ---------------- Comments Drawer ---------------- */
interface CommentsDrawerProps {
  track: Track | null;
  comments: CommentItem[];
  onClose: () => void;
  onPostComment: (videoId: string, text: string) => Promise<void>;
}

export function CommentsDrawer({ track, comments, onClose, onPostComment }: CommentsDrawerProps) {
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!track) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    try {
      await onPostComment(track.videoId, clean);
      setText('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center sm:justify-end bg-black/60 backdrop-blur-xs">
      <button
        type="button"
        aria-label="Close comments"
        onClick={onClose}
        className="flex-1 h-full cursor-default"
      />
      <div className="w-full sm:w-[420px] h-[72vh] sm:h-full bg-white dark:bg-[#121216] border-t sm:border-t-0 sm:border-l border-black/10 dark:border-white/10 rounded-t-3xl sm:rounded-none flex flex-col">
        <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3 sm:hidden" />
        <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#111114] dark:text-white truncate">
              Comments ({comments.length})
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {track.title} · {track.artist}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comments drawer"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {comments.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">No comments yet</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Start the conversation on this track.
              </p>
            </div>
          ) : (
            comments.map((c) => (
              <div key={c.id} className="pb-4 border-b border-black/[0.06] dark:border-white/[0.06] last:border-none">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-[#111114] dark:text-white">{c.author}</span>
                  <span className="text-zinc-500 dark:text-zinc-400">{c.handle}</span>
                  <span aria-hidden="true" className="text-zinc-400">·</span>
                  <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                    {formatRelativeTime(c.createdAt)}
                  </span>
                </div>
                <p className="text-sm text-zinc-800 dark:text-zinc-200 mt-1.5 leading-relaxed">{c.text}</p>
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2"
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={400}
            placeholder="Add a comment..."
            className="flex-1 h-11 px-3.5 rounded-xl text-sm bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
          />
          <button
            type="submit"
            disabled={!text.trim() || submitting}
            aria-label="Post comment"
            className="min-w-[44px] h-11 px-4 rounded-xl bg-[#FF3B5C] text-white font-medium text-sm flex items-center justify-center gap-1.5 disabled:opacity-40 hover:bg-[#e82d4d] transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Post</span>
          </button>
        </form>
      </div>
    </div>
  );
}

/* ---------------- Share Sheet (Phone Apps + Native Web Share API) ---------------- */
interface ShareSheetProps {
  track: Track | null;
  isInSongBio?: boolean;
  isInCutoutMusic?: boolean;
  cutoutBusy?: boolean;
  cutoutProgress?: number;
  cutoutStage?: string;
  activeSongStatus?: SongStatus | null;
  onAddToSongBio?: (track: Track) => Promise<void> | void;
  onOpenStatusPicker?: (track: Track) => void;
  onCutoutMusic?: (track: Track) => Promise<void> | void;
  onOpenCutoutLibrary?: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
  onTrackShared?: (track: Track) => void;
}

export function ShareSheet({
  track,
  isInSongBio = false,
  isInCutoutMusic = false,
  cutoutBusy = false,
  cutoutProgress = 0,
  cutoutStage = '',
  activeSongStatus = null,
  onAddToSongBio,
  onOpenStatusPicker,
  onCutoutMusic,
  onOpenCutoutLibrary,
  onClose,
  onNotify,
  onTrackShared,
}: ShareSheetProps) {
  const [copiedKey, setCopiedKey] = useState<'reco' | 'yt' | null>(null);
  const [bioBusy, setBioBusy] = useState(false);

  if (!track) return null;

  const ytUrl = `https://www.youtube.com/watch?v=${track.videoId}`;
  const recoUrl = `${window.location.origin}/?v=${track.videoId}`;
  const shareTitle = `${track.title} — ${track.artist}`;
  const shareText = `Listen to "${track.title}" by ${track.artist} on RECO Pro`;
  const fullShareMessage = `${shareText}\n${recoUrl}`;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copyFallback = async (value: string, feedback: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify(feedback);
    } catch {
      onNotify('Link ready — copy from the URL field below');
    }
  };

  const handleNativePhoneShare = async (preferredAppName?: string) => {
    onTrackShared?.(track);
    if (canNativeShare) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: recoUrl,
        });
        onNotify(preferredAppName ? `Shared to ${preferredAppName}` : 'Shared via your phone apps');
        onClose();
        return;
      } catch (err) {
        const errName = (err as { name?: string })?.name;
        if (errName === 'AbortError') return;
        // Fall through to clipboard fallback if blocked by iframe/browser
      }
    }
    await copyFallback(
      fullShareMessage,
      preferredAppName
        ? `Link copied — open ${preferredAppName} and paste to share`
        : 'Song link copied — paste in any app on your phone'
    );
  };

  const handleCopy = async (value: string, key: 'reco' | 'yt', label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onTrackShared?.(track);
      onNotify(`${label} copied · Feed updated with your share`);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onTrackShared?.(track);
      onNotify('Copy unavailable in this browser context');
    }
  };

  const directAppTargets: Array<{
    name: string;
    subtitle: string;
    bg: string;
    icon: typeof MessageCircle;
    href?: string;
    nativeOnly?: boolean;
  }> = [
    {
      name: 'WhatsApp',
      subtitle: 'Chats & Status',
      bg: 'bg-[#25D366] text-white',
      icon: MessageCircle,
      href: `https://wa.me/?text=${encodeURIComponent(fullShareMessage)}`,
    },
    {
      name: 'Instagram',
      subtitle: 'Story & Direct',
      bg: 'bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white',
      icon: Camera,
      nativeOnly: true,
    },
    {
      name: 'Facebook',
      subtitle: 'Feed & Story',
      bg: 'bg-[#1877F2] text-white',
      icon: Share2,
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(recoUrl)}&quote=${encodeURIComponent(shareText)}`,
    },
    {
      name: 'Telegram',
      subtitle: 'Channels & DM',
      bg: 'bg-[#229ED9] text-white',
      icon: Send,
      href: `https://t.me/share/url?url=${encodeURIComponent(recoUrl)}&text=${encodeURIComponent(shareText)}`,
    },
    {
      name: 'Messenger',
      subtitle: 'Send to friends',
      bg: 'bg-[#0084FF] text-white',
      icon: MessageSquare,
      nativeOnly: true,
    },
    {
      name: 'Snapchat',
      subtitle: 'Snap & Story',
      bg: 'bg-[#FFFC00] text-[#111114]',
      icon: Camera,
      nativeOnly: true,
    },
    {
      name: 'X (Twitter)',
      subtitle: 'Post song link',
      bg: 'bg-[#111114] dark:bg-white text-white dark:text-[#111114]',
      icon: ExternalLink,
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(recoUrl)}`,
    },
    {
      name: 'Messages',
      subtitle: 'SMS / Text',
      bg: 'bg-emerald-600 text-white',
      icon: MessageSquare,
      href: `sms:?body=${encodeURIComponent(fullShareMessage)}`,
    },
    {
      name: 'Gmail / Email',
      subtitle: 'Send via mail',
      bg: 'bg-[#EA4335] text-white',
      icon: Mail,
      href: `mailto:?subject=${encodeURIComponent(shareTitle)}&body=${encodeURIComponent(fullShareMessage)}`,
    },
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4">
      <button
        type="button"
        aria-label="Dismiss share sheet"
        onClick={onClose}
        className="fixed inset-0 cursor-default"
      />
      <div className="relative z-10 w-full sm:max-w-md max-h-[88dvh] overflow-y-auto bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-2xl border border-black/10 dark:border-white/10 p-5 shadow-2xl">
        <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mb-3 sm:hidden" />
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#111114] dark:text-white">
              Share to Apps
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Choose an app on your phone or open all installed apps
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Song preview strip */}
        <div className="flex items-center gap-3.5 pb-4 mb-4 border-b border-black/[0.08] dark:border-white/[0.08]">
          <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-14 h-14 rounded-xl object-cover shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">{track.title}</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">{track.artist}</p>
          </div>
        </div>

        {/* Primary Native Phone Share Sheet Button (opens ALL installed apps on the user's phone) */}
        <button
          type="button"
          onClick={() => void handleNativePhoneShare()}
          className="w-full min-h-[48px] mb-3 px-4 py-3 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>Share via Phone Apps (All Installed Apps)</span>
        </button>

        {/* Song Bio & Set Option directly inside Share menu */}
        {onAddToSongBio && (
          <button
            type="button"
            disabled={bioBusy}
            onClick={async () => {
              if (bioBusy) return;
              setBioBusy(true);
              try {
                await onAddToSongBio(track);
              } finally {
                setBioBusy(false);
              }
            }}
            className={`w-full min-h-[52px] mb-4 px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors disabled:opacity-60 ${
              isInSongBio
                ? 'bg-emerald-500/10 border-emerald-500/35 hover:bg-emerald-500/15'
                : 'bg-[#FF3B5C]/[0.07] dark:bg-[#FF3B5C]/[0.12] border-[#FF3B5C]/30 hover:bg-[#FF3B5C]/[0.14]'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  isInSongBio
                    ? 'bg-emerald-500 text-white'
                    : 'bg-[#FF3B5C] text-white'
                }`}
              >
                {isInSongBio ? <Check className="w-5 h-5" /> : <Music2 className="w-5 h-5" />}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                  Song Bio &amp; Set
                </p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-300 truncate">
                  {isInSongBio
                    ? 'Added to your Profile Song Bio · Tap to remove'
                    : 'Add & set this song on your Profile Song Bio'}
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                isInSongBio
                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                  : 'bg-[#FF3B5C] text-white'
              }`}
            >
              {bioBusy ? 'Saving…' : isInSongBio ? 'Added' : 'Set Bio'}
            </span>
          </button>
        )}

        {/* Set Status Option directly below Song Bio */}
        {onOpenStatusPicker && (() => {
          const isCurrentStatusTrack = activeSongStatus?.track.videoId === track.videoId;
          return (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenStatusPicker(track);
              }}
              className={`w-full min-h-[52px] mb-4 px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors ${
                isCurrentStatusTrack
                  ? 'bg-purple-500/12 border-purple-500/40 hover:bg-purple-500/18'
                  : 'bg-gradient-to-r from-[#FF3B5C]/[0.08] via-[#FF7A45]/[0.07] to-[#A855F7]/[0.1] border-[#A855F7]/30 hover:border-[#FF3B5C]/45'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#FF3B5C] via-[#FF7A45] to-[#A855F7] text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Radio className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                    Set Status
                  </p>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-300 truncate">
                    {isCurrentStatusTrack
                      ? `Active on Profile (${activeSongStatus.label}) · Pick another 1-minute clip`
                      : 'Choose a 1-minute highlight to play on your profile'}
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                  isCurrentStatusTrack
                    ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300'
                    : 'bg-gradient-to-r from-[#FF3B5C] to-[#A855F7] text-white'
                }`}
              >
                {isCurrentStatusTrack ? 'Change Clip' : 'Set Status'}
              </span>
            </button>
          );
        })()}

        {/* Cutout Music Option strictly below Set Status */}
        {onCutoutMusic && (() => {
          const trackDurationSec = parseTrackDurationSeconds(track.duration);
          const exceedsFiveMin =
            !isInCutoutMusic &&
            trackDurationSec !== null &&
            trackDurationSec > MAX_CUTOUT_DURATION_SECONDS;

          return (
            <div className="mb-4 flex items-stretch gap-2">
              <button
                type="button"
                disabled={cutoutBusy}
                onClick={() => {
                  if (cutoutBusy) return;
                  void onCutoutMusic(track);
                }}
                className={`relative overflow-hidden flex-1 min-h-[54px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors disabled:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                  isInCutoutMusic
                    ? 'bg-emerald-500/10 border-emerald-500/35 hover:bg-emerald-500/15'
                    : exceedsFiveMin
                      ? 'bg-zinc-100/80 dark:bg-white/[0.03] border-black/[0.08] dark:border-white/[0.08] opacity-80'
                      : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/[0.1] dark:border-white/[0.12] hover:bg-black/[0.06] dark:hover:bg-white/[0.09]'
                }`}
              >
                {cutoutBusy && (
                  <span
                    aria-hidden="true"
                    style={{ width: `${Math.max(6, Math.min(100, cutoutProgress))}%` }}
                    className="absolute inset-y-0 left-0 bg-[#FF3B5C]/12 dark:bg-[#FF3B5C]/20 transition-all duration-300 pointer-events-none"
                  />
                )}
                <div className="relative z-10 flex items-center gap-3 min-w-0">
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isInCutoutMusic
                        ? 'bg-emerald-500 text-white'
                        : exceedsFiveMin
                          ? 'bg-zinc-300 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300'
                          : 'bg-[#111114] dark:bg-white text-white dark:text-[#111114]'
                    }`}
                  >
                    {cutoutBusy ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : isInCutoutMusic ? (
                      <Check className="w-5 h-5" />
                    ) : (
                      <Scissors className="w-5 h-5" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                      Cutout Music
                    </p>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-300 truncate">
                      {cutoutBusy
                        ? cutoutStage || 'Isolating full-track instrumental…'
                        : isInCutoutMusic
                          ? 'Saved in Library · Cutout Music'
                          : exceedsFiveMin
                            ? `Skipped · Exceeds 5:00 limit (${track.duration})`
                            : 'Full-track vocal removal (up to 5:00)'}
                    </p>
                  </div>
                </div>
                <span
                  className={`relative z-10 px-2.5 py-1 rounded-lg text-xs font-semibold font-mono tabular-nums whitespace-nowrap shrink-0 ${
                    cutoutBusy
                      ? 'bg-[#FF3B5C] text-white'
                      : isInCutoutMusic
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-sans'
                        : exceedsFiveMin
                          ? 'bg-zinc-200 dark:bg-white/10 text-zinc-600 dark:text-zinc-300 font-sans'
                          : 'bg-[#FF3B5C] text-white font-sans'
                  }`}
                >
                  {cutoutBusy
                    ? `${Math.round(cutoutProgress)}%`
                    : isInCutoutMusic
                      ? 'Saved'
                      : exceedsFiveMin
                        ? '5m Max'
                        : 'Cutout'}
                </span>
              </button>

              {isInCutoutMusic && onOpenCutoutLibrary && !cutoutBusy && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCutoutLibrary();
                  }}
                  className="min-h-[54px] px-3 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                >
                  Open
                </button>
              )}
            </div>
          );
        })()}

        {/* Named Phone Apps Grid — every tile starts clearly with the app's name */}
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2.5">
          Apps on Your Phone
        </p>
        <div className="grid grid-cols-3 gap-2 mb-4">
          {directAppTargets.map((appTarget) => {
            const Icon = appTarget.icon;
            const inner = (
              <>
                <span className={`w-10 h-10 rounded-xl flex items-center justify-center shadow-xs ${appTarget.bg}`}>
                  <Icon className="w-5 h-5" />
                </span>
                <span className="text-xs font-semibold text-[#111114] dark:text-white leading-tight mt-2 truncate max-w-full">
                  {appTarget.name}
                </span>
                <span className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate max-w-full">
                  {appTarget.subtitle}
                </span>
              </>
            );

            if (appTarget.href && !appTarget.nativeOnly) {
              return (
                <a
                  key={appTarget.name}
                  href={appTarget.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    onTrackShared?.(track);
                    onNotify(`Opening ${appTarget.name} to share`);
                  }}
                  className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.05] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] border border-black/[0.06] dark:border-white/[0.07] flex flex-col items-center text-center transition-colors"
                >
                  {inner}
                </a>
              );
            }

            return (
              <button
                key={appTarget.name}
                type="button"
                onClick={() => void handleNativePhoneShare(appTarget.name)}
                className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.05] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] border border-black/[0.06] dark:border-white/[0.07] flex flex-col items-center text-center transition-colors"
              >
                {inner}
              </button>
            );
          })}
        </div>

        {/* Copy Links */}
        <div className="space-y-2 pt-3 border-t border-black/[0.08] dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => void handleCopy(recoUrl, 'reco', 'RECO Pro link')}
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] flex items-center justify-between text-left transition-colors"
          >
            <div className="min-w-0 pr-3">
              <p className="text-xs font-semibold text-[#111114] dark:text-white">Copy RECO Pro Link</p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate font-mono">{recoUrl}</p>
            </div>
            {copiedKey === 'reco' ? (
              <Check className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 text-zinc-400 shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleCopy(ytUrl, 'yt', 'YouTube watch URL')}
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] flex items-center justify-between text-left transition-colors"
          >
            <div className="min-w-0 pr-3">
              <p className="text-xs font-semibold text-[#111114] dark:text-white">Copy YouTube Link</p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate font-mono">{ytUrl}</p>
            </div>
            {copiedKey === 'yt' ? (
              <Check className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 text-zinc-400 shrink-0" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Playlist Picker Modal ---------------- */
interface PlaylistPickerModalProps {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onAddTrack: (playlistId: string, track: Track) => Promise<void>;
  onCreatePlaylist: (name: string, description: string, initialTrack?: Track) => Promise<void>;
}

export function PlaylistPickerModal({
  track,
  playlists,
  onClose,
  onAddTrack,
  onCreatePlaylist,
}: PlaylistPickerModalProps) {
  const [playlistName, setPlaylistName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (track) {
      setPlaylistName('');
      setErrorMsg(null);
      setSubmitting(false);
      setBusyId(null);
    }
  }, [track]);

  if (!track) return null;

  const trimmedName = playlistName.trim();
  const matchedExisting = trimmedName
    ? playlists.find((p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase())
    : undefined;

  const handleSaveByName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (matchedExisting) {
        await onAddTrack(matchedExisting.id, track);
      } else {
        await onCreatePlaylist(trimmedName, 'Saved from RECO Pro Home', track);
      }
      setPlaylistName('');
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save to playlist. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePickExisting = async (pl: Playlist) => {
    if (busyId || submitting) return;
    setBusyId(pl.id);
    setErrorMsg(null);
    try {
      await onAddTrack(pl.id, track);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add track to playlist.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
      <button
        type="button"
        aria-label="Dismiss playlist modal"
        onClick={onClose}
        className="fixed inset-0 cursor-default"
      />
      <div className="relative z-10 w-full max-w-sm bg-white dark:bg-[#141418] rounded-2xl border border-black/10 dark:border-white/10 p-4 shadow-2xl space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ListPlus className="w-5 h-5 text-[#FF3B5C] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[#111114] dark:text-white leading-tight">
                Add to Playlist
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {track.title} · {track.artist}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlist picker"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs font-medium text-[#FF3B5C]">
            {errorMsg}
          </p>
        )}

        {/* UPPER BOX: New Playlist (blank input to create/save by name) */}
        <form
          onSubmit={handleSaveByName}
          className="rounded-xl border border-black/[0.1] dark:border-white/[0.12] bg-black/[0.025] dark:bg-white/[0.04] p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="home-playlist-name"
              className="text-xs font-bold uppercase tracking-wider text-[#111114] dark:text-white"
            >
              New Playlist
            </label>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Create by name</span>
          </div>
          <div className="flex gap-2">
            <input
              id="home-playlist-name"
              type="text"
              value={playlistName}
              onChange={(e) => setPlaylistName(e.target.value)}
              placeholder="New Playlist"
              maxLength={80}
              autoComplete="off"
              className="flex-1 h-10 px-3 rounded-xl text-sm bg-white dark:bg-[#0D0D10] border border-black/[0.1] dark:border-white/[0.12] text-[#111114] dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
            <button
              type="submit"
              disabled={!trimmedName || submitting}
              className="h-10 px-4 rounded-xl bg-[#FF3B5C] text-white text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0 hover:bg-[#e82d4d] transition-colors"
            >
              {submitting ? 'Saving…' : matchedExisting ? 'Add' : 'Save'}
            </button>
          </div>
          {matchedExisting && (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
              Adds directly to existing “{matchedExisting.name}”.
            </p>
          )}
        </form>

        {/* LOWER BOX: Previous Playlists (click any existing playlist name to add directly) */}
        <div className="rounded-xl border border-black/[0.1] dark:border-white/[0.12] bg-black/[0.025] dark:bg-white/[0.04] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wider text-[#111114] dark:text-white">
              Previous Playlists
            </p>
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {playlists.length} saved
            </span>
          </div>

          {playlists.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 py-3 text-center">
              No previous playlists yet. Type a name in New Playlist above to save your first one.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {playlists.map((pl) => {
                const exists = pl.tracks.some((t) => t.videoId === track.videoId);
                const isBusy = busyId === pl.id;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handlePickExisting(pl)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#0D0D10] hover:bg-[#FF3B5C]/10 dark:hover:bg-white/[0.09] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between text-left transition-colors disabled:opacity-60"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">{pl.name}</p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                      </p>
                    </div>
                    {isBusy ? (
                      <span className="text-xs text-zinc-400 whitespace-nowrap">Adding…</span>
                    ) : exists ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-500 whitespace-nowrap">
                        <Check className="w-3.5 h-3.5" />
                        Added
                      </span>
                    ) : (
                      <Plus className="w-4 h-4 text-[#FF3B5C] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------------- Quick Settings Drawer (from Top-Right Profile Icon) ---------------- */
interface SettingsDrawerProps {
  open: boolean;
  authUser: AuthAccount | null;
  guestAccountId?: string;
  profile: UserProfile;
  settings: UserSettings;
  onClose: () => void;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onRegenerateSession: () => void;
  onGoToProfile: () => void;
  onNotify?: (msg: string) => void;
}

export function SettingsDrawer({
  open,
  authUser,
  guestAccountId,
  profile,
  settings,
  onClose,
  onUpdateSettings,
  onRegenerateSession,
  onGoToProfile,
  onNotify,
}: SettingsDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-black/60 backdrop-blur-xs">
      <button
        type="button"
        aria-label="Close settings"
        onClick={onClose}
        className="flex-1 h-full cursor-default"
      />
      <aside className="w-full max-w-sm h-full bg-white dark:bg-[#121216] border-l border-black/10 dark:border-white/10 p-6 flex flex-col justify-between overflow-y-auto">
        <div>
          <div className="flex items-center justify-between mb-6">
            <h2 className="font-display text-lg font-bold text-[#111114] dark:text-white">
              Quick Settings
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings drawer"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="pb-5 mb-5 border-b border-black/[0.08] dark:border-white/[0.08]">
            <p className="text-base font-semibold text-[#111114] dark:text-white">
              {authUser ? authUser.displayName || profile.name : 'Guest Account'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate font-mono">
              {authUser
                ? `${authUser.accountId ? `ID: ${authUser.accountId} · ` : ''}${authUser.email}`
                : `${guestAccountId ? `Guest ID: ${guestAccountId}` : '@guest'} · Sign in on Profile`}
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToProfile();
              }}
              className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-[#FF3B5C] hover:underline min-h-[36px]"
            >
              <User className="w-3.5 h-3.5" />
              <span>{authUser ? 'Open Full Profile & Preferences' : 'Sign In / Open Profile'}</span>
            </button>
          </div>

          <div className="space-y-5">
            {/* Install RECO Pro as a standalone mobile/desktop PWA */}
            <PWAInstallSettingsCard onNotify={onNotify} />

            {/* RECO Studio Pro */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#111114] dark:text-white">RECO Studio Pro</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Studio mastering presets &amp; clarity</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.studioPro}
                onClick={() => onUpdateSettings({ studioPro: !settings.studioPro })}
                className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                  settings.studioPro ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    settings.studioPro ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Dark Mode */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#111114] dark:text-white">Dark Mode</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">Studio dark or daylight canvas</p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-black/[0.06] dark:bg-white/[0.08]">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ theme: 'dark' })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
                    settings.theme === 'dark'
                      ? 'bg-[#1C1C22] text-white shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dark</span>
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ theme: 'light' })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors ${
                    settings.theme === 'light'
                      ? 'bg-white text-[#111114] shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>Light</span>
                </button>
              </div>
            </div>

            {/* Data Saver */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#111114] dark:text-white">Data Saver</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Lightweight visuals &amp; on-demand video only
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.dataSaver}
                onClick={() => onUpdateSettings({ dataSaver: !settings.dataSaver })}
                className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                  settings.dataSaver ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    settings.dataSaver ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Auto-Play (Always On) */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-[#111114] dark:text-white">Auto-Play</p>
                  <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#FF3B5C]/12 text-[#FF3B5C]">
                    Always On
                  </span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Play audio automatically on scroll (always enabled)
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={true}
                aria-disabled={true}
                aria-label="Auto-Play (Always On)"
                onClick={() => onUpdateSettings({ autoPlay: true })}
                className="w-12 h-7 rounded-full p-1 shrink-0 bg-[#FF3B5C] cursor-not-allowed opacity-95"
              >
                <span className="block w-5 h-5 rounded-full bg-white translate-x-5" />
              </button>
            </div>

            {/* Auto-advance toggle */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#111114] dark:text-white">Auto-scroll on track end</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Advance smoothly to the next song when playback finishes
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoAdvance}
                onClick={() => onUpdateSettings({ autoAdvance: !settings.autoAdvance })}
                className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                  settings.autoAdvance ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    settings.autoAdvance ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Default Volume */}
            <div>
              <div className="flex items-center justify-between text-sm mb-2">
                <span className="font-medium text-[#111114] dark:text-white">Default Volume</span>
                <span className="font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                  {settings.defaultVolume}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={settings.defaultVolume}
                onChange={(e) => onUpdateSettings({ defaultVolume: Number(e.target.value) })}
                className="w-full accent-[#FF3B5C]"
              />
            </div>

            {/* Regenerate Fresh Feed */}
            <div className="pt-4 border-t border-black/[0.08] dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => {
                  onRegenerateSession();
                  onClose();
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.13] text-sm font-medium text-[#111114] dark:text-white flex items-center justify-center gap-2 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Regenerate Fresh Feed Mix</span>
              </button>
            </div>
          </div>
        </div>

        <p className="text-xs text-zinc-500 dark:text-zinc-500 pt-6">
          RECO Pro · Powered by YouTube Data API v3
        </p>
      </aside>
    </div>
  );
}
