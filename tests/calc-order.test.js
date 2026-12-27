import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldsOf, planSteps } from '../src/plugins/plan-steps.js';
import { dropArrows, dropOrder, edgesOf, keepOrder, returnLinks, setEdge, setRole, skipLinks, turnLink } from '../src/plugins/plan-edits.js';
import { calcOf, changeRoute, cleanRoute, copyOrder, moveRoute, openRoute, orderOf, routeOf } from '../src/plugins/plan-route.js';
import { cleanShape, planParts, readPlan, revOf, writePlan } from '../src/plugins/plan-format.js';
import { putOff, throwBack } from '../src/plugins/plan-ways.js';
import { addShapes, linksOf, movePortal, removeLinks, restore } from '../src/plugins/draw-links.js';
import { directLinks } from '../src/plugins/link-directions.js';
import { createWalk } from '../src/plugins/link-walk.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import * as before from './fixtures/steps-242fe5a.js';
import { cleanNitc as clean180, linkPlan as linkPlan180 } from './fixtures/nitc-1.8.0.js';
import { importJson } from './fixtures/nitc-1.7.7.js';
import { calcPlan, throwsOf, withCalc } from './fixtures/calc-plan.js';
import { emptyMap, pinSome, randomPlan, randomWar, rng } from './fixtures/random-plans.js';
import { createWorld } from './fixtures/tabs.js';
import { NOW } from './fixtures/old-plans.js';

const text = JSON.stringify;
const plan = (extra) => ({ v: 2, id: 'pmbabcd1234', type: 'star', name: 'Кафе', auto: false, note: '', created: NOW - 9, updated: NOW - 5, view: null, area: null, past: [], ...extra });
const ways = (now) => throwsOf(now).map(({ id, from }) => id + '>' + from);
const said = (throws) => throws.map(({ id, from }) => id + '>' + from);
const link = (now, id) => now.plan.links.find((e) => e.id === id);
const other = (id, key) => id.split('|').find((k) => k !== key);
// with nothing tried at the two ends of the list (Р10 below)
const asCalculated = (made) => ({ ...made, input: { ...made.input, usual: true } });
const go = (input, change) => { const next = { ...input, ...change }; return { input: next, now: planSteps(next) }; };

test('Р1 a plan without a calculated order: steps, directions and revision as they were', () => {
  let halves = 0, begins = 0;
  for (let seed = 1; seed <= 1000; seed++) {
    const r = rng(seed), { input } = randomWar(r, { order: r.chance(0.5) }), tell = 'seed ' + seed;
    const hold = new Map(r.chance(0.4) ? [...linksOf(input.shapes).values()].filter(() => r.chance(0.3)).map((e) => [e.id, coordKey(r.pick([e.a, e.b]))]) : []);
    const ends = [...linksOf(input.shapes).values()].flatMap((e) => [e.a, e.b]), route = r.chance(0.3) ? cleanRoute({ at: [r.pick(ends), r.pick(ends)], start: 0, ...(r.chance(0.5) && { end: 1 }), roles: [[1, r.pick(['in', 'out'])]] }) : null;
    const it = { ...input, hold, route }, now = planSteps({ ...it, usual: true }), was = before.planSteps(it);
    const print = (x) => text([x.total.fields, x.total.path, x.total.ap, x.total.bad.map((b) => b.e.id), x.own, x.steps.map((s) => [s.portal.key, s.n, s.links.map((e) => [e.id, e.from.key, !!e.pin, !!e.held]), s.tasks.map((t) => t.key), s.dist, s.done])]);
    // but the stops: none is put before a step begun any more
    const half = now.steps.some((s) => s.todo.length && s.links.some((e) => e.id === now.marks.at(-1)));
    // and the portal the player begins at, first now even if its throws have to wait
    const start = edgesOf(route).start, first = (x) => x.steps.find((s) => !s.done)?.portal.key, moved = !!start && first(now) === start && first(was) !== start;
    if (moved) begins++;
    if (!half && !moved) assert.equal(print(now), print(was), tell); else if (moved) assert.deepEqual([ways(now), now.total.fields, now.total.bad.length], [ways(was), was.total.fields, was.total.bad.length], tell); else { halves++; assert.deepEqual([ways(now), now.total.fields, now.total.bad.length], [ways(was), was.total.fields, was.total.bad.length], tell); }
    assert.ok(now.total.of >= was.total.of, tell);
    assert.ok(fieldsOf(input.shapes, route) >= before.fieldsOf(input.shapes, route), tell);
    const p = plan({ shapes: input.shapes, ...(route && { route }) });
    assert.equal(revOf(p), before.revOf(p), tell);
    assert.equal(writePlan(p), before.writePlan(p), tell);
  }
  assert.ok(halves < 300 && begins > 5 && begins < 100, `${halves}, ${begins}`);
});

