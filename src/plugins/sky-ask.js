// The questions of «Небо»: each thing in the way of the plan is one, by its own id (the two ends of a link, the three
// corners of a field), not by the portal it falls with: that one the app chooses, and chooses anew when anything
// changes. A question is open till the map shows its cause gone, the player has picked an answer, which the plan
// keeps (plan-route.js), or has pressed «Понятно», which is kept here, on this device: the plan and its version
// stay as they are.
//
// It opens again when something has happened to the thing itself: COMM tells it was made anew, it was away from the map for
// ten minutes, it is in the way of a throw it wasn't in the way of, or the map, not the player, has changed the advice. Of
// one with an answer picked only the first two count. Times are compared with times of the same clock:
// of an event with those of events, of a load with those of loads. No DOM here.
import { bus as appBus } from '../state/bus.js';
import { browserStorage } from '../state/plan-store.js';
import { linkKey, pointSetKey, validPoint } from '../game/link-rules.js';
import { holdOf } from './link-plan.js';
import { hashOf } from './plan-format.js';

const KEY = 'nitc.sky', DAY = 86_400_000;
const PLANS = 20, MARKS = 300; // kept, the old ones go
const WEEK = 7;                // days: not on the map for so long, it isn't remembered
const AWAY_MS = 600_000;       // so long away from the map, it is another one
const EVENTS = 4000;           // the last things made COMM has told of

// ---- what is kept ----
// plan id → {at: when it was last written, marks: {id → [heard, gone, day, advice, throws, how]}}. heard: the time of the
// newest event known at the answer; gone: of the load since which it is away, 0: it isn't; day: the last one it was on
// the map; advice: the portal; throws: those it was in the way of, as short hashes; how: 0 «Понятно», 1 an answer is in the plan,
// 2 the same, but the question is open again
const isMark = (m) => Array.isArray(m) && m.length === 6 && m.slice(0, 3).every((x) => Number.isFinite(x) && x >= 0) && (m[3] === null || typeof m[3] === 'string')
  && Array.isArray(m[4]) && m[4].every((x) => typeof x === 'string') && [0, 1, 2].includes(m[5]);
const isRecord = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export function createSkyMarks({ storage = browserStorage, bus = appBus, now = () => Date.now() } = {}) {
  function all() {
    try { const got = JSON.parse(storage.getItem(KEY) || '{}'); return isRecord(got) ? got : {}; } catch { return {}; }
  }
  const pick = (plans, id) => {
    const p = Object.hasOwn(plans, id) ? plans[id] : null;
    return new Map(isRecord(p) && isRecord(p.marks) ? Object.entries(p.marks).filter(([, m]) => isMark(m)) : []);
  };
  function write(plans) {
    const kept = Object.entries(plans).filter(([, p]) => isRecord(p)).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0)).slice(0, PLANS);
    try { storage.setItem(KEY, JSON.stringify(Object.fromEntries(kept))); return true; } catch { return false; }
  }
  const api = {
    get: (id) => pick(all(), id),
    // The changes of one plan's marks, id → mark or null: it goes. What another tab has written meanwhile stays → whether it did fit
    save(id, changes) {
      const plans = all(), marks = pick(plans, id);
      for (const [key, m] of changes) { marks.delete(key); if (m) marks.set(key, m); }
      if (marks.size) plans[id] = { at: now(), marks: Object.fromEntries([...marks].slice(-MARKS)) }; else delete plans[id];
      return write(plans);
    },
    forget(id) { const plans = all(); if (Object.hasOwn(plans, id)) { delete plans[id]; write(plans); } },
  };
  // a plan that goes on under another id, or a copy of it, takes them along
  bus.on('planForked', ({ from, to }) => { const plans = all(); if (Object.hasOwn(plans, from)) { plans[to] = { ...plans[from], at: now() }; write(plans); } });
  return api;
}
export const skyMarks = createSkyMarks();
export const SKY_KEY = KEY;

// ---- the questions of the open plan ----
const adviceOf = (h) => h.portal?.key ?? h.advice?.key ?? null;
const throwsOf = (h) => h.over.map(hashOf);

