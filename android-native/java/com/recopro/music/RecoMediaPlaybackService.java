package com.recopro.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Android Foreground Media Playback Service for RECO Pro.
 * Displays RECO Pro's own Android system media notification (with Play/Pause/Prev/Next controls
 * and album art, zero Chrome badge) and holds audio focus + wake lock so music continues
 * uninterrupted when the app is minimized or the screen is turned off.
 */
public class RecoMediaPlaybackService extends Service {

    public static final String CHANNEL_ID = "reco_pro_media_playback";
    public static final int NOTIFICATION_ID = 4109;

    public static final String ACTION_UPDATE = "com.recopro.music.ACTION_MEDIA_UPDATE";
    public static final String ACTION_STOP = "com.recopro.music.ACTION_MEDIA_STOP";
    public static final String ACTION_CONTROL_PLAY = "com.recopro.music.CONTROL_PLAY";
    public static final String ACTION_CONTROL_PAUSE = "com.recopro.music.CONTROL_PAUSE";
    public static final String ACTION_CONTROL_NEXT = "com.recopro.music.CONTROL_NEXT";
    public static final String ACTION_CONTROL_PREV = "com.recopro.music.CONTROL_PREV";

    private MediaSessionCompat mediaSession;
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private PowerManager.WakeLock wakeLock;
    private final ExecutorService artExecutor = Executors.newSingleThreadExecutor();

