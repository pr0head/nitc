// What is new for «Небо»: which of the things in the way of the plan have come since the plan was first looked at. «Небо» only
// watches: what to do about a thing is decided at «Земля», and nothing here is an answer to it but «Оставить» about a link of the
// player's own, which is given there and kept here, on this device: the plan and its version stay as they are.
//
// Each thing goes by its own id (the two ends of a link, the three corners of a field), not by the portal it falls with: that
// one the app chooses, and chooses anew when anything changes. What there is at the first look at all of the plan's place is
// known, and nothing is said of it; so it is after a change of the plan. A calculation has had its own look: what of the other
// faction it hasn't seen (seenOf() in plan-recipe.js) has come after it. New is what comes later, and what is known already when it is of another
// faction, COMM tells it was made anew, or it was away from the map for ten minutes, till «Понятно». A field whose own link is in the way too is no
// news besides that link, nor is one of the player's own that falls with the virus picked for another or that the order goes round. Times are
// compared with times of the same clock: of an event with those of events, of a load with those of loads. No DOM here.
//
// COMM is read for the place on screen alone, so what it tells first of a link that stands may be long past: that is when
// the link was thrown, and no news. News is a later throw than the one known, or one after the link was gone.
import { hasOwn } from '../compat.js';
import { bus as appBus } from '../state/bus.js';
import { browserStorage, writeOver } from '../state/plan-store.js';
import { coordKey, linkKey, pointSetKey, validPoint } from '../game/link-rules.js';
import { hashOf } from './plan-format.js';
import { SEEN_MAX } from './plan-recipe.js';
import { cleanStood } from './sky-news.js';

const KEY = 'nitc.sky', DAY = 86_400_000;
const PLANS = 20, MARKS = 300; // kept, the old ones go
const WEEK = 7;                // days: not on the map for so long, it isn't remembered
const AWAY_MS = 600_000;       // so long away from the map, it is another one
const EVENTS = 4000;           // the last things made COMM has told of

