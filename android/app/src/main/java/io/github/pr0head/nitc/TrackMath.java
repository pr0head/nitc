package io.github.pr0head.nitc;

import java.util.ArrayList;
import java.util.List;

// The arithmetic of track recording, without Android, so a plain JDK checks it
// (test/android-track-math.test.js): which fixes to keep, distances, and the
// lines of the points file. A line is a JSON array [lat,lng,t,ele|null,seg]
// written with Double/Long.toString: no locale ever puts a comma in a number.
final class TrackMath {
    static final double MAX_ACCURACY_M = 25;
    static final double MIN_STEP_M = 5;
    private static final double R = 6371008.8; // mean Earth radius, m

    private TrackMath() {}

    // metres between two points (haversine)
    static double distance(double lat1, double lng1, double lat2, double lng2) {
        double rad = Math.PI / 180;
        double dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
        double h = Math.sin(dLat / 2) * Math.sin(dLat / 2)
            + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
    }

    // A fix worth keeping: accurate enough (NaN: unknown, not kept), and far
    // enough from the last kept one of its segment (NaN last: the first one).
    static boolean keep(double accuracy, double lastLat, double lastLng, double lat, double lng) {
        if (!(accuracy <= MAX_ACCURACY_M) || !valid(lat, lng)) return false;
        if (Double.isNaN(lastLat) || Double.isNaN(lastLng)) return true;
        return distance(lastLat, lastLng, lat, lng) >= MIN_STEP_M;
    }

    static boolean valid(double lat, double lng) {
        return !Double.isNaN(lat) && !Double.isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
    }

    // one point as a line (no newline): coordinates to 6 decimals, height to 1
    static String line(double lat, double lng, long t, Double ele, int seg) {
        String e = ele == null || ele.isNaN() || ele.isInfinite() ? "null" : Double.toString(Math.round(ele * 10) / 10.0);
        return "[" + Double.toString(Math.round(lat * 1e6) / 1e6) + "," + Double.toString(Math.round(lng * 1e6) / 1e6)
            + "," + Long.toString(t) + "," + e + "," + Integer.toString(seg) + "]";
    }

    // a line back: {lat, lng, t, ele (NaN: none), seg}, or null if it is not one
    static double[] parse(String line) {
        if (line == null) return null;
        String s = line.trim();
        if (!s.startsWith("[") || !s.endsWith("]")) return null;
        String[] parts = s.substring(1, s.length() - 1).split(",");
        if (parts.length != 5) return null;
        try {
            double[] out = new double[5];
            for (int i = 0; i < 5; i++) {
                String p = parts[i].trim();
                out[i] = i == 3 && "null".equals(p) ? Double.NaN : Double.parseDouble(p);
            }
            return valid(out[0], out[1]) ? out : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    // the whole lines of a file's text: a last line without its newline was cut
    // off mid-write and is dropped
    static List<String> completeLines(String text) {
        List<String> out = new ArrayList<>();
        int from = 0;
        for (int nl = text.indexOf('\n'); nl >= 0; nl = text.indexOf('\n', from)) {
            String l = text.substring(from, nl);
            if (parse(l) != null) out.add(l.trim());
            from = nl + 1;
        }
        return out;
    }

    // metres along the lines, segment by segment (no jump across a pause)
    static double distance(List<String> lines) {
        double m = 0;
        double[] prev = null;
        for (String l : lines) {
            double[] p = parse(l);
            if (p == null) continue;
            if (prev != null && prev[4] == p[4]) m += distance(prev[0], prev[1], p[0], p[1]);
            prev = p;
        }
        return m;
    }
}
