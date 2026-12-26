// The questions of «Небо»: each thing in the way of the plan is one, by its own id (the two ends of a link, the three
// corners of a field), not by the portal it falls with: that one the app chooses, and chooses anew when anything
// changes. A question is open till the map shows its cause gone, the player has picked an answer, which the plan
// keeps (plan-route.js), or has pressed «Понятно», which is kept here, on this device: the plan and its version
// stay as they are. With «Планировать снос» the calculation of the plan has answered for those of the other factions it has seen: they
// are marked as by «Понятно» from the start, see seenOf() in plan-recipe.js. One of the player's own faction is left standing with that («Оставить»), and has no question
// while it falls with the virus picked for another, nor while the order goes round it («Обойти»).
//
// It opens again when something has happened to the thing itself: it is of another faction, COMM tells it was made anew, it was away from the map for
// ten minutes, it is in the way of a throw it wasn't in the way of, or the map, not the player, has changed the advice. Of
// one with an answer picked only the first three count; of one the calculation has answered for, which portal it falls with is the app's
// own choice. Times are compared with times of the same clock:
// of an event with those of events, of a load with those of loads. No DOM here.
//
// COMM is read for the place on screen alone, so what it tells first of a link that stands may be long past: that is when
// the link was thrown, and no news. News is a later throw than the one known, or one after the link was gone.
import { hasOwn } from '../compat.js';
import { bus as appBus } from '../state/bus.js';
import { browserStorage } from '../state/plan-store.js';
import { coordKey, linkKey, pointSetKey, validPoint } from '../game/link-rules.js';
import { holdOf } from './link-plan.js';
import { hashOf } from './plan-format.js';
import { cleanStood } from './sky-news.js';

const KEY = 'nitc.sky', DAY = 86_400_000;
const PLANS = 20, MARKS = 300; // kept, the old ones go
const WEEK = 7;                // days: not on the map for so long, it isn't remembered
const AWAY_MS = 600_000;       // so long away from the map, it is another one
const EVENTS = 4000;           // the last things made COMM has told of

// ---- what is kept ----
// plan id → {at: when it was last written, stood: what stood when the plan was last watched, see sky-news.js, calc: [the calculation
// that has answered, …the hashes of the hurdles its answer is used up for], marks: {id → [made, gone, day, advice, throws, how, at, side, why]}}. made: when it was thrown,
// as COMM told, 0: it hasn't; gone: the load since which it is away, less than 0: it was away and is back, with nothing heard of
// it, 0: neither; day: the last one it was on the map; advice: the portal; throws: those it was in the way of, as
// short hashes; how: 0 «Понятно», 1 an answer is in the plan, 2 the same, but the question is open again,
// 3 «Понятно», and it is open again; at: the answer; side: whose it was then, see sideOf(); why: it is open again, see ask.why(), or 'plan': the calculation's answer. Both null:
// not known, a mark of before they were kept
const MADE = 0, GONE = 1, DAY_OF = 2, ADVICE = 3, THROWS = 4, HOW = 5, AT = 6, SIDE = 7, WHY = 8;
const isMark = (m) => Array.isArray(m) && m.length >= 7 && m.length <= 9 && [SIDE, WHY].every((i) => m[i] == null || typeof m[i] === 'string') && [MADE, GONE, DAY_OF, AT].every((i) => Number.isFinite(m[i]) && (i === GONE || m[i] >= 0)) && (m[ADVICE] === null || typeof m[ADVICE] === 'string')
  && Array.isArray(m[THROWS]) && m[THROWS].every((x) => typeof x === 'string') && [0, 1, 2, 3].includes(m[HOW]);
