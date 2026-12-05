import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { CURATED_ARTISTS, CURATED_TRACKS, FEED_SEED_QUERIES } from './server/musicCatalog.ts';
import type { AppStateData, AudioPreset, CommentItem, FeedResponse, Playlist, Track } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'reco-store.json');

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const UPLOAD_ID_REGEX = /^upload-[a-f0-9-]{36}$/i;
const SAFE_UPLOAD_FILE_REGEX = /^[a-f0-9-]{36}\.(mp3|wav|m4a|ogg|flac|aac|webm)$/i;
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

function validateTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const videoId = typeof obj.videoId === 'string' ? obj.videoId.trim() : '';
  const isUploadedId = UPLOAD_ID_REGEX.test(videoId);
  if (!VIDEO_ID_REGEX.test(videoId) && !isUploadedId) return null;
  const title = sanitizeText(obj.title, 180) || 'Untitled Track';
  const artist = sanitizeText(obj.artist, 120) || 'Unknown Artist';
  const thumbnail =
    typeof obj.thumbnail === 'string' &&
    (obj.thumbnail.startsWith('https://') || obj.thumbnail.startsWith('/src/assets/images/'))
      ? obj.thumbnail.slice(0, 300)
      : isUploadedId
        ? ''
        : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const audioUrl =
    typeof obj.audioUrl === 'string' &&
    obj.audioUrl.startsWith('/api/uploads/') &&
    SAFE_UPLOAD_FILE_REGEX.test(obj.audioUrl.slice('/api/uploads/'.length))
      ? obj.audioUrl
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
    isUploaded: Boolean(obj.isUploaded && audioUrl),
    fileSizeBytes:
      typeof obj.fileSizeBytes === 'number' && Number.isFinite(obj.fileSizeBytes)
        ? obj.fileSizeBytes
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

// Persistent JSON state store (strictly confined to DATA_DIR/reco-store.json)
function getDefaultState(): AppStateData {
  const defaultHindi = CURATED_TRACKS.find((t) => t.language === 'Hindi') || CURATED_TRACKS[0];
  return {
    likedTracks: [defaultHindi, CURATED_TRACKS[0]],
    savedTracks: [CURATED_TRACKS[4], CURATED_TRACKS[25]],
    uploadedTracks: [],
    history: [],
    playlists: [
      {
        id: 'pl-midnight-rotation',
        name: 'Midnight Rotation',
        description: 'Late-night Hindi acoustic, synth, and vinyl cuts.',
        tracks: [defaultHindi, CURATED_TRACKS[0], CURATED_TRACKS[12]],
        createdAt: new Date().toISOString(),
      },
      {
        id: 'pl-high-tempo',
        name: 'High Tempo Run',
        description: 'Forward-driving drums and festival energy.',
        tracks: [CURATED_TRACKS[6], CURATED_TRACKS[13], CURATED_TRACKS[42]],
        createdAt: new Date().toISOString(),
      },
    ],
    followedArtists: [CURATED_ARTISTS[2], CURATED_ARTISTS[0]],
    comments: {
      '4NRXx6U8ABQ': [
        {
          id: 'cmt-1',
          videoId: '4NRXx6U8ABQ',
          author: 'Maya Lin',
          handle: '@mayalin',
          text: 'Still the cleanest synth bassline of the decade. Instant replay every time.',
          createdAt: new Date(Date.now() - 3600_000 * 5).toISOString(),
        },
        {
          id: 'cmt-2',
          videoId: '4NRXx6U8ABQ',
          author: 'Devon Brooks',
          handle: '@dbrooks',
          text: 'Late night highway soundtrack perfection.',
          createdAt: new Date(Date.now() - 3600_000 * 2).toISOString(),
        },
      ],
      'BddP6PYo2gs': [
        {
          id: 'cmt-3',
          videoId: 'BddP6PYo2gs',
          author: 'Rohan Mehta',
          handle: '@rohanm',
          text: 'Arijit Singh and Pritam never miss on the chorus lift.',
          createdAt: new Date(Date.now() - 3600_000 * 6).toISOString(),
        },
      ],
    },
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
}

function loadStore(): AppStateData {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const initial = getDefaultState();
      fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppStateData>;
    const defaults = getDefaultState();
    return {
      likedTracks: Array.isArray(parsed.likedTracks) ? parsed.likedTracks : defaults.likedTracks,
      savedTracks: Array.isArray(parsed.savedTracks) ? parsed.savedTracks : defaults.savedTracks,
      uploadedTracks: Array.isArray(parsed.uploadedTracks) ? parsed.uploadedTracks : defaults.uploadedTracks,
      history: Array.isArray(parsed.history) ? parsed.history : defaults.history,
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : defaults.playlists,
      followedArtists: Array.isArray(parsed.followedArtists) ? parsed.followedArtists : defaults.followedArtists,
      comments: parsed.comments && typeof parsed.comments === 'object' ? parsed.comments : defaults.comments,
      profile: { ...defaults.profile, ...(parsed.profile || {}) },
      settings: {
        ...defaults.settings,
        ...(parsed.settings || {}),
        // Ensure autoPlay defaults strictly to false if not yet persisted
        autoPlay: typeof parsed.settings?.autoPlay === 'boolean' ? parsed.settings.autoPlay : false,
      },
    };
  } catch {
    return getDefaultState();
  }
}

