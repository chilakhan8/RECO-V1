import React, { useRef } from 'react';
import { Search, X, SlidersHorizontal } from 'lucide-react';
import { USER_AVATAR_URL } from '../lib/assets';
import type { UserProfile } from '../types';

interface GlobalHeaderProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  onSearchSubmit: (query: string) => void;
  onClearSearch: () => void;
  onLogoClick: () => void;
  onOpenSettings: () => void;
  profile: UserProfile;
}

export function GlobalHeader({
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onClearSearch,
  onLogoClick,
  onOpenSettings,
  profile,
}: GlobalHeaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (trimmed) {
      onSearchSubmit(trimmed);
      inputRef.current?.blur();
    }
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-40 h-14 bg-[#F6F6F8]/92 dark:bg-[#0A0A0C]/92 backdrop-blur-md border-b border-black/[0.08] dark:border-white/[0.08]">
      <div className="h-full max-w-[1440px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-3 sm:gap-8">
        {/* Left Zone: RECO V2 Logo */}
        <button
          type="button"
          onClick={onLogoClick}
          className="flex items-center gap-2.5 min-h-[44px] whitespace-nowrap shrink-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] rounded-lg pr-1"
          aria-label="RECO V2 Home"
        >
          <span className="w-8 h-8 rounded-full bg-[#FF3B5C] flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:scale-105">
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-white" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" strokeOpacity="0.4" />
              <path d="M9.5 8.5L16 12L9.5 15.5V8.5Z" fill="currentColor" />
            </svg>
          </span>
          <span className="font-display text-lg font-bold tracking-tight text-[#111114] dark:text-[#F5F5F7]">
            RECO V2
          </span>
        </button>

        {/* Center Zone: Active YouTube Music Search Bar */}
        <form onSubmit={handleSubmit} className="flex-1 max-w-xl" role="search">
          <div className="relative flex items-center">
            <Search
              className="w-4 h-4 text-zinc-500 dark:text-zinc-400 absolute left-3.5 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search YouTube music, artists, moods..."
              aria-label="Search YouTube music"
              className="w-full h-10 pl-10 pr-10 rounded-xl text-sm bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-[#F5F5F7] placeholder:text-zinc-500 dark:placeholder:text-zinc-400 border border-transparent focus:border-[#FF3B5C]/60 focus:bg-white dark:focus:bg-[#141418] focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={onClearSearch}
                aria-label="Clear search"
                className="absolute right-1.5 w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </form>

        {/* Right Zone: User Profile Icon with quick access to Settings */}
        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="User profile and settings"
          className="flex items-center gap-2 min-w-[44px] min-h-[44px] pl-1 pr-1 sm:pr-2.5 rounded-full hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
        >
          <img
            src={USER_AVATAR_URL}
            alt={profile.name}
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
          />
          <SlidersHorizontal className="hidden sm:block w-4 h-4 text-zinc-500 dark:text-zinc-400" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
