/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { RangeRequestsPlugin } from 'workbox-range-requests';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';

declare let self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null } | string>;
};

interface ActiveAudioSessionSnapshot {
  active: boolean;
  playbackState: 'playing' | 'paused' | 'none';
  title: string;
  artist: string;
  album: string;
  artworkUrl?: string;
  positionSec?: number;
  durationSec?: number;
  updatedAt: number;
}

let currentAudioSession: ActiveAudioSessionSnapshot = {
  active: false,
  playbackState: 'none',
  title: 'RECO Pro',
  artist: 'RECO Pro',
  album: 'RECO Pro',
  updatedAt: Date.now(),
};

// Immediately activate updated Service Workers without dropping open playback tabs
self.skipWaiting();
clientsClaim();

// Precache app shell assets injected by VitePWA
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// SPA navigation fallback — never intercept API, WebSockets, or Android Digital Asset Links
const appShellHandler = createHandlerBoundToURL('/index.html');
registerRoute(
  new NavigationRoute(appShellHandler, {
    denylist: [/^\/api\//, /^\/ws/, /^\/\.well-known\//],
  })
);

// Range-request-aware audio caching for uploaded tracks & media files so seeking & background playback never stall
registerRoute(
  ({ request, url }) =>
    request.method === 'GET' &&
    (url.pathname.startsWith('/api/uploads/') ||
      /\.(mp3|wav|m4a|ogg|aac|flac|webm)$/i.test(url.pathname)),
  new CacheFirst({
    cacheName: 'reco-pro-audio-streams-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200, 206] }),
      new RangeRequestsPlugin(),
      new ExpirationPlugin({
        maxEntries: 32,
        maxAgeSeconds: 60 * 60 * 24 * 14, // 14 days
        purgeOnQuotaError: true,
      }),
    ],
  })
);

// Cache Google Fonts stylesheets & font files for fast offline/minimized resume
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 12,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 12,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

const BG_NOTIFICATION_TAG = 'reco-pro-bg-audio';
let bgNotificationsAllowed = false;

async function clearBackgroundPlaybackNotification() {
  try {
    const existing = await self.registration.getNotifications({ tag: BG_NOTIFICATION_TAG });
    for (const n of existing) {
      n.close();
    }
  } catch {
    // ignore
  }
}

async function showBackgroundPlaybackNotification(payload?: Partial<ActiveAudioSessionSnapshot>) {
  if (!bgNotificationsAllowed && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
    return;
  }
  const title = payload?.title || currentAudioSession.title || 'RECO Pro';
  const artist = payload?.artist || currentAudioSession.artist || 'Playing in background';
  const isPlaying = (payload?.playbackState || currentAudioSession.playbackState) === 'playing';
  try {
    const options: NotificationOptions & {
      actions?: Array<{ action: string; title: string }>;
      renotify?: boolean;
    } = {
      body: `${artist} · Background playback active`,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: BG_NOTIFICATION_TAG,
      silent: true,
      renotify: false,
      requireInteraction: false,
      actions: [
        { action: 'previoustrack', title: 'Prev' },
        { action: isPlaying ? 'pause' : 'play', title: isPlaying ? 'Pause' : 'Play' },
        { action: 'nexttrack', title: 'Next' },
      ],
    };
    await self.registration.showNotification(title, options);
  } catch {
    // Some browsers disallow action buttons or silent notifications without explicit permission
  }
}

// Background Audio Continuity Message Bridge
self.addEventListener('message', (event: ExtendableMessageEvent) => {
  const data = event.data as
    | { type: 'SKIP_WAITING' }
    | { type: 'BG_PERMISSION_GRANTED'; notificationsGranted?: boolean }
    | { type: 'AUDIO_SESSION_UPDATE'; payload?: Partial<ActiveAudioSessionSnapshot> }
    | { type: 'SHOW_BG_PLAYBACK_NOTIFICATION'; payload?: Partial<ActiveAudioSessionSnapshot> }
    | { type: 'CLEAR_BG_PLAYBACK_NOTIFICATION' }
    | { type: 'AUDIO_KEEPALIVE_PING'; ts?: number }
    | { type: 'GET_AUDIO_SESSION' }
    | undefined;

  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
    return;
  }

  if (data.type === 'BG_PERMISSION_GRANTED') {
    bgNotificationsAllowed = Boolean(data.notificationsGranted);
    return;
  }

  if (data.type === 'AUDIO_SESSION_UPDATE' && data.payload) {
    currentAudioSession = {
      ...currentAudioSession,
      ...data.payload,
      updatedAt: Date.now(),
    };
    return;
  }

  if (data.type === 'SHOW_BG_PLAYBACK_NOTIFICATION') {
    event.waitUntil(showBackgroundPlaybackNotification(data.payload));
    return;
  }

  if (data.type === 'CLEAR_BG_PLAYBACK_NOTIFICATION') {
    event.waitUntil(clearBackgroundPlaybackNotification());
    return;
  }

  if (data.type === 'AUDIO_KEEPALIVE_PING') {
    // Respond immediately so the active audio tab maintains a live SW channel while minimized
    if (event.source && 'postMessage' in event.source) {
      event.source.postMessage({
        type: 'AUDIO_KEEPALIVE_PONG',
        ts: Date.now(),
        session: currentAudioSession,
      });
    }
    return;
  }

  if (data.type === 'GET_AUDIO_SESSION') {
    if (event.source && 'postMessage' in event.source) {
      event.source.postMessage({
        type: 'AUDIO_SESSION_SNAPSHOT',
        session: currentAudioSession,
      });
    }
  }
});

// Focus existing RECO Pro window on notification tap (without reloading/interrupting music) and relay media action buttons
self.addEventListener('notificationclick', (event: NotificationEvent) => {
  const action = event.action;
  if (!action) {
    event.notification.close();
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windowClients) => {
      const existing = windowClients[0];
      if (action && existing) {
        existing.postMessage({ type: 'SW_MEDIA_ACTION', action });
        if (action === 'pause') {
          currentAudioSession.playbackState = 'paused';
          await clearBackgroundPlaybackNotification();
        } else if (action === 'play') {
          currentAudioSession.playbackState = 'playing';
          await showBackgroundPlaybackNotification(currentAudioSession);
        }
        return;
      }
      if (existing) {
        if ('focus' in existing) {
          return existing.focus();
        }
        return;
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
      return undefined;
    })
  );
});
