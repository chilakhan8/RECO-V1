import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Copy,
  Headphones,
  KeyRound,
  Loader2,
  MessageCircle,
  Phone,
  PlusCircle,
  Radio,
  Search,
  User,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { fetchSocialUserProfileApi, searchFriendsApi } from '../lib/api';
import { formatLastSeen, getCachedUserProfile } from '../lib/clientCache';
import type {
  CallMode,
  DirectMessage,
  GroupChat,
  GroupMessage,
  LiveRoomState,
  RoomInviteNotification,
  SocialUserProfile,
  TimeOfDaySlot,
  Track,
} from '../types';
import { DirectMessageView } from './DirectMessageView';
import { FriendProfileView } from './FriendProfileView';
import { GroupChatModal } from './GroupChatModal';
import { GroupChatView } from './GroupChatView';
import { LiveRoomView, type RoomWebRtcSignalEvent } from './LiveRoomView';
import { CreateRoomModal, JoinRoomModal } from './RoomModals';
import { OwnerSupportHelplineModal, WarningManagementModal } from './SystemStatusOverlays';

interface ChatSectionProps {
  myScopeKey: string;
  myPublicId: string;
  mySecondaryId?: string;
  myAvatarUrl: string;
  defaultVolume: number;
  activeTimeOfDay?: TimeOfDaySlot;
  friends: SocialUserProfile[];
  friendsLoading: boolean;
  dmThreads: Record<string, DirectMessage[]>;
  dmLoadingPeer: string | null;
  groups?: GroupChat[];
  groupMessages?: Record<string, GroupMessage[]>;
  activeRoom: LiveRoomState | null;
  hasActiveCall?: boolean;
  roomInvites: RoomInviteNotification[];
  onRefreshFriends: () => Promise<void>;
  onToggleFriend: (targetScopeKey: string, action: 'add' | 'remove') => Promise<boolean>;
  onLoadDmThread: (peerScopeKey: string) => Promise<void>;
  onSendDm: (peerScopeKey: string, text: string) => Promise<void>;
  onCreateGroup?: (name: string, memberScopeKeys: string[]) => Promise<GroupChat | null>;
  onLoadGroupMessages?: (groupId: string) => Promise<void>;
  onSendGroupMessage?: (groupId: string, text: string) => Promise<void>;
  onStartGroupCall?: (group: GroupChat, mode: CallMode) => void;
  onStartVoiceCall: (peer: SocialUserProfile) => void;
  onStartVideoCall: (peer: SocialUserProfile) => void;
  onEnterRoom: (room: LiveRoomState) => void;
  onExitRoom: () => Promise<void>;
  onCloseRoom: () => Promise<void>;
  onSendRoomInvite: (roomId: string, targetScopeKey: string) => Promise<boolean>;
  onAcceptRoomInvite: (
    invite: RoomInviteNotification
  ) => Promise<{ joined: boolean; needsPassword?: boolean; roomId?: string }>;
  onDismissRoomInvite: (inviteId: string) => void;
  onRoomPlayNow: (roomId: string, track: Track) => void;
  onRoomQueueTrack: (roomId: string, track: Track) => void;
  onRoomTogglePlayback: (roomId: string) => void;
  onRoomSeekTrack: (roomId: string, positionSec: number, durationSec?: number) => void;
  onRoomNextTrack: (roomId: string) => void;
  onRoomChangeVolume: (roomId: string, volume: number) => void;
  onRoomSendSms: (roomId: string, text: string) => void;
  onRoomRename?: (roomId: string, name: string) => void;
  onRoomUpdateMicState: (roomId: string, micMuted: boolean, isSpeaking: boolean) => void;
  onRoomRaiseHand: (roomId: string, raised: boolean) => void;
  onRoomToggleSpeakerPermission: (roomId: string, targetScopeKey: string, allowed?: boolean) => void;
  onRoomToggleVoiceSelectionMode: (roomId: string, hostSelectionVoice: boolean) => void;
  onRoomUpdateMediaState: (
    roomId: string,
    media: { videoEnabled?: boolean; screenSharing?: boolean }
  ) => void;
  onRoomSendSignal: (roomId: string, toScopeKey: string, signal: unknown) => void;
  onRegisterRoomSignalListener: (fn: ((ev: RoomWebRtcSignalEvent) => void) | null) => void;
  onRoomToggleDjPermission: (roomId: string, targetScopeKey: string) => void;
  onRoomHostMuteUser: (roomId: string, targetScopeKey: string, muted: boolean) => void;
  onRoomKickUser: (roomId: string, targetScopeKey: string) => void;
  onRoomBlockUser: (roomId: string, targetScopeKey: string) => void;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, title: string) => void;
  onSelectArtist: (artistName: string) => void;
  onPauseOtherPlayback: () => void;
  onNotify: (msg: string) => void;
  unreadWarnings?: number;
  unreadHelpReplies?: number;
  warningNonce?: number;
  helpNonce?: number;
  onRefreshSystemStatus?: () => void;
  hasBottomMiniPlayer?: boolean;
  playbackBlocked?: boolean;
}

