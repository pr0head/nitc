import test from 'node:test';
import assert from 'node:assert/strict';
import { directLinks } from '../src/plugins/link-directions.js';
import { orderSteps } from '../src/plugins/draw-linkorder.js';
import { planLinks } from '../src/plugins/link-plan.js';
import { changeRoute } from '../src/plugins/plan-route.js';
import { coordKey as key } from '../src/game/link-rules.js';
import { directLinks as directBefore } from './fixtures/directions-before.js';
import { orderSteps as orderBefore } from './fixtures/order-before.js';
import { emptyMap, pinSome, randomPlan, rng } from './fixtures/random-plans.js';

const steps = (order) => order.steps.map((s) => [s.n, s.portal.key, s.links.map((e) => e.id), s.bad, s.lost.map((f) => f.edges.join()), s.fields.map((f) => f.edges.join()), Math.round(s.dist)]);

test('Ш1 a plan with nothing new in it is ordered as before', () => {
  for (let seed = 1; seed <= 1000; seed++) {
    const r = rng(seed), plan = randomPlan(r), shapes = pinSome(r, plan, r.pick([{}, { dir: 0.3 }, { step: 0.7 }, { dir: 0.4, step: 0.4 }]));
    const data = emptyMap(plan.portals), got = planLinks(shapes, data, { faction: 'res' });
    const thrown = r.chance(0.5) ? r.shuffle(got.links.map((e) => e.id)).slice(0, r.int(got.links.length + 1)) : [];
    const was = steps(orderBefore(got, data, thrown)), now = orderSteps(got, data, thrown);
    assert.deepEqual(steps(now), was, 'seed ' + seed);
  }
});

// links between portals of random degrees: what the app would choose for them
function layout(r) {
  const n = 3 + r.int(14), portals = Array.from({ length: n }, (_, i) => ({ key: 'k' + i, deg: 0, inc: 0, out: 0, mine: r.chance(0.6), range: r.chance(0.2) ? 50 : 1000 }));
  const links = [], have = new Set();
  const hub = r.chance(0.5) ? portals[0] : null;
  for (let i = n * 2; i > 0; i--) {
    const a = hub ?? r.pick(portals), b = r.pick(portals), id = [a.key, b.key].sort().join('|');
    if (a === b || have.has(id)) continue;
    have.add(id); a.deg++; b.deg++;
    links.push({ id, a, b, len: 10 + r.int(100), pin: r.chance(0.15) ? r.pick([a, b]) : null });
  }
  if (hub && r.chance(0.5)) for (const p of portals.slice(1)) p.deg = 30; // all goes from the hub
  const hold = new Map(links.filter(() => r.chance(0.15)).map((e) => [e.id, r.pick([e.a, e.b]).key]));
  return { portals, links, rules: { hold, limit: 8, ours: (p) => p.mine, reach: (p, len) => len <= p.range } };
}
const directed = ({ links }) => links.map((e) => e.id + '>' + e.from.key);

test('Ш2 without roles the directions are chosen as before', () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const one = layout(rng(seed)), two = layout(rng(seed));
    directBefore(one.links, one.portals, one.rules);
    directLinks(two.links, two.portals, { ...two.rules, roles: seed % 2 ? new Map() : undefined });
    assert.deepEqual(directed(two), directed(one), 'seed ' + seed);
    assert.deepEqual(two.portals, one.portals);
  }
});

test('Ш2 an arrow is stronger than the linking, the linking than a role, a role than the app', () => {
  const p = (k, deg) => ({ key: k, deg, inc: 0, out: 0 });
  const rules = { ours: () => true, reach: () => true, limit: 8 };
  const go = ({ pin, hold, roles, reach }) => {
    const a = p('a', 1), b = p('b', 5), e = { id: 'a|b', a, b, len: 10, pin: pin === 'b' ? b : null };
    directLinks([e], [a, b], { ...rules, ...(reach && { reach }), hold: new Map(hold ? [['a|b', hold]] : []), roles: new Map(Object.entries(roles ?? {})) });
    return e.from.key;
  };
  assert.equal(go({}), 'a');
  for (const roles of [{ b: 'out' }, { a: 'in' }, { a: 'in', b: 'out' }]) {
    assert.equal(go({ roles }), 'b');
    assert.equal(go({ roles, hold: 'a' }), 'a');
    assert.equal(go({ roles: { a: 'out' }, hold: 'a', pin: 'b' }), 'b');
    assert.equal(go({ roles, reach: (q) => q.key !== 'b' }), 'b'); // the player's word, even past the reach
  }
  assert.equal(go({ roles: { a: 'out', b: 'out' } }), 'a'); // they argue: the app decides
  assert.equal(go({ roles: { a: 'in', b: 'in' } }), 'a');
});

