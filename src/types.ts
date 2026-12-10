export type NavTab = 'home' | 'explore' | 'chat' | 'artists' | 'library' | 'profile';

export type MoodId =
  | 'chill'
  | 'workout'
  | 'lofi'
  | 'party'
  | 'sad'
  | 'focus'
  | 'romantic'
  | 'roadtrip'
  | 'devotional'
  | 'monsoon'
  | 'retro'
  | 'latenight'
  | 'acoustic'
  | 'feelgood';

export type AudioPreset = 'studio' | 'vinyl' | 'bass' | 'vocal';

export interface Track {
  videoId: string;
  title: string;
  artist: string;
  channelId?: string;
  thumbnail: string;
  duration?: string;
  viewCount?: string;
  likeCount?: number;
  publishedAt?: string;
  mood?: string;
  genre?: string;
  language?: string;
  /** Present when track is a user-uploaded local audio file served by RECO Pro */
  audioUrl?: string;
  isUploaded?: boolean;
  fileSizeBytes?: number;
  /** Human-readable explanation when surfaced by listener personalization */
  matchReason?: string;
  /** Offline download fields stored in RECO Pro IndexedDB */
  offlineReady?: boolean;
  downloadedAt?: string;
  offlineAudioSize?: number;
  offlineFullAudio?: boolean;
  preferOfflineAudio?: boolean;
  /** Vocal-removed instrumental Cutout Music fields */
  isCutout?: boolean;
  sourceVideoId?: string;
  cutoutAt?: string;
  /** Listening history timestamp & local YYYY-MM-DD day bucket */
  playedAt?: string;
  playedDay?: string;
}

export interface CommentItem {
  id: string;
  videoId: string;
  author: string;
  handle: string;
  text: string;
  createdAt: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  tracks: Track[];
  createdAt: string;
}

export interface SongStatus {
  track: Track;
  startSec: number;
  endSec: number;
  label: string;
  setAt: string;
}

export interface ArtistSummary {
  id: string;
  name: string;
  genre: string;
  country: string;
  language: string;
  monthlyLabel: string;
  query: string;
  sampleVideoId: string;
  accentHex: string;
  /** High-resolution portrait URL resolved from YouTube Channel / Wikimedia */
  avatarUrl?: string;
}

export interface UserSettings {
  autoPlay: boolean;
  autoAdvance: boolean;
  defaultVolume: number;
  startMuted: boolean;
  theme: 'dark' | 'light';
  studioPro: boolean;
  dataSaver: boolean;
  audioPreset: AudioPreset;
}

export interface UserProfile {
  name: string;
  handle: string;
  bio: string;
  avatarUrl?: string;
  preferredMoods: MoodId[];
  preferredLanguages: string[];
}

export interface SharedTrackSignal {
  videoId: string;
  title: string;
  artist: string;
  genre?: string;
  language?: string;
  count: number;
  lastSharedAt: string;
}

export interface ArtistViewSignal {
  name: string;
  views: number;
  lastViewedAt: string;
}

export interface ListenerSignals {
  searchCounts: Record<string, number>;
  sharedTracks: SharedTrackSignal[];
  artistViews: Record<string, ArtistViewSignal>;
}

export type TimeOfDaySlot = 'morning' | 'noon' | 'afternoon' | 'evening' | 'night' | 'late_night';

export type TimeOfDayMode = 'auto' | TimeOfDaySlot;

export interface FeedPersonalizationConfig {
  enabled: boolean;
  searchWeight: number;
  likeWeight: number;
  shareWeight: number;
  saveWeight: number;
  artistViewWeight: number;
  discoveryRatio: number;
  boostedTerms: string[];
  timeOfDayEnabled: boolean;
  timeOfDayMode: TimeOfDayMode;
}

export interface AppStateData {
  likedTracks: Track[];
  savedTracks: Track[];
  downloadedTracks: Track[];
  uploadedTracks: Track[];
  cutoutTracks: Track[];
  history: Track[];
  playlists: Playlist[];
  songBioTracks: Track[];
  songStatus: SongStatus | null;
  followedArtists: ArtistSummary[];
  comments: Record<string, CommentItem[]>;
  profile: UserProfile;
  settings: UserSettings;
  signals: ListenerSignals;
  personalization: FeedPersonalizationConfig;
}

export interface FeedResponse {
  tracks: Track[];
  source: 'youtube_api' | 'youtube_live' | 'catalog';
  queryLabel: string;
  nextPageToken?: string;
  personalized?: boolean;
  timeOfDay?: TimeOfDaySlot;
  timeOfDayLabel?: string;
}

export interface AudioRecognitionResponse {
  recognized: boolean;
  songTitle?: string;
  artist?: string;
  language?: string;
  searchQuery?: string;
  confidence?: 'high' | 'medium' | 'low';
  notes?: string;
  tracks: Track[];
}

export interface ImageSongMatchResponse {
  sceneSummary: string;
  environment: string;
  mood: string;
  vibeKeywords: string[];
  suggestedCaption: string;
  songQueries: string[];
  tracks: Track[];
}

