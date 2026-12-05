import type {
  AppStateData,
  ArtistSummary,
  CommentItem,
  FeedResponse,
  Playlist,
  Track,
  UserProfile,
  UserSettings,
} from '../types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error((errBody as { error?: string }).error || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export function fetchFeed(params: {
  seed: string;
  mood?: string;
  genre?: string;
  language?: string;
  exclude?: string[];
  limit?: number;
}): Promise<FeedResponse> {
  const sp = new URLSearchParams();
  sp.set('seed', params.seed);
  if (params.mood) sp.set('mood', params.mood);
  if (params.genre) sp.set('genre', params.genre);
  if (params.language) sp.set('language', params.language);
  if (params.exclude && params.exclude.length > 0) {
    sp.set('exclude', params.exclude.slice(-80).join(','));
  }
  if (params.limit) sp.set('limit', String(params.limit));
  return requestJson<FeedResponse>(`/api/youtube/feed?${sp.toString()}`);
}

export function searchYouTube(q: string, limit = 16, pageToken?: string): Promise<FeedResponse> {
  const sp = new URLSearchParams({ q, limit: String(limit) });
  if (pageToken) sp.set('pageToken', pageToken);
  return requestJson<FeedResponse>(`/api/youtube/search?${sp.toString()}`);
}

export function fetchTrending(limit = 12): Promise<FeedResponse> {
  return requestJson<FeedResponse>(`/api/youtube/trending?limit=${limit}`);
}

export function fetchArtists(): Promise<{ artists: ArtistSummary[] }> {
  return requestJson<{ artists: ArtistSummary[] }>('/api/artists');
}

export function fetchArtistTracks(name: string): Promise<FeedResponse> {
  return requestJson<FeedResponse>(`/api/youtube/artist?name=${encodeURIComponent(name)}`);
}

export function fetchAppState(): Promise<AppStateData> {
  return requestJson<AppStateData>('/api/state');
}

export function toggleLikeTrack(track: Track): Promise<{ liked: boolean; likedTracks: Track[] }> {
  return requestJson('/api/state/like', {
    method: 'POST',
    body: JSON.stringify({ track }),
  });
}

export function toggleSaveTrack(track: Track): Promise<{ saved: boolean; savedTracks: Track[] }> {
  return requestJson('/api/state/save', {
    method: 'POST',
    body: JSON.stringify({ track }),
  });
}

export function recordHistory(track: Track): Promise<{ history: Track[] }> {
  return requestJson('/api/state/history', {
    method: 'POST',
    body: JSON.stringify({ track }),
  });
}

export function clearHistoryApi(): Promise<{ history: Track[] }> {
  return requestJson('/api/state/history', { method: 'DELETE' });
}

export function postCommentApi(
  videoId: string,
  text: string
): Promise<{ comment: CommentItem; comments: CommentItem[] }> {
  return requestJson('/api/state/comments', {
    method: 'POST',
    body: JSON.stringify({ videoId, text }),
  });
}

export function createPlaylistApi(
  name: string,
  description: string
): Promise<{ playlist: Playlist; playlists: Playlist[] }> {
  return requestJson('/api/state/playlists', {
    method: 'POST',
    body: JSON.stringify({ name, description }),
  });
}

export function updatePlaylistTrackApi(
  playlistId: string,
  track: Track,
  action: 'add' | 'remove'
): Promise<{ playlist: Playlist; playlists: Playlist[] }> {
  return requestJson(`/api/state/playlists/${encodeURIComponent(playlistId)}/tracks`, {
    method: 'POST',
    body: JSON.stringify({ track, action }),
  });
}

export function deletePlaylistApi(playlistId: string): Promise<{ playlists: Playlist[] }> {
  return requestJson(`/api/state/playlists/${encodeURIComponent(playlistId)}`, {
    method: 'DELETE',
  });
}

export function toggleFollowArtistApi(
  artist: ArtistSummary
): Promise<{ following: boolean; followedArtists: ArtistSummary[] }> {
  return requestJson('/api/state/follow', {
    method: 'POST',
    body: JSON.stringify({ artist }),
  });
}

export function updateProfileSettingsApi(payload: {
  profile?: Partial<UserProfile>;
  settings?: Partial<UserSettings>;
}): Promise<{ profile: UserProfile; settings: UserSettings }> {
  return requestJson('/api/state/profile', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function uploadAudioTrackApi(
  file: File,
  metadata: { title: string; artist: string; duration?: string }
): Promise<{ track: Track; uploadedTracks: Track[] }> {
  const res = await fetch('/api/library/upload', {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'audio/mpeg',
      'X-File-Name': encodeURIComponent(file.name),
      'X-Track-Title': encodeURIComponent(metadata.title),
      'X-Track-Artist': encodeURIComponent(metadata.artist),
      ...(metadata.duration ? { 'X-Track-Duration': encodeURIComponent(metadata.duration) } : {}),
    },
    body: file,
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error((errBody as { error?: string }).error || `Upload failed (${res.status})`);
  }
  return res.json() as Promise<{ track: Track; uploadedTracks: Track[] }>;
}

export function deleteUploadedTrackApi(
  trackId: string
): Promise<{ uploadedTracks: Track[] }> {
  return requestJson(`/api/library/uploads/${encodeURIComponent(trackId)}`, {
    method: 'DELETE',
  });
}

// Singleton loader for the YouTube IFrame Player API
declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (e: { target: YTPlayerInstance }) => void;
            onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
            onError?: (e: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setVolume: (vol: number) => void;
  getVolume: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getPlayerState: () => number;
  destroy: () => void;
}

let ytApiPromise: Promise<void> | null = null;

export function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve();
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
    // Safety poll in case the script loaded before callback attached
    const interval = window.setInterval(() => {
      if (window.YT && typeof window.YT.Player === 'function') {
        window.clearInterval(interval);
        resolve();
      }
    }, 150);
  });

  return ytApiPromise;
}