const isCalc = (x) => Array.isArray(x) && x.length > 0 && x.every((h) => typeof h === 'string');
const isRecord = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export function createSkyMarks({ storage = browserStorage, bus = appBus, now = () => Date.now() } = {}) {
  function all() {
    try { const got = JSON.parse(storage.getItem(KEY) || '{}'); return isRecord(got) ? got : {}; } catch { return {}; }
  }
  const pick = (plans, id) => {
    const p = hasOwn(plans, id) ? plans[id] : null;
    return new Map(isRecord(p) && isRecord(p.marks) ? Object.entries(p.marks).filter(([, m]) => isMark(m)).map(([key, m]) => [key, [...m, null, null].slice(0, WHY + 1)]) : []);
  };
  function write(plans) {
    const kept = Object.entries(plans).filter(([, p]) => isRecord(p)).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0)).slice(0, PLANS);
    try { storage.setItem(KEY, JSON.stringify(Object.fromEntries(kept))); return true; } catch { return false; }
  }
  const stoodOf = (plans, id) => cleanStood(hasOwn(plans, id) && isRecord(plans[id]) ? plans[id].stood : null);
  const calcOf = (plans, id) => (Object.keys(plans).includes(id) && isRecord(plans[id]) && isCalc(plans[id].calc) ? plans[id].calc : null);
  // all of a plan, or nothing of it
  const write1 = (plans, id, marks, stood, calc) => { if (marks.size || stood || calc) plans[id] = { at: now(), marks: Object.fromEntries([...marks].slice(-MARKS)), ...(stood && { stood }), ...(calc && { calc }) }; else delete plans[id]; };
  const inMind = new Map();  // what stood, as this page knows it: there may be no room for it
  const unsaved = new Map(); // plan id → the changes there was no room for, id → mark or null
  const calcs = new Map();   // the same of the calculations
  const put = (marks, changes = []) => { for (const [key, m] of changes) { marks.delete(key); if (m) marks.set(key, m); } return marks; };
  const api = {
    get: (id) => put(pick(all(), id), unsaved.get(id)),
    calc: (id) => (calcs.has(id) ? calcs.get(id) : calcOf(all(), id)),
    // The changes of one plan's marks, id → mark or null: it goes; calc: null: none, not said: as it was. What another tab has written
    // meanwhile stays. With no room they hold while the page is open, those of every plan, and are written at the next chance
    save(id, changes = [], calc) {
      if (id != null && calc !== undefined) { calcs.set(id, calc); if (!unsaved.has(id)) unsaved.set(id, new Map()); }
      if (id != null) for (const [key, m] of changes) { if (!unsaved.has(id)) unsaved.set(id, new Map()); unsaved.get(id).set(key, m); }
      if (!unsaved.size) return;
      const plans = all();
      for (const [plan, waits] of unsaved) {
        const marks = put(pick(plans, plan), waits);
        write1(plans, plan, marks, stoodOf(plans, plan), calcs.has(plan) ? calcs.get(plan) : calcOf(plans, plan));
      }
      if (write(plans)) { unsaved.clear(); calcs.clear(); }
    },
    stood(id) { return inMind.get(id) ?? stoodOf(all(), id); },
    setStood(id, stood) { inMind.set(id, stood); const plans = all(); write1(plans, id, pick(plans, id), stood, calcOf(plans, id)); write(plans); },
    forget(id) { unsaved.delete(id); calcs.delete(id); inMind.delete(id); const plans = all(); if (hasOwn(plans, id)) { delete plans[id]; write(plans); } },
  };
  // a plan that goes on under another id, or a copy of it, takes them along
  bus.on('planForked', ({ from, to }) => { api.save(to, api.get(from), api.calc(from) ?? undefined); const stood = api.stood(from); if (stood) api.setStood(to, stood); });
  return api;
}
export const skyMarks = createSkyMarks();
export const SKY_KEY = KEY;

// ---- the questions of the open plan ----
const adviceOf = (h) => h.portal?.key ?? h.advice?.key ?? null;
const throwsOf = (h) => h.over.map(hashOf);
// whose it is, to the player too: one answers otherwise about one's own
const sideOf = (h) => h.faction + (h.mine ? ' mine' : '');

