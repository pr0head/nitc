// Plans in localStorage:
//   nitc.plan.<id>    one plan (fields: plugins/plan-format.js)
//   nitc.plans.open   the id of the open plan
//   nitc.plans.old    {at, seen: {<entry id>: [our id, stamp, our stamp]}}: what was
//                     taken from the store of NITC 1.7.7 (plugins/plan-legacy.js)
// and that store itself, 'nitc.plans', which is only read here but for keepOld()
// and expire(). The zone NITC 1.8.0 kept till it was drawn to the end, 'nitc.area.draft',
// is read by nobody now: it is for that version, should it be back, and goes with its store.
//
// A key per plan: an edit writes only its own plan, two tabs on different plans
// don't meet, and one that does not fit leaves the others intact. Each plan's
// text as last seen in the storage is remembered and compared before a write, so
// another tab's edit is never written over unnoticed. What to do about it is
// decided in plans.js.
//
// A damaged record is shown by what is sound in it. The text itself stays as it is
// till the player changes the plan: what the app writes by itself is let go (put).
import { hasOwn } from '../compat.js';
import { readOld, stampOf } from '../plugins/plan-legacy.js';
import { cleanNitc, TYPES, validShape, VERSION } from '../plugins/plan-format.js';
import { cleanRecipe } from '../plugins/plan-recipe.js';
import { cleanRoute } from '../plugins/plan-route.js';
import { validPoint } from '../game/link-rules.js';

export const PLAN = 'nitc.plan.';
const OPEN = 'nitc.plans.open', SEEN = 'nitc.plans.old';
export const OLD = 'nitc.plans';
const DRAFT = 'nitc.area.draft';
const KEEP_MS = 60 * 86400000; // how long the old store stays after the last change taken from it

// localStorage, asked anew each time: where it is forbidden, only the call throws
export const browserStorage = {
  get length() { return localStorage.length; },
  key: (i) => localStorage.key(i),
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
};

// The names of the plans' portals (plan-names.js) come again with the map: with no room left they go, for what doesn't
export const NAMES = 'nitc.names';
export function writeOver(storage, key, text) {
  try { storage.setItem(key, text); return true; } catch { /* no room, or no storage */ }
  let names = null;
  try { names = storage.getItem(NAMES); if (names !== null) { storage.removeItem(NAMES); storage.setItem(key, text); return true; } } catch { /* nor so */ }
  try { if (names !== null) storage.setItem(NAMES, names); } catch { /* they come again */ }
  return false;
}
// whether so many characters more would fit, without the names
export function roomOver(storage, n) {
  const PROBE = 'nitc.lp.room';
  try { storage.setItem(PROBE, '-'.repeat(Math.max(0, n - (storage.getItem(NAMES)?.length ?? 0)))); storage.removeItem(PROBE); return true; } catch { return false; }
}

const points = (list) => list == null || (Array.isArray(list) && list.every(validPoint));
const LISTS = ['dir', 'step', 'seq', 'live', 'ink', 'calc', 'pin'];
// what the rest of the app takes for granted
const soundNitc = (n) => n == null || (points(n.capture) && LISTS.every((k) => n[k] == null || Array.isArray(n[k])));
const soundArea = (a) => a == null || (typeof a === 'object' && [a.ring, a.base, a.out, ...(Array.isArray(a.rings) ? a.rings : [a.rings])].every(points));
const soundView = (v) => v == null || (validPoint(v) && Number.isFinite(v.zoom));

// A stored text → the plan, brought to the present format, or null: not a plan,
// or one of a later version. Unknown fields stay. damaged(): called if a part of it is
// no good and has been left out
export function readStored(raw, id, damaged = () => {}) {
  let p = null;
  try { p = JSON.parse(raw); } catch { /* broken */ }
  if (!p || p.id !== id || !Number.isInteger(p.v) || p.v > VERSION || !Array.isArray(p.shapes)) return null;
  if (!p.shapes.every((s) => validShape(s) && soundNitc(s.nitc)) || !soundArea(p.area) || !soundView(p.view)) {
    damaged();
    p.shapes = p.shapes.filter(validShape).map((s) => (soundNitc(s.nitc) ? s : { ...s, nitc: cleanNitc(s) }));
    if (!soundArea(p.area)) p.area = cleanRecipe(p.area);
    if (!soundView(p.view)) p.view = null;
  }
  const { route: said, ...rest } = p, route = cleanRoute(said);
  return {
    ...rest, type: hasOwn(TYPES, p.type) ? p.type : 'own', name: String(p.name ?? ''), auto: p.auto === true,
    note: String(p.note ?? ''), view: p.view ?? null, area: p.area ?? null, past: Array.isArray(p.past) ? p.past : [], ...(route && { route }),
  };
}