test('the plan is thrown in the order and the way it was worked out', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const { input, throws } = asCalculated(calcPlan(rng(seed))), now = planSteps(input);
    assert.deepEqual(ways(now), said(throws), 'seed ' + seed);
    assert.equal(now.own, false);
    // a step is the throws of one portal in a row
    assert.ok(now.steps.every((s, i) => !i || s.portal.key !== now.steps[i - 1].portal.key), 'seed ' + seed);
  }
});

test('Р2 an arrow, then a role, then the calculated throw, then the linking, then the app', () => {
  let same = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed), { input, throws } = asCalculated(calcPlan(r)), t = r.pick(throws), tell = 'seed ' + seed, to = other(t.id, t.from);
    const at = (x) => link(x, t.id).from.key, hold = new Map(throws.map((x) => [x.id, other(x.id, x.from)]));
    // the linking begun goes by the new directions
    assert.deepEqual(ways(planSteps({ ...input, hold })), said(throws), tell);
    // a role against it
    const start = planSteps(input), roled = go(input, setRole(input, link(start, t.id).from, 'in'));
    assert.equal(roled.input.arrows, 0, tell);
    assert.equal(at(roled.now), to, tell);
    assert.equal(at(planSteps({ ...roled.input, hold: new Map([[t.id, t.from]]) })), to, tell);
    // an arrow that says the same as the calculation is stronger than the role
    const once = go(roled.input, turnLink(roled.input, link(roled.now, t.id)));
    assert.equal(at(once.now), t.from, tell);
    assert.equal(link(once.now, t.id).pin.key, t.from, tell);
    // and the role said after it takes it off, once
    const again = setRole(once.input, link(once.now, t.id).from, 'in');
    assert.equal(again.arrows, 1, tell);
    assert.equal(at(planSteps({ ...once.input, ...again })), to, tell);
    // a link without its calculated throw goes by the linking
    const bare = { ...input, shapes: input.shapes.map((s) => ({ ...s, nitc: { ...s.nitc, calc: s.nitc.calc.map(() => null) } })) }, own = planSteps(bare);
    for (const e of own.plan.links) assert.equal(link(planSteps({ ...bare, hold: new Map([[e.id, e.to.key]]) }), e.id).from.key, e.to.key, tell);
    same++;
  }
  assert.equal(same, 300);
});

test('Р3 a link turned and all arrows dropped: the calculated throws, no arrow left on the map', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed), { input, throws } = asCalculated(calcPlan(r)), first = planSteps(input), e = r.pick(first.plan.links);
    assert.equal(first.plan.pinned, 0);
    const turned = go(input, turnLink(input, e));
    assert.deepEqual([link(turned.now, e.id).from.key, turned.now.plan.pinned], [e.to.key, 1]);
    const back = go(turned.input, dropArrows(turned.input));
    assert.equal(back.now.plan.pinned, 0);
    assert.deepEqual(ways(back.now), said(throws), 'seed ' + seed);
    assert.ok(!back.input.shapes.some((s) => s.nitc.pin));
  }
});

