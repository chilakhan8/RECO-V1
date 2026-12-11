/**
 * Background persistence & Media Session continuity engine for RECO Pro.
 * Keeps audio playback, lock-screen/notification controls, voice/video calls,
 * and Live Rooms active when the app is minimized using:
 *  1. Silent looping PCM WAV <audio> anchor element (claims real OS audio focus
 *     so Android Chrome & iOS Safari display Media Session lock-screen controls
 *     and avoid suspending background audio continuity)
 *  2. Near-silent Web Audio keepalive context + Screen Wake Lock API
 *  3. Service Worker continuity bridge (syncs active track state, heartbeats
 *     while minimized, and relays notification media actions back to the player)
 *  4. Full Web Media Session API metadata, transport handlers, and live scrubber position
 */

import {
  isNativeAndroidApp,
  registerNativeAndroidMediaActionListener,
  requestNativeAndroidNotificationPermission,
  syncNativeAndroidMediaSession,
  type NativeMediaActionEvent,
} from './nativeAndroidMedia';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

export interface MediaSessionMetadataInput {
  title: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  playbackState?: 'playing' | 'paused' | 'none';
  onPlay?: () => void;
  onPause?: () => void;
  onStop?: () => void;
  onNextTrack?: () => void;
  onPreviousTrack?: () => void;
  onSeekBackward?: (seekOffset?: number) => void;
  onSeekForward?: (seekOffset?: number) => void;
  onSeekTo?: (seekTime: number) => void;
}

/**
 * Generates an in-memory 2-second silent 8kHz mono 8-bit PCM WAV Blob URL.
 * Zero network requests, ~16KB total, valid playable media for OS audio focus.
 */
