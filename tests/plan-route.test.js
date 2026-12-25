import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRoute, openRoute, orderOf, packRoute, pinOrder, routeOf } from '../src/plugins/plan-route.js';
import { LINKS_MAX, planParts, readPlan, revOf, sentParts, writePlan } from '../src/plugins/plan-format.js';
import { stampOf } from '../src/plugins/plan-legacy.js';
import { diffLines, planDiff } from '../src/plugins/plan-merge.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { importJson } from './fixtures/nitc-1.7.7.js';
import { linkPlan } from './fixtures/link-plan.js';
import { orderSteps } from './fixtures/order-before.js';
import { createWorld } from './fixtures/tabs.js';
import { A, B, C, D, E, NOW, OLD, shapes } from './fixtures/old-plans.js';
import { randomWar, rng } from './fixtures/random-plans.js';
import { keepOrder, skipLinks } from '../src/plugins/plan-edits.js';
import { planSteps } from '../src/plugins/plan-steps.js';

const { line, tri } = shapes;
const far = { lat: 55.9, lng: 37.9 };
const at = (...points) => points.map((p) => ({ lat: p.lat, lng: p.lng }));
const drawing = () => [tri(A, B, C), line(A, D)];
// a value for every field: C throws first, then a stop at the enemy portal
const full = () => ({
  at: [...at(C, A, B), { ...at(far)[0], id: 'far-1', name: 'Дальний' }, ...at(D)],
  steps: [{ p: 0, to: [1, 2] }, { p: 3, to: [] }, { p: 2, to: [1] }, { p: 4, to: [1] }],
  start: 0, end: 4, roles: [[1, 'in'], [0, 'out']], raze: [[[3, 0], 3], [[3, 1, 2], null]], skip: [[4, 1]],
});
const plan = (extra) => ({ v: 2, id: 'pmbabcd1234', type: 'own', name: 'Кафе', auto: false, note: '', created: NOW - 9, updated: NOW - 5,
  view: null, shapes: drawing(), area: null, past: [], ...extra });
const read = (p) => readPlan(typeof p === 'string' ? p : writePlan(p), { now: NOW });
const edited = (route) => { const arr = JSON.parse(writePlan(plan())); arr[0].nitc.meta.route = route; return read(JSON.stringify(arr)); };
const text = JSON.stringify;

test('a plan without a route keeps the revision and the stamp it had', () => {
  const p = plan({ shapes: [tri(A, B, C)] });
  assert.equal(stampOf(p), stampOf({ ...p, route: undefined }));
  assert.equal(revOf(p), revOf({ ...p, route: { at: at(A) } })); // says nothing
  assert.ok(!('route' in sentParts(p)) && !writePlan(p).includes('route'));
  assert.notEqual(revOf(p), revOf({ ...p, route: { at: at(A), start: 0 } }));
  assert.notEqual(stampOf(p), stampOf({ ...p, route: { at: at(A), start: 0 } }));
});

test('a route is sent and read whole, and cleaning it again changes nothing', () => {
  const p = plan({ route: cleanRoute(full()) }), got = read(p).plan;
  assert.deepEqual(p.route, full()); // a good one is taken as it is, in the same order
  assert.equal(revOf(got), revOf(p));
  assert.equal(revOf(read(got).plan), revOf(p));
  assert.deepEqual(cleanRoute(got.route), got.route);
  assert.deepEqual(got.route.steps, full().steps);
  assert.deepEqual(got.route.at[3], { lat: 55.9, lng: 37.9, id: 'far-1', name: 'Дальний' });
  assert.deepEqual([got.route.start, got.route.end, got.route.roles, got.route.raze, got.route.skip],
    [0, 4, full().roles, full().raze, full().skip]);
  // the fields always stand in one order
  const { at: points, ...rest } = full(), turned = { ...Object.fromEntries(Object.entries(rest).reverse()), at: points };
  assert.equal(text(cleanRoute(turned)), text(cleanRoute(full())));
});

test('links that are not in the plan are not sent', () => {
  const route = cleanRoute({ at: at(A, B, C, D, E), steps: [{ p: 0, to: [1, 4] }, { p: 4, to: [2] }, { p: 3, to: [] }], skip: [[4, 1], [0, 3]] });
  const sent = sentParts(plan({ route })).route, open = openRoute(sent);
  const six = (p) => coordKey({ lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6 });
  assert.deepEqual(open.steps, [{ p: six(A), to: [six(B)] }, { p: six(D), to: [] }]);
  assert.equal(open.skip.size, 1);
  assert.ok(!text(sent.at).includes('55.76')); // nothing mentions E
  // a side that stood before the plan may fall: what is said of it goes along
  const live = [tri(A, B, C, { nitc: { live: [true, null, null] } })], told = { at: at(A, B), steps: [{ p: 0, to: [1] }], skip: [[0, 1]] };
  const kept = openRoute(sentParts(plan({ shapes: live, route: told })).route);
  assert.deepEqual([kept.steps, [...kept.skip]], [[{ p: six(A), to: [six(B)] }], [[six(A), six(B)].sort().join('|')]]);
});

