import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Bookmark,
  Calendar,
  ChevronRight,
  Clock,
  Download,
  FileAudio,
  HardDriveDownload,
  Heart,
  ListMusic,
  Pause,
  Play,
  Plus,
  Scissors,
  Trash2,
  Upload,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { getOfflineAudioBlob } from '../lib/offlineStorage';
import type { ArtistSummary, Playlist, Track } from '../types';
import { ArtistAvatar } from './ArtistAvatar';
import { RingtoneModal } from './RingtoneModal';
import { TrackThumbnail } from './TrackThumbnail';

export type LibrarySection =
  | 'liked'
  | 'downloads'
  | 'cutout'
  | 'saved'
  | 'uploads'
  | 'playlists'
  | 'history'
  | 'following';

interface LibraryPageProps {
  accountScopeKey: string;
  likedTracks: Track[];
  downloadedTracks: Track[];
  cutoutTracks: Track[];
  savedTracks: Track[];
  uploadedTracks: Track[];
  history: Track[];
  playlists: Playlist[];
  followedArtists: ArtistSummary[];
  focusSection?: { section: LibrarySection; nonce: number } | null;
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  onPlayOfflineTrack: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  onPauseOtherPlayback?: () => void;
  onToggleLike: (track: Track) => void;
  onToggleSave: (track: Track) => void;
  onRemoveDownload: (track: Track) => Promise<void>;
  onDeleteCutout: (trackId: string) => Promise<void>;
  onUploadAudio: (file: File, metadata: { title: string; artist: string; duration?: string }) => Promise<void>;
  onDeleteUpload: (trackId: string) => Promise<void>;
  onCreatePlaylist: (name: string, description: string) => Promise<void>;
  onDeletePlaylist: (playlistId: string) => Promise<void>;
  onRemoveFromPlaylist: (playlistId: string, track: Track) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onSelectArtist: (artistName: string) => void;
  onNotify: (msg: string) => void;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function toLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatHistoryDayLabel(dayKey: string): string {
  const today = new Date();
  const todayKey = toLocalDayKey(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayKey = toLocalDayKey(yesterday);

  const [y, m, d] = dayKey.split('-').map(Number);
  const parsed = y && m && d ? new Date(y, m - 1, d) : null;
  const formattedDate = parsed
    ? parsed.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : dayKey;

  if (dayKey === todayKey) return `Today · ${formattedDate}`;
  if (dayKey === yesterdayKey) return `Yesterday · ${formattedDate}`;
  return formattedDate;
}

function formatPlayedClockTime(iso?: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function readAudioDuration(file: File): Promise<string | undefined> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      const dur = audio.duration;
      URL.revokeObjectURL(objectUrl);
      if (Number.isFinite(dur) && dur > 0) {
        const mins = Math.floor(dur / 60);
        const secs = Math.floor(dur % 60);
        resolve(`${mins}:${secs < 10 ? '0' : ''}${secs}`);
      } else {
        resolve(undefined);
      }
    };
    audio.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(undefined);
    };
    audio.src = objectUrl;
  });
}

