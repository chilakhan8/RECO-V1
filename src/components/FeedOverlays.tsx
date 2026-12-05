import React, { useState } from 'react';
import {
  Check,
  Copy,
  ListPlus,
  Moon,
  Plus,
  RefreshCw,
  Send,
  Sun,
  User,
  X,
} from 'lucide-react';
import { formatRelativeTime } from '../lib/downloadTrack';
import type { CommentItem, Playlist, Track, UserProfile, UserSettings } from '../types';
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center sm:justify-end bg-black/60 backdrop-blur-xs">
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

/* ---------------- Share Sheet ---------------- */
interface ShareSheetProps {
  track: Track | null;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function ShareSheet({ track, onClose, onNotify }: ShareSheetProps) {
  const [copiedKey, setCopiedKey] = useState<'reco' | 'yt' | null>(null);

  if (!track) return null;

  const ytUrl = `https://www.youtube.com/watch?v=${track.videoId}`;
  const recoUrl = `${window.location.origin}/?v=${track.videoId}`;

  const handleCopy = async (value: string, key: 'reco' | 'yt', label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onNotify(`${label} copied to clipboard`);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onNotify('Copy unavailable in this browser context');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-2xl border border-black/10 dark:border-white/10 p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="font-display text-lg font-semibold text-[#111114] dark:text-white">Share Track</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share modal"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-3.5 pb-4 mb-4 border-b border-black/[0.08] dark:border-white/[0.08]">
          <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-14 h-14 rounded-xl object-cover shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">{track.title}</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">{track.artist}</p>
          </div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => handleCopy(recoUrl, 'reco', 'RECO V2 link')}
            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] flex items-center justify-between text-left transition-colors"
          >
            <div className="min-w-0 pr-3">
              <p className="text-sm font-medium text-[#111114] dark:text-white">Copy RECO V2 Link</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate font-mono">{recoUrl}</p>
            </div>
            {copiedKey === 'reco' ? (
              <Check className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <Copy className="w-4 h-4 text-zinc-400 shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => handleCopy(ytUrl, 'yt', 'YouTube watch URL')}
            className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] flex items-center justify-between text-left transition-colors"
          >
            <div className="min-w-0 pr-3">
              <p className="text-sm font-medium text-[#111114] dark:text-white">Copy YouTube Source URL</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate font-mono">{ytUrl}</p>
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
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  if (!track) return null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      await onCreatePlaylist(newName.trim(), 'Created from Vertical Feed', track);
      setNewName('');
      onClose();
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-2xl border border-black/10 dark:border-white/10 p-5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <ListPlus className="w-5 h-5 text-[#FF3B5C]" />
            <h2 className="font-display text-lg font-semibold text-[#111114] dark:text-white">
              Add to Playlist
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlist picker"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2 max-h-56 overflow-y-auto mb-4">
          {playlists.map((pl) => {
            const exists = pl.tracks.some((t) => t.videoId === track.videoId);
            return (
              <button
                key={pl.id}
                type="button"
                onClick={async () => {
                  await onAddTrack(pl.id, track);
                  onClose();
                }}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] hover:bg-black/[0.08] dark:hover:bg-white/[0.1] flex items-center justify-between text-left transition-colors"
              >
                <div className="min-w-0 pr-3">
                  <p className="text-sm font-medium text-[#111114] dark:text-white truncate">{pl.name}</p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                    {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                  </p>
                </div>
                {exists ? (
                  <span className="text-xs font-medium text-emerald-500 whitespace-nowrap">Added</span>
                ) : (
                  <Plus className="w-4 h-4 text-zinc-400 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCreate} className="pt-3 border-t border-black/[0.08] dark:border-white/[0.08] flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New playlist name..."
            maxLength={80}
            className="flex-1 h-11 px-3.5 rounded-xl text-sm bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
          />
          <button
            type="submit"
            disabled={!newName.trim() || creating}
            className="h-11 px-4 rounded-xl bg-[#FF3B5C] text-white text-sm font-medium disabled:opacity-40 whitespace-nowrap shrink-0 hover:bg-[#e82d4d] transition-colors"
          >
            Create
          </button>
        </form>
      </div>
    </div>
  );
}

/* ---------------- Quick Settings Drawer (from Top-Right Profile Icon) ---------------- */
interface SettingsDrawerProps {
  open: boolean;
  profile: UserProfile;
  settings: UserSettings;
  onClose: () => void;
  onUpdateSettings: (partial: Partial<UserSettings>) => void;
  onRegenerateSession: () => void;
  onGoToProfile: () => void;
}

export function SettingsDrawer({
  open,
  profile,
  settings,
  onClose,
  onUpdateSettings,
  onRegenerateSession,
  onGoToProfile,
}: SettingsDrawerProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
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
            <p className="text-base font-semibold text-[#111114] dark:text-white">{profile.name}</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{profile.handle}</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToProfile();
              }}
              className="mt-3 inline-flex items-center gap-2 text-xs font-medium text-[#FF3B5C] hover:underline min-h-[36px]"
            >
              <User className="w-3.5 h-3.5" />
              <span>Open Full Profile & Preferences</span>
            </button>
          </div>

          <div className="space-y-5">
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

            {/* Auto-Play */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-[#111114] dark:text-white">Auto-Play</p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Play audio automatically on scroll (video stays selective)
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoPlay}
                onClick={() => onUpdateSettings({ autoPlay: !settings.autoPlay })}
                className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                  settings.autoPlay ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    settings.autoPlay ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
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
          RECO V2 · Powered by YouTube Data API v3
        </p>
      </aside>
    </div>
  );
}
