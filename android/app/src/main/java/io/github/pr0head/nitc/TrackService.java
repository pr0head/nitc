package io.github.pr0head.nitc;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;

// Track recording: a foreground service (type location) that keeps GPS on
// with the screen off and writes the fixes to TrackStore. Started by the page
// (NitcTrack.start) while the map is on screen; stopped by the page or by the
// notification's "Остановить". GPS switched off pauses it, switched back on
// starts a new segment. Without background location access it cannot start
// itself again: if the system kills the app, the recording ends there — the
// points stay for the page, and the notification says it was interrupted.
public class TrackService extends Service {
    static final String ACTION_START = "io.github.pr0head.nitc.TRACK_START";
    static final String ACTION_STOP = "io.github.pr0head.nitc.TRACK_STOP";
    static final String CHANNEL = "track";
    private static final int NOTE_ID = 1, NOTE_INTERRUPTED_ID = 2;
    private static final int REQ_OPEN = 0, REQ_STOP = 1;
    private static final long NOTE_EVERY_MS = 10000;

    private TrackStore store;
    private LocationManager location;
    private boolean listening;
    private long noteAt;

    // The channel, made once: the page's condition checks need it to exist so
    // the player can see and switch it in the app's notification settings.
    static void createChannel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.track_channel),
            NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private final LocationListener listener = new LocationListener() {
        @Override
        public void onLocationChanged(Location l) {
            Double ele = null;
            if (Build.VERSION.SDK_INT >= 34 && l.hasMslAltitude()) ele = l.getMslAltitudeMeters();
            double accuracy = l.hasAccuracy() ? l.getAccuracy() : Double.NaN;
            if (store.append(l.getLatitude(), l.getLongitude(), accuracy, l.getTime(), ele)
                && System.currentTimeMillis() - noteAt >= NOTE_EVERY_MS) showNote();
        }

        // deprecated, but not a default method before API 30: must exist
        @Override
        @SuppressWarnings("deprecation")
        public void onStatusChanged(String provider, int status, Bundle extras) {}

        @Override
        public void onProviderEnabled(String provider) {
            if (LocationManager.GPS_PROVIDER.equals(provider) && store.resume()) showNote();
        }

        @Override
        public void onProviderDisabled(String provider) {
            if (LocationManager.GPS_PROVIDER.equals(provider) && store.pause("gps_off")) showNote();
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        store = TrackStore.get(this);
        location = getSystemService(LocationManager.class);
        createChannel(this);
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            // the system restarted us after killing the app: the recording is over
            // (the new process already marked it so, TrackStore.load)
            store.markStopped("interrupted");
            if ("interrupted".equals(store.reason()) && store.count() > 0) showInterrupted();
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (ACTION_STOP.equals(intent.getAction())) {
            finish("user");
            return START_NOT_STICKY;
        }
        if (!ACTION_START.equals(intent.getAction())) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        // first of all: startForegroundService() demands it within seconds
        try {
            Notification n = note();
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(NOTE_ID, n);
        } catch (SecurityException | IllegalStateException e) {
            // no location permission, or the app may not start one now (API 31+)
            finish("start_failed");
            return START_NOT_STICKY;
        }
        noteAt = System.currentTimeMillis();
        if (TrackStore.OFF.equals(store.state())) { // stopped meanwhile
            finish(null);
            return START_NOT_STICKY;
        }
        if (!listen()) {
            finish("no_fine");
            return START_NOT_STICKY;
        }
        // sticky only so that a restart after the app was killed can say so
        return START_STICKY;
    }

    @SuppressLint("MissingPermission") // checked right before
    private boolean listen() {
        if (listening) return true;
        if (location == null
            || checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) return false;
        try {
            location.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, listener, Looper.getMainLooper());
        } catch (SecurityException | IllegalArgumentException e) {
            return false;
        }
        listening = true;
        if (!location.isProviderEnabled(LocationManager.GPS_PROVIDER) && store.pause("gps_off")) showNote();
        return true;
    }

    // stop recording (why: the reason kept for the page; null: already stopped)
    private void finish(String why) {
        if (listening && location != null) location.removeUpdates(listener);
        listening = false;
        if (why != null) store.markStopped(why);
        stopForegroundRemove();
        stopSelf();
    }

    @SuppressWarnings("deprecation")
    private void stopForegroundRemove() {
        if (Build.VERSION.SDK_INT >= 33) stopForeground(STOP_FOREGROUND_REMOVE);
        else stopForeground(true);
    }

    @Override
    public void onDestroy() {
        if (listening && location != null) location.removeUpdates(listener);
        listening = false;
        store.markStopped("interrupted"); // a no-op after a normal stop
        super.onDestroy();
    }

    private void showNote() {
        if (TrackStore.OFF.equals(store.state())) return;
        noteAt = System.currentTimeMillis();
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(NOTE_ID, note());
    }

    // the ongoing notification: the distance so far, or the pause; a tap opens
    // the map, "Остановить" stops without asking
    private Notification note() {
        String text = TrackStore.PAUSED.equals(store.state())
            ? getString(R.string.track_paused_gps)
            : getString(R.string.track_recording, distance(store.distanceM()));
        Intent stop = new Intent(this, TrackService.class).setAction(ACTION_STOP);
        PendingIntent stopPi = PendingIntent.getService(this, REQ_STOP, stop,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_track)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setContentIntent(openMap())
            .addAction(new Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.ic_track), getString(R.string.track_stop), stopPi).build());
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    private void showInterrupted() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        createChannel(this);
        nm.notify(NOTE_INTERRUPTED_ID, new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_track)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(getString(R.string.track_interrupted))
            .setAutoCancel(true)
            .setContentIntent(openMap())
            .build());
    }

    private PendingIntent openMap() {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(this, REQ_OPEN, open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // «850 м», «2,4 км»: no locale formatting, the comma is ours
    static String distance(double m) {
        if (m < 1000) return Math.round(m) + " м";
        long tenths = Math.round(m / 100);
        return (tenths / 10) + "," + (tenths % 10) + " км";
    }
}
