// Where the Android app lives, and whether we already run inside it.
const RELEASES = 'https://github.com/pr0head/nitc/releases';
// Releases carry the app only, tagged android-vX; the shells before 1.0.0
// came with site releases tagged vX.
const tag = (v) => `${/^0\./.test(v) ? 'v' : 'android-v'}${v}`;
// One APK release's notes.
export const releaseUrl = (v) => `${RELEASES}/tag/${tag(v)}`;
// the Android shell appends this to its user agent
const shell = navigator.userAgent.match(/NITC-Android\/(\S+)/);
export const inAndroidApp = !!shell;
// the shell's own version: it changes only when the APK is rebuilt
export const androidAppVersion = shell ? shell[1] : '';
// a browser on an Android phone: the app would serve it better
export const androidBrowser = !inAndroidApp && /Android/i.test(navigator.userAgent);

// The newest shell, from the latest release when the site was built (CI sets
// VITE_APK_VERSION); empty in dev or if CI could not tell.
const latestApk = import.meta.env.VITE_APK_VERSION || '';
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
// the version to update the app to, or '' when it is current; its APK_URL is
// not a mirror, so the shell hands it to the browser, which downloads it
export const appUpdate = inAndroidApp && newer(latestApk, androidAppVersion) ? latestApk : '';
