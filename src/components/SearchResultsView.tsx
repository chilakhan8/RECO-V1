import { Bookmark, Heart, Play, X } from 'lucide-react';
import type { Track } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

interface SearchResultsViewProps {
  query: string;
  tracks: Track[];
  loading: boolean;
  likedIds: Set<string>;
  savedIds: Set<string>;
  onClose: () => void;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  onToggleLike: (track: Track) => void;
  onToggleSave: (track: Track) => void;
  onArtistClick: (artistName: string) => void;
}

export function SearchResultsView({
  query,
  tracks,
  loading,
  likedIds,
  savedIds,
  onClose,
  onPlayTrackInFeed,
  onToggleLike,
  onToggleSave,
  onArtistClick,
}: SearchResultsViewProps) {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 mb-6 border-b border-black/[0.08] dark:border-white/[0.08]">
        <div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">YouTube Music Search</p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111114] dark:text-white mt-0.5">
            Results for &ldquo;{query}&rdquo;
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {tracks.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayTrackInFeed(tracks, 0, `Search: ${query}`)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-medium flex items-center gap-1.5 hover:bg-[#e82d4d] transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Play All in Feed</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search results"
            className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl bg-black/[0.05] dark:bg-white/[0.07] text-zinc-600 dark:text-zinc-300 hover:bg-black/[0.1] dark:hover:bg-white/[0.12]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-20 rounded-xl bg-black/[0.04] dark:bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : tracks.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-dashed border-black/15 dark:border-white/15">
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            No matching YouTube tracks found.
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Try searching another artist, track title, or genre.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
          {tracks.map((track, idx) => {
            const isLiked = likedIds.has(track.videoId);
            const isSaved = savedIds.has(track.videoId);
            return (
              <div key={`${track.videoId}-${idx}`} className="py-3.5 flex items-center gap-4 group">
                <button
                  type="button"
                  onClick={() => onPlayTrackInFeed(tracks, idx, `Search: ${query}`)}
                  className="relative w-20 sm:w-24 aspect-video rounded-xl overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                >
                  <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
                  <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Play className="w-5 h-5 text-white fill-white" />
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayTrackInFeed(tracks, idx, `Search: ${query}`)}
                    className="text-sm sm:text-base font-semibold text-[#111114] dark:text-white hover:text-[#FF3B5C] transition-colors line-clamp-1 text-left"
                  >
                    {track.title}
                  </button>
                  <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                    <button
                      type="button"
                      onClick={() => onArtistClick(track.artist)}
                      className="hover:text-[#111114] dark:hover:text-white truncate"
                    >
                      {track.artist}
                    </button>
                    {track.viewCount && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums shrink-0">{track.viewCount} views</span>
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

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleLike(track)}
                    aria-label={isLiked ? 'Unlike track' : 'Like track'}
                    className="w-10 h-10 flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#FF3B5C] text-[#FF3B5C]' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleSave(track)}
                    aria-label={isSaved ? 'Unsave track' : 'Save track'}
                    className="w-10 h-10 flex items-center justify-center rounded-xl text-zinc-400 hover:text-amber-400 hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-amber-400 text-amber-400' : ''}`} />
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
