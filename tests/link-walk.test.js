import test from 'node:test';
import assert from 'node:assert/strict';
import { createWalk } from '../src/plugins/link-walk.js';
import { orderSteps } from '../src/plugins/draw-linkorder.js';
import { addShapes, movePortal, removeLinks, restore } from '../src/plugins/draw-links.js';
import { linkBlockText } from '../src/plugins/plan-steps.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { linkPlan } from './fixtures/link-plan.js';
import { flip } from './fixtures/ground.js';

const p = (lat, lng) => ({ lat, lng });
// a stack of fields over the base A–B, and a tail of two links off B
const NAMES = { A: p(50, 30), B: p(50, 30.02), P1: p(50.002, 30.01), P2: p(50.004, 30.01), P3: p(50.006, 30.01), P4: p(50.008, 30.01),
  Q: p(50.003, 30.01), T1: p(49.995, 30.03), T2: p(49.99, 30.035), N: p(50.0061, 30.0105) };
const { A, B, P1, P2, P3, P4, Q, T1, T2, N } = NAMES;
const nameOf = (key) => Object.keys(NAMES).find((k) => coordKey(NAMES[k]) === key) || key;
const tri = (a, b, c) => ({ type: 'polygon', color: '#ff0000', latLngs: [a, b, c] });
const line = (a, b) => ({ type: 'polyline', color: '#ff0000', latLngs: [a, b] });
const PLAN = () => [tri(A, B, P1), tri(A, B, P2), tri(A, B, P3), tri(A, B, P4), line(B, T1), line(T1, T2)];
const create = (time, ...ends) => ({ kind: 'link_create', time, portals: ends.map((e) => ({ id: coordKey(e), ...e })) });
const destroy = (time, ...ends) => ({ ...create(time, ...ends), kind: 'link_destroy' });
const map = (observedAt, ...links) => ({ observedAt, links: links.map(([a, b]) => ({ a, b })), fields: [] });

// the walk as draw-linkrun.js leads it
function run(shapes = PLAN(), { throws = [[A, B], [P1, A], [P1, B]], at = 'P2' } = {}) {
  const stored = new Map(), t = { clock: 10, shapes, data: {}, resets: 0 };
  const walk = t.walk = createWalk({ load: (id) => stored.get(id) || [], save: (id, ids) => stored.set(id, ids) });
  walk.start('a', shapes, 5);
  Object.assign(t, {
    stored,
    order: () => orderSteps(linkPlan(t.shapes, { hold: walk.hold, turned: t.turned }), t.data, walk.thrown),
    steps: () => t.order().steps,
    names: () => t.steps().map((s) => nameOf(s.portal.key)),
    open: () => nameOf(t.steps()[t.i].portal.key),
    go(i) { t.i = i; walk.show(t.steps(), i, true); },
    goTo(name) { t.go(t.names().indexOf(name)); },
    turn() { const steps = t.steps(), i = walk.choose(steps), moved = i !== t.i; t.i = i; walk.show(steps, i, moved && steps[i].portal.key !== t.was); t.was = steps[i].portal.key; },
    comm(...events) { walk.seeComm(events); },
    throwAll(links) { for (const [a, b] of links) walk.seeComm([create(t.clock++, a, b)]); },
    // an edit while another place is open, then back
    edit(next) { t.shapes = next; walk.edit(next); return t; },
    change(fn) { const next = structuredClone(t.shapes); fn(next); return t.edit(next); },
    back() { t.resets += walk.changed(); t.turn(); return t.open(); },
    marks: () => [...walk.thrown].map((x) => x.split('|').map(nameOf).sort().join('')).sort(),
  });
  walk.show(t.steps(), 0, true);
  t.throwAll(throws);
  if (at) t.goTo(at);
  t.was = at && coordKey(NAMES[at]);
  return t;
}
const ids = (...links) => new Set(links.map(([a, b]) => linkKey(a, b)));