test('a portal over its outgoing links gives away those without a calculated throw first', () => {
  const p = (key, more) => ({ key, inc: 0, out: 0, deg: 1, ...more }), hub = p('h', { deg: 0 }), links = [];
  for (let i = 0; i < 10; i++) links.push({ id: 'l' + i, a: hub, b: p('b' + i, { deg: 2 }), len: 1, pin: null, calc: i < 8 ? hub : null });
  directLinks(links, [hub, ...links.map((e) => e.b)], { ours: () => true, reach: () => true, limit: 8 });
  assert.deepEqual(links.filter((e) => e.from === hub).map((e) => e.id), ['l0', 'l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7']);
  const all = links.map((e) => ({ ...e, calc: hub }));
  hub.out = hub.inc = 0;
  for (const e of all) e.b.inc = e.b.out = 0;
  directLinks(all, [hub, ...all.map((e) => e.b)], { ours: () => true, reach: () => true, limit: 8, stands: (id) => id < 'l5' });
  assert.ok(all.slice(0, 5).every((e) => e.from === hub));
  assert.equal(all.filter((e) => e.from === hub).length, 8);
});

test('the walk of the linking keeps no directions of a plan worked out', () => {
  const { input } = calcPlan(rng(3)), kept = [];
  const walk = createWalk({ load: () => [], save() {}, saveHold: (id, hold) => kept.push(hold), team: () => 'res' });
  walk.start('p1', input.shapes, 1, null);
  walk.holdOn(planSteps(input).plan.links, () => true);
  assert.equal(walk.hold.size, 0);
  assert.equal(kept.length, 0);
});

test('Р5 edits of the drawing: the throws of the other links whole, the way back too', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed), { input, portals, throws } = calcPlan(r), { shapes } = input, tell = 'seed ' + seed;
    const at = new Map(throws.map((t, i) => [t.id, [t.from, i + 1]])), of = (list) => new Map([...linksOf(list).values()].map((e) => [e.id, [e.by, e.n]]));
    assert.deepEqual(of(shapes), new Map([...of(shapes).keys()].map((id) => [id, at.get(id)])), tell);
    const undo = (after, moved) => assert.deepEqual(of(restore({ model: shapes, after, moved }, after)), of(shapes), tell);
    const gone = r.pick(throws).id, less = removeLinks(shapes, new Set([gone]));
    for (const [id, v] of of(less)) assert.deepEqual(v, at.get(id), tell);
    assert.equal(calcOf(less).size, throws.length - 1);
    undo(less);
    const [a, b, c] = r.shuffle(portals), more = addShapes(shapes, [{ type: 'polygon', color: '#123456', latLngs: [a, b, c] }]);
    for (const [id, v] of of(more)) assert.deepEqual(v, at.get(id) ?? [null, null], tell);
    undo(more);
    // a portal carried to a free spot: its links keep their throws, from where it is now
    const key = r.pick(throws).from, to = { lat: 55.69, lng: 37.59 }, moved = movePortal(shapes, key, to), dest = coordKey(to);
    const there = (k) => (k === key ? dest : k);
    const want = new Map(throws.map((t, i) => [t.id.split('|').map(there).sort().join('|'), [there(t.from), i + 1]]));
    for (const [id, v] of of(moved)) assert.deepEqual(v, want.get(id), tell);
    undo(moved, { from: { lat: +key.split(',')[0], lng: +key.split(',')[1] }, to });
    // an arrow turned since the edit stays
    const e = r.pick([...linksOf(less).values()]), arrow = turnLink({ shapes: less }, { id: e.id, to: e.a }).shapes;
    assert.equal(linksOf(restore({ model: shapes, after: less }, arrow)).get(e.id).from, coordKey(e.a), tell);
    // a turned triangle: the same throw, the other sign
    const s = shapes.find((x) => x.type === 'polygon');
    if (s) assert.deepEqual(calcOf(addShapes([], [s])), calcOf([{ ...s, latLngs: [...s.latLngs].reverse(), nitc: { calc: [s.nitc.calc[1], s.nitc.calc[0], s.nitc.calc[2]].map((x) => -x) } }]), tell);
  }
});

