import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  ARTIST_EXPANSION_QUERIES,
  CURATED_ARTISTS,
  CURATED_TRACKS,
  FEED_SEED_QUERIES,
  VIRAL_REEL_SEEDS,
  VIRAL_REEL_TRACKS,
} from './server/musicCatalog.ts';
import {
  analyzePhotoVibeWithGemini,
  warmPhotoSceneEmbeddings,
} from './server/photoVibeEngine.ts';
import {
  rankRecognizedTracks,
  recognizeAudioWithGemini,
} from './server/audioRecognizeEngine.ts';
import {
  CutoutDurationExceededError,
  isolateInstrumentalTrack,
  MAX_CUTOUT_DURATION_SEC,
} from './server/cutoutMusicEngine.ts';
import { attachAdminHub, isOwnerEmail } from './server/adminHub.ts';
import { attachSocialHub } from './server/socialHub.ts';
import type {
  AppStateData,
  ArtistSummary,
  ArtistsResponse,
  AudioPreset,
  AudioRecognitionResponse,
  AuthAccount,
  CommentItem,
  FeedPersonalizationConfig,
  FeedResponse,
  ImageSongMatchResponse,
  ListenerSignals,
  Playlist,
  SongStatus,
  TimeOfDayMode,
  TimeOfDaySlot,
  Track,
} from './src/types.ts';

let geminiClientInstance: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!geminiClientInstance) {
    geminiClientInstance = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return geminiClientInstance;
}

const VALID_TIME_OF_DAY_SLOTS = new Set<TimeOfDaySlot>([
  'morning',
  'noon',
  'afternoon',
  'evening',
  'night',
  'late_night',
]);

const VALID_TIME_OF_DAY_MODES = new Set<TimeOfDayMode>([
  'auto',
  'morning',
  'noon',
  'afternoon',
  'evening',
  'night',
  'late_night',
]);

interface TimeOfDayProfile {
  label: string;
  reasonPrefix: string;
  preferredMoods: string[];
  queries: Array<{ query: string; language: string; genre: string }>;
}

const TIME_OF_DAY_PROFILES: Record<TimeOfDaySlot, TimeOfDayProfile> = {
  morning: {
    label: 'Morning',
    reasonPrefix: 'Morning Mix · Fresh soulful start to your day',
    preferredMoods: ['chill', 'focus'],
    queries: [
      { query: 'morning refreshing new hindi acoustic indie songs 2024 2025 official', language: 'Hindi', genre: 'Morning Acoustic' },
      { query: 'morning fresh new bangla indie pop songs 2024 2025 official', language: 'Bengali', genre: 'Morning Bangla' },
      { query: 'good morning feel good new english pop songs 2024 2025 official', language: 'English', genre: 'Morning Pop' },
      { query: 'morning chill hindi unplugged lofi new version songs 2024 2025', language: 'Hindi', genre: 'Morning Chill' },
      { query: 'morning refreshing new punjabi telugu marathi songs 2024 2025 official', language: 'Punjabi', genre: 'Morning Melody' },
    ],
  },
  noon: {
    label: 'Noon',
    reasonPrefix: 'Noon Mix · Upbeat midday energy & hits',
    preferredMoods: ['party', 'workout'],
    queries: [
      { query: 'upbeat new hindi dance pop hit songs 2024 2025 official music video', language: 'Hindi', genre: 'Midday Hits' },
      { query: 'energetic english pop top chart songs official music video 2025', language: 'English', genre: 'Midday Pop' },
      { query: 'upbeat punjabi bhangra pop trending hit songs 2025 official video', language: 'Punjabi', genre: 'Midday Punjabi' },
      { query: 'trending bangla upbeat modern songs 2024 2025 official music video', language: 'Bengali', genre: 'Midday Bangla' },
      { query: 'telugu tamil energetic hit songs 2025 official music video', language: 'Telugu', genre: 'Midday Tollywood' },
    ],
  },
  afternoon: {
    label: 'Afternoon',
    reasonPrefix: 'Afternoon Mix · Breezy indie & mellow grooves',
    preferredMoods: ['lofi', 'focus', 'chill'],
    queries: [
      { query: 'afternoon chill new hindi indie acoustic lofi songs 2024 2025', language: 'Hindi', genre: 'Afternoon Indie' },
      { query: 'afternoon mellow new bangla acoustic indie songs 2024 2025 official', language: 'Bengali', genre: 'Afternoon Bangla' },
      { query: 'chill afternoon english indie pop lo-fi groove songs 2025 official', language: 'English', genre: 'Afternoon Chill' },
      { query: 'soothing new marathi telugu acoustic melody songs 2024 2025 official', language: 'Marathi', genre: 'Afternoon Melody' },
      { query: 'new bollywood unplugged acoustic lofi version songs 2024 2025', language: 'Hindi', genre: 'Unplugged Focus' },
    ],
  },
  evening: {
    label: 'Evening',
    reasonPrefix: 'Evening Mix · Golden-hour chai & sunset vibes',
    preferredMoods: ['chill', 'lofi'],
    queries: [
      { query: 'evening romantic new hindi indie soulful songs 2024 2025 official', language: 'Hindi', genre: 'Evening Romantic' },
      { query: 'evening new bengali romantic indie songs 2024 2025 official', language: 'Bengali', genre: 'Evening Bangla' },
      { query: 'golden hour sunset drive new english r&b pop songs 2025 official', language: 'English', genre: 'Sunset Drive' },
      { query: 'evening smooth new punjabi romantic melody songs 2024 2025 official', language: 'Punjabi', genre: 'Evening Punjabi' },
      { query: 'sunset chill new tamil telugu romantic hit songs 2024 2025 official', language: 'Tamil', genre: 'Evening Melody' },
    ],
  },
  night: {
    label: 'Night',
    reasonPrefix: 'Night Mix · Romantic slow jams & night drive',
    preferredMoods: ['chill', 'sad', 'lofi'],
    queries: [
      { query: 'night drive romantic new hindi slow songs 2024 2025 official video', language: 'Hindi', genre: 'Night Romantic' },
      { query: 'night peaceful new bangla romantic indie songs 2024 2025 official', language: 'Bengali', genre: 'Night Bangla' },
      { query: 'late evening night drive new english r&b slow jam songs 2025 official', language: 'English', genre: 'Night R&B' },
      { query: 'night soulful new punjabi urdu indie romantic songs 2024 2025 official', language: 'Punjabi', genre: 'Night Soul' },
      { query: 'hindi slowed reverb lofi romantic new version songs 2024 2025', language: 'Hindi', genre: 'Night Lo-Fi' },
    ],
  },
  late_night: {
    label: 'Late Night',
    reasonPrefix: 'Late Night Mix · Midnight lo-fi & quiet ballads',
    preferredMoods: ['lofi', 'sad', 'chill'],
    queries: [
      { query: 'midnight hindi lofi slow reverb new version songs 2024 2025', language: 'Hindi', genre: 'Midnight Lo-Fi' },
      { query: 'late night new bengali acoustic quiet songs 2024 2025 official', language: 'Bengali', genre: 'Midnight Bangla' },
      { query: 'midnight chill ambient new english dream pop songs 2025 official', language: 'English', genre: 'Midnight Ambient' },
      { query: 'late night emotional bollywood unplugged new version songs 2024 2025', language: 'Hindi', genre: 'Midnight Ballads' },
      { query: 'quiet midnight piano acoustic lo-fi chill beats 2025 music', language: 'English', genre: 'Midnight Chill' },
    ],
  },
};

function getServerTimeOfDaySlot(): TimeOfDaySlot {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 15) return 'noon';
  if (hour >= 15 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 21) return 'evening';
  if (hour >= 21 && hour <= 23) return 'night';
  return 'late_night';
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  const prefix = `${flag}=`;
  const inline = process.argv.find((a) => a.startsWith(prefix));
  return inline ? inline.slice(prefix.length) : undefined;
}

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const PORT = Number(resolveCliArg('--port') || process.env.PORT) || 3000;
const HOST = resolveCliArg('--host') || '0.0.0.0';
const DATA_DIR = path.resolve(__dirname, 'data');
const ACCOUNTS_DIR = path.resolve(DATA_DIR, 'accounts');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const CUTOUTS_DIR = path.resolve(DATA_DIR, 'cutouts');
const AUTH_USERS_PATH = path.resolve(DATA_DIR, 'auth-users.json');
const ARTIST_AVATARS_PATH = path.resolve(DATA_DIR, 'artist-avatars.json');
const FIREBASE_CONFIG_PATH = path.resolve(__dirname, 'firebase-applet-config.json');

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const UPLOAD_ID_REGEX = /^(upload-[a-f0-9-]{36}|admin-[0-9]+-[a-f0-9]{6})$/i;
const SAFE_UPLOAD_FILE_REGEX = /^(admin-[0-9]+-[a-f0-9]{8}|[a-f0-9-]{36})\.(mp3|wav|m4a|ogg|flac|aac|webm)$/i;
const CUTOUT_ID_REGEX = /^cutout-[a-f0-9-]{36}$/i;
const SAFE_CUTOUT_FILE_REGEX = /^[a-f0-9-]{36}\.mp3$/i;
const GUEST_ID_REGEX = /^RECO-G-[A-Z0-9]{6,16}$/;
const SAFE_UID_REGEX = /^[a-zA-Z0-9_:-]{4,128}$/;

function loadFirebaseWebApiKey(): string {
  try {
    if (!fs.existsSync(FIREBASE_CONFIG_PATH)) return '';
    const parsed = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8')) as { apiKey?: unknown };
    return typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_WEB_API_KEY = loadFirebaseWebApiKey();

interface AccountContext {
  scopeKey: string;
  kind: 'user' | 'guest' | 'ephemeral';
  uid: string;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
}

const activeSessions = new Map<string, { uid: string; email?: string; displayName?: string; expiresAt: number }>();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface VerifiedFirebaseTokenEntry {
  uid: string;
  email?: string;
  emailVerified: boolean;
  displayName?: string;
  expiresAt: number;
}

const firebaseTokenCache = new Map<string, VerifiedFirebaseTokenEntry>();
const FIREBASE_TOKEN_CACHE_TTL_MS = 5 * 60 * 1000;

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email?: string; emailVerified: boolean; displayName?: string } | null> {
  if (!idToken || idToken.length < 40 || idToken.length > 6000 || !FIREBASE_WEB_API_KEY) {
    return null;
  }
  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = firebaseTokenCache.get(tokenHash);
  if (cached) {
    if (Date.now() < cached.expiresAt) {
      return {
        uid: cached.uid,
        email: cached.email,
        emailVerified: cached.emailVerified,
        displayName: cached.displayName,
      };
    }
    firebaseTokenCache.delete(tokenHash);
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        disabled?: boolean;
      }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || user.disabled || !SAFE_UID_REGEX.test(user.localId)) {
      return null;
    }

    if (firebaseTokenCache.size > 500) {
      const oldest = firebaseTokenCache.keys().next().value;
      if (oldest) firebaseTokenCache.delete(oldest);
    }
    const entry: VerifiedFirebaseTokenEntry = {
      uid: user.localId,
      email: typeof user.email === 'string' ? user.email.slice(0, 160) : undefined,
      emailVerified: Boolean(user.emailVerified),
      displayName: typeof user.displayName === 'string' ? user.displayName.slice(0, 60) : undefined,
      expiresAt: Date.now() + FIREBASE_TOKEN_CACHE_TTL_MS,
    };
    firebaseTokenCache.set(tokenHash, entry);
    return {
      uid: entry.uid,
      email: entry.email,
      emailVerified: entry.emailVerified,
      displayName: entry.displayName,
    };
  } catch {
    return null;
  }
}

async function resolveRequestAccount(
  req: express.Request
): Promise<{ ctx: AccountContext } | { error: string; status: number }> {
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      return { error: 'Invalid authentication token.', status: 401 };
    }
    // 1. Check server-issued scrypt password session token
    const session = activeSessions.get(token);
    if (session) {
      if (Date.now() > session.expiresAt) {
        activeSessions.delete(token);
        return { error: 'Session expired. Please log in again.', status: 401 };
      }
      if (!SAFE_UID_REGEX.test(session.uid)) {
        return { error: 'Invalid session account.', status: 401 };
      }
      return {
        ctx: {
          scopeKey: `user:${session.uid}`,
          kind: 'user',
          uid: session.uid,
          email: session.email,
          emailVerified: false,
          displayName: session.displayName,
        },
      };
    }

    // 2. Verify live Firebase ID Token (Google / Firebase Email Auth)
    const verified = await verifyFirebaseIdToken(token);
    if (!verified) {
      return { error: 'Invalid or expired authentication token.', status: 401 };
    }
    return {
      ctx: {
        scopeKey: `user:${verified.uid}`,
        kind: 'user',
        uid: verified.uid,
        email: verified.email,
        emailVerified: verified.emailVerified,
        displayName: verified.displayName,
      },
    };
  }

  // 3. Guest session strictly scoped to unique X-Reco-Guest-Id header
  const rawGuestId =
    typeof req.headers['x-reco-guest-id'] === 'string'
      ? req.headers['x-reco-guest-id'].trim().toUpperCase()
      : '';
  if (rawGuestId && GUEST_ID_REGEX.test(rawGuestId)) {
    return {
      ctx: {
        scopeKey: `guest:${rawGuestId}`,
        kind: 'guest',
        uid: rawGuestId,
      },
    };
  }

  // 4. Ephemeral clean state (never persisted, never touches any real user or guest account)
  return {
    ctx: {
      scopeKey: 'guest:ephemeral',
      kind: 'ephemeral',
      uid: 'ephemeral',
    },
  };
}
const ALLOWED_AUDIO_MIME_TO_EXT: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/webm': 'webm',
};
const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  webm: 'audio/webm',
};

// 15-minute in-memory response cache to protect YouTube Data API v3 daily quota
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}
const apiCache = new Map<string, CacheEntry<FeedResponse>>();
const CACHE_TTL_MS = 15 * 60 * 1000;

function getCached(key: string): FeedResponse | null {
  const hit = apiCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    apiCache.delete(key);
    return null;
  }
  return hit.data;
}

function setCached(key: string, data: FeedResponse) {
  if (apiCache.size > 120) {
    const firstKey = apiCache.keys().next().value;
    if (firstKey) apiCache.delete(firstKey);
  }
  apiCache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

// Deterministic seeded pseudo-random generator for session-fresh shuffling
function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let s = hashSeed(seedStr) || 1;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function formatDurationISO(iso?: string): string {
  if (!iso) return '3:30';
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return '3:30';
  const hrs = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const secs = Number(m[3] || 0);
  const secPad = secs < 10 ? `0${secs}` : `${secs}`;
  if (hrs > 0) {
    const minPad = mins < 10 ? `0${mins}` : `${mins}`;
    return `${hrs}:${minPad}:${secPad}`;
  }
  return `${mins}:${secPad}`;
}

function formatCompactCount(raw?: string | number): string {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return '1.2M';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function parseDurationToSeconds(duration?: string): number {
  if (!duration || typeof duration !== 'string') return 0;
  const parts = duration
    .trim()
    .split(':')
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return 0;
}

const LONG_FORM_MIX_REGEX =
  /\b(30\s*min(?:ute)?s?|45\s*min(?:ute)?s?|60\s*min(?:ute)?s?|1\s*hour|2\s*hour|3\s*hour|nonstop|non-stop|jukebox|full\s*album|mashup\s*mix|lofi\s*mix(?:tape)?|lo-fi\s*hip\s*hop\s*mix|study\s*session|study\s*mix|sleep\s*music|audio\s*mix|mega\s*mix|continuous\s*mix|playlist\s*mix)\b/i;

/**
 * Returns true if a track is a 30+ minute audio mix or long-form compilation.
 * Excluded from Home Feed & Explore Feeds and reallocated to Search.
 */
function isLongFormAudioMix(track: Track): boolean {
  const secs = parseDurationToSeconds(track.duration);
  if (secs >= 1800) return true;
  if (LONG_FORM_MIX_REGEX.test(track.title)) return true;
  return false;
}

const NEW_VERSION_REGEX =
  /\b(lofi|lo-fi|lo\s*fi|slowed|reverb|remix|reprise|recreated|reboot|revamp|unplugged|acoustic|cover|new\s*version|modern\s*version|reimagined|phonk|flip|mashup|edm|chill\s*version|coke\s*studio|drill|trap|2\.0|2022|2023|2024|2025|2026)\b/i;

const OLD_VINTAGE_REGEX =
  /\b(194\d|195\d|196\d|197\d|198\d|199\d|200[0-9]|50s|60s|70s|80s|90s|retro|evergreen|golden\s*era|golden\s*retro|old\s*hindi|old\s*bollywood|purane|old\s*is\s*gold|classic\s*retro|vintage|kishore\s*kumar|mukesh|lata\s*mangeshkar|mohammed\s*rafi|mohd\.?\s*rafi|asha\s*bhosle|manna\s*dey|hemanta|hemant\s*kumar|kumar\s*sanu|alka\s*yagnik|udit\s*narayan|jagjit\s*singh|r\.?d\.?\s*burman|s\.?d\.?\s*burman|geeta\s*dutt|talat\s*mahmood|mahendra\s*kapoor|anuradha\s*paudwal|kavita\s*krishnamurthy|saregama|shemaroo\s*filmi\s*gaane|ultra\s*bollywood|gaane\s*sune\s*ansune|goldmines\s*gaane|rajshri|mark\s*bernes|wham!)\b/i;

/**
 * Keeps the Home Feed fresh & modern:
 * - Blocks un-remixed vintage/old original recordings (50s–2000s classics, pre-2018 uploads, retro originals).
 * - ALLOWS older songs ONLY if they are a NEW version (Lo-Fi, Slowed + Reverb, Remix, Unplugged, Cover, Recreated, 2022–2026).
 */
function isUnremixedOldTrack(track: Track): boolean {
  const hay = `${track.title || ''} ${track.artist || ''} ${track.genre || ''}`;
  if (NEW_VERSION_REGEX.test(hay)) return false;
  if (track.mood === 'retro') return true;
  if (OLD_VINTAGE_REGEX.test(hay)) return true;
  if (track.publishedAt) {
    const yr = new Date(track.publishedAt).getFullYear();
    if (Number.isFinite(yr) && yr > 1900 && yr < 2018) return true;
  }
  return false;
}

function validateTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const videoId = typeof obj.videoId === 'string' ? obj.videoId.trim() : '';
  const isUploadedId = UPLOAD_ID_REGEX.test(videoId);
  const isCutoutId = CUTOUT_ID_REGEX.test(videoId);
  if (!VIDEO_ID_REGEX.test(videoId) && !isUploadedId && !isCutoutId) return null;
  const title = sanitizeText(obj.title, 180) || 'Untitled Track';
  const artist = sanitizeText(obj.artist, 120) || 'Unknown Artist';
  const thumbnail =
    typeof obj.thumbnail === 'string' &&
    (obj.thumbnail.startsWith('https://') || obj.thumbnail.startsWith('/src/assets/images/'))
      ? obj.thumbnail.slice(0, 300)
      : isUploadedId || isCutoutId
        ? ''
        : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const rawAudioUrl = typeof obj.audioUrl === 'string' ? obj.audioUrl : '';
  const isValidUploadAudio =
    rawAudioUrl.startsWith('/api/uploads/') &&
    SAFE_UPLOAD_FILE_REGEX.test(rawAudioUrl.slice('/api/uploads/'.length));
  const isValidCutoutAudio =
    rawAudioUrl.startsWith('/api/cutouts/') &&
    SAFE_CUTOUT_FILE_REGEX.test(rawAudioUrl.slice('/api/cutouts/'.length));
  const audioUrl = isValidUploadAudio || isValidCutoutAudio ? rawAudioUrl : undefined;
  const sourceVideoIdRaw = sanitizeText(obj.sourceVideoId, 64);
  const sourceVideoId =
    VIDEO_ID_REGEX.test(sourceVideoIdRaw) || UPLOAD_ID_REGEX.test(sourceVideoIdRaw)
      ? sourceVideoIdRaw
      : undefined;

  return {
    videoId,
    title,
    artist,
    channelId: sanitizeText(obj.channelId, 64) || undefined,
    thumbnail,
    duration: sanitizeText(obj.duration, 16) || undefined,
    viewCount: sanitizeText(obj.viewCount, 24) || undefined,
    likeCount: typeof obj.likeCount === 'number' && Number.isFinite(obj.likeCount) ? obj.likeCount : undefined,
    publishedAt: sanitizeText(obj.publishedAt, 40) || undefined,
    mood: sanitizeText(obj.mood, 32) || undefined,
    genre: sanitizeText(obj.genre, 40) || undefined,
    language: sanitizeText(obj.language, 32) || undefined,
    audioUrl,
    isUploaded: Boolean(obj.isUploaded && isValidUploadAudio),
    isCutout: Boolean((obj.isCutout || isCutoutId) && isValidCutoutAudio),
    sourceVideoId,
    cutoutAt: sanitizeText(obj.cutoutAt, 40) || undefined,
    fileSizeBytes:
      typeof obj.fileSizeBytes === 'number' && Number.isFinite(obj.fileSizeBytes)
        ? obj.fileSizeBytes
        : undefined,
    playedAt: sanitizeText(obj.playedAt, 40) || undefined,
    playedDay: /^\d{4}-\d{2}-\d{2}$/.test(String(obj.playedDay || ''))
      ? String(obj.playedDay)
      : undefined,
  };
}

// Primary YouTube Data API v3 integration (server-side only via process.env.YOUTUBE_API_KEY)
async function queryYouTubeDataApi(
  query: string,
  maxResults = 15,
  pageToken?: string
): Promise<{ tracks: Track[]; nextPageToken?: string } | null> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) return null;

  try {
    const searchUrl = new URL(`${YOUTUBE_API_BASE}/search`);
    searchUrl.searchParams.set('part', 'snippet');
    searchUrl.searchParams.set('type', 'video');
    searchUrl.searchParams.set('videoEmbeddable', 'true');
    searchUrl.searchParams.set('videoCategoryId', '10'); // Music category
    searchUrl.searchParams.set('maxResults', String(Math.min(Math.max(maxResults, 1), 25)));
    searchUrl.searchParams.set('q', query);
    searchUrl.searchParams.set('key', apiKey);
    if (pageToken) {
      searchUrl.searchParams.set('pageToken', pageToken);
    }

    const searchRes = await fetch(searchUrl.toString(), { signal: AbortSignal.timeout(6000) });
    if (!searchRes.ok) {
      return null;
    }

    const searchJson = (await searchRes.json()) as {
      nextPageToken?: string;
      items?: Array<{
        id?: { videoId?: string };
        snippet?: {
          title?: string;
          channelTitle?: string;
          channelId?: string;
          publishedAt?: string;
          thumbnails?: {
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
        };
      }>;
    };

    const items = searchJson.items || [];
    const videoIds = items
      .map((it) => it.id?.videoId)
      .filter((id): id is string => Boolean(id && VIDEO_ID_REGEX.test(id)));

    if (videoIds.length === 0) return null;

    // Fetch statistics & duration in a single batched /videos call
    const statsMap = new Map<string, { duration: string; viewCount: string; likeCount: number }>();
    try {
      const detailsUrl = new URL(`${YOUTUBE_API_BASE}/videos`);
      detailsUrl.searchParams.set('part', 'contentDetails,statistics');
      detailsUrl.searchParams.set('id', videoIds.join(','));
      detailsUrl.searchParams.set('key', apiKey);

      const detailsRes = await fetch(detailsUrl.toString(), { signal: AbortSignal.timeout(5000) });
      if (detailsRes.ok) {
        const detailsJson = (await detailsRes.json()) as {
          items?: Array<{
            id?: string;
            contentDetails?: { duration?: string };
            statistics?: { viewCount?: string; likeCount?: string };
          }>;
        };
        for (const d of detailsJson.items || []) {
          if (d.id) {
            statsMap.set(d.id, {
              duration: formatDurationISO(d.contentDetails?.duration),
              viewCount: formatCompactCount(d.statistics?.viewCount),
              likeCount: Number(d.statistics?.likeCount) || 1200,
            });
          }
        }
      }
    } catch {
      // Proceed cleanly with search snippets even if stats batch times out
    }

    const tracks: Track[] = [];
    for (const item of items) {
      const vid = item.id?.videoId;
      if (!vid || !VIDEO_ID_REGEX.test(vid)) continue;
      const stats = statsMap.get(vid);
      const rawThumb =
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

      tracks.push({
        videoId: vid,
        title: decodeHtmlEntities(item.snippet?.title || 'Untitled Track'),
        artist: decodeHtmlEntities(item.snippet?.channelTitle || 'YouTube Music').replace(/ - Topic$/, ''),
        channelId: item.snippet?.channelId,
        thumbnail: rawThumb.startsWith('https://') ? rawThumb : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        duration: stats?.duration || '3:40',
        viewCount: stats?.viewCount || '1.4M',
        likeCount: stats?.likeCount || 2400,
        publishedAt: item.snippet?.publishedAt,
      });
    }

    return { tracks, nextPageToken: searchJson.nextPageToken };
  } catch {
    return null;
  }
}

