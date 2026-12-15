package io.github.pr0head.nitc;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.telephony.TelephonyManager;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.IOException;
import android.window.OnBackInvokedDispatcher;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

// The map in a full-screen WebView. Pages of the map (on either mirror) stay
// inside; Android chooses the app or browser for any other link.
// The page's "my location" request is granted only after the Android location
// permission. The page has no share sheet or file picker of its own in a
// WebView: the app lends both (NitcShell.shareFile, the file chooser).
// The map is published on two mirrors; some networks reach only one of them,
// so the app starts on the likelier one and moves on if the map doesn't boot.
public class MainActivity extends Activity {
    // the first serves Russian networks, the second everyone else
    private static final List<String> MIRRORS = Arrays.asList("pr0head.gitverse.site", "pr0head.github.io");
    private static final String PATH = "/nitc/";
    private static final String NETGRESS_PACKAGE = "ru.netgress.app";
    private static final int REQ_LOCATION = 1, REQ_FILE = 2;
    // the map's boot screen (#boot) is gone once its code runs
    private static final String BOOTED_JS =
        "!!document.getElementById('app') && !document.getElementById('boot')";
    private static final long BOOT_WAIT_MS = 15000, BOOT_POLL_MS = 1000;

    private WebView web;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private String country;
    private List<String> tries;   // mirrors in the order to try them
    private int attempt = -1;     // index into tries; -1 once the map booted
    private long deadline;
    private String geoOrigin;
    private GeolocationPermissions.Callback geoCallback;
    private String pendingFragment;
    private boolean mirrorFailed;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xFF0B0D0D);
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        setContentView(root);
        keepClearOfSystemBars(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // session token, prefs, favorites, plans
        s.setGeolocationEnabled(true);
        s.setUserAgentString(s.getUserAgentString() + " NITC-Android/" + versionName());

        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                // the mirror is unreachable (DNS, refused, reset): don't wait it out.
                // A mirror left behind may report its aborted load: not ours to act on.
                if (req.isForMainFrame() && attempt >= 0
                    && tries.get(attempt).equals(req.getUrl().getHost())) nextMirror();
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

        // Back: browser history first, then leave the app.
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }

        prefs = getSharedPreferences("mirrors", MODE_PRIVATE);
        pendingFragment = state == null ? null : state.getString("pendingFragment");
        mirrorFailed = state != null && state.getBoolean("mirrorFailed");
        if (pendingFragment == null && Intent.ACTION_VIEW.equals(getIntent().getAction())) {
            pendingFragment = MapLink.fragment(getIntent().getDataString());
        }
        if (state == null || web.restoreState(state) == null) startOnMirror();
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
        if (attempt >= 0) {
            openMirror(attempt);
        } else {
            Uri current = web.getUrl() == null ? null : Uri.parse(web.getUrl());
            if (!mirrorFailed && current != null && isOurs(current)) {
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
        String first = prefs.getString("good_" + country, "ru".equals(country) ? MIRRORS.get(0) : MIRRORS.get(1));
        tries = new ArrayList<>(MIRRORS);
        if (tries.remove(first)) tries.add(0, first);
        openMirror(0);
    }

    private void openMirror(int i) {
        attempt = i;
        mirrorFailed = false;
        deadline = System.currentTimeMillis() + BOOT_WAIT_MS;
        ui.removeCallbacks(bootCheck);
        web.loadUrl("https://" + tries.get(i) + PATH + (pendingFragment == null ? "" : "#" + pendingFragment));
        ui.postDelayed(bootCheck, BOOT_POLL_MS);
    }

    // every mirror tried: stay on the last one, its page says what went wrong
    private void nextMirror() {
        ui.removeCallbacks(bootCheck);
        if (attempt + 1 < tries.size()) openMirror(attempt + 1);
        else { attempt = -1; mirrorFailed = true; }
    }

    private final Runnable bootCheck = new Runnable() {
        @Override
        public void run() {
            if (attempt < 0) return;
            final int checking = attempt;
            web.evaluateJavascript(BOOTED_JS, v -> {
                if (checking != attempt) return; // a switch happened meanwhile
                if ("true".equals(v)) booted();
                else if (System.currentTimeMillis() >= deadline) nextMirror();
                else ui.postDelayed(bootCheck, BOOT_POLL_MS);
            });
        }
    };

    private void booted() {
        prefs.edit().putString("good_" + country, tries.get(attempt)).apply();
        if (attempt > 0) web.clearHistory(); // "back" must not return to the dead mirror
        attempt = -1;
        pendingFragment = null;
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
        if (code != REQ_LOCATION || geoCallback == null) return;
        geoCallback.invoke(geoOrigin, hasLocation(), false);
        geoCallback = null;
        geoOrigin = null;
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
            if (text == null) return;
            ui.post(() -> {
                Uri page = web.getUrl() == null ? null : Uri.parse(web.getUrl());
                if (page == null || !isOurs(page)) return;
                try {
                    Uri uri = SharedFiles.write(MainActivity.this, name, text);
                    Intent send = new Intent(Intent.ACTION_SEND).setType("application/json")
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
        if (web.canGoBack()) web.goBack();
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
        out.putBoolean("mirrorFailed", mirrorFailed);
        web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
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
