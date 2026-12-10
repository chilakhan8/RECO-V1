import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  ArtistSummary,
  DirectMessage,
  Playlist,
  SocialUserProfile,
  SongStatus,
  Track,
  UserProfile,
  UserSettings,
} from '../types';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance(): Firestore {
  // Force HTTPS long-polling so mobile networks, carrier proxies, PWAs, and embedded WebViews
  // never stall on blocked WebChannel streams and prematurely drop into offline mode.
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          localCache: memoryLocalCache(),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isOfflineFirestoreError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes('network-request-failed')
  );
}

// Startup connection validation required by Firebase SDK integration
async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      // Retry once after long-polling transport finishes warming up
      await new Promise((resolve) => window.setTimeout(resolve, 1800));
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (retryError) {
        if (
          typeof navigator !== 'undefined' &&
          navigator.onLine !== false &&
          retryError instanceof Error &&
          retryError.message.includes('the client is offline')
        ) {
          console.error('Please check your Firebase configuration.');
        }
      }
    }
  }
}
void testConnection();

export {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
};

export interface FirestoreUserAccountDoc {
  uid: string;
  displayName: string;
  handle: string;
  bio: string;
  email: string;
  photoURL: string;
  preferredMoods: string[];
  preferredLanguages: string[];
  autoPlay: boolean;
  autoAdvance: boolean;
  defaultVolume: number;
  startMuted: boolean;
  theme: 'dark' | 'light';
  studioPro: boolean;
  dataSaver: boolean;
  audioPreset: 'studio' | 'vinyl' | 'bass' | 'vocal';
}