test('Ш2 over the limit the links without a role are given away first', () => {
  const hub = { key: 'hub', deg: 0, inc: 0, out: 0 }, points = Array.from({ length: 11 }, (_, i) => ({ key: 'p' + i, deg: 20, inc: 0, out: 0 }));
  const make = () => points.map((b) => ({ id: b.key, a: hub, b, len: 10, pin: null }));
  const run = (roles) => {
    for (const x of [hub, ...points]) x.inc = x.out = 0;
    const links = make();
    directLinks(links, [hub, ...points], { ours: () => true, reach: () => true, limit: 8, roles: new Map(roles) });
    return links.filter((e) => e.from !== hub).map((e) => e.b.key);
  };
  assert.deepEqual(run([['p0', 'in'], ['p1', 'in'], ['p2', 'in']]), ['p3', 'p4', 'p5']);
  assert.deepEqual(run([['hub', 'out']]), ['p0', 'p1', 'p2']); // «Кидает 8, ещё 3 принимает»
});

const start = (plan, data, opts, thrown = []) => orderSteps(plan, data, thrown, opts).steps.map((s) => s.portal.key);

test('Ш3 the walk begins and ends where the player says, until something is thrown', () => {
  let own = 0, without = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed), plan = randomPlan(r), data = emptyMap(plan.portals), got = planLinks(plan.shapes, data, { faction: 'res' });
    const auto = start(got, data, {});
    const first = r.pick(got.portals).key, last = r.pick(got.portals).key, has = (k) => auto.includes(k);
    const now = start(got, data, { start: first, end: last });
    assert.deepEqual([...now].sort(), [...auto].sort());
    if (has(first)) { own++; assert.equal(now[0], first, 'seed ' + seed); } else without++;
    if (has(last) && last !== first && now.length > 1) assert.equal(now.at(-1), last, 'seed ' + seed);
    // one portal for both: the beginning wins
    assert.deepEqual(start(got, data, { start: first, end: first }), start(got, data, { start: first }));
    // begun already: the start is no more, the end still is
    const thrown = [r.pick(got.links).id];
    assert.deepEqual(start(got, data, { start: first }, thrown), start(got, data, {}, thrown));
  }
  assert.ok(own > 100 && without > 50);
});

test('Ш3 a start without links of its own: the nearest step to it is the first', () => {
  const at = (id, lat, lng) => ({ id, name: id, lat, lng, faction: 'res', level: 8, resoCount: 8 });
  const [a, b, c, d] = [at('a', 55, 37), at('b', 55, 37.1), at('c', 55.05, 37), at('d', 55.05, 37.1)];
  const line = (x, y) => ({ type: 'polyline', latLngs: [x, y], nitc: { dir: [1] } });
  const data = emptyMap([a, b, c, d]), got = planLinks([line(a, b), line(c, d)], data, { faction: 'res' });
  assert.deepEqual(start(got, data, { start: key(b) }), [key(a), key(c)]);
  assert.deepEqual(start(got, data, { start: key(d) }), [key(c), key(a)]);
});

test('Ш3 the player\'s list is stronger than the start and the end', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const r = rng(seed), plan = randomPlan(r), shapes = pinSome(r, plan, { step: 1 }), data = emptyMap(plan.portals);
    const route = changeRoute(null, (open, note) => { open.start = note(r.pick(plan.portals)); open.end = note(r.pick(plan.portals)); });
    const got = planLinks(shapes, data, { faction: 'res', route });
    assert.deepEqual(start(got, data, { start: key(route.at[route.start]), end: key(route.at[route.end]) }), start(got, data, {}));
  }
});
