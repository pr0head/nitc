// Plans: a directory of drawings for the draw tools. One drawing state is never
// enough — you sketch fields in one place, later something unrelated elsewhere,
// then want the first variant back. A plan is one such independent drawing:
// named, listed, switchable, renameable, deletable, and it remembers the map
// position it was worked at, so switching takes you back to where it lives.
//
// Plans appear on their own: draw anything while no plan is active and it is
// filed as "Черновик <date>"; empty a plan and it disappears, since a plan with
// nothing in it is not worth a row. Only plans made deliberately (the New plan
// button) get the "План" prefix, so the list shows what was meant and what
// just happened. An import is a plan of its own ("Импорт <date>"): pasting a
// plan shared from another device or agent never mixes into the one on screen.
//
// The draw tools own the live geometry and emit 'drawChanged' on every save;
// this module owns persistence and hands geometry back with 'drawLoad'. The list
// on screen is plan-catalog.js.
//
// Stored (localStorage 'nitc.plans'):
//   { active: id|null, plans: [{id, name, created, updated, view, shapes}] }
// shapes is the IITC DrawTools array, view is {lat,lng,zoom}.
import { bus } from '../state/bus.js';
import { normalizeArea } from './area-session.js';

const KEY = 'nitc.plans';

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && Array.isArray(s.plans)) {
      const plans = s.plans.filter((p) => p && p.id && Array.isArray(p.shapes));
      return { active: plans.some((p) => p.id === s.active) ? s.active : null, plans };
    }
  } catch { /* fall through */ }
  return { active: null, plans: [] };
}

let store = load();
let map = null;

const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage blocked */ } };
function changed() { save(); bus.emit('plansChanged'); }
const byId = (id) => store.plans.find((p) => p.id === id) || null;
const activePlan = () => byId(store.active);
const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function stamp(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const defaultName = (prefix) => prefix + ' ' + stamp(new Date());
function newPlan(name, shapes) {
  const t = Date.now();
  return { id: uid(), name, created: t, updated: t, view: null, shapes: shapes || [] };
}
function view() {
  const c = map.getCenter();
  return { lat: c.lat, lng: c.lng, zoom: map.getZoom() };
}

// The whole lifecycle: an emptied plan is dropped, geometry with no plan behind
// it gets one, anything else edits the active plan (its viewport taken along,
// so no unload hook is needed to remember where you were working).
bus.on('drawChanged', (shapes) => {
  const cur = activePlan();
  if (!shapes || !shapes.length) {
    if (!cur) return;
    store.plans.splice(store.plans.indexOf(cur), 1);
    store.active = null;
  } else if (!cur) {
    const p = newPlan(defaultName('Черновик'), shapes);
    p.view = view();
    store.plans.push(p);
    store.active = p.id;
  } else {
    cur.shapes = shapes;
    cur.updated = Date.now();
    cur.view = view();
  }
  changed();
});

// Leaving a plan: remember where it was worked on — unless it holds nothing,
// in which case it was never really a plan and the list is better without it.
function leaveCurrent() {
  const cur = activePlan();
  if (!cur) return;
  if (cur.shapes.length) cur.view = view();
  else store.plans.splice(store.plans.indexOf(cur), 1);
  store.active = null;
}

function select(id) {
  const p = byId(id);
  if (!p || p.id === store.active) return;
  leaveCurrent();
  store.active = p.id;
  save();
  bus.emit('drawLoad', p.shapes);
  if (p.view) map.setView([p.view.lat, p.view.lng], p.view.zoom);
}
function create(name) {
  leaveCurrent();
  const p = newPlan((name || '').trim() || defaultName('План'), []);
  store.plans.push(p);
  store.active = p.id;
  bus.emit('drawLoad', p.shapes);
  changed();
}
// name: the plan's own (an import that carries one); taken ones get a number
function adopt(shapes, prefix = 'Импорт', contour = null, name = '') {
  leaveCurrent();
  const area = normalizeArea(contour);
  const own = String(name || '').trim();
  const base = own || defaultName(prefix);
  name = base;
  if (area || own) {
    const names = new Set(store.plans.map((plan) => plan.name));
    for (let n = 2; names.has(name); n++) name = `${base} (${n})`;
  }
  const p = newPlan(name, shapes);
  if (area) p.area = area;
  store.plans.push(p);
  store.active = p.id;
  bus.emit('drawLoad', p.shapes);
  changed();
  // remember where it lives once the map has got there
  map.once('moveend', () => { p.view = view(); save(); });
  const pts = shapes.flatMap((s) => s.latLngs.map((c) => [c.lat, c.lng]));
  map.fitBounds(pts, { padding: [40, 40], maxZoom: 17 });
}
function remove(id) {
  const i = store.plans.findIndex((p) => p.id === id);
  if (i < 0) return;
  const wasActive = store.active === id;
  store.plans.splice(i, 1);
  if (wasActive) {
    store.active = null;
    bus.emit('drawLoad', []); // leave the map where it is, just empty
  }
  changed();
}
function rename(id, name) {
  const p = byId(id);
  if (p && name) p.name = name;
  changed();
}

export const plans = {
  list: () => store.plans.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)),
  active: activePlan,
  // the draw panel opening: pick up where the last session left off without
  // moving the map (only an explicit switch does)
  openLast() {
    let p = activePlan();
    if (!p) {
      p = plans.list()[0] || null;
      store.active = p ? p.id : null;
      save();
    }
    return p ? p.shapes : [];
  },
  // An undo can bring back the plan removed by deleting its last shape.
  // If it still exists, keep later renames and other plan metadata.
  restoreDrawing(shapes, previous) {
    if (!previous) { bus.emit('drawChanged', shapes); return; }
    const p = byId(previous.id);
    if (p) p.shapes = shapes;
    else store.plans.push({ ...previous, shapes });
    store.active = previous.id;
    changed();
  },
  // imported shapes become a new active plan, and the map goes to them
  adopt,
  select, create, rename, remove,
  get: byId,
  defaultName,
  attach(m) { map = m; },
};