// The steps are worked out by the sender and by the one who reads the plan: links that stood before it,
// up or fallen since, some of them left out or given a place in the order
test('a plan sent has the same steps where it is read, whatever stood before it', () => {
  let fallen = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed), war = randomWar(r), old = new Set(war.links.filter(() => r.chance(0.4)).map(([a, b]) => linkKey(a, b)));
    const list = war.input.shapes.map((s) => {
      const live = s.latLngs.slice(s.type === 'polygon' ? 0 : 1).map((_, i) => old.has(linkKey(s.latLngs[i], s.latLngs[(i + 1) % s.latLngs.length])) || null);
      return live.some(Boolean) ? { ...s, nitc: { ...s.nitc, live } } : s;
    });
    const { data } = war.input, down = r.chance(0.6), input = { ...war.input, shapes: list, thrown: [], data: { ...data, fields: [], links: data.links.filter((l) => !down || l.faction !== 'res') } };
    const now = planSteps(input), out = r.shuffle(now.plan.links).slice(0, 1 + r.int(3)).map((e) => e.id);
    let next = skipLinks(input, now, out);
    if (r.chance(0.4)) next = keepOrder({ ...input, ...next }, planSteps({ ...input, ...next }).steps);
    const p = plan(next), got = read(p).plan, steps = (it) => { const x = planSteps({ ...input, shapes: it.shapes, route: it.route ?? null }); return [x.total.fields, x.plan.skipped.length, x.steps.map((s) => [s.portal.key, s.links.map((e) => e.id)])]; };
    fallen += out.some((id) => old.has(id));
    assert.deepEqual(steps(got), steps(p), 'seed ' + seed);
    assert.equal(revOf(got), revOf(p));
  }
  assert.ok(fallen > 100);
});

test('a broken route: what is wrong in it goes, the plan is taken', () => {
  for (const bad of [7, 'x', [], {}, { at: 5 }, { at: at(A), steps: 'x' }, { steps: [{ p: 0, to: [] }] }, { at: [null, { lat: 91, lng: 0 }], start: 0, end: 1 },
    { at: [{ lat: 1, lng: 361 }, { lat: '1', lng: 1 }, { lat: NaN, lng: 1 }], steps: [{ p: 0, to: [] }, { p: 1, to: [] }], start: 2 }]) {
    const got = edited(bad);
    assert.ok(got.ok, text(bad));
    assert.ok(!('route' in got.plan), text(bad));
  }
  const clean = (route) => cleanRoute({ at: at(A, B, C), ...route });
  assert.deepEqual(clean({ steps: [{ p: 0, to: [1, 1, 0, 9, -1, 1.5, '1', null, 2] }, { p: 1, to: [0] }, { p: 7, to: [0] }, { p: 1 }, null, { p: 2, to: [] }] }).steps,
    [{ p: 0, to: [1, 2] }, { p: 2, to: [] }]);
  assert.deepEqual(clean({ roles: [[0, 'in'], [0, 'out'], [1, 'both'], [2, '__proto__'], [9, 'in'], 'in', [1, 'out']] }).roles, [[0, 'in'], [1, 'out']]);
  assert.deepEqual(clean({ raze: [[[0, 1], 0], [[1, 0], 1], [[0], 0], [[0, 0], 0], [[0, 0, 1], 0], [[0, 1, 2], 2], [[0, 2], 1], [[1, 2], 9], [[1, 2]], [[1, 2, 0, 1], 1], 5] }).raze,
    [[[0, 1], 0], [[0, 1, 2], 2]]);
  assert.deepEqual(clean({ skip: [[0, 1], [1, 0], [2, 2], [0], [0, 1, 2], [0, 9], 'xy', [1, 2]] }).skip, [[0, 1], [2, 1]]);
  assert.equal(clean({ start: 3, end: '0' }), null);
  const proto = JSON.parse('{"__proto__":{"start":0},"at":[{"lat":1,"lng":2,"__proto__":{"id":"x"},"constructor":"y"}],"start":0,"polluted":1}');
  assert.deepEqual(Object.keys(cleanRoute(proto).at[0]), ['lat', 'lng']);
  assert.deepEqual([Object.keys(cleanRoute(proto)), ({}).start], [['at', 'start'], undefined]);
});

