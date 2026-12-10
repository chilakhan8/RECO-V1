import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import type express from 'express';
import fs from 'fs';
import path from 'path';
import type {
  AdminAiCommandResult,
  AdminManagedSong,
  AdminMemberChatLog,
  AdminMemberEntry,
  AdminRoomMonitorEntry,
  AdminWarningMessage,
  AppStateData,
  CustomUiBanner,
  CustomUiButton,
  CustomUiChatMessage,
  CustomUiConfig,
  CustomUiEmojiItem,
  CustomUiSticker,
  HelpSmsMessage,
  HelpSmsThread,
  LiveRoomState,
  MaintenanceState,
  NoticeBoardState,
  SocialUserProfile,
  Track,
  UserSuspensionRecord,
} from '../src/types.ts';
import type { SocialAccountContext } from './socialHub.ts';

export const OWNER_ADMIN_EMAIL = 'anubhavpramanik6@gmail.com';

export function isOwnerEmail(email?: string | null): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === OWNER_ADMIN_EMAIL;
}

interface SongModerationEntry {
  status: 'blocked' | 'deleted';
  reason?: string;
  untilAt: string | null;
  blockedAt: string;
}

interface StoredAdminSong {
  songId: number;
  track: Track;
}

interface StoredHelpThread {
  messages: HelpSmsMessage[];
  unreadForAdmin: number;
  unreadForUser: number;
}

interface AdminStoreFile {
  maintenance: MaintenanceState;
  suspensions: Record<string, UserSuspensionRecord>;
  warnings: AdminWarningMessage[];
  helpThreads: Record<string, StoredHelpThread>;
  adminSongs: StoredAdminSong[];
  songModeration: Record<string, SongModerationEntry>;
  nextSongId: number;
  customUi: CustomUiConfig;
  customUiDraft: CustomUiConfig;
  customUiHistory: CustomUiChatMessage[];
  noticeBoard: NoticeBoardState;
}

export interface AdminSocialBridge {
  sendToUser: (scopeKey: string, payload: Record<string, unknown>) => void;
  broadcastToAll: (payload: Record<string, unknown>) => void;
  getAllDirectoryMembers: () => Array<{
    scopeKey: string;
    publicId: string;
    uid: string;
    email?: string;
    displayName: string;
    handle: string;
    avatarUrl: string;
    online: boolean;
    lastSeenAt: string;
    friendCount: number;
  }>;
  getMemberFriends: (scopeKey: string) => SocialUserProfile[];
  getMemberChatLogs: (scopeKey: string) => AdminMemberChatLog[];
  getDirectoryEntry: (scopeKey: string) => {
    scopeKey: string;
    publicId: string;
    uid: string;
    email?: string;
    displayName: string;
    handle: string;
    avatarUrl: string;
    online: boolean;
    lastSeenAt: string;
  } | null;
  setMemberEmail: (scopeKey: string, email?: string) => void;
  getAdminRooms: () => AdminRoomMonitorEntry[];
  subscribeAdminRoomMonitor: (ownerScopeKey: string, roomId: string) => LiveRoomState | null;
  unsubscribeAdminRoomMonitor: (ownerScopeKey: string, roomId?: string) => void;
  ownerJoinRoomAsHost: (ownerCtx: SocialAccountContext, roomId: string) => LiveRoomState | null;
}

export interface AdminHubDeps {
  dataDir: string;
  uploadsDir: string;
  allowedAudioMimeToExt: Record<string, string>;
  curatedTracks: Track[];
  requireAccount: (
    req: express.Request,
    res: express.Response
  ) => Promise<{ ctx: SocialAccountContext; state: AppStateData } | null>;
  social: AdminSocialBridge;
}

const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=240&q=80';