    private String currentTitle = "RECO Pro";
    private String currentArtist = "RECO Pro Music";
    private String currentAlbum = "RECO Pro";
    private String currentArtworkUrl = "";
    private Bitmap currentArtworkBitmap = null;
    private boolean currentIsPlaying = false;
    private long currentPositionMs = 0L;
    private long currentDurationMs = 0L;

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            RecoMediaPlugin.dispatchNativeAction("pause");
        } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
            // Let user or active session resume cleanly without unexpected autoplay
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createNotificationChannel();

        mediaSession = new MediaSessionCompat(this, "RecoProMediaSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                RecoMediaPlugin.dispatchNativeAction("play");
            }

            @Override
            public void onPause() {
                RecoMediaPlugin.dispatchNativeAction("pause");
            }

            @Override
            public void onSkipToNext() {
                RecoMediaPlugin.dispatchNativeAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                RecoMediaPlugin.dispatchNativeAction("previous");
            }

            @Override
            public void onStop() {
                RecoMediaPlugin.dispatchNativeAction("stop");
                stopPlaybackService();
            }

            @Override
            public void onSeekTo(long pos) {
                RecoMediaPlugin.dispatchNativeSeek(pos / 1000.0);
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        switch (action) {
            case ACTION_CONTROL_PLAY:
                RecoMediaPlugin.dispatchNativeAction("play");
                return START_STICKY;
            case ACTION_CONTROL_PAUSE:
                RecoMediaPlugin.dispatchNativeAction("pause");
                return START_STICKY;
            case ACTION_CONTROL_NEXT:
                RecoMediaPlugin.dispatchNativeAction("next");
                return START_STICKY;
            case ACTION_CONTROL_PREV:
                RecoMediaPlugin.dispatchNativeAction("previous");
                return START_STICKY;
            case ACTION_STOP:
                stopPlaybackService();
                return START_NOT_STICKY;
            case ACTION_UPDATE:
            default:
                handleUpdateIntent(intent);
                return START_STICKY;
        }
    }

    private void handleUpdateIntent(Intent intent) {
        String title = intent.getStringExtra("title");
        String artist = intent.getStringExtra("artist");
        String album = intent.getStringExtra("album");
        String artworkUrl = intent.getStringExtra("artworkUrl");
        boolean isPlaying = intent.getBooleanExtra("isPlaying", false);
        long positionMs = intent.getLongExtra("positionMs", 0L);
        long durationMs = intent.getLongExtra("durationMs", 0L);

        if (title != null && !title.isEmpty()) currentTitle = title;
        if (artist != null && !artist.isEmpty()) currentArtist = artist;
        if (album != null && !album.isEmpty()) currentAlbum = album;
        currentIsPlaying = isPlaying;
        currentPositionMs = Math.max(0L, positionMs);
        currentDurationMs = Math.max(0L, durationMs);

        if (currentIsPlaying) {
            requestAudioFocus();
            acquireWakeLock();
        } else {
            releaseWakeLock();
        }

        String nextArt = artworkUrl != null ? artworkUrl.trim() : "";
        boolean artChanged = !nextArt.equals(currentArtworkUrl);
        if (artChanged) {
            currentArtworkUrl = nextArt;
            if (nextArt.isEmpty()) {
                currentArtworkBitmap = null;
            } else {
                loadArtworkAsync(nextArt);
            }
        }

        updateSessionAndNotification();
    }

    private void loadArtworkAsync(final String urlStr) {
        artExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(5000);
                conn.setDoInput(true);
                conn.connect();
                try (InputStream is = conn.getInputStream()) {
                    Bitmap bmp = BitmapFactory.decodeStream(is);
                    if (bmp != null && urlStr.equals(currentArtworkUrl)) {
                        currentArtworkBitmap = bmp;
                        updateSessionAndNotification();
                    }
                }
            } catch (Exception ignored) {
                // Keep app icon fallback if remote artwork fails
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void updateSessionAndNotification() {
        if (mediaSession == null) return;

        Bitmap largeIcon = currentArtworkBitmap != null
                ? currentArtworkBitmap
                : BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);

        MediaMetadataCompat.Builder metaBuilder = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, currentAlbum)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, currentDurationMs);

        if (largeIcon != null) {
            metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, largeIcon);
            metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, largeIcon);
        }
        mediaSession.setMetadata(metaBuilder.build());

        long actions = PlaybackStateCompat.ACTION_PLAY
                | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                | PlaybackStateCompat.ACTION_STOP
                | PlaybackStateCompat.ACTION_SEEK_TO;

        int state = currentIsPlaying
                ? PlaybackStateCompat.STATE_PLAYING
                : PlaybackStateCompat.STATE_PAUSED;

        PlaybackStateCompat playbackState = new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(state, currentPositionMs, currentIsPlaying ? 1.0f : 0.0f)
                .build();
        mediaSession.setPlaybackState(playbackState);

        Notification notification = buildNotification(largeIcon);

        if (currentIsPlaying) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } else {
            // Keep notification visible while paused so user can resume from lock screen
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notification);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_DETACH);
            } else {
                stopForeground(false);
            }
        }
    }

    private Notification buildNotification(@Nullable Bitmap largeIcon) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent prevIntent = createServicePendingIntent(ACTION_CONTROL_PREV, 1);
        PendingIntent playPauseIntent = createServicePendingIntent(
                currentIsPlaying ? ACTION_CONTROL_PAUSE : ACTION_CONTROL_PLAY,
                2
        );
        PendingIntent nextIntent = createServicePendingIntent(ACTION_CONTROL_NEXT, 3);
        PendingIntent stopIntent = createServicePendingIntent(ACTION_STOP, 4);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setLargeIcon(largeIcon)
                .setContentTitle(currentTitle)
                .setContentText(currentArtist)
                .setSubText("RECO Pro")
                .setContentIntent(contentIntent)
                .setDeleteIntent(stopIntent)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setOngoing(currentIsPlaying)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .addAction(android.R.drawable.ic_media_previous, "Previous", prevIntent)
                .addAction(
                        currentIsPlaying
                                ? android.R.drawable.ic_media_pause
                                : android.R.drawable.ic_media_play,
                        currentIsPlaying ? "Pause" : "Play",
                        playPauseIntent
                )
                .addAction(android.R.drawable.ic_media_next, "Next", nextIntent)
                .setStyle(
                        new MediaStyle()
                                .setMediaSession(mediaSession.getSessionToken())
                                .setShowActionsInCompactView(0, 1, 2)
                );

        return builder.build();
    }

    private PendingIntent createServicePendingIntent(String action, int requestCode) {
        Intent intent = new Intent(this, RecoMediaPlaybackService.class);
        intent.setAction(action);
        return PendingIntent.getService(
                this,
                requestCode,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "RECO Pro Music Playback",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Controls for background music playback in RECO Pro");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void requestAudioFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .build();
            }
            audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            audioManager.requestAudioFocus(
                    focusChangeListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
            );
        }
    }

    private void abandonAudioFocus() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
            audioManager.abandonAudioFocusRequest(audioFocusRequest);
        } else {
            audioManager.abandonAudioFocus(focusChangeListener);
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RECOPro::AudioWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(4 * 60 * 60 * 1000L); // up to 4 hours continuous background playback
            }
        } catch (Exception ignored) {
            // ignore wake lock restrictions
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void stopPlaybackService() {
        currentIsPlaying = false;
        releaseWakeLock();
        abandonAudioFocus();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(NOTIFICATION_ID);
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        abandonAudioFocus();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        artExecutor.shutdownNow();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