// Primary YouTube Data API v3 Trending Music chart
async function queryYouTubeTrendingApi(maxResults = 15): Promise<Track[] | null> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) return null;

  try {
    const url = new URL(`${YOUTUBE_API_BASE}/videos`);
    url.searchParams.set('part', 'snippet,contentDetails,statistics');
    url.searchParams.set('chart', 'mostPopular');
    url.searchParams.set('videoCategoryId', '10');
    url.searchParams.set('maxResults', String(Math.min(Math.max(maxResults, 1), 25)));
    url.searchParams.set('key', apiKey);

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          channelTitle?: string;
          channelId?: string;
          publishedAt?: string;
          thumbnails?: { high?: { url?: string }; medium?: { url?: string } };
        };
        contentDetails?: { duration?: string };
        statistics?: { viewCount?: string; likeCount?: string };
      }>;
    };

    const tracks: Track[] = [];
    for (const item of json.items || []) {
      if (!item.id || !VIDEO_ID_REGEX.test(item.id)) continue;
      const thumb =
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`;
      tracks.push({
        videoId: item.id,
        title: decodeHtmlEntities(item.snippet?.title || 'Trending Song'),
        artist: decodeHtmlEntities(item.snippet?.channelTitle || 'Artist').replace(/ - Topic$/, ''),
        channelId: item.snippet?.channelId,
        thumbnail: thumb.startsWith('https://') ? thumb : `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
        duration: formatDurationISO(item.contentDetails?.duration),
        viewCount: formatCompactCount(item.statistics?.viewCount),
        likeCount: Number(item.statistics?.likeCount) || 5000,
        publishedAt: item.snippet?.publishedAt,
      });
    }
    return tracks.length > 0 ? tracks : null;
  } catch {
    return null;
  }
}

// Secondary live fallback: Strictly allowlisted YouTube search page parser
// Ensures dynamic queries work live even before YOUTUBE_API_KEY is added to Secrets
async function queryYouTubePublicSearch(query: string, limit = 14): Promise<Track[] | null> {
  try {
    const searchUrl = new URL('https://www.youtube.com/results');
    searchUrl.searchParams.set('search_query', `${query} official music`);
    searchUrl.searchParams.set('sp', 'EgIQAQ%3D%3D'); // Videos only filter

    const res = await fetch(searchUrl.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(4500),
    });

    if (!res.ok) return null;
    const html = await res.text();
    const marker = 'var ytInitialData = ';
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return null;

    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx === -1) return null;

    const rawJson = html.slice(jsonStart, endIdx);
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;

    const tracks: Track[] = [];
    const seen = new Set<string>();

    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object' || tracks.length >= limit) return;
      if (Array.isArray(node)) {
        for (const el of node) walk(el);
        return;
      }
      const record = node as Record<string, unknown>;
      if (record.videoRenderer && typeof record.videoRenderer === 'object') {
        const vr = record.videoRenderer as Record<string, unknown>;
        const vid = typeof vr.videoId === 'string' ? vr.videoId : '';
        if (VIDEO_ID_REGEX.test(vid) && !seen.has(vid)) {
          seen.add(vid);
          const titleRuns = (vr.title as { runs?: Array<{ text?: string }> })?.runs;
          const ownerRuns = (vr.ownerText as { runs?: Array<{ text?: string }> })?.runs;
          const lengthText = (vr.lengthText as { simpleText?: string })?.simpleText;
          const viewText = (vr.shortViewCountText as { simpleText?: string })?.simpleText;

          const title = titleRuns?.map((r) => r.text).join('') || '';
          const artist = (ownerRuns?.[0]?.text || 'YouTube Music').replace(/ - Topic$/, '');

          // Skip ultra-long live streams or shorts with missing length when we want music tracks
          if (title && lengthText) {
            tracks.push({
              videoId: vid,
              title: sanitizeText(title, 180),
              artist: sanitizeText(artist, 120),
              thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              duration: sanitizeText(lengthText, 16),
              viewCount: sanitizeText(viewText?.replace(/ views?/i, ''), 24) || '1.8M',
              likeCount: 1500 + ((hashSeed(vid) % 9000)),
            });
          }
        }
      }
      for (const value of Object.values(record)) {
        if (value && typeof value === 'object') {
          walk(value);
        }
      }
    };

    walk(parsed);
    return tracks.length > 0 ? tracks : null;
  } catch {
    return null;
  }
}