export interface AuthAccount {
  uid: string;
  accountId?: string;
  email: string;
  displayName: string;
  photoURL?: string;
  provider: 'google' | 'password';
  emailVerified: boolean;
}

export interface ArtistsResponse {
  artists: ArtistSummary[];
  hasMore: boolean;
  page: number;
  totalLoadedHint?: number;
}

/* ---------------- Chat, Friends, DMs, Voice Calls & Live Rooms ---------------- */

export interface SocialUserProfile {
  scopeKey: string;
  publicId: string;
  uid: string;
  accountId?: string;
  displayName: string;
  handle: string;
  avatarUrl: string;
  bio: string;
  online: boolean;
  lastSeenAt: string;
  songBioTracks: Track[];
  songStatus: SongStatus | null;
  followedArtists: ArtistSummary[];
  isFriend?: boolean;
}

export type CallMode = 'voice' | 'video';

export type CallHistoryOutcome =
  | 'completed'
  | 'declined'
  | 'missed'
  | 'cancelled'
  | 'disconnected';

export interface CallHistoryMeta {
  callId: string;
  mode: CallMode;
  outcome: CallHistoryOutcome;
  durationSec: number;
}

export interface DirectMessage {
  id: string;
  threadKey: string;
  fromScopeKey: string;
  toScopeKey: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAt: string;
  /** 'text' (default) or 'call' for permanently saved voice/video call logs */
  kind?: 'text' | 'call';
  callMeta?: CallHistoryMeta;
}

export interface VoiceCallSession {
  callId: string;
  peer: SocialUserProfile;
  /** All remote participants in the call (supports Add Call / multi-party sessions) */
  participants?: SocialUserProfile[];
  direction: 'outgoing' | 'incoming';
  mode: CallMode;
  status: 'ringing' | 'active';
  startedAt: number;
  isGroupInvite?: boolean;
  groupId?: string;
  groupName?: string;
}

export interface GroupChat {
  groupId: string;
  name: string;
  createdByScopeKey: string;
  memberScopeKeys: string[];
  members: SocialUserProfile[];
  createdAt: string;
  lastMessageAt?: string;
  lastMessagePreview?: string;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  senderScopeKey: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAt: string;
}

export type RoomPlaybackMode = 'host_only' | 'public' | 'selected';

export interface RoomParticipant {
  scopeKey: string;
  publicId: string;
  displayName: string;
  avatarUrl: string;
  isHost: boolean;
  micMuted: boolean;
  hostMuted?: boolean;
  isSpeaking: boolean;
  canControlPlayback: boolean;
  /** Whether the participant is permitted to unmute and speak under Host Selection Permission */
  canSpeak: boolean;
  /** Raise hand state for requesting speaking permission */
  handRaised?: boolean;
  handRaisedAt?: string;
  /** Live video camera & screen-share state inside the Live Room */
  videoEnabled?: boolean;
  screenSharing?: boolean;
  joinedAt: string;
}

export interface RoomQueueItem {
  id: string;
  track: Track;
  addedByScopeKey: string;
  addedByName: string;
  addedAt: string;
}

export interface RoomChatMessage {
  id: string;
  senderScopeKey: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  createdAt: string;
}

export interface RoomNowPlaying {
  track: Track;
  startedAtMs: number;
  positionSec?: number;
  updatedAtMs?: number;
  seekSeq?: number;
  paused: boolean;
  djScopeKey: string;
  djName: string;
}

export interface LiveRoomState {
  roomId: string;
  name: string;
  hostScopeKey: string;
  maxMembers: number;
  playbackMode: RoomPlaybackMode;
  selectedDjScopeKeys: string[];
  voiceEnabled: boolean;
  /** Default true: only Host and Host-selected speakers can unmute & speak */
  hostSelectionVoice: boolean;
  selectedSpeakerScopeKeys: string[];
  /** Enables video camera feeds and screen-sharing inside the Live Room */
  videoEnabled: boolean;
  smsEnabled: boolean;
  hasPassword: boolean;
  /** Only populated by the server for the Room Host */
  password?: string;
  participants: RoomParticipant[];
  activeDjScopeKey: string | null;
  nowPlaying: RoomNowPlaying | null;
  queue: RoomQueueItem[];
  masterVolume: number;
  messages: RoomChatMessage[];
  createdAt: string;
}

export interface RoomInviteNotification {
  inviteId: string;
  roomId: string;
  roomName: string;
  fromUser: SocialUserProfile;
  hasPassword: boolean;
  hostAuthorized: boolean;
  createdAt: string;
}

export interface CreateRoomPayload {
  name?: string;
  maxMembers: number;
  playbackMode: RoomPlaybackMode;
  voiceEnabled: boolean;
  hostSelectionVoice?: boolean;
  videoEnabled?: boolean;
  smsEnabled: boolean;
  hasPassword: boolean;
  password?: string;
}

