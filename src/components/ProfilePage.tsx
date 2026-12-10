import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { fetchTrending, loadYouTubeIframeApi, searchYouTube, type YTPlayerInstance } from '../lib/api';
import { LANGUAGE_SECTIONS, MOOD_DEFINITIONS, USER_AVATAR_URL } from '../lib/assets';
import { processAvatarImageFile } from '../lib/avatarImage';
import { getOfflineAudioUrl } from '../lib/offlineStorage';
import { resolveActiveTimeOfDay, TIME_OF_DAY_MAP } from '../lib/timeOfDay';
import type {
  AudioPreset,
  AuthAccount,
  FeedPersonalizationConfig,
  ListenerSignals,
  MoodId,
  SongStatus,
  Track,
  UserProfile,
  UserSettings,
} from '../types';
import { formatClipTime, resolveStatusEndSec } from './StatusClipModal';
import { TrackThumbnail } from './TrackThumbnail';

interface ProfilePageProps {
  authUser: AuthAccount | null;
  guestAccountId: string;
  profile: UserProfile;
  settings: UserSettings;
  personalization: FeedPersonalizationConfig;
  signals: ListenerSignals;
  songBioTracks: Track[];
  songStatus: SongStatus | null;
  suspendStatusPlayback?: boolean;
  suggestedSongs: Track[];
  stats: {
    liked: number;
    saved: number;
    uploads: number;
    playlists: number;
    history: number;
    following: number;
  };
  onSaveProfile: (profile: Partial<UserProfile>, settings?: Partial<UserSettings>) => Promise<void>;
  onToggleSongBio: (track: Track) => Promise<void>;
  onClearSongStatus: () => Promise<void>;
  onOpenStatusPickerForTrack: (track: Track) => void;
  onPauseOtherPlayback: () => void;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  onTogglePersonalization: (enabled: boolean) => void;
  onOpenFeedSetup: () => void;
  isOwnerAdmin?: boolean;
  onOpenAdminPanel?: () => void;
  onRegenerateFeed: () => void;
  onGoogleSignIn: () => Promise<void>;
  onPasswordSignIn: (email: string, password: string) => Promise<void>;
  onPasswordSignUp: (email: string, password: string, displayName: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const STUDIO_PRESETS: Array<{ id: AudioPreset; label: string }> = [
  { id: 'studio', label: 'Studio Flat' },
  { id: 'vinyl', label: 'Warm Vinyl' },
  { id: 'bass', label: 'Deep Bass' },
  { id: 'vocal', label: 'Vocal Clarity' },
];

function ControlSwitchRow({
  title,
  description,
  checked,
  onToggle,
}: {
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[#111114] dark:text-white">{title}</p>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={onToggle}
        className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
          checked ? 'bg-[#FF3B5C]' : 'bg-zinc-300 dark:bg-zinc-700'
        }`}
      >
        <span
          className={`block w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function ProfilePage({
  authUser,
  guestAccountId,
  profile,
  settings,
  personalization,
  signals,
  songBioTracks,
  songStatus,
  suspendStatusPlayback = false,
  suggestedSongs,
  stats,
  onSaveProfile,
  onToggleSongBio,
  onClearSongStatus,
  onOpenStatusPickerForTrack,
  onPauseOtherPlayback,
  onPlayTrackInFeed,
  onTogglePersonalization,
  onOpenFeedSetup,
  isOwnerAdmin = false,
  onOpenAdminPanel,
  onRegenerateFeed,
  onGoogleSignIn,
  onPasswordSignIn,
  onPasswordSignUp,
  onSignOut,
  onNotify,
}: ProfilePageProps) {
  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio);
  const [moods, setMoods] = useState<MoodId[]>(profile.preferredMoods);
  const [languages, setLanguages] = useState<string[]>(profile.preferredLanguages);
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  // Header inline Bio editor & Profile Picture upload state
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState(profile.bio);
  const [savingBio, setSavingBio] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);

  // Song Bio carousel & "Add Bio" song picker modal state
  const songBioRailRef = useRef<HTMLDivElement | null>(null);
  const [showAddSongBioModal, setShowAddSongBioModal] = useState(false);
  const [songBioSearch, setSongBioSearch] = useState('');
  const [pickerSongs, setPickerSongs] = useState<Track[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerBusyId, setPickerBusyId] = useState<string | null>(null);

  // Guest Account Sign In / Log In UI state
  const [authPanelMode, setAuthPanelMode] = useState<'signin' | 'login' | null>(null);
  const [authDisplayName, setAuthDisplayName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Active Profile Song Status 30-second player state
  const [isStatusPlaying, setIsStatusPlaying] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusElapsedSec, setStatusElapsedSec] = useState(0);
  const [statusLocalAudioUrl, setStatusLocalAudioUrl] = useState<string | null>(null);
  const [statusUserPaused, setStatusUserPaused] = useState(false);
  const statusYtHostRef = useRef<HTMLDivElement | null>(null);
  const statusYtPlayerRef = useRef<YTPlayerInstance | null>(null);
  // Normalize status song playback window to a full 1 minute (60s), including legacy 30s clips
  const effectiveSongStatus = useMemo<SongStatus | null>(() => {
    if (!songStatus) return null;
    const normalizedEnd = resolveStatusEndSec(
      songStatus.startSec,
      songStatus.endSec,
      songStatus.track.duration
    );
    if (normalizedEnd === songStatus.endSec) return songStatus;
    return {
      ...songStatus,
      endSec: normalizedEnd,
    };
  }, [songStatus]);

  const statusAudioRef = useRef<HTMLAudioElement | null>(null);
  const statusRef = useRef<SongStatus | null>(effectiveSongStatus);
  statusRef.current = effectiveSongStatus;
  const defaultVolumeRef = useRef<number>(settings.defaultVolume);
  defaultVolumeRef.current = settings.defaultVolume;
  const onPauseOtherRef = useRef(onPauseOtherPlayback);
  onPauseOtherRef.current = onPauseOtherPlayback;

  useEffect(() => {
    setName(profile.name);
    setHandle(profile.handle);
    setBio(profile.bio);
    setBioDraft(profile.bio);
    setMoods(profile.preferredMoods);
    setLanguages(profile.preferredLanguages);
  }, [profile]);

  // Resolve local/offline audio for status song when set
  useEffect(() => {
    setStatusUserPaused(false);
    setStatusElapsedSec(0);
    setIsStatusPlaying(false);

    if (!effectiveSongStatus) {
      setStatusLocalAudioUrl(null);
      setStatusLoading(false);
      return;
    }

    // Ensure any other playing song pauses immediately when visiting Profile with an active status
    onPauseOtherRef.current();

    let cancelled = false;
    if (effectiveSongStatus.track.isUploaded && effectiveSongStatus.track.audioUrl) {
      setStatusLocalAudioUrl(effectiveSongStatus.track.audioUrl);
      return;
    }
    setStatusLocalAudioUrl(null);
    getOfflineAudioUrl(effectiveSongStatus.track.videoId)
      .then((res) => {
        if (!cancelled && res?.url) {
          setStatusLocalAudioUrl(res.url);
        }
      })
      .catch(() => {
        // Fallback to YouTube IFrame player
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveSongStatus?.track.videoId, effectiveSongStatus?.startSec, effectiveSongStatus?.endSec]);

  // Auto-play 1-minute status song via local/offline <audio> when available
  useEffect(() => {
    if (!effectiveSongStatus || !statusLocalAudioUrl || statusUserPaused) return;
    const audio = statusAudioRef.current;
    if (!audio) return;
    onPauseOtherRef.current();
    setStatusLoading(true);
    audio.volume = Math.max(0.1, Math.min(1, (defaultVolumeRef.current || 80) / 100));
    audio.currentTime = effectiveSongStatus.startSec;
    void audio
      .play()
      .then(() => {
        setIsStatusPlaying(true);
        setStatusLoading(false);
      })
      .catch(() => {
        setIsStatusPlaying(false);
        setStatusLoading(false);
      });

    return () => {
      try {
        audio.pause();
      } catch {
        // ignore
      }
    };
  }, [
    effectiveSongStatus?.track.videoId,
    effectiveSongStatus?.startSec,
    effectiveSongStatus?.endSec,
    statusLocalAudioUrl,
    statusUserPaused,
  ]);

  // Auto-play 1-minute status song via YouTube IFrame API when visiting Profile
  useEffect(() => {
    if (!effectiveSongStatus || statusLocalAudioUrl) {
      if (statusYtPlayerRef.current) {
        try {
          statusYtPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        statusYtPlayerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setStatusLoading(true);
    onPauseOtherRef.current();

    loadYouTubeIframeApi().then(() => {
      if (cancelled || !statusYtHostRef.current || !window.YT?.Player) return;
      if (statusYtPlayerRef.current) {
        try {
          statusYtPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        statusYtPlayerRef.current = null;
      }

      const mountNode = document.createElement('div');
      statusYtHostRef.current.innerHTML = '';
      statusYtHostRef.current.appendChild(mountNode);

      const player = new window.YT.Player(mountNode, {
        videoId: effectiveSongStatus.track.videoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          start: Math.floor(effectiveSongStatus.startSec),
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            try {
              onPauseOtherRef.current();
              e.target.unMute();
              e.target.setVolume(Math.max(10, Math.min(100, defaultVolumeRef.current || 80)));
              e.target.seekTo(effectiveSongStatus.startSec, true);
              e.target.playVideo();
            } catch {
              setStatusLoading(false);
            }
          },
          onStateChange: (e) => {
            if (cancelled || !window.YT?.PlayerState) return;
            const st = e.data;
            if (st === window.YT.PlayerState.PLAYING) {
              setIsStatusPlaying(true);
              setStatusLoading(false);
            } else if (st === window.YT.PlayerState.PAUSED) {
              setIsStatusPlaying(false);
              setStatusLoading(false);
            } else if (st === window.YT.PlayerState.ENDED && statusRef.current) {
              try {
                e.target.seekTo(statusRef.current.startSec, true);
                e.target.playVideo();
              } catch {
                // ignore
              }
            }
          },
          onError: () => {
            if (!cancelled) {
              setIsStatusPlaying(false);
              setStatusLoading(false);
            }
          },
        },
      });
      statusYtPlayerRef.current = player;
    });

    return () => {
      cancelled = true;
      if (statusYtPlayerRef.current) {
        try {
          statusYtPlayerRef.current.destroy();
        } catch {
          // ignore
        }
        statusYtPlayerRef.current = null;
      }
      setIsStatusPlaying(false);
    };
  }, [
    effectiveSongStatus?.track.videoId,
    effectiveSongStatus?.startSec,
    effectiveSongStatus?.endSec,
    statusLocalAudioUrl,
  ]);

  // Keep 1-minute status highlight looping cleanly & track progress
  useEffect(() => {
    if (!effectiveSongStatus || !isStatusPlaying) return;
    const timer = window.setInterval(() => {
      const st = statusRef.current;
      if (!st) return;

      if (statusLocalAudioUrl && statusAudioRef.current) {
        const cur = statusAudioRef.current.currentTime;
        if (cur >= st.endSec || statusAudioRef.current.ended) {
          statusAudioRef.current.currentTime = st.startSec;
          void statusAudioRef.current.play().catch(() => null);
          setStatusElapsedSec(0);
        } else {
          setStatusElapsedSec(Math.max(0, cur - st.startSec));
        }
        return;
      }

      if (statusYtPlayerRef.current && typeof statusYtPlayerRef.current.getCurrentTime === 'function') {
        try {
          const cur = statusYtPlayerRef.current.getCurrentTime();
          if (Number.isFinite(cur)) {
            if (cur >= st.endSec) {
              statusYtPlayerRef.current.seekTo(st.startSec, true);
              setStatusElapsedSec(0);
            } else {
              setStatusElapsedSec(Math.max(0, cur - st.startSec));
            }
          }
        } catch {
          // ignore
        }
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [effectiveSongStatus, isStatusPlaying, statusLocalAudioUrl]);

  // Pause Profile status playback while StatusClipModal is open for auditioning clips
  useEffect(() => {
    if (!suspendStatusPlayback) return;
    setIsStatusPlaying(false);
    setStatusLoading(false);
    if (statusAudioRef.current) {
      try {
        statusAudioRef.current.pause();
      } catch {
        // ignore
      }
    }
    if (statusYtPlayerRef.current) {
      try {
        statusYtPlayerRef.current.pauseVideo();
      } catch {
        // ignore
      }
    }
  }, [suspendStatusPlayback]);

  const handleToggleStatusPlayback = () => {
    if (!effectiveSongStatus) return;
    if (isStatusPlaying) {
      setStatusUserPaused(true);
      setIsStatusPlaying(false);
      if (statusLocalAudioUrl && statusAudioRef.current) {
        statusAudioRef.current.pause();
      } else if (statusYtPlayerRef.current) {
        try {
          statusYtPlayerRef.current.pauseVideo();
        } catch {
          // ignore
        }
      }
      return;
    }

    // Starting status song always pauses any other playing song
    onPauseOtherRef.current();
    setStatusUserPaused(false);
    if (statusLocalAudioUrl && statusAudioRef.current) {
      const audio = statusAudioRef.current;
      audio.volume = Math.max(0.1, Math.min(1, (defaultVolumeRef.current || 80) / 100));
      if (audio.currentTime < effectiveSongStatus.startSec || audio.currentTime >= effectiveSongStatus.endSec) {
        audio.currentTime = effectiveSongStatus.startSec;
      }
      void audio
        .play()
        .then(() => setIsStatusPlaying(true))
        .catch(() => setIsStatusPlaying(false));
    } else if (statusYtPlayerRef.current) {
      try {
        statusYtPlayerRef.current.unMute();
        statusYtPlayerRef.current.setVolume(Math.max(10, Math.min(100, defaultVolumeRef.current || 80)));
        const cur = statusYtPlayerRef.current.getCurrentTime?.() ?? 0;
        if (cur < effectiveSongStatus.startSec || cur >= effectiveSongStatus.endSec) {
          statusYtPlayerRef.current.seekTo(effectiveSongStatus.startSec, true);
        }
        statusYtPlayerRef.current.playVideo();
        setIsStatusPlaying(true);
      } catch {
        // ignore
      }
    }
  };

  const songBioIds = useMemo(
    () => new Set(songBioTracks.map((t) => t.videoId)),
    [songBioTracks]
  );

  // Load many songs into the Add Bio picker whenever it opens
  useEffect(() => {
    if (!showAddSongBioModal) return;
    let cancelled = false;
    setPickerLoading(true);

    const mergeUnique = (lists: Track[][]): Track[] => {
      const seen = new Set<string>();
      const out: Track[] = [];
      for (const list of lists) {
        for (const t of list) {
          if (t?.videoId && !seen.has(t.videoId)) {
            seen.add(t.videoId);
            out.push(t);
          }
        }
      }
      return out;
    };

    // Show immediate local/feed songs while fetching fresh trending songs
    const initial = mergeUnique([suggestedSongs, songBioTracks]);
    if (initial.length > 0) {
      setPickerSongs(initial);
    }

    fetchTrending(24, 1)
      .then((res) => {
        if (cancelled) return;
        setPickerSongs(mergeUnique([res.tracks || [], suggestedSongs, songBioTracks]));
      })
      .catch(() => {
        if (!cancelled) {
          setPickerSongs(initial);
        }
      })
      .finally(() => {
        if (!cancelled) setPickerLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showAddSongBioModal, suggestedSongs, songBioTracks]);

  const handleSongBioSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = songBioSearch.trim();
    if (!q) return;
    setPickerLoading(true);
    try {
      const res = await searchYouTube(q, 24);
      setPickerSongs(res.tracks || []);
    } catch {
      onNotify('Could not search songs right now');
    } finally {
      setPickerLoading(false);
    }
  };

  const handleToggleSongBioInPicker = async (track: Track) => {
    if (pickerBusyId === track.videoId) return;
    setPickerBusyId(track.videoId);
    try {
      await onToggleSongBio(track);
    } finally {
      setPickerBusyId(null);
    }
  };

  const scrollSongBioRail = (direction: 'left' | 'right') => {
    const el = songBioRailRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === 'right' ? step : -step,
      behavior: 'smooth',
    });
  };

  const toggleMood = (id: MoodId) => {
    setMoods((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));
  };

  const toggleLanguage = (id: string) => {
    setLanguages((prev) => (prev.includes(id) ? prev.filter((l) => l !== id) : [...prev, id]));
  };

  const handleSaveHeaderBio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBio) return;
    setSavingBio(true);
    try {
      const nextBio = bioDraft.trim();
      await onSaveProfile({ bio: nextBio });
      setBio(nextBio);
      setEditingBio(false);
      onNotify('Bio updated');
    } finally {
      setSavingBio(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveProfile({
        name: name.trim() || profile.name,
        handle: handle.trim() || profile.handle,
        bio: bio.trim(),
        preferredMoods: moods,
        preferredLanguages: languages,
      });
      setSavedFeedback(true);
      window.setTimeout(() => setSavedFeedback(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const handleGoogleClick = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await onGoogleSignIn();
      setAuthPanelMode(null);
      setAuthPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in could not be completed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmedEmail = authEmail.trim();
    if (!trimmedEmail || !authPassword) {
      setAuthError('Please enter both your email and password.');
      return;
    }
    if (authPassword.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    setAuthBusy(true);
    try {
      if (authPanelMode === 'signin') {
        await onPasswordSignUp(trimmedEmail, authPassword, authDisplayName.trim());
      } else {
        await onPasswordSignIn(trimmedEmail, authPassword);
      }
      setAuthPanelMode(null);
      setAuthPassword('');
      setAuthDisplayName('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  const isGuest = !authUser;
  const avatarSrc = profile.avatarUrl || authUser?.photoURL || USER_AVATAR_URL;
  const hasCustomName = Boolean(profile.name && profile.name.trim() && profile.name !== 'Guest Account');
  const displayNameHeading = hasCustomName
    ? profile.name
    : isGuest
      ? 'Guest Account'
      : authUser.displayName || profile.name;
  const activeAccountId = isGuest
    ? guestAccountId
    : authUser.accountId || `RECO-U-${authUser.uid.slice(0, 6).toUpperCase()}`;
  const activeAccountIdLabel = isGuest
    ? 'Guest ID'
    : authUser.provider === 'google'
      ? 'Google ID'
      : 'Account ID';
  const displaySubline = isGuest
    ? `${profile.handle && profile.handle !== '@guest' ? profile.handle : `@guest_${guestAccountId.slice(-6).toLowerCase()}`} · Guest Account`
    : `${authUser.email} · ${authUser.provider === 'google' ? 'Google Account' : 'Password Account'}`;

  const handleProfileAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const processed = await processAvatarImageFile(file);
      await onSaveProfile({ avatarUrl: processed });
      onNotify('Profile picture updated');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update profile picture');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCopyAccountId = async () => {
    try {
      await navigator.clipboard.writeText(activeAccountId);
      setCopiedId(true);
      onNotify(`${activeAccountIdLabel} copied: ${activeAccountId}`);
      window.setTimeout(() => setCopiedId(false), 1800);
    } catch {
      onNotify(`${activeAccountIdLabel}: ${activeAccountId}`);
    }
  };

  const statusSpanSec = effectiveSongStatus
    ? Math.max(1, effectiveSongStatus.endSec - effectiveSongStatus.startSec)
    : 60;
  const statusProgressPct = effectiveSongStatus
    ? Math.min(100, (statusElapsedSec / statusSpanSec) * 100)
    : 0;
  const visualizerSpokes = useMemo(
    () =>
      Array.from({ length: 24 }, (_, idx) => ({
        angle: idx * 15,
        delay: `${((idx % 6) * 0.11).toFixed(2)}s`,
        height: idx % 3 === 0 ? 11 : idx % 2 === 0 ? 8 : 6,
      })),
    []
  );

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 space-y-8">
      {/* Hidden audio engines for Profile Song Status playback */}
      <div
        ref={statusYtHostRef}
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none overflow-hidden"
      />
      {statusLocalAudioUrl && (
        <audio ref={statusAudioRef} src={statusLocalAudioUrl} preload="auto" className="hidden" />
      )}

      {/* Guest-First Account Header + Animated Status Visualizer Ring + Unique ID + Editable Bio */}
      <section className="pb-8 border-b border-black/[0.08] dark:border-white/[0.08] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start gap-5">
          {/* Profile Avatar with Animated Visualizer Ring when Song Status is Active */}
          <div className="relative w-28 h-28 flex items-center justify-center shrink-0 self-start">
            {songStatus && (
              <>
                {/* Outer ripple & glowing pulse halo while playing */}
                {isStatusPlaying && (
                  <>
                    <span
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full border-2 border-[#FF3B5C]/55 reco-status-ripple pointer-events-none"
                    />
                    <span
                      aria-hidden="true"
                      className="absolute -inset-1 rounded-full bg-gradient-to-tr from-[#FF3B5C]/35 via-[#FF7A45]/30 to-[#A855F7]/35 blur-md reco-status-halo pointer-events-none"
                    />
                  </>
                )}

                {/* Radial 24-Spoke Audio Spectrum Visualizer Ring */}
                <svg
                  viewBox="0 0 128 128"
                  aria-hidden="true"
                  className={`absolute -inset-1.5 w-[calc(100%+12px)] h-[calc(100%+12px)] pointer-events-none transition-opacity duration-300 ${
                    isStatusPlaying ? 'opacity-100' : 'opacity-45'
                  }`}
                >
                  <defs>
                    <linearGradient id="recoStatusSpectrumGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#FF3B5C" />
                      <stop offset="50%" stopColor="#FF7A45" />
                      <stop offset="100%" stopColor="#A855F7" />
                    </linearGradient>
                  </defs>
                  {visualizerSpokes.map((spoke) => (
                    <g
                      key={spoke.angle}
                      transform={`rotate(${spoke.angle} 64 64)`}
                    >
                      <rect
                        x="62.5"
                        y={12 - spoke.height}
                        width="3"
                        height={spoke.height}
                        rx="1.5"
                        fill="url(#recoStatusSpectrumGrad)"
                        className={isStatusPlaying ? 'reco-radial-spoke' : ''}
                        style={
                          isStatusPlaying
                            ? {
                                animationDelay: spoke.delay,
                                transformOrigin: '64px 12px',
                              }
                            : undefined
                        }
                      />
                    </g>
                  ))}
                </svg>

                {/* Rotating Neon Conic Ring */}
                <span
                  aria-hidden="true"
                  className={`absolute inset-1 rounded-full p-[3.5px] bg-[conic-gradient(from_0deg,#FF3B5C,#FF7A45,#A855F7,#38BDF8,#FF3B5C)] pointer-events-none ${
                    isStatusPlaying ? 'reco-status-ring-spin' : 'opacity-80'
                  }`}
                >
                  <span className="block w-full h-full rounded-full bg-[#F6F6F8] dark:bg-[#0A0A0C]" />
                </span>
              </>
            )}

            <button
              type="button"
              onClick={songStatus ? handleToggleStatusPlayback : undefined}
              disabled={!songStatus}
              aria-label={
                songStatus
                  ? isStatusPlaying
                    ? `Pause status song ${songStatus.track.title}`
                    : `Play status song ${songStatus.track.title}`
                  : displayNameHeading
              }
              className={`relative z-10 w-24 h-24 rounded-full overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                songStatus
                  ? 'cursor-pointer ring-2 ring-white dark:ring-[#0A0A0C]'
                  : 'cursor-default ring-2 ring-black/10 dark:ring-white/15'
              }`}
            >
              <img
                src={avatarSrc}
                alt={displayNameHeading}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </button>

            {/* Live Equalizer / Play Indicator Badge on Avatar Corner */}
            {songStatus && (
              <button
                type="button"
                onClick={handleToggleStatusPlayback}
                aria-label={isStatusPlaying ? 'Pause status song' : 'Play status song'}
                className="absolute bottom-1 right-1 z-20 w-8 h-8 rounded-full bg-gradient-to-tr from-[#FF3B5C] to-[#A855F7] text-white shadow-lg ring-2 ring-white dark:ring-[#0A0A0C] flex items-center justify-center hover:scale-105 transition-transform"
              >
                {statusLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isStatusPlaying ? (
                  <span className="inline-flex items-end gap-[2px] h-3.5" aria-hidden="true">
                    <span className="w-[2.5px] bg-white rounded-full reco-eq-bar-1" />
                    <span className="w-[2.5px] bg-white rounded-full reco-eq-bar-2" />
                    <span className="w-[2.5px] bg-white rounded-full reco-eq-bar-3" />
                  </span>
                ) : (
                  <Play className="w-3.5 h-3.5 fill-white ml-0.5" />
                )}
              </button>
            )}

            {/* Change Profile Picture Button */}
            <button
              type="button"
              onClick={() => avatarFileInputRef.current?.click()}
              disabled={uploadingAvatar}
              aria-label="Change profile picture"
              title="Change profile picture"
              className={`absolute bottom-1 ${
                songStatus ? 'left-1' : 'right-1'
              } z-20 w-8 h-8 rounded-full bg-[#141418] dark:bg-white text-white dark:text-[#111114] shadow-lg ring-2 ring-white dark:ring-[#0A0A0C] flex items-center justify-center hover:scale-105 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]`}
            >
              {uploadingAvatar ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
            </button>
            <input
              ref={avatarFileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleProfileAvatarFileChange}
              className="hidden"
            />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-baseline flex-wrap gap-x-3 gap-y-1">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111114] dark:text-white truncate">
                {displayNameHeading}
              </h1>
              {settings.studioPro && (
                <span className="text-xs font-semibold text-amber-500 dark:text-amber-400">
                  RECO Studio Pro
                </span>
              )}
            </div>

            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">{displaySubline}</p>

            {/* Active Profile Song Status Banner (1-Minute Highlight Playback Controls) */}
            {effectiveSongStatus && (
              <div className="mt-3 max-w-xl rounded-2xl bg-gradient-to-r from-[#FF3B5C]/[0.09] via-[#FF7A45]/[0.07] to-[#A855F7]/[0.1] border border-[#FF3B5C]/25 dark:border-[#A855F7]/30 px-3.5 py-2.5 space-y-2">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleToggleStatusPlayback}
                    aria-label={isStatusPlaying ? 'Pause status song' : 'Play status song'}
                    className="w-9 h-9 rounded-xl bg-gradient-to-tr from-[#FF3B5C] to-[#A855F7] text-white flex items-center justify-center shrink-0 shadow-xs hover:opacity-95 transition-opacity"
                  >
                    {statusLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isStatusPlaying ? (
                      <Pause className="w-4 h-4 fill-white" />
                    ) : (
                      <Play className="w-4 h-4 fill-white ml-0.5" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5 text-[#FF3B5C] shrink-0" />
                      <p className="text-xs font-bold text-[#111114] dark:text-white truncate">
                        {effectiveSongStatus.track.title}
                      </p>
                      <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-md bg-black/[0.06] dark:bg-white/[0.1] text-zinc-700 dark:text-zinc-200 shrink-0">
                        {formatClipTime(effectiveSongStatus.startSec)}–{formatClipTime(effectiveSongStatus.endSec)}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-300 truncate mt-0.5">
                      {effectiveSongStatus.track.artist} · {effectiveSongStatus.label}
                      {isStatusPlaying
                        ? ` · ${formatClipTime(statusElapsedSec)} / ${formatClipTime(statusSpanSec)}`
                        : ' · Tap play to listen'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenStatusPickerForTrack(effectiveSongStatus.track)}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg bg-black/[0.06] dark:bg-white/[0.1] hover:bg-black/[0.1] dark:hover:bg-white/[0.16] text-[11px] font-semibold text-[#111114] dark:text-white transition-colors whitespace-nowrap"
                    >
                      Change Clip
                    </button>
                    <button
                      type="button"
                      onClick={() => void onClearSongStatus()}
                      aria-label="Remove status song"
                      title="Remove status song"
                      className="w-8 h-8 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-zinc-500 hover:text-[#FF3B5C] flex items-center justify-center transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="h-1 w-full rounded-full bg-black/[0.08] dark:bg-white/[0.12] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#FF3B5C] via-[#FF7A45] to-[#A855F7] transition-[width] duration-200"
                    style={{ width: `${isStatusPlaying ? Math.max(4, statusProgressPct) : 0}%` }}
                  />
                </div>
              </div>
            )}

            {/* Unique Account ID Bar (Distinct Random Guest ID vs Separate Google Account ID) */}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyAccountId()}
                title={`Copy your ${activeAccountIdLabel}`}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.13] border border-black/[0.08] dark:border-white/[0.1] text-xs transition-colors"
              >
                <span className="font-semibold text-zinc-600 dark:text-zinc-300">{activeAccountIdLabel}:</span>
                <span className="font-mono font-bold tracking-wide text-[#111114] dark:text-white">
                  {activeAccountId}
                </span>
                {copiedId ? (
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-zinc-400" />
                )}
              </button>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isGuest
                  ? 'Unique guest ID · Opening with Google creates a separate ID'
                  : 'Separate ID linked to your signed-in account'}
              </span>
            </div>

            {/* Editable Bio directly below Name/ID and above Sign In / fine print */}
            <div className="mt-3.5 max-w-xl">
              {!editingBio ? (
                <div className="rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.07] dark:border-white/[0.08] px-3.5 py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      Bio
                    </p>
                    <p className="text-sm text-zinc-800 dark:text-zinc-200 mt-0.5 leading-relaxed break-words">
                      {profile.bio?.trim()
                        ? profile.bio
                        : 'No bio set yet. Tap Edit Bio to add a line about your music taste.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBioDraft(profile.bio || '');
                      setEditingBio(true);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-black/[0.06] dark:bg-white/[0.09] hover:bg-black/[0.1] dark:hover:bg-white/[0.15] text-xs font-semibold text-[#111114] dark:text-white inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{profile.bio?.trim() ? 'Edit Bio' : 'Set Bio'}</span>
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSaveHeaderBio}
                  className="rounded-xl bg-white dark:bg-[#141418] border border-[#FF3B5C]/40 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="header-bio-input"
                      className="text-xs font-semibold text-[#111114] dark:text-white"
                    >
                      Edit Your Bio
                    </label>
                    <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      {bioDraft.length}/220
                    </span>
                  </div>
                  <textarea
                    id="header-bio-input"
                    rows={2}
                    maxLength={220}
                    value={bioDraft}
                    onChange={(e) => setBioDraft(e.target.value)}
                    placeholder="Write your music bio, vibe, or favorite artists..."
                    className="w-full p-2.5 rounded-xl text-sm bg-black/[0.03] dark:bg-[#0D0D10] border border-black/[0.1] dark:border-white/[0.12] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={savingBio}
                      className="min-h-[38px] px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                      {savingBio ? 'Saving…' : 'Save Bio'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBioDraft(profile.bio || '');
                        setEditingBio(false);
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>

          {!isGuest && (
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] text-sm font-medium text-[#111114] dark:text-white inline-flex items-center gap-2 transition-colors self-start shrink-0 whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          )}
        </div>

        {/* Sign In and Log In Buttons directly below Guest Account */}
        {isGuest && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthPanelMode((prev) => (prev === 'signin' ? null : 'signin'));
                }}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                <span>Sign In</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthPanelMode((prev) => (prev === 'login' ? null : 'login'));
                }}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] hover:opacity-90 text-sm font-semibold inline-flex items-center gap-2 transition-opacity whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                <span>Log In</span>
              </button>
            </div>

            {/* Inline Google + Email/Password Auth Panel */}
            {authPanelMode && (
              <div className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.1] p-5 sm:p-6 max-w-lg space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#111114] dark:text-white">
                      {authPanelMode === 'signin' ? 'Sign In / Create Account' : 'Log In to RECO Pro'}
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Use your Google account (creates a separate Google ID) or email and password.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError(null);
                      setAuthPanelMode(authPanelMode === 'signin' ? 'login' : 'signin');
                    }}
                    className="text-xs font-medium text-[#FF3B5C] hover:underline whitespace-nowrap min-h-[36px]"
                  >
                    {authPanelMode === 'signin' ? 'Switch to Log In' : 'Switch to Sign In'}
                  </button>
                </div>

                {/* Google Account Button */}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleGoogleClick()}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.07] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] border border-black/[0.08] dark:border-white/[0.1] text-sm font-semibold text-[#111114] dark:text-white flex items-center justify-center gap-3 transition-colors disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.57.38-2.29V6.61H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76Z"
                    />
                  </svg>
                  <span>Continue with Google Account</span>
                </button>

                <div className="flex items-center gap-3 text-xs text-zinc-400 dark:text-zinc-500">
                  <div className="flex-1 h-px bg-black/[0.08] dark:bg-white/[0.08]" />
                  <span>or email &amp; password</span>
                  <div className="flex-1 h-px bg-black/[0.08] dark:bg-white/[0.08]" />
                </div>

                {/* Email & Password Form */}
                <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
                  {authPanelMode === 'signin' && (
                    <div>
                      <label htmlFor="auth-display-name" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                        Display Name
                      </label>
                      <input
                        id="auth-display-name"
                        type="text"
                        value={authDisplayName}
                        onChange={(e) => setAuthDisplayName(e.target.value)}
                        placeholder="Your name"
                        maxLength={60}
                        className="w-full h-11 px-3.5 rounded-xl text-sm bg-black/[0.03] dark:bg-[#0D0D10] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full h-11 pl-10 pr-3.5 rounded-xl text-sm bg-black/[0.03] dark:bg-[#0D0D10] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete={authPanelMode === 'signin' ? 'new-password' : 'current-password'}
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full h-11 pl-3.5 pr-11 rounded-xl text-sm bg-black/[0.03] dark:bg-[#0D0D10] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {authError && (
                    <p role="alert" className="text-xs text-[#FF3B5C] leading-relaxed">
                      {authError}
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="flex-1 min-h-[44px] px-5 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-sm font-semibold transition-colors disabled:opacity-50"
                    >
                      {authBusy
                        ? 'Please wait…'
                        : authPanelMode === 'signin'
                          ? 'Sign In with Password'
                          : 'Log In with Password'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthPanelMode(null);
                        setAuthError(null);
                      }}
                      className="min-h-[44px] px-4 rounded-xl text-xs font-medium text-zinc-500 hover:bg-black/5 dark:hover:bg-white/5"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}

        {!isGuest && (
          <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
            <UserCheck className="w-4 h-4 shrink-0" />
            <span>
              Signed in as {authUser.email}
              {authUser.provider === 'google' ? ' · Synced with your RECO Pro cloud profile' : ''}
            </span>
          </div>
        )}

        <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 pt-1">
          Developer by Anubhav Pramanik
        </p>
      </section>

      {/* Real Library Activity Metrics (Tabular Numerals) */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {[
          { label: 'Played', value: stats.history },
          { label: 'Liked', value: stats.liked },
          { label: 'Saved', value: stats.saved },
          { label: 'Uploads', value: stats.uploads },
          { label: 'Playlists', value: stats.playlists },
          { label: 'Following', value: stats.following },
        ].map((item) => (
          <div
            key={item.label}
            className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08]"
          >
            <p className="font-mono tabular-nums text-2xl font-bold text-[#111114] dark:text-white">
              {item.value}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{item.label}</p>
          </div>
        ))}
      </div>

      {/* Home Feed Personalization Setup Section */}
      <section
        aria-labelledby="profile-feed-personalization-heading"
        className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] px-5 sm:px-6 py-4 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="profile-feed-personalization-heading"
              className="font-display text-lg font-bold text-[#111114] dark:text-white"
            >
              Home Feed Personalization
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
              Surface more songs from your top searches, liked tracks, shares, saves, and most-viewed artists.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={onOpenFeedSetup}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Configure Feed Setup</span>
            </button>
            {isOwnerAdmin && onOpenAdminPanel && (
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] hover:opacity-90 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-opacity whitespace-nowrap border border-[#FF3B5C]/30 shadow-sm"
              >
                <ShieldCheck className="w-4 h-4 text-[#FF3B5C]" />
                <span>Admin Panel</span>
              </button>
            )}
          </div>
        </div>

        <div className="border-t border-black/[0.06] dark:border-white/[0.06]">
          <ControlSwitchRow
            title="Personalize Home Feed"
            description="Blend your listening signals into the default vertical Home feed."
            checked={personalization.enabled}
            onToggle={() => onTogglePersonalization(!personalization.enabled)}
          />
        </div>

        <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.06] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
          {personalization.timeOfDayEnabled && (
            <>
              <span className="text-[#111114] dark:text-white font-sans font-medium">
                {TIME_OF_DAY_MAP[resolveActiveTimeOfDay(personalization.timeOfDayMode)].label} Mix
                {personalization.timeOfDayMode === 'auto' ? ' (Auto)' : ''}
              </span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{Object.keys(signals.searchCounts).length} searches</span>
          <span aria-hidden="true">·</span>
          <span>{stats.liked} liked</span>
          <span aria-hidden="true">·</span>
          <span>{signals.sharedTracks.length} shared</span>
          <span aria-hidden="true">·</span>
          <span>{stats.saved} saved</span>
          <span aria-hidden="true">·</span>
          <span>{Object.keys(signals.artistViews).length} artists viewed</span>
          {personalization.boostedTerms.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#FF3B5C]">
                {personalization.boostedTerms.length} pinned
              </span>
            </>
          )}
        </div>
      </section>

      {/* NEW: Song Bio Section — directly between Home Feed Personalization and Studio & Playback Controls */}
      <section
        aria-labelledby="profile-song-bio-heading"
        className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] px-5 sm:px-6 py-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Music2 className="w-5 h-5 text-[#FF3B5C] shrink-0" />
              <h2
                id="profile-song-bio-heading"
                className="font-display text-lg font-bold text-[#111114] dark:text-white"
              >
                Song Bio
              </h2>
              <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                ({songBioTracks.length})
              </span>
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
              Showcase your favorite songs on your profile — scroll right to left, or add via Add Bio and Share.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {songBioTracks.length > 2 && (
              <div className="hidden sm:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => scrollSongBioRail('left')}
                  aria-label="Scroll Song Bio left"
                  className="w-9 h-9 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] flex items-center justify-center text-zinc-700 dark:text-zinc-200 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollSongBioRail('right')}
                  aria-label="Scroll Song Bio right"
                  className="w-9 h-9 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] flex items-center justify-center text-zinc-700 dark:text-zinc-200 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowAddSongBioModal(true)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Add Bio</span>
            </button>
          </div>
        </div>

        {songBioTracks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-black/[0.12] dark:border-white/[0.14] bg-black/[0.02] dark:bg-white/[0.02] py-8 px-4 text-center space-y-2.5">
            <Music2 className="w-7 h-7 text-zinc-400 mx-auto" />
            <p className="text-sm font-semibold text-[#111114] dark:text-white">
              No songs in your Song Bio yet
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              Tap <span className="font-semibold text-[#FF3B5C]">Add Bio</span> above to pick songs, or use{' '}
              <span className="font-semibold">Song Bio &amp; Set</span> inside any song&apos;s Share button.
            </p>
          </div>
        ) : (
          <div
            ref={songBioRailRef}
            className="flex items-stretch gap-3.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1 -mx-1 px-1"
          >
            {songBioTracks.map((track, idx) => (
              <div
                key={`song-bio-${track.videoId}`}
                className="snap-start shrink-0 w-44 sm:w-48 rounded-2xl bg-black/[0.03] dark:bg-[#0D0D10] border border-black/[0.08] dark:border-white/[0.09] overflow-hidden flex flex-col group"
              >
                <div className="relative aspect-[4/3] w-full bg-zinc-900 overflow-hidden">
                  <TrackThumbnail
                    src={track.thumbnail}
                    alt={track.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <button
                    type="button"
                    onClick={() => onPlayTrackInFeed(songBioTracks, idx, 'Song Bio')}
                    aria-label={`Play ${track.title} from Song Bio`}
                    className="absolute inset-0 bg-black/25 hover:bg-black/45 flex items-center justify-center transition-colors"
                  >
                    <span className="w-10 h-10 rounded-full bg-[#FF3B5C] text-white flex items-center justify-center shadow-lg">
                      <Play className="w-4 h-4 fill-white ml-0.5" />
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onToggleSongBio(track)}
                    aria-label={`Remove ${track.title} from Song Bio`}
                    title="Remove from Song Bio"
                    className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-black/65 hover:bg-[#FF3B5C] text-white flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="p-3 flex-1 flex flex-col justify-between">
                  <button
                    type="button"
                    onClick={() => onPlayTrackInFeed(songBioTracks, idx, 'Song Bio')}
                    className="text-left min-w-0"
                  >
                    <p className="text-xs font-semibold text-[#111114] dark:text-white truncate">
                      {track.title}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {track.artist}
                    </p>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Dedicated Control Switches Section */}
      <section
        aria-labelledby="profile-controls-heading"
        className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] px-5 sm:px-6 py-2"
      >
        <div className="pt-4 pb-2">
          <h2 id="profile-controls-heading" className="font-display text-lg font-bold text-[#111114] dark:text-white">
            Studio &amp; Playback Controls
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Manage audio mastering, appearance, bandwidth usage, and playback behavior.
          </p>
        </div>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06]">
          {/* 1. RECO Studio Pro */}
          <div>
            <ControlSwitchRow
              title="RECO Studio Pro"
              description="Enable Studio Pro mastering presets and high-clarity listening profile."
              checked={settings.studioPro}
              onToggle={() => onSaveProfile({}, { studioPro: !settings.studioPro })}
            />
            {settings.studioPro && (
              <div className="pb-4 flex flex-wrap items-center gap-2">
                {STUDIO_PRESETS.map((preset) => {
                  const active = settings.audioPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSaveProfile({}, { audioPreset: preset.id })}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#FF3B5C] text-white'
                          : 'bg-black/[0.05] dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.12]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Dark Mode */}
          <ControlSwitchRow
            title="Dark Mode"
            description="Switch between Obsidian Studio dark theme and daylight alabaster."
            checked={settings.theme === 'dark'}
            onToggle={() =>
              onSaveProfile({}, { theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
          />

          {/* 3. Data Saver */}
          <ControlSwitchRow
            title="Data Saver"
            description="Reduce background artwork rendering and hold video loading until you tap Show Video."
            checked={settings.dataSaver}
            onToggle={() => onSaveProfile({}, { dataSaver: !settings.dataSaver })}
          />

          {/* 4. Auto-Play (Always On) */}
          <div className="flex items-center justify-between gap-4 py-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-[#111114] dark:text-white">Auto-Play</p>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#FF3B5C]/12 text-[#FF3B5C]">
                  Always On
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                Audio starts automatically as you scroll through tracks. Always enabled on RECO Pro.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={true}
              aria-disabled={true}
              aria-label="Auto-Play (Always On)"
              onClick={() => onNotify('Auto-Play is always enabled on RECO Pro')}
              className="w-12 h-7 rounded-full p-1 shrink-0 bg-[#FF3B5C] cursor-not-allowed opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
            >
              <span className="block w-5 h-5 rounded-full bg-white shadow-xs translate-x-5" />
            </button>
          </div>

          {/* Secondary: Auto-scroll on track finish */}
          <ControlSwitchRow
            title="Auto-scroll on track finish"
            description="Smoothly scroll to the next song in the vertical feed when playback finishes."
            checked={settings.autoAdvance}
            onToggle={() => onSaveProfile({}, { autoAdvance: !settings.autoAdvance })}
          />
        </div>
      </section>

      {/* Profile & Taste Preferences Form */}
      <form onSubmit={handleSubmit} className="space-y-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="profile-name" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              Display Name
            </label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              className="w-full h-11 px-3.5 rounded-xl text-sm bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
          </div>
          <div>
            <label htmlFor="profile-handle" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              Handle
            </label>
            <input
              id="profile-handle"
              type="text"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              maxLength={40}
              className="w-full h-11 px-3.5 rounded-xl text-sm bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="profile-bio" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
              Listening Bio
            </label>
            <textarea
              id="profile-bio"
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={220}
              className="w-full p-3.5 rounded-xl text-sm bg-white dark:bg-[#141418] border border-black/[0.1] dark:border-white/[0.1] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
            />
          </div>
        </div>

        {/* Feed Personalization: Moods */}
        <div>
          <h2 className="font-display text-base font-bold text-[#111114] dark:text-white mb-1">
            Preferred Feed Moods
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
            Used to personalize discovery mixes across RECO Pro.
          </p>
          <div className="flex flex-wrap gap-2">
            {MOOD_DEFINITIONS.map((m) => {
              const active = moods.includes(m.id);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleMood(m.id)}
                  className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#FF3B5C] text-white'
                      : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Feed Personalization: Languages (Expanded 20 languages) */}
        <div>
          <h2 className="font-display text-base font-bold text-[#111114] dark:text-white mb-1">
            Preferred Languages
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
            Choose the Indian and global music scenes you want surfaced in discovery.
          </p>
          <div className="flex flex-wrap gap-2">
            {LANGUAGE_SECTIONS.map((lang) => {
              const active = languages.includes(lang.id);
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => toggleLanguage(lang.id)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#111114] text-white dark:bg-white dark:text-[#111114]'
                      : 'bg-black/[0.05] dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.09] dark:hover:bg-white/[0.11]'
                  }`}
                >
                  {lang.displayLabel}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#FF3B5C] text-white text-sm font-medium hover:bg-[#e82d4d] transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {savedFeedback && <Check className="w-4 h-4" />}
            <span>{savedFeedback ? 'Preferences Saved' : saving ? 'Saving…' : 'Save Preferences'}</span>
          </button>

          <button
            type="button"
            onClick={onRegenerateFeed}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-sm font-medium text-[#111114] dark:text-white flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Apply &amp; Regenerate Feed</span>
          </button>
        </div>
      </form>

      {/* Song Bio Picker Modal (opened when clicking "Add Bio" in the Song Bio section) */}
      {showAddSongBioModal && (
        <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-xs p-0 sm:p-4">
          <button
            type="button"
            aria-label="Close Add Bio songs modal"
            onClick={() => setShowAddSongBioModal(false)}
            className="fixed inset-0 cursor-default"
          />
          <div className="relative z-10 w-full sm:max-w-lg max-h-[85dvh] bg-white dark:bg-[#141418] rounded-t-3xl sm:rounded-2xl border border-black/10 dark:border-white/10 flex flex-col shadow-2xl overflow-hidden">
            <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700 mx-auto mt-3 sm:hidden" />

            <div className="px-5 py-4 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Music2 className="w-5 h-5 text-[#FF3B5C] shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#111114] dark:text-white truncate">
                    Add Songs to Song Bio
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                    Tap Add Bio next to any song ({songBioTracks.length} selected)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddSongBioModal(false)}
                aria-label="Close modal"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search bar inside Add Bio picker */}
            <form
              onSubmit={handleSongBioSearch}
              className="px-5 py-3 border-b border-black/[0.08] dark:border-white/[0.08] flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={songBioSearch}
                  onChange={(e) => setSongBioSearch(e.target.value)}
                  placeholder="Search any song or artist for your bio..."
                  className="w-full h-10 pl-9 pr-3 rounded-xl text-sm bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                />
              </div>
              <button
                type="submit"
                disabled={!songBioSearch.trim() || pickerLoading}
                className="h-10 px-4 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                Search
              </button>
            </form>

            {/* Songs List with "Add Bio" button next to each song */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {pickerLoading && pickerSongs.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-zinc-500 dark:text-zinc-400">
                  <Loader2 className="w-5 h-5 animate-spin text-[#FF3B5C]" />
                  <span className="text-xs">Loading songs…</span>
                </div>
              ) : pickerSongs.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  No songs found. Try searching for an artist or song title above.
                </div>
              ) : (
                pickerSongs.map((track) => {
                  const inBio = songBioIds.has(track.videoId);
                  const busy = pickerBusyId === track.videoId;
                  return (
                    <div
                      key={`picker-${track.videoId}`}
                      className="p-2.5 rounded-xl bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.06] dark:border-white/[0.07] flex items-center gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddSongBioModal(false);
                          onPlayTrackInFeed(pickerSongs, pickerSongs.findIndex((t) => t.videoId === track.videoId), 'Song Bio Discovery');
                        }}
                        className="relative w-12 h-12 rounded-xl overflow-hidden bg-zinc-900 shrink-0 group"
                        aria-label={`Play ${track.title}`}
                      >
                        <TrackThumbnail
                          src={track.thumbnail}
                          alt={track.title}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-4 h-4 text-white fill-white" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#111114] dark:text-white truncate">
                          {track.title}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {track.artist}
                          {track.duration ? ` · ${track.duration}` : ''}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleSongBioInPicker(track)}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                          inBio
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/35 hover:bg-emerald-500/25'
                            : 'bg-[#FF3B5C] hover:bg-[#e82d4d] text-white'
                        }`}
                      >
                        {inBio ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Added</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Bio</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
