import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X, CheckCircle2, Share } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface PWAInstallButtonProps {
  compact?: boolean;
  onNotify?: (msg: string) => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  onNotify,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onNotify?.('RECO Pro installed to your home screen.');
      }
      return;
    }
    setShowGuide(true);
  };

  // In the header bar, show the install button immediately when native install is ready or on iOS/Android
  if (compact && !isInstallable && !isIOS && !isAndroid) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleInstallClick()}
        aria-label="Install RECO Pro App"
        title="Install RECO Pro App"
        className={
          compact
            ? 'min-h-[40px] min-w-[40px] sm:min-w-0 px-2 sm:px-3 rounded-xl bg-[#FF3B5C]/12 hover:bg-[#FF3B5C] text-[#FF3B5C] hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]'
            : 'w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e63352] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]'
        }
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className={compact ? 'hidden md:inline' : ''}>Install App</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install RECO Pro on your device"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
        >
          <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141418] border border-black/10 dark:border-white/12 p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/pwa-192x192.png"
                  alt="RECO Pro"
                  className="w-11 h-11 rounded-xl object-cover ring-1 ring-black/10 dark:ring-white/15 shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold text-[#111114] dark:text-white truncate">
                    Install RECO Pro
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Direct install · No Play Store or APK warnings
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-zinc-700 dark:text-zinc-300 space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#FF3B5C]/15 text-[#FF3B5C] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Tap the <Share className="inline w-3.5 h-3.5 mx-0.5" /> <strong>Share</strong>{' '}
                    button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#FF3B5C]/15 text-[#FF3B5C] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#FF3B5C]/15 text-[#FF3B5C] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    Tap <strong>Add</strong> to launch RECO Pro full-screen with its app icon.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="text-sm text-zinc-700 dark:text-zinc-300 space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#FF3B5C]/15 text-[#FF3B5C] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Open the live app URL in <strong>Google Chrome</strong> (outside embedded preview
                    frames).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#FF3B5C]/15 text-[#FF3B5C] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Tap the browser menu (<strong>⋮</strong>) → <strong>Install app</strong> (or{' '}
                    <strong>Add to Home screen</strong>).
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-[#FF3B5C]/15 text-[#FF3B5C] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    Confirm <strong>Install</strong> — RECO Pro installs cleanly with its custom logo
                    and zero Play Protect warnings.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-black/[0.06] dark:bg-white/[0.09] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-sm font-semibold text-[#111114] dark:text-white transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const PWAInstallSettingsCard: React.FC<{ onNotify?: (msg: string) => void }> = ({
  onNotify,
}) => {
  const { isInstalled } = usePWAInstall();

  return (
    <div className="p-3.5 rounded-2xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.07] dark:border-white/[0.08] space-y-3">
      <div className="flex items-center gap-3">
        <img
          src="/pwa-192x192.png"
          alt="RECO Pro icon"
          className="w-10 h-10 rounded-xl object-cover ring-1 ring-black/10 dark:ring-white/15 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-[#FF3B5C] shrink-0" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
              RECO Pro Mobile App
            </p>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-snug mt-0.5">
            {isInstalled
              ? 'Installed in standalone mode with lock-screen media controls.'
              : 'Install directly to your home screen with zero Play Protect warnings.'}
          </p>
        </div>
      </div>

      {isInstalled ? (
        <div className="flex items-center gap-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Running as installed app</span>
        </div>
      ) : (
        <PWAInstallButton onNotify={onNotify} />
      )}
    </div>
  );
};

export const OfflineIndicator: React.FC<{ bottomClass?: string }> = ({
  bottomClass = 'bottom-[72px]',
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed ${bottomClass} left-3 z-40 flex items-center gap-2 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-black shadow-lg max-w-[calc(100vw-1.5rem)]`}
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">Offline Mode · Saved downloads still play</span>
    </div>
  );
};