test('marks come while the panel is away: from COMM, from the map, for links drawn meanwhile', () => {
  const t = run(PLAN(), { throws: [], at: null });
  t.comm(create(11, A, B), create(1, T1, T2), { kind: 'capture', time: 12, portals: [A] });
  assert.deepEqual(t.marks(), ['AB']); // the event before the start is history
  assert.deepEqual(t.walk.seeMap(map(20, [P1, A], [N, A])), { got: true, portals: [undefined, undefined] });
  assert.deepEqual(t.marks(), ['AB', 'AP1']);
  // drawn now, and it stands on the snapshot taken already
  t.edit(addShapes(t.shapes, [line(N, A)]));
  assert.deepEqual(t.marks(), ['AB', 'AN', 'AP1']);
  t.edit(addShapes(t.shapes, [line(N, B)]));
  t.comm(create(21, B, N));
  assert.deepEqual(t.marks(), ['AB', 'AN', 'AP1', 'BN']);
  // destroyed while it is out of the plan
  const before = t.shapes;
  t.edit(removeLinks(t.shapes, ids([N, A], [N, B])));
  t.comm(destroy(22, N, B));
  t.edit(before);
  assert.deepEqual(t.marks(), ['AB', 'AN', 'AP1']);
  t.walk.reset();
  assert.deepEqual([t.marks(), t.stored.get('a')], [[], []]);
});

test('an older snapshot says nothing; the marks follow the plan under a new id', () => {
  const t = run(PLAN(), { throws: [], at: null });
  t.walk.seeMap(map(20, [A, B]));
  t.comm(destroy(21, A, B));
  assert.equal(t.walk.seeMap(map(19, [A, B])).got, false);
  assert.equal(t.walk.seeMap(map(30, [P1, B]), 31).got, false);
  assert.deepEqual(t.marks(), []);
  t.comm(create(22, A, B));
  t.walk.rename('b');
  assert.deepEqual([t.walk.planId, t.stored.get('b')], ['b', [...ids([A, B])]]);
});

test('В1 another step\'s link turned: a new step comes before the open one', () => {
  const t = run(undefined, { at: 'P3' }), was = t.i;
  t.change((s) => flip(s, B, P1));
  assert.deepEqual(t.names().slice(0, 4), ['A', 'P1', 'B', 'P2']);
  assert.equal(t.back(), 'P3');
  assert.equal(t.i, was + 1);
});

test('В2 the only link of the open step turned: the next unfinished step', () => {
  const t = run(undefined, { throws: [[A, B], [P1, A], [P1, B], [P2, A], [P2, B]], at: 'T2' });
  t.change((s) => flip(s, T1, T2));
  assert.equal(t.names().includes('T2'), false);
  assert.equal(t.back(), 'T1'); // not P3, skipped before
});

test('В3 the open step and the next one swapped: the same portal, one further', () => {
  const t = run(), was = t.i;
  t.change((s) => number(s, [[A, B], [P1, A, B], [P3, A, B], [P2, A, B], [P4, A, B], [T1, B], [T2, T1]]));
  assert.equal(t.back(), 'P2');
  assert.equal(t.i, was + 1);
});

test('В4 one link of the open step taken out: the step stays with the other', () => {
  const t = run();
  t.edit(removeLinks(t.shapes, ids([P2, A])));
  assert.equal(t.back(), 'P2');
  assert.equal(t.steps()[t.i].links.length, 1);
});

test('В5 the open step taken out, an earlier one skipped: the step after it', () => {
  const t = run(undefined, { at: 'P3' });
  t.edit(removeLinks(t.shapes, ids([P3, A], [P3, B])));
  assert.equal(t.back(), 'P4');
});

test('В6 a portal added, its step before the open one: the same portal', () => {
  const t = run(), was = t.i;
  t.edit(addShapes(t.shapes, [tri(A, B, Q)]));
  assert.equal(t.back(), 'P2');
  assert.equal(t.i, was + 1);
});

test('В7 the open step\'s portal carried: the step on the new place, its links not thrown', () => {
  const t = run(undefined, { at: 'P3' });
  t.edit(movePortal(t.shapes, coordKey(P3), N));
  assert.equal(t.back(), 'N');
  assert.ok(t.steps()[t.i].links.every((e) => !t.walk.thrown.has(e.id)));
});

