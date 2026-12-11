import type {
  AdminAiCommandResult,
  AdminManagedSong,
  AdminMemberChatLog,
  AdminMemberEntry,
  AdminRoomMonitorEntry,
  AdminWarningMessage,
  AppStateData,
  ArtistSummary,
  ArtistsResponse,
  AudioRecognitionResponse,
  AuthAccount,
  CommentItem,
  CreateRoomPayload,
  CustomUiChatMessage,
  CustomUiConfig,
  DirectMessage,
  FeedPersonalizationConfig,
  FeedResponse,
  GroupChat,
  GroupMessage,
  HelpSmsMessage,
  HelpSmsThread,
  ImageSongMatchResponse,
  ListenerSignals,
  LiveRoomState,
  MaintenanceState,
  NoticeBoardState,
  Playlist,
  RoomCheckResponse,
  RoomInviteNotification,
  SocialUserProfile,
  SongStatus,
  SystemStatusResponse,
  TimeOfDaySlot,
  Track,
  UserProfile,
  UserSettings,
  UserSuspensionRecord,
} from '../types';
import {
  cacheTrackList,
  getCachedArtistTracks,
  getCachedFeed,
  getCachedFriendsList,
  getCachedRoomRecs,
  getCachedRoomState,
  getCachedSearch,
  getCachedUserProfile,
  setCachedArtistTracks,
  setCachedFeed,
  setCachedFriendsList,
  setCachedRoomRecs,
  setCachedRoomState,
  setCachedSearch,
  setCachedUserProfile,
} from './clientCache';

// In-memory auth / guest session routing (tokens are never persisted to localStorage/sessionStorage)
let memoryAuthToken: string | null = null;
let activeGuestId: string | null = null;
let firebaseTokenProvider: (() => Promise<string | null>) | null = null;

export function setPasswordAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function setApiGuestId(guestId: string | null) {
  activeGuestId = guestId;
}

export function setFirebaseTokenProvider(provider: (() => Promise<string | null>) | null) {
  firebaseTokenProvider = provider;
}

async function buildSessionHeaders(): Promise<Record<string, string>> {
  if (firebaseTokenProvider) {
    try {
      const idToken = await firebaseTokenProvider();
      if (idToken) {
        return { Authorization: `Bearer ${idToken}` };
      }
    } catch {
      // Ignore transient token lookup failure if signed out
    }
  }
  if (memoryAuthToken) {
    return { Authorization: `Bearer ${memoryAuthToken}` };
  }
  if (activeGuestId) {
    return { 'X-Reco-Guest-Id': activeGuestId };
  }
  return {};
}

export async function getWsAuthCredentials(): Promise<{ token?: string; guestId?: string }> {
  if (firebaseTokenProvider) {
    try {
      const idToken = await firebaseTokenProvider();
      if (idToken) return { token: idToken };
    } catch {
      // fall through
    }
  }
  if (memoryAuthToken) {
    return { token: memoryAuthToken };
  }
  if (activeGuestId) {
    return { guestId: activeGuestId };
  }
  return {};
}

export class ApiError extends Error {
  status: number;
  code?: string;
  isNetworkError: boolean;

  constructor(message: string, opts: { status?: number; code?: string; isNetworkError?: boolean } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status ?? 0;
    this.code = opts.code;
    this.isNetworkError = Boolean(opts.isNetworkError);
  }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const sessionHeaders = await buildSessionHeaders();
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...sessionHeaders,
        ...(options?.headers || {}),
      },
    });
  } catch {
    throw new ApiError('Network connection issue. Please check your internet and try again.', {
      status: 0,
      code: 'NETWORK_ERROR',
      isNetworkError: true,
    });
  }
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    const isTransient = res.status >= 502 && res.status <= 504;
    throw new ApiError(errBody.error || `Request failed (${res.status})`, {
      status: res.status,
      code: errBody.code || (isTransient ? 'TRANSIENT_SERVER_ERROR' : undefined),
      isNetworkError: isTransient,
    });
  }
  return res.json() as Promise<T>;
}

async function requestJsonWithRetry<T>(
  url: string,
  options?: RequestInit,
  maxAttempts = 3
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await requestJson<T>(url, options);
    } catch (err) {
      lastError = err;
      const shouldRetry =
        err instanceof ApiError && (err.isNetworkError || err.status === 0 || err.status >= 500);
      if (!shouldRetry || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => window.setTimeout(r, attempt * 420));
    }
  }
  throw lastError;
}

