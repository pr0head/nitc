// A long linking at random on a random war (random-plans.js): the player plays the steps, marks
// ahead of the map or by mistake, corrects the plan and takes corrections back, goes to
// another plan and back, resets the progress, reloads the page, has a second tab open, which may
// hear of a write before the next one is made, late or never; the storage is full at times; the others throw links and
// fields across the plan, take portals, cut links; the map answers in part, from afar or cut.
//
// Told in `stat` is what must not be: a mark lost of a link that stands, a fallen link still
// marked after a whole load, a price that isn't what the press brought, a step that can't be left.
// An error of the calculation is thrown as it is.
import { planSteps, taskText } from '../../src/plugins/plan-steps.js';
import { createSight } from '../../src/plugins/plan-sight.js';
import { createWalk } from '../../src/plugins/link-walk.js';
import { coordKey, fieldTest, linkKey } from '../../src/game/link-rules.js';
import { arcsCross, distanceM, greatArc } from '../../src/map/geo.js';
import { closedBy, freeLinks, randomWar, rng } from './random-plans.js';
import { createStorage } from './storage.js';
import { createBus } from './tabs.js';
import { createKeeper } from '../../src/plugins/walk-keeper.js';
import { createPlanMarks } from '../../src/state/plan-marks.js';
import * as W from '../../src/plugins/plan-ways.js';
import * as E from '../../src/plugins/plan-edits.js';
import { planProblems } from '../../src/plugins/plan-problems.js';
import * as words from '../../src/plugins/run-words.js';

const arc = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);
const sidesOf = (v) => v.map((p, i) => linkKey(p, v[(i + 1) % v.length]));
const LATE_MS = 31_000;
const DECK = ['load', 'load', 'load', 'load', 'comm', 'comm', 'play', 'play', 'play', 'play', 'mark', 'mark', 'mark', 'go', 'enemy', 'enemy', 'take', 'cut',
  'correct', 'correct', 'correct', 'reload', 'swap', 'stock', 'answer', 'answer', 'draw', 'older', 'reset', 'full', 'back'];

