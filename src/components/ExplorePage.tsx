import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, Heart, Play, Radio, TrendingUp } from 'lucide-react';
import { fetchFeed, fetchTrending } from '../lib/api';
import { GENRE_DIRECTORY, LANGUAGE_SECTIONS, MOOD_DEFINITIONS } from '../lib/assets';
import type { MoodId, Track } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

interface ExplorePageProps {
  likedIds: Set<string>;
  savedIds: Set<string>;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  onLaunchMoodFeed: (mood: MoodId, label: string) => void;
  onLaunchGenreFeed: (genre: string) => void;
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
  onToggleLike,
  onToggleSave,
  onArtistClick,
}: ExplorePageProps) {
  const [trending, setTrending] = useState<Track[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(true);

  const [selectedLang, setSelectedLang] = useState('English');
  const [langTracks, setLangTracks] = useState<Track[]>([]);
  const [langLoading, setLangLoading] = useState(true);

  const [discoveryTracks, setDiscoveryTracks] = useState<Track[]>([]);
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryPage, setDiscoveryPage] = useState(0);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const seenDiscoveryIds = useRef<Set<string>>(new Set());

  // Fetch Daily Trending Songs Charts
  useEffect(() => {
    let active = true;
    setTrendingLoading(true);
    fetchTrending(10)
      .then((res) => {
        if (active) setTrending(res.tracks);
      })
      .catch(() => {
        // handled cleanly with empty fallback state
      })
      .finally(() => {
        if (active) setTrendingLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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

  // Endless Discovery loader
  const loadMoreDiscovery = useCallback(async () => {
    if (discoveryLoading) return;
    setDiscoveryLoading(true);
    try {
      const nextSeed = `explore-endless-${discoveryPage}-${Date.now()}`;
      const res = await fetchFeed({
        seed: nextSeed,
        exclude: Array.from(seenDiscoveryIds.current),
        limit: 12,
      });
      const fresh = res.tracks.filter((t) => !seenDiscoveryIds.current.has(t.videoId));
      fresh.forEach((t) => seenDiscoveryIds.current.add(t.videoId));
      if (fresh.length > 0) {
        setDiscoveryTracks((prev) => [...prev, ...fresh]);
        setDiscoveryPage((p) => p + 1);
      }
    } finally {
      setDiscoveryLoading(false);
    }
  }, [discoveryLoading, discoveryPage]);

  // Initial Endless Discovery fetch
  useEffect(() => {
    if (discoveryTracks.length === 0) {
      loadMoreDiscovery();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // IntersectionObserver for automatic Endless Discovery scroll loading
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !discoveryLoading && discoveryTracks.length < 72) {
          loadMoreDiscovery();
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [discoveryLoading, discoveryTracks.length, loadMoreDiscovery]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 space-y-12">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#111114] dark:text-[#F5F5F7]">
            Explore Music
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Browse by mood, daily charts, genres, global languages, and endless YouTube discovery.
          </p>
        </div>
      </div>

      {/* Section 1: Moods (Chill, Workout, Lo-Fi, Party, Sad, Focus) */}
      <section aria-labelledby="explore-moods-heading">
        <div className="flex items-baseline justify-between mb-4">
          <h2 id="explore-moods-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
            Moods &amp; Energy
          </h2>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Tap to launch vertical mix</span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
          {MOOD_DEFINITIONS.map((mood) => (
            <button
              key={mood.id}
              type="button"
              onClick={() => onLaunchMoodFeed(mood.id, `${mood.label} Mix`)}
              className="group relative aspect-[16/10] sm:aspect-[16/9] rounded-2xl overflow-hidden text-left border border-black/[0.08] dark:border-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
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

              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/15" />

              <div className="relative h-full p-4 sm:p-5 flex flex-col justify-between">
                <div className="flex justify-end">
                  <span className="w-9 h-9 rounded-full bg-black/45 backdrop-blur-sm text-white flex items-center justify-center opacity-85 group-hover:bg-[#FF3B5C] transition-colors">
                    <Play className="w-4 h-4 ml-0.5 fill-current" />
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-lg sm:text-2xl font-bold text-white leading-tight">
                    {mood.label}
                  </h3>
                  <p className="text-xs sm:text-sm text-white/75 line-clamp-1 mt-0.5">{mood.subtitle}</p>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Section 2: Daily Trending Songs Charts */}
      <section aria-labelledby="explore-trending-heading">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-2.5">
            <TrendingUp className="w-5 h-5 text-[#FF3B5C]" aria-hidden="true" />
            <h2 id="explore-trending-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
              Daily Trending Songs Charts
            </h2>
          </div>
          {trending.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrackInFeed(trending, 0, 'Daily Trending Charts')}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-medium hover:bg-[#e82d4d] transition-colors whitespace-nowrap shrink-0"
            >
              Play Chart
            </button>
          )}
        </div>

        {trendingLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-20 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
            {trending.map((track, idx) => {
              const rank = String(idx + 1).padStart(2, '0');
              const isLiked = likedIds.has(track.videoId);
              const isSaved = savedIds.has(track.videoId);

              return (
                <div
                  key={track.videoId}
                  className="py-3 flex items-center gap-3.5 group"
                >
                  <span className="font-mono tabular-nums text-sm font-medium text-zinc-400 dark:text-zinc-500 w-7 shrink-0">
                    {rank}
                  </span>

                  <button
                    type="button"
                    onClick={() => onPlayTrackInFeed(trending, idx, 'Daily Trending Charts')}
                    className="relative w-14 h-14 rounded-xl overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                    aria-label={`Play ${track.title}`}
                  >
                    <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
                    <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <Play className="w-5 h-5 text-white fill-white" />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onPlayTrackInFeed(trending, idx, 'Daily Trending Charts')}
                      className="text-sm font-semibold text-[#111114] dark:text-white hover:text-[#FF3B5C] transition-colors truncate block text-left w-full"
                    >
                      {track.title}
                    </button>
                    <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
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
                      {track.duration && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums shrink-0">{track.duration}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleLike(track)}
                      aria-label={isLiked ? 'Unlike' : 'Like'}
                      className="w-10 h-10 flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                    >
                      <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#FF3B5C] text-[#FF3B5C]' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSave(track)}
                      aria-label={isSaved ? 'Remove save' : 'Save'}
                      className="w-10 h-10 flex items-center justify-center rounded-xl text-zinc-400 hover:text-amber-400 hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                    >
                      <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Genre & Vibe Directory */}
      <section aria-labelledby="explore-genres-heading">
        <div className="flex items-baseline justify-between mb-4">
          <h2 id="explore-genres-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
            Genre &amp; Vibe Directory
          </h2>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">8 curated channels</span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          {GENRE_DIRECTORY.map((genre, i) => (
            <button
              key={genre.id}
              type="button"
              onClick={() => onLaunchGenreFeed(genre.label)}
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

      {/* Section 4: Language-Based Music Sections */}
      <section aria-labelledby="explore-languages-heading">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 id="explore-languages-heading" className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
            Music by Language
          </h2>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
            {LANGUAGE_SECTIONS.map((lang) => {
              const active = lang.id === selectedLang;
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => setSelectedLang(lang.id)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[#FF3B5C] text-white'
                      : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
                  }`}
                >
                  {lang.id}
                </button>
              );
            })}
          </div>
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
                  onClick={() => onPlayTrackInFeed(langTracks, idx, `${selectedLang} Music`)}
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
                  onClick={() => onPlayTrackInFeed(langTracks, idx, `${selectedLang} Music`)}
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
            onClick={loadMoreDiscovery}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-sm font-medium text-[#111114] dark:text-white disabled:opacity-50 transition-colors"
          >
            {discoveryLoading ? 'Loading fresh tracks…' : 'Load More Tracks'}
          </button>
        </div>
      </section>
    </div>
  );
}
