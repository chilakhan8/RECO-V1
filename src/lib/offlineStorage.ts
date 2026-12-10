import type { Track } from '../types';

const DB_NAME = 'reco-pro-offline-db';
const DB_VERSION = 2;
const LEGACY_STORE_NAME = 'downloaded_tracks';
const STORE_NAME = 'scoped_tracks';
const LEGACY_META_LS_KEY = 'reco-pro-downloaded-tracks-meta';

export interface OfflineTrackRecord {
  videoId: string;
  track: Track;
  audioBlob?: Blob;
  audioMime?: string;
  artworkBlob?: Blob;
  downloadedAt: string;
  audioSizeBytes: number;
  isFullAudio: boolean;
}

interface StoredScopedRecord extends OfflineTrackRecord {
  storageKey: string;
  scope: string;
}

let currentOfflineScope = 'guest:ephemeral';
const objectUrlCache = new Map<string, string>();
const artworkUrlCache = new Map<string, string>();

function getStorageKey(scope: string, videoId: string): string {
  return `${scope}::${videoId}`;
}

function getMetaLsKey(scope: string): string {
  return `reco-pro:${scope}:downloaded-meta`;
}

function revokeAllObjectUrls() {
  for (const url of objectUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  objectUrlCache.clear();
  for (const url of artworkUrlCache.values()) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
  artworkUrlCache.clear();
}

export function setOfflineStorageScope(scope: string) {
  const normalized = (scope || 'guest:ephemeral').trim();
  if (normalized !== currentOfflineScope) {
    revokeAllObjectUrls();
    currentOfflineScope = normalized;
  }
  try {
    window.localStorage.removeItem(LEGACY_META_LS_KEY);
  } catch {
    // ignore
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline storage is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (db.objectStoreNames.contains(LEGACY_STORE_NAME)) {
        db.deleteObjectStore(LEGACY_STORE_NAME);
      }
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'storageKey' });
        store.createIndex('by_scope', 'scope', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline storage.'));
  });
}

function saveMetadataMirror(tracks: Track[], scope = currentOfflineScope) {
  try {
    window.localStorage.setItem(getMetaLsKey(scope), JSON.stringify(tracks));
  } catch {
    // ignore storage quota issues
  }
}

export function loadMetadataMirror(scope = currentOfflineScope): Track[] {
  try {
    const raw = window.localStorage.getItem(getMetaLsKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Track[]) : [];
  } catch {
    return [];
  }
}

export async function saveOfflineTrack(record: OfflineTrackRecord): Promise<Track> {
  const scope = currentOfflineScope;
  const storageKey = getStorageKey(scope, record.videoId);
  const storedTrack: Track = {
    ...record.track,
    offlineReady: Boolean(record.audioBlob && record.audioBlob.size > 0),
    downloadedAt: record.downloadedAt,
    offlineAudioSize: record.audioSizeBytes,
    offlineFullAudio: record.isFullAudio,
  };

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const payload: StoredScopedRecord = {
        ...record,
        storageKey,
        scope,
        track: storedTrack,
      };
      tx.objectStore(STORE_NAME).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to save offline track.'));
    });
    db.close();
  } catch {
    // Fallback gracefully to metadata mirror
  }

  // Invalidate any stale object URLs for this track so fresh blobs are served
  const prevAudio = objectUrlCache.get(storageKey);
  if (prevAudio) {
    URL.revokeObjectURL(prevAudio);
    objectUrlCache.delete(storageKey);
  }
  const prevArt = artworkUrlCache.get(storageKey);
  if (prevArt) {
    URL.revokeObjectURL(prevArt);
    artworkUrlCache.delete(storageKey);
  }

  const existing = loadMetadataMirror(scope).filter((t) => t.videoId !== storedTrack.videoId);
  saveMetadataMirror([storedTrack, ...existing], scope);
  return storedTrack;
}