export function LibraryPage({
  accountScopeKey,
  likedTracks,
  downloadedTracks,
  cutoutTracks,
  savedTracks,
  uploadedTracks,
  history,
  playlists,
  followedArtists,
  focusSection = null,
  onPlayTrackInFeed,
  onPlayOfflineTrack,
  onPauseOtherPlayback,
  onToggleLike,
  onToggleSave,
  onRemoveDownload,
  onDeleteCutout,
  onUploadAudio,
  onDeleteUpload,
  onCreatePlaylist,
  onDeletePlaylist,
  onRemoveFromPlaylist,
  onClearHistory,
  onSelectArtist,
  onNotify,
}: LibraryPageProps) {
  const [section, setSection] = useState<LibrarySection>(focusSection?.section || 'liked');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [playingCutoutId, setPlayingCutoutId] = useState<string | null>(null);
  const cutoutAudioRef = useRef<HTMLAudioElement | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [playlistFormError, setPlaylistFormError] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  useEffect(() => {
    if (focusSection?.section) {
      setSection(focusSection.section);
      setSelectedPlaylistId(null);
    }
  }, [focusSection?.section, focusSection?.nonce]);

  useEffect(() => {
    return () => {
      if (cutoutAudioRef.current) {
        cutoutAudioRef.current.pause();
        cutoutAudioRef.current.src = '';
        cutoutAudioRef.current = null;
      }
    };
  }, []);

  const stopInlineCutoutAudio = () => {
    if (cutoutAudioRef.current) {
      cutoutAudioRef.current.pause();
    }
    setPlayingCutoutId(null);
  };

  const handleTogglePlayCutoutInline = (track: Track) => {
    if (!track.audioUrl) {
      onNotify('Instrumental audio file is unavailable for this track.');
      return;
    }
    if (playingCutoutId === track.videoId && cutoutAudioRef.current) {
      cutoutAudioRef.current.pause();
      setPlayingCutoutId(null);
      return;
    }
    onPauseOtherPlayback?.();
    if (!cutoutAudioRef.current) {
      const audio = new Audio();
      audio.onended = () => setPlayingCutoutId(null);
      audio.onerror = () => {
        setPlayingCutoutId(null);
        onNotify('Could not play this Cutout Music file.');
      };
      cutoutAudioRef.current = audio;
    }
    const audio = cutoutAudioRef.current;
    if (audio.src !== window.location.origin + track.audioUrl && audio.src !== track.audioUrl) {
      audio.src = track.audioUrl;
    }
    audio.currentTime = 0;
    audio
      .play()
      .then(() => setPlayingCutoutId(track.videoId))
      .catch(() => {
        setPlayingCutoutId(null);
        onNotify('Tap again to start instrumental playback.');
      });
  };

  const handleExportCutoutFile = (track: Track) => {
    if (!track.audioUrl) return;
    const safeName = `${track.artist || 'RECO'} - ${track.title || 'Instrumental'}`
      .replace(/[\\/:*?"<>|]+/g, '')
      .trim()
      .slice(0, 90);
    const a = document.createElement('a');
    a.href = track.audioUrl;
    a.download = `${safeName || 'cutout-music'}.mp3`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify(`Downloading ${safeName}.mp3`);
  };

  // Group listening history permanently by local calendar day (newest day first)
  const historyByDay = useMemo(() => {
    const todayKey = toLocalDayKey(new Date());
    const map = new Map<string, Track[]>();
    for (const track of history) {
      let dayKey = track.playedDay;
      if (!dayKey && track.playedAt) {
        const dt = new Date(track.playedAt);
        dayKey = Number.isNaN(dt.getTime()) ? todayKey : toLocalDayKey(dt);
      }
      if (!dayKey) dayKey = todayKey;
      const bucket = map.get(dayKey) || [];
      bucket.push(track);
      map.set(dayKey, bucket);
    }
    return Array.from(map.entries())
      .sort(([dayA], [dayB]) => dayB.localeCompare(dayA))
      .map(([dayKey, tracks]) => ({
        dayKey,
        label: formatHistoryDayLabel(dayKey),
        tracks,
      }));
  }, [history]);

  const activePlaylist = useMemo(
    () => (selectedPlaylistId ? playlists.find((p) => p.id === selectedPlaylistId) || null : null),
    [playlists, selectedPlaylistId]
  );

  // Clear selected playlist if it was deleted
  useEffect(() => {
    if (selectedPlaylistId && !playlists.some((p) => p.id === selectedPlaylistId)) {
      setSelectedPlaylistId(null);
    }
  }, [playlists, selectedPlaylistId]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Mobile Ringtone Studio state (scoped per account)
  const ringtoneLsKey = `reco-pro:${accountScopeKey}:ringtone-id`;
  const [ringtoneTrack, setRingtoneTrack] = useState<Track | null>(null);
  const [activeRingtoneId, setActiveRingtoneId] = useState<string | null>(() => {
    try {
      window.localStorage.removeItem('reco-active-ringtone-id');
      return window.localStorage.getItem(ringtoneLsKey);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      setActiveRingtoneId(window.localStorage.getItem(ringtoneLsKey));
    } catch {
      setActiveRingtoneId(null);
    }
    setRingtoneTrack(null);
    setSelectedPlaylistId(null);
  }, [ringtoneLsKey]);

  // Audio upload state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadArtist, setUploadArtist] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const tabs: Array<{ id: LibrarySection; label: string; count: number; icon: typeof Heart }> = [
    { id: 'liked', label: 'Liked', count: likedTracks.length, icon: Heart },
    { id: 'downloads', label: 'Downloads', count: downloadedTracks.length, icon: Download },
    { id: 'cutout', label: 'Cutout Music', count: cutoutTracks.length, icon: Scissors },
    { id: 'saved', label: 'Saved', count: savedTracks.length, icon: Bookmark },
    { id: 'uploads', label: 'Uploads', count: uploadedTracks.length, icon: Upload },
    { id: 'playlists', label: 'Playlists', count: playlists.length, icon: ListMusic },
    { id: 'history', label: 'History', count: history.length, icon: Clock },
    { id: 'following', label: 'Following', count: followedArtists.length, icon: Users },
  ];

  const handleExportOfflineAudio = async (track: Track) => {
    const cached = await getOfflineAudioBlob(track.videoId);
    if (!cached) {
      onNotify('Audio cache not found on this device. Download again from Home.');
      return;
    }
    const ext = cached.mime.includes('mpeg') || cached.mime.includes('mp3')
      ? 'mp3'
      : cached.mime.includes('wav')
        ? 'wav'
        : cached.mime.includes('ogg')
          ? 'ogg'
          : 'm4a';
    const safeName = `${track.artist || 'RECO'} - ${track.title || 'Track'}`
      .replace(/[\\/:*?"<>|]+/g, '')
      .trim()
      .slice(0, 90);
    const url = URL.createObjectURL(cached.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName || 'reco-track'}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    onNotify(`Saved ${safeName}.${ext}`);
  };

  const handleFileChosen = (file: File | undefined | null) => {
    if (!file) return;
    setUploadError(null);
    const maxBytes = 25 * 1024 * 1024;
    if (file.size > maxBytes) {
      setUploadError('File exceeds the 25 MB limit. Choose a smaller audio file.');
      return;
    }
    const validExt = /\.(mp3|wav|m4a|ogg|flac|aac|webm)$/i.test(file.name);
    if (!file.type.startsWith('audio/') && !validExt) {
      setUploadError('Please select a valid audio file (MP3, WAV, M4A, OGG, FLAC, AAC, or WEBM).');
      return;
    }
    setSelectedFile(file);
    const cleanedBase = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    const parts = cleanedBase.split(/\s+-\s+/);
    if (parts.length >= 2) {
      setUploadArtist(parts[0].trim());
      setUploadTitle(parts.slice(1).join(' - ').trim());
    } else {
      setUploadTitle(cleanedBase || 'Untitled Track');
      setUploadArtist('');
    }
    setShowUploadPanel(true);
    setSection('uploads');
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || uploading) return;
    setUploading(true);
    setUploadError(null);
    try {
      const duration = await readAudioDuration(selectedFile);
      await onUploadAudio(selectedFile, {
        title: uploadTitle.trim() || selectedFile.name.replace(/\.[^.]+$/, ''),
        artist: uploadArtist.trim() || 'Local Upload',
        duration,
      });
      setSelectedFile(null);
      setUploadTitle('');
      setUploadArtist('');
      setShowUploadPanel(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newPlName.trim();
    if (!cleanName || creatingPlaylist) return;
    setCreatingPlaylist(true);
    setPlaylistFormError(null);
    try {
      await onCreatePlaylist(cleanName, newPlDesc.trim());
      setNewPlName('');
      setNewPlDesc('');
      setShowCreateForm(false);
    } catch (err) {
      setPlaylistFormError(err instanceof Error ? err.message : 'Could not create playlist.');
    } finally {
      setCreatingPlaylist(false);
    }
  };

  const renderTrackList = (
    list: Track[],
    feedTitle: string,
    emptyText: string,
    onRemove?: (t: Track) => void,
    options?: { showRingtoneButton?: boolean }
  ) => {
    if (list.length === 0) {
      return (
        <div className="py-16 text-center rounded-2xl border border-dashed border-black/15 dark:border-white/15">
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{emptyText}</p>
        </div>
      );
    }

    return (
      <div>
        <div className="flex items-center justify-between mb-4">
          <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
            {list.length} {list.length === 1 ? 'track' : 'tracks'}
          </p>
          <button
            type="button"
            onClick={() => onPlayTrackInFeed(list, 0, feedTitle)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-medium flex items-center gap-1.5 hover:bg-[#e82d4d] transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Play All in Feed</span>
          </button>
        </div>

        <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
          {list.map((track, idx) => {
            const isRingtoneActive = activeRingtoneId === track.videoId;
            return (
              <div
                key={`${track.videoId}-${idx}`}
                className="py-3 flex items-center gap-3 group"
              >
                <button
                  type="button"
                  onClick={() => onPlayTrackInFeed(list, idx, feedTitle)}
                  className="relative w-14 h-11 rounded-lg overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                >
                  <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
                  <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Play className="w-4 h-4 text-white fill-white" />
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayTrackInFeed(list, idx, feedTitle)}
                    className="text-sm font-semibold text-[#111114] dark:text-white hover:text-[#FF3B5C] transition-colors truncate block text-left w-full"
                  >
                    {track.title}
                  </button>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {track.artist}
                    {track.duration ? ` · ${track.duration}` : ''}
                    {track.fileSizeBytes ? ` · ${formatFileSize(track.fileSizeBytes)}` : ''}
                  </p>
                </div>

                {options?.showRingtoneButton && (
                  <button
                    type="button"
                    onClick={() => setRingtoneTrack(track)}
                    aria-label={`Set ${track.title} as mobile ringtone`}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                      isRingtoneActive
                        ? 'bg-[#FF3B5C] text-white'
                        : 'bg-black/[0.05] dark:bg-white/[0.07] text-[#111114] dark:text-white hover:bg-[#FF3B5C] hover:text-white'
                    }`}
                  >
                    <BellRing className="w-3.5 h-3.5 shrink-0" />
                    <span>{isRingtoneActive ? 'Ringtone Set' : 'Set Ringtone'}</span>
                  </button>
                )}

                {onRemove && (
                  <button
                    type="button"
                    onClick={() => onRemove(track)}
                    aria-label={`Remove ${track.title}`}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/5 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac,.webm"
        onChange={(e) => handleFileChosen(e.target.files?.[0])}
        className="hidden"
        aria-label="Choose audio file to upload"
      />

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#111114] dark:text-white">
            Your Library
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Liked tracks, offline downloads, vocal-removed Cutout Music, saved cuts, uploads, playlists, and history.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => {
              setSection('uploads');
              setShowUploadPanel((v) => !v);
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#FF3B5C] text-white text-sm font-medium flex items-center gap-2 hover:bg-[#e82d4d] transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>Upload File</span>
          </button>

          {section === 'history' && history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors whitespace-nowrap"
            >
              Clear History
            </button>
          )}
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2 mb-6 border-b border-black/[0.08] dark:border-white/[0.08]">
        {tabs.map(({ id, label, count, icon: Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSection(id);
                setSelectedPlaylistId(null);
              }}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#111114] text-white dark:bg-white dark:text-[#111114]'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-black/[0.05] dark:hover:bg-white/[0.06]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
              <span className="font-mono tabular-nums text-[11px] opacity-70">{count}</span>
            </button>
          );
        })}
      </div>

      {/* File Upload Dropzone & Metadata Form (Visible when Upload File clicked or inside Uploads tab) */}
      {(showUploadPanel || section === 'uploads') && (
        <div className="mb-8 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#111114] dark:text-white">
                Upload Local Audio
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                MP3, WAV, M4A, OGG, FLAC, AAC, or WEBM · Max 25 MB · Stored in your Library
              </p>
            </div>
            {showUploadPanel && section !== 'uploads' && (
              <button
                type="button"
                onClick={() => setShowUploadPanel(false)}
                aria-label="Close upload box"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {!selectedFile ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                handleFileChosen(e.dataTransfer.files?.[0]);
              }}
              className={`rounded-xl border border-dashed p-6 sm:p-8 text-center transition-colors ${
                isDragging
                  ? 'border-[#FF3B5C] bg-[#FF3B5C]/5'
                  : 'border-black/15 dark:border-white/15 bg-black/[0.02] dark:bg-white/[0.02]'
              }`}
            >
              <FileAudio className="w-8 h-8 text-[#FF3B5C] mx-auto mb-3" />
              <p className="text-sm font-medium text-[#111114] dark:text-white">
                Drop an audio file here, or browse from your device
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Uploaded tracks play natively in your Library and Vertical Feed
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#111114] dark:bg-white text-white dark:text-[#111114] text-xs sm:text-sm font-medium hover:opacity-90 transition-opacity"
              >
                Choose Audio File
              </button>
            </div>
          ) : (
            <form onSubmit={handleUploadSubmit} className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/[0.04] dark:bg-white/[0.05]">
                <div className="flex items-center gap-3 min-w-0">
                  <FileAudio className="w-5 h-5 text-[#FF3B5C] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#111114] dark:text-white truncate">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                      {formatFileSize(selectedFile.size)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  aria-label="Clear selected file"
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-zinc-500 hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="upload-title" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                    Track Title
                  </label>
                  <input
                    id="upload-title"
                    type="text"
                    required
                    maxLength={180}
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    placeholder="Song title"
                    className="w-full h-11 px-3.5 rounded-xl text-sm bg-black/[0.04] dark:bg-white/[0.06] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                  />
                </div>
                <div>
                  <label htmlFor="upload-artist" className="block text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                    Artist Name
                  </label>
                  <input
                    id="upload-artist"
                    type="text"
                    maxLength={120}
                    value={uploadArtist}
                    onChange={(e) => setUploadArtist(e.target.value)}
                    placeholder="Artist or creator"
                    className="w-full h-11 px-3.5 rounded-xl text-sm bg-black/[0.04] dark:bg-white/[0.06] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFile(null);
                    setUploadError(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="min-h-[42px] px-4 rounded-xl text-xs font-medium text-zinc-500 hover:bg-black/5 dark:hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="min-h-[42px] px-5 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-medium hover:bg-[#e82d4d] disabled:opacity-50 transition-colors"
                >
                  {uploading ? 'Uploading…' : 'Save to Library'}
                </button>
              </div>
            </form>
          )}

          {uploadError && (
            <p role="alert" className="mt-3 text-xs font-medium text-[#FF3B5C]">
              {uploadError}
            </p>
          )}
        </div>
      )}

      {section === 'liked' &&
        renderTrackList(
          likedTracks,
          'Liked Songs',
          'Tap the heart button on any track in the feed to build your Liked Songs.',
          onToggleLike,
          { showRingtoneButton: true }
        )}

      {section === 'downloads' && (
        <div>
          <div className="mb-5 p-4 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center shrink-0">
                <WifiOff className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white">
                  {isOnline ? 'Offline Music Vault · RECO Pro' : 'Offline Mode · Playing from RECO Pro Vault'}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Songs downloaded from Home are stored right inside RECO Pro so you can listen anytime without internet.
                </p>
              </div>
            </div>
            {downloadedTracks.length > 0 && (
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                  {formatFileSize(
                    downloadedTracks.reduce((sum, t) => sum + (t.offlineAudioSize || 0), 0)
                  ) || `${downloadedTracks.length} saved`}
                </span>
                <button
                  type="button"
                  onClick={() => onPlayOfflineTrack(downloadedTracks, 0, 'Offline Downloads')}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-medium flex items-center gap-1.5 hover:bg-[#e82d4d] transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play All Offline</span>
                </button>
              </div>
            )}
          </div>

          {downloadedTracks.length === 0 ? (
            <div className="py-16 px-4 text-center rounded-2xl border border-dashed border-black/15 dark:border-white/15">
              <Download className="w-8 h-8 text-zinc-400 mx-auto mb-3" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No offline songs downloaded yet.
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-md mx-auto">
                Tap the Download button on any song in the Home feed to save it here inside RECO Pro for offline listening.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
              {downloadedTracks.map((track, idx) => (
                <div key={`dl-${track.videoId}-${idx}`} className="py-3 flex items-center gap-3 group">
                  <button
                    type="button"
                    onClick={() => onPlayOfflineTrack(downloadedTracks, idx, 'Offline Downloads')}
                    className="relative w-14 h-11 rounded-lg overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                  >
                    <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
                    <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <Play className="w-4 h-4 text-white fill-white" />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onPlayOfflineTrack(downloadedTracks, idx, 'Offline Downloads')}
                      className="text-sm font-semibold text-[#111114] dark:text-white hover:text-[#FF3B5C] transition-colors truncate block text-left w-full"
                    >
                      {track.title}
                    </button>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {track.artist}
                      {track.duration ? ` · ${track.duration}` : ''}
                      {track.offlineAudioSize ? ` · ${formatFileSize(track.offlineAudioSize)}` : ''}
                      {track.offlineReady ? ' · Offline Ready' : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPlayOfflineTrack(downloadedTracks, idx, 'Offline Downloads')}
                    className="min-h-[40px] px-3 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-[#FF3B5C] hover:text-white text-[#111114] dark:text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span className="hidden sm:inline">Play Offline</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleExportOfflineAudio(track)}
                    aria-label={`Export ${track.title} audio file`}
                    title="Save audio file to device"
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 dark:text-zinc-400 hover:text-[#111114] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
                  >
                    <HardDriveDownload className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void onRemoveDownload(track)}
                    aria-label={`Delete ${track.title} from offline downloads`}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/5 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'cutout' && (
        <div>
          <div className="mb-5 p-4 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FF3B5C]/12 text-[#FF3B5C] flex items-center justify-center shrink-0">
                <Scissors className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white">
                  Cutout Music
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Full-track vocal-removed instrumentals (songs up to 5 minutes) isolated from Share to Apps and automatically saved to your Library.
                </p>
              </div>
            </div>
            {cutoutTracks.length > 0 && (
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                  {formatFileSize(
                    cutoutTracks.reduce((sum, t) => sum + (t.fileSizeBytes || 0), 0)
                  ) || `${cutoutTracks.length} saved`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    stopInlineCutoutAudio();
                    onPlayTrackInFeed(cutoutTracks, 0, 'Cutout Music');
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-medium flex items-center gap-1.5 hover:bg-[#e82d4d] transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play All in Feed</span>
                </button>
              </div>
            )}
          </div>

          {cutoutTracks.length === 0 ? (
            <div className="py-16 px-4 text-center rounded-2xl border border-dashed border-black/15 dark:border-white/15">
              <Scissors className="w-8 h-8 text-zinc-400 mx-auto mb-3" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                No Cutout Music saved yet.
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-md mx-auto">
                Open the Share menu on any song and tap Cutout Music below Set Status to remove vocals and save the instrumental track here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.06] border-t border-b border-black/[0.06] dark:border-white/[0.06]">
              {cutoutTracks.map((track, idx) => {
                const isInlinePlaying = playingCutoutId === track.videoId;
                return (
                  <div key={`cutout-${track.videoId}-${idx}`} className="py-3 flex items-center gap-3 group">
                    <button
                      type="button"
                      onClick={() => handleTogglePlayCutoutInline(track)}
                      aria-label={isInlinePlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                      className="relative w-14 h-11 rounded-lg overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                    >
                      <TrackThumbnail src={track.thumbnail} alt={track.title} className="w-full h-full object-cover" />
                      <span
                        className={`absolute inset-0 bg-black/50 transition-opacity flex items-center justify-center ${
                          isInlinePlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isInlinePlaying ? (
                          <Pause className="w-4 h-4 text-white fill-white" />
                        ) : (
                          <Play className="w-4 h-4 text-white fill-white" />
                        )}
                      </span>
                    </button>

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          stopInlineCutoutAudio();
                          onPlayTrackInFeed(cutoutTracks, idx, 'Cutout Music');
                        }}
                        className="text-sm font-semibold text-[#111114] dark:text-white hover:text-[#FF3B5C] transition-colors truncate block text-left w-full"
                      >
                        {track.title}
                      </button>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5 font-mono tabular-nums">
                        <span className="font-sans">{track.artist}</span>
                        {track.duration ? ` · ${track.duration}` : ''}
                        {track.fileSizeBytes ? ` · ${formatFileSize(track.fileSizeBytes)}` : ''}
                        <span className="font-sans"> · Vocals Removed</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleTogglePlayCutoutInline(track)}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C] ${
                        isInlinePlaying
                          ? 'bg-[#FF3B5C] text-white'
                          : 'bg-black/[0.05] dark:bg-white/[0.07] hover:bg-[#FF3B5C] hover:text-white text-[#111114] dark:text-white'
                      }`}
                    >
                      {isInlinePlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5 fill-current" />
                          <span className="hidden sm:inline">Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span className="hidden sm:inline">Play</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleExportCutoutFile(track)}
                      aria-label={`Download ${track.title} MP3`}
                      title="Save instrumental MP3 to device"
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 dark:text-zinc-400 hover:text-[#111114] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
                    >
                      <HardDriveDownload className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (playingCutoutId === track.videoId) stopInlineCutoutAudio();
                        void onDeleteCutout(track.videoId);
                      }}
                      aria-label={`Delete ${track.title} from Cutout Music`}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/5 transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'saved' &&
        renderTrackList(
          savedTracks,
          'Saved Tracks',
          'Bookmark tracks from the feed or Explore charts to save them here.',
          onToggleSave
        )}

      {section === 'uploads' &&
        renderTrackList(
          uploadedTracks,
          'Uploaded Audio',
          'No local audio files uploaded yet. Use the upload zone above to add your own tracks.',
          (t) => {
            void onDeleteUpload(t.videoId);
          }
        )}

      {section === 'history' && (
        <div>
          {historyByDay.length === 0 ? (
            <div className="py-16 text-center rounded-2xl border border-dashed border-black/15 dark:border-white/15">
              <Clock className="w-8 h-8 text-zinc-400 mx-auto mb-3" />
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Tracks you listen to in the vertical feed will be saved here by day.
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Your listening history stays stored across days unless you manually clear it.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
                <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  {history.length} {history.length === 1 ? 'song' : 'songs'} stored across{' '}
                  {historyByDay.length} {historyByDay.length === 1 ? 'day' : 'days'}
                </p>
                <button
                  type="button"
                  onClick={() => onPlayTrackInFeed(history, 0, 'Listening History')}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#FF3B5C] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#e82d4d] transition-colors whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play All History</span>
                </button>
              </div>

              {historyByDay.map((group) => (
                <section
                  key={group.dayKey}
                  className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] overflow-hidden"
                >
                  <div className="px-4 py-3 bg-black/[0.025] dark:bg-white/[0.03] border-b border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Calendar className="w-4 h-4 text-[#FF3B5C] shrink-0" />
                      <h2 className="font-display text-sm sm:text-base font-bold text-[#111114] dark:text-white truncate">
                        {group.label}
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 shrink-0">
                        ({group.tracks.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onPlayTrackInFeed(group.tracks, 0, `History · ${group.label}`)}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-black/[0.05] dark:bg-white/[0.08] hover:bg-[#FF3B5C] hover:text-white text-xs font-medium text-[#111114] dark:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>Play Day</span>
                    </button>
                  </div>

                  <div className="divide-y divide-black/[0.05] dark:divide-white/[0.05] px-4">
                    {group.tracks.map((track, idx) => {
                      const clockStr = formatPlayedClockTime(track.playedAt);
                      return (
                        <div
                          key={`hist-${group.dayKey}-${track.videoId}-${idx}`}
                          className="py-3 flex items-center gap-3 group"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onPlayTrackInFeed(group.tracks, idx, `History · ${group.label}`)
                            }
                            className="relative w-14 h-11 rounded-lg overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                          >
                            <TrackThumbnail
                              src={track.thumbnail}
                              alt={track.title}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                              <Play className="w-4 h-4 text-white fill-white" />
                            </span>
                          </button>

                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() =>
                                onPlayTrackInFeed(group.tracks, idx, `History · ${group.label}`)
                              }
                              className="text-sm font-semibold text-[#111114] dark:text-white hover:text-[#FF3B5C] transition-colors truncate block text-left w-full"
                            >
                              {track.title}
                            </button>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                              {track.artist}
                              {track.duration ? ` · ${track.duration}` : ''}
                              {clockStr ? ` · Played at ${clockStr}` : ''}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'playlists' && (
        <div className="space-y-5">
          {/* Active Playlist Detail View (displayed when clicking a named playlist) */}
          {activePlaylist ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedPlaylistId(null)}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-black/[0.05] dark:bg-white/[0.07] hover:bg-black/[0.09] dark:hover:bg-white/[0.12] text-xs sm:text-sm font-medium text-[#111114] dark:text-white inline-flex items-center gap-2 transition-colors"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>All Playlists</span>
                </button>

                <div className="flex items-center gap-2">
                  {activePlaylist.tracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onPlayTrackInFeed(activePlaylist.tracks, 0, activePlaylist.name)}
                      className="min-h-[40px] px-4 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Play All</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const id = activePlaylist.id;
                      setSelectedPlaylistId(null);
                      void onDeletePlaylist(id);
                    }}
                    aria-label={`Delete playlist ${activePlaylist.name}`}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08]">
                <div className="flex items-center gap-4 pb-4 border-b border-black/[0.06] dark:border-white/[0.06]">
                  <div className="w-16 h-16 rounded-xl overflow-hidden bg-black/[0.06] dark:bg-white/[0.08] flex items-center justify-center shrink-0">
                    {activePlaylist.tracks[0] ? (
                      <TrackThumbnail
                        src={activePlaylist.tracks[0].thumbnail}
                        alt={activePlaylist.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ListMusic className="w-7 h-7 text-[#FF3B5C]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#111114] dark:text-white truncate">
                      {activePlaylist.name}
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      {activePlaylist.description || 'Custom playlist'} ·{' '}
                      <span className="font-mono tabular-nums">
                        {activePlaylist.tracks.length}{' '}
                        {activePlaylist.tracks.length === 1 ? 'song' : 'songs'}
                      </span>
                    </p>
                  </div>
                </div>

                {activePlaylist.tracks.length === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                      No songs in “{activePlaylist.name}” yet.
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      Tap the Playlist button on any song on the Home page and select “{activePlaylist.name}” to add songs here.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-black/[0.05] dark:divide-white/[0.05] mt-2">
                    {activePlaylist.tracks.map((t, i) => (
                      <div key={`${activePlaylist.id}-${t.videoId}-${i}`} className="py-3 flex items-center gap-3 group">
                        <button
                          type="button"
                          onClick={() => onPlayTrackInFeed(activePlaylist.tracks, i, activePlaylist.name)}
                          className="relative w-14 h-11 rounded-lg overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3B5C]"
                        >
                          <TrackThumbnail src={t.thumbnail} alt={t.title} className="w-full h-full object-cover" />
                          <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <Play className="w-4 h-4 text-white fill-white" />
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayTrackInFeed(activePlaylist.tracks, i, activePlaylist.name)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="text-sm font-semibold text-[#111114] dark:text-white truncate hover:text-[#FF3B5C]">
                            {t.title}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {t.artist}
                            {t.duration ? ` · ${t.duration}` : ''}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onRemoveFromPlaylist(activePlaylist.id, t)}
                          aria-label={`Remove ${t.title} from ${activePlaylist.name}`}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Playlists Directory List (click any playlist name to open & view its songs) */
            <>
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Tap any playlist name to open and play its songs.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateForm((v) => !v);
                    setPlaylistFormError(null);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF3B5C] hover:bg-[#e82d4d] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>New Playlist</span>
                </button>
              </div>

              {(showCreateForm || playlists.length === 0) && (
                <form
                  onSubmit={handleCreatePlaylist}
                  className="p-5 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] space-y-3"
                >
                  <h2 className="font-display text-base font-bold text-[#111114] dark:text-white">
                    Create Named Playlist
                  </h2>
                  <input
                    type="text"
                    value={newPlName}
                    onChange={(e) => setNewPlName(e.target.value)}
                    placeholder="Playlist name (e.g. Late Night Drive, Favorites)"
                    maxLength={80}
                    required
                    className="w-full h-11 px-3.5 rounded-xl text-sm bg-black/[0.04] dark:bg-white/[0.06] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                  />
                  <input
                    type="text"
                    value={newPlDesc}
                    onChange={(e) => setNewPlDesc(e.target.value)}
                    placeholder="Short description (optional)"
                    maxLength={200}
                    className="w-full h-11 px-3.5 rounded-xl text-sm bg-black/[0.04] dark:bg-white/[0.06] text-[#111114] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#FF3B5C]"
                  />
                  {playlistFormError && (
                    <p role="alert" className="text-xs font-medium text-[#FF3B5C]">
                      {playlistFormError}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    {playlists.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowCreateForm(false)}
                        className="min-h-[40px] px-4 rounded-xl text-xs font-medium text-zinc-500 hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={!newPlName.trim() || creatingPlaylist}
                      className="min-h-[40px] px-5 rounded-xl bg-[#FF3B5C] text-white text-xs sm:text-sm font-semibold hover:bg-[#e82d4d] disabled:opacity-50"
                    >
                      {creatingPlaylist ? 'Creating…' : 'Create Playlist'}
                    </button>
                  </div>
                </form>
              )}

              {playlists.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {playlists.map((pl) => (
                    <div
                      key={pl.id}
                      className="rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] hover:border-[#FF3B5C]/45 transition-colors flex items-center gap-3 p-3.5"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedPlaylistId(pl.id)}
                        className="flex items-center gap-3.5 min-w-0 flex-1 text-left group focus-visible:outline-none"
                      >
                        <div className="w-14 h-14 rounded-xl overflow-hidden bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center shrink-0">
                          {pl.tracks[0] ? (
                            <TrackThumbnail
                              src={pl.tracks[0].thumbnail}
                              alt={pl.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ListMusic className="w-6 h-6 text-[#FF3B5C]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="font-display text-base font-bold text-[#111114] dark:text-white group-hover:text-[#FF3B5C] transition-colors truncate">
                            {pl.name}
                          </h3>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            <span className="font-mono tabular-nums">
                              {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                            </span>
                            {pl.description ? ` · ${pl.description}` : ''}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-[#FF3B5C] shrink-0 transition-colors" />
                      </button>

                      <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-black/[0.06] dark:border-white/[0.06]">
                        {pl.tracks.length > 0 && (
                          <button
                            type="button"
                            onClick={() => onPlayTrackInFeed(pl.tracks, 0, pl.name)}
                            aria-label={`Play playlist ${pl.name}`}
                            className="w-9 h-9 rounded-xl bg-[#FF3B5C]/12 hover:bg-[#FF3B5C] text-[#FF3B5C] hover:text-white flex items-center justify-center transition-colors"
                          >
                            <Play className="w-4 h-4 fill-current" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeletePlaylist(pl.id)}
                          aria-label={`Delete playlist ${pl.name}`}
                          className="w-9 h-9 rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {section === 'following' && (
        <div>
          {followedArtists.length === 0 ? (
            <div className="py-16 text-center rounded-2xl border border-dashed border-black/15 dark:border-white/15">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Follow artists in the Artists tab to keep their catalogs close.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {followedArtists.map((artist) => (
                <button
                  key={artist.id}
                  type="button"
                  onClick={() => onSelectArtist(artist.name)}
                  className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] hover:border-[#FF3B5C]/40 flex flex-col items-center text-center transition-colors"
                >
                  <div className="w-20 h-20 rounded-full overflow-hidden mb-3 border border-black/10 dark:border-white/10 bg-zinc-900">
                    <ArtistAvatar
                      name={artist.name}
                      avatarUrl={artist.avatarUrl}
                      sampleVideoId={artist.sampleVideoId}
                      accentHex={artist.accentHex}
                      size="sm"
                    />
                  </div>
                  <p className="font-display text-sm font-bold text-[#111114] dark:text-white truncate max-w-full">
                    {artist.name}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate max-w-full">
                    {artist.genre}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <RingtoneModal
        track={ringtoneTrack}
        isActiveRingtone={Boolean(ringtoneTrack && activeRingtoneId === ringtoneTrack.videoId)}
        onClose={() => setRingtoneTrack(null)}
        onSetActiveRingtone={(t) => {
          setActiveRingtoneId(t.videoId);
          try {
            window.localStorage.setItem(ringtoneLsKey, t.videoId);
          } catch {
            // ignore storage errors
          }
        }}
        onNotify={onNotify}
      />
    </div>
  );
}
