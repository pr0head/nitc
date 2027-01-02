package io.github.pr0head.nitc;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.telephony.TelephonyManager;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebHistoryItem;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.IOException;
import android.window.OnBackInvokedDispatcher;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

// The map in a full-screen WebView. Pages of the map (on either mirror) stay
// inside; Android chooses the app or browser for any other link.
// The page's "my location" request is granted only after the Android location
// permission. The page has no share sheet or file picker of its own in a
// WebView: the app lends both (NitcShell.shareFile, the file chooser).
// The map is published on two mirrors; some networks reach only one of them,
// so the app starts on the likelier one and moves on if the map doesn't boot.
// Until it does, the app's own screen is over the page.
// Track recording (NitcTrack, TrackService): the page checks the conditions
// and asks for each one from its tracking section — the app itself asks
// nothing new at launch.
public class MainActivity extends Activity {
    // the first serves Russian networks, the second everyone else
    private static final List<String> MIRRORS = Arrays.asList("pr0head.gitverse.site", "pr0head.github.io");
    private static final String PATH = "/nitc/";
    private static final String NETGRESS_PACKAGE = "ru.netgress.app";
    private static final int REQ_LOCATION = 1, REQ_FILE = 2, REQ_TRACK = 3;
    // tells the page to check the recording conditions again
    private static final String TRACK_EVENT_JS = "window.dispatchEvent(new Event('nitc-track'))";
    // the map's boot screen (#boot) is gone once its code runs: then the mirror it is from, else ''
    private static final String BOOTED_JS =
        "document.getElementById('app') && !document.getElementById('boot') ? location.hostname : ''";
    private static final long BOOT_WAIT_MS = 15000, BOOT_POLL_MS = 250, BOOT_POLL_SLOW_MS = 1000;
    private static final int BG = 0xFF0B0D0D;

