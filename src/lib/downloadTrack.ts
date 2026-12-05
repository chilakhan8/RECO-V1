import type { Track } from '../types';

/**
 * Generates and downloads an M3U media stream playlist file (.m3u) containing
 * the track metadata and direct YouTube playback reference.
 */
export function downloadTrackFile(track: Track): void {
  const safeBaseName = `${track.artist} - ${track.title}`
    .replace(/[^a-zA-Z0-9\s\-_]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 80) || track.videoId;

  const watchUrl = `https://www.youtube.com/watch?v=${track.videoId}`;
  const content = [
    '#EXTM3U',
    `#EXTINF:-1,${track.artist} - ${track.title}`,
    `#EXT-X-RECO-SOURCE:YouTube Data API v3`,
    `#EXT-X-RECO-THUMBNAIL:${track.thumbnail}`,
    watchUrl,
    '',
  ].join('\n');

  const blob = new Blob([content], { type: 'audio/x-mpegurl;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeBaseName}.m3u`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function formatCompactNumber(n?: number): string {
  if (!n || !Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}
