import type {
  ArtistSummary,
  DirectMessage,
  FeedPersonalizationConfig,
  Playlist,
  SocialUserProfile,
  SongStatus,
  Track,
} from '../types';

const VAULT_PREFIX = 'reco-vault-v1';

function vaultKey(scope: string, bucket: string): string {
  return `${VAULT_PREFIX}:${scope}:${bucket}`;
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

/* ---------------- Explicit Unfriend Tombstones ---------------- */

export function getRemovedFriendKeys(scope: string): Set<string> {
  try {
    const map = safeParse<Record<string, number>>(
      window.localStorage.getItem(vaultKey(scope, 'removed-friends')),
      {}
    );
    return new Set(Object.keys(map));
  } catch {
    return new Set();
  }
}

export function markFriendRemovedInVault(scope: string, targetScopeKey: string) {
  try {
    const key = vaultKey(scope, 'removed-friends');
    const map = safeParse<Record<string, number>>(window.localStorage.getItem(key), {});
    map[targetScopeKey] = Date.now();
    safeWrite(key, map);

    // Also remove from the local friends snapshot immediately
    const existing = loadVaultFriends(scope).filter((f) => f.scopeKey !== targetScopeKey);
    saveVaultFriends(scope, existing);
  } catch {
    // ignore
  }
}

export function clearFriendRemovedInVault(scope: string, targetScopeKey: string) {
  try {
    const key = vaultKey(scope, 'removed-friends');
    const map = safeParse<Record<string, number>>(window.localStorage.getItem(key), {});
    if (targetScopeKey in map) {
      delete map[targetScopeKey];
      safeWrite(key, map);
    }
  } catch {
    // ignore
  }
}

/* ---------------- Friends Vault ---------------- */

function compactFriendForStorage(f: SocialUserProfile): SocialUserProfile {
  return {
    scopeKey: f.scopeKey,
    publicId: f.publicId,
    uid: f.uid,
    accountId: f.accountId,
    displayName: f.displayName,
    handle: f.handle,
    avatarUrl:
      f.avatarUrl && f.avatarUrl.length <= 2000
        ? f.avatarUrl
        : 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=240&q=80',
    bio: (f.bio || '').slice(0, 220),
    online: Boolean(f.online),
    lastSeenAt: f.lastSeenAt,
    songBioTracks: Array.isArray(f.songBioTracks) ? f.songBioTracks.slice(0, 10) : [],
    songStatus: f.songStatus || null,
    followedArtists: Array.isArray(f.followedArtists) ? f.followedArtists.slice(0, 12) : [],
    isFriend: true,
  };
}

export function loadVaultFriends(scope: string): SocialUserProfile[] {
  try {
    const list = safeParse<SocialUserProfile[]>(
      window.localStorage.getItem(vaultKey(scope, 'friends')),
      []
    );
    return Array.isArray(list)
      ? list.filter((f) => Boolean(f && typeof f.scopeKey === 'string' && f.scopeKey))
      : [];
  } catch {
    return [];
  }
}

export function saveVaultFriends(scope: string, friends: SocialUserProfile[]) {
  try {
    const dedup = new Map<string, SocialUserProfile>();
    for (const f of friends) {
      if (f?.scopeKey) {
        dedup.set(f.scopeKey, compactFriendForStorage(f));
      }
    }
    safeWrite(vaultKey(scope, 'friends'), Array.from(dedup.values()).slice(0, 200));
  } catch {
    // ignore
  }
}

/**
 * Union-merges friend lists so an empty or partial server response after a re-publish
 * NEVER drops existing friend members. Only explicitly removed friends are omitted.
 */
export function mergeFriendLists(
  serverFriends: SocialUserProfile[],
  preservedFriends: SocialUserProfile[],
  removedKeys?: Set<string>
): SocialUserProfile[] {
  const map = new Map<string, SocialUserProfile>();

  for (const f of preservedFriends) {
    if (!f?.scopeKey || removedKeys?.has(f.scopeKey)) continue;
    map.set(f.scopeKey, { ...f, online: false, isFriend: true });
  }

  for (const f of serverFriends) {
    if (!f?.scopeKey || removedKeys?.has(f.scopeKey)) continue;
    const prev = map.get(f.scopeKey);
    map.set(f.scopeKey, {
      ...(prev || {}),
      ...f,
      isFriend: true,
    });
  }

  const merged = Array.from(map.values());
  merged.sort((a, b) => {
    if (a.online !== b.online) return a.online ? -1 : 1;
    return (a.displayName || '').localeCompare(b.displayName || '');
  });
  return merged;
}

/* ---------------- Direct Messages (Chat History) Vault ---------------- */

export function mergeDmMessages(
  primary: DirectMessage[],
  secondary: DirectMessage[],
  maxMessages = 500
): DirectMessage[] {
  const byId = new Map<string, DirectMessage>();
  for (const msg of [...secondary, ...primary]) {
    if (!msg?.id || !msg.text) continue;
    byId.set(msg.id, msg);
  }
  const merged = Array.from(byId.values());
  merged.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  return merged.slice(-maxMessages);
}

export function loadVaultDmThreads(scope: string): Record<string, DirectMessage[]> {
  try {
    const raw = safeParse<Record<string, DirectMessage[]>>(
      window.localStorage.getItem(vaultKey(scope, 'dms')),
      {}
    );
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, DirectMessage[]> = {};
    for (const [peerKey, msgs] of Object.entries(raw)) {
      if (Array.isArray(msgs) && msgs.length > 0) {
        out[peerKey] = msgs.filter((m) => Boolean(m?.id && m.text)).slice(-300);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveVaultDmThreads(scope: string, threads: Record<string, DirectMessage[]>) {
  try {
    const compact: Record<string, DirectMessage[]> = {};
    const entries = Object.entries(threads).slice(0, 60);
    for (const [peerKey, msgs] of entries) {
      if (!Array.isArray(msgs) || msgs.length === 0) continue;
      compact[peerKey] = msgs.slice(-250).map((m) => ({
        ...m,
        senderAvatar:
          m.senderAvatar && m.senderAvatar.length <= 500
            ? m.senderAvatar
            : 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=240&q=80',
      }));
    }
    safeWrite(vaultKey(scope, 'dms'), compact);
  } catch {
    // ignore
  }
}

export function saveVaultDmThread(
  scope: string,
  peerScopeKey: string,
  messages: DirectMessage[]
): DirectMessage[] {
  const existing = loadVaultDmThreads(scope);
  const merged = mergeDmMessages(messages, existing[peerScopeKey] || [], 300);
  existing[peerScopeKey] = merged;
  saveVaultDmThreads(scope, existing);
  return merged;
}

/* ---------------- User Library Vault (Likes, Saves, Artists, Playlists, History, Status) ---------------- */

export interface VaultUserLibrarySnapshot {
  likedTracks: Track[];
  savedTracks: Track[];
  followedArtists: ArtistSummary[];
  playlists: Playlist[];
  history: Track[];
  songBioTracks: Track[];
  songStatus: SongStatus | null;
  personalization?: FeedPersonalizationConfig;
}

export function loadVaultUserLibrary(scope: string): VaultUserLibrarySnapshot | null {
  try {
    const parsed = safeParse<Partial<VaultUserLibrarySnapshot> | null>(
      window.localStorage.getItem(vaultKey(scope, 'library')),
      null
    );
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      likedTracks: Array.isArray(parsed.likedTracks) ? parsed.likedTracks : [],
      savedTracks: Array.isArray(parsed.savedTracks) ? parsed.savedTracks : [],
      followedArtists: Array.isArray(parsed.followedArtists) ? parsed.followedArtists : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      songBioTracks: Array.isArray(parsed.songBioTracks) ? parsed.songBioTracks : [],
      songStatus: parsed.songStatus || null,
      personalization: parsed.personalization,
    };
  } catch {
    return null;
  }
}

export function saveVaultUserLibrary(scope: string, snapshot: VaultUserLibrarySnapshot) {
  try {
    safeWrite(vaultKey(scope, 'library'), {
      likedTracks: snapshot.likedTracks.slice(0, 200),
      savedTracks: snapshot.savedTracks.slice(0, 200),
      followedArtists: snapshot.followedArtists.slice(0, 100),
      playlists: snapshot.playlists.slice(0, 30),
      history: snapshot.history.slice(0, 120),
      songBioTracks: snapshot.songBioTracks.slice(0, 30),
      songStatus: snapshot.songStatus || null,
      ...(snapshot.personalization ? { personalization: snapshot.personalization } : {}),
    });
  } catch {
    // ignore
  }
}

export function clearDurableVaultForScope(scope: string) {
  try {
    const prefix = `${VAULT_PREFIX}:${scope}:`;
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) keys.push(k);
    }
    for (const k of keys) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}