function sanitizeStr(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeSafeImageDataUrl(input: unknown, maxLen = 2_500_000): string | undefined {
  if (typeof input !== 'string') return undefined;
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > maxLen) return undefined;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function sanitizeSafeAudioDataUrl(input: unknown, maxLen = 5_000_000): string | undefined {
  if (typeof input !== 'string') return undefined;
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > maxLen) return undefined;
  if (/^data:audio\/[a-z0-9.+-]+(?:;codecs=[a-z0-9._-]+)?;base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function createDefaultNoticeBoard(): NoticeBoardState {
  return {
    id: '',
    enabled: false,
    title: 'Important Notice',
    text: '',
    updatedAt: null,
  };
}

function sanitizeHexColor(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  const trimmed = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  return undefined;
}

function createDefaultCustomUiConfig(): CustomUiConfig {
  return {
    version: 0,
    updatedAt: null,
    summary: 'Default RECO Pro interface',
    banner: {
      enabled: false,
      text: '',
      tone: 'accent',
    },
    buttons: [],
    reactionEmojis: [],
    sticker: null,
    navLabels: {},
  };
}

function sanitizeCustomUiConfig(raw: unknown): CustomUiConfig {
  const base = createDefaultCustomUiConfig();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const validBannerTones = new Set<CustomUiBanner['tone']>([
    'accent',
    'emerald',
    'amber',
    'violet',
    'obsidian',
  ]);
  const validPlacements = new Set<CustomUiButton['placement']>([
    'header',
    'floating',
    'home_feed',
    'profile',
  ]);
  const validStyles = new Set<CustomUiButton['style']>([
    'accent',
    'glass',
    'gold',
    'emerald',
    'violet',
  ]);
  const validActions = new Set<CustomUiButton['actionType']>([
    'toast',
    'navigate_tab',
    'search_music',
    'open_helpline',
    'open_photo_matcher',
    'emoji_burst',
  ]);

  const rawBanner = obj.banner && typeof obj.banner === 'object' ? (obj.banner as Record<string, unknown>) : {};
  const bannerTone =
    typeof rawBanner.tone === 'string' && validBannerTones.has(rawBanner.tone as CustomUiBanner['tone'])
      ? (rawBanner.tone as CustomUiBanner['tone'])
      : 'accent';
  const banner: CustomUiBanner = {
    enabled: Boolean(rawBanner.enabled) && Boolean(sanitizeStr(rawBanner.text, 180)),
    text: sanitizeStr(rawBanner.text, 180),
    emoji: sanitizeStr(rawBanner.emoji, 12) || undefined,
    tone: bannerTone,
    imageDataUrl: sanitizeSafeImageDataUrl(rawBanner.imageDataUrl, 280_000),
  };

  const buttons: CustomUiButton[] = [];
  if (Array.isArray(obj.buttons)) {
    for (const item of obj.buttons.slice(0, 6)) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const label = sanitizeStr(b.label, 32);
      const emoji = sanitizeStr(b.emoji, 12) || undefined;
      if (!label && !emoji) continue;
      const placement =
        typeof b.placement === 'string' && validPlacements.has(b.placement as CustomUiButton['placement'])
          ? (b.placement as CustomUiButton['placement'])
          : 'floating';
      const style =
        typeof b.style === 'string' && validStyles.has(b.style as CustomUiButton['style'])
          ? (b.style as CustomUiButton['style'])
          : 'accent';
      const actionType =
        typeof b.actionType === 'string' && validActions.has(b.actionType as CustomUiButton['actionType'])
          ? (b.actionType as CustomUiButton['actionType'])
          : 'toast';
      buttons.push({
        id: sanitizeStr(b.id, 40) || `btn-${buttons.length + 1}-${crypto.randomBytes(2).toString('hex')}`,
        label: label || 'Action',
        emoji,
        placement,
        style,
        actionType,
        actionValue: sanitizeStr(b.actionValue, 140),
        iconImageDataUrl: sanitizeSafeImageDataUrl(b.iconImageDataUrl, 220_000),
      });
    }
  }

  const reactionEmojis: CustomUiEmojiItem[] = [];
  if (Array.isArray(obj.reactionEmojis)) {
    for (const item of obj.reactionEmojis.slice(0, 8)) {
      if (!item || typeof item !== 'object') continue;
      const e = item as Record<string, unknown>;
      const emoji = sanitizeStr(e.emoji, 12);
      if (!emoji) continue;
      reactionEmojis.push({
        emoji,
        label: sanitizeStr(e.label, 24) || emoji,
      });
    }
  }

  let sticker: CustomUiSticker | null = null;
  if (obj.sticker && typeof obj.sticker === 'object') {
    const s = obj.sticker as Record<string, unknown>;
    const img = sanitizeSafeImageDataUrl(s.imageDataUrl, 280_000);
    if (s.enabled && img) {
      sticker = {
        enabled: true,
        imageDataUrl: img,
        caption: sanitizeStr(s.caption, 60) || undefined,
        placement: s.placement === 'banner' ? 'banner' : 'floating_corner',
      };
    }
  }

  const navLabels: CustomUiConfig['navLabels'] = {};
  if (obj.navLabels && typeof obj.navLabels === 'object') {
    const nl = obj.navLabels as Record<string, unknown>;
    for (const tab of ['home', 'explore', 'artists', 'chat', 'library', 'profile'] as const) {
      const val = sanitizeStr(nl[tab], 18);
      if (val) navLabels[tab] = val;
    }
  }

  return {
    version: typeof obj.version === 'number' && Number.isFinite(obj.version) ? Math.max(0, Math.floor(obj.version)) : 0,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
    summary: sanitizeStr(obj.summary, 220) || base.summary,
    accentColor: sanitizeHexColor(obj.accentColor),
    brandLabel: sanitizeStr(obj.brandLabel, 32) || undefined,
    brandEmoji: sanitizeStr(obj.brandEmoji, 12) || undefined,
    banner,
    buttons,
    reactionEmojis,
    sticker,
    navLabels,
  };
}

export function attachAdminHub(app: express.Express, deps: AdminHubDeps) {
  const STORE_PATH = path.join(deps.dataDir, 'admin-hub.json');
  const BASE_CATALOG_ID_START = 101;
  const resolvedUploadsDir = path.resolve(deps.uploadsDir);

  function loadStore(): AdminStoreFile {
    const defaultCustomUi = createDefaultCustomUiConfig();
    const fallback: AdminStoreFile = {
      maintenance: {
        enabled: false,
        message: 'We are performing scheduled upgrades to improve your RECO Pro experience. Thank you for your patience.',
        startedAt: null,
        endsAt: null,
      },
      suspensions: {},
      warnings: [],
      helpThreads: {},
      adminSongs: [],
      songModeration: {},
      nextSongId: BASE_CATALOG_ID_START + deps.curatedTracks.length + 1,
      customUi: defaultCustomUi,
      customUiDraft: createDefaultCustomUiConfig(),
      customUiHistory: [],
      noticeBoard: createDefaultNoticeBoard(),
    };
    try {
      if (!fs.existsSync(STORE_PATH)) return fallback;
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<AdminStoreFile>;
      const liveCustomUi = sanitizeCustomUiConfig(parsed.customUi);
      const draftCustomUi = parsed.customUiDraft
        ? sanitizeCustomUiConfig(parsed.customUiDraft)
        : sanitizeCustomUiConfig(liveCustomUi);
      const rawNotice = parsed.noticeBoard;
      const noticeBoard: NoticeBoardState =
        rawNotice && typeof rawNotice === 'object'
          ? {
              id: sanitizeStr(rawNotice.id, 60) || '',
              enabled: Boolean(rawNotice.enabled),
              title: sanitizeStr(rawNotice.title, 100) || 'Important Notice',
              text: sanitizeStr(rawNotice.text, 1200),
              imageDataUrl: sanitizeSafeImageDataUrl(rawNotice.imageDataUrl),
              voiceDataUrl: sanitizeSafeAudioDataUrl(rawNotice.voiceDataUrl),
              updatedAt: typeof rawNotice.updatedAt === 'string' ? rawNotice.updatedAt : null,
              updatedBy: sanitizeStr(rawNotice.updatedBy, 120) || undefined,
            }
          : createDefaultNoticeBoard();
      return {
        maintenance: parsed.maintenance
          ? {
              enabled: Boolean(parsed.maintenance.enabled),
              message: sanitizeStr(parsed.maintenance.message, 320) || fallback.maintenance.message,
              startedAt: parsed.maintenance.startedAt || null,
              endsAt: parsed.maintenance.endsAt || null,
            }
          : fallback.maintenance,
        suspensions: parsed.suspensions && typeof parsed.suspensions === 'object' ? parsed.suspensions : {},
        warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
        helpThreads: parsed.helpThreads && typeof parsed.helpThreads === 'object' ? parsed.helpThreads : {},
        adminSongs: Array.isArray(parsed.adminSongs) ? parsed.adminSongs : [],
        songModeration:
          parsed.songModeration && typeof parsed.songModeration === 'object'
            ? parsed.songModeration
            : {},
        nextSongId:
          typeof parsed.nextSongId === 'number' && parsed.nextSongId >= BASE_CATALOG_ID_START + deps.curatedTracks.length
            ? parsed.nextSongId
            : fallback.nextSongId,
        customUi: liveCustomUi,
        customUiDraft: draftCustomUi,
        customUiHistory: Array.isArray(parsed.customUiHistory)
          ? parsed.customUiHistory.slice(-40)
          : [],
        noticeBoard,
      };
    } catch {
      return fallback;
    }
  }

  const store: AdminStoreFile = loadStore();

  function saveStore() {
    try {
      fs.mkdirSync(deps.dataDir, { recursive: true });
      const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmpPath, STORE_PATH);
    } catch {
      // keep active in memory if filesystem is read-only
    }
  }

  function getActiveMaintenance(): MaintenanceState {
    if (store.maintenance.enabled && store.maintenance.endsAt) {
      const endsMs = new Date(store.maintenance.endsAt).getTime();
      if (Number.isFinite(endsMs) && Date.now() >= endsMs) {
        store.maintenance = {
          ...store.maintenance,
          enabled: false,
          endsAt: null,
        };
        saveStore();
        deps.social.broadcastToAll({
          type: 'system:maintenance',
          maintenance: store.maintenance,
        });
      }
    }
    return store.maintenance;
  }

  function getActiveSuspension(scopeKey: string): UserSuspensionRecord | null {
    const rec = store.suspensions[scopeKey];
    if (!rec) return null;
    if (!rec.permanent && rec.untilAt) {
      const untilMs = new Date(rec.untilAt).getTime();
      if (Number.isFinite(untilMs) && Date.now() >= untilMs) {
        delete store.suspensions[scopeKey];
        saveStore();
        return null;
      }
    }
    return rec;
  }

  function pruneExpiredSongBlocks() {
    let changed = false;
    const now = Date.now();
    for (const [vid, mod] of Object.entries(store.songModeration)) {
      if (mod.status === 'blocked' && mod.untilAt) {
        const untilMs = new Date(mod.untilAt).getTime();
        if (Number.isFinite(untilMs) && now >= untilMs) {
          delete store.songModeration[vid];
          changed = true;
        }
      }
    }
    if (changed) saveStore();
  }

  function isSongBlockedOrDeleted(videoId: string): boolean {
    pruneExpiredSongBlocks();
    const mod = store.songModeration[videoId];
    return Boolean(mod && (mod.status === 'blocked' || mod.status === 'deleted'));
  }

  function getActiveAdminUploadedTracks(): Track[] {
    pruneExpiredSongBlocks();
    return store.adminSongs
      .map((s) => s.track)
      .filter((t) => !isSongBlockedOrDeleted(t.videoId));
  }

  function getAllManagedSongs(): AdminManagedSong[] {
    pruneExpiredSongBlocks();
    const out: AdminManagedSong[] = [];

    deps.curatedTracks.forEach((track, idx) => {
      const songId = BASE_CATALOG_ID_START + idx;
      const mod = store.songModeration[track.videoId];
      out.push({
        songId,
        videoId: track.videoId,
        title: track.title,
        artist: track.artist,
        thumbnail: track.thumbnail,
        duration: track.duration,
        mood: track.mood,
        genre: track.genre,
        language: track.language,
        audioUrl: track.audioUrl,
        source: 'catalog',
        status: mod?.status || 'active',
        blockedReason: mod?.reason,
        blockedUntil: mod?.untilAt ?? null,
        blockedAt: mod?.blockedAt,
      });
    });

    for (const entry of store.adminSongs) {
      const mod = store.songModeration[entry.track.videoId];
      out.push({
        songId: entry.songId,
        videoId: entry.track.videoId,
        title: entry.track.title,
        artist: entry.track.artist,
        thumbnail: entry.track.thumbnail,
        duration: entry.track.duration,
        mood: entry.track.mood,
        genre: entry.track.genre,
        language: entry.track.language,
        audioUrl: entry.track.audioUrl,
        source: 'admin_upload',
        status: mod?.status || 'active',
        blockedReason: mod?.reason,
        blockedUntil: mod?.untilAt ?? null,
        blockedAt: mod?.blockedAt,
      });
    }

    return out;
  }

  function findManagedSong(query: string | number): AdminManagedSong | null {
    const songs = getAllManagedSongs();
    const raw = String(query).trim();
    const numMatch = raw.match(/^\d+$/);
    if (numMatch) {
      const num = Number(raw);
      const byId = songs.find((s) => s.songId === num);
      if (byId) return byId;
    }
    const lower = raw.toLowerCase();
    return (
      songs.find((s) => s.videoId.toLowerCase() === lower) ||
      songs.find((s) => s.title.toLowerCase() === lower) ||
      songs.find((s) => s.title.toLowerCase().includes(lower)) ||
      null
    );
  }

  function findMemberByQuery(query: string) {
    const clean = query.trim().toLowerCase();
    if (!clean) return null;
    const members = deps.social.getAllDirectoryMembers();
    return (
      members.find((m) => m.scopeKey.toLowerCase() === clean) ||
      members.find((m) => m.publicId.toLowerCase() === clean) ||
      members.find((m) => m.uid.toLowerCase() === clean) ||
      members.find((m) => m.email?.toLowerCase() === clean) ||
      members.find((m) => m.handle.toLowerCase() === clean || m.handle.toLowerCase() === `@${clean}`) ||
      members.find((m) => m.displayName.toLowerCase().includes(clean)) ||
      null
    );
  }

  function notifyOwnersOfHelpSms(threadScopeKey: string, message: HelpSmsMessage) {
    const allMembers = deps.social.getAllDirectoryMembers();
    for (const m of allMembers) {
      if (isOwnerEmail(m.email)) {
        deps.social.sendToUser(m.scopeKey, {
          type: 'system:help-sms',
          threadScopeKey,
          message,
        });
      }
    }
  }

  async function requireOwner(
    req: express.Request,
    res: express.Response
  ): Promise<{ ctx: SocialAccountContext; state: AppStateData } | null> {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return null;
    if (acc.ctx.email) {
      deps.social.setMemberEmail(acc.ctx.scopeKey, acc.ctx.email);
    }
    if (!isOwnerEmail(acc.ctx.email) || acc.ctx.emailVerified !== true) {
      res.status(403).json({ error: 'Verified owner admin access required.' });
      return null;
    }
    return acc;
  }

  function applySongAction(
    target: AdminManagedSong,
    action: 'delete' | 'block' | 'restore',
    options?: { durationMinutes?: number | null; reason?: string }
  ) {
    if (action === 'restore') {
      delete store.songModeration[target.videoId];
      saveStore();
      return { status: 'active' as const };
    }

    if (action === 'delete') {
      store.songModeration[target.videoId] = {
        status: 'deleted',
        reason: sanitizeStr(options?.reason, 200) || 'Removed by Admin',
        untilAt: null,
        blockedAt: new Date().toISOString(),
      };
      // Also clean up admin uploaded audio file if it was an admin upload
      const uploadIdx = store.adminSongs.findIndex((s) => s.track.videoId === target.videoId);
      if (uploadIdx !== -1) {
        const removed = store.adminSongs[uploadIdx];
        if (removed.track.audioUrl?.startsWith('/api/uploads/')) {
          const fname = path.basename(removed.track.audioUrl);
          const candidate = path.resolve(resolvedUploadsDir, fname);
          if (candidate.startsWith(resolvedUploadsDir + path.sep) && fs.existsSync(candidate)) {
            try {
              fs.unlinkSync(candidate);
            } catch {
              // ignore unlink failures
            }
          }
        }
        store.adminSongs.splice(uploadIdx, 1);
      }
      saveStore();
      return { status: 'deleted' as const };
    }

    // Block with optional custom suspension duration timer
    const mins = options?.durationMinutes;
    const hasTimer = typeof mins === 'number' && Number.isFinite(mins) && mins > 0;
    const untilAt = hasTimer ? new Date(Date.now() + Math.round(mins) * 60_000).toISOString() : null;
    store.songModeration[target.videoId] = {
      status: 'blocked',
      reason: sanitizeStr(options?.reason, 200) || 'Inappropriate content',
      untilAt,
      blockedAt: new Date().toISOString(),
    };
    saveStore();
    return { status: 'blocked' as const, untilAt };
  }

  function suspendMemberAccount(
    targetScopeKey: string,
    durationMinutes: number | null,
    reason: string,
    byEmail: string
  ): UserSuspensionRecord {
    const dir = deps.social.getDirectoryEntry(targetScopeKey);
    const permanent = !durationMinutes || !Number.isFinite(durationMinutes) || durationMinutes <= 0;
    const now = Date.now();
    const record: UserSuspensionRecord = {
      scopeKey: targetScopeKey,
      publicId: dir?.publicId || targetScopeKey,
      displayName: dir?.displayName || 'RECO Listener',
      reason: sanitizeStr(reason, 260) || 'Account suspended by platform administrator.',
      suspendedAt: new Date(now).toISOString(),
      untilAt: permanent ? null : new Date(now + Math.round(durationMinutes) * 60_000).toISOString(),
      permanent,
      suspendedBy: byEmail,
    };
    store.suspensions[targetScopeKey] = record;
    saveStore();
    deps.social.sendToUser(targetScopeKey, {
      type: 'system:suspension',
      suspension: record,
    });
    return record;
  }

  function unsuspendMemberAccount(targetScopeKey: string) {
    delete store.suspensions[targetScopeKey];
    saveStore();
    deps.social.sendToUser(targetScopeKey, {
      type: 'system:suspension',
      suspension: null,
    });
  }

  function sendWarningToMember(
    targetScopeKey: string,
    text: string,
    byEmail: string
  ): AdminWarningMessage {
    const dir = deps.social.getDirectoryEntry(targetScopeKey);
    const warning: AdminWarningMessage = {
      id: `warn-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      targetScopeKey,
      targetName: dir?.displayName || targetScopeKey,
      targetPublicId: dir?.publicId || targetScopeKey,
      text: sanitizeStr(text, 800),
      createdAt: new Date().toISOString(),
      read: false,
      sentBy: byEmail,
    };
    store.warnings.unshift(warning);
    if (store.warnings.length > 500) {
      store.warnings = store.warnings.slice(0, 500);
    }
    saveStore();
    deps.social.sendToUser(targetScopeKey, {
      type: 'system:warning',
      warning,
    });
    return warning;
  }

  /* ==================== PUBLIC / MEMBER SYSTEM ROUTES ==================== */

  app.get('/api/system/status', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    if (acc.ctx.email) {
      deps.social.setMemberEmail(acc.ctx.scopeKey, acc.ctx.email);
    }
    const isOwner = isOwnerEmail(acc.ctx.email) && acc.ctx.emailVerified === true;
    const maintenance = getActiveMaintenance();
    const suspension = isOwner ? null : getActiveSuspension(acc.ctx.scopeKey);
    const unreadWarnings = store.warnings.filter(
      (w) => w.targetScopeKey === acc.ctx.scopeKey && !w.read
    ).length;
    const helpThread = store.helpThreads[acc.ctx.scopeKey];
    const unreadHelpReplies = helpThread ? helpThread.unreadForUser : 0;

    res.json({
      isOwner,
      maintenance,
      suspension,
      unreadWarnings,
      unreadHelpReplies,
      customUi: store.customUi,
      noticeBoard: store.noticeBoard,
    });
  });

  app.get('/api/system/custom-ui', (_req, res) => {
    res.json({ customUi: store.customUi });
  });

  // Member "Warning Management" special chat thread
  app.get('/api/warnings', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const mine = store.warnings
      .filter((w) => w.targetScopeKey === acc.ctx.scopeKey)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    let changed = false;
    for (const w of store.warnings) {
      if (w.targetScopeKey === acc.ctx.scopeKey && !w.read) {
        w.read = true;
        changed = true;
      }
    }
    if (changed) saveStore();
    res.json({ warnings: mine });
  });

  // Member "Owner Support Helpline" text-only chat thread (accessible even when suspended)
  app.get('/api/helpline', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const thread = store.helpThreads[acc.ctx.scopeKey];
    if (thread && thread.unreadForUser > 0) {
      thread.unreadForUser = 0;
      saveStore();
    }
    res.json({ messages: thread?.messages || [] });
  });

  app.post('/api/helpline', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const text = sanitizeStr(req.body?.text, 800);
    if (!text) {
      res.status(400).json({ error: 'Please enter a message.' });
      return;
    }
    const dir = deps.social.getDirectoryEntry(acc.ctx.scopeKey);
    const senderName = dir?.displayName || acc.state.profile.name || 'RECO Listener';
    const message: HelpSmsMessage = {
      id: `help-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      threadScopeKey: acc.ctx.scopeKey,
      from: 'user',
      senderName,
      text,
      createdAt: new Date().toISOString(),
    };
    if (!store.helpThreads[acc.ctx.scopeKey]) {
      store.helpThreads[acc.ctx.scopeKey] = {
        messages: [],
        unreadForAdmin: 0,
        unreadForUser: 0,
      };
    }
    const thread = store.helpThreads[acc.ctx.scopeKey];
    thread.messages.push(message);
    if (thread.messages.length > 200) {
      thread.messages = thread.messages.slice(-200);
    }
    thread.unreadForAdmin += 1;
    saveStore();
    notifyOwnersOfHelpSms(acc.ctx.scopeKey, message);
    res.status(201).json({ message, messages: thread.messages });
  });

  /* ==================== OWNER-ONLY ADMIN ROUTES ==================== */

  // 1. Maintenance Mode Master Switch
  app.post('/api/admin/maintenance', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const enabled = Boolean(req.body?.enabled);
    const rawDuration = Number(req.body?.durationMinutes);
    const durationMinutes =
      Number.isFinite(rawDuration) && rawDuration > 0 ? Math.min(43_200, Math.round(rawDuration)) : 30;
    const customMsg = sanitizeStr(req.body?.message, 320);

    if (enabled) {
      const now = Date.now();
      store.maintenance = {
        enabled: true,
        message:
          customMsg ||
          store.maintenance.message ||
          'We are performing scheduled upgrades to improve your RECO Pro experience.',
        startedAt: new Date(now).toISOString(),
        endsAt: new Date(now + durationMinutes * 60_000).toISOString(),
      };
    } else {
      store.maintenance = {
        ...store.maintenance,
        enabled: false,
        endsAt: null,
      };
    }
    saveStore();
    deps.social.broadcastToAll({
      type: 'system:maintenance',
      maintenance: store.maintenance,
    });
    res.json({ maintenance: store.maintenance });
  });

  // 2. Music Library Management
  app.get('/api/admin/songs', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const q = sanitizeStr(req.query.q, 120).toLowerCase();
    let songs = getAllManagedSongs();
    if (q) {
      songs = songs.filter(
        (s) =>
          String(s.songId).includes(q) ||
          s.videoId.toLowerCase().includes(q) ||
          s.title.toLowerCase().includes(q) ||
          s.artist.toLowerCase().includes(q) ||
          (s.language || '').toLowerCase().includes(q) ||
          (s.genre || '').toLowerCase().includes(q)
      );
    }
    res.json({
      songs,
      counts: {
        total: getAllManagedSongs().length,
        active: getAllManagedSongs().filter((s) => s.status === 'active').length,
        blocked: getAllManagedSongs().filter((s) => s.status === 'blocked').length,
        deleted: getAllManagedSongs().filter((s) => s.status === 'deleted').length,
      },
    });
  });

  app.post('/api/admin/songs/upload', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const title = sanitizeStr(req.body?.title, 100);
    const artist = sanitizeStr(req.body?.artist, 80) || 'RECO Official';
    const genre = sanitizeStr(req.body?.genre, 40) || 'Pop';
    const mood = sanitizeStr(req.body?.mood, 30) || 'chill';
    const language = sanitizeStr(req.body?.language, 40) || 'Hindi';
    const duration = sanitizeStr(req.body?.duration, 16) || '3:30';
    const mimeType = sanitizeStr(req.body?.mimeType, 60).toLowerCase();
    const dataBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';

    if (!title) {
      res.status(400).json({ error: 'Song title is required.' });
      return;
    }
    const ext = deps.allowedAudioMimeToExt[mimeType];
    if (!ext) {
      res.status(400).json({ error: 'Unsupported audio format. Please upload MP3, WAV, M4A, AAC, OGG, or FLAC.' });
      return;
    }
    if (!dataBase64 || dataBase64.length > 28 * 1024 * 1024) {
      res.status(400).json({ error: 'Audio file is empty or exceeds the 20MB upload limit.' });
      return;
    }

    const buffer = Buffer.from(dataBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 20 * 1024 * 1024) {
      res.status(400).json({ error: 'Audio file must be under 20MB.' });
      return;
    }

    const safeFileName = `admin-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const targetPath = path.resolve(resolvedUploadsDir, safeFileName);
    if (!targetPath.startsWith(resolvedUploadsDir + path.sep)) {
      res.status(400).json({ error: 'Invalid upload file path.' });
      return;
    }

    fs.mkdirSync(resolvedUploadsDir, { recursive: true });
    fs.writeFileSync(targetPath, buffer);

    const songId = store.nextSongId++;
    const videoId = `admin-${songId}-${crypto.randomBytes(3).toString('hex')}`;
    const track: Track = {
      videoId,
      title,
      artist,
      thumbnail: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80',
      duration,
      mood,
      genre,
      language,
      isUploaded: true,
      audioUrl: `/api/uploads/${safeFileName}`,
    };

    store.adminSongs.unshift({ songId, track });
    saveStore();

    res.status(201).json({
      song: {
        songId,
        ...track,
        source: 'admin_upload',
        status: 'active',
        blockedUntil: null,
      },
    });
  });

  app.post('/api/admin/songs/:idOrVideoId/action', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const target = findManagedSong(req.params.idOrVideoId);
    if (!target) {
      res.status(404).json({ error: `Song "${req.params.idOrVideoId}" was not found.` });
      return;
    }

    const action = req.body?.action;
    if (action !== 'delete' && action !== 'block' && action !== 'restore') {
      res.status(400).json({ error: 'Invalid song action. Use delete, block, or restore.' });
      return;
    }

    const rawDuration = req.body?.durationMinutes === null ? null : Number(req.body?.durationMinutes);
    const durationMinutes =
      rawDuration !== null && Number.isFinite(rawDuration) && rawDuration > 0
        ? Math.min(525_600, rawDuration)
        : null;
    const reason = sanitizeStr(req.body?.reason, 200);

    const outcome = applySongAction(target, action, { durationMinutes, reason });
    res.json({ ok: true, songId: target.songId, videoId: target.videoId, ...outcome });
  });

  // 3. Integrated AI Chat Bar (server-side @google/genai command execution)
  app.post('/api/admin/ai-command', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const command = sanitizeStr(req.body?.command, 500);
    if (!command) {
      res.status(400).json({ error: 'Please enter a command.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets. Please add it to use the AI Command Bar.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const songSample = getAllManagedSongs()
        .slice(0, 60)
        .map((s) => `ID ${s.songId}: "${s.title}" by ${s.artist} [${s.status}]`)
        .join('\n');
      const memberSample = deps.social
        .getAllDirectoryMembers()
        .slice(0, 40)
        .map((m) => `${m.publicId} (${m.displayName}, ${m.handle}, online=${m.online})`)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Admin command: "${command}"\n\nAvailable songs (first 60):\n${songSample || '(none)'}\n\nAvailable members (first 40):\n${memberSample || '(none)'}`,
        config: {
          systemInstruction:
            'You are the RECO Pro Owner Admin Command Assistant. Parse the admin SMS command into a single structured action. Supported actions: delete_song, block_song, restore_song, suspend_user, unsuspend_user, warn_user, toggle_maintenance, summary, unknown. Convert durations (e.g., "2 hours", "1 day", "30 mins") into integer durationMinutes (or 0 for permanent). Be concise and clear in replyText.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: {
                type: Type.STRING,
                description:
                  'One of: delete_song, block_song, restore_song, suspend_user, unsuspend_user, warn_user, toggle_maintenance, summary, unknown',
              },
              targetSong: {
                type: Type.STRING,
                description: 'Numeric song ID (e.g. "101"), videoId, or title substring if targeting a song.',
              },
              targetUser: {
                type: Type.STRING,
                description: 'Member publicId, scopeKey, handle, or displayName if targeting a member.',
              },
              durationMinutes: {
                type: Type.INTEGER,
                description: 'Duration in minutes (0 if permanent or unspecified).',
              },
              maintenanceEnabled: {
                type: Type.BOOLEAN,
                description: 'True to enable maintenance mode, false to disable.',
              },
              messageOrReason: {
                type: Type.STRING,
                description: 'Warning text, suspension reason, or maintenance message.',
              },
              replyText: {
                type: Type.STRING,
                description: 'Short plain-English confirmation or response to the admin.',
              },
            },
            required: ['action', 'replyText'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        action?: string;
        targetSong?: string;
        targetUser?: string;
        durationMinutes?: number;
        maintenanceEnabled?: boolean;
        messageOrReason?: string;
        replyText?: string;
      };

      const act = parsed.action || 'unknown';
      const mins =
        typeof parsed.durationMinutes === 'number' && parsed.durationMinutes > 0
          ? Math.min(525_600, Math.round(parsed.durationMinutes))
          : null;

      let result: AdminAiCommandResult = {
        reply: parsed.replyText || 'Command processed.',
        action: act,
        executed: false,
      };

      if (act === 'delete_song' || act === 'block_song' || act === 'restore_song') {
        const song = parsed.targetSong ? findManagedSong(parsed.targetSong) : null;
        if (!song) {
          result = {
            reply: `Could not find a song matching "${parsed.targetSong || command}". Check the numeric Song ID (e.g., 101) in the list.`,
            action: act,
            executed: false,
          };
        } else {
          const mapped = act === 'delete_song' ? 'delete' : act === 'block_song' ? 'block' : 'restore';
          applySongAction(song, mapped, {
            durationMinutes: mins,
            reason: parsed.messageOrReason,
          });
          result = {
            reply:
              mapped === 'delete'
                ? `Deleted Song ID ${song.songId} ("${song.title}" by ${song.artist}).`
                : mapped === 'block'
                  ? `Blocked Song ID ${song.songId} ("${song.title}")${mins ? ` for ${mins} minutes` : ' permanently'}.`
                  : `Restored Song ID ${song.songId} ("${song.title}") back to the live catalog.`,
            action: act,
            executed: true,
            refreshSongs: true,
          };
        }
      } else if (act === 'suspend_user' || act === 'unsuspend_user' || act === 'warn_user') {
        const member = parsed.targetUser ? findMemberByQuery(parsed.targetUser) : null;
        if (!member) {
          result = {
            reply: `Could not find a member matching "${parsed.targetUser || command}".`,
            action: act,
            executed: false,
          };
        } else if (isOwnerEmail(member.email)) {
          result = {
            reply: 'The Owner Admin account cannot be suspended.',
            action: act,
            executed: false,
          };
        } else if (act === 'suspend_user') {
          suspendMemberAccount(
            member.scopeKey,
            mins,
            parsed.messageOrReason || 'Suspended via Admin AI Command',
            owner.ctx.email || OWNER_ADMIN_EMAIL
          );
          result = {
            reply: `Suspended ${member.displayName} (${member.publicId})${mins ? ` for ${mins} minutes` : ' permanently'}.`,
            action: act,
            executed: true,
            refreshMembers: true,
          };
        } else if (act === 'unsuspend_user') {
          unsuspendMemberAccount(member.scopeKey);
          result = {
            reply: `Un-suspended ${member.displayName} (${member.publicId}).`,
            action: act,
            executed: true,
            refreshMembers: true,
          };
        } else {
          const warnText = sanitizeStr(parsed.messageOrReason, 800) || 'Please review RECO Pro community guidelines.';
          sendWarningToMember(member.scopeKey, warnText, owner.ctx.email || OWNER_ADMIN_EMAIL);
          result = {
            reply: `Sent warning to ${member.displayName} (${member.publicId}): "${warnText}"`,
            action: act,
            executed: true,
            refreshMembers: true,
          };
        }
      } else if (act === 'toggle_maintenance') {
        const enable = parsed.maintenanceEnabled !== false;
        const duration = mins || 30;
        if (enable) {
          const now = Date.now();
          store.maintenance = {
            enabled: true,
            message: sanitizeStr(parsed.messageOrReason, 320) || store.maintenance.message,
            startedAt: new Date(now).toISOString(),
            endsAt: new Date(now + duration * 60_000).toISOString(),
          };
        } else {
          store.maintenance = { ...store.maintenance, enabled: false, endsAt: null };
        }
        saveStore();
        deps.social.broadcastToAll({
          type: 'system:maintenance',
          maintenance: store.maintenance,
        });
        result = {
          reply: enable
            ? `Maintenance Mode enabled for ${duration} minutes.`
            : 'Maintenance Mode disabled. App is live for all users.',
          action: act,
          executed: true,
          refreshMaintenance: true,
        };
      } else if (act === 'summary') {
        const allSongs = getAllManagedSongs();
        const allMembers = deps.social.getAllDirectoryMembers();
        const activeSusp = Object.keys(store.suspensions).filter((k) => Boolean(getActiveSuspension(k))).length;
        result = {
          reply: `Live summary: ${allMembers.length} total members (${allMembers.filter((m) => m.online).length} online), ${activeSusp} suspended, ${allSongs.filter((s) => s.status === 'active').length} active songs, ${allSongs.filter((s) => s.status !== 'active').length} blocked/deleted, Maintenance is ${getActiveMaintenance().enabled ? 'ON' : 'OFF'}.`,
          action: 'summary',
          executed: true,
        };
      }

      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI command failed.';
      if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
        res.status(502).json({ error: 'Please check your GEMINI_API_KEY in Settings > Secrets.' });
        return;
      }
      if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
        res.status(429).json({ error: 'Gemini API rate limit reached. Please retry in a moment.' });
        return;
      }
      res.status(502).json({ error: `AI command error: ${msg}` });
    }
  });

  // 4. Member Management
  app.get('/api/admin/members', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const q = sanitizeStr(req.query.q, 120).toLowerCase();
    const rawMembers = deps.social.getAllDirectoryMembers();
    let members: AdminMemberEntry[] = rawMembers.map((m) => ({
      ...m,
      warningCount: store.warnings.filter((w) => w.targetScopeKey === m.scopeKey).length,
      suspension: getActiveSuspension(m.scopeKey),
    }));

    const totalCount = members.length;
    const onlineCount = members.filter((m) => m.online).length;
    const suspendedCount = members.filter((m) => Boolean(m.suspension)).length;

    if (q) {
      members = members.filter(
        (m) =>
          m.displayName.toLowerCase().includes(q) ||
          m.publicId.toLowerCase().includes(q) ||
          m.scopeKey.toLowerCase().includes(q) ||
          m.handle.toLowerCase().includes(q) ||
          (m.email || '').toLowerCase().includes(q)
      );
    }

    members.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return b.lastSeenAt.localeCompare(a.lastSeenAt);
    });

    res.json({
      members,
      counts: {
        total: totalCount,
        online: onlineCount,
        suspended: suspendedCount,
      },
    });
  });

  app.get('/api/admin/members/:scopeKey/friends', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const targetScopeKey = sanitizeStr(req.params.scopeKey, 120);
    const friends = deps.social.getMemberFriends(targetScopeKey);
    res.json({ friends });
  });

  app.get('/api/admin/members/:scopeKey/chats', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const targetScopeKey = sanitizeStr(req.params.scopeKey, 120);
    const logs = deps.social.getMemberChatLogs(targetScopeKey);
    res.json({ logs });
  });

  // 5. Suspensions & Suspended Account Controls
  app.get('/api/admin/suspensions', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const list: UserSuspensionRecord[] = [];
    for (const scopeKey of Object.keys(store.suspensions)) {
      const active = getActiveSuspension(scopeKey);
      if (active) {
        const dir = deps.social.getDirectoryEntry(scopeKey);
        list.push({
          ...active,
          displayName: dir?.displayName || active.displayName || scopeKey,
          publicId: dir?.publicId || active.publicId || scopeKey,
        });
      }
    }
    list.sort((a, b) => b.suspendedAt.localeCompare(a.suspendedAt));
    res.json({ suspensions: list });
  });

  app.post('/api/admin/members/:scopeKey/suspend', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const targetScopeKey = sanitizeStr(req.params.scopeKey, 120);
    if (!targetScopeKey) {
      res.status(400).json({ error: 'Target member ID is required.' });
      return;
    }
    const dir = deps.social.getDirectoryEntry(targetScopeKey);
    if (isOwnerEmail(dir?.email) || targetScopeKey === owner.ctx.scopeKey) {
      res.status(400).json({ error: 'The Owner Admin account cannot be suspended.' });
      return;
    }
    const rawMins = req.body?.permanent ? null : Number(req.body?.durationMinutes);
    const durationMinutes =
      rawMins !== null && Number.isFinite(rawMins) && rawMins > 0 ? Math.min(525_600, rawMins) : null;
    const reason = sanitizeStr(req.body?.reason, 260) || 'Violation of RECO Pro community guidelines.';

    const record = suspendMemberAccount(
      targetScopeKey,
      durationMinutes,
      reason,
      owner.ctx.email || OWNER_ADMIN_EMAIL
    );
    res.json({ suspension: record });
  });

  app.post('/api/admin/members/:scopeKey/unsuspend', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const targetScopeKey = sanitizeStr(req.params.scopeKey, 120);
    unsuspendMemberAccount(targetScopeKey);
    res.json({ unsuspended: true });
  });

  app.post('/api/admin/members/:scopeKey/suspension-timer', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const targetScopeKey = sanitizeStr(req.params.scopeKey, 120);
    const existing = getActiveSuspension(targetScopeKey);
    if (!existing) {
      res.status(404).json({ error: 'This account is not currently suspended.' });
      return;
    }

    const reduceMinutes = Number(req.body?.reduceMinutes);
    const setDurationMinutes = Number(req.body?.setDurationMinutes);

    if (Number.isFinite(setDurationMinutes) && setDurationMinutes > 0) {
      existing.permanent = false;
      existing.untilAt = new Date(Date.now() + Math.round(setDurationMinutes) * 60_000).toISOString();
    } else if (Number.isFinite(reduceMinutes) && reduceMinutes > 0) {
      if (existing.permanent || !existing.untilAt) {
        // Reducing a permanent ban converts it to 24h minus reduced amount, or min 5m
        const baseMs = Math.max(5 * 60_000, 24 * 60 * 60_000 - Math.round(reduceMinutes) * 60_000);
        existing.permanent = false;
        existing.untilAt = new Date(Date.now() + baseMs).toISOString();
      } else {
        const nextMs = new Date(existing.untilAt).getTime() - Math.round(reduceMinutes) * 60_000;
        if (nextMs <= Date.now()) {
          unsuspendMemberAccount(targetScopeKey);
          res.json({ suspension: null, unsuspended: true });
          return;
        }
        existing.untilAt = new Date(nextMs).toISOString();
      }
    } else {
      res.status(400).json({ error: 'Provide reduceMinutes or setDurationMinutes.' });
      return;
    }

    store.suspensions[targetScopeKey] = existing;
    saveStore();
    deps.social.sendToUser(targetScopeKey, {
      type: 'system:suspension',
      suspension: existing,
    });
    res.json({ suspension: existing });
  });

  // 6. Warning Management
  app.get('/api/admin/warnings', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    res.json({ warnings: store.warnings });
  });

  app.post('/api/admin/warnings', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const targetScopeKey = sanitizeStr(req.body?.targetScopeKey, 120);
    const text = sanitizeStr(req.body?.text, 800);
    if (!targetScopeKey || !text) {
      res.status(400).json({ error: 'Target member and warning message are required.' });
      return;
    }
    const warning = sendWarningToMember(
      targetScopeKey,
      text,
      owner.ctx.email || OWNER_ADMIN_EMAIL
    );
    res.status(201).json({ warning });
  });

  // 7. Help SMS (Admin View of Owner Support Helpline)
  app.get('/api/admin/helpline', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const threads: HelpSmsThread[] = Object.entries(store.helpThreads).map(([scopeKey, t]) => {
      const dir = deps.social.getDirectoryEntry(scopeKey);
      const lastMsg = t.messages[t.messages.length - 1];
      return {
        scopeKey,
        publicId: dir?.publicId || scopeKey,
        displayName: dir?.displayName || 'RECO Listener',
        handle: dir?.handle || '@listener',
        avatarUrl: dir?.avatarUrl || DEFAULT_AVATAR,
        online: Boolean(dir?.online),
        suspended: Boolean(getActiveSuspension(scopeKey)),
        messages: t.messages,
        lastMessageAt: lastMsg?.createdAt || '',
        unreadForAdmin: t.unreadForAdmin,
        unreadForUser: t.unreadForUser,
      };
    });

    threads.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    res.json({ threads });
  });

  app.post('/api/admin/helpline/:scopeKey/read', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const scopeKey = sanitizeStr(req.params.scopeKey, 120);
    const thread = store.helpThreads[scopeKey];
    if (thread && thread.unreadForAdmin > 0) {
      thread.unreadForAdmin = 0;
      saveStore();
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/helpline/:scopeKey/reply', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const scopeKey = sanitizeStr(req.params.scopeKey, 120);
    const text = sanitizeStr(req.body?.text, 800);
    if (!scopeKey || !text) {
      res.status(400).json({ error: 'Reply text is required.' });
      return;
    }
    if (!store.helpThreads[scopeKey]) {
      store.helpThreads[scopeKey] = {
        messages: [],
        unreadForAdmin: 0,
        unreadForUser: 0,
      };
    }
    const message: HelpSmsMessage = {
      id: `help-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      threadScopeKey: scopeKey,
      from: 'admin',
      senderName: 'Owner Support Helpline',
      text,
      createdAt: new Date().toISOString(),
    };
    const thread = store.helpThreads[scopeKey];
    thread.messages.push(message);
    thread.unreadForAdmin = 0;
    thread.unreadForUser += 1;
    saveStore();

    deps.social.sendToUser(scopeKey, {
      type: 'system:help-sms',
      threadScopeKey: scopeKey,
      message,
    });
    res.status(201).json({ message, messages: thread.messages });
  });

  /* ==================== CUSTOM CHANGES & AI STUDIO INTEGRATION ==================== */

  app.get('/api/admin/custom-changes', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    res.json({
      live: store.customUi,
      draft: store.customUiDraft,
      history: store.customUiHistory,
      maintenance: getActiveMaintenance(),
    });
  });

  app.post('/api/admin/custom-changes/process', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const instruction = sanitizeStr(req.body?.instruction, 1200);
    const uploadedImageDataUrl = sanitizeSafeImageDataUrl(req.body?.imageDataUrl, 280_000);
    if (!instruction && !uploadedImageDataUrl) {
      res.status(400).json({ error: 'Please type a UI change request or upload an image.' });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets. Please add it to use the Custom Changes AI Studio.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const currentDraftSummary = {
        accentColor: store.customUiDraft.accentColor || '#FF3B5C',
        brandLabel: store.customUiDraft.brandLabel || '',
        brandEmoji: store.customUiDraft.brandEmoji || '',
        banner: {
          enabled: store.customUiDraft.banner.enabled,
          text: store.customUiDraft.banner.text,
          emoji: store.customUiDraft.banner.emoji || '',
          tone: store.customUiDraft.banner.tone,
          hasImage: Boolean(store.customUiDraft.banner.imageDataUrl),
        },
        buttons: store.customUiDraft.buttons.map((b) => ({
          id: b.id,
          label: b.label,
          emoji: b.emoji || '',
          placement: b.placement,
          style: b.style,
          actionType: b.actionType,
          actionValue: b.actionValue,
          hasIconImage: Boolean(b.iconImageDataUrl),
        })),
        reactionEmojis: store.customUiDraft.reactionEmojis,
        sticker: store.customUiDraft.sticker
          ? {
              enabled: store.customUiDraft.sticker.enabled,
              caption: store.customUiDraft.sticker.caption || '',
              placement: store.customUiDraft.sticker.placement,
            }
          : null,
        navLabels: store.customUiDraft.navLabels || {},
      };

      const promptParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (uploadedImageDataUrl) {
        const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
          uploadedImageDataUrl
        );
        if (match) {
          promptParts.push({
            inlineData: {
              mimeType: match[1] === 'image/jpg' ? 'image/jpeg' : match[1],
              data: match[2],
            },
          });
        }
      }

      promptParts.push({
        text: `Current staged UI state JSON:\n${JSON.stringify(currentDraftSummary, null, 2)}\n\nAdmin request:\n"${instruction || 'Apply a tasteful UI element inspired by the uploaded image.'}"\n\nUploaded image attached: ${uploadedImageDataUrl ? 'YES' : 'NO'}.`,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts: promptParts },
        config: {
          systemInstruction:
            'You are the RECO Pro Custom Changes AI Studio engine. You update a live music streaming app UI safely using structured declarative fields (preserving all existing user profiles, friends, and sessions). ' +
            'Modify ONLY what the admin asks for while preserving unchanged existing draft elements unless the admin explicitly requests clearing or resetting them. ' +
            'Return the complete updated UI fields: accentColor (6-digit hex like #FF3B5C or empty string for default), brandLabel (optional short badge/title text), brandEmoji (optional emoji), banner (enabled, text, emoji, tone: accent|emerald|amber|violet|obsidian), ' +
            'buttons (up to 6 live interactive buttons with id, label, emoji, placement: header|floating|home_feed|profile, style: accent|glass|gold|emerald|violet, actionType: toast|navigate_tab|search_music|open_helpline|open_photo_matcher|emoji_burst, actionValue), ' +
            'reactionEmojis (up to 8 quick-reaction emojis with emoji and short label for the live emoji reaction bar), navLabels (optional custom tab labels for home/explore/artists/chat/library/profile), ' +
            'stickerEnabled + stickerCaption + stickerPlacement (floating_corner|banner), and uploadedImageUsage (one of: none, sticker_corner, banner_thumb, button_icon_latest — use this when an image was uploaded so the server attaches the uploaded image cleanly). ' +
            'Write a friendly, concise replyText summarizing the exact changes staged for preview before the admin clicks Save Changes.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              accentColor: { type: Type.STRING, description: 'Optional 6-digit hex color like #7C3AED, or empty string for default.' },
              brandLabel: { type: Type.STRING, description: 'Optional short brand subtitle or event tag in header (e.g. Diwali Edition).' },
              brandEmoji: { type: Type.STRING, description: 'Optional emoji shown next to the RECO Pro brand.' },
              bannerEnabled: { type: Type.BOOLEAN },
              bannerText: { type: Type.STRING },
              bannerEmoji: { type: Type.STRING },
              bannerTone: { type: Type.STRING, description: 'accent, emerald, amber, violet, or obsidian' },
              buttons: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    label: { type: Type.STRING },
                    emoji: { type: Type.STRING },
                    placement: { type: Type.STRING, description: 'header, floating, home_feed, or profile' },
                    style: { type: Type.STRING, description: 'accent, glass, gold, emerald, or violet' },
                    actionType: {
                      type: Type.STRING,
                      description: 'toast, navigate_tab, search_music, open_helpline, open_photo_matcher, or emoji_burst',
                    },
                    actionValue: {
                      type: Type.STRING,
                      description: 'Search query, tab name (home|explore|artists|chat|library|profile), toast text, or burst emoji.',
                    },
                  },
                  required: ['label', 'placement', 'style', 'actionType', 'actionValue'],
                },
              },
              reactionEmojis: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    emoji: { type: Type.STRING },
                    label: { type: Type.STRING },
                  },
                  required: ['emoji', 'label'],
                },
              },
              navHome: { type: Type.STRING },
              navExplore: { type: Type.STRING },
              navArtists: { type: Type.STRING },
              navChat: { type: Type.STRING },
              navLibrary: { type: Type.STRING },
              navProfile: { type: Type.STRING },
              stickerEnabled: { type: Type.BOOLEAN },
              stickerCaption: { type: Type.STRING },
              stickerPlacement: { type: Type.STRING, description: 'floating_corner or banner' },
              uploadedImageUsage: {
                type: Type.STRING,
                description: 'none, sticker_corner, banner_thumb, or button_icon_latest',
              },
              summary: { type: Type.STRING, description: 'Short 1-line summary of the staged UI changes.' },
              replyText: { type: Type.STRING, description: 'Clear plain-English explanation of what was updated in the draft.' },
            },
            required: ['summary', 'replyText'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        accentColor?: string;
        brandLabel?: string;
        brandEmoji?: string;
        bannerEnabled?: boolean;
        bannerText?: string;
        bannerEmoji?: string;
        bannerTone?: CustomUiBanner['tone'];
        buttons?: Array<Partial<CustomUiButton>>;
        reactionEmojis?: Array<Partial<CustomUiEmojiItem>>;
        navHome?: string;
        navExplore?: string;
        navArtists?: string;
        navChat?: string;
        navLibrary?: string;
        navProfile?: string;
        stickerEnabled?: boolean;
        stickerCaption?: string;
        stickerPlacement?: 'floating_corner' | 'banner';
        uploadedImageUsage?: 'none' | 'sticker_corner' | 'banner_thumb' | 'button_icon_latest';
        summary?: string;
        replyText?: string;
      };

      const prevDraft = store.customUiDraft;
      const existingButtonsById = new Map(prevDraft.buttons.map((b) => [b.id, b]));
      const usage = uploadedImageDataUrl ? parsed.uploadedImageUsage || 'sticker_corner' : 'none';

      const nextButtons: CustomUiButton[] = Array.isArray(parsed.buttons)
        ? parsed.buttons.slice(0, 6).map((b, idx) => {
            const id = sanitizeStr(b.id, 40) || `btn-${Date.now()}-${idx}`;
            const prevBtn = existingButtonsById.get(id);
            const isLatest = idx === (parsed.buttons?.length || 1) - 1;
            return {
              id,
              label: sanitizeStr(b.label, 32) || 'Action',
              emoji: sanitizeStr(b.emoji, 12) || undefined,
              placement: (b.placement as CustomUiButton['placement']) || 'floating',
              style: (b.style as CustomUiButton['style']) || 'accent',
              actionType: (b.actionType as CustomUiButton['actionType']) || 'toast',
              actionValue: sanitizeStr(b.actionValue, 140),
              iconImageDataUrl:
                usage === 'button_icon_latest' && isLatest && uploadedImageDataUrl
                  ? uploadedImageDataUrl
                  : prevBtn?.iconImageDataUrl,
            };
          })
        : prevDraft.buttons;

      const nextBannerImg =
        usage === 'banner_thumb' && uploadedImageDataUrl
          ? uploadedImageDataUrl
          : parsed.bannerEnabled === false
            ? undefined
            : prevDraft.banner.imageDataUrl;

      let nextSticker: CustomUiSticker | null = prevDraft.sticker;
      if (usage === 'sticker_corner' && uploadedImageDataUrl) {
        nextSticker = {
          enabled: true,
          imageDataUrl: uploadedImageDataUrl,
          caption: sanitizeStr(parsed.stickerCaption, 60) || undefined,
          placement: parsed.stickerPlacement === 'banner' ? 'banner' : 'floating_corner',
        };
      } else if (parsed.stickerEnabled === false) {
        nextSticker = null;
      } else if (nextSticker && parsed.stickerCaption !== undefined) {
        nextSticker = {
          ...nextSticker,
          caption: sanitizeStr(parsed.stickerCaption, 60) || nextSticker.caption,
          placement: parsed.stickerPlacement === 'banner' ? 'banner' : nextSticker.placement,
        };
      }

      const nextNavLabels: CustomUiConfig['navLabels'] = {
        ...(prevDraft.navLabels || {}),
      };
      const navUpdates: Array<[keyof NonNullable<CustomUiConfig['navLabels']>, string | undefined]> = [
        ['home', parsed.navHome],
        ['explore', parsed.navExplore],
        ['artists', parsed.navArtists],
        ['chat', parsed.navChat],
        ['library', parsed.navLibrary],
        ['profile', parsed.navProfile],
      ];
      for (const [k, v] of navUpdates) {
        if (typeof v === 'string') {
          const clean = sanitizeStr(v, 18);
          if (clean) nextNavLabels[k] = clean;
          else delete nextNavLabels[k];
        }
      }

      const nextDraft = sanitizeCustomUiConfig({
        version: prevDraft.version,
        updatedAt: new Date().toISOString(),
        summary: sanitizeStr(parsed.summary, 220) || 'Custom UI changes staged',
        accentColor:
          parsed.accentColor !== undefined
            ? sanitizeHexColor(parsed.accentColor)
            : prevDraft.accentColor,
        brandLabel:
          parsed.brandLabel !== undefined
            ? sanitizeStr(parsed.brandLabel, 32) || undefined
            : prevDraft.brandLabel,
        brandEmoji:
          parsed.brandEmoji !== undefined
            ? sanitizeStr(parsed.brandEmoji, 12) || undefined
            : prevDraft.brandEmoji,
        banner: {
          enabled:
            parsed.bannerEnabled !== undefined ? Boolean(parsed.bannerEnabled) : prevDraft.banner.enabled,
          text:
            parsed.bannerText !== undefined
              ? sanitizeStr(parsed.bannerText, 180)
              : prevDraft.banner.text,
          emoji:
            parsed.bannerEmoji !== undefined
              ? sanitizeStr(parsed.bannerEmoji, 12) || undefined
              : prevDraft.banner.emoji,
          tone: parsed.bannerTone || prevDraft.banner.tone,
          imageDataUrl: nextBannerImg,
        },
        buttons: nextButtons,
        reactionEmojis: Array.isArray(parsed.reactionEmojis)
          ? parsed.reactionEmojis
          : prevDraft.reactionEmojis,
        sticker: nextSticker,
        navLabels: nextNavLabels,
      });

      store.customUiDraft = nextDraft;

      const nowIso = new Date().toISOString();
      const adminMsg: CustomUiChatMessage = {
        id: `cui-admin-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        role: 'admin',
        text: instruction || 'Uploaded image for UI customization',
        imageDataUrl: uploadedImageDataUrl,
        createdAt: nowIso,
      };
      const aiMsg: CustomUiChatMessage = {
        id: `cui-ai-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        role: 'ai',
        text: sanitizeStr(parsed.replyText, 800) || 'UI changes have been staged. Click "Save Changes" to deploy live to all users.',
        appliedSummary: nextDraft.summary,
        createdAt: new Date().toISOString(),
      };
      store.customUiHistory.push(adminMsg, aiMsg);
      if (store.customUiHistory.length > 40) {
        store.customUiHistory = store.customUiHistory.slice(-40);
      }
      saveStore();

      res.json({
        draft: store.customUiDraft,
        live: store.customUi,
        history: store.customUiHistory,
        reply: aiMsg.text,
        appliedSummary: nextDraft.summary,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI Custom Changes processing failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/admin/custom-changes/save', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const disableMaintenance = req.body?.disableMaintenance !== false;
    const candidate = req.body?.draft
      ? sanitizeCustomUiConfig(req.body.draft)
      : sanitizeCustomUiConfig(store.customUiDraft);

    const nextLive: CustomUiConfig = {
      ...candidate,
      version: Math.max(store.customUi.version, candidate.version) + 1,
      updatedAt: new Date().toISOString(),
    };

    store.customUi = nextLive;
    store.customUiDraft = sanitizeCustomUiConfig(nextLive);

    if (disableMaintenance && store.maintenance.enabled) {
      store.maintenance = {
        ...store.maintenance,
        enabled: false,
        endsAt: null,
      };
    }

    saveStore();

    // Deploy new UI elements live across ALL connected user apps simultaneously (zero data loss)
    deps.social.broadcastToAll({
      type: 'system:custom-ui',
      customUi: store.customUi,
    });

    if (disableMaintenance) {
      deps.social.broadcastToAll({
        type: 'system:maintenance',
        maintenance: store.maintenance,
      });
    }

    res.json({
      live: store.customUi,
      draft: store.customUiDraft,
      maintenance: store.maintenance,
    });
  });

  app.post('/api/admin/custom-changes/reset', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const nextLive: CustomUiConfig = {
      ...createDefaultCustomUiConfig(),
      version: store.customUi.version + 1,
      updatedAt: new Date().toISOString(),
      summary: 'Restored default RECO Pro interface',
    };

    store.customUi = nextLive;
    store.customUiDraft = sanitizeCustomUiConfig(nextLive);
    saveStore();

    deps.social.broadcastToAll({
      type: 'system:custom-ui',
      customUi: store.customUi,
    });

    res.json({
      live: store.customUi,
      draft: store.customUiDraft,
      history: store.customUiHistory,
    });
  });

  // 9. Notice Board (Master Switch + Text, Image, Voice Message Launch Popup)
  app.get('/api/admin/notice-board', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    res.json({ noticeBoard: store.noticeBoard });
  });

  app.post('/api/admin/notice-board', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;

    const enabled = Boolean(req.body?.enabled);
    const title = sanitizeStr(req.body?.title, 100) || 'Important Notice';
    const text = sanitizeStr(req.body?.text, 1200);
    const imageDataUrl =
      req.body?.imageDataUrl === null
        ? undefined
        : req.body?.imageDataUrl !== undefined
          ? sanitizeSafeImageDataUrl(req.body.imageDataUrl)
          : store.noticeBoard.imageDataUrl;
    const voiceDataUrl =
      req.body?.voiceDataUrl === null
        ? undefined
        : req.body?.voiceDataUrl !== undefined
          ? sanitizeSafeAudioDataUrl(req.body.voiceDataUrl)
          : store.noticeBoard.voiceDataUrl;

    if (enabled && !text && !imageDataUrl && !voiceDataUrl) {
      res.status(400).json({ error: 'Add a text message, image, or voice message before enabling the Notice Board.' });
      return;
    }

    store.noticeBoard = {
      id: enabled ? `notice-${Date.now()}-${crypto.randomBytes(3).toString('hex')}` : store.noticeBoard.id || '',
      enabled,
      title,
      text,
      imageDataUrl,
      voiceDataUrl,
      updatedAt: new Date().toISOString(),
      updatedBy: owner.ctx.email || OWNER_ADMIN_EMAIL,
    };
    saveStore();

    deps.social.broadcastToAll({
      type: 'system:notice-board',
      noticeBoard: store.noticeBoard,
    });

    res.json({ noticeBoard: store.noticeBoard });
  });

  // 10. Room Monitoring (Live & Historical Grid, Covert Listen, Owner Join with Full Host Privileges)
  app.get('/api/admin/rooms', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const rooms = deps.social.getAdminRooms();
    res.json({
      rooms,
      counts: {
        active: rooms.filter((r) => r.status === 'active').length,
        ended: rooms.filter((r) => r.status === 'ended').length,
      },
    });
  });

  app.post('/api/admin/rooms/:roomId/listen', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const room = deps.social.subscribeAdminRoomMonitor(owner.ctx.scopeKey, req.params.roomId);
    if (!room) {
      res.status(404).json({ error: 'This live room is no longer active.' });
      return;
    }
    res.json({ room });
  });

  app.post('/api/admin/rooms/:roomId/unlisten', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    deps.social.unsubscribeAdminRoomMonitor(owner.ctx.scopeKey, req.params.roomId);
    res.json({ ok: true });
  });

  app.post('/api/admin/rooms/:roomId/join', async (req, res) => {
    const owner = await requireOwner(req, res);
    if (!owner) return;
    const room = deps.social.ownerJoinRoomAsHost(owner.ctx, req.params.roomId);
    if (!room) {
      res.status(404).json({ error: 'This live room is no longer active.' });
      return;
    }
    res.json({ room });
  });

  return {
    isSongBlockedOrDeleted,
    getActiveAdminUploadedTracks,
    getActiveMaintenance,
    getActiveSuspension,
    getCustomUiConfig: () => store.customUi,
    getNoticeBoard: () => store.noticeBoard,
  };
}