export function createPlanStore({ storage = browserStorage } = {}) {
  const plans = new Map(); // id → the plan as this tab has it
  const texts = new Map(); // id → its text as last seen in the storage
  const unsaved = new Set(); // ids whose last change did not fit
  const damaged = new Set(); // ids whose text in the storage is damaged

  const read = (key) => { try { return storage.getItem(key); } catch { return null; } };
  const write = (key, text) => writeOver(storage, key, text);
  const drop = (key) => { try { storage.removeItem(key); return true; } catch { return false; } };
  const dropOld = () => { drop(DRAFT); return drop(OLD); };
  const forget = (id) => { plans.delete(id); texts.delete(id); unsaved.delete(id); damaged.delete(id); };

  function readSeen() {
    try {
      const o = JSON.parse(storage.getItem(SEEN));
      if (o?.seen && typeof o.seen === 'object') return { at: o.at, seen: o.seen };
    } catch { /* none, or broken: every entry is looked at again */ }
    return { at: null, seen: {} };
  }

  const store = {
    load() {
      plans.clear(); texts.clear(); unsaved.clear(); damaged.clear();
      let ids = [];
      try {
        for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k?.startsWith(PLAN)) ids.push(k.slice(PLAN.length)); }
      } catch { ids = []; }
      ids.forEach(store.take);
    },
    all: () => [...plans.values()],
    get: (id) => plans.get(id) ?? null,
    // a plan this tab has, stored or not yet
    hold(plan) { plans.set(plan.id, plan); },

    // → 'ok'; 'fail': no room or no storage, the plan stays unsaved; 'changed' or
    // 'gone': another tab has written or removed it since, nothing is done.
    // quiet: a write that may be lost (the place on the map); auto: not the player's doing. Neither
    // goes over a damaged text
    put(plan, { quiet = false, auto = false } = {}) {
      const { id } = plan, key = PLAN + id;
      const failed = () => { if (!quiet) unsaved.add(id); return 'fail'; };
      let now;
      try { now = storage.getItem(key); } catch { plans.set(id, plan); return failed(); }
      if (now !== (texts.get(id) ?? null)) return now === null ? 'gone' : 'changed';
      plans.set(id, plan);
      if (damaged.has(id) && (quiet || auto)) return 'ok';
      const text = JSON.stringify(plan);
      if (text !== now && !write(key, text)) return failed();
      texts.set(id, text); unsaved.delete(id); damaged.delete(id);
      return 'ok';
    },
    // the plan as the storage has it now and as it was when last seen here
    versions(id) {
      return { now: readStored(read(PLAN + id), id), seen: readStored(texts.get(id) ?? null, id) };
    },
    // is the storage's text other than the one last seen
    heard: (id) => read(PLAN + id) !== (texts.get(id) ?? null),
    // the storage's text counts as seen, this tab's plan stays
    accept(id) { const now = read(PLAN + id); if (now === null) texts.delete(id); else texts.set(id, now); },
    // the storage's plan in place of this tab's → the plan, or null: gone, or not for us
    take(id) {
      store.accept(id);
      unsaved.delete(id); damaged.delete(id);
      const plan = readStored(texts.get(id) ?? null, id, () => damaged.add(id));
      if (plan) plans.set(id, plan); else plans.delete(id);
      return plan;
    },
    remove(id) {
      // a text we can't read is a later version's plan
      const now = read(PLAN + id);
      if (now === null || readStored(now, id)) drop(PLAN + id);
      forget(id);
    },
    forget,
    get unsaved() { return [...unsaved]; },
    isDamaged: (id) => damaged.has(id),
    openId(id) {
      if (id === undefined) return read(OPEN);
      if (id === read(OPEN)) return id;
      if (id === null) drop(OPEN); else write(OPEN, id);
      return id;
    },

    legacy: {
      raw: () => read(OLD),
      seen: () => readSeen().seen,
      get started() { return read(SEEN) !== null; },
      // plan-legacy.js's at(): the plan under an id, null (free) or false (not readable)
      at(id) { const raw = read(PLAN + id); return raw === null ? null : readStored(raw, id) ?? false; },
      // The plan and the note that its entry is taken, both or neither. Without
      // an entry only the plan (a file). → did it fit
      putPair(plan, oldId, entry, now = Date.now()) {
        const key = plan && PLAN + plan.id, before = plan && read(key);
        if (plan && !write(key, JSON.stringify(plan))) return false;
        if (!entry) return true;
        const { seen } = readSeen();
        if (write(SEEN, JSON.stringify({ at: now, seen: { ...seen, [oldId]: entry } }))) return true;
        if (plan) { if (before === null) drop(key); else write(key, before); }
        return false;
      },
      // the old store with these entries only; none: the key goes
      keepOld(records, active = null) {
        return records.length ? write(OLD, JSON.stringify({ active, plans: records })) : dropOld();
      },
      // The old store goes by itself once nothing has been taken from it for 60
      // days, and only when every plan in it is here
      expire(now = Date.now()) {
        const { at, seen } = readSeen();
        if (!Number.isFinite(at) || now - at <= KEEP_MS || unsaved.size) return false;
        const raw = read(OLD);
        if (raw === null) return false;
        const { records, broken } = readOld(raw);
        if (broken || !records.every((r) => hasOwn(seen, r.id) && seen[r.id][1] === stampOf(r))) return false;
        return dropOld();
      },
    },
  };
  return store;
}