export function playLong(seed, stat = {}) {
  const r = rng(seed), war = randomWar(r), bump = (what) => { stat[what] = (stat[what] ?? 0) + 1; };
  const wrong = (what) => { (stat.wrong ??= []).push(`seed ${seed}: ${what}`); };

  // ---- the world ----
  const land = new Map([...war.portals, ...war.camp].map((p) => [coordKey(p), { ...p }])), at = (p) => land.get(coordKey(p));
  let links = [...war.up.map(([a, b]) => ({ a, b, faction: 'res' })), ...war.enemy.map(([a, b]) => ({ a, b, faction: 'enl' }))].map((l) => ({ ...l, id: linkKey(l.a, l.b) }));
  let fields = [...war.input.data.fields.filter((f) => f.faction !== 'res'), ...war.stood.map((v, i) => ({ id: 'o' + i, faction: 'res', v }))];
  const bag = war.keys && new Map(war.keys), events = [];
  let clock = 1_000_000_000;
  const plan = { shapes: war.input.shapes, route: null }, other = { shapes: randomWar(rng(seed + 5e6)).input.shapes, route: null };
  const planIds = () => new Set(plan.shapes.flatMap((s) => (s.type === 'polygon' ? sidesOf(s.latLngs) : sidesOf(s.latLngs).slice(0, -1))));
  const tell = (kind, faction, portals) => events.push({ kind, faction, portals: portals.map((p) => ({ ...p })), time: clock });
  function falls(key) {
    links = links.filter((l) => !l.id.split('|').includes(key));
    fields = fields.filter((f) => !f.v.some((p) => coordKey(p) === key));
  }
  const canThrow = (a, b) => {
    const p = at(a), q = at(b);
    return p && q && p.faction === q.faction && p.faction !== 'neu' && p.resoCount === 8 && q.resoCount === 8 &&
      !links.some((l) => l.id === linkKey(a, b) || arcsCross(arc(a, b), arc(l.a, l.b))) && !fields.some((f) => fieldTest(f.v)(p));
  };
  function thrown(a, b) {
    const p = at(a), q = at(b), { faction } = p;
    for (const v of closedBy(links.filter((l) => l.faction === faction).map((l) => [l.a, l.b]), [p, q])) fields.push({ id: `n${clock}-${fields.length}`, faction, v });
    links.push({ a: p, b: q, id: linkKey(p, q), faction, born: ++clock });
    tell('link_create', faction, [p, q]);
  }
  function act(s, t) {
    const key = coordKey(s.portal), p = land.get(key);
    if (!p) return;
    if (t.kind === 'keys') { bag?.set(p.id, (bag.get(p.id) ?? 0) + t.count); return; }
    if (t.kind === 'raze') { if (p.faction === 'enl') { falls(key); Object.assign(p, { faction: 'neu', level: 0, resoCount: 0 }); tell('neutralize', 'res', [p]); } return; }
    if (t.kind === 'virus') { if (p.faction === 'res') { falls(key); p.faction = 'enl'; } return; }
    if (t.capture && p.faction !== 'res') { falls(key); Object.assign(p, { faction: 'res', level: 1, resoCount: 1 }); tell('capture', 'res', [p]); }
    if (t.deploy && p.faction === 'res') Object.assign(p, { level: 8, resoCount: 8 });
  }
  // a load of the map: all of it, from afar, cut, or a piece; the ends of what it has tell whose they are
  function load(kind) {
    const all = [...land.values()], base = { observedAt: ++clock, bbox: { w: 37, s: 55, e: 39, n: 57 }, lod: { min_link_length_m: 0 }, truncated: {},
      portals: all.map((p) => ({ ...p })), links: links.map((l) => ({ ...l })), fields: fields.map((f) => ({ ...f })) };
    if (kind === 'coarse') Object.assign(base, { lod: { min_link_length_m: 600 }, portals: [], links: base.links.filter((l) => distanceM([l.a.lat, l.a.lng], [l.b.lat, l.b.lng]) > 600) });
    if (kind === 'cut') Object.assign(base, { truncated: { links: true, fields: r.chance(0.5) }, links: base.links.filter(() => r.chance(0.6)) });
    if (kind === 'part') {
      const c = r.pick(all), box = { s: c.lat - 0.004, n: c.lat + 0.004, w: c.lng - 0.0068, e: c.lng + 0.0068 };
      const meets = (v) => ['lat', 'lng'].every((k) => Math.max(...v.map((p) => p[k])) >= box[k === 'lat' ? 's' : 'w'] && Math.min(...v.map((p) => p[k])) <= box[k === 'lat' ? 'n' : 'e']);
      Object.assign(base, { bbox: box, portals: base.portals.filter((p) => meets([p])), links: base.links.filter((l) => meets([l.a, l.b])), fields: base.fields.filter((f) => meets(f.v)) });
    }
    const have = new Set(base.portals.map(coordKey)), corners = new Map();
    for (const { v, a, b, faction } of [...base.links, ...base.fields]) for (const p of v ?? [a, b]) if (!have.has(coordKey(p))) corners.set(coordKey(p), { id: p.id, lat: p.lat, lng: p.lng, faction });
    return { ...base, corners: [...corners.values()] };
  }

  // ---- a tab, led as draw-crosses.js and draw-linkrun.js lead it ----
  const disk = createStorage({ lag: true }), timers = new Map();
  let timed = 0, roomy = true, roomAt = 0, resetAt = 0, spared = new Set();
  function openTab() {
    const t = { st: disk.openTab(), spent: [], heard: events.length, busy: false }, { storage } = t.st;
    // the others may be told between two writes, and write themselves
    const after = (fn) => (...args) => { fn(...args); for (const x of tabs) if (x !== t && !x.busy && x.st.way.length && r.chance(0.4)) { hears(x, 1 + r.int(3)); bump('heard between'); } };
    const marks = t.marks = createPlanMarks({ storage: { getItem: storage.getItem, setItem: after(storage.setItem), removeItem: after(storage.removeItem) }, bus: createBus() });
    t.boot = () => {
      Object.assign(t, { sight: createSight(), i: 0, now: null, observed: null, stock: null, spent: [], was: null });
      if (t.keeper) { t.st.arrive(); t.keeper.flush(); clearTimer(t); }
      t.keeper = createKeeper({ now: () => clock, onNews: () => { t.recount(); }, setTimer: (fn, ms) => { timers.set(++timed, { t, fn, at: clock + ms }); return timed; }, clearTimer: (id) => timers.delete(id),
        walk: { get on() { return t.walk.on; }, get owed() { return t.walk.owed; }, get full() { return t.walk.full; }, sync(at) { t.deaf = false; t.st.events.length = 0; return t.walk.sync(at); } } });
      t.walk = createWalk({ owing: () => t.keeper.owing(), load: marks.get, loadTasks: marks.tasks, save: marks.save, loadHold: marks.hold, saveHold: marks.saveHold, team: () => 'res' });
    };
    t.follow = (id) => { t.id = id; t.walk.stop(); t.walk.start(id, (id === 'a' ? plan : other).shapes, clock, (id === 'a' ? plan : other).route); t.i = 0; t.now = null; };
    const count = ({ shapes, route }) => {
      const taken = (id) => t.spent.filter(([, ids]) => ids.includes(id)).length;
      t.input = { shapes, route, thrown: [...t.walk.thrown], tasks: t.walk.tasks, hold: t.walk.hold, faction: 'res', data: t.sight.world(),
        stock: t.stock ? (id) => Math.max(0, (t.stock.of.get(id) ?? 0) - taken(id)) : undefined };
      return planSteps(t.input);
    };
    t.recount = (left = null) => {
      const p = t.id === 'a' ? plan : other;
      t.sight.watch(t.id, p.shapes);
      if (t.observed) { t.sight.take(t.observed); t.walk.seeMap(t.observed); }
      t.walk.know(t.sight.world(), t.sight.seenAt);
      t.spent.push(...t.walk.spent());
      t.now = count(p);
      let k = 0;
      for (; k < 5 && t.walk.settle(t.now, { stockAt: t.stock && !t.spent.length ? t.stock.from : null, at: clock }); k++) t.now = count(p);
      if (k === 5) wrong('the marks never settle');
      t.walk.changed();
      t.walk.holdOn(t.now.plan.links, (e) => e.a.resos != null && e.b.resos != null, t.now.ends);
      t.i = t.walk.choose(t.now.steps, false, left);
      if (t.now.steps.length) { t.walk.show(t.now.steps, t.i); read(t); }
    };
    t.boot(); t.follow('a');
    return t;
  }
  // all that the panels say of it
  function read({ now, i, sight, walk }) {
    if (!now.steps[i]) throw new Error(`no step ${i} of ${now.steps.length}`);
    planProblems({ now, data: sight.world(), level: 8, card: () => null, stock: null, items: null, self: 0 });
    for (const s of now.steps) {
      now.before(s);
      for (const t of s.tasks) { taskText(t); words.jobWords(t, now, 'ADA', walk.refused(t.key)); }
      for (const e of s.links) words.throwWords(e, now, walk.thrown.has(e.id), walk.tasks.get(e.id)?.state);
    }
  }
  const clearTimer = (t) => { for (const [id, x] of timers) if (x.t === t) timers.delete(id); };
  // the timers whose time has come
  function tick() {
    for (const [id, { t, fn, at }] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (at <= clock && timers.delete(id)) { t.st.arrive(); fn(); bump('by the timer'); }
    for (const t of tabs) {
      if (!t.walk.owed) t.owedAt = 0; else t.owedAt ||= clock;
      if (t.owedAt && roomy && clock > Math.max(t.owedAt, roomAt) + (t.walk.full ? 31_000 : 1500)) wrong('marks wait to be written for ever');
    }
    for (const [key, y] of Object.entries(disk.json('nitc.lp.tasks')?.a ?? {})) if (y[1] !== 'map' && y[0] <= resetAt && !spared.has(key)) wrong('a record from before a reset');
  }
  const tabs = [];
  // n: of the writes on their way to it so many have come, and it goes on by itself meanwhile:
  // it reads the marks anew when all are here, as draw-linkrun.js does
  const LOST = 1e9; // all of them, and no word of it
  function hears(t, n = Infinity) {
    t.st.arrive(n);
    if (!t.st.events.length) return;
    const { busy } = t;
    if (t.id !== 'a') return;
    t.busy = true;
    if (!t.st.way.length && n === LOST) { t.st.events.length = 0; t.deaf = true; bump('events lost'); t.busy = busy; return; }
    if (!t.st.way.length) { t.st.events.length = 0; t.deaf = false; t.walk.sync(++clock); } else if (r.chance(0.5)) t.observed = load('full');
    t.recount(); t.busy = busy;
  }
  tabs.push(openTab());
  if (r.chance(0.5)) tabs.push(openTab());
  // late: some of it may be on its way still
  const deliver = (late = false) => { for (const t of tabs) if (!late || r.chance(0.8)) hears(t, !late ? Infinity : r.chance(0.3) ? 1 + r.int(3) : r.chance(0.1) ? LOST : Infinity); };

  // ---- what must hold ----
  const byHand = (t, id) => ['hand', 'sure'].includes(t.walk.tasks.get(id)?.state);
  const flipped = (t, id) => [...t.walk.tasks].some(([key, x]) => x.info?.kind === 'virus' && x.state === 'hand' && id.includes(key.slice(5)));
  // off: what the player has just taken back
  function check(t, what, { full = false, off = new Set() } = {}) {
    if (t.id !== 'a') return;
    if (tabs.some((x) => x !== t && x.walk.full)) t.was = null; // of the other's marks not all are in the storage
    const up = new Map(links.filter((l) => l.faction === 'res').map((l) => [l.id, l.born])), ids = planIds();
    for (const [id, born] of t.was ?? []) if (up.has(id) && up.get(id) === born && ids.has(id) && !t.walk.thrown.has(id) && !off.has(id) && !back.has(id)) wrong(`the mark of ${id} lost after ${what}`);
    t.was = new Map([...t.walk.thrown].filter((id) => up.has(id)).map((id) => [id, up.get(id)]));
    if (!t.st.events.length && !t.deaf) for (const id of t.walk.thrown) back.delete(id);
    if (!full) return;
    for (const id of ids) if (up.has(id) && !t.walk.thrown.has(id) && !flipped(t, id)) wrong(`${id} stands without a mark`);
    const told = new Set(events.filter((e) => e.kind === 'link_create' && e.time > clock - LATE_MS).map((e) => linkKey(...e.portals)));
    for (const id of t.walk.thrown) if (ids.has(id) && !up.has(id) && !byHand(t, id) && !told.has(id)) wrong(`${id} has fallen and is marked`);
  }
  // taken back in one tab, it is so in the others; one that has not heard of it yet has it still
  const back = new Set();
  function takenBack(was, t) {
    const off = new Set([...was].filter((id) => !t.walk.thrown.has(id)));
    for (const id of off) back.add(id);
    for (const x of tabs) for (const id of off) x.was?.delete(id);
    return off;
  }
  const undo = [];
  function edit(t, change, { left = null, back = null } = {}) {
    if (!back) undo.push({ shapes: plan.shapes, route: plan.route, place: t.walk.place, t });
    Object.assign(plan, { shapes: change.shapes, route: change.route });
    for (const x of tabs) if (x.id === 'a') x.walk.edit(plan.shapes, plan.route);
    t.walk.accept();
    if (back && change.t === t) t.walk.reopen(change.place);
    for (const x of tabs) if (x.id === 'a') x.recount(x === t ? left : null);
    bump(back ? 'taken back' : 'corrections');
  }
  const doing = (t) => (t.id === 'a' ? t.now.steps[t.i] : null);

  // ---- what happens ----
  const ACTS = {
    load(t) { const kind = r.pick(['full', 'full', 'coarse', 'cut', 'part', 'part']); t.observed = load(kind); t.recount(); check(t, 'a load, ' + kind, { full: kind === 'full' }); },
    comm(t) { const news = events.slice(t.heard); t.heard = events.length; t.sight.hear(news); t.walk.seeComm(news); t.recount(); check(t, 'COMM'); },
    // the step as it says, some of it marked by hand
    play(t) {
      const s = doing(t);
      if (!s) return;
      for (const x of s.tasks.filter((y) => !y.mark)) { act(s, x); if (r.chance(0.6)) t.walk.press({ t: x, s, now: t.now, at: ++clock }); }
      for (const e of s.todo) if (!byHand(t, e.id) && canThrow(e.from, e.to)) {
        thrown(e.from, e.to);
        bag?.set(e.to.id, Math.max(0, (bag.get(e.to.id) ?? 0) - 1));
        if (r.chance(0.6) && !t.walk.thrown.has(e.id)) t.walk.press({ e, s, now: t.now, at: ++clock });
      }
      t.recount(); check(t, 'a step played');
    },
    // said ahead, by mistake, or taken back
    mark(t) {
      const s = doing(t), x = s && r.pick([...s.tasks.map((y) => ({ t: y })), ...s.links.map((e) => ({ e }))]);
      if (!x) return;
      const was = new Set(t.walk.thrown);
      t.walk.press({ ...x, s, now: t.now, at: ++clock });
      t.recount(); check(t, 'a press', { off: takenBack(was, t) });
    },
    go(t) { if (t.now.steps.length) { t.i = r.int(t.now.steps.length); t.walk.show(t.now.steps, t.i, true); } },
    enemy() {
      const theirs = [...land.values()].filter((p) => p.faction === 'enl' && p.resoCount === 8);
      for (const [a, b] of freeLinks(r, theirs, 1 + r.int(3), links.map((l) => [l.a, l.b]))) if (canThrow(a, b)) thrown(a, b);
    },
    take() {
      const p = r.pick([...land.values()].filter((x) => x.faction === 'res'));
      if (!p) return;
      falls(coordKey(p));
      Object.assign(p, r.chance(0.5) ? { faction: 'enl', level: 5, resoCount: 8 } : { faction: 'neu', level: 0, resoCount: 0 });
      tell(p.faction === 'enl' ? 'capture' : 'neutralize', 'enl', [p]);
    },
    cut() {
      const l = r.pick(links);
      if (!l) return;
      links = links.filter((x) => x !== l); fields = fields.filter((f) => !sidesOf(f.v).includes(l.id));
      tell('link_destroy', l.faction, [l.a, l.b]);
    },
    correct(t) {
      const s = doing(t);
      if (!s) return;
      const { now, input } = t, e = s.todo[0], h = r.pick(now.hurdles.length ? now.hurdles : [null]);
      const kind = r.pick(['off', 'back', 'out', 'raze', 'raze', 'turn', 'role', 'edge', 'move', 'round', 'flip', 'undo', 'undo', 'auto', 'return']);
      if (kind === 'undo') { const u = undo.pop(); if (u) { edit(t, u, { back: true }); check(t, 'an edit taken back'); } return; }
      let got = null;
      if (kind === 'off' && e) { got = W.putOff(input, now, s, e); words.offWords(got); }
      if (kind === 'back' && e) { got = W.throwBack(input, now, s, e); words.backWords(got, e); }
      if (kind === 'out' && e) got = W.leaveOut(input, now, e);
      if (kind === 'raze' && h) got = { change: E.setRaze(input, [h], r.pick([...h.ends, null, undefined])) };
      if (kind === 'turn' && now.plan.links.length) got = { change: E.turnLink(input, r.pick(now.plan.links)) };
      if (kind === 'role') got = { change: E.setRole(input, r.pick(now.plan.portals), r.pick(['in', 'out', null])) };
      if (kind === 'edge') got = { change: E.setEdge(input, r.pick(['start', 'end']), r.pick(now.plan.portals)) };
      if (kind === 'move') {
        const x = r.pick(now.steps.filter((y) => !y.done && y.todo.length === y.links.length).concat(null)), places = x ? now.places(x).filter((p) => !p.why) : [];
        if (places.length) got = { change: E.keepOrder(input, r.pick(places).steps) };
      }
      if (kind === 'round') { got = W.goRound(input, now, load('full'), h?.mine && !h.field ? h : null); if (got.late) words.lateText(got.late); }
      if (kind === 'flip') { const q = r.pick(W.strays(now, s, e).concat(null)), p = q && r.pick(q.ends); if (q) { got = W.flip(input, now, load('full'), q, p); words.flipWords(got, p); } }
      if (kind === 'auto') got = { change: E.dropOrder(input) };
      if (kind === 'return' && now.plan.skipped.length) got = { change: E.returnLinks(input, now.plan.skipped.map((x) => x.id)) };
      if (!got?.change) return;
      edit(t, got.change, { left: ['off', 'out'].includes(kind) ? e.id : null });
      check(t, 'a correction, ' + kind);
      if (['off', 'back'].includes(kind) && t.now.total.fields !== now.total.fields + got.fields) wrong(`the price of ${kind}: ${got.fields}, came to ${t.now.total.fields - now.total.fields}`);
    },
    reload(t) { t.boot(); t.heard = events.length; t.follow('a'); t.observed = r.chance(0.7) ? load(r.pick(['full', 'coarse', 'part'])) : null; t.recount(); bump('reloads'); },
    swap(t) { t.follow('b'); t.recount(); if (r.chance(0.3)) { t.observed = load('part'); t.recount(); } t.follow('a'); t.recount(); bump('switches'); check(t, 'another plan and back'); },
    stock(t) { if (bag) { t.stock = { from: ++clock, of: new Map(bag) }; t.spent = []; t.recount(); check(t, 'the inventory'); } },
    answer(t) {
      const id = t.walk.question();
      if (!id) return;
      t.walk.answer(id, links.some((l) => l.id === id) || r.chance(0.3), ++clock); bump('asked');
      t.recount(); check(t, 'an answer', { off: takenBack(new Set([id]), t) });
    },
    draw(t) { if (plan.shapes.length > 2) { const i = r.int(plan.shapes.length); edit(t, { shapes: plan.shapes.filter((_, k) => k !== i), route: plan.route }); check(t, 'a drawing'); } },
    // a tab of an older version writes the list it knows over ours: only what the player has said must stay
    older(t) {
      if (t.id !== 'a' || !roomy || t.deaf) return;
      const said = [...t.walk.thrown].filter((id) => byHand(t, id)), key = 'nitc.lp.done', { storage } = disk.openTab(), all = JSON.parse(storage.getItem(key) || '{}');
      storage.setItem(key, JSON.stringify({ ...all, a: (all.a ?? []).filter(() => r.chance(0.5)) }));
      for (const x of tabs) x.was = null;
      deliver();
      if (said.some((id) => !t.walk.thrown.has(id) && !links.some((l) => l.id === id && l.faction === 'enl'))) wrong('a mark by hand lost to an older version');
      bump('written over');
    },
    full() { roomy = !roomy; roomAt = clock; disk.setLimit(roomy ? Infinity : disk.size() + r.int(500)); if (!roomy) bump('full'); },
    back(t) { t.keeper.soon(); },
    // whatever the other tab reads and writes meanwhile, nothing said by hand comes back
    reset(t) {
      if (t.id !== 'a') return;
      resetAt = ++clock; spared = new Set(tabs.flatMap((x) => (x !== t && x.walk.owed ? [...x.walk.tasks.keys()] : [])));
      const said = new Set(tabs.flatMap((x) => (x.id === 'a' ? [...x.walk.thrown].filter((id) => byHand(x, id)) : [])));
      t.marks.forget('a'); t.walk.reset(); t.recount();
      for (const id of t.walk.thrown) said.delete(id); // the map has it standing
      deliver();
      const up = new Set(links.map((l) => l.id));
      for (const x of tabs) {
        x.was = null;
        if (x.id === 'a' && !x.deaf && ([...x.walk.tasks].some(([key, y]) => y.state !== 'map' && !spared.has(key)) || [...x.walk.thrown].some((id) => said.has(id) && !up.has(id) && !spared.has(id)))) wrong('marks come back after a reset');
      }
      if (Object.entries(t.marks.tasks('a')).some(([key, y]) => y[1] !== 'map' && !spared.has(key))) wrong('records come back after a reset');
      if (said.size) bump('resets');
    },
  };
  for (const t of tabs) { t.observed = load('full'); t.recount(); }
  for (let k = 30 + r.int(40); k > 0; k--) {
    clock += r.pick([500, 3000, 15000, 40000]);
    if (!roomy && r.chance(0.3)) ACTS.full();
    tick();
    const name = r.pick(DECK);
    const t = r.pick(tabs);
    try { if (!['load', 'comm', 'stock'].includes(name)) deliver(); // the player is not that quick
      t.busy = true; t.st.arrive(); ACTS[name](t); t.busy = false; deliver(true); } catch (error) { error.message = `seed ${seed}, ${name}: ${error.message}`; throw error; }
    bump('events');
  }

  // ---- every step can be left: all that is to do pressed by hand, with no load ----
  if (!roomy) ACTS.full();
  for (const x of tabs) if (x.deaf) x.keeper.soon();
  for (let k = 0; k < 4; k++) { deliver(); clock += 31_000; tick(); }
  const [t] = tabs;
  if (t.id === 'a') {
    const now = t.marks.tasks('a'), had = [...t.walk.thrown].sort().join(' ');
    if (t.walk.owed || [...t.walk.tasks.keys()].some((key) => !now[key]) || [...new Set([...t.marks.get('a'), ...Object.keys(now).filter((k) => !k.includes(':'))])].sort().join(' ') !== had) wrong('the storage has other marks in the end');
  }
  tabs.length = 1;
  if (t.id !== 'a') t.follow('a');
  t.recount();
  for (let k = 0; t.now.steps.some((s) => !s.done); k++) {
    if (k > 150) { wrong('a step that can\'t be left: ' + t.now.steps.filter((s) => !s.done).map((s) => s.n).join()); break; }
    clock += 1000;
    const s = t.now.steps[t.i], x = s.tasks.find((y) => !y.mark), e = s.todo[0];
    // a throw that stands until a virus of another step: that one first; a step done, opened by the player
    if ((!x && !e) || !t.walk.press({ ...(x ? { t: x } : { e }), s, now: t.now, at: clock })) {
      t.i = t.now.steps.findIndex((q) => q.tasks.some((y) => !y.mark) || q.todo.some((y) => !t.walk.thrown.has(y.id)));
      t.walk.show(t.now.steps, t.i, true);
      continue;
    }
    t.recount();
  }
  bump('plans');
  return stat;
}
