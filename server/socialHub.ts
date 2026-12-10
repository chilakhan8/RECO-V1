import crypto from 'crypto';
import type express from 'express';
import fs from 'fs';
import type http from 'http';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  AdminRoomMonitorEntry,
  AppStateData,
  ArtistSummary,
  CallHistoryOutcome,
  CallMode,
  DirectMessage,
  GroupChat,
  GroupMessage,
  LiveRoomState,
  RoomChatMessage,
  RoomInviteNotification,
  RoomNowPlaying,
  RoomParticipant,
  RoomPlaybackMode,
  RoomQueueItem,
  SocialUserProfile,
  SongStatus,
  TimeOfDaySlot,
  Track,
} from '../src/types.ts';

export interface SocialAccountContext {
  scopeKey: string;
  kind: 'user' | 'guest' | 'ephemeral';
  uid: string;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
}

export interface SocialHubDeps {
  dataDir: string;
  requireAccount: (
    req: express.Request,
    res: express.Response
  ) => Promise<{ ctx: SocialAccountContext; state: AppStateData } | null>;
  resolveCredentials: (creds: {
    token?: string;
    guestId?: string;
  }) => Promise<{ ctx: SocialAccountContext } | { error: string }>;
  getAccountState: (ctx: SocialAccountContext) => AppStateData;
  validateTrack: (raw: unknown) => Track | null;
  getContextualRecommendations: (timeOfDay?: TimeOfDaySlot) => { label: string; tracks: Track[] };
}

interface StoredDirectoryEntry {
  scopeKey: string;
  publicId: string;
  uid: string;
  accountId?: string;
  email?: string;
  displayName: string;
  handle: string;
  avatarUrl: string;
  bio: string;
  lastSeenAt: string;
  songBioTracks: Track[];
  songStatus: SongStatus | null;
  followedArtists: ArtistSummary[];
}

interface PersistedRoomSnapshot {
  roomId: string;
  name: string;
  hostScopeKey: string;
  maxMembers: number;
  playbackMode: RoomPlaybackMode;
  selectedDjScopeKeys: string[];
  voiceEnabled: boolean;
  hostSelectionVoice?: boolean;
  selectedSpeakerScopeKeys?: string[];
  videoEnabled?: boolean;
  smsEnabled: boolean;
  hasPassword: boolean;
  passwordHash?: string;
  hostPassword?: string;
  participants: RoomParticipant[];
  blockedScopeKeys: string[];
  invitedScopeKeys: string[];
  activeDjScopeKey: string | null;
  nowPlaying: RoomNowPlaying | null;
  queue: RoomQueueItem[];
  masterVolume: number;
  messages: RoomChatMessage[];
  createdAt: string;
}

interface StoredGroupChat {
  groupId: string;
  name: string;
  createdByScopeKey: string;
  memberScopeKeys: string[];
  createdAt: string;
  lastMessageAt?: string;
  lastMessagePreview?: string;
}

interface SocialStoreFile {
  directory: Record<string, StoredDirectoryEntry>;
  friends: Record<string, string[]>;
  dms: Record<string, DirectMessage[]>;
  rooms?: Record<string, PersistedRoomSnapshot>;
  groups?: Record<string, StoredGroupChat>;
  groupMessages?: Record<string, GroupMessage[]>;
  roomHistory?: AdminRoomMonitorEntry[];
}

interface InternalRoom {
  roomId: string;
  name: string;
  hostScopeKey: string;
  maxMembers: number;
  playbackMode: RoomPlaybackMode;
  selectedDjScopeKeys: Set<string>;
  voiceEnabled: boolean;
  hostSelectionVoice: boolean;
  selectedSpeakerScopeKeys: Set<string>;
  videoEnabled: boolean;
  smsEnabled: boolean;
  hasPassword: boolean;
  passwordHash?: string;
  hostPassword?: string;
  participants: Map<string, RoomParticipant>;
  blockedScopeKeys: Set<string>;
  invitedScopeKeys: Set<string>;
  /** Covert owner admin monitors listening silently without appearing in participants */
  monitorScopeKeys: Set<string>;
  activeDjScopeKey: string | null;
  nowPlaying: RoomNowPlaying | null;
  queue: RoomQueueItem[];
  masterVolume: number;
  messages: RoomChatMessage[];
  createdAt: string;
}

interface ActiveVoiceCall {
  callId: string;
  callerScopeKey: string;
  calleeScopeKey: string;
  participantScopeKeys: Set<string>;
  ringingScopeKeys: Set<string>;
  mode: CallMode;
  status: 'ringing' | 'active';
  startedAt: number;
  connectedAt?: number;
}

interface AuthedSocket extends WebSocket {
  scopeKey?: string;
  subscribedRoomId?: string | null;
  isAlive?: boolean;
}

const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=240&q=80';