    private WebView web;
    private View cover;           // over the page until the map runs
    private TextView coverText;
    private Button coverRetry;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private String country;
    private List<String> tries;   // mirrors in the order to try them
    private int attempt = -1;     // index into tries; -1 once the map booted
    private long deadline;        // elapsedRealtime, as is stoppedAt
    private long stoppedAt;       // when the app left the screen, 0: it is there
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;
    private String pendingFragment;
    private boolean mirrorFailed; // every mirror was tried, the last one is still waited for
    private boolean mirrorMissed; // one of them at least didn't open
    private ValueCallback<Uri[]> fileCallback;
    // the page shown, for the bridge (its thread may not ask the WebView)
    private volatile String pageUrl;
    private SharedPreferences permits; // denied_<permission>: refused for good
    private boolean asking;            // a permission dialog of ours is open

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        root.addView(cover = makeCover());
        setContentView(root);
        keepClearOfSystemBars(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // session token, prefs, favorites, plans
        s.setGeolocationEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " NITC-Android/" + versionName());

        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                pageUrl = url;
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
                pageUrl = url;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                // the mirror is unreachable (DNS, refused, reset): don't wait it out.
                // A mirror left behind may report its aborted load: not ours to act on.
                if (req.isForMainFrame() && isTried(req.getUrl())) nextMirror();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse res) {
                // it answers, but not with the map: GitVerse blocks some addresses (403)
                if (!isTried(req.getUrl())) return;
                if (req.isForMainFrame()) { nextMirror(); return; }
                // no code or styles of the map: unless it runs by now, it won't
                if (String.valueOf(req.getUrl().getPath()).startsWith(PATH + "assets/")) {
                    deadline = 0;
                    checkBootIn(0);
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (isOurs(u)) return false;
                try {
                    startActivity(externalIntent(u, req.isForMainFrame() && req.hasGesture()));
                } catch (ActivityNotFoundException ignored) {
                    // nothing can open it — stay on the map
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                // origin is scheme + host (WebView adds a trailing slash) — no path to check
                Uri o = Uri.parse(origin);
                if (!"https".equals(o.getScheme()) || !MIRRORS.contains(o.getHost())) {
                    cb.invoke(origin, false, false);
                    return;
                }
                if (hasLocation()) { cb.invoke(origin, true, false); return; }
                if (asking) { cb.invoke(origin, false, false); return; } // the tracking section's dialog is open
                geoOrigin = origin;
                geoCallback = cb;
                requestPermissions(new String[] {
                    Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION,
                }, REQ_LOCATION);
            }

            // <input type=file> (a plan to import): any file, the page reads it
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = null;
                Uri page = view.getUrl() == null ? null : Uri.parse(view.getUrl());
                if (page == null || !isOurs(page)) { cb.onReceiveValue(null); return true; }
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(pick, REQ_FILE);
                    fileCallback = cb;
                } catch (ActivityNotFoundException e) {
                    cb.onReceiveValue(null);
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Shell(), "NitcShell");
        web.addJavascriptInterface(new Track(), "NitcTrack");
        permits = getSharedPreferences("permissions", MODE_PRIVATE);

        // Back: browser history first, then leave the app.
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }

        prefs = getSharedPreferences("mirrors", MODE_PRIVATE);
        pendingFragment = state == null ? null : state.getString("pendingFragment");
        if (pendingFragment == null && Intent.ACTION_VIEW.equals(getIntent().getAction())) {
            pendingFragment = MapLink.fragment(getIntent().getDataString());
        }
        // a page that wasn't the map yet is not worth bringing back
        boolean shown = state != null && state.getBoolean("shown");
        if (!shown || web.restoreState(state) == null || !watchRestored()) startOnMirror();
    }

    private Intent externalIntent(Uri url, boolean fromTap) {
        Intent view = new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE);
        PackageManager manager = getPackageManager();
        if (fromTap && MapLink.isNetgressPortal(url.toString())) {
            // Send the full portal URL to the game even if it is not the default link handler.
            Intent game = new Intent(view).setPackage(NETGRESS_PACKAGE);
            ResolveInfo receiver = manager.resolveActivity(game, PackageManager.MATCH_DEFAULT_ONLY);
            if (receiver != null && receiver.activityInfo.exported
                && NETGRESS_PACKAGE.equals(receiver.activityInfo.packageName)) return game;
        }
        Set<String> packages = new LinkedHashSet<>();
        List<Intent> targets = new ArrayList<>();
        // MATCH_DEFAULT_ONLY would hide the game on Android 12+ when NITC owns the domain.
        for (ResolveInfo target : manager.queryIntentActivities(view, PackageManager.MATCH_ALL)) {
            String name = target.activityInfo.packageName;
            if (target.isDefault && target.activityInfo.exported && !getPackageName().equals(name)
                && packages.add(name)) {
                targets.add(new Intent(view)
                    .setComponent(new ComponentName(name, target.activityInfo.name)));
            }
        }
        ResolveInfo preferred = manager.resolveActivity(view, PackageManager.MATCH_DEFAULT_ONLY);
        if (preferred != null && packages.contains(preferred.activityInfo.packageName)) {
            return view.setPackage(preferred.activityInfo.packageName);
        }
        if (targets.size() == 1) return targets.get(0);
        if (targets.isEmpty()) {
            if ("https".equals(url.getScheme()) || "http".equals(url.getScheme())) {
                // Only resolution uses the selector; the browser receives VIEW with the original URL.
                view.setSelector(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_BROWSER));
            }
            return view;
        }
        // Explicit targets keep Android's chooser from applying domain filtering a second time.
        Intent first = targets.remove(0);
        return Intent.createChooser(first, null)
            .putExtra(Intent.EXTRA_ALTERNATE_INTENTS, targets.toArray(new Intent[0]));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (Intent.ACTION_VIEW.equals(intent.getAction())) openMapLink(intent.getDataString());
    }

    private void openMapLink(String value) {
        String fragment = MapLink.fragment(value);
        if (fragment == null) return;
        pendingFragment = fragment;
        if (mirrorFailed) {
            startOnMirror();
        } else if (attempt >= 0) {
            openMirror(attempt);
        } else {
            Uri current = web.getUrl() == null ? null : Uri.parse(web.getUrl());
            if (current != null && isOurs(current)) {
                web.loadUrl(current.buildUpon().encodedFragment(fragment).build().toString());
                pendingFragment = null;
            } else {
                startOnMirror();
            }
        }
    }

    // Mirror order: the one that last worked on this country's networks, else
    // the Russian mirror on Russian networks and GitHub elsewhere; then the rest.
    private void startOnMirror() {
        country = networkCountry();
        orderMirrors(prefs.getString("good_" + country, "ru".equals(country) ? MIRRORS.get(0) : MIRRORS.get(1)));
        openMirror(0);
    }

    private void orderMirrors(String first) {
        tries = new ArrayList<>(MIRRORS);
        if (tries.remove(first)) tries.add(0, first);
    }

    private void openMirror(int i) {
        watchBoot(i);
        web.loadUrl("https://" + tries.get(i) + PATH + (pendingFragment == null ? "" : "#" + pendingFragment));
    }

    // The page Android brought back with the app is loaded from the network
    // again and may not open this time: it is watched like a new one. false: no such page
    private boolean watchRestored() {
        WebHistoryItem item = web.copyBackForwardList().getCurrentItem();
        Uri page = item == null || item.getUrl() == null ? null : Uri.parse(item.getUrl());
        if (page == null || !isOurs(page)) return false;
        country = networkCountry();
        orderMirrors(page.getHost());
        pendingFragment = page.getEncodedFragment(); // for the other mirror
        watchBoot(0);
        return true;
    }

    private void watchBoot(int i) {
        attempt = i;
        mirrorFailed = false;
        deadline = SystemClock.elapsedRealtime() + BOOT_WAIT_MS;
        showCover(R.string.boot_loading, false);
        checkBootIn(BOOT_POLL_MS);
    }

    // every mirror tried: say so, but stay on the last one — it may just be slow
    private void nextMirror() {
        if (mirrorFailed) return;
        mirrorMissed = true;
        if (attempt + 1 < tries.size()) { openMirror(attempt + 1); return; }
        mirrorFailed = true;
        showCover(R.string.boot_failed, true);
    }

    private void checkBootIn(long ms) {
        ui.removeCallbacks(bootCheck);
        if (stoppedAt == 0) ui.postDelayed(bootCheck, ms);
    }

    private final Runnable bootCheck = new Runnable() {
        @Override
        public void run() {
            if (attempt < 0) return;
            final int checking = attempt;
            web.evaluateJavascript(BOOTED_JS, v -> {
                if (checking != attempt) return; // a switch happened meanwhile
                // the page of the mirror before it may still be there
                if (("\"" + tries.get(attempt) + "\"").equals(v)) { booted(); return; }
                if (stoppedAt == 0 && SystemClock.elapsedRealtime() >= deadline) nextMirror();
                if (checking == attempt) checkBootIn(mirrorFailed ? BOOT_POLL_SLOW_MS : BOOT_POLL_MS);
            });
        }
    };

    private void booted() {
        prefs.edit().putString("good_" + country, tries.get(attempt)).apply();
        if (mirrorMissed) web.clearHistory(); // "back" must not return to the dead mirror
        attempt = -1;
        mirrorFailed = mirrorMissed = false;
        pendingFragment = null;
        cover.setVisibility(View.GONE);
    }

    // Over the WebView until the map runs: a page that isn't the map (a block
    // page, say) is black on black there.
    private View makeCover() {
        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        coverText = new TextView(this);
        coverText.setTextColor(0xFF8B9A98);
        coverText.setTextSize(15);
        coverText.setGravity(Gravity.CENTER);
        coverRetry = new Button(this, null, android.R.attr.borderlessButtonStyle);
        coverRetry.setText(R.string.boot_retry);
        coverRetry.setTextColor(0xFF5FE3C4);
        coverRetry.setTextSize(15);
        coverRetry.setAllCaps(false);
        coverRetry.setOnClickListener(v -> startOnMirror());
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(pad, pad, pad, pad);
        box.setBackgroundColor(BG);
        box.setClickable(true); // no taps for the page under it
        int wrap = LinearLayout.LayoutParams.WRAP_CONTENT;
        box.addView(coverText, new LinearLayout.LayoutParams(wrap, wrap));
        box.addView(coverRetry, new LinearLayout.LayoutParams(wrap, wrap));
        return box;
    }

    private void showCover(int text, boolean retry) {
        coverText.setText(text);
        coverRetry.setVisibility(retry ? View.VISIBLE : View.GONE);
        cover.setVisibility(View.VISIBLE);
    }

    // ISO country of the mobile network (roaming shows where we are), else of
    // the SIM, else of the device locale; lower case, may be empty
    private String networkCountry() {
        TelephonyManager tm = (TelephonyManager) getSystemService(TELEPHONY_SERVICE);
        String c = tm == null ? null : tm.getNetworkCountryIso();
        if ((c == null || c.isEmpty()) && tm != null) c = tm.getSimCountryIso();
        if (c == null || c.isEmpty()) c = Locale.getDefault().getCountry();
        return c == null ? "" : c.toLowerCase(Locale.ROOT);
    }

    // of the mirror the map is being opened from
    private boolean isTried(Uri u) {
        return attempt >= 0 && tries.get(attempt).equals(u.getHost());
    }

    private static boolean isOurs(Uri u) {
        String path = u.getPath() == null ? "" : u.getPath();
        return "https".equals(u.getScheme()) && MIRRORS.contains(u.getHost())
            && (path.startsWith(PATH) || path.equals(PATH.substring(0, PATH.length() - 1)));
    }

    private boolean hasLocation() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        // remember a refusal for good (no more dialog: only the app's settings
        // can grant it); an empty result is a dialog closed without an answer
        SharedPreferences.Editor e = permits.edit();
        for (int i = 0; i < perms.length && i < results.length; i++) {
            if (results[i] == PackageManager.PERMISSION_GRANTED) e.remove("denied_" + perms[i]);
            else if (!shouldShowRequestPermissionRationale(perms[i])) e.putBoolean("denied_" + perms[i], true);
        }
        e.apply();
        if (code == REQ_TRACK) asking = false;
        if (code == REQ_LOCATION && geoCallback != null) {
            geoCallback.invoke(geoOrigin, hasLocation(), false);
            geoCallback = null;
            geoOrigin = null;
        }
        trackEvent();
    }

    // the page re-reads the recording conditions (a dialog answered, back from settings)
    private void trackEvent() {
        ui.post(() -> {
            String u = pageUrl;
            if (u != null && isOurs(Uri.parse(u))) web.evaluateJavascript(TRACK_EVENT_JS, null);
        });
    }

    private boolean granted(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean deniedForGood(String permission) {
        return !granted(permission) && permits.getBoolean("denied_" + permission, false);
    }

    private boolean gpsOn() {
        LocationManager lm = getSystemService(LocationManager.class);
        return lm != null && lm.isProviderEnabled(LocationManager.GPS_PROVIDER);
    }

    // allowed for the app and for the recording's channel (and, on 13+, permitted)
    private boolean notificationsOn() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null || !nm.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)) return false;
        NotificationChannel ch = nm.getNotificationChannel(TrackService.CHANNEL);
        return ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private boolean batteryUnrestricted() {
        PowerManager pm = getSystemService(PowerManager.class);
        return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
    }

    // why recording can't start, or null
    private String trackProblem() {
        if (!granted(Manifest.permission.ACCESS_FINE_LOCATION)) return "no_fine";
        if (!gpsOn()) return "gps_off";
        if (!notificationsOn()) return "no_notifications";
        if (!batteryUnrestricted()) return "battery";
        return null;
    }

    private void openSettings(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException ignored) {
            // no such screen on this device
        }
    }

    private Intent appSettings() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
    }

    // one condition, from its button in the tracking section (UI thread)
    @SuppressLint("BatteryLife") // the player asks for it, for recording with the screen off
    private void fixCondition(String what) {
        if (what == null) return;
        switch (what) {
            case "fine":
                if (granted(Manifest.permission.ACCESS_FINE_LOCATION)) break;
                if (deniedForGood(Manifest.permission.ACCESS_FINE_LOCATION)) openSettings(appSettings());
                else if (!asking && geoCallback == null) {
                    asking = true;
                    requestPermissions(new String[] {
                        Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION,
                    }, REQ_TRACK);
                }
                break;
            case "notifications":
                if (Build.VERSION.SDK_INT >= 33 && !granted(Manifest.permission.POST_NOTIFICATIONS)
                    && !deniedForGood(Manifest.permission.POST_NOTIFICATIONS)) {
                    if (!asking && geoCallback == null) {
                        asking = true;
                        requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, REQ_TRACK);
                    }
                } else {
                    openSettings(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                }
                break;
            case "gps":
                openSettings(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                break;
            case "battery":
                try {
                    startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + getPackageName())));
                } catch (ActivityNotFoundException e) {
                    openSettings(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                }
                break;
            case "app":
                openSettings(appSettings());
                break;
            default:
                break;
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != REQ_FILE) { super.onActivityResult(code, result, data); return; }
        if (fileCallback != null) fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        fileCallback = null;
    }

    // What the page may ask of the app. Called off the UI thread, by any page
    // the WebView holds: acts only while one of the map's own pages is shown.
    private final class Shell {
        // a file (a plan) to the share sheet: chats, Drive, Files
        @JavascriptInterface
        public void shareFile(String name, String text) {
            shareFileAs(name, text, "application/json");
        }

        // a text (a link to a place) to the share sheet
        @JavascriptInterface
        public void shareText(String text) {
            if (text == null || text.isEmpty()) return;
            ui.post(() -> {
                Uri page = web.getUrl() == null ? null : Uri.parse(web.getUrl());
                if (page == null || !isOurs(page)) return;
                try {
                    startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND)
                        .setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null));
                } catch (ActivityNotFoundException ignored) {
                    // nothing to share with
                }
            });
        }

        // any file with its type (a track: application/gpx+xml)
        @JavascriptInterface
        public void shareFileAs(String name, String text, String mime) {
            if (text == null) return;
            String type = mime != null && mime.matches("[a-z]+/[a-z0-9.+-]+") ? mime : "application/octet-stream";
            ui.post(() -> {
                Uri page = web.getUrl() == null ? null : Uri.parse(web.getUrl());
                if (page == null || !isOurs(page)) return;
                try {
                    Uri uri = SharedFiles.write(MainActivity.this, name, text);
                    Intent send = new Intent(Intent.ACTION_SEND).setType(type)
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    send.setClipData(ClipData.newRawUri(null, uri));
                    startActivity(Intent.createChooser(send, null));
                } catch (IOException | ActivityNotFoundException ignored) {
                    // nowhere to write or send it: the clipboard copy is still there
                }
            });
        }
    }

    // Track recording for the page (plugins/gps-recorder.js). Same rule as
    // Shell: off the UI thread, nothing for a page that is not the map's (null);
    // whatever touches the activity or the WebView goes through ui.post.
    private final class Track {
        private boolean ours() {
            String u = pageUrl;
            return u != null && isOurs(Uri.parse(u));
        }

        // {fine, gps, notifications, battery, fineDenied, notifDenied}
        @JavascriptInterface
        public String checks() {
            if (!ours()) return null;
            TrackService.createChannel(MainActivity.this);
            try {
                return new JSONObject()
                    .put("fine", granted(Manifest.permission.ACCESS_FINE_LOCATION))
                    .put("gps", gpsOn())
                    .put("notifications", notificationsOn())
                    .put("battery", batteryUnrestricted())
                    .put("fineDenied", deniedForGood(Manifest.permission.ACCESS_FINE_LOCATION))
                    .put("notifDenied", Build.VERSION.SDK_INT >= 33 && deniedForGood(Manifest.permission.POST_NOTIFICATIONS))
                    .toString();
            } catch (JSONException e) {
                return null;
            }
        }

        // 'fine' | 'gps' | 'notifications' | 'battery' | 'app'
        @JavascriptInterface
        public void fix(String what) {
            if (!ours()) return;
            ui.post(() -> { if (ours()) fixCondition(what); });
        }

        // "ok", "pending" (the last recording isn't saved by the page yet), or
        // why not: "no_fine", "gps_off", "no_notifications", "battery"
        @JavascriptInterface
        public String start() {
            if (!ours()) return null;
            TrackStore store = TrackStore.get(MainActivity.this);
            if (!TrackStore.OFF.equals(store.state())) return "ok";
            String problem = trackProblem();
            if (problem != null) return problem;
            String began = store.begin(System.currentTimeMillis());
            if ("pending".equals(began)) return began;
            ui.post(() -> {
                try {
                    startForegroundService(new Intent(MainActivity.this, TrackService.class)
                        .setAction(TrackService.ACTION_START));
                } catch (IllegalStateException | SecurityException e) {
                    store.markStopped("start_failed");
                    trackEvent();
                }
            });
            return "ok";
        }

        @JavascriptInterface
        public void stop() {
            if (!ours()) return;
            // at once: from now on the service drops its fixes
            TrackStore.get(MainActivity.this).markStopped("user");
            ui.post(() -> {
                try {
                    startService(new Intent(MainActivity.this, TrackService.class).setAction(TrackService.ACTION_STOP));
                } catch (IllegalStateException | SecurityException ignored) {
                    // the service is not running
                }
            });
        }

        // {state, reason, startedAt, seg, count, distanceM}
        @JavascriptInterface
        public String status() {
            return ours() ? TrackStore.get(MainActivity.this).status() : null;
        }

        // the points from index `from`, at most 5000
        @JavascriptInterface
        public String points(int from) {
            return ours() ? TrackStore.get(MainActivity.this).read(from, TrackStore.READ_MAX) : null;
        }

        // the page saved the recording that started at startedAt
        @JavascriptInterface
        public void clear(String startedAt) {
            if (!ours() || startedAt == null) return;
            try {
                TrackStore.get(MainActivity.this).clear(Long.parseLong(startedAt.trim()));
            } catch (NumberFormatException ignored) {
                // not a recording of ours
            }
        }
    }

    // Since Android 15 the app draws under the status and navigation bars:
    // pad the WebView's container so the map's top-left and bottom controls
    // stay visible (padding on the WebView itself is ignored by its content).
    private static void keepClearOfSystemBars(View v) {
        if (Build.VERSION.SDK_INT < 30) return;
        v.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets i = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                | WindowInsets.Type.ime());
            view.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    private void back() {
        if (attempt < 0 && web.canGoBack()) web.goBack();
        else finish();
    }

    @Override
    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation") // API 33+ uses OnBackInvokedDispatcher registered above.
    public void onBackPressed() { // Android < 13
        back();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("pendingFragment", pendingFragment);
        out.putBoolean("shown", attempt < 0);
        web.saveState(out);
    }

    // the time off the screen, where the network may be held back, is not the mirror's
    @Override
    protected void onStart() {
        super.onStart();
        if (stoppedAt == 0) return;
        deadline += SystemClock.elapsedRealtime() - stoppedAt;
        stoppedAt = 0;
        if (attempt >= 0) checkBootIn(BOOT_POLL_MS);
    }

    @Override
    protected void onStop() {
        stoppedAt = SystemClock.elapsedRealtime();
        ui.removeCallbacks(bootCheck);
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        trackEvent(); // back from the settings, maybe with a condition changed
    }

    @Override
    protected void onPause() {
        web.onPause(); // the page sees itself hidden: polling and location pause
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacks(bootCheck);
        web.destroy();
        super.onDestroy();
    }

    // read from the package: AGP no longer generates BuildConfig by default
    private String versionName() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "?";
        }
    }
}
