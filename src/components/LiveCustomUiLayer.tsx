import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { CustomUiButton, CustomUiConfig, NavTab } from '../types';

interface LiveCustomUiLayerProps {
  customUi?: CustomUiConfig;
  activeTab: NavTab;
  hidden?: boolean;
  onNavigateTab: (tab: NavTab) => void;
  onSearchMusic: (query: string) => void;
  onOpenPhotoMatcher: () => void;
  onNotify: (msg: string) => void;
  hasBottomMiniPlayer?: boolean;
  hasBackgroundRoomPill?: boolean;
}

interface BurstParticle {
  id: string;
  emoji: string;
  leftPct: number;
}

const BANNER_TONE_CLASSES: Record<CustomUiConfig['banner']['tone'], string> = {
  accent: 'bg-[#FF3B5C] text-white border-white/15',
  emerald: 'bg-emerald-600 text-white border-white/15',
  amber: 'bg-amber-400 text-[#111114] border-black/10',
  violet: 'bg-violet-600 text-white border-white/15',
  obsidian: 'bg-[#14141A] text-white border-white/15',
};

const BUTTON_STYLE_CLASSES: Record<CustomUiButton['style'], string> = {
  accent: 'bg-[#FF3B5C] hover:opacity-95 text-white border-transparent shadow-md shadow-[#FF3B5C]/25',
  glass:
    'bg-white/90 dark:bg-[#16161F]/90 backdrop-blur-md text-[#111114] dark:text-white border-black/10 dark:border-white/15 shadow-md hover:border-[#FF3B5C]/60',
  gold: 'bg-amber-400 hover:bg-amber-300 text-[#111114] border-amber-500/30 shadow-md',
  emerald: 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/30 shadow-md',
  violet: 'bg-violet-600 hover:bg-violet-500 text-white border-violet-400/30 shadow-md',
};

const VALID_TABS = new Set<NavTab>(['home', 'explore', 'artists', 'chat', 'library', 'profile']);