export function createAsk({ store = skyMarks } = {}) {
  let planId = null, marks = new Map(), unsaved = new Map(); // marks: id → mark as it is kept; unsaved: the changes not written yet
  let last = null;                       // {now, plan, whole}: the steps looked at before
  let again = new Map();                 // open again → why: 'made', 'back', 'throws' or 'advice'
  let made = new Map(), heard = 0, stirred = false; // link or field → the time COMM saw it made; the newest event of all; stirred: something was, since

  const set = (id, m) => { if (m) marks.set(id, m); else marks.delete(id); unsaved.set(id, m); };
  const flush = () => { if (unsaved.size && store.save(planId, unsaved)) unsaved = new Map(); };
  function read() { marks = store.get(planId); for (const [id, m] of unsaved) if (m) marks.set(id, m); else marks.delete(id); }
  const markOf = (h, at, how) => [heard, 0, Math.floor(at / DAY), adviceOf(h), throwsOf(h), how];
  const isOpen = (h) => { const m = marks.get(h.id); return m ? m[5] === 2 : h.said === undefined; };

  // Whether the map has given the plan more to do since: a hurdle that wasn't there, or a portal of the plan is the
  // other faction's now. What comes while the place is still being looked at was there before
  function changedByMap(was, now, plan) {
    if (!was?.whole || was.plan !== plan) return false;
    if (now.hurdles.some((h) => !was.now.onMap(h.id))) return true;
    const before = new Map(was.now.plan.portals.map((p) => [p.key, holdOf(p, was.now.faction)]));
    return now.plan.portals.some((p) => holdOf(p, now.faction) === 'enemy' && ![null, undefined, 'enemy'].includes(before.get(p.key))); // whose it is was known
  }

  const ask = {
    // Events of COMM: when a thing was made, by the server's clock. The first ones tell of what was before. → whether
    // one is about what has been answered
    hear(events) {
      const first = !heard;
      let ours = false;
      for (const { kind, time, portals = [] } of events) {
        if (!(time > 0)) continue;
        heard = Math.max(heard, time);
        const id = !portals.every(validPoint) ? null : kind === 'link_create' && portals.length === 2 ? linkKey(...portals) : kind === 'field_create' && portals.length === 3 ? pointSetKey(portals) : null;
        if (id && !(made.get(id) >= time)) { made.delete(id); made.set(id, time); stirred = true; ours ||= marks.has(id); if (made.size > EVENTS) made.delete(made.keys().next().value); }
      }
      if (first && heard) for (const [id, m] of marks) if (!m[0]) set(id, [heard, ...m.slice(1)]);
      flush();
      return ours && !first;
    },
    // The steps of now. plan: the drawing and its route as text; data: the map they are counted from; at: the time of the
    // last load; whole: all the links of the plan's place have been seen. → whether an answered question is open again
    update({ id, now, plan, data, at, whole = true }) {
      if (id !== planId) { flush(); planId = id; unsaved = new Map(); again = new Map(); last = null; read(); }
      if (last?.now === now && last.whole === whole && !stirred) return false;
      if (!now.faction) return false; // nothing is advised yet
      stirred = false;
      const byMap = changedByMap(last, now, plan), said = new Map(last?.now.hurdles.map((h) => [h.id, h.said]) ?? []), day = Math.floor(at / DAY);
      const hurdles = new Map(now.hurdles.map((h) => [h.id, h])), was = again.size;
      let news = false;
      const open = (h, why) => { set(h.id, h.said === undefined ? null : [...marks.get(h.id).slice(0, 5), 2]); again.set(h.id, why); news = true; };
      for (const h of now.hurdles) {
        const m = marks.get(h.id);
        if (h.said !== undefined) {
          // an answer picked: told anew it closes a question open again
          if (!m || (m[5] === 2 && said.has(h.id) && said.get(h.id) !== h.said)) { set(h.id, markOf(h, at, m?.[5] === 0 ? 0 : 1)); again.delete(h.id); continue; }
        } else if (m && m[5]) { set(h.id, null); continue; } // taken back: a question as it was
        if (!m || m[5] === 2) continue;
        const since = data?.sinces?.get(h.id) ?? at, away = m[1] && since > m[1] ? since - m[1] : 0;
        if (made.get(h.id) > m[0]) { open(h, 'made'); continue; }
        if (away >= AWAY_MS) { open(h, 'back'); continue; }
        const over = throwsOf(h), advice = adviceOf(h);
        if (h.said === undefined) {
          if (over.some((x) => !m[4].includes(x))) { open(h, 'throws'); continue; }
          if (advice !== m[3] && byMap) { open(h, 'advice'); continue; }
        }
        if (m[1] || m[2] !== day || advice !== m[3] || (h.said !== undefined && over.some((x) => !m[4].includes(x)))) set(h.id, [m[0], 0, day, advice, h.said === undefined ? m[4] : [...new Set([...m[4], ...over])], m[5]]);
      }
      // those that are not in the way now: away from the map, if it was there before the eyes of this tab
      for (const [key, m] of marks) {
        if (hurdles.has(key)) continue;
        if (now.onMap(key)) { if (m[1] || m[2] !== day) set(key, [m[0], 0, day, ...m.slice(3)]); }
        else if (day - m[2] > WEEK) set(key, null);
        else if (!m[1] && last?.now.onMap(key)) set(key, [m[0], at, ...m.slice(2)]);
      }
      for (const key of [...again.keys()]) if (!hurdles.has(key)) again.delete(key);
      last = { now, plan, whole };
      flush();
      return news || again.size > was;
    },
    // «Понятно» about these hurdles
    accept(hurdles, at) {
      for (const h of hurdles) { set(h.id, markOf(h, at, h.said === undefined ? 0 : 1)); again.delete(h.id); }
      flush();
    },
    // another tab has written: → whether anything has changed
    sync() {
      const was = JSON.stringify([...marks].sort());
      if (planId != null) read();
      for (const [id, m] of marks) if (m[5] !== 2) again.delete(id);
      return JSON.stringify([...marks].sort()) !== was;
    },
    isOpen, why: (h) => again.get(h.id) ?? null,
    // how many wait for an answer
    count: (now) => now.hurdles.filter(isOpen).length,
  };
  return ask;
}