export async function fetchFeed(params: {
  seed: string;
  mood?: string;
  genre?: string;
  language?: string;
  languages?: string[];
  timeOfDay?: TimeOfDaySlot;
  exclude?: string[];
  limit?: number;
}): Promise<FeedResponse> {
  const sp = new URLSearchParams();
  sp.set('seed', params.seed);
  if (params.mood) sp.set('mood', params.mood);
  if (params.genre) sp.set('genre', params.genre);
  if (params.language) sp.set('language', params.language);
  if (params.languages && params.languages.length > 0) {
    sp.set('languages', params.languages.join(','));
  }
  if (params.timeOfDay) sp.set('timeOfDay', params.timeOfDay);
  if (params.exclude && params.exclude.length > 0) {
    sp.set('exclude', params.exclude.slice(-80).join(','));
  }
  if (params.limit) sp.set('limit', String(params.limit));
  const queryKey = sp.toString();
  const canUseCache = !params.exclude || params.exclude.length === 0;
  if (canUseCache) {
    const cached = getCachedFeed(queryKey);
    if (cached) return cached;
  }
  const res = await requestJson<FeedResponse>(`/api/youtube/feed?${queryKey}`);
  if (canUseCache) {
    setCachedFeed(queryKey, res);
  } else {
    cacheTrackList(res.tracks);
  }
  return res;
}

export async function fetchTrendingReelsApi(
  query?: string,
  seed?: string,
  limit = 24
): Promise<FeedResponse> {
  const sp = new URLSearchParams({ limit: String(limit) });
  if (query && query.trim()) sp.set('q', query.trim());
  if (seed) sp.set('seed', seed);
  return requestJson<FeedResponse>(`/api/youtube/trending-reels?${sp.toString()}`);
}

export async function searchYouTube(
  q: string,
  limit = 16,
  pageToken?: string
): Promise<FeedResponse> {
  const cached = getCachedSearch(q, limit, pageToken);
  if (cached) return cached;
  const sp = new URLSearchParams({ q, limit: String(limit) });
  if (pageToken) sp.set('pageToken', pageToken);
  const res = await requestJson<FeedResponse>(`/api/youtube/search?${sp.toString()}`);
  setCachedSearch(q, limit, res, pageToken);
  return res;
}

export async function fetchTrending(
  limit = 12,
  page = 1,
  exclude?: string[],
  languages?: string[]
): Promise<FeedResponse> {
  const sp = new URLSearchParams({ limit: String(limit), page: String(page) });
  if (exclude && exclude.length > 0) {
    sp.set('exclude', exclude.slice(-100).join(','));
  }
  if (languages && languages.length > 0) {
    sp.set('languages', languages.join(','));
  }
  const langKey = languages && languages.length > 0 ? `:langs=${languages.join(',')}` : '';
  const canUseCache = page === 1 && (!exclude || exclude.length === 0);
  const key = `trending:${limit}${langKey}`;
  if (canUseCache) {
    const cached = getCachedFeed(key);
    if (cached) return cached;
  }
  const res = await requestJson<FeedResponse>(`/api/youtube/trending?${sp.toString()}`);
  if (canUseCache) {
    setCachedFeed(key, res);
  } else {
    cacheTrackList(res.tracks);
  }
  return res;
}

export function fetchArtists(params?: {
  page?: number;
  limit?: number;
  language?: string;
  exclude?: string[];
}): Promise<ArtistsResponse> {
  const sp = new URLSearchParams();
  if (params?.page) sp.set('page', String(params.page));
  if (params?.limit) sp.set('limit', String(params.limit));
  if (params?.language && params.language !== 'All') sp.set('language', params.language);
  if (params?.exclude && params.exclude.length > 0) {
    sp.set('exclude', params.exclude.slice(-160).join(','));
  }
  const qs = sp.toString();
  return requestJson<ArtistsResponse>(qs ? `/api/artists?${qs}` : '/api/artists');
}

export async function fetchArtistTracks(name: string): Promise<FeedResponse> {
  const cached = getCachedArtistTracks(name);
  if (cached) return cached;
  const res = await requestJson<FeedResponse>(
    `/api/youtube/artist?name=${encodeURIComponent(name)}`
  );
  setCachedArtistTracks(name, res);
  return res;
}

