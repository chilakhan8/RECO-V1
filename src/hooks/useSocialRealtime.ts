import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkLiveRoomApi,
  closeLiveRoomApi,
  createGroupApi,
  fetchDirectMessagesApi,
  fetchFriendsApi,
  fetchGroupMessagesApi,
  fetchGroupsApi,
  fetchLiveRoomStateApi,
  fetchSystemStatusApi,
  getWsAuthCredentials,
  joinLiveRoomApi,
  leaveLiveRoomApi,
  restoreSocialDataApi,
  sendDirectMessageApi,
  sendGroupMessageApi,
  sendRoomInviteApi,
  syncSocialProfileApi,
  toggleFriendApi,
} from '../lib/api';
import { backgroundKeepAlive } from '../lib/backgroundKeepAlive';
import {
  getCachedFriendsList,
  patchCachedUserPresence,
  setCachedFriendsList,
  setCachedRoomState,
} from '../lib/clientCache';
import {
  clearFriendRemovedInVault,
  getRemovedFriendKeys,
  loadVaultDmThreads,
  loadVaultFriends,
  markFriendRemovedInVault,
  mergeDmMessages,
  mergeFriendLists,
  saveVaultDmThread,
  saveVaultDmThreads,
  saveVaultFriends,
} from '../lib/durableVault';
import {
  auth,
  backupChatMessagesToFirestore,
  loadChatMessagesFromFirestore,
  loadFriendsFromFirestore,
  removeFriendFromFirestore,
  syncFriendsToFirestore,
} from '../lib/firebase';
import type { RoomWebRtcSignalEvent } from '../components/LiveRoomView';
import type {
  ArtistSummary,
  CallMode,
  CustomUiConfig,
  DirectMessage,
  GroupChat,
  GroupMessage,
  LiveRoomState,
  MaintenanceState,
  NoticeBoardState,
  RoomInviteNotification,
  SocialUserProfile,
  SongStatus,
  SystemStatusResponse,
  Track,
  UserProfile,
  UserSuspensionRecord,
  VoiceCallSession,
} from '../types';

