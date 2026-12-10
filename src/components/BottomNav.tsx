import { Compass, Home, Library, MessageCircle, Mic2, User } from 'lucide-react';
import type { CustomUiConfig, NavTab } from '../types';

interface BottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  hasChatActivity?: boolean;
  customUi?: CustomUiConfig;
}

const TABS: Array<{ id: NavTab; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'chat', label: 'Chat', icon: MessageCircle },
  { id: 'artists', label: 'Artists', icon: Mic2 },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'profile', label: 'Profile', icon: User },
];

export function BottomNav({
  activeTab,
  onSelectTab,
  hasChatActivity = false,
  customUi,
}: BottomNavProps) {
  const customAccent =
    customUi?.accentColor && /^#[0-9a-fA-F]{6}$/.test(customUi.accentColor)
      ? customUi.accentColor
      : undefined;

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 left-0 right-0 z-40 h-14 bg-[#F6F6F8]/95 dark:bg-[#0A0A0C]/95 backdrop-blur-md border-t border-black/[0.08] dark:border-white/[0.08]"
    >
      <div className="h-full max-w-2xl mx-auto grid grid-cols-6 items-center px-0.5">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          const displayLabel = customUi?.navLabels?.[id] || label;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={isActive ? 'page' : undefined}
              style={isActive && customAccent ? { color: customAccent } : undefined}
              className={`relative flex flex-col items-center justify-center h-full min-h-[44px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FF3B5C] ${
                isActive
                  ? 'text-[#FF3B5C]'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-[#111114] dark:hover:text-white'
              }`}
            >
              {isActive && (
                <span
                  style={customAccent ? { backgroundColor: customAccent } : undefined}
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-7 h-0.5 rounded-full bg-[#FF3B5C]"
                  aria-hidden="true"
                />
              )}
              <span className="relative">
                <Icon className="w-5 h-5" strokeWidth={isActive ? 2.3 : 1.8} aria-hidden="true" />
                {id === 'chat' && hasChatActivity && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-[#F6F6F8] dark:ring-[#0A0A0C]"
                  />
                )}
              </span>
              <span className="text-[10px] sm:text-[11px] font-medium leading-none mt-1 whitespace-nowrap">
                {displayLabel}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