export async function loadUserAccountFromFirestore(
  uid: string
): Promise<FirestoreUserAccountDoc | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const docPath = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as FirestoreUserAccountDoc;
  } catch (error) {
    if (isOfflineFirestoreError(error)) return null;
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveUserAccountToFirestore(
  user: User,
  profile: UserProfile,
  settings: UserSettings
): Promise<void> {
  if (!user.emailVerified) {
    // Rules enforce email_verified == true on Firestore writes
    return;
  }
  const uid = user.uid;
  const docPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const sanitizedDisplayName =
    (profile.name || user.displayName || 'RECO Listener').trim().slice(0, 60) || 'RECO Listener';
  const rawHandle = (
    profile.handle ||
    `@${sanitizedDisplayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || 'listener'}`
  ).trim();
  const sanitizedHandle = (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`).slice(0, 40);
  const sanitizedBio = (profile.bio || '').trim().slice(0, 220);
  const sanitizedEmail = (user.email || '').trim().slice(0, 160);
  const sanitizedPhoto = (user.photoURL || '').trim().slice(0, 500);

  const payloadBase = {
    uid,
    displayName: sanitizedDisplayName,
    handle: sanitizedHandle,
    bio: sanitizedBio,
    email: sanitizedEmail,
    photoURL: sanitizedPhoto,
    preferredMoods: (profile.preferredMoods || []).slice(0, 6),
    preferredLanguages: (profile.preferredLanguages || []).slice(0, 16),
    autoPlay: Boolean(settings.autoPlay),
    autoAdvance: Boolean(settings.autoAdvance),
    defaultVolume: Math.min(Math.max(Math.round(settings.defaultVolume ?? 80), 0), 100),
    startMuted: Boolean(settings.startMuted),
    theme: settings.theme === 'light' ? 'light' : 'dark',
    studioPro: Boolean(settings.studioPro),
    dataSaver: Boolean(settings.dataSaver),
    audioPreset: ['studio', 'vinyl', 'bass', 'vocal'].includes(settings.audioPreset)
      ? settings.audioPreset
      : 'studio',
    updatedAt: serverTimestamp(),
  };

  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ...payloadBase,
        createdAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        ref,
        {
          ...payloadBase,
          createdAt: existingSnap.data().createdAt,
        },
        { merge: true }
      );
    }
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

/* ==================== Durable Cloud Backup: Friends, Chat History & User Library ==================== */

function toSafeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `doc_${Date.now()}`;
}

function sanitizeHttpsAvatar(url?: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (trimmed.length <= 500 && /^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function compactTrackForFirestore(t: Track): Record<string, string> {
  return {
    videoId: String(t.videoId || '').slice(0, 80),
    title: String(t.title || 'Untitled').slice(0, 140),
    artist: String(t.artist || 'Unknown Artist').slice(0, 90),
    thumbnail: sanitizeHttpsAvatar(t.thumbnail),
    duration: String(t.duration || '').slice(0, 20),
    mood: String(t.mood || '').slice(0, 24),
    genre: String(t.genre || '').slice(0, 32),
    language: String(t.language || '').slice(0, 32),
  };
}

const backedUpFriendFingerprints = new Map<string, string>();
const backedUpMessageIds = new Set<string>();
const lastLibraryVaultHash = new Map<string, string>();

export async function loadFriendsFromFirestore(user: User): Promise<SocialUserProfile[]> {
  if (!user.emailVerified) return [];
  const colPath = `users/${user.uid}/friends`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'friends'),
      where('ownerUid', '==', user.uid),
      limit(200)
    );
    const snap = await getDocs(q);
    const friends: SocialUserProfile[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (typeof d.scopeKey !== 'string' || !d.scopeKey) return;
      const scopeKey = d.scopeKey;
      const uid = scopeKey.startsWith('user:') ? scopeKey.slice(5) : scopeKey;
      friends.push({
        scopeKey,
        publicId: typeof d.publicId === 'string' && d.publicId ? d.publicId : uid,
        uid,
        displayName: typeof d.displayName === 'string' && d.displayName ? d.displayName : 'RECO Listener',
        handle: typeof d.handle === 'string' && d.handle ? d.handle : '@listener',
        avatarUrl:
          typeof d.avatarUrl === 'string' && d.avatarUrl
            ? d.avatarUrl
            : 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=240&q=80',
        bio: typeof d.bio === 'string' ? d.bio : '',
        online: false,
        lastSeenAt:
          d.updatedAt && typeof d.updatedAt.toDate === 'function'
            ? d.updatedAt.toDate().toISOString()
            : new Date().toISOString(),
        songBioTracks: [],
        songStatus: null,
        followedArtists: [],
        isFriend: true,
      });
    });
    return friends;
  } catch (error) {
    if (isOfflineFirestoreError(error)) return [];
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function syncFriendsToFirestore(
  user: User,
  friends: SocialUserProfile[]
): Promise<void> {
  if (!user.emailVerified || friends.length === 0) return;
  const uid = user.uid;
  for (const friend of friends.slice(0, 200)) {
    if (!friend?.scopeKey) continue;
    const friendDocId = toSafeDocId(friend.scopeKey);
    const payloadCore = {
      ownerUid: uid,
      scopeKey: friend.scopeKey.slice(0, 128),
      publicId: (friend.publicId || friend.uid || friend.scopeKey).slice(0, 80),
      displayName: (friend.displayName || 'RECO Listener').trim().slice(0, 60) || 'RECO Listener',
      handle: (friend.handle || '@listener').trim().slice(0, 40) || '@listener',
      avatarUrl: sanitizeHttpsAvatar(friend.avatarUrl),
      bio: (friend.bio || '').trim().slice(0, 220),
    };
    const fpKey = `${uid}:${friendDocId}`;
    const fpVal = JSON.stringify(payloadCore);
    if (backedUpFriendFingerprints.get(fpKey) === fpVal) continue;

    const docPath = `users/${uid}/friends/${friendDocId}`;
    const ref = doc(db, 'users', uid, 'friends', friendDocId);
    try {
      const existingSnap = await getDoc(ref);
      if (!existingSnap.exists()) {
        await setDoc(ref, {
          ...payloadCore,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payloadCore,
          createdAt: existingSnap.data().createdAt,
          updatedAt: serverTimestamp(),
        });
      }
      backedUpFriendFingerprints.set(fpKey, fpVal);
    } catch (error) {
      if (isOfflineFirestoreError(error)) return;
      handleFirestoreError(error, OperationType.WRITE, docPath);
    }
  }
}

export async function removeFriendFromFirestore(
  user: User,
  targetScopeKey: string
): Promise<void> {
  if (!user.emailVerified || !targetScopeKey) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const friendDocId = toSafeDocId(targetScopeKey);
  const docPath = `users/${user.uid}/friends/${friendDocId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'friends', friendDocId));
    backedUpFriendFingerprints.delete(`${user.uid}:${friendDocId}`);
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function loadChatMessagesFromFirestore(
  user: User
): Promise<Record<string, DirectMessage[]>> {
  if (!user.emailVerified) return {};
  const colPath = `users/${user.uid}/chatMessages`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'chatMessages'),
      where('ownerUid', '==', user.uid),
      limit(500)
    );
    const snap = await getDocs(q);
    const byPeer: Record<string, DirectMessage[]> = {};
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      if (typeof d.peerScopeKey !== 'string' || typeof d.text !== 'string' || !d.text) return;
      const msgId = typeof d.messageId === 'string' && d.messageId ? d.messageId : docSnap.id;
      backedUpMessageIds.add(`${user.uid}:${msgId}`);
      const dm: DirectMessage = {
        id: msgId,
        threadKey: typeof d.threadKey === 'string' ? d.threadKey : `${d.fromScopeKey}::${d.toScopeKey}`,
        fromScopeKey: typeof d.fromScopeKey === 'string' ? d.fromScopeKey : '',
        toScopeKey: typeof d.toScopeKey === 'string' ? d.toScopeKey : '',
        senderName: typeof d.senderName === 'string' ? d.senderName : 'RECO Listener',
        senderAvatar:
          typeof d.senderAvatar === 'string' && d.senderAvatar
            ? d.senderAvatar
            : 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=240&q=80',
        text: d.text,
        createdAt: typeof d.createdAtIso === 'string' ? d.createdAtIso : new Date().toISOString(),
        kind: d.kind === 'call' ? 'call' : 'text',
      };
      if (!byPeer[d.peerScopeKey]) byPeer[d.peerScopeKey] = [];
      byPeer[d.peerScopeKey].push(dm);
    });
    for (const peerKey of Object.keys(byPeer)) {
      byPeer[peerKey].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    return byPeer;
  } catch (error) {
    if (isOfflineFirestoreError(error)) return {};
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function backupChatMessagesToFirestore(
  user: User,
  peerScopeKey: string,
  messages: DirectMessage[]
): Promise<void> {
  if (!user.emailVerified || !peerScopeKey || messages.length === 0) return;
  const uid = user.uid;
  const recent = messages.slice(-40);
  for (const dm of recent) {
    if (!dm?.id || !dm.text) continue;
    const safeMsgId = toSafeDocId(dm.id);
    const cacheKey = `${uid}:${safeMsgId}`;
    if (backedUpMessageIds.has(cacheKey)) continue;

    const docPath = `users/${uid}/chatMessages/${safeMsgId}`;
    const ref = doc(db, 'users', uid, 'chatMessages', safeMsgId);
    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        backedUpMessageIds.add(cacheKey);
        continue;
      }
      await setDoc(ref, {
        ownerUid: uid,
        messageId: safeMsgId,
        threadKey: (dm.threadKey || `${dm.fromScopeKey}::${dm.toScopeKey}`).slice(0, 256),
        peerScopeKey: peerScopeKey.slice(0, 128),
        fromScopeKey: (dm.fromScopeKey || `user:${uid}`).slice(0, 128),
        toScopeKey: (dm.toScopeKey || peerScopeKey).slice(0, 128),
        senderName: (dm.senderName || 'RECO Listener').trim().slice(0, 60) || 'RECO Listener',
        senderAvatar: sanitizeHttpsAvatar(dm.senderAvatar),
        text: dm.text.trim().slice(0, 1000) || ' ',
        kind: dm.kind === 'call' ? 'call' : 'text',
        createdAtIso: (dm.createdAt || new Date().toISOString()).slice(0, 40),
        createdAt: serverTimestamp(),
      });
      backedUpMessageIds.add(cacheKey);
    } catch (error) {
      if (isOfflineFirestoreError(error)) return;
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  }
}