export function LiveCustomUiLayer({
  customUi,
  activeTab,
  hidden = false,
  onNavigateTab,
  onSearchMusic,
  onOpenPhotoMatcher,
  onNotify,
  hasBottomMiniPlayer = false,
  hasBackgroundRoomPill = false,
}: LiveCustomUiLayerProps) {
  const [dismissedBannerVersion, setDismissedBannerVersion] = useState<number | null>(null);
  const [dismissedStickerVersion, setDismissedStickerVersion] = useState<number | null>(null);
  const [particles, setParticles] = useState<BurstParticle[]>([]);

  // Apply validated custom accent color as a CSS variable cleanly without touching user state
  useEffect(() => {
    const root = document.documentElement;
    if (customUi?.accentColor && /^#[0-9a-fA-F]{6}$/.test(customUi.accentColor)) {
      root.style.setProperty('--reco-custom-accent', customUi.accentColor);
    } else {
      root.style.removeProperty('--reco-custom-accent');
    }
    return () => {
      root.style.removeProperty('--reco-custom-accent');
    };
  }, [customUi?.accentColor]);

  if (!customUi || hidden) return null;

  const triggerEmojiBurst = (emoji: string) => {
    const clean = emoji.trim() || '🎵';
    const created: BurstParticle[] = Array.from({ length: 6 }, (_, i) => ({
      id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      emoji: clean,
      leftPct: 16 + Math.random() * 68,
    }));
    setParticles((prev) => [...prev.slice(-18), ...created]);
    window.setTimeout(() => {
      const ids = new Set(created.map((p) => p.id));
      setParticles((prev) => prev.filter((p) => !ids.has(p.id)));
    }, 1600);
  };

  const handleButtonAction = (btn: CustomUiButton) => {
    switch (btn.actionType) {
      case 'search_music': {
        const q = btn.actionValue.trim() || btn.label;
        onSearchMusic(q);
        return;
      }
      case 'navigate_tab': {
        const target = btn.actionValue.trim().toLowerCase() as NavTab;
        if (VALID_TABS.has(target)) {
          onNavigateTab(target);
        } else {
          onNotify(btn.actionValue || btn.label);
        }
        return;
      }
      case 'open_photo_matcher': {
        onOpenPhotoMatcher();
        return;
      }
      case 'open_helpline': {
        onNavigateTab('chat');
        onNotify('Open Owner Support Helpline in Chat');
        return;
      }
      case 'emoji_burst': {
        triggerEmojiBurst(btn.actionValue || btn.emoji || '✨');
        return;
      }
      case 'toast':
      default: {
        if (btn.emoji) triggerEmojiBurst(btn.emoji);
        onNotify(btn.actionValue || `${btn.emoji ? `${btn.emoji} ` : ''}${btn.label}`);
      }
    }
  };

  const showBanner =
    Boolean(customUi.banner?.enabled && customUi.banner.text) &&
    dismissedBannerVersion !== customUi.version;

  const visibleButtons = (customUi.buttons || []).filter((btn) => {
    if (btn.placement === 'home_feed') return activeTab === 'home';
    if (btn.placement === 'profile') return activeTab === 'profile';
    return true;
  });

  const showReactions = (customUi.reactionEmojis || []).length > 0 && activeTab === 'home';
  const showSticker =
    Boolean(customUi.sticker?.enabled && customUi.sticker.imageDataUrl) &&
    dismissedStickerVersion !== customUi.version;

  const accentBgStyle =
    customUi.accentColor && /^#[0-9a-fA-F]{6}$/.test(customUi.accentColor)
      ? { backgroundColor: customUi.accentColor }
      : undefined;

  return (
    <>
      {/* Live Announcement Banner */}
      {showBanner && (
        <div className="fixed top-14 inset-x-0 z-30 px-3 pt-2 pointer-events-none flex justify-center">
          <div
            style={customUi.banner.tone === 'accent' ? accentBgStyle : undefined}
            className={`pointer-events-auto max-w-2xl w-full rounded-2xl border px-3.5 py-2 shadow-lg flex items-center gap-2.5 text-xs sm:text-sm font-semibold ${
              BANNER_TONE_CLASSES[customUi.banner.tone]
            }`}
          >
            {customUi.banner.imageDataUrl && (
              <img
                src={customUi.banner.imageDataUrl}
                alt=""
                className="w-7 h-7 rounded-lg object-cover shrink-0 border border-white/25"
              />
            )}
            {customUi.banner.emoji && (
              <span className="text-base shrink-0" aria-hidden="true">
                {customUi.banner.emoji}
              </span>
            )}
            <span className="flex-1 min-w-0 leading-snug">{customUi.banner.text}</span>
            <button
              type="button"
              onClick={() => setDismissedBannerVersion(customUi.version)}
              aria-label="Dismiss announcement"
              className="w-7 h-7 rounded-lg flex items-center justify-center opacity-80 hover:opacity-100 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Live Deployed Custom Buttons Bar */}
      {visibleButtons.length > 0 && (
        <div
          className={`fixed ${
            showBanner ? 'top-[108px]' : 'top-[62px]'
          } inset-x-0 z-30 px-3 pointer-events-none flex justify-center`}
        >
          <div className="pointer-events-auto flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full py-1">
            {visibleButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => handleButtonAction(btn)}
                style={btn.style === 'accent' ? accentBgStyle : undefined}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap active:scale-95 transition-transform ${
                  BUTTON_STYLE_CLASSES[btn.style]
                }`}
              >
                {btn.iconImageDataUrl && (
                  <img
                    src={btn.iconImageDataUrl}
                    alt=""
                    className="w-5 h-5 rounded-md object-cover shrink-0"
                  />
                )}
                {btn.emoji && <span aria-hidden="true">{btn.emoji}</span>}
                <span>{btn.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Live Quick Emoji Reaction Dock */}
      {showReactions && (
        <div
          className={`fixed ${
            hasBottomMiniPlayer && hasBackgroundRoomPill
              ? 'bottom-[184px]'
              : hasBottomMiniPlayer || hasBackgroundRoomPill
                ? 'bottom-[128px]'
                : 'bottom-16'
          } left-3 z-30 pointer-events-auto`}
        >
          <div className="rounded-2xl bg-black/65 backdrop-blur-md border border-white/15 px-2 py-1.5 flex items-center gap-1 shadow-xl">
            {customUi.reactionEmojis.map((item, idx) => (
              <button
                key={`${item.emoji}-${idx}`}
                type="button"
                onClick={() => triggerEmojiBurst(item.emoji)}
                title={item.label}
                aria-label={`React with ${item.label}`}
                className="w-9 h-9 rounded-xl hover:bg-white/15 active:scale-125 text-lg flex items-center justify-center transition-transform"
              >
                {item.emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Live Uploaded Image Sticker Element */}
      {showSticker && customUi.sticker && (
        <div
          className={`fixed ${
            hasBottomMiniPlayer ? 'bottom-[128px]' : 'bottom-16'
          } right-3 z-30 pointer-events-auto max-w-[168px]`}
        >
          <div className="relative rounded-2xl bg-white/95 dark:bg-[#14141A]/95 backdrop-blur-md border border-black/10 dark:border-white/15 p-2 shadow-xl">
            <button
              type="button"
              onClick={() => setDismissedStickerVersion(customUi.version)}
              aria-label="Hide sticker"
              className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[#111114] text-white border border-white/20 flex items-center justify-center shadow-md"
            >
              <X className="w-3 h-3" />
            </button>
            <img
              src={customUi.sticker.imageDataUrl}
              alt={customUi.sticker.caption || 'Featured visual'}
              className="w-full h-24 rounded-xl object-cover"
            />
            {customUi.sticker.caption && (
              <p className="mt-1.5 text-[11px] font-semibold text-[#111114] dark:text-white text-center truncate">
                {customUi.sticker.caption}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Animated Emoji Burst Particles */}
      {particles.length > 0 && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[75] pointer-events-none overflow-hidden"
        >
          {particles.map((p) => (
            <span
              key={p.id}
              style={{ left: `${p.leftPct}%` }}
              className="absolute bottom-20 text-3xl animate-bounce opacity-95 drop-shadow-lg"
            >
              {p.emoji}
            </span>
          ))}
        </div>
      )}
    </>
  );
}