export interface RoomCheckResponse {
  exists: boolean;
  hasPassword: boolean;
  roomName?: string;
  participantCount?: number;
  maxMembers?: number;
  isBlocked?: boolean;
  hostInvited?: boolean;
  code?: string;
}

/* ---------------- Admin Panel, Maintenance, Warnings & Helpline ---------------- */

export interface MaintenanceState {
  enabled: boolean;
  message: string;
  startedAt: string | null;
  endsAt: string | null;
}

export interface UserSuspensionRecord {
  scopeKey: string;
  publicId?: string;
  displayName?: string;
  reason: string;
  suspendedAt: string;
  /** ISO timestamp when suspension expires, or null for permanent suspension */
  untilAt: string | null;
  permanent: boolean;
  suspendedBy?: string;
}

export interface CustomUiButton {
  id: string;
  label: string;
  emoji?: string;
  placement: 'header' | 'floating' | 'home_feed' | 'profile';
  style: 'accent' | 'glass' | 'gold' | 'emerald' | 'violet';
  actionType: 'toast' | 'navigate_tab' | 'search_music' | 'open_helpline' | 'open_photo_matcher' | 'emoji_burst';
  actionValue: string;
  iconImageDataUrl?: string;
}

export interface CustomUiBanner {
  enabled: boolean;
  text: string;
  emoji?: string;
  tone: 'accent' | 'emerald' | 'amber' | 'violet' | 'obsidian';
  imageDataUrl?: string;
}

export interface CustomUiEmojiItem {
  emoji: string;
  label: string;
}

export interface CustomUiSticker {
  enabled: boolean;
  imageDataUrl: string;
  caption?: string;
  placement: 'floating_corner' | 'banner';
}

export interface CustomUiConfig {
  version: number;
  updatedAt: string | null;
  summary: string;
  accentColor?: string;
  brandLabel?: string;
  brandEmoji?: string;
  banner: CustomUiBanner;
  buttons: CustomUiButton[];
  reactionEmojis: CustomUiEmojiItem[];
  sticker: CustomUiSticker | null;
  navLabels?: Partial<Record<'home' | 'explore' | 'artists' | 'chat' | 'library' | 'profile', string>>;
}

export interface CustomUiChatMessage {
  id: string;
  role: 'admin' | 'ai';
  text: string;
  imageDataUrl?: string;
  createdAt: string;
  appliedSummary?: string;
}

export interface NoticeBoardState {
  id: string;
  enabled: boolean;
  title: string;
  text: string;
  imageDataUrl?: string;
  voiceDataUrl?: string;
  updatedAt: string | null;
  updatedBy?: string;
}

export interface AdminRoomMonitorEntry {
  roomId: string;
  name: string;
  status: 'active' | 'ended';
  createdAt: string;
  endedAt?: string;
  durationSec: number;
  hostScopeKey: string;
  hostName: string;
  participantCount: number;
  maxMembers: number;
  voiceEnabled: boolean;
  videoEnabled: boolean;
  participants: RoomParticipant[];
  messages: RoomChatMessage[];
  nowPlaying: RoomNowPlaying | null;
}

export interface SystemStatusResponse {
  isOwner: boolean;
  maintenance: MaintenanceState;
  suspension: UserSuspensionRecord | null;
  unreadWarnings: number;
  unreadHelpReplies: number;
  customUi?: CustomUiConfig;
  noticeBoard?: NoticeBoardState;
}

export interface AdminWarningMessage {
  id: string;
  targetScopeKey: string;
  targetName: string;
  targetPublicId?: string;
  text: string;
  createdAt: string;
  read: boolean;
  sentBy: string;
}

export interface HelpSmsMessage {
  id: string;
  threadScopeKey: string;
  from: 'user' | 'admin';
  senderName: string;
  text: string;
  createdAt: string;
}

export interface HelpSmsThread {
  scopeKey: string;
  publicId: string;
  displayName: string;
  handle: string;
  avatarUrl: string;
  online: boolean;
  suspended: boolean;
  messages: HelpSmsMessage[];
  lastMessageAt: string;
  unreadForAdmin: number;
  unreadForUser: number;
}

export interface AdminManagedSong {
  /** Numeric short ID (e.g. 101, 102, 103...) for quick AI chat commands */
  songId: number;
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  duration?: string;
  mood?: string;
  genre?: string;
  language?: string;
  audioUrl?: string;
  source: 'catalog' | 'admin_upload';
  status: 'active' | 'blocked' | 'deleted';
  blockedReason?: string;
  blockedUntil?: string | null;
  blockedAt?: string;
}

export interface AdminMemberEntry {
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
  warningCount: number;
  suspension: UserSuspensionRecord | null;
}

export interface AdminMemberChatLog {
  threadKey: string;
  peerScopeKey: string;
  peerName: string;
  peerPublicId: string;
  messages: DirectMessage[];
}

export interface AdminAiCommandResult {
  reply: string;
  action?: string;
  executed: boolean;
  refreshSongs?: boolean;
  refreshMembers?: boolean;
  refreshMaintenance?: boolean;
}