function createSilentWavBlobUrl(): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }
  try {
    const sampleRate = 8000;
    const durationSec = 2;
    const numSamples = sampleRate * durationSec;
    const buffer = new ArrayBuffer(44 + numSamples);
    const view = new DataView(buffer);

    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // AudioFormat = PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true); // ByteRate (8-bit mono)
    view.setUint16(32, 1, true); // BlockAlign
    view.setUint16(34, 8, true); // BitsPerSample
    writeStr(36, 'data');
    view.setUint32(40, numSamples, true);

    // 8-bit unsigned PCM silence is 0x80 (128)
    const bytes = new Uint8Array(buffer, 44);
    bytes.fill(128);

    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

class BackgroundKeepAliveManager {
  private activeReasons = new Set<string>();
  private wakeLock: WakeLockSentinelLike | null = null;
  private audioCtx: AudioContext | null = null;
  private oscillator: OscillatorNode | null = null;
  private gainNode: GainNode | null = null;

  private anchorAudio: HTMLAudioElement | null = null;
  private anchorBlobUrl: string | null = null;
  private swHeartbeatTimer: number | null = null;

  private visibilityListenerBound = false;
  private swMessageListenerBound = false;
  private gesturePrimeBound = false;
  private nativeMediaListenerBound = false;

  private latestSession: MediaSessionMetadataInput | null = null;
  private lastPositionSec = 0;
  private lastDurationSec = 0;

  private handleNativeMediaAction = (event: NativeMediaActionEvent) => {
    if (!this.latestSession || !event?.action) return;
    switch (event.action) {
      case 'play':
        this.latestSession.onPlay?.();
        break;
      case 'pause':
        this.latestSession.onPause?.();
        break;
      case 'stop':
        this.latestSession.onStop?.();
        break;
      case 'next':
        this.latestSession.onNextTrack?.();
        break;
      case 'previous':
        this.latestSession.onPreviousTrack?.();
        break;
      case 'seek':
        if (typeof event.positionSec === 'number' && Number.isFinite(event.positionSec)) {
          this.latestSession.onSeekTo?.(event.positionSec);
        }
        break;
      default:
        break;
    }
  };

  private handleVisibilityChange = () => {
    if (this.activeReasons.size === 0 && this.latestSession?.playbackState !== 'playing') return;

    const nativeAndroid = isNativeAndroidApp();

    if (document.visibilityState === 'hidden') {
      // App was just minimized or screen locked — reinforce OS audio anchor & Service Worker continuity
      this.ensureAudioAnchorPlaying();
      this.resumeAudioContext();
      this.postToServiceWorker({
        type: 'AUDIO_KEEPALIVE_PING',
        ts: Date.now(),
      });
      if (!nativeAndroid && this.latestSession?.playbackState === 'playing') {
        this.postToServiceWorker({
          type: 'SHOW_BG_PLAYBACK_NOTIFICATION',
          payload: {
            title: this.latestSession.title,
            artist: this.latestSession.artist || 'RECO Pro',
            album: this.latestSession.album || 'RECO Pro',
            artworkUrl: this.latestSession.artworkUrl,
            playbackState: 'playing',
          },
        });
      }
    } else if (document.visibilityState === 'visible') {
      void this.acquireWakeLock();
      this.resumeAudioContext();
      if (!nativeAndroid) {
        this.postToServiceWorker({ type: 'CLEAR_BG_PLAYBACK_NOTIFICATION' });
      }
      if (this.latestSession?.playbackState === 'playing') {
        this.ensureAudioAnchorPlaying();
      }
    }
  };

  private handleServiceWorkerMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; action?: string } | undefined;
    if (!data || data.type !== 'SW_MEDIA_ACTION' || !data.action || !this.latestSession) return;

    switch (data.action) {
      case 'play':
        this.latestSession.onPlay?.();
        break;
      case 'pause':
        this.latestSession.onPause?.();
        break;
      case 'stop':
        this.latestSession.onStop?.();
        break;
      case 'nexttrack':
        this.latestSession.onNextTrack?.();
        break;
      case 'previoustrack':
        this.latestSession.onPreviousTrack?.();
        break;
      case 'seekbackward':
        this.latestSession.onSeekBackward?.(10);
        break;
      case 'seekforward':
        this.latestSession.onSeekForward?.(10);
        break;
      default:
        break;
    }
  };

  private handleFirstUserGesture = () => {
    if (this.activeReasons.size > 0 || this.latestSession?.playbackState === 'playing') {
      this.ensureAudioAnchorPlaying();
      this.resumeAudioContext();
    }
  };

  private ensureGlobalListeners() {
    if (typeof document !== 'undefined' && !this.visibilityListenerBound) {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityListenerBound = true;
    }
    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      !this.swMessageListenerBound
    ) {
      navigator.serviceWorker.addEventListener('message', this.handleServiceWorkerMessage);
      this.swMessageListenerBound = true;
    }
    if (typeof window !== 'undefined' && !this.gesturePrimeBound) {
      window.addEventListener('pointerdown', this.handleFirstUserGesture, { passive: true });
      this.gesturePrimeBound = true;
    }
    if (isNativeAndroidApp() && !this.nativeMediaListenerBound) {
      registerNativeAndroidMediaActionListener(this.handleNativeMediaAction);
      this.nativeMediaListenerBound = true;
    }
  }

  /**
   * Call inside any Play/Seek click handler to immediately unlock the silent
   * OS audio anchor under the user's gesture so lock-screen controls appear right away.
   */
  primeFromUserGesture() {
    this.ensureGlobalListeners();
    this.ensureAudioAnchorPlaying();
    this.resumeAudioContext();
  }

  /**
   * Explicit startup background audio permission grant:
   * unlocks Web Audio + silent PCM WAV audio focus anchor, requests Notification
   * permission for lock-screen/minimized Service Worker controls, and acquires Wake Lock.
   */
  async requestBackgroundPermissions(): Promise<{
    notifications: 'granted' | 'denied' | 'default' | 'unsupported';
    wakeLock: boolean;
  }> {
    this.ensureGlobalListeners();
    this.primeFromUserGesture();
    this.startSilentAudioLoop();

    let notifications: 'granted' | 'denied' | 'default' | 'unsupported' = 'unsupported';
    if (isNativeAndroidApp()) {
      const requested = await requestNativeAndroidNotificationPermission();
      notifications = requested ? 'granted' : 'default';
    } else if (typeof window !== 'undefined' && 'Notification' in window) {
      notifications = window.Notification.permission;
      if (notifications === 'default') {
        try {
          notifications = await window.Notification.requestPermission();
        } catch {
          notifications = window.Notification.permission;
        }
      }
    }

    await this.acquireWakeLock();
    const wakeLock = Boolean(this.wakeLock && !this.wakeLock.released);

    this.postToServiceWorker({
      type: 'BG_PERMISSION_GRANTED',
      notificationsGranted: notifications === 'granted',
      ts: Date.now(),
    });

    // Release temporary silent loop if nothing is actively playing yet; audio anchor remains primed
    if (this.activeReasons.size === 0 && this.latestSession?.playbackState !== 'playing') {
      this.pauseAudioAnchor();
      this.stopSilentAudioLoop();
    }

    return { notifications, wakeLock };
  }

  acquire(reason: string) {
    this.activeReasons.add(reason);
    this.ensureGlobalListeners();
    void this.acquireWakeLock();
    this.startSilentAudioLoop();
    this.ensureAudioAnchorPlaying();
    this.startServiceWorkerHeartbeat();
  }

  release(reason: string) {
    this.activeReasons.delete(reason);
    if (this.activeReasons.size === 0) {
      void this.releaseWakeLock();
      this.stopSilentAudioLoop();
      this.pauseAudioAnchor();
      this.stopServiceWorkerHeartbeat();
    }
  }

  ensureAudioAnchorPlaying() {
    if (typeof document === 'undefined') return;
    try {
      if (!this.anchorAudio) {
        if (!this.anchorBlobUrl) {
          this.anchorBlobUrl = createSilentWavBlobUrl();
        }
        if (!this.anchorBlobUrl) return;
        const audio = document.createElement('audio');
        audio.src = this.anchorBlobUrl;
        audio.loop = true;
        audio.preload = 'auto';
        // Keep unmuted at ultra-low volume so mobile OS grants real Media Session focus
        audio.muted = false;
        audio.volume = 0.01;
        audio.setAttribute('playsinline', 'true');
        audio.setAttribute('webkit-playsinline', 'true');
        this.anchorAudio = audio;
      }
      if (this.anchorAudio.paused) {
        void this.anchorAudio.play().catch(() => {
          // Will unlock automatically on next user gesture
        });
      }
    } catch {
      // Ignore environments without HTMLAudioElement support
    }
  }

  private pauseAudioAnchor() {
    try {
      if (this.anchorAudio && !this.anchorAudio.paused) {
        this.anchorAudio.pause();
      }
    } catch {
      // ignore
    }
  }

  private postToServiceWorker(message: Record<string, unknown>) {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    try {
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage(message);
        return;
      }
      void navigator.serviceWorker.ready
        .then((reg) => {
          reg.active?.postMessage(message);
        })
        .catch(() => {});
    } catch {
      // ignore if service worker unavailable
    }
  }

  private startServiceWorkerHeartbeat() {
    if (typeof window === 'undefined' || this.swHeartbeatTimer !== null) return;
    this.swHeartbeatTimer = window.setInterval(() => {
      if (this.activeReasons.size === 0) {
        this.stopServiceWorkerHeartbeat();
        return;
      }
      this.postToServiceWorker({
        type: 'AUDIO_KEEPALIVE_PING',
        ts: Date.now(),
      });
    }, 15_000);
  }

  private stopServiceWorkerHeartbeat() {
    if (this.swHeartbeatTimer !== null) {
      window.clearInterval(this.swHeartbeatTimer);
      this.swHeartbeatTimer = null;
    }
  }

  private async acquireWakeLock() {
    if (typeof navigator === 'undefined') return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock || (this.wakeLock && !this.wakeLock.released)) return;
    try {
      const sentinel = await nav.wakeLock.request('screen');
      this.wakeLock = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (this.wakeLock === sentinel) {
          this.wakeLock = null;
        }
      });
    } catch {
      // Wake lock can fail if tab is hidden or unsupported in iframe; audio anchor still holds OS focus
    }
  }

  private async releaseWakeLock() {
    if (!this.wakeLock) return;
    try {
      if (!this.wakeLock.released) {
        await this.wakeLock.release();
      }
    } catch {
      // ignore
    } finally {
      this.wakeLock = null;
    }
  }

  private startSilentAudioLoop() {
    if (typeof window === 'undefined') return;
    if (this.audioCtx) {
      this.resumeAudioContext();
      return;
    }
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 180;
      // Ultra-low imperceptible gain keeps the audio graph alive in background tabs
      gain.gain.value = 0.00001;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this.audioCtx = ctx;
      this.oscillator = osc;
      this.gainNode = gain;
    } catch {
      // Autoplay policies may defer AudioContext until a user gesture
    }
  }

  private resumeAudioContext() {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  private stopSilentAudioLoop() {
    try {
      this.oscillator?.stop();
      this.oscillator?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.gainNode?.disconnect();
    } catch {
      // ignore
    }
    try {
      if (this.audioCtx && this.audioCtx.state !== 'closed') {
        void this.audioCtx.close();
      }
    } catch {
      // ignore
    }
    this.oscillator = null;
    this.gainNode = null;
    this.audioCtx = null;
  }

  private safeSetActionHandler(
    action: MediaSessionAction,
    handler: MediaSessionActionHandler | null
  ) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch {
      // Action not supported on this browser/OS
    }
  }

  updateMediaSession(input: MediaSessionMetadataInput | null) {
    this.ensureGlobalListeners();
    this.latestSession = input;

    const nativeAndroid = isNativeAndroidApp();

    if (!input) {
      this.pauseAudioAnchor();
      if (nativeAndroid) {
        syncNativeAndroidMediaSession(null);
      } else {
        this.postToServiceWorker({ type: 'CLEAR_BG_PLAYBACK_NOTIFICATION' });
        this.postToServiceWorker({
          type: 'AUDIO_SESSION_UPDATE',
          payload: {
            active: false,
            playbackState: 'none',
          },
        });
      }
    } else {
      if (input.playbackState === 'playing') {
        this.ensureAudioAnchorPlaying();
      } else if (input.playbackState === 'paused') {
        if (this.activeReasons.size === 0) {
          this.pauseAudioAnchor();
        }
        if (!nativeAndroid) {
          this.postToServiceWorker({ type: 'CLEAR_BG_PLAYBACK_NOTIFICATION' });
        }
      }

      if (nativeAndroid) {
        syncNativeAndroidMediaSession({
          title: input.title,
          artist: input.artist || 'RECO Pro',
          album: input.album || 'RECO Pro',
          artworkUrl: input.artworkUrl,
          isPlaying: input.playbackState === 'playing',
          positionSec: this.lastPositionSec,
          durationSec: this.lastDurationSec,
        });
      } else {
        this.postToServiceWorker({
          type: 'AUDIO_SESSION_UPDATE',
          payload: {
            active: input.playbackState === 'playing',
            playbackState: input.playbackState ?? 'paused',
            title: input.title,
            artist: input.artist || 'RECO Pro',
            album: input.album || 'RECO Pro',
            artworkUrl: input.artworkUrl,
            positionSec: this.lastPositionSec,
            durationSec: this.lastDurationSec,
          },
        });
      }
    }

    // In the native Android Capacitor APK, RecoMediaPlaybackService owns the OS MediaSession
    // and notification bar directly so no secondary WebView/Chrome media bar appears.
    if (nativeAndroid) return;

    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      if (!input) {
        ms.playbackState = 'none';
        try {
          ms.metadata = null;
        } catch {
          // ignore on browsers that disallow null metadata
        }
        this.safeSetActionHandler('play', null);
        this.safeSetActionHandler('pause', null);
        this.safeSetActionHandler('stop', null);
        this.safeSetActionHandler('nexttrack', null);
        this.safeSetActionHandler('previoustrack', null);
        this.safeSetActionHandler('seekbackward', null);
        this.safeSetActionHandler('seekforward', null);
        this.safeSetActionHandler('seekto', null);
        return;
      }
      if (typeof MediaMetadata !== 'undefined') {
        const artwork: MediaImage[] = [];
        if (input.artworkUrl) {
          artwork.push({ src: input.artworkUrl, sizes: '512x512', type: 'image/jpeg' });
        }
        artwork.push(
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' }
        );
        ms.metadata = new MediaMetadata({
          title: input.title,
          artist: input.artist || 'RECO Pro',
          album: input.album || 'RECO Pro',
          artwork,
        });
      }
      if (input.playbackState) {
        ms.playbackState = input.playbackState;
      }
      this.safeSetActionHandler('play', input.onPlay ? () => input.onPlay?.() : null);
      this.safeSetActionHandler('pause', input.onPause ? () => input.onPause?.() : null);
      this.safeSetActionHandler('stop', input.onStop ? () => input.onStop?.() : null);
      this.safeSetActionHandler('nexttrack', input.onNextTrack ? () => input.onNextTrack?.() : null);
      this.safeSetActionHandler(
        'previoustrack',
        input.onPreviousTrack ? () => input.onPreviousTrack?.() : null
      );
      this.safeSetActionHandler(
        'seekbackward',
        input.onSeekBackward
          ? (details) => input.onSeekBackward?.(details?.seekOffset ?? 10)
          : null
      );
      this.safeSetActionHandler(
        'seekforward',
        input.onSeekForward
          ? (details) => input.onSeekForward?.(details?.seekOffset ?? 10)
          : null
      );
      this.safeSetActionHandler(
        'seekto',
        input.onSeekTo
          ? (details) => {
              if (typeof details?.seekTime === 'number' && Number.isFinite(details.seekTime)) {
                input.onSeekTo?.(details.seekTime);
              }
            }
          : null
      );
    } catch {
      // MediaSession partially supported in some embedded browsers
    }
  }

  updatePositionState(position: number, duration: number, playbackRate = 1) {
    if (!Number.isFinite(duration) || duration <= 0) return;
    const safePos = Math.max(0, Math.min(duration, Number.isFinite(position) ? position : 0));
    this.lastPositionSec = safePos;
    this.lastDurationSec = duration;

    if (isNativeAndroidApp()) {
      if (this.latestSession) {
        syncNativeAndroidMediaSession(
          {
            title: this.latestSession.title,
            artist: this.latestSession.artist || 'RECO Pro',
            album: this.latestSession.album || 'RECO Pro',
            artworkUrl: this.latestSession.artworkUrl,
            isPlaying: this.latestSession.playbackState === 'playing',
            positionSec: safePos,
            durationSec: duration,
          },
          { positionOnly: true }
        );
      }
      return;
    }

    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (typeof ms.setPositionState !== 'function') return;
    try {
      ms.setPositionState({
        duration,
        playbackRate,
        position: safePos,
      });
    } catch {
      // Ignore transient invalid state while media loads
    }
  }
}

export const backgroundKeepAlive = new BackgroundKeepAliveManager();