test('В7 the same where links of the portal were thrown: they stand first, and are to be thrown anew', () => {
  for (const thrown of [[B, T1], [T2, T1]]) {
    const t = run(undefined, { throws: [thrown], at: 'T1' });
    t.edit(movePortal(t.shapes, coordKey(T1), N));
    assert.equal(t.back(), 'N');
  }
});

test('В8 a thrown link taken out and brought back: marked, the step and the route as they were', () => {
  const t = run(), was = t.shapes, marks = t.marks();
  const after = removeLinks(was, ids([P1, A]));
  t.edit(after);
  t.edit(restore({ model: was, after }, after));
  assert.deepEqual([t.marks(), t.back()], [marks, 'P2']);
  assert.equal(t.resets, 0); // both while another place was open
});

test('В9 a portal with thrown links carried and returned: the marks are back', () => {
  const t = run(), was = t.shapes, marks = t.marks();
  const after = movePortal(was, coordKey(P1), Q);
  t.edit(after);
  assert.equal(t.steps().find((s) => s.portal.key === coordKey(Q)).links.some((e) => t.walk.thrown.has(e.id)), false);
  t.edit(restore({ model: was, after, moved: { from: P1, to: Q } }, after));
  assert.deepEqual(t.marks(), marks);
  assert.equal(t.steps().find((s) => s.portal.key === coordKey(P1)).links.every((e) => t.walk.thrown.has(e.id)), true);
});

test('В10 throws out of order, known by their marks alone: the portals under the field are flagged', () => {
  const t = run(PLAN(), { throws: [[A, B], [P3, A], [P3, B]], at: 'P1' });
  const bad = Object.fromEntries(t.steps().map((s) => [nameOf(s.portal.key), s.bad]));
  assert.deepEqual([bad.P1, bad.P2, bad.P4, bad.P3], [{ by: null, marks: true }, { by: null, marks: true }, null, null]);
  assert.match(linkBlockText(bad.P1), /^По отметкам портал под полем/);
  // a step thrown before the field closed over it is in nobody's way
  const early = run(PLAN(), { throws: [[A, B], [P1, A], [P1, B], [P3, A], [P3, B]], at: 'P2' });
  const inside = early.steps().find((s) => s.portal.key === coordKey(P1));
  assert.deepEqual([inside.bad, inside.fields.length], [null, 0]);
  // the same field on the map: no doubt left
  t.data = { ...map(20, [A, B], [P3, A], [P3, B]), fields: [{ v: [A, B, P3] }] };
  assert.deepEqual(t.steps().find((s) => s.portal.key === coordKey(P1)).bad, { by: null });
});

test('В11 the open step and an earlier one thrown while the player was away: the one after', () => {
  const t = run(undefined, { at: 'P3' });
  t.throwAll([[P2, A], [P2, B], [P3, A], [P3, B]]);
  assert.equal(t.back(), 'P4');
});

test('В12 a step opened done stays open when something else is edited', () => {
  const t = run(undefined, { at: 'P1' });
  t.edit(removeLinks(t.shapes, ids([T1, T2])));
  assert.equal(t.back(), 'P1');
  // but a step that got done after it was opened gives way
  const other = run();
  other.throwAll([[P2, A], [P2, B]]);
  assert.equal(other.back(), 'P3');
  // also if it was painted once more meanwhile
  const again = run();
  again.throwAll([[P2, A], [P2, B]]);
  again.walk.show(again.steps(), again.names().indexOf('P2'));
  assert.equal(again.back(), 'P3');
});