test('the limits of a route', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ lat: i / 100, lng: 5 }));
  const steps = (n) => Array.from({ length: n }, (_, i) => ({ p: i, to: [] }));
  assert.equal(cleanRoute({ at: many(3001), start: 2999, end: 3000 }).end, undefined);
  assert.equal(cleanRoute({ at: many(3001), start: 2999, end: 3000 }).start, 0);
  assert.equal(cleanRoute({ at: many(2500), steps: steps(2500) }).steps.length, 2000);
  const star = { at: many(1500), steps: [{ p: 0, to: Array.from({ length: 1400 }, (_, i) => i + 1) }, { p: 1, to: [2] }] };
  assert.deepEqual(cleanRoute(star).steps.map((s) => s.to.length), [LINKS_MAX]);
  assert.equal(cleanRoute({ at: many(2500), roles: Array.from({ length: 2500 }, (_, i) => [i, 'in']) }).roles.length, 2000);
  assert.equal(cleanRoute({ at: many(600), raze: Array.from({ length: 599 }, (_, i) => [[i, i + 1], null]) }).raze.length, 500);
  assert.equal(cleanRoute({ at: many(1500), skip: Array.from({ length: 1400 }, (_, i) => [i, i + 1]) }).skip.length, LINKS_MAX);
  const point = (extra) => cleanRoute({ at: [{ lat: 1, lng: 2, ...extra }], start: 0 }).at[0];
  assert.deepEqual(point({ id: 'x'.repeat(65), name: 5 }), { lat: 1, lng: 2 });
  assert.equal(point({ id: 'x'.repeat(64) }).id.length, 64);
  assert.equal(point({ name: 'я'.repeat(300) }).name.length, 200);
  assert.equal(point({ name: '<img src=x onerror=alert(1)>\u202e' }).name, '<img src=x onerror=alert(1)>'); // text, escaped where shown
});

test('the stored plan is checked the same way', () => {
  const world = createWorld(), t = world.openNew();
  t.plans.start({ shapes: drawing() });
  const { id } = t.plans.active(), key = 'nitc.plan.' + id;
  world.disk.data.set(key, text({ ...world.disk.json(key), route: { at: at(A, B), start: 9, roles: [[0, 'in'], [1, 'x']], junk: 1 }, later: 5 }));
  const p = world.openNew().plans.get(id);
  assert.deepEqual([p.route, p.later], [{ at: at(A), roles: [[0, 'in']] }, 5]);
  world.disk.data.set(key, text({ ...world.disk.json(key), route: 'junk' }));
  assert.ok(!('route' in world.openNew().plans.get(id)));
});

test('NITC 1.7.7 reads a plan with a route: its links and the order', () => {
  const base = drawing(), steps = [[C, A, B], [B, A], [D, A]].map(([p, ...to]) => ({ p, to }));
  const pinned = pinOrder(base, cleanRoute({ at: at(A), roles: [[0, 'in']] }), steps);
  const got = importJson({ text: writePlan(plan(pinned)), file: '' });
  const r = linkPlan(got.shapes), order = orderSteps(r, { links: [], fields: [], portals: [] });
  assert.ok(order.manual);
  const six = (p) => coordKey({ lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6 });
  // the ends of a link are its direction's business; the order is that of the links
  const id = (a, b) => [six(a), six(b)].sort().join('|');
  assert.deepEqual(order.steps.flatMap((s) => s.links.map((e) => e.id)), [id(C, A), id(C, B), id(B, A), id(D, A)]);
  assert.deepEqual(base, drawing()); // the shapes given are left as they were
});

test('an old plan is read as before and gets no route', () => {
  for (const old of Object.values(OLD)) {
    const { own, links, stops } = orderOf(old.shapes, undefined), parts = planParts(old.shapes);
    assert.equal(own, [...parts.values()].some((e) => e.step != null), old.name);
    for (const [id, e] of parts) assert.deepEqual([links.get(id)?.step ?? null, links.get(id)?.seq ?? null], [e.step, e.seq], old.name);
    assert.equal(stops.size, 0);
  }
  const world = createWorld();
  world.old([OLD.star, OLD.fields]);
  world.openNew();
  for (const p of world.stored()) assert.ok(!('route' in p));
});

