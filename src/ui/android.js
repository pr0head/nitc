// Where the Android app lives, and whether we already run inside it.
const RELEASES = 'https://github.com/pr0head/nitc/releases';
// The site and the app share releases tagged vX; only the app's own 1.0.x
// releases were tagged android-vX.
const tag = (v) => `${/^1\.0\./.test(v) ? 'android-v' : 'v'}${v}`;
// One release's notes.
export const releaseUrl = (v) => `${RELEASES}/tag/${tag(v)}`;
// the release this site was built from, the one the menu shows
export const version = import.meta.env.VITE_VERSION || '';
// the Android shell appends this to its user agent
const shell = navigator.userAgent.match(/NITC-Android\/(\S+)/);
export const inAndroidApp = !!shell;
// the shell's own version: only to tell whether it needs an update, players
// see the release version alone
const androidAppVersion = shell ? shell[1] : '';
// a browser on an Android phone: the app would serve it better
export const androidBrowser = !inAndroidApp && /Android/i.test(navigator.userAgent);

// The newest shell, from the latest release when the site was built (CI sets
// VITE_APK_VERSION), and the oldest one that needs no update: every release
// ships an APK, but only those that changed the app move it (VITE_APK_MIN,
// scripts/apk-min.sh). Empty in dev or if CI could not tell.
const latestApk = import.meta.env.VITE_APK_VERSION || '';
const minApk = import.meta.env.VITE_APK_MIN || '';
// The APK downloads from its GitHub release, which serves it as an Android
// package: the GitVerse mirror sends no type for .apk, so phones saved its
// copy as a zip. The site's own copy is left for builds that know no version.
export const APK_URL = latestApk
  ? `${RELEASES}/download/${tag(latestApk)}/nitc.apk`
  : `${import.meta.env.BASE_URL}nitc.apk`;
const parts = (v) => (/^\d+(\.\d+)*$/.test(v) ? v.split('.').map(Number) : null);
function newer(a, b) {
  const x = parts(a), y = parts(b);
  if (!x || !y) return false; // e.g. a "dev" shell: nothing to compare
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}
// the release that last changed the app when this one is older, else '' (an
// unknown change offers nothing): the update is the latest APK_URL, which is
// not a mirror, so the shell hands it to the browser, which downloads it
export const appUpdate = inAndroidApp && newer(minApk, androidAppVersion) ? minApk : '';