test('В13 what the map does to the plan is no edit of it', () => {
  const t = run();
  t.walk.seeMap(map(20, [P2, A]));
  t.edit(structuredClone(t.shapes)).back();
  t.turned = ids([P3, A], [T1, T2]); // taken portals: other automatic directions
  t.edit(structuredClone(t.shapes)).back();
  assert.equal(t.resets, 0);
  // and the linking keeps to those it goes by
  const held = run();
  held.walk.holdOn(linkPlan(held.shapes).links, (e) => e.from.key !== coordKey(T2));
  held.turned = ids([P3, A], [T1, T2]);
  assert.equal(linkPlan(held.shapes, held).links.find((e) => ids([P3, A]).has(e.id)).from.key, coordKey(A));
  const { links } = linkPlan(held.shapes, { hold: held.walk.hold, turned: held.turned });
  assert.equal(links.find((e) => ids([P3, A]).has(e.id)).from.key, coordKey(P3));
  assert.equal(links.find((e) => ids([T1, T2]).has(e.id)).from.key, coordKey(T1)); // not known then
  // held once, a direction is not taken over by a later one
  held.walk.holdOn(linkPlan(held.shapes, { hold: held.walk.hold, turned: held.turned }).links, () => true);
  assert.equal(held.walk.hold.get([...ids([P3, A])][0]), coordKey(P3));
  const n = held.walk.hold.size;
  held.change((s) => flip(s, T1, B)).back(); // nor when the plan is edited: the arrow is stronger as it is
  assert.deepEqual([held.resets, held.walk.hold.size], [1, n]);
  const { links: after } = linkPlan(held.shapes, { hold: held.walk.hold, turned: held.turned });
  assert.deepEqual([[P3, A], [T1, B]].map(([a, b]) => nameOf(after.find((e) => e.id === linkKey(a, b)).from.key)), ['P3', 'T1']);
  // nothing marked yet: another drawing is free of them, before it is on screen too
  const fresh = run(PLAN(), { throws: [], at: null });
  fresh.walk.holdOn(linkPlan(fresh.shapes).links, () => true);
  fresh.change((s) => s.pop());
  assert.equal(fresh.walk.hold.size, 0);
  fresh.back();
  assert.deepEqual([fresh.resets, fresh.walk.hold.size], [1, 0]);
});

test('В14 a link on the old snapshot, destroyed since: an edit does not mark it again', () => {
  const t = run(PLAN(), { throws: [], at: null });
  t.walk.seeMap(map(20, [A, B], [T1, T2]));
  t.comm(destroy(21, T1, T2));
  t.change((s) => flip(s, T1, B));
  assert.deepEqual(t.marks(), ['AB']);
  const whole = t.shapes;
  t.edit(removeLinks(whole, ids([T1, T2])));
  t.edit(whole);
  assert.deepEqual(t.marks(), ['AB']);
  t.walk.seeMap(map(30, [A, B], [T1, T2])); // a newer one knows better
  assert.deepEqual(t.marks(), ['AB', 'T1T2']);
});

// a step per row: [from, to, …]
function number(shapes, rows) {
  const one = (s, a, b, step, seq) => { const id = linkKey(a, b); for (const x of s) {
    const k = x.latLngs.map(coordKey), n = x.type === 'polygon' ? k.length : k.length - 1;
    for (let i = 0; i < n; i++) if ([k[i], k[(i + 1) % k.length]].sort().join('|') === id) {
      for (const [f, v] of [['step', step], ['seq', seq]]) { const row = Array.from({ length: n }, (_, j) => x.nitc?.[f]?.[j] ?? null); row[i] = v; x.nitc = { ...x.nitc, [f]: row }; }
    }
  } };
  let seq = 0;
  rows.forEach(([from, ...to], i) => to.forEach((b) => one(shapes, from, b, i + 1, ++seq)));
}

