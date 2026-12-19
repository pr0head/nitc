package io.github.pr0head.nitc;

import java.util.Arrays;
import java.util.List;
import java.util.Locale;

public class TrackMathChecks {
    public static void main(String[] args) {
        // a comma-decimal locale must not leak into the file
        Locale.setDefault(new Locale("ru", "RU"));
        String l = TrackMath.line(55.7512345678, 37.6184321, 1766138400000L, 150.55, 2);
        expect("[55.751235,37.618432,1766138400000,150.6,2]", l);
        expect("[-1.5,2.0,0,null,0]", TrackMath.line(-1.5, 2, 0, null, 0));
        expect("[0.0,0.0,1,null,0]", TrackMath.line(0, 0, 1, Double.NaN, 0));

        double[] p = TrackMath.parse(l);
        if (p == null || p[0] != 55.751235 || p[2] != 1766138400000.0 || p[3] != 150.6 || p[4] != 2) throw new AssertionError(l);
        if (!Double.isNaN(TrackMath.parse("[1,2,3,null,0]")[3])) throw new AssertionError("ele null");
        for (String bad : new String[] {"", "[1,2,3]", "[91,0,0,null,0]", "[a,b,c,d,e]", "{\"x\":1}", "[1,2,3,null,0"}) {
            if (TrackMath.parse(bad) != null) throw new AssertionError("parsed: " + bad);
        }

        // fixes: accuracy and the 5 m step
        if (!TrackMath.keep(10, Double.NaN, Double.NaN, 55, 37)) throw new AssertionError("first fix");
        if (TrackMath.keep(30, Double.NaN, Double.NaN, 55, 37)) throw new AssertionError("inaccurate fix");
        if (TrackMath.keep(Double.NaN, Double.NaN, Double.NaN, 55, 37)) throw new AssertionError("unknown accuracy");
        if (TrackMath.keep(5, 55, 37, 55.00002, 37)) throw new AssertionError("~2 m step");
        if (!TrackMath.keep(5, 55, 37, 55.0001, 37)) throw new AssertionError("~11 m step");

        // a cut-off last line is dropped
        List<String> lines = TrackMath.completeLines("[0,0,1,null,0]\n[0,0.001,2,null,0]\n[1,1,3,null,1]\n[1,1.001,4,null,1]\n[2,2,5,nu");
        if (lines.size() != 4) throw new AssertionError("lines: " + lines);
        if (!TrackMath.completeLines("").isEmpty()) throw new AssertionError("empty");

        // two ~111 m segments, nothing for the jump between them
        double d = TrackMath.distance(lines);
        if (d < 220 || d > 225) throw new AssertionError("distance " + d);
        if (TrackMath.distance(Arrays.asList("[0,0,1,null,0]")) != 0) throw new AssertionError("one point");

        System.out.println("Track math checks passed");
    }

    private static void expect(String want, String got) {
        if (!want.equals(got)) throw new AssertionError("want " + want + ", got " + got);
    }
}