// Clean, isolated per-account state factory (never seeds another account's history/likes/playlists)
function getDefaultState(ctx?: AccountContext): AppStateData {
  const isSignedIn = ctx?.kind === 'user';
  const defaultName = isSignedIn
    ? sanitizeText(ctx.displayName || ctx.email?.split('@')[0], 60) || 'RECO Listener'
    : 'Guest Account';
  const handleSlug = defaultName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'listener';
  const defaultHandle = isSignedIn
    ? `@${handleSlug}`
    : ctx?.kind === 'guest'
      ? `@guest_${ctx.uid.slice(-6).toLowerCase()}`
      : '@guest';
  const defaultBio = isSignedIn
    ? ''
    : 'Listening in guest mode. Sign in with Google or Password to sync your profile and preferences.';

  return {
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
    profile: {
      name: defaultName,
      handle: defaultHandle,
      bio: defaultBio,
      preferredMoods: ['chill', 'lofi', 'party'],
      preferredLanguages: ['Hindi', 'Bengali', 'English', 'Punjabi', 'Telugu', 'Marathi'],
    },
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
}

const accountStoreCache = new Map<string, AppStateData>();
const MAX_CACHED_ACCOUNTS = 200;

function getAccountStorePath(scopeKey: string): string {
  const safeFileName = `${crypto.createHash('sha256').update(scopeKey).digest('hex').slice(0, 40)}.json`;
  const resolved = path.resolve(ACCOUNTS_DIR, safeFileName);
  if (!resolved.startsWith(ACCOUNTS_DIR + path.sep)) {
    throw new Error('Invalid account storage path.');
  }
  return resolved;
}

function hydrateAccountStateFromRaw(rawText: string, ctx: AccountContext): AppStateData {
  const parsed = JSON.parse(rawText) as Partial<AppStateData>;
  const defaults = getDefaultState(ctx);
  const rawSignals = (parsed.signals || {}) as Partial<ListenerSignals>;
  const rawPers = (parsed.personalization || {}) as Partial<FeedPersonalizationConfig>;
  const cleanTrackList = (arr: unknown): Track[] =>
    Array.isArray(arr)
      ? arr.filter((t): t is Track =>
          Boolean(t && typeof t === 'object' && typeof (t as Track).videoId === 'string' && (t as Track).videoId)
        )
      : [];
  const cleanPlaylists = (arr: unknown): Playlist[] =>
    Array.isArray(arr)
      ? arr
          .filter((p): p is Playlist =>
            Boolean(p && typeof p === 'object' && typeof (p as Playlist).name === 'string')
          )
          .map((p) => {
            const seen = new Set<string>();
            const validTracks = cleanTrackList(p.tracks).filter((t) => {
              if (seen.has(t.videoId)) return false;
              seen.add(t.videoId);
              return true;
            });
            return { ...p, tracks: validTracks };
          })
      : defaults.playlists;

  return {
    likedTracks: Array.isArray(parsed.likedTracks) ? cleanTrackList(parsed.likedTracks) : defaults.likedTracks,
    savedTracks: Array.isArray(parsed.savedTracks) ? cleanTrackList(parsed.savedTracks) : defaults.savedTracks,
    downloadedTracks: Array.isArray(parsed.downloadedTracks)
      ? cleanTrackList(parsed.downloadedTracks)
      : defaults.downloadedTracks,
    uploadedTracks: Array.isArray(parsed.uploadedTracks)
      ? cleanTrackList(parsed.uploadedTracks)
      : defaults.uploadedTracks,
    cutoutTracks: Array.isArray(parsed.cutoutTracks)
      ? cleanTrackList(parsed.cutoutTracks)
      : defaults.cutoutTracks,
    history: Array.isArray(parsed.history) ? cleanTrackList(parsed.history) : defaults.history,
    playlists: Array.isArray(parsed.playlists) ? cleanPlaylists(parsed.playlists) : defaults.playlists,
    songBioTracks: Array.isArray(parsed.songBioTracks)
      ? cleanTrackList(parsed.songBioTracks)
      : defaults.songBioTracks,
    songStatus: (() => {
      const rawStatus = parsed.songStatus as Partial<SongStatus> | null | undefined;
      if (!rawStatus || typeof rawStatus !== 'object') return null;
      const validTrack = validateTrack(rawStatus.track);
      if (!validTrack) return null;
      const startSec = Number.isFinite(Number(rawStatus.startSec))
        ? Math.max(0, Math.floor(Number(rawStatus.startSec)))
        : 0;
      const endSec = Number.isFinite(Number(rawStatus.endSec))
        ? Math.max(startSec + 5, Math.min(startSec + 60, Math.floor(Number(rawStatus.endSec))))
        : startSec + 30;
      const label =
        typeof rawStatus.label === 'string' && rawStatus.label.trim()
          ? rawStatus.label.trim().slice(0, 60)
          : '30s Highlight';
      const setAt = typeof rawStatus.setAt === 'string' ? rawStatus.setAt : new Date().toISOString();
      return { track: validTrack, startSec, endSec, label, setAt };
    })(),
    followedArtists: Array.isArray(parsed.followedArtists) ? parsed.followedArtists : defaults.followedArtists,
    comments: parsed.comments && typeof parsed.comments === 'object' ? parsed.comments : defaults.comments,
    profile: { ...defaults.profile, ...(parsed.profile || {}) },
    settings: {
      ...defaults.settings,
      ...(parsed.settings || {}),
      autoPlay: true,
    },
    signals: {
      searchCounts:
        rawSignals.searchCounts && typeof rawSignals.searchCounts === 'object'
          ? rawSignals.searchCounts
          : defaults.signals.searchCounts,
      sharedTracks: Array.isArray(rawSignals.sharedTracks)
        ? rawSignals.sharedTracks
        : defaults.signals.sharedTracks,
      artistViews:
        rawSignals.artistViews && typeof rawSignals.artistViews === 'object'
          ? rawSignals.artistViews
          : defaults.signals.artistViews,
    },
    personalization: {
      ...defaults.personalization,
      ...rawPers,
      timeOfDayEnabled:
        typeof rawPers.timeOfDayEnabled === 'boolean'
          ? rawPers.timeOfDayEnabled
          : defaults.personalization.timeOfDayEnabled,
      timeOfDayMode:
        typeof rawPers.timeOfDayMode === 'string' &&
        VALID_TIME_OF_DAY_MODES.has(rawPers.timeOfDayMode as TimeOfDayMode)
          ? (rawPers.timeOfDayMode as TimeOfDayMode)
          : defaults.personalization.timeOfDayMode,
      boostedTerms: Array.isArray(rawPers.boostedTerms)
        ? rawPers.boostedTerms.filter((t): t is string => typeof t === 'string').slice(0, 12)
        : defaults.personalization.boostedTerms,
    },
  };
}

function getAccountState(ctx: AccountContext): AppStateData {
  if (ctx.kind === 'ephemeral') {
    return getDefaultState(ctx);
  }
  const hit = accountStoreCache.get(ctx.scopeKey);
  if (hit) return hit;

  let loaded: AppStateData;
  try {
    const filePath = getAccountStorePath(ctx.scopeKey);
    if (fs.existsSync(filePath)) {
      loaded = hydrateAccountStateFromRaw(fs.readFileSync(filePath, 'utf8'), ctx);
    } else {
      loaded = getDefaultState(ctx);
    }
  } catch {
    loaded = getDefaultState(ctx);
  }

  if (accountStoreCache.size >= MAX_CACHED_ACCOUNTS) {
    const oldestKey = accountStoreCache.keys().next().value;
    if (oldestKey) accountStoreCache.delete(oldestKey);
  }
  accountStoreCache.set(ctx.scopeKey, loaded);
  return loaded;
}

function saveAccountState(ctx: AccountContext, state: AppStateData) {
  if (ctx.kind === 'ephemeral') return;
  accountStoreCache.set(ctx.scopeKey, state);
  try {
    fs.mkdirSync(ACCOUNTS_DIR, { recursive: true });
    const filePath = getAccountStorePath(ctx.scopeKey);
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    // Non-fatal in read-only edge runtimes; state stays alive in memory per account
  }
}

function clampWeight(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(Math.max(Math.round(val), 0), 100);
}

function normalizeArtistKey(artistName: string): string {
  return artistName
    .split(/,|&|\bft\.?\b|\bfeat\.?\b/i)[0]
    .replace(/\s*-\s*Topic$/i, '')
    .trim();
}

function incrementArtistView(state: AppStateData, rawName: string, delta = 1) {
  const clean = sanitizeText(normalizeArtistKey(rawName), 100);
  if (!clean || clean.length < 2) return;
  const key = clean.toLowerCase();
  const prev = state.signals.artistViews[key];
  state.signals.artistViews[key] = {
    name: prev?.name || clean,
    views: Math.min((prev?.views || 0) + delta, 100_000),
    lastViewedAt: new Date().toISOString(),
  };
  const keys = Object.keys(state.signals.artistViews);
  if (keys.length > 150) {
    keys
      .sort((a, b) => (state.signals.artistViews[b]?.views || 0) - (state.signals.artistViews[a]?.views || 0))
      .slice(150)
      .forEach((k) => {
        delete state.signals.artistViews[k];
      });
  }
}

function incrementSearchSignal(state: AppStateData, rawQuery: string) {
  const clean = sanitizeText(rawQuery, 100).toLowerCase();
  if (!clean || clean.length < 2) return;
  state.signals.searchCounts[clean] = Math.min((state.signals.searchCounts[clean] || 0) + 1, 10_000);
  const keys = Object.keys(state.signals.searchCounts);
  if (keys.length > 100) {
    keys
      .sort((a, b) => (state.signals.searchCounts[b] || 0) - (state.signals.searchCounts[a] || 0))
      .slice(100)
      .forEach((k) => {
        delete state.signals.searchCounts[k];
      });
  }
}

async function startServer() {
  const app = express();
  let adminHubRef: ReturnType<typeof attachAdminHub> | null = null;
  const standardJsonParser = express.json({ limit: '256kb' });
  const restoreJsonParser = express.json({ limit: '4mb' });
  const customChangesJsonParser = express.json({ limit: '8mb' });
  const largeAdminUploadParser = express.json({ limit: '28mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/audio/recognize' || req.path === '/api/image/match-songs') {
      next();
      return;
    }
    if (req.path === '/api/admin/songs/upload') {
      largeAdminUploadParser(req, res, next);
      return;
    }
    if (
      req.path === '/api/admin/custom-changes/process' ||
      req.path === '/api/admin/custom-changes/save' ||
      req.path === '/api/admin/notice-board'
    ) {
      customChangesJsonParser(req, res, next);
      return;
    }
    if (req.path === '/api/social/restore' || req.path === '/api/state/restore') {
      restoreJsonParser(req, res, next);
      return;
    }
    standardJsonParser(req, res, next);
  });

  // Automatically filter out admin-blocked/deleted songs and include active admin uploads in feed/search/trending
  app.use((req, res, next) => {
    if (
      req.path !== '/api/feed' &&
      req.path !== '/api/search' &&
      req.path !== '/api/trending' &&
      !req.path.startsWith('/api/artists/')
    ) {
      next();
      return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (adminHubRef && body && typeof body === 'object' && Array.isArray((body as { tracks?: Track[] }).tracks)) {
        const payload = body as { tracks: Track[]; [k: string]: unknown };
        let filtered = payload.tracks.filter((t) => !adminHubRef!.isSongBlockedOrDeleted(t.videoId));
        const adminTracks = adminHubRef.getActiveAdminUploadedTracks();
        if (adminTracks.length > 0) {
          const existingIds = new Set(filtered.map((t) => t.videoId));
          if (req.path === '/api/search') {
            const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
            const matching = adminTracks.filter(
              (t) =>
                !existingIds.has(t.videoId) &&
                (!q ||
                  t.title.toLowerCase().includes(q) ||
                  t.artist.toLowerCase().includes(q) ||
                  (t.genre || '').toLowerCase().includes(q))
            );
            if (matching.length > 0) filtered = [...matching, ...filtered];
          } else if (req.path === '/api/feed' && !req.query.exclude) {
            const extra = adminTracks.filter((t) => !existingIds.has(t.videoId)).slice(0, 3);
            if (extra.length > 0) filtered = [...extra, ...filtered];
          }
        }
        return origJson({ ...payload, tracks: filtered });
      }
      return origJson(body);
    }) as typeof res.json;
    next();
  });

  // Helper to fetch tracks for a single query via API -> Live -> Empty
  async function fetchQueryTracks(query: string, maxResults = 14): Promise<{ tracks: Track[]; source: FeedResponse['source'] }> {
    const cacheKey = `feed:${query}`;
    const cached = getCached(cacheKey);
    if (cached) {
      return { tracks: cached.tracks, source: cached.source };
    }
    const apiRes = await queryYouTubeDataApi(query, maxResults);
    if (apiRes && apiRes.tracks.length > 0) {
      setCached(cacheKey, { tracks: apiRes.tracks, source: 'youtube_api', queryLabel: query });
      return { tracks: apiRes.tracks, source: 'youtube_api' };
    }
    const liveRes = await queryYouTubePublicSearch(query, maxResults);
    if (liveRes && liveRes.length > 0) {
      setCached(cacheKey, { tracks: liveRes, source: 'youtube_live', queryLabel: query });
      return { tracks: liveRes, source: 'youtube_live' };
    }
    return { tracks: [], source: 'catalog' };
  }

  // Cache resolved authentic YouTube tracks for each viral Instagram/status song seed
  const viralReelTrackCache = new Map<string, { track: Track; expiresAt: number }>();

  async function resolveSingleViralSeed(seedItem: (typeof VIRAL_REEL_SEEDS)[number]): Promise<Track> {
    const cacheKey = seedItem.query.toLowerCase();
    const hit = viralReelTrackCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      return hit.track;
    }
    try {
      const resData = await fetchQueryTracks(seedItem.query, 6);
      const valid =
        resData.tracks.find((t) => !isLongFormAudioMix(t) && !isUnremixedOldTrack(t)) ||
        resData.tracks.find((t) => !isLongFormAudioMix(t) && NEW_VERSION_REGEX.test(`${t.title} ${t.artist}`));
      if (valid) {
        const enriched: Track = {
          ...valid,
          mood: valid.mood || seedItem.fallback.mood,
          genre: seedItem.fallback.genre || valid.genre,
          language: seedItem.fallback.language || valid.language,
          matchReason: NEW_VERSION_REGEX.test(`${valid.title} ${valid.artist}`)
            ? 'Trending Reel · New Version Full Track'
            : 'Trending Reel · Viral Status Full Track',
        };
        viralReelTrackCache.set(cacheKey, {
          track: enriched,
          expiresAt: Date.now() + 30 * 60 * 1000,
        });
        return enriched;
      }
    } catch {
      // Fall back to curated full-track entry below
    }
    return { ...seedItem.fallback };
  }

  async function buildViralReelTracks(
    seedStr: string,
    targetCount: number,
    excludeSet: Set<string>,
    queryFilter?: string
  ): Promise<Track[]> {
    const cleanQ = (queryFilter || '').trim().toLowerCase();
    const pool = cleanQ
      ? VIRAL_REEL_SEEDS.filter((s) => {
          const hay = `${s.query} ${s.fallback.title} ${s.fallback.artist} ${s.fallback.genre || ''} ${s.fallback.language || ''}`.toLowerCase();
          return hay.includes(cleanQ);
        })
      : VIRAL_REEL_SEEDS;

    const ordered = seededShuffle(pool.length > 0 ? pool : VIRAL_REEL_SEEDS, `${seedStr}-viral-reels`);
    // Resolve a focused batch live on YouTube (capped for fast response) and merge curated entries cleanly
    const liveBatchSize = Math.min(ordered.length, Math.max(targetCount, 8), 10);
    const resolvedBatch = await Promise.all(ordered.slice(0, liveBatchSize).map((s) => resolveSingleViralSeed(s)));

    const out: Track[] = [];
    const seen = new Set<string>(excludeSet);
    const pushIfFresh = (t: Track) => {
      if (isLongFormAudioMix(t) || isUnremixedOldTrack(t)) return;
      if (seen.has(t.videoId)) return;
      seen.add(t.videoId);
      out.push(t);
    };

    for (const t of resolvedBatch) {
      pushIfFresh(t);
      if (out.length >= targetCount) break;
    }

    if (out.length < targetCount) {
      for (const s of ordered.slice(liveBatchSize)) {
        pushIfFresh({ ...s.fallback });
        if (out.length >= targetCount) break;
      }
    }

    return out;
  }

  // 1. Dynamic Vertical Feed Generator (80% Viral Reel Full Tracks on Home + Multi-Language Explore + Zero 30+ Min Mixes)
  app.get('/api/youtube/feed', async (req, res) => {
    const resolved = await resolveRequestAccount(req);
    if ('error' in resolved) {
      res.status(resolved.status).json({ error: resolved.error });
      return;
    }
    const { ctx } = resolved;
    const accountState = getAccountState(ctx);
    const rawSeed = sanitizeText(req.query.seed, 64) || String(Date.now());
    const seed = `${ctx.scopeKey}:${rawSeed}`;
    const mood = sanitizeText(req.query.mood, 32).toLowerCase();
    const genre = sanitizeText(req.query.genre, 40);
    const language = sanitizeText(req.query.language, 32);
    const languagesCsv = sanitizeText(req.query.languages, 400);
    const selectedLanguages = Array.from(
      new Set(
        [
          ...(language ? [language] : []),
          ...languagesCsv
            .split(',')
            .map((l) => l.trim())
            .filter(Boolean),
        ].slice(0, 12)
      )
    );
    const rawTimeOfDay = sanitizeText(req.query.timeOfDay, 20).toLowerCase();
    const requestedTimeOfDay: TimeOfDaySlot | undefined = VALID_TIME_OF_DAY_SLOTS.has(
      rawTimeOfDay as TimeOfDaySlot
    )
      ? (rawTimeOfDay as TimeOfDaySlot)
      : undefined;
    const excludeRaw = sanitizeText(req.query.exclude, 1200);
    const excludeSet = new Set(
      excludeRaw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => VIDEO_ID_REGEX.test(id))
    );
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 4), 24);

    // Default Home Page: 80% Trending Viral Instagram/Status Full Tracks + 20% Personalized/Discovery (Zero 30+ Min Mixes)
    if (!mood && !genre && selectedLanguages.length === 0) {
      const pers = accountState.personalization;
      const signals = accountState.signals;
      const timeOfDayActive = Boolean(pers.timeOfDayEnabled);
      const activeTimeSlot: TimeOfDaySlot | undefined = timeOfDayActive
        ? pers.timeOfDayMode !== 'auto'
          ? pers.timeOfDayMode
          : requestedTimeOfDay || getServerTimeOfDaySlot()
        : undefined;
      const todProfile = activeTimeSlot ? TIME_OF_DAY_PROFILES[activeTimeSlot] : null;

      // Build weighted signal queries from searches, likes, shares, saves, most-viewed artists, and manual boosted terms
      interface SignalQueryCandidate {
        query: string;
        score: number;
        reason: string;
        artistHint?: string;
        languageHint?: string;
      }

      const signalQueries: SignalQueryCandidate[] = [];
      const seenQueryKeys = new Set<string>();
      const pushSignalQuery = (cand: SignalQueryCandidate) => {
        const k = cand.query.toLowerCase().trim();
        if (!k || seenQueryKeys.has(k) || cand.score <= 0) return;
        seenQueryKeys.add(k);
        signalQueries.push(cand);
      };

      if (pers.enabled) {
        // 1. Manual boosted terms from Feed Setup
        for (const term of pers.boostedTerms || []) {
          pushSignalQuery({
            query: `${term} official music video songs`,
            score: 140,
            reason: `Boosted in your Feed Setup · ${term}`,
            artistHint: term,
          });
        }

        // 2. Most Searched Songs & Queries
        if (pers.searchWeight > 0) {
          const topSearches = Object.entries(signals.searchCounts)
            .filter(([, cnt]) => cnt > 0)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4);
          for (const [term, cnt] of topSearches) {
            pushSignalQuery({
              query: `${term} similar hit songs official music video`,
              score: (pers.searchWeight / 100) * (35 + Math.min(cnt, 10) * 8),
              reason: `Because you searched “${term}”`,
            });
          }
        }

        // 3. Most-Viewed Artists (views + followed)
        if (pers.artistViewWeight > 0) {
          const topViewedArtists = Object.values(signals.artistViews)
            .filter((a) => a.views > 0)
            .sort((a, b) => b.views - a.views)
            .slice(0, 4);
          for (const a of topViewedArtists) {
            pushSignalQuery({
              query: `${a.name} best songs official music video`,
              score: (pers.artistViewWeight / 100) * (38 + Math.min(a.views, 15) * 6),
              reason: `From your most-viewed artist · ${a.name}`,
              artistHint: a.name,
            });
          }
        }

        // 4. Shared Tracks
        if (pers.shareWeight > 0) {
          const topShared = [...signals.sharedTracks]
            .sort((a, b) => b.count - a.count)
            .slice(0, 3);
          for (const sh of topShared) {
            const leadArtist = normalizeArtistKey(sh.artist);
            pushSignalQuery({
              query: `${leadArtist} ${sh.genre || ''} official music video`.trim(),
              score: (pers.shareWeight / 100) * (36 + Math.min(sh.count, 8) * 7),
              reason: `Inspired by tracks you shared · ${leadArtist}`,
              artistHint: leadArtist,
              languageHint: sh.language,
            });
          }
        }

        // 5. Liked Tracks
        if (pers.likeWeight > 0) {
          const artistLikeCounts = new Map<string, { artist: string; count: number; language?: string }>();
          for (const t of accountState.likedTracks) {
            const lead = normalizeArtistKey(t.artist);
            if (!lead) continue;
            const k = lead.toLowerCase();
            const cur = artistLikeCounts.get(k);
            artistLikeCounts.set(k, {
              artist: cur?.artist || lead,
              count: (cur?.count || 0) + 1,
              language: cur?.language || t.language,
            });
          }
          const topLiked = Array.from(artistLikeCounts.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 3);
          for (const lk of topLiked) {
            pushSignalQuery({
              query: `${lk.artist} hit songs official music video`,
              score: (pers.likeWeight / 100) * (34 + Math.min(lk.count, 10) * 6),
              reason: `Similar to songs you liked · ${lk.artist}`,
              artistHint: lk.artist,
              languageHint: lk.language,
            });
          }
        }

        // 6. Saved Library Tracks
        if (pers.saveWeight > 0) {
          const artistSaveCounts = new Map<string, { artist: string; count: number; language?: string }>();
          for (const t of accountState.savedTracks) {
            const lead = normalizeArtistKey(t.artist);
            if (!lead) continue;
            const k = lead.toLowerCase();
            const cur = artistSaveCounts.get(k);
            artistSaveCounts.set(k, {
              artist: cur?.artist || lead,
              count: (cur?.count || 0) + 1,
              language: cur?.language || t.language,
            });
          }
          const topSaved = Array.from(artistSaveCounts.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 3);
          for (const sv of topSaved) {
            pushSignalQuery({
              query: `${sv.artist} official video songs`,
              score: (pers.saveWeight / 100) * (32 + Math.min(sv.count, 10) * 6),
              reason: `Matched from your saved library · ${sv.artist}`,
              artistHint: sv.artist,
              languageHint: sv.language,
            });
          }
        }
      }

      // Rank & select top personalized signal queries (rotated slightly by seed so regeneration stays fresh)
      signalQueries.sort((a, b) => b.score - a.score);
      const hasStrongSignals = pers.enabled && signalQueries.length > 0;
      const chosenSignals = hasStrongSignals
        ? signalQueries.slice(0, Math.min(signalQueries.length, 6))
        : [];
      const activeSignals =
        chosenSignals.length > 3
          ? [
              chosenSignals[0],
              chosenSignals[1],
              chosenSignals[2 + (hashSeed(`${seed}-sig`) % (chosenSignals.length - 2))],
            ]
          : chosenSignals;

      const langBuckets: Array<{ key: string; language: string; genre: string }> = [
        { key: 'hindiIndian', language: 'Hindi', genre: 'Trending Hindi' },
        { key: 'bengali', language: 'Bengali', genre: 'Bangla Hits' },
        { key: 'englishTrending', language: 'English', genre: 'Trending English' },
        { key: 'punjabi', language: 'Punjabi', genre: 'Punjabi Pop' },
        { key: 'telugu', language: 'Telugu', genre: 'Telugu Hits' },
        { key: 'marathi', language: 'Marathi', genre: 'Marathi Hits' },
        { key: 'tamil', language: 'Tamil', genre: 'Tamil Hits' },
      ];

      // Always include Hindi, Bengali, and English plus 2 rotating regional scenes
      const regionalBuckets = langBuckets.slice(3);
      const rotIdx = hashSeed(`${seed}-rot`) % regionalBuckets.length;
      const activeBuckets = [
        langBuckets[0],
        langBuckets[1],
        langBuckets[2],
        regionalBuckets[rotIdx],
        regionalBuckets[(rotIdx + 1) % regionalBuckets.length],
      ];

      const todSelectedQueries = todProfile
        ? (() => {
            const qPool = todProfile.queries;
            const start = hashSeed(`${seed}-tod-${activeTimeSlot}`) % qPool.length;
            return [
              qPool[start % qPool.length],
              qPool[(start + 1) % qPool.length],
              qPool[(start + 2) % qPool.length],
            ];
          })()
        : [];

      const [signalLiveResults, todLiveResults, discoveryLiveResults] = await Promise.all([
        Promise.all(
          activeSignals.map(async (sig) => {
            const resData = await fetchQueryTracks(sig.query, 8);
            return {
              sig,
              source: resData.source,
              tracks: seededShuffle(
                resData.tracks.map((t) => ({
                  ...t,
                  language: t.language || sig.languageHint,
                  matchReason: sig.reason,
                })),
                `${seed}-sig-${sig.query}`
              ),
            };
          })
        ),
        Promise.all(
          todSelectedQueries.map(async (qItem) => {
            const resData = await fetchQueryTracks(qItem.query, 8);
            return {
              qItem,
              source: resData.source,
              tracks: seededShuffle(
                resData.tracks.map((t) => ({
                  ...t,
                  language: t.language || qItem.language,
                  genre: t.genre || qItem.genre,
                  matchReason: todProfile?.reasonPrefix,
                })),
                `${seed}-tod-${qItem.query}`
              ),
            };
          })
        ),
        Promise.all(
          activeBuckets.map(async (bucket) => {
            const pool = FEED_SEED_QUERIES[bucket.key] || FEED_SEED_QUERIES.default;
            const q = pool[hashSeed(`${seed}-${bucket.key}`) % pool.length];
            const resData = await fetchQueryTracks(q, 6);
            return {
              bucket,
              source: resData.source,
              tracks: seededShuffle(
                resData.tracks.map((t) => ({
                  ...t,
                  language: t.language || bucket.language,
                  genre: t.genre || bucket.genre,
                })),
                `${seed}-${bucket.key}`
              ),
            };
          })
        ),
      ]);

      const allSources = [
        ...signalLiveResults.map((r) => r.source),
        ...todLiveResults.map((r) => r.source),
        ...discoveryLiveResults.map((r) => r.source),
      ];
      const source: FeedResponse['source'] = allSources.includes('youtube_api')
        ? 'youtube_api'
        : allSources.includes('youtube_live')
          ? 'youtube_live'
          : 'catalog';

      // Build Time-of-Day queue (live time-appropriate songs + mood-matched catalog tracks)
      const timeOfDayQueue: Track[] = [];
      const todSeen = new Set<string>();
      const pushTod = (t: Track) => {
        if (excludeSet.has(t.videoId) || todSeen.has(t.videoId)) return;
        todSeen.add(t.videoId);
        timeOfDayQueue.push(t);
      };
      if (todProfile) {
        const maxTodLen = Math.max(0, ...todLiveResults.map((r) => r.tracks.length));
        for (let i = 0; i < maxTodLen; i++) {
          for (const group of todLiveResults) {
            const item = group.tracks[i];
            if (item) pushTod(item);
          }
        }
        const preferredMoodSet = new Set(todProfile.preferredMoods);
        const todCatalog = seededShuffle(
          CURATED_TRACKS.filter((t) => t.mood && preferredMoodSet.has(t.mood)),
          `${seed}-tod-cat-${activeTimeSlot}`
        ).map((t) => ({
          ...t,
          matchReason: todProfile.reasonPrefix,
        }));
        for (const item of todCatalog) {
          pushTod(item);
        }
      }

      // Build personalized pool from live signal queries + catalog tracks matching listener affinity
      const personalizedQueue: Track[] = [];
      const personalizedSeen = new Set<string>();
      const pushPersonalized = (t: Track) => {
        if (excludeSet.has(t.videoId) || personalizedSeen.has(t.videoId)) return;
        personalizedSeen.add(t.videoId);
        personalizedQueue.push(t);
      };

      if (hasStrongSignals) {
        // Interleave results across active signals
        const maxSigLen = Math.max(0, ...signalLiveResults.map((r) => r.tracks.length));
        for (let i = 0; i < maxSigLen; i++) {
          for (const resGroup of signalLiveResults) {
            const item = resGroup.tracks[i];
            if (item) pushPersonalized(item);
          }
        }

        // Also score CURATED_TRACKS against listener signals so catalog tracks honor setup weights too
        const searchEntries = Object.entries(signals.searchCounts);
        const viewedKeys = new Set(Object.keys(signals.artistViews));
        const likedArtists = new Set(accountState.likedTracks.map((t) => normalizeArtistKey(t.artist).toLowerCase()));
        const savedArtists = new Set(accountState.savedTracks.map((t) => normalizeArtistKey(t.artist).toLowerCase()));
        const sharedArtists = new Set(signals.sharedTracks.map((t) => normalizeArtistKey(t.artist).toLowerCase()));
        const prefLangs = new Set((accountState.profile.preferredLanguages || []).map((l) => l.toLowerCase()));
        const boostedLower = (pers.boostedTerms || []).map((b) => b.toLowerCase());
        const todMoods = new Set(todProfile?.preferredMoods || []);

        const scoredCatalog = CURATED_TRACKS.map((t) => {
          let score = 0;
          let reason = '';
          const hay = `${t.title} ${t.artist} ${t.genre || ''} ${t.mood || ''} ${t.language || ''}`.toLowerCase();
          const leadArtist = normalizeArtistKey(t.artist).toLowerCase();

          for (const b of boostedLower) {
            if (b && hay.includes(b)) {
              score += 95;
              reason = `Boosted in your Feed Setup · ${b}`;
              break;
            }
          }
          if (pers.searchWeight > 0) {
            for (const [term, cnt] of searchEntries) {
              if (term && hay.includes(term)) {
                const pts = (pers.searchWeight / 100) * (25 + Math.min(cnt, 8) * 5);
                score += pts;
                if (!reason) reason = `Because you searched “${term}”`;
              }
            }
          }
          if (pers.artistViewWeight > 0 && viewedKeys.has(leadArtist)) {
            const v = signals.artistViews[leadArtist];
            score += (pers.artistViewWeight / 100) * (30 + Math.min(v.views, 12) * 4);
            if (!reason) reason = `From your most-viewed artist · ${v.name}`;
          }
          if (pers.shareWeight > 0 && sharedArtists.has(leadArtist)) {
            score += (pers.shareWeight / 100) * 32;
            if (!reason) reason = `Inspired by tracks you shared · ${normalizeArtistKey(t.artist)}`;
          }
          if (pers.likeWeight > 0 && likedArtists.has(leadArtist)) {
            score += (pers.likeWeight / 100) * 30;
            if (!reason) reason = `Similar to songs you liked · ${normalizeArtistKey(t.artist)}`;
          }
          if (pers.saveWeight > 0 && savedArtists.has(leadArtist)) {
            score += (pers.saveWeight / 100) * 28;
            if (!reason) reason = `Matched from your saved library · ${normalizeArtistKey(t.artist)}`;
          }
          if (todProfile && t.mood && todMoods.has(t.mood)) {
            score += 18;
          }
          if (t.language && prefLangs.has(t.language.toLowerCase())) {
            score += 10;
          }
          // Mild deterministic jitter so feed regenerates cleanly
          const jitter = (hashSeed(`${seed}-${t.videoId}`) % 100) / 10;
          return { track: reason ? { ...t, matchReason: reason } : t, score: score + (score > 0 ? jitter : 0) };
        })
          .filter((item) => item.score >= 15)
          .sort((a, b) => b.score - a.score);

        for (const item of scoredCatalog) {
          pushPersonalized(item.track);
        }
      }

      // Build multi-language discovery queue
      const languageQueues: Track[][] = langBuckets.map((bucket) => {
        const liveMatch = discoveryLiveResults.find((r) => r.bucket.language === bucket.language);
        const liveList = liveMatch ? liveMatch.tracks : [];
        const catList = seededShuffle(
          CURATED_TRACKS.filter((t) => t.language === bucket.language),
          `${seed}-${bucket.language}-cat`
        );
        return [...liveList, ...catList].filter((t) => !excludeSet.has(t.videoId));
      });

      const otherLangQueue = seededShuffle(
        CURATED_TRACKS.filter(
          (t) =>
            !['Hindi', 'Bengali', 'English', 'Punjabi', 'Telugu', 'Marathi', 'Tamil'].includes(
              t.language || ''
            )
        ),
        `${seed}-other-langs`
      ).filter((t) => !excludeSet.has(t.videoId));
      if (otherLangQueue.length > 0) {
        languageQueues.push(otherLangQueue);
      }

      const discoveryQueue: Track[] = [];
      const discSeen = new Set<string>();
      const cursors = languageQueues.map(() => 0);
      const startOffset = hashSeed(`${seed}-start`) % 3;
      let round = 0;
      while (discoveryQueue.length < limit * 2 && round < 20) {
        let added = false;
        for (let step = 0; step < languageQueues.length && discoveryQueue.length < limit * 2; step++) {
          const qIdx = (step + startOffset) % languageQueues.length;
          const qArr = languageQueues[qIdx];
          while (cursors[qIdx] < qArr.length) {
            const c = qArr[cursors[qIdx]++];
            if (!discSeen.has(c.videoId)) {
              discSeen.add(c.videoId);
              discoveryQueue.push(c);
              added = true;
              break;
            }
          }
        }
        if (!added) break;
        round++;
      }

      // Build 80% Viral Instagram / Status Full-Track pool + 20% Personalized / Discovery pool (strictly excluding 30+ min mixes)
      const targetViralCount = Math.max(1, Math.round(limit * 0.8));
      const viralReelPool = await buildViralReelTracks(seed, Math.max(targetViralCount + 4, 12), excludeSet);

      const nonMixPersonalized = personalizedQueue.filter(
        (t) => !isLongFormAudioMix(t) && !isUnremixedOldTrack(t)
      );
      const nonMixTod = timeOfDayQueue.filter(
        (t) => !isLongFormAudioMix(t) && !isUnremixedOldTrack(t)
      );
      const nonMixDiscovery = discoveryQueue.filter(
        (t) => !isLongFormAudioMix(t) && !isUnremixedOldTrack(t)
      );
      const companionPool: Track[] = [];
      const compSeen = new Set<string>();
      for (const item of [...nonMixPersonalized, ...nonMixTod, ...nonMixDiscovery]) {
        if (!excludeSet.has(item.videoId) && !compSeen.has(item.videoId)) {
          compSeen.add(item.videoId);
          companionPool.push(item);
        }
      }

      const mergedMap = new Map<string, Track>();
      const isPersonalizedActive = hasStrongSignals && nonMixPersonalized.length > 0;
      const isTodActive = Boolean(todProfile && nonMixTod.length > 0);

      // Interleave 4 viral reel full tracks for every 1 discovery/personalized track (exact 80/20 blend)
      let vIdx = 0;
      let cIdx = 0;
      let slot = 0;
      while (mergedMap.size < limit && (vIdx < viralReelPool.length || cIdx < companionPool.length)) {
        const wantViral = slot % 5 !== 4;
        let picked: Track | undefined;
        if (wantViral && vIdx < viralReelPool.length) {
          picked = viralReelPool[vIdx++];
        } else if (cIdx < companionPool.length) {
          picked = companionPool[cIdx++];
        } else if (vIdx < viralReelPool.length) {
          picked = viralReelPool[vIdx++];
        }
        if (
          picked &&
          !isLongFormAudioMix(picked) &&
          !isUnremixedOldTrack(picked) &&
          !mergedMap.has(picked.videoId)
        ) {
          mergedMap.set(picked.videoId, picked);
        }
        slot++;
        if (slot > limit * 8) break;
      }

      if (mergedMap.size < limit) {
        const safeFallbackPool = [...VIRAL_REEL_TRACKS, ...CURATED_TRACKS].filter(
          (t) => !isLongFormAudioMix(t) && !isUnremixedOldTrack(t)
        );
        for (const t of seededShuffle(safeFallbackPool, `${seed}-fallback`)) {
          if (!excludeSet.has(t.videoId) && !mergedMap.has(t.videoId)) {
            mergedMap.set(t.videoId, t);
            if (mergedMap.size >= limit) break;
          }
        }
      }

      const finalQueryLabel =
        isTodActive && todProfile
          ? `Viral Reels & ${todProfile.label} Mix`
          : isPersonalizedActive
            ? 'Viral Reels · Personalized Mix'
            : 'Trending Viral Reels & Full Tracks';

      res.json({
        tracks: Array.from(mergedMap.values()).slice(0, limit),
        source,
        queryLabel: finalQueryLabel,
        personalized: isPersonalizedActive,
        timeOfDay: activeTimeSlot,
        timeOfDayLabel: todProfile?.label,
      } satisfies FeedResponse);
      return;
    }

    // Filtered Feed (Mood, Genre, and/or Multi-Language)
    const langPrefix = selectedLanguages.length > 0 ? selectedLanguages.slice(0, 3).join(' ') : '';
    let query = '';
    let queryLabel = 'Fresh Mix';

    if (mood && FEED_SEED_QUERIES[mood]) {
      const pool = FEED_SEED_QUERIES[mood];
      const baseQ = pool[hashSeed(`${seed}-${mood}`) % pool.length];
      query = langPrefix ? `${langPrefix} ${mood} songs official music video` : baseQ;
      const moodTitle = `${mood.charAt(0).toUpperCase() + mood.slice(1)} Radio`;
      queryLabel = selectedLanguages.length > 0 ? `${moodTitle} · ${selectedLanguages.slice(0, 2).join(', ')}` : moodTitle;
    } else if (genre) {
      query = langPrefix ? `${langPrefix} ${genre} songs official music video` : `${genre} official music video hits`;
      queryLabel = selectedLanguages.length > 0 ? `${genre} · ${selectedLanguages.slice(0, 2).join(', ')}` : `${genre} Feed`;
    } else if (selectedLanguages.length > 0) {
      const langKeyMap: Record<string, string> = {
        hindi: 'hindiIndian',
        bengali: 'bengali',
        bangla: 'bengali',
        english: 'englishTrending',
        punjabi: 'punjabi',
        telugu: 'telugu',
        marathi: 'marathi',
        tamil: 'tamil',
      };
      const primaryLang = selectedLanguages[hashSeed(`${seed}-mlang`) % selectedLanguages.length];
      const seedPoolKey = langKeyMap[primaryLang.toLowerCase()];
      if (selectedLanguages.length === 1 && seedPoolKey && FEED_SEED_QUERIES[seedPoolKey]) {
        const pool = FEED_SEED_QUERIES[seedPoolKey];
        query = pool[hashSeed(`${seed}-${primaryLang}`) % pool.length];
      } else {
        query = `${langPrefix} hit songs official music video`;
      }
      queryLabel =
        selectedLanguages.length === 1
          ? primaryLang.toLowerCase() === 'bengali'
            ? 'Bangla (Bengali) Music'
            : `${primaryLang} Music`
          : `${selectedLanguages.slice(0, 3).join(', ')}${selectedLanguages.length > 3 ? ` +${selectedLanguages.length - 3}` : ''} Music`;
    }

    // Fetch live tracks (for multi-language selections, query up to 3 selected languages in parallel)
    let baseTracks: Track[] = [];
    let source: FeedResponse['source'] = 'catalog';

    if (selectedLanguages.length > 1) {
      const sampledLangs = seededShuffle(selectedLanguages, `${seed}-langs`).slice(0, 3);
      const multiRes = await Promise.all(
        sampledLangs.map((lang) => {
          const q = mood
            ? `${lang} ${mood} songs official music video`
            : genre
              ? `${lang} ${genre} songs official music video`
              : `${lang} trending hit songs official music video`;
          return fetchQueryTracks(q, 8);
        })
      );
      baseTracks = multiRes.flatMap((r, idx) =>
        r.tracks.map((t) => ({ ...t, language: t.language || sampledLangs[idx] }))
      );
      const srcs = multiRes.map((r) => r.source);
      source = srcs.includes('youtube_api') ? 'youtube_api' : srcs.includes('youtube_live') ? 'youtube_live' : 'catalog';
    } else {
      const singleRes = await fetchQueryTracks(query, 18);
      baseTracks = singleRes.tracks.map((t) => ({
        ...t,
        language: t.language || selectedLanguages[0] || undefined,
      }));
      source = singleRes.source;
    }

    const fullTrackCatalog = [...VIRAL_REEL_TRACKS, ...CURATED_TRACKS].filter((t) => !isLongFormAudioMix(t));
    let catalogPool = fullTrackCatalog;

    if (selectedLanguages.length > 0) {
      const langSet = new Set(
        selectedLanguages.flatMap((l) => {
          const low = l.toLowerCase();
          return low === 'bangla' ? ['bangla', 'bengali'] : low === 'bengali' ? ['bengali', 'bangla'] : [low];
        })
      );
      const langFiltered = catalogPool.filter((t) => t.language && langSet.has(t.language.toLowerCase()));
      if (langFiltered.length > 0) catalogPool = langFiltered;
    }
    if (mood) {
      const filtered = catalogPool.filter((t) => t.mood === mood);
      if (filtered.length > 0) catalogPool = filtered;
    } else if (genre) {
      const gLower = genre.toLowerCase();
      const filtered = catalogPool.filter((t) => t.genre?.toLowerCase().includes(gLower));
      if (filtered.length > 0) catalogPool = filtered;
    }

    const mergedMap = new Map<string, Track>();
    for (const t of seededShuffle(baseTracks, seed)) {
      if (!isLongFormAudioMix(t) && !excludeSet.has(t.videoId)) mergedMap.set(t.videoId, t);
    }
    for (const t of seededShuffle(catalogPool, `${seed}-cat`)) {
      if (!isLongFormAudioMix(t) && !excludeSet.has(t.videoId) && !mergedMap.has(t.videoId)) {
        mergedMap.set(t.videoId, t);
      }
    }
    if (mergedMap.size < limit) {
      for (const t of seededShuffle(fullTrackCatalog, `${seed}-more`)) {
        if (!excludeSet.has(t.videoId) && !mergedMap.has(t.videoId)) {
          mergedMap.set(t.videoId, t);
        }
      }
    }

    const tracks = Array.from(mergedMap.values()).slice(0, limit);
    res.json({ tracks, source, queryLabel } satisfies FeedResponse);
  });

  // 1b. Trending Instagram Reel Songs endpoint (used by Live Room Song Bar with Search & Refresh)
  app.get('/api/youtube/trending-reels', async (req, res) => {
    const q = sanitizeText(req.query.q, 120);
    const seed = sanitizeText(req.query.seed, 64) || String(Date.now());
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 6), 40);

    if (q) {
      // Search matching viral reel songs first, then live YouTube results (excluding 30+ min mixes)
      const [reelMatches, liveMatches] = await Promise.all([
        buildViralReelTracks(seed, Math.min(limit, 12), new Set(), q),
        fetchQueryTracks(`${q} song official audio`, 12),
      ]);
      const seen = new Set<string>();
      const combined: Track[] = [];
      for (const t of [...reelMatches, ...liveMatches.tracks]) {
        if (!isLongFormAudioMix(t) && !seen.has(t.videoId)) {
          seen.add(t.videoId);
          combined.push(t);
          if (combined.length >= limit) break;
        }
      }
      res.json({
        tracks: combined,
        source: liveMatches.source,
        queryLabel: `Trending Reels · ${q}`,
      } satisfies FeedResponse);
      return;
    }

    const tracks = await buildViralReelTracks(seed, limit, new Set());
    res.json({
      tracks,
      source: 'youtube_live',
      queryLabel: 'Trending Instagram Reel Songs',
    } satisfies FeedResponse);
  });

  // 2. Active YouTube Music Search
  app.get('/api/youtube/search', async (req, res) => {
    const q = sanitizeText(req.query.q, 120);
    const pageToken = sanitizeText(req.query.pageToken, 64) || undefined;
    const limit = Math.min(Math.max(Number(req.query.limit) || 15, 1), 25);

    if (!q) {
      res.status(400).json({ error: 'Search query is required.' });
      return;
    }

    // Record listener search frequency strictly on the active account's state
    if (!pageToken) {
      const resolved = await resolveRequestAccount(req);
      if (!('error' in resolved)) {
        const accountState = getAccountState(resolved.ctx);
        incrementSearchSignal(accountState, q);
        saveAccountState(resolved.ctx, accountState);
      }
    }

    const cacheKey = `search:${q.toLowerCase()}:${pageToken || ''}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const apiRes = await queryYouTubeDataApi(q, limit, pageToken);
    if (apiRes && apiRes.tracks.length > 0) {
      const payload: FeedResponse = {
        tracks: apiRes.tracks,
        source: 'youtube_api',
        queryLabel: q,
        nextPageToken: apiRes.nextPageToken,
      };
      setCached(cacheKey, payload);
      res.json(payload);
      return;
    }

    const liveRes = await queryYouTubePublicSearch(q, limit);
    if (liveRes && liveRes.length > 0) {
      const payload: FeedResponse = {
        tracks: liveRes,
        source: 'youtube_live',
        queryLabel: q,
      };
      setCached(cacheKey, payload);
      res.json(payload);
      return;
    }

    // Catalog search fallback
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
    const matched = CURATED_TRACKS.filter((t) => {
      const hay = `${t.title} ${t.artist} ${t.genre || ''} ${t.mood || ''} ${t.language || ''}`.toLowerCase();
      return tokens.some((tok) => hay.includes(tok));
    });

    const tracks = (matched.length > 0 ? matched : seededShuffle(CURATED_TRACKS, q)).slice(0, limit);
    res.json({ tracks, source: 'catalog', queryLabel: q } satisfies FeedResponse);
  });

  // 3. Daily Trending Songs Charts (Paginated for Infinite Right-to-Left Horizontal Scrolling)
  const TRENDING_PAGE_QUERIES: string[] = [
    'top trending hindi bollywood songs 2025 2026 official music video',
    'global top trending english pop hits 2025 2026 official music video',
    'trending bengali bangla hit songs 2025 2026 official music video',
    'trending punjabi chart topper songs 2025 2026 official music video',
    'trending telugu tamil viral hit video songs 2025 2026 official',
    'trending marathi gujarati malayalam hit songs official video',
    'viral indian indie lofi romantic songs 2025 2026 official video',
    'global trending kpop latin spanish jpop hit songs official mv',
    'top viral hip hop r&b club hits 2025 2026 official music video',
    'coke studio bharat bangla pakistan viral hit songs official',
  ];

  app.get('/api/youtube/trending', async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 5), 25);
    const page = Math.min(Math.max(Number(req.query.page) || 1, 1), 20);
    const excludeRaw = sanitizeText(req.query.exclude, 3000);
    const excludeSet = new Set(
      excludeRaw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => VIDEO_ID_REGEX.test(id))
    );
    const languagesCsv = sanitizeText(req.query.languages, 400);
    const selectedLanguages = Array.from(
      new Set(
        languagesCsv
          .split(',')
          .map((l) => l.trim())
          .filter(Boolean)
      )
    ).slice(0, 12);
    const todayKey = new Date().toISOString().slice(0, 10);
    const langCacheSuffix = selectedLanguages.length > 0 ? `:langs=${selectedLanguages.join(',').toLowerCase()}` : '';
    const cacheKey = `trending:${todayKey}:p${page}${langCacheSuffix}`;

    const filterFresh = (list: Track[]): Track[] => {
      const seen = new Set<string>(excludeSet);
      const out: Track[] = [];
      for (const t of list) {
        if (!isLongFormAudioMix(t) && !seen.has(t.videoId)) {
          seen.add(t.videoId);
          out.push(t);
          if (out.length >= limit) break;
        }
      }
      return out;
    };

    const cached = getCached(cacheKey);
    if (cached) {
      const fresh = filterFresh(cached.tracks);
      if (fresh.length > 0) {
        res.json({
          ...cached,
          tracks: fresh,
        } satisfies FeedResponse);
        return;
      }
    }

    // Multi-language filtered trending charts
    if (selectedLanguages.length > 0) {
      const sampled = seededShuffle(selectedLanguages, `trending-lang-${todayKey}-p${page}`).slice(0, 3);
      const suffix = page > 1 ? `viral hit songs ${page}` : 'top trending songs 2025 2026 official music video';
      const multiRes = await Promise.all(
        sampled.map((lang) => fetchQueryTracks(`${lang} ${suffix}`, Math.max(8, Math.ceil(limit / sampled.length) + 4)))
      );
      const mergedLive = multiRes.flatMap((r, idx) =>
        r.tracks.map((t) => ({ ...t, language: t.language || sampled[idx] }))
      );
      const srcs = multiRes.map((r) => r.source);
      const source: FeedResponse['source'] = srcs.includes('youtube_api')
        ? 'youtube_api'
        : srcs.includes('youtube_live')
          ? 'youtube_live'
          : 'catalog';
      const label = `Trending · ${selectedLanguages.slice(0, 3).join(', ')}${selectedLanguages.length > 3 ? ` +${selectedLanguages.length - 3}` : ''}`;

      if (mergedLive.length > 0) {
        const shuffled = seededShuffle(mergedLive, `trending-${todayKey}-p${page}${langCacheSuffix}`);
        const cachePayload: FeedResponse = { tracks: shuffled, source, queryLabel: label };
        setCached(cacheKey, cachePayload);
        const fresh = filterFresh(shuffled);
        if (fresh.length > 0) {
          res.json({ ...cachePayload, tracks: fresh } satisfies FeedResponse);
          return;
        }
      }

      const langSet = new Set(selectedLanguages.map((l) => l.toLowerCase()));
      const matchingCatalog = [...VIRAL_REEL_TRACKS, ...CURATED_TRACKS].filter(
        (t) => t.language && langSet.has(t.language.toLowerCase())
      );
      const fallbackPool = matchingCatalog.length > 0 ? matchingCatalog : [...VIRAL_REEL_TRACKS, ...CURATED_TRACKS];
      res.json({
        tracks: filterFresh(seededShuffle(fallbackPool, `trending-cat-${todayKey}-p${page}${langCacheSuffix}`)),
        source: 'catalog',
        queryLabel: label,
      } satisfies FeedResponse);
      return;
    }

    if (page === 1) {
      const apiTracks = await queryYouTubeTrendingApi(Math.max(limit + 6, 18));
      if (apiTracks && apiTracks.length > 0) {
        const cachePayload: FeedResponse = {
          tracks: apiTracks,
          source: 'youtube_api',
          queryLabel: 'Daily Trending Charts',
        };
        setCached(cacheKey, cachePayload);
        res.json({ ...cachePayload, tracks: filterFresh(apiTracks) } satisfies FeedResponse);
        return;
      }

      const liveTracks = await queryYouTubePublicSearch('top trending songs official music video 2026', Math.max(limit + 6, 18));
      if (liveTracks && liveTracks.length > 0) {
        const cachePayload: FeedResponse = {
          tracks: liveTracks,
          source: 'youtube_live',
          queryLabel: 'Daily Trending Charts',
        };
        setCached(cacheKey, cachePayload);
        res.json({ ...cachePayload, tracks: filterFresh(liveTracks) } satisfies FeedResponse);
        return;
      }
    } else {
      const qIdx = (page - 2) % TRENDING_PAGE_QUERIES.length;
      const query = TRENDING_PAGE_QUERIES[qIdx];
      const { tracks: fetched, source } = await fetchQueryTracks(query, Math.max(limit + 6, 18));
      if (fetched.length > 0) {
        const shuffled = seededShuffle(fetched, `trending-${todayKey}-p${page}`);
        const cachePayload: FeedResponse = {
          tracks: shuffled,
          source,
          queryLabel: 'Daily Trending Charts',
        };
        setCached(cacheKey, cachePayload);
        const fresh = filterFresh(shuffled);
        if (fresh.length > 0) {
          res.json({ ...cachePayload, tracks: fresh } satisfies FeedResponse);
          return;
        }
      }
    }

    const dailySorted = filterFresh(seededShuffle([...VIRAL_REEL_TRACKS, ...CURATED_TRACKS], `trending-${todayKey}-p${page}`));
    res.json({
      tracks: dailySorted,
      source: 'catalog',
      queryLabel: 'Daily Trending Charts',
    } satisfies FeedResponse);
  });

  // 4. Continuously Expanding Artists Directory & Artist Top Tracks
  const LABEL_CHANNEL_BLOCKLIST = new Set([
    't-series',
    'zee music company',
    'sony music india',
    'sony music south',
    'tips official',
    'saregama music',
    'saregama bengali',
    'svf',
    'svf music',
    'yrf',
    'aditya music',
    'lahari music',
    'think music india',
    'junglee music',
    'speed records',
    'white hill music',
    'desi melodies',
    'coke studio',
    'coke studio bangla',
    'coke studio bharat',
    'youtube music',
    'vevo',
    'everest marathi',
    'rajshri marathi',
    'times music',
    'times music bangla',
  ]);

  const EXTENDED_DISCOVERY_ARTISTS: Array<{
    name: string;
    genre: string;
    country: string;
    language: string;
    sampleVideoId: string;
  }> = [
    { name: 'Nachiketa Chakraborty', genre: 'Bangla Modern Folk', country: 'India', language: 'Bengali', sampleVideoId: 'T8J2n9J1L9Y' },
    { name: 'Lagnajita Chakraborty', genre: 'Bangla Film & Indie', country: 'India', language: 'Bengali', sampleVideoId: '1F3hm6MfR1k' },
    { name: 'Tahsan Khan', genre: 'Bangla Pop Ballads', country: 'Bangladesh', language: 'Bengali', sampleVideoId: 'T8J2n9J1L9Y' },
    { name: 'Habib Wahid', genre: 'Bangla Electro Folk', country: 'Bangladesh', language: 'Bengali', sampleVideoId: '1F3hm6MfR1k' },
    { name: 'ArnOB', genre: 'Bangla Alternative', country: 'Bangladesh', language: 'Bengali', sampleVideoId: 'T8J2n9J1L9Y' },
    { name: 'Pritom Hasan', genre: 'Bangla Fusion Pop', country: 'Bangladesh', language: 'Bengali', sampleVideoId: '1F3hm6MfR1k' },
    { name: 'Somlata Acharyya Chowdhury', genre: 'Bangla Contemporary', country: 'India', language: 'Bengali', sampleVideoId: 'T8J2n9J1L9Y' },
    { name: 'Fossils', genre: 'Bangla Rock', country: 'India', language: 'Bengali', sampleVideoId: 'T8J2n9J1L9Y' },
    { name: 'Artcell', genre: 'Bangla Progressive Rock', country: 'Bangladesh', language: 'Bengali', sampleVideoId: 'T8J2n9J1L9Y' },
    { name: 'Bhoomi', genre: 'Bangla Urban Folk', country: 'India', language: 'Bengali', sampleVideoId: '1F3hm6MfR1k' },
    { name: 'KK', genre: 'Hindi Evergreen', country: 'India', language: 'Hindi', sampleVideoId: 'Umqb9KENgmk' },
    { name: 'Mohit Chauhan', genre: 'Hindi Acoustic & Sufi', country: 'India', language: 'Hindi', sampleVideoId: '6MgsQWymvIE' },
    { name: 'Sunidhi Chauhan', genre: 'Hindi Power Vocals', country: 'India', language: 'Hindi', sampleVideoId: 'sK7riqg2mr4' },
    { name: 'Jubin Nautiyal', genre: 'Hindi Romantic', country: 'India', language: 'Hindi', sampleVideoId: 'BddP6PYo2gs' },
    { name: 'Darshan Raval', genre: 'Hindi Indie Pop', country: 'India', language: 'Hindi', sampleVideoId: 'hoNb6HuNmU0' },
    { name: 'Armaan Malik', genre: 'Hindi & Global Pop', country: 'India', language: 'Hindi', sampleVideoId: '6MgsQWymvIE' },
    { name: 'Amit Trivedi', genre: 'Hindi Indie Composer', country: 'India', language: 'Hindi', sampleVideoId: 'hoNb6HuNmU0' },
    { name: 'Prateek Kuhad', genre: 'Hindi Indie Folk', country: 'India', language: 'Hindi', sampleVideoId: 'hoNb6HuNmU0' },
    { name: 'Ritviz', genre: 'Indian Electronic', country: 'India', language: 'Hindi', sampleVideoId: 'sK7riqg2mr4' },
    { name: 'Seedhe Maut', genre: 'Indian Hip-Hop', country: 'India', language: 'Hindi', sampleVideoId: 'JgDNFQ2RaLQ' },
    { name: 'DIVINE', genre: 'Mumbai Rap', country: 'India', language: 'Hindi', sampleVideoId: 'JgDNFQ2RaLQ' },
    { name: 'King', genre: 'Hindi Pop & Rap', country: 'India', language: 'Hindi', sampleVideoId: 'RLzC55ai0eo' },
    { name: 'Shubh', genre: 'Punjabi Hip-Hop', country: 'Canada', language: 'Punjabi', sampleVideoId: 'JgDNFQ2RaLQ' },
    { name: 'Sidhu Moose Wala', genre: 'Punjabi Rap', country: 'India', language: 'Punjabi', sampleVideoId: 'JgDNFQ2RaLQ' },
    { name: 'Gurdas Maan', genre: 'Punjabi Folk Legend', country: 'India', language: 'Punjabi', sampleVideoId: 'JgDNFQ2RaLQ' },
    { name: 'Harrdy Sandhu', genre: 'Punjabi Dance Pop', country: 'India', language: 'Punjabi', sampleVideoId: 'JgDNFQ2RaLQ' },
    { name: 'B Praak', genre: 'Punjabi Soul Ballads', country: 'India', language: 'Punjabi', sampleVideoId: 'hgi2MYAFgE8' },
    { name: 'Thaman S', genre: 'Telugu Film Scores', country: 'India', language: 'Telugu', sampleVideoId: 'hcMzwMrr1tE' },
    { name: 'M. M. Keeravani', genre: 'Telugu Orchestral', country: 'India', language: 'Telugu', sampleVideoId: 'hcMzwMrr1tE' },
    { name: 'Anurag Kulkarni', genre: 'Telugu Playback', country: 'India', language: 'Telugu', sampleVideoId: 'hcMzwMrr1tE' },
    { name: 'Mangli', genre: 'Telugu Folk Pop', country: 'India', language: 'Telugu', sampleVideoId: 'hcMzwMrr1tE' },
    { name: 'Avadhoot Gupte', genre: 'Marathi Contemporary', country: 'India', language: 'Marathi', sampleVideoId: '89Lg8f4f5l4' },
    { name: 'Bela Shende', genre: 'Marathi & Hindi Playback', country: 'India', language: 'Marathi', sampleVideoId: '89Lg8f4f5l4' },
    { name: 'Swapnil Bandodkar', genre: 'Marathi Melodies', country: 'India', language: 'Marathi', sampleVideoId: '89Lg8f4f5l4' },
    { name: 'Sanju Rathod', genre: 'Marathi Pop', country: 'India', language: 'Marathi', sampleVideoId: '89Lg8f4f5l4' },
    { name: 'Yuvan Shankar Raja', genre: 'Tamil Electronic & Film', country: 'India', language: 'Tamil', sampleVideoId: 'YR12Z8f1Dh8' },
    { name: 'Santhosh Narayanan', genre: 'Tamil Indie Fusion', country: 'India', language: 'Tamil', sampleVideoId: 'YR12Z8f1Dh8' },
    { name: 'G. V. Prakash Kumar', genre: 'Tamil Melodies', country: 'India', language: 'Tamil', sampleVideoId: 'RLzC55ai0eo' },
    { name: 'Dhee', genre: 'Tamil Alt-Pop', country: 'Australia', language: 'Tamil', sampleVideoId: 'YR12Z8f1Dh8' },
    { name: 'Vineeth Sreenivasan', genre: 'Malayalam Melody', country: 'India', language: 'Malayalam', sampleVideoId: '5sA5M5K1R0Y' },
    { name: 'Job Kurian', genre: 'Malayalam Indie Soul', country: 'India', language: 'Malayalam', sampleVideoId: '5sA5M5K1R0Y' },
    { name: 'Thaikkudam Bridge', genre: 'Malayalam Rock Fusion', country: 'India', language: 'Malayalam', sampleVideoId: '5sA5M5K1R0Y' },
    { name: 'Raghu Dixit', genre: 'Kannada Folk Rock', country: 'India', language: 'Kannada', sampleVideoId: '5sA5M5K1R0Y' },
    { name: 'Sanjith Hegde', genre: 'Kannada & Tamil Vocals', country: 'India', language: 'Kannada', sampleVideoId: 'hcMzwMrr1tE' },
    { name: 'Jigardan Gadhavi', genre: 'Gujarati Indie', country: 'India', language: 'Gujarati', sampleVideoId: 't7wSjy93hkM' },
    { name: 'Kirtidan Gadhvi', genre: 'Gujarati Folk', country: 'India', language: 'Gujarati', sampleVideoId: 't7wSjy93hkM' },
    { name: 'Zubeen Garg', genre: 'Assamese & Hindi', country: 'India', language: 'Assamese', sampleVideoId: 'Umqb9KENgmk' },
    { name: 'Papon', genre: 'Assamese Folk & Sufi', country: 'India', language: 'Assamese', sampleVideoId: '6MgsQWymvIE' },
    { name: 'Humane Sagar', genre: 'Odia Playback', country: 'India', language: 'Odia', sampleVideoId: 'BddP6PYo2gs' },
    { name: 'Pawan Singh', genre: 'Bhojpuri Folk Pop', country: 'India', language: 'Bhojpuri', sampleVideoId: 'sK7riqg2mr4' },
    { name: 'Ali Sethi', genre: 'Urdu Classical Pop', country: 'Pakistan', language: 'Urdu', sampleVideoId: 'VOLKJJvfAbg' },
    { name: 'Kaifi Khalil', genre: 'Urdu Indie Acoustic', country: 'Pakistan', language: 'Urdu', sampleVideoId: 'VOLKJJvfAbg' },
    { name: 'Taylor Swift', genre: 'Pop & Songwriter', country: 'United States', language: 'English', sampleVideoId: '4NRXx6U8ABQ' },
    { name: 'Frank Ocean', genre: 'Alt R&B', country: 'United States', language: 'English', sampleVideoId: 'u8tdT5pAE34' },
    { name: 'Coldplay', genre: 'Arena Alt-Rock', country: 'United Kingdom', language: 'English', sampleVideoId: 'pFptt7Cargc' },
    { name: 'Fred again..', genre: 'UK Electronic', country: 'United Kingdom', language: 'English', sampleVideoId: 'TUVcZfQe-Kw' },
    { name: 'Lana Del Rey', genre: 'Dream Pop', country: 'United States', language: 'English', sampleVideoId: 'V9PVRfjEBTI' },
    { name: 'Arctic Monkeys', genre: 'Indie Rock', country: 'United Kingdom', language: 'English', sampleVideoId: 'pFptt7Cargc' },
    { name: 'Karol G', genre: 'Latin Pop & Reggaeton', country: 'Colombia', language: 'Spanish', sampleVideoId: 'Cr8K88UcO0s' },
    { name: 'Rosalía', genre: 'Flamenco Pop', country: 'Spain', language: 'Spanish', sampleVideoId: 'Cr8K88UcO0s' },
    { name: 'Feid', genre: 'Urbano Latino', country: 'Colombia', language: 'Spanish', sampleVideoId: 'Cr8K88UcO0s' },
    { name: 'BTS', genre: 'K-Pop Global Icons', country: 'South Korea', language: 'Korean', sampleVideoId: 'ArmDp-zijuc' },
    { name: 'IU', genre: 'K-Ballad & Pop', country: 'South Korea', language: 'Korean', sampleVideoId: 'ArmDp-zijuc' },
    { name: 'BLACKPINK', genre: 'K-Pop Dance', country: 'South Korea', language: 'Korean', sampleVideoId: 'ArmDp-zijuc' },
    { name: 'Fujii Kaze', genre: 'J-Pop Soul', country: 'Japan', language: 'Japanese', sampleVideoId: 'ZRtdQ81jPUQ' },
    { name: 'Kenshi Yonezu', genre: 'J-Rock & Pop', country: 'Japan', language: 'Japanese', sampleVideoId: 'ZRtdQ81jPUQ' },
    { name: 'Ado', genre: 'Japanese Alt-Pop', country: 'Japan', language: 'Japanese', sampleVideoId: 'ZRtdQ81jPUQ' },
    { name: 'Stromae', genre: 'Belgian Electronic', country: 'Belgium', language: 'French', sampleVideoId: 'K5KAc5CoCuk' },
    { name: 'Angèle', genre: 'French Indie Pop', country: 'Belgium', language: 'French', sampleVideoId: 'K5KAc5CoCuk' },
    { name: 'Amr Diab', genre: 'Arabic Pop', country: 'Egypt', language: 'Arabic', sampleVideoId: 'WcIcVapfqXw' },
    { name: 'Anitta', genre: 'Brazilian Funk Pop', country: 'Brazil', language: 'Portuguese', sampleVideoId: 'Cr8K88UcO0s' },
  ];

  const ARTIST_ACCENTS = ['#FF3B5C', '#0D9488', '#D97706', '#6366F1', '#059669', '#EA580C', '#0891B2', '#9333EA', '#E11D48'];

  function extractArtistCandidate(track: Track): string | null {
    const channelClean = track.artist
      .replace(/\s*-\s*Topic$/i, '')
      .replace(/VEVO$/i, '')
      .replace(/\s+Official$/i, '')
      .trim();
    if (channelClean.length >= 2 && channelClean.length <= 42 && !LABEL_CHANNEL_BLOCKLIST.has(channelClean.toLowerCase())) {
      return channelClean;
    }
    // Try extracting artist name from common YouTube music title separators ("Title | Artist" or "Artist - Title")
    const parts = track.title.split(/\s*[|—–-]\s*/).map((p) => p.trim()).filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      const cand = parts[i].replace(/\(.*?\)|\[.*?\]/g, '').trim();
      if (
        cand.length >= 3 &&
        cand.length <= 36 &&
        !/official|video|audio|song|lyrics|full|4k|hd|202\d|ft\.|feat/i.test(cand) &&
        !LABEL_CHANNEL_BLOCKLIST.has(cand.toLowerCase())
      ) {
        return cand;
      }
    }
    return null;
  }

  // High-resolution artist portrait resolver (Wikimedia REST + YouTube Channel square avatar) with disk cache
  interface AvatarCacheRecord {
    url: string | null;
    updatedAt: number;
  }

  function loadArtistAvatars(): Record<string, AvatarCacheRecord> {
    try {
      if (!fs.existsSync(ARTIST_AVATARS_PATH)) return {};
      const parsed = JSON.parse(fs.readFileSync(ARTIST_AVATARS_PATH, 'utf8'));
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, AvatarCacheRecord>) : {};
    } catch {
      return {};
    }
  }

  const artistAvatarCache: Record<string, AvatarCacheRecord> = loadArtistAvatars();
  let avatarSaveTimer: ReturnType<typeof setTimeout> | null = null;

  function scheduleSaveArtistAvatars() {
    if (avatarSaveTimer) return;
    avatarSaveTimer = setTimeout(() => {
      avatarSaveTimer = null;
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(ARTIST_AVATARS_PATH, JSON.stringify(artistAvatarCache, null, 2), 'utf8');
      } catch {
        // non-fatal on read-only environments
      }
    }, 800);
  }

  function isTrustedAvatarUrl(url: string): boolean {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:') return false;
      const host = u.hostname.toLowerCase();
      return (
        host === 'yt3.ggpht.com' ||
        host.endsWith('.ggpht.com') ||
        host === 'yt3.googleusercontent.com' ||
        host === 'upload.wikimedia.org' ||
        host === 'thumb.wikimedia.org' ||
        host === 'i.ytimg.com'
      );
    } catch {
      return false;
    }
  }

  async function fetchYouTubeChannelAvatar(artistName: string): Promise<string | null> {
    const apiKey = process.env.YOUTUBE_API_KEY?.trim();
    if (!apiKey) return null;
    try {
      const url = new URL(`${YOUTUBE_API_BASE}/search`);
      url.searchParams.set('part', 'snippet');
      url.searchParams.set('type', 'channel');
      url.searchParams.set('maxResults', '2');
      url.searchParams.set('q', artistName);
      url.searchParams.set('key', apiKey);

      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        items?: Array<{
          snippet?: {
            title?: string;
            thumbnails?: {
              high?: { url?: string };
              medium?: { url?: string };
            };
          };
        }>;
      };
      const items = json.items || [];
      const first = items[0];
      const rawUrl = first?.snippet?.thumbnails?.high?.url || first?.snippet?.thumbnails?.medium?.url || '';
      if (!rawUrl) return null;
      const normalized = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl;
      // Upgrade YouTube channel avatar size parameter to sharp 800px square if present
      const upgraded = normalized.replace(/=s\d+-c/g, '=s800-c');
      return isTrustedAvatarUrl(upgraded) ? upgraded : null;
    } catch {
      return null;
    }
  }

  async function fetchWikimediaPortrait(artistName: string): Promise<string | null> {
    const cleanName = artistName.replace(/\s*\([^)]*\)\s*/g, '').trim();
    const candidates = [cleanName, `${cleanName} (singer)`, `${cleanName} (musician)`];
    for (const title of candidates) {
      try {
        const slug = encodeURIComponent(title.replace(/\s+/g, '_'));
        const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`;
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'RECO-V2-MusicApp/2.0 (portrait-resolver)',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(2600),
        });
        if (!res.ok) continue;
        const json = (await res.json()) as {
          type?: string;
          thumbnail?: { source?: string; width?: number; height?: number };
          originalimage?: { source?: string; width?: number; height?: number };
        };
        if (json.type === 'disambiguation') continue;
        const thumbSrc = json.thumbnail?.source || '';
        const origSrc = json.originalimage?.source || '';
        const thumbW = json.thumbnail?.width || 0;
        const origW = json.originalimage?.width || 0;
        // Prefer Wikimedia's native high-DPI thumbnail (330px+); fall back to original if thumbnail is tiny
        const picked =
          thumbSrc && thumbW >= 220 && !/\.svg(\?|$)/i.test(thumbSrc)
            ? thumbSrc
            : origSrc && origW >= 220 && !/\.svg(\?|$)/i.test(origSrc)
              ? origSrc
              : thumbSrc && !/\.svg(\?|$)/i.test(thumbSrc)
                ? thumbSrc
                : '';
        if (!picked) continue;
        if (isTrustedAvatarUrl(picked)) {
          return picked;
        }
      } catch {
        // try next candidate
      }
    }
    return null;
  }

  const inflightAvatarResolves = new Map<string, Promise<string | null>>();

  async function resolveArtistAvatar(artistName: string): Promise<string | null> {
    const key = artistName.trim().toLowerCase();
    if (!key) return null;

    const cached = artistAvatarCache[key];
    const ttl = cached?.url ? 14 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
    if (cached && Date.now() - cached.updatedAt < ttl) {
      return cached.url;
    }

    const existingPromise = inflightAvatarResolves.get(key);
    if (existingPromise) return existingPromise;

    const promise = (async () => {
      // Try Wikimedia high-res editorial portrait first (crisp portraits, no API quota), then YouTube Channel 800px square avatar
      let resolved = await fetchWikimediaPortrait(artistName);
      if (!resolved) {
        resolved = await fetchYouTubeChannelAvatar(artistName);
      }
      artistAvatarCache[key] = { url: resolved, updatedAt: Date.now() };
      scheduleSaveArtistAvatars();
      return resolved;
    })().finally(() => {
      inflightAvatarResolves.delete(key);
    });

    inflightAvatarResolves.set(key, promise);
    return promise;
  }

  async function enrichArtistsWithAvatars(artists: ArtistSummary[]): Promise<ArtistSummary[]> {
    // Resolve portraits in parallel with a tight concurrency batch so responses stay crisp & fast
    const enriched = await Promise.all(
      artists.map(async (artist) => {
        if (artist.avatarUrl && isTrustedAvatarUrl(artist.avatarUrl)) {
          return artist;
        }
        const avatarUrl = await resolveArtistAvatar(artist.name);
        return avatarUrl ? { ...artist, avatarUrl } : artist;
      })
    );
    return enriched;
  }

  app.get('/api/artists', async (req, res) => {
    const page = Math.min(Math.max(Number(req.query.page) || 1, 1), 100);
    const limit = Math.min(Math.max(Number(req.query.limit) || 16, 4), 40);
    const language = sanitizeText(req.query.language, 32);
    const excludeRaw = sanitizeText(req.query.exclude, 4000);
    const excludeSet = new Set(
      excludeRaw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );

    const results: ArtistSummary[] = [];
    const seenKeys = new Set<string>(excludeSet);

    const pushArtist = (artist: ArtistSummary) => {
      const nameKey = artist.name.toLowerCase();
      const idKey = artist.id.toLowerCase();
      if (seenKeys.has(nameKey) || seenKeys.has(idKey)) return false;
      seenKeys.add(nameKey);
      seenKeys.add(idKey);
      results.push(artist);
      return true;
    };

    const matchesLanguage = (artistLang: string) =>
      !language ||
      language.toLowerCase() === 'all' ||
      artistLang.toLowerCase() === language.toLowerCase();

    // 1. Primary curated artists
    for (const a of CURATED_ARTISTS) {
      if (results.length >= limit) break;
      if (matchesLanguage(a.language)) pushArtist(a);
    }

    // 2. Extended curated global & regional roster
    if (results.length < limit) {
      for (let i = 0; i < EXTENDED_DISCOVERY_ARTISTS.length && results.length < limit; i++) {
        const ext = EXTENDED_DISCOVERY_ARTISTS[i];
        if (!matchesLanguage(ext.language)) continue;
        const slug = ext.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        pushArtist({
          id: `artist-ext-${slug}`,
          name: ext.name,
          genre: ext.genre,
          country: ext.country,
          language: ext.language,
          monthlyLabel: 'Discovered Creator',
          query: `${ext.name} official music video`,
          sampleVideoId: ext.sampleVideoId,
          accentHex: ARTIST_ACCENTS[hashSeed(ext.name) % ARTIST_ACCENTS.length],
        });
      }
    }

    // 3. Live YouTube channel/artist self-expansion so the artist list keeps growing endlessly
    if (results.length < limit) {
      const expansionPool =
        language && language.toLowerCase() !== 'all'
          ? [
              { query: `${language} new singer artist official music video ${2024 + (page % 3)}`, language, genre: `${language} Music`, country: 'Global' },
              { query: `${language} indie band vocalist live session official`, language, genre: `${language} Indie`, country: 'Global' },
              { query: `best ${language} music composer singer official video`, language, genre: `${language} Hits`, country: 'Global' },
            ]
          : ARTIST_EXPANSION_QUERIES;

      const queriesToRun = [
        expansionPool[(page - 1) % expansionPool.length],
        expansionPool[(page + 3) % expansionPool.length],
      ];

      const batches = await Promise.all(
        queriesToRun.map((qItem) => fetchQueryTracks(`${qItem.query} ${page > 4 ? `mix ${page}` : ''}`.trim(), 16))
      );

      batches.forEach((batch, bIdx) => {
        const meta = queriesToRun[bIdx];
        for (const track of batch.tracks) {
          if (results.length >= limit) break;
          const candidate = extractArtistCandidate(track);
          if (!candidate) continue;
          const slug = candidate.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          if (!slug) continue;
          pushArtist({
            id: `artist-yt-${slug}`,
            name: candidate,
            genre: meta.genre,
            country: meta.country,
            language: meta.language,
            monthlyLabel: 'Live YouTube Discovery',
            query: `${candidate} official music video`,
            sampleVideoId: track.videoId,
            accentHex: ARTIST_ACCENTS[hashSeed(candidate) % ARTIST_ACCENTS.length],
          });
        }
      });
    }

    const enrichedArtists = await enrichArtistsWithAvatars(results);

    res.json({
      artists: enrichedArtists,
      hasMore: enrichedArtists.length > 0 || page < 15,
      page,
    } satisfies ArtistsResponse);
  });

  // 4b. Password Account Authentication (scrypt + per-user random salt + timingSafeEqual + in-memory Bearer token)
  interface StoredPasswordUser {
    uid: string;
    email: string;
    displayName: string;
    salt: string;
    passwordHash: string;
    createdAt: string;
  }

  function loadPasswordUsers(): StoredPasswordUser[] {
    try {
      if (!fs.existsSync(AUTH_USERS_PATH)) return [];
      const parsed = JSON.parse(fs.readFileSync(AUTH_USERS_PATH, 'utf8'));
      return Array.isArray(parsed) ? (parsed as StoredPasswordUser[]) : [];
    } catch {
      return [];
    }
  }

  function savePasswordUsers(users: StoredPasswordUser[]) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(AUTH_USERS_PATH, JSON.stringify(users, null, 2), 'utf8');
    } catch {
      // keep active in memory if filesystem is read-only
    }
  }

  const passwordUsersCache: StoredPasswordUser[] = loadPasswordUsers();
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function issueSessionToken(uid: string, email?: string, displayName?: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    activeSessions.set(token, { uid, email, displayName, expiresAt: Date.now() + SESSION_TTL_MS });
    return token;
  }

  function toPublicAccount(u: StoredPasswordUser): AuthAccount {
    return {
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      provider: 'password',
      emailVerified: false,
    };
  }

  app.post('/api/auth/register', (req, res) => {
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayNameInput = sanitizeText(req.body?.displayName, 60);

    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (isOwnerEmail(email)) {
      res.status(403).json({ error: 'This owner email must sign in via verified Google Auth.' });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be at least 6 characters long.' });
      return;
    }
    if (passwordUsersCache.some((u) => u.email === email)) {
      res.status(409).json({ error: 'An account with this email already exists. Please log in instead.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    const displayName = displayNameInput || email.split('@')[0].slice(0, 40) || 'RECO Listener';
    const user: StoredPasswordUser = {
      uid: `pwd-${crypto.randomUUID()}`,
      email,
      displayName,
      salt,
      passwordHash: derived,
      createdAt: new Date().toISOString(),
    };
    passwordUsersCache.push(user);
    savePasswordUsers(passwordUsersCache);

    const token = issueSessionToken(user.uid, user.email, user.displayName);
    res.status(201).json({ user: toPublicAccount(user), token });
  });

  app.post('/api/auth/login', (req, res) => {
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EMAIL_REGEX.test(email) || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = passwordUsersCache.find((u) => u.email === email);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const derivedBuf = crypto.scryptSync(password, user.salt, 64);
    const storedBuf = Buffer.from(user.passwordHash, 'hex');
    if (derivedBuf.length !== storedBuf.length || !crypto.timingSafeEqual(derivedBuf, storedBuf)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = issueSessionToken(user.uid, user.email, user.displayName);
    res.json({ user: toPublicAccount(user), token });
  });

  app.get('/api/auth/me', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = token ? activeSessions.get(token) : undefined;
    if (!session || Date.now() > session.expiresAt) {
      if (token) activeSessions.delete(token);
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    const user = passwordUsersCache.find((u) => u.uid === session.uid);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    res.json({ user: toPublicAccount(user) });
  });

  app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) activeSessions.delete(token);
    res.json({ ok: true });
  });

  app.get('/api/youtube/artist', async (req, res) => {
    const name = sanitizeText(req.query.name, 100);
    if (!name) {
      res.status(400).json({ error: 'Artist name is required.' });
      return;
    }
    const cacheKey = `artist:${name.toLowerCase()}`;
    const cached = getCached(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const query = `${name} official music video`;
    const apiRes = await queryYouTubeDataApi(query, 12);
    if (apiRes && apiRes.tracks.length > 0) {
      const payload: FeedResponse = { tracks: apiRes.tracks, source: 'youtube_api', queryLabel: name };
      setCached(cacheKey, payload);
      res.json(payload);
      return;
    }

    const liveRes = await queryYouTubePublicSearch(query, 10);
    if (liveRes && liveRes.length > 0) {
      const payload: FeedResponse = { tracks: liveRes, source: 'youtube_live', queryLabel: name };
      setCached(cacheKey, payload);
      res.json(payload);
      return;
    }

    const nLower = name.toLowerCase();
    const matched = CURATED_TRACKS.filter((t) => t.artist.toLowerCase().includes(nLower));
    const tracks = matched.length > 0 ? matched : seededShuffle(CURATED_TRACKS, nLower).slice(0, 6);
    res.json({ tracks, source: 'catalog', queryLabel: name } satisfies FeedResponse);
  });

  async function requireAccount(
    req: express.Request,
    res: express.Response
  ): Promise<{ ctx: AccountContext; state: AppStateData } | null> {
    const resolved = await resolveRequestAccount(req);
    if ('error' in resolved) {
      res.status(resolved.status).json({ error: resolved.error });
      return null;
    }
    return { ctx: resolved.ctx, state: getAccountState(resolved.ctx) };
  }

  // 5. Persistent Per-Account Library, Likes, Saves, Comments, Playlists, Follows, Profile & Settings
  app.get('/api/state', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { state } = acc;
    const hydratedFollowed = state.followedArtists.map((a) => {
      if (a.avatarUrl) return a;
      const cached = artistAvatarCache[a.name.trim().toLowerCase()];
      return cached?.url ? { ...a, avatarUrl: cached.url } : a;
    });
    res.json({ ...state, followedArtists: hydratedFollowed });
  });

  app.post('/api/state/like', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const exists = state.likedTracks.some((t) => t.videoId === track.videoId);
    if (exists) {
      state.likedTracks = state.likedTracks.filter((t) => t.videoId !== track.videoId);
    } else {
      state.likedTracks = [track, ...state.likedTracks].slice(0, 250);
    }
    saveAccountState(ctx, state);
    res.json({ liked: !exists, likedTracks: state.likedTracks });
  });

  app.post('/api/state/save', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const exists = state.savedTracks.some((t) => t.videoId === track.videoId);
    if (exists) {
      state.savedTracks = state.savedTracks.filter((t) => t.videoId !== track.videoId);
    } else {
      state.savedTracks = [track, ...state.savedTracks].slice(0, 250);
    }
    saveAccountState(ctx, state);
    res.json({ saved: !exists, savedTracks: state.savedTracks });
  });

  app.post('/api/state/downloads', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const action = req.body?.action === 'remove' ? 'remove' : 'add';
    const enriched: Track = {
      ...track,
      offlineReady: Boolean(req.body?.track?.offlineReady),
      downloadedAt:
        typeof req.body?.track?.downloadedAt === 'string'
          ? req.body.track.downloadedAt.slice(0, 40)
          : new Date().toISOString(),
      offlineAudioSize:
        typeof req.body?.track?.offlineAudioSize === 'number' && Number.isFinite(req.body.track.offlineAudioSize)
          ? Math.max(0, Math.round(req.body.track.offlineAudioSize))
          : undefined,
      offlineFullAudio: Boolean(req.body?.track?.offlineFullAudio),
    };
    if (action === 'remove') {
      state.downloadedTracks = state.downloadedTracks.filter((t) => t.videoId !== track.videoId);
    } else {
      state.downloadedTracks = [
        enriched,
        ...state.downloadedTracks.filter((t) => t.videoId !== track.videoId),
      ].slice(0, 200);
    }
    saveAccountState(ctx, state);
    res.json({ downloaded: action === 'add', downloadedTracks: state.downloadedTracks });
  });

  // Offline Audio & Artwork Proxy for saving playable songs inside RECO Pro IndexedDB
  function cleanSongSearchQuery(rawTitle: string, rawArtist: string): { full: string; titleOnly: string } {
    const cleanTitle = rawTitle
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*(official|video|audio|lyrical|lyric|full|song|4k|hd|ft\.|feat\.|remix|version)[^)]*\)/gi, ' ')
      .split(/\||—|–/)[0]
      .replace(/\b(official|music video|video song|full song|lyrical|lyrics|4k|hd|audio|mp3|status)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);

    const cleanArtist = rawArtist
      .replace(/\b(t-series|sony music.*|zee music.*|svf|tips official|yrf|saregama.*|vevo|official|topic)\b/gi, ' ')
      .replace(/\s*-\s*$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);

    return {
      full: [cleanTitle, cleanArtist].filter(Boolean).join(' ').trim() || rawTitle.slice(0, 60),
      titleOnly: cleanTitle || rawTitle.slice(0, 60),
    };
  }

  async function resolvePublicAudioUrl(title: string, artist: string): Promise<string | null> {
    const { full, titleOnly } = cleanSongSearchQuery(title, artist);
    const terms = Array.from(new Set([full, titleOnly])).filter((t) => t.length >= 2);

    // 1. Apple iTunes Music Search (fast global AAC .m4a audio, covers Hindi/Bangla/Punjabi/Tamil/Telugu/English)
    const wantedTitleLow = titleOnly.toLowerCase();
    const wantedArtistLow = artist.toLowerCase();
    const wantsVariant = /\b(remix|live|acoustic|karaoke|instrumental|cover|slowed|reverb|lofi|lo-fi)\b/i.test(title);
    for (const term of terms) {
      try {
        const itUrl = `https://itunes.apple.com/search?media=music&entity=song&limit=8&term=${encodeURIComponent(term)}`;
        const itRes = await fetch(itUrl, { signal: AbortSignal.timeout(4500) });
        if (itRes.ok) {
          const itJson = (await itRes.json()) as {
            results?: Array<{ previewUrl?: string; trackName?: string; artistName?: string }>;
          };
          const valid = (itJson.results || []).filter((r) => {
            if (!r.previewUrl) return false;
            try {
              const parsed = new URL(r.previewUrl);
              return parsed.protocol === 'https:' && /\.(mzstatic\.com|apple\.com)$/i.test(parsed.hostname);
            } catch {
              return false;
            }
          });
          if (valid.length > 0) {
            valid.sort((a, b) => {
              const scoreItem = (r: { trackName?: string; artistName?: string }) => {
                const tn = (r.trackName || '').toLowerCase();
                const an = (r.artistName || '').toLowerCase();
                let s = 0;
                if (tn === wantedTitleLow) s += 40;
                else if (tn.startsWith(wantedTitleLow)) s += 25;
                else if (tn.includes(wantedTitleLow)) s += 15;
                if (wantedArtistLow && an.includes(wantedArtistLow.split(/[,&]/)[0].trim())) s += 18;
                if (!wantsVariant && /\b(remix|karaoke|instrumental|cover|dance mix|slowed|reverb|live|tribute)\b/i.test(tn)) {
                  s -= 35;
                }
                return s;
              };
              return scoreItem(b) - scoreItem(a);
            });
            if (valid[0]?.previewUrl) return valid[0].previewUrl;
          }
        }
      } catch {
        // try next source
      }
    }

    // 2. Deezer Public Search fallback (MP3 preview)
    for (const term of terms) {
      try {
        const dzUrl = `https://api.deezer.com/search?limit=5&q=${encodeURIComponent(term)}`;
        const dzRes = await fetch(dzUrl, { signal: AbortSignal.timeout(4500) });
        if (dzRes.ok) {
          const dzJson = (await dzRes.json()) as { data?: Array<{ preview?: string }> };
          const match = (dzJson.data || []).find((r) => {
            if (!r.preview) return false;
            try {
              const parsed = new URL(r.preview);
              return parsed.protocol === 'https:' && /\.dzcdn\.net$/i.test(parsed.hostname);
            } catch {
              return false;
            }
          });
          if (match?.preview) return match.preview;
        }
      } catch {
        // try next
      }
    }

    return null;
  }

  function parseDurationToSeconds(raw?: string | number | null): number | null {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    // Handle mm:ss or hh:mm:ss
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) {
      const parts = trimmed.split(':').map(Number);
      if (parts.some((n) => !Number.isFinite(n))) return null;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    // Handle ISO-8601 PT#H#M#S
    const isoMatch = trimmed.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
    if (isoMatch) {
      const h = Number(isoMatch[1] || 0);
      const m = Number(isoMatch[2] || 0);
      const s = Number(isoMatch[3] || 0);
      const total = h * 3600 + m * 60 + s;
      return total > 0 ? total : null;
    }
    const asNum = Number(trimmed);
    return Number.isFinite(asNum) && asNum > 0 ? asNum : null;
  }

  function formatDurationShort(totalSeconds: number): string {
    const rounded = Math.max(0, Math.round(totalSeconds));
    const mins = Math.floor(rounded / 60);
    const secs = rounded % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  /**
   * Resolves a FULL-LENGTH stereo master audio stream (320/160 kbps MP4/AAC, no 30-second cap)
   * for Cutout Music vocal isolation, with strict <= 5-minute duration filtering before download.
   */
  async function resolveFullTrackAudioForCutout(
    title: string,
    artist: string
  ): Promise<
    | { url: string; durationSec?: number; isFullTrack: boolean }
    | { skipped: true; durationSec: number; message: string }
    | null
  > {
    const { full, titleOnly } = cleanSongSearchQuery(title, artist);
    const terms = Array.from(new Set([full, titleOnly])).filter((t) => t.length >= 2);
    const wantedTitleLow = titleOnly.toLowerCase();
    const wantedArtistLow = artist.toLowerCase().split(/[,&]/)[0].trim();
    const wantsVariant =
      /\b(remix|live|acoustic|karaoke|instrumental|cover|slowed|reverb|lofi|lo-fi|nightcore|8d|mashup)\b/i.test(
        title
      );

    // 1. Primary: Full-length stereo master catalog (320 kbps / 160 kbps AAC MP4, entire track duration)
    for (const term of terms) {
      try {
        const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&q=${encodeURIComponent(
          term
        )}&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=8`;
        const searchRes = await fetch(searchUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(6000),
        });
        if (!searchRes.ok) continue;
        const searchJson = (await searchRes.json()) as {
          results?: Array<{
            title?: string;
            subtitle?: string;
            more_info?: {
              encrypted_media_url?: string;
              duration?: string | number;
              has_lyrics?: string;
              artistMap?: { primary_artists?: Array<{ name?: string }> };
            };
          }>;
        };
        const candidates = (searchJson.results || []).filter(
          (r) => typeof r.more_info?.encrypted_media_url === 'string' && r.more_info.encrypted_media_url.length > 8
        );
        if (candidates.length === 0) continue;

        candidates.sort((a, b) => {
          const score = (r: (typeof candidates)[number]) => {
            const tn = (r.title || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').toLowerCase().trim();
            const sub = (r.subtitle || '').toLowerCase();
            const primaryArtists = (r.more_info?.artistMap?.primary_artists || [])
              .map((p) => (p.name || '').toLowerCase())
              .join(' ');
            const artistBlob = `${sub} ${primaryArtists}`;
            let s = 0;
            if (tn === wantedTitleLow) s += 45;
            else if (tn.startsWith(wantedTitleLow)) s += 28;
            else if (tn.includes(wantedTitleLow)) s += 16;
            if (wantedArtistLow && artistBlob.includes(wantedArtistLow)) s += 24;
            if (
              !wantsVariant &&
              /\b(nightcore|remix|karaoke|instrumental|cover|slowed|reverb|lofi|lo-fi|8d|tribute|mashup|ringtone|unplugged)\b/i.test(
                `${tn} ${sub}`
              )
            ) {
              s -= 48;
            }
            const dur = Number(r.more_info?.duration || 0);
            if (dur >= 60) s += 12;
            return s;
          };
          return score(b) - score(a);
        });

        const best = candidates[0];
        if (!best?.more_info?.encrypted_media_url) continue;

        const durSec = Number(best.more_info.duration || 0);
        if (Number.isFinite(durSec) && durSec > MAX_CUTOUT_DURATION_SEC) {
          return {
            skipped: true,
            durationSec: durSec,
            message: `Skipped Cutout Music: "${title}" (${formatDurationShort(durSec)}) exceeds the 5-minute limit.`,
          };
        }

        const authUrl = `https://www.jiosaavn.com/api.php?__call=song.generateAuthToken&url=${encodeURIComponent(
          best.more_info.encrypted_media_url
        )}&bitrate=320&api_version=4&_format=json&ctx=web6dot0&_marker=0`;
        const authRes = await fetch(authUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(6000),
        });
        if (!authRes.ok) continue;
        const authJson = (await authRes.json()) as { auth_url?: string };
        if (!authJson.auth_url) continue;

        const cleanBase = authJson.auth_url
          .replace(/^https:\/\/web\.saavncdn\.com\//i, 'https://aac.saavncdn.com/')
          .split('?')[0];
        let parsedBase: URL;
        try {
          parsedBase = new URL(cleanBase);
        } catch {
          continue;
        }
        if (parsedBase.protocol !== 'https:' || parsedBase.hostname.toLowerCase() !== 'aac.saavncdn.com') {
          continue;
        }

        const variantUrls = Array.from(
          new Set([
            cleanBase.replace(/_(96|160)\.mp4$/i, '_320.mp4'),
            cleanBase.replace(/_(96|320)\.mp4$/i, '_160.mp4'),
            cleanBase,
          ])
        );

        for (const candidateUrl of variantUrls) {
          try {
            const probe = await fetch(candidateUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0', Range: 'bytes=0-1023' },
              signal: AbortSignal.timeout(5000),
            });
            if (probe.ok || probe.status === 206) {
              return {
                url: candidateUrl,
                durationSec: Number.isFinite(durSec) && durSec > 0 ? durSec : undefined,
                isFullTrack: true,
              };
            }
          } catch {
            // try next bitrate
          }
        }
      } catch {
        // try next search term
      }
    }

    // 2. Fallback if track is not available in the full-length catalog
    const fallbackUrl = await resolvePublicAudioUrl(title, artist);
    if (fallbackUrl) {
      return { url: fallbackUrl, isFullTrack: false };
    }
    return null;
  }

  /* ==================== True Background Native Audio Handoff (Strict Exact-Song Verification) ==================== */
  const bgAudioCache = new Map<
    string,
    { url: string; isFullTrack: boolean; durationSec?: number; matchedTitle?: string; expiresAt: number } | { none: true; expiresAt: number }
  >();

  const BG_TITLE_STOPWORDS = new Set([
    'the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'with', 'by', 'from',
    'song', 'full', 'official', 'video', 'audio', 'lyric', 'lyrics', 'lyrical', 'music',
    'hd', '4k', '8k', 'new', 'latest', 'trending', 'viral', 'status', 'reel', 'reels',
    'whatsapp', 'instagram', 'short', 'shorts', 'feat', 'ft', 'featuring', 'prod',
    'version', 'original', 'track', 'film', 'movie', 'ost', 'soundtrack', 'theme',
  ]);

  const BG_GENERIC_LABELS = new Set([
    't-series', 'tseries', 'zee music', 'zee music company', 'sony music', 'sony music india',
    'saregama', 'saregama music', 'tips', 'tips official', 'speed records', 'yrf', 'yrf music',
    'desimusicfactory', 'desi music factory', 'white hill music', 'times music', 'eros now',
    'svf', 'svf music', 'shemaroo', 'venus', 'youtube', 'various artists', 'reco pro', 'topic',
    'unknown artist', 'official', 'vevo',
  ]);

  const BG_VARIANT_KEYWORDS = [
    'remix', 'slowed', 'reverb', 'lofi', 'lo-fi', 'karaoke', 'instrumental', 'cover',
    'mashup', 'nightcore', '8d', 'unplugged', 'live', 'ringtone', 'acoustic', 'dj',
    'tribute', 'female', 'male', 'sad version', 'reprise', 'sped up', 'speed up', 'phonk',
  ];

  function normalizeSongTitleForStrictMatch(raw: string): string {
    return raw
      .replace(/&quot;/gi, ' ')
      .replace(/&amp;/gi, ' ')
      .replace(/&#0?39;/gi, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\|.*$/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractSignificantTokens(normalized: string): string[] {
    return normalized
      .split(' ')
      .map((w) => w.trim())
      .filter((w) => w.length >= 2 && !BG_TITLE_STOPWORDS.has(w));
  }

  function extractVariantFlags(raw: string): Set<string> {
    const low = raw.toLowerCase();
    const flags = new Set<string>();
    for (const kw of BG_VARIANT_KEYWORDS) {
      if (new RegExp(`\\b${kw.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}\\b`, 'i').test(low)) {
        flags.add(kw);
      }
    }
    return flags;
  }

  async function resolveBackgroundAudioStream(
    videoId: string,
    title: string,
    artist: string,
    expectedDurationSec?: number
  ): Promise<{ url: string; isFullTrack: boolean; durationSec?: number; matchedTitle?: string } | null> {
    const durBucket = expectedDurationSec && expectedDurationSec > 0 ? Math.round(expectedDurationSec / 10) * 10 : 0;
    const cacheKey = `${videoId || ''}::${title.toLowerCase().trim()}::${artist.toLowerCase().trim()}::${durBucket}`;
    const cached = bgAudioCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      if ('none' in cached) return null;
      return {
        url: cached.url,
        isFullTrack: cached.isFullTrack,
        durationSec: cached.durationSec,
        matchedTitle: cached.matchedTitle,
      };
    }

    const { full, titleOnly } = cleanSongSearchQuery(title, artist);
    const normWanted = normalizeSongTitleForStrictMatch(titleOnly || title);
    const wantedTokens = extractSignificantTokens(normWanted);
    if (wantedTokens.length === 0) {
      bgAudioCache.set(cacheKey, { none: true, expiresAt: Date.now() + 10 * 60 * 1000 });
      return null;
    }

    const wantedVariants = extractVariantFlags(title);
    const primaryArtistRaw = (artist || '')
      .replace(/\s*-\s*topic$/i, '')
      .split(/[,&|/]/)[0]
      .trim()
      .toLowerCase();
    const hasSpecificArtist =
      primaryArtistRaw.length >= 3 &&
      !BG_GENERIC_LABELS.has(primaryArtistRaw) &&
      !Array.from(BG_GENERIC_LABELS).some((lbl) => primaryArtistRaw.includes(lbl));
    const wantedArtistTokens = hasSpecificArtist
      ? extractSignificantTokens(normalizeSongTitleForStrictMatch(primaryArtistRaw))
      : [];

    // Also handle "Artist - Song Title" format commonly seen on YouTube
    const dashParts = title.split(/\s+[-–—]\s+/);
    const altTitleFromDash =
      dashParts.length >= 2 ? normalizeSongTitleForStrictMatch(dashParts[1]) : '';
    const altTitleTokens = altTitleFromDash ? extractSignificantTokens(altTitleFromDash) : [];

    const terms = Array.from(new Set([full, titleOnly, altTitleFromDash])).filter((t) => t.length >= 2);

    let resolved: { url: string; isFullTrack: boolean; durationSec?: number; matchedTitle?: string } | null = null;

    for (const term of terms) {
      try {
        const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&q=${encodeURIComponent(
          term
        )}&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=10`;
        const searchRes = await fetch(searchUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(5500),
        });
        if (!searchRes.ok) continue;
        const searchJson = (await searchRes.json()) as {
          results?: Array<{
            title?: string;
            subtitle?: string;
            more_info?: {
              encrypted_media_url?: string;
              duration?: string | number;
              artistMap?: { primary_artists?: Array<{ name?: string }> };
            };
          }>;
        };

        const rawCandidates = (searchJson.results || []).filter(
          (r) => typeof r.more_info?.encrypted_media_url === 'string' && r.more_info.encrypted_media_url.length > 8
        );
        if (rawCandidates.length === 0) continue;

        type ScoredCandidate = {
          item: (typeof rawCandidates)[number];
          score: number;
          durSec: number;
          cleanTitle: string;
        };

        const verifiedCandidates: ScoredCandidate[] = [];

        for (const r of rawCandidates) {
          const rawCandTitle = (r.title || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
          const normCand = normalizeSongTitleForStrictMatch(rawCandTitle);
          const candTokens = extractSignificantTokens(normCand);
          if (candTokens.length === 0) continue;

          // Reject unwanted variants (remix, slowed, cover, karaoke, phonk mismatch, etc.)
          const candVariants = extractVariantFlags(`${rawCandTitle} ${r.subtitle || ''}`);
          let variantConflict = false;
          for (const v of candVariants) {
            if (!wantedVariants.has(v)) {
              variantConflict = true;
              break;
            }
          }
          for (const v of wantedVariants) {
            if (!candVariants.has(v)) {
              variantConflict = true;
              break;
            }
          }
          if (variantConflict) continue;

          // Duration verification: reject clips (< 45s) or songs whose length diverges strongly from YouTube track
          const durSec = Number(r.more_info?.duration || 0);
          if (!Number.isFinite(durSec) || durSec < 45 || durSec > 1200) continue;
          if (
            expectedDurationSec &&
            expectedDurationSec >= 45 &&
            Math.abs(durSec - expectedDurationSec) > 40
          ) {
            continue;
          }

          // Compute strict bidirectional token overlap against both primary and dash-split titles
          const evalOverlap = (targetNorm: string, targetToks: string[]) => {
            if (targetToks.length === 0) return { exact: false, fwd: 0, bwd: 0 };
            const exact = normCand === targetNorm;
            const candSet = new Set(candTokens);
            const targetSet = new Set(targetToks);
            let matchedTarget = 0;
            for (const tok of targetSet) {
              if (candSet.has(tok)) matchedTarget++;
            }
            let matchedCand = 0;
            for (const tok of candSet) {
              if (targetSet.has(tok)) matchedCand++;
            }
            return {
              exact,
              fwd: matchedTarget / targetSet.size,
              bwd: matchedCand / candSet.size,
            };
          };

          const primaryMatch = evalOverlap(normWanted, wantedTokens);
          const altMatch =
            altTitleTokens.length >= 2 ? evalOverlap(altTitleFromDash, altTitleTokens) : { exact: false, fwd: 0, bwd: 0 };
          const bestMatch =
            (altMatch.exact ? 2 : altMatch.fwd + altMatch.bwd) >
            (primaryMatch.exact ? 2 : primaryMatch.fwd + primaryMatch.bwd)
              ? altMatch
              : primaryMatch;

          // HARD REQUIREMENT: Must either be an exact normalized title match OR high bidirectional token overlap!
          // Prevents a single shared word (e.g. "Dil", "Ishq", "Love") from ever playing a different song.
          const passesTitleGate =
            bestMatch.exact ||
            (bestMatch.fwd >= 0.8 && bestMatch.bwd >= 0.7) ||
            (wantedTokens.length === 1 && normCand === wantedTokens[0]);

          if (!passesTitleGate) continue;

          // Artist verification
          const sub = (r.subtitle || '').toLowerCase();
          const primaryArtists = (r.more_info?.artistMap?.primary_artists || [])
            .map((p) => (p.name || '').toLowerCase())
            .join(' ');
          const artistBlob = normalizeSongTitleForStrictMatch(`${sub} ${primaryArtists}`);
          let artistMatched = false;
          if (wantedArtistTokens.length > 0) {
            artistMatched = wantedArtistTokens.some((tok) => artistBlob.includes(tok));
            // For short 1-word titles (like "Paro", "Barsaat", "Insane"), REQUIRE artist match if artist is known
            if (wantedTokens.length <= 1 && !artistMatched) {
              continue;
            }
          }

          let score = bestMatch.exact ? 100 : Math.round((bestMatch.fwd * 50 + bestMatch.bwd * 40));
          if (artistMatched) score += 30;
          if (expectedDurationSec && expectedDurationSec >= 45) {
            const diff = Math.abs(durSec - expectedDurationSec);
            if (diff <= 10) score += 20;
            else if (diff <= 20) score += 10;
          }

          verifiedCandidates.push({
            item: r,
            score,
            durSec,
            cleanTitle: rawCandTitle,
          });
        }

        if (verifiedCandidates.length === 0) continue;
        verifiedCandidates.sort((a, b) => b.score - a.score);

        const best = verifiedCandidates[0];
        if (!best || best.score < 75 || !best.item.more_info?.encrypted_media_url) continue;

        const authUrl = `https://www.jiosaavn.com/api.php?__call=song.generateAuthToken&url=${encodeURIComponent(
          best.item.more_info.encrypted_media_url
        )}&bitrate=160&api_version=4&_format=json&ctx=web6dot0&_marker=0`;
        const authRes = await fetch(authUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(5500),
        });
        if (!authRes.ok) continue;
        const authJson = (await authRes.json()) as { auth_url?: string };
        if (!authJson.auth_url) continue;

        const cleanBase = authJson.auth_url
          .replace(/^https:\/\/web\.saavncdn\.com\//i, 'https://aac.saavncdn.com/')
          .split('?')[0];
        let parsedBase: URL;
        try {
          parsedBase = new URL(cleanBase);
        } catch {
          continue;
        }
        if (parsedBase.protocol !== 'https:' || parsedBase.hostname.toLowerCase() !== 'aac.saavncdn.com') {
          continue;
        }

        const variantUrls = Array.from(
          new Set([
            cleanBase.replace(/_(96|320)\.mp4$/i, '_160.mp4'),
            cleanBase.replace(/_(96|160)\.mp4$/i, '_320.mp4'),
            cleanBase,
          ])
        );

        for (const candidateUrl of variantUrls) {
          try {
            const probe = await fetch(candidateUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0', Range: 'bytes=0-1023' },
              signal: AbortSignal.timeout(4500),
            });
            if (probe.ok || probe.status === 206) {
              resolved = {
                url: candidateUrl,
                durationSec: best.durSec,
                isFullTrack: true,
                matchedTitle: best.cleanTitle,
              };
              break;
            }
          } catch {
            // try next bitrate
          }
        }
        if (resolved) break;
      } catch {
        // try next search term
      }
    }

    // NEVER fall back to loose 30-second iTunes/Deezer previews for background handoff—
    // better to keep the exact YouTube track than risk playing a different song!
    if (bgAudioCache.size > 400) {
      const firstKey = bgAudioCache.keys().next().value;
      if (firstKey) bgAudioCache.delete(firstKey);
    }
    if (resolved) {
      bgAudioCache.set(cacheKey, { ...resolved, expiresAt: Date.now() + 30 * 60 * 1000 });
    } else {
      bgAudioCache.set(cacheKey, { none: true, expiresAt: Date.now() + 10 * 60 * 1000 });
    }
    return resolved;
  }

  app.get('/api/audio/background-meta', async (req, res) => {
    const videoId = sanitizeText(req.query.videoId, 64);
    const title = sanitizeText(req.query.title, 140);
    const artist = sanitizeText(req.query.artist, 100);
    const rawDuration = typeof req.query.duration === 'string' ? req.query.duration : '';
    const expectedDurationSec = parseDurationToSeconds(rawDuration) ?? undefined;
    if (!title) {
      res.json({ available: false });
      return;
    }
    try {
      const resolved = await resolveBackgroundAudioStream(videoId, title, artist, expectedDurationSec);
      if (!resolved) {
        res.json({ available: false });
        return;
      }
      const params = new URLSearchParams({
        videoId: videoId || '',
        title,
        artist,
        ...(expectedDurationSec ? { duration: String(Math.round(expectedDurationSec)) } : {}),
      });
      res.json({
        available: true,
        streamUrl: `/api/audio/background-stream?${params.toString()}`,
        isFullTrack: resolved.isFullTrack,
        durationSec: resolved.durationSec,
        matchedTitle: resolved.matchedTitle,
      });
    } catch {
      res.json({ available: false });
    }
  });

  app.get('/api/audio/background-stream', async (req, res) => {
    const videoId = sanitizeText(req.query.videoId, 64);
    const title = sanitizeText(req.query.title, 140);
    const artist = sanitizeText(req.query.artist, 100);
    const rawDuration = typeof req.query.duration === 'string' ? req.query.duration : '';
    const expectedDurationSec = parseDurationToSeconds(rawDuration) ?? undefined;
    if (!title) {
      res.status(400).json({ error: 'Missing track title' });
      return;
    }
    try {
      const resolved = await resolveBackgroundAudioStream(videoId, title, artist, expectedDurationSec);
      if (!resolved) {
        res.status(404).json({ error: 'Verified background audio stream unavailable' });
        return;
      }
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0',
      };
      if (rangeHeader) {
        upstreamHeaders.Range = rangeHeader;
      }
      const upstream = await fetch(resolved.url, {
        headers: upstreamHeaders,
        signal: AbortSignal.timeout(15000),
      });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(502).json({ error: 'Upstream background audio error' });
        return;
      }

      const rawType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const contentType =
        !rawType || rawType === 'audio/x-m4a' || rawType === 'audio/m4a' || rawType === 'audio/aac'
          ? 'audio/mp4'
          : rawType;

      res.status(upstream.status);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      res.setHeader('Cache-Control', 'public, max-age=1800');

      const arrayBuf = await upstream.arrayBuffer();
      res.send(Buffer.from(arrayBuf));
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Failed to stream background audio' });
      }
    }
  });

  app.get('/api/offline/audio', async (req, res) => {
    const videoId = sanitizeText(req.query.videoId, 64);
    const title = sanitizeText(req.query.title, 140);
    const artist = sanitizeText(req.query.artist, 100);

    if (UPLOAD_ID_REGEX.test(videoId)) {
      const acc = await requireAccount(req, res);
      if (!acc) return;
      const uploaded = acc.state.uploadedTracks.find((t) => t.videoId === videoId);
      if (uploaded?.audioUrl?.startsWith('/api/uploads/')) {
        const filename = uploaded.audioUrl.slice('/api/uploads/'.length);
        if (SAFE_UPLOAD_FILE_REGEX.test(filename)) {
          const resolvedPath = path.resolve(UPLOADS_DIR, filename);
          if (resolvedPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
            const ext = filename.split('.').pop()?.toLowerCase() || 'mp3';
            res.setHeader('Content-Type', EXT_TO_CONTENT_TYPE[ext] || 'audio/mpeg');
            res.setHeader('X-Offline-Full', '1');
            res.sendFile(resolvedPath);
            return;
          }
        }
      }
    }

    if (!title && !VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: 'Missing track metadata for offline download.' });
      return;
    }

    try {
      const audioUrl = await resolvePublicAudioUrl(title, artist);
      if (!audioUrl) {
        res.status(404).json({ error: 'Offline audio stream unavailable for this track.' });
        return;
      }
      const upstream = await fetch(audioUrl, { signal: AbortSignal.timeout(10000) });
      if (!upstream.ok) {
        res.status(502).json({ error: 'Could not download offline audio stream.' });
        return;
      }
      const arrayBuf = await upstream.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const rawType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const contentType =
        rawType === 'audio/x-m4p' || rawType === 'audio/x-m4a' || rawType === 'audio/m4a' || rawType === 'audio/aac' || !rawType
          ? 'audio/mp4'
          : rawType;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('X-Offline-Full', '0');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buffer);
    } catch {
      res.status(502).json({ error: 'Failed to download audio for offline listening.' });
    }
  });

  app.get('/api/offline/artwork', async (req, res) => {
    const videoId = sanitizeText(req.query.videoId, 24);
    if (!VIDEO_ID_REGEX.test(videoId)) {
      res.status(400).json({ error: 'Invalid video ID.' });
      return;
    }
    try {
      const imgRes = await fetch(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!imgRes.ok) {
        res.status(404).end();
        return;
      }
      const buf = Buffer.from(await imgRes.arrayBuffer());
      res.setHeader('Content-Type', imgRes.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=604800');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  app.post('/api/state/history', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const rawPlayedAt = sanitizeText(req.body?.playedAt || track.playedAt, 40);
    const parsedDate = rawPlayedAt && !Number.isNaN(Date.parse(rawPlayedAt)) ? new Date(rawPlayedAt) : new Date();
    const playedAt = parsedDate.toISOString();
    const rawPlayedDay = String(req.body?.playedDay || track.playedDay || '').trim();
    const playedDay = /^\d{4}-\d{2}-\d{2}$/.test(rawPlayedDay)
      ? rawPlayedDay
      : playedAt.slice(0, 10);

    const historyEntry: Track = {
      ...track,
      playedAt,
      playedDay,
    };

    // Keep all history across days (up to 500 entries) strictly for this account
    state.history = [
      historyEntry,
      ...state.history.filter((t) => {
        const existingDay = t.playedDay || (t.playedAt ? t.playedAt.slice(0, 10) : '');
        return !(t.videoId === historyEntry.videoId && existingDay === playedDay);
      }),
    ].slice(0, 500);

    incrementArtistView(state, track.artist, 1);
    saveAccountState(ctx, state);
    res.json({ history: state.history, signals: state.signals });
  });

  app.post('/api/state/signal/share', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const existing = state.signals.sharedTracks.find((s) => s.videoId === track.videoId);
    if (existing) {
      existing.count = Math.min(existing.count + 1, 10_000);
      existing.lastSharedAt = new Date().toISOString();
    } else {
      state.signals.sharedTracks = [
        {
          videoId: track.videoId,
          title: track.title,
          artist: track.artist,
          genre: track.genre,
          language: track.language,
          count: 1,
          lastSharedAt: new Date().toISOString(),
        },
        ...state.signals.sharedTracks,
      ].slice(0, 100);
    }
    incrementArtistView(state, track.artist, 1);
    saveAccountState(ctx, state);
    res.json({ signals: state.signals });
  });

  app.post('/api/state/signal/artist-view', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const artistName = sanitizeText(req.body?.artistName, 100);
    if (!artistName) {
      res.status(400).json({ error: 'Artist name is required.' });
      return;
    }
    incrementArtistView(state, artistName, 1);
    saveAccountState(ctx, state);
    res.json({ signals: state.signals });
  });

  app.put('/api/state/personalization', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const raw = req.body?.personalization;
    if (!raw || typeof raw !== 'object') {
      res.status(400).json({ error: 'Personalization config object is required.' });
      return;
    }
    const p = raw as Record<string, unknown>;
    const cur = state.personalization;
    if (typeof p.enabled === 'boolean') cur.enabled = p.enabled;
    if (p.searchWeight !== undefined) cur.searchWeight = clampWeight(p.searchWeight, cur.searchWeight);
    if (p.likeWeight !== undefined) cur.likeWeight = clampWeight(p.likeWeight, cur.likeWeight);
    if (p.shareWeight !== undefined) cur.shareWeight = clampWeight(p.shareWeight, cur.shareWeight);
    if (p.saveWeight !== undefined) cur.saveWeight = clampWeight(p.saveWeight, cur.saveWeight);
    if (p.artistViewWeight !== undefined) cur.artistViewWeight = clampWeight(p.artistViewWeight, cur.artistViewWeight);
    if (p.discoveryRatio !== undefined) cur.discoveryRatio = clampWeight(p.discoveryRatio, cur.discoveryRatio);
    if (typeof p.timeOfDayEnabled === 'boolean') cur.timeOfDayEnabled = p.timeOfDayEnabled;
    if (
      typeof p.timeOfDayMode === 'string' &&
      VALID_TIME_OF_DAY_MODES.has(p.timeOfDayMode as TimeOfDayMode)
    ) {
      cur.timeOfDayMode = p.timeOfDayMode as TimeOfDayMode;
    }
    if (Array.isArray(p.boostedTerms)) {
      const seen = new Set<string>();
      const cleaned: string[] = [];
      for (const item of p.boostedTerms) {
        const s = sanitizeText(item, 60);
        if (s && !seen.has(s.toLowerCase())) {
          seen.add(s.toLowerCase());
          cleaned.push(s);
          if (cleaned.length >= 12) break;
        }
      }
      cur.boostedTerms = cleaned;
    }
    saveAccountState(ctx, state);
    res.json({ personalization: state.personalization });
  });

  app.delete('/api/state/signals', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    state.signals = {
      searchCounts: {},
      sharedTracks: [],
      artistViews: {},
    };
    saveAccountState(ctx, state);
    res.json({ signals: state.signals });
  });

  app.delete('/api/state/history', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    state.history = [];
    saveAccountState(ctx, state);
    res.json({ history: [] });
  });

  app.post('/api/state/comments', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const videoId = sanitizeText(req.body?.videoId, 16);
    const text = sanitizeText(req.body?.text, 400);
    if (!VIDEO_ID_REGEX.test(videoId) || !text) {
      res.status(400).json({ error: 'Valid videoId and comment text are required.' });
      return;
    }
    const comment: CommentItem = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      videoId,
      author: state.profile.name,
      handle: state.profile.handle,
      text,
      createdAt: new Date().toISOString(),
    };
    const existing = state.comments[videoId] || [];
    state.comments[videoId] = [comment, ...existing].slice(0, 100);
    saveAccountState(ctx, state);
    res.status(201).json({ comment, comments: state.comments[videoId] });
  });

  app.post('/api/state/playlists', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const name = sanitizeText(req.body?.name, 80);
    const description = sanitizeText(req.body?.description, 200);
    const initialTrack = req.body?.initialTrack ? validateTrack(req.body.initialTrack) : null;
    if (!name) {
      res.status(400).json({ error: 'Playlist name is required.' });
      return;
    }

    const existing = state.playlists.find((p) => p.name.trim().toLowerCase() === name.toLowerCase());
    if (existing) {
      if (initialTrack && !existing.tracks.some((t) => t.videoId === initialTrack.videoId)) {
        existing.tracks = [initialTrack, ...existing.tracks].slice(0, 200);
      }
      saveAccountState(ctx, state);
      res.status(200).json({ playlist: existing, playlists: state.playlists, reusedExisting: true });
      return;
    }

    const playlist: Playlist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      description: description || 'Custom RECO Pro playlist.',
      tracks: initialTrack ? [initialTrack] : [],
      createdAt: new Date().toISOString(),
    };
    state.playlists = [playlist, ...state.playlists].slice(0, 100);
    saveAccountState(ctx, state);
    res.status(201).json({ playlist, playlists: state.playlists, reusedExisting: false });
  });

  app.post('/api/state/playlists/:id/tracks', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const playlistId = sanitizeText(req.params.id, 64);
    const action = req.body?.action === 'remove' ? 'remove' : 'add';
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) {
      res.status(404).json({ error: 'Playlist not found.' });
      return;
    }
    if (action === 'remove') {
      pl.tracks = pl.tracks.filter((t) => t.videoId !== track.videoId);
    } else if (!pl.tracks.some((t) => t.videoId === track.videoId)) {
      pl.tracks = [track, ...pl.tracks].slice(0, 200);
    }
    saveAccountState(ctx, state);
    res.json({ playlist: pl, playlists: state.playlists });
  });

  app.delete('/api/state/playlists/:id', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const playlistId = sanitizeText(req.params.id, 64);
    state.playlists = state.playlists.filter((p) => p.id !== playlistId);
    saveAccountState(ctx, state);
    res.json({ playlists: state.playlists });
  });

  app.post('/api/state/follow', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const raw = req.body?.artist;
    if (!raw || typeof raw !== 'object') {
      res.status(400).json({ error: 'Invalid artist payload.' });
      return;
    }
    const id = sanitizeText(raw.id, 64);
    const name = sanitizeText(raw.name, 100);
    if (!id || !name) {
      res.status(400).json({ error: 'Artist id and name required.' });
      return;
    }
    const exists = state.followedArtists.some((a) => a.id === id);
    if (exists) {
      state.followedArtists = state.followedArtists.filter((a) => a.id !== id);
    } else {
      state.followedArtists = [
        {
          id,
          name,
          genre: sanitizeText(raw.genre, 60) || 'Music',
          country: sanitizeText(raw.country, 60) || 'Global',
          language: sanitizeText(raw.language, 40) || 'English',
          monthlyLabel: sanitizeText(raw.monthlyLabel, 60) || 'Featured Artist',
          query: sanitizeText(raw.query, 120) || `${name} official music video`,
          sampleVideoId: VIDEO_ID_REGEX.test(String(raw.sampleVideoId || ''))
            ? String(raw.sampleVideoId)
            : '4NRXx6U8ABQ',
          avatarUrl:
            typeof raw.avatarUrl === 'string' && isTrustedAvatarUrl(raw.avatarUrl)
              ? raw.avatarUrl
              : artistAvatarCache[name.toLowerCase()]?.url || undefined,
          accentHex: /^#[0-9A-Fa-f]{6}$/.test(String(raw.accentHex || ''))
            ? String(raw.accentHex)
            : '#FF3B5C',
        },
        ...state.followedArtists,
      ].slice(0, 100);
    }
    saveAccountState(ctx, state);
    res.json({ following: !exists, followedArtists: state.followedArtists });
  });

  app.put('/api/state/profile', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const body = req.body || {};
    if (body.profile && typeof body.profile === 'object') {
      const p = body.profile as Record<string, unknown>;
      const name = sanitizeText(p.name, 60);
      const handle = sanitizeText(p.handle, 40);
      const bio = sanitizeText(p.bio, 220);
      if (name) state.profile.name = name;
      if (handle) state.profile.handle = handle.startsWith('@') ? handle : `@${handle}`;
      if (typeof p.bio === 'string') state.profile.bio = bio;
      if (typeof p.avatarUrl === 'string') {
        const rawAvatar = p.avatarUrl.trim();
        if (rawAvatar === '') {
          delete state.profile.avatarUrl;
        } else if (
          rawAvatar.length <= 165_000 &&
          /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rawAvatar)
        ) {
          state.profile.avatarUrl = rawAvatar;
        } else if (rawAvatar.length <= 500 && /^https:\/\/[^\s"'<>]+$/i.test(rawAvatar)) {
          state.profile.avatarUrl = rawAvatar;
        }
      }
      if (Array.isArray(p.preferredMoods)) {
        const validMoods = new Set([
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
        state.profile.preferredMoods = p.preferredMoods.filter(
          (m): m is AppStateData['profile']['preferredMoods'][number] =>
            typeof m === 'string' && validMoods.has(m)
        );
      }
      if (Array.isArray(p.preferredLanguages)) {
        state.profile.preferredLanguages = p.preferredLanguages
          .map((l) => sanitizeText(l, 32))
          .filter(Boolean)
          .slice(0, 16);
      }
    }
    if (body.settings && typeof body.settings === 'object') {
      const s = body.settings as Record<string, unknown>;
      // Auto-Play is permanently enabled
      state.settings.autoPlay = true;
      if (typeof s.autoAdvance === 'boolean') state.settings.autoAdvance = s.autoAdvance;
      if (typeof s.startMuted === 'boolean') state.settings.startMuted = s.startMuted;
      if (typeof s.studioPro === 'boolean') state.settings.studioPro = s.studioPro;
      if (typeof s.dataSaver === 'boolean') state.settings.dataSaver = s.dataSaver;
      if (typeof s.defaultVolume === 'number' && Number.isFinite(s.defaultVolume)) {
        state.settings.defaultVolume = Math.min(Math.max(Math.round(s.defaultVolume), 0), 100);
      }
      if (s.theme === 'dark' || s.theme === 'light') {
        state.settings.theme = s.theme;
      }
      const validPresets = new Set<AudioPreset>(['studio', 'vinyl', 'bass', 'vocal']);
      if (typeof s.audioPreset === 'string' && validPresets.has(s.audioPreset as AudioPreset)) {
        state.settings.audioPreset = s.audioPreset as AudioPreset;
      }
    }
    saveAccountState(ctx, state);
    res.json({ profile: state.profile, settings: state.settings });
  });

  app.post('/api/state/restore', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    if (ctx.kind === 'ephemeral') {
      res.status(400).json({ error: 'Valid account or guest ID required to restore state.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    let changed = false;

    const unionTracks = (existing: Track[], rawIncoming: unknown, cap: number): Track[] => {
      if (!Array.isArray(rawIncoming) || rawIncoming.length === 0) return existing;
      const seen = new Set(existing.map((t) => t.videoId));
      const next = [...existing];
      for (const item of rawIncoming) {
        const valid = validateTrack(item);
        if (!valid || seen.has(valid.videoId)) continue;
        seen.add(valid.videoId);
        next.push(valid);
        changed = true;
        if (next.length >= cap) break;
      }
      return next.slice(0, cap);
    };

    state.likedTracks = unionTracks(state.likedTracks || [], body.likedTracks, 300);
    state.savedTracks = unionTracks(state.savedTracks || [], body.savedTracks, 300);
    state.history = unionTracks(state.history || [], body.history, 150);
    state.songBioTracks = unionTracks(state.songBioTracks || [], body.songBioTracks, 30);

    if (Array.isArray(body.followedArtists) && body.followedArtists.length > 0) {
      const existingArtists = Array.isArray(state.followedArtists) ? state.followedArtists : [];
      const seenNames = new Set(existingArtists.map((a) => a.name.toLowerCase()));
      const nextArtists = [...existingArtists];
      for (const raw of body.followedArtists) {
        if (!raw || typeof raw !== 'object') continue;
        const a = raw as Partial<ArtistSummary>;
        const cleanName = sanitizeText(a.name, 80);
        if (!cleanName || seenNames.has(cleanName.toLowerCase())) continue;
        const rawAvatar = typeof a.avatarUrl === 'string' ? a.avatarUrl.trim() : '';
        const safeAvatar =
          rawAvatar.startsWith('https://') || rawAvatar.startsWith('http://') || rawAvatar.startsWith('/')
            ? rawAvatar.slice(0, 600)
            : undefined;
        seenNames.add(cleanName.toLowerCase());
        nextArtists.push({
          id: sanitizeText(a.id, 80) || cleanName.toLowerCase().replace(/\s+/g, '-'),
          name: cleanName,
          genre: sanitizeText(a.genre, 40) || 'Music',
          country: sanitizeText(a.country, 40) || 'Global',
          language: sanitizeText(a.language, 40) || 'Multi',
          monthlyLabel: sanitizeText(a.monthlyLabel, 40) || 'Featured Artist',
          query: sanitizeText(a.query, 100) || cleanName,
          sampleVideoId: sanitizeText(a.sampleVideoId, 32),
          accentHex: sanitizeText(a.accentHex, 16) || '#e11d48',
          ...(safeAvatar ? { avatarUrl: safeAvatar } : {}),
        });
        changed = true;
        if (nextArtists.length >= 150) break;
      }
      state.followedArtists = nextArtists;
    }

    if (Array.isArray(body.playlists) && body.playlists.length > 0) {
      const existingPlaylists = Array.isArray(state.playlists) ? [...state.playlists] : [];
      for (const rawPl of body.playlists.slice(0, 60)) {
        if (!rawPl || typeof rawPl !== 'object') continue;
        const pl = rawPl as Partial<Playlist>;
        const cleanName = sanitizeText(pl.name, 80);
        const cleanId = sanitizeText(pl.id, 80) || `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        if (!cleanName) continue;
        const validIncomingTracks = Array.isArray(pl.tracks)
          ? pl.tracks.map((t) => validateTrack(t)).filter((t): t is Track => Boolean(t)).slice(0, 200)
          : [];
        const matchIdx = existingPlaylists.findIndex(
          (p) => p.id === cleanId || p.name.toLowerCase() === cleanName.toLowerCase()
        );
        if (matchIdx >= 0) {
          const target = existingPlaylists[matchIdx];
          const seenIds = new Set(target.tracks.map((t) => t.videoId));
          const additions = validIncomingTracks.filter((t) => !seenIds.has(t.videoId));
          if (additions.length > 0) {
            existingPlaylists[matchIdx] = {
              ...target,
              tracks: [...target.tracks, ...additions].slice(0, 200),
            };
            changed = true;
          }
        } else if (existingPlaylists.length < 60) {
          existingPlaylists.push({
            id: cleanId,
            name: cleanName,
            description: sanitizeText(pl.description, 200) || '',
            tracks: validIncomingTracks,
            createdAt:
              typeof pl.createdAt === 'string' && !Number.isNaN(Date.parse(pl.createdAt))
                ? pl.createdAt
                : new Date().toISOString(),
          });
          changed = true;
        }
      }
      state.playlists = existingPlaylists;
    }

    if (body.songStatus && typeof body.songStatus === 'object') {
      const rawStatus = body.songStatus as Partial<SongStatus>;
      const validTrack = validateTrack(rawStatus.track);
      if (validTrack) {
        const incomingSetAt =
          typeof rawStatus.setAt === 'string' && !Number.isNaN(Date.parse(rawStatus.setAt))
            ? rawStatus.setAt
            : new Date().toISOString();
        const currentSetAtMs = state.songStatus?.setAt ? Date.parse(state.songStatus.setAt) : 0;
        const incomingSetAtMs = Date.parse(incomingSetAt);
        if (!state.songStatus || incomingSetAtMs > currentSetAtMs) {
          const startSec = Number.isFinite(Number(rawStatus.startSec))
            ? Math.max(0, Math.floor(Number(rawStatus.startSec)))
            : 0;
          const endSec = Number.isFinite(Number(rawStatus.endSec))
            ? Math.max(startSec + 5, Math.min(startSec + 60, Math.floor(Number(rawStatus.endSec))))
            : startSec + 60;
          state.songStatus = {
            track: validTrack,
            startSec,
            endSec,
            label: sanitizeText(rawStatus.label, 60) || '1m Highlight',
            setAt: incomingSetAt,
          };
          changed = true;
        }
      }
    }

    if (body.profile && typeof body.profile === 'object') {
      const p = body.profile as Record<string, unknown>;
      const defaults = getDefaultState(ctx).profile;
      const incomingName = sanitizeText(p.name, 60);
      if (incomingName && (!state.profile.name || state.profile.name === defaults.name)) {
        state.profile.name = incomingName;
        changed = true;
      }
      const incomingHandle = sanitizeText(p.handle, 40);
      if (incomingHandle && (!state.profile.handle || state.profile.handle === defaults.handle)) {
        state.profile.handle = incomingHandle.startsWith('@') ? incomingHandle : `@${incomingHandle}`;
        changed = true;
      }
      const incomingBio = sanitizeText(p.bio, 240);
      if (incomingBio && (!state.profile.bio || state.profile.bio === defaults.bio)) {
        state.profile.bio = incomingBio;
        changed = true;
      }
      if (typeof p.avatarUrl === 'string' && !state.profile.avatarUrl) {
        const rawAvatar = p.avatarUrl.trim();
        if (
          rawAvatar.length > 0 &&
          rawAvatar.length <= 350_000 &&
          (rawAvatar.startsWith('https://') ||
            rawAvatar.startsWith('http://') ||
            rawAvatar.startsWith('/') ||
            rawAvatar.startsWith('data:image/'))
        ) {
          state.profile.avatarUrl = rawAvatar;
          changed = true;
        }
      }
    }

    if (body.personalization && typeof body.personalization === 'object') {
      const pers = body.personalization as Partial<FeedPersonalizationConfig>;
      if (typeof pers.enabled === 'boolean') state.personalization.enabled = pers.enabled;
      state.personalization.searchWeight = clampWeight(pers.searchWeight, state.personalization.searchWeight);
      state.personalization.likeWeight = clampWeight(pers.likeWeight, state.personalization.likeWeight);
      state.personalization.shareWeight = clampWeight(pers.shareWeight, state.personalization.shareWeight);
      state.personalization.saveWeight = clampWeight(pers.saveWeight, state.personalization.saveWeight);
      state.personalization.artistViewWeight = clampWeight(
        pers.artistViewWeight,
        state.personalization.artistViewWeight
      );
      state.personalization.discoveryRatio = clampWeight(pers.discoveryRatio, state.personalization.discoveryRatio);
      if (Array.isArray(pers.boostedTerms) && pers.boostedTerms.length > 0) {
        const existingTerms = new Set(state.personalization.boostedTerms.map((t) => t.toLowerCase()));
        for (const term of pers.boostedTerms) {
          const clean = sanitizeText(term, 40);
          if (clean && !existingTerms.has(clean.toLowerCase()) && state.personalization.boostedTerms.length < 20) {
            existingTerms.add(clean.toLowerCase());
            state.personalization.boostedTerms.push(clean);
            changed = true;
          }
        }
      }
    }

    state.settings.autoPlay = true;
    if (changed) {
      saveAccountState(ctx, state);
    }

    res.json({ state });
  });

  app.post('/api/state/song-bio', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const action = req.body?.action === 'add' || req.body?.action === 'remove' ? req.body.action : 'toggle';
    const current = Array.isArray(state.songBioTracks) ? state.songBioTracks : [];
    const exists = current.some((t) => t.videoId === track.videoId);
    let added = exists;

    if (action === 'remove' || (action === 'toggle' && exists)) {
      state.songBioTracks = current.filter((t) => t.videoId !== track.videoId);
      added = false;
    } else if (!exists) {
      state.songBioTracks = [track, ...current].slice(0, 30);
      added = true;
    }

    saveAccountState(ctx, state);
    res.json({ added, songBioTracks: state.songBioTracks });
  });

  app.put('/api/state/song-status', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const rawStart = Number(req.body?.startSec);
    const rawEnd = Number(req.body?.endSec);
    const startSec = Number.isFinite(rawStart) ? Math.max(0, Math.min(3600, Math.floor(rawStart))) : 0;
    const endSec = Number.isFinite(rawEnd)
      ? Math.max(startSec + 5, Math.min(startSec + 60, Math.floor(rawEnd)))
      : startSec + 60;
    const label =
      typeof req.body?.label === 'string' && req.body.label.trim()
        ? req.body.label.trim().slice(0, 60)
        : '1-Min Highlight';

    state.songStatus = {
      track,
      startSec,
      endSec,
      label,
      setAt: new Date().toISOString(),
    };
    saveAccountState(ctx, state);
    res.json({ songStatus: state.songStatus });
  });

  app.delete('/api/state/song-status', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    state.songStatus = null;
    saveAccountState(ctx, state);
    res.json({ songStatus: null });
  });

  // 6. Secure Library Audio File Upload, Stream Serving, and Delete
  app.post(
    '/api/library/upload',
    express.raw({ type: 'audio/*', limit: '25mb' }),
    async (req, res) => {
      const acc = await requireAccount(req, res);
      if (!acc) return;
      const { ctx, state } = acc;

      const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const rawFileNameHeader = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : '';
      let decodedName = '';
      try {
        decodedName = decodeURIComponent(rawFileNameHeader);
      } catch {
        decodedName = rawFileNameHeader;
      }

      const extFromMime = ALLOWED_AUDIO_MIME_TO_EXT[contentType];
      const extMatch = decodedName.toLowerCase().match(/\.(mp3|wav|m4a|ogg|flac|aac|webm)$/);
      const ext = extFromMime || (extMatch ? extMatch[1] : '');

      if (!ext || !EXT_TO_CONTENT_TYPE[ext]) {
        res.status(400).json({ error: 'Unsupported audio format. Upload MP3, WAV, M4A, OGG, FLAC, AAC, or WEBM.' });
        return;
      }

      const buffer = req.body;
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        res.status(400).json({ error: 'Uploaded file is empty.' });
        return;
      }

      const fileUuid = crypto.randomUUID();
      const safeFileName = `${fileUuid}.${ext}`;
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      const targetPath = path.resolve(UPLOADS_DIR, safeFileName);
      if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }

      fs.writeFileSync(targetPath, buffer);

      const decodeHeader = (h: unknown, fallback: string, maxLen: number) => {
        if (typeof h !== 'string' || !h) return fallback;
        try {
          return sanitizeText(decodeURIComponent(h), maxLen) || fallback;
        } catch {
          return sanitizeText(h, maxLen) || fallback;
        }
      };

      const baseTitle = decodedName.replace(/\.[^.]+$/, '') || 'Uploaded Track';
      const title = decodeHeader(req.headers['x-track-title'], sanitizeText(baseTitle, 140), 180);
      const artist = decodeHeader(req.headers['x-track-artist'], state.profile.name || 'Local Upload', 120);
      const duration = decodeHeader(req.headers['x-track-duration'], '', 16) || undefined;

      const uploadedTrack: Track = {
        videoId: `upload-${fileUuid}`,
        title,
        artist,
        thumbnail: '/src/assets/images/mood_chill_lounge_1796458732901.jpg',
        duration,
        genre: 'Uploaded Audio',
        language: 'Local File',
        audioUrl: `/api/uploads/${safeFileName}`,
        isUploaded: true,
        fileSizeBytes: buffer.length,
        publishedAt: new Date().toISOString(),
      };

      state.uploadedTracks = [uploadedTrack, ...state.uploadedTracks].slice(0, 100);
      saveAccountState(ctx, state);
      res.status(201).json({ track: uploadedTrack, uploadedTracks: state.uploadedTracks });
    }
  );

  app.get('/api/uploads/:filename', (req, res) => {
    const filename = sanitizeText(req.params.filename, 64);
    if (!SAFE_UPLOAD_FILE_REGEX.test(filename)) {
      res.status(400).json({ error: 'Invalid audio file identifier.' });
      return;
    }
    const resolvedPath = path.resolve(UPLOADS_DIR, filename);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Audio file not found.' });
      return;
    }
    const ext = filename.split('.').pop()?.toLowerCase() || 'mp3';
    res.setHeader('Content-Type', EXT_TO_CONTENT_TYPE[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.sendFile(resolvedPath);
  });

  app.delete('/api/library/uploads/:trackId', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const trackId = sanitizeText(req.params.trackId, 64);
    if (!UPLOAD_ID_REGEX.test(trackId)) {
      res.status(400).json({ error: 'Invalid uploaded track ID.' });
      return;
    }
    const target = state.uploadedTracks.find((t) => t.videoId === trackId);
    if (target?.audioUrl?.startsWith('/api/uploads/')) {
      const filename = target.audioUrl.slice('/api/uploads/'.length);
      if (SAFE_UPLOAD_FILE_REGEX.test(filename)) {
        const resolvedPath = path.resolve(UPLOADS_DIR, filename);
        if (resolvedPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
          try {
            fs.unlinkSync(resolvedPath);
          } catch {
            // ignore unlink errors
          }
        }
      }
    }
    state.uploadedTracks = state.uploadedTracks.filter((t) => t.videoId !== trackId);
    saveAccountState(ctx, state);
    res.json({ uploadedTracks: state.uploadedTracks });
  });

  // 6b. Cutout Music — Full-Track Neural MDX-Net Vocal Removal (strictly up to 5 minutes, saved under Library · Cutout Music)
  interface CutoutJobRecord {
    jobId: string;
    scopeKey: string;
    status: 'processing' | 'done' | 'skipped' | 'error';
    progress: number;
    stage: string;
    engine?: 'uvr-mdx-net-inst-hq3' | 'studio-dsp-fallback';
    skipped?: boolean;
    durationSec?: number;
    maxDurationSec?: number;
    message?: string;
    track?: Track;
    cutoutTracks?: Track[];
    error?: string;
    updatedAt: number;
  }

  const cutoutJobs = new Map<string, CutoutJobRecord>();
  const SAFE_JOB_ID_REGEX = /^cutjob-[a-f0-9-]{36}$/i;

  function pruneOldCutoutJobs() {
    const cutoff = Date.now() - 30 * 60 * 1000;
    for (const [id, job] of cutoutJobs.entries()) {
      if (job.updatedAt < cutoff && job.status !== 'processing') {
        cutoutJobs.delete(id);
      }
    }
  }

  app.post('/api/library/cutout-music', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid song selected for Cutout Music.' });
      return;
    }

    // Duration pre-filter: strictly skip tracks exceeding 5 minutes (300 seconds)
    const declaredDurationSec = parseDurationToSeconds(track.duration);
    if (declaredDurationSec !== null && declaredDurationSec > MAX_CUTOUT_DURATION_SEC) {
      res.status(200).json({
        skipped: true,
        reason: 'exceeds_duration_limit',
        durationSec: declaredDurationSec,
        maxDurationSec: MAX_CUTOUT_DURATION_SEC,
        message: `Skipped Cutout Music: "${track.title}" (${formatDurationShort(
          declaredDurationSec
        )}) exceeds the 5-minute maximum duration.`,
      });
      return;
    }

    // If user selected an already-separated cutout track directly, return immediately
    if (CUTOUT_ID_REGEX.test(track.videoId)) {
      const existingCutout = state.cutoutTracks.find((t) => t.videoId === track.videoId);
      if (existingCutout) {
        res.json({ track: existingCutout, cutoutTracks: state.cutoutTracks, alreadyExisted: true });
        return;
      }
    }

    pruneOldCutoutJobs();
    const jobId = `cutjob-${crypto.randomUUID()}`;
    const job: CutoutJobRecord = {
      jobId,
      scopeKey: ctx.scopeKey,
      status: 'processing',
      progress: 4,
      stage: 'Preparing full stereo audio master…',
      updatedAt: Date.now(),
    };
    cutoutJobs.set(jobId, job);

    const runJob = async (): Promise<void> => {
      try {
        let sourceFilePath: string | undefined;
        let sourceBuffer: Buffer | undefined;
        let sourceExt = 'm4a';

        // Case 1: User-uploaded local audio file owned by this account (full track)
        if (UPLOAD_ID_REGEX.test(track.videoId)) {
          const uploaded = state.uploadedTracks.find((t) => t.videoId === track.videoId);
          if (uploaded?.audioUrl?.startsWith('/api/uploads/')) {
            const filename = uploaded.audioUrl.slice('/api/uploads/'.length);
            if (SAFE_UPLOAD_FILE_REGEX.test(filename)) {
              const resolvedPath = path.resolve(UPLOADS_DIR, filename);
              if (resolvedPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
                sourceFilePath = resolvedPath;
              }
            }
          }
        }

        // Case 2: Catalog / YouTube feed track — resolve FULL-LENGTH stereo master (no 30s cap)
        if (!sourceFilePath) {
          job.progress = 6;
          job.stage = 'Fetching full-length stereo track…';
          job.updatedAt = Date.now();
          const resolved = await resolveFullTrackAudioForCutout(track.title, track.artist);
          if (!resolved) {
            throw new Error('Could not find a stereo audio stream for this song to remove vocals.');
          }
          if ('skipped' in resolved) {
            job.status = 'skipped';
            job.skipped = true;
            job.progress = 100;
            job.durationSec = resolved.durationSec;
            job.maxDurationSec = MAX_CUTOUT_DURATION_SEC;
            job.stage = 'Skipped (over 5 minutes)';
            job.message = resolved.message;
            job.updatedAt = Date.now();
            return;
          }
          const upstream = await fetch(resolved.url, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(30_000),
          });
          if (!upstream.ok) {
            throw new Error('Unable to download full song audio for vocal removal.');
          }
          const arrBuf = await upstream.arrayBuffer();
          sourceBuffer = Buffer.from(arrBuf);
          if (sourceBuffer.length < 1024) {
            throw new Error('Downloaded audio stream was empty.');
          }
          const ct = (upstream.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('mpeg') || ct.includes('mp3')) sourceExt = 'mp3';
          else if (ct.includes('wav')) sourceExt = 'wav';
          else if (ct.includes('ogg')) sourceExt = 'ogg';
          else if (ct.includes('webm')) sourceExt = 'webm';
          else sourceExt = 'm4a';
        }

        const isolated = await isolateInstrumentalTrack({
          sourceFilePath,
          sourceBuffer,
          sourceExt,
          outputDir: CUTOUTS_DIR,
          onProgress: (ev) => {
            job.progress = Math.max(job.progress, Math.min(99, ev.progress));
            job.stage = ev.stage;
            job.updatedAt = Date.now();
          },
        });

        const freshState = getAccountState(ctx);
        const baseTitle = track.title.replace(/\s*\(Instrumental\)\s*$/i, '').trim() || track.title;
        const cutoutId = `cutout-${isolated.fileName.replace(/\.mp3$/i, '')}`;
        const nowIso = new Date().toISOString();

        // Remove any previous cutout file for the same source song in this account
        const previousSameSource = freshState.cutoutTracks.find(
          (t) => t.sourceVideoId === track.videoId || t.videoId === track.videoId
        );
        if (previousSameSource?.audioUrl?.startsWith('/api/cutouts/')) {
          const prevFile = previousSameSource.audioUrl.slice('/api/cutouts/'.length);
          if (SAFE_CUTOUT_FILE_REGEX.test(prevFile)) {
            const prevPath = path.resolve(CUTOUTS_DIR, prevFile);
            if (prevPath.startsWith(CUTOUTS_DIR + path.sep) && fs.existsSync(prevPath)) {
              try {
                fs.unlinkSync(prevPath);
              } catch {
                // ignore unlink errors
              }
            }
          }
        }

        const cutoutTrack: Track = {
          videoId: cutoutId,
          sourceVideoId: track.videoId,
          title: `${baseTitle} (Instrumental)`,
          artist: track.artist,
          thumbnail:
            track.thumbnail ||
            (VIDEO_ID_REGEX.test(track.videoId)
              ? `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`
              : '/src/assets/images/mood_chill_lounge_1796458732901.jpg'),
          duration: isolated.durationLabel || track.duration,
          genre: 'Cutout Music',
          language: track.language,
          audioUrl: `/api/cutouts/${isolated.fileName}`,
          isCutout: true,
          fileSizeBytes: isolated.fileSizeBytes,
          cutoutAt: nowIso,
          publishedAt: nowIso,
        };

        freshState.cutoutTracks = [
          cutoutTrack,
          ...freshState.cutoutTracks.filter(
            (t) => t.sourceVideoId !== track.videoId && t.videoId !== cutoutId
          ),
        ].slice(0, 100);
        saveAccountState(ctx, freshState);

        job.status = 'done';
        job.progress = 100;
        job.stage = 'Saved to Library · Cutout Music';
        job.engine = isolated.engine;
        job.durationSec = isolated.durationSec;
        job.track = cutoutTrack;
        job.cutoutTracks = freshState.cutoutTracks;
        job.updatedAt = Date.now();
      } catch (err) {
        if (err instanceof CutoutDurationExceededError) {
          job.status = 'skipped';
          job.skipped = true;
          job.progress = 100;
          job.durationSec = err.durationSec;
          job.maxDurationSec = err.maxDurationSec;
          job.stage = 'Skipped (over 5 minutes)';
          job.message = err.message;
          job.updatedAt = Date.now();
          return;
        }
        job.status = 'error';
        job.error = err instanceof Error ? err.message : 'Failed to isolate instrumental music.';
        job.updatedAt = Date.now();
      }
    };

    const wantsSync = req.query.sync === '1';
    if (wantsSync) {
      await runJob();
      if (job.status === 'skipped') {
        res.status(200).json({
          skipped: true,
          reason: 'exceeds_duration_limit',
          durationSec: job.durationSec,
          maxDurationSec: job.maxDurationSec ?? MAX_CUTOUT_DURATION_SEC,
          message: job.message,
        });
        return;
      }
      if (job.status === 'error') {
        res.status(500).json({ error: job.error || 'Failed to isolate instrumental music.' });
        return;
      }
      res.status(201).json({
        track: job.track,
        cutoutTracks: job.cutoutTracks,
        engine: job.engine,
      });
      return;
    }

    // Launch background neural isolation immediately and return jobId for live progress polling
    void runJob();
    res.status(202).json({
      jobId: job.jobId,
      status: job.status,
      progress: job.progress,
      stage: job.stage,
    });
  });

  app.get('/api/library/cutout-music/status/:jobId', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const jobId = sanitizeText(req.params.jobId, 64);
    if (!SAFE_JOB_ID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid separation job ID.' });
      return;
    }
    const job = cutoutJobs.get(jobId);
    if (!job || job.scopeKey !== acc.ctx.scopeKey) {
      res.status(404).json({ error: 'Separation job not found.' });
      return;
    }
    res.json({
      jobId: job.jobId,
      status: job.status,
      progress: job.progress,
      stage: job.stage,
      engine: job.engine,
      skipped: job.skipped,
      durationSec: job.durationSec,
      maxDurationSec: job.maxDurationSec,
      message: job.message,
      track: job.track,
      cutoutTracks: job.cutoutTracks,
      error: job.error,
    });
  });

  app.get('/api/cutouts/:filename', (req, res) => {
    const filename = sanitizeText(req.params.filename, 64);
    if (!SAFE_CUTOUT_FILE_REGEX.test(filename)) {
      res.status(400).json({ error: 'Invalid cutout audio identifier.' });
      return;
    }
    const resolvedPath = path.resolve(CUTOUTS_DIR, filename);
    if (!resolvedPath.startsWith(CUTOUTS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Cutout music file not found.' });
      return;
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.sendFile(resolvedPath);
  });

  app.delete('/api/library/cutout-music/:trackId', async (req, res) => {
    const acc = await requireAccount(req, res);
    if (!acc) return;
    const { ctx, state } = acc;
    const trackId = sanitizeText(req.params.trackId, 64);
    if (!CUTOUT_ID_REGEX.test(trackId)) {
      res.status(400).json({ error: 'Invalid cutout track ID.' });
      return;
    }
    const target = state.cutoutTracks.find((t) => t.videoId === trackId);
    if (target?.audioUrl?.startsWith('/api/cutouts/')) {
      const filename = target.audioUrl.slice('/api/cutouts/'.length);
      if (SAFE_CUTOUT_FILE_REGEX.test(filename)) {
        const resolvedPath = path.resolve(CUTOUTS_DIR, filename);
        if (resolvedPath.startsWith(CUTOUTS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
          try {
            fs.unlinkSync(resolvedPath);
          } catch {
            // ignore unlink errors
          }
        }
      }
    }
    state.cutoutTracks = state.cutoutTracks.filter((t) => t.videoId !== trackId);
    saveAccountState(ctx, state);
    res.json({ cutoutTracks: state.cutoutTracks });
  });

  // 7. Direct Song Listening & Recognition (Server-Side Gemini Multimodal Audio Understanding)
  const RECOGNIZE_ALLOWED_MIMES = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/mp3',
    'audio/ogg',
    'audio/wav',
    'audio/x-wav',
    'audio/aac',
    'audio/flac',
  ]);

  app.post('/api/audio/recognize', express.json({ limit: '6mb' }), async (req, res) => {
    const rawBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm';
    const normalizedMime = rawMime.split(';')[0].trim().toLowerCase();

    if (!RECOGNIZE_ALLOWED_MIMES.has(normalizedMime)) {
      res.status(400).json({ error: 'Unsupported audio clip format.' });
      return;
    }

    const cleanBase64 = rawBase64.replace(/^data:audio\/[a-z0-9.+-]+(?:;[^,]+)?;base64,/i, '');
    if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
      res.status(400).json({ error: 'Invalid audio data provided.' });
      return;
    }

    const decodedBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (decodedBytes < 200 || decodedBytes > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'Audio clip must be between 1 and 12 seconds long.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Audio song recognition requires GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    try {
      const candidate = await recognizeAudioWithGemini(ai, cleanBase64, normalizedMime);

      if (!candidate.recognized || !candidate.searchQuery) {
        res.json({
          recognized: false,
          notes:
            candidate.notes ||
            'Could not catch a clear song. Move closer to the music or turn the volume up and try again.',
          tracks: [],
        } satisfies AudioRecognitionResponse);
        return;
      }

      // Track recognized search query strictly on the active account's signals
      const resolvedAcc = await resolveRequestAccount(req);
      if (!('error' in resolvedAcc)) {
        const accountState = getAccountState(resolvedAcc.ctx);
        incrementSearchSignal(accountState, candidate.searchQuery);
        saveAccountState(resolvedAcc.ctx, accountState);
      }

      // Fast parallel YouTube lookup (title+artist AND title-only) + official-song ranking so exact song always lands at index 0
      const primaryQuery =
        candidate.songTitle && candidate.artist
          ? `${candidate.songTitle} ${candidate.artist} official song`
          : `${candidate.searchQuery} official song`;
      const titleOnlyQuery =
        candidate.songTitle && candidate.artist
          ? `${candidate.songTitle} official song`
          : '';

      const [primaryTracks, titleOnlyTracks] = await Promise.all([
        fetchQueryTracksFast(primaryQuery, 10),
        titleOnlyQuery && titleOnlyQuery.toLowerCase() !== primaryQuery.toLowerCase()
          ? fetchQueryTracksFast(titleOnlyQuery, 8)
          : Promise.resolve([] as Track[]),
      ]);

      const mergedById = new Map<string, Track>();
      for (const t of [...primaryTracks, ...titleOnlyTracks]) {
        if (!mergedById.has(t.videoId)) mergedById.set(t.videoId, t);
      }
      let finalTracks = rankRecognizedTracks(Array.from(mergedById.values()), candidate);

      if (finalTracks.length === 0 && candidate.searchQuery !== primaryQuery) {
        const retryTracks = await fetchQueryTracksFast(candidate.searchQuery, 10);
        finalTracks = rankRecognizedTracks(retryTracks, candidate);
      }

      if (finalTracks.length === 0) {
        const tokens = candidate.searchQuery.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
        finalTracks = CURATED_TRACKS.filter((t) => {
          const hay = `${t.title} ${t.artist} ${t.language || ''}`.toLowerCase();
          return tokens.some((tok) => hay.includes(tok));
        }).slice(0, 8);
      }

      res.json({
        recognized: true,
        songTitle: candidate.songTitle || candidate.searchQuery,
        artist: candidate.artist || undefined,
        language: candidate.language || undefined,
        searchQuery: candidate.searchQuery,
        confidence: candidate.confidence,
        notes: candidate.notes || (candidate.heardLyrics ? `Heard: “${candidate.heardLyrics}”` : undefined),
        tracks: finalTracks,
      } satisfies AudioRecognitionResponse);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Song recognition failed.';
      console.error('[audio/recognize] failed:', message.slice(0, 220));
      res.status(502).json({
        error: /api[_ ]?key/i.test(message)
          ? 'Please verify your GEMINI_API_KEY in Settings > Secrets.'
          : 'Could not analyze the audio right now. Please try again.',
      });
    }
  });

  // 8. Photo / Image Environment Analyzer -> Fast Status Song Matcher (Server-Side Gemini Vision)
  const IMAGE_ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const imageMatchCache = new Map<string, CacheEntry<ImageSongMatchResponse>>();

  let ytApiFastCooldownUntil = 0;

  async function fetchQueryTracksFast(query: string, maxResults = 6): Promise<Track[]> {
    const cacheKey = `feed:${query}`;
    const cached = getCached(cacheKey);
    if (cached && cached.tracks.length > 0) {
      return cached.tracks.slice(0, maxResults);
    }

    const apiKey = process.env.YOUTUBE_API_KEY?.trim();
    if (apiKey && Date.now() >= ytApiFastCooldownUntil) {
      const apiRes = await queryYouTubeDataApi(query, maxResults);
      if (apiRes && apiRes.tracks.length > 0) {
        setCached(cacheKey, { tracks: apiRes.tracks, source: 'youtube_api', queryLabel: query });
        return apiRes.tracks;
      }
      // Pause hitting YouTube Data API for 3 minutes if it failed/hit quota so live search responds immediately
      ytApiFastCooldownUntil = Date.now() + 3 * 60 * 1000;
    }

    const liveRes = await queryYouTubePublicSearch(query, maxResults);
    if (liveRes && liveRes.length > 0) {
      setCached(cacheKey, { tracks: liveRes, source: 'youtube_live', queryLabel: query });
      return liveRes;
    }

    return [];
  }

  app.post('/api/image/match-songs', express.json({ limit: '6mb' }), async (req, res) => {
    const rawBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
    const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'image/jpeg';
    const normalizedMime = rawMime.split(';')[0].trim().toLowerCase();
    const preferredLanguage = sanitizeText(req.body?.preferredLanguage, 32) || 'Auto';

    if (!IMAGE_ALLOWED_MIMES.has(normalizedMime)) {
      res.status(400).json({ error: 'Unsupported image format. Please upload a JPEG, PNG, or WebP photo.' });
      return;
    }

    const cleanBase64 = rawBase64.replace(/^data:image\/[a-z0-9.+-]+(?:;[^,]+)?;base64,/i, '');
    if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
      res.status(400).json({ error: 'Invalid image payload provided.' });
      return;
    }

    const decodedBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (decodedBytes < 100 || decodedBytes > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'Image must be under 4 MB.' });
      return;
    }

    const imgHash = crypto
      .createHash('sha256')
      .update(cleanBase64)
      .update(`:${preferredLanguage.toLowerCase()}`)
      .digest('hex')
      .slice(0, 24);
    const hit = imageMatchCache.get(imgHash);
    if (hit && Date.now() < hit.expiresAt) {
      res.json(hit.data);
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Photo song matching requires GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    try {
      const analysis = await analyzePhotoVibeWithGemini(
        ai,
        cleanBase64,
        normalizedMime,
        preferredLanguage
      );
      const { environment, mood, sceneSummary, suggestedCaption, vibeKeywords, songQueries } =
        analysis;

      // Run all 3 YouTube lookups in parallel for fastest response
      const queryBatches = await Promise.all(
        songQueries.map((q) => fetchQueryTracksFast(q, 5))
      );

      const merged = new Map<string, Track>();
      const maxLen = Math.max(0, ...queryBatches.map((b) => b.length));
      for (let i = 0; i < maxLen; i++) {
        for (const batch of queryBatches) {
          const item = batch[i];
          if (item && !merged.has(item.videoId)) {
            merged.set(item.videoId, {
              ...item,
              matchReason: `Matches photo · ${environment}`,
            });
            if (merged.size >= 14) break;
          }
        }
        if (merged.size >= 14) break;
      }

      if (merged.size < 6) {
        const keywords = `${environment} ${mood} ${vibeKeywords.join(' ')}`.toLowerCase().split(/\s+/).filter(Boolean);
        const fallbackPool = seededShuffle(CURATED_TRACKS, `${environment}-${mood}`);
        for (const t of fallbackPool) {
          const hay = `${t.title} ${t.artist} ${t.mood || ''} ${t.genre || ''} ${t.language || ''}`.toLowerCase();
          if (keywords.some((kw) => kw.length > 2 && hay.includes(kw)) || merged.size < 8) {
            if (!merged.has(t.videoId)) {
              merged.set(t.videoId, { ...t, matchReason: `Matches photo · ${environment}` });
            }
          }
          if (merged.size >= 12) break;
        }
      }

      if (songQueries[0]) {
        const resolvedAcc = await resolveRequestAccount(req);
        if (!('error' in resolvedAcc)) {
          const accountState = getAccountState(resolvedAcc.ctx);
          incrementSearchSignal(accountState, songQueries[0]);
          saveAccountState(resolvedAcc.ctx, accountState);
        }
      }

      const payload: ImageSongMatchResponse = {
        sceneSummary,
        environment,
        mood,
        vibeKeywords,
        suggestedCaption,
        songQueries,
        tracks: Array.from(merged.values()),
      };

      if (imageMatchCache.size > 40) {
        const oldest = imageMatchCache.keys().next().value;
        if (oldest) imageMatchCache.delete(oldest);
      }
      imageMatchCache.set(imgHash, { data: payload, expiresAt: Date.now() + 10 * 60 * 1000 });

      res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const status = (err as { status?: number })?.status;
      console.error('[image/match-songs] failed:', status, message.slice(0, 240));
      if (status === 429) {
        res.status(429).json({
          error: 'Photo analysis is momentarily busy. Wait a few seconds and tap Retry.',
        });
        return;
      }
      res.status(502).json({
        error: /api[_ ]?key/i.test(message)
          ? 'Please verify your GEMINI_API_KEY in Settings > Secrets.'
          : 'Could not analyze that photo right now. Please tap Retry.',
      });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const httpServer = http.createServer(app);

  // Mount Real-Time Chat, Friends, DMs, Direct Voice Calling & Live Rooms WebSocket Hub
  const socialHub = attachSocialHub(app, httpServer, {
    dataDir: DATA_DIR,
    requireAccount,
    resolveCredentials: async ({ token, guestId }) => {
      const cleanToken = typeof token === 'string' ? token.trim() : '';
      if (cleanToken) {
        const session = activeSessions.get(cleanToken);
        if (session) {
          if (Date.now() > session.expiresAt) {
            activeSessions.delete(cleanToken);
            return { error: 'Session expired. Please log in again.' };
          }
          if (!SAFE_UID_REGEX.test(session.uid)) {
            return { error: 'Invalid session account.' };
          }
          return {
            ctx: {
              scopeKey: `user:${session.uid}`,
              kind: 'user',
              uid: session.uid,
              email: session.email,
              displayName: session.displayName,
            },
          };
        }
        const verified = await verifyFirebaseIdToken(cleanToken);
        if (!verified) {
          return { error: 'Invalid or expired authentication token.' };
        }
        return {
          ctx: {
            scopeKey: `user:${verified.uid}`,
            kind: 'user',
            uid: verified.uid,
            email: verified.email,
            displayName: verified.displayName,
          },
        };
      }
      const cleanGuest = typeof guestId === 'string' ? guestId.trim() : '';
      if (cleanGuest && GUEST_ID_REGEX.test(cleanGuest)) {
        return {
          ctx: {
            scopeKey: `guest:${cleanGuest}`,
            kind: 'guest',
            uid: cleanGuest,
          },
        };
      }
      return { error: 'Valid account token or Guest ID required.' };
    },
    getAccountState,
    validateTrack,
    getContextualRecommendations: (requestedSlot) => {
      const slot =
        requestedSlot && requestedSlot in TIME_OF_DAY_PROFILES
          ? requestedSlot
          : getServerTimeOfDaySlot();
      const profile = TIME_OF_DAY_PROFILES[slot];
      const preferredSet = new Set(profile.preferredMoods);
      const matched = CURATED_TRACKS.filter(
        (t) => t.mood && preferredSet.has(t.mood.toLowerCase())
      );
      const fallback = CURATED_TRACKS.filter(
        (t) => !t.mood || !preferredSet.has(t.mood.toLowerCase())
      );
      const combined = [...seededShuffle(matched, `room-rec-${slot}`), ...seededShuffle(fallback, `room-fb-${slot}`)];
      return {
        label: `${profile.label} Mode · AI Curated`,
        tracks: combined.slice(0, 12),
      };
    },
  });

  // Mount Owner-Only Admin Panel, Maintenance Mode, Music Moderation, Warnings & Support Helpline Hub
  adminHubRef = attachAdminHub(app, {
    dataDir: DATA_DIR,
    uploadsDir: UPLOADS_DIR,
    allowedAudioMimeToExt: ALLOWED_AUDIO_MIME_TO_EXT,
    curatedTracks: CURATED_TRACKS,
    requireAccount,
    social: socialHub,
  });

  // Explicitly serve Android Digital Asset Links (TWA verification) & /manifest.json alias
  // with strict JSON headers and zero redirects in both dev and production.
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const candidates = [
      path.resolve(__dirname, 'public', '.well-known', 'assetlinks.json'),
      path.resolve(__dirname, 'dist', '.well-known', 'assetlinks.json'),
    ];
    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.sendFile(filePath);
        return;
      }
    }
    res.status(404).json({ error: 'assetlinks.json not found' });
  });

  app.get('/manifest.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      id: '/',
      name: 'RECO Pro',
      short_name: 'RECO Pro',
      description: 'Vertical music discovery, live listening rooms, and social streaming.',
      theme_color: '#0A0A0C',
      background_color: '#0A0A0C',
      display: 'standalone',
      display_override: ['standalone', 'fullscreen'],
      orientation: 'any',
      start_url: '/',
      scope: '/',
      categories: ['music', 'entertainment', 'social'],
      launch_handler: {
        client_mode: 'navigate-existing',
      },
      icons: [
        { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    });
  });

  // Mount Vite middleware in development, or serve dist in production
  let viteServer: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { dotfiles: 'allow' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.on('error', (err) => {
    console.error('RECO Pro server error:', err);
    process.exit(1);
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`RECO Pro server listening on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    // Pre-warm multimodal photo scene vectors in background so first photo upload is fast
    const ai = getGeminiClient();
    if (ai) {
      warmPhotoSceneEmbeddings(ai).catch(() => {
        // Non-blocking warm-up; will retry on demand if needed
      });
    }
  });

  const shutdown = () => {
    httpServer.close(() => {
      if (viteServer) {
        viteServer.close().finally(() => process.exit(0));
      } else {
        process.exit(0);
      }
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start RECO Pro server:', err);
  process.exit(1);
});