export async function registerWithPasswordApi(payload: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ user: AuthAccount; token: string }> {
  const res = await requestJson<{ user: AuthAccount; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setPasswordAuthToken(res.token);
  return res;
}

export async function loginWithPasswordApi(payload: {
  email: string;
  password: string;
}): Promise<{ user: AuthAccount; token: string }> {
  const res = await requestJson<{ user: AuthAccount; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setPasswordAuthToken(res.token);
  return res;
}

export async function logoutPasswordApi(): Promise<void> {
  const tokenToRevoke = memoryAuthToken;
  setPasswordAuthToken(null);
  try {
    if (tokenToRevoke) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenToRevoke}`,
        },
      });
    }
  } catch {
    // non-fatal on logout
  }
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

export function recordHistory(
  track: Track,
  playedAt?: string,
  playedDay?: string
): Promise<{ history: Track[]; signals?: ListenerSignals }> {
  return requestJson('/api/state/history', {
    method: 'POST',
    body: JSON.stringify({ track, playedAt, playedDay }),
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
  description: string,
  initialTrack?: Track
): Promise<{ playlist: Playlist; playlists: Playlist[]; reusedExisting?: boolean }> {
  return requestJson('/api/state/playlists', {
    method: 'POST',
    body: JSON.stringify({ name, description, ...(initialTrack ? { initialTrack } : {}) }),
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

export function updateSongBioTrackApi(
  track: Track,
  action: 'add' | 'remove' | 'toggle' = 'toggle'
): Promise<{ added: boolean; songBioTracks: Track[] }> {
  return requestJson('/api/state/song-bio', {
    method: 'POST',
    body: JSON.stringify({ track, action }),
  });
}

export function setSongStatusApi(payload: {
  track: Track;
  startSec: number;
  endSec: number;
  label: string;
}): Promise<{ songStatus: SongStatus }> {
  return requestJson('/api/state/song-status', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function clearSongStatusApi(): Promise<{ songStatus: null }> {
  return requestJson('/api/state/song-status', {
    method: 'DELETE',
  });
}

export function restoreAccountStateApi(payload: {
  likedTracks?: Track[];
  savedTracks?: Track[];
  followedArtists?: ArtistSummary[];
  playlists?: Playlist[];
  history?: Track[];
  songBioTracks?: Track[];
  songStatus?: SongStatus | null;
  profile?: Partial<UserProfile>;
  personalization?: Partial<FeedPersonalizationConfig>;
}): Promise<{ state: AppStateData }> {
  return requestJson('/api/state/restore', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/* ---------------- Social, Friends, DMs & Live Rooms API ---------------- */

export function restoreSocialDataApi(payload: {
  friends?: SocialUserProfile[];
  dmThreads?: Record<string, DirectMessage[]>;
}): Promise<{
  restoredFriendsCount: number;
  restoredMessagesCount: number;
  friends: SocialUserProfile[];
  dmThreads: Record<string, DirectMessage[]>;
}> {
  return requestJson('/api/social/restore', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function syncSocialProfileApi(payload: {
  publicId: string;
  accountId?: string;
  displayName: string;
  handle: string;
  avatarUrl: string;
  bio: string;
  songBioTracks: Track[];
  songStatus: SongStatus | null;
  followedArtists: ArtistSummary[];
}): Promise<{ profile: SocialUserProfile }> {
  return requestJson('/api/social/sync-profile', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function searchFriendsApi(q: string): Promise<{ users: SocialUserProfile[] }> {
  return requestJson(`/api/social/search?q=${encodeURIComponent(q)}`);
}

export async function fetchFriendsApi(forceRefresh = false): Promise<{ friends: SocialUserProfile[] }> {
  if (!forceRefresh) {
    const cached = getCachedFriendsList(false);
    if (cached) return { friends: cached.value };
  }
  const res = await requestJson<{ friends: SocialUserProfile[] }>('/api/social/friends');
  setCachedFriendsList(res.friends || []);
  return res;
}

export async function fetchSocialUserProfileApi(
  scopeKey: string,
  forceRefresh = false
): Promise<{ profile: SocialUserProfile }> {
  if (!forceRefresh) {
    const cached = getCachedUserProfile(scopeKey, false);
    if (cached) return { profile: cached.value };
  }
  const res = await requestJson<{ profile: SocialUserProfile }>(
    `/api/social/users/${encodeURIComponent(scopeKey)}`
  );
  if (res.profile) {
    setCachedUserProfile(res.profile);
  }
  return res;
}

export async function toggleFriendApi(
  targetScopeKey: string,
  action: 'add' | 'remove'
): Promise<{ isFriend: boolean; friends: SocialUserProfile[] }> {
  const res = await requestJson<{ isFriend: boolean; friends: SocialUserProfile[] }>(
    `/api/social/friends/${encodeURIComponent(targetScopeKey)}`,
    {
      method: 'POST',
      body: JSON.stringify({ action }),
    }
  );
  setCachedFriendsList(res.friends || []);
  return res;
}

export function fetchDirectMessagesApi(
  peerScopeKey: string
): Promise<{ messages: DirectMessage[] }> {
  return requestJson(`/api/social/dms/${encodeURIComponent(peerScopeKey)}`);
}

export function sendDirectMessageApi(
  peerScopeKey: string,
  text: string
): Promise<{ message: DirectMessage; messages: DirectMessage[] }> {
  return requestJson(`/api/social/dms/${encodeURIComponent(peerScopeKey)}`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function createLiveRoomApi(payload: CreateRoomPayload): Promise<{ room: LiveRoomState }> {
  return requestJsonWithRetry('/api/rooms', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, 2);
}

export function checkLiveRoomApi(roomId: string): Promise<RoomCheckResponse> {
  const normalized = roomId.replace(/\D/g, '').slice(0, 8);
  return requestJsonWithRetry(`/api/rooms/${encodeURIComponent(normalized)}/check`, undefined, 3);
}

export function joinLiveRoomApi(
  roomId: string,
  password?: string
): Promise<{ room: LiveRoomState }> {
  const normalized = roomId.replace(/\D/g, '').slice(0, 8);
  return requestJsonWithRetry(
    `/api/rooms/${encodeURIComponent(normalized)}/join`,
    {
      method: 'POST',
      body: JSON.stringify(password ? { password } : {}),
    },
    3
  );
}

export async function fetchLiveRoomStateApi(
  roomId: string,
  forceRefresh = false
): Promise<{ room: LiveRoomState }> {
  const normalized = roomId.replace(/\D/g, '').slice(0, 8);
  if (!forceRefresh) {
    const cached = getCachedRoomState(normalized, false);
    if (cached) return { room: cached.value };
  }
  const res = await requestJsonWithRetry<{ room: LiveRoomState }>(
    `/api/rooms/${encodeURIComponent(normalized)}/state`,
    undefined,
    2
  );
  if (res.room) setCachedRoomState(res.room);
  return res;
}

export function sendRoomInviteApi(
  roomId: string,
  targetScopeKey: string
): Promise<{ sent: boolean; online: boolean; invite: RoomInviteNotification }> {
  const normalized = roomId.replace(/\D/g, '').slice(0, 8);
  return requestJson(`/api/rooms/${encodeURIComponent(normalized)}/invite`, {
    method: 'POST',
    body: JSON.stringify({ targetScopeKey }),
  });
}

export function leaveLiveRoomApi(roomId: string): Promise<{ left: boolean }> {
  const normalized = roomId.replace(/\D/g, '').slice(0, 8);
  return requestJson(`/api/rooms/${encodeURIComponent(normalized)}/leave`, {
    method: 'POST',
  });
}

export function closeLiveRoomApi(roomId: string): Promise<{ closed: boolean }> {
  const normalized = roomId.replace(/\D/g, '').slice(0, 8);
  return requestJson(`/api/rooms/${encodeURIComponent(normalized)}/close`, {
    method: 'POST',
  });
}

export async function fetchRoomRecommendationsApi(
  roomId: string,
  timeOfDay?: TimeOfDaySlot
): Promise<{ label: string; tracks: Track[] }> {
  const normalized = roomId.replace(/\D/g, '').slice(0, 8);
  const cached = getCachedRoomRecs(normalized, timeOfDay);
  if (cached) return cached;
  const qs = timeOfDay ? `?timeOfDay=${encodeURIComponent(timeOfDay)}` : '';
  const res = await requestJsonWithRetry<{ label: string; tracks: Track[] }>(
    `/api/rooms/${encodeURIComponent(normalized)}/recommendations${qs}`,
    undefined,
    2
  );
  setCachedRoomRecs(normalized, res, timeOfDay);
  return res;
}

export async function uploadAudioTrackApi(
  file: File,
  metadata: { title: string; artist: string; duration?: string }
): Promise<{ track: Track; uploadedTracks: Track[] }> {
  const sessionHeaders = await buildSessionHeaders();
  const res = await fetch('/api/library/upload', {
    method: 'POST',
    headers: {
      ...sessionHeaders,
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

export const MAX_CUTOUT_DURATION_SECONDS = 300;

export function parseTrackDurationSeconds(raw?: string | number | null): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (isoMatch) {
    const h = Number(isoMatch[1] || 0);
    const m = Number(isoMatch[2] || 0);
    const s = Number(isoMatch[3] || 0);
    const total = h * 3600 + m * 60 + s;
    return total > 0 ? total : null;
  }

  const colonParts = trimmed.split(':').map((p) => Number(p.trim()));
  if (
    colonParts.length >= 2 &&
    colonParts.length <= 3 &&
    colonParts.every((n) => Number.isFinite(n) && n >= 0)
  ) {
    const total =
      colonParts.length === 3
        ? colonParts[0] * 3600 + colonParts[1] * 60 + colonParts[2]
        : colonParts[0] * 60 + colonParts[1];
    return total > 0 ? total : null;
  }

  const plain = Number(trimmed);
  return Number.isFinite(plain) && plain > 0 ? plain : null;
}

export type CutoutMusicResult =
  | {
      skipped: true;
      reason?: string;
      durationSec?: number;
      maxDurationSec?: number;
      message: string;
    }
  | {
      skipped?: false;
      track: Track;
      cutoutTracks: Track[];
      alreadyExisted?: boolean;
      engine?: string;
    };

export async function createCutoutMusicApi(
  track: Track,
  onProgress?: (progress: number, stage: string) => void
): Promise<CutoutMusicResult> {
  const initial = await requestJson<{
    jobId?: string;
    status?: 'processing' | 'done' | 'skipped' | 'error';
    skipped?: boolean;
    reason?: string;
    durationSec?: number;
    maxDurationSec?: number;
    message?: string;
    progress?: number;
    stage?: string;
    track?: Track;
    cutoutTracks?: Track[];
    alreadyExisted?: boolean;
    engine?: string;
    error?: string;
  }>('/api/library/cutout-music', {
    method: 'POST',
    body: JSON.stringify({ track }),
  });

  if (initial.skipped || initial.status === 'skipped') {
    return {
      skipped: true,
      reason: initial.reason || 'exceeds_duration_limit',
      durationSec: initial.durationSec,
      maxDurationSec: initial.maxDurationSec ?? MAX_CUTOUT_DURATION_SECONDS,
      message:
        initial.message ||
        'Skipped Cutout Music: tracks longer than 5 minutes are not processed.',
    };
  }

  if (initial.track && initial.cutoutTracks) {
    onProgress?.(100, 'Saved to Library · Cutout Music');
    return {
      skipped: false,
      track: initial.track,
      cutoutTracks: initial.cutoutTracks,
      alreadyExisted: initial.alreadyExisted,
      engine: initial.engine,
    };
  }

  if (!initial.jobId) {
    throw new Error(initial.error || 'Could not start vocal isolation job.');
  }

  onProgress?.(initial.progress ?? 5, initial.stage || 'Preparing full-track stereo audio…');

  const deadline = Date.now() + 12 * 60 * 1000; // generous 12-minute ceiling for full 5-minute tracks
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 850));
    const status = await requestJson<{
      status: 'processing' | 'done' | 'skipped' | 'error';
      skipped?: boolean;
      reason?: string;
      durationSec?: number;
      maxDurationSec?: number;
      message?: string;
      progress: number;
      stage: string;
      track?: Track;
      cutoutTracks?: Track[];
      engine?: string;
      error?: string;
    }>(`/api/library/cutout-music/status/${encodeURIComponent(initial.jobId)}`);

    onProgress?.(status.progress, status.stage);

    if (status.status === 'skipped' || status.skipped) {
      return {
        skipped: true,
        reason: status.reason || 'exceeds_duration_limit',
        durationSec: status.durationSec,
        maxDurationSec: status.maxDurationSec ?? MAX_CUTOUT_DURATION_SECONDS,
        message:
          status.message ||
          'Skipped Cutout Music: tracks longer than 5 minutes are not processed.',
      };
    }
    if (status.status === 'done' && status.track && status.cutoutTracks) {
      return {
        skipped: false,
        track: status.track,
        cutoutTracks: status.cutoutTracks,
        engine: status.engine,
      };
    }
    if (status.status === 'error') {
      throw new Error(status.error || 'Failed to isolate instrumental music.');
    }
  }

  throw new Error('Vocal isolation timed out. Please try again.');
}

export function deleteCutoutTrackApi(
  trackId: string
): Promise<{ cutoutTracks: Track[] }> {
  return requestJson(`/api/library/cutout-music/${encodeURIComponent(trackId)}`, {
    method: 'DELETE',
  });
}

export function recordShareSignalApi(track: Track): Promise<{ signals: ListenerSignals }> {
  return requestJson('/api/state/signal/share', {
    method: 'POST',
    body: JSON.stringify({ track }),
  });
}

export function recordArtistViewSignalApi(artistName: string): Promise<{ signals: ListenerSignals }> {
  return requestJson('/api/state/signal/artist-view', {
    method: 'POST',
    body: JSON.stringify({ artistName }),
  });
}

export function updatePersonalizationApi(
  partial: Partial<FeedPersonalizationConfig>
): Promise<{ personalization: FeedPersonalizationConfig }> {
  return requestJson('/api/state/personalization', {
    method: 'PUT',
    body: JSON.stringify({ personalization: partial }),
  });
}

export function resetSignalsApi(): Promise<{ signals: ListenerSignals }> {
  return requestJson('/api/state/signals', {
    method: 'DELETE',
  });
}

export function recognizeSongAudioApi(
  audioBase64: string,
  mimeType: string
): Promise<AudioRecognitionResponse> {
  return requestJson<AudioRecognitionResponse>('/api/audio/recognize', {
    method: 'POST',
    body: JSON.stringify({ audioBase64, mimeType }),
  });
}

export function matchSongsFromImageApi(
  imageBase64: string,
  mimeType: string,
  preferredLanguage?: string
): Promise<ImageSongMatchResponse> {
  return requestJson<ImageSongMatchResponse>('/api/image/match-songs', {
    method: 'POST',
    body: JSON.stringify({ imageBase64, mimeType, preferredLanguage }),
  });
}

export function syncDownloadTrackApi(
  track: Track,
  action: 'add' | 'remove' = 'add'
): Promise<{ downloaded: boolean; downloadedTracks: Track[] }> {
  return requestJson('/api/state/downloads', {
    method: 'POST',
    body: JSON.stringify({ track, action }),
  });
}

export async function fetchOfflineAudioForTrack(
  track: Track
): Promise<{ blob: Blob; mime: string; isFullAudio: boolean } | null> {
  const sessionHeaders = await buildSessionHeaders();
  // Uploaded local tracks already have full original audio on server
  if (track.isUploaded && track.audioUrl) {
    const res = await fetch(track.audioUrl, { headers: sessionHeaders });
    if (!res.ok) return null;
    const blob = await res.blob();
    return {
      blob,
      mime: res.headers.get('content-type') || blob.type || 'audio/mpeg',
      isFullAudio: true,
    };
  }

  const sp = new URLSearchParams({
    videoId: track.videoId,
    title: track.title,
    artist: track.artist,
  });
  const res = await fetch(`/api/offline/audio?${sp.toString()}`, {
    headers: sessionHeaders,
  });
  if (!res.ok) return null;
  const blob = await res.blob();
  if (blob.size < 1024) return null;
  return {
    blob,
    mime: res.headers.get('content-type') || blob.type || 'audio/mp4',
    isFullAudio: res.headers.get('x-offline-full') === '1',
  };
}

export async function fetchOfflineArtworkBlob(videoId: string): Promise<Blob | undefined> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return undefined;
  try {
    const res = await fetch(`/api/offline/artwork?videoId=${encodeURIComponent(videoId)}`);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return blob.size > 200 ? blob : undefined;
  } catch {
    return undefined;
  }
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
  loadVideoById?: (
    videoIdOrOptions: string | { videoId: string; startSeconds?: number; suggestedQuality?: string }
  ) => void;
  cueVideoById?: (
    videoIdOrOptions: string | { videoId: string; startSeconds?: number; suggestedQuality?: string }
  ) => void;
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

/* ==================== System Status, Warnings, Helpline & Owner Admin APIs ==================== */

export function fetchSystemStatusApi(): Promise<SystemStatusResponse> {
  return requestJson('/api/system/status');
}

export function fetchMyWarningsApi(): Promise<{ warnings: AdminWarningMessage[] }> {
  return requestJson('/api/warnings');
}

export function fetchMyHelplineApi(): Promise<{ messages: HelpSmsMessage[] }> {
  return requestJson('/api/helpline');
}

export function sendMyHelplineApi(text: string): Promise<{
  message: HelpSmsMessage;
  messages: HelpSmsMessage[];
}> {
  return requestJson('/api/helpline', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function toggleMaintenanceApi(payload: {
  enabled: boolean;
  durationMinutes?: number;
  message?: string;
}): Promise<{ maintenance: MaintenanceState }> {
  return requestJson('/api/admin/maintenance', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminSongsApi(q = ''): Promise<{
  songs: AdminManagedSong[];
  counts: { total: number; active: number; blocked: number; deleted: number };
}> {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return requestJson(`/api/admin/songs${qs}`);
}

export async function uploadAdminSongApi(
  file: File,
  metadata: {
    title: string;
    artist: string;
    genre?: string;
    mood?: string;
    language?: string;
    duration?: string;
  }
): Promise<{ song: AdminManagedSong }> {
  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const idx = raw.indexOf(',');
      resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
    };
    reader.onerror = () => reject(new Error('Could not read audio file.'));
    reader.readAsDataURL(file);
  });

  return requestJson('/api/admin/songs/upload', {
    method: 'POST',
    body: JSON.stringify({
      ...metadata,
      mimeType: file.type || 'audio/mpeg',
      dataBase64,
    }),
  });
}

export function adminSongActionApi(
  idOrVideoId: string | number,
  payload: { action: 'delete' | 'block' | 'restore'; durationMinutes?: number | null; reason?: string }
): Promise<{ ok: boolean; songId: number; videoId: string; status: string; untilAt?: string | null }> {
  return requestJson(`/api/admin/songs/${encodeURIComponent(String(idOrVideoId))}/action`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function runAdminAiCommandApi(command: string): Promise<AdminAiCommandResult> {
  return requestJson('/api/admin/ai-command', {
    method: 'POST',
    body: JSON.stringify({ command }),
  });
}

export function fetchAdminMembersApi(q = ''): Promise<{
  members: AdminMemberEntry[];
  counts: { total: number; online: number; suspended: number };
}> {
  const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
  return requestJson(`/api/admin/members${qs}`);
}

export function fetchAdminMemberFriendsApi(
  scopeKey: string
): Promise<{ friends: SocialUserProfile[] }> {
  return requestJson(`/api/admin/members/${encodeURIComponent(scopeKey)}/friends`);
}

export function fetchAdminMemberChatsApi(
  scopeKey: string
): Promise<{ logs: AdminMemberChatLog[] }> {
  return requestJson(`/api/admin/members/${encodeURIComponent(scopeKey)}/chats`);
}

export function suspendAdminMemberApi(
  scopeKey: string,
  payload: { durationMinutes?: number | null; permanent?: boolean; reason?: string }
): Promise<{ suspension: UserSuspensionRecord }> {
  return requestJson(`/api/admin/members/${encodeURIComponent(scopeKey)}/suspend`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function unsuspendAdminMemberApi(scopeKey: string): Promise<{ unsuspended: boolean }> {
  return requestJson(`/api/admin/members/${encodeURIComponent(scopeKey)}/unsuspend`, {
    method: 'POST',
  });
}

export function adjustMemberSuspensionTimerApi(
  scopeKey: string,
  payload: { reduceMinutes?: number; setDurationMinutes?: number }
): Promise<{ suspension: UserSuspensionRecord | null; unsuspended?: boolean }> {
  return requestJson(`/api/admin/members/${encodeURIComponent(scopeKey)}/suspension-timer`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminSuspensionsApi(): Promise<{ suspensions: UserSuspensionRecord[] }> {
  return requestJson('/api/admin/suspensions');
}

export function fetchAdminWarningsApi(): Promise<{ warnings: AdminWarningMessage[] }> {
  return requestJson('/api/admin/warnings');
}

export function sendAdminWarningApi(
  targetScopeKey: string,
  text: string
): Promise<{ warning: AdminWarningMessage }> {
  return requestJson('/api/admin/warnings', {
    method: 'POST',
    body: JSON.stringify({ targetScopeKey, text }),
  });
}

export function fetchAdminHelplineThreadsApi(): Promise<{ threads: HelpSmsThread[] }> {
  return requestJson('/api/admin/helpline');
}

export function markAdminHelplineReadApi(scopeKey: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/admin/helpline/${encodeURIComponent(scopeKey)}/read`, {
    method: 'POST',
  });
}

export function replyAdminHelplineApi(
  scopeKey: string,
  text: string
): Promise<{ message: HelpSmsMessage; messages: HelpSmsMessage[] }> {
  return requestJson(`/api/admin/helpline/${encodeURIComponent(scopeKey)}/reply`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function fetchAdminCustomChangesApi(): Promise<{
  live: CustomUiConfig;
  draft: CustomUiConfig;
  history: CustomUiChatMessage[];
  maintenance: MaintenanceState;
}> {
  return requestJson('/api/admin/custom-changes');
}

export function processAdminCustomChangesApi(payload: {
  instruction: string;
  imageDataUrl?: string;
}): Promise<{
  draft: CustomUiConfig;
  live: CustomUiConfig;
  history: CustomUiChatMessage[];
  reply: string;
  appliedSummary: string;
}> {
  return requestJson('/api/admin/custom-changes/process', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function saveAdminCustomChangesApi(payload?: {
  draft?: CustomUiConfig;
  disableMaintenance?: boolean;
}): Promise<{
  live: CustomUiConfig;
  draft: CustomUiConfig;
  maintenance: MaintenanceState;
}> {
  return requestJson('/api/admin/custom-changes/save', {
    method: 'POST',
    body: JSON.stringify(payload || { disableMaintenance: true }),
  });
}

export function resetAdminCustomChangesApi(): Promise<{
  live: CustomUiConfig;
  draft: CustomUiConfig;
  history: CustomUiChatMessage[];
}> {
  return requestJson('/api/admin/custom-changes/reset', {
    method: 'POST',
  });
}

/* ============================================================================
 * Group Chats (Friends List Integration)
 * ========================================================================== */

export function fetchGroupsApi(): Promise<{ groups: GroupChat[] }> {
  return requestJson('/api/social/groups');
}

export function createGroupApi(
  name: string,
  memberScopeKeys: string[]
): Promise<{ group: GroupChat }> {
  return requestJson('/api/social/groups', {
    method: 'POST',
    body: JSON.stringify({ name, memberScopeKeys }),
  });
}

export function fetchGroupMessagesApi(
  groupId: string
): Promise<{ group: GroupChat; messages: GroupMessage[] }> {
  return requestJson(`/api/social/groups/${encodeURIComponent(groupId)}/messages`);
}

export function sendGroupMessageApi(
  groupId: string,
  text: string
): Promise<{ message: GroupMessage; messages: GroupMessage[] }> {
  return requestJson(`/api/social/groups/${encodeURIComponent(groupId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

/* ============================================================================
 * Admin Panel: Notice Board & Live Room Monitoring
 * ========================================================================== */

export function fetchAdminNoticeBoardApi(): Promise<{ noticeBoard: NoticeBoardState }> {
  return requestJson('/api/admin/notice-board');
}

export function saveAdminNoticeBoardApi(payload: {
  enabled: boolean;
  title: string;
  text: string;
  imageDataUrl?: string | null;
  voiceDataUrl?: string | null;
}): Promise<{ noticeBoard: NoticeBoardState }> {
  return requestJson('/api/admin/notice-board', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminRoomsApi(): Promise<{
  rooms: AdminRoomMonitorEntry[];
  counts: { active: number; ended: number };
}> {
  return requestJson('/api/admin/rooms');
}

export function listenAdminRoomApi(roomId: string): Promise<{ room: LiveRoomState }> {
  return requestJson(`/api/admin/rooms/${encodeURIComponent(roomId)}/listen`, {
    method: 'POST',
  });
}

export function unlistenAdminRoomApi(roomId: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/admin/rooms/${encodeURIComponent(roomId)}/unlisten`, {
    method: 'POST',
  });
}

export function joinAdminRoomApi(roomId: string): Promise<{ room: LiveRoomState }> {
  return requestJson(`/api/admin/rooms/${encodeURIComponent(roomId)}/join`, {
    method: 'POST',
  });
}

export function fetchBackgroundAudioMetaApi(
  videoId: string,
  title: string,
  artist: string,
  duration?: string | number
): Promise<{
  available: boolean;
  streamUrl?: string;
  isFullTrack?: boolean;
  durationSec?: number;
  matchedTitle?: string;
}> {
  const params = new URLSearchParams({ videoId, title, artist });
  if (duration !== undefined && duration !== '' && Number(duration) !== 0) {
    params.set('duration', String(duration));
  }
  return requestJson(`/api/audio/background-meta?${params.toString()}`);
}




