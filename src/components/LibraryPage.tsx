import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Clock,
  FileAudio,
  Heart,
  ListMusic,
  Play,
  Plus,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { ArtistSummary, Playlist, Track } from '../types';
import { TrackThumbnail } from './TrackThumbnail';

type LibrarySection = 'liked' | 'saved' | 'uploads' | 'playlists' | 'history' | 'following';

interface LibraryPageProps {
  likedTracks: Track[];
  savedTracks: Track[];
  uploadedTracks: Track[];
  history: Track[];
  playlists: Playlist[];
  followedArtists: ArtistSummary[];
  onPlayTrackInFeed: (tracks: Track[], startIndex: number, feedTitle: string) => void;
  onToggleLike: (track: Track) => void;
  onToggleSave: (track: Track) => void;
  onUploadAudio: (file: File, metadata: { title: string; artist: string; duration?: string }) => Promise<void>;
  onDeleteUpload: (trackId: string) => Promise<void>;
  onCreatePlaylist: (name: string, description: string) => Promise<void>;
  onDeletePlaylist: (playlistId: string) => Promise<void>;
  onRemoveFromPlaylist: (playlistId: string, track: Track) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onSelectArtist: (artistName: string) => void;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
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
  likedTracks,
  savedTracks,
  uploadedTracks,
  history,
  playlists,
  followedArtists,
  onPlayTrackInFeed,
  onToggleLike,
  onToggleSave,
  onUploadAudio,
  onDeleteUpload,
  onCreatePlaylist,
  onDeletePlaylist,
  onRemoveFromPlaylist,
  onClearHistory,
  onSelectArtist,
}: LibraryPageProps) {
  const [section, setSection] = useState<LibrarySection>('liked');
  const [newPlName, setNewPlName] = useState('');
  const [newPlDesc, setNewPlDesc] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);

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
    { id: 'saved', label: 'Saved', count: savedTracks.length, icon: Bookmark },
    { id: 'uploads', label: 'Uploads', count: uploadedTracks.length, icon: Upload },
    { id: 'playlists', label: 'Playlists', count: playlists.length, icon: ListMusic },
    { id: 'history', label: 'History', count: history.length, icon: Clock },
    { id: 'following', label: 'Following', count: followedArtists.length, icon: Users },
  ];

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
    if (!newPlName.trim()) return;
    await onCreatePlaylist(newPlName.trim(), newPlDesc.trim());
    setNewPlName('');
    setNewPlDesc('');
    setShowCreateForm(false);
  };

  const renderTrackList = (
    list: Track[],
    feedTitle: string,
    emptyText: string,
    onRemove?: (t: Track) => void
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
          {list.map((track, idx) => (
            <div
              key={`${track.videoId}-${idx}`}
              className="py-3 flex items-center gap-3.5 group"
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
          ))}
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
            Liked tracks, saved cuts, uploaded local audio files, playlists, and listening history.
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

          {section === 'playlists' && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-black/[0.06] dark:bg-white/[0.08] text-[#111114] dark:text-white text-sm font-medium flex items-center gap-1.5 hover:bg-black/[0.1] dark:hover:bg-white/[0.13] transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>New Playlist</span>
            </button>
          )}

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
              onClick={() => setSection(id)}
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
          onToggleLike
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

      {section === 'history' &&
        renderTrackList(
          history,
          'Recently Played',
          'Tracks you listen to in the vertical feed will appear here automatically.'
        )}

      {section === 'playlists' && (
        <div className="space-y-6">
          {showCreateForm && (
            <form
              onSubmit={handleCreatePlaylist}
              className="p-5 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08] space-y-3"
            >
              <h2 className="font-display text-base font-bold text-[#111114] dark:text-white">
                Create Playlist
              </h2>
              <input
                type="text"
                value={newPlName}
                onChange={(e) => setNewPlName(e.target.value)}
                placeholder="Playlist name (e.g. Late Night Drive)"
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
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="min-h-[40px] px-4 rounded-xl text-xs font-medium text-zinc-500 hover:bg-black/5 dark:hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-xl bg-[#FF3B5C] text-white text-xs font-medium hover:bg-[#e82d4d]"
                >
                  Create Playlist
                </button>
              </div>
            </form>
          )}

          {playlists.length === 0 ? (
            <div className="py-16 text-center rounded-2xl border border-dashed border-black/15 dark:border-white/15">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">No playlists created yet.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {playlists.map((pl) => (
                <div
                  key={pl.id}
                  className="p-5 rounded-2xl bg-white dark:bg-[#141418] border border-black/[0.08] dark:border-white/[0.08]"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-black/[0.06] dark:border-white/[0.06]">
                    <div>
                      <h3 className="font-display text-lg font-bold text-[#111114] dark:text-white">
                        {pl.name}
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {pl.description} ·{' '}
                        <span className="font-mono tabular-nums">{pl.tracks.length} tracks</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {pl.tracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onPlayTrackInFeed(pl.tracks, 0, pl.name)}
                          className="min-h-[40px] px-4 rounded-xl bg-[#FF3B5C] text-white text-xs font-medium flex items-center gap-1.5 hover:bg-[#e82d4d]"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Play</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeletePlaylist(pl.id)}
                        aria-label={`Delete playlist ${pl.name}`}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-[#FF3B5C] hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {pl.tracks.length === 0 ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 pt-4">
                      Add tracks from the vertical feed using the Add to Playlist button.
                    </p>
                  ) : (
                    <div className="divide-y divide-black/[0.05] dark:divide-white/[0.05] mt-2">
                      {pl.tracks.map((t, i) => (
                        <div key={`${pl.id}-${t.videoId}`} className="py-2.5 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onPlayTrackInFeed(pl.tracks, i, pl.name)}
                            className="w-12 h-9 rounded-lg overflow-hidden shrink-0"
                          >
                            <TrackThumbnail src={t.thumbnail} alt={t.title} className="w-full h-full object-cover" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPlayTrackInFeed(pl.tracks, i, pl.name)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="text-sm font-medium text-[#111114] dark:text-white truncate hover:text-[#FF3B5C]">
                              {t.title}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">{t.artist}</p>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveFromPlaylist(pl.id, t)}
                            aria-label={`Remove ${t.title} from ${pl.name}`}
                            className="w-9 h-9 flex items-center justify-center rounded-lg text-zinc-400 hover:text-[#FF3B5C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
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
                  <div className="w-20 h-20 rounded-full overflow-hidden mb-3 border border-black/10 dark:border-white/10">
                    <TrackThumbnail
                      src={`https://i.ytimg.com/vi/${artist.sampleVideoId}/hqdefault.jpg`}
                      alt={artist.name}
                      className="w-full h-full object-cover"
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
    </div>
  );
}