function sanitizeStr(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function makeThreadKey(a: string, b: string): string {
  return [a, b].sort().join('::');
}

function hashRoomPassword(password: string): string {
  return crypto.createHash('sha256').update(`reco-room-pw:${password}`).digest('hex');
}

function verifyRoomPassword(candidate: string, expectedHash: string): boolean {
  const candidateHash = hashRoomPassword(candidate);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function attachSocialHub(
  app: express.Express,
  httpServer: http.Server,
  deps: SocialHubDeps
) {
  const resolvedDataDir = path.resolve(deps.dataDir);
  if (!fs.existsSync(resolvedDataDir)) {
    fs.mkdirSync(resolvedDataDir, { recursive: true });
  }
  const socialStorePath = path.resolve(resolvedDataDir, 'social-hub.json');
  if (!socialStorePath.startsWith(resolvedDataDir + path.sep)) {
    throw new Error('Invalid social hub storage path.');
  }

  let store: SocialStoreFile = {
    directory: {},
    friends: {},
    dms: {},
    groups: {},
    groupMessages: {},
    roomHistory: [],
  };

  try {
    if (fs.existsSync(socialStorePath)) {
      const parsed = JSON.parse(fs.readFileSync(socialStorePath, 'utf8')) as Partial<SocialStoreFile>;
      store = {
        directory: parsed.directory && typeof parsed.directory === 'object' ? parsed.directory : {},
        friends: parsed.friends && typeof parsed.friends === 'object' ? parsed.friends : {},
        dms: parsed.dms && typeof parsed.dms === 'object' ? parsed.dms : {},
        rooms: parsed.rooms && typeof parsed.rooms === 'object' ? parsed.rooms : undefined,
        groups: parsed.groups && typeof parsed.groups === 'object' ? parsed.groups : {},
        groupMessages:
          parsed.groupMessages && typeof parsed.groupMessages === 'object' ? parsed.groupMessages : {},
        roomHistory: Array.isArray(parsed.roomHistory) ? parsed.roomHistory.slice(0, 60) : [],
      };
    }
  } catch {
    store = { directory: {}, friends: {}, dms: {}, groups: {}, groupMessages: {}, roomHistory: [] };
  }

  function saveStore() {
    try {
      fs.mkdirSync(deps.dataDir, { recursive: true });
      const tmpPath = `${socialStorePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmpPath, socialStorePath);
    } catch {
      // non-fatal disk error
    }
  }

  const onlineSockets = new Map<string, Set<AuthedSocket>>();
  const disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const rooms = new Map<string, InternalRoom>();
  const activeCalls = new Map<string, ActiveVoiceCall>();
  const pendingInvites = new Map<string, RoomInviteNotification[]>();

  // Restore recent active rooms (within last 6 hours) across brief server restarts
  if (store.rooms && typeof store.rooms === 'object') {
    const cutoff = Date.now() - 6 * 60 * 60 * 1000;
    for (const snap of Object.values(store.rooms)) {
      if (!snap || !/^\d{8}$/.test(snap.roomId)) continue;
      const createdMs = Date.parse(snap.createdAt || '');
      if (Number.isFinite(createdMs) && createdMs < cutoff) continue;
      const partMap = new Map<string, RoomParticipant>();
      for (const p of Array.isArray(snap.participants) ? snap.participants : []) {
        if (p?.scopeKey) {
          partMap.set(p.scopeKey, {
            ...p,
            micMuted: true,
            isSpeaking: false,
            canSpeak: p.scopeKey === snap.hostScopeKey,
            handRaised: false,
            videoEnabled: false,
            screenSharing: false,
          });
        }
      }
      if (partMap.size === 0) continue;
      rooms.set(snap.roomId, {
        roomId: snap.roomId,
        name: snap.name || `Live Room #${snap.roomId}`,
        hostScopeKey: snap.hostScopeKey,
        maxMembers: Math.max(2, Math.min(30, snap.maxMembers || 30)),
        playbackMode: snap.playbackMode || 'host_only',
        selectedDjScopeKeys: new Set(snap.selectedDjScopeKeys || []),
        voiceEnabled: snap.voiceEnabled !== false,
        hostSelectionVoice: snap.hostSelectionVoice !== false,
        selectedSpeakerScopeKeys: new Set(snap.selectedSpeakerScopeKeys || []),
        videoEnabled: snap.videoEnabled !== false,
        smsEnabled: snap.smsEnabled !== false,
        hasPassword: Boolean(snap.hasPassword),
        passwordHash: snap.passwordHash,
        hostPassword: snap.hostPassword,
        participants: partMap,
        blockedScopeKeys: new Set(snap.blockedScopeKeys || []),
        invitedScopeKeys: new Set(snap.invitedScopeKeys || []),
        monitorScopeKeys: new Set<string>(),
        activeDjScopeKey: snap.activeDjScopeKey || null,
        nowPlaying: snap.nowPlaying || null,
        queue: Array.isArray(snap.queue) ? snap.queue : [],
        masterVolume: Number.isFinite(snap.masterVolume) ? snap.masterVolume : 80,
        messages: Array.isArray(snap.messages) ? snap.messages : [],
        createdAt: snap.createdAt || new Date().toISOString(),
      });
    }
  }

  let persistRoomsTimer: ReturnType<typeof setTimeout> | null = null;

  function persistRooms() {
    if (persistRoomsTimer) {
      clearTimeout(persistRoomsTimer);
      persistRoomsTimer = null;
    }
    const out: Record<string, PersistedRoomSnapshot> = {};
    for (const [id, r] of rooms.entries()) {
      out[id] = {
        roomId: r.roomId,
        name: r.name,
        hostScopeKey: r.hostScopeKey,
        maxMembers: r.maxMembers,
        playbackMode: r.playbackMode,
        selectedDjScopeKeys: Array.from(r.selectedDjScopeKeys),
        voiceEnabled: r.voiceEnabled,
        hostSelectionVoice: r.hostSelectionVoice,
        selectedSpeakerScopeKeys: Array.from(r.selectedSpeakerScopeKeys),
        videoEnabled: r.videoEnabled,
        smsEnabled: r.smsEnabled,
        hasPassword: r.hasPassword,
        passwordHash: r.passwordHash,
        hostPassword: r.hostPassword,
        participants: Array.from(r.participants.values()),
        blockedScopeKeys: Array.from(r.blockedScopeKeys),
        invitedScopeKeys: Array.from(r.invitedScopeKeys),
        activeDjScopeKey: r.activeDjScopeKey,
        nowPlaying: r.nowPlaying,
        queue: r.queue,
        masterVolume: r.masterVolume,
        messages: r.messages,
        createdAt: r.createdAt,
      };
    }
    store.rooms = out;
    saveStore();
  }

  function schedulePersistRooms() {
    if (persistRoomsTimer) return;
    persistRoomsTimer = setTimeout(() => {
      persistRoomsTimer = null;
      persistRooms();
    }, 250);
  }

  function normalizeRoomId(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    return raw.replace(/\D/g, '').slice(0, 8);
  }

  function isOnline(scopeKey: string): boolean {
    const set = onlineSockets.get(scopeKey);
    return Boolean(set && set.size > 0);
  }

  function sendToSocket(ws: WebSocket, payload: unknown) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // ignore closed socket race
      }
    }
  }

  function sendToUser(scopeKey: string, payload: unknown) {
    const sockets = onlineSockets.get(scopeKey);
    if (!sockets) return;
    for (const ws of sockets) {
      sendToSocket(ws, payload);
    }
  }

  function ensureDirectoryEntry(
    ctx: SocialAccountContext,
    override?: {
      publicId?: string;
      accountId?: string;
      displayName?: string;
      handle?: string;
      avatarUrl?: string;
      bio?: string;
      songBioTracks?: Track[];
      songStatus?: SongStatus | null;
      followedArtists?: ArtistSummary[];
    }
  ): StoredDirectoryEntry {
    const accountState = deps.getAccountState(ctx);
    const existing = store.directory[ctx.scopeKey];
    const fallbackName =
      override?.displayName ||
      accountState.profile?.name ||
      ctx.displayName ||
      (ctx.kind === 'guest' ? `Guest ${ctx.uid.slice(-6)}` : 'RECO Listener');
    const fallbackPublicId =
      override?.publicId ||
      existing?.publicId ||
      (ctx.kind === 'guest' ? ctx.uid : ctx.uid);

    const rawAvatarCandidate =
      override?.avatarUrl ?? accountState.profile?.avatarUrl ?? existing?.avatarUrl;
    const safeAvatarUrl = (() => {
      if (typeof rawAvatarCandidate !== 'string') return DEFAULT_AVATAR;
      const trimmed = rawAvatarCandidate.trim();
      if (!trimmed) return DEFAULT_AVATAR;
      if (
        trimmed.length <= 165_000 &&
        /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
      ) {
        return trimmed;
      }
      if (trimmed.length <= 500 && /^(https:\/\/|\/assets\/)[^\s"'<>]+$/i.test(trimmed)) {
        return trimmed;
      }
      return DEFAULT_AVATAR;
    })();

    const entry: StoredDirectoryEntry = {
      scopeKey: ctx.scopeKey,
      publicId: sanitizeStr(fallbackPublicId, 80) || ctx.uid,
      uid: ctx.uid,
      accountId: sanitizeStr(override?.accountId ?? existing?.accountId, 40) || undefined,
      displayName: sanitizeStr(fallbackName, 60) || 'RECO Listener',
      handle:
        sanitizeStr(override?.handle ?? accountState.profile?.handle ?? existing?.handle, 40) ||
        `@listener`,
      avatarUrl: safeAvatarUrl,
      bio: sanitizeStr(override?.bio ?? accountState.profile?.bio ?? existing?.bio, 220),
      lastSeenAt: new Date().toISOString(),
      songBioTracks: Array.isArray(override?.songBioTracks)
        ? override.songBioTracks.slice(0, 30)
        : Array.isArray(accountState.songBioTracks) && accountState.songBioTracks.length > 0
          ? accountState.songBioTracks.slice(0, 30)
          : existing?.songBioTracks || [],
      songStatus:
        override?.songStatus !== undefined
          ? override.songStatus
          : accountState.songStatus !== undefined
            ? accountState.songStatus
            : existing?.songStatus || null,
      followedArtists: Array.isArray(override?.followedArtists)
        ? override.followedArtists.slice(0, 40)
        : Array.isArray(accountState.followedArtists) && accountState.followedArtists.length > 0
          ? accountState.followedArtists.slice(0, 40)
          : existing?.followedArtists || [],
    };
    store.directory[ctx.scopeKey] = entry;
    return entry;
  }

  function toPublicProfile(
    entry: StoredDirectoryEntry,
    viewerScopeKey?: string
  ): SocialUserProfile {
    const viewerFriends = viewerScopeKey ? store.friends[viewerScopeKey] || [] : [];
    return {
      scopeKey: entry.scopeKey,
      publicId: entry.publicId,
      uid: entry.uid,
      accountId: entry.accountId,
      displayName: entry.displayName,
      handle: entry.handle,
      avatarUrl: entry.avatarUrl || DEFAULT_AVATAR,
      bio: entry.bio || '',
      online: isOnline(entry.scopeKey),
      lastSeenAt: entry.lastSeenAt,
      songBioTracks: entry.songBioTracks || [],
      songStatus: entry.songStatus || null,
      followedArtists: entry.followedArtists || [],
      isFriend: viewerScopeKey ? viewerFriends.includes(entry.scopeKey) : undefined,
    };
  }

  function broadcastPresence(scopeKey: string, online: boolean) {
    const nowIso = new Date().toISOString();
    const entry = store.directory[scopeKey];
    if (entry) {
      entry.lastSeenAt = nowIso;
      if (!online) {
        saveStore();
      }
    }
    const payload = {
      type: 'presence:update',
      scopeKey,
      online,
      lastSeenAt: nowIso,
    };
    for (const [peerScope, sockets] of onlineSockets.entries()) {
      if (peerScope === scopeKey) continue;
      for (const ws of sockets) {
        sendToSocket(ws, payload);
      }
    }
  }

  /* ---------------- Live Room Helpers ---------------- */

  function generateUniqueRoomId(): string {
    for (let i = 0; i < 50; i++) {
      const id = String(crypto.randomInt(10_000_000, 100_000_000));
      if (!rooms.has(id)) return id;
    }
    return String(Date.now()).slice(-8);
  }

  function canParticipantControlPlayback(room: InternalRoom, scopeKey: string): boolean {
    if (room.hostScopeKey === scopeKey) return true;
    if (room.playbackMode === 'public') return true;
    if (room.playbackMode === 'selected') return room.selectedDjScopeKeys.has(scopeKey);
    return false;
  }

  function canParticipantSpeak(room: InternalRoom, scopeKey: string): boolean {
    if (!room.voiceEnabled) return false;
    const member = room.participants.get(scopeKey);
    if (member?.hostMuted) return false;
    if (room.hostScopeKey === scopeKey) return true;
    if (room.hostSelectionVoice) {
      return room.selectedSpeakerScopeKeys.has(scopeKey);
    }
    return true;
  }

  function serializeRoomFor(room: InternalRoom, viewerScopeKey: string): LiveRoomState {
    const participants: RoomParticipant[] = Array.from(room.participants.values()).map((p) => ({
      ...p,
      isHost: p.scopeKey === room.hostScopeKey,
      canControlPlayback: canParticipantControlPlayback(room, p.scopeKey),
      canSpeak: canParticipantSpeak(room, p.scopeKey),
    }));

    return {
      roomId: room.roomId,
      name: room.name,
      hostScopeKey: room.hostScopeKey,
      maxMembers: room.maxMembers,
      playbackMode: room.playbackMode,
      selectedDjScopeKeys: Array.from(room.selectedDjScopeKeys),
      voiceEnabled: room.voiceEnabled,
      hostSelectionVoice: room.hostSelectionVoice,
      selectedSpeakerScopeKeys: Array.from(room.selectedSpeakerScopeKeys),
      videoEnabled: room.videoEnabled,
      smsEnabled: room.smsEnabled,
      hasPassword: room.hasPassword,
      // Strictly host-only password visibility!
      ...(viewerScopeKey === room.hostScopeKey && room.hasPassword && room.hostPassword
        ? { password: room.hostPassword }
        : {}),
      participants,
      activeDjScopeKey: room.activeDjScopeKey,
      nowPlaying: room.nowPlaying,
      queue: room.queue,
      masterVolume: room.masterVolume,
      messages: room.smsEnabled ? room.messages : [],
      createdAt: room.createdAt,
    };
  }

  function archiveRoomToHistory(room: InternalRoom) {
    const createdMs = Date.parse(room.createdAt);
    const endedAt = new Date().toISOString();
    const durationSec = Number.isFinite(createdMs)
      ? Math.max(1, Math.round((Date.now() - createdMs) / 1000))
      : 0;
    const hostDir = store.directory[room.hostScopeKey];
    const hostParticipant = room.participants.get(room.hostScopeKey);
    const entry: AdminRoomMonitorEntry = {
      roomId: room.roomId,
      name: room.name,
      status: 'ended',
      createdAt: room.createdAt,
      endedAt,
      durationSec,
      hostScopeKey: room.hostScopeKey,
      hostName: hostParticipant?.displayName || hostDir?.displayName || room.hostScopeKey,
      participantCount: room.participants.size,
      maxMembers: room.maxMembers,
      voiceEnabled: room.voiceEnabled,
      videoEnabled: room.videoEnabled,
      participants: Array.from(room.participants.values()),
      messages: room.messages.slice(-80),
      nowPlaying: room.nowPlaying,
    };
    const prev = Array.isArray(store.roomHistory) ? store.roomHistory : [];
    store.roomHistory = [entry, ...prev.filter((r) => r.roomId !== room.roomId)].slice(0, 40);
  }

  function broadcastRoomState(room: InternalRoom, deferPersist = false) {
    if (deferPersist) {
      schedulePersistRooms();
    } else {
      persistRooms();
    }
    for (const participantScope of room.participants.keys()) {
      sendToUser(participantScope, {
        type: 'room:state',
        room: serializeRoomFor(room, participantScope),
      });
    }
    // Deliver silent covert live updates to any Owner Admin monitoring this room
    for (const monitorScope of room.monitorScopeKeys) {
      if (room.participants.has(monitorScope)) continue;
      sendToUser(monitorScope, {
        type: 'room:monitor-state',
        room: serializeRoomFor(room, room.hostScopeKey),
      });
    }
  }

  function removeParticipantFromRoom(room: InternalRoom, targetScopeKey: string) {
    if (room.participants.size === 1 && room.participants.has(targetScopeKey)) {
      archiveRoomToHistory(room);
    }
    room.participants.delete(targetScopeKey);
    room.selectedDjScopeKeys.delete(targetScopeKey);
    room.selectedSpeakerScopeKeys.delete(targetScopeKey);

    if (room.participants.size === 0) {
      const monitorList = Array.from(room.monitorScopeKeys);
      rooms.delete(room.roomId);
      persistRooms();
      for (const mScope of monitorList) {
        sendToUser(mScope, {
          type: 'room:monitor-ended',
          roomId: room.roomId,
          roomName: room.name,
        });
      }
      return;
    }

    if (room.hostScopeKey === targetScopeKey) {
      const nextHost = room.participants.keys().next().value;
      if (nextHost) {
        room.hostScopeKey = nextHost;
      }
    }

    if (room.activeDjScopeKey === targetScopeKey) {
      room.activeDjScopeKey = room.hostScopeKey;
    }

    broadcastRoomState(room);
  }

  function closeRoomEntirely(room: InternalRoom, closedByScopeKey: string) {
    const memberScopeKeys = Array.from(room.participants.keys());
    const monitorScopeKeys = Array.from(room.monitorScopeKeys);
    const closedRoomId = room.roomId;
    const closedRoomName = room.name;

    archiveRoomToHistory(room);
    rooms.delete(closedRoomId);
    for (const [scope, invites] of pendingInvites.entries()) {
      const remaining = invites.filter((inv) => inv.roomId !== closedRoomId);
      if (remaining.length === 0) {
        pendingInvites.delete(scope);
      } else if (remaining.length !== invites.length) {
        pendingInvites.set(scope, remaining);
      }
    }
    persistRooms();

    for (const memberScope of memberScopeKeys) {
      sendToUser(memberScope, {
        type: 'room:closed',
        roomId: closedRoomId,
        roomName: closedRoomName,
        closedByScopeKey,
      });
    }
    for (const mScope of monitorScopeKeys) {
      sendToUser(mScope, {
        type: 'room:monitor-ended',
        roomId: closedRoomId,
        roomName: closedRoomName,
      });
    }
  }

  function formatCallDurationText(durationSec: number): string {
    const total = Math.max(0, Math.floor(durationSec));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  function recordCallHistoryMessage(call: ActiveVoiceCall, outcome: CallHistoryOutcome) {
    const callerEntry = store.directory[call.callerScopeKey];
    const threadKey = makeThreadKey(call.callerScopeKey, call.calleeScopeKey);
    const durationSec =
      call.connectedAt && call.status === 'active'
        ? Math.max(1, Math.round((Date.now() - call.connectedAt) / 1000))
        : 0;
    const modeLabel = call.mode === 'video' ? 'Video call' : 'Voice call';
    const summaryText =
      durationSec > 0
        ? `${modeLabel} · ${formatCallDurationText(durationSec)}`
        : outcome === 'declined'
          ? `${modeLabel} · Declined`
          : outcome === 'cancelled'
            ? `${modeLabel} · Cancelled`
            : `Missed ${modeLabel.toLowerCase()}`;

    const message: DirectMessage = {
      id: `calllog-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      threadKey,
      fromScopeKey: call.callerScopeKey,
      toScopeKey: call.calleeScopeKey,
      senderName: callerEntry?.displayName || 'RECO Listener',
      senderAvatar: callerEntry?.avatarUrl || DEFAULT_AVATAR,
      text: summaryText,
      createdAt: new Date().toISOString(),
      kind: 'call',
      callMeta: {
        callId: call.callId,
        mode: call.mode,
        outcome,
        durationSec,
      },
    };

    const list = store.dms[threadKey] || [];
    list.push(message);
    store.dms[threadKey] = list.slice(-500);
    saveStore();

    sendToUser(call.callerScopeKey, { type: 'dm:message', message });
    sendToUser(call.calleeScopeKey, { type: 'dm:message', message });
  }

  function getCallRemoteParticipants(call: ActiveVoiceCall, viewerScopeKey: string): SocialUserProfile[] {
    const out: SocialUserProfile[] = [];
    for (const sk of call.participantScopeKeys) {
      if (sk === viewerScopeKey) continue;
      const entry = store.directory[sk];
      if (entry) {
        out.push(toPublicProfile(entry, viewerScopeKey));
      }
    }
    return out;
  }

  function isUserInAnyCall(scopeKey: string): boolean {
    for (const c of activeCalls.values()) {
      if (c.participantScopeKeys.has(scopeKey) || c.ringingScopeKeys.has(scopeKey)) {
        return true;
      }
    }
    return false;
  }

  function endUserActiveCalls(scopeKey: string, reason: string) {
    for (const [callId, call] of activeCalls.entries()) {
      const isParticipant = call.participantScopeKeys.has(scopeKey);
      const isRinging = call.ringingScopeKeys.has(scopeKey);
      if (!isParticipant && !isRinging) continue;

      if (isRinging && !isParticipant) {
        call.ringingScopeKeys.delete(scopeKey);
        if (call.status === 'ringing' && call.ringingScopeKeys.size === 0) {
          activeCalls.delete(callId);
          recordCallHistoryMessage(call, 'missed');
          for (const member of call.participantScopeKeys) {
            sendToUser(member, { type: 'call:ended', callId, reason });
          }
        }
        sendToUser(scopeKey, { type: 'call:ended', callId, reason });
        continue;
      }

      // Leaving an active 3+ party call keeps the remaining participants connected
      if (call.status === 'active' && call.participantScopeKeys.size > 2) {
        call.participantScopeKeys.delete(scopeKey);
        sendToUser(scopeKey, { type: 'call:ended', callId, reason });
        for (const remaining of call.participantScopeKeys) {
          sendToUser(remaining, {
            type: 'call:participant-left',
            callId,
            leftScopeKey: scopeKey,
            participants: getCallRemoteParticipants(call, remaining),
          });
        }
        continue;
      }

      // Standard 1-on-1 or last 2 people: end entire call
      activeCalls.delete(callId);
      const outcome: CallHistoryOutcome = call.status === 'active' ? 'completed' : 'missed';
      recordCallHistoryMessage(call, outcome);
      const allUsers = new Set([...call.participantScopeKeys, ...call.ringingScopeKeys]);
      for (const user of allUsers) {
        sendToUser(user, { type: 'call:ended', callId, reason });
      }
    }
  }

  /* ---------------- REST Endpoints: Social, Friends, DMs ---------------- */

  app.post('/api/social/sync-profile', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    if (ctx.kind === 'ephemeral') {
      res.status(400).json({ error: 'Valid account or guest ID required.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const entry = ensureDirectoryEntry(ctx, {
      publicId: typeof body.publicId === 'string' ? body.publicId : undefined,
      accountId: typeof body.accountId === 'string' ? body.accountId : undefined,
      displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
      handle: typeof body.handle === 'string' ? body.handle : undefined,
      avatarUrl: typeof body.avatarUrl === 'string' ? body.avatarUrl : undefined,
      bio: typeof body.bio === 'string' ? body.bio : undefined,
      songBioTracks: Array.isArray(body.songBioTracks) ? (body.songBioTracks as Track[]) : undefined,
      songStatus:
        body.songStatus === null || (body.songStatus && typeof body.songStatus === 'object')
          ? (body.songStatus as SongStatus | null)
          : undefined,
      followedArtists: Array.isArray(body.followedArtists)
        ? (body.followedArtists as ArtistSummary[])
        : undefined,
    });
    saveStore();
    res.json({ profile: toPublicProfile(entry, ctx.scopeKey) });
  });

  app.get('/api/social/search', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    ensureDirectoryEntry(ctx);
    const q = sanitizeStr(req.query.q, 100).toLowerCase();
    if (!q) {
      res.json({ users: [] });
      return;
    }

    const matches: Array<{ score: number; profile: SocialUserProfile }> = [];
    for (const entry of Object.values(store.directory)) {
      if (entry.scopeKey === ctx.scopeKey) continue;
      const pub = entry.publicId.toLowerCase();
      const uid = entry.uid.toLowerCase();
      const acct = (entry.accountId || '').toLowerCase();
      const name = entry.displayName.toLowerCase();
      const handle = entry.handle.toLowerCase();

      let score = 0;
      if (pub === q || uid === q || (acct && acct === q)) {
        score = 100;
      } else if (pub.includes(q) || uid.includes(q) || (acct && acct.includes(q))) {
        score = 70;
      } else if (name.includes(q) || handle.includes(q)) {
        score = 40;
      }

      if (score > 0) {
        if (isOnline(entry.scopeKey)) score += 10;
        matches.push({ score, profile: toPublicProfile(entry, ctx.scopeKey) });
      }
    }

    matches.sort((a, b) => b.score - a.score);
    res.json({ users: matches.slice(0, 25).map((m) => m.profile) });
  });

  app.get('/api/social/friends', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    ensureDirectoryEntry(ctx);
    const friendKeys = store.friends[ctx.scopeKey] || [];
    const friends: SocialUserProfile[] = [];
    for (const key of friendKeys) {
      const entry = store.directory[key];
      if (entry) {
        friends.push(toPublicProfile(entry, ctx.scopeKey));
      }
    }
    // Online friends first, then alphabetical
    friends.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });
    res.json({ friends });
  });

  app.get('/api/social/users/:scopeKey', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const targetKey = decodeURIComponent(req.params.scopeKey || '').trim();
    const entry = store.directory[targetKey];
    if (!entry) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    res.json({ profile: toPublicProfile(entry, acc.ctx.scopeKey) });
  });

  app.post('/api/social/friends/:targetScopeKey', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    const targetKey = decodeURIComponent(req.params.targetScopeKey || '').trim();
    if (!targetKey || targetKey === ctx.scopeKey) {
      res.status(400).json({ error: 'Cannot add yourself as a friend.' });
      return;
    }
    if (!store.directory[targetKey]) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    ensureDirectoryEntry(ctx);

    const action = req.body?.action === 'remove' ? 'remove' : 'add';
    const myList = new Set(store.friends[ctx.scopeKey] || []);
    const theirList = new Set(store.friends[targetKey] || []);

    let isFriend = false;
    if (action === 'remove') {
      myList.delete(targetKey);
      isFriend = false;
    } else {
      myList.add(targetKey);
      theirList.add(ctx.scopeKey);
      isFriend = true;
    }

    store.friends[ctx.scopeKey] = Array.from(myList);
    store.friends[targetKey] = Array.from(theirList);
    saveStore();

    sendToUser(targetKey, { type: 'friends:updated' });
    sendToUser(ctx.scopeKey, { type: 'friends:updated' });

    const friends = store.friends[ctx.scopeKey]
      .map((k) => store.directory[k])
      .filter(Boolean)
      .map((e) => toPublicProfile(e, ctx.scopeKey));

    res.json({ isFriend, friends });
  });

  app.get('/api/social/dms/:peerScopeKey', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const peerKey = decodeURIComponent(req.params.peerScopeKey || '').trim();
    if (!peerKey || peerKey === acc.ctx.scopeKey) {
      res.status(400).json({ error: 'Invalid conversation peer.' });
      return;
    }
    const threadKey = makeThreadKey(acc.ctx.scopeKey, peerKey);
    res.json({ messages: store.dms[threadKey] || [] });
  });

  app.post('/api/social/dms/:peerScopeKey', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    const peerKey = decodeURIComponent(req.params.peerScopeKey || '').trim();
    if (!peerKey || peerKey === ctx.scopeKey) {
      res.status(400).json({ error: 'Invalid recipient.' });
      return;
    }
    if (!store.directory[peerKey]) {
      res.status(404).json({ error: 'Recipient profile not found.' });
      return;
    }
    const text = sanitizeStr(req.body?.text, 1000);
    if (!text) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }

    const senderEntry = ensureDirectoryEntry(ctx);
    const threadKey = makeThreadKey(ctx.scopeKey, peerKey);
    const message: DirectMessage = {
      id: `dm-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      threadKey,
      fromScopeKey: ctx.scopeKey,
      toScopeKey: peerKey,
      senderName: senderEntry.displayName,
      senderAvatar: senderEntry.avatarUrl,
      text,
      createdAt: new Date().toISOString(),
    };

    const list = store.dms[threadKey] || [];
    list.push(message);
    store.dms[threadKey] = list.slice(-500);
    saveStore();

    sendToUser(ctx.scopeKey, { type: 'dm:message', message });
    sendToUser(peerKey, { type: 'dm:message', message });

    res.status(201).json({ message, messages: store.dms[threadKey] });
  });

  app.post('/api/social/restore', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    if (ctx.kind === 'ephemeral') {
      res.status(400).json({ error: 'Valid account or guest ID required to restore social data.' });
      return;
    }

    ensureDirectoryEntry(ctx);
    const body = (req.body || {}) as {
      friends?: unknown;
      dmThreads?: unknown;
    };

    const VALID_SCOPE_RE = /^(user|guest):[a-zA-Z0-9_.:-]{3,140}$/;
    const sanitizeSafeAvatar = (raw: unknown): string => {
      if (typeof raw !== 'string') return '';
      const trimmed = raw.trim();
      if (!trimmed || trimmed.length > 300_000) return '';
      if (
        trimmed.startsWith('https://') ||
        trimmed.startsWith('http://') ||
        trimmed.startsWith('/') ||
        trimmed.startsWith('data:image/')
      ) {
        return trimmed;
      }
      return '';
    };

    let changed = false;
    let restoredFriendsCount = 0;
    let restoredMessagesCount = 0;

    // 1. Non-destructively union-merge preserved friend list
    const myFriends = new Set(store.friends[ctx.scopeKey] || []);
    const incomingFriends = Array.isArray(body.friends) ? body.friends.slice(0, 250) : [];
    for (const rawFriend of incomingFriends) {
      if (!rawFriend || typeof rawFriend !== 'object') continue;
      const f = rawFriend as Partial<SocialUserProfile>;
      const fScope = typeof f.scopeKey === 'string' ? f.scopeKey.trim() : '';
      if (!fScope || fScope === ctx.scopeKey || !VALID_SCOPE_RE.test(fScope)) continue;

      if (!myFriends.has(fScope)) {
        myFriends.add(fScope);
        restoredFriendsCount += 1;
        changed = true;
      }

      // Only seed missing directory entries (never overwrite an active user's live directory entry)
      if (!store.directory[fScope]) {
        const cleanUid = sanitizeStr(f.uid, 128) || fScope.split(':').slice(1).join(':') || fScope;
        const cleanPublicId = sanitizeStr(f.publicId, 64) || cleanUid.slice(0, 24);
        const cleanDisplayName = sanitizeStr(f.displayName, 64) || 'RECO Listener';
        const cleanHandle = sanitizeStr(f.handle, 40) || '@listener';
        const cleanSongBio = Array.isArray(f.songBioTracks)
          ? f.songBioTracks.map((t) => deps.validateTrack(t)).filter((t): t is Track => Boolean(t)).slice(0, 30)
          : [];
        const cleanFollowedArtists: ArtistSummary[] = Array.isArray(f.followedArtists)
          ? f.followedArtists
              .filter(
                (a): a is ArtistSummary =>
                  Boolean(a && typeof a === 'object' && typeof (a as ArtistSummary).name === 'string')
              )
              .slice(0, 80)
              .map((a) => ({
                id: sanitizeStr(a.id, 80) || sanitizeStr(a.name, 80).toLowerCase().replace(/\s+/g, '-'),
                name: sanitizeStr(a.name, 80),
                genre: sanitizeStr(a.genre, 40) || 'Music',
                country: sanitizeStr(a.country, 40) || 'Global',
                language: sanitizeStr(a.language, 40) || 'Multi',
                monthlyLabel: sanitizeStr(a.monthlyLabel, 40) || 'Featured Artist',
                query: sanitizeStr(a.query, 100) || sanitizeStr(a.name, 80),
                sampleVideoId: sanitizeStr(a.sampleVideoId, 32),
                accentHex: sanitizeStr(a.accentHex, 16) || '#e11d48',
                avatarUrl: sanitizeSafeAvatar(a.avatarUrl) || undefined,
              }))
              .filter((a) => Boolean(a.name))
          : [];
        let cleanSongStatus: SongStatus | null = null;
        if (f.songStatus && typeof f.songStatus === 'object') {
          const validStatusTrack = deps.validateTrack(f.songStatus.track);
          if (validStatusTrack) {
            const startSec = Number.isFinite(Number(f.songStatus.startSec))
              ? Math.max(0, Math.floor(Number(f.songStatus.startSec)))
              : 0;
            const endSec = Number.isFinite(Number(f.songStatus.endSec))
              ? Math.max(startSec + 5, Math.min(startSec + 60, Math.floor(Number(f.songStatus.endSec))))
              : startSec + 60;
            cleanSongStatus = {
              track: validStatusTrack,
              startSec,
              endSec,
              label: sanitizeStr(f.songStatus.label, 60) || '1m Highlight',
              setAt: typeof f.songStatus.setAt === 'string' && !Number.isNaN(Date.parse(f.songStatus.setAt))
                ? f.songStatus.setAt
                : new Date().toISOString(),
            };
          }
        }
        store.directory[fScope] = {
          scopeKey: fScope,
          publicId: cleanPublicId,
          uid: cleanUid,
          accountId: sanitizeStr(f.accountId, 64) || undefined,
          displayName: cleanDisplayName,
          handle: cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`,
          avatarUrl: sanitizeSafeAvatar(f.avatarUrl),
          bio: sanitizeStr(f.bio, 240),
          lastSeenAt:
            typeof f.lastSeenAt === 'string' && !Number.isNaN(Date.parse(f.lastSeenAt))
              ? f.lastSeenAt
              : new Date().toISOString(),
          songBioTracks: cleanSongBio,
          songStatus: cleanSongStatus,
          followedArtists: cleanFollowedArtists,
        };
        changed = true;
      }

      // If the peer doesn't have a friend list initialized yet (post-republish cold container), restore reciprocal link
      if (!Array.isArray(store.friends[fScope])) {
        store.friends[fScope] = [ctx.scopeKey];
        changed = true;
      }
    }
    if (restoredFriendsCount > 0) {
      store.friends[ctx.scopeKey] = Array.from(myFriends);
    }

    // 2. Non-destructively union-merge preserved DM threads (strictly caller-participating messages only)
    const mergedThreadsResponse: Record<string, DirectMessage[]> = {};
    if (body.dmThreads && typeof body.dmThreads === 'object' && !Array.isArray(body.dmThreads)) {
      const entries = Object.entries(body.dmThreads as Record<string, unknown>).slice(0, 100);
      for (const [rawPeerKey, rawMsgs] of entries) {
        const peerKey = rawPeerKey.trim();
        if (!peerKey || peerKey === ctx.scopeKey || !VALID_SCOPE_RE.test(peerKey)) continue;
        if (!Array.isArray(rawMsgs)) continue;

        const threadKey = makeThreadKey(ctx.scopeKey, peerKey);
        const existing = store.dms[threadKey] || [];
        const byId = new Map<string, DirectMessage>();
        for (const msg of existing) {
          if (msg?.id) byId.set(msg.id, msg);
        }

        let threadAdded = 0;
        for (const rawMsg of rawMsgs.slice(-500)) {
          if (!rawMsg || typeof rawMsg !== 'object') continue;
          const m = rawMsg as Partial<DirectMessage>;
          const id = sanitizeStr(m.id, 120);
          const text = sanitizeStr(m.text, 1000);
          const fromScopeKey = typeof m.fromScopeKey === 'string' ? m.fromScopeKey.trim() : '';
          const toScopeKey = typeof m.toScopeKey === 'string' ? m.toScopeKey.trim() : '';

          // Security boundary: caller MUST be either sender or recipient with this exact peer
          const validParticipants =
            (fromScopeKey === ctx.scopeKey && toScopeKey === peerKey) ||
            (fromScopeKey === peerKey && toScopeKey === ctx.scopeKey);
          if (!id || !text || !validParticipants) continue;
          if (byId.has(id)) continue;

          const createdAt =
            typeof m.createdAt === 'string' && !Number.isNaN(Date.parse(m.createdAt))
              ? m.createdAt
              : new Date().toISOString();

          byId.set(id, {
            id,
            threadKey,
            fromScopeKey,
            toScopeKey,
            senderName: sanitizeStr(m.senderName, 80) || 'Listener',
            senderAvatar: sanitizeSafeAvatar(m.senderAvatar),
            text,
            createdAt,
          });
          threadAdded += 1;
        }

        if (threadAdded > 0) {
          const merged = Array.from(byId.values())
            .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
            .slice(-500);
          store.dms[threadKey] = merged;
          restoredMessagesCount += threadAdded;
          changed = true;
        }

        mergedThreadsResponse[peerKey] = store.dms[threadKey] || [];
      }
    }

    if (changed) {
      saveStore();
    }

    const friends: SocialUserProfile[] = (store.friends[ctx.scopeKey] || [])
      .map((k) => store.directory[k])
      .filter(Boolean)
      .map((e) => toPublicProfile(e, ctx.scopeKey))
      .sort((a, b) => {
        if (a.online !== b.online) return a.online ? -1 : 1;
        return a.displayName.localeCompare(b.displayName);
      });

    res.json({
      restoredFriendsCount,
      restoredMessagesCount,
      friends,
      dmThreads: mergedThreadsResponse,
    });
  });

  /* ---------------- REST Endpoints: Group Chats ---------------- */

  function serializeGroup(group: StoredGroupChat, viewerScopeKey: string): GroupChat {
    const members: SocialUserProfile[] = group.memberScopeKeys
      .map((k) => store.directory[k])
      .filter((e): e is StoredDirectoryEntry => Boolean(e))
      .map((e) => toPublicProfile(e, viewerScopeKey));
    return {
      groupId: group.groupId,
      name: group.name,
      createdByScopeKey: group.createdByScopeKey,
      memberScopeKeys: group.memberScopeKeys,
      members,
      createdAt: group.createdAt,
      lastMessageAt: group.lastMessageAt,
      lastMessagePreview: group.lastMessagePreview,
    };
  }

  app.get('/api/social/groups', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    ensureDirectoryEntry(ctx);
    const allGroups = Object.values(store.groups || {});
    const mine = allGroups
      .filter((g) => g.memberScopeKeys.includes(ctx.scopeKey))
      .sort((a, b) => (b.lastMessageAt || b.createdAt).localeCompare(a.lastMessageAt || a.createdAt))
      .map((g) => serializeGroup(g, ctx.scopeKey));
    res.json({ groups: mine });
  });

  app.post('/api/social/groups', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    if (ctx.kind === 'ephemeral') {
      res.status(400).json({ error: 'Valid account or guest ID required to create a group.' });
      return;
    }
    ensureDirectoryEntry(ctx);
    const name = sanitizeStr(req.body?.name, 60);
    if (!name) {
      res.status(400).json({ error: 'Group name is required.' });
      return;
    }
    const rawMembers = Array.isArray(req.body?.memberScopeKeys)
      ? (req.body.memberScopeKeys as unknown[])
          .filter((k): k is string => typeof k === 'string')
          .map((k) => k.trim())
          .filter((k) => k && Boolean(store.directory[k]))
      : [];
    const memberSet = new Set<string>([ctx.scopeKey, ...rawMembers]);
    if (memberSet.size < 2) {
      res.status(400).json({ error: 'Select at least one friend to create a group.' });
      return;
    }

    const groupId = `grp-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const stored: StoredGroupChat = {
      groupId,
      name,
      createdByScopeKey: ctx.scopeKey,
      memberScopeKeys: Array.from(memberSet).slice(0, 30),
      createdAt: new Date().toISOString(),
    };
    if (!store.groups) store.groups = {};
    if (!store.groupMessages) store.groupMessages = {};
    store.groups[groupId] = stored;
    store.groupMessages[groupId] = [];
    saveStore();

    for (const mScope of stored.memberScopeKeys) {
      sendToUser(mScope, {
        type: 'group:created',
        group: serializeGroup(stored, mScope),
      });
    }

    res.status(201).json({ group: serializeGroup(stored, ctx.scopeKey) });
  });

  app.get('/api/social/groups/:groupId/messages', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const groupId = sanitizeStr(req.params.groupId, 80);
    const group = store.groups?.[groupId];
    if (!group || !group.memberScopeKeys.includes(acc.ctx.scopeKey)) {
      res.status(404).json({ error: 'Group not found or access denied.' });
      return;
    }
    res.json({
      group: serializeGroup(group, acc.ctx.scopeKey),
      messages: store.groupMessages?.[groupId] || [],
    });
  });

  app.post('/api/social/groups/:groupId/messages', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    const groupId = sanitizeStr(req.params.groupId, 80);
    const group = store.groups?.[groupId];
    if (!group || !group.memberScopeKeys.includes(ctx.scopeKey)) {
      res.status(404).json({ error: 'Group not found or access denied.' });
      return;
    }
    const text = sanitizeStr(req.body?.text, 1000);
    if (!text) {
      res.status(400).json({ error: 'Message text cannot be empty.' });
      return;
    }
    const senderEntry = ensureDirectoryEntry(ctx);
    const message: GroupMessage = {
      id: `gmsg-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      groupId,
      senderScopeKey: ctx.scopeKey,
      senderName: senderEntry.displayName,
      senderAvatar: senderEntry.avatarUrl,
      text,
      createdAt: new Date().toISOString(),
    };
    if (!store.groupMessages) store.groupMessages = {};
    const list = store.groupMessages[groupId] || [];
    list.push(message);
    store.groupMessages[groupId] = list.slice(-500);
    group.lastMessageAt = message.createdAt;
    group.lastMessagePreview = `${senderEntry.displayName}: ${text}`.slice(0, 120);
    saveStore();

    for (const mScope of group.memberScopeKeys) {
      sendToUser(mScope, {
        type: 'group:message',
        groupId,
        message,
        group: serializeGroup(group, mScope),
      });
    }

    res.status(201).json({ message, messages: store.groupMessages[groupId] });
  });

  /* ---------------- REST Endpoints: Live Rooms ---------------- */

  app.post('/api/rooms', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    if (ctx.kind === 'ephemeral') {
      res.status(400).json({ error: 'Valid account or guest ID required to create a room.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const rawMax = Number(body.maxMembers);
    const maxMembers = Number.isFinite(rawMax) ? Math.max(2, Math.min(30, Math.floor(rawMax))) : 30;
    const playbackMode: RoomPlaybackMode =
      body.playbackMode === 'public' || body.playbackMode === 'host_only'
        ? body.playbackMode
        : 'selected';
    const voiceEnabled = body.voiceEnabled !== false;
    const hostSelectionVoice = body.hostSelectionVoice !== false;
    const videoEnabled = body.videoEnabled !== false;
    const smsEnabled = body.smsEnabled !== false;
    const hasPassword = Boolean(body.hasPassword);
    const rawPassword = typeof body.password === 'string' ? body.password.trim() : '';

    if (hasPassword && !/^\d{4,12}$/.test(rawPassword)) {
      res.status(400).json({ error: 'Room password must be a 4 to 12 digit numeric key.' });
      return;
    }

    const hostEntry = ensureDirectoryEntry(ctx);
    const roomId = generateUniqueRoomId();
    const roomName =
      sanitizeStr(body.name, 60) || `${hostEntry.displayName}'s Live Room`;

    // Remove caller from any previous room before launching a new one
    for (const existingRoom of rooms.values()) {
      if (existingRoom.participants.has(ctx.scopeKey)) {
        removeParticipantFromRoom(existingRoom, ctx.scopeKey);
      }
    }

    const hostParticipant: RoomParticipant = {
      scopeKey: ctx.scopeKey,
      publicId: hostEntry.publicId,
      displayName: hostEntry.displayName,
      avatarUrl: hostEntry.avatarUrl,
      isHost: true,
      micMuted: true,
      isSpeaking: false,
      canControlPlayback: true,
      canSpeak: voiceEnabled,
      handRaised: false,
      videoEnabled: false,
      screenSharing: false,
      joinedAt: new Date().toISOString(),
    };

    const room: InternalRoom = {
      roomId,
      name: roomName,
      hostScopeKey: ctx.scopeKey,
      maxMembers,
      playbackMode,
      selectedDjScopeKeys: new Set<string>(),
      voiceEnabled,
      hostSelectionVoice,
      selectedSpeakerScopeKeys: new Set<string>(),
      videoEnabled,
      smsEnabled,
      hasPassword,
      ...(hasPassword
        ? {
            passwordHash: hashRoomPassword(rawPassword),
            hostPassword: rawPassword,
          }
        : {}),
      participants: new Map([[ctx.scopeKey, hostParticipant]]),
      blockedScopeKeys: new Set<string>(),
      invitedScopeKeys: new Set<string>(),
      monitorScopeKeys: new Set<string>(),
      activeDjScopeKey: null,
      nowPlaying: null,
      queue: [],
      masterVolume: 80,
      messages: [],
      createdAt: new Date().toISOString(),
    };

    rooms.set(roomId, room);
    persistRooms();
    res.status(201).json({ room: serializeRoomFor(room, ctx.scopeKey) });
  });

  app.get('/api/rooms/:roomId/check', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const roomId = normalizeRoomId(req.params.roomId);
    if (roomId.length !== 8) {
      res.status(400).json({
        exists: false,
        hasPassword: false,
        code: 'INVALID_ROOM_ID',
        error: 'Room ID must be exactly 8 digits.',
      });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.json({ exists: false, hasPassword: false, code: 'ROOM_NOT_FOUND' });
      return;
    }
    const isBlocked = room.blockedScopeKeys.has(acc.ctx.scopeKey);
    const hostInvited = room.invitedScopeKeys.has(acc.ctx.scopeKey);
    res.json({
      exists: true,
      hasPassword: room.hasPassword && !hostInvited && room.hostScopeKey !== acc.ctx.scopeKey,
      roomName: room.name,
      participantCount: room.participants.size,
      maxMembers: room.maxMembers,
      isBlocked,
      hostInvited,
      code: isBlocked ? 'ROOM_BLOCKED' : 'OK',
    });
  });

  app.get('/api/rooms/:roomId/state', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const roomId = normalizeRoomId(req.params.roomId);
    const room = rooms.get(roomId);
    if (!room || !room.participants.has(acc.ctx.scopeKey)) {
      res.status(404).json({ code: 'ROOM_NOT_FOUND', error: 'Room session is no longer active.' });
      return;
    }
    res.json({ room: serializeRoomFor(room, acc.ctx.scopeKey) });
  });

  app.post('/api/rooms/:roomId/join', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    const roomId = normalizeRoomId(req.params.roomId);
    if (roomId.length !== 8) {
      res.status(400).json({
        code: 'INVALID_ROOM_ID',
        error: 'Room ID must be exactly 8 digits.',
      });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({
        code: 'ROOM_NOT_FOUND',
        error: 'No active Live Room found with that 8-digit Room ID.',
      });
      return;
    }
    if (room.blockedScopeKeys.has(ctx.scopeKey)) {
      res.status(403).json({
        code: 'ROOM_BLOCKED',
        error: 'You have been blocked from rejoining this Room ID.',
      });
      return;
    }

    const alreadyMember = room.participants.has(ctx.scopeKey);
    if (!alreadyMember && room.participants.size >= room.maxMembers) {
      res.status(409).json({
        code: 'ROOM_FULL',
        error: `This room is full (${room.maxMembers}/${room.maxMembers} participants).`,
      });
      return;
    }

    const hostInvited = room.invitedScopeKeys.has(ctx.scopeKey);
    if (room.hasPassword && !alreadyMember && room.hostScopeKey !== ctx.scopeKey && !hostInvited) {
      const candidate = typeof req.body?.password === 'string' ? req.body.password.replace(/\D/g, '').trim() : '';
      if (!candidate || !room.passwordHash || !verifyRoomPassword(candidate, room.passwordHash)) {
        res.status(403).json({
          code: 'INVALID_PASSWORD',
          error: 'Incorrect room password. Entry restricted.',
        });
        return;
      }
    }

    // Leave any other active room first
    for (const other of rooms.values()) {
      if (other.roomId !== roomId && other.participants.has(ctx.scopeKey)) {
        removeParticipantFromRoom(other, ctx.scopeKey);
      }
    }

    const entry = ensureDirectoryEntry(ctx);
    if (!alreadyMember) {
      room.participants.set(ctx.scopeKey, {
        scopeKey: ctx.scopeKey,
        publicId: entry.publicId,
        displayName: entry.displayName,
        avatarUrl: entry.avatarUrl,
        isHost: room.hostScopeKey === ctx.scopeKey,
        micMuted: true,
        hostMuted: false,
        isSpeaking: false,
        canControlPlayback: canParticipantControlPlayback(room, ctx.scopeKey),
        canSpeak: canParticipantSpeak(room, ctx.scopeKey),
        handRaised: false,
        videoEnabled: false,
        screenSharing: false,
        joinedAt: new Date().toISOString(),
      });
    }

    broadcastRoomState(room);
    res.json({ room: serializeRoomFor(room, ctx.scopeKey) });
  });

  app.post('/api/rooms/:roomId/invite', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const { ctx } = acc;
    const roomId = normalizeRoomId(req.params.roomId);
    const room = rooms.get(roomId);
    if (!room || !room.participants.has(ctx.scopeKey)) {
      res.status(404).json({ error: 'You must be inside an active Live Room to send invites.' });
      return;
    }
    const targetScopeKey = sanitizeStr(req.body?.targetScopeKey, 120);
    if (!targetScopeKey || targetScopeKey === ctx.scopeKey) {
      res.status(400).json({ error: 'Invalid friend selected.' });
      return;
    }
    const targetEntry = store.directory[targetScopeKey];
    if (!targetEntry) {
      res.status(404).json({ error: 'Friend profile not found.' });
      return;
    }
    if (room.blockedScopeKeys.has(targetScopeKey)) {
      res.status(403).json({ error: 'That user is currently blocked from this Room ID.' });
      return;
    }

    const senderEntry = ensureDirectoryEntry(ctx);
    const isHostSender = room.hostScopeKey === ctx.scopeKey;
    if (isHostSender) {
      room.invitedScopeKeys.add(targetScopeKey);
      persistRooms();
    }

    const invite: RoomInviteNotification = {
      inviteId: `inv-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      roomId: room.roomId,
      roomName: room.name,
      fromUser: toPublicProfile(senderEntry, targetScopeKey),
      hasPassword: room.hasPassword,
      hostAuthorized: isHostSender,
      createdAt: new Date().toISOString(),
    };

    const existingList = pendingInvites.get(targetScopeKey) || [];
    const deduped = existingList.filter((i) => i.roomId !== room.roomId);
    pendingInvites.set(targetScopeKey, [invite, ...deduped].slice(0, 10));

    sendToUser(targetScopeKey, { type: 'room:invite', invite });
    res.json({
      sent: true,
      online: isOnline(targetScopeKey),
      invite,
    });
  });

  app.post('/api/rooms/:roomId/leave', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const roomId = normalizeRoomId(req.params.roomId);
    const room = rooms.get(roomId);
    if (room && room.participants.has(acc.ctx.scopeKey)) {
      removeParticipantFromRoom(room, acc.ctx.scopeKey);
    }
    res.json({ left: true });
  });

  app.post('/api/rooms/:roomId/close', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const roomId = normalizeRoomId(req.params.roomId);
    const room = rooms.get(roomId);
    if (!room) {
      res.json({ closed: true });
      return;
    }
    if (room.hostScopeKey !== acc.ctx.scopeKey) {
      res.status(403).json({ error: 'Only the Room Host can close the entire room.' });
      return;
    }
    closeRoomEntirely(room, acc.ctx.scopeKey);
    res.json({ closed: true });
  });

  app.get('/api/rooms/:roomId/recommendations', async (req, res) => {
    const acc = await deps.requireAccount(req, res);
    if (!acc) return;
    const rawTod = typeof req.query.timeOfDay === 'string' ? (req.query.timeOfDay as TimeOfDaySlot) : undefined;
    const result = deps.getContextualRecommendations(rawTod);
    res.json(result);
  });

  /* ---------------- WebSocket Real-Time Server (/ws) ---------------- */

  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const urlPath = (request.url || '').split('?')[0];
    if (urlPath !== '/ws') {
      // Allow Vite HMR or other upgrade listeners to handle non-/ws paths
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      const authed = client as AuthedSocket;
      if (authed.isAlive === false) {
        authed.terminate();
        continue;
      }
      authed.isAlive = false;
      try {
        authed.ping();
      } catch {
        // ignore
      }
    }
  }, 25_000);

  wss.on('close', () => clearInterval(heartbeatInterval));

  wss.on('connection', (rawWs: WebSocket) => {
    const ws = rawWs as AuthedSocket;
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    ws.on('message', async (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      const type = typeof msg.type === 'string' ? msg.type : '';

      // 1. Authenticate socket before any real-time event
      if (type === 'auth') {
        const resolved = await deps.resolveCredentials({
          token: typeof msg.token === 'string' ? msg.token : undefined,
          guestId: typeof msg.guestId === 'string' ? msg.guestId : undefined,
        });
        if ('error' in resolved) {
          sendToSocket(ws, { type: 'auth:error', error: resolved.error });
          return;
        }
        const { ctx } = resolved;
        if (ctx.kind === 'ephemeral') {
          sendToSocket(ws, { type: 'auth:error', error: 'Account or guest ID required.' });
          return;
        }

        // Detach old scope if re-authenticating on same socket
        if (ws.scopeKey && ws.scopeKey !== ctx.scopeKey) {
          const prevSet = onlineSockets.get(ws.scopeKey);
          prevSet?.delete(ws);
          if (prevSet && prevSet.size === 0) {
            onlineSockets.delete(ws.scopeKey);
            broadcastPresence(ws.scopeKey, false);
          }
        }

        ws.scopeKey = ctx.scopeKey;
        // Cancel any pending disconnect grace timer on reconnect!
        const pendingTimer = disconnectTimers.get(ctx.scopeKey);
        if (pendingTimer) {
          clearTimeout(pendingTimer);
          disconnectTimers.delete(ctx.scopeKey);
        }

        const wasOnline = isOnline(ctx.scopeKey);
        let set = onlineSockets.get(ctx.scopeKey);
        if (!set) {
          set = new Set();
          onlineSockets.set(ctx.scopeKey, set);
        }
        set.add(ws);

        const snap = (msg.profile || {}) as Record<string, unknown>;
        ensureDirectoryEntry(ctx, {
          publicId: typeof snap.publicId === 'string' ? snap.publicId : undefined,
          accountId: typeof snap.accountId === 'string' ? snap.accountId : undefined,
          displayName: typeof snap.displayName === 'string' ? snap.displayName : undefined,
          handle: typeof snap.handle === 'string' ? snap.handle : undefined,
          avatarUrl: typeof snap.avatarUrl === 'string' ? snap.avatarUrl : undefined,
          bio: typeof snap.bio === 'string' ? snap.bio : undefined,
          songBioTracks: Array.isArray(snap.songBioTracks) ? (snap.songBioTracks as Track[]) : undefined,
          songStatus:
            snap.songStatus === null || (snap.songStatus && typeof snap.songStatus === 'object')
              ? (snap.songStatus as SongStatus | null)
              : undefined,
          followedArtists: Array.isArray(snap.followedArtists)
            ? (snap.followedArtists as ArtistSummary[])
            : undefined,
        });
        saveStore();

        sendToSocket(ws, { type: 'auth:ok', scopeKey: ctx.scopeKey });
        // Deliver any still-active room invites queued for this user
        const queuedInvites = (pendingInvites.get(ctx.scopeKey) || []).filter((inv) =>
          rooms.has(inv.roomId)
        );
        if (queuedInvites.length > 0) {
          pendingInvites.set(ctx.scopeKey, queuedInvites);
          sendToSocket(ws, { type: 'room:invites-sync', invites: queuedInvites });
        }
        if (!wasOnline) {
          broadcastPresence(ctx.scopeKey, true);
        }
        return;
      }

      const myScopeKey = ws.scopeKey;
      if (!myScopeKey) {
        sendToSocket(ws, { type: 'error', error: 'Authenticate first.' });
        return;
      }

      /* -------- Direct Voice & Video Calling (1-on-1, Multi-Party Add Call, Call Waiting) -------- */
      if (type === 'call:invite') {
        const toScopeKey = sanitizeStr(msg.toScopeKey, 120);
        if (!toScopeKey || toScopeKey === myScopeKey) return;
        const calleeEntry = store.directory[toScopeKey];
        const callerEntry = store.directory[myScopeKey];
        if (!calleeEntry || !callerEntry) {
          sendToSocket(ws, { type: 'call:error', error: 'User profile not found.' });
          return;
        }
        // Strictly allow direct calling ONLY when recipient is Online
        if (!isOnline(toScopeKey)) {
          sendToSocket(ws, {
            type: 'call:error',
            error: `${calleeEntry.displayName} is currently offline.`,
          });
          return;
        }

        const calleeAlreadyBusy = isUserInAnyCall(toScopeKey);
        const callMode: CallMode = msg.mode === 'video' ? 'video' : 'voice';
        const callId = `call-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        const call: ActiveVoiceCall = {
          callId,
          callerScopeKey: myScopeKey,
          calleeScopeKey: toScopeKey,
          participantScopeKeys: new Set([myScopeKey]),
          ringingScopeKeys: new Set([toScopeKey]),
          mode: callMode,
          status: 'ringing',
          startedAt: Date.now(),
        };
        activeCalls.set(callId, call);

        sendToUser(myScopeKey, {
          type: 'call:ringing',
          callId,
          mode: callMode,
          peer: toPublicProfile(calleeEntry, myScopeKey),
          participants: [toPublicProfile(calleeEntry, myScopeKey)],
        });
        sendToUser(toScopeKey, {
          type: 'call:incoming',
          callId,
          mode: callMode,
          peer: toPublicProfile(callerEntry, toScopeKey),
          participants: [toPublicProfile(callerEntry, toScopeKey)],
          isWaiting: calleeAlreadyBusy,
        });
        return;
      }

      if (type === 'call:add-participant') {
        const callId = sanitizeStr(msg.callId, 80);
        const toScopeKey = sanitizeStr(msg.toScopeKey, 120);
        const call = activeCalls.get(callId);
        if (!call || !call.participantScopeKeys.has(myScopeKey)) return;
        if (!toScopeKey || toScopeKey === myScopeKey) return;
        if (call.participantScopeKeys.size + call.ringingScopeKeys.size >= 9) {
          sendToSocket(ws, { type: 'call:error', error: 'Maximum 9 participants per call reached.' });
          return;
        }
        if (call.participantScopeKeys.has(toScopeKey) || call.ringingScopeKeys.has(toScopeKey)) {
          sendToSocket(ws, { type: 'call:error', error: 'Friend is already in or invited to this call.' });
          return;
        }
        const targetEntry = store.directory[toScopeKey];
        const inviterEntry = store.directory[myScopeKey];
        if (!targetEntry || !inviterEntry) {
          sendToSocket(ws, { type: 'call:error', error: 'User profile not found.' });
          return;
        }
        if (!isOnline(toScopeKey)) {
          sendToSocket(ws, {
            type: 'call:error',
            error: `${targetEntry.displayName} is currently offline.`,
          });
          return;
        }
        const targetBusy = isUserInAnyCall(toScopeKey);
        call.ringingScopeKeys.add(toScopeKey);
        sendToUser(toScopeKey, {
          type: 'call:incoming',
          callId,
          mode: call.mode,
          peer: toPublicProfile(inviterEntry, toScopeKey),
          participants: getCallRemoteParticipants(call, toScopeKey),
          isGroupInvite: true,
          isWaiting: targetBusy,
        });
        sendToUser(myScopeKey, {
          type: 'call:invite-sent',
          callId,
          targetName: targetEntry.displayName,
        });
        return;
      }

      if (type === 'call:accept') {
        const callId = sanitizeStr(msg.callId, 80);
        const call = activeCalls.get(callId);
        if (!call || !call.ringingScopeKeys.has(myScopeKey)) return;

        // If accepting a waiting call while on another call, cleanly leave previous calls
        for (const [otherId, otherCall] of activeCalls.entries()) {
          if (otherId !== callId && otherCall.participantScopeKeys.has(myScopeKey)) {
            if (otherCall.status === 'active' && otherCall.participantScopeKeys.size > 2) {
              otherCall.participantScopeKeys.delete(myScopeKey);
              for (const rem of otherCall.participantScopeKeys) {
                sendToUser(rem, {
                  type: 'call:participant-left',
                  callId: otherId,
                  leftScopeKey: myScopeKey,
                  participants: getCallRemoteParticipants(otherCall, rem),
                });
              }
            } else {
              activeCalls.delete(otherId);
              recordCallHistoryMessage(
                otherCall,
                otherCall.status === 'active' ? 'completed' : 'cancelled'
              );
              const allPrev = new Set([...otherCall.participantScopeKeys, ...otherCall.ringingScopeKeys]);
              for (const u of allPrev) {
                if (u !== myScopeKey) {
                  sendToUser(u, { type: 'call:ended', callId: otherId, reason: 'ended' });
                }
              }
            }
          }
        }

        const wasRinging = call.status === 'ringing';
        call.ringingScopeKeys.delete(myScopeKey);
        call.participantScopeKeys.add(myScopeKey);
        call.status = 'active';
        if (wasRinging) {
          call.startedAt = Date.now();
          call.connectedAt = Date.now();
        }

        const joinedEntry = store.directory[myScopeKey];
        for (const member of call.participantScopeKeys) {
          const remoteParticipants = getCallRemoteParticipants(call, member);
          sendToUser(member, {
            type: 'call:accepted',
            callId,
            mode: call.mode,
            joinedScopeKey: myScopeKey,
            joinedName: joinedEntry?.displayName,
            participants: remoteParticipants,
          });
        }
        return;
      }

      if (type === 'call:decline' || type === 'call:end') {
        const callId = sanitizeStr(msg.callId, 80);
        const call = activeCalls.get(callId);
        if (!call) return;
        const isParticipant = call.participantScopeKeys.has(myScopeKey);
        const isRinging = call.ringingScopeKeys.has(myScopeKey);
        if (!isParticipant && !isRinging) return;

        // Declining a group invite to an already-active call does NOT terminate the active call
        if (type === 'call:decline' && isRinging && call.status === 'active' && call.participantScopeKeys.size >= 2) {
          call.ringingScopeKeys.delete(myScopeKey);
          sendToUser(myScopeKey, { type: 'call:ended', callId, reason: 'declined' });
          const decliner = store.directory[myScopeKey];
          for (const member of call.participantScopeKeys) {
            sendToUser(member, {
              type: 'call:invite-declined',
              callId,
              targetName: decliner?.displayName || 'Friend',
            });
          }
          return;
        }

        // Leaving an active 3+ person call keeps remaining participants connected
        if (type === 'call:end' && isParticipant && call.status === 'active' && call.participantScopeKeys.size > 2) {
          call.participantScopeKeys.delete(myScopeKey);
          sendToUser(myScopeKey, { type: 'call:ended', callId, reason: 'ended' });
          for (const rem of call.participantScopeKeys) {
            sendToUser(rem, {
              type: 'call:participant-left',
              callId,
              leftScopeKey: myScopeKey,
              participants: getCallRemoteParticipants(call, rem),
            });
          }
          return;
        }

        activeCalls.delete(callId);
        const reason = type === 'call:decline' ? 'declined' : 'ended';
        const outcome: CallHistoryOutcome =
          type === 'call:decline'
            ? 'declined'
            : call.status === 'active'
              ? 'completed'
              : call.callerScopeKey === myScopeKey
                ? 'cancelled'
                : 'missed';
        recordCallHistoryMessage(call, outcome);
        const allUsers = new Set([...call.participantScopeKeys, ...call.ringingScopeKeys]);
        for (const u of allUsers) {
          sendToUser(u, { type: 'call:ended', callId, reason });
        }
        return;
      }

      if (type === 'call:signal') {
        const callId = sanitizeStr(msg.callId, 80);
        const call = activeCalls.get(callId);
        if (!call) return;
        const senderInCall =
          call.participantScopeKeys.has(myScopeKey) || call.ringingScopeKeys.has(myScopeKey);
        if (!senderInCall) return;

        const explicitTarget = sanitizeStr(msg.toScopeKey, 120);
        let target = explicitTarget;
        if (!target) {
          for (const m of call.participantScopeKeys) {
            if (m !== myScopeKey) {
              target = m;
              break;
            }
          }
          if (!target) {
            target = call.callerScopeKey === myScopeKey ? call.calleeScopeKey : call.callerScopeKey;
          }
        }
        if (
          !target ||
          target === myScopeKey ||
          (!call.participantScopeKeys.has(target) && !call.ringingScopeKeys.has(target))
        ) {
          return;
        }
        sendToUser(target, {
          type: 'call:signal',
          callId,
          fromScopeKey: myScopeKey,
          signal: msg.signal,
        });
        return;
      }

      /* -------- Live Room Real-Time Events -------- */
      if (type === 'room:subscribe') {
        const roomId = sanitizeStr(msg.roomId, 16);
        const room = rooms.get(roomId);
        if (!room || !room.participants.has(myScopeKey)) return;
        ws.subscribedRoomId = roomId;
        sendToSocket(ws, { type: 'room:state', room: serializeRoomFor(room, myScopeKey) });
        return;
      }

      if (type === 'room:queue-add' || type === 'room:play-now') {
        const roomId = sanitizeStr(msg.roomId, 16);
        const room = rooms.get(roomId);
        if (!room || !room.participants.has(myScopeKey)) return;
        if (!canParticipantControlPlayback(room, myScopeKey)) {
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Playback control is restricted by the Room Host.',
          });
          return;
        }
        const track = deps.validateTrack(msg.track);
        if (!track) return;
        const member = room.participants.get(myScopeKey)!;

        if (type === 'room:play-now' || !room.nowPlaying) {
          const nowMs = Date.now();
          room.nowPlaying = {
            track,
            startedAtMs: nowMs,
            positionSec: 0,
            updatedAtMs: nowMs,
            seekSeq: 0,
            paused: false,
            djScopeKey: myScopeKey,
            djName: member.displayName,
          };
          room.activeDjScopeKey = myScopeKey;
        } else {
          // Deduplicate consecutive identical videoIds or append cleanly
          const item: RoomQueueItem = {
            id: `rq-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
            track,
            addedByScopeKey: myScopeKey,
            addedByName: member.displayName,
            addedAt: new Date().toISOString(),
          };
          room.queue = [...room.queue, item].slice(0, 50);
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:playback-toggle') {
        const roomId = sanitizeStr(msg.roomId, 16);
        const room = rooms.get(roomId);
        if (!room || !room.participants.has(myScopeKey) || !room.nowPlaying) return;
        if (!canParticipantControlPlayback(room, myScopeKey)) return;
        const nowMs = Date.now();
        const prevPos = typeof room.nowPlaying.positionSec === 'number' ? room.nowPlaying.positionSec : 0;
        const refMs = typeof room.nowPlaying.updatedAtMs === 'number' ? room.nowPlaying.updatedAtMs : room.nowPlaying.startedAtMs;
        const currentPos = room.nowPlaying.paused
          ? prevPos
          : Math.max(0, prevPos + (nowMs - refMs) / 1000);
        room.nowPlaying = {
          ...room.nowPlaying,
          positionSec: Number(currentPos.toFixed(2)),
          updatedAtMs: nowMs,
          paused: !room.nowPlaying.paused,
        };
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:seek') {
        const roomId = sanitizeStr(msg.roomId, 16);
        const room = rooms.get(roomId);
        if (!room || !room.participants.has(myScopeKey) || !room.nowPlaying) return;
        if (!canParticipantControlPlayback(room, myScopeKey)) {
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Only the Room Host or authorized DJ can seek playback.',
          });
          return;
        }
        const nowMs = Date.now();
        const prevPos = typeof room.nowPlaying.positionSec === 'number' ? room.nowPlaying.positionSec : 0;
        const refMs = typeof room.nowPlaying.updatedAtMs === 'number' ? room.nowPlaying.updatedAtMs : room.nowPlaying.startedAtMs;
        const livePos = room.nowPlaying.paused
          ? prevPos
          : Math.max(0, prevPos + (nowMs - refMs) / 1000);

        const rawPos = Number(msg.positionSec);
        const rawDelta = Number(msg.deltaSec);
        const rawDuration = Number(msg.durationSec);
        const maxDuration =
          Number.isFinite(rawDuration) && rawDuration > 0
            ? Math.min(14400, rawDuration)
            : 14400;

        let targetSec = livePos;
        if (Number.isFinite(rawPos)) {
          targetSec = rawPos;
        } else if (Number.isFinite(rawDelta)) {
          targetSec = livePos + rawDelta;
        } else {
          return;
        }

        const clampedSec = Math.max(0, Math.min(maxDuration, Number(targetSec.toFixed(2))));
        room.nowPlaying = {
          ...room.nowPlaying,
          positionSec: clampedSec,
          updatedAtMs: nowMs,
          seekSeq: (room.nowPlaying.seekSeq || 0) + 1,
        };
        broadcastRoomState(room, true);
        return;
      }

      if (type === 'room:next') {
        const roomId = sanitizeStr(msg.roomId, 16);
        const room = rooms.get(roomId);
        if (!room || !room.participants.has(myScopeKey)) return;
        if (!canParticipantControlPlayback(room, myScopeKey)) return;
        const [nextItem, ...rest] = room.queue;
        room.queue = rest;
        if (nextItem) {
          const nowMs = Date.now();
          room.nowPlaying = {
            track: nextItem.track,
            startedAtMs: nowMs,
            positionSec: 0,
            updatedAtMs: nowMs,
            seekSeq: 0,
            paused: false,
            djScopeKey: nextItem.addedByScopeKey,
            djName: nextItem.addedByName,
          };
          room.activeDjScopeKey = nextItem.addedByScopeKey;
        } else {
          room.nowPlaying = null;
          room.activeDjScopeKey = null;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:volume') {
        const roomId = sanitizeStr(msg.roomId, 16);
        const room = rooms.get(roomId);
        if (!room || !room.participants.has(myScopeKey)) return;
        // Strictly restricted to current Host OR active DJ
        if (room.hostScopeKey !== myScopeKey && room.activeDjScopeKey !== myScopeKey) {
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Only the Room Host or active DJ can adjust Master Volume.',
          });
          return;
        }
        const vol = Number(msg.volume);
        if (!Number.isFinite(vol)) return;
        room.masterVolume = Math.max(0, Math.min(100, Math.round(vol)));
        // Defer disk write during rapid slider drags for zero-latency responsiveness
        broadcastRoomState(room, true);
        return;
      }

      if (type === 'room:sms') {
        const roomId = sanitizeStr(msg.roomId, 16);
        const room = rooms.get(roomId);
        if (!room || !room.participants.has(myScopeKey)) return;
        if (!room.smsEnabled) {
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Room SMS is disabled by the Host.',
          });
          return;
        }
        const text = sanitizeStr(msg.text, 600);
        if (!text) return;
        const member = room.participants.get(myScopeKey)!;
        const chatMsg: RoomChatMessage = {
          id: `rms-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          senderScopeKey: myScopeKey,
          senderName: member.displayName,
          senderAvatar: member.avatarUrl,
          text,
          createdAt: new Date().toISOString(),
        };
        room.messages = [...room.messages, chatMsg].slice(-120);
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:mic-state') {
        const roomId = normalizeRoomId(msg.roomId);
        const room = rooms.get(roomId);
        if (!room) return;
        const member = room.participants.get(myScopeKey);
        if (!member) return;
        const requestedMuted = Boolean(msg.micMuted);
        if (!requestedMuted && member.hostMuted) {
          member.micMuted = true;
          member.isSpeaking = false;
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Your microphone was muted by the Room Host.',
          });
          broadcastRoomState(room);
          return;
        }
        if (!requestedMuted && !canParticipantSpeak(room, myScopeKey)) {
          member.micMuted = true;
          member.isSpeaking = false;
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Raise your hand to request speaking permission from the Host.',
          });
          broadcastRoomState(room);
          return;
        }
        member.micMuted = room.voiceEnabled ? requestedMuted : true;
        member.isSpeaking = member.micMuted ? false : Boolean(msg.isSpeaking);
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:raise-hand') {
        const roomId = normalizeRoomId(msg.roomId);
        const room = rooms.get(roomId);
        if (!room) return;
        const member = room.participants.get(myScopeKey);
        if (!member) return;
        const raised = Boolean(msg.raised);
        member.handRaised = raised;
        member.handRaisedAt = raised ? new Date().toISOString() : undefined;
        broadcastRoomState(room);
        if (raised && room.hostScopeKey !== myScopeKey) {
          sendToUser(room.hostScopeKey, {
            type: 'room:hand-raised',
            roomId,
            fromScopeKey: myScopeKey,
            displayName: member.displayName,
          });
        }
        return;
      }

      if (type === 'room:toggle-speaker-permission') {
        const roomId = normalizeRoomId(msg.roomId);
        const targetScopeKey = sanitizeStr(msg.targetScopeKey, 120);
        const room = rooms.get(roomId);
        if (!room || room.hostScopeKey !== myScopeKey) {
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Only the Room Host can manage speaking permissions.',
          });
          return;
        }
        if (!targetScopeKey || targetScopeKey === myScopeKey) return;
        const target = room.participants.get(targetScopeKey);
        if (!target) return;

        const nextAllowed =
          typeof msg.allowed === 'boolean'
            ? msg.allowed
            : !room.selectedSpeakerScopeKeys.has(targetScopeKey);

        if (nextAllowed) {
          room.selectedSpeakerScopeKeys.add(targetScopeKey);
          target.hostMuted = false;
          target.handRaised = false;
          target.handRaisedAt = undefined;
        } else {
          room.selectedSpeakerScopeKeys.delete(targetScopeKey);
          if (room.hostSelectionVoice) {
            target.micMuted = true;
            target.isSpeaking = false;
          }
        }
        broadcastRoomState(room);
        sendToUser(targetScopeKey, {
          type: 'room:speaker-permission',
          roomId,
          allowed: nextAllowed,
        });
        return;
      }

      if (type === 'room:toggle-voice-selection-mode') {
        const roomId = normalizeRoomId(msg.roomId);
        const room = rooms.get(roomId);
        if (!room || room.hostScopeKey !== myScopeKey) return;
        const nextMode = Boolean(msg.hostSelectionVoice);
        room.hostSelectionVoice = nextMode;
        if (nextMode) {
          for (const p of room.participants.values()) {
            if (p.scopeKey !== room.hostScopeKey && !room.selectedSpeakerScopeKeys.has(p.scopeKey)) {
              p.micMuted = true;
              p.isSpeaking = false;
            }
          }
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:media-state') {
        const roomId = normalizeRoomId(msg.roomId);
        const room = rooms.get(roomId);
        if (!room) return;
        const member = room.participants.get(myScopeKey);
        if (!member) return;
        if (typeof msg.videoEnabled === 'boolean') {
          member.videoEnabled = room.videoEnabled ? msg.videoEnabled : false;
        }
        if (typeof msg.screenSharing === 'boolean') {
          member.screenSharing = room.videoEnabled ? msg.screenSharing : false;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:host-mute') {
        const roomId = normalizeRoomId(msg.roomId);
        const targetScopeKey = sanitizeStr(msg.targetScopeKey, 120);
        const muted = msg.muted !== false;
        const room = rooms.get(roomId);
        if (!room || room.hostScopeKey !== myScopeKey) {
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Only the Room Host can remotely mute participants.',
          });
          return;
        }
        if (!targetScopeKey || targetScopeKey === myScopeKey) return;
        const target = room.participants.get(targetScopeKey);
        if (!target) return;

        target.hostMuted = muted;
        if (muted) {
          target.micMuted = true;
          target.isSpeaking = false;
        }
        broadcastRoomState(room);
        sendToUser(targetScopeKey, {
          type: 'room:force-muted',
          roomId,
          muted,
        });
        return;
      }

      if (type === 'room:webrtc-signal') {
        const roomId = normalizeRoomId(msg.roomId);
        const toScopeKey = sanitizeStr(msg.toScopeKey, 120);
        const room = rooms.get(roomId);
        if (!room || (!room.voiceEnabled && !room.videoEnabled)) return;
        if (!room.participants.has(myScopeKey) || !room.participants.has(toScopeKey)) return;
        sendToUser(toScopeKey, {
          type: 'room:webrtc-signal',
          roomId,
          fromScopeKey: myScopeKey,
          signal: msg.signal,
        });
        return;
      }

      if (type === 'room:toggle-dj-permission') {
        const roomId = normalizeRoomId(msg.roomId);
        const targetScopeKey = sanitizeStr(msg.targetScopeKey, 120);
        const room = rooms.get(roomId);
        if (!room || room.hostScopeKey !== myScopeKey) return;
        if (!room.participants.has(targetScopeKey) || targetScopeKey === myScopeKey) return;
        if (room.selectedDjScopeKeys.has(targetScopeKey)) {
          room.selectedDjScopeKeys.delete(targetScopeKey);
        } else {
          room.selectedDjScopeKeys.add(targetScopeKey);
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:kick' || type === 'room:block') {
        const roomId = normalizeRoomId(msg.roomId);
        const targetScopeKey = sanitizeStr(msg.targetScopeKey, 120);
        const room = rooms.get(roomId);
        if (!room || room.hostScopeKey !== myScopeKey) {
          sendToSocket(ws, { type: 'room:error', error: 'Only the Room Host can moderate attendees.' });
          return;
        }
        if (!targetScopeKey || targetScopeKey === myScopeKey) return;

        if (type === 'room:block') {
          room.blockedScopeKeys.add(targetScopeKey);
          room.invitedScopeKeys.delete(targetScopeKey);
        }
        removeParticipantFromRoom(room, targetScopeKey);
        sendToUser(targetScopeKey, {
          type: type === 'room:block' ? 'room:blocked' : 'room:kicked',
          roomId,
        });
        return;
      }

      if (type === 'room:rename') {
        const roomId = normalizeRoomId(msg.roomId);
        const room = rooms.get(roomId);
        if (!room || room.hostScopeKey !== myScopeKey) {
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Only the Room Host can rename this room.',
          });
          return;
        }
        const nextName = sanitizeStr(msg.name, 60);
        if (!nextName) return;
        room.name = nextName;
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:close') {
        const roomId = normalizeRoomId(msg.roomId);
        const room = rooms.get(roomId);
        if (!room) return;
        if (room.hostScopeKey !== myScopeKey) {
          sendToSocket(ws, {
            type: 'room:error',
            error: 'Only the Room Host can close the entire room.',
          });
          return;
        }
        closeRoomEntirely(room, myScopeKey);
        return;
      }
    });

    ws.on('close', () => {
      const scopeKey = ws.scopeKey;
      if (!scopeKey) return;
      const set = onlineSockets.get(scopeKey);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          onlineSockets.delete(scopeKey);
          broadcastPresence(scopeKey, false);
          // 90s grace period before ending active calls or removing from Live Rooms so mobile/background tab throttling never drops active sessions
          const prevTimer = disconnectTimers.get(scopeKey);
          if (prevTimer) clearTimeout(prevTimer);
          const timer = setTimeout(() => {
            disconnectTimers.delete(scopeKey);
            if (isOnline(scopeKey)) return;
            endUserActiveCalls(scopeKey, 'disconnected');
            for (const room of rooms.values()) {
              if (room.participants.has(scopeKey)) {
                removeParticipantFromRoom(room, scopeKey);
              }
            }
          }, 90_000);
          disconnectTimers.set(scopeKey, timer);
        }
      }
    });
  });

  function broadcastToAll(payload: Record<string, unknown>) {
    const serialized = JSON.stringify(payload);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(serialized);
        } catch {
          // ignore closed sockets
        }
      }
    }
  }

  function getAllDirectoryMembers() {
    return Object.values(store.directory).map((entry) => ({
      scopeKey: entry.scopeKey,
      publicId: entry.publicId,
      uid: entry.uid,
      email: entry.email,
      displayName: entry.displayName,
      handle: entry.handle,
      avatarUrl: entry.avatarUrl,
      online: isOnline(entry.scopeKey),
      lastSeenAt: entry.lastSeenAt,
      friendCount: (store.friends[entry.scopeKey] || []).length,
    }));
  }

  function getMemberFriends(scopeKey: string): SocialUserProfile[] {
    const list = store.friends[scopeKey] || [];
    return list
      .map((friendKey) => store.directory[friendKey])
      .filter((e): e is StoredDirectoryEntry => Boolean(e))
      .map((e) => toPublicProfile(e, scopeKey));
  }

  function getMemberChatLogs(scopeKey: string) {
    const logs: Array<{
      threadKey: string;
      peerScopeKey: string;
      peerName: string;
      peerPublicId: string;
      messages: DirectMessage[];
    }> = [];
    for (const [tKey, msgs] of Object.entries(store.dms)) {
      const parts = tKey.split('::');
      if (parts.length !== 2) continue;
      if (parts[0] !== scopeKey && parts[1] !== scopeKey) continue;
      const peerKey = parts[0] === scopeKey ? parts[1] : parts[0];
      const peer = store.directory[peerKey];
      logs.push({
        threadKey: tKey,
        peerScopeKey: peerKey,
        peerName: peer?.displayName || peerKey,
        peerPublicId: peer?.publicId || peerKey,
        messages: msgs || [],
      });
    }
    logs.sort((a, b) => {
      const la = a.messages[a.messages.length - 1]?.createdAt || '';
      const lb = b.messages[b.messages.length - 1]?.createdAt || '';
      return lb.localeCompare(la);
    });
    return logs;
  }

  function getDirectoryEntry(scopeKey: string) {
    const entry = store.directory[scopeKey];
    if (!entry) return null;
    return {
      ...entry,
      online: isOnline(scopeKey),
    };
  }

  function setMemberEmail(scopeKey: string, email?: string) {
    if (!email) return;
    const entry = store.directory[scopeKey];
    if (entry && entry.email !== email) {
      entry.email = email;
      saveStore();
    }
  }

  function getAdminRooms(): AdminRoomMonitorEntry[] {
    const activeEntries: AdminRoomMonitorEntry[] = [];
    for (const room of rooms.values()) {
      const createdMs = Date.parse(room.createdAt);
      const durationSec = Number.isFinite(createdMs)
        ? Math.max(1, Math.round((Date.now() - createdMs) / 1000))
        : 0;
      const hostPart = room.participants.get(room.hostScopeKey);
      const hostDir = store.directory[room.hostScopeKey];
      activeEntries.push({
        roomId: room.roomId,
        name: room.name,
        status: 'active',
        createdAt: room.createdAt,
        durationSec,
        hostScopeKey: room.hostScopeKey,
        hostName: hostPart?.displayName || hostDir?.displayName || room.hostScopeKey,
        participantCount: room.participants.size,
        maxMembers: room.maxMembers,
        voiceEnabled: room.voiceEnabled,
        videoEnabled: room.videoEnabled,
        participants: Array.from(room.participants.values()),
        messages: room.messages.slice(-80),
        nowPlaying: room.nowPlaying,
      });
    }
    activeEntries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const activeIds = new Set(activeEntries.map((r) => r.roomId));
    const historyEntries = (store.roomHistory || []).filter((h) => !activeIds.has(h.roomId));
    return [...activeEntries, ...historyEntries];
  }

  function subscribeAdminRoomMonitor(ownerScopeKey: string, roomId: string): LiveRoomState | null {
    const cleanId = normalizeRoomId(roomId);
    const room = rooms.get(cleanId);
    if (!room) return null;
    // Unsubscribe from any previous monitored rooms first
    for (const r of rooms.values()) {
      r.monitorScopeKeys.delete(ownerScopeKey);
    }
    room.monitorScopeKeys.add(ownerScopeKey);
    return serializeRoomFor(room, room.hostScopeKey);
  }

  function unsubscribeAdminRoomMonitor(ownerScopeKey: string, roomId?: string) {
    if (roomId) {
      const room = rooms.get(normalizeRoomId(roomId));
      room?.monitorScopeKeys.delete(ownerScopeKey);
      return;
    }
    for (const r of rooms.values()) {
      r.monitorScopeKeys.delete(ownerScopeKey);
    }
  }

  function ownerJoinRoomAsHost(ownerCtx: SocialAccountContext, roomId: string): LiveRoomState | null {
    const cleanId = normalizeRoomId(roomId);
    const room = rooms.get(cleanId);
    if (!room) return null;

    // Remove covert monitor flag since owner is entering visibly as Host
    room.monitorScopeKeys.delete(ownerCtx.scopeKey);
    room.blockedScopeKeys.delete(ownerCtx.scopeKey);

    const ownerEntry = ensureDirectoryEntry(ownerCtx);
    const existing = room.participants.get(ownerCtx.scopeKey);
    if (existing) {
      existing.isHost = true;
      existing.canControlPlayback = true;
      existing.canSpeak = true;
      existing.hostMuted = false;
    } else {
      room.participants.set(ownerCtx.scopeKey, {
        scopeKey: ownerCtx.scopeKey,
        publicId: ownerEntry.publicId,
        displayName: ownerEntry.displayName || 'Owner',
        avatarUrl: ownerEntry.avatarUrl,
        isHost: true,
        micMuted: true,
        isSpeaking: false,
        canControlPlayback: true,
        canSpeak: true,
        handRaised: false,
        videoEnabled: false,
        screenSharing: false,
        joinedAt: new Date().toISOString(),
      });
    }

    // Grant owner full Host & DJ control privileges immediately
    room.hostScopeKey = ownerCtx.scopeKey;
    room.selectedDjScopeKeys.add(ownerCtx.scopeKey);
    room.selectedSpeakerScopeKeys.add(ownerCtx.scopeKey);

    broadcastRoomState(room);

    // Broadcast live toast notification to every participant in the room
    for (const pScope of room.participants.keys()) {
      sendToUser(pScope, {
        type: 'room:toast',
        roomId: room.roomId,
        message: 'Owner has joined this room',
      });
    }

    return serializeRoomFor(room, ownerCtx.scopeKey);
  }

  return {
    wss,
    sendToUser,
    broadcastToAll,
    getAllDirectoryMembers,
    getMemberFriends,
    getMemberChatLogs,
    getDirectoryEntry,
    setMemberEmail,
    getAdminRooms,
    subscribeAdminRoomMonitor,
    unsubscribeAdminRoomMonitor,
    ownerJoinRoomAsHost,
  };
}
