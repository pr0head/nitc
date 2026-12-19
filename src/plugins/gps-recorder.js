// Track recording: the Android app records (a foreground service keeps GPS on
// with the screen off), the page only asks it and reads the points back. In a
// browser, or in an app without the bridge, nothing is recorded.
//
// window.NitcTrack (MainActivity), every call synchronous:
//   checks()  → JSON {fine, gps, notifications, battery, fineDenied, notifDenied}
//   fix(what) → asks Android for one condition ('fine', 'gps', 'notifications',
//               'battery', 'app' — the app's settings); 'nitc-track' on window follows
//   start()   → 'ok' | 'pending' (an unsaved recording is waiting) | why not
//   stop(), status() → JSON {state, reason, startedAt, count, distanceM}
//   points(from) → JSON [[lat, lng, t, ele|null, seg], …] (at most 5000)
//   clear(startedAt) — the app forgets a recording the page has saved
// Every call returns null on a page that is not the map's.
//
// The recording becomes a track only here, on the page: when it stops, or —
// if it stopped without the page (the notification, the system) — the next
// time the map opens. The app keeps the points until the page says it saved them.
import { inAndroidApp } from '../ui/android.js';
import { gpsTracks, getRec, setRec } from '../state/gps-tracks.js';

const POLL_MS = 2000;
const CHUNK = 5000;

const bridge = (() => {
  const b = typeof window !== 'undefined' ? window.NitcTrack : null;
  const fns = ['checks', 'fix', 'start', 'stop', 'status', 'points', 'clear'];
  return b && fns.every((f) => typeof b[f] === 'function') ? b : null;
})();

const json = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };

// 'app' | 'old-app' (an app without recording: update it) | 'browser'
export function support() {
  if (!inAndroidApp) return 'browser';
  if (!bridge || json(bridge.checks()) == null) return 'old-app';
  return 'app';
}

const CONDITIONS = [
  { key: 'fine', label: 'Точная геолокация', fixLabel: 'Разрешить', reason: 'нет доступа к точной геолокации',
    deniedHint: 'Откройте «Разрешения» → «Местоположение», выберите «Разрешить при использовании» и включите «Точное местоположение».' },
  { key: 'gps', label: 'GPS включён', fixLabel: 'Включить', reason: 'GPS выключен' },
  { key: 'notifications', label: 'Уведомления', fixLabel: 'Разрешить', reason: 'уведомления выключены',
    deniedHint: 'Откройте «Уведомления» и включите их, в том числе «Запись трека».' },
  { key: 'battery', label: 'Без оптимизации батареи', fixLabel: 'Отключить для NITC', reason: 'для NITC включена оптимизация батареи' },
];

// [{key, ok, label, fixLabel, hint}] in the order the section lists them; null
// outside the app
export function checks() {
  if (support() !== 'app') return null;
  const c = json(bridge.checks()) || {};
  return [{ key: 'app', ok: true, label: 'Приложение поддерживает запись' }].concat(CONDITIONS.map((d) => {
    const denied = !c[d.key] && ((d.key === 'fine' && c.fineDenied) || (d.key === 'notifications' && c.notifDenied));
    return {
      key: d.key, ok: !!c[d.key], label: d.label,
      fixLabel: denied ? 'Открыть настройки' : d.fixLabel,
      hint: denied ? d.deniedHint : '',
    };
  }));
}

// why recording can't start (for «Запись невозможна: …»), or '' when it can
export function firstProblem() {
  const s = support();
  if (s === 'browser') return 'запись доступна только в приложении NITC для Android';
  if (s === 'old-app') return 'обновите приложение NITC';
  const bad = checks().find((c) => !c.ok);
  if (bad) return CONDITIONS.find((d) => d.key === bad.key).reason;
  return pending() ? 'есть несохранённая запись трека' : '';
}

export const fix = (key) => bridge?.fix(key);

// the start's refusals, by the app's code
const START_ERRORS = {
  no_fine: 'нет доступа к точной геолокации', gps_off: 'GPS выключен',
  no_notifications: 'уведомления выключены', battery: 'для NITC включена оптимизация батареи',
};
// the service gave up right after the start (the recording's stop reason)
export const START_FAILED = {
  start_failed: 'Android не разрешил запустить запись', no_fine: 'нет доступа к точной геолокации',
};

// ---- reading the app ------------------------------------------------------

const status = () => json(bridge.status());

// every point from index `from` on, in chunks
function readFrom(from) {
  const out = [];
  for (;;) {
    const part = json(bridge.points(from + out.length));
    if (!Array.isArray(part)) break;
    out.push(...part);
    if (part.length < CHUNK) break;
  }
  return out;
}

let timer = null;
function poll() {
  clearTimeout(timer);
  timer = null;
  if (document.hidden || getRec().state === 'off') return;
  timer = setTimeout(tick, POLL_MS);
}