test('В15 throwing in order never rearranges what is left', () => {
  let seed = 20261224;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const spot = (w = 0.03) => p(+(50 + rnd() * w).toFixed(6), +(30 + rnd() * w).toFixed(6));
  const seqOf = (steps, thrown) => steps.flatMap((s) => s.links.filter((e) => !thrown.has(e.id)).map((e) => e.id));
  let checks = 0;
  for (let n = 0; n < 60; n++) {
    let shapes = [];
    const a = spot(), b = spot(), hub = spot();
    for (let i = 0; i < 2 + rnd() * 5; i++) shapes = addShapes(shapes, [rnd() < 0.7 ? tri(a, b, spot()) : tri(hub, spot(), a)]);
    for (let i = 0; i < rnd() * 4; i++) shapes = addShapes(shapes, [line(rnd() < 0.5 ? hub : b, spot())]);
    if (n % 3 === 1) for (const e of linkPlan(shapes).links) if (rnd() < 0.3) flip(shapes, e.a, e.b);
    if (n % 3 === 2) { // numbered by hand; every other time links were added after that
      number(shapes, orderSteps(linkPlan(shapes), {}).steps.map((s) => [s.portal, ...s.links.map((e) => e.to)]));
      if (n % 2) shapes = addShapes(shapes, [tri(a, b, spot()), line(spot(), hub)]);
    }
    for (const how of ['link', 'step', 'snapshot']) {
      const t = run(shapes, { throws: [], at: null }), first = t.steps(), whole = seqOf(first, new Set());
      const by = new Map(first.flatMap((s) => s.links.map((e) => [e.id, e]))), fields = [];
      const queue = how === 'link' ? whole.map((id) => [id]) : first.map((s) => s.links.map((e) => e.id));
      const stands = [];
      for (let i = 0; i < queue.length;) {
        const k = how === 'snapshot' ? 1 + Math.floor(rnd() * 3) : 1, now = queue.slice(i, i + k).flat();
        if (how === 'snapshot') {
          stands.push(...now.map((id) => [by.get(id).from, by.get(id).to]));
          for (const s of first.slice(i, i + k)) fields.push(...s.fields.map((f) => ({ v: f.ps })));
          const shuffled = stands.map((x) => [rnd(), x]).sort(([x], [y]) => x - y).map(([, x]) => x);
          t.data = { ...map(100 + i, ...shuffled), fields: [...fields] };
          t.walk.seeMap(t.data);
        } else t.walk.seeComm([...now].map((id, j) => create(t.clock + j, by.get(id).from, by.get(id).to)));
        t.clock += now.length; i += k;
        assert.deepEqual(seqOf(t.steps(), t.walk.thrown), whole.filter((id) => !t.walk.thrown.has(id)), `plan ${n}, by ${how}, after ${i}`);
        t.go(t.walk.choose(t.steps()));
        checks++;
      }
    }
  }
  assert.ok(checks > 500, String(checks));
});

// ---- whose the links are ----
const id = linkKey;
// a walk that knows the agent's faction: each step → [changed, the marks]
function ownRun(team, marks = []) {
  let saved = marks, records = {}, last = null;
  const t = { team, link: (a, b, faction) => ({ a, b, faction }) };
  const walk = createWalk({ load: () => saved, loadTasks: () => records, save: (_, ids, tasks) => { saved = ids; records = tasks; }, team: () => t.team });
  walk.start('a', PLAN(), 5);
  t.see = (observedAt, over) => { last = { observedAt, links: [], fields: [], ...over }; return t.again(); };
  t.again = () => { const { got } = walk.seeMap(last); return [got, saved]; };
  t.comm = (event, faction) => { const { got } = walk.seeComm([{ ...event, faction }]); return [got, saved]; };
  return t;
}

test('Д8 another faction\'s link in the place of ours makes no mark, and takes away the one there was', () => {
  const t = ownRun('res');
  assert.deepEqual(t.see(10, { links: [t.link(A, B, 'enl')] }), [false, []]);
  assert.deepEqual(t.see(11, { links: [t.link(A, B, 'res')] }), [true, [id(A, B)]]);
  assert.deepEqual(t.see(12, { links: [t.link(A, B, 'enl')] }), [true, []]);
  t.see(11.5, { links: [t.link(A, B, 'res')] }); // an older load brings nothing back
  assert.deepEqual(t.comm(create(11.8, A, B), 'res'), [false, []]);
  assert.deepEqual(t.comm(create(13, A, B), 'enl'), [false, []]);
  assert.deepEqual(t.comm(create(14, A, B), 'res'), [true, [id(A, B)]]);
  // a side of a field, ours and not
  assert.deepEqual(t.see(40_000, { fields: [{ v: [A, B, P1], faction: 'enl' }] }), [true, []]);
  assert.deepEqual(t.see(40_001, { fields: [{ v: [A, B, P1], faction: 'res' }] })[1].length, 3);
});

