// GPS tracks (the "Трекинг" section), in localStorage — not the agents'
// tracks of state/tracks.js.
//   nitc.gpsTracks      {v: 1, items: [{id, name, created, color, shown, source,
//                       n, lenM, durMs}]} — the list; n/lenM/durMs are counted
//                       once, on adding, so the list never reads the points
//   nitc.gpsTrack.<id>  {segs: [[[lat, lng, t|null, ele|null], …], …],
//                       wpts: [{lat, lng, name}]} — one key per track: a rename
//                       or the eye does not rewrite megabytes, and one big
//                       track that does not fit leaves the others intact
// source: 'rec' (recorded in the app) or 'gpx' (imported, view only).
// Emits 'gpsTracksChanged'.
//
// The recording in progress lives in memory only (the app keeps the points):
// getRec()/setRec() → 'gpsRecChanged'.
import { bus } from './bus.js';
import { trackLength, trackDuration } from '../plugins/gpx.js';

const KEY = 'nitc.gpsTracks';
const PFX = 'nitc.gpsTrack.';

// Track colours on the map: apart from both factions (blue, green), the grey
// of neutral portals and the amber "my location" marker.
export const TRACK_COLORS = ['#ff4fa3', '#b26bff', '#f5f5f5', '#ff6a3d', '#f2e14c', '#00e5d0', '#6b7dff', '#c9a27e'];

function readIndex() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || 'null');
    return o && Array.isArray(o.items) ? o.items.filter((t) => t && typeof t.id === 'string') : [];
  } catch { return []; }
}

let items = readIndex();
const cache = new Map(); // id → {segs, wpts}

const writeIndex = () => localStorage.setItem(KEY, JSON.stringify({ v: 1, items }));
function save() {
  try { writeIndex(); } catch { /* storage blocked */ }
  bus.emit('gpsTracksChanged');
}

const isQuota = (e) => e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
const r6 = (v) => Math.round(v * 1e6) / 1e6;
const r1 = (v) => Math.round(v * 10) / 10;
const cleanSegs = (segs) => (segs || [])
  .map((s) => s.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])).map((p) => [
    r6(p[0]), r6(p[1]), Number.isFinite(p[2]) ? p[2] : null, Number.isFinite(p[3]) ? r1(p[3]) : null,
  ]))
  .filter((s) => s.length);

export const gpsTracks = {
  // newest first
  list() { return items.slice().sort((a, b) => b.created - a.created); },
  meta(id) { return items.find((t) => t.id === id) || null; },
  // the points, read on demand: {segs, wpts}, or null
  points(id) {
    if (cache.has(id)) return cache.get(id);
    let d = null;
    try { d = JSON.parse(localStorage.getItem(PFX + id) || 'null'); } catch { /* broken */ }
    if (!d || !Array.isArray(d.segs)) return null;
    d = { segs: d.segs, wpts: Array.isArray(d.wpts) ? d.wpts : [] };
    cache.set(id, d);
    return d;
  },
  // track: {id, name, created, source, segs, wpts?, color?, shown?} → 'ok', or
  // 'exists' when that id is stored already (a recording saved twice stays one);
  // throws Error('quota') when it doesn't fit — nothing stored changes then
  add(track) {
    if (items.some((t) => t.id === track.id)) return 'exists';
    const segs = cleanSegs(track.segs);
    const wpts = (track.wpts || []).filter((w) => Number.isFinite(w.lat) && Number.isFinite(w.lng))
      .map((w) => ({ lat: r6(w.lat), lng: r6(w.lng), name: String(w.name || '') }));
    const meta = {
      id: track.id,
      name: String(track.name || '').trim() || 'Трек',
      created: track.created || Date.now(),
      color: track.color || this.nextColor(),
      shown: track.shown !== false,
      source: track.source === 'gpx' ? 'gpx' : 'rec',
      n: segs.reduce((n, s) => n + s.length, 0),
      lenM: Math.round(trackLength(segs)),
      durMs: trackDuration(segs),
    };
    const data = { segs, wpts };
    try {
      localStorage.setItem(PFX + meta.id, JSON.stringify(data));
    } catch (e) {
      throw isQuota(e) ? new Error('quota') : e;
    }
    items.push(meta);
    try {
      writeIndex();
    } catch (e) {
      items.pop();
      try { localStorage.removeItem(PFX + meta.id); } catch { /* nothing to undo */ }
      throw isQuota(e) ? new Error('quota') : e;
    }
    cache.set(meta.id, data);
    bus.emit('gpsTracksChanged');
    return 'ok';
  },
  // the list's fields only: name, color, shown
  update(id, patch) {
    const t = this.meta(id);
    if (!t) return;
    for (const k of ['name', 'color', 'shown']) if (k in patch) t[k] = patch[k];
    save();
  },
  remove(id) {
    items = items.filter((t) => t.id !== id);
    cache.delete(id);
    try { localStorage.removeItem(PFX + id); } catch { /* storage blocked */ }
    save();
  },
  // the least used colour, in palette order
  nextColor() {
    const used = new Map(TRACK_COLORS.map((c) => [c, 0]));
    for (const t of items) if (used.has(t.color)) used.set(t.color, used.get(t.color) + 1);
    let best = TRACK_COLORS[0];
    for (const c of TRACK_COLORS) if (used.get(c) < used.get(best)) best = c;
    return best;
  },
};

// ---- the recording in progress ---------------------------------------------
// state: 'off' | 'rec' | 'paused'; reason: why paused/stopped (the app's code);
// pts: [[lat, lng, t, ele, seg], …] read from the app so far; color: its line's
// (the saved track keeps it)
let rec = { state: 'off', reason: null, startedAt: null, distanceM: 0, pts: [], color: null };
export const getRec = () => rec;
export function setRec(patch) {
  rec = { ...rec, ...patch };
  bus.emit('gpsRecChanged', rec);
}