function tick() {
  timer = null;
  if (finishing) return;
  const st = status();
  if (!st) return;
  // stopped from the notification, or the service failed
  if (st.state === 'off') { finish().then((r) => onFinish(r, 'stopped')); return; }
  const more = readFrom(getRec().pts.length);
  setRec({ state: st.state, reason: st.reason, distanceM: st.distanceM, pts: more.length ? getRec().pts.concat(more) : getRec().pts });
  poll();
}

// [[lat, lng, t, ele, seg], …] → segments of [lat, lng, t, ele]
function toSegs(pts) {
  const segs = [];
  let seg = null, id = null;
  for (const [lat, lng, t, ele, s] of pts) {
    if (!seg || s !== id) { seg = []; segs.push(seg); id = s; }
    seg.push([lat, lng, t ?? null, ele ?? null]);
  }
  return segs;
}

const pad = (n) => String(n).padStart(2, '0');
export function recName(startedAt) {
  const d = new Date(startedAt);
  return `Трек ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---- stop and save --------------------------------------------------------

let finishing = null;
let onFinish = () => {};

// Stop (if still on) and save the recording as a track. One run at a time:
// the button, the long press and the poll share it.
// → {saved: id} | {short: true} | {quota: true, name, segs} | {none: true};
// each with the app's stop reason ('user', 'interrupted', 'start_failed'…)
export function finish() {
  if (!finishing) finishing = doFinish().finally(() => { finishing = null; });
  return finishing;
}

async function doFinish() {
  clearTimeout(timer); timer = null;
  let st = status();
  if (!st) return { none: true };
  if (st.state !== 'off') { bridge.stop(); st = status() || st; }
  const reason = st.reason;
  const color = getRec().color; // the colour it was drawn in while recording
  const off = { state: 'off', reason, distanceM: 0, pts: [], color: null };
  if (!st.count) { setRec(off); return { none: true, reason }; }
  const pts = readFrom(0);
  const startedAt = st.startedAt;
  if (pts.length < 2) {
    bridge.clear(String(startedAt));
    setRec(off);
    return { short: true, reason };
  }
  const segs = toSegs(pts);
  const name = recName(startedAt);
  try {
    gpsTracks.add({ id: 'rec-' + startedAt, name, created: startedAt, source: 'rec', segs, color: color || undefined });
  } catch (e) {
    setRec(off);
    if (e?.message === 'quota') return { quota: true, name, segs, reason };
    throw e;
  }
  bridge.clear(String(startedAt)); // only now: the track is stored
  setRec(off);
  return { saved: 'rec-' + startedAt, reason };
}

// drop the unsaved recording the app still holds (the player's choice)
export function discard() {
  const st = support() === 'app' ? status() : null;
  if (st && st.state === 'off' && st.count) bridge.clear(String(st.startedAt));
}

// the user's stop: the result goes to the section (messages)
export const stop = () => finish().then((r) => { onFinish(r, 'user'); return r; });

// an unsaved recording the app still holds (saving failed before): its point count
export function pending() {
  if (support() !== 'app') return 0;
  const st = status();
  return st && st.state === 'off' ? st.count || 0 : 0;
}

// → {ok: true} | {error: text}
export async function start() {
  if (support() !== 'app') return { error: firstProblem() };
  let r = bridge.start();
  if (r === 'pending') {
    const done = await finish();
    onFinish(done, 'pending');
    if (done.quota) return { error: null };
    r = bridge.start();
  }
  if (r !== 'ok') return { error: START_ERRORS[r] || 'не удалось начать запись' };
  const st = status() || {};
  setRec({ state: st.state || 'rec', reason: null, startedAt: st.startedAt || Date.now(), distanceM: 0, pts: [], color: gpsTracks.nextColor() });
  poll();
  return { ok: true };
}

// Page start: pick up a recording in progress (the page reloaded), or save one
// that ended while the map was closed. done(result, why) reports finished
// recordings ('restore' | 'user' | 'pending' | 'stopped').
export function initRecorder(done) {
  onFinish = done || onFinish;
  if (support() !== 'app') return;
  const st = status();
  if (st && st.state !== 'off') {
    setRec({ state: st.state, reason: st.reason, startedAt: st.startedAt, distanceM: st.distanceM, pts: readFrom(0), color: gpsTracks.nextColor() });
    poll();
  } else if (st && st.count > 0) {
    finish().then((r) => onFinish({ ...r, interrupted: st.reason === 'interrupted' }, 'restore'));
  }
  const wake = () => {
    if (document.hidden || finishing) return;
    const now = status();
    if (!now) return;
    if (now.state !== 'off' && getRec().state === 'off') {
      setRec({ state: now.state, reason: now.reason, startedAt: now.startedAt, distanceM: now.distanceM, pts: readFrom(0), color: gpsTracks.nextColor() });
    }
    if (getRec().state !== 'off') { clearTimeout(timer); tick(); } // now: it may have stopped
  };
  document.addEventListener('visibilitychange', wake);
  addEventListener('nitc-track', wake);
}