test('the order of the list wins over the numbers in the shapes; both go together', () => {
  const { route, shapes: numbered } = pinOrder(drawing(), null, [{ p: D, to: [A] }, { p: E, to: [] }, { p: A, to: [B, C] }]);
  const got = orderOf(numbered, route);
  assert.deepEqual([got.own, got.stops], [true, new Map([[coordKey(E), 2]])]);
  assert.deepEqual([...got.links], [[linkKey(D, A), { step: 1, seq: 1 }], [linkKey(A, B), { step: 3, seq: 2 }], [linkKey(A, C), { step: 3, seq: 3 }]]);
  assert.deepEqual([...orderOf(numbered, null).links].sort(), [...got.links].sort()); // the copy says the same
  assert.equal(got.links.has(linkKey(B, C)), false); // not listed: goes where the app puts it
  // the shapes say otherwise: the list is read
  assert.deepEqual(orderOf(pinOrder(drawing(), null, [{ p: A, to: [B] }]).shapes, route), got);
  const back = pinOrder(numbered, route, null);
  assert.deepEqual([back.route, back.shapes], [null, drawing()]);
  assert.equal(orderOf(back.shapes, back.route).own, false);
  // the rest of what is pinned stays, on the route and on the links
  const kept = pinOrder([line(A, D, { nitc: { dir: [1], step: [4], seq: [2] } })], { at: at(A), start: 0, steps: [{ p: 0, to: [] }] }, null);
  assert.deepEqual([kept.route, kept.shapes[0].nitc], [{ at: at(A), start: 0 }, { dir: [1] }]);
});

test('packing what was opened gives the same route', () => {
  assert.deepEqual(packRoute(openRoute(full())), full());
  assert.equal(packRoute(openRoute(null)), null);
  assert.deepEqual(routeOf(full(), new Set([linkKey(A, B), linkKey(B, C), linkKey(A, C), linkKey(A, D)])), full());
});

// ---- several tabs and versions of the plan ----
function open() {
  const world = createWorld(), t = world.openNew();
  t.plans.start({ shapes: drawing() });
  return { world, t, id: t.plans.active().id };
}
const listen = (t) => { t.changes = 0; t.bus.on('routeChanged', () => { t.changes++; t.model = t.plans.active().shapes; }); return t; };
const order = (t, ...steps) => { const p = t.plans.active(), { route, shapes: next } = pinOrder(p.shapes, p.route, steps.map(([a, ...to]) => ({ p: a, to }))); t.plans.setRoute(route, { shapes: next }); };

test('the route is saved once and told; as a part of an edit it waits for the drawing', () => {
  const { world, t, id } = open();
  listen(t);
  let writes = 0;
  const { setItem } = t.tab.storage;
  t.tab.storage.setItem = (k, v) => { writes++; setItem(k, v); };
  order(t, [D, A], [C, A, B], [B, A]);
  assert.deepEqual([writes, t.changes, world.plan(id).route.steps.length], [1, 1, 3]);
  assert.deepEqual(world.plan(id).shapes, t.model);
  t.plans.setRoute({ at: at(A), start: 0 }, { save: false });
  assert.deepEqual([writes, t.changes, world.plan(id).route.steps.length], [1, 1, 3]);
  t.draw(() => {}); // even if the lines came out the same
  assert.deepEqual([writes, world.plan(id).route], [2, { at: at(A), start: 0 }]);
  t.draw(() => {});
  assert.equal(writes, 2);
  t.plans.setRoute(null);
  assert.ok(!('route' in world.plan(id)));
});

test('two tabs: a route here and the place on the map there are both kept', () => {
  const { world, t, id } = open(), other = world.openNew();
  order(t, [D, A], [C, A, B], [B, A]);
  world.map.lat = 60;
  other.plans.select('none'); // nothing
  other.plans.start(); // leaving writes the place
  t.plans.setRoute({ ...t.plans.active().route, start: 0 });
  assert.equal(world.stored().filter((p) => p.shapes.length).length, 1);
  assert.equal(world.plan(id).route.start, 0);
});

test('two tabs: the place changed there does not bring back the route that was', () => {
  const { world, t, id } = open();
  t.plans.setRoute({ at: at(A), start: 0 });
  const other = world.openNew();
  world.map.lat = 60;
  other.plans.start();
  t.plans.setRoute({ at: at(B), start: 0 });
  assert.deepEqual(world.plan(id).route, { at: at(B), start: 0 });
  world.map.lat = 61;
  other.plans.select('none');
  other.plans.start();
  assert.deepEqual([world.plan(id).route, t.plans.active().route], [{ at: at(B), start: 0 }, { at: at(B), start: 0 }]);
  assert.equal(world.stored().filter((p) => p.shapes.length).length, 1);
});