export function createAsk({ store = skyMarks, clock = () => Date.now() } = {}) {
  let planId = null, marks = new Map(), changes = new Map(); // marks: id → mark as it is kept; changes: those of this look
  let last = null;                       // {now, plan, whole, falls: hurdle → fallOf() then}: the steps looked at before
  let stirred = false;                   // COMM has told something since
  // link, field or portal → the time of the newest event: it was made; it fell, or was taken, and all that stood on it with it
  const made = new Map(), fell = new Map();
  let ended = new Map();                 // link or field → the throw COMM told of, that the map has seen the end of
  let calc = null, spent = new Set();    // the calculation that has answered; the hurdles its answer is used up for, as hashes
  let ahead = 0;                         // ms the server's clock is ahead of the device's, at the least

  const set = (id, m) => { if (m) marks.set(id, m); else marks.delete(id); changes.set(id, m); };
  let kept = '';                         // both as they are stored
  const calcNow = () => (calc ? [calc, ...spent] : null);
  const flush = () => { const own = calcNow(), text = JSON.stringify(own); store.save(planId, changes, text === kept ? undefined : own); kept = text; changes = new Map(); };
  const take = (id) => { marks = store.get(id); const own = store.calc(id); calc = own?.[0] ?? null; spent = new Set(own?.slice(1)); kept = JSON.stringify(own); };
  const markOf = (h, at, how) => [throwOf(h), 0, Math.floor(at / DAY), adviceOf(h), throwsOf(h), how, clock(), sideOf(h), null];
  const but = (m, what) => m.map((x, i) => (i in what ? what[i] : x));
  const goesAlong = (h) => h.mine && h.said === undefined && !!h.portal;
  const isOpen = (h) => { const m = marks.get(h.id); return !goesAlong(h) && !h.round && (m ? m[HOW] >= 2 : h.said === undefined); };

  const fallOf = (h) => Math.max(...[h.id, ...h.ends.map((p) => p.key), ...(h.field ? h.ends.map((p, i) => linkKey(p, h.ends[(i + 1) % 3])) : [])].map((key) => fell.get(key) ?? 0));
  // when the one that stands was made, as far as is known: 0, it isn't, what COMM told of was the one before it
  function throwOf(h) { const t = made.get(h.id) ?? 0; return t > Math.max(ended.get(h.id) ?? 0, fallOf(h)) ? t : 0; }
  // Whether the throw COMM tells of is a later one than that answered about
  function madeAnew(h, m) {
    const t = made.get(h.id) ?? 0, fall = fallOf(h);
    if (t <= m[MADE]) return false;
    return m[MADE] > 0 || m[GONE] !== 0 || (fall < t && fall > m[AT] + ahead);
  }

  // Whether the map has given the plan more to do since: a hurdle that wasn't there, or a portal of the plan is the
  // other faction's now. What comes while the place is still being looked at was there before
  function changedByMap(was, now, plan) {
    if (!was?.whole || was.plan !== plan) return false;
    if (now.hurdles.some((h) => !was.now.onMap(h.id))) return true;
    const before = new Map(was.now.plan.portals.map((p) => [p.key, holdOf(p, was.now.faction)]));
    return now.plan.portals.some((p) => holdOf(p, now.faction) === 'enemy' && ![null, undefined, 'enemy'].includes(before.get(p.key))); // whose it is was known
  }

  const ask = {
    // Events of COMM: when a thing was made or fell, by the server's clock → whether one is about what has been answered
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
    // The steps of now. plan: the drawing and its route as text; data: the map they are counted from; at: the time of the
    // last load; whole: all the links of the plan's place have been seen; seen: what its calculation has answered for, see
    // seenOf() in plan-recipe.js. → whether an answered question is open again
    update({ id, now, plan, data, at, whole = true, seen = null }) {
      if (id !== planId) { planId = id; ended = new Map(); last = null; take(id); }
      const asked = seen?.join() ?? '';
      if (last?.now === now && last.whole === whole && last.seen === asked && !stirred) return false;
      if (!now.faction) return false; // nothing is advised yet
      stirred = false;
      const byMap = changedByMap(last, now, plan), said = new Map(last?.now.hurdles.map((h) => [h.id, h.said]) ?? []), day = Math.floor(at / DAY);
      const hurdles = new Map(now.hurdles.map((h) => [h.id, h]));
      let news = false;
      // a calculation of another time answers anew, and what the one before has answered goes
      const fresh = (seen?.[0] ?? null) !== calc, due = new Map(seen?.slice(1).map((s) => s.split(':')).map(([hash, n]) => [hash, +n]) ?? []), since0 = seen ? parseInt(seen[0], 36) : 0, met = new Set();
      if (fresh) {
        calc = seen?.[0] ?? null; spent = new Set();
        for (const [key, m] of marks) if (m[HOW] === 0 && m[WHY] === 'plan') set(key, null);
      }
      // Whether the calculation has answered for this one: it is as it was then. Once it has been asked about again, no more
      function planned(h, m) {
        const hash = hashOf(h.id);
        met.add(hash);
        if (!due.has(hash) || spent.has(hash) || h.mine || h.said !== undefined || !h.portal || (m && !fresh)) return false;
        if (h.over.length > due.get(hash) || throwOf(h) > since0 + ahead) { spent.add(hash); return false; }
        set(h.id, but(markOf(h, at, 0), { [AT]: since0, [WHY]: m && m[HOW] === 0 ? null : 'plan' }));
        return true;
      }
      const open = (h, why) => { if (due.size) spent.add(hashOf(h.id)); set(h.id, but(marks.get(h.id), { [HOW]: h.said === undefined ? 3 : 2, [WHY]: why })); news = true; };
      // the end of a throw, seen by the map alone
      for (const h of last?.now.hurdles ?? []) if (!now.onMap(h.id) && made.has(h.id) && fallOf(h) === last.falls.get(h.id)) ended.set(h.id, made.get(h.id));
      for (const h of now.hurdles) {
        let m = marks.get(h.id);
        if (h.said === undefined && m && [1, 2].includes(m[HOW])) { set(h.id, null); m = undefined; } // taken back: a question as it was
        if (due.size && planned(h, m)) continue;
        if (h.said !== undefined) {
          // an answer picked: told anew it closes a question open again
          if (!m || m[HOW] === 3 || (m[HOW] === 2 && said.has(h.id) && said.get(h.id) !== h.said)) { set(h.id, markOf(h, at, 1)); continue; }
        }
        if (!m || m[HOW] >= 2) continue;
        const since = data?.sinces?.get(h.id) ?? at, away = m[GONE] > 0 && since > m[GONE] ? since - m[GONE] : 0;
        if (m[SIDE] !== null && m[SIDE] !== sideOf(h)) { open(h, 'side'); continue; }
        if (madeAnew(h, m)) { open(h, 'made'); continue; }
        if (away >= AWAY_MS) { open(h, 'back'); continue; }
        const over = throwsOf(h), advice = adviceOf(h);
        if (h.said === undefined) {
          if (over.some((x) => !m[THROWS].includes(x))) { open(h, 'throws'); continue; }
          if (advice !== m[ADVICE] && byMap && !h.kept && m[WHY] !== 'plan') { open(h, 'advice'); continue; }
        }
        const next = but(m, { [MADE]: Math.max(m[MADE], throwOf(h)), [GONE]: -Math.abs(m[GONE]) || 0, [DAY_OF]: day, [ADVICE]: advice, [THROWS]: h.said === undefined ? m[THROWS] : [...new Set([...m[THROWS], ...over])], [SIDE]: sideOf(h) });
        if (JSON.stringify(next) !== JSON.stringify(m)) set(h.id, next);
      }
      // those that are not in the way now: away from the map, if it was there before the eyes of this tab
      for (const [key, m] of marks) {
        if (hurdles.has(key)) continue;
        if (now.onMap(key)) { if (m[GONE] > 0 || m[DAY_OF] !== day) set(key, but(m, { [GONE]: -Math.abs(m[GONE]), [DAY_OF]: day })); }
        else if (whole && day - m[DAY_OF] > WEEK) { if (due.size) spent.add(hashOf(key)); set(key, null); }
        else if (m[GONE] <= 0 && last?.now.onMap(key)) set(key, m[HOW] === 3 ? null : but(m, { [GONE]: at })); // no answer is left to be remembered
      }
      // not in the way at all: what comes to be there is another one
      if (whole && due.size) { for (const key of marks.keys()) met.add(hashOf(key)); for (const hash of due.keys()) if (!met.has(hash)) spent.add(hash); }
      last = { now, plan, whole, seen: asked, falls: new Map(now.hurdles.map((h) => [h.id, fallOf(h)])) };
      flush();
      return news;
    },
    // «Понятно» about these hurdles, or «Оставить»; leave: the answer the plan has is about to be taken out of it
    accept(hurdles, at, { leave = false } = {}) {
      for (const h of hurdles) { set(h.id, markOf(h, at, leave || h.said === undefined ? 0 : 1)); }
      flush();
    },
    // another tab has written: → whether anything has changed
    sync() {
      const was = JSON.stringify([...marks].sort());
      if (planId != null) take(planId);
      return JSON.stringify([...marks].sort()) !== was;
    },
    isOpen,
    // Why a question is open again: 'side', 'made', 'back', 'throws' or 'advice', null: it isn't, or it isn't known. Whose the
    // thing is tells for itself, so it does of an old mark too, and not once it is as it was
    why(h) {
      const m = marks.get(h.id);
      if (!m || m[HOW] < 2) return null;
      return m[SIDE] !== null && m[SIDE] !== sideOf(h) ? 'side' : m[WHY] === 'side' ? null : m[WHY];
    },
    // a link or a field of the player's own faction that is to stay, by the player's word
    isKept: (h) => h.mine && h.said === undefined && !h.portal && !isOpen(h),
    // The ids of all that is to stay so in the plan, for planSteps(): sorted, whether they are in the way now or not
    kept: (id) => [...(id === planId ? marks : store.get(id))].filter(([, m]) => m[HOW] === 0 && (m[SIDE] === null || m[SIDE].endsWith(' mine'))).map(([key]) => key).sort(),
    // how many wait for an answer
    count: (now) => now.hurdles.filter(isOpen).length,
  };
  return ask;
}