// ---- what is kept ----
// plan id → {at: when it was last written, stood: what stood when the plan was last watched, see sky-news.js, base: the drawing and the
// calculation all of whose place has been looked at, see baseOf(), marks: {id → [made, gone, day, how, at, side, why]}}. made: when it was thrown,
// as COMM told, 0: it hasn't; gone: the load since which it is away, less than 0: it was away and is back, with nothing heard of
// it, 0: neither; day: the last one it was on the map; how: see below; at: when it was marked; side: whose it was then, see sideOf(); why: a known one is new again, see ask.why()
const MADE = 0, GONE = 1, DAY_OF = 2, HOW = 3, AT = 4, SIDE = 5, WHY = 6;
const KNOWN = 0, LEFT = 1, NEW = 2; // LEFT: one of the player's own that is to stay
const isMark = (m) => Array.isArray(m) && m.length === 7 && typeof m[SIDE] === 'string' && (m[WHY] === null || typeof m[WHY] === 'string') && [MADE, GONE, DAY_OF, AT].every((i) => Number.isFinite(m[i]) && (i === GONE || m[i] >= 0)) && [KNOWN, LEFT, NEW].includes(m[HOW]);
const isBase = (x) => typeof x === 'string' && x.length > 0 && x.length <= 80;
const isRecord = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export function createSkyMarks({ storage = browserStorage, bus = appBus, now = () => Date.now() } = {}) {
  function all() {
    try { const got = JSON.parse(storage.getItem(KEY) || '{}'); return isRecord(got) ? got : {}; } catch { return {}; }
  }
  const pick = (plans, id) => {
    const p = hasOwn(plans, id) ? plans[id] : null;
    return new Map(isRecord(p) && isRecord(p.marks) ? Object.entries(p.marks).filter(([, m]) => isMark(m)) : []);
  };
  function write(plans) {
    const kept = Object.entries(plans).filter(([, p]) => isRecord(p)).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0)).slice(0, PLANS);
    return writeOver(storage, KEY, JSON.stringify(Object.fromEntries(kept)));
  }
  const stoodOf = (plans, id) => cleanStood(hasOwn(plans, id) && isRecord(plans[id]) ? plans[id].stood : null);
  const baseIn = (plans, id) => (hasOwn(plans, id) && isRecord(plans[id]) && isBase(plans[id].base) ? plans[id].base : null);
  // all of a plan, or nothing of it
  // with more marks than there is room for the first look is to be had again: those left out aren't new
  const write1 = (plans, id, marks, stood, base) => { if (marks.size || stood || base) plans[id] = { at: now(), marks: Object.fromEntries([...marks].slice(-MARKS)), ...(stood && { stood }), ...(base && marks.size <= MARKS && { base }) }; else delete plans[id]; };
  const inMind = new Map();  // what stood, as this page knows it: there may be no room for it
  const unsaved = new Map(); // plan id → the changes there was no room for, id → mark or null
  const bases = new Map();   // the same of the first looks
  const put = (marks, changes = []) => { for (const [key, m] of changes) { marks.delete(key); if (m) marks.set(key, m); } return marks; };
  const api = {
    get: (id) => put(pick(all(), id), unsaved.get(id)),
    base: (id) => (bases.has(id) ? bases.get(id) : baseIn(all(), id)),
    // The changes of one plan's marks, id → mark or null: it goes; base: null: none, not said: as it was. What another tab has written
    // meanwhile stays. With no room they hold while the page is open, those of every plan, and are written at the next chance
    save(id, changes = [], base) {
      if (id != null && base !== undefined) { bases.set(id, base); if (!unsaved.has(id)) unsaved.set(id, new Map()); }
      if (id != null) for (const [key, m] of changes) { if (!unsaved.has(id)) unsaved.set(id, new Map()); unsaved.get(id).set(key, m); }
      if (!unsaved.size) return;
      const plans = all();
      for (const [plan, waits] of unsaved) {
        const marks = put(pick(plans, plan), waits);
        write1(plans, plan, marks, stoodOf(plans, plan), bases.has(plan) ? bases.get(plan) : baseIn(plans, plan));
      }
      if (write(plans)) { unsaved.clear(); bases.clear(); }
    },
    stood(id) { return inMind.get(id) ?? stoodOf(all(), id); },
    setStood(id, stood) { inMind.set(id, stood); const plans = all(); write1(plans, id, pick(plans, id), stood, baseIn(plans, id)); write(plans); },
    forget(id) { unsaved.delete(id); bases.delete(id); inMind.delete(id); const plans = all(); if (hasOwn(plans, id)) { delete plans[id]; write(plans); } },
  };
  // a plan that goes on under another id, or a copy of it, takes them along
  bus.on('planForked', ({ from, to }) => { api.save(to, api.get(from), api.base(from) ?? undefined); const stood = api.stood(from); if (stood) api.setStood(to, stood); });
  return api;
}
export const skyMarks = createSkyMarks();
export const SKY_KEY = KEY;

// ---- of the open plan ----
// whose it is, to the player too: about one's own something else is to be decided
const sideOf = (h) => h.faction + (h.mine ? ' mine' : '');
// the links of the plan and the calculation it is of
const baseOf = (now, seen) => `${hashOf([...now.plan.links, ...now.plan.skipped].map((e) => e.id).sort().join())}@${seen?.[0] ?? ''}`;
const edgesOf = (h) => h.ends.map((p, i) => linkKey(p, h.ends[(i + 1) % 3]));
// Without the fields one of whose links is in the way as well: with that link they fall
export function plainOf(hurdles) {
  const links = new Set(hurdles.filter((h) => !h.field).map((h) => h.id));
  return hurdles.filter((h) => !h.field || !edgesOf(h).some((key) => links.has(key)));
}

