import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Globe,
  Heart,
  Loader2,
  Play,
  Radio,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { fetchFeed, fetchTrending } from '../lib/api';
import { GENRE_DIRECTORY, LANGUAGE_SECTIONS, MOOD_DEFINITIONS } from '../lib/assets';
import type { MoodId, Track } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

interface ExplorePageProps {
  likedIds: Set<string>;
  savedIds: Set<string>;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  onLaunchMoodFeed: (mood: MoodId, label: string, languages?: string[]) => void;
  onLaunchGenreFeed: (genre: string, languages?: string[]) => void;
  onLaunchLanguageFeed: (languageId: string, displayLabel: string) => void;
  onToggleLike: (track: Track) => void;
  onToggleSave: (track: Track) => void;
  onArtistClick: (artistName: string) => void;
}

export function ExplorePage({
  likedIds,
  savedIds,
  onPlayTrackInFeed,
  onLaunchMoodFeed,
  onLaunchGenreFeed,
  onLaunchLanguageFeed,
  onToggleLike,
  onToggleSave,
  onArtistClick,
}: ExplorePageProps) {
  // Multi-language global Explore filter (28 languages + "All Languages" reset)
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [showAllLanguages, setShowAllLanguages] = useState(false);

  const [trending, setTrending] = useState<Track[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(true);
  const [trendingLoadingMore, setTrendingLoadingMore] = useState(false);
  const [trendingPage, setTrendingPage] = useState(1);
  const [trendingHasMore, setTrendingHasMore] = useState(true);

  const moodScrollerRef = useRef<HTMLDivElement>(null);
  const trendingScrollerRef = useRef<HTMLDivElement>(null);
  const trendingSentinelRef = useRef<HTMLDivElement>(null);
  const seenTrendingIdsRef = useRef<Set<string>>(new Set());
  const trendingFetchingRef = useRef<boolean>(false);

  const [selectedLang, setSelectedLang] = useState('Bengali');
  const [langTracks, setLangTracks] = useState<Track[]>([]);
  const [langLoading, setLangLoading] = useState(true);

  const [discoveryTracks, setDiscoveryTracks] = useState<Track[]>([]);
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryPage, setDiscoveryPage] = useState(0);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const seenDiscoveryIds = useRef<Set<string>>(new Set());

  const activeLanguageObj =
    LANGUAGE_SECTIONS.find((l) => l.id === selectedLang) || LANGUAGE_SECTIONS[0];

  const langFilterKey = useMemo(() => selectedLanguages.join(','), [selectedLanguages]);
  const langFilterSummary = useMemo(() => {
    if (selectedLanguages.length === 0) return 'All Languages';
    if (selectedLanguages.length <= 3) return selectedLanguages.join(', ');
    return `${selectedLanguages.slice(0, 3).join(', ')} +${selectedLanguages.length - 3}`;
  }, [selectedLanguages]);

  const toggleExploreLanguage = (langId: string) => {
    setSelectedLanguages((prev) => {
      const next = prev.includes(langId) ? prev.filter((l) => l !== langId) : [...prev, langId];
      if (next.length > 0) {
        setSelectedLang(next[next.length - 1]);
      }
      return next;
    });
  };

  const resetExploreLanguages = () => {
    setSelectedLanguages([]);
  };

  const scrollRail = (ref: React.RefObject<HTMLDivElement | null>, direction: 'left' | 'right') => {
    const el = ref.current;
    if (!el) return;
    const distance = Math.max(260, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === 'right' ? distance : -distance,
      behavior: 'smooth',
    });
  };

  // Fetch Daily Trending Songs Charts (dynamically updated whenever selectedLanguages changes)
  useEffect(() => {
    let active = true;
    setTrendingLoading(true);
    trendingFetchingRef.current = true;
    seenTrendingIdsRef.current = new Set();
    const activeLangs = selectedLanguages.length > 0 ? selectedLanguages : undefined;

    fetchTrending(12, 1, undefined, activeLangs)
      .then((res) => {
        if (!active) return;
        seenTrendingIdsRef.current = new Set(res.tracks.map((t) => t.videoId));
        setTrending(res.tracks);
        setTrendingPage(1);
        setTrendingHasMore(res.tracks.length > 0);
      })
      .catch(() => {
        if (active) setTrending([]);
      })
      .finally(() => {
        trendingFetchingRef.current = false;
        if (active) setTrendingLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [langFilterKey]);

  // Infinite right-to-left horizontal trending loader
  const loadMoreTrending = useCallback(async () => {
    if (trendingFetchingRef.current || !trendingHasMore || trendingPage >= 20) return;
    trendingFetchingRef.current = true;
    setTrendingLoadingMore(true);
    try {
      const nextPage = trendingPage + 1;
      const activeLangs = selectedLanguages.length > 0 ? selectedLanguages : undefined;
      const res = await fetchTrending(10, nextPage, Array.from(seenTrendingIdsRef.current), activeLangs);
      const fresh = res.tracks.filter((t) => !seenTrendingIdsRef.current.has(t.videoId));
      fresh.forEach((t) => seenTrendingIdsRef.current.add(t.videoId));
      if (fresh.length > 0) {
        setTrending((prev) => [...prev, ...fresh]);
        setTrendingPage(nextPage);
      } else {
        setTrendingPage(nextPage);
        if (nextPage >= 10) setTrendingHasMore(false);
      }
    } catch {
      // keep existing loaded trending items intact
    } finally {
      trendingFetchingRef.current = false;
      setTrendingLoadingMore(false);
    }
  }, [trendingHasMore, trendingPage, selectedLanguages]);

  // Horizontal IntersectionObserver so scrolling right-to-left continuously loads more trending songs
  useEffect(() => {
    if (trendingLoading || !trendingHasMore) return;
    const rootEl = trendingScrollerRef.current;
    const sentinelEl = trendingSentinelRef.current;
    if (!rootEl || !sentinelEl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !trendingFetchingRef.current) {
          void loadMoreTrending();
        }
      },
      {
        root: rootEl,
        rootMargin: '0px 320px 0px 0px',
        threshold: 0.05,
      }
    );
    observer.observe(sentinelEl);
    return () => observer.disconnect();
  }, [trendingLoading, trendingHasMore, loadMoreTrending, trending.length]);

  // Fetch Language-based music section whenever selectedLang changes
  useEffect(() => {
    let active = true;
    setLangLoading(true);
    fetchFeed({ seed: `lang-${selectedLang}-${new Date().toDateString()}`, language: selectedLang, limit: 8 })
      .then((res) => {
        if (active) setLangTracks(res.tracks);
      })
      .catch(() => {
        if (active) setLangTracks([]);
      })
      .finally(() => {
        if (active) setLangLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedLang]);

  // Endless Discovery loader (respects active multi-language filter)
  const loadMoreDiscovery = useCallback(async (reset = false) => {
    if (discoveryLoading && !reset) return;
    setDiscoveryLoading(true);
    try {
      const pageToUse = reset ? 0 : discoveryPage;
      const excludeList = reset ? [] : Array.from(seenDiscoveryIds.current);
      const nextSeed = `explore-endless-${langFilterKey || 'all'}-${pageToUse}-${Date.now()}`;
      const res = await fetchFeed({
        seed: nextSeed,
        languages: selectedLanguages.length > 0 ? selectedLanguages : undefined,
        exclude: excludeList,
        limit: 12,
      });
      if (reset) {
        seenDiscoveryIds.current = new Set(res.tracks.map((t) => t.videoId));
        setDiscoveryTracks(res.tracks);
        setDiscoveryPage(1);
      } else {
        const fresh = res.tracks.filter((t) => !seenDiscoveryIds.current.has(t.videoId));
        fresh.forEach((t) => seenDiscoveryIds.current.add(t.videoId));
        if (fresh.length > 0) {
          setDiscoveryTracks((prev) => [...prev, ...fresh]);
          setDiscoveryPage((p) => p + 1);
        }
      }
    } finally {
      setDiscoveryLoading(false);
    }
  }, [discoveryLoading, discoveryPage, langFilterKey, selectedLanguages]);

  // Reload Endless Discovery cleanly whenever language filter changes
  useEffect(() => {
    void loadMoreDiscovery(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [langFilterKey]);

  // IntersectionObserver for automatic Endless Discovery scroll loading
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !discoveryLoading && discoveryTracks.length < 72) {
          void loadMoreDiscovery(false);
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [discoveryLoading, discoveryTracks.length, loadMoreDiscovery]);

  const visibleLanguages = showAllLanguages ? LANGUAGE_SECTIONS : LANGUAGE_SECTIONS.slice(0, 12);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 space-y-10">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#111114] dark:text-[#F5F5F7]">
            Explore Music
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Filter across {LANGUAGE_SECTIONS.length} languages to dynamically update moods, trending charts, genres, and discovery.
          </p>
        </div>
      </div>

      {/* Top Multi-Language Filter (Above Moods & Energy) */}
      <section
        aria-label="Language filter"
        className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-4 h-4 text-[#FF3B5C] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white">
              Language Filter
            </h2>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              · {selectedLanguages.length === 0 ? `${LANGUAGE_SECTIONS.length} languages active` : `${selectedLanguages.length} selected (${langFilterSummary})`}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {selectedLanguages.length > 0 && (
              <button
                type="button"
                onClick={resetExploreLanguages}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#FF3B5C]/12 hover:bg-[#FF3B5C]/20 text-[#FF3B5C] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>All Languages</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowAllLanguages((prev) => !prev)}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-xs font-medium text-[#111114] dark:text-zinc-200 inline-flex items-center gap-1 transition-colors"
            >
              <span>{showAllLanguages ? 'Show Fewer' : `All ${LANGUAGE_SECTIONS.length}`}</span>
              {showAllLanguages ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={resetExploreLanguages}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
              selectedLanguages.length === 0
                ? 'bg-[#FF3B5C] text-white shadow-xs'
                : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
            }`}
          >
            {selectedLanguages.length === 0 && <Check className="w-3.5 h-3.5" />}
            <span>All Languages</span>
          </button>

          {visibleLanguages.map((lang) => {
            const isSelected = selectedLanguages.includes(lang.id);
            return (
              <button
                key={`filter-${lang.id}`}
                type="button"
                onClick={() => toggleExploreLanguage(lang.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#FF3B5C] text-white shadow-xs'
                    : 'bg-black/[0.04] dark:bg-white/[0.05] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.08] dark:hover:bg-white/[0.11]'
                }`}
              >
                {isSelected && <Check className="w-3 h-3 shrink-0" />}
                <span>{lang.displayLabel}</span>
                {lang.nativeLabel !== lang.displayLabel && (
                  <span className={`text-[11px] ${isSelected ? 'text-white/80' : 'text-zinc-400 dark:text-zinc-500'}`}>
                    {lang.nativeLabel}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 1: Moods & Energy (14 Curated Moods — Right-to-Left Horizontal Scroll Rail) */}
      <section aria-labelledby="explore-moods-heading">
        <div className="flex items-end justify-between gap-4 mb-4">
          <div>
            <h2 id="explore-moods-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
              Moods &amp; Energy
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {MOOD_DEFINITIONS.length} curated moods
              {selectedLanguages.length > 0 ? ` · Filtered for ${langFilterSummary}` : ' · Scroll sideways to explore & launch a mix'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => scrollRail(moodScrollerRef, 'left')}
              aria-label="Scroll moods left"
              className="min-w-[40px] min-h-[40px] w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.13] text-[#111114] dark:text-white flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollRail(moodScrollerRef, 'right')}
              aria-label="Scroll moods right"
              className="min-w-[40px] min-h-[40px] w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.13] text-[#111114] dark:text-white flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          ref={moodScrollerRef}
          className="flex items-stretch gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory scroll-smooth pb-2 -mx-1 px-1"
        >
          {MOOD_DEFINITIONS.map((mood) => (
            <button
              key={mood.id}
              type="button"
              onClick={() =>
                onLaunchMoodFeed(
                  mood.id,
                  selectedLanguages.length > 0 ? `${mood.label} · ${langFilterSummary}` : `${mood.label} Mix`,
                  selectedLanguages.length > 0 ? selectedLanguages : undefined
                )
              }
              className="group relative w-[224px] sm:w-[272px] aspect-[16/10] rounded-2xl overflow-hidden text-left shrink-0 snap-start border border-black/[0.08] dark:border-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
            >
              {mood.imageUrl ? (
                <img
                  src={mood.imageUrl}
                  alt={mood.label}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              ) : (
                <div className={`absolute inset-0 bg-gradient-to-br ${mood.gradientClass}`}>
                  <svg
                    viewBox="0 0 320 180"
                    className="w-full h-full opacity-25 text-white"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M0 110 Q 45 70, 90 105 T 180 95 T 270 115 T 320 88"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <path
                      d="M0 132 Q 60 92, 120 125 T 240 108 T 320 124"
                      stroke="currentColor"
                      strokeWidth="1"
                      strokeOpacity="0.65"
                    />
                  </svg>
                </div>
              )}

              <div className="absolute inset-0 bg-gradient-to-t from-black/88 via-black/40 to-black/15" />

              <div className="relative h-full p-4 flex flex-col justify-between">
                <div className="flex justify-end">
                  <span className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-sm text-white flex items-center justify-center opacity-90 group-hover:bg-[#FF3B5C] transition-colors">
                    <Play className="w-4 h-4 ml-0.5 fill-current" />
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-lg sm:text-xl font-bold text-white leading-tight">
                    {mood.label}
                  </h3>
                  <p className="text-xs text-white/80 line-clamp-1 mt-0.5">{mood.subtitle}</p>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Section 2: Daily Trending Songs Charts (Infinite Right-to-Left Horizontal Scroll Rail) */}
      <section aria-labelledby="explore-trending-heading">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <TrendingUp className="w-5 h-5 text-[#FF3B5C]" aria-hidden="true" />
              <h2 id="explore-trending-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
                Daily Trending Songs Charts
              </h2>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              <span className="font-mono tabular-nums">{trending.length}</span> ranked songs
              {selectedLanguages.length > 0 ? ` · ${langFilterSummary}` : ' · Keep scrolling sideways for more'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => scrollRail(trendingScrollerRef, 'left')}
              aria-label="Scroll trending songs left"
              className="min-w-[40px] min-h-[40px] w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.13] text-[#111114] dark:text-white flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollRail(trendingScrollerRef, 'right')}
              aria-label="Scroll trending songs right"
              className="min-w-[40px] min-h-[40px] w-10 h-10 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.13] text-[#111114] dark:text-white flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            {trending.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayTrackInFeed(trending, 0, 'Daily Trending Charts')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-medium hover:bg-[#e82d4d] transition-colors whitespace-nowrap"
              >
                Play Chart
              </button>
            )}
          </div>
        </div>

        {trendingLoading ? (
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="w-[248px] sm:w-[270px] h-64 rounded-2xl shrink-0 bg-black/[0.04] dark:bg-white/[0.04] animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div
            ref={trendingScrollerRef}
            className="flex items-stretch gap-3.5 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory scroll-smooth pb-2 -mx-1 px-1"
          >
            {trending.map((track, idx) => {
              const rank = String(idx + 1).padStart(2, '0');
              const isLiked = likedIds.has(track.videoId);
              const isSaved = savedIds.has(track.videoId);

              return (
                <div
                  key={`${track.videoId}-${idx}`}
                  className="w-[248px] sm:w-[270px] shrink-0 snap-start rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] overflow-hidden flex flex-col group hover:border-[#FF3B5C]/40 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onPlayTrackInFeed(trending, idx, 'Daily Trending Charts')}
                    className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                    aria-label={`Play #${rank} ${track.title}`}
                  >
                    <TrackThumbnail
                      src={track.thumbnail}
                      alt={track.title}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg bg-black/75 backdrop-blur-xs font-mono tabular-nums text-xs font-semibold text-white">
                      #{rank}
                    </span>
                    {track.duration && (
                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 font-mono tabular-nums text-[11px] text-white">
                        {track.duration}
                      </span>
                    )}
                    <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <span className="w-11 h-11 rounded-full bg-[#FF3B5C] text-white flex items-center justify-center shadow-lg">
                        <Play className="w-5 h-5 ml-0.5 fill-current" />
                      </span>
                    </span>
                  </button>

                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onPlayTrackInFeed(trending, idx, 'Daily Trending Charts')}
                        className="text-sm font-semibold text-[#111114] dark:text-white hover:text-[#FF3B5C] transition-colors line-clamp-1 text-left w-full"
                      >
                        {track.title}
                      </button>
                      <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 mt-1 truncate">
                        <button
                          type="button"
                          onClick={() => onArtistClick(track.artist)}
                          className="hover:text-[#111114] dark:hover:text-white transition-colors truncate"
                        >
                          {track.artist}
                        </button>
                        {track.viewCount && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums shrink-0">{track.viewCount}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => onPlayTrackInFeed(trending, idx, 'Daily Trending Charts')}
                        className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-[#FF3B5C] hover:bg-[#FF3B5C]/10 inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Play</span>
                      </button>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onToggleLike(track)}
                          aria-label={isLiked ? 'Unlike' : 'Like'}
                          className="w-9 h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                        >
                          <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#FF3B5C] text-[#FF3B5C]' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleSave(track)}
                          aria-label={isSaved ? 'Remove save' : 'Save'}
                          className="w-9 h-9 flex items-center justify-center rounded-xl text-zinc-400 hover:text-amber-400 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                        >
                          <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-amber-400 text-amber-400' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Horizontal Infinite Scroll Sentinel Card */}
            {trendingHasMore && (
              <div
                ref={trendingSentinelRef}
                className="w-[180px] shrink-0 snap-start rounded-2xl border border-dashed border-black/15 dark:border-white/15 flex flex-col items-center justify-center p-4 text-center gap-2.5"
              >
                {trendingLoadingMore ? (
                  <>
                    <Loader2 className="w-6 h-6 text-[#FF3B5C] animate-spin" />
                    <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      Loading more trending songs…
                    </p>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void loadMoreTrending()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-[#FF3B5C] hover:text-white text-xs font-semibold text-[#111114] dark:text-white transition-colors"
                  >
                    Load More Trending
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 3: Genre & Vibe Directory */}
      <section aria-labelledby="explore-genres-heading">
        <div className="flex items-baseline justify-between mb-4">
          <div>
            <h2 id="explore-genres-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
              Genre &amp; Vibe Directory
            </h2>
            {selectedLanguages.length > 0 && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Filtered for {langFilterSummary}
              </p>
            )}
          </div>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">8 curated channels</span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {GENRE_DIRECTORY.map((genre, i) => (
            <button
              key={genre.id}
              type="button"
              onClick={() =>
                onLaunchGenreFeed(
                  genre.label,
                  selectedLanguages.length > 0 ? selectedLanguages : undefined
                )
              }
              className="group p-4 sm:p-5 rounded-2xl text-left bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] hover:border-[#FF3B5C]/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
            >
              <div className="flex items-center justify-between text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500 mb-3">
                <span>{String(i + 1).padStart(2, '0')}</span>
                <Radio className="w-3.5 h-3.5 text-zinc-400 group-hover:text-[#FF3B5C] transition-colors" />
              </div>
              <h3 className="font-display text-base sm:text-lg font-bold text-[#111114] dark:text-white group-hover:text-[#FF3B5C] transition-colors">
                {genre.label}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2 leading-relaxed">
                {genre.descriptor}
              </p>
            </button>
          ))}
        </div>
      </section>

      {/* Section 4: Expanded Language-Based Music Sections (20 Languages including Bangla, Hindi, Punjabi, Telugu, Marathi & Global) */}
      <section aria-labelledby="explore-languages-heading">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-4">
          <div>
            <h2 id="explore-languages-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
              Music by Language
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              {LANGUAGE_SECTIONS.length} languages · Currently exploring {activeLanguageObj.displayLabel} ({activeLanguageObj.nativeLabel}) · {activeLanguageObj.region}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onLaunchLanguageFeed(activeLanguageObj.id, activeLanguageObj.displayLabel)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-medium hover:bg-[#e82d4d] transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Play {activeLanguageObj.displayLabel} Feed
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 mb-5">
          {LANGUAGE_SECTIONS.map((lang) => {
            const active = lang.id === selectedLang;
            return (
              <button
                key={lang.id}
                type="button"
                onClick={() => setSelectedLang(lang.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#FF3B5C] text-white'
                    : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
                }`}
              >
                <span>{lang.displayLabel}</span>
                {lang.nativeLabel !== lang.displayLabel && (
                  <span className={active ? 'text-white/80' : 'text-zinc-400 dark:text-zinc-500'}>
                    {lang.nativeLabel}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {langLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="aspect-video rounded-xl bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {langTracks.map((track, idx) => (
              <div
                key={`lang-${track.videoId}-${idx}`}
                className="group flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => onPlayTrackInFeed(langTracks, idx, `${activeLanguageObj.displayLabel} Music`)}
                  className="relative aspect-video rounded-xl overflow-hidden bg-zinc-900 border border-black/[0.08] dark:border-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                >
                  <TrackThumbnail
                    src={track.thumbnail}
                    alt={track.title}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="w-11 h-11 rounded-full bg-[#FF3B5C] text-white flex items-center justify-center shadow-lg">
                      <Play className="w-5 h-5 ml-0.5 fill-current" />
                    </span>
                  </div>
                  {track.duration && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-[11px] font-mono tabular-nums text-white">
                      {track.duration}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onPlayTrackInFeed(langTracks, idx, `${activeLanguageObj.displayLabel} Music`)}
                  className="mt-2.5 text-sm font-semibold text-[#111114] dark:text-white line-clamp-1 text-left group-hover:text-[#FF3B5C] transition-colors"
                >
                  {track.title}
                </button>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                  {track.artist}
                  {track.viewCount ? ` · ${track.viewCount}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 5: Endless Discovery Stream */}
      <section aria-labelledby="explore-endless-heading" className="pt-4 border-t border-black/[0.08] dark:border-white/[0.08]">
        <div className="flex items-baseline justify-between mb-5">
          <div>
            <h2 id="explore-endless-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
              Endless Discovery
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              Keep scrolling for fresh YouTube tracks across every scene and era.
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
            {discoveryTracks.length} loaded
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
          {discoveryTracks.map((track, idx) => (
            <div key={`disc-${track.videoId}-${idx}`} className="group flex flex-col">
              <button
                type="button"
                onClick={() => onPlayTrackInFeed(discoveryTracks, idx, 'Endless Discovery')}
                className="relative aspect-[16/10] rounded-xl overflow-hidden bg-zinc-900 border border-black/[0.08] dark:border-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
              >
                <TrackThumbnail
                  src={track.thumbnail}
                  alt={track.title}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <span className="w-11 h-11 rounded-full bg-[#FF3B5C] text-white flex items-center justify-center shadow-lg">
                    <Play className="w-5 h-5 ml-0.5 fill-current" />
                  </span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => onPlayTrackInFeed(discoveryTracks, idx, 'Endless Discovery')}
                className="mt-2.5 text-sm font-semibold text-[#111114] dark:text-white line-clamp-1 text-left group-hover:text-[#FF3B5C] transition-colors"
              >
                {track.title}
              </button>
              <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                <span className="truncate">{track.artist}</span>
                {track.genre && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{track.genre}</span>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>

        <div ref={sentinelRef} className="pt-8 flex justify-center">
          <button
            type="button"
            disabled={discoveryLoading}
            onClick={() => void loadMoreDiscovery(false)}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-sm font-medium text-[#111114] dark:text-white disabled:opacity-50 transition-colors"
          >
            {discoveryLoading ? 'Loading fresh tracks…' : 'Load More Tracks'}
          </button>
        </div>
      </section>
    </div>
  );
}