function saveStore(state: AppStateData) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only edge runtimes; state stays alive in memory
  }
}

let appState: AppStateData = loadStore();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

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

  // 1. Dynamic Vertical Feed Generator
  // Default Home feed prioritizes Trending Hindi & Indian music (~60%) alongside Trending English hits (~40%)
  app.get('/api/youtube/feed', async (req, res) => {
    const seed = sanitizeText(req.query.seed, 64) || String(Date.now());
    const mood = sanitizeText(req.query.mood, 32).toLowerCase();
    const genre = sanitizeText(req.query.genre, 40);
    const language = sanitizeText(req.query.language, 32);
    const excludeRaw = sanitizeText(req.query.exclude, 1200);
    const excludeSet = new Set(
      excludeRaw
        .split(',')
        .map((id) => id.trim())
        .filter((id) => VIDEO_ID_REGEX.test(id))
    );
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 4), 24);

    // Default Home Page: Interleave Trending Hindi & Indian music + Trending English hits
    if (!mood && !genre && !language) {
      const hindiPool = FEED_SEED_QUERIES.hindiIndian;
      const engPool = FEED_SEED_QUERIES.englishTrending;
      const hindiQuery = hindiPool[hashSeed(`${seed}-hi`) % hindiPool.length];
      const engQuery = engPool[hashSeed(`${seed}-en`) % engPool.length];

      const [hindiRes, engRes] = await Promise.all([
        fetchQueryTracks(hindiQuery, 14),
        fetchQueryTracks(engQuery, 12),
      ]);

      const source: FeedResponse['source'] =
        hindiRes.source === 'youtube_api' || engRes.source === 'youtube_api'
          ? 'youtube_api'
          : hindiRes.source === 'youtube_live' || engRes.source === 'youtube_live'
            ? 'youtube_live'
            : 'catalog';

      const hindiLive = seededShuffle(
        hindiRes.tracks.map((t) => ({ ...t, language: t.language || 'Hindi', genre: t.genre || 'Trending Indian' })),
        `${seed}-hi`
      );
      const engLive = seededShuffle(
        engRes.tracks.map((t) => ({ ...t, language: t.language || 'English', genre: t.genre || 'Trending English' })),
        `${seed}-en`
      );

      const hindiCatalog = seededShuffle(
        CURATED_TRACKS.filter((t) => t.language === 'Hindi' || t.language === 'Punjabi'),
        `${seed}-hi-cat`
      );
      const engCatalog = seededShuffle(
        CURATED_TRACKS.filter((t) => t.language === 'English'),
        `${seed}-en-cat`
      );

      const hindiQueue = [...hindiLive, ...hindiCatalog].filter((t) => !excludeSet.has(t.videoId));
      const engQueue = [...engLive, ...engCatalog].filter((t) => !excludeSet.has(t.videoId));

      // Interleave 2 Hindi/Indian tracks for every 1 Trending English track (keeps Hindi/Indian prioritized alongside English)
      const mergedMap = new Map<string, Track>();
      let hiIdx = 0;
      let enIdx = 0;
      while (mergedMap.size < limit && (hiIdx < hindiQueue.length || enIdx < engQueue.length)) {
        for (let k = 0; k < 2 && hiIdx < hindiQueue.length && mergedMap.size < limit; k++) {
          const item = hindiQueue[hiIdx++];
          if (!mergedMap.has(item.videoId)) mergedMap.set(item.videoId, item);
        }
        if (enIdx < engQueue.length && mergedMap.size < limit) {
          const item = engQueue[enIdx++];
          if (!mergedMap.has(item.videoId)) mergedMap.set(item.videoId, item);
        }
      }

      if (mergedMap.size < limit) {
        for (const t of seededShuffle(CURATED_TRACKS, `${seed}-fallback`)) {
          if (!excludeSet.has(t.videoId) && !mergedMap.has(t.videoId)) {
            mergedMap.set(t.videoId, t);
            if (mergedMap.size >= limit) break;
          }
        }
      }

      res.json({
        tracks: Array.from(mergedMap.values()).slice(0, limit),
        source,
        queryLabel: 'Trending Hindi, Indian & English',
      } satisfies FeedResponse);
      return;
    }

    // Filtered Feed (Mood, Genre, or Language)
    let query = '';
    let queryLabel = 'Fresh Mix';

    if (mood && FEED_SEED_QUERIES[mood]) {
      const pool = FEED_SEED_QUERIES[mood];
      query = pool[hashSeed(`${seed}-${mood}`) % pool.length];
      queryLabel = `${mood.charAt(0).toUpperCase() + mood.slice(1)} Radio`;
    } else if (genre) {
      query = `${genre} official music video hits`;
      queryLabel = `${genre} Feed`;
    } else {
      query = `${language} hit songs official music video`;
      queryLabel = `${language} Music`;
    }

    const { tracks: baseTracks, source } = await fetchQueryTracks(query, 18);

    let catalogPool = CURATED_TRACKS;
    if (mood) {
      const filtered = CURATED_TRACKS.filter((t) => t.mood === mood);
      if (filtered.length > 0) catalogPool = filtered;
    } else if (genre) {
      const gLower = genre.toLowerCase();
      const filtered = CURATED_TRACKS.filter((t) => t.genre?.toLowerCase().includes(gLower));
      if (filtered.length > 0) catalogPool = filtered;
    } else if (language) {
      const lLower = language.toLowerCase();
      const filtered = CURATED_TRACKS.filter((t) => t.language?.toLowerCase() === lLower);
      if (filtered.length > 0) catalogPool = filtered;
    }

    const mergedMap = new Map<string, Track>();
    for (const t of seededShuffle(baseTracks, seed)) {
      if (!excludeSet.has(t.videoId)) mergedMap.set(t.videoId, t);
    }
    for (const t of seededShuffle(catalogPool, `${seed}-cat`)) {
      if (!excludeSet.has(t.videoId) && !mergedMap.has(t.videoId)) {
        mergedMap.set(t.videoId, t);
      }
    }
    if (mergedMap.size < limit) {
      for (const t of seededShuffle(CURATED_TRACKS, `${seed}-more`)) {
        if (!excludeSet.has(t.videoId) && !mergedMap.has(t.videoId)) {
          mergedMap.set(t.videoId, t);
        }
      }
    }

    const tracks = Array.from(mergedMap.values()).slice(0, limit);
    res.json({ tracks, source, queryLabel } satisfies FeedResponse);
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

  // 3. Daily Trending Songs Charts
  app.get('/api/youtube/trending', async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 12, 5), 25);
    const todayKey = new Date().toISOString().slice(0, 10);
    const cacheKey = `trending:${todayKey}`;

    const cached = getCached(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const apiTracks = await queryYouTubeTrendingApi(limit);
    if (apiTracks && apiTracks.length > 0) {
      const payload: FeedResponse = {
        tracks: apiTracks,
        source: 'youtube_api',
        queryLabel: 'Daily Trending Charts',
      };
      setCached(cacheKey, payload);
      res.json(payload);
      return;
    }

    const liveTracks = await queryYouTubePublicSearch('top trending songs official music video 2026', limit);
    if (liveTracks && liveTracks.length > 0) {
      const payload: FeedResponse = {
        tracks: liveTracks,
        source: 'youtube_live',
        queryLabel: 'Daily Trending Charts',
      };
      setCached(cacheKey, payload);
      res.json(payload);
      return;
    }

    const dailySorted = seededShuffle(CURATED_TRACKS, `trending-${todayKey}`).slice(0, limit);
    res.json({
      tracks: dailySorted,
      source: 'catalog',
      queryLabel: 'Daily Trending Charts',
    } satisfies FeedResponse);
  });

  // 4. Artists Directory & Artist Top Tracks
  app.get('/api/artists', (_req, res) => {
    res.json({ artists: CURATED_ARTISTS });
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

  // 5. Persistent Library, Likes, Saves, Comments, Playlists, Follows, Profile & Settings
  app.get('/api/state', (_req, res) => {
    res.json(appState);
  });

  app.post('/api/state/like', (req, res) => {
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const exists = appState.likedTracks.some((t) => t.videoId === track.videoId);
    if (exists) {
      appState.likedTracks = appState.likedTracks.filter((t) => t.videoId !== track.videoId);
    } else {
      appState.likedTracks = [track, ...appState.likedTracks].slice(0, 250);
    }
    saveStore(appState);
    res.json({ liked: !exists, likedTracks: appState.likedTracks });
  });

  app.post('/api/state/save', (req, res) => {
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const exists = appState.savedTracks.some((t) => t.videoId === track.videoId);
    if (exists) {
      appState.savedTracks = appState.savedTracks.filter((t) => t.videoId !== track.videoId);
    } else {
      appState.savedTracks = [track, ...appState.savedTracks].slice(0, 250);
    }
    saveStore(appState);
    res.json({ saved: !exists, savedTracks: appState.savedTracks });
  });

  app.post('/api/state/history', (req, res) => {
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    appState.history = [track, ...appState.history.filter((t) => t.videoId !== track.videoId)].slice(0, 100);
    saveStore(appState);
    res.json({ history: appState.history });
  });

  app.delete('/api/state/history', (_req, res) => {
    appState.history = [];
    saveStore(appState);
    res.json({ history: [] });
  });

  app.post('/api/state/comments', (req, res) => {
    const videoId = sanitizeText(req.body?.videoId, 16);
    const text = sanitizeText(req.body?.text, 400);
    if (!VIDEO_ID_REGEX.test(videoId) || !text) {
      res.status(400).json({ error: 'Valid videoId and comment text are required.' });
      return;
    }
    const comment: CommentItem = {
      id: `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      videoId,
      author: appState.profile.name,
      handle: appState.profile.handle,
      text,
      createdAt: new Date().toISOString(),
    };
    const existing = appState.comments[videoId] || [];
    appState.comments[videoId] = [comment, ...existing].slice(0, 100);
    saveStore(appState);
    res.status(201).json({ comment, comments: appState.comments[videoId] });
  });

  app.post('/api/state/playlists', (req, res) => {
    const name = sanitizeText(req.body?.name, 80);
    const description = sanitizeText(req.body?.description, 200);
    if (!name) {
      res.status(400).json({ error: 'Playlist name is required.' });
      return;
    }
    const playlist: Playlist = {
      id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      description: description || 'Custom RECO V2 playlist.',
      tracks: [],
      createdAt: new Date().toISOString(),
    };
    appState.playlists = [playlist, ...appState.playlists].slice(0, 50);
    saveStore(appState);
    res.status(201).json({ playlist, playlists: appState.playlists });
  });

  app.post('/api/state/playlists/:id/tracks', (req, res) => {
    const playlistId = sanitizeText(req.params.id, 64);
    const action = req.body?.action === 'remove' ? 'remove' : 'add';
    const track = validateTrack(req.body?.track);
    if (!track) {
      res.status(400).json({ error: 'Invalid track payload.' });
      return;
    }
    const pl = appState.playlists.find((p) => p.id === playlistId);
    if (!pl) {
      res.status(404).json({ error: 'Playlist not found.' });
      return;
    }
    if (action === 'remove') {
      pl.tracks = pl.tracks.filter((t) => t.videoId !== track.videoId);
    } else if (!pl.tracks.some((t) => t.videoId === track.videoId)) {
      pl.tracks = [track, ...pl.tracks].slice(0, 200);
    }
    saveStore(appState);
    res.json({ playlist: pl, playlists: appState.playlists });
  });

  app.delete('/api/state/playlists/:id', (req, res) => {
    const playlistId = sanitizeText(req.params.id, 64);
    appState.playlists = appState.playlists.filter((p) => p.id !== playlistId);
    saveStore(appState);
    res.json({ playlists: appState.playlists });
  });

  app.post('/api/state/follow', (req, res) => {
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
    const exists = appState.followedArtists.some((a) => a.id === id);
    if (exists) {
      appState.followedArtists = appState.followedArtists.filter((a) => a.id !== id);
    } else {
      appState.followedArtists = [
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
          accentHex: /^#[0-9A-Fa-f]{6}$/.test(String(raw.accentHex || ''))
            ? String(raw.accentHex)
            : '#FF3B5C',
        },
        ...appState.followedArtists,
      ].slice(0, 100);
    }
    saveStore(appState);
    res.json({ following: !exists, followedArtists: appState.followedArtists });
  });

  app.put('/api/state/profile', (req, res) => {
    const body = req.body || {};
    if (body.profile && typeof body.profile === 'object') {
      const p = body.profile as Record<string, unknown>;
      const name = sanitizeText(p.name, 60);
      const handle = sanitizeText(p.handle, 40);
      const bio = sanitizeText(p.bio, 220);
      if (name) appState.profile.name = name;
      if (handle) appState.profile.handle = handle.startsWith('@') ? handle : `@${handle}`;
      if (typeof p.bio === 'string') appState.profile.bio = bio;
      if (Array.isArray(p.preferredMoods)) {
        const validMoods = new Set(['chill', 'workout', 'lofi', 'party', 'sad', 'focus']);
        appState.profile.preferredMoods = p.preferredMoods.filter(
          (m): m is AppStateData['profile']['preferredMoods'][number] =>
            typeof m === 'string' && validMoods.has(m)
        );
      }
      if (Array.isArray(p.preferredLanguages)) {
        appState.profile.preferredLanguages = p.preferredLanguages
          .map((l) => sanitizeText(l, 32))
          .filter(Boolean)
          .slice(0, 8);
      }
    }
    if (body.settings && typeof body.settings === 'object') {
      const s = body.settings as Record<string, unknown>;
      if (typeof s.autoPlay === 'boolean') appState.settings.autoPlay = s.autoPlay;
      if (typeof s.autoAdvance === 'boolean') appState.settings.autoAdvance = s.autoAdvance;
      if (typeof s.startMuted === 'boolean') appState.settings.startMuted = s.startMuted;
      if (typeof s.studioPro === 'boolean') appState.settings.studioPro = s.studioPro;
      if (typeof s.dataSaver === 'boolean') appState.settings.dataSaver = s.dataSaver;
      if (typeof s.defaultVolume === 'number' && Number.isFinite(s.defaultVolume)) {
        appState.settings.defaultVolume = Math.min(Math.max(Math.round(s.defaultVolume), 0), 100);
      }
      if (s.theme === 'dark' || s.theme === 'light') {
        appState.settings.theme = s.theme;
      }
      const validPresets = new Set<AudioPreset>(['studio', 'vinyl', 'bass', 'vocal']);
      if (typeof s.audioPreset === 'string' && validPresets.has(s.audioPreset as AudioPreset)) {
        appState.settings.audioPreset = s.audioPreset as AudioPreset;
      }
    }
    saveStore(appState);
    res.json({ profile: appState.profile, settings: appState.settings });
  });

  // 6. Secure Library Audio File Upload, Stream Serving, and Delete
  app.post(
    '/api/library/upload',
    express.raw({ type: 'audio/*', limit: '25mb' }),
    (req, res) => {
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
      const artist = decodeHeader(req.headers['x-track-artist'], appState.profile.name || 'Local Upload', 120);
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

      appState.uploadedTracks = [uploadedTrack, ...appState.uploadedTracks].slice(0, 100);
      saveStore(appState);
      res.status(201).json({ track: uploadedTrack, uploadedTracks: appState.uploadedTracks });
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

  app.delete('/api/library/uploads/:trackId', (req, res) => {
    const trackId = sanitizeText(req.params.trackId, 64);
    if (!UPLOAD_ID_REGEX.test(trackId)) {
      res.status(400).json({ error: 'Invalid uploaded track ID.' });
      return;
    }
    const target = appState.uploadedTracks.find((t) => t.videoId === trackId);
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
    appState.uploadedTracks = appState.uploadedTracks.filter((t) => t.videoId !== trackId);
    saveStore(appState);
    res.json({ uploadedTracks: appState.uploadedTracks });
  });

  // Mount Vite middleware in development, or serve dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RECO V2 server listening on http://localhost:${PORT}`);
  });
}

startServer();
