import type {
  FeedResponse,
  LiveRoomState,
  SocialUserProfile,
  Track,
} from '../types';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: number;
}

const SESSION_PREFIX = 'reco_client_cache_v1';
const MAX_MEMORY_ENTRIES = 180;

export const CACHE_TTL = {
  TRACK_DETAIL: 15 * 60 * 1000, // 15 min
  SEARCH: 5 * 60 * 1000, // 5 min
  FEED: 3 * 60 * 1000, // 3 min
  ARTIST_TRACKS: 5 * 60 * 1000, // 5 min
  USER_PROFILE: 3 * 60 * 1000, // 3 min
  FRIENDS_LIST: 90 * 1000, // 90 sec
  ROOM_STATE: 45 * 1000, // 45 sec (always revalidated by WS / fetch)
  ROOM_RECS: 5 * 60 * 1000, // 5 min
} as const;

let activeScope = 'anon';
const memoryCache = new Map<string, CacheEntry<unknown>>();

function storageKey(key: string): string {
  return `${SESSION_PREFIX}:${activeScope}:${key}`;
}

function pruneMemoryCache() {
  if (memoryCache.size <= MAX_MEMORY_ENTRIES) return;
  const now = Date.now();
  for (const [k, entry] of memoryCache.entries()) {
    if (entry.expiresAt <= now) {
      memoryCache.delete(k);
    }
  }
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    memoryCache.delete(oldestKey);
  }
}

export function setClientCacheScope(scopeKey?: string | null) {
  const next = (scopeKey || 'anon').trim() || 'anon';
  if (next === activeScope) return;
  activeScope = next;
  memoryCache.clear();
}