test('Р6 where to begin and to finish: one step of the calculated order moves, with a price', () => {
  let priced = 0, moved = 0, kept = 0;
  for (let seed = 1; seed <= 500; seed++) {
    const r = rng(seed), { input } = asCalculated(calcPlan(r, { size: 9 })), now = planSteps(input), order = now.steps.map((s) => s.portal.key), tell = 'seed ' + seed;
    if (order.length < 3) continue;
    const s = r.pick(now.steps.slice(1)), key = s.portal.key;
    const first = go(input, setEdge(input, 'start', s.portal)), i = order.indexOf(key);
    assert.deepEqual(first.now.steps.map((x) => x.portal.key).filter((k, j, all) => !j || all[j - 1] !== k),
      [key, ...order.filter((_, j) => j !== i)].filter((k, j, all) => !j || all[j - 1] !== k), tell);
    const last = go(input, setEdge(input, 'end', s.portal));
    // but the base of a nest isn't put off: of the fields over it only one on each side would be made
    const over = new Map();
    for (const f of last.now.plan.triangles) for (const id of f.edges) over.set(id, (over.get(id) ?? 0) + 1);
    const [most, next] = [...over].sort((x, y) => y[1] - x[1]), base = most?.[1] >= 4 && most[1] > (next?.[1] ?? 0) && last.now.steps.filter((x) => x.portal.key === key).at(-1).links.some((e) => e.id === most[0]);
    if (base) { kept++; assert.deepEqual(ways(last.now), ways(now), tell); } else assert.equal(last.now.steps.at(-1).portal.key, key, tell);
    moved++;
    priced += first.now.total.fields !== now.total.fields || last.now.total.fields !== now.total.fields;
    assert.equal(first.now.own, false);
    // back to the app's choice
    assert.deepEqual(ways(planSteps({ ...first.input, ...setEdge(first.input, 'start', null) })), ways(now), tell);
    // the linking begun: the beginning is no more, the end is
    const thrown = [now.steps[0].links[0].id];
    assert.deepEqual(ways(planSteps({ ...first.input, thrown })), ways(planSteps({ ...input, thrown })), tell);
    if (key !== order[0] && !base) assert.equal(planSteps({ ...last.input, thrown }).steps.at(-1).portal.key, key, tell);
  }
  assert.ok(moved > 300 && priced > 50 && kept > 0 && kept < 25, `${moved} ${priced} ${kept}`);
});

test('Р8 who has pinned the list: every way to it', () => {
  const seen = { off: 0, back: 0, last: 0 };
  for (let seed = 1; seed <= 500; seed++) {
    const r = rng(seed), calc = r.chance(0.6), tell = 'seed ' + seed;
    const raw = calcPlan(r, { size: 9, turned: 0 }).input, edge = r.pick(planSteps(raw).plan.portals);
    const input = { ...raw, ...(calc ? {} : { shapes: raw.shapes.map(({ nitc, ...s }) => s) }), route: setEdge({ shapes: raw.shapes }, 'start', edge).route };
    const now = planSteps(input), open = (change) => openRoute(change.route);
    const e = r.pick(now.throws), s = now.steps.find((x) => x.links.includes(e));
    // a link left out: only that, where the order holds by itself
    const out = skipLinks(input, now, [e.id]);
    assert.deepEqual([open(out).steps == null, open(out).auto, open(out).start, [...open(out).skip]], [calc, !calc, edge.key, [e.id]], tell);
    if (calc) assert.deepEqual(ways(planSteps({ ...input, ...out })).length, now.throws.length - 1, tell);
    // put off: the app's list, the link remembered in it
    const off = putOff(input, now, s, e);
    if (off.why) continue;
    seen.off++;
    assert.deepEqual([open(off.change).auto, [...open(off.change).late], open(off.change).start], [true, [e.id], edge.key], tell);
    const next = go(input, off.change);
    assert.equal(next.now.own, true);
    // back to the order there was: nothing of it is left
    const drop = dropOrder(next.input);
    assert.deepEqual([open(drop).steps, open(drop).auto, open(drop).late.size, open(drop).start], [null, false, 0, edge.key], tell);
    assert.deepEqual(ways(planSteps({ ...input, ...drop })), ways(now), tell);
    // left out after that: not put off any more
    const both = skipLinks(next.input, next.now, [e.id]);
    assert.deepEqual([open(both).auto, open(both).late.size, open(both).skip.size], [true, 0, 1], tell);
    // moved by the player: their own list, and the link has its place from them
    const mine = keepOrder(next.input, next.now.steps, { set: next.now.steps.find((x) => x.links.some((q) => q.id === e.id)).links });
    assert.deepEqual([open(mine).auto, open(mine).late.size, open(mine).start], [false, 0, null], tell);
    const own = go(next.input, mine);
    // and it stays theirs whatever the app does to it
    const t = r.pick(own.now.throws), at = own.now.steps.find((x) => x.links.some((q) => q.id === t.id)), late = putOff(own.input, own.now, at, t);
    if (late.why) seen.last++;
    else assert.deepEqual([open(late.change).auto, [...open(late.change).late]], [false, [t.id]], tell);
    assert.equal(open(skipLinks(own.input, own.now, [t.id])).auto, false, tell);
    // from the other end: an arrow and the app's list
    const back = throwBack(input, now, s, e);
    if (back.why) continue;
    seen.back++;
    assert.equal(open(back.change).auto, true, tell);
    assert.equal(link(planSteps({ ...input, ...back.change }), e.id).pin?.key, e.to.key, tell);
    assert.equal(returnLinks({ ...input, ...out }, [e.id]).route?.skip, undefined);
  }
  assert.ok(seen.off > 200 && seen.back > 150, text(seen));
});