export function ChatSection({
  myScopeKey,
  myPublicId,
  mySecondaryId,
  myAvatarUrl,
  defaultVolume,
  activeTimeOfDay,
  friends,
  friendsLoading,
  dmThreads,
  dmLoadingPeer,
  groups = [],
  groupMessages = {},
  activeRoom,
  hasActiveCall = false,
  playbackBlocked = false,
  roomInvites,
  onToggleFriend,
  onLoadDmThread,
  onSendDm,
  onCreateGroup,
  onLoadGroupMessages,
  onSendGroupMessage,
  onStartGroupCall,
  onStartVoiceCall,
  onStartVideoCall,
  onEnterRoom,
  onExitRoom,
  onCloseRoom,
  onSendRoomInvite,
  onAcceptRoomInvite,
  onDismissRoomInvite,
  onRoomPlayNow,
  onRoomQueueTrack,
  onRoomTogglePlayback,
  onRoomSeekTrack,
  onRoomNextTrack,
  onRoomChangeVolume,
  onRoomSendSms,
  onRoomRename,
  onRoomUpdateMicState,
  onRoomRaiseHand,
  onRoomToggleSpeakerPermission,
  onRoomToggleVoiceSelectionMode,
  onRoomUpdateMediaState,
  onRoomSendSignal,
  onRegisterRoomSignalListener,
  onRoomToggleDjPermission,
  onRoomHostMuteUser,
  onRoomKickUser,
  onRoomBlockUser,
  onPlayTrackInFeed,
  onSelectArtist,
  onPauseOtherPlayback,
  onNotify,
  unreadWarnings = 0,
  unreadHelpReplies = 0,
  warningNonce = 0,
  helpNonce = 0,
  onRefreshSystemStatus,
  hasBottomMiniPlayer = false,
}: ChatSectionProps) {
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [createGroupModalOpen, setCreateGroupModalOpen] = useState(false);
  const [joinInitialRoomId, setJoinInitialRoomId] = useState<string | undefined>(undefined);
  const [roomMinimized, setRoomMinimized] = useState(false);
  const [warningModalOpen, setWarningModalOpen] = useState(false);
  const [helplineModalOpen, setHelplineModalOpen] = useState(false);

  // Navigation sub-views within Chat tab (persistent GlobalHeader + BottomNav remain visible)
  const [activeDmPeer, setActiveDmPeer] = useState<SocialUserProfile | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [viewingProfile, setViewingProfile] = useState<SocialUserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const activeGroup = activeGroupId ? groups.find((g) => g.groupId === activeGroupId) || null : null;

  // Search Friend state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SocialUserProfile[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [copiedOwnId, setCopiedOwnId] = useState(false);

  // Keep activeDmPeer and viewingProfile presence, lastSeenAt & friendship synchronized with live friends list
  useEffect(() => {
    if (activeDmPeer) {
      const updated = friends.find((f) => f.scopeKey === activeDmPeer.scopeKey);
      if (
        updated &&
        (updated.online !== activeDmPeer.online ||
          updated.lastSeenAt !== activeDmPeer.lastSeenAt ||
          updated.isFriend !== activeDmPeer.isFriend)
      ) {
        setActiveDmPeer((prev) =>
          prev
            ? { ...prev, online: updated.online, lastSeenAt: updated.lastSeenAt, isFriend: true }
            : null
        );
      }
    }
    if (viewingProfile) {
      const updated = friends.find((f) => f.scopeKey === viewingProfile.scopeKey);
      if (
        updated &&
        (updated.online !== viewingProfile.online ||
          updated.lastSeenAt !== viewingProfile.lastSeenAt ||
          !viewingProfile.isFriend)
      ) {
        setViewingProfile((prev) =>
          prev
            ? { ...prev, online: updated.online, lastSeenAt: updated.lastSeenAt, isFriend: true }
            : null
        );
      }
    }
  }, [friends, activeDmPeer, viewingProfile]);

  // Reset minimized state whenever a new room is entered or exited
  useEffect(() => {
    if (!activeRoom) {
      setRoomMinimized(false);
    }
  }, [activeRoom?.roomId]);

  // Debounced dynamic Search Friend query
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    let active = true;
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      searchFriendsApi(q)
        .then((res) => {
          if (active) setSearchResults(res.users);
        })
        .catch(() => {
          if (active) setSearchResults([]);
        })
        .finally(() => {
          if (active) setSearchLoading(false);
        });
    }, 220);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  const handleOpenProfile = async (scopeKey: string, fallback?: SocialUserProfile) => {
    const cached = getCachedUserProfile(scopeKey, true);
    if (cached?.value) {
      setViewingProfile(cached.value);
    } else if (fallback) {
      setViewingProfile(fallback);
    }
    setActiveDmPeer(null);
    if (activeRoom) setRoomMinimized(true);
    setProfileLoading(!cached?.value);
    try {
      const res = await fetchSocialUserProfileApi(scopeKey, true);
      setViewingProfile(res.profile);
    } catch {
      if (!fallback && !cached?.value) {
        onNotify('Could not load user profile.');
      }
    } finally {
      setProfileLoading(false);
    }
  };

  const handleOpenDm = (peer: SocialUserProfile) => {
    setViewingProfile(null);
    setActiveGroupId(null);
    if (activeRoom) setRoomMinimized(true);
    setActiveDmPeer(peer);
    void onLoadDmThread(peer.scopeKey);
  };

  const handleOpenGroup = (group: GroupChat) => {
    setViewingProfile(null);
    setActiveDmPeer(null);
    if (activeRoom) setRoomMinimized(true);
    setActiveGroupId(group.groupId);
    if (onLoadGroupMessages) {
      void onLoadGroupMessages(group.groupId);
    }
  };

  const handleToggleFriendLocal = async (targetScopeKey: string, action: 'add' | 'remove') => {
    const isFriendNow = await onToggleFriend(targetScopeKey, action);
    setSearchResults((prev) =>
      prev.map((u) => (u.scopeKey === targetScopeKey ? { ...u, isFriend: isFriendNow } : u))
    );
    setViewingProfile((prev) =>
      prev && prev.scopeKey === targetScopeKey ? { ...prev, isFriend: isFriendNow } : prev
    );
    setActiveDmPeer((prev) =>
      prev && prev.scopeKey === targetScopeKey ? { ...prev, isFriend: isFriendNow } : prev
    );
  };

  const handleCopyOwnId = async () => {
    try {
      await navigator.clipboard.writeText(myPublicId);
      setCopiedOwnId(true);
      onNotify(`Copied your ID: ${myPublicId}`);
      window.setTimeout(() => setCopiedOwnId(false), 1800);
    } catch {
      onNotify(`Your ID: ${myPublicId}`);
    }
  };

  const showingLiveRoom = Boolean(
    activeRoom && !roomMinimized && !activeDmPeer && !activeGroup && !viewingProfile
  );

  const handleAcceptInviteClick = async (invite: RoomInviteNotification) => {
    const res = await onAcceptRoomInvite(invite);
    if (res.needsPassword && res.roomId) {
      setJoinInitialRoomId(res.roomId);
      setJoinModalOpen(true);
    } else if (res.joined) {
      setRoomMinimized(false);
    }
  };

  /* ---------------- Persistent Layout (LiveRoomView stays mounted when minimized so audio/voice/video never drop!) ---------------- */
  return (
    <>
      {activeRoom && !playbackBlocked && (
        <div className={showingLiveRoom ? '' : 'hidden'}>
          <LiveRoomView
            room={activeRoom}
            friends={friends}
            myScopeKey={myScopeKey}
            myAvatarUrl={myAvatarUrl}
            activeTimeOfDay={activeTimeOfDay}
            onExitRoom={() => void onExitRoom()}
            onCloseRoom={() => void onCloseRoom()}
            onPlayNow={onRoomPlayNow}
            onQueueTrack={onRoomQueueTrack}
            onTogglePlayback={onRoomTogglePlayback}
            onSeekTrack={onRoomSeekTrack}
            onNextTrack={onRoomNextTrack}
            onChangeVolume={onRoomChangeVolume}
            onSendRoomSms={onRoomSendSms}
            onRenameRoom={onRoomRename}
            onUpdateMicState={onRoomUpdateMicState}
            onRaiseHand={onRoomRaiseHand}
            onToggleSpeakerPermission={onRoomToggleSpeakerPermission}
            onToggleVoiceSelectionMode={onRoomToggleVoiceSelectionMode}
            onUpdateMediaState={onRoomUpdateMediaState}
            onSendRoomSignal={onRoomSendSignal}
            onRegisterSignalListener={onRegisterRoomSignalListener}
            onToggleDjPermission={onRoomToggleDjPermission}
            onHostMuteUser={onRoomHostMuteUser}
            onSendRoomInvite={onSendRoomInvite}
            onKickUser={onRoomKickUser}
            onBlockUser={onRoomBlockUser}
            onViewParticipantProfile={(scopeKey) => void handleOpenProfile(scopeKey)}
            onPauseFeedPlayback={onPauseOtherPlayback}
            onNotify={onNotify}
          />
        </div>
      )}

      {!showingLiveRoom && activeGroup && (
        <GroupChatView
          group={activeGroup}
          myScopeKey={myScopeKey}
          messages={groupMessages[activeGroup.groupId] || []}
          onBack={() => setActiveGroupId(null)}
          onLoadMessages={onLoadGroupMessages || (async () => {})}
          onSendMessage={onSendGroupMessage || (async () => {})}
          onStartGroupCall={onStartGroupCall || (() => {})}
          hasBottomMiniPlayer={hasBottomMiniPlayer}
        />
      )}

      {!showingLiveRoom && !activeGroup && activeDmPeer && (
        <DirectMessageView
          myScopeKey={myScopeKey}
          myAvatarUrl={myAvatarUrl}
          peer={activeDmPeer}
          messages={dmThreads[activeDmPeer.scopeKey] || []}
          loading={dmLoadingPeer === activeDmPeer.scopeKey}
          onBack={() => setActiveDmPeer(null)}
          onViewProfile={(peer) => void handleOpenProfile(peer.scopeKey, peer)}
          onSendMessage={onSendDm}
          onStartVoiceCall={onStartVoiceCall}
          onStartVideoCall={onStartVideoCall}
          hasBottomMiniPlayer={hasBottomMiniPlayer}
        />
      )}

      {!showingLiveRoom && !activeGroup && !activeDmPeer && viewingProfile && (
        <div className={`relative ${hasBottomMiniPlayer ? 'pb-24' : ''}`}>
          {profileLoading && (
            <div className="fixed top-16 right-4 z-30 px-3 py-1.5 rounded-full bg-black/75 text-white text-xs inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Syncing…</span>
            </div>
          )}
          <FriendProfileView
            user={viewingProfile}
            defaultVolume={defaultVolume}
            suspendStatusPlayback={Boolean(hasActiveCall || activeRoom || playbackBlocked)}
            onBack={() => setViewingProfile(null)}
            onToggleFriend={handleToggleFriendLocal}
            onOpenDm={handleOpenDm}
            onStartVoiceCall={onStartVoiceCall}
            onStartVideoCall={onStartVideoCall}
            onPlayTrackInFeed={onPlayTrackInFeed}
            onSelectArtist={onSelectArtist}
            onPauseOtherPlayback={onPauseOtherPlayback}
            onNotify={onNotify}
          />
        </div>
      )}

      {!showingLiveRoom && !activeGroup && !activeDmPeer && !viewingProfile && (
    <div
      className={`max-w-3xl mx-auto px-4 sm:px-6 pt-4 space-y-5 ${
        hasBottomMiniPlayer ? 'pb-36' : 'pb-12'
      }`}
    >
      {/* Return to Active Live Room Banner (if minimized) */}
      {activeRoom && (
        <button
          type="button"
          onClick={() => setRoomMinimized(false)}
          className="w-full p-3.5 rounded-2xl bg-gradient-to-r from-[#FF3B5C] to-[#A855F7] text-white flex items-center justify-between gap-3 shadow-lg"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Radio className="w-5 h-5 shrink-0 animate-pulse" />
            <div className="min-w-0 text-left">
              <p className="text-sm font-bold truncate">
                Live in {activeRoom.name} (#{activeRoom.roomId})
              </p>
              <p className="text-xs text-white/85 truncate">
                Tap to return · {activeRoom.participants.length} listening now
              </p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-xl bg-white/20 text-xs font-bold shrink-0">
            Open Room
          </span>
        </button>
      )}

      {/* Incoming Live Room Invites */}
      {roomInvites.length > 0 && (
        <section className="rounded-2xl bg-gradient-to-r from-[#FF3B5C]/[0.09] to-[#A855F7]/[0.1] border border-[#FF3B5C]/25 p-4 space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-[#FF3B5C]">
            Live Room Invites ({roomInvites.length})
          </p>
          <div className="space-y-2">
            {roomInvites.map((inv) => (
              <div
                key={inv.inviteId}
                className="p-3 rounded-xl bg-white dark:bg-[#141418] border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={inv.fromUser.avatarUrl}
                    alt={inv.fromUser.displayName}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#111114] dark:text-white truncate">
                      {inv.roomName}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      From {inv.fromUser.displayName} · ID #{inv.roomId}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleAcceptInviteClick(inv)}
                    className="h-9 px-3.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold transition-colors"
                  >
                    Join
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismissRoomInvite(inv.inviteId)}
                    aria-label="Dismiss invite"
                    className="w-9 h-9 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-zinc-500 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Top Action Bar: Create Room & Join Room */}
      <section className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white">
              Chat &amp; Live Rooms
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Listen together in live rooms or connect directly with friends
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyOwnId()}
            title="Share your unique ID so friends can find you"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-xs transition-colors"
          >
            <span className="text-zinc-500 dark:text-zinc-400 font-medium">Your ID:</span>
            <span className="font-mono font-bold text-[#111114] dark:text-white">
              {myPublicId}
            </span>
            {copiedOwnId ? (
              <Check className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-zinc-400" />
            )}
          </button>
        </div>

        {mySecondaryId && mySecondaryId !== myPublicId && (
          <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            Account UID: {mySecondaryId}
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white font-display text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2 shadow-md shadow-[#FF3B5C]/20 transition-colors"
          >
            <PlusCircle className="w-5 h-5" />
            <span>Create Room</span>
          </button>

          <button
            type="button"
            onClick={() => setJoinModalOpen(true)}
            className="min-h-[48px] px-4 py-3 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] hover:opacity-90 font-display text-sm sm:text-base font-bold inline-flex items-center justify-center gap-2 transition-opacity"
          >
            <KeyRound className="w-5 h-5" />
            <span>Join Room</span>
          </button>
        </div>
      </section>

      {/* Official Threads: Warning Management & Owner Support Helpline */}
      <section className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] divide-y divide-black/[0.06] dark:divide-white/[0.06] overflow-hidden">
        <button
          type="button"
          onClick={() => setWarningModalOpen(true)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                  Warning Management
                </p>
                {unreadWarnings > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-black text-[10px] font-bold tabular-nums">
                    {unreadWarnings}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Official account notices and moderation warnings
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => setHelplineModalOpen(true)}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors text-left"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#FF3B5C]/15 text-[#FF3B5C] flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                  Owner Support Helpline
                </p>
                {unreadHelpReplies > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-[#FF3B5C] text-white text-[10px] font-bold tabular-nums">
                    {unreadHelpReplies}
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                Text-only direct help SMS &amp; account support
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
        </button>
      </section>

      {/* Search & Discovery: "Search Friend" Input + Create Group Button */}
      <section className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="search-friend-input"
            className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400"
          >
            Search Friend
          </label>
          {onCreateGroup && (
            <button
              type="button"
              onClick={() => setCreateGroupModalOpen(true)}
              className="min-h-[36px] px-3 rounded-xl bg-[#FF3B5C]/12 hover:bg-[#FF3B5C] text-[#FF3B5C] hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Create Group</span>
            </button>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="search-friend-input"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Friend by Guest ID, Gmail UID, or name..."
            className="w-full h-11 pl-10 pr-9 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.09] text-sm text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchResults([]);
              }}
              aria-label="Clear friend search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {searchQuery.trim().length >= 2 && (
          <div className="pt-1 space-y-2">
            {searchLoading ? (
              <div className="py-5 flex items-center justify-center gap-2 text-xs text-zinc-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#FF3B5C]" />
                <span>Searching users…</span>
              </div>
            ) : searchResults.length === 0 ? (
              <p className="py-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No matching user found for &ldquo;{searchQuery.trim()}&rdquo;.
              </p>
            ) : (
              searchResults.map((u) => (
                <div
                  key={u.scopeKey}
                  className="p-3 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => void handleOpenProfile(u.scopeKey, u)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <span className="relative shrink-0">
                      <img
                        src={u.avatarUrl}
                        alt={u.displayName}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
                      />
                      {u.online && (
                        <span
                          aria-label="Online"
                          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#141418]"
                        />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111114] dark:text-white truncate">
                        {u.displayName}
                      </p>
                      <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                        ID: {u.publicId}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!u.isFriend ? (
                      <button
                        type="button"
                        onClick={() => void handleToggleFriendLocal(u.scopeKey, 'add')}
                        className="h-9 px-3 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleOpenDm(u)}
                        className="h-9 px-3 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Chat</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleOpenProfile(u.scopeKey, u)}
                      aria-label={`View ${u.displayName}'s profile`}
                      className="w-9 h-9 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-zinc-700 dark:text-zinc-200 flex items-center justify-center"
                    >
                      <User className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </section>

      {/* User Connection List: "Your Friends & Groups" */}
      <section className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#FF3B5C]" />
            <h2 className="font-display text-base font-bold text-[#111114] dark:text-white">
              Your Friends &amp; Groups
            </h2>
            <span className="text-xs font-mono tabular-nums text-zinc-500">
              ({friends.length + groups.length})
            </span>
          </div>
          {friendsLoading && <Loader2 className="w-4 h-4 animate-spin text-[#FF3B5C]" />}
        </div>

        {friends.length === 0 && groups.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[#111114] dark:text-white">
              No friends or groups added yet
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto">
              Use the &ldquo;Search Friend&rdquo; bar above with a friend&apos;s Guest ID or Gmail
              UID to view their profile, chat 1-on-1, start a group, or invite them to a Live Room.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {/* Group Chats rendered directly within the regular Friends List */}
            {groups.map((group) => {
              const onlineMembers = group.members.filter((m) => m.online).length;
              return (
                <div
                  key={group.groupId}
                  className="p-3 rounded-xl bg-gradient-to-r from-[#FF3B5C]/[0.05] to-indigo-500/[0.05] hover:from-[#FF3B5C]/[0.09] hover:to-indigo-500/[0.09] border border-[#FF3B5C]/20 flex items-center justify-between gap-3 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => handleOpenGroup(group)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <span className="relative w-12 h-12 rounded-2xl bg-gradient-to-br from-[#FF3B5C] to-indigo-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                      <Users className="w-5 h-5" />
                      {onlineMembers > 0 && (
                        <span
                          aria-label={`${onlineMembers} online`}
                          className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#141418]"
                        />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-bold text-[#111114] dark:text-white truncate">
                          {group.name}
                        </p>
                        <span className="px-1.5 py-0.5 rounded bg-[#FF3B5C]/15 text-[#FF3B5C] text-[10px] font-bold uppercase shrink-0">
                          Group · {group.members.length}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                        {group.lastMessagePreview || `${onlineMembers} online · Tap to chat`}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {onStartGroupCall && (
                      <>
                        <button
                          type="button"
                          onClick={() => onStartGroupCall(group, 'voice')}
                          aria-label={`Voice call ${group.name}`}
                          title="Group Voice Call"
                          className="w-9 h-9 rounded-xl bg-emerald-500/15 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white flex items-center justify-center transition-colors"
                        >
                          <Phone className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onStartGroupCall(group, 'video')}
                          aria-label={`Video call ${group.name}`}
                          title="Group Video Call"
                          className="w-9 h-9 rounded-xl bg-indigo-500/15 hover:bg-indigo-500 text-indigo-600 dark:text-indigo-400 hover:text-white flex items-center justify-center transition-colors"
                        >
                          <Video className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenGroup(group)}
                      aria-label={`Open ${group.name} chat`}
                      title="Open Group Chat"
                      className="w-9 h-9 rounded-xl bg-[#FF3B5C]/12 hover:bg-[#FF3B5C] text-[#FF3B5C] hover:text-white flex items-center justify-center transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}

            {friends.map((friend) => (
              <div
                key={friend.scopeKey}
                className="p-3 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] border border-black/[0.05] dark:border-white/[0.06] flex items-center justify-between gap-3 transition-colors"
              >
                {/* Clicking Friend routes to 1-on-1 SMS Messaging */}
                <button
                  type="button"
                  onClick={() => handleOpenDm(friend)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <span className="relative shrink-0">
                    <img
                      src={friend.avatarUrl}
                      alt={friend.displayName}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/15"
                    />
                    {/* Solid green online indicator ONLY when online; completely hidden when offline */}
                    {friend.online && (
                      <span
                        aria-label="Online"
                        className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#141418]"
                      />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-[#111114] dark:text-white truncate">
                      {friend.displayName}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {friend.songStatus
                        ? `Status: ${friend.songStatus.track.title}`
                        : friend.online
                          ? 'Online'
                          : formatLastSeen(friend.lastSeenAt)}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {friend.online && (
                    <button
                      type="button"
                      onClick={() => onStartVoiceCall(friend)}
                      aria-label={`Voice call ${friend.displayName}`}
                      title="Direct Voice Call"
                      className="w-9 h-9 rounded-xl bg-emerald-500/15 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white flex items-center justify-center transition-colors"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleOpenDm(friend)}
                    aria-label={`Message ${friend.displayName}`}
                    title="1-on-1 Message"
                    className="w-9 h-9 rounded-xl bg-[#FF3B5C]/12 hover:bg-[#FF3B5C] text-[#FF3B5C] hover:text-white flex items-center justify-center transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleOpenProfile(friend.scopeKey, friend)}
                    aria-label={`View ${friend.displayName}'s profile bio`}
                    title="View Profile & Song Bio"
                    className="w-9 h-9 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] hover:bg-black/[0.12] dark:hover:bg-white/[0.15] text-zinc-700 dark:text-zinc-200 flex items-center justify-center transition-colors"
                  >
                    <User className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modals */}
      <CreateRoomModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onRoomCreated={(room) => {
          setRoomMinimized(false);
          onEnterRoom(room);
          onNotify(`Live Room #${room.roomId} started`);
        }}
      />

      <JoinRoomModal
        open={joinModalOpen}
        initialRoomId={joinInitialRoomId}
        onClose={() => {
          setJoinModalOpen(false);
          setJoinInitialRoomId(undefined);
        }}
        onRoomJoined={(room) => {
          setRoomMinimized(false);
          setJoinInitialRoomId(undefined);
          onEnterRoom(room);
          onNotify(`Joined Live Room #${room.roomId}`);
        }}
      />

      <WarningManagementModal
        open={warningModalOpen}
        warningNonce={warningNonce}
        onClose={() => setWarningModalOpen(false)}
        onWarningsRead={onRefreshSystemStatus}
      />

      {onCreateGroup && (
        <GroupChatModal
          open={createGroupModalOpen}
          friends={friends}
          onClose={() => setCreateGroupModalOpen(false)}
          onCreateGroup={onCreateGroup}
          onCreated={(group) => handleOpenGroup(group)}
        />
      )}

      <OwnerSupportHelplineModal
        open={helplineModalOpen}
        helpNonce={helpNonce}
        onClose={() => setHelplineModalOpen(false)}
        onMessagesRead={onRefreshSystemStatus}
        onNotify={onNotify}
      />
    </div>
      )}
    </>
  );
}