export interface FirestoreLibraryVaultDoc {
  likedTracks: Track[];
  savedTracks: Track[];
  followedArtists: ArtistSummary[];
  playlists: Playlist[];
  history: Track[];
  songBioTracks: Track[];
  songStatus: SongStatus | null;
}

export async function loadUserLibraryFromFirestore(
  user: User
): Promise<FirestoreLibraryVaultDoc | null> {
  if (!user.emailVerified) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const docPath = `users/${user.uid}/vault/library`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid, 'vault', 'library'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      likedTracks: Array.isArray(d.likedTracks) ? (d.likedTracks as Track[]) : [],
      savedTracks: Array.isArray(d.savedTracks) ? (d.savedTracks as Track[]) : [],
      followedArtists: Array.isArray(d.followedArtists) ? (d.followedArtists as ArtistSummary[]) : [],
      playlists: Array.isArray(d.playlists) ? (d.playlists as Playlist[]) : [],
      history: Array.isArray(d.history) ? (d.history as Track[]) : [],
      songBioTracks: Array.isArray(d.songBioTracks) ? (d.songBioTracks as Track[]) : [],
      songStatus: d.hasSongStatus && d.songStatus?.track ? (d.songStatus as SongStatus) : null,
    };
  } catch (error) {
    if (isOfflineFirestoreError(error)) return null;
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function saveUserLibraryToFirestore(
  user: User,
  data: FirestoreLibraryVaultDoc
): Promise<void> {
  if (!user.emailVerified) return;
  const uid = user.uid;

  const compactLiked = data.likedTracks.slice(0, 200).map(compactTrackForFirestore);
  const compactSaved = data.savedTracks.slice(0, 200).map(compactTrackForFirestore);
  const compactArtists = data.followedArtists.slice(0, 100).map((a) => ({
    id: String(a.id || a.name || '').slice(0, 80),
    name: String(a.name || '').slice(0, 80),
    genre: String(a.genre || 'Music').slice(0, 40),
    country: String(a.country || 'Global').slice(0, 40),
    language: String(a.language || 'Multi').slice(0, 32),
    monthlyLabel: String(a.monthlyLabel || 'Featured Artist').slice(0, 40),
    query: String(a.query || a.name || '').slice(0, 100),
    sampleVideoId: String(a.sampleVideoId || '').slice(0, 32),
    accentHex: String(a.accentHex || '#e11d48').slice(0, 16),
    avatarUrl: sanitizeHttpsAvatar(a.avatarUrl),
  }));
  const compactPlaylists = data.playlists.slice(0, 30).map((pl) => ({
    id: String(pl.id || '').slice(0, 60),
    name: String(pl.name || 'Playlist').slice(0, 80),
    description: String(pl.description || '').slice(0, 200),
    createdAt: String(pl.createdAt || '').slice(0, 40),
    tracks: (pl.tracks || []).slice(0, 50).map(compactTrackForFirestore),
  }));
  const compactHistory = data.history.slice(0, 100).map(compactTrackForFirestore);
  const compactSongBio = data.songBioTracks.slice(0, 30).map(compactTrackForFirestore);
  const hasSongStatus = Boolean(data.songStatus?.track?.videoId);
  const compactStatus =
    hasSongStatus && data.songStatus
      ? {
          track: compactTrackForFirestore(data.songStatus.track),
          startSec: Math.max(0, Math.floor(Number(data.songStatus.startSec) || 0)),
          endSec: Math.max(5, Math.floor(Number(data.songStatus.endSec) || 60)),
          label: String(data.songStatus.label || '1-Min Highlight').slice(0, 60),
          setAt: String(data.songStatus.setAt || new Date().toISOString()).slice(0, 40),
        }
      : {};

  const corePayload = {
    ownerUid: uid,
    likedTracks: compactLiked,
    savedTracks: compactSaved,
    followedArtists: compactArtists,
    playlists: compactPlaylists,
    history: compactHistory,
    songBioTracks: compactSongBio,
    hasSongStatus,
    songStatus: compactStatus,
  };

  const fingerprint = JSON.stringify(corePayload);
  if (lastLibraryVaultHash.get(uid) === fingerprint) return;

  const docPath = `users/${uid}/vault/library`;
  const ref = doc(db, 'users', uid, 'vault', 'library');
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        ...corePayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...corePayload,
        createdAt: existingSnap.data().createdAt,
        updatedAt: serverTimestamp(),
      });
    }
    lastLibraryVaultHash.set(uid, fingerprint);
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}
