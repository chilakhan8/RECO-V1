import React, { useEffect, useState } from 'react';
import { Bell, Headphones, Lock, ShieldCheck, X } from 'lucide-react';
import { backgroundKeepAlive } from '../lib/backgroundKeepAlive';

const STORAGE_KEY = 'reco_pro_bg_audio_perm_v1';

interface BackgroundAudioPermissionPromptProps {
  /** Only display once onboarding/auth is settled so modals don't stack */
  ready: boolean;
  onNotify?: (msg: string) => void;
}

export const BackgroundAudioPermissionPrompt: React.FC<
  BackgroundAudioPermissionPromptProps
> = ({ ready, onNotify }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!ready || typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'granted' || saved === 'dismissed') {
        return;
      }
    } catch {
      // ignore storage errors
    }
    const timer = window.setTimeout(() => setOpen(true), 250);
    return () => window.clearTimeout(timer);
  }, [ready]);

  if (!open) return null;

  const handleAllow = async () => {
    setBusy(true);
    try {
      // 1. Immediately unlock Web Audio + Silent PCM WAV OS audio focus anchor under user gesture
      backgroundKeepAlive.primeFromUserGesture();
      await backgroundKeepAlive.requestBackgroundPermissions();
      try {
        window.localStorage.setItem(STORAGE_KEY, 'granted');
      } catch {
        // ignore
      }
      onNotify?.('Background playback & lock-screen controls enabled.');
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, 'dismissed');
    } catch {
      // ignore
    }
    setOpen(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bg-audio-perm-title"
      className="fixed inset-0 z-[68] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141418] border border-black/10 dark:border-white/12 p-6 shadow-2xl space-y-5">
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto -mt-1" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-[#FF3B5C]/15 text-[#FF3B5C] flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </span>
            <div>
              <h2
                id="bg-audio-perm-title"
                className="font-display text-lg font-bold text-[#111114] dark:text-white leading-tight"
              >
                Enable Background Audio
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Keep music &amp; calls playing when minimized or screen is off
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close permission dialog"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 text-xs text-zinc-600 dark:text-zinc-300">
          <div className="flex items-start gap-3">
            <Bell className="w-4 h-4 text-[#FF3B5C] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="text-[#111114] dark:text-white">Lock-screen &amp; notification controls:</strong>{' '}
              Pause, skip, and seek ±10s directly from your notification bar.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <Lock className="w-4 h-4 text-[#FF3B5C] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="text-[#111114] dark:text-white">Uninterrupted audio focus:</strong>{' '}
              Activates background audio continuity and wake-lock protection when your screen turns off.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Used strictly for music playback, Live Rooms, and voice/video call audio continuity.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAllow()}
            className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e63352] text-white text-sm font-semibold transition-colors disabled:opacity-60"
          >
            {busy ? 'Enabling…' : 'Allow Background Audio'}
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="min-h-[44px] px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-sm font-medium text-[#111114] dark:text-white transition-colors"
          >
            Not Now
          </button>
        </div>
      </div>
    </div>
  );
};
