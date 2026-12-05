import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArtistsPage } from './components/ArtistsPage';
import { BottomNav } from './components/BottomNav';
import { ExplorePage } from './components/ExplorePage';
import {
  CommentsDrawer,
  PlaylistPickerModal,
  SettingsDrawer,
  ShareSheet,
} from './components/FeedOverlays';
import { GlobalHeader } from './components/GlobalHeader';
import { LibraryPage } from './components/LibraryPage';
import { ProfilePage } from './components/ProfilePage';
import { SearchResultsView } from './components/SearchResultsView';
import { VerticalFeed } from './components/VerticalFeed';
import {
  clearHistoryApi,
  createPlaylistApi,
  deletePlaylistApi,
  deleteUploadedTrackApi,
  fetchAppState,
  fetchFeed,
  postCommentApi,
  recordHistory,
  searchYouTube,
  toggleFollowArtistApi,
  toggleLikeTrack,
  toggleSaveTrack,
  updatePlaylistTrackApi,
  updateProfileSettingsApi,
  uploadAudioTrackApi,
} from './lib/api';
import type {
  AppStateData,
  ArtistSummary,
  MoodId,
  NavTab,
  Track,
  UserProfile,
  UserSettings,
} from './types';

function createSessionSeed(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${crypto.randomUUID()}-${Date.now()}`;
  }
  return `reco-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const DEFAULT_STATE: AppStateData = {
  likedTracks: [],
  savedTracks: [],
  uploadedTracks: [],
  history: [],
  playlists: [],
  followedArtists: [],
  comments: {},
  profile: {
    name: 'Alex Rivera',
    handle: '@alexrivera',
    bio: 'Digging through trending Hindi, Indian indie, and global English cuts.',
    preferredMoods: ['chill', 'lofi', 'party'],
    preferredLanguages: ['Hindi', 'English', 'Punjabi'],
  },
  settings: {
    autoPlay: false,
    autoAdvance: true,
    defaultVolume: 80,
    startMuted: false,
    theme: 'dark',
    studioPro: false,
    dataSaver: false,
    audioPreset: 'studio',
  },
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [appState, setAppState] = useState<AppStateData>(DEFAULT_STATE);

  // Fresh unique seed generated on every app launch so feed regenerates cleanly
  const [sessionSeed, setSessionSeed] = useState<string>(() => createSessionSeed());
  const [feedTracks, setFeedTracks] = useState<Track[]>([]);
  const [feedTitle, setFeedTitle] = useState<string>('Trending Hindi, Indian & English');
  const [feedFilter, setFeedFilter] = useState<{ mood?: string; genre?: string; language?: string }>({});
  const [feedLoading, setFeedLoading] = useState<boolean>(true);
  const [feedLoadingMore, setFeedLoadingMore] = useState<boolean>(false);
  const [activeIndex, setActiveIndex] = useState<number>(0);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchTerm, setActiveSearchTerm] = useState<string | null>(null);
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  // Drill-down & Overlays
  const [focusedArtistName, setFocusedArtistName] = useState<string | null>(null);
  const [commentsTrack, setCommentsTrack] = useState<Track | null>(null);
  const [shareTrack, setShareTrack] = useState<Track | null>(null);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  }, []);

  // Hydrate persistent state from Express backend on mount
  useEffect(() => {
    fetchAppState()
      .then((data) => setAppState(data))
      .catch(() => {
        // fallback cleanly to defaults
      });
  }, []);

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (appState.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [appState.settings.theme]);

  // Load initial vertical feed whenever sessionSeed or feedFilter changes
  useEffect(() => {
    let active = true;
    setFeedLoading(true);
    setActiveIndex(0);

    // Check if URL has a shared ?v=videoId deep link on first launch
    const urlVideoId = new URLSearchParams(window.location.search).get('v');

    fetchFeed({
      seed: sessionSeed,
      mood: feedFilter.mood,
      genre: feedFilter.genre,
      language: feedFilter.language,
      limit: 12,
    })
      .then((res) => {
        if (!active) return;
        let tracks = res.tracks;
        if (urlVideoId && /^[A-Za-z0-9_-]{11}$/.test(urlVideoId)) {
          const existingIdx = tracks.findIndex((t) => t.videoId === urlVideoId);
          if (existingIdx > 0) {
            const [picked] = tracks.splice(existingIdx, 1);
            tracks = [picked, ...tracks];
          } else if (existingIdx === -1) {
            tracks = [
              {
                videoId: urlVideoId,
                title: 'Shared Track',
                artist: 'YouTube Music',
                thumbnail: `https://i.ytimg.com/vi/${urlVideoId}/hqdefault.jpg`,
              },
              ...tracks,
            ];
          }
        }
        setFeedTracks(tracks);
        if (!feedFilter.mood && !feedFilter.genre && !feedFilter.language) {
          setFeedTitle(res.queryLabel || 'Trending Hindi, Indian & English');
        }
      })
      .catch(() => {
        if (active) notify('Could not reach music feed. Try regenerating.');
      })
      .finally(() => {
        if (active) setFeedLoading(false);
      });

    return () => {
      active = false;
    };
  }, [sessionSeed, feedFilter, notify]);

  // Infinite load more for vertical feed
  const handleLoadMoreFeed = useCallback(async () => {
    if (feedLoadingMore || feedLoading) return;
    setFeedLoadingMore(true);
    try {
      const exclude = feedTracks.map((t) => t.videoId);
      const res = await fetchFeed({
        seed: `${sessionSeed}-more-${feedTracks.length}`,
        mood: feedFilter.mood,
        genre: feedFilter.genre,
        language: feedFilter.language,
        exclude,
        limit: 10,
      });
      const existing = new Set(exclude);
      const uniqueNew = res.tracks.filter((t) => !existing.has(t.videoId));
      if (uniqueNew.length > 0) {
        setFeedTracks((prev) => [...prev, ...uniqueNew]);
      }
    } finally {
      setFeedLoadingMore(false);
    }
  }, [feedLoadingMore, feedLoading, feedTracks, sessionSeed, feedFilter]);

  const handleRegenerateSession = useCallback(() => {
    setFeedFilter({});
    setFeedTitle('Trending Hindi, Indian & English');
    setSessionSeed(createSessionSeed());
    setActiveSearchTerm(null);
    setActiveTab('home');
    notify('Generated a fresh music mix');
  }, [notify]);

  // Play any selected track or collection directly inside the Home Vertical Feed
  const handlePlayTrackInFeed = useCallback(
    (tracks: Track[], startIndex: number, title: string) => {
      if (tracks.length === 0) return;
      const reordered = [...tracks.slice(startIndex), ...tracks.slice(0, startIndex)];
      setFeedTracks(reordered);
      setFeedTitle(title);
      setActiveIndex(0);
      setActiveSearchTerm(null);
      setActiveTab('home');
    },
    []
  );

  const handleLaunchMoodFeed = useCallback((mood: MoodId, label: string) => {
    setFeedTitle(label);
    setFeedFilter({ mood });
    setSessionSeed(createSessionSeed());
    setActiveSearchTerm(null);
    setActiveTab('home');
  }, []);

  const handleLaunchGenreFeed = useCallback((genre: string) => {
    setFeedTitle(`${genre} Radio`);
    setFeedFilter({ genre });
    setSessionSeed(createSessionSeed());
    setActiveSearchTerm(null);
    setActiveTab('home');
  }, []);

  // Global Header Search handler
  const handleSearchSubmit = useCallback(
    async (query: string) => {
      setActiveSearchTerm(query);
      setSearchLoading(true);
      try {
        const res = await searchYouTube(query, 18);
        setSearchTracks(res.tracks);
      } catch {
        setSearchTracks([]);
        notify('Search request failed. Please try again.');
      } finally {
        setSearchLoading(false);
      }
    },
    [notify]
  );

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
    setActiveSearchTerm(null);
    setSearchTracks([]);
  }, []);

  // Persisted Actions
  const likedIds = useMemo(
    () => new Set(appState.likedTracks.map((t) => t.videoId)),
    [appState.likedTracks]
  );
  const savedIds = useMemo(
    () => new Set(appState.savedTracks.map((t) => t.videoId)),
    [appState.savedTracks]
  );

  const handleToggleLike = useCallback(
    async (track: Track) => {
      const wasLiked = likedIds.has(track.videoId);
      setAppState((prev) => ({
        ...prev,
        likedTracks: wasLiked
          ? prev.likedTracks.filter((t) => t.videoId !== track.videoId)
          : [track, ...prev.likedTracks],
      }));
      try {
        const res = await toggleLikeTrack(track);
        setAppState((prev) => ({ ...prev, likedTracks: res.likedTracks }));
      } catch {
        notify('Could not update like');
      }
    },
    [likedIds, notify]
  );

  const handleToggleSave = useCallback(
    async (track: Track) => {
      const wasSaved = savedIds.has(track.videoId);
      setAppState((prev) => ({
        ...prev,
        savedTracks: wasSaved
          ? prev.savedTracks.filter((t) => t.videoId !== track.videoId)
          : [track, ...prev.savedTracks],
      }));
      try {
        const res = await toggleSaveTrack(track);
        setAppState((prev) => ({ ...prev, savedTracks: res.savedTracks }));
        notify(res.saved ? 'Saved to Library' : 'Removed from Saved');
      } catch {
        notify('Could not update saved library');
      }
    },
    [savedIds, notify]
  );

  const handleTrackPlayed = useCallback(async (track: Track) => {
    try {
      const res = await recordHistory(track);
      setAppState((prev) => ({ ...prev, history: res.history }));
    } catch {
      // non-fatal
    }
  }, []);

  const handlePostComment = useCallback(
    async (videoId: string, text: string) => {
      const res = await postCommentApi(videoId, text);
      setAppState((prev) => ({
        ...prev,
        comments: { ...prev.comments, [videoId]: res.comments },
      }));
      notify('Comment posted');
    },
    [notify]
  );

  const handleCreatePlaylist = useCallback(
    async (name: string, description: string, initialTrack?: Track) => {
      const res = await createPlaylistApi(name, description);
      let updatedPlaylists = res.playlists;
      if (initialTrack) {
        const added = await updatePlaylistTrackApi(res.playlist.id, initialTrack, 'add');
        updatedPlaylists = added.playlists;
      }
      setAppState((prev) => ({ ...prev, playlists: updatedPlaylists }));
      notify(`Created playlist "${name}"`);
    },
    [notify]
  );

  const handleAddToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      const res = await updatePlaylistTrackApi(playlistId, track, 'add');
      setAppState((prev) => ({ ...prev, playlists: res.playlists }));
      notify(`Added to "${res.playlist.name}"`);
    },
    [notify]
  );

  const handleRemoveFromPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      const res = await updatePlaylistTrackApi(playlistId, track, 'remove');
      setAppState((prev) => ({ ...prev, playlists: res.playlists }));
      notify('Removed from playlist');
    },
    [notify]
  );

  const handleDeletePlaylist = useCallback(
    async (playlistId: string) => {
      const res = await deletePlaylistApi(playlistId);
      setAppState((prev) => ({ ...prev, playlists: res.playlists }));
      notify('Playlist deleted');
    },
    [notify]
  );

  const handleClearHistory = useCallback(async () => {
    const res = await clearHistoryApi();
    setAppState((prev) => ({ ...prev, history: res.history }));
    notify('Listening history cleared');
  }, [notify]);

  const handleToggleFollowArtist = useCallback(
    async (artist: ArtistSummary) => {
      const res = await toggleFollowArtistApi(artist);
      setAppState((prev) => ({ ...prev, followedArtists: res.followedArtists }));
      notify(res.following ? `Following ${artist.name}` : `Unfollowed ${artist.name}`);
    },
    [notify]
  );

  const handleUploadAudio = useCallback(
    async (file: File, metadata: { title: string; artist: string; duration?: string }) => {
      const res = await uploadAudioTrackApi(file, metadata);
      setAppState((prev) => ({ ...prev, uploadedTracks: res.uploadedTracks }));
      notify(`Uploaded "${res.track.title}" to Library`);
    },
    [notify]
  );

  const handleDeleteUpload = useCallback(
    async (trackId: string) => {
      const res = await deleteUploadedTrackApi(trackId);
      setAppState((prev) => ({ ...prev, uploadedTracks: res.uploadedTracks }));
      notify('Removed uploaded file');
    },
    [notify]
  );

  const handleUpdateSettings = useCallback(async (partial: Partial<UserSettings>) => {
    setAppState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...partial },
    }));
    try {
      const res = await updateProfileSettingsApi({ settings: partial });
      setAppState((prev) => ({ ...prev, settings: res.settings }));
    } catch {
      // keep optimistic update
    }
  }, []);

  const handleSaveProfile = useCallback(
    async (profile: Partial<UserProfile>, settings?: Partial<UserSettings>) => {
      if (settings) {
        setAppState((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...settings },
        }));
      }
      const res = await updateProfileSettingsApi({ profile, settings });
      setAppState((prev) => ({
        ...prev,
        profile: res.profile,
        settings: res.settings,
      }));
      if (Object.keys(profile).length > 0) {
        notify('Profile preferences updated');
      }
    },
    [notify]
  );

  const handleArtistClick = useCallback((artistName: string) => {
    setFocusedArtistName(artistName);
    setActiveSearchTerm(null);
    setActiveTab('artists');
  }, []);

  const handleTabSelect = useCallback((tab: NavTab) => {
    setActiveSearchTerm(null);
    if (tab !== 'artists') {
      setFocusedArtistName(null);
    }
    setActiveTab(tab);
  }, []);

  return (
    <div className="min-h-dvh bg-[#F6F6F8] dark:bg-[#0A0A0C] text-[#111114] dark:text-[#F4F4F6]">
      {/* Fixed Global Header */}
      <GlobalHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={handleSearchSubmit}
        onClearSearch={handleClearSearch}
        onLogoClick={() => handleTabSelect('home')}
        onOpenSettings={() => setSettingsOpen(true)}
        profile={appState.profile}
      />

      {/* Main Content Area between 56px Header and 56px Bottom Nav */}
      <main className="pt-14 pb-14 min-h-dvh">
        {activeSearchTerm ? (
          <SearchResultsView
            query={activeSearchTerm}
            tracks={searchTracks}
            loading={searchLoading}
            likedIds={likedIds}
            savedIds={savedIds}
            onClose={handleClearSearch}
            onPlayTrackInFeed={handlePlayTrackInFeed}
            onToggleLike={handleToggleLike}
            onToggleSave={handleToggleSave}
            onArtistClick={handleArtistClick}
          />
        ) : activeTab === 'home' ? (
          <VerticalFeed
            tracks={feedTracks}
            feedTitle={feedTitle}
            loading={feedLoading}
            loadingMore={feedLoadingMore}
            activeIndex={activeIndex}
            onActiveIndexChange={setActiveIndex}
            onLoadMore={handleLoadMoreFeed}
            onRegenerate={handleRegenerateSession}
            likedIds={likedIds}
            savedIds={savedIds}
            commentsByVideo={appState.comments}
            settings={appState.settings}
            onToggleLike={handleToggleLike}
            onToggleSave={handleToggleSave}
            onOpenComments={setCommentsTrack}
            onOpenShare={setShareTrack}
            onOpenPlaylistPicker={setPlaylistTrack}
            onArtistClick={handleArtistClick}
            onTrackPlayed={handleTrackPlayed}
            onNotify={notify}
          />
        ) : activeTab === 'explore' ? (
          <ExplorePage
            likedIds={likedIds}
            savedIds={savedIds}
            onPlayTrackInFeed={handlePlayTrackInFeed}
            onLaunchMoodFeed={handleLaunchMoodFeed}
            onLaunchGenreFeed={handleLaunchGenreFeed}
            onToggleLike={handleToggleLike}
            onToggleSave={handleToggleSave}
            onArtistClick={handleArtistClick}
          />
        ) : activeTab === 'artists' ? (
          <ArtistsPage
            followedArtists={appState.followedArtists}
            focusedArtistName={focusedArtistName}
            onClearFocusedArtist={() => setFocusedArtistName(null)}
            onToggleFollow={handleToggleFollowArtist}
            onPlayTrackInFeed={handlePlayTrackInFeed}
          />
        ) : activeTab === 'library' ? (
          <LibraryPage
            likedTracks={appState.likedTracks}
            savedTracks={appState.savedTracks}
            uploadedTracks={appState.uploadedTracks}
            history={appState.history}
            playlists={appState.playlists}
            followedArtists={appState.followedArtists}
            onPlayTrackInFeed={handlePlayTrackInFeed}
            onToggleLike={handleToggleLike}
            onToggleSave={handleToggleSave}
            onUploadAudio={handleUploadAudio}
            onDeleteUpload={handleDeleteUpload}
            onCreatePlaylist={(name, desc) => handleCreatePlaylist(name, desc)}
            onDeletePlaylist={handleDeletePlaylist}
            onRemoveFromPlaylist={handleRemoveFromPlaylist}
            onClearHistory={handleClearHistory}
            onSelectArtist={handleArtistClick}
          />
        ) : (
          <ProfilePage
            profile={appState.profile}
            settings={appState.settings}
            stats={{
              liked: appState.likedTracks.length,
              saved: appState.savedTracks.length,
              uploads: appState.uploadedTracks.length,
              playlists: appState.playlists.length,
              history: appState.history.length,
              following: appState.followedArtists.length,
            }}
            onSaveProfile={handleSaveProfile}
            onRegenerateFeed={handleRegenerateSession}
          />
        )}
      </main>

      {/* Persistent 5-Tab Bottom Navigation Bar */}
      <BottomNav activeTab={activeTab} onSelectTab={handleTabSelect} />

      {/* Overlays & Drawers */}
      <CommentsDrawer
        track={commentsTrack}
        comments={commentsTrack ? appState.comments[commentsTrack.videoId] || [] : []}
        onClose={() => setCommentsTrack(null)}
        onPostComment={handlePostComment}
      />

      <ShareSheet
        track={shareTrack}
        onClose={() => setShareTrack(null)}
        onNotify={notify}
      />

      <PlaylistPickerModal
        track={playlistTrack}
        playlists={appState.playlists}
        onClose={() => setPlaylistTrack(null)}
        onAddTrack={handleAddToPlaylist}
        onCreatePlaylist={handleCreatePlaylist}
      />

      <SettingsDrawer
        open={settingsOpen}
        profile={appState.profile}
        settings={appState.settings}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onRegenerateSession={handleRegenerateSession}
        onGoToProfile={() => handleTabSelect('profile')}
      />

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-18 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#141418] text-white text-xs font-medium shadow-xl border border-white/15 whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