test('Д8 the portal of a link was taken: its mark goes, and an old word doesn\'t return it', () => {
  const t = ownRun('res');
  t.see(10, { links: [t.link(A, B, 'res'), t.link(A, P1, 'res'), t.link(B, P1, 'res')] });
  // seen not ours, the links not seen
  assert.deepEqual(t.see(20, { portals: [{ ...P1, faction: 'enl' }, { ...A, faction: 'res' }] }), [true, [id(A, B)]]);
  assert.deepEqual(t.comm(create(15, A, P1), 'res'), [false, [id(A, B)]]);
  // ours again: the links are to be thrown again
  assert.deepEqual(t.see(30, { portals: [{ ...P1, faction: 'res' }] }), [false, [id(A, B)]]);
  // neutralized in COMM, taken by us at once: no line tells that the links are gone
  assert.deepEqual(t.comm({ kind: 'neutralize', time: 40, portals: [{ ...A }] }, 'enl'), [true, []]);
  assert.deepEqual(t.comm({ kind: 'neutralize', time: 41, portals: [{ ...B }] }, 'enl'), [false, []]);
  assert.deepEqual(t.comm({ kind: 'capture', time: 42, portals: [{ ...A }] }, 'res'), [false, []]);
  assert.deepEqual(t.see(50, { links: [t.link(A, B, 'res')] })[1], [id(A, B)]);
  // an event older than the load that showed the link
  assert.deepEqual(t.comm(destroy(45, A, B), 'enl'), [false, [id(A, B)]]);
  assert.deepEqual(t.comm(destroy(51, A, B), 'enl'), [true, []]);
  // a load that shows the link itself: whatever it says of the portal, the link is there
  t.see(60, { links: [t.link(A, B, 'res')] });
  assert.deepEqual(t.see(61, { links: [t.link(A, B, 'res')], corners: [{ ...A, faction: 'enl' }] }), [false, [id(A, B)]]);
});

test('Д8 the marks kept from before are older than any load; an unknown faction marks and takes nothing', () => {
  const t = ownRun('res', [id(A, B), id(A, P1)]);
  assert.deepEqual(t.see(1, { portals: [{ ...P1, faction: 'neu' }] }), [true, [id(A, B)]]);
  const u = ownRun(null, [id(A, B)]);
  assert.deepEqual(u.see(10, { links: [u.link(A, P1, 'res'), u.link(A, B, 'enl')], portals: [{ ...A, faction: 'enl' }] }), [false, [id(A, B)]]);
  assert.deepEqual(u.comm(create(11, A, P1), 'res'), [false, [id(A, B)]]);
  u.team = 'res'; // it has come: the same load tells now
  assert.deepEqual(u.again(), [true, [id(A, P1)]]);
});

test('a walk that has just begun goes to the first step the check has brought, a later one stays at its portal', () => {
  const w = createWalk({ load: () => [], save() {} });
  const step = (key, to) => ({ portal: { key }, links: [{ id: `${key}|${to}`, from: { key }, to: { key: to } }] });
  w.start('p', [], 0);
  const was = [step('b', 'x'), step('c', 'x')], now = [step('a', 'x'), ...was];
  w.show(was, 0);
  assert.equal(w.choose(now, true), 0);
  assert.equal(w.choose(now), 1);
});

const BOX = { w: 29.9, s: 49.9, e: 30.1, n: 50.1 };
const load = (observedAt, links = [], over = {}) => ({ ...map(observedAt), bbox: BOX, lod: { min_link_length_m: 0 }, truncated: null, portals: [], corners: [],
  links: links.map(([a, b, faction = 'res']) => ({ a, b, faction })), ...over });
