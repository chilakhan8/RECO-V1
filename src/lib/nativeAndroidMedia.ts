import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeMediaActionEvent {
  action: 'play' | 'pause' | 'next' | 'previous' | 'stop' | 'seek';
  positionSec?: number;
}

export interface NativeMediaSessionPayload {
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string;
  isPlaying: boolean;
  positionSec: number;
  durationSec: number;
}

interface RecoMediaPluginInterface {
  updateSession(options: NativeMediaSessionPayload): Promise<void>;
  stopSession(): Promise<void>;
  requestNotificationPermission(): Promise<{ requested: boolean }>;
  addListener(
    eventName: 'nativeMediaAction',
    listenerFunc: (event: NativeMediaActionEvent) => void
  ): Promise<PluginListenerHandle>;
}

const RecoMedia = registerPlugin<RecoMediaPluginInterface>('RecoMedia');

let lastFingerprint = '';
let lastSyncTs = 0;
let listenerRegistered = false;

export function isNativeAndroidApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export function syncNativeAndroidMediaSession(
  payload: NativeMediaSessionPayload | null,
  options?: { positionOnly?: boolean }
): void {
  if (!isNativeAndroidApp()) return;

  if (!payload) {
    lastFingerprint = '';
    lastSyncTs = 0;
    void RecoMedia.stopSession().catch(() => {
      // Native plugin unavailable or service already stopped
    });
    return;
  }

  const normalized: NativeMediaSessionPayload = {
    title: payload.title || 'RECO Pro',
    artist: payload.artist || 'RECO Pro',
    album: payload.album || 'RECO Pro',
    artworkUrl: payload.artworkUrl || '',
    isPlaying: Boolean(payload.isPlaying),
    positionSec: Number.isFinite(payload.positionSec) ? Math.max(0, payload.positionSec) : 0,
    durationSec: Number.isFinite(payload.durationSec) ? Math.max(0, payload.durationSec) : 0,
  };

  const fingerprint = `${normalized.title}|${normalized.artist}|${normalized.album}|${normalized.artworkUrl}|${normalized.isPlaying ? '1' : '0'}|${Math.round(normalized.durationSec)}`;
  const now = Date.now();

  // Android MediaSessionCompat interpolates playback position automatically while playing;
  // throttle position-only ticks to avoid redundant startForegroundService IPC calls.
  if (options?.positionOnly && fingerprint === lastFingerprint && now - lastSyncTs < 5000) {
    return;
  }

  lastFingerprint = fingerprint;
  lastSyncTs = now;

  void RecoMedia.updateSession(normalized).catch(() => {
    // Ignore transient native bridge errors during app startup/shutdown
  });
}

export async function requestNativeAndroidNotificationPermission(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  try {
    const res = await RecoMedia.requestNotificationPermission();
    return Boolean(res?.requested);
  } catch {
    return false;
  }
}

export function registerNativeAndroidMediaActionListener(
  handler: (event: NativeMediaActionEvent) => void
): void {
  if (!isNativeAndroidApp() || listenerRegistered) return;
  listenerRegistered = true;
  void RecoMedia.addListener('nativeMediaAction', handler).catch(() => {
    listenerRegistered = false;
  });
}
