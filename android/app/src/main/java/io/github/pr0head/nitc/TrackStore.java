package io.github.pr0head.nitc;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

// The track being recorded, on disk, so neither a reloaded page nor a killed
// app loses it: filesDir/track/current.jsonl (a point per line, TrackMath)
// and state.json {state, startedAt, seg, reason, distanceM, count}. The only
// owner of those files: the service appends, the page's bridge reads and,
// once the page has saved the track, clears. Every method is synchronized.
// state: "off" | "rec" | "paused"; seg grows on every resume after a pause.
final class TrackStore {
    static final String OFF = "off", REC = "rec", PAUSED = "paused";
    static final int READ_MAX = 5000;

    private static TrackStore instance;

    static synchronized TrackStore get(Context c) {
        if (instance == null) instance = new TrackStore(c.getApplicationContext());
        return instance;
    }

    private final File dir, data, stateFile;
    private final List<String> lines = new ArrayList<>(); // the file, in memory
    private String state = OFF;
    private String reason;
    private long startedAt;
    private int seg;
    private double distanceM;
    private double lastLat = Double.NaN, lastLng = Double.NaN; // last kept in this segment

    private TrackStore(Context c) {
        dir = new File(c.getFilesDir(), "track");
        data = new File(dir, "current.jsonl");
        stateFile = new File(dir, "state.json");
        load();
    }

    // The files as the last run left them; a line cut off mid-write is dropped.
    // A new process has no recording running (the service lives in this one):
    // one left "on" was cut short when the system killed the app.
    private void load() {
        try {
            JSONObject o = new JSONObject(read(stateFile));
            state = o.optString("state", OFF);
            if (!REC.equals(state) && !PAUSED.equals(state)) state = OFF;
            reason = o.isNull("reason") ? null : o.optString("reason", null);
            startedAt = o.optLong("startedAt", 0);
            seg = o.optInt("seg", 0);
        } catch (IOException | JSONException e) {
            state = OFF;
        }
        try {
            String text = read(data);
            lines.addAll(TrackMath.completeLines(text));
            if (!text.isEmpty() && !text.endsWith("\n")) rewrite();
        } catch (IOException ignored) {
            // no points yet
        }
        distanceM = TrackMath.distance(lines);
        boolean changed = false;
        if (!OFF.equals(state)) {
            state = OFF;
            reason = "interrupted";
            changed = true;
        }
        // no state (lost or broken): the recording started with its first point
        if (startedAt <= 0 && !lines.isEmpty()) {
            double[] first = TrackMath.parse(lines.get(0));
            startedAt = first != null && first[2] > 0 ? (long) first[2] : data.lastModified();
            changed = true;
        }
        if (changed) saveState();
    }

    private static String read(File f) throws IOException {
        try (FileInputStream in = new FileInputStream(f)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private void write(File f, String text, boolean append) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no track dir");
        try (FileOutputStream out = new FileOutputStream(f, append)) {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        }
    }

    private void rewrite() throws IOException {
        StringBuilder b = new StringBuilder();
        for (String l : lines) b.append(l).append('\n');
        write(data, b.toString(), false);
    }

    private void saveState() {
        try {
            write(stateFile, status(), false);
        } catch (IOException ignored) {
            // the points are still in the file; the state is rebuilt from them as "off"
        }
    }

    synchronized String state() { return state; }

    synchronized long startedAt() { return startedAt; }

    synchronized double distanceM() { return distanceM; }

    synchronized String reason() { return reason; }

    synchronized int count() { return lines.size(); }

    // "ok" (recording now), "busy" (already on) or "pending": the page has not
    // saved the last recording yet
    synchronized String begin(long now) {
        if (!OFF.equals(state)) return "busy";
        if (!lines.isEmpty()) return "pending";
        state = REC;
        startedAt = now;
        seg = 0;
        reason = null;
        distanceM = 0;
        lastLat = lastLng = Double.NaN;
        data.delete();
        saveState();
        return "ok";
    }

    // a fix from GPS: true if it was kept
    synchronized boolean append(double lat, double lng, double accuracy, long t, Double ele) {
        if (!REC.equals(state) || !TrackMath.keep(accuracy, lastLat, lastLng, lat, lng)) return false;
        String l = TrackMath.line(lat, lng, t, ele, seg);
        try {
            write(data, l + "\n", true);
        } catch (IOException e) {
            return false;
        }
        if (!Double.isNaN(lastLat)) distanceM += TrackMath.distance(lastLat, lastLng, lat, lng);
        double[] p = TrackMath.parse(l); // the rounded position, as the page will see it
        lastLat = p[0];
        lastLng = p[1];
        lines.add(l);
        return true;
    }

    synchronized boolean pause(String why) {
        if (!REC.equals(state)) return false;
        state = PAUSED;
        reason = why;
        saveState();
        return true;
    }

    // back from a pause: a new segment
    synchronized boolean resume() {
        if (!PAUSED.equals(state)) return false;
        state = REC;
        reason = null;
        seg++;
        lastLat = lastLng = Double.NaN;
        saveState();
        return true;
    }

    // the recording is over (the points stay until clear): true if it was on
    synchronized boolean markStopped(String why) {
        if (OFF.equals(state)) return false;
        state = OFF;
        reason = why;
        saveState();
        return true;
    }

    // JSON array of whole lines from index `from`, at most `max`
    synchronized String read(int from, int max) {
        StringBuilder b = new StringBuilder("[");
        int end = Math.min(lines.size(), Math.max(0, from) + Math.min(max, READ_MAX));
        for (int i = Math.max(0, from); i < end; i++) {
            if (b.length() > 1) b.append(',');
            b.append(lines.get(i));
        }
        return b.append(']').toString();
    }

    synchronized String status() {
        JSONObject o = new JSONObject();
        try {
            o.put("state", state);
            o.put("reason", reason == null ? JSONObject.NULL : reason);
            o.put("startedAt", startedAt);
            o.put("seg", seg);
            o.put("count", lines.size());
            o.put("distanceM", Math.round(distanceM));
        } catch (JSONException ignored) {
            // only finite numbers and strings go in
        }
        return o.toString();
    }

    // the page saved the recording that started at startedAt: forget it
    synchronized boolean clear(long started) {
        if (!OFF.equals(state) || started != startedAt) return false;
        lines.clear();
        distanceM = 0;
        data.delete();
        saveState();
        return true;
    }
}