const owned = (stored, clock = 100_000) => {
  const walk = createWalk({ load: () => stored.map(([a, b]) => linkKey(a, b)), save: () => {}, team: () => 'res' });
  walk.start('a', PLAN(), clock);
  return { walk, names: () => [...walk.thrown].map((x) => x.split('|').map(nameOf).sort().join('')).sort() };
};

test('a marked link a load should have shown and did not has fallen', () => {
  const kept = [[A, B], [P1, A]];
  // a part of the map, a cut answer, short links left out, a load of unknown bounds: nothing is said
  for (const over of [{ bbox: { w: 31, s: 50, e: 32, n: 51 } }, { truncated: { links: true } }, { truncated: { fields: true } }, { lod: { min_link_length_m: 5000 } }, { bbox: null }]) {
    const { walk, names } = owned(kept);
    assert.equal(walk.seeMap(load(200_000, [], over)).got, false, JSON.stringify(over));
    assert.deepEqual(names(), ['AB', 'AP1']);
  }
  const { walk, names } = owned(kept);
  assert.equal(walk.seeMap(load(200_000, [[A, B]])).got, true);
  assert.deepEqual(names(), ['AB']);
});

test('a link COMM has just told of may be late on the map, not for long', () => {
  const { walk, names } = owned([]);
  walk.seeComm([{ ...create(200_000, A, B), faction: 'res' }]);
  walk.seeMap(load(210_000)); assert.deepEqual(names(), ['AB']);
  walk.seeMap(load(240_000)); assert.deepEqual(names(), []);
  walk.seeMap(load(250_000, [[A, B]])); assert.deepEqual(names(), ['AB']);
  walk.seeMap(load(251_000)); assert.deepEqual(names(), []);
  const other = owned([]);
  other.walk.seeComm([{ ...create(200_000, A, B), faction: 'res' }]);
  other.walk.seeMap(load(205_000, [[A, B]]));
  other.walk.seeMap(load(210_000)); assert.deepEqual(other.names(), []); // the map had it already: it isn't late
});

test('what was heard before the walk counts too: a captured portal, a link in the place of ours, ours standing', () => {
  const { walk, names } = owned([[A, B], [P1, A], [P1, B]]);
  const heard = () => 50_000;
  assert.equal(walk.know({ portals: [{ ...P1, faction: 'enl' }], corners: [], links: [{ a: A, b: B, faction: 'res' }], fields: [] }, heard), true);
  assert.deepEqual(names(), ['AB']);
  assert.equal(walk.know({ portals: [], corners: [], links: [{ a: A, b: B, faction: 'enl' }, { a: B, b: T1, faction: 'res' }], fields: [] }, heard), true);
  assert.deepEqual(names(), ['BT1']);
  assert.equal(walk.know({ portals: [], corners: [], links: [{ a: B, b: T1, faction: 'res' }], fields: [] }, heard), false);
});

test('the progress reset: links thrown before it and standing are marked again, their keys are not spent twice', () => {
  const { walk, names } = owned([]);
  walk.seeMap(load(200_000));
  walk.seeMap(load(201_000, [[A, B]]));
  assert.equal(walk.spent().length, 1);
  walk.seeMap(load(202_000, [[A, B]]));
  walk.reset();
  walk.seeMap(load(203_000, [[A, B]]));
  assert.deepEqual([names(), walk.spent()], [['AB'], []]);
});

test('a key is spent by a throw, not by a link found standing', () => {
  const { walk } = owned([]);
  walk.seeMap(load(200_000, [[A, B]]));
  assert.deepEqual(walk.spent(), []);
  walk.seeMap(load(201_000, [[A, B], [P1, A]])); // absent a moment ago
  assert.deepEqual(walk.spent().map(([id]) => id), [linkKey(P1, A)]);
  walk.seeComm([{ ...create(202_000, P1, B), faction: 'res' }]);
  assert.deepEqual(walk.spent().map(([id]) => id), [linkKey(P1, B)]);
  assert.deepEqual(walk.spent(), []);
});