export function clearClientCache(scopeKey?: string) {
  memoryCache.clear();
  try {
    const targetPrefix = scopeKey ? `${SESSION_PREFIX}:${scopeKey}:` : `${SESSION_PREFIX}:`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(targetPrefix)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function readCache<T>(key: string, allowStale = false): { value: T; stale: boolean } | null {
  const fullKey = storageKey(key);
  const now = Date.now();
  const mem = memoryCache.get(fullKey) as CacheEntry<T> | undefined;
  if (mem) {
    if (mem.expiresAt > now) {
      return { value: mem.value, stale: false };
    }
    if (allowStale) {
      return { value: mem.value, stale: true };
    }
    memoryCache.delete(fullKey);
    return null;
  }

  try {
    const raw = sessionStorage.getItem(fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.expiresAt !== 'number') {
      sessionStorage.removeItem(fullKey);
      return null;
    }
    memoryCache.set(fullKey, parsed);
    pruneMemoryCache();
    if (parsed.expiresAt > now) {
      return { value: parsed.value, stale: false };
    }
    if (allowStale) {
      return { value: parsed.value, stale: true };
    }
    sessionStorage.removeItem(fullKey);
    memoryCache.delete(fullKey);
    return null;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, value: T, ttlMs: number, persistSession = true) {
  const fullKey = storageKey(key);
  const entry: CacheEntry<T> = {
    value,
    storedAt: Date.now(),
    expiresAt: Date.now() + ttlMs,
  };
  memoryCache.set(fullKey, entry);
  pruneMemoryCache();
  if (!persistSession) return;
  try {
    sessionStorage.setItem(fullKey, JSON.stringify(entry));
  } catch {
    // SessionStorage full or restricted — memory cache still works
  }
}

export function deleteCache(key: string) {
  const fullKey = storageKey(key);
  memoryCache.delete(fullKey);
  try {
    sessionStorage.removeItem(fullKey);
  } catch {
    // ignore
  }
}

// ── Song / Track & Feed Caching ──

export function getCachedTrack(videoId: string): Track | null {
  if (!videoId) return null;
  return readCache<Track>(`track:${videoId}`, true)?.value ?? null;
}

export function setCachedTrack(track: Track | null | undefined) {
  if (!track?.videoId) return;
  writeCache(`track:${track.videoId}`, track, CACHE_TTL.TRACK_DETAIL, false);
}

export function cacheTrackList(tracks: Track[] | undefined | null) {
  if (!Array.isArray(tracks)) return;
  for (const t of tracks) {
    if (t?.videoId) {
      writeCache(`track:${t.videoId}`, t, CACHE_TTL.TRACK_DETAIL, false);
    }
  }
}

export function getCachedSearch(query: string, limit: number, pageToken?: string): FeedResponse | null {
  const norm = query.trim().toLowerCase();
  if (!norm) return null;
  return readCache<FeedResponse>(`search:${norm}:${limit}:${pageToken || ''}`, false)?.value ?? null;
}

export function setCachedSearch(query: string, limit: number, res: FeedResponse, pageToken?: string) {
  const norm = query.trim().toLowerCase();
  if (!norm) return;
  writeCache(`search:${norm}:${limit}:${pageToken || ''}`, res, CACHE_TTL.SEARCH, true);
  cacheTrackList(res.tracks);
}

export function getCachedArtistTracks(name: string): FeedResponse | null {
  const norm = name.trim().toLowerCase();
  if (!norm) return null;
  return readCache<FeedResponse>(`artist:${norm}`, false)?.value ?? null;
}

export function setCachedArtistTracks(name: string, res: FeedResponse) {
  const norm = name.trim().toLowerCase();
  if (!norm) return;
  writeCache(`artist:${norm}`, res, CACHE_TTL.ARTIST_TRACKS, true);
  cacheTrackList(res.tracks);
}

export function getCachedFeed(key: string): FeedResponse | null {
  return readCache<FeedResponse>(`feed:${key}`, false)?.value ?? null;
}

export function setCachedFeed(key: string, res: FeedResponse) {
  writeCache(`feed:${key}`, res, CACHE_TTL.FEED, true);
  cacheTrackList(res.tracks);
}

// ── User Profile & Friends Caching ──

export function getCachedUserProfile(
  scopeKey: string,
  allowStale = true
): { value: SocialUserProfile; stale: boolean } | null {
  if (!scopeKey) return null;
  return readCache<SocialUserProfile>(`profile:${scopeKey}`, allowStale);
}

export function setCachedUserProfile(profile: SocialUserProfile | null | undefined) {
  if (!profile?.scopeKey) return;
  writeCache(`profile:${profile.scopeKey}`, profile, CACHE_TTL.USER_PROFILE, true);
  cacheTrackList(profile.songBioTracks);
  if (profile.songStatus?.track) {
    setCachedTrack(profile.songStatus.track);
  }
}

export function patchCachedUserPresence(scopeKey: string, online: boolean, lastSeenAt?: string) {
  if (!scopeKey) return;
  const existing = readCache<SocialUserProfile>(`profile:${scopeKey}`, true);
  if (existing) {
    writeCache(
      `profile:${scopeKey}`,
      {
        ...existing.value,
        online,
        lastSeenAt: lastSeenAt || existing.value.lastSeenAt,
      },
      CACHE_TTL.USER_PROFILE,
      true
    );
  }
}

export function getCachedFriendsList(
  allowStale = true
): { value: SocialUserProfile[]; stale: boolean } | null {
  return readCache<SocialUserProfile[]>('friends:list', allowStale);
}

export function setCachedFriendsList(friends: SocialUserProfile[]) {
  writeCache('friends:list', friends, CACHE_TTL.FRIENDS_LIST, true);
  for (const f of friends) {
    if (f?.scopeKey) {
      writeCache(`profile:${f.scopeKey}`, f, CACHE_TTL.USER_PROFILE, false);
    }
  }
}

// ── Live Room State & Recommendations Caching ──

export function getCachedRoomState(
  roomId: string,
  allowStale = true
): { value: LiveRoomState; stale: boolean } | null {
  if (!roomId) return null;
  return readCache<LiveRoomState>(`room:state:${roomId}`, allowStale);
}

export function setCachedRoomState(room: LiveRoomState | null | undefined) {
  if (!room?.roomId) return;
  writeCache(`room:state:${room.roomId}`, room, CACHE_TTL.ROOM_STATE, true);
  if (room.nowPlaying?.track) {
    setCachedTrack(room.nowPlaying.track);
  }
  cacheTrackList(room.queue.map((q) => q.track));
}

export function getCachedRoomRecs(
  roomId: string,
  timeOfDay?: string
): { label: string; tracks: Track[] } | null {
  if (!roomId) return null;
  return readCache<{ label: string; tracks: Track[] }>(`room:recs:${roomId}:${timeOfDay || 'auto'}`, false)?.value ?? null;
}

export function setCachedRoomRecs(
  roomId: string,
  res: { label: string; tracks: Track[] },
  timeOfDay?: string
) {
  if (!roomId) return;
  writeCache(`room:recs:${roomId}:${timeOfDay || 'auto'}`, res, CACHE_TTL.ROOM_RECS, false);
  cacheTrackList(res.tracks);
}

// ── Human-Readable Last Seen Formatter ──

export function formatLastSeen(iso?: string | null): string {
  if (!iso) return 'Offline';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Offline';
  const now = Date.now();
  const diffMs = Math.max(0, now - ts);
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 45) return 'Last seen just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;

  const date = new Date(ts);
  const today = new Date(now);
  const isSameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();

  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (isSameDay) {
    return `Last seen today at ${timeStr}`;
  }

  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return `Last seen yesterday at ${timeStr}`;
  }

  const sameYear = date.getFullYear() === today.getFullYear();
  const dateStr = date.toLocaleDateString(
    [],
    sameYear
      ? { month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', year: 'numeric' }
  );
  return `Last seen ${dateStr}`;
}