test('the two new fields of the route: checked, sent, carried with a portal', () => {
  const { shapes, throws } = calcPlan(rng(11)), ends = throws.map((t) => [t.from, t.to].map((k) => ({ lat: +k.split(',')[0], lng: +k.split(',')[1] })));
  const route = changeRoute(null, (o, note) => { o.steps = ends.map(([a, b]) => ({ p: note(a), to: [note(b)] })); o.auto = true; o.late.add(ends[0].map(note).sort().join('|')); o.late.add(ends[1].map(note).sort().join('|')); });
  assert.deepEqual(Object.keys(route), ['at', 'steps', 'auto', 'late']);
  assert.deepEqual(cleanRoute(route), route);
  const got = readPlan(writePlan(plan({ shapes, route }))).plan;
  assert.deepEqual([got.route.auto, got.route.late], [true, route.late]);
  assert.equal(revOf(got), revOf(plan({ shapes, route })));
  // without a list there is nothing to say of it
  assert.deepEqual(cleanRoute({ at: ends[0], start: 0, auto: true, late: [[0, 1]] }), { at: [ends[0][0]], start: 0 });
  for (const bad of [1, 'true', null, [], {}]) assert.equal(cleanRoute({ ...route, auto: bad }).auto, undefined);
  for (const bad of [1, 'x', [null], [[0]], [[0, 0]], [[0, 99999]], {}]) assert.equal(cleanRoute({ ...route, late: bad }).late, undefined, text(bad));
  // of a link that is not the plan's the record goes
  assert.equal(openRoute(routeOf(route, new Set([throws[1].id]))).late.size, 1);
  const to = { lat: 55.1, lng: 37.1 }, moved = openRoute(moveRoute(route, throws[0].from, to));
  assert.ok([...moved.late].some((id) => id.includes(coordKey(to))));
});

test('Р9 another tab with other calculated throws of the same links is no other drawing', () => {
  const world = createWorld(), t = world.openNew(), { shapes, throws } = calcPlan(rng(7));
  t.plans.start({ shapes });
  const { id } = t.plans.active(), key = 'nitc.plan.' + id, stored = world.disk.json(key), loads = t.loads;
  const news = [];
  t.bus.on('routeChanged', () => news.push(1));
  const tell = (list) => { const o = world.openNew(); o.tab.storage.setItem(key, text({ ...stored, shapes: copyOrder(list, null) })); o.close(); t.deliver(); };
  tell(withCalc(shapes, [...throws].reverse()));
  tell(withCalc(shapes, throws.map((x) => ({ ...x, from: x.to }))));
  assert.deepEqual([t.loads, news.length], [loads, 2]);
  // an arrow of the player's is
  const now = planSteps({ shapes, data: emptyMap([]), faction: 'res' });
  tell(turnLink({ shapes }, now.plan.links[0]).shapes);
  assert.equal(t.loads, loads + 1);
});

