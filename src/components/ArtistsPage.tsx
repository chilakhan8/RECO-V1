import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Play, Plus } from 'lucide-react';
import { fetchArtists, fetchArtistTracks } from '../lib/api';
import type { ArtistSummary, Track } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

interface ArtistsPageProps {
  followedArtists: ArtistSummary[];
  focusedArtistName: string | null;
  onClearFocusedArtist: () => void;
  onToggleFollow: (artist: ArtistSummary) => void;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
}

export function ArtistsPage({
  followedArtists,
  focusedArtistName,
  onClearFocusedArtist,
  onToggleFollow,
  onPlayTrackInFeed,
}: ArtistsPageProps) {
  const [artists, setArtists] = useState<ArtistSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [langFilter, setLangFilter] = useState<string>('All');
  const [selectedArtist, setSelectedArtist] = useState<ArtistSummary | null>(null);
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [tracksLoading, setTracksLoading] = useState(false);

  const followedIds = new Set(followedArtists.map((a) => a.id));

  useEffect(() => {
    fetchArtists()
      .then((res) => setArtists(res.artists))
      .finally(() => setLoading(false));
  }, []);

  // Respond if user clicked an artist name from Home / Explore
  useEffect(() => {
    if (!focusedArtistName) return;
    const match = artists.find(
      (a) => a.name.toLowerCase() === focusedArtistName.toLowerCase()
    );
    if (match) {
      setSelectedArtist(match);
    } else {
      setSelectedArtist({
        id: `custom-${focusedArtistName.toLowerCase().replace(/\s+/g, '-')}`,
        name: focusedArtistName,
        genre: 'YouTube Music Artist',
        country: 'Global',
        language: 'Multi',
        monthlyLabel: 'Live YouTube Catalog',
        query: `${focusedArtistName} official music video`,
        sampleVideoId: '4NRXx6U8ABQ',
        accentHex: '#FF3B5C',
      });
    }
  }, [focusedArtistName, artists]);

  useEffect(() => {
    if (!selectedArtist) return;
    let active = true;
    setTracksLoading(true);
    fetchArtistTracks(selectedArtist.name)
      .then((res) => {
        if (active) setArtistTracks(res.tracks);
      })
      .finally(() => {
        if (active) setTracksLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedArtist]);

  const languages = ['All', 'English', 'Hindi', 'Spanish', 'Korean', 'Japanese', 'Punjabi', 'French'];
  const filteredArtists =
    langFilter === 'All' ? artists : artists.filter((a) => a.language === langFilter);

  if (selectedArtist) {
    const isFollowing = followedIds.has(selectedArtist.id);
    const heroThumb =
      artistTracks[0]?.thumbnail ||
      `https://i.ytimg.com/vi/${selectedArtist.sampleVideoId}/hqdefault.jpg`;

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24">
        <button
          type="button"
          onClick={() => {
            setSelectedArtist(null);
            onClearFocusedArtist();
          }}
          className="min-h-[44px] inline-flex items-center gap-2 text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:text-[#FF3B5C] transition-colors mb-5"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Artists</span>
        </button>

        {/* Artist Spotlight Banner */}
        <div className="relative rounded-2xl overflow-hidden border border-black/[0.08] dark:border-white/[0.08] bg-[#141418] mb-8">
          <div className="absolute inset-0">
            <img
              src={heroThumb}
              alt=""
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-35 blur-xl scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/70 to-transparent" />
          </div>

          <div className="relative p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
            <div className="flex items-center gap-5">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-2 border-white/20 shrink-0">
                <TrackThumbnail src={heroThumb} alt={selectedArtist.name} className="w-full h-full object-cover" />
              </div>
              <div>
                <p className="text-xs text-zinc-300">
                  {selectedArtist.genre} · {selectedArtist.country}
                </p>
                <h1 className="font-display text-2xl sm:text-4xl font-bold text-white mt-1">
                  {selectedArtist.name}
                </h1>
                <p className="text-xs text-zinc-400 mt-1">{selectedArtist.monthlyLabel}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {artistTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onPlayTrackInFeed(artistTracks, 0, `${selectedArtist.name} Mix`)
                  }
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF3B5C] text-white text-sm font-medium flex items-center gap-2 hover:bg-[#e82d4d] transition-colors whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Play Artist Mix</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onToggleFollow(selectedArtist)}
                className={`min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                  isFollowing
                    ? 'bg-white text-[#111114] border-white'
                    : 'bg-white/10 text-white border-white/20 hover:bg-white/15'
                }`}
              >
                {isFollowing ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                <span>{isFollowing ? 'Following' : 'Follow'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Artist YouTube Tracks */}
        <h2 className="font-display text-lg font-bold text-[#111114] dark:text-white mb-4">
          Top Music Videos
        </h2>

        {tracksLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-18 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
            {artistTracks.map((track, idx) => (
              <button
                key={`${track.videoId}-${idx}`}
                type="button"
                onClick={() => onPlayTrackInFeed(artistTracks, idx, `${selectedArtist.name} Mix`)}
                className="w-full py-3.5 flex items-center gap-4 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] px-2 rounded-xl transition-colors group"
              >
                <span className="font-mono tabular-nums text-xs text-zinc-400 w-6">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="relative w-16 h-11 rounded-lg overflow-hidden shrink-0">
                  <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
                  <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Play className="w-4 h-4 text-white fill-white" />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#111114] dark:text-white truncate group-hover:text-[#FF3B5C] transition-colors">
                    {track.title}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {track.artist}
                    {track.viewCount ? ` · ${track.viewCount} views` : ''}
                  </p>
                </div>
                {track.duration && (
                  <span className="font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400 shrink-0">
                    {track.duration}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#111114] dark:text-white">
            Artists
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Follow global creators and stream their YouTube music videos in the vertical feed.
          </p>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
          {languages.map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => setLangFilter(lang)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                langFilter === lang
                  ? 'bg-[#FF3B5C] text-white'
                  : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
              }`}
            >
              {lang}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-60 rounded-2xl bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
          {filteredArtists.map((artist) => {
            const isFollowing = followedIds.has(artist.id);
            const thumb = `https://i.ytimg.com/vi/${artist.sampleVideoId}/hqdefault.jpg`;

            return (
              <div
                key={artist.id}
                className="group rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] p-4 flex flex-col items-center text-center hover:border-[#FF3B5C]/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setSelectedArtist(artist)}
                  className="w-full flex flex-col items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] rounded-xl"
                >
                  <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden border border-black/10 dark:border-white/10 mb-3.5">
                    <TrackThumbnail
                      src={thumb}
                      alt={artist.name}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#111114] dark:text-white group-hover:text-[#FF3B5C] transition-colors truncate max-w-full">
                    {artist.name}
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate max-w-full">
                    {artist.genre} · {artist.country}
                  </p>
                </button>

                <div className="mt-4 flex items-center gap-2 w-full">
                  <button
                    type="button"
                    onClick={() => setSelectedArtist(artist)}
                    className="flex-1 min-h-[40px] rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-xs font-medium text-[#111114] dark:text-white transition-colors"
                  >
                    Tracks
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFollow(artist)}
                    className={`flex-1 min-h-[40px] rounded-xl text-xs font-medium transition-colors ${
                      isFollowing
                        ? 'bg-[#FF3B5C] text-white'
                        : 'bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-white hover:bg-[#FF3B5C] hover:text-white'
                    }`}
                  >
                    {isFollowing ? 'Following' : 'Follow'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
