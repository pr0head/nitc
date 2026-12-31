// Persisted UI preferences: base map, overlays and controls. localStorage only,
// per-viewer convenience — safe to come back empty (private mode, cleared data).
import { cleanPlace } from '../plugins/plan-state.js';
import { bus } from './bus.js';
import { isQuota } from './quota.js';

const KEY = 'nitc.prefs';
// the place of the planning by itself: older versions write the rest anew without it
const PLACE = 'nitc.lp.place';

// Overlay filters: a portal level range (0 = unclaimed) and a type × faction
// matrix — each of portals/links/fields/agents (tracker) shown per faction on its own.
const FILTER_ROWS = ['portals', 'links', 'fields', 'agents'];
const OLD_ROWS = ['portals', 'links', 'fields']; // what the older shape had
const both = () => ({ res: true, enl: true });

// Base map theme and the player's tune of each theme (brightness, contrast,
// saturation, %): one for light, one for dark, over every base map's own look.
const BASE_THEMES = ['light', 'dark', 'auto'];
export const TUNE_RANGE = Object.freeze({ b: [50, 150], c: [50, 150], s: [0, 200] });

export const DEFAULT_LAYER_OPACITY = Object.freeze({ portals: 100, links: 80, fields: 15, agents: 100, drawings: 100 });

function defaults() {
  const show = {};
  for (const r of FILTER_ROWS) show[r] = both();
  return {
    baseMap: 'yandex',
    baseTheme: 'light',
    baseTune: {}, // {light?: {b,c,s}, dark?: {b,c,s}} — only what the player set
    filters: { minLevel: 0, maxLevel: 8, show },
    layerOpacity: { ...DEFAULT_LAYER_OPACITY },
    // Portal/field highlight overlay (IITC-style). Arc/text values are option
    // keys from map/highlight.js; unknown keys degrade to "no highlight".
    highlight: { top: 'none', bottom: 'none', text: 'none', fieldArea: false, fieldMu: false, label: 'none' },
    // COMM panel: event group filter, faction toggles, expanded or compact
    comm: { kind: 'all', res: true, enl: true, open: false },
    rotationLocked: false,
    draw: false, // the open plan is on screen («Планы» in the plate menu)
    planPlace: 'draw', // the place of it last open: draw | sky | ground | run
    drawLengths: false, // link lengths on the plan («Длины»)
    skySound: true, // the sound of the watching over the plan («Небо»)
    skyTried: false, // the player has switched the watching on before: what it does needs no telling on top
    newYear: true, // the New Year dress-up, while it is in season (plate menu)
  };
}

function load() {
  const d = defaults();
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (s.baseMap) d.baseMap = s.baseMap;
    if (BASE_THEMES.includes(s.baseTheme)) d.baseTheme = s.baseTheme;
    if (s.baseTune) d.baseTune = loadTune(s.baseTune);
    if (s.filters) d.filters = loadFilters(s.filters, d.filters);
    for (const row of Object.keys(d.layerOpacity)) {
      const v = s.layerOpacity?.[row];
      if (Number.isInteger(v) && v >= 0 && v <= 100) d.layerOpacity[row] = v;
    }
    if (s.highlight) Object.assign(d.highlight, s.highlight); // migrate: prefs saved before highlight existed
    if (s.view && Array.isArray(s.view.center)) d.view = s.view;
    if (s.comm) Object.assign(d.comm, s.comm);
    if (typeof s.rotationLocked === 'boolean') d.rotationLocked = s.rotationLocked;
    if (typeof s.draw === 'boolean') d.draw = s.draw;
    d.planPlace = cleanPlace(localStorage.getItem(PLACE) ?? s.planPlace);
    if (typeof s.drawLengths === 'boolean') d.drawLengths = s.drawLengths;
    if (typeof s.skySound === 'boolean') d.skySound = s.skySound;
    if (typeof s.skyTried === 'boolean') d.skyTried = s.skyTried;
    if (typeof s.newYear === 'boolean') d.newYear = s.newYear;
  } catch { /* defaults */ }
  return d;
}

function loadTune(s) {
  const out = {};
  const ok = (t) => t && Object.entries(TUNE_RANGE).every(([k, [lo, hi]]) => Number.isInteger(t[k]) && t[k] >= lo && t[k] <= hi);
  for (const theme of ['light', 'dark']) {
    const t = s[theme];
    if (ok(t)) out[theme] = { b: t.b, c: t.c, s: t.s };
  }
  return out;
}

// Saved filters, current shape or the older one: per-level checkboxes + a
// neutral toggle become the range from the lowest to the highest level on;
// a faction or type switched off turns off its whole column or row.
function loadFilters(s, d) {
  const lvl = (v) => (Number.isInteger(v) && v >= 0 && v <= 8 ? v : null);
  if (s.show) {
    for (const r of FILTER_ROWS) Object.assign(d.show[r], s.show[r]);
    d.minLevel = lvl(s.minLevel) ?? d.minLevel;
    d.maxLevel = Math.max(d.minLevel, lvl(s.maxLevel) ?? d.maxLevel);
    return d;
  }
  const on = [];
  if (s.neutral !== false) on.push(0);
  for (let n = 1; n <= 8; n++) if (!s.levels || s.levels[n] !== false) on.push(n);
  if (on.length) { d.minLevel = on[0]; d.maxLevel = on[on.length - 1]; }
  for (const r of OLD_ROWS) {
    for (const fac of ['res', 'enl']) d.show[r][fac] = s[fac] !== false && (r === 'portals' || s[r] !== false);
  }
  return d;
}

let state = load();
try { if (localStorage.getItem(PLACE) == null) localStorage.setItem(PLACE, state.planPlace); } catch { /* ignore */ }

let unsaved = false; // the last change did not fit
for (const freed of ['plansChanged', 'gpsTracksChanged']) bus.on(freed, () => { if (unsaved) prefs.save(); });

export const prefs = {
  get all() { return state; },
  get unsaved() { return unsaved; }, // the last change did not fit
  get baseMap() { return state.baseMap; },
  get baseTheme() { return state.baseTheme; },
  get baseTune() { return state.baseTune; },
  get filters() { return state.filters; },
  get layerOpacity() { return state.layerOpacity; },
  get highlight() { return state.highlight; },
  get view() { return state.view || null; }, // last {center:[lat,lng], zoom}
  get comm() { return state.comm; },
  get rotationLocked() { return state.rotationLocked; },
  get draw() { return state.draw; },
  get planPlace() { return state.planPlace; },
  get newYear() { return state.newYear; },
  get skySound() { return state.skySound; },
  get skyTried() { return state.skyTried; },
  get drawLengths() { return state.drawLengths; },
  set(patch) {
    state = { ...state, ...patch };
    this.save();
  },
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); localStorage.setItem(PLACE, state.planPlace); unsaved = false; } catch (e) {
      unsaved = isQuota(e); // else the storage is blocked
      if (unsaved) bus.emit('saveFailed', 'prefs');
    }
  },
};