export async function getAllOfflineTracks(scope = currentOfflineScope): Promise<Track[]> {
  try {
    const db = await openOfflineDb();
    const records = await new Promise<StoredScopedRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.indexNames.contains('by_scope')
        ? store.index('by_scope').getAll(scope)
        : store.getAll();
      req.onsuccess = () => {
        const all = (req.result || []) as StoredScopedRecord[];
        resolve(all.filter((r) => r.scope === scope));
      };
      req.onerror = () => reject(req.error || new Error('Failed to read offline tracks.'));
    });
    db.close();

    const sorted = records
      .sort((a, b) => new Date(b.downloadedAt).getTime() - new Date(a.downloadedAt).getTime())
      .map((rec) => {
        const cacheKey = getStorageKey(scope, rec.videoId);
        let thumbUrl = rec.track.thumbnail;
        if (rec.artworkBlob && rec.artworkBlob.size > 0) {
          let cachedArt = artworkUrlCache.get(cacheKey);
          if (!cachedArt) {
            cachedArt = URL.createObjectURL(rec.artworkBlob);
            artworkUrlCache.set(cacheKey, cachedArt);
          }
          thumbUrl = cachedArt;
        }
        return {
          ...rec.track,
          thumbnail: thumbUrl,
          offlineReady: Boolean(rec.audioBlob && rec.audioBlob.size > 0),
          downloadedAt: rec.downloadedAt,
          offlineAudioSize: rec.audioSizeBytes,
          offlineFullAudio: rec.isFullAudio,
        };
      });

    saveMetadataMirror(
      sorted.map((t) => ({
        ...t,
        thumbnail: t.thumbnail.startsWith('blob:')
          ? `https://i.ytimg.com/vi/${t.videoId}/hqdefault.jpg`
          : t.thumbnail,
      })),
      scope
    );
    return sorted;
  } catch {
    return loadMetadataMirror(scope);
  }
}

export async function getOfflineAudioUrl(
  videoId: string
): Promise<{ url: string; mime: string; isFullAudio: boolean } | null> {
  const scope = currentOfflineScope;
  const storageKey = getStorageKey(scope, videoId);
  const cached = objectUrlCache.get(storageKey);
  try {
    const db = await openOfflineDb();
    const rec = await new Promise<StoredScopedRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(storageKey);
      req.onsuccess = () => resolve(req.result as StoredScopedRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!rec?.audioBlob || rec.audioBlob.size === 0) return null;
    const url = cached || URL.createObjectURL(rec.audioBlob);
    objectUrlCache.set(storageKey, url);
    return {
      url,
      mime: rec.audioMime || rec.audioBlob.type || 'audio/mp4',
      isFullAudio: Boolean(rec.isFullAudio),
    };
  } catch {
    return null;
  }
}

export async function getOfflineAudioBlob(
  videoId: string
): Promise<{ blob: Blob; mime: string } | null> {
  const storageKey = getStorageKey(currentOfflineScope, videoId);
  try {
    const db = await openOfflineDb();
    const rec = await new Promise<StoredScopedRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(storageKey);
      req.onsuccess = () => resolve(req.result as StoredScopedRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!rec?.audioBlob || rec.audioBlob.size === 0) return null;
    return { blob: rec.audioBlob, mime: rec.audioMime || rec.audioBlob.type || 'audio/mp4' };
  } catch {
    return null;
  }
}

export async function deleteOfflineTrack(videoId: string): Promise<void> {
  const scope = currentOfflineScope;
  const storageKey = getStorageKey(scope, videoId);
  const prevAudio = objectUrlCache.get(storageKey);
  if (prevAudio) {
    URL.revokeObjectURL(prevAudio);
    objectUrlCache.delete(storageKey);
  }
  const prevArt = artworkUrlCache.get(storageKey);
  if (prevArt) {
    URL.revokeObjectURL(prevArt);
    artworkUrlCache.delete(storageKey);
  }

  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(storageKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }

  const remaining = loadMetadataMirror(scope).filter((t) => t.videoId !== videoId);
  saveMetadataMirror(remaining, scope);
}

export async function clearOfflineScopeCache(scope = currentOfflineScope): Promise<void> {
  if (scope === currentOfflineScope) {
    revokeAllObjectUrls();
  }
  try {
    window.localStorage.removeItem(getMetaLsKey(scope));
    window.localStorage.removeItem(LEGACY_META_LS_KEY);
  } catch {
    // ignore
  }
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.indexNames.contains('by_scope')
        ? store.index('by_scope').getAllKeys(scope)
        : store.getAllKeys();
      req.onsuccess = () => {
        const keys = (req.result || []) as IDBValidKey[];
        for (const key of keys) {
          if (typeof key === 'string' && key.startsWith(`${scope}::`)) {
            store.delete(key);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
