import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronRight,
  ImagePlus,
  Loader2,
  Music2,
  Pencil,
  Search,
  Shuffle,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  CURATED_NAMES,
  deriveHandleFromName,
  generateRandomDisplayName,
  NAME_VIBES,
  processAvatarImageFile,
  type NameSuggestion,
} from '../lib/avatarImage';

export interface OnboardingDraftProfile {
  name: string;
  handle: string;
  avatarUrl?: string;
}

interface OnboardingWelcomeScreenProps {
  initialName?: string;
  initialAvatarUrl?: string;
  onSignInWithGmail: (draft: OnboardingDraftProfile) => Promise<void>;
  onSignInAsGuest: (draft: OnboardingDraftProfile) => Promise<void>;
}

function GoogleMark() {
  return (
    <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.57.38-2.29V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1c.95-2.84 3.6-4.95 6.72-4.95z"
      />
    </svg>
  );
}

export function OnboardingWelcomeScreen({
  initialName = '',
  initialAvatarUrl,
  onSignInWithGmail,
  onSignInAsGuest,
}: OnboardingWelcomeScreenProps) {
  const [displayName, setDisplayName] = useState(
    initialName && initialName !== 'Guest Account' ? initialName : ''
  );
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(initialAvatarUrl);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Find a Name drawer/panel state
  const [nameFinderOpen, setNameFinderOpen] = useState(false);
  const [nameSearch, setNameSearch] = useState('');
  const [selectedVibe, setSelectedVibe] = useState<'All' | NameSuggestion['vibe']>('All');

  // Sign-In two-option sheet state
  const [signInSheetOpen, setSignInSheetOpen] = useState(false);
  const [authBusyMode, setAuthBusyMode] = useState<'gmail' | 'guest' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const trimmedName = displayName.trim();
  const handlePreview = deriveHandleFromName(trimmedName || 'listener');

  const filteredNames = useMemo(() => {
    const q = nameSearch.trim().toLowerCase();
    return CURATED_NAMES.filter((item) => {
      if (selectedVibe !== 'All' && item.vibe !== selectedVibe) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.vibe.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [nameSearch, selectedVibe]);

  const handlePickPhotoClick = () => {
    setPhotoError(null);
    fileInputRef.current?.click();
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError(null);
    try {
      const processed = await processAvatarImageFile(file);
      setAvatarUrl(processed);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Could not load that image.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleEditNameFocus = () => {
    nameInputRef.current?.focus();
    nameInputRef.current?.select();
  };

  const handleShuffleName = () => {
    const next = generateRandomDisplayName(displayName);
    setDisplayName(next);
  };

  const buildDraft = (): OnboardingDraftProfile => ({
    name: trimmedName,
    handle: deriveHandleFromName(trimmedName || 'listener'),
    avatarUrl,
  });

  const handleOpenSignInOptions = () => {
    setAuthError(null);
    setSignInSheetOpen(true);
  };

  const handleChooseGmail = async () => {
    if (authBusyMode) return;
    setAuthError(null);
    setAuthBusyMode('gmail');
    try {
      await onSignInWithGmail(buildDraft());
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Could not sign in with Gmail. Please try again.'
      );
      setAuthBusyMode(null);
    }
  };

  const handleChooseGuest = async () => {
    if (authBusyMode) return;
    setAuthError(null);
    setAuthBusyMode('guest');
    try {
      await onSignInAsGuest(buildDraft());
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Could not start Guest Account. Please try again.'
      );
      setAuthBusyMode(null);
    }
  };

  const avatarInitials = useMemo(() => {
    if (!trimmedName) return 'R';
    const parts = trimmedName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  }, [trimmedName]);

  return (
    <div className="fixed inset-0 z-[65] overflow-y-auto bg-[#F6F6F8] dark:bg-[#0A0A0C] text-[#111114] dark:text-[#F4F4F6]">
      {/* Subtle top ambient accent wash (atmospheric, never muddy) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-[#FF3B5C]/12 via-[#FF3B5C]/4 to-transparent dark:from-[#FF3B5C]/14 dark:via-[#FF3B5C]/5 dark:to-transparent"
      />

      <div className="relative min-h-dvh max-w-5xl mx-auto px-5 sm:px-8 py-7 sm:py-10 flex flex-col lg:grid lg:grid-cols-12 lg:items-center lg:gap-12">
        {/* Left Column on Desktop / Compact Brand Header on Mobile */}
        <header className="lg:col-span-5 flex flex-col justify-center mb-6 lg:mb-0">
          <div className="flex items-center gap-2.5 mb-5">
            <span className="w-10 h-10 rounded-xl bg-[#FF3B5C] text-white flex items-center justify-center shadow-md shadow-[#FF3B5C]/25">
              <Music2 className="w-5 h-5" />
            </span>
            <span className="text-lg font-bold tracking-tight text-[#111114] dark:text-white">
              RECO Pro
            </span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-[1.12] text-[#111114] dark:text-white">
            Your music identity, ready in seconds.
          </h1>
          <p className="mt-3 text-sm sm:text-base text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-md">
            Add your profile picture, pick or edit your display name, and sign in with Gmail or a Guest account to start listening.
          </p>

          {/* Desktop-only unboxed feature overview (keeps mobile viewport clean & focused) */}
          <dl className="hidden lg:grid grid-cols-2 gap-6 mt-10 pt-8 border-t border-black/[0.08] dark:border-white/[0.08]">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Personal Feed
              </dt>
              <dd className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
                Instant audio & video mixes tuned to your mood.
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Live Rooms
              </dt>
              <dd className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
                Listen together, chat, and share your 1-minute status song.
              </dd>
            </div>
          </dl>
        </header>

        {/* Right Column on Desktop / Main Setup Form on Mobile */}
        <section
          aria-label="Profile Setup and Sign In"
          className="lg:col-span-7 flex-1 flex flex-col justify-between lg:justify-center"
        >
          <div className="rounded-3xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.09] p-5 sm:p-7 shadow-sm dark:shadow-none space-y-6">
            {/* 1. Profile Picture Picker */}
            <div className="flex flex-col sm:flex-row items-center gap-5 pb-6 border-b border-black/[0.07] dark:border-white/[0.08]">
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={handlePickPhotoClick}
                  disabled={photoBusy}
                  aria-label={avatarUrl ? 'Change profile picture' : 'Add profile picture'}
                  className="group relative w-28 h-28 rounded-full overflow-hidden bg-zinc-100 dark:bg-zinc-900 ring-2 ring-black/10 dark:ring-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] transition-transform active:scale-[0.98]"
                >
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={trimmedName || 'Selected profile picture'}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#FF3B5C]/20 via-zinc-100 to-zinc-200 dark:from-[#FF3B5C]/25 dark:via-[#1C1C22] dark:to-[#111116]">
                      <span className="text-2xl font-bold tracking-tight text-[#111114] dark:text-white">
                        {avatarInitials}
                      </span>
                      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mt-0.5">
                        Add photo
                      </span>
                    </div>
                  )}

                  {photoBusy && (
                    <span className="absolute inset-0 bg-black/55 flex items-center justify-center">
                      <Loader2 className="w-6 h-6 text-white animate-spin" />
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handlePickPhotoClick}
                  disabled={photoBusy}
                  aria-label="Choose profile picture from device"
                  className="absolute -bottom-1 -right-1 w-10 h-10 rounded-full bg-[#FF3B5C] text-white shadow-md ring-2 ring-white dark:ring-[#141418] flex items-center justify-center hover:bg-[#e53250] active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                >
                  <Camera className="w-4 h-4" />
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoChange}
                  className="hidden"
                />
              </div>

              <div className="flex-1 text-center sm:text-left min-w-0 space-y-2.5">
                <div>
                  <h2 className="text-base font-semibold text-[#111114] dark:text-white">
                    Profile Picture
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Shown on your profile, chats, and live rooms.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <button
                    type="button"
                    onClick={handlePickPhotoClick}
                    disabled={photoBusy}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-sm font-semibold text-[#111114] dark:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                  >
                    <ImagePlus className="w-4 h-4 text-[#FF3B5C]" />
                    <span>{avatarUrl ? 'Change Profile Picture' : 'Add Profile Picture'}</span>
                  </button>

                  {avatarUrl && (
                    <button
                      type="button"
                      onClick={() => setAvatarUrl(undefined)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-black/10 dark:border-white/12 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-[#FF3B5C] hover:border-[#FF3B5C]/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                {photoError && (
                  <p className="text-xs text-[#FF3B5C] font-medium" role="alert">
                    {photoError}
                  </p>
                )}
              </div>
            </div>

            {/* 2. Edit Name & Find a Name */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="onboarding-display-name"
                  className="text-sm font-semibold text-[#111114] dark:text-white"
                >
                  Display Name
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleEditNameFocus}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit Name</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNameFinderOpen((prev) => !prev)}
                    aria-expanded={nameFinderOpen}
                    className={`inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                      nameFinderOpen
                        ? 'bg-[#FF3B5C] text-white'
                        : 'bg-[#FF3B5C]/12 text-[#FF3B5C] hover:bg-[#FF3B5C]/20'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>Find a Name</span>
                  </button>
                </div>
              </div>

              <div className="relative">
                <input
                  ref={nameInputRef}
                  id="onboarding-display-name"
                  type="text"
                  maxLength={40}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name or tap Find a Name"
                  autoComplete="name"
                  className="w-full min-h-[48px] pl-4 pr-11 rounded-xl bg-[#F6F6F8] dark:bg-[#0D0D11] border border-black/12 dark:border-white/12 text-base text-[#111114] dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#FF3B5C] focus:ring-2 focus:ring-[#FF3B5C]/25 transition-colors"
                />
                {displayName && (
                  <button
                    type="button"
                    onClick={() => setDisplayName('')}
                    aria-label="Clear name"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-white transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 px-0.5">
                <span>
                  Handle preview: <strong className="font-semibold text-zinc-700 dark:text-zinc-300">{handlePreview}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleShuffleName}
                  className="inline-flex items-center gap-1 py-1 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-[#FF3B5C] transition-colors"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Random name</span>
                </button>
              </div>

              {/* Inline Interactive "Find a Name" Browser */}
              {nameFinderOpen && (
                <div className="pt-3 mt-2 border-t border-black/[0.08] dark:border-white/[0.08] space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={nameSearch}
                        onChange={(e) => setNameSearch(e.target.value)}
                        placeholder="Search by word or vibe (e.g. melody, night, desi)"
                        className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-[#F6F6F8] dark:bg-[#0D0D11] border border-black/10 dark:border-white/10 text-sm text-[#111114] dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#FF3B5C]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleShuffleName}
                      aria-label="Generate a random name"
                      className="min-h-[44px] px-3.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.13] text-xs font-semibold text-[#111114] dark:text-white inline-flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      <span>Shuffle</span>
                    </button>
                  </div>

                  {/* Clean horizontal vibe tabs (underline indicator, zero pill clutter) */}
                  <div
                    role="tablist"
                    aria-label="Filter name styles"
                    className="flex items-center gap-4 overflow-x-auto no-scrollbar border-b border-black/[0.07] dark:border-white/[0.07]"
                  >
                    {NAME_VIBES.map((vibe) => {
                      const active = selectedVibe === vibe;
                      return (
                        <button
                          key={vibe}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSelectedVibe(vibe)}
                          className={`pb-2.5 pt-1 text-xs font-semibold whitespace-nowrap border-b-2 transition-colors ${
                            active
                              ? 'border-[#FF3B5C] text-[#FF3B5C]'
                              : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-[#111114] dark:hover:text-white'
                          }`}
                        >
                          {vibe}
                        </button>
                      );
                    })}
                  </div>

                  {/* Selectable Name Grid */}
                  {filteredNames.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-0.5">
                      {filteredNames.map((item) => {
                        const isSelected =
                          trimmedName.toLowerCase() === item.name.toLowerCase();
                        return (
                          <button
                            key={item.name}
                            type="button"
                            onClick={() => {
                              setDisplayName(item.name);
                              setNameFinderOpen(false);
                            }}
                            className={`min-h-[44px] px-3 py-2 rounded-xl text-left border transition-colors flex items-center justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                              isSelected
                                ? 'border-[#FF3B5C] bg-[#FF3B5C]/10 text-[#FF3B5C]'
                                : 'border-black/[0.08] dark:border-white/[0.08] bg-[#F6F6F8]/70 dark:bg-[#0D0D11]/70 text-[#111114] dark:text-zinc-100 hover:border-[#FF3B5C]/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{item.name}</p>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                {item.vibe}
                              </p>
                            </div>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      No matching names found. Try another keyword or tap Shuffle.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. Primary "Sign In" Button (Opens Gmail & Guest Account Options) */}
            <div className="pt-2 space-y-3">
              <button
                type="button"
                onClick={handleOpenSignInOptions}
                className="w-full min-h-[52px] px-6 rounded-2xl bg-[#FF3B5C] hover:bg-[#e53250] active:scale-[0.99] text-white text-base font-semibold shadow-lg shadow-[#FF3B5C]/25 flex items-center justify-center gap-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-[#141418]"
              >
                <span>Sign In</span>
                <ChevronRight className="w-5 h-5" />
              </button>
              <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
                Choose Gmail or Guest Account on the next step
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Sign In Two-Option Bottom Sheet (Mobile) / Centered Dialog (Desktop) */}
      {signInSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="signin-options-title"
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !authBusyMode) {
              setSignInSheetOpen(false);
            }
          }}
        >
          <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141418] border-t sm:border border-black/10 dark:border-white/12 p-6 pb-8 sm:pb-6 shadow-2xl space-y-5">
            {/* Mobile drag handle indicator */}
            <div className="sm:hidden w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto -mt-1" />

            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="signin-options-title"
                  className="text-lg font-bold text-[#111114] dark:text-white"
                >
                  Sign In to RECO Pro
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  {trimmedName
                    ? `Continuing as ${trimmedName} · Choose an account option`
                    : 'Choose how you want to continue'}
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(authBusyMode)}
                onClick={() => setSignInSheetOpen(false)}
                aria-label="Close sign in options"
                className="w-10 h-10 -mr-1.5 -mt-1 rounded-full flex items-center justify-center text-zinc-500 hover:text-[#111114] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {authError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-xl bg-[#FF3B5C]/10 border border-[#FF3B5C]/25 text-xs font-medium text-[#FF3B5C]"
              >
                {authError}
              </div>
            )}

            <div className="space-y-3">
              {/* Option 1: Sign in with Gmail */}
              <button
                type="button"
                onClick={handleChooseGmail}
                disabled={Boolean(authBusyMode)}
                className="w-full min-h-[64px] px-4 py-3.5 rounded-2xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] hover:opacity-95 active:scale-[0.99] disabled:opacity-60 transition-all flex items-center gap-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
              >
                <span className="w-10 h-10 rounded-xl bg-white dark:bg-zinc-100 flex items-center justify-center shrink-0">
                  {authBusyMode === 'gmail' ? (
                    <Loader2 className="w-5 h-5 text-[#111114] animate-spin" />
                  ) : (
                    <GoogleMark />
                  )}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">Sign in using Gmail</p>
                  <p className="text-xs text-zinc-300 dark:text-zinc-600 mt-0.5">
                    Sync playlists, likes, and profile across devices
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0 opacity-70" />
              </button>

              {/* Option 2: Sign in with Guest Account */}
              <button
                type="button"
                onClick={handleChooseGuest}
                disabled={Boolean(authBusyMode)}
                className="w-full min-h-[64px] px-4 py-3.5 rounded-2xl bg-[#F6F6F8] dark:bg-[#1D1D24] border border-black/10 dark:border-white/12 text-[#111114] dark:text-white hover:border-[#FF3B5C]/50 active:scale-[0.99] disabled:opacity-60 transition-all flex items-center gap-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
              >
                <span className="w-10 h-10 rounded-xl bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center shrink-0">
                  {authBusyMode === 'guest' ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <User className="w-5 h-5" />
                  )}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold">Sign in using Guest Account</p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Start right away with your chosen name and picture
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 shrink-0 text-zinc-400" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
