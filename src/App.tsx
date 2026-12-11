import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminPanelModal } from './components/AdminPanelModal';
import { ArtistsPage } from './components/ArtistsPage';
import { BackgroundAudioPermissionPrompt } from './components/BackgroundAudioPermissionPrompt';
import { BottomNav } from './components/BottomNav';
import { ChatSection } from './components/ChatSection';
import { ExplorePage } from './components/ExplorePage';
import {
  CommentsDrawer,
  PlaylistPickerModal,
  SettingsDrawer,
  ShareSheet,
} from './components/FeedOverlays';
import { FeedSetupDrawer } from './components/FeedSetupDrawer';
import { GlobalHeader } from './components/GlobalHeader';
import { LibraryPage, type LibrarySection } from './components/LibraryPage';
import { LiveCustomUiLayer } from './components/LiveCustomUiLayer';
import {
  OnboardingWelcomeScreen,
  type OnboardingDraftProfile,
} from './components/OnboardingWelcomeScreen';
import { PhotoSongModal } from './components/PhotoSongModal';
import { ProfilePage } from './components/ProfilePage';
import { SearchResultsView } from './components/SearchResultsView';
import { formatClipTime, StatusClipModal } from './components/StatusClipModal';
import { SystemStatusOverlays } from './components/SystemStatusOverlays';
import { VerticalFeed } from './components/VerticalFeed';
import { VoiceCallOverlay, type CallChatMessage } from './components/VoiceCallOverlay';
import { useSocialRealtime } from './hooks/useSocialRealtime';
import { USER_AVATAR_URL } from './lib/assets';
import {
  clearHistoryApi,
  clearSongStatusApi,
  createCutoutMusicApi,
  createPlaylistApi,
  deleteCutoutTrackApi,
  deletePlaylistApi,
  deleteUploadedTrackApi,
  fetchAppState,
  fetchFeed,
  fetchOfflineArtworkBlob,
  fetchOfflineAudioForTrack,
  loginWithPasswordApi,
  logoutPasswordApi,
  MAX_CUTOUT_DURATION_SECONDS,
  parseTrackDurationSeconds,
  postCommentApi,
  recordArtistViewSignalApi,
  recordHistory,
  recordShareSignalApi,
  registerWithPasswordApi,
  resetSignalsApi,
  restoreAccountStateApi,
  searchYouTube,
  setApiGuestId,
  setFirebaseTokenProvider,
  setSongStatusApi,
  syncDownloadTrackApi,
  toggleFollowArtistApi,
  toggleLikeTrack,
  toggleSaveTrack,
  updatePersonalizationApi,
  updatePlaylistTrackApi,
  updateProfileSettingsApi,
  updateSongBioTrackApi,
  uploadAudioTrackApi,
} from './lib/api';
import { Radio } from 'lucide-react';
import { OfflineIndicator } from './components/PWAInstallControls';
import { clearClientCache, setClientCacheScope } from './lib/clientCache';
import {
  clearDurableVaultForScope,
  loadVaultUserLibrary,
  saveVaultUserLibrary,
} from './lib/durableVault';
import {
  clearOfflineScopeCache,
  deleteOfflineTrack,
  getAllOfflineTracks,
  saveOfflineTrack,
  setOfflineStorageScope,
} from './lib/offlineStorage';
import {
  auth,
  createUserWithEmailAndPassword,
  googleProvider,
  loadUserAccountFromFirestore,
  loadUserLibraryFromFirestore,
  onAuthStateChanged,
  saveUserAccountToFirestore,
  saveUserLibraryToFirestore,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from './lib/firebase';
import {
  getTimeOfDaySlot,
  resolveActiveTimeOfDay,
  TIME_OF_DAY_MAP,
} from './lib/timeOfDay';
import type {
  AppStateData,
  ArtistSummary,
  AuthAccount,
  FeedPersonalizationConfig,
  MoodId,
  NavTab,
  Playlist,
  SongStatus,
  TimeOfDaySlot,
  Track,
  UserProfile,
  UserSettings,
} from './types';

const GUEST_ID_LS_KEY = 'reco-pro-guest-id-v1';
const ACCOUNT_IDS_LS_KEY = 'reco-pro-account-ids-v1';
const ONBOARDING_COMPLETE_LS_KEY = 'reco-pro-onboarding-v1';
const LEGACY_UNSCOPED_LS_KEYS = [
  'reco-pro-history-v1',
  'reco-pro-playlists-v1',
  'reco-pro-song-bio-v1',
  'reco-pro-profile-bio-v1',
  'reco-pro-downloaded-tracks-meta',
  'reco-active-ringtone-id',
];

function scopedLsKey(scope: string, suffix: string): string {
  return `reco-pro:${scope}:${suffix}`;
}

function purgeLegacyUnscopedStorage() {
  try {
    for (const key of LEGACY_UNSCOPED_LS_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

function clearLocalCachesForScope(scope: string) {
  purgeLegacyUnscopedStorage();
  try {
    const prefix = `reco-pro:${scope}:`;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
}

function generateRandomCode(length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  }
  for (let i = 0; i < length; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

function getOrCreateGuestAccountId(): string {
  try {
    const existing = window.localStorage.getItem(GUEST_ID_LS_KEY);
    if (existing && /^RECO-G-[A-Z0-9]{6}$/.test(existing)) {
      return existing;
    }
    const fresh = `RECO-G-${generateRandomCode(6)}`;
    window.localStorage.setItem(GUEST_ID_LS_KEY, fresh);
    return fresh;
  } catch {
    return `RECO-G-${generateRandomCode(6)}`;
  }
}

function rotateGuestAccountId(): string {
  const fresh = `RECO-G-${generateRandomCode(6)}`;
  try {
    window.localStorage.setItem(GUEST_ID_LS_KEY, fresh);
  } catch {
    // ignore
  }
  return fresh;
}

function getOrCreateSignedInAccountId(
  uid: string,
  provider: 'google' | 'password',
  guestIdToAvoid: string
): string {
  const prefix = provider === 'google' ? 'RECO-U-' : 'RECO-P-';
  try {
    const raw = window.localStorage.getItem(ACCOUNT_IDS_LS_KEY);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (map[uid] && map[uid] !== guestIdToAvoid) {
      return map[uid];
    }
    let next = `${prefix}${generateRandomCode(6)}`;
    while (next === guestIdToAvoid) {
      next = `${prefix}${generateRandomCode(6)}`;
    }
    map[uid] = next;
    window.localStorage.setItem(ACCOUNT_IDS_LS_KEY, JSON.stringify(map));
    return next;
  } catch {
    return `${prefix}${generateRandomCode(6)}`;
  }
}

function loadLocalSongBio(scope: string): Track[] {
  try {
    const raw = window.localStorage.getItem(scopedLsKey(scope, 'song-bio'));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Track[]) : [];
  } catch {
    return [];
  }
}

function saveLocalSongBio(scope: string, list: Track[]) {
  try {
    window.localStorage.setItem(scopedLsKey(scope, 'song-bio'), JSON.stringify(list.slice(0, 30)));
  } catch {
    // ignore quota errors
  }
}

function loadLocalSongStatus(scope: string): SongStatus | null {
  try {
    const raw = window.localStorage.getItem(scopedLsKey(scope, 'song-status'));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SongStatus> | null;
    if (!parsed || !parsed.track || !isValidTrackObj(parsed.track)) return null;
    const startSec = Number.isFinite(Number(parsed.startSec)) ? Math.max(0, Math.floor(Number(parsed.startSec))) : 0;
    const endSec = Number.isFinite(Number(parsed.endSec)) ? Math.max(startSec + 5, Math.floor(Number(parsed.endSec))) : startSec + 60;
    return {
      track: parsed.track,
      startSec,
      endSec,
      label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim() : '1-Min Highlight',
      setAt: typeof parsed.setAt === 'string' ? parsed.setAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function saveLocalSongStatus(scope: string, status: SongStatus | null) {
  try {
    const key = scopedLsKey(scope, 'song-status');
    if (!status) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(status));
    }
  } catch {
    // ignore quota errors
  }
}

function mergeTrackListsUnique(primary: Track[], secondary: Track[], limit = 30): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of [...primary, ...secondary]) {
    if (t?.videoId && !seen.has(t.videoId)) {
      seen.add(t.videoId);
      out.push(t);
      if (out.length >= limit) break;
    }
  }
  return out;
}

function loadLocalBio(scope: string): string | null {
  try {
    return window.localStorage.getItem(scopedLsKey(scope, 'bio'));
  } catch {
    return null;
  }
}

function saveLocalBio(scope: string, bio: string) {
  try {
    window.localStorage.setItem(scopedLsKey(scope, 'bio'), bio);
  } catch {
    // ignore
  }
}

interface LocalProfileIdentity {
  name?: string;
  handle?: string;
  avatarUrl?: string;
}

function loadLocalProfileIdentity(scope: string): LocalProfileIdentity | null {
  try {
    const raw = window.localStorage.getItem(scopedLsKey(scope, 'profile-identity'));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalProfileIdentity | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const out: LocalProfileIdentity = {};
    if (typeof parsed.name === 'string' && parsed.name.trim()) {
      out.name = parsed.name.trim().slice(0, 60);
    }
    if (typeof parsed.handle === 'string' && parsed.handle.trim()) {
      out.handle = parsed.handle.trim().slice(0, 40);
    }
    if (typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.trim()) {
      out.avatarUrl = parsed.avatarUrl.trim();
    }
    return Object.keys(out).length > 0 ? out : null;
  } catch {
    return null;
  }
}

function saveLocalProfileIdentity(scope: string, partial: Partial<LocalProfileIdentity>) {
  try {
    const existing = loadLocalProfileIdentity(scope) || {};
    const next: LocalProfileIdentity = { ...existing };
    if (typeof partial.name === 'string') {
      if (partial.name.trim()) next.name = partial.name.trim().slice(0, 60);
      else delete next.name;
    }
    if (typeof partial.handle === 'string') {
      if (partial.handle.trim()) next.handle = partial.handle.trim().slice(0, 40);
      else delete next.handle;
    }
    if (typeof partial.avatarUrl === 'string') {
      if (partial.avatarUrl.trim()) next.avatarUrl = partial.avatarUrl.trim();
      else delete next.avatarUrl;
    }
    if (Object.keys(next).length === 0) {
      window.localStorage.removeItem(scopedLsKey(scope, 'profile-identity'));
    } else {
      window.localStorage.setItem(scopedLsKey(scope, 'profile-identity'), JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
}

function getLocalDayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isValidTrackObj(t: unknown): t is Track {
  return Boolean(t && typeof t === 'object' && typeof (t as Track).videoId === 'string' && (t as Track).videoId);
}

function loadLocalHistory(scope: string): Track[] {
  try {
    const raw = window.localStorage.getItem(scopedLsKey(scope, 'history'));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidTrackObj) : [];
  } catch {
    return [];
  }
}

function saveLocalHistory(scope: string, list: Track[]) {
  try {
    window.localStorage.setItem(
      scopedLsKey(scope, 'history'),
      JSON.stringify(list.filter(isValidTrackObj).slice(0, 500))
    );
  } catch {
    // ignore storage quota errors
  }
}

function mergeHistoryLists(primary: Track[], secondary: Track[]): Track[] {
  const seen = new Set<string>();
  const combined: Track[] = [];
  for (const item of [...primary, ...secondary]) {
    if (!isValidTrackObj(item)) continue;
    const dayKey =
      item.playedDay ||
      (item.playedAt ? getLocalDayKey(new Date(item.playedAt)) : getLocalDayKey());
    const key = `${item.videoId}:${dayKey}`;
    if (!seen.has(key)) {
      seen.add(key);
      combined.push({
        ...item,
        playedDay: dayKey,
        playedAt: item.playedAt || new Date().toISOString(),
      });
    }
  }
  combined.sort((a, b) => {
    const dayCmp = (b.playedDay || '').localeCompare(a.playedDay || '');
    if (dayCmp !== 0) return dayCmp;
    return (b.playedAt || '').localeCompare(a.playedAt || '');
  });
  return combined.slice(0, 500);
}

function loadLocalPlaylists(scope: string): Playlist[] {
  try {
    const raw = window.localStorage.getItem(scopedLsKey(scope, 'playlists'));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p): p is Playlist => Boolean(p && typeof p === 'object' && typeof p.name === 'string'))
      .map((p) => ({ ...p, tracks: Array.isArray(p.tracks) ? p.tracks.filter(isValidTrackObj) : [] }));
  } catch {
    return [];
  }
}

function saveLocalPlaylists(scope: string, list: Playlist[]) {
  try {
    const clean = list
      .filter((p): p is Playlist => Boolean(p && typeof p === 'object' && typeof p.name === 'string'))
      .map((p) => ({ ...p, tracks: Array.isArray(p.tracks) ? p.tracks.filter(isValidTrackObj) : [] }))
      .slice(0, 100);
    window.localStorage.setItem(scopedLsKey(scope, 'playlists'), JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

function mergePlaylists(remote: Playlist[], local: Playlist[]): Playlist[] {
  const byName = new Map<string, Playlist>();
  for (const pl of remote || []) {
    if (!pl || typeof pl.name !== 'string') continue;
    const seen = new Set<string>();
    const cleanTracks = (Array.isArray(pl.tracks) ? pl.tracks : []).filter((t): t is Track => {
      if (!isValidTrackObj(t) || seen.has(t.videoId)) return false;
      seen.add(t.videoId);
      return true;
    });
    byName.set(pl.name.trim().toLowerCase(), { ...pl, tracks: cleanTracks });
  }
  for (const pl of local || []) {
    if (!pl || typeof pl.name !== 'string') continue;
    const key = pl.name.trim().toLowerCase();
    const cleanLocalTracks = (Array.isArray(pl.tracks) ? pl.tracks : []).filter(isValidTrackObj);
    const existing = byName.get(key);
    if (!existing) {
      byName.set(key, { ...pl, tracks: cleanLocalTracks });
    } else {
      const existingIds = new Set(existing.tracks.map((t) => t.videoId));
      const extraTracks = cleanLocalTracks.filter((t) => !existingIds.has(t.videoId));
      if (extraTracks.length > 0) {
        existing.tracks = [...existing.tracks, ...extraTracks].slice(0, 200);
      }
    }
  }
  return Array.from(byName.values());
}

function createSessionSeed(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${crypto.randomUUID()}-${Date.now()}`;
  }
  return `reco-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const DEFAULT_GUEST_PROFILE: UserProfile = {
  name: 'Guest Account',
  handle: '@guest',
  bio: 'Listening in guest mode. Sign in with Google or Password to sync your profile and preferences.',
  preferredMoods: ['chill', 'lofi', 'party'],
  preferredLanguages: ['Hindi', 'Bengali', 'English', 'Punjabi', 'Telugu', 'Marathi'],
};

const DEFAULT_STATE: AppStateData = {
  likedTracks: [],
  savedTracks: [],
  downloadedTracks: [],
  uploadedTracks: [],
  cutoutTracks: [],
  history: [],
  playlists: [],
  songBioTracks: [],
  songStatus: null,
  followedArtists: [],
  comments: {},
  profile: DEFAULT_GUEST_PROFILE,
  settings: {
    autoPlay: true,
    autoAdvance: true,
    defaultVolume: 80,
    startMuted: false,
    theme: 'dark',
    studioPro: false,
    dataSaver: false,
    audioPreset: 'studio',
  },
  signals: {
    searchCounts: {},
    sharedTracks: [],
    artistViews: {},
  },
  personalization: {
    enabled: true,
    searchWeight: 80,
    likeWeight: 90,
    shareWeight: 75,
    saveWeight: 80,
    artistViewWeight: 85,
    discoveryRatio: 30,
    boostedTerms: [],
    timeOfDayEnabled: true,
    timeOfDayMode: 'auto',
  },
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [libraryFocusSection, setLibraryFocusSection] = useState<{
    section: LibrarySection;
    nonce: number;
  } | null>(null);
  const [cutoutBusyVideoId, setCutoutBusyVideoId] = useState<string | null>(null);
  const [cutoutProgress, setCutoutProgress] = useState<number>(0);
  const [cutoutStage, setCutoutStage] = useState<string>('');
  const [appState, setAppState] = useState<AppStateData>(DEFAULT_STATE);
  // Live local clock slot (Morning / Noon / Afternoon / Evening / Night / Late Night)
  const [clockTimeSlot, setClockTimeSlot] = useState<TimeOfDaySlot>(() => getTimeOfDaySlot());
  // Guest-first: starts as null (Guest Account) unless user signs in via Google or Password
  const [guestAccountId, setGuestAccountId] = useState<string>(() => {
    purgeLegacyUnscopedStorage();
    const id = getOrCreateGuestAccountId();
    setApiGuestId(id);
    setOfflineStorageScope(`guest:${id}`);
    setClientCacheScope(`guest:${id}`);
    return id;
  });
  const [authUser, setAuthUser] = useState<AuthAccount | null>(null);
  const [authResolved, setAuthResolved] = useState<boolean>(false);
  const [onboardingDone, setOnboardingDone] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ONBOARDING_COMPLETE_LS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const pendingOnboardingDraftRef = useRef<OnboardingDraftProfile | null>(null);
  const firebaseUserRef = useRef<FirebaseUser | null>(null);
  const guestAccountIdRef = useRef<string>(guestAccountId);
  guestAccountIdRef.current = guestAccountId;
  const authUserRef = useRef<AuthAccount | null>(authUser);
  authUserRef.current = authUser;

  // Unique account isolation key: binds all local caches, IndexedDB, API requests, and feed seeds per session
  const activeScopeKey = authUser ? `user:${authUser.uid}` : `guest:${guestAccountId}`;
  const activeScopeRef = useRef<string>(activeScopeKey);
  activeScopeRef.current = activeScopeKey;

  // Fresh unique seed generated per account session so feed regenerates cleanly & never collides
  const [sessionSeed, setSessionSeed] = useState<string>(
    () => `${activeScopeKey}-${createSessionSeed()}`
  );
  const [feedTracks, setFeedTracks] = useState<Track[]>([]);
  const [feedTitle, setFeedTitle] = useState<string>(
    () => `${TIME_OF_DAY_MAP[getTimeOfDaySlot()].label} Mix · For You`
  );
  const [feedFilter, setFeedFilter] = useState<{
    mood?: string;
    genre?: string;
    language?: string;
    languages?: string[];
  }>({});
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
  const [statusPickerTrack, setStatusPickerTrack] = useState<Track | null>(null);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedSetupOpen, setFeedSetupOpen] = useState(false);
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(() => new Set());
  const [externalPauseSeq, setExternalPauseSeq] = useState(0);
  const [playRequestSeq, setPlayRequestSeq] = useState(0);
  const [miniPlayerVisible, setMiniPlayerVisible] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const appStateRef = useRef<AppStateData>(appState);
  appStateRef.current = appState;

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  }, []);

  const stateHydratedScopeRef = useRef<string | null>(null);

  // Hydrate strictly scoped account state whenever auth resolves or the active user/guest session changes
  useEffect(() => {
    if (!authResolved) return;
    let active = true;
    const scope = activeScopeKey;
    const signedInUser = authUserRef.current;

    // Bind API guest header + IndexedDB offline scope + client cache scope immediately
    setApiGuestId(guestAccountIdRef.current);
    setOfflineStorageScope(scope);
    setClientCacheScope(scope);

    // Immediately reset in-memory UI state so zero tracks/history/playlists leak across sessions
    const derivedHandle = signedInUser
      ? `@${signedInUser.displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'listener'}`
      : DEFAULT_GUEST_PROFILE.handle;
    const baseProfile: UserProfile = signedInUser
      ? {
          ...DEFAULT_GUEST_PROFILE,
          name: signedInUser.displayName,
          handle: derivedHandle,
          bio: 'Listening on RECO Pro.',
        }
      : { ...DEFAULT_GUEST_PROFILE };

    const localHistory = loadLocalHistory(scope);
    const localPlaylists = loadLocalPlaylists(scope);
    const localSongBio = loadLocalSongBio(scope);
    const localSongStatus = loadLocalSongStatus(scope);
    const localBio = loadLocalBio(scope);
    const localIdentity = loadLocalProfileIdentity(scope);
    const vaultLibrary = loadVaultUserLibrary(scope);

    const mergeArtistsUnique = (
      primary: ArtistSummary[],
      secondary: ArtistSummary[],
      maxItems = 150
    ): ArtistSummary[] => {
      const seen = new Set<string>();
      const out: ArtistSummary[] = [];
      for (const a of [...primary, ...secondary]) {
        if (!a?.name) continue;
        const key = a.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(a);
        if (out.length >= maxItems) break;
      }
      return out;
    };

    const initialLiked = vaultLibrary?.likedTracks || [];
    const initialSaved = vaultLibrary?.savedTracks || [];
    const initialFollowed = vaultLibrary?.followedArtists || [];
    const initialHistory = mergeHistoryLists(localHistory, vaultLibrary?.history || []);
    const initialPlaylists = mergePlaylists(localPlaylists, vaultLibrary?.playlists || []);
    const initialSongBio = mergeTrackListsUnique(localSongBio, vaultLibrary?.songBioTracks || [], 30);
    const initialSongStatus = localSongStatus || vaultLibrary?.songStatus || null;

    // If the user just signed in with Gmail from the first-launch screen with a custom name/photo, apply it now
    let onboardingOverlay: Partial<UserProfile> | null = null;
    if (signedInUser && pendingOnboardingDraftRef.current) {
      const draft = pendingOnboardingDraftRef.current;
      pendingOnboardingDraftRef.current = null;
      const patch: Partial<UserProfile> = {};
      if (draft.name) {
        patch.name = draft.name;
        patch.handle = draft.handle;
      }
      if (draft.avatarUrl) {
        patch.avatarUrl = draft.avatarUrl;
      }
      if (Object.keys(patch).length > 0) {
        onboardingOverlay = patch;
        saveLocalProfileIdentity(scope, patch);
        void updateProfileSettingsApi({ profile: patch }).catch(() => null);
      }
    }

    setAppState({
      ...DEFAULT_STATE,
      likedTracks: initialLiked,
      savedTracks: initialSaved,
      followedArtists: initialFollowed,
      history: initialHistory,
      playlists: initialPlaylists,
      songBioTracks: initialSongBio,
      songStatus: initialSongStatus,
      profile: {
        ...baseProfile,
        ...(localIdentity || {}),
        ...(onboardingOverlay || {}),
        ...(localBio !== null ? { bio: localBio } : {}),
      },
      personalization: {
        ...DEFAULT_STATE.personalization,
        ...(vaultLibrary?.personalization || {}),
      },
    });

    // Reset transient feed/search/overlay UI and trigger a fresh account-bound feed
    setFeedTracks([]);
    setFeedLoading(true);
    setActiveIndex(0);
    setFeedFilter({});
    setActiveSearchTerm(null);
    setSearchQuery('');
    setSearchTracks([]);
    setFocusedArtistName(null);
    setCommentsTrack(null);
    setShareTrack(null);
    setStatusPickerTrack(null);
    setPlaylistTrack(null);
    setSessionSeed(`${scope}-${createSessionSeed()}`);

    const offlinePromise = getAllOfflineTracks(scope).catch(() => [] as Track[]);
    const fbUser =
      firebaseUserRef.current &&
      firebaseUserRef.current.emailVerified &&
      scope === `user:${firebaseUserRef.current.uid}`
        ? firebaseUserRef.current
        : null;
    const cloudLibraryPromise = fbUser
      ? loadUserLibraryFromFirestore(fbUser).catch(() => null)
      : Promise.resolve(null);

    offlinePromise.then((localOffline) => {
      if (!active || activeScopeRef.current !== scope) return;
      if (localOffline.length > 0) {
        setAppState((prev) => ({
          ...prev,
          downloadedTracks: localOffline,
        }));
      }
    });

    Promise.all([offlinePromise, fetchAppState().catch(() => null), cloudLibraryPromise]).then(
      ([localOffline, data, cloudLibrary]) => {
        if (!active || activeScopeRef.current !== scope) return;
        const latestVault = loadVaultUserLibrary(scope);
        const remote = data || ({} as Partial<AppStateData>);

        const localMap = new Map(localOffline.map((t) => [t.videoId, t]));
        const mergedDownloads: Track[] = [...localOffline];
        for (const remoteTrack of remote.downloadedTracks || []) {
          if (!localMap.has(remoteTrack.videoId)) {
            mergedDownloads.push(remoteTrack);
          }
        }

        const mergedLiked = mergeTrackListsUnique(
          remote.likedTracks || [],
          mergeTrackListsUnique(latestVault?.likedTracks || [], cloudLibrary?.likedTracks || [], 300),
          300
        );
        const mergedSaved = mergeTrackListsUnique(
          remote.savedTracks || [],
          mergeTrackListsUnique(latestVault?.savedTracks || [], cloudLibrary?.savedTracks || [], 300),
          300
        );
        const mergedFollowed = mergeArtistsUnique(
          remote.followedArtists || [],
          mergeArtistsUnique(
            latestVault?.followedArtists || [],
            cloudLibrary?.followedArtists || [],
            150
          ),
          150
        );
        const mergedHistory = mergeHistoryLists(
          remote.history || [],
          mergeHistoryLists(
            loadLocalHistory(scope),
            mergeHistoryLists(latestVault?.history || [], cloudLibrary?.history || [])
          )
        );
        const mergedPlaylists = mergePlaylists(
          remote.playlists || [],
          mergePlaylists(
            loadLocalPlaylists(scope),
            mergePlaylists(latestVault?.playlists || [], cloudLibrary?.playlists || [])
          )
        );
        const mergedSongBio = mergeTrackListsUnique(
          remote.songBioTracks || [],
          mergeTrackListsUnique(
            loadLocalSongBio(scope),
            mergeTrackListsUnique(
              latestVault?.songBioTracks || [],
              cloudLibrary?.songBioTracks || [],
              30
            ),
            30
          ),
          30
        );
        const resolvedSongStatus =
          remote.songStatus ||
          loadLocalSongStatus(scope) ||
          latestVault?.songStatus ||
          cloudLibrary?.songStatus ||
          null;
        const storedBio = loadLocalBio(scope);
        const mergedPersonalization: FeedPersonalizationConfig = {
          ...DEFAULT_STATE.personalization,
          ...(latestVault?.personalization || {}),
          ...(remote.personalization || {}),
          boostedTerms: Array.from(
            new Set([
              ...(remote.personalization?.boostedTerms || []),
              ...(latestVault?.personalization?.boostedTerms || []),
            ])
          ).slice(0, 20),
        };

        saveLocalHistory(scope, mergedHistory);
        saveLocalPlaylists(scope, mergedPlaylists);
        saveLocalSongBio(scope, mergedSongBio);
        saveLocalSongStatus(scope, resolvedSongStatus);
        saveVaultUserLibrary(scope, {
          likedTracks: mergedLiked,
          savedTracks: mergedSaved,
          followedArtists: mergedFollowed,
          playlists: mergedPlaylists,
          history: mergedHistory,
          songBioTracks: mergedSongBio,
          songStatus: resolvedSongStatus,
          personalization: mergedPersonalization,
        });

        const resolvedRemoteProfile: Partial<UserProfile> = remote.profile || {};
        const storedIdentity = loadLocalProfileIdentity(scope);
        const shouldUseSignedInName =
          Boolean(signedInUser) &&
          !storedIdentity?.name &&
          !onboardingOverlay?.name &&
          (!resolvedRemoteProfile.name || resolvedRemoteProfile.name === DEFAULT_GUEST_PROFILE.name);

        const resolvedProfile: UserProfile = {
          ...baseProfile,
          ...resolvedRemoteProfile,
          ...(shouldUseSignedInName
            ? { name: signedInUser!.displayName, handle: derivedHandle }
            : {}),
          ...(storedIdentity || {}),
          ...(onboardingOverlay || {}),
          ...(storedBio !== null ? { bio: storedBio } : {}),
        };

        setAppState((prev) => ({
          ...DEFAULT_STATE,
          ...remote,
          likedTracks: mergedLiked,
          savedTracks: mergedSaved,
          followedArtists: mergedFollowed,
          downloadedTracks: mergedDownloads,
          history: mergedHistory,
          playlists: mergedPlaylists,
          songBioTracks: mergedSongBio,
          songStatus: resolvedSongStatus,
          profile: resolvedProfile,
          settings: {
            ...DEFAULT_STATE.settings,
            ...(prev.settings || {}),
            ...(remote.settings || {}),
            autoPlay: true,
          },
          signals: {
            ...DEFAULT_STATE.signals,
            ...(remote.signals || {}),
          },
          personalization: mergedPersonalization,
        }));

        stateHydratedScopeRef.current = scope;

        // If the backend container restarted/re-published and is missing any preserved user data, re-hydrate it automatically
        if (data) {
          const serverMissingData =
            mergedLiked.length > (data.likedTracks?.length || 0) ||
            mergedSaved.length > (data.savedTracks?.length || 0) ||
            mergedFollowed.length > (data.followedArtists?.length || 0) ||
            mergedPlaylists.length > (data.playlists?.length || 0) ||
            mergedHistory.length > (data.history?.length || 0) ||
            mergedSongBio.length > (data.songBioTracks?.length || 0) ||
            Boolean(resolvedSongStatus && !data.songStatus) ||
            Boolean(
              storedIdentity?.name &&
                (!data.profile?.name || data.profile.name === DEFAULT_GUEST_PROFILE.name)
            ) ||
            Boolean(storedIdentity?.avatarUrl && !data.profile?.avatarUrl);

          if (serverMissingData) {
            void restoreAccountStateApi({
              likedTracks: mergedLiked,
              savedTracks: mergedSaved,
              followedArtists: mergedFollowed,
              playlists: mergedPlaylists,
              history: mergedHistory,
              songBioTracks: mergedSongBio,
              songStatus: resolvedSongStatus,
              profile: resolvedProfile,
              personalization: mergedPersonalization,
            }).catch(() => null);
          }
        }
      }
    );

    return () => {
      active = false;
    };
  }, [authResolved, activeScopeKey]);

  // Debounced durable backup of user library, likes, saves, followed artists, playlists, history & status
  // to both Local Durable Vault and Firestore Cloud Vault (for verified Gmail accounts).
  useEffect(() => {
    if (!authResolved) return;
    const scope = activeScopeKey;
    if (stateHydratedScopeRef.current !== scope) return;

    const timer = window.setTimeout(() => {
      if (activeScopeRef.current !== scope) return;
      const snapshot = {
        likedTracks: appStateRef.current.likedTracks,
        savedTracks: appStateRef.current.savedTracks,
        followedArtists: appStateRef.current.followedArtists,
        playlists: appStateRef.current.playlists,
        history: appStateRef.current.history,
        songBioTracks: appStateRef.current.songBioTracks,
        songStatus: appStateRef.current.songStatus,
        personalization: appStateRef.current.personalization,
      };
      saveVaultUserLibrary(scope, snapshot);

      const fbUser = firebaseUserRef.current;
      if (fbUser && fbUser.emailVerified && scope === `user:${fbUser.uid}`) {
        void saveUserLibraryToFirestore(fbUser, snapshot).catch(() => null);
      }
    }, 1800);

    return () => window.clearTimeout(timer);
  }, [
    authResolved,
    activeScopeKey,
    appState.likedTracks,
    appState.savedTracks,
    appState.followedArtists,
    appState.playlists,
    appState.history,
    appState.songBioTracks,
    appState.songStatus,
    appState.personalization,
  ]);

  // Sync Firebase Auth state (Google & Firebase Password accounts) & hydrate Firestore user profile
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      firebaseUserRef.current = fbUser;
      if (!fbUser) {
        setFirebaseTokenProvider(null);
        setAuthUser((prev) =>
          prev?.provider === 'password' && prev.uid.startsWith('pwd-') ? prev : null
        );
        setAuthResolved(true);
        return;
      }

      // Bind live Firebase ID token provider BEFORE triggering any state/feed fetches
      setFirebaseTokenProvider(() =>
        firebaseUserRef.current ? firebaseUserRef.current.getIdToken() : Promise.resolve(null)
      );
      try {
        await fbUser.getIdToken();
      } catch {
        // Proceed even if offline; cached session still binds to fbUser.uid
      }
      if (firebaseUserRef.current?.uid !== fbUser.uid) return;

      const isGoogle = fbUser.providerData.some((p) => p.providerId === 'google.com');
      const provider: 'google' | 'password' = isGoogle ? 'google' : 'password';
      const account: AuthAccount = {
        uid: fbUser.uid,
        accountId: getOrCreateSignedInAccountId(fbUser.uid, provider, guestAccountIdRef.current),
        email: fbUser.email || '',
        displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'RECO Listener',
        photoURL: fbUser.photoURL || undefined,
        provider,
        emailVerified: fbUser.emailVerified,
      };
      setOfflineStorageScope(`user:${fbUser.uid}`);
      setAuthUser(account);
      try {
        window.localStorage.setItem(ONBOARDING_COMPLETE_LS_KEY, '1');
      } catch {
        // ignore
      }
      setOnboardingDone(true);
      setAuthResolved(true);

      try {
        const cloudDoc = await loadUserAccountFromFirestore(fbUser.uid);
        if (firebaseUserRef.current?.uid !== fbUser.uid) return;
        const derivedHandle = `@${account.displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'listener'}`;
        if (cloudDoc) {
          const validMoods = new Set<MoodId>([
            'chill',
            'romantic',
            'workout',
            'lofi',
            'party',
            'roadtrip',
            'monsoon',
            'sad',
            'focus',
            'latenight',
            'feelgood',
            'retro',
            'acoustic',
            'devotional',
          ]);
          const localUserIdentity = loadLocalProfileIdentity(`user:${fbUser.uid}`);
          const syncedProfile: UserProfile = {
            name: localUserIdentity?.name || cloudDoc.displayName || account.displayName,
            handle: localUserIdentity?.handle || cloudDoc.handle || derivedHandle,
            bio: cloudDoc.bio || 'Listening on RECO Pro.',
            ...(localUserIdentity?.avatarUrl ? { avatarUrl: localUserIdentity.avatarUrl } : {}),
            preferredMoods: (cloudDoc.preferredMoods || []).filter((m): m is MoodId =>
              validMoods.has(m as MoodId)
            ),
            preferredLanguages:
              cloudDoc.preferredLanguages || DEFAULT_GUEST_PROFILE.preferredLanguages,
          };
          const syncedSettings: UserSettings = {
            autoPlay: true,
            autoAdvance: Boolean(cloudDoc.autoAdvance),
            defaultVolume: cloudDoc.defaultVolume ?? 80,
            startMuted: Boolean(cloudDoc.startMuted),
            theme: cloudDoc.theme === 'light' ? 'light' : 'dark',
            studioPro: Boolean(cloudDoc.studioPro),
            dataSaver: Boolean(cloudDoc.dataSaver),
            audioPreset: cloudDoc.audioPreset || 'studio',
          };
          setAppState((prev) => ({
            ...prev,
            profile: {
              ...syncedProfile,
              ...(prev.profile.avatarUrl && !syncedProfile.avatarUrl
                ? { avatarUrl: prev.profile.avatarUrl }
                : {}),
            },
            settings: syncedSettings,
          }));
        } else {
          const nextProfile: UserProfile = {
            ...DEFAULT_GUEST_PROFILE,
            name: account.displayName,
            handle: derivedHandle,
            bio: 'Listening on RECO Pro.',
          };
          setAppState((prev) => ({ ...prev, profile: nextProfile }));
          await saveUserAccountToFirestore(fbUser, nextProfile, DEFAULT_STATE.settings);
        }
      } catch {
        // Non-fatal: keep isolated account state operational
      }
    });

    return () => unsubscribe();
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

  // Watch local clock every 60s so songs automatically shift as Morning -> Noon -> Afternoon -> Evening -> Night -> Late Night changes
  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = getTimeOfDaySlot();
      setClockTimeSlot((prev) => {
        if (prev !== current) {
          if (
            appStateRef.current.personalization.timeOfDayEnabled &&
            appStateRef.current.personalization.timeOfDayMode === 'auto'
          ) {
            setSessionSeed(createSessionSeed());
            notify(`Switched to ${TIME_OF_DAY_MAP[current].label} Mix`);
          }
          return current;
        }
        return prev;
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [notify]);

  const effectiveTimeOfDay: TimeOfDaySlot | undefined = appState.personalization.timeOfDayEnabled
    ? appState.personalization.timeOfDayMode === 'auto'
      ? clockTimeSlot
      : appState.personalization.timeOfDayMode
    : undefined;

  // Load initial vertical feed whenever auth is ready and sessionSeed or feedFilter changes
  useEffect(() => {
    if (!authResolved) return;
    let active = true;
    const scopeAtFetch = activeScopeRef.current;
    setFeedLoading(true);
    setActiveIndex(0);

    // Check if URL has a shared ?v=videoId deep link on first launch
    const urlVideoId = new URLSearchParams(window.location.search).get('v');

    fetchFeed({
      seed: sessionSeed,
      mood: feedFilter.mood,
      genre: feedFilter.genre,
      language: feedFilter.language,
      languages: feedFilter.languages,
      timeOfDay: effectiveTimeOfDay,
      limit: 12,
    })
      .then((res) => {
        if (!active || activeScopeRef.current !== scopeAtFetch) return;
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
        if (
          !feedFilter.mood &&
          !feedFilter.genre &&
          !feedFilter.language &&
          (!feedFilter.languages || feedFilter.languages.length === 0)
        ) {
          setFeedTitle(res.queryLabel || 'Viral Full Tracks · For You');
        }
      })
      .catch(() => {
        if (!active || activeScopeRef.current !== scopeAtFetch) return;
        const offlineFallback = appStateRef.current.downloadedTracks;
        if (offlineFallback.length > 0) {
          setFeedTracks(offlineFallback.map((t) => ({ ...t, preferOfflineAudio: true })));
          setFeedTitle('Offline Downloads · RECO Pro');
          notify('Offline mode · Playing from RECO Pro Downloads');
        } else {
          notify('Could not reach music feed. Try regenerating.');
        }
      })
      .finally(() => {
        if (active && activeScopeRef.current === scopeAtFetch) setFeedLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authResolved, sessionSeed, feedFilter, effectiveTimeOfDay, notify]);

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
        languages: feedFilter.languages,
        timeOfDay: effectiveTimeOfDay,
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
  }, [feedLoadingMore, feedLoading, feedTracks, sessionSeed, feedFilter, effectiveTimeOfDay]);

  const handleRegenerateSession = useCallback(() => {
    const p = appStateRef.current.personalization;
    const slot = resolveActiveTimeOfDay(p.timeOfDayMode);
    const todLabel = TIME_OF_DAY_MAP[slot].label;
    setFeedFilter({});
    setFeedTitle(
      p.timeOfDayEnabled
        ? p.enabled
          ? `${todLabel} Mix · For You`
          : `${todLabel} Mix`
        : p.enabled
          ? 'For You · Personalized Mix'
          : 'Hindi, Bengali, English, Punjabi, Telugu & More'
    );
    setSessionSeed(createSessionSeed());
    setActiveSearchTerm(null);
    setActiveTab('home');
    notify(
      p.timeOfDayEnabled
        ? `Refreshed ${todLabel} Mix`
        : p.enabled
          ? 'Refreshed your personalized Home feed'
          : 'Generated a fresh multi-language mix'
    );
  }, [notify]);

  // Play any selected track or collection directly inside the Home Vertical Feed (starts audio immediately)
  const handlePlayTrackInFeed = useCallback(
    (tracks: Track[], startIndex: number, title: string) => {
      if (tracks.length === 0) return;
      const reordered = [...tracks.slice(startIndex), ...tracks.slice(0, startIndex)];
      setFeedTracks(reordered);
      setFeedTitle(title);
      setActiveIndex(0);
      setActiveSearchTerm(null);
      setActiveTab('home');
      setPlayRequestSeq((n) => n + 1);
    },
    []
  );

  // Play downloaded tracks directly from RECO Pro IndexedDB storage (works completely offline)
  const handlePlayOfflineTrack = useCallback(
    (tracks: Track[], startIndex: number, title: string) => {
      if (tracks.length === 0) return;
      const offlineList = tracks.map((t) => ({ ...t, preferOfflineAudio: true }));
      handlePlayTrackInFeed(offlineList, startIndex, title);
    },
    [handlePlayTrackInFeed]
  );

  const handlePausePlayback = useCallback(() => {
    setExternalPauseSeq((n) => n + 1);
  }, []);

  const handleLaunchMoodFeed = useCallback(
    (mood: MoodId, label: string, languages?: string[]) => {
      setFeedTitle(
        languages && languages.length > 0 ? `${label} · Filtered` : label
      );
      setFeedFilter({
        mood,
        ...(languages && languages.length > 0 ? { languages } : {}),
      });
      setSessionSeed(createSessionSeed());
      setActiveSearchTerm(null);
      setActiveTab('home');
    },
    []
  );

  const handleLaunchGenreFeed = useCallback((genre: string, languages?: string[]) => {
    setFeedTitle(
      languages && languages.length > 0 ? `${genre} Radio · Filtered` : `${genre} Radio`
    );
    setFeedFilter({
      genre,
      ...(languages && languages.length > 0 ? { languages } : {}),
    });
    setSessionSeed(createSessionSeed());
    setActiveSearchTerm(null);
    setActiveTab('home');
  }, []);

  const handleLaunchLanguageFeed = useCallback((languageId: string, displayLabel: string) => {
    setFeedTitle(`${displayLabel} Music`);
    setFeedFilter({ language: languageId });
    setSessionSeed(createSessionSeed());
    setActiveSearchTerm(null);
    setActiveTab('home');
  }, []);

  // Global Header Search handler (also updates local search signal count)
  const handleSearchSubmit = useCallback(
    async (query: string) => {
      const normalized = query.trim().toLowerCase();
      setActiveSearchTerm(query);
      setSearchLoading(true);
      if (normalized.length >= 2) {
        setAppState((prev) => ({
          ...prev,
          signals: {
            ...prev.signals,
            searchCounts: {
              ...prev.signals.searchCounts,
              [normalized]: (prev.signals.searchCounts[normalized] || 0) + 1,
            },
          },
        }));
      }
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

  const handleSongRecognized = useCallback((query: string, tracks: Track[]) => {
    const normalized = query.trim().toLowerCase();
    setSearchQuery(query);
    setActiveSearchTerm(query);
    setSearchTracks(tracks);
    setSearchLoading(false);
    if (normalized.length >= 2) {
      setAppState((prev) => ({
        ...prev,
        signals: {
          ...prev.signals,
          searchCounts: {
            ...prev.signals.searchCounts,
            [normalized]: (prev.signals.searchCounts[normalized] || 0) + 1,
          },
        },
      }));
    }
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
  const downloadedIds = useMemo(
    () => new Set(appState.downloadedTracks.map((t) => t.videoId)),
    [appState.downloadedTracks]
  );
  const songBioIds = useMemo(
    () => new Set(appState.songBioTracks.map((t) => t.videoId)),
    [appState.songBioTracks]
  );
  const suggestedSongsForBio = useMemo(
    () => mergeTrackListsUnique([...feedTracks, ...appState.likedTracks], appState.history, 40),
    [feedTracks, appState.likedTracks, appState.history]
  );

  const handleToggleSongBio = useCallback(
    async (track: Track) => {
      const scope = activeScopeRef.current;
      const exists = appStateRef.current.songBioTracks.some((t) => t.videoId === track.videoId);
      const optimistic = exists
        ? appStateRef.current.songBioTracks.filter((t) => t.videoId !== track.videoId)
        : [track, ...appStateRef.current.songBioTracks].slice(0, 30);

      saveLocalSongBio(scope, optimistic);
      setAppState((prev) => ({
        ...prev,
        songBioTracks: optimistic,
      }));

      try {
        const res = await updateSongBioTrackApi(track, exists ? 'remove' : 'add');
        if (activeScopeRef.current !== scope) return;
        saveLocalSongBio(scope, res.songBioTracks);
        setAppState((prev) => ({
          ...prev,
          songBioTracks: res.songBioTracks,
        }));
      } catch {
        // Keep optimistic localStorage Song Bio cleanly
      }

      notify(
        exists
          ? `Removed "${track.title}" from Song Bio`
          : `Added "${track.title}" to your Song Bio`
      );
    },
    [notify]
  );

  const handleSetSongStatus = useCallback(
    async (payload: { track: Track; startSec: number; endSec: number; label: string }) => {
      const scope = activeScopeRef.current;
      const optimistic: SongStatus = {
        ...payload,
        setAt: new Date().toISOString(),
      };
      saveLocalSongStatus(scope, optimistic);
      setAppState((prev) => ({
        ...prev,
        songStatus: optimistic,
      }));
      try {
        const res = await setSongStatusApi(payload);
        if (activeScopeRef.current !== scope) return;
        saveLocalSongStatus(scope, res.songStatus);
        setAppState((prev) => ({
          ...prev,
          songStatus: res.songStatus,
        }));
      } catch {
        // Optimistic scoped status remains saved cleanly
      }
      notify(
        `Status set: "${payload.track.title}" (${formatClipTime(payload.startSec)}–${formatClipTime(payload.endSec)})`
      );
    },
    [notify]
  );

  const handleClearSongStatus = useCallback(async () => {
    const scope = activeScopeRef.current;
    saveLocalSongStatus(scope, null);
    setAppState((prev) => ({
      ...prev,
      songStatus: null,
    }));
    try {
      await clearSongStatusApi();
    } catch {
      // keep cleared locally
    }
    notify('Profile status song removed');
  }, [notify]);

  // Pause any other playing music when visiting Profile with a status song set
  useEffect(() => {
    if (activeTab === 'profile' && appState.songStatus) {
      setExternalPauseSeq((n) => n + 1);
    }
  }, [activeTab, appState.songStatus]);

  // Download a song and store its audio + artwork inside RECO Pro (IndexedDB) for offline listening
  const handleDownloadTrack = useCallback(
    async (track: Track) => {
      if (downloadingIds.has(track.videoId)) return;
      const existing = appStateRef.current.downloadedTracks.find((t) => t.videoId === track.videoId);
      if (existing?.offlineReady) {
        notify('Already stored in Library · Downloads for offline listening');
        return;
      }

      setDownloadingIds((prev) => {
        const next = new Set(prev);
        next.add(track.videoId);
        return next;
      });
      notify(`Downloading "${track.title}" to RECO Pro…`);

      try {
        const [audioRes, artworkBlob] = await Promise.all([
          fetchOfflineAudioForTrack(track),
          fetchOfflineArtworkBlob(track.videoId),
        ]);

        if (!audioRes || audioRes.blob.size === 0) {
          throw new Error('Offline audio stream is not available for this track right now.');
        }

        const stored = await saveOfflineTrack({
          videoId: track.videoId,
          track,
          audioBlob: audioRes.blob,
          audioMime: audioRes.mime,
          artworkBlob: artworkBlob || undefined,
          downloadedAt: new Date().toISOString(),
          audioSizeBytes: audioRes.blob.size,
          isFullAudio: audioRes.isFullAudio,
        });

        const freshLocal = await getAllOfflineTracks();
        setAppState((prev) => ({
          ...prev,
          downloadedTracks:
            freshLocal.length > 0
              ? freshLocal
              : [stored, ...prev.downloadedTracks.filter((t) => t.videoId !== stored.videoId)],
        }));

        syncDownloadTrackApi(stored, 'add').catch(() => {
          // Non-fatal if offline; IndexedDB copy is authoritative
        });

        notify(`Saved "${track.title}" to Library · Downloads (offline ready)`);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not download audio right now.');
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.videoId);
          return next;
        });
      }
    },
    [downloadingIds, notify]
  );

  const handleRemoveDownload = useCallback(
    async (track: Track) => {
      await deleteOfflineTrack(track.videoId);
      setAppState((prev) => ({
        ...prev,
        downloadedTracks: prev.downloadedTracks.filter((t) => t.videoId !== track.videoId),
      }));
      syncDownloadTrackApi(track, 'remove').catch(() => {
        // non-fatal if offline
      });
      notify(`Removed "${track.title}" from Downloads`);
    },
    [notify]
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
    const scope = activeScopeRef.current;
    const now = new Date();
    const playedAt = now.toISOString();
    const playedDay = getLocalDayKey(now);
    const stampedTrack: Track = { ...track, playedAt, playedDay };

    // Immediately record locally grouped by calendar day (scoped per account)
    setAppState((prev) => {
      const nextHistory = mergeHistoryLists([stampedTrack], prev.history);
      saveLocalHistory(scope, nextHistory);
      return {
        ...prev,
        history: nextHistory,
      };
    });

    try {
      const res = await recordHistory(stampedTrack, playedAt, playedDay);
      if (activeScopeRef.current !== scope) return;
      setAppState((prev) => {
        const merged = mergeHistoryLists(res.history || [], prev.history);
        saveLocalHistory(scope, merged);
        return {
          ...prev,
          history: merged,
          signals: res.signals || prev.signals,
        };
      });
    } catch {
      // Local day-grouped history is already saved cleanly
    }
  }, []);

  const handleTrackShared = useCallback(async (track: Track) => {
    try {
      const res = await recordShareSignalApi(track);
      setAppState((prev) => ({ ...prev, signals: res.signals }));
    } catch {
      // non-fatal
    }
  }, []);

  const handleArtistViewed = useCallback(async (artistName: string) => {
    try {
      const res = await recordArtistViewSignalApi(artistName);
      setAppState((prev) => ({ ...prev, signals: res.signals }));
    } catch {
      // non-fatal
    }
  }, []);

  const handleUpdatePersonalization = useCallback(
    async (partial: Partial<FeedPersonalizationConfig>) => {
      setAppState((prev) => ({
        ...prev,
        personalization: { ...prev.personalization, ...partial },
      }));
      try {
        const res = await updatePersonalizationApi(partial);
        setAppState((prev) => ({ ...prev, personalization: res.personalization }));
        if (partial.timeOfDayMode !== undefined || partial.timeOfDayEnabled !== undefined) {
          setSessionSeed(createSessionSeed());
        }
      } catch {
        notify('Could not save feed setup');
      }
    },
    [notify]
  );

  const handleResetSignals = useCallback(async () => {
    try {
      const res = await resetSignalsApi();
      setAppState((prev) => ({ ...prev, signals: res.signals }));
      notify('Listening signals cleared');
    } catch {
      notify('Could not reset signals');
    }
  }, [notify]);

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
      const scope = activeScopeRef.current;
      const cleanName = name.trim();
      if (!cleanName) return;

      // Check if a playlist with this exact name already exists (case-insensitive)
      const existing = appStateRef.current.playlists.find(
        (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
      );

      if (existing) {
        if (initialTrack) {
          const alreadyIn = existing.tracks.some((t) => t.videoId === initialTrack.videoId);
          const optimistic = appStateRef.current.playlists.map((p) =>
            p.id === existing.id
              ? {
                  ...p,
                  tracks: alreadyIn ? p.tracks : [initialTrack, ...p.tracks].slice(0, 200),
                }
              : p
          );
          saveLocalPlaylists(scope, optimistic);
          setAppState((prev) => ({ ...prev, playlists: optimistic }));
          try {
            const res = await createPlaylistApi(cleanName, description, initialTrack);
            if (activeScopeRef.current !== scope) return;
            const merged = mergePlaylists(res.playlists, optimistic);
            saveLocalPlaylists(scope, merged);
            setAppState((prev) => ({ ...prev, playlists: merged }));
          } catch {
            // Keep optimistic localStorage playlist safely
          }
          notify(alreadyIn ? `Already in "${existing.name}"` : `Added to "${existing.name}"`);
        } else {
          notify(`Playlist "${existing.name}" already exists`);
        }
        return;
      }

      // Optimistically create new playlist locally first so it works instantaneously even offline
      const localPl: Playlist = {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        description: description || 'Custom RECO Pro playlist.',
        tracks: initialTrack ? [initialTrack] : [],
        createdAt: new Date().toISOString(),
      };
      const optimisticList = [localPl, ...appStateRef.current.playlists].slice(0, 100);
      saveLocalPlaylists(scope, optimisticList);
      setAppState((prev) => ({ ...prev, playlists: optimisticList }));

      try {
        const res = await createPlaylistApi(cleanName, description, initialTrack);
        if (activeScopeRef.current !== scope) return;
        const merged = mergePlaylists(
          res.playlists,
          loadLocalPlaylists(scope).filter((p) => p.id !== localPl.id)
        );
        saveLocalPlaylists(scope, merged);
        setAppState((prev) => ({ ...prev, playlists: merged }));
      } catch {
        // Optimistic local playlist stays persisted in localStorage
      }
      notify(
        initialTrack
          ? `Saved to new playlist "${cleanName}"`
          : `Created playlist "${cleanName}"`
      );
    },
    [notify]
  );

  const handleAddToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      const scope = activeScopeRef.current;
      const target = appStateRef.current.playlists.find((p) => p.id === playlistId);
      if (!target) return;

      const alreadyIn = target.tracks.some((t) => t.videoId === track.videoId);
      const optimistic = appStateRef.current.playlists.map((p) =>
        p.id === playlistId
          ? {
              ...p,
              tracks: alreadyIn ? p.tracks : [track, ...p.tracks].slice(0, 200),
            }
          : p
      );
      saveLocalPlaylists(scope, optimistic);
      setAppState((prev) => ({ ...prev, playlists: optimistic }));

      try {
        const res = await updatePlaylistTrackApi(playlistId, track, 'add');
        if (activeScopeRef.current !== scope) return;
        const merged = mergePlaylists(res.playlists, optimistic);
        saveLocalPlaylists(scope, merged);
        setAppState((prev) => ({ ...prev, playlists: merged }));
      } catch {
        // If this playlist wasn't on the server yet (e.g. created offline), sync by name cleanly
        try {
          const synced = await createPlaylistApi(target.name, target.description, track);
          if (activeScopeRef.current !== scope) return;
          const merged = mergePlaylists(synced.playlists, optimistic.filter((p) => p.id !== playlistId));
          saveLocalPlaylists(scope, merged);
          setAppState((prev) => ({ ...prev, playlists: merged }));
        } catch {
          // Keep optimistic localStorage update
        }
      }
      notify(alreadyIn ? `Already in "${target.name}"` : `Added to "${target.name}"`);
    },
    [notify]
  );

  const handleRemoveFromPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      const scope = activeScopeRef.current;
      const optimistic = appStateRef.current.playlists.map((p) =>
        p.id === playlistId
          ? { ...p, tracks: p.tracks.filter((t) => t.videoId !== track.videoId) }
          : p
      );
      saveLocalPlaylists(scope, optimistic);
      setAppState((prev) => ({ ...prev, playlists: optimistic }));
      try {
        const res = await updatePlaylistTrackApi(playlistId, track, 'remove');
        if (activeScopeRef.current !== scope) return;
        saveLocalPlaylists(scope, res.playlists);
        setAppState((prev) => ({ ...prev, playlists: res.playlists }));
      } catch {
        // keep optimistic local update
      }
      notify('Removed from playlist');
    },
    [notify]
  );

  const handleDeletePlaylist = useCallback(
    async (playlistId: string) => {
      const scope = activeScopeRef.current;
      const optimistic = appStateRef.current.playlists.filter((p) => p.id !== playlistId);
      saveLocalPlaylists(scope, optimistic);
      setAppState((prev) => ({ ...prev, playlists: optimistic }));
      try {
        const res = await deletePlaylistApi(playlistId);
        if (activeScopeRef.current !== scope) return;
        saveLocalPlaylists(scope, res.playlists);
        setAppState((prev) => ({ ...prev, playlists: res.playlists }));
      } catch {
        // keep optimistic local deletion
      }
      notify('Playlist deleted');
    },
    [notify]
  );

  const handleClearHistory = useCallback(async () => {
    const scope = activeScopeRef.current;
    saveLocalHistory(scope, []);
    setAppState((prev) => ({ ...prev, history: [] }));
    try {
      await clearHistoryApi();
    } catch {
      // keep cleared locally
    }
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

  const handleCutoutMusic = useCallback(
    async (track: Track) => {
      if (cutoutBusyVideoId) return;
      const durationSec = parseTrackDurationSeconds(track.duration);
      if (durationSec !== null && durationSec > MAX_CUTOUT_DURATION_SECONDS) {
        notify(
          `Skipped Cutout Music: "${track.title}" (${track.duration}) exceeds the 5-minute limit.`
        );
        return;
      }

      setCutoutBusyVideoId(track.videoId);
      setCutoutProgress(5);
      setCutoutStage('Fetching full-length stereo audio…');
      notify(`Isolating full-track instrumental from "${track.title}"…`);
      try {
        const res = await createCutoutMusicApi(track, (progress, stage) => {
          setCutoutProgress(progress);
          setCutoutStage(stage);
        });
        if (res.skipped) {
          notify(res.message);
          return;
        }
        setAppState((prev) => ({ ...prev, cutoutTracks: res.cutoutTracks }));
        notify(`Saved "${res.track.title}" to Library · Cutout Music`);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Could not isolate instrumental music for this song.';
        notify(msg);
      } finally {
        setCutoutBusyVideoId(null);
        setCutoutProgress(0);
        setCutoutStage('');
      }
    },
    [cutoutBusyVideoId, notify]
  );

  const handleDeleteCutout = useCallback(
    async (trackId: string) => {
      try {
        const res = await deleteCutoutTrackApi(trackId);
        setAppState((prev) => ({ ...prev, cutoutTracks: res.cutoutTracks }));
        notify('Removed track from Cutout Music');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not remove Cutout Music file');
      }
    },
    [notify]
  );

  const handleOpenCutoutLibrary = useCallback(() => {
    setLibraryFocusSection({ section: 'cutout', nonce: Date.now() });
    setActiveTab('library');
  }, []);

  const handleUpdateSettings = useCallback(async (partial: Partial<UserSettings>) => {
    const safePartial: Partial<UserSettings> = { ...partial, autoPlay: true };
    const nextSettings = { ...appStateRef.current.settings, ...safePartial, autoPlay: true };
    setAppState((prev) => ({
      ...prev,
      settings: nextSettings,
    }));
    try {
      const res = await updateProfileSettingsApi({ settings: safePartial });
      setAppState((prev) => ({ ...prev, settings: { ...res.settings, autoPlay: true } }));
      if (firebaseUserRef.current) {
        await saveUserAccountToFirestore(
          firebaseUserRef.current,
          appStateRef.current.profile,
          { ...res.settings, autoPlay: true }
        );
      }
    } catch {
      // keep optimistic update
    }
  }, []);

  const handleSaveProfile = useCallback(
    async (profile: Partial<UserProfile>, settings?: Partial<UserSettings>) => {
      const scope = activeScopeRef.current;
      const safeSettings = settings ? { ...settings, autoPlay: true } : undefined;
      if (typeof profile.bio === 'string') {
        saveLocalBio(scope, profile.bio);
      }
      if (
        typeof profile.name === 'string' ||
        typeof profile.handle === 'string' ||
        typeof profile.avatarUrl === 'string'
      ) {
        saveLocalProfileIdentity(scope, {
          name: profile.name,
          handle: profile.handle,
          avatarUrl: profile.avatarUrl,
        });
      }
      setAppState((prev) => {
        const mergedProfile: UserProfile = { ...prev.profile, ...profile };
        if (profile.avatarUrl === '') {
          delete mergedProfile.avatarUrl;
        }
        return {
          ...prev,
          profile: mergedProfile,
          ...(safeSettings
            ? { settings: { ...prev.settings, ...safeSettings, autoPlay: true } }
            : {}),
        };
      });
      try {
        const res = await updateProfileSettingsApi({ profile, settings: safeSettings });
        if (activeScopeRef.current !== scope) return;
        setAppState((prev) => ({
          ...prev,
          profile: res.profile,
          settings: { ...res.settings, autoPlay: true },
        }));
        if (firebaseUserRef.current) {
          try {
            await saveUserAccountToFirestore(firebaseUserRef.current, res.profile, res.settings);
          } catch {
            // non-fatal
          }
        }
      } catch {
        // Keep optimistic local profile update
      }
      if (Object.keys(profile).length > 0 && !(Object.keys(profile).length === 1 && 'bio' in profile)) {
        notify('Profile preferences updated');
      }
    },
    [notify]
  );

  // Account Authentication Handlers (Google via Firebase + Email/Password with Firebase & scrypt server fallback)
  const handleGoogleSignIn = useCallback(async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      try {
        window.localStorage.setItem(ONBOARDING_COMPLETE_LS_KEY, '1');
      } catch {
        // ignore
      }
      setOnboardingDone(true);
      notify(`Signed in as ${cred.user.displayName || cred.user.email || 'Google User'}`);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        throw new Error('Google sign-in popup was closed before completing.');
      }
      if (code === 'auth/popup-blocked') {
        throw new Error('Popup was blocked by your browser. Please allow popups and try again.');
      }
      throw new Error('Could not complete Google sign-in. Please try again.');
    }
  }, [notify]);

  const handleOnboardingGmail = useCallback(
    async (draft: OnboardingDraftProfile) => {
      pendingOnboardingDraftRef.current =
        draft.name || draft.avatarUrl ? draft : null;
      try {
        await handleGoogleSignIn();
      } catch (err) {
        pendingOnboardingDraftRef.current = null;
        throw err;
      }
    },
    [handleGoogleSignIn]
  );

  const handleOnboardingGuest = useCallback(
    async (draft: OnboardingDraftProfile) => {
      try {
        window.localStorage.setItem(ONBOARDING_COMPLETE_LS_KEY, '1');
      } catch {
        // ignore
      }
      const patch: Partial<UserProfile> = {};
      if (draft.name) {
        patch.name = draft.name;
        patch.handle = draft.handle;
      }
      if (draft.avatarUrl) {
        patch.avatarUrl = draft.avatarUrl;
      }
      if (Object.keys(patch).length > 0) {
        await handleSaveProfile(patch);
      }
      setOnboardingDone(true);
      setPlayRequestSeq((n) => n + 1);
      notify(draft.name ? `Welcome, ${draft.name}` : 'Signed in with Guest Account');
    },
    [handleSaveProfile, notify]
  );

  const handlePasswordSignUp = useCallback(
    async (email: string, password: string, displayName: string) => {
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        if (displayName) {
          await updateProfile(cred.user, { displayName });
        }
        firebaseUserRef.current = cred.user;
        setFirebaseTokenProvider(() =>
          firebaseUserRef.current ? firebaseUserRef.current.getIdToken() : Promise.resolve(null)
        );
        await cred.user.getIdToken().catch(() => null);
        const resolvedName = displayName || email.split('@')[0];
        setOfflineStorageScope(`user:${cred.user.uid}`);
        setAuthUser({
          uid: cred.user.uid,
          accountId: getOrCreateSignedInAccountId(cred.user.uid, 'password', guestAccountIdRef.current),
          email: cred.user.email || email,
          displayName: resolvedName,
          provider: 'password',
          emailVerified: cred.user.emailVerified,
        });
        notify(`Account created for ${resolvedName}`);
        return;
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'auth/email-already-in-use') {
          throw new Error('An account with this email already exists. Switch to Log In.');
        }
        if (code === 'auth/weak-password') {
          throw new Error('Password is too weak. Use at least 6 characters.');
        }
        if (code === 'auth/invalid-email') {
          throw new Error('Please enter a valid email address.');
        }
        // If Firebase Email/Password sign-in method is not yet enabled in Firebase Console, fall back cleanly to our scrypt-hashed server endpoint
        if (code === 'auth/operation-not-allowed' || code === 'auth/configuration-not-found') {
          const res = await registerWithPasswordApi({ email, password, displayName });
          firebaseUserRef.current = null;
          setFirebaseTokenProvider(null);
          setOfflineStorageScope(`user:${res.user.uid}`);
          setAuthUser({
            ...res.user,
            accountId: getOrCreateSignedInAccountId(res.user.uid, 'password', guestAccountIdRef.current),
          });
          const derivedHandle = `@${res.user.displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'listener'}`;
          await updateProfileSettingsApi({
            profile: { name: res.user.displayName, handle: derivedHandle },
          }).catch(() => null);
          notify(`Signed in as ${res.user.displayName}`);
          return;
        }
        throw new Error('Could not create account. Please verify your details.');
      }
    },
    [notify]
  );

  const handlePasswordSignIn = useCallback(
    async (email: string, password: string) => {
      try {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        firebaseUserRef.current = cred.user;
        setFirebaseTokenProvider(() =>
          firebaseUserRef.current ? firebaseUserRef.current.getIdToken() : Promise.resolve(null)
        );
        await cred.user.getIdToken().catch(() => null);
        const resolvedName = cred.user.displayName || email.split('@')[0];
        setOfflineStorageScope(`user:${cred.user.uid}`);
        setAuthUser({
          uid: cred.user.uid,
          accountId: getOrCreateSignedInAccountId(cred.user.uid, 'password', guestAccountIdRef.current),
          email: cred.user.email || email,
          displayName: resolvedName,
          provider: 'password',
          emailVerified: cred.user.emailVerified,
        });
        notify(`Welcome back, ${resolvedName}`);
        return;
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code || '';
        if (
          code === 'auth/operation-not-allowed' ||
          code === 'auth/configuration-not-found' ||
          code === 'auth/user-not-found' ||
          code === 'auth/invalid-credential'
        ) {
          // Try server-side scrypt password account store before surfacing invalid credentials
          try {
            const res = await loginWithPasswordApi({ email, password });
            firebaseUserRef.current = null;
            setFirebaseTokenProvider(null);
            setOfflineStorageScope(`user:${res.user.uid}`);
            setAuthUser({
              ...res.user,
              accountId: getOrCreateSignedInAccountId(res.user.uid, 'password', guestAccountIdRef.current),
            });
            notify(`Welcome back, ${res.user.displayName}`);
            return;
          } catch (serverErr) {
            throw new Error(
              serverErr instanceof Error ? serverErr.message : 'Invalid email or password.'
            );
          }
        }
        throw new Error('Invalid email or password.');
      }
    },
    [notify]
  );

  const handleSignOut = useCallback(async () => {
    const prevScope = activeScopeRef.current;
    // Pause active playback before wiping session caches
    setExternalPauseSeq((n) => n + 1);

    // Clear all localStorage, durable vault, client cache, and IndexedDB caches for the departing session
    clearLocalCachesForScope(prevScope);
    clearDurableVaultForScope(prevScope);
    clearClientCache();
    await clearOfflineScopeCache(prevScope);

    // Detach active auth credentials before rotating back to a fresh Guest session
    firebaseUserRef.current = null;
    setFirebaseTokenProvider(null);
    try {
      await signOut(auth);
    } catch {
      // ignore if not signed in via Firebase
    }
    await logoutPasswordApi();

    // Rotate to a brand-new random Guest ID so the post-logout session is completely clean & isolated
    const freshGuestId = rotateGuestAccountId();
    const nextScope = `guest:${freshGuestId}`;
    setApiGuestId(freshGuestId);
    setOfflineStorageScope(nextScope);
    setClientCacheScope(nextScope);
    setGuestAccountId(freshGuestId);
    setAuthUser(null);

    // Reset all in-memory UI state and regenerate a fresh feed
    setAppState({ ...DEFAULT_STATE });
    setFeedTracks([]);
    setSearchTracks([]);
    setActiveSearchTerm(null);
    setSearchQuery('');
    setFeedFilter({});
    setActiveIndex(0);
    setFocusedArtistName(null);
    setCommentsTrack(null);
    setShareTrack(null);
    setStatusPickerTrack(null);
    setPlaylistTrack(null);
    setSessionSeed(`${nextScope}-${createSessionSeed()}`);
    try {
      window.localStorage.removeItem(ONBOARDING_COMPLETE_LS_KEY);
    } catch {
      // ignore
    }
    setOnboardingDone(false);

    notify('Signed out · Choose Gmail or Guest Account to continue');
  }, [notify]);

  const showOnboarding = !onboardingDone && !authUser;

  const currentUserAvatarUrl =
    appState.profile.avatarUrl || authUser?.photoURL || USER_AVATAR_URL;
  const currentPublicId = authUser ? authUser.accountId || authUser.uid : guestAccountId;

  const social = useSocialRealtime({
    enabled: authResolved,
    scopeKey: activeScopeKey,
    publicId: currentPublicId,
    accountId: authUser?.accountId,
    profile: appState.profile,
    avatarUrl: currentUserAvatarUrl,
    songBioTracks: appState.songBioTracks,
    songStatus: appState.songStatus,
    followedArtists: appState.followedArtists,
    onPauseFeedPlayback: handlePausePlayback,
    onNotify: notify,
  });

  const isOwnerUser = Boolean(
    social.systemStatus.isOwner ||
      (authUser?.emailVerified &&
        authUser?.email?.trim().toLowerCase() === 'anubhavpramanik6@gmail.com')
  );
  const isAccountSuspended = !isOwnerUser && Boolean(social.systemStatus.suspension);
  const isMaintenanceBlocked =
    !isOwnerUser && !isAccountSuspended && Boolean(social.systemStatus.maintenance.enabled);
  const isPlaybackBlocked =
    !authResolved ||
    !social.systemStatusResolved ||
    showOnboarding ||
    isAccountSuspended ||
    isMaintenanceBlocked;

  // Immediately stop any active feed music, Live Room, voice/video call, status preview, or stray audio
  // whenever the user is on the first-time login page, suspended, or blocked by maintenance mode.
  useEffect(() => {
    if (!isPlaybackBlocked) return;
    setExternalPauseSeq((n) => n + 1);
    setStatusPickerTrack(null);
    if (showOnboarding || isAccountSuspended || isMaintenanceBlocked) {
      if (social.activeRoom) {
        void social.exitRoom();
      }
      if (social.voiceCall) {
        social.declineOrEndVoiceCall();
      }
    }
    try {
      document.querySelectorAll('audio, video').forEach((el) => {
        const media = el as HTMLMediaElement;
        if (!media.paused) {
          media.pause();
        }
      });
    } catch {
      // ignore DOM media pause errors
    }
  }, [
    isPlaybackBlocked,
    showOnboarding,
    isAccountSuspended,
    isMaintenanceBlocked,
    social.activeRoom,
    social.voiceCall,
    social.exitRoom,
    social.declineOrEndVoiceCall,
  ]);

  const activeCallRef = useRef(social.voiceCall);
  activeCallRef.current = social.voiceCall;
  const setCallMinimizedRef = useRef(social.setCallMinimized);
  setCallMinimizedRef.current = social.setCallMinimized;

  const handleArtistClick = useCallback((artistName: string) => {
    setFocusedArtistName(artistName);
    setActiveSearchTerm(null);
    if (activeCallRef.current && activeCallRef.current.status === 'active') {
      setCallMinimizedRef.current(true);
    }
    setActiveTab('artists');
  }, []);

  const handleTabSelect = useCallback((tab: NavTab) => {
    setActiveSearchTerm(null);
    if (tab !== 'artists') {
      setFocusedArtistName(null);
    }
    if (tab === 'profile' && appStateRef.current.songStatus && !activeCallRef.current) {
      setExternalPauseSeq((n) => n + 1);
    }
    if (activeCallRef.current && activeCallRef.current.status === 'active') {
      setCallMinimizedRef.current(true);
    }
    setActiveTab(tab);
  }, []);

  // Auto-load DM or Group thread when a Voice/Video Call opens so the in-call typing bar shows live history
  useEffect(() => {
    const call = social.voiceCall;
    if (!call) return;
    if (call.groupId) {
      void social.loadGroupMessages(call.groupId);
    } else if (call.peer?.scopeKey) {
      void social.loadDmThread(call.peer.scopeKey);
    }
  }, [social.voiceCall?.callId, social.voiceCall?.groupId, social.voiceCall?.peer?.scopeKey]);

  const callChatMessages = useMemo<CallChatMessage[]>(() => {
    const call = social.voiceCall;
    if (!call) return [];
    if (call.groupId) {
      return (social.groupMessages[call.groupId] || []).map((m) => ({
        id: m.id,
        senderName: m.senderName,
        text: m.text,
        isMine: m.senderScopeKey === activeScopeKey,
        createdAt: m.createdAt,
      }));
    }
    const peerKey = call.peer?.scopeKey;
    if (!peerKey) return [];
    return (social.dmThreads[peerKey] || [])
      .filter((m) => m.kind !== 'call')
      .map((m) => ({
        id: m.id,
        senderName: m.senderName,
        text: m.text,
        isMine: m.fromScopeKey === activeScopeKey,
        createdAt: m.createdAt,
      }));
  }, [social.voiceCall, social.groupMessages, social.dmThreads, activeScopeKey]);

  const handleSendCallMessage = useCallback(
    async (text: string) => {
      const call = social.voiceCall;
      if (!call) return;
      if (call.groupId) {
        await social.sendGroupMessage(call.groupId, text);
      } else if (call.peer?.scopeKey) {
        await social.sendDirectMessage(call.peer.scopeKey, text);
      }
    },
    [social.voiceCall, social.sendGroupMessage, social.sendDirectMessage]
  );

  // Global System Back Button Guard:
  // Pressing system/hardware Back minimizes active calls, Live Rooms, overlays, or keeps music playing instead of exiting.
  const backStateRef = useRef({
    hasCall: false,
    callMinimized: false,
    hasActiveRoom: false,
    activeTab: 'home' as NavTab,
    hasSearch: false,
    hasModal: false,
    hasAudioRunning: false,
  });
  backStateRef.current = {
    hasCall: Boolean(social.voiceCall),
    callMinimized: social.callMinimized,
    hasActiveRoom: Boolean(social.activeRoom),
    activeTab,
    hasSearch: Boolean(activeSearchTerm),
    hasModal: Boolean(
      commentsTrack ||
        shareTrack ||
        statusPickerTrack ||
        playlistTrack ||
        settingsOpen ||
        feedSetupOpen ||
        adminPanelOpen ||
        photoModalOpen
    ),
    hasAudioRunning: Boolean(miniPlayerVisible || feedTracks.length > 0),
  };

  useEffect(() => {
    const pushGuard = () => {
      try {
        window.history.pushState({ recoGuard: true, ts: Date.now() }, '', window.location.href);
      } catch {
        // ignore sandboxed history restrictions
      }
    };

    pushGuard();

    const onPopState = () => {
      const st = backStateRef.current;

      // 1. If a Voice or Video Call is open in full screen, minimize it into floating bar instead of dropping the call
      if (st.hasCall && !st.callMinimized) {
        setCallMinimizedRef.current(true);
        notify('Call minimized · Still active in background');
        pushGuard();
        return;
      }

      // 2. Close open drawers/modals cleanly
      if (st.hasModal) {
        setCommentsTrack(null);
        setShareTrack(null);
        setStatusPickerTrack(null);
        setPlaylistTrack(null);
        setSettingsOpen(false);
        setFeedSetupOpen(false);
        setAdminPanelOpen(false);
        setPhotoModalOpen(false);
        pushGuard();
        return;
      }

      // 3. Close search view first
      if (st.hasSearch) {
        setActiveSearchTerm(null);
        pushGuard();
        return;
      }

      // 4. If inside a Live Room on the Chat tab, minimize it to Home while keeping room music & voice alive
      if (st.activeTab === 'chat' && st.hasActiveRoom) {
        setActiveTab('home');
        notify('Live Room minimized · Audio continues in background');
        pushGuard();
        return;
      }

      // 5. Return to Home tab from secondary tabs without stopping music
      if (st.activeTab !== 'home') {
        setActiveTab('home');
        pushGuard();
        return;
      }

      // 6. Keep active music/call/room alive instead of letting Back kill playback
      if (st.hasCall || st.hasActiveRoom || st.hasAudioRunning) {
        notify('Playback & session running in background');
        pushGuard();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [notify]);

  const hasBackgroundRoomPill = Boolean(
    social.activeRoom && (activeTab !== 'chat' || Boolean(activeSearchTerm))
  );
  const hasMinimizedCallBar = Boolean(
    social.voiceCall &&
      social.callMinimized &&
      !(social.voiceCall.direction === 'incoming' && social.voiceCall.status === 'ringing')
  );
  const voiceCallBottomOffset =
    miniPlayerVisible && hasBackgroundRoomPill
      ? 'bottom-[184px] sm:bottom-[128px]'
      : miniPlayerVisible
        ? 'bottom-[128px]'
        : hasBackgroundRoomPill
          ? 'bottom-[120px] sm:bottom-16'
          : 'bottom-16';
  const toastBottomClass =
    miniPlayerVisible && (hasMinimizedCallBar || hasBackgroundRoomPill)
      ? 'bottom-[192px]'
      : miniPlayerVisible || hasMinimizedCallBar || hasBackgroundRoomPill
        ? 'bottom-[132px]'
        : 'bottom-[72px]';

  return (
    <div className="min-h-dvh bg-[#F6F6F8] dark:bg-[#0A0A0C] text-[#111114] dark:text-[#F4F4F6]">
      {/* Fixed Global Header */}
      <GlobalHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={handleSearchSubmit}
        onClearSearch={handleClearSearch}
        onLogoClick={() => handleTabSelect('home')}
        onOpenPhotoMatcher={() => setPhotoModalOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onNotify={notify}
        onBeforeMicStart={handlePausePlayback}
        onSongRecognized={handleSongRecognized}
        onPlayTrackInFeed={handlePlayTrackInFeed}
        profile={appState.profile}
        authUser={authUser}
        customUi={social.systemStatus.customUi}
      />

      {/* Main Content Area between 56px Header and 56px Bottom Nav */}
      <main className="relative pt-14 pb-14 min-h-dvh">
        {/* Always keep VerticalFeed mounted so active YouTube/audio playback never stops when switching tabs */}
        <VerticalFeed
          isVisible={activeTab === 'home' && !activeSearchTerm && !isPlaybackBlocked}
          suppressMiniPlayer={Boolean(
            (activeTab === 'chat' && !activeSearchTerm && social.activeRoom) || isPlaybackBlocked
          )}
          suspendMediaSession={Boolean(social.voiceCall || social.activeRoom || isPlaybackBlocked)}
          playbackBlocked={isPlaybackBlocked}
          onMiniPlayerVisibleChange={setMiniPlayerVisible}
          onReturnHome={() => handleTabSelect('home')}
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
          downloadedIds={downloadedIds}
          downloadingIds={downloadingIds}
          commentsByVideo={appState.comments}
          settings={appState.settings}
          externalPauseSeq={externalPauseSeq}
          playRequestSeq={playRequestSeq}
          onToggleLike={handleToggleLike}
          onToggleSave={handleToggleSave}
          onDownloadTrack={handleDownloadTrack}
          onOpenComments={setCommentsTrack}
          onOpenShare={setShareTrack}
          onOpenPlaylistPicker={setPlaylistTrack}
          onOpenFeedSetup={() => setFeedSetupOpen(true)}
          onArtistClick={handleArtistClick}
          onTrackPlayed={handleTrackPlayed}
          onNotify={notify}
        />

        {/* Keep ChatSection mounted via CSS hidden whenever a Live Room is active so room music, voice, video & screen sharing never disconnect when switching tabs */}
        {(activeTab === 'chat' || Boolean(social.activeRoom)) && (
          <div
            className={
              activeTab === 'chat' && !activeSearchTerm
                ? 'relative min-h-[calc(100dvh-7rem)] bg-[#F6F6F8] dark:bg-[#0A0A0C]'
                : 'hidden'
            }
          >
            <ChatSection
              hasBottomMiniPlayer={miniPlayerVisible}
              myScopeKey={activeScopeKey}
              myPublicId={currentPublicId}
              mySecondaryId={authUser?.uid}
              myAvatarUrl={currentUserAvatarUrl}
              defaultVolume={appState.settings.defaultVolume}
              activeTimeOfDay={effectiveTimeOfDay}
              friends={social.friends}
              friendsLoading={social.friendsLoading}
              dmThreads={social.dmThreads}
              dmLoadingPeer={social.dmLoadingPeer}
              groups={social.groups}
              groupMessages={social.groupMessages}
              activeRoom={social.activeRoom}
              hasActiveCall={Boolean(social.voiceCall)}
              playbackBlocked={isPlaybackBlocked}
              roomInvites={social.roomInvites}
              onRefreshFriends={social.refreshFriends}
              onToggleFriend={social.toggleFriend}
              onLoadDmThread={social.loadDmThread}
              onSendDm={social.sendDirectMessage}
              onCreateGroup={social.createGroup}
              onLoadGroupMessages={social.loadGroupMessages}
              onSendGroupMessage={social.sendGroupMessage}
              onStartGroupCall={social.startGroupCall}
              onStartVoiceCall={social.startVoiceCall}
              onStartVideoCall={social.startVideoCall}
              onEnterRoom={social.enterRoom}
              onExitRoom={social.exitRoom}
              onCloseRoom={social.closeRoom}
              onSendRoomInvite={social.sendRoomInvite}
              onAcceptRoomInvite={social.acceptRoomInvite}
              onDismissRoomInvite={social.dismissRoomInvite}
              onRoomPlayNow={social.roomPlayNow}
              onRoomQueueTrack={social.roomQueueTrack}
              onRoomTogglePlayback={social.roomTogglePlayback}
              onRoomSeekTrack={social.roomSeekTrack}
              onRoomNextTrack={social.roomNextTrack}
              onRoomChangeVolume={social.roomChangeVolume}
              onRoomSendSms={social.roomSendSms}
              onRoomRename={social.roomRename}
              onRoomUpdateMicState={social.roomUpdateMicState}
              onRoomRaiseHand={social.roomRaiseHand}
              onRoomToggleSpeakerPermission={social.roomToggleSpeakerPermission}
              onRoomToggleVoiceSelectionMode={social.roomToggleVoiceSelectionMode}
              onRoomUpdateMediaState={social.roomUpdateMediaState}
              onRoomSendSignal={social.roomSendSignal}
              onRegisterRoomSignalListener={social.registerRoomSignalListener}
              onRoomToggleDjPermission={social.roomToggleDjPermission}
              onRoomHostMuteUser={social.roomHostMuteUser}
              onRoomKickUser={social.roomKickUser}
              onRoomBlockUser={social.roomBlockUser}
              onPlayTrackInFeed={handlePlayTrackInFeed}
              onSelectArtist={handleArtistClick}
              onPauseOtherPlayback={handlePausePlayback}
              onNotify={notify}
              unreadWarnings={social.systemStatus.unreadWarnings}
              unreadHelpReplies={social.systemStatus.unreadHelpReplies}
              warningNonce={social.systemWarningNonce}
              helpNonce={social.systemHelpNonce}
              onRefreshSystemStatus={() => void social.refreshSystemStatus()}
            />
          </div>
        )}

        {(activeSearchTerm || (activeTab !== 'home' && activeTab !== 'chat')) && (
          <div
            className={`relative min-h-[calc(100dvh-7rem)] bg-[#F6F6F8] dark:bg-[#0A0A0C] ${
              miniPlayerVisible ? 'pb-24' : 'pb-6'
            }`}
          >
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
            ) : activeTab === 'explore' ? (
              <ExplorePage
                likedIds={likedIds}
                savedIds={savedIds}
                onPlayTrackInFeed={handlePlayTrackInFeed}
                onLaunchMoodFeed={handleLaunchMoodFeed}
                onLaunchGenreFeed={handleLaunchGenreFeed}
                onLaunchLanguageFeed={handleLaunchLanguageFeed}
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
                onArtistViewed={handleArtistViewed}
              />
            ) : activeTab === 'library' ? (
              <LibraryPage
                accountScopeKey={activeScopeKey}
                likedTracks={appState.likedTracks}
                downloadedTracks={appState.downloadedTracks}
                cutoutTracks={appState.cutoutTracks}
                savedTracks={appState.savedTracks}
                uploadedTracks={appState.uploadedTracks}
                history={appState.history}
                playlists={appState.playlists}
                followedArtists={appState.followedArtists}
                focusSection={libraryFocusSection}
                onPlayTrackInFeed={handlePlayTrackInFeed}
                onPlayOfflineTrack={handlePlayOfflineTrack}
                onPauseOtherPlayback={handlePausePlayback}
                onToggleLike={handleToggleLike}
                onToggleSave={handleToggleSave}
                onRemoveDownload={handleRemoveDownload}
                onDeleteCutout={handleDeleteCutout}
                onUploadAudio={handleUploadAudio}
                onDeleteUpload={handleDeleteUpload}
                onCreatePlaylist={(name, desc) => handleCreatePlaylist(name, desc)}
                onDeletePlaylist={handleDeletePlaylist}
                onRemoveFromPlaylist={handleRemoveFromPlaylist}
                onClearHistory={handleClearHistory}
                onSelectArtist={handleArtistClick}
                onNotify={notify}
              />
            ) : (
              <ProfilePage
                authUser={authUser}
                guestAccountId={guestAccountId}
                profile={appState.profile}
                settings={appState.settings}
                personalization={appState.personalization}
                signals={appState.signals}
                songBioTracks={appState.songBioTracks}
                songStatus={appState.songStatus}
                suspendStatusPlayback={Boolean(
                  statusPickerTrack || social.voiceCall || social.activeRoom || isPlaybackBlocked
                )}
                suggestedSongs={suggestedSongsForBio}
                stats={{
                  liked: appState.likedTracks.length,
                  saved: appState.savedTracks.length,
                  uploads: appState.uploadedTracks.length,
                  playlists: appState.playlists.length,
                  history: appState.history.length,
                  following: appState.followedArtists.length,
                }}
                onSaveProfile={handleSaveProfile}
                onToggleSongBio={handleToggleSongBio}
                onClearSongStatus={handleClearSongStatus}
                onOpenStatusPickerForTrack={setStatusPickerTrack}
                onPauseOtherPlayback={handlePausePlayback}
                onPlayTrackInFeed={handlePlayTrackInFeed}
                onTogglePersonalization={(enabled) => void handleUpdatePersonalization({ enabled })}
                onOpenFeedSetup={() => setFeedSetupOpen(true)}
                isOwnerAdmin={Boolean(
                  social.systemStatus.isOwner ||
                    (authUser?.emailVerified &&
                      authUser?.email?.trim().toLowerCase() === 'anubhavpramanik6@gmail.com')
                )}
                onOpenAdminPanel={() => setAdminPanelOpen(true)}
                onRegenerateFeed={handleRegenerateSession}
                onGoogleSignIn={handleGoogleSignIn}
                onPasswordSignIn={handlePasswordSignIn}
                onPasswordSignUp={handlePasswordSignUp}
                onSignOut={handleSignOut}
                onNotify={notify}
              />
            )}
          </div>
        )}
      </main>

      {/* Persistent Floating Return-to-Live-Room Pill when listening/streaming in background on another tab */}
      {social.activeRoom && (activeTab !== 'chat' || Boolean(activeSearchTerm)) && (
        <button
          type="button"
          onClick={() => {
            setActiveSearchTerm(null);
            setActiveTab('chat');
          }}
          className={`fixed ${
            miniPlayerVisible ? 'bottom-[128px]' : 'bottom-16'
          } left-3 z-40 flex items-center gap-2 px-3 py-2 rounded-2xl bg-[#111116]/95 backdrop-blur-xl border border-[#FF3B5C]/40 text-white shadow-2xl max-w-[14.5rem]`}
          title="Return to active Live Room"
        >
          <span className="w-2.5 h-2.5 rounded-full bg-[#FF3B5C] animate-pulse shrink-0" />
          <Radio className="w-3.5 h-3.5 text-[#FF3B5C] shrink-0" />
          <div className="min-w-0 text-left">
            <p className="text-[11px] font-bold truncate leading-tight">{social.activeRoom.name}</p>
            <p className="text-[10px] text-zinc-400 truncate leading-tight">
              Live in background · Return
            </p>
          </div>
        </button>
      )}

      {/* Persistent 6-Tab Bottom Navigation Bar */}
      <BottomNav
        activeTab={activeTab}
        onSelectTab={handleTabSelect}
        hasChatActivity={Boolean(
          social.activeRoom ||
            social.voiceCall ||
            social.roomInvites.length > 0 ||
            social.systemStatus.unreadWarnings > 0 ||
            social.systemStatus.unreadHelpReplies > 0
        )}
        customUi={social.systemStatus.customUi}
      />

      {/* Live Deployed Custom UI Elements (Buttons, Emojis, Banners, Stickers) */}
      <LiveCustomUiLayer
        customUi={social.systemStatus.customUi}
        activeTab={activeTab}
        hidden={Boolean(isPlaybackBlocked)}
        hasBottomMiniPlayer={miniPlayerVisible}
        hasBackgroundRoomPill={hasBackgroundRoomPill}
        onNavigateTab={handleTabSelect}
        onSearchMusic={handleSearchSubmit}
        onOpenPhotoMatcher={() => setPhotoModalOpen(true)}
        onNotify={notify}
      />

      {/* Global Live Room Invite Popup when browsing other tabs */}
      {activeTab !== 'chat' && social.roomInvites.length > 0 && (
        <div
          role="region"
          aria-label="Live Room Invite"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,26rem)] rounded-2xl bg-[#14141A]/95 backdrop-blur-xl border border-white/15 text-white shadow-2xl p-3 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={social.roomInvites[0].fromUser.avatarUrl}
              alt={social.roomInvites[0].fromUser.displayName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover shrink-0 ring-1 ring-white/20"
            />
            <div className="min-w-0">
              <p className="text-xs font-bold truncate">
                {social.roomInvites[0].fromUser.displayName} invited you
              </p>
              <p className="text-[11px] text-zinc-300 truncate">
                {social.roomInvites[0].roomName} (#{social.roomInvites[0].roomId})
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const inv = social.roomInvites[0];
                if (!inv) return;
                const res = await social.acceptRoomInvite(inv);
                if (res.joined || res.needsPassword) {
                  setActiveTab('chat');
                }
              }}
              className="px-3 py-1.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold"
            >
              Join
            </button>
            <button
              type="button"
              onClick={() => social.dismissRoomInvite(social.roomInvites[0].inviteId)}
              className="px-2 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-zinc-300"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Global Persistent Voice & Video Call Overlay (stays active in background across all tabs) */}
      <VoiceCallOverlay
        call={social.voiceCall}
        waitingCall={social.waitingCall}
        friends={social.friends}
        micMuted={social.callMicMuted}
        cameraOff={social.callCameraOff}
        facingMode={social.callFacingMode}
        localStream={social.callLocalStream}
        remoteStream={social.callRemoteStream}
        remoteStreams={social.callRemoteStreams}
        minimized={social.callMinimized}
        callMessages={callChatMessages}
        onSendCallMessage={handleSendCallMessage}
        onSetMinimized={social.setCallMinimized}
        onAccept={() => void social.acceptVoiceCall()}
        onDeclineOrEnd={social.declineOrEndVoiceCall}
        onAcceptWaitingCall={() => void social.acceptWaitingCall()}
        onDeclineWaitingCall={social.declineWaitingCall}
        onAddCallParticipant={social.addCallParticipant}
        onToggleMic={social.toggleCallMic}
        onToggleCamera={social.toggleCallCamera}
        onSwitchCamera={() => void social.switchCallCamera()}
        bottomOffsetClass={voiceCallBottomOffset}
      />

      {/* Overlays & Drawers */}
      <CommentsDrawer
        track={commentsTrack}
        comments={commentsTrack ? appState.comments[commentsTrack.videoId] || [] : []}
        onClose={() => setCommentsTrack(null)}
        onPostComment={handlePostComment}
      />

      <ShareSheet
        track={shareTrack}
        isInSongBio={shareTrack ? songBioIds.has(shareTrack.videoId) : false}
        isInCutoutMusic={
          shareTrack
            ? appState.cutoutTracks.some(
                (t) => t.sourceVideoId === shareTrack.videoId || t.videoId === shareTrack.videoId
              )
            : false
        }
        cutoutBusy={Boolean(shareTrack && cutoutBusyVideoId === shareTrack.videoId)}
        cutoutProgress={shareTrack && cutoutBusyVideoId === shareTrack.videoId ? cutoutProgress : 0}
        cutoutStage={shareTrack && cutoutBusyVideoId === shareTrack.videoId ? cutoutStage : ''}
        activeSongStatus={appState.songStatus}
        onAddToSongBio={handleToggleSongBio}
        onOpenStatusPicker={setStatusPickerTrack}
        onCutoutMusic={handleCutoutMusic}
        onOpenCutoutLibrary={handleOpenCutoutLibrary}
        onClose={() => setShareTrack(null)}
        onNotify={notify}
        onTrackShared={handleTrackShared}
      />

      <StatusClipModal
        track={isPlaybackBlocked ? null : statusPickerTrack}
        currentStatus={appState.songStatus}
        defaultVolume={appState.settings.defaultVolume}
        onBeforePreviewPlay={handlePausePlayback}
        onSelectStatus={handleSetSongStatus}
        onClose={() => setStatusPickerTrack(null)}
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
        authUser={authUser}
        guestAccountId={guestAccountId}
        profile={appState.profile}
        settings={appState.settings}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={handleUpdateSettings}
        onRegenerateSession={handleRegenerateSession}
        onGoToProfile={() => handleTabSelect('profile')}
        onNotify={notify}
      />

      <FeedSetupDrawer
        open={feedSetupOpen}
        personalization={appState.personalization}
        signals={appState.signals}
        likedTracks={appState.likedTracks}
        savedTracks={appState.savedTracks}
        onClose={() => setFeedSetupOpen(false)}
        onUpdatePersonalization={handleUpdatePersonalization}
        onResetSignals={handleResetSignals}
        onApplyAndRefresh={handleRegenerateSession}
      />

      <PhotoSongModal
        open={photoModalOpen}
        likedIds={likedIds}
        savedIds={savedIds}
        onClose={() => setPhotoModalOpen(false)}
        onPlayTrackInFeed={handlePlayTrackInFeed}
        onToggleLike={handleToggleLike}
        onToggleSave={handleToggleSave}
        onNotify={notify}
      />

      {/* Owner-Only Admin Panel */}
      {(social.systemStatus.isOwner ||
        (authUser?.emailVerified &&
          authUser?.email?.trim().toLowerCase() === 'anubhavpramanik6@gmail.com')) && (
        <AdminPanelModal
          open={adminPanelOpen}
          ownerEmail={authUser?.email || 'Anubhavpramanik6@gmail.com'}
          maintenance={social.systemStatus.maintenance}
          noticeBoard={social.systemStatus.noticeBoard}
          monitoredRoom={social.monitoredRoom}
          helpSmsNonce={social.systemHelpNonce}
          onClose={() => setAdminPanelOpen(false)}
          onMaintenanceUpdated={social.refreshSystemStatus}
          onSetMonitoredRoom={social.setMonitoredRoom}
          onOwnerJoinRoom={(room) => {
            setAdminPanelOpen(false);
            social.enterRoom(room);
            setActiveSearchTerm(null);
            setActiveTab('chat');
          }}
          onStartVoiceCall={(peer) => {
            setAdminPanelOpen(false);
            social.startVoiceCall(peer);
          }}
          onNotify={notify}
        />
      )}

      {/* First-Launch Profile Picture, Name Picker & Sign-In Screen */}
      {authResolved && showOnboarding && (
        <OnboardingWelcomeScreen
          initialName={appState.profile.name}
          initialAvatarUrl={appState.profile.avatarUrl}
          onSignInWithGmail={handleOnboardingGmail}
          onSignInAsGuest={handleOnboardingGuest}
        />
      )}

      {/* Explicit Startup Background Audio & Notification Permission Prompt */}
      <BackgroundAudioPermissionPrompt
        ready={!isPlaybackBlocked}
        onNotify={notify}
      />

      {/* Global Maintenance Mode, Notice Board Launch Popup & Suspended User Overlays */}
      <SystemStatusOverlays
        isOwner={Boolean(
          social.systemStatus.isOwner ||
            (authUser?.emailVerified &&
              authUser?.email?.trim().toLowerCase() === 'anubhavpramanik6@gmail.com')
        )}
        maintenance={social.systemStatus.maintenance}
        suspension={social.systemStatus.suspension}
        noticeBoard={social.systemStatus.noticeBoard}
        helpNonce={social.systemHelpNonce}
        onOpenAdminPanel={() => setAdminPanelOpen(true)}
        onRefreshStatus={() => void social.refreshSystemStatus()}
        onNotify={notify}
      />

      {/* Offline Connectivity Indicator */}
      <OfflineIndicator bottomClass={toastBottomClass} />

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed ${toastBottomClass} left-1/2 -translate-x-1/2 z-[75] max-w-[calc(100vw-2rem)] truncate px-4 py-2.5 rounded-xl bg-[#141418] text-white text-xs font-medium shadow-xl border border-white/15`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