test('two tabs, a route in each: two plans', () => {
  const { world, t, id } = open(), other = world.openNew();
  order(t, [D, A], [C, A, B], [B, A]);
  other.plans.setRoute({ at: at(A), end: 0 });
  const [mine, theirs] = [world.plan(id), world.stored().find((p) => p.id !== id)];
  assert.deepEqual([mine.route.steps.length, theirs.route], [3, { at: at(A), end: 0 }]);
  assert.equal(other.plans.active().id, theirs.id);
});

test('only the route changed in another tab: a recount and a notice, the drawing is not loaded anew', () => {
  const { world, t } = open(), other = listen(world.openNew());
  const loads = other.loads;
  order(t, [D, A], [C, A, B], [B, A]);
  other.deliver();
  assert.deepEqual([other.loads, other.changes, other.notices], [loads, 1, ['План изменён в другой вкладке']]);
  assert.deepEqual([other.plans.active().route, other.model], [t.plans.active().route, t.plans.active().shapes]);
  // only the place on the map: nothing to tell
  world.map.lat = 61;
  t.plans.start();
  other.deliver();
  assert.deepEqual([other.loads, other.changes, other.notices.length], [loads, 1, 1]);
  assert.equal(other.model, other.plans.active().shapes);
});

test('where to begin, set in another tab with the drawing as it was: a recount too', () => {
  const { world, t } = open(), other = listen(world.openNew()), was = JSON.stringify(other.model);
  t.plans.setRoute({ at: at(A), start: 0 });
  other.deliver();
  assert.deepEqual([other.changes, other.plans.active().route, JSON.stringify(other.model)], [1, { at: at(A), start: 0 }, was]);
});

test('the plan changed in 1.7.7 while here only its route did: two plans', () => {
  const world = createWorld();
  const old = { ...structuredClone(OLD.drawn), shapes: drawing() };
  world.old([old]);
  const t = world.openNew();
  t.plans.select(old.id);
  t.plans.setRoute({ at: at(A), start: 0 });
  world.old([{ ...old, shapes: [...drawing(), line(B, E)] }]);
  t.plans.syncOld();
  const [ours, came] = [world.plan(old.id), world.stored().find((p) => p.id !== old.id)];
  assert.deepEqual([ours.route, ours.shapes.length, came?.route, came?.shapes.length], [{ at: at(A), start: 0 }, 2, undefined, 3]);
});

test('replaced, copied and parted, the plan takes its route along', () => {
  const { world, t, id } = open();
  order(t, [D, A], [far], [C, A, B], [B, A]);
  const mine = t.plans.active().route;
  t.plans.duplicate(id);
  const copy = world.stored().find((p) => p.id !== id);
  assert.deepEqual(copy.route, mine);
  assert.notEqual(t.plans.get(copy.id).route, mine);
  // received: on our exact points, those outside the drawing too
  const file = read(world.plan(id)).plan;
  assert.notDeepEqual(file.route.at, mine.at);
  t.plans.replace(id, file);
  assert.deepEqual(world.plan(id).route, mine);
  const { route: _, ...bare } = file;
  t.plans.replace(id, bare);
  assert.ok(!('route' in world.plan(id)));
  t.plans.setRoute(mine);
  // parted: deleted in another tab, kept here
  const other = world.openNew();
  other.plans.remove(id);
  t.plans.setRoute({ ...mine, start: 0 });
  assert.equal(t.plans.active().route.start, 0);
  assert.notEqual(t.plans.active().id, id);
});

test('the difference says the steps have changed, and the directions only when they have', () => {
  const steps = 'Изменены шаги: порядок, остановки или пропуски', turned = 'Изменены направления или порядок бросков';
  const lines = (a, b) => diffLines(planDiff(plan(a), plan(b)), () => '');
  const pinned = pinOrder(drawing(), null, [{ p: D, to: [A] }, { p: C, to: [A, B] }, { p: B, to: [A] }]);
  assert.deepEqual(lines({}, { route: { at: at(A), roles: [[0, 'in']] } }), [steps]);
  assert.deepEqual(lines({}, pinned), [steps]);
  assert.deepEqual(lines(pinned, pinned), ['Линки те же, изменены цвета или другие детали']);
  const other = pinOrder(drawing(), null, [{ p: C, to: [A, B] }, { p: D, to: [A] }, { p: B, to: [A] }]);
  other.shapes[1] = { ...other.shapes[1], nitc: { ...other.shapes[1].nitc, dir: [1] } };
  assert.deepEqual(lines(pinned, other), [turned, steps]);
});
