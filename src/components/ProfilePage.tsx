import React, { useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { LANGUAGE_SECTIONS, MOOD_DEFINITIONS, USER_AVATAR_URL } from '../lib/assets';
import type { AudioPreset, MoodId, UserProfile, UserSettings } from '../types';

interface ProfilePageProps {
  profile: UserProfile;
  settings: UserSettings;
  stats: {
    liked: number;
    saved: number;
    uploads: number;
    playlists: number;
    history: number;
    following: number;
  };
  onSaveProfile: (profile: Partial<UserProfile>, settings?: Partial<UserSettings>) => Promise<void>;
  onRegenerateFeed: () => void;
}

const STUDIO_PRESETS: Array<{ id: AudioPreset; label: string }> = [
  { id: 'studio', label: 'Studio Flat' },
  { id: 'vinyl', label: 'Warm Vinyl' },
  { id: 'bass', label: 'Deep Bass' },
  { id: 'vocal', label: 'Vocal Clarity' },
];

function ControlSwitchRow({
  title,
  description,
  checked,
  onToggle,
}: {
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[#111114] dark:text-white">{title}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={onToggle}
        className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
          checked ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
        }`}
      >
        <span
          className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function ProfilePage({
  profile,
  settings,
  stats,
  onSaveProfile,
  onRegenerateFeed,
}: ProfilePageProps) {
  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio);
  const [moods, setMoods] = useState<MoodId[]>(profile.preferredMoods);
  const [languages, setLanguages] = useState<string[]>(profile.preferredLanguages);
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const toggleMood = (id: MoodId) => {
    setMoods((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));
  };

  const toggleLanguage = (id: string) => {
    setLanguages((prev) => (prev.includes(id) ? prev.filter((l) => l !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveProfile({
        name: name.trim() || profile.name,
        handle: handle.trim() || profile.handle,
        bio: bio.trim(),
        preferredMoods: moods,
        preferredLanguages: languages,
      });
      setSavedFeedback(true);
      window.setTimeout(() => setSavedFeedback(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 space-y-8">
      {/* Header Profile Card */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-6 pb-8 border-b border-black/[0.08] dark:border-white/[0.08]">
        <img
          src={USER_AVATAR_URL}
          alt={profile.name}
          referrerPolicy="no-referrer"
          className="w-24 h-24 rounded-full object-cover ring-2 ring-black/10 dark:ring-white/15 shrink-0"
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline flex-wrap gap-x-2.5 gap-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111114] dark:text-white truncate">
              {profile.name}
            </h1>
            {settings.studioPro && (
              <span className="text-xs font-semibold text-amber-500 dark:text-amber-400">
                RECO Studio Pro
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">{profile.handle}</p>
          <p className="text-sm text-zinc-700 dark:text-zinc-300 mt-2 max-w-xl leading-relaxed">
            {profile.bio}
          </p>
        </div>
      </div>

      {/* Real Library Activity Metrics (Tabular Numerals) */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {[
          { label: 'Played', value: stats.history },
          { label: 'Liked', value: stats.liked },
          { label: 'Saved', value: stats.saved },
          { label: 'Uploads', value: stats.uploads },
          { label: 'Playlists', value: stats.playlists },
          { label: 'Following', value: stats.following },
        ].map((item) => (
          <div
            key={item.label}
            className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08]"
          >
            <p className="font-mono tabular-nums text-2xl font-bold text-[#111114] dark:text-white">
              {item.value}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{item.label}</p>
          </div>
        ))}
      </div>

      {/* Dedicated Control Switches Section */}
      <section
        aria-labelledby="profile-controls-heading"
        className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] px-5 sm:px-6 py-2"
      >
        <div className="pt-4 pb-2">
          <h2 id="profile-controls-heading" className="font-display text-lg font-bold text-[#111114] dark:text-white">
            Studio &amp; Playback Controls
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Manage audio mastering, appearance, bandwidth usage, and playback behavior.
          </p>
        </div>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
          {/* 1. RECO Studio Pro */}
          <div>
            <ControlSwitchRow
              title="RECO Studio Pro"
              description="Enable Studio Pro mastering presets and high-clarity listening profile."
              checked={settings.studioPro}
              onToggle={() => onSaveProfile({}, { studioPro: !settings.studioPro })}
            />
            {settings.studioPro && (
              <div className="pb-4 flex flex-wrap items-center gap-2">
                {STUDIO_PRESETS.map((preset) => {
                  const active = settings.audioPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSaveProfile({}, { audioPreset: preset.id })}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#FF3B5C] text-white'
                          : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Dark Mode */}
          <ControlSwitchRow
            title="Dark Mode"
            description="Switch between Obsidian Studio dark theme and daylight alabaster."
            checked={settings.theme === 'dark'}
            onToggle={() =>
              onSaveProfile({}, { theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
          />

          {/* 3. Data Saver */}
          <ControlSwitchRow
            title="Data Saver"
            description="Reduce background artwork rendering and hold video loading until you tap Show Video."
            checked={settings.dataSaver}
            onToggle={() => onSaveProfile({}, { dataSaver: !settings.dataSaver })}
          />

          {/* 4. Auto-Play */}
          <ControlSwitchRow
            title="Auto-Play"
            description="Start audio automatically as you scroll through tracks. Video remains hidden until toggled."
            checked={settings.autoPlay}
            onToggle={() => onSaveProfile({}, { autoPlay: !settings.autoPlay })}
          />

          {/* Secondary: Auto-scroll on track finish */}
          <ControlSwitchRow
            title="Auto-scroll on track finish"
            description="Smoothly scroll to the next song in the vertical feed when playback finishes."
            checked={settings.autoAdvance}
            onToggle={() => onSaveProfile({}, { autoAdvance: !settings.autoAdvance })}
          />
        </div>
      </section>

      {/* Profile & Taste Preferences Form */}
      <form onSubmit={handleSubmit} className="space-y-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="profile-name" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              Display Name
            </label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              className="w-full h-11 px-3.5 rounded-xl text-sm bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
          </div>
          <div>
            <label htmlFor="profile-handle" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              Handle
            </label>
            <input
              id="profile-handle"
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              maxLength={40}
              className="w-full h-11 px-3.5 rounded-xl text-sm bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="profile-bio" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              Listening Bio
            </label>
            <textarea
              id="profile-bio"
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={220}
              className="w-full p-3.5 rounded-xl text-sm bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
          </div>
        </div>

        {/* Feed Personalization: Moods */}
        <div>
          <h2 className="font-display text-base font-bold text-[#111114] dark:text-white mb-1">
            Preferred Feed Moods
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
            Used to personalize discovery mixes across RECO V2.
          </p>
          <div className="flex flex-wrap gap-2">
            {MOOD_DEFINITIONS.map((m) => {
              const active = moods.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleMood(m.id)}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#FF3B5C] text-white'
                      : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Feed Personalization: Languages */}
        <div>
          <h2 className="font-display text-base font-bold text-[#111114] dark:text-white mb-1">
            Preferred Languages
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
            Choose the regional scenes you want surfaced in discovery.
          </p>
          <div className="flex flex-wrap gap-2">
            {LANGUAGE_SECTIONS.map((lang) => {
              const active = languages.includes(lang.id);
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => toggleLanguage(lang.id)}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#111114] text-white dark:bg-white dark:text-[#111114]'
                      : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
                  }`}
                >
                  {lang.id}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FF3B5C] text-white text-sm font-medium hover:bg-[#e82d4d] transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {savedFeedback && <Check className="w-4 h-4" />}
            <span>{savedFeedback ? 'Preferences Saved' : saving ? 'Saving…' : 'Save Preferences'}</span>
          </button>

          <button
            type="button"
            onClick={onRegenerateFeed}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-sm font-medium text-[#111114] dark:text-white flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Apply &amp; Regenerate Feed</span>
          </button>
        </div>
      </form>
    </div>
  );
}
