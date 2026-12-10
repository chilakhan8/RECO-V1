import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Ear,
  Eye,
  Headphones,
  HelpCircle,
  ImagePlus,
  Loader2,
  LogIn,
  Megaphone,
  MessageSquare,
  Mic,
  Music2,
  Phone,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
  Volume2,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import {
  adjustMemberSuspensionTimerApi,
  adminSongActionApi,
  fetchAdminHelplineThreadsApi,
  fetchAdminMemberChatsApi,
  fetchAdminMemberFriendsApi,
  fetchAdminMembersApi,
  fetchAdminNoticeBoardApi,
  fetchAdminRoomsApi,
  fetchAdminSongsApi,
  fetchAdminSuspensionsApi,
  fetchAdminWarningsApi,
  joinAdminRoomApi,
  listenAdminRoomApi,
  loadYouTubeIframeApi,
  markAdminHelplineReadApi,
  replyAdminHelplineApi,
  runAdminAiCommandApi,
  saveAdminNoticeBoardApi,
  sendAdminWarningApi,
  suspendAdminMemberApi,
  toggleMaintenanceApi,
  unlistenAdminRoomApi,
  unsuspendAdminMemberApi,
  uploadAdminSongApi,
  type YTPlayerInstance,
} from '../lib/api';
import type {
  AdminManagedSong,
  AdminMemberChatLog,
  AdminMemberEntry,
  AdminRoomMonitorEntry,
  AdminWarningMessage,
  HelpSmsThread,
  LiveRoomState,
  MaintenanceState,
  NoticeBoardState,
  SocialUserProfile,
  UserSuspensionRecord,
} from '../types';
import { CustomChangesStudio } from './CustomChangesStudio';
import { playVoiceAlert } from './SystemStatusOverlays';
import { TrackThumbnail } from './TrackThumbnail';

interface AdminPanelModalProps {
  open: boolean;
  ownerEmail: string;
  maintenance: MaintenanceState;
  noticeBoard?: NoticeBoardState;
  monitoredRoom?: LiveRoomState | null;
  helpSmsNonce: number;
  onClose: () => void;
  onMaintenanceUpdated: () => Promise<void>;
  onStartVoiceCall: (peer: SocialUserProfile) => void;
  onSetMonitoredRoom?: (room: LiveRoomState | null) => void;
  onOwnerJoinRoom?: (room: LiveRoomState) => void;
  onNotify: (msg: string) => void;
}

type AdminSection = 'music' | 'members';
type MemberSubTab = 'all' | 'warnings' | 'helpline';

function formatCountdownShort(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return 'Permanent';
  const diff = new Date(iso).getTime() - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) return 'Expired';
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  return `${mins}m ${secs}s`;
}

function formatTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatRoomDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function AdminPanelModal({
  open,
  ownerEmail,
  maintenance,
  noticeBoard,
  monitoredRoom = null,
  helpSmsNonce,
  onClose,
  onMaintenanceUpdated,
  onStartVoiceCall,
  onSetMonitoredRoom,
  onOwnerJoinRoom,
  onNotify,
}: AdminPanelModalProps) {
  const [section, setSection] = useState<AdminSection>('music');
  const [memberTab, setMemberTab] = useState<MemberSubTab>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Maintenance controls
  const [maintMinutes, setMaintMinutes] = useState(30);
  const [maintMessage, setMaintMessage] = useState(
    maintenance.message ||
      'We are performing scheduled upgrades to improve your RECO Pro experience. Thank you for your patience.'
  );
  const [maintBusy, setMaintBusy] = useState(false);

  // Custom Changes & AI Studio flow
  const [customConfirmOpen, setCustomConfirmOpen] = useState(false);
  const [customConfirmBusy, setCustomConfirmBusy] = useState(false);
  const [customStudioOpen, setCustomStudioOpen] = useState(false);

  // Music Library state
  const [songs, setSongs] = useState<AdminManagedSong[]>([]);
  const [songCounts, setSongCounts] = useState({ total: 0, active: 0, blocked: 0, deleted: 0 });
  const [songSearch, setSongSearch] = useState('');
  const [songsLoading, setSongsLoading] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadArtist, setUploadArtist] = useState('');
  const [uploadGenre, setUploadGenre] = useState('Pop');
  const [uploadLanguage, setUploadLanguage] = useState('Hindi');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [blockingSong, setBlockingSong] = useState<AdminManagedSong | null>(null);
  const [songBlockDuration, setSongBlockDuration] = useState<string>('60');
  const [songBlockPermanent, setSongBlockPermanent] = useState(false);
  const [songBlockReason, setSongBlockReason] = useState('Inappropriate content');

  // Integrated AI Chat Bar (adjacent to search bar)
  const [aiInput, setAiInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiHistory, setAiHistory] = useState<
    Array<{ id: string; role: 'admin' | 'ai'; text: string; ok?: boolean }>
  >([]);

  // Member Management state
  const [members, setMembers] = useState<AdminMemberEntry[]>([]);
  const [memberCounts, setMemberCounts] = useState({ total: 0, online: 0, suspended: 0 });
  const [memberSearch, setMemberSearch] = useState('');
  const [membersLoading, setMembersLoading] = useState(false);

  // Inspection modals (Friend List & Chat Logs)
  const [inspectFriendsFor, setInspectFriendsFor] = useState<AdminMemberEntry | null>(null);
  const [inspectedFriends, setInspectedFriends] = useState<SocialUserProfile[]>([]);
  const [inspectChatsFor, setInspectChatsFor] = useState<AdminMemberEntry | null>(null);
  const [inspectedChats, setInspectedChats] = useState<AdminMemberChatLog[]>([]);
  const [inspectLoading, setInspectLoading] = useState(false);

  // Suspend Member modal
  const [suspendingMember, setSuspendingMember] = useState<AdminMemberEntry | null>(null);
  const [suspendDurationValue, setSuspendDurationValue] = useState('60');
  const [suspendDurationUnit, setSuspendDurationUnit] = useState<'minutes' | 'hours' | 'days'>('minutes');
  const [suspendPermanent, setSuspendPermanent] = useState(false);
  const [suspendReason, setSuspendReason] = useState('Violation of RECO Pro community guidelines.');
  const [suspendBusy, setSuspendBusy] = useState(false);

  // Warning Management state
  const [warnings, setWarnings] = useState<AdminWarningMessage[]>([]);
  const [warnTargetScopeKey, setWarnTargetScopeKey] = useState('');
  const [warnText, setWarnText] = useState('');
  const [warnBusy, setWarnBusy] = useState(false);

  // Help SMS & Suspended Account Controls state
  const [helpThreads, setHelpThreads] = useState<HelpSmsThread[]>([]);
  const [selectedHelpScopeKey, setSelectedHelpScopeKey] = useState<string | null>(null);
  const [helpReplyText, setHelpReplyText] = useState('');
  const [helpReplyBusy, setHelpReplyBusy] = useState(false);
  const [suspensions, setSuspensions] = useState<UserSuspensionRecord[]>([]);
  const [adjustMinutesMap, setAdjustMinutesMap] = useState<Record<string, string>>({});

  // Notice Board (Launch Pop-up) state
  const [nbEnabled, setNbEnabled] = useState(Boolean(noticeBoard?.enabled));
  const [nbTitle, setNbTitle] = useState(noticeBoard?.title || '');
  const [nbText, setNbText] = useState(noticeBoard?.text || '');
  const [nbImageDataUrl, setNbImageDataUrl] = useState<string>(noticeBoard?.imageDataUrl || '');
  const [nbVoiceDataUrl, setNbVoiceDataUrl] = useState<string>(noticeBoard?.voiceDataUrl || '');
  const [nbSaving, setNbSaving] = useState(false);
  const [nbRecording, setNbRecording] = useState(false);
  const nbRecorderRef = useRef<MediaRecorder | null>(null);
  const nbChunksRef = useRef<Blob[]>([]);
  const nbImageInputRef = useRef<HTMLInputElement | null>(null);
  const nbVoiceInputRef = useRef<HTMLInputElement | null>(null);

  // Admin Room Monitoring state
  const [adminRooms, setAdminRooms] = useState<AdminRoomMonitorEntry[]>([]);
  const [adminRoomCounts, setAdminRoomCounts] = useState({ active: 0, ended: 0 });
  const [adminRoomsLoading, setAdminRoomsLoading] = useState(false);
  const [expandedRoomId, setExpandedRoomId] = useState<string | null>(null);
  const [expandedRoomView, setExpandedRoomView] = useState<'members' | 'chats'>('members');
  const [listeningBusyId, setListeningBusyId] = useState<string | null>(null);
  const [joiningBusyId, setJoiningBusyId] = useState<string | null>(null);

  // Covert Monitor Audio Engine refs
  const monitorAudioRef = useRef<HTMLAudioElement | null>(null);
  const monitorYtPlayerRef = useRef<YTPlayerInstance | null>(null);
  const monitorYtLoadedIdRef = useRef<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [open]);

  const loadSongs = useCallback(async (query = songSearch) => {
    setSongsLoading(true);
    try {
      const res = await fetchAdminSongsApi(query);
      setSongs(res.songs);
      setSongCounts(res.counts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load songs.');
    } finally {
      setSongsLoading(false);
    }
  }, [songSearch, onNotify]);

  const loadMembers = useCallback(async (query = memberSearch) => {
    setMembersLoading(true);
    try {
      const res = await fetchAdminMembersApi(query);
      setMembers(res.members);
      setMemberCounts(res.counts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load members.');
    } finally {
      setMembersLoading(false);
    }
  }, [memberSearch, onNotify]);

  const loadWarnings = useCallback(async () => {
    try {
      const res = await fetchAdminWarningsApi();
      setWarnings(res.warnings);
    } catch {
      // ignore
    }
  }, []);

  const loadHelplineAndSuspensions = useCallback(async () => {
    try {
      const [helpRes, suspRes] = await Promise.all([
        fetchAdminHelplineThreadsApi(),
        fetchAdminSuspensionsApi(),
      ]);
      setHelpThreads(helpRes.threads);
      setSuspensions(suspRes.suspensions);
    } catch {
      // ignore
    }
  }, []);

  const loadNoticeBoard = useCallback(async () => {
    try {
      const res = await fetchAdminNoticeBoardApi();
      const nb = res.noticeBoard;
      setNbEnabled(Boolean(nb.enabled));
      setNbTitle(nb.title || '');
      setNbText(nb.text || '');
      setNbImageDataUrl(nb.imageDataUrl || '');
      setNbVoiceDataUrl(nb.voiceDataUrl || '');
    } catch {
      // ignore
    }
  }, []);

  const loadAdminRooms = useCallback(async () => {
    setAdminRoomsLoading(true);
    try {
      const res = await fetchAdminRoomsApi();
      setAdminRooms(res.rooms);
      setAdminRoomCounts(res.counts);
    } catch {
      // ignore
    } finally {
      setAdminRoomsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadSongs('');
    void loadMembers('');
    void loadWarnings();
    void loadHelplineAndSuspensions();
    void loadNoticeBoard();
    void loadAdminRooms();
  }, [
    open,
    loadSongs,
    loadMembers,
    loadWarnings,
    loadHelplineAndSuspensions,
    loadNoticeBoard,
    loadAdminRooms,
  ]);

  // Periodically refresh Room Monitoring while Admin Panel is open
  useEffect(() => {
    if (!open) return;
    const t = window.setInterval(() => {
      void loadAdminRooms();
    }, 15000);
    return () => window.clearInterval(t);
  }, [open, loadAdminRooms]);

  // Covert Listen audio sync (plays room's current track silently in Owner's Admin Panel)
  const monitoredTrack = monitoredRoom?.nowPlaying?.track || null;
  const monitoredPlaying = Boolean(monitoredRoom?.nowPlaying && !monitoredRoom.nowPlaying.paused);
  const monitoredVideoId = monitoredTrack?.videoId || '';
  const monitoredAudioUrl = monitoredTrack?.audioUrl || '';

  useEffect(() => {
    if (!open || !monitoredRoom || !monitoredTrack) {
      if (monitorAudioRef.current) {
        monitorAudioRef.current.pause();
      }
      try {
        monitorYtPlayerRef.current?.pauseVideo?.();
      } catch {
        // ignore
      }
      return;
    }

    // Direct HTML5 audio track
    if (monitoredAudioUrl) {
      try {
        monitorYtPlayerRef.current?.pauseVideo?.();
      } catch {
        // ignore
      }
      const audioEl = monitorAudioRef.current;
      if (audioEl) {
        if (audioEl.src !== new URL(monitoredAudioUrl, window.location.origin).href) {
          audioEl.src = monitoredAudioUrl;
        }
        if (monitoredPlaying) {
          void audioEl.play().catch(() => {});
        } else {
          audioEl.pause();
        }
      }
      return;
    }

    // YouTube track covert playback
    if (monitorAudioRef.current) {
      monitorAudioRef.current.pause();
    }
    if (!monitoredVideoId) return;

    let cancelled = false;
    void loadYouTubeIframeApi()
      .then(() => {
        if (cancelled) return;
        const containerId = 'admin-covert-yt-player';
        if (!document.getElementById(containerId)) return;

        if (!monitorYtPlayerRef.current && window.YT?.Player) {
          monitorYtLoadedIdRef.current = monitoredVideoId;
          monitorYtPlayerRef.current = new window.YT.Player(containerId, {
            videoId: monitoredVideoId,
            playerVars: {
              autoplay: monitoredPlaying ? 1 : 0,
              controls: 0,
              playsinline: 1,
              rel: 0,
              modestbranding: 1,
            },
            events: {
              onReady: (ev) => {
                try {
                  ev.target.setVolume(70);
                  if (monitoredPlaying) ev.target.playVideo();
                } catch {
                  // ignore
                }
              },
            },
          });
        } else if (monitorYtPlayerRef.current) {
          if (monitorYtLoadedIdRef.current !== monitoredVideoId) {
            monitorYtLoadedIdRef.current = monitoredVideoId;
            monitorYtPlayerRef.current.loadVideoById?.(monitoredVideoId);
          }
          if (monitoredPlaying) {
            monitorYtPlayerRef.current.playVideo();
          } else {
            monitorYtPlayerRef.current.pauseVideo();
          }
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, monitoredRoom, monitoredTrack, monitoredAudioUrl, monitoredVideoId, monitoredPlaying]);

  useEffect(() => {
    if (!open && monitorYtPlayerRef.current) {
      try {
        monitorYtPlayerRef.current.destroy();
      } catch {
        // ignore
      }
      monitorYtPlayerRef.current = null;
      monitorYtLoadedIdRef.current = '';
    }
  }, [open]);

  useEffect(() => {
    if (!open || helpSmsNonce === 0) return;
    void loadHelplineAndSuspensions();
  }, [open, helpSmsNonce, loadHelplineAndSuspensions]);

  const selectedHelpThread = useMemo(
    () => helpThreads.find((t) => t.scopeKey === selectedHelpScopeKey) || helpThreads[0] || null,
    [helpThreads, selectedHelpScopeKey]
  );

  const unreadHelpCount = useMemo(
    () => helpThreads.reduce((acc, t) => acc + t.unreadForAdmin, 0),
    [helpThreads]
  );

  if (!open) return null;

  const handleNoticeImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4.5 * 1024 * 1024) {
      onNotify('Image must be under 4.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNbImageDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleNoticeVoiceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      onNotify('Voice message file must be under 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNbVoiceDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleToggleNoticeVoiceRecord = async () => {
    if (nbRecording) {
      nbRecorderRef.current?.stop();
      setNbRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify('Voice recording is not supported on this browser. Please upload an audio file.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      nbChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) nbChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(nbChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            setNbVoiceDataUrl(reader.result);
            onNotify('Voice notice recorded! Save to broadcast.');
          }
        };
        reader.readAsDataURL(blob);
      };
      nbRecorderRef.current = recorder;
      recorder.start();
      setNbRecording(true);
    } catch {
      onNotify('Microphone permission denied for voice notice recording.');
    }
  };

  const handleSaveNoticeBoard = async (overrideEnabled?: boolean) => {
    const nextEnabled = overrideEnabled !== undefined ? overrideEnabled : nbEnabled;
    setNbSaving(true);
    try {
      const res = await saveAdminNoticeBoardApi({
        enabled: nextEnabled,
        title: nbTitle.trim() || 'Announcement from RECO Pro',
        text: nbText.trim(),
        imageDataUrl: nbImageDataUrl || null,
        voiceDataUrl: nbVoiceDataUrl || null,
      });
      setNbEnabled(res.noticeBoard.enabled);
      await onMaintenanceUpdated();
      onNotify(
        res.noticeBoard.enabled
          ? 'Notice Board saved & broadcast to all users!'
          : 'Notice Board turned OFF.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save Notice Board.');
    } finally {
      setNbSaving(false);
    }
  };

  const handleCovertListen = async (roomId: string) => {
    setListeningBusyId(roomId);
    try {
      const res = await listenAdminRoomApi(roomId);
      onSetMonitoredRoom?.(res.room);
      onNotify(`Covertly listening to room #${roomId} (invisible to members).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not listen to room.');
    } finally {
      setListeningBusyId(null);
    }
  };

  const handleStopCovertListen = async () => {
    if (!monitoredRoom) return;
    const roomId = monitoredRoom.roomId;
    try {
      await unlistenAdminRoomApi(roomId);
    } catch {
      // ignore
    }
    onSetMonitoredRoom?.(null);
    onNotify(`Stopped covert monitoring of room #${roomId}.`);
  };

  const handleOwnerJoinRoom = async (roomId: string) => {
    setJoiningBusyId(roomId);
    try {
      if (monitoredRoom?.roomId === roomId) {
        onSetMonitoredRoom?.(null);
      }
      const res = await joinAdminRoomApi(roomId);
      onOwnerJoinRoom?.(res.room);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not join room as Owner.');
    } finally {
      setJoiningBusyId(null);
    }
  };

  const handleToggleMaintenance = async () => {
    setMaintBusy(true);
    try {
      const nextEnabled = !maintenance.enabled;
      await toggleMaintenanceApi({
        enabled: nextEnabled,
        durationMinutes: maintMinutes,
        message: maintMessage,
      });
      await onMaintenanceUpdated();
      onNotify(
        nextEnabled
          ? `Maintenance Mode enabled (${maintMinutes} min countdown)`
          : 'Maintenance Mode disabled — app is live'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update maintenance mode.');
    } finally {
      setMaintBusy(false);
    }
  };

  const handleRunAiCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = aiInput.trim();
    if (!cmd || aiBusy) return;
    setAiBusy(true);
    setAiInput('');
    setAiHistory((prev) => [
      ...prev.slice(-10),
      { id: `u-${Date.now()}`, role: 'admin', text: cmd },
    ]);
    try {
      const res = await runAdminAiCommandApi(cmd);
      setAiHistory((prev) => [
        ...prev.slice(-10),
        { id: `a-${Date.now()}`, role: 'ai', text: res.reply, ok: res.executed },
      ]);
      if (res.refreshSongs) void loadSongs(songSearch);
      if (res.refreshMembers) {
        void loadMembers(memberSearch);
        void loadWarnings();
        void loadHelplineAndSuspensions();
      }
      if (res.refreshMaintenance) void onMaintenanceUpdated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI command failed.';
      setAiHistory((prev) => [
        ...prev.slice(-10),
        { id: `e-${Date.now()}`, role: 'ai', text: msg, ok: false },
      ]);
    } finally {
      setAiBusy(false);
    }
  };

  const handleUploadSong = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || !uploadTitle.trim() || uploadBusy) return;
    setUploadBusy(true);
    try {
      const res = await uploadAdminSongApi(uploadFile, {
        title: uploadTitle.trim(),
        artist: uploadArtist.trim() || 'RECO Official',
        genre: uploadGenre,
        language: uploadLanguage,
      });
      onNotify(`Uploaded "${res.song.title}" as Song ID #${res.song.songId}`);
      setUploadFile(null);
      setUploadTitle('');
      setUploadArtist('');
      setUploadOpen(false);
      await loadSongs(songSearch);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadBusy(false);
    }
  };

  const handleSongAction = async (
    song: AdminManagedSong,
    action: 'delete' | 'block' | 'restore',
    options?: { durationMinutes?: number | null; reason?: string }
  ) => {
    try {
      await adminSongActionApi(song.songId, { action, ...options });
      onNotify(
        action === 'delete'
          ? `Deleted Song ID #${song.songId} (${song.title})`
          : action === 'block'
            ? `Blocked Song ID #${song.songId} (${song.title})`
            : `Restored Song ID #${song.songId} (${song.title})`
      );
      setBlockingSong(null);
      await loadSongs(songSearch);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update song.');
    }
  };

  const handleInspectFriends = async (member: AdminMemberEntry) => {
    setInspectFriendsFor(member);
    setInspectLoading(true);
    try {
      const res = await fetchAdminMemberFriendsApi(member.scopeKey);
      setInspectedFriends(res.friends);
    } catch {
      setInspectedFriends([]);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleInspectChats = async (member: AdminMemberEntry) => {
    setInspectChatsFor(member);
    setInspectLoading(true);
    try {
      const res = await fetchAdminMemberChatsApi(member.scopeKey);
      setInspectedChats(res.logs);
    } catch {
      setInspectedChats([]);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleConfirmSuspend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suspendingMember || suspendBusy) return;
    setSuspendBusy(true);
    try {
      const rawVal = Number(suspendDurationValue);
      const multiplier =
        suspendDurationUnit === 'days' ? 1440 : suspendDurationUnit === 'hours' ? 60 : 1;
      const durationMinutes =
        suspendPermanent || !Number.isFinite(rawVal) || rawVal <= 0 ? null : rawVal * multiplier;

      await suspendAdminMemberApi(suspendingMember.scopeKey, {
        durationMinutes,
        permanent: suspendPermanent,
        reason: suspendReason.trim() || 'Account suspended by administrator.',
      });
      onNotify(`Suspended ${suspendingMember.displayName}`);
      setSuspendingMember(null);
      await Promise.all([loadMembers(memberSearch), loadHelplineAndSuspensions()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not suspend member.');
    } finally {
      setSuspendBusy(false);
    }
  };

  const handleUnsuspend = async (scopeKey: string, label?: string) => {
    try {
      await unsuspendAdminMemberApi(scopeKey);
      onNotify(`Un-suspended ${label || scopeKey}`);
      await Promise.all([loadMembers(memberSearch), loadHelplineAndSuspensions()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not un-suspend account.');
    }
  };

  const handleAdjustTimer = async (
    scopeKey: string,
    payload: { reduceMinutes?: number; setDurationMinutes?: number }
  ) => {
    try {
      const res = await adjustMemberSuspensionTimerApi(scopeKey, payload);
      onNotify(res.unsuspended ? 'Suspension timer expired — account unlocked!' : 'Suspension timer updated');
      await Promise.all([loadMembers(memberSearch), loadHelplineAndSuspensions()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not adjust suspension timer.');
    }
  };

  const handleSendWarning = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warnTargetScopeKey || !warnText.trim() || warnBusy) return;
    setWarnBusy(true);
    try {
      await sendAdminWarningApi(warnTargetScopeKey, warnText.trim());
      setWarnText('');
      onNotify('Official Warning SMS delivered to member');
      await Promise.all([loadWarnings(), loadMembers(memberSearch)]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send warning.');
    } finally {
      setWarnBusy(false);
    }
  };

  const handleSendHelpReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedHelpThread || !helpReplyText.trim() || helpReplyBusy) return;
    setHelpReplyBusy(true);
    try {
      await replyAdminHelplineApi(selectedHelpThread.scopeKey, helpReplyText.trim());
      setHelpReplyText('');
      await loadHelplineAndSuspensions();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send reply.');
    } finally {
      setHelpReplyBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Owner Admin Panel"
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
    >
      <div className="w-full max-w-6xl h-[92dvh] rounded-2xl bg-[#F6F6F8] dark:bg-[#0D0D11] border border-black/[0.1] dark:border-white/[0.12] shadow-2xl flex flex-col overflow-hidden">
        {/* Top Owner Admin Header */}
        <header className="px-4 sm:px-6 py-3.5 bg-white dark:bg-[#14141A] border-b border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#FF3B5C] to-[#7C3AED] text-white flex items-center justify-center shadow-lg shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-[#111114] dark:text-white truncate">
                RECO Pro Owner Admin Panel
              </h1>
              <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                Owner Verified: {ownerEmail}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCustomConfirmOpen(true)}
              className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-[#FF3B5C] to-[#7C3AED] hover:opacity-95 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-opacity"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Custom Changes</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void loadSongs(songSearch);
                void loadMembers(memberSearch);
                void loadWarnings();
                void loadHelplineAndSuspensions();
                void onMaintenanceUpdated();
              }}
              className="h-9 px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-xs font-semibold text-[#111114] dark:text-white inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Panel"
              className="w-9 h-9 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-[#FF3B5C] hover:text-white text-zinc-600 dark:text-zinc-300 flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Scrollable Admin Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Global System Control: Maintenance Mode Master Switch */}
          <section className="rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    maintenance.enabled
                      ? 'bg-amber-500/20 text-amber-500'
                      : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-500'
                  }`}
                >
                  <Wrench className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white">
                      Global Maintenance Mode
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase tracking-wider ${
                        maintenance.enabled
                          ? 'bg-amber-500/20 text-amber-600 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {maintenance.enabled
                        ? `ACTIVE · ${formatCountdownShort(maintenance.endsAt, nowMs)}`
                        : 'System Live'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    One-click master switch blurs user screens with the Namaste logo, countdown timer &amp; voice alert.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={maintBusy}
                onClick={() => void handleToggleMaintenance()}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-colors shrink-0 ${
                  maintenance.enabled
                    ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                    : 'bg-amber-500 hover:bg-amber-600 text-black'
                }`}
              >
                {maintBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Power className="w-4 h-4" />
                )}
                <span>{maintenance.enabled ? 'Disable Maintenance' : 'Enable Maintenance'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-black/[0.06] dark:border-white/[0.06]">
              <div className="sm:col-span-4 flex items-center gap-2">
                <label className="text-[11px] font-semibold text-zinc-500 whitespace-nowrap">
                  Duration (min):
                </label>
                <input
                  type="number"
                  min={1}
                  max={43200}
                  value={maintMinutes}
                  onChange={(e) => setMaintMinutes(Math.max(1, Number(e.target.value) || 15))}
                  className="w-24 h-9 px-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#111114] dark:text-white"
                />
                <div className="flex items-center gap-1">
                  {[15, 30, 60].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMaintMinutes(m)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-mono font-semibold ${
                        maintMinutes === m
                          ? 'bg-[#FF3B5C] text-white'
                          : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-500'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
              <div className="sm:col-span-8">
                <input
                  type="text"
                  value={maintMessage}
                  onChange={(e) => setMaintMessage(e.target.value)}
                  placeholder="Maintenance announcement message..."
                  className="w-full h-9 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
                />
              </div>
            </div>
          </section>

          {/* Primary Admin Section Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSection('music')}
              className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
                section === 'music'
                  ? 'bg-[#FF3B5C] text-white shadow-sm'
                  : 'bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <Music2 className="w-4 h-4" />
              <span>Music Library Management</span>
              <span className="font-mono text-[11px] opacity-85">({songCounts.total})</span>
            </button>

            <button
              type="button"
              onClick={() => setSection('members')}
              className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors ${
                section === 'members'
                  ? 'bg-[#FF3B5C] text-white shadow-sm'
                  : 'bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Member Management</span>
              <span className="font-mono text-[11px] opacity-85">
                ({memberCounts.online} online / {memberCounts.total})
              </span>
              {unreadHelpCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-400 text-black text-[10px] font-bold">
                  {unreadHelpCount} Help
                </span>
              )}
            </button>
          </div>

          {/* ==================== SECTION 1: MUSIC LIBRARY MANAGEMENT ==================== */}
          {section === 'music' && (
            <section className="rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#111114] dark:text-white">
                    Global Music Library &amp; AI Command Bar
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Active: {songCounts.active} · Blocked: {songCounts.blocked} · Deleted: {songCounts.deleted}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setUploadOpen((v) => !v)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" />
                  <span>{uploadOpen ? 'Close Uploader' : 'Upload Song'}</span>
                </button>
              </div>

              {/* Search Bar + Integrated AI Chat Bar (Directly Adjacent) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {/* Song Search Bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadSongs(songSearch);
                  }}
                  className="flex items-center gap-2 p-2 rounded-xl bg-black/[0.03] dark:bg-white/[0.05] border border-black/[0.08] dark:border-white/[0.08]"
                >
                  <Search className="w-4 h-4 text-zinc-400 ml-1.5 shrink-0" />
                  <input
                    type="text"
                    value={songSearch}
                    onChange={(e) => {
                      setSongSearch(e.target.value);
                      void loadSongs(e.target.value);
                    }}
                    placeholder="Search songs by ID (e.g. 101), title, or artist..."
                    className="flex-1 bg-transparent text-xs text-[#111114] dark:text-white placeholder:text-zinc-400 focus:outline-none min-w-0"
                  />
                  {songSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setSongSearch('');
                        void loadSongs('');
                      }}
                      className="text-zinc-400 hover:text-zinc-200 p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </form>

                {/* Integrated AI Chat Bar (SMS-style Admin Commands) */}
                <form
                  onSubmit={handleRunAiCommand}
                  className="flex items-center gap-2 p-2 rounded-xl bg-gradient-to-r from-[#FF3B5C]/[0.08] to-[#7C3AED]/[0.08] border border-[#FF3B5C]/30"
                >
                  <Bot className="w-4 h-4 text-[#FF3B5C] ml-1.5 shrink-0" />
                  <input
                    type="text"
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    placeholder='AI Command SMS (e.g. "delete song ID 101", "block song 104 for 2h")'
                    className="flex-1 bg-transparent text-xs text-[#111114] dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none min-w-0"
                  />
                  <button
                    type="submit"
                    disabled={aiBusy || !aiInput.trim()}
                    className="h-8 px-3 rounded-lg bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-45 shrink-0"
                  >
                    {aiBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    <span>Run</span>
                  </button>
                </form>
              </div>

              {/* AI Chat Command Log */}
              {aiHistory.length > 0 && (
                <div className="rounded-xl bg-black/[0.03] dark:bg-black/40 border border-black/[0.06] dark:border-white/[0.08] p-3 space-y-2 max-h-40 overflow-y-auto">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                      AI Command Feed
                    </span>
                    <button
                      type="button"
                      onClick={() => setAiHistory([])}
                      className="text-[10px] text-zinc-400 hover:text-zinc-200"
                    >
                      Clear
                    </button>
                  </div>
                  {aiHistory.map((item) => (
                    <div
                      key={item.id}
                      className={`text-xs px-2.5 py-1.5 rounded-lg ${
                        item.role === 'admin'
                          ? 'bg-[#FF3B5C]/12 text-[#111114] dark:text-white font-medium'
                          : item.ok === false
                            ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                            : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      <span className="font-bold mr-1.5">
                        {item.role === 'admin' ? 'You:' : 'AI:'}
                      </span>
                      <span>{item.text}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Upload Song Panel */}
              {uploadOpen && (
                <form
                  onSubmit={handleUploadSong}
                  className="p-4 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.08] dark:border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setUploadFile(f);
                      if (f && !uploadTitle) {
                        setUploadTitle(f.name.replace(/\.[^.]+$/, ''));
                      }
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="sm:col-span-2 h-10 px-3 rounded-xl border border-dashed border-[#FF3B5C]/50 text-xs font-semibold text-[#FF3B5C] truncate"
                  >
                    {uploadFile ? `Selected: ${uploadFile.name}` : 'Choose Audio File (MP3/WAV/M4A)'}
                  </button>
                  <input
                    type="text"
                    required
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    placeholder="Song Title"
                    className="h-10 px-3 rounded-xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
                  />
                  <input
                    type="text"
                    value={uploadArtist}
                    onChange={(e) => setUploadArtist(e.target.value)}
                    placeholder="Artist Name"
                    className="h-10 px-3 rounded-xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
                  />
                  <input
                    type="text"
                    value={uploadLanguage}
                    onChange={(e) => setUploadLanguage(e.target.value)}
                    placeholder="Language"
                    className="h-10 px-3 rounded-xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
                  />
                  <button
                    type="submit"
                    disabled={uploadBusy || !uploadFile || !uploadTitle.trim()}
                    className="h-10 px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold disabled:opacity-45 inline-flex items-center justify-center gap-1.5"
                  >
                    {uploadBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                    <span>Publish</span>
                  </button>
                </form>
              )}

              {/* Songs List */}
              {songsLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-xs text-zinc-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading global song catalog…</span>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] max-h-[420px] overflow-y-auto pr-1">
                  {songs.map((song) => (
                    <div
                      key={`${song.songId}-${song.videoId}`}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="px-2 py-1 rounded-lg bg-black/[0.06] dark:bg-white/[0.08] font-mono text-[11px] font-bold text-[#111114] dark:text-white shrink-0">
                          ID {song.songId}
                        </span>
                        <TrackThumbnail
                          src={song.thumbnail}
                          alt={song.title}
                          className="w-10 h-10 rounded-lg object-cover shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-xs sm:text-sm font-semibold text-[#111114] dark:text-white truncate">
                              {song.title}
                            </p>
                            {song.status === 'blocked' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300 text-[10px] font-bold shrink-0">
                                Blocked · {formatCountdownShort(song.blockedUntil, nowMs)}
                              </span>
                            )}
                            {song.status === 'deleted' && (
                              <span className="px-1.5 py-0.5 rounded bg-[#FF3B5C]/20 text-[#FF3B5C] text-[10px] font-bold shrink-0">
                                Deleted
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {song.artist} · {song.language || 'Global'} · {song.source === 'admin_upload' ? 'Admin Upload' : 'Catalog'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {song.status === 'active' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setBlockingSong(song);
                                setSongBlockDuration('60');
                                setSongBlockPermanent(false);
                                setSongBlockReason('Inappropriate content');
                              }}
                              className="h-8 px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Block</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSongAction(song, 'delete')}
                              className="h-8 px-2.5 rounded-lg bg-[#FF3B5C]/15 hover:bg-[#FF3B5C]/25 text-[#FF3B5C] text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSongAction(song, 'restore')}
                            className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restore</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {songs.length === 0 && (
                    <p className="py-8 text-center text-xs text-zinc-500">No matching songs found.</p>
                  )}
                </div>
              )}
            </section>
          )}

          {/* ==================== SECTION 2: MEMBER MANAGEMENT ==================== */}
          {section === 'members' && (
            <section className="space-y-4">
              {/* Member Sub-Tabs */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMemberTab('all')}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                    memberTab === 'all'
                      ? 'bg-[#111114] dark:bg-white text-white dark:text-[#111114]'
                      : 'bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>All Members ({memberCounts.total})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMemberTab('warnings')}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                    memberTab === 'warnings'
                      ? 'bg-[#111114] dark:bg-white text-white dark:text-[#111114]'
                      : 'bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Warning Management ({warnings.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMemberTab('helpline')}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                    memberTab === 'helpline'
                      ? 'bg-[#111114] dark:bg-white text-white dark:text-[#111114]'
                      : 'bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>Help, Suspended, Notice &amp; Rooms</span>
                  {(unreadHelpCount > 0 || suspensions.length > 0 || adminRoomCounts.active > 0) && (
                    <span className="px-1.5 py-0.5 rounded bg-[#FF3B5C] text-white text-[10px] font-bold">
                      {unreadHelpCount + suspensions.length + adminRoomCounts.active}
                    </span>
                  )}
                </button>
              </div>

              {/* TAB 1: ALL MEMBERS */}
              {memberTab === 'all' && (
                <div className="rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold">
                        Live Online: {memberCounts.online}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] text-[#111114] dark:text-white font-bold">
                        Total Members: {memberCounts.total}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-[#FF3B5C]/15 text-[#FF3B5C] font-bold">
                        Suspended: {memberCounts.suspended}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 px-3 h-9 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.08] w-full sm:w-72">
                      <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <input
                        type="text"
                        value={memberSearch}
                        onChange={(e) => {
                          setMemberSearch(e.target.value);
                          void loadMembers(e.target.value);
                        }}
                        placeholder="Search member by name or ID..."
                        className="flex-1 bg-transparent text-xs text-[#111114] dark:text-white focus:outline-none min-w-0"
                      />
                    </div>
                  </div>

                  {membersLoading ? (
                    <div className="py-10 flex items-center justify-center gap-2 text-xs text-zinc-500">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Loading members…</span>
                    </div>
                  ) : (
                    <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] max-h-[440px] overflow-y-auto pr-1">
                      {members.map((m) => {
                        const isSelfOwner =
                          m.email?.toLowerCase() === ownerEmail.toLowerCase();
                        return (
                          <div
                            key={m.scopeKey}
                            className="py-3 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <div className="relative shrink-0">
                                <img
                                  src={m.avatarUrl}
                                  alt={m.displayName}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-full object-cover"
                                />
                                <span
                                  className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-[#14141A] ${
                                    m.online ? 'bg-emerald-500' : 'bg-zinc-400'
                                  }`}
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <p className="text-xs sm:text-sm font-bold text-[#111114] dark:text-white truncate">
                                    {m.displayName}
                                  </p>
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.08] text-zinc-500 dark:text-zinc-300">
                                    {m.publicId}
                                  </span>
                                  {m.suspension && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#FF3B5C]/20 text-[#FF3B5C] text-[10px] font-bold">
                                      Suspended · {formatCountdownShort(m.suspension.untilAt, nowMs)}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                  {m.handle} {m.email ? `· ${m.email}` : ''} · {m.friendCount} friends · {m.warningCount} warnings
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleInspectFriends(m)}
                                className="h-8 px-2.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-[11px] font-semibold text-[#111114] dark:text-white inline-flex items-center gap-1"
                              >
                                <Users className="w-3.5 h-3.5" />
                                <span>Friends</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleInspectChats(m)}
                                className="h-8 px-2.5 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-[11px] font-semibold text-[#111114] dark:text-white inline-flex items-center gap-1"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Chats</span>
                              </button>
                              {!isSelfOwner && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onStartVoiceCall({
                                        scopeKey: m.scopeKey,
                                        publicId: m.publicId,
                                        uid: m.uid,
                                        displayName: m.displayName,
                                        handle: m.handle,
                                        avatarUrl: m.avatarUrl,
                                        bio: '',
                                        online: m.online,
                                        lastSeenAt: m.lastSeenAt,
                                        isFriend: false,
                                        songBioTracks: [],
                                        songStatus: null,
                                        followedArtists: [],
                                      });
                                      onClose();
                                    }}
                                    className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                    <span>Call</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setWarnTargetScopeKey(m.scopeKey);
                                      setMemberTab('warnings');
                                    }}
                                    className="h-8 px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    <span>Warn</span>
                                  </button>
                                  {m.suspension ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleUnsuspend(m.scopeKey, m.displayName)}
                                      className="h-8 px-2.5 rounded-lg bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                                    >
                                      <UserCheck className="w-3.5 h-3.5" />
                                      <span>Un-suspend</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSuspendingMember(m);
                                        setSuspendDurationValue('60');
                                        setSuspendDurationUnit('minutes');
                                        setSuspendPermanent(false);
                                        setSuspendReason('Violation of RECO Pro community guidelines.');
                                      }}
                                      className="h-8 px-2.5 rounded-lg bg-[#FF3B5C]/15 hover:bg-[#FF3B5C]/25 text-[#FF3B5C] text-[11px] font-semibold inline-flex items-center gap-1"
                                    >
                                      <ShieldAlert className="w-3.5 h-3.5" />
                                      <span>Suspend</span>
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {members.length === 0 && (
                        <p className="py-8 text-center text-xs text-zinc-500">No members found.</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: WARNING MANAGEMENT */}
              {memberTab === 'warnings' && (
                <div className="rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white">
                      Warning Management
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Warnings appear immediately inside a dedicated &ldquo;Warning Management&rdquo; thread in the member&apos;s Chat tab.
                    </p>
                  </div>

                  <form onSubmit={handleSendWarning} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <select
                      value={warnTargetScopeKey}
                      onChange={(e) => setWarnTargetScopeKey(e.target.value)}
                      required
                      className="sm:col-span-4 h-10 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
                    >
                      <option value="">Select target member…</option>
                      {members.map((m) => (
                        <option key={m.scopeKey} value={m.scopeKey}>
                          {m.displayName} ({m.publicId})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={warnText}
                      onChange={(e) => setWarnText(e.target.value)}
                      placeholder="Write official warning SMS message..."
                      className="sm:col-span-6 h-10 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={warnBusy || !warnTargetScopeKey || !warnText.trim()}
                      className="sm:col-span-2 h-10 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
                    >
                      {warnBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      <span>Send Warning</span>
                    </button>
                  </form>

                  <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] max-h-80 overflow-y-auto">
                    {warnings.map((w) => (
                      <div key={w.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-[#111114] dark:text-white">
                              {w.targetName}
                            </span>
                            <span className="font-mono text-[10px] text-zinc-500">
                              {w.targetPublicId}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                                w.read
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                              }`}
                            >
                              {w.read ? 'Read' : 'Unread'}
                            </span>
                          </div>
                          <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-1">{w.text}</p>
                        </div>
                        <span className="text-[10px] text-zinc-400 shrink-0">
                          {formatTime(w.createdAt)}
                        </span>
                      </div>
                    ))}
                    {warnings.length === 0 && (
                      <p className="py-8 text-center text-xs text-zinc-500">
                        No warnings issued yet.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: HELP SMS + SUSPENDED CONTROLS + NOTICE BOARD + ROOM MONITORING */}
              {memberTab === 'helpline' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                    {/* Left: Help SMS (Owner Support Helpline Admin View) */}
                    <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] p-4 flex flex-col gap-3 min-h-[420px]">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="font-display text-sm font-bold text-[#111114] dark:text-white flex items-center gap-1.5">
                          <MessageSquare className="w-4 h-4 text-[#FF3B5C]" />
                          <span>Help SMS (Owner Support Helpline)</span>
                        </h3>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          Text-only help requests and suspension appeals from members
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 flex-1 min-h-0">
                      {/* Thread List */}
                      <div className="sm:col-span-5 border border-black/[0.06] dark:border-white/[0.08] rounded-xl overflow-y-auto max-h-80 divide-y divide-black/[0.06] dark:divide-white/[0.06]">
                        {helpThreads.map((t) => {
                          const active = selectedHelpThread?.scopeKey === t.scopeKey;
                          return (
                            <button
                              key={t.scopeKey}
                              type="button"
                              onClick={() => {
                                setSelectedHelpScopeKey(t.scopeKey);
                                if (t.unreadForAdmin > 0) {
                                  void markAdminHelplineReadApi(t.scopeKey).then(() =>
                                    loadHelplineAndSuspensions()
                                  );
                                }
                              }}
                              className={`w-full p-2.5 text-left transition-colors ${
                                active
                                  ? 'bg-[#FF3B5C]/12'
                                  : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-xs font-bold text-[#111114] dark:text-white truncate">
                                  {t.displayName}
                                </span>
                                {t.unreadForAdmin > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-[#FF3B5C] text-white text-[10px] font-bold">
                                    {t.unreadForAdmin}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] font-mono text-zinc-500 truncate">
                                {t.publicId} {t.suspended ? '· SUSPENDED' : ''}
                              </p>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                                {t.messages[t.messages.length - 1]?.text || ''}
                              </p>
                            </button>
                          );
                        })}
                        {helpThreads.length === 0 && (
                          <p className="p-6 text-center text-xs text-zinc-500">
                            No Help SMS requests yet.
                          </p>
                        )}
                      </div>

                      {/* Active Help Thread Messages & Reply */}
                      <div className="sm:col-span-7 border border-black/[0.06] dark:border-white/[0.08] rounded-xl flex flex-col max-h-80 overflow-hidden">
                        {selectedHelpThread ? (
                          <>
                            <div className="px-3 py-2 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between bg-black/[0.02] dark:bg-white/[0.03]">
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-[#111114] dark:text-white truncate">
                                  {selectedHelpThread.displayName}
                                </p>
                                <p className="text-[10px] font-mono text-zinc-500 truncate">
                                  {selectedHelpThread.publicId}
                                </p>
                              </div>
                              {selectedHelpThread.suspended && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleUnsuspend(
                                      selectedHelpThread.scopeKey,
                                      selectedHelpThread.displayName
                                    )
                                  }
                                  className="px-2 py-1 rounded-lg bg-emerald-500 text-white text-[10px] font-bold"
                                >
                                  Quick Un-suspend
                                </button>
                              )}
                            </div>
                            <div className="flex-1 overflow-y-auto p-3 space-y-2">
                              {selectedHelpThread.messages.map((msg) => (
                                <div
                                  key={msg.id}
                                  className={`flex flex-col ${
                                    msg.from === 'admin' ? 'items-end' : 'items-start'
                                  }`}
                                >
                                  <div
                                    className={`max-w-[85%] px-3 py-2 rounded-xl text-xs ${
                                      msg.from === 'admin'
                                        ? 'bg-[#FF3B5C] text-white'
                                        : 'bg-black/[0.06] dark:bg-white/[0.1] text-[#111114] dark:text-white'
                                    }`}
                                  >
                                    {msg.text}
                                  </div>
                                  <span className="text-[9px] text-zinc-400 mt-0.5">
                                    {formatTime(msg.createdAt)}
                                  </span>
                                </div>
                              ))}
                            </div>
                            <form
                              onSubmit={handleSendHelpReply}
                              className="p-2 border-t border-black/[0.06] dark:border-white/[0.08] flex items-center gap-2"
                            >
                              <input
                                type="text"
                                value={helpReplyText}
                                onChange={(e) => setHelpReplyText(e.target.value)}
                                placeholder="Reply as Owner Support Helpline..."
                                className="flex-1 h-9 px-3 rounded-lg bg-black/[0.04] dark:bg-white/[0.07] text-xs text-[#111114] dark:text-white focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={helpReplyBusy || !helpReplyText.trim()}
                                className="h-9 px-3 rounded-lg bg-[#FF3B5C] text-white text-xs font-semibold disabled:opacity-45"
                              >
                                <Send className="w-3.5 h-3.5" />
                              </button>
                            </form>
                          </>
                        ) : (
                          <div className="flex-1 flex items-center justify-center p-6 text-xs text-zinc-500 text-center">
                            Select a user request to view and reply.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Suspended Account Controls (Directly next to Support Helpline) */}
                  <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] p-4 flex flex-col gap-3 min-h-[420px]">
                    <div>
                      <h3 className="font-display text-sm font-bold text-[#111114] dark:text-white flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-[#FF3B5C]" />
                        <span>Suspended Account Controls ({suspensions.length})</span>
                      </h3>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Un-suspend accounts or reduce/adjust active suspension timers
                      </p>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2.5 max-h-80 pr-0.5">
                      {suspensions.map((s) => (
                        <div
                          key={s.scopeKey}
                          className="p-3 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-[#FF3B5C]/25 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#111114] dark:text-white truncate">
                                {s.displayName || s.scopeKey}
                              </p>
                              <p className="text-[10px] font-mono text-zinc-500 truncate">
                                {s.publicId || s.scopeKey}
                              </p>
                            </div>
                            <span className="px-2 py-0.5 rounded-lg bg-[#FF3B5C]/15 text-[#FF3B5C] font-mono text-[10px] font-bold shrink-0">
                              {s.permanent ? 'Permanent' : formatCountdownShort(s.untilAt, nowMs)}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-600 dark:text-zinc-300 leading-snug">
                            Reason: {s.reason}
                          </p>

                          {/* Reduce / Adjust Timer + Un-suspend Controls */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleUnsuspend(s.scopeKey, s.displayName)}
                              className="h-7 px-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Un-suspend</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleAdjustTimer(s.scopeKey, { reduceMinutes: 15 })
                              }
                              className="h-7 px-2 rounded-lg bg-black/[0.06] dark:bg-white/[0.09] text-[10px] font-mono font-semibold text-[#111114] dark:text-white"
                            >
                              -15m
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleAdjustTimer(s.scopeKey, { reduceMinutes: 60 })
                              }
                              className="h-7 px-2 rounded-lg bg-black/[0.06] dark:bg-white/[0.09] text-[10px] font-mono font-semibold text-[#111114] dark:text-white"
                            >
                              -1h
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleAdjustTimer(s.scopeKey, { reduceMinutes: 1440 })
                              }
                              className="h-7 px-2 rounded-lg bg-black/[0.06] dark:bg-white/[0.09] text-[10px] font-mono font-semibold text-[#111114] dark:text-white"
                            >
                              -24h
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            <input
                              type="number"
                              min={1}
                              value={adjustMinutesMap[s.scopeKey] || ''}
                              onChange={(e) =>
                                setAdjustMinutesMap((prev) => ({
                                  ...prev,
                                  [s.scopeKey]: e.target.value,
                                }))
                              }
                              placeholder="Set new mins..."
                              className="flex-1 h-7 px-2 rounded-lg bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.1] text-[11px] font-mono text-[#111114] dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const mins = Number(adjustMinutesMap[s.scopeKey]);
                                if (!Number.isFinite(mins) || mins <= 0) return;
                                void handleAdjustTimer(s.scopeKey, { setDurationMinutes: mins });
                                setAdjustMinutesMap((prev) => ({ ...prev, [s.scopeKey]: '' }));
                              }}
                              className="h-7 px-2.5 rounded-lg bg-amber-500 text-black text-[10px] font-bold"
                            >
                              Set Timer
                            </button>
                          </div>
                        </div>
                      ))}
                      {suspensions.length === 0 && (
                        <div className="py-12 text-center text-xs text-zinc-500">
                          No accounts are currently suspended.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                  {/* ==================== NOTICE BOARD (BELOW SUSPENDED ID LIST) ==================== */}
                  <div className="rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#FF3B5C]/15 text-[#FF3B5C] flex items-center justify-center shrink-0">
                          <Megaphone className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white">
                            Notice Board (App Launch Pop-up)
                          </h3>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Master switch for text, image, and voice notices shown automatically when users open RECO Pro
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={nbSaving}
                        onClick={() => {
                          const next = !nbEnabled;
                          setNbEnabled(next);
                          void handleSaveNoticeBoard(next);
                        }}
                        className={`min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 transition-colors ${
                          nbEnabled
                            ? 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-md shadow-emerald-500/20'
                            : 'bg-black/[0.07] dark:bg-white/[0.1] text-zinc-700 dark:text-zinc-200'
                        }`}
                      >
                        <Power className="w-4 h-4" />
                        <span>{nbEnabled ? 'Notice Master: ON' : 'Notice Master: OFF'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      {/* Left: Title & Message Text */}
                      <div className="lg:col-span-7 space-y-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                            Notice Title
                          </label>
                          <input
                            type="text"
                            value={nbTitle}
                            onChange={(e) => setNbTitle(e.target.value)}
                            placeholder="e.g. Weekend Live Room Event or New Update"
                            className="w-full h-10 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1">
                            Notice Text Message
                          </label>
                          <textarea
                            rows={4}
                            value={nbText}
                            onChange={(e) => setNbText(e.target.value)}
                            placeholder="Write announcement text shown in the launch pop-up..."
                            className="w-full p-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white resize-none"
                          />
                        </div>
                      </div>

                      {/* Right: Image & Voice Message Uploads */}
                      <div className="lg:col-span-5 space-y-3">
                        {/* Image Upload */}
                        <div className="rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.07] dark:border-white/[0.08] p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#111114] dark:text-white flex items-center gap-1.5">
                              <ImagePlus className="w-3.5 h-3.5 text-[#FF3B5C]" />
                              <span>Notice Image</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                ref={nbImageInputRef}
                                type="file"
                                accept="image/*"
                                onChange={handleNoticeImageUpload}
                                className="hidden"
                              />
                              <button
                                type="button"
                                onClick={() => nbImageInputRef.current?.click()}
                                className="h-8 px-2.5 rounded-lg bg-black/[0.07] dark:bg-white/[0.1] text-[11px] font-semibold text-[#111114] dark:text-white"
                              >
                                Upload Image
                              </button>
                              {nbImageDataUrl && (
                                <button
                                  type="button"
                                  onClick={() => setNbImageDataUrl('')}
                                  className="h-8 px-2 rounded-lg bg-red-500/15 text-red-500 text-[11px] font-semibold"
                                >
                                  Remove
                                </button>
                              )}
                            </div>
                          </div>
                          {nbImageDataUrl && (
                            <img
                              src={nbImageDataUrl}
                              alt="Notice preview"
                              referrerPolicy="no-referrer"
                              className="w-full max-h-28 object-cover rounded-lg border border-black/10 dark:border-white/10"
                            />
                          )}
                        </div>

                        {/* Voice Message Record / Upload */}
                        <div className="rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.07] dark:border-white/[0.08] p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#111114] dark:text-white flex items-center gap-1.5">
                              <Volume2 className="w-3.5 h-3.5 text-amber-500" />
                              <span>Voice Notice</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <input
                                ref={nbVoiceInputRef}
                                type="file"
                                accept="audio/*"
                                onChange={handleNoticeVoiceUpload}
                                className="hidden"
                              />
                              <button
                                type="button"
                                onClick={() => void handleToggleNoticeVoiceRecord()}
                                className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                                  nbRecording
                                    ? 'bg-[#FF3B5C] text-white animate-pulse'
                                    : 'bg-black/[0.07] dark:bg-white/[0.1] text-[#111114] dark:text-white'
                                }`}
                              >
                                {nbRecording ? <Square className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                                <span>{nbRecording ? 'Stop Rec' : 'Record'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => nbVoiceInputRef.current?.click()}
                                className="h-8 px-2.5 rounded-lg bg-black/[0.07] dark:bg-white/[0.1] text-[11px] font-semibold text-[#111114] dark:text-white"
                              >
                                Upload Audio
                              </button>
                              {nbVoiceDataUrl && (
                                <button
                                  type="button"
                                  onClick={() => setNbVoiceDataUrl('')}
                                  className="h-8 px-2 rounded-lg bg-red-500/15 text-red-500 text-[11px] font-semibold"
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>
                          {nbVoiceDataUrl && (
                            <audio
                              controls
                              src={nbVoiceDataUrl}
                              className="w-full h-9"
                              preload="metadata"
                            />
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Saving with Master ON immediately displays this notice to active &amp; launching users.
                      </p>
                      <button
                        type="button"
                        disabled={nbSaving}
                        onClick={() => void handleSaveNoticeBoard()}
                        className="min-h-[40px] px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
                      >
                        {nbSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        <span>Save &amp; Broadcast Notice</span>
                      </button>
                    </div>
                  </div>

                  {/* ==================== ROOM MONITORING GRID (BELOW SUSPENDED IDs) ==================== */}
                  <div className="rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-500 dark:text-indigo-400 flex items-center justify-center shrink-0">
                          <Radio className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white flex items-center gap-2">
                            <span>Room Monitoring</span>
                            <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                              {adminRoomCounts.active} Active
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-black/[0.06] dark:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 text-[10px] font-bold">
                              {adminRoomCounts.ended} History
                            </span>
                          </h3>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Inspect active &amp; historical rooms, member lists, chat logs, covertly Listen, or Join with full Owner Host control
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={adminRoomsLoading}
                        onClick={() => void loadAdminRooms()}
                        className="min-h-[38px] px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] text-xs font-semibold text-[#111114] dark:text-white inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${adminRoomsLoading ? 'animate-spin' : ''}`} />
                        <span>Refresh Rooms</span>
                      </button>
                    </div>

                    {/* Active Covert Listening Bar */}
                    {monitoredRoom && (
                      <div className="rounded-2xl bg-gradient-to-r from-indigo-600/15 via-purple-600/10 to-transparent border border-indigo-500/35 p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                            <Ear className="w-4 h-4 text-indigo-500 dark:text-indigo-300 shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#111114] dark:text-white truncate">
                                Covert Listening: {monitoredRoom.name} (#{monitoredRoom.roomId})
                              </p>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                Invisible to members ·{' '}
                                {monitoredRoom.nowPlaying?.track
                                  ? `Playing: ${monitoredRoom.nowPlaying.track.title}`
                                  : 'No song playing'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleOwnerJoinRoom(monitoredRoom.roomId)}
                              disabled={joiningBusyId === monitoredRoom.roomId}
                              className="h-8 px-3 rounded-lg bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                            >
                              <Crown className="w-3.5 h-3.5" />
                              <span>Join as Host</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleStopCovertListen()}
                              className="h-8 px-3 rounded-lg bg-black/[0.08] dark:bg-white/[0.12] text-[11px] font-semibold text-[#111114] dark:text-white"
                            >
                              Stop Listening
                            </button>
                          </div>
                        </div>

                        {/* Hidden Audio Engines for Covert Room Stream */}
                        <audio ref={monitorAudioRef} className="hidden" />
                        <div className="w-0 h-0 overflow-hidden opacity-0 pointer-events-none">
                          <div id="admin-covert-yt-player" />
                        </div>

                        {/* Live Covert Chat Feed Preview */}
                        <div className="rounded-xl bg-black/[0.04] dark:bg-black/35 border border-black/[0.06] dark:border-white/[0.08] p-2.5 max-h-32 overflow-y-auto space-y-1.5">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-500 dark:text-indigo-300">
                            Live Room Chat ({monitoredRoom.messages.length}) · Members ({monitoredRoom.participants.length})
                          </p>
                          {monitoredRoom.messages.slice(-8).map((msg) => (
                            <p key={msg.id} className="text-[11px] text-[#111114] dark:text-zinc-200 leading-snug">
                              <span className="font-bold text-indigo-600 dark:text-indigo-300">
                                {msg.senderName}:
                              </span>{' '}
                              {msg.text}
                            </p>
                          ))}
                          {monitoredRoom.messages.length === 0 && (
                            <p className="text-[11px] text-zinc-500">No chat messages yet in this room.</p>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Room Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {adminRooms.map((room) => {
                        const isLive = room.status === 'active';
                        const isListeningThis = monitoredRoom?.roomId === room.roomId;
                        const isExpanded = expandedRoomId === room.roomId;
                        const liveDurationSec = isLive
                          ? Math.max(
                              room.durationSec,
                              Math.floor((nowMs - new Date(room.createdAt).getTime()) / 1000)
                            )
                          : room.durationSec;

                        return (
                          <div
                            key={`${room.roomId}-${room.createdAt}`}
                            className={`rounded-2xl border p-3.5 flex flex-col gap-3 transition-colors ${
                              isLive
                                ? 'bg-black/[0.02] dark:bg-white/[0.04] border-emerald-500/30'
                                : 'bg-black/[0.015] dark:bg-white/[0.02] border-black/[0.07] dark:border-white/[0.08] opacity-85'
                            }`}
                          >
                            {/* Top Row: Name, Status & Duration */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                                      isLive
                                        ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                                        : 'bg-zinc-500/20 text-zinc-600 dark:text-zinc-400'
                                    }`}
                                  >
                                    {isLive ? 'ACTIVE' : 'ENDED'}
                                  </span>
                                  <span className="text-[11px] font-mono font-semibold text-zinc-500">
                                    #{room.roomId}
                                  </span>
                                </div>
                                <h4 className="font-display text-sm font-bold text-[#111114] dark:text-white truncate mt-1">
                                  {room.name}
                                </h4>
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                  Host: <span className="font-semibold text-[#111114] dark:text-zinc-200">{room.hostName}</span>
                                </p>
                              </div>

                              <div className="text-right shrink-0">
                                <p className="text-[11px] font-mono font-bold text-[#111114] dark:text-white tabular-nums">
                                  {formatRoomDuration(liveDurationSec)}
                                </p>
                                <p className="text-[10px] text-zinc-500">
                                  {formatTime(room.createdAt)}
                                </p>
                              </div>
                            </div>

                            {/* Metadata Badges */}
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                              <span className="px-2 py-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-zinc-200 inline-flex items-center gap-1">
                                <Users className="w-3 h-3" />
                                {room.participantCount}/{room.maxMembers}
                              </span>
                              <span className="px-2 py-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-zinc-200 inline-flex items-center gap-1">
                                <MessageSquare className="w-3 h-3" />
                                {room.messages.length} msgs
                              </span>
                              {room.voiceEnabled && (
                                <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                                  <Mic className="w-3 h-3" />
                                  Voice
                                </span>
                              )}
                              {room.videoEnabled && (
                                <span className="px-2 py-1 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 inline-flex items-center gap-1">
                                  <Video className="w-3 h-3" />
                                  Video
                                </span>
                              )}
                            </div>

                            {room.nowPlaying?.track && (
                              <div className="px-2.5 py-1.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.05] flex items-center gap-2 text-[11px]">
                                <Music2 className="w-3.5 h-3.5 text-[#FF3B5C] shrink-0" />
                                <span className="truncate text-[#111114] dark:text-zinc-200 font-medium">
                                  {room.nowPlaying.track.title} — {room.nowPlaying.track.artist}
                                </span>
                              </div>
                            )}

                            {/* Action Buttons */}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {isLive && (
                                <>
                                  <button
                                    type="button"
                                    disabled={listeningBusyId === room.roomId}
                                    onClick={() =>
                                      isListeningThis
                                        ? void handleStopCovertListen()
                                        : void handleCovertListen(room.roomId)
                                    }
                                    className={`min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                                      isListeningThis
                                        ? 'bg-indigo-600 text-white'
                                        : 'bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300'
                                    }`}
                                  >
                                    <Headphones className="w-3.5 h-3.5" />
                                    <span>{isListeningThis ? 'Listening...' : 'Listen'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={joiningBusyId === room.roomId}
                                    onClick={() => void handleOwnerJoinRoom(room.roomId)}
                                    className="min-h-[36px] px-3 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                                  >
                                    {joiningBusyId === room.roomId ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <LogIn className="w-3.5 h-3.5" />
                                    )}
                                    <span>Join</span>
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  if (isExpanded) {
                                    setExpandedRoomId(null);
                                  } else {
                                    setExpandedRoomId(room.roomId);
                                    setExpandedRoomView('members');
                                  }
                                }}
                                className="ml-auto min-h-[36px] px-3 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-xs font-semibold text-[#111114] dark:text-white inline-flex items-center gap-1"
                              >
                                <span>{isExpanded ? 'Hide Details' : 'Members & Chat'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>

                            {/* Expandable Member List & Chat History */}
                            {isExpanded && (
                              <div className="rounded-xl bg-white dark:bg-[#0D0D12] border border-black/[0.07] dark:border-white/[0.08] p-2.5 space-y-2.5">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setExpandedRoomView('members')}
                                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold ${
                                      expandedRoomView === 'members'
                                        ? 'bg-[#111114] dark:bg-white text-white dark:text-[#111114]'
                                        : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-600 dark:text-zinc-300'
                                    }`}
                                  >
                                    Members ({room.participants.length})
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setExpandedRoomView('chats')}
                                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold ${
                                      expandedRoomView === 'chats'
                                        ? 'bg-[#111114] dark:bg-white text-white dark:text-[#111114]'
                                        : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-600 dark:text-zinc-300'
                                    }`}
                                  >
                                    Chat History ({room.messages.length})
                                  </button>
                                </div>

                                {expandedRoomView === 'members' ? (
                                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                                    {room.participants.map((p) => (
                                      <div
                                        key={p.scopeKey}
                                        className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-black/[0.03] dark:bg-white/[0.04] text-[11px]"
                                      >
                                        <span className="font-semibold text-[#111114] dark:text-white truncate">
                                          {p.displayName}
                                          {p.isHost ? ' (Host)' : ''}
                                        </span>
                                        <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                                          {p.publicId}
                                        </span>
                                      </div>
                                    ))}
                                    {room.participants.length === 0 && (
                                      <p className="text-[11px] text-zinc-500 py-2 text-center">
                                        No recorded members.
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <div className="max-h-44 overflow-y-auto space-y-1.5">
                                    {room.messages.map((m) => (
                                      <div
                                        key={m.id}
                                        className="px-2 py-1 rounded-lg bg-black/[0.03] dark:bg-white/[0.04] text-[11px]"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-bold text-[#FF3B5C] truncate">
                                            {m.senderName}
                                          </span>
                                          <span className="text-[9px] text-zinc-500 shrink-0">
                                            {formatTime(m.createdAt)}
                                          </span>
                                        </div>
                                        <p className="text-[#111114] dark:text-zinc-200 break-words">
                                          {m.text}
                                        </p>
                                      </div>
                                    ))}
                                    {room.messages.length === 0 && (
                                      <p className="text-[11px] text-zinc-500 py-2 text-center">
                                        No chat messages recorded in this room.
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {adminRooms.length === 0 && (
                        <div className="md:col-span-2 py-10 text-center text-xs text-zinc-500 rounded-2xl border border-dashed border-black/10 dark:border-white/10">
                          No active or historical Live Rooms yet.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Block Song with Custom Duration Timer Modal */}
      {blockingSong && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBlockingSong(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const mins = songBlockPermanent ? null : Math.max(1, Number(songBlockDuration) || 60);
              void handleSongAction(blockingSong, 'block', {
                durationMinutes: mins,
                reason: songBlockReason,
              });
            }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.1] p-5 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-base font-bold text-[#111114] dark:text-white">
              Block Song ID #{blockingSong.songId}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {blockingSong.title} · {blockingSong.artist}
            </p>
            <label className="flex items-center gap-2 text-xs text-[#111114] dark:text-white">
              <input
                type="checkbox"
                checked={songBlockPermanent}
                onChange={(e) => setSongBlockPermanent(e.target.checked)}
              />
              <span>Permanent block (no auto-restore timer)</span>
            </label>
            {!songBlockPermanent && (
              <div>
                <label className="block text-[11px] font-semibold text-zinc-500 mb-1">
                  Suspension Duration (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  value={songBlockDuration}
                  onChange={(e) => setSongBlockDuration(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#111114] dark:text-white"
                />
              </div>
            )}
            <div>
              <label className="block text-[11px] font-semibold text-zinc-500 mb-1">Reason</label>
              <input
                type="text"
                value={songBlockReason}
                onChange={(e) => setSongBlockReason(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBlockingSong(null)}
                className="h-9 px-3.5 rounded-xl text-xs font-semibold text-zinc-500"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-xl bg-amber-500 text-black text-xs font-bold"
              >
                Confirm Block
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Suspend Member Modal */}
      {suspendingMember && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSuspendingMember(null);
          }}
        >
          <form
            onSubmit={handleConfirmSuspend}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.1] p-5 space-y-4 shadow-2xl"
          >
            <h3 className="font-display text-base font-bold text-[#111114] dark:text-white">
              Suspend {suspendingMember.displayName}
            </h3>
            <p className="text-xs font-mono text-zinc-500">{suspendingMember.publicId}</p>
            <label className="flex items-center gap-2 text-xs text-[#111114] dark:text-white">
              <input
                type="checkbox"
                checked={suspendPermanent}
                onChange={(e) => setSuspendPermanent(e.target.checked)}
              />
              <span>Permanent suspension</span>
            </label>
            {!suspendPermanent && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={1}
                  value={suspendDurationValue}
                  onChange={(e) => setSuspendDurationValue(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs font-mono text-[#111114] dark:text-white"
                />
                <select
                  value={suspendDurationUnit}
                  onChange={(e) =>
                    setSuspendDurationUnit(e.target.value as 'minutes' | 'hours' | 'days')
                  }
                  className="h-10 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
                >
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </select>
              </div>
            )}
            <input
              type="text"
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="Suspension reason..."
              className="w-full h-10 px-3 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] border border-black/[0.08] dark:border-white/[0.1] text-xs text-[#111114] dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSuspendingMember(null)}
                className="h-9 px-3.5 rounded-xl text-xs font-semibold text-zinc-500"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={suspendBusy}
                className="h-9 px-4 rounded-xl bg-[#FF3B5C] text-white text-xs font-bold"
              >
                {suspendBusy ? 'Suspending…' : 'Suspend Account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inspect Member Friends Modal */}
      {inspectFriendsFor && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectFriendsFor(null);
          }}
        >
          <div className="w-full max-w-md max-h-[75dvh] rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.1] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#111114] dark:text-white">
                {inspectFriendsFor.displayName}&apos;s Friends ({inspectedFriends.length})
              </h3>
              <button type="button" onClick={() => setInspectFriendsFor(null)}>
                <X className="w-4 h-4 text-zinc-400" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2">
              {inspectLoading ? (
                <p className="text-xs text-zinc-500 text-center py-6">Loading…</p>
              ) : inspectedFriends.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-6">No friends added yet.</p>
              ) : (
                inspectedFriends.map((f) => (
                  <div
                    key={f.scopeKey}
                    className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.05] flex items-center gap-2.5"
                  >
                    <img
                      src={f.avatarUrl}
                      alt={f.displayName}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-full object-cover"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#111114] dark:text-white truncate">
                        {f.displayName}
                      </p>
                      <p className="text-[10px] font-mono text-zinc-500 truncate">
                        {f.publicId} · {f.online ? 'Online' : 'Offline'}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Inspect Member Chat Logs Modal */}
      {inspectChatsFor && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectChatsFor(null);
          }}
        >
          <div className="w-full max-w-lg max-h-[80dvh] rounded-2xl bg-white dark:bg-[#14141A] border border-black/[0.08] dark:border-white/[0.1] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#111114] dark:text-white">
                Chat Logs · {inspectChatsFor.displayName}
              </h3>
              <button type="button" onClick={() => setInspectChatsFor(null)}>
                <X className="w-4 h-4 text-zinc-400" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-4">
              {inspectLoading ? (
                <p className="text-xs text-zinc-500 text-center py-6">Loading chat logs…</p>
              ) : inspectedChats.length === 0 ? (
                <p className="text-xs text-zinc-500 text-center py-6">No direct chat logs found.</p>
              ) : (
                inspectedChats.map((log) => (
                  <div
                    key={log.threadKey}
                    className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] p-3 space-y-2"
                  >
                    <p className="text-xs font-bold text-[#FF3B5C]">
                      Conversation with {log.peerName} ({log.peerPublicId})
                    </p>
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {log.messages.map((msg) => (
                        <div key={msg.id} className="text-[11px] text-zinc-700 dark:text-zinc-300">
                          <span className="font-semibold text-[#111114] dark:text-white mr-1">
                            {msg.senderName}:
                          </span>
                          <span>{msg.text}</span>
                          <span className="text-[9px] text-zinc-400 ml-1.5">
                            ({formatTime(msg.createdAt)})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Maintenance Mode Confirmation Popup for Custom Changes */}
      {customConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="custom-changes-confirm-title"
          className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !customConfirmBusy) {
              setCustomConfirmOpen(false);
            }
          }}
        >
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14141A] border border-amber-400/35 p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <span className="w-11 h-11 rounded-xl bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
                <Wrench className="w-5 h-5" />
              </span>
              <div className="min-w-0 space-y-1">
                <h3
                  id="custom-changes-confirm-title"
                  className="font-display text-base font-bold text-[#111114] dark:text-white"
                >
                  Confirm Maintenance Mode
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                  Selecting <strong>Okay</strong> immediately enables Maintenance Mode across all user apps (blurs screens with the Namaste logo and plays the voice alert) and opens the AI Chat Interface for live Custom Changes.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>User profiles, friend lists, and active sessions are preserved without resets.</span>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={customConfirmBusy}
                onClick={() => setCustomConfirmOpen(false)}
                className="min-h-[42px] px-4 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-xs font-semibold text-[#111114] dark:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={customConfirmBusy}
                onClick={async () => {
                  setCustomConfirmBusy(true);
                  try {
                    await toggleMaintenanceApi({
                      enabled: true,
                      durationMinutes: Math.max(5, maintMinutes || 30),
                      message:
                        maintMessage.trim() ||
                        'We are applying live interface upgrades to RECO Pro. Your profile, friends, and session are safe — we will be right back!',
                    });
                    await onMaintenanceUpdated();
                    playVoiceAlert(
                      'Namaste. Maintenance Mode is now active. Opening Custom Changes AI Studio.'
                    );
                    setCustomConfirmOpen(false);
                    setCustomStudioOpen(true);
                    onNotify('Maintenance Mode enabled · Custom Changes AI Studio opened');
                  } catch (err) {
                    onNotify(
                      err instanceof Error ? err.message : 'Could not enable Maintenance Mode.'
                    );
                  } finally {
                    setCustomConfirmBusy(false);
                  }
                }}
                className="min-h-[42px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold inline-flex items-center gap-2 transition-colors"
              >
                {customConfirmBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Okay</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Changes AI Studio Chat & Live Preview */}
      <CustomChangesStudio
        open={customStudioOpen}
        maintenance={maintenance}
        onClose={() => setCustomStudioOpen(false)}
        onDeployed={onMaintenanceUpdated}
        onNotify={onNotify}
      />
    </div>
  );
}