interface UseSocialRealtimeParams {
  enabled: boolean;
  scopeKey: string;
  publicId: string;
  accountId?: string;
  profile: UserProfile;
  avatarUrl: string;
  songBioTracks: Track[];
  songStatus: SongStatus | null;
  followedArtists: ArtistSummary[];
  onPauseFeedPlayback: () => void;
  onNotify: (msg: string) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function useSocialRealtime({
  enabled,
  scopeKey,
  publicId,
  accountId,
  profile,
  avatarUrl,
  songBioTracks,
  songStatus,
  followedArtists,
  onPauseFeedPlayback,
  onNotify,
}: UseSocialRealtimeParams) {
  const [friends, setFriends] = useState<SocialUserProfile[]>(() => {
    const cached = getCachedFriendsList(true)?.value ?? [];
    const vaulted = scopeKey ? loadVaultFriends(scopeKey) : [];
    const removed = scopeKey ? getRemovedFriendKeys(scopeKey) : undefined;
    return mergeFriendLists(cached, vaulted, removed);
  });
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [dmThreads, setDmThreads] = useState<Record<string, DirectMessage[]>>(() =>
    scopeKey ? loadVaultDmThreads(scopeKey) : {}
  );
  const [dmLoadingPeer, setDmLoadingPeer] = useState<string | null>(null);
  const [groups, setGroups] = useState<GroupChat[]>([]);
  const [groupMessages, setGroupMessages] = useState<Record<string, GroupMessage[]>>({});
  const [activeRoom, setActiveRoom] = useState<LiveRoomState | null>(null);
  const [monitoredRoom, setMonitoredRoom] = useState<LiveRoomState | null>(null);
  const [roomInvites, setRoomInvites] = useState<RoomInviteNotification[]>([]);

  // Pending group call context so extra members get invited as soon as call:ringing arrives
  const pendingGroupCallRef = useRef<{
    groupId: string;
    groupName: string;
    extraScopeKeys: string[];
  } | null>(null);

  // Persistent Voice & Video Call state (decoupled from navigation, multi-party + call waiting)
  const [voiceCall, setVoiceCall] = useState<VoiceCallSession | null>(null);
  const [waitingCall, setWaitingCall] = useState<VoiceCallSession | null>(null);
  const [callMicMuted, setCallMicMuted] = useState(false);
  const [callCameraOff, setCallCameraOff] = useState(false);
  const [callFacingMode, setCallFacingMode] = useState<'user' | 'environment'>('user');
  const [callScreenSharing, setCallScreenSharing] = useState(false);
  const [callMinimized, setCallMinimized] = useState(false);
  const [callLocalStream, setCallLocalStream] = useState<MediaStream | null>(null);
  const [callRemoteStream, setCallRemoteStream] = useState<MediaStream | null>(null);
  const [callRemoteStreams, setCallRemoteStreams] = useState<Record<string, MediaStream>>({});

  // Global Maintenance Mode, Suspension, Warning Management & Helpline realtime status
  const [systemStatus, setSystemStatus] = useState<SystemStatusResponse>({
    isOwner: false,
    maintenance: { enabled: false, message: '', startedAt: null, endsAt: null },
    suspension: null,
    unreadWarnings: 0,
    unreadHelpReplies: 0,
  });
  const [systemStatusResolved, setSystemStatusResolved] = useState(false);
  const [systemWarningNonce, setSystemWarningNonce] = useState(0);
  const [systemHelpNonce, setSystemHelpNonce] = useState(0);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const status = await fetchSystemStatusApi();
      setSystemStatus(status);
    } catch {
      // keep last known status
    } finally {
      setSystemStatusResolved(true);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    setSystemStatusResolved(false);
    const fallbackTimer = window.setTimeout(() => {
      setSystemStatusResolved(true);
    }, 2500);
    void refreshSystemStatus().finally(() => {
      window.clearTimeout(fallbackTimer);
    });
    const timer = window.setInterval(() => {
      void refreshSystemStatus();
    }, 30_000);
    return () => {
      window.clearTimeout(fallbackTimer);
      window.clearInterval(timer);
    };
  }, [enabled, scopeKey, refreshSystemStatus]);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  const activeRoomRef = useRef<LiveRoomState | null>(activeRoom);
  activeRoomRef.current = activeRoom;
  const voiceCallRef = useRef<VoiceCallSession | null>(voiceCall);
  voiceCallRef.current = voiceCall;
  const waitingCallRef = useRef<VoiceCallSession | null>(waitingCall);
  waitingCallRef.current = waitingCall;
  const roomSignalListenerRef = useRef<((ev: RoomWebRtcSignalEvent) => void) | null>(null);

  // Latest profile snapshot ref so WS auth always sends current data
  const profileSnapRef = useRef({
    publicId,
    accountId,
    displayName: profile.name,
    handle: profile.handle,
    avatarUrl,
    bio: profile.bio,
    songBioTracks,
    songStatus,
    followedArtists,
  });
  profileSnapRef.current = {
    publicId,
    accountId,
    displayName: profile.name,
    handle: profile.handle,
    avatarUrl,
    bio: profile.bio,
    songBioTracks,
    songStatus,
    followedArtists,
  };

  // WebRTC multi-party call refs
  const callPcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const callRemoteAudiosRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const callLocalStreamRef = useRef<MediaStream | null>(null);
  const callScreenTrackRef = useRef<MediaStreamTrack | null>(null);
  const callSavedCamTrackRef = useRef<MediaStreamTrack | null>(null);
  const callFacingModeRef = useRef<'user' | 'environment'>('user');
  callFacingModeRef.current = callFacingMode;

  const closeSingleCallPeer = useCallback((peerScopeKey: string) => {
    const pc = callPcsRef.current.get(peerScopeKey);
    if (pc) {
      try {
        pc.close();
      } catch {
        // ignore
      }
      callPcsRef.current.delete(peerScopeKey);
    }
    const audio = callRemoteAudiosRef.current.get(peerScopeKey);
    if (audio) {
      try {
        audio.pause();
        audio.srcObject = null;
      } catch {
        // ignore
      }
      callRemoteAudiosRef.current.delete(peerScopeKey);
    }
    setCallRemoteStreams((prev) => {
      if (!(peerScopeKey in prev)) return prev;
      const next = { ...prev };
      delete next[peerScopeKey];
      const remaining = Object.values(next);
      setCallRemoteStream(remaining[0] ?? null);
      return next;
    });
  }, []);

  const cleanupCallMedia = useCallback(() => {
    for (const pc of callPcsRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    callPcsRef.current.clear();

    for (const audio of callRemoteAudiosRef.current.values()) {
      try {
        audio.pause();
        audio.srcObject = null;
      } catch {
        // ignore
      }
    }
    callRemoteAudiosRef.current.clear();

    if (callScreenTrackRef.current) {
      try {
        callScreenTrackRef.current.onended = null;
        callScreenTrackRef.current.stop();
      } catch {
        // ignore
      }
      callScreenTrackRef.current = null;
    }
    if (callSavedCamTrackRef.current) {
      try {
        callSavedCamTrackRef.current.stop();
      } catch {
        // ignore
      }
      callSavedCamTrackRef.current = null;
    }
    if (callLocalStreamRef.current) {
      callLocalStreamRef.current.getTracks().forEach((t) => t.stop());
      callLocalStreamRef.current = null;
    }
    setCallLocalStream(null);
    setCallRemoteStream(null);
    setCallRemoteStreams({});
    setCallMicMuted(false);
    setCallCameraOff(false);
    setCallScreenSharing(false);
    setCallFacingMode('user');
    setCallMinimized(false);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // ignore send race
      }
    }
  }, []);

  const ensureCallLocalStream = useCallback(
    async (mode: CallMode): Promise<MediaStream | null> => {
      if (callLocalStreamRef.current) return callLocalStreamRef.current;
      try {
        let stream: MediaStream;
        if (mode === 'video') {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: {
                facingMode: callFacingModeRef.current,
                width: { ideal: 640 },
                height: { ideal: 480 },
              },
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            setCallCameraOff(true);
            onNotify('Camera unavailable — connected with audio.');
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        callLocalStreamRef.current = stream;
        setCallLocalStream(stream);
        return stream;
      } catch {
        onNotify('Microphone/camera access unavailable — call connected in listen-only mode.');
        return null;
      }
    },
    [onNotify]
  );

  const ensureCallPeerConnection = useCallback(
    async (
      callId: string,
      mode: CallMode,
      peerScopeKey: string
    ): Promise<RTCPeerConnection> => {
      const existing = callPcsRef.current.get(peerScopeKey);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendWs({
            type: 'call:signal',
            callId,
            toScopeKey: peerScopeKey,
            signal: { kind: 'ice', candidate: e.candidate },
          });
        }
      };

      pc.ontrack = (e) => {
        const stream = e.streams[0] || new MediaStream([e.track]);
        setCallRemoteStreams((prev) => ({ ...prev, [peerScopeKey]: stream }));
        setCallRemoteStream((prev) => prev || stream);

        // Dedicated decoupled HTMLAudioElement keeps voice audible even when minimized or switching screens
        let audio = callRemoteAudiosRef.current.get(peerScopeKey);
        if (!audio) {
          audio = new Audio();
          audio.autoplay = true;
          callRemoteAudiosRef.current.set(peerScopeKey, audio);
        }
        audio.srcObject = stream;
        void audio.play().catch(() => null);
      };

      const stream = await ensureCallLocalStream(mode);
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }

      callPcsRef.current.set(peerScopeKey, pc);
      return pc;
    },
    [ensureCallLocalStream, sendWs]
  );

  const renegotiateAllCallPeers = useCallback(async () => {
    const cur = voiceCallRef.current;
    if (!cur) return;
    for (const [peerKey, pc] of callPcsRef.current.entries()) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'call:signal',
          callId: cur.callId,
          toScopeKey: peerKey,
          signal: { kind: 'offer', sdp: offer },
        });
      } catch {
        // ignore transient negotiation error
      }
    }
  }, [sendWs]);

  const lastServerRestoreSigRef = useRef<Map<string, string>>(new Map());
  const cloudRestoredScopeRef = useRef<Set<string>>(new Set());

  const getVerifiedFirebaseUserForScope = useCallback((targetScope: string) => {
    const current = auth.currentUser;
    if (current && current.emailVerified && targetScope === `user:${current.uid}`) {
      return current;
    }
    return null;
  }, []);

  const refreshFriends = useCallback(
    async (forceRefresh = false) => {
      if (!enabled) return;
      const curScope = scopeKeyRef.current;
      const removedKeys = getRemovedFriendKeys(curScope);
      const vaultFriends = loadVaultFriends(curScope);
      const cached = getCachedFriendsList(true);
      const immediate = mergeFriendLists(cached?.value ?? [], vaultFriends, removedKeys);
      if (immediate.length > 0 && !forceRefresh) {
        setFriends(immediate);
      } else if (immediate.length === 0) {
        setFriendsLoading(true);
      }
      try {
        const res = await fetchFriendsApi(forceRefresh);
        const serverFriends = Array.isArray(res.friends) ? res.friends : [];
        const latestVault = loadVaultFriends(curScope);
        const latestRemoved = getRemovedFriendKeys(curScope);
        const merged = mergeFriendLists(serverFriends, latestVault, latestRemoved);

        setFriends(merged);
        setCachedFriendsList(merged);
        saveVaultFriends(curScope, merged);

        const fbUser = getVerifiedFirebaseUserForScope(curScope);
        if (fbUser && merged.length > 0) {
          void syncFriendsToFirestore(fbUser, merged).catch(() => null);
        }

        // If the server lost friends after a re-publish/restart, re-hydrate them non-destructively
        const serverKeySet = new Set(serverFriends.map((f) => f.scopeKey));
        const missingOnServer = merged.filter((f) => !serverKeySet.has(f.scopeKey));
        if (missingOnServer.length > 0) {
          const vaultDms = loadVaultDmThreads(curScope);
          const restoreSig = `${merged.map((f) => f.scopeKey).sort().join(',')}|${Object.keys(vaultDms).length}`;
          if (lastServerRestoreSigRef.current.get(curScope) !== restoreSig) {
            lastServerRestoreSigRef.current.set(curScope, restoreSig);
            void restoreSocialDataApi({
              friends: merged,
              dmThreads: vaultDms,
            })
              .then((restored) => {
                if (scopeKeyRef.current !== curScope) return;
                const finalFriends = mergeFriendLists(
                  restored.friends || [],
                  merged,
                  getRemovedFriendKeys(curScope)
                );
                setFriends(finalFriends);
                setCachedFriendsList(finalFriends);
                saveVaultFriends(curScope, finalFriends);
              })
              .catch(() => null);
          }
        }
      } catch {
        // non-fatal — keep preserved vault friends visible
      } finally {
        setFriendsLoading(false);
      }
    },
    [enabled, getVerifiedFirebaseUserForScope]
  );

  const prevScopeRef = useRef<string>(scopeKey);
  const refreshFriendsRef = useRef(refreshFriends);
  refreshFriendsRef.current = refreshFriends;
  const ensureCallPcRef = useRef(ensureCallPeerConnection);
  ensureCallPcRef.current = ensureCallPeerConnection;
  const ensureLocalStreamRef = useRef(ensureCallLocalStream);
  ensureLocalStreamRef.current = ensureCallLocalStream;
  const closeSinglePeerRef = useRef(closeSingleCallPeer);
  closeSinglePeerRef.current = closeSingleCallPeer;
  const cleanupCallRef = useRef(cleanupCallMedia);
  cleanupCallRef.current = cleanupCallMedia;
  const pauseFeedRef = useRef(onPauseFeedPlayback);
  pauseFeedRef.current = onPauseFeedPlayback;
  const notifyRef = useRef(onNotify);
  notifyRef.current = onNotify;
  const sendWsRef = useRef(sendWs);
  sendWsRef.current = sendWs;

  // Keep background execution alive (Wake Lock + silent Web Audio + MediaSession) while on a call or in a Live Room
  useEffect(() => {
    if (voiceCall) {
      backgroundKeepAlive.acquire('voice_call');
      const count = voiceCall.participants?.length || 1;
      const peerLabel =
        count > 1
          ? `${voiceCall.peer.displayName} + ${count - 1} more`
          : voiceCall.peer.displayName;
      backgroundKeepAlive.updateMediaSession({
        title: `${voiceCall.mode === 'video' ? 'Video Call' : 'Voice Call'} · ${peerLabel}`,
        artist: callScreenSharing ? 'Screen Sharing Active' : 'RECO Pro Call',
        artworkUrl: voiceCall.peer.avatarUrl,
        playbackState: 'playing',
      });
    } else {
      backgroundKeepAlive.release('voice_call');
    }
    return () => {
      backgroundKeepAlive.release('voice_call');
    };
  }, [voiceCall, callScreenSharing]);

  useEffect(() => {
    if (activeRoom) {
      backgroundKeepAlive.acquire('live_room');
      if (!voiceCallRef.current) {
        const roomId = activeRoom.roomId;
        const np = activeRoom.nowPlaying;
        const isPaused = Boolean(np?.paused);
        const computeLivePos = () => {
          if (!np) return 0;
          const base = typeof np.positionSec === 'number' && Number.isFinite(np.positionSec) ? np.positionSec : 0;
          if (np.paused) return Math.max(0, base);
          const startedMs = typeof np.startedAtMs === 'number' ? np.startedAtMs : Date.now();
          const elapsed = Math.max(0, (Date.now() - startedMs) / 1000);
          return Math.max(0, base + elapsed);
        };
        backgroundKeepAlive.updateMediaSession({
          title: np?.track.title || activeRoom.name,
          artist:
            np?.track.artist ||
            `Live Room #${roomId} · ${activeRoom.participants.length} live`,
          album: activeRoom.name,
          artworkUrl: np?.track.thumbnail,
          playbackState: isPaused ? 'paused' : 'playing',
          onPlay: () => {
            if (isPaused) {
              sendWsRef.current({ type: 'room:playback-toggle', roomId });
            }
          },
          onPause: () => {
            if (!isPaused) {
              sendWsRef.current({ type: 'room:playback-toggle', roomId });
            }
          },
          onStop: () => {
            if (!isPaused) {
              sendWsRef.current({ type: 'room:playback-toggle', roomId });
            }
          },
          onNextTrack: () => {
            sendWsRef.current({ type: 'room:next', roomId });
          },
          onSeekBackward: (offset) => {
            const target = Math.max(0, computeLivePos() - (offset ?? 10));
            sendWsRef.current({ type: 'room:seek', roomId, positionSec: target });
          },
          onSeekForward: (offset) => {
            const target = Math.max(0, computeLivePos() + (offset ?? 10));
            sendWsRef.current({ type: 'room:seek', roomId, positionSec: target });
          },
        });
      }
    } else {
      backgroundKeepAlive.release('live_room');
    }
    return () => {
      backgroundKeepAlive.release('live_room');
    };
  }, [activeRoom]);

  // Hydrate preserved social vault & reset ephemeral session state ONLY when switching account/guest scope
  useEffect(() => {
    if (prevScopeRef.current === scopeKey) return;
    prevScopeRef.current = scopeKey;
    const removed = getRemovedFriendKeys(scopeKey);
    const vaultedFriends = mergeFriendLists([], loadVaultFriends(scopeKey), removed);
    const vaultedDms = loadVaultDmThreads(scopeKey);
    setFriends(vaultedFriends);
    setCachedFriendsList(vaultedFriends);
    setDmThreads(vaultedDms);
    setActiveRoom(null);
    setRoomInvites([]);
    setVoiceCall(null);
    setWaitingCall(null);
    cleanupCallRef.current();
  }, [scopeKey]);

  // Cloud Vault Restore: for signed-in Gmail accounts, hydrate friends & chat histories from Firestore
  // and union-merge + re-hydrate the backend so UI updates, re-publishes, or new devices never lose data.
  useEffect(() => {
    if (!enabled || !scopeKey) return;
    if (cloudRestoredScopeRef.current.has(scopeKey)) return;
    const fbUser = getVerifiedFirebaseUserForScope(scopeKey);
    if (!fbUser) return;
    cloudRestoredScopeRef.current.add(scopeKey);

    let cancelled = false;
    (async () => {
      try {
        const [cloudFriends, cloudDms] = await Promise.all([
          loadFriendsFromFirestore(fbUser).catch(() => [] as SocialUserProfile[]),
          loadChatMessagesFromFirestore(fbUser).catch(() => ({} as Record<string, DirectMessage[]>)),
        ]);
        if (cancelled || scopeKeyRef.current !== scopeKey) return;

        const removed = getRemovedFriendKeys(scopeKey);
        const localFriends = loadVaultFriends(scopeKey);
        const mergedFriends = mergeFriendLists(localFriends, cloudFriends, removed);
        if (mergedFriends.length > 0) {
          saveVaultFriends(scopeKey, mergedFriends);
          setCachedFriendsList(mergedFriends);
          setFriends((prev) => mergeFriendLists(prev, mergedFriends, getRemovedFriendKeys(scopeKey)));
        }

        const localDms = loadVaultDmThreads(scopeKey);
        const allPeers = new Set([...Object.keys(localDms), ...Object.keys(cloudDms)]);
        const mergedDms: Record<string, DirectMessage[]> = {};
        for (const peerKey of allPeers) {
          const combined = mergeDmMessages(localDms[peerKey] || [], cloudDms[peerKey] || [], 500);
          if (combined.length > 0) {
            mergedDms[peerKey] = combined;
          }
        }
        if (Object.keys(mergedDms).length > 0) {
          saveVaultDmThreads(scopeKey, mergedDms);
          setDmThreads((prev) => {
            const next = { ...prev };
            for (const [peerKey, msgs] of Object.entries(mergedDms)) {
              next[peerKey] = mergeDmMessages(next[peerKey] || [], msgs, 500);
            }
            return next;
          });
        }

        // Re-hydrate backend container with any preserved friends & chat threads
        if (mergedFriends.length > 0 || Object.keys(mergedDms).length > 0) {
          const restored = await restoreSocialDataApi({
            friends: mergedFriends,
            dmThreads: mergedDms,
          }).catch(() => null);
          if (!cancelled && restored && scopeKeyRef.current === scopeKey) {
            const finalFriends = mergeFriendLists(
              restored.friends || [],
              mergedFriends,
              getRemovedFriendKeys(scopeKey)
            );
            setFriends(finalFriends);
            setCachedFriendsList(finalFriends);
            saveVaultFriends(scopeKey, finalFriends);
            if (restored.dmThreads) {
              setDmThreads((prev) => {
                const next = { ...prev };
                for (const [peerKey, msgs] of Object.entries(restored.dmThreads)) {
                  next[peerKey] = mergeDmMessages(msgs, next[peerKey] || [], 500);
                }
                saveVaultDmThreads(scopeKey, next);
                return next;
              });
            }
          }
        }
      } catch {
        // non-fatal cloud restore error
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enabled, scopeKey, getVerifiedFirebaseUserForScope]);

  // Sync profile metadata to backend social directory whenever profile/bio/status/artists change
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      void syncSocialProfileApi(profileSnapRef.current).catch(() => null);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    enabled,
    scopeKey,
    publicId,
    accountId,
    profile.name,
    profile.handle,
    profile.bio,
    avatarUrl,
    songBioTracks,
    songStatus,
    followedArtists,
  ]);

  // Load initial friends list whenever authenticated session changes
  useEffect(() => {
    if (!enabled) return;
    void refreshFriends();
  }, [enabled, scopeKey, refreshFriends]);

  // Real-Time WebSocket Connection (/ws) with automatic reconnect, visibility recovery & auth
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = async () => {
        if (disposed) {
          ws.close();
          return;
        }
        reconnectAttemptRef.current = 0;
        const creds = await getWsAuthCredentials();
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'auth',
              ...creds,
              profile: profileSnapRef.current,
            })
          );
        }
      };

      ws.onmessage = async (event) => {
        if (disposed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'auth:ok') {
          if (activeRoomRef.current) {
            const rid = activeRoomRef.current.roomId;
            ws.send(JSON.stringify({ type: 'room:subscribe', roomId: rid }));
            void fetchLiveRoomStateApi(rid, true)
              .then((res) => {
                if (!disposed && res.room) {
                  setCachedRoomState(res.room);
                  setActiveRoom(res.room);
                }
              })
              .catch(() => null);
          }
          void refreshFriendsRef.current(true);
          void fetchGroupsApi()
            .then((res) => {
              if (!disposed && Array.isArray(res.groups)) {
                setGroups(res.groups);
              }
            })
            .catch(() => null);
          return;
        }

        if (type === 'presence:update') {
          const target = typeof msg.scopeKey === 'string' ? msg.scopeKey : '';
          const online = Boolean(msg.online);
          const lastSeenAt = typeof msg.lastSeenAt === 'string' ? msg.lastSeenAt : undefined;
          if (!target) return;
          patchCachedUserPresence(target, online, lastSeenAt);
          setFriends((prev) =>
            prev.map((f) =>
              f.scopeKey === target
                ? { ...f, online, ...(lastSeenAt ? { lastSeenAt } : {}) }
                : f
            )
          );
          return;
        }

        if (type === 'friends:updated') {
          void refreshFriendsRef.current(true);
          return;
        }

        if (type === 'dm:message') {
          const dm = msg.message as DirectMessage | undefined;
          if (!dm?.id) return;
          const curScope = scopeKeyRef.current;
          const peerKey =
            dm.fromScopeKey === curScope ? dm.toScopeKey : dm.fromScopeKey;
          setDmThreads((prev) => {
            const merged = mergeDmMessages([...(prev[peerKey] || []), dm], [], 500);
            saveVaultDmThread(curScope, peerKey, merged);
            return { ...prev, [peerKey]: merged };
          });
          const fbUser = auth.currentUser;
          if (fbUser && fbUser.emailVerified && curScope === `user:${fbUser.uid}`) {
            void backupChatMessagesToFirestore(fbUser, peerKey, [dm]).catch(() => null);
          }
          if (dm.kind !== 'call' && dm.fromScopeKey !== curScope) {
            notifyRef.current(`New message from ${dm.senderName}`);
          }
          return;
        }

        if (type === 'group:created') {
          const group = msg.group as GroupChat | undefined;
          if (!group?.groupId) return;
          setGroups((prev) => [group, ...prev.filter((g) => g.groupId !== group.groupId)]);
          if (group.createdByScopeKey !== scopeKeyRef.current) {
            notifyRef.current(`Added to group "${group.name}"`);
          }
          return;
        }

        if (type === 'group:message') {
          const groupId = typeof msg.groupId === 'string' ? msg.groupId : '';
          const message = msg.message as GroupMessage | undefined;
          if (!groupId || !message?.id) return;
          setGroupMessages((prev) => {
            const existing = prev[groupId] || [];
            if (existing.some((m) => m.id === message.id)) return prev;
            return { ...prev, [groupId]: [...existing, message].slice(-300) };
          });
          setGroups((prev) =>
            prev.map((g) =>
              g.groupId === groupId
                ? {
                    ...g,
                    lastMessagePreview: `${message.senderName}: ${message.text}`,
                    lastMessageAt: message.createdAt,
                  }
                : g
            )
          );
          if (message.senderScopeKey !== scopeKeyRef.current) {
            notifyRef.current(`${message.senderName}: ${message.text.slice(0, 48)}`);
          }
          return;
        }

        /* ---- Live Room Invites ---- */
        if (type === 'room:invite') {
          const invite = msg.invite as RoomInviteNotification | undefined;
          if (!invite?.inviteId) return;
          setRoomInvites((prev) => {
            const filtered = prev.filter((i) => i.roomId !== invite.roomId);
            return [invite, ...filtered].slice(0, 8);
          });
          notifyRef.current(`${invite.fromUser.displayName} invited you to "${invite.roomName}"`);
          return;
        }

        if (type === 'room:invites-sync') {
          const list = Array.isArray(msg.invites) ? (msg.invites as RoomInviteNotification[]) : [];
          if (list.length > 0) {
            setRoomInvites(list.slice(0, 8));
          }
          return;
        }

        /* ---- Direct Voice & Video Calling Events (1-on-1, Multi-Party Add Call & Call Waiting) ---- */
        if (type === 'call:ringing') {
          const callId = String(msg.callId || '');
          const peer = msg.peer as SocialUserProfile | undefined;
          const participants = Array.isArray(msg.participants)
            ? (msg.participants as SocialUserProfile[])
            : peer
              ? [peer]
              : [];
          const mode: CallMode = msg.mode === 'video' ? 'video' : 'voice';
          if (!callId || !peer) return;
          pauseFeedRef.current();
          setCallMinimized(false);
          const pendingGroup = pendingGroupCallRef.current;
          pendingGroupCallRef.current = null;
          setVoiceCall({
            callId,
            peer,
            participants,
            direction: 'outgoing',
            mode,
            status: 'ringing',
            startedAt: Date.now(),
            ...(pendingGroup
              ? { groupId: pendingGroup.groupId, groupName: pendingGroup.groupName }
              : {}),
          });
          if (pendingGroup && pendingGroup.extraScopeKeys.length > 0) {
            for (const extraKey of pendingGroup.extraScopeKeys) {
              sendWsRef.current({
                type: 'call:invite',
                callId,
                toScopeKey: extraKey,
                mode,
              });
            }
          }
          return;
        }

        if (type === 'call:incoming') {
          const callId = String(msg.callId || '');
          const peer = msg.peer as SocialUserProfile | undefined;
          const participants = Array.isArray(msg.participants)
            ? (msg.participants as SocialUserProfile[])
            : peer
              ? [peer]
              : [];
          const mode: CallMode = msg.mode === 'video' ? 'video' : 'voice';
          const isGroupInvite = Boolean(msg.isGroupInvite);
          if (!callId || !peer) return;

          const incomingSession: VoiceCallSession = {
            callId,
            peer,
            participants,
            direction: 'incoming',
            mode,
            status: 'ringing',
            startedAt: Date.now(),
            isGroupInvite,
          };

          // If already in an active/ringing call, deliver as Call Waiting banner without dropping current call!
          if (voiceCallRef.current && voiceCallRef.current.callId !== callId) {
            setWaitingCall(incomingSession);
            notifyRef.current(
              `Incoming ${mode === 'video' ? 'video' : 'voice'} call from ${peer.displayName}`
            );
            return;
          }

          pauseFeedRef.current();
          setCallMinimized(false);
          setVoiceCall(incomingSession);
          return;
        }

        if (type === 'call:invite-sent') {
          const targetName = typeof msg.targetName === 'string' ? msg.targetName : 'Friend';
          notifyRef.current(`Invited ${targetName} to join the call`);
          return;
        }

        if (type === 'call:invite-declined') {
          const targetName = typeof msg.targetName === 'string' ? msg.targetName : 'Friend';
          notifyRef.current(`${targetName} declined the call invite`);
          return;
        }

        if (type === 'call:accepted') {
          const callId = String(msg.callId || '');
          const cur = voiceCallRef.current;
          if (!cur || cur.callId !== callId) return;
          const mode: CallMode = msg.mode === 'video' ? 'video' : cur.mode;
          const joinedScopeKey = typeof msg.joinedScopeKey === 'string' ? msg.joinedScopeKey : '';
          const joinedName = typeof msg.joinedName === 'string' ? msg.joinedName : '';
          const participants = Array.isArray(msg.participants)
            ? (msg.participants as SocialUserProfile[])
            : cur.participants || [cur.peer];

          const wasActive = cur.status === 'active';
          setVoiceCall({
            ...cur,
            mode,
            status: 'active',
            participants,
            startedAt: wasActive ? cur.startedAt : Date.now(),
          });

          if (wasActive && joinedScopeKey && joinedScopeKey !== scopeKeyRef.current && joinedName) {
            notifyRef.current(`${joinedName} joined the call`);
          }

          // Existing call member sends WebRTC offer to the newly joined peer
          if (joinedScopeKey && joinedScopeKey !== scopeKeyRef.current) {
            try {
              const pc = await ensureCallPcRef.current(callId, mode, joinedScopeKey);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              sendWsRef.current({
                type: 'call:signal',
                callId,
                toScopeKey: joinedScopeKey,
                signal: { kind: 'offer', sdp: offer },
              });
            } catch {
              // ignore negotiation error
            }
          } else if (!joinedScopeKey && cur.direction === 'outgoing') {
            try {
              const pc = await ensureCallPcRef.current(callId, mode, cur.peer.scopeKey);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              sendWsRef.current({
                type: 'call:signal',
                callId,
                toScopeKey: cur.peer.scopeKey,
                signal: { kind: 'offer', sdp: offer },
              });
            } catch {
              // ignore negotiation error
            }
          }
          return;
        }

        if (type === 'call:participant-left') {
          const callId = String(msg.callId || '');
          const leftScopeKey = typeof msg.leftScopeKey === 'string' ? msg.leftScopeKey : '';
          const participants = Array.isArray(msg.participants)
            ? (msg.participants as SocialUserProfile[])
            : [];
          const cur = voiceCallRef.current;
          if (!cur || cur.callId !== callId) return;
          if (leftScopeKey) {
            closeSinglePeerRef.current(leftScopeKey);
          }
          setVoiceCall((prev) =>
            prev && prev.callId === callId
              ? {
                  ...prev,
                  peer: participants[0] || prev.peer,
                  participants,
                }
              : prev
          );
          notifyRef.current('A participant left the call');
          return;
        }

        if (type === 'call:signal') {
          const callId = String(msg.callId || '');
          const fromScopeKey = typeof msg.fromScopeKey === 'string' ? msg.fromScopeKey : '';
          const sig = msg.signal as {
            kind?: string;
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
          };
          const cur = voiceCallRef.current;
          if (!cur || cur.callId !== callId || !sig?.kind) return;
          const peerKey = fromScopeKey || cur.peer.scopeKey;
          try {
            const pc = await ensureCallPcRef.current(callId, cur.mode, peerKey);
            if (sig.kind === 'offer' && sig.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendWsRef.current({
                type: 'call:signal',
                callId,
                toScopeKey: peerKey,
                signal: { kind: 'answer', sdp: answer },
              });
            } else if (sig.kind === 'answer' && sig.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
            } else if (sig.kind === 'ice' && sig.candidate) {
              await pc.addIceCandidate(new RTCIceCandidate(sig.candidate));
            }
          } catch {
            // ignore transient WebRTC race
          }
          return;
        }

        if (type === 'call:ended') {
          const endedCallId = String(msg.callId || '');
          const reason = typeof msg.reason === 'string' ? msg.reason : 'ended';
          // If the ended call is only the waiting call, clear waitingCall without touching active call!
          if (waitingCallRef.current && waitingCallRef.current.callId === endedCallId) {
            setWaitingCall(null);
            return;
          }
          if (voiceCallRef.current && endedCallId && voiceCallRef.current.callId !== endedCallId) {
            return;
          }
          cleanupCallRef.current();
          setVoiceCall(null);
          if (reason === 'declined') {
            notifyRef.current('Call declined');
          } else if (reason === 'disconnected') {
            notifyRef.current('Call ended (user disconnected)');
          } else {
            notifyRef.current('Call ended');
          }
          return;
        }

        if (type === 'call:error') {
          const errMsg = typeof msg.error === 'string' ? msg.error : 'Could not place call.';
          // Only tear down current call if we weren't already in an active call
          if (!voiceCallRef.current || voiceCallRef.current.status !== 'active') {
            cleanupCallRef.current();
            setVoiceCall(null);
          }
          notifyRef.current(errMsg);
          return;
        }

        /* ---- Live Room Real-Time Events ---- */
        if (type === 'room:state') {
          const room = msg.room as LiveRoomState | undefined;
          if (room?.roomId) {
            setCachedRoomState(room);
            setActiveRoom(room);
          }
          return;
        }

        if (type === 'room:toast') {
          const text = typeof msg.message === 'string' ? msg.message.trim() : '';
          if (text) notifyRef.current(text);
          return;
        }

        if (type === 'room:monitor-state') {
          const room = msg.room as LiveRoomState | undefined;
          if (room?.roomId) {
            setMonitoredRoom(room);
          }
          return;
        }

        if (type === 'room:monitor-ended') {
          const endedRoomId = typeof msg.roomId === 'string' ? msg.roomId : '';
          setMonitoredRoom((prev) => (!prev || !endedRoomId || prev.roomId === endedRoomId ? null : prev));
          notifyRef.current(`Monitored room #${endedRoomId} has ended.`);
          return;
        }

        if (type === 'room:hand-raised') {
          const name = typeof msg.displayName === 'string' ? msg.displayName : 'An attendee';
          notifyRef.current(`${name} raised their hand to speak`);
          return;
        }

        if (type === 'room:speaker-permission') {
          const allowed = Boolean(msg.allowed);
          notifyRef.current(
            allowed
              ? 'Host granted you speaking permission! You can now unmute.'
              : 'Host revoked your speaking permission.'
          );
          return;
        }

        if (type === 'room:force-muted') {
          const muted = msg.muted !== false;
          notifyRef.current(
            muted
              ? 'Your microphone was muted by the Room Host.'
              : 'The Room Host allowed your microphone again.'
          );
          return;
        }

        if (type === 'room:webrtc-signal') {
          const listener = roomSignalListenerRef.current;
          if (listener && typeof msg.roomId === 'string' && typeof msg.fromScopeKey === 'string') {
            listener({
              roomId: msg.roomId,
              fromScopeKey: msg.fromScopeKey,
              signal: msg.signal,
            });
          }
          return;
        }

        if (type === 'room:kicked') {
          setActiveRoom(null);
          notifyRef.current(
            'You were kicked from the Live Room by the Host. You may rejoin with the Room ID.'
          );
          return;
        }

        if (type === 'room:blocked') {
          setActiveRoom(null);
          notifyRef.current('You were blocked from rejoining this Live Room ID by the Host.');
          return;
        }

        if (type === 'room:closed') {
          const closedId = typeof msg.roomId === 'string' ? msg.roomId : '';
          const closedName = typeof msg.roomName === 'string' ? msg.roomName : '';
          const closedBy = typeof msg.closedByScopeKey === 'string' ? msg.closedByScopeKey : '';
          setRoomInvites((prev) => prev.filter((i) => i.roomId !== closedId));
          if (!closedId || activeRoomRef.current?.roomId === closedId) {
            setActiveRoom(null);
            if (closedBy && closedBy !== scopeKey) {
              notifyRef.current(
                closedName
                  ? `Live Room "${closedName}" was closed by the Host.`
                  : `Live Room #${closedId} was closed by the Host.`
              );
            }
          }
          return;
        }

        if (type === 'room:error') {
          const errMsg = typeof msg.error === 'string' ? msg.error : 'Room action not permitted.';
          notifyRef.current(errMsg);
          return;
        }

        if (type === 'system:maintenance' && msg.maintenance) {
          const maint = msg.maintenance as MaintenanceState;
          setSystemStatus((prev) => ({ ...prev, maintenance: maint }));
          if (maint.enabled) {
            pauseFeedRef.current();
          }
          return;
        }

        if (type === 'system:suspension') {
          const susp = (msg.suspension as UserSuspensionRecord | null) ?? null;
          setSystemStatus((prev) => ({
            ...prev,
            suspension: prev.isOwner ? null : susp,
          }));
          if (susp) {
            pauseFeedRef.current();
          } else {
            notifyRef.current('Your account suspension has been lifted. Welcome back!');
          }
          return;
        }

        if (type === 'system:warning') {
          setSystemWarningNonce((n) => n + 1);
          setSystemStatus((prev) => ({
            ...prev,
            unreadWarnings: prev.unreadWarnings + 1,
          }));
          notifyRef.current('New official notice in Warning Management (Chat tab).');
          return;
        }

        if (type === 'system:notice-board' && msg.noticeBoard) {
          const nb = msg.noticeBoard as NoticeBoardState;
          setSystemStatus((prev) => ({ ...prev, noticeBoard: nb }));
          return;
        }

        if (type === 'system:help-sms') {
          setSystemHelpNonce((n) => n + 1);
          setSystemStatus((prev) => ({
            ...prev,
            unreadHelpReplies: prev.isOwner ? prev.unreadHelpReplies : prev.unreadHelpReplies + 1,
          }));
          return;
        }

        if (type === 'system:custom-ui' && msg.customUi) {
          const nextCustomUi = msg.customUi as CustomUiConfig;
          setSystemStatus((prev) => ({
            ...prev,
            customUi: nextCustomUi,
          }));
          notifyRef.current(
            nextCustomUi.summary
              ? `Live UI updated: ${nextCustomUi.summary}`
              : 'Live app interface updated'
          );
          return;
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        const attempt = reconnectAttemptRef.current++;
        const delay = Math.min(8_000, 800 * Math.pow(2, attempt));
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // ignore
        }
      };
    };

    const handleResumeCheck = () => {
      if (disposed) return;
      if (document.visibilityState === 'hidden') return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        reconnectAttemptRef.current = 0;
        connect();
      }
    };

    connect();
    document.addEventListener('visibilitychange', handleResumeCheck);
    window.addEventListener('online', handleResumeCheck);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleResumeCheck);
      window.removeEventListener('online', handleResumeCheck);
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [enabled, scopeKey]);

  /* ---------------- Actions ---------------- */
  const handleToggleFriend = useCallback(
    async (targetScopeKey: string, action: 'add' | 'remove'): Promise<boolean> => {
      const curScope = scopeKeyRef.current;
      const fbUser = getVerifiedFirebaseUserForScope(curScope);

      if (action === 'remove') {
        markFriendRemovedInVault(curScope, targetScopeKey);
        if (fbUser) {
          void removeFriendFromFirestore(fbUser, targetScopeKey).catch(() => null);
        }
        try {
          const res = await toggleFriendApi(targetScopeKey, 'remove');
          const merged = mergeFriendLists(
            res.friends || [],
            loadVaultFriends(curScope),
            getRemovedFriendKeys(curScope)
          );
          setFriends(merged);
          setCachedFriendsList(merged);
          saveVaultFriends(curScope, merged);
          onNotify('Friend removed');
          return false;
        } catch {
          // Even if the peer isn't on a freshly restarted server yet, honor explicit removal locally
          const remaining = loadVaultFriends(curScope).filter((f) => f.scopeKey !== targetScopeKey);
          setFriends(remaining);
          setCachedFriendsList(remaining);
          onNotify('Friend removed');
          return false;
        }
      }

      clearFriendRemovedInVault(curScope, targetScopeKey);
      try {
        const res = await toggleFriendApi(targetScopeKey, 'add');
        const merged = mergeFriendLists(
          res.friends || [],
          loadVaultFriends(curScope),
          getRemovedFriendKeys(curScope)
        );
        setFriends(merged);
        setCachedFriendsList(merged);
        saveVaultFriends(curScope, merged);
        if (fbUser) {
          void syncFriendsToFirestore(fbUser, merged).catch(() => null);
        }
        onNotify(res.isFriend ? 'Friend added to Your Friends' : 'Friend removed');
        return res.isFriend;
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not update friend list.');
        return false;
      }
    },
    [getVerifiedFirebaseUserForScope, onNotify]
  );

  const loadDmThread = useCallback(
    async (peerScopeKey: string) => {
      const curScope = scopeKeyRef.current;
      const localThread = loadVaultDmThreads(curScope)[peerScopeKey] || [];
      if (localThread.length > 0) {
        setDmThreads((prev) => ({
          ...prev,
          [peerScopeKey]: mergeDmMessages(prev[peerScopeKey] || [], localThread, 500),
        }));
      } else {
        setDmLoadingPeer(peerScopeKey);
      }
      try {
        const res = await fetchDirectMessagesApi(peerScopeKey);
        const serverMessages = Array.isArray(res.messages) ? res.messages : [];
        const latestLocal = loadVaultDmThreads(curScope)[peerScopeKey] || [];
        const merged = mergeDmMessages(serverMessages, latestLocal, 500);
        saveVaultDmThread(curScope, peerScopeKey, merged);
        setDmThreads((prev) => ({
          ...prev,
          [peerScopeKey]: mergeDmMessages(merged, prev[peerScopeKey] || [], 500),
        }));

        // If local/cloud vault has older messages missing on the server after a re-publish, re-hydrate them
        if (merged.length > serverMessages.length) {
          void restoreSocialDataApi({
            dmThreads: { [peerScopeKey]: merged },
          }).catch(() => null);
        }

        const fbUser = getVerifiedFirebaseUserForScope(curScope);
        if (fbUser && merged.length > 0) {
          void backupChatMessagesToFirestore(fbUser, peerScopeKey, merged).catch(() => null);
        }
      } catch {
        // non-fatal — keep preserved local chat history intact
      } finally {
        setDmLoadingPeer((cur) => (cur === peerScopeKey ? null : cur));
      }
    },
    [getVerifiedFirebaseUserForScope]
  );

  const sendDirectMessage = useCallback(
    async (peerScopeKey: string, text: string) => {
      const curScope = scopeKeyRef.current;
      const res = await sendDirectMessageApi(peerScopeKey, text);
      const serverMessages = Array.isArray(res.messages) ? res.messages : [res.message];
      const merged = saveVaultDmThread(curScope, peerScopeKey, serverMessages);
      setDmThreads((prev) => ({
        ...prev,
        [peerScopeKey]: mergeDmMessages(merged, prev[peerScopeKey] || [], 500),
      }));
      const fbUser = getVerifiedFirebaseUserForScope(curScope);
      if (fbUser) {
        void backupChatMessagesToFirestore(fbUser, peerScopeKey, [res.message]).catch(() => null);
      }
    },
    [getVerifiedFirebaseUserForScope]
  );

  const refreshGroups = useCallback(async () => {
    try {
      const res = await fetchGroupsApi();
      setGroups(res.groups || []);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    if (!enabled || !scopeKey) return;
    void refreshGroups();
  }, [enabled, scopeKey, refreshGroups]);

  const createGroup = useCallback(
    async (name: string, memberScopeKeys: string[]): Promise<GroupChat | null> => {
      try {
        const res = await createGroupApi(name, memberScopeKeys);
        setGroups((prev) => [res.group, ...prev.filter((g) => g.groupId !== res.group.groupId)]);
        onNotify(`Created group "${res.group.name}"`);
        return res.group;
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not create group.');
        return null;
      }
    },
    [onNotify]
  );

  const loadGroupMessages = useCallback(async (groupId: string) => {
    try {
      const res = await fetchGroupMessagesApi(groupId);
      setGroupMessages((prev) => ({ ...prev, [groupId]: res.messages || [] }));
      if (res.group) {
        setGroups((prev) => prev.map((g) => (g.groupId === groupId ? res.group : g)));
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const sendGroupMessage = useCallback(
    async (groupId: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      const res = await sendGroupMessageApi(groupId, clean);
      setGroupMessages((prev) => ({ ...prev, [groupId]: res.messages || [] }));
      setGroups((prev) =>
        prev.map((g) =>
          g.groupId === groupId
            ? {
                ...g,
                lastMessagePreview: `${res.message.senderName}: ${res.message.text}`,
                lastMessageAt: res.message.createdAt,
              }
            : g
        )
      );
    },
    []
  );

  const startCall = useCallback(
    (peer: SocialUserProfile, mode: CallMode) => {
      if (!peer.online) {
        onNotify(
          `${peer.displayName} is offline. ${mode === 'video' ? 'Video' : 'Voice'} calls require an online recipient.`
        );
        return;
      }
      pendingGroupCallRef.current = null;
      onPauseFeedPlayback();
      sendWs({ type: 'call:invite', toScopeKey: peer.scopeKey, mode });
    },
    [onNotify, onPauseFeedPlayback, sendWs]
  );

  const startGroupCall = useCallback(
    (group: GroupChat, mode: CallMode) => {
      const others = group.members.filter((m) => m.scopeKey !== scopeKeyRef.current);
      const onlineOthers = others.filter((m) => m.online);
      if (onlineOthers.length === 0) {
        onNotify(
          `No members of "${group.name}" are currently online for a ${mode === 'video' ? 'video' : 'voice'} call.`
        );
        return;
      }
      const [first, ...rest] = onlineOthers;
      pendingGroupCallRef.current = {
        groupId: group.groupId,
        groupName: group.name,
        extraScopeKeys: rest.slice(0, 6).map((m) => m.scopeKey),
      };
      onPauseFeedPlayback();
      sendWs({ type: 'call:invite', toScopeKey: first.scopeKey, mode });
      onNotify(`Starting ${mode} call in "${group.name}"...`);
    },
    [onNotify, onPauseFeedPlayback, sendWs]
  );

  const startVoiceCall = useCallback(
    (peer: SocialUserProfile) => startCall(peer, 'voice'),
    [startCall]
  );

  const startVideoCall = useCallback(
    (peer: SocialUserProfile) => startCall(peer, 'video'),
    [startCall]
  );

  const acceptVoiceCall = useCallback(async () => {
    const cur = voiceCallRef.current;
    if (!cur || cur.direction !== 'incoming') return;
    onPauseFeedPlayback();
    await ensureLocalStreamRef.current(cur.mode);
    sendWs({ type: 'call:accept', callId: cur.callId });
  }, [onPauseFeedPlayback, sendWs]);

  const declineOrEndVoiceCall = useCallback(() => {
    const cur = voiceCallRef.current;
    if (cur) {
      const eventType =
        cur.direction === 'incoming' && cur.status === 'ringing' ? 'call:decline' : 'call:end';
      sendWs({ type: eventType, callId: cur.callId });
    }
    cleanupCallMedia();
    setVoiceCall(null);
  }, [cleanupCallMedia, sendWs]);

  // Call Waiting actions
  const declineWaitingCall = useCallback(() => {
    const waiting = waitingCallRef.current;
    if (!waiting) return;
    sendWs({ type: 'call:decline', callId: waiting.callId });
    setWaitingCall(null);
    onNotify(`Declined incoming call from ${waiting.peer.displayName}`);
  }, [onNotify, sendWs]);

  const acceptWaitingCall = useCallback(async () => {
    const waiting = waitingCallRef.current;
    if (!waiting) return;
    setWaitingCall(null);
    // Clean up local WebRTC resources for previous call (server handles leaving previous call on accept)
    cleanupCallMedia();
    setCallMinimized(false);
    setVoiceCall({ ...waiting, status: 'active', startedAt: Date.now() });
    await ensureLocalStreamRef.current(waiting.mode);
    sendWs({ type: 'call:accept', callId: waiting.callId });
  }, [cleanupCallMedia, sendWs]);

  // Add Call (invite another online friend into current voice/video call)
  const addCallParticipant = useCallback(
    (peer: SocialUserProfile) => {
      const cur = voiceCallRef.current;
      if (!cur) return;
      if (!peer.online) {
        onNotify(`${peer.displayName} is currently offline.`);
        return;
      }
      sendWs({
        type: 'call:add-participant',
        callId: cur.callId,
        toScopeKey: peer.scopeKey,
      });
    },
    [onNotify, sendWs]
  );

  const toggleCallMic = useCallback(() => {
    setCallMicMuted((prev) => {
      const next = !prev;
      if (callLocalStreamRef.current) {
        callLocalStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      return next;
    });
  }, []);

  const toggleCallCamera = useCallback(() => {
    setCallCameraOff((prev) => {
      const next = !prev;
      if (callLocalStreamRef.current) {
        callLocalStreamRef.current.getVideoTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      return next;
    });
  }, []);

  // Switch Front / Back camera seamlessly without dropping active peer connections
  const switchCallCamera = useCallback(async () => {
    if (callScreenTrackRef.current) {
      onNotify('Stop screen sharing before switching camera.');
      return;
    }
    const nextFacing: 'user' | 'environment' =
      callFacingModeRef.current === 'user' ? 'environment' : 'user';
    try {
      let camStream: MediaStream;
      try {
        camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: nextFacing }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      const newVideoTrack = camStream.getVideoTracks()[0];
      if (!newVideoTrack) return;
      newVideoTrack.enabled = !callCameraOff;

      const curStream = callLocalStreamRef.current;
      const audioTracks = curStream ? curStream.getAudioTracks() : [];
      if (curStream) {
        curStream.getVideoTracks().forEach((old) => old.stop());
      }

      const nextStream = new MediaStream([...audioTracks, newVideoTrack]);
      callLocalStreamRef.current = nextStream;
      setCallLocalStream(nextStream);
      setCallFacingMode(nextFacing);

      let needsRenegotiation = false;
      for (const pc of callPcsRef.current.values()) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        } else {
          pc.addTrack(newVideoTrack, nextStream);
          needsRenegotiation = true;
        }
      }
      if (needsRenegotiation) {
        await renegotiateAllCallPeers();
      }
      onNotify(nextFacing === 'environment' ? 'Switched to back camera' : 'Switched to front camera');
    } catch {
      onNotify('Could not switch camera on this device.');
    }
  }, [callCameraOff, onNotify, renegotiateAllCallPeers]);

  // Screen Share during active call (replaces outgoing video track seamlessly & reverts on stop)
  const stopCallScreenShare = useCallback(async () => {
    const screenTrack = callScreenTrackRef.current;
    if (!screenTrack) return;
    callScreenTrackRef.current = null;
    try {
      screenTrack.onended = null;
      screenTrack.stop();
    } catch {
      // ignore
    }

    const curStream = callLocalStreamRef.current;
    const audioTracks = curStream ? curStream.getAudioTracks() : [];
    const restoredCam = callSavedCamTrackRef.current;
    callSavedCamTrackRef.current = null;

    if (restoredCam && restoredCam.readyState === 'live') {
      restoredCam.enabled = !callCameraOff;
      const nextStream = new MediaStream([...audioTracks, restoredCam]);
      callLocalStreamRef.current = nextStream;
      setCallLocalStream(nextStream);
      for (const pc of callPcsRef.current.values()) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(restoredCam).catch(() => null);
        }
      }
    } else {
      const nextStream = new MediaStream(audioTracks);
      callLocalStreamRef.current = nextStream;
      setCallLocalStream(nextStream);
      for (const pc of callPcsRef.current.values()) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(null).catch(() => null);
        }
      }
    }
    setCallScreenSharing(false);
    onNotify('Screen sharing stopped');
  }, [callCameraOff, onNotify]);

  const toggleCallScreenShare = useCallback(async () => {
    if (callScreenTrackRef.current) {
      await stopCallScreenShare();
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      onNotify('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;
      callScreenTrackRef.current = screenTrack;

      const curStream = callLocalStreamRef.current;
      const audioTracks = curStream ? curStream.getAudioTracks() : [];
      const existingCam = curStream?.getVideoTracks()[0] || null;
      if (existingCam && existingCam.readyState === 'live') {
        callSavedCamTrackRef.current = existingCam;
      }

      const nextStream = new MediaStream([...audioTracks, screenTrack]);
      callLocalStreamRef.current = nextStream;
      setCallLocalStream(nextStream);
      setCallScreenSharing(true);

      let needsRenegotiation = false;
      for (const pc of callPcsRef.current.values()) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(screenTrack);
        } else {
          pc.addTrack(screenTrack, nextStream);
          needsRenegotiation = true;
        }
      }
      if (needsRenegotiation) {
        await renegotiateAllCallPeers();
      }

      screenTrack.onended = () => {
        void stopCallScreenShare();
      };
      onNotify('Screen sharing started');
    } catch {
      onNotify('Screen sharing cancelled or unavailable.');
    }
  }, [onNotify, renegotiateAllCallPeers, stopCallScreenShare]);

  const enterRoom = useCallback(
    (room: LiveRoomState) => {
      onPauseFeedPlayback();
      setCachedRoomState(room);
      setActiveRoom(room);
      setRoomInvites((prev) => prev.filter((i) => i.roomId !== room.roomId));
      sendWs({ type: 'room:subscribe', roomId: room.roomId });
    },
    [onPauseFeedPlayback, sendWs]
  );

  const exitRoom = useCallback(async () => {
    const cur = activeRoomRef.current;
    setActiveRoom(null);
    if (cur) {
      try {
        await leaveLiveRoomApi(cur.roomId);
      } catch {
        // ignore network error on leave
      }
      onNotify(`Left Live Room #${cur.roomId}`);
    }
  }, [onNotify]);

  const closeRoom = useCallback(async () => {
    const cur = activeRoomRef.current;
    if (!cur) return;
    try {
      await closeLiveRoomApi(cur.roomId);
      setActiveRoom(null);
      onNotify(`Closed Live Room #${cur.roomId} for everyone`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Only the Room Host can close the room.');
    }
  }, [onNotify]);

  const sendRoomInvite = useCallback(
    async (roomId: string, targetScopeKey: string): Promise<boolean> => {
      try {
        const res = await sendRoomInviteApi(roomId, targetScopeKey);
        onNotify(
          res.online
            ? 'Live Room invite delivered!'
            : 'Invite queued — they will see it when they come online'
        );
        return true;
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not send invite.');
        return false;
      }
    },
    [onNotify]
  );

  const dismissRoomInvite = useCallback((inviteId: string) => {
    setRoomInvites((prev) => prev.filter((i) => i.inviteId !== inviteId));
  }, []);

  const acceptRoomInvite = useCallback(
    async (
      invite: RoomInviteNotification
    ): Promise<{ joined: boolean; needsPassword?: boolean; roomId?: string }> => {
      try {
        const check = await checkLiveRoomApi(invite.roomId);
        if (!check.exists) {
          dismissRoomInvite(invite.inviteId);
          onNotify(`Live Room #${invite.roomId} has already ended.`);
          return { joined: false };
        }
        if (check.isBlocked) {
          dismissRoomInvite(invite.inviteId);
          onNotify('You cannot join this room.');
          return { joined: false };
        }
        if (check.hasPassword) {
          return { joined: false, needsPassword: true, roomId: invite.roomId };
        }
        const res = await joinLiveRoomApi(invite.roomId);
        dismissRoomInvite(invite.inviteId);
        enterRoom(res.room);
        onNotify(`Joined ${res.room.name}`);
        return { joined: true };
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not join invited room.');
        return { joined: false };
      }
    },
    [dismissRoomInvite, enterRoom, onNotify]
  );

  const roomPlayNow = useCallback(
    (roomId: string, track: Track) => sendWs({ type: 'room:play-now', roomId, track }),
    [sendWs]
  );
  const roomQueueTrack = useCallback(
    (roomId: string, track: Track) => {
      sendWs({ type: 'room:queue-add', roomId, track });
      onNotify(`Queued "${track.title}"`);
    },
    [onNotify, sendWs]
  );
  const roomTogglePlayback = useCallback(
    (roomId: string) => sendWs({ type: 'room:playback-toggle', roomId }),
    [sendWs]
  );
  const roomSeekTrack = useCallback(
    (roomId: string, positionSec: number, durationSec?: number) =>
      sendWs({ type: 'room:seek', roomId, positionSec, durationSec }),
    [sendWs]
  );
  const roomNextTrack = useCallback(
    (roomId: string) => sendWs({ type: 'room:next', roomId }),
    [sendWs]
  );
  const roomChangeVolume = useCallback(
    (roomId: string, volume: number) => sendWs({ type: 'room:volume', roomId, volume }),
    [sendWs]
  );
  const roomSendSms = useCallback(
    (roomId: string, text: string) => sendWs({ type: 'room:sms', roomId, text }),
    [sendWs]
  );
  const roomUpdateMicState = useCallback(
    (roomId: string, micMuted: boolean, isSpeaking: boolean) =>
      sendWs({ type: 'room:mic-state', roomId, micMuted, isSpeaking }),
    [sendWs]
  );
  const roomRaiseHand = useCallback(
    (roomId: string, raised: boolean) =>
      sendWs({ type: 'room:raise-hand', roomId, raised }),
    [sendWs]
  );
  const roomToggleSpeakerPermission = useCallback(
    (roomId: string, targetScopeKey: string, allowed?: boolean) =>
      sendWs({
        type: 'room:toggle-speaker-permission',
        roomId,
        targetScopeKey,
        ...(typeof allowed === 'boolean' ? { allowed } : {}),
      }),
    [sendWs]
  );
  const roomToggleVoiceSelectionMode = useCallback(
    (roomId: string, hostSelectionVoice: boolean) =>
      sendWs({ type: 'room:toggle-voice-selection-mode', roomId, hostSelectionVoice }),
    [sendWs]
  );
  const roomUpdateMediaState = useCallback(
    (roomId: string, media: { videoEnabled?: boolean; screenSharing?: boolean }) =>
      sendWs({ type: 'room:media-state', roomId, ...media }),
    [sendWs]
  );
  const roomSendSignal = useCallback(
    (roomId: string, toScopeKey: string, signal: unknown) =>
      sendWs({ type: 'room:webrtc-signal', roomId, toScopeKey, signal }),
    [sendWs]
  );
  const registerRoomSignalListener = useCallback(
    (fn: ((ev: RoomWebRtcSignalEvent) => void) | null) => {
      roomSignalListenerRef.current = fn;
    },
    []
  );
  const roomToggleDjPermission = useCallback(
    (roomId: string, targetScopeKey: string) =>
      sendWs({ type: 'room:toggle-dj-permission', roomId, targetScopeKey }),
    [sendWs]
  );
  const roomHostMuteUser = useCallback(
    (roomId: string, targetScopeKey: string, muted: boolean) => {
      sendWs({ type: 'room:host-mute', roomId, targetScopeKey, muted });
      onNotify(muted ? 'Participant microphone muted' : 'Participant microphone allowed');
    },
    [onNotify, sendWs]
  );
  const roomKickUser = useCallback(
    (roomId: string, targetScopeKey: string) => {
      sendWs({ type: 'room:kick', roomId, targetScopeKey });
      onNotify('Participant kicked from room');
    },
    [onNotify, sendWs]
  );
  const roomBlockUser = useCallback(
    (roomId: string, targetScopeKey: string) => {
      sendWs({ type: 'room:block', roomId, targetScopeKey });
      onNotify('Participant blocked from this Room ID');
    },
    [onNotify, sendWs]
  );

  const roomRename = useCallback(
    (roomId: string, name: string) => {
      const clean = name.trim();
      if (!clean) return;
      sendWs({ type: 'room:rename', roomId, name: clean });
    },
    [sendWs]
  );

  const clearMonitoredRoom = useCallback(() => {
    setMonitoredRoom(null);
  }, []);

  return {
    friends,
    friendsLoading,
    dmThreads,
    dmLoadingPeer,
    groups,
    groupMessages,
    activeRoom,
    monitoredRoom,
    setMonitoredRoom,
    clearMonitoredRoom,
    roomInvites,
    voiceCall,
    waitingCall,
    callMicMuted,
    callCameraOff,
    callFacingMode,
    callScreenSharing,
    callMinimized,
    callLocalStream,
    callRemoteStream,
    callRemoteStreams,
    setCallMinimized,
    refreshFriends,
    refreshGroups,
    createGroup,
    loadGroupMessages,
    sendGroupMessage,
    startGroupCall,
    toggleFriend: handleToggleFriend,
    loadDmThread,
    sendDirectMessage,
    startVoiceCall,
    startVideoCall,
    acceptVoiceCall,
    declineOrEndVoiceCall,
    acceptWaitingCall,
    declineWaitingCall,
    addCallParticipant,
    toggleCallMic,
    toggleCallCamera,
    switchCallCamera,
    toggleCallScreenShare,
    enterRoom,
    exitRoom,
    closeRoom,
    sendRoomInvite,
    dismissRoomInvite,
    acceptRoomInvite,
    roomPlayNow,
    roomQueueTrack,
    roomTogglePlayback,
    roomSeekTrack,
    roomNextTrack,
    roomChangeVolume,
    roomSendSms,
    roomRename,
    roomUpdateMicState,
    roomRaiseHand,
    roomToggleSpeakerPermission,
    roomToggleVoiceSelectionMode,
    roomUpdateMediaState,
    roomSendSignal,
    registerRoomSignalListener,
    roomToggleDjPermission,
    roomHostMuteUser,
    roomKickUser,
    roomBlockUser,
    systemStatus,
    systemStatusResolved,
    refreshSystemStatus,
    systemWarningNonce,
    systemHelpNonce,
  };
}
