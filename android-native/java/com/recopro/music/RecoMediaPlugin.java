package com.recopro.music;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.lang.ref.WeakReference;

/**
 * Capacitor Plugin bridge for RECO Pro's Native Android Foreground Media Service.
 * Connects web audio state to RecoMediaPlaybackService and forwards lock-screen /
 * notification bar buttons back to the RECO Pro web app.
 */
@CapacitorPlugin(name = "RecoMedia")
public class RecoMediaPlugin extends Plugin {

    private static WeakReference<RecoMediaPlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean playbackActive = false;

    public static boolean isPlaybackActive() {
        return playbackActive;
    }

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    @Override
    protected void handleOnDestroy() {
        playbackActive = false;
        super.handleOnDestroy();
    }

    public static void dispatchNativeAction(String action) {
        RecoMediaPlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject payload = new JSObject();
        payload.put("action", action);
        instance.notifyListeners("nativeMediaAction", payload, true);
    }

    public static void dispatchNativeSeek(double positionSec) {
        RecoMediaPlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject payload = new JSObject();
        payload.put("action", "seek");
        payload.put("positionSec", positionSec);
        instance.notifyListeners("nativeMediaAction", payload, true);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getActivity() != null) {
            if (ContextCompat.checkSelfPermission(
                    getContext(),
                    Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        getActivity(),
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        4109
                );
            }
        }
        JSObject res = new JSObject();
        res.put("requested", true);
        call.resolve(res);
    }

    @PluginMethod
    public void updateSession(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.reject("Context unavailable");
            return;
        }

        String title = call.getString("title", "RECO Pro");
        String artist = call.getString("artist", "RECO Pro Music");
        String album = call.getString("album", "RECO Pro");
        String artworkUrl = call.getString("artworkUrl", "");
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
        double positionSec = call.getDouble("positionSec", 0.0);
        double durationSec = call.getDouble("durationSec", 0.0);

        playbackActive = isPlaying;

        Intent intent = new Intent(ctx, RecoMediaPlaybackService.class);
        intent.setAction(RecoMediaPlaybackService.ACTION_UPDATE);
        intent.putExtra("title", title);
        intent.putExtra("artist", artist);
        intent.putExtra("album", album);
        intent.putExtra("artworkUrl", artworkUrl);
        intent.putExtra("isPlaying", isPlaying);
        intent.putExtra("positionMs", (long) (Math.max(0.0, positionSec) * 1000.0));
        intent.putExtra("durationMs", (long) (Math.max(0.0, durationSec) * 1000.0));

        try {
            if (isPlaying) {
                ContextCompat.startForegroundService(ctx, intent);
            } else {
                ctx.startService(intent);
            }
            call.resolve();
        } catch (Exception ex) {
            call.reject("Failed to update media service: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        playbackActive = false;
        Context ctx = getContext();
        if (ctx != null) {
            try {
                Intent intent = new Intent(ctx, RecoMediaPlaybackService.class);
                intent.setAction(RecoMediaPlaybackService.ACTION_STOP);
                ctx.startService(intent);
            } catch (Exception ignored) {
                // service may already be stopped
            }
        }
        call.resolve();
    }
}
