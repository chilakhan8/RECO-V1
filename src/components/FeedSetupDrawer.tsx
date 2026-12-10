import React, { useMemo, useState } from 'react';
import { Clock, Plus, RefreshCw, SlidersHorizontal, Trash2, X } from 'lucide-react';
import {
  getTimeOfDaySlot,
  resolveActiveTimeOfDay,
  TIME_OF_DAY_MAP,
  TIME_OF_DAY_SLOTS,
} from '../lib/timeOfDay';
import type { FeedPersonalizationConfig, ListenerSignals, TimeOfDayMode, Track } from '../types';

interface FeedSetupDrawerProps {
  open: boolean;
  personalization: FeedPersonalizationConfig;
  signals: ListenerSignals;
  likedTracks: Track[];
  savedTracks: Track[];
  onClose: () => void;
  onUpdatePersonalization: (partial: Partial<FeedPersonalizationConfig>) => Promise<void>;
  onResetSignals: () => Promise<void>;
  onApplyAndRefresh: () => void;
}

function WeightSliderRow({
  id,
  label,
  helper,
  metricText,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  helper: string;
  metricText: string;
  value: number;
  disabled: boolean;
  onChange: (nextVal: number) => void;
}) {
  const tierLabel = value === 0 ? 'Off' : value < 40 ? 'Light' : value < 75 ? 'Balanced' : 'High';

  return (
    <div className={`py-3.5 ${disabled ? 'opacity-45 pointer-events-none' : ''}`}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-[#111114] dark:text-white">
          {label}
        </label>
        <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
          <span>{tierLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#111114] dark:text-white font-semibold w-8 text-right">{value}%</span>
        </div>
      </div>
      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
        {helper} · {metricText}
      </p>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full mt-2.5 accent-[#FF3B5C] cursor-pointer"
      />
    </div>
  );
}

export function FeedSetupDrawer({
  open,
  personalization,
  signals,
  likedTracks,
  savedTracks,
  onClose,
  onUpdatePersonalization,
  onResetSignals,
  onApplyAndRefresh,
}: FeedSetupDrawerProps) {
  const [boostInput, setBoostInput] = useState('');
  const [resetting, setResetting] = useState(false);

  const topSearches = useMemo(
    () =>
      Object.entries(signals.searchCounts)
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6),
    [signals.searchCounts]
  );

  const topArtists = useMemo(
    () =>
      Object.values(signals.artistViews)
        .filter((a) => a.views > 0)
        .sort((a, b) => b.views - a.views)
        .slice(0, 6),
    [signals.artistViews]
  );

  const topShared = useMemo(
    () => [...signals.sharedTracks].sort((a, b) => b.count - a.count).slice(0, 5),
    [signals.sharedTracks]
  );

  if (!open) return null;

  const totalSearches = Object.values(signals.searchCounts).reduce((sum, n) => sum + n, 0);
  const totalShares = signals.sharedTracks.reduce((sum, item) => sum + item.count, 0);
  const totalArtistViews = Object.values(signals.artistViews).reduce((sum, item) => sum + item.views, 0);
  const tasteShare = 100 - personalization.discoveryRatio;

  const handleAddBoost = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = boostInput.trim();
    if (!trimmed) return;
    if (
      personalization.boostedTerms.some((t) => t.toLowerCase() === trimmed.toLowerCase()) ||
      personalization.boostedTerms.length >= 12
    ) {
      setBoostInput('');
      return;
    }
    setBoostInput('');
    await onUpdatePersonalization({
      enabled: true,
      boostedTerms: [...personalization.boostedTerms, trimmed],
    });
  };

  const handleToggleQuickBoost = async (term: string) => {
    const exists = personalization.boostedTerms.some(
      (t) => t.toLowerCase() === term.toLowerCase()
    );
    const nextTerms = exists
      ? personalization.boostedTerms.filter((t) => t.toLowerCase() !== term.toLowerCase())
      : [...personalization.boostedTerms, term].slice(0, 12);
    await onUpdatePersonalization({ enabled: true, boostedTerms: nextTerms });
  };

  const handleResetSignals = async () => {
    setResetting(true);
    try {
      await onResetSignals();
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Home Feed Setup"
      className="fixed inset-0 z-[60] flex items-end sm:items-stretch sm:justify-end bg-black/65 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label="Close feed setup"
        onClick={onClose}
        className="flex-1 h-full cursor-default"
      />

      <aside className="w-full sm:w-[460px] max-h-[88dvh] sm:max-h-none sm:h-full bg-white dark:bg-[#121216] border-t sm:border-t-0 sm:border-l border-black/10 dark:border-white/10 rounded-t-3xl sm:rounded-none flex flex-col">
        {/* Mobile grab handle */}
        <div className="w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3 sm:hidden shrink-0" />

        {/* Drawer Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-5 h-5 text-[#FF3B5C] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#111114] dark:text-white truncate">
                Home Feed Setup
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Control how your listening activity shapes Home recommendations
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close feed setup"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          {/* Time-of-Day Automatic Schedule Section */}
          {(() => {
            const detectedSlot = getTimeOfDaySlot();
            const activeSlot = resolveActiveTimeOfDay(personalization.timeOfDayMode);
            const activeInfo = TIME_OF_DAY_MAP[activeSlot];
            const modeOptions: Array<{ id: TimeOfDayMode; label: string }> = [
              { id: 'auto', label: `Auto (${TIME_OF_DAY_MAP[detectedSlot].label})` },
              ...TIME_OF_DAY_SLOTS.map((s) => ({ id: s.id as TimeOfDayMode, label: s.label })),
            ];

            return (
              <section
                aria-labelledby="tod-schedule-heading"
                className="pb-5 border-b border-black/[0.08] dark:border-white/[0.08] space-y-3"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-[#FF3B5C] shrink-0" aria-hidden="true" />
                      <h3
                        id="tod-schedule-heading"
                        className="text-sm font-semibold text-[#111114] dark:text-white"
                      >
                        Time-of-Day Music Schedule
                      </h3>
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                      Automatically shifts Home songs for Morning, Noon, Afternoon, Evening, Night, and Late Night.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={personalization.timeOfDayEnabled}
                    aria-label="Time-of-Day Music Schedule"
                    onClick={() =>
                      void onUpdatePersonalization({
                        timeOfDayEnabled: !personalization.timeOfDayEnabled,
                      })
                    }
                    className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                      personalization.timeOfDayEnabled ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                        personalization.timeOfDayEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {personalization.timeOfDayEnabled && (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap gap-1.5">
                      {modeOptions.map((opt) => {
                        const active = personalization.timeOfDayMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => void onUpdatePersonalization({ timeOfDayMode: opt.id })}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors ${
                              active
                                ? 'bg-[#111114] text-white dark:bg-white dark:text-[#111114]'
                                : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                      <span className="font-medium text-[#111114] dark:text-white">
                        {activeInfo.label} ({activeInfo.windowLabel})
                      </span>
                      {' · '}
                      {activeInfo.vibeCaption}
                    </p>
                  </div>
                )}
              </section>
            );
          })()}

          {/* Master Personalization Switch */}
          <div className="flex items-center justify-between gap-4 pb-5 border-b border-black/[0.08] dark:border-white/[0.08]">
            <div>
              <p className="text-sm font-semibold text-[#111114] dark:text-white">
                Personalized Home Feed
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                Automatically prioritize songs related to your searches, likes, shares, saves, and most-viewed artists.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={personalization.enabled}
              aria-label="Personalized Home Feed"
              onClick={() => void onUpdatePersonalization({ enabled: !personalization.enabled })}
              className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                personalization.enabled ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                  personalization.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* 5 Signal Weight Sliders */}
          <section aria-labelledby="signal-weights-heading">
            <h3 id="signal-weights-heading" className="font-display text-sm font-bold text-[#111114] dark:text-white mb-1">
              Signal Priorities
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-2">
              Raise a signal to surface more matching tracks on your Home feed.
            </p>

            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
              <WeightSliderRow
                id="weight-search"
                label="Most Searched Songs & Queries"
                helper="Tracks matching what you search most"
                metricText={`${totalSearches} ${totalSearches === 1 ? 'search' : 'searches'} tracked`}
                value={personalization.searchWeight}
                disabled={!personalization.enabled}
                onChange={(v) => void onUpdatePersonalization({ searchWeight: v })}
              />
              <WeightSliderRow
                id="weight-likes"
                label="Liked Songs"
                helper="Similar songs & artists from your Likes"
                metricText={`${likedTracks.length} liked`}
                value={personalization.likeWeight}
                disabled={!personalization.enabled}
                onChange={(v) => void onUpdatePersonalization({ likeWeight: v })}
              />
              <WeightSliderRow
                id="weight-shares"
                label="Shared Tracks"
                helper="Music inspired by songs you share with others"
                metricText={`${totalShares} ${totalShares === 1 ? 'share' : 'shares'} tracked`}
                value={personalization.shareWeight}
                disabled={!personalization.enabled}
                onChange={(v) => void onUpdatePersonalization({ shareWeight: v })}
              />
              <WeightSliderRow
                id="weight-saves"
                label="Saved Library Tracks"
                helper="Related cuts from tracks you bookmark"
                metricText={`${savedTracks.length} saved`}
                value={personalization.saveWeight}
                disabled={!personalization.enabled}
                onChange={(v) => void onUpdatePersonalization({ saveWeight: v })}
              />
              <WeightSliderRow
                id="weight-artists"
                label="Most-Viewed Artists"
                helper="More music from artists you play & browse most"
                metricText={`${totalArtistViews} artist ${totalArtistViews === 1 ? 'view' : 'views'}`}
                value={personalization.artistViewWeight}
                disabled={!personalization.enabled}
                onChange={(v) => void onUpdatePersonalization({ artistViewWeight: v })}
              />
            </div>
          </section>

          {/* Taste vs Fresh Discovery Ratio */}
          <section
            aria-labelledby="discovery-ratio-heading"
            className={`pt-4 border-t border-black/[0.08] dark:border-white/[0.08] ${
              !personalization.enabled ? 'opacity-45 pointer-events-none' : ''
            }`}
          >
            <div className="flex items-baseline justify-between gap-2">
              <h3 id="discovery-ratio-heading" className="font-display text-sm font-bold text-[#111114] dark:text-white">
                Taste vs. New Discovery Balance
              </h3>
              <span className="font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                {tasteShare}% Taste · {personalization.discoveryRatio}% New
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Keep some fresh multi-language discovery mixed in alongside your favorite signals.
            </p>
            <input
              type="range"
              min={0}
              max={80}
              step={10}
              aria-label="New discovery percentage"
              value={personalization.discoveryRatio}
              disabled={!personalization.enabled}
              onChange={(e) => void onUpdatePersonalization({ discoveryRatio: Number(e.target.value) })}
              className="w-full mt-2.5 accent-[#FF3B5C] cursor-pointer"
            />
          </section>

          {/* Pinned Boosted Artists / Songs / Vibes */}
          <section className="pt-4 border-t border-black/[0.08] dark:border-white/[0.08] space-y-3">
            <div>
              <h3 className="font-display text-sm font-bold text-[#111114] dark:text-white">
                Boost Specific Artists, Songs or Vibes
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Pin any artist, language, or track vibe to guarantee it appears more often in Home.
              </p>
            </div>

            <form onSubmit={handleAddBoost} className="flex items-center gap-2">
              <input
                type="text"
                value={boostInput}
                onChange={(e) => setBoostInput(e.target.value)}
                placeholder="e.g. Arijit Singh, Bangla Indie, Punjabi..."
                maxLength={60}
                className="flex-1 h-11 px-3.5 rounded-xl text-sm bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
              />
              <button
                type="submit"
                disabled={!boostInput.trim() || personalization.boostedTerms.length >= 12}
                className="min-h-[44px] px-4 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Boost</span>
              </button>
            </form>

            {personalization.boostedTerms.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {personalization.boostedTerms.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => void handleToggleQuickBoost(term)}
                    aria-label={`Remove boosted topic ${term}`}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FF3B5C] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#e82d4d] transition-colors"
                  >
                    <span>{term}</span>
                    <X className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Live Detected Signals (Transparent Listener Taste Footprint) */}
          <section className="pt-4 border-t border-black/[0.08] dark:border-white/[0.08] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-[#111114] dark:text-white">
                Your Active Signals
              </h3>
              {(topSearches.length > 0 || topArtists.length > 0 || topShared.length > 0) && (
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => void handleResetSignals()}
                  className="text-xs font-medium text-zinc-500 hover:text-[#FF3B5C] inline-flex items-center gap-1 transition-colors min-h-[36px]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{resetting ? 'Clearing…' : 'Reset Signals'}</span>
                </button>
              )}
            </div>

            {topSearches.length === 0 && topArtists.length === 0 && topShared.length === 0 ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Search for songs, like, save, share tracks, or browse artist pages — your top searches and most-viewed artists will appear here automatically.
              </p>
            ) : (
              <div className="space-y-4">
                {topSearches.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
                      Most Searched (tap to pin boost)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {topSearches.map(([term, count]) => {
                        const isBoosted = personalization.boostedTerms.some(
                          (b) => b.toLowerCase() === term.toLowerCase()
                        );
                        return (
                          <button
                            key={term}
                            type="button"
                            onClick={() => void handleToggleQuickBoost(term)}
                            className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                              isBoosted
                                ? 'bg-[#FF3B5C] text-white'
                                : 'bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-zinc-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                            }`}
                          >
                            {term} · <span className="font-mono tabular-nums">{count}×</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {topArtists.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2">
                      Most-Viewed Artists (tap to pin boost)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {topArtists.map((artist) => {
                        const isBoosted = personalization.boostedTerms.some(
                          (b) => b.toLowerCase() === artist.name.toLowerCase()
                        );
                        return (
                          <button
                            key={artist.name}
                            type="button"
                            onClick={() => void handleToggleQuickBoost(artist.name)}
                            className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                              isBoosted
                                ? 'bg-[#FF3B5C] text-white'
                                : 'bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-zinc-200 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                            }`}
                          >
                            {artist.name} · <span className="font-mono tabular-nums">{artist.views}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {topShared.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                      Recently Shared
                    </p>
                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                      {topShared.map((sh) => (
                        <div key={sh.videoId} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="text-[#111114] dark:text-zinc-200 truncate">
                            {sh.title} · <span className="text-zinc-500 dark:text-zinc-400">{sh.artist}</span>
                          </span>
                          <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                            {sh.count}×
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Sticky Bottom CTA */}
        <div className="p-4 sm:p-5 border-t border-black/[0.08] dark:border-white/[0.08] shrink-0">
          <button
            type="button"
            onClick={() => {
              onApplyAndRefresh();
              onClose();
            }}
            className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Apply Setup &amp; Refresh Home Feed</span>
          </button>
        </div>
      </aside>
    </div>
  );
}