export function createAsk({ store = skyMarks, clock = () => Date.now() } = {}) {
  let planId = null, marks = new Map(), changes = new Map(); // marks: id → mark as it is kept; changes: those of this look
  let last = null;                       // {now, whole, key, falls: hurdle → fallOf() then, said}: the steps looked at before
  let stirred = false;                   // COMM has told something since
  // link, field or portal → the time of the newest event: it was made; it fell, or was taken, and all that stood on it with it
  const made = new Map(), fell = new Map();
  let ended = new Map();                 // link or field → the throw COMM told of, that the map has seen the end of
  let base = null, kept = null;          // see baseOf(): all of its place has been looked at; as it is stored
  let looking = null, begun = 0;         // the one that is being looked at, since when
  let plain = new Set();                 // the hurdles of now that are told of, see plainOf()
  let ahead = 0;                         // ms the server's clock is ahead of the device's, at the least

  const set = (id, m) => { if (m) marks.set(id, m); else marks.delete(id); changes.set(id, m); };
  const flush = () => { store.save(planId, changes, base === kept ? undefined : base); kept = base; changes = new Map(); };
  const take = (id) => { marks = store.get(id); base = kept = store.base(id); };
  const markOf = (h, at, how, why = null) => [throwOf(h), 0, Math.floor(at / DAY), how, clock(), sideOf(h), why];
  const but = (m, what) => m.map((x, i) => (i in what ? what[i] : x));
  const goesAlong = (h) => h.mine && h.said === undefined && !!h.portal;
  const isNew = (h) => marks.get(h.id)?.[HOW] === NEW && plain.has(h.id) && !goesAlong(h) && !h.round;

  const fallOf = (h) => Math.max(...[h.id, ...h.ends.map((p) => p.key), ...(h.field ? edgesOf(h) : [])].map((key) => fell.get(key) ?? 0));
  // when the one that stands was made, as far as is known: 0, it isn't, what COMM told of was the one before it
  function throwOf(h) { const t = made.get(h.id) ?? 0; return t > Math.max(ended.get(h.id) ?? 0, fallOf(h)) ? t : 0; }
  // Whether the throw COMM tells of is a later one than that known
  function madeAnew(h, m) {
    const t = made.get(h.id) ?? 0, fall = fallOf(h);
    if (t <= m[MADE]) return false;
    return m[MADE] > 0 || m[GONE] !== 0 || (fall < t && fall > m[AT] + ahead);
  }

  const ask = {
    // Events of COMM: when a thing was made or fell, by the server's clock → whether one is about what is known
    hear(events) {
      let ours = false;
      for (const { kind, time, portals = [] } of events) {
        if (!(time > 0) || !portals.length || !portals.every(validPoint)) continue;
        ahead = Math.max(ahead, time - clock());
        const what = kind.slice(kind.indexOf('_') + 1), into = what === 'create' ? made : fell;
        const id = kind.startsWith('link_') && portals.length === 2 ? linkKey(...portals) : kind.startsWith('field_') && portals.length === 3 ? pointSetKey(portals) : ['capture', 'neutralize'].includes(kind) ? coordKey(portals[0]) : null;
        if (!id || into.get(id) >= time) continue;
        into.delete(id); into.set(id, time); stirred = true; ours ||= marks.has(id);
        if (into.size > EVENTS) into.delete(into.keys().next().value);
      }
      return ours;
    },
    // The steps of now. data: the map they are counted from; at: the time of the last load; whole: all the links of the plan's
    // place have been seen; seen: what its calculation has seen, see seenOf() in plan-recipe.js. → whether a known one is new again
    update({ id, now, data, at, whole = true, seen = null }) {
      if (id !== planId) { planId = id; ended = new Map(); last = looking = null; take(id); }
      const key = baseOf(now, seen);
      if (last?.now === now && last.whole === whole && last.key === key && !stirred) return false;
      if (!now.faction) return false; // whose the links are isn't known
      stirred = false;
      if (key !== looking) { looking = key; begun = clock(); }
      const first = base !== key, had = last?.said ?? new Map(), day = Math.floor(at / DAY), hurdles = new Map(now.hurdles.map((h) => [h.id, h]));
      const due = first && seen ? new Set(seen.slice(1).map((s) => s.split(':')[0])) : null, since = due ? parseInt(seen[0], 36) : begun;
      const inDue = (h) => !!due?.has(hashOf(h.id)) && throwOf(h) <= since + ahead;
      // of one there is no mark of
      const isFresh = (h) => (!first || throwOf(h) > since + ahead || (!!due && due.size < SEEN_MAX && !h.mine && !!h.portal && !inDue(h) && !last?.now.onMap(h.id)));
      let news = false;
      const again = (h, why) => { set(h.id, but(marks.get(h.id), { [HOW]: NEW, [AT]: clock(), [SIDE]: sideOf(h), [WHY]: why })); news = true; };
      // the end of a throw, seen by the map alone
      for (const h of last?.now.hurdles ?? []) if (!now.onMap(h.id) && made.has(h.id) && fallOf(h) === last.falls.get(h.id)) ended.set(h.id, made.get(h.id));
      for (const h of now.hurdles) {
        const m = marks.get(h.id);
        if (!m) { set(h.id, markOf(h, at, isFresh(h) ? NEW : KNOWN)); continue; }
        // the calculation after it has seen it, or the player has decided about it
        if (m[HOW] === NEW && ((m[AT] < since && inDue(h)) || (had.has(h.id) && had.get(h.id) !== h.said))) { set(h.id, markOf(h, at, KNOWN)); continue; }
        const from = data?.sinces?.get(h.id) ?? at, away = m[GONE] > 0 && from > m[GONE] ? from - m[GONE] : 0;
        if (m[SIDE] !== sideOf(h)) { again(h, 'side'); continue; }
        if (m[HOW] !== NEW) {
          if (madeAnew(h, m)) { again(h, 'made'); continue; }
          if (away >= AWAY_MS) { again(h, 'back'); continue; }
        }
        const next = but(m, { [MADE]: Math.max(m[MADE], throwOf(h)), [GONE]: -Math.abs(m[GONE]) || 0, [DAY_OF]: day });
        if (next.some((x, i) => x !== m[i])) set(h.id, next);
      }
      // those that are not in the way now: away from the map, if it was there before the eyes of this tab
      for (const [id, m] of marks) {
        if (hurdles.has(id)) continue;
        if (now.onMap(id)) { if (m[GONE] > 0 || m[DAY_OF] !== day) set(id, but(m, { [GONE]: -Math.abs(m[GONE]) || 0, [DAY_OF]: day })); }
        else if (whole && day - m[DAY_OF] > WEEK) set(id, null);
        else if (m[GONE] <= 0 && last?.now.onMap(id)) set(id, m[HOW] === NEW ? null : but(m, { [GONE]: at })); // back it is as new as before
      }
      if (whole) base = key;
      plain = new Set(plainOf(now.hurdles).map((h) => h.id));
      last = { now, whole, key, falls: new Map(now.hurdles.map((h) => [h.id, fallOf(h)])), said: new Map(now.hurdles.map((h) => [h.id, h.said])) };
      flush();
      return news;
    },
    // «Понятно» about these hurdles; leave: «Оставить» at «Земля» and in the linking
    accept(hurdles, at, { leave = false } = {}) {
      for (const h of hurdles) set(h.id, markOf(h, at, leave && h.mine ? LEFT : KNOWN));
      flush();
    },
    // another tab has written: → whether anything has changed
    sync() {
      const was = JSON.stringify([...marks].sort());
      if (planId != null) take(planId);
      return JSON.stringify([...marks].sort()) !== was;
    },
    isNew,
    // Why a known one is new again: 'side', 'made' or 'back', null: it isn't, or it is new altogether
    why(h) { const m = marks.get(h.id); return m?.[HOW] === NEW ? m[WHY] : null; },
    // a link or a field of the player's own faction that is to stay: by the player's word, or the order goes round it
    // A field goes by its own links, see sides in plan-steps.js
    isKept: (h) => h.mine && h.said === undefined && !h.portal && (h.sides ? !h.others && h.sides.every((id) => ask.isKept(last.now.hurdles.find((x) => x.id === id))) : !!h.round || marks.get(h.id)?.[HOW] === LEFT),
    // The ids of all that is to stay so in the plan, for planSteps(): sorted, whether they are in the way now or not
    kept: (id) => [...(id === planId ? marks : store.get(id))].filter(([, m]) => m[HOW] === LEFT && m[SIDE].endsWith(' mine')).map(([key]) => key).sort(),
    // how many are new
    count: (now) => now.hurdles.filter(isNew).length,
  };
  return ask;
}