test('broken throws in a plan from outside: they go, the rest stays', () => {
  const v = [{ lat: 1, lng: 1 }, { lat: 1, lng: 2 }, { lat: 2, lng: 1 }], tri = (nitc) => cleanShape({ type: 'polygon', color: '#a24ac3', latLngs: v, nitc }).nitc;
  assert.deepEqual(tri({ calc: [1, -2, 1000] }), { calc: [1, -2, 1000] });
  for (const bad of [[0, 1, 2], [1.5, 1, 2], [1001, 1, 2], ['1', 1, 2], [1, 2], 'x', { length: 3 }, [null, null, null], [true, 1, 2]]) assert.equal(tri({ calc: bad }), undefined, text(bad));
  assert.deepEqual(tri({ calc: [1, null, null], pin: [1, 0, null] }), { calc: [1, null, null], pin: [1, null, null] });
  assert.equal(tri({ pin: [1, 0, 1] }), undefined);
  // two links of one number, and shapes that say different things
  const input = { shapes: [{ type: 'polygon', latLngs: v, nitc: { calc: [5, 5, 5] } }, { type: 'polyline', latLngs: [v[0], v[1]], nitc: { calc: [-9] } }], data: emptyMap([]), faction: 'res' };
  assert.equal(planSteps(input).throws.length, 3);
  assert.equal(orderOf(input.shapes, null).links.get(linkKey(v[0], v[1])).seq, 5);
});

test('Ф4 the released versions read the links, the fields, the order and the directions', () => {
  const six = (k) => k.split(',').map((x) => String(Math.round(x * 1e6) / 1e6)).join(','), bare = (id) => id.split('|').map(six).sort().join('|');
  let listed = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed), made = asCalculated(calcPlan(r)), tell = 'seed ' + seed;
    let { input } = made, now = planSteps(input);
    if (r.chance(0.3)) ({ input, now } = go(input, turnLink(input, r.pick(now.plan.links))));
    if (r.chance(0.3)) ({ input, now } = go(input, setRole(input, r.pick(now.plan.portals), r.pick(['in', 'out']))));
    if (r.chance(0.4)) { const e = r.pick(now.throws), off = putOff(input, now, now.steps.find((s) => s.links.includes(e)), e); if (!off.why) { ({ input, now } = go(input, off.change)); listed++; } }
    const shapes = copyOrder(input.shapes, input.route), sent = writePlan(plan({ shapes, ...(input.route && { route: input.route }) }));
    assert.equal(planSteps({ ...input, shapes }).total.fields, now.total.fields, tell);
    const got = importJson({ text: sent, file: '' });
    assert.ok(got.shapes.every((s, i) => text(s.nitc) === text(clean180(JSON.parse(sent)[i]))), tell);
    const old = linkPlan180(got.shapes, { portals: [], links: [], fields: [] }), order = old.order.steps.flatMap((s) => s.links);
    // the throws of a portal said to throw are gathered here, the numbers told are those worked out
    const parted = [...openRoute(input.route).roles.values()].includes('out') && !openRoute(input.route).steps, told = (list) => (parted ? [...list].sort() : list);
    assert.deepEqual(told(order.map((e) => bare(e.id) + '>' + six(e.from.key))), told(ways(now).map((w) => { const [id, from] = w.split('>'); return bare(id) + '>' + six(from); })), tell);
    assert.equal(planParts(got.shapes).size, planParts(shapes).size);
    const drawn = shapes.filter((s) => s.type === 'polygon').length;
    assert.equal(old.fields, drawn, tell);
  }
  assert.ok(listed > 60, String(listed));
});
