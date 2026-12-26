import test from 'node:test';
import assert from 'node:assert/strict';
import { directLinks } from '../src/plugins/link-directions.js';
import { orderSteps } from '../src/plugins/draw-linkorder.js';
import { planLinks } from '../src/plugins/link-plan.js';
import { changeRoute } from '../src/plugins/plan-route.js';
import { coverOf, fieldsOf, linkName, lostIn, nameOf, planSteps, quoted, shortText, taskText } from '../src/plugins/plan-steps.js';
import { keepOrder, priceOf, setRaze, skipLinks } from '../src/plugins/plan-edits.js';
import { eachSide } from '../src/plugins/plan-format.js';
import { distanceM } from '../src/map/geo.js';
import { coordKey as key, linkKey } from '../src/game/link-rules.js';
import { directLinks as directBefore } from './fixtures/directions-before.js';
import { orderSteps as orderBefore } from './fixtures/order-before.js';
import { emptyMap, pinSome, randomPlan, randomWar, rng, walkSteps } from './fixtures/random-plans.js';

const steps = (order) => order.steps.map((s) => [s.n, s.portal.key, s.links.map((e) => e.id), s.bad, s.lost.filter((f) => !f.implicit).map((f) => f.edges.join()), s.fields.map((f) => [...f.edges].sort().join()).sort(), Math.round(s.dist)]);

test('Ш1 a plan with nothing new in it is ordered as before', () => {
  for (let seed = 1; seed <= 1000; seed++) {
    const r = rng(seed), plan = randomPlan(r), shapes = pinSome(r, plan, r.pick([{}, { dir: 0.3 }, { step: 0.7 }, { dir: 0.4, step: 0.4 }]));
    const data = emptyMap(plan.portals), got = planLinks(shapes, data, { faction: 'res' });
    const thrown = r.chance(0.5) ? r.shuffle(got.links.map((e) => e.id)).slice(0, r.int(got.links.length + 1)) : [];
    const was = steps(orderBefore(got, data, thrown));
    assert.deepEqual(steps(orderSteps(got, data, thrown)), was, 'seed ' + seed);
    const all = planSteps({ shapes, thrown, faction: 'res', data, stock: () => 99, usual: true });
    assert.deepEqual(steps(all).map((s) => s.toSpliced(5, 1)), was.map((s) => s.toSpliced(5, 1)), 'seed ' + seed);
    if (!all.total.bad.length) assert.deepEqual(steps(all), was, 'seed ' + seed); // the fields too
    assert.ok(all.steps.every((s) => !s.stop && !s.tasks.length));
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
    one.rules.hold = two.rules.hold = new Map(); // those of the linking: below
    directBefore(one.links, one.portals, one.rules);
    directLinks(two.links, two.portals, { ...two.rules, roles: seed % 2 ? new Map() : undefined });
    assert.deepEqual(directed(two), directed(one), 'seed ' + seed);
    assert.deepEqual(two.portals, one.portals);
  }
});

test('the directions the linking goes by stay while they can be thrown, else are chosen anew', () => {
  let kept = 0, far = 0, over = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const { portals, links, rules } = layout(rng(seed)), r = rng(seed + 9999), up = new Set(links.filter(() => r.chance(0.2)).map((e) => e.id));
    if (seed % 3 === 0) for (const e of links) rules.hold.set(e.id, links.every((x) => x.a === links[0].a) ? e.a.key : r.pick([e.a, e.b]).key);
    directLinks(links, portals, { ...rules, stands: (id) => up.has(id) });
    for (const e of links) {
      const by = rules.hold.get(e.id), to = by === e.a.key ? e.b : e.a, from = by === e.a.key ? e.a : e.b;
      if (!by || e.pin) continue;
      if (up.has(e.id)) assert.equal(e.from, from, 'seed ' + seed); // thrown already
      else if (!rules.reach(from, e.len) && rules.reach(to, e.len)) { far += e.from === to; assert.equal(e.held ?? false, false); }
      else if (e.from === from) kept++;
      else { over++; assert.ok(from.out >= 8 && rules.reach(to, e.len), 'seed ' + seed); }
    }
  }
  assert.ok(kept > 500 && far > 50 && over > 20, [kept, far, over].join());
});

test('Ш2 an arrow is stronger than a role, a role than the linking, the linking than the app', () => {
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
    assert.equal(go({ roles, hold: 'a' }), 'b');
    assert.equal(go({ roles: { a: 'out' }, hold: 'a', pin: 'b' }), 'b');
    assert.equal(go({ roles, reach: (q) => q.key !== 'b' }), 'b'); // the player's word, even past the reach
  }
  assert.equal(go({ roles: { a: 'out', b: 'out' } }), 'a'); // they argue: the app decides
  assert.equal(go({ roles: { a: 'in', b: 'in' } }), 'a');
  assert.equal(go({ hold: 'b' }), 'b');
  assert.equal(go({ hold: 'b', roles: { a: 'in', b: 'in' } }), 'b');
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

// ---- the tasks ----
const at = (id, lat, lng, faction = 'res', resoCount = 8) => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: faction === 'neu' ? 0 : 8, resoCount });
const line = (a, b, nitc) => ({ type: 'polyline', color: '#a24ac3', latLngs: [a, b].map(({ lat, lng }) => ({ lat, lng })), ...(nitc && { nitc }) });
const tri = (...v) => ({ type: 'polygon', color: '#a24ac3', latLngs: v.map(({ lat, lng }) => ({ lat, lng })) });
const from = (a, b, step) => line(a, b, { dir: [1], ...(step && { step: [step] }) }); // a throws
const link = (a, b, faction = 'enl') => ({ id: a.id + b.id, a, b, faction });
const field = (v, faction = 'enl') => ({ id: v.map((p) => p.id).join(''), v, faction });
const world = (portals, over = {}) => ({ portals, corners: [], links: [], fields: [], names: new Map(portals.map((p) => [key(p), p.name])), ...over });
const run = (shapes, data, over = {}) => ({ shapes, faction: 'res', data, ...over });
const show = (got) => got.steps.map((s) => `${s.portal.name}: ${[...s.tasks.map(taskText), ...s.links.map((e) => '→' + e.to.name)].join(', ')}`);
const with_ = (route, fn) => changeRoute(route, fn);
// the throws that can't be made whatever is done: from under a field of the player's own that stands
function bads(got) {
  assert.ok(got.total.bad.every(({ by }) => 'cover' in by || by.self));
  return new Set(got.total.bad.map((b) => b.e.id));
}
const keep = (input, got = planSteps(input)) => ({ ...input, ...keepOrder(input, got.steps) });

test('Ш4 the list walked on the spot: every throw can be made, in the end every link stands, and as many fields as were counted', () => {
  for (let seed = 1; seed <= 4000; seed++) {
    const war = randomWar(rng(seed)), got = planSteps(war.input), built = {};
    assert.equal(walkSteps(war, got.steps, bads(got), built), '', 'seed ' + seed);
    assert.equal(got.total.fields, built.fields, 'seed ' + seed);
    assert.equal(got.steps.filter((s) => s.stop).length, new Set(got.steps.filter((s) => s.stop).map((s) => s.portal.key)).size, 'seed ' + seed);
  }
});

test('Ш5 what stands on the map counts as thrown before it is marked: opening the linking changes no step', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const { input } = randomWar(rng(seed)), said = (x) => planSteps(x).steps.map((s) => [s.portal.key, s.done, s.tasks.map(taskText), s.links.map((e) => e.id)]);
    const up = input.data.links.filter((l) => l.faction === 'res').map((l) => linkKey(l.a, l.b));
    assert.deepEqual(said({ ...input, thrown: [] }), said({ ...input, thrown: up }), 'seed ' + seed);
  }
});

test('Ш5 no tasks in the finished steps but the last, where the player stands, none lost, no empty stops; the throws in their own order', () => {
  let stays = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const { input } = randomWar(rng(seed)), got = planSteps(input), tell = 'seed ' + seed;
    const done = (s) => s.links.length > 0 && s.links.every((e) => got.standing.has(e.id));
    for (const s of got.steps) {
      const last = s.links.some((e) => e.id === got.marks.at(-1));
      if (last && done(s) && s.tasks.length) stays++;
      assert.ok(!done(s) || !s.tasks.length || last, tell);
      assert.ok(s.links.length || s.tasks.length, tell);
      assert.deepEqual(s.done, done(s) && !s.tasks.length, tell);
    }
    // the stops of the app stand after what is finished
    if (!got.own) {
      const open = got.steps.findIndex((s) => s.todo.length), head = got.steps.slice(0, Math.max(0, open));
      assert.ok(head.every((s, i) => s.done || !head.slice(i).some((x) => x.done)), tell);
    }
    assert.ok(Math.abs(got.total.path - got.steps.slice(1).reduce((m, s, i) => m + distanceM([got.steps[i].portal.lat, got.steps[i].portal.lng], [s.portal.lat, s.portal.lng]), 0)) < 1e-6, tell);
    // the same land, all of it ours: what is left are the throws. Their order is
    // that of the plan without tasks on the map as it will be
    const throws = got.steps.flatMap((s) => s.links.map((e) => e.id + '>' + e.from.key));
    assert.deepEqual(throws, got.plan.order.steps.flatMap((s) => s.links.map((e) => e.id + '>' + e.from.key)), tell);
    assert.equal(new Set(throws).size, got.plan.links.length, tell);
    // each portal's tasks are in one place
    const homes = got.steps.filter((s) => s.tasks.length).map((s) => s.portal.key);
    assert.equal(new Set(homes).size, homes.length, tell);
    assert.deepEqual(got.steps.map((s) => s.n), got.steps.map((_, i) => i + 1));
  }
  assert.ok(stays > 20, String(stays));
});

const [A, B, C, D] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('D', 2, 5)];
const part = (p, resoCount) => ({ ...p, resoCount });
const neu = (p) => ({ ...p, faction: 'neu', level: 0, resoCount: 0 });
const enl = (p) => ({ ...p, faction: 'enl' });

test('Ш6 all tasks of a portal together; the resonators where they are needed first', () => {
  const plan = [from(A, B, 1), from(B, C, 2)], none = () => 0;
  assert.deepEqual(show(planSteps(run(plan, world([A, part(B, 5), C])))), ['B: поставить 8 резонаторов', 'A: →B', 'B: →C']);
  assert.deepEqual(show(planSteps(run(plan, world([A, B, part(C, 5)])))), ['C: поставить 8 резонаторов', 'A: →B', 'B: →C']); // the shortest way round
  assert.deepEqual(show(planSteps(run(plan, world([part(A, 7), B, C])))), ['A: поставить 8 резонаторов, →B', 'B: →C']);
  assert.deepEqual(show(planSteps(run(plan, world([A, enl(B), neu(C)]), { stock: none }))),
    ['C: захватить, взять 1 ключ', 'B: снести и захватить, взять 1 ключ', 'A: →B', 'B: →C']);
  // two keys, one in hand: the other is taken on the way to the throw that needs it
  const onto = [from(A, D, 1), from(B, D, 2)];
  assert.deepEqual(show(planSteps(run(onto, world([A, B, D]), { stock: () => 1 }))), ['A: →D', 'D: взять 1 ключ', 'B: →D']);
  // a portal of ours losing its resonators keeps its links
  const got = planSteps(run([tri(A, B, C)], world([part(A, 3), B, C], { links: [link(A, B, 'res')] })));
  assert.equal(got.standing.has(linkKey(A, B)), true);
});

test('Ш6 grey portals and incomplete ones, at both ends of a link; keys on the way', () => {
  const none = () => 0, K = at('K', 4, 5);
  // a grey source is taken at its own step, a grey target before the first throw onto it
  assert.deepEqual(show(planSteps(run([from(A, B)], world([neu(A), B])))), ['A: захватить, →B']);
  assert.deepEqual(show(planSteps(run([from(A, B, 1), from(B, C, 2)], world([A, neu(B), C]), { stock: (id) => (id === 'B' ? 0 : null) }))),
    ['B: захватить, взять 1 ключ', 'A: →B', 'B: →C']);
  // one that only takes links needs all its resonators as well; of an unseen one nothing is said
  const [stop, ...rest] = planSteps(run([from(A, B, 1), from(A, C, 1)], world([A, neu(B)], { corners: [{ id: 'C', lat: C.lat, lng: C.lng }] }))).steps;
  assert.deepEqual([stop.portal.name, stop.tasks.map(({ kind, capture, deploy }) => ({ kind, capture, deploy })), rest.length], ['B', [{ kind: 'own', capture: true, deploy: true }], 1]);
  assert.deepEqual(show(planSteps(run([from(part(A, 4), B)], world([part(A, 4), B])))), ['A: поставить 8 резонаторов, →B']);
  assert.deepEqual(show(planSteps(run([from(A, B)], world([A, part(B, 4)])))), ['B: поставить 8 резонаторов', 'A: →B']);
  // a visit there is before the key is short is used for it, and the links thrown don't count
  const onto = [from(A, K, 1), from(K, D, 2), from(B, K, 3), from(C, K, 4)];
  assert.deepEqual(show(planSteps(run(onto, world([A, B, C, D, K]), { thrown: [linkKey(A, K)], stock: (id) => (id === 'K' ? 1 : null) }))),
    ['A: →K', 'K: взять 1 ключ, →D', 'B: →K', 'C: →K']);
  // the keys aren't known: that is not none
  assert.ok(planSteps(run(onto, world([A, B, C, D, K]))).steps.every((s) => !s.tasks.length));
  assert.deepEqual(planSteps(run(onto, world([A, B, C, D, K]), { stock: none })).steps[0].tasks.map(taskText), ['взять 3 ключа']);
});

const cover = (n) => Array.from({ length: n }, (_, i) => field([at('W', -10, -20, 'enl'), at('V', -10, 40, 'enl'), at('T' + i, 40 + i, 5, 'enl')]));
test('Ш7 a big field, ten of them on one base: one stop; a field of the plan\'s own links is nobody\'s hurdle', () => {
  const plan = [tri(A, B, C), line(A, D)];
  for (const n of [1, 10]) {
    const got = planSteps(run(plan, world([A, B, C, D], { fields: cover(n) })));
    const stops = got.steps.filter((s) => s.stop);
    assert.deepEqual([stops.length, got.steps[0].stop, got.hurdles.length, got.total.fields], [1, true, n, 1]);
    assert.ok(got.hurdles.every((h) => h.portal === stops[0].portal && h.step === stops[0]));
  }
  const own = planSteps(run(plan, world([A, B, C, D], { links: [link(A, B, 'res'), link(B, C, 'res'), link(C, A, 'res')], fields: [field([A, B, C], 'res')] })));
  assert.deepEqual([own.hurdles.length, own.steps.filter((s) => s.stop).length], [0, 0]);
  const inner = planSteps(run([tri(A, B, C), from(D, A)], world([A, B, C, D], { links: [link(A, B, 'res'), link(B, C, 'res'), link(C, A, 'res')], fields: [field([A, B, C], 'res')] })));
  assert.deepEqual([inner.hurdles.length, inner.steps.at(-1).bad, inner.total.bad.length], [0, { by: null }, 1]);
});

const X = at('X', -5, 5, 'enl'), Y = at('Y', 20, 5, 'enl'); // X–Y runs across A–B
test('Ш8 whom to take down: the player\'s pick, others, a portal taken anyway, the nearer of equal ones', () => {
  const plan = [from(A, B)], data = world([A, B], { links: [link(X, Y)], names: new Map([[key(X), 'X'], [key(Y), 'Y']]) });
  const pick = (portal) => with_(null, (open, note) => { const ends = [note(X), note(Y)]; open.raze.set([...ends].sort().join('|'), { ends, portal: portal && note(portal) }); });
  assert.deepEqual(show(planSteps(run(plan, data))), ['X: снести', 'A: →B']);
  assert.deepEqual(show(planSteps(run(plan, data, { route: pick(Y) }))), ['Y: снести', 'A: →B']);
  const others = planSteps(run(plan, data, { route: pick(null) }));
  assert.deepEqual([show(others), others.hurdles[0].others, others.total.bad.length], [['A: →B'], true, 0]);
  // Y is taken for the plan
  const more = [from(A, B, 1), from(A, Y, 2)];
  assert.deepEqual(show(planSteps(run(more, world([A, B, Y], { links: [link(X, Y)] })))), ['Y: снести и захватить', 'A: →B', 'A: →Y']);
  // two links across: their common portal, though another is nearer
  const Z = at('Z', 21, 6, 'enl');
  assert.deepEqual(coverOf([['a', 'x'], ['b', 'x'], ['c', 'd', 'x']], (k) => (k === 'x' ? 9 : 1)), ['x']);
  assert.deepEqual(coverOf([['a', 'b', 'c']], (k) => ({ a: 3, b: 1, c: 2 })[k]), ['b']);
  assert.deepEqual(show(planSteps(run(plan, world([A, B], { links: [link(at('X', -5, 5, 'enl'), Z), link(at('U', -5, 6, 'enl'), Z)], names: new Map([[key(Z), 'Z']]) })))), ['Z: снести', 'A: →B']);
  // whose the agent is isn't known: no tasks, and the throw can't be counted on
  const lost = planSteps(run([from(A, B), from(B, C)], world([A, neu(B), part(C, 4)], { links: [link(X, Y)] }), { faction: null, stock: () => 0 }));
  assert.deepEqual([lost.steps.some((s) => s.tasks.length), lost.total.bad.length], [false, 1]);
});

test('a portal is called by what is known of it, never by its coordinates', () => {
  const data = world([A, B], { links: [link(X, Y)], names: new Map([[key(Y), 'Y']]), whole: () => 5 }), bare = at('none', 6, 6);
  const go = (naming) => planSteps(run([tri(A, B, bare)], data, { naming }));
  const [h] = go().hurdles, vertex = go().plan.portals.find((p) => p.key === key(bare));
  assert.deepEqual([h.ends.map(nameOf), linkName(h.ends), quoted(h.ends[0], true)], [['Портал без имени', 'Y'], 'линк с «Y»', 'портала без имени']);
  assert.deepEqual([nameOf(vertex), quoted(vertex)], ['Вершина без портала', 'вершина без портала']);
  const [named] = go((p) => (p.id === 'X' ? 'Театр' : '')).hurdles;
  assert.equal(linkName(named.ends), 'линк «Театр» – «Y»');
  assert.equal(nameOf(planSteps(run([tri(A, B, bare)], { ...data, whole: () => 0 })).plan.portals.find((p) => p.key === key(bare))), 'Портал без имени');
});

const same = (a, b) => assert.deepEqual([show(b), b.steps.map((s) => [s.n, s.bad, Math.round(s.dist)]), b.total.fields, Math.round(b.total.path)],
  [show(a), a.steps.map((s) => [s.n, s.bad, Math.round(s.dist)]), a.total.fields, Math.round(a.total.path)]);
test('Ш9 the order kept and read again is the same list, the stops in it too', () => {
  let stops = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const { input } = randomWar(rng(seed)), got = planSteps(input), again = planSteps(keep(input, got));
    try { same(got, again); } catch (e) { e.message = `seed ${seed}: ${e.message}`; throw e; }
    assert.ok(again.own && again.steps.every((s) => !s.late));
    stops += got.steps.filter((s) => s.stop).length;
  }
  assert.ok(stops > 1000);
});

// each link by itself, in any order and either way, with what is pinned to it. (Steps of the
// player's with one number go in the order they are drawn in: no such here)
function asLines(r, shapes) {
  const sides = new Map();
  eachSide(shapes, (id, s, i) => {
    const e = sides.get(id) ?? { v: [s.latLngs[i], s.latLngs[(i + 1) % s.latLngs.length]] }, n = s.nitc ?? {};
    if (n.dir?.[i] != null) e.from ??= key(s.latLngs[(i + (n.dir[i] ? 0 : 1)) % s.latLngs.length]);
    sides.set(id, e);
  });
  const capture = shapes.find((s) => s.nitc?.capture)?.nitc.capture;
  return r.shuffle([...sides.values()]).map(({ v, from }, i) => {
    const [a, b] = r.chance(0.5) ? v : [v[1], v[0]];
    return line(a, b, { ...(from && { dir: [from === key(a) ? 1 : 0] }), ...(!i && capture && { capture }) });
  });
}

test('one count of fields: a plan drawn with lines and with triangles has the same numbers, on the map and in the list of plans', () => {
  for (let seed = 1; seed <= 1500; seed++) {
    const r = rng(seed), war = randomWar(r, { order: false }), it = war.input, other = { ...it, shapes: asLines(r, it.shapes) }, a = planSteps(it), b = planSteps(other);
    const said = ({ total: t, steps }) => [t.fields, t.of, t.ap, Math.round(t.path), steps.map((s) => [s.portal.key, s.links.map((e) => e.to.key), s.fields.length])];
    assert.deepEqual(said(b), said(a), 'seed ' + seed);
    assert.equal(fieldsOf(other.shapes), fieldsOf(it.shapes), 'seed ' + seed);
  }
});

test('the most a plan comes to: closed in full by an order of the app, with nothing on the map; never less than what is on offer', () => {
  let short = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const r = rng(seed), plan = randomPlan(r), shapes = pinSome(r, plan, r.pick([{}, { dir: 0.5 }, { step: 0.7, dir: 0.3 }])), bare = shapes.map(({ nitc, ...s }) => s), most = fieldsOf(shapes);
    const own = shapes.map((s) => (s.nitc?.dir ? { ...s, nitc: { dir: s.nitc.dir } } : { ...s, nitc: {} })), data = emptyMap(plan.portals), war = { ...plan, camp: [], up: [], enemy: [], stood: [], keys: null, input: { data } };
    const walked = [shapes, own, bare].map((list) => {
      const got = planSteps({ shapes: list, faction: 'res', data }), built = {};
      assert.equal(walkSteps(war, got.steps, bads(got), built), '', 'seed ' + seed);
      return built.fields;
    });
    assert.equal(most, Math.max(...walked), 'seed ' + seed);
    assert.ok(planSteps({ shapes, faction: 'res', data }).total.of === most);
    if (walked[0] < most) short++;
  }
  assert.ok(short > 50, short);
});

test('Ш10 a stop put later than it is needed stands before the step that needs it', () => {
  let late = 0, gone = 0;
  for (let seed = 1; seed <= 2000; seed++) {
    const r = rng(seed), war = randomWar(r), got = planSteps(war.input), stops = got.steps.filter((s) => s.stop);
    if (!stops.length) continue;
    const moved = r.pick(stops), rest = got.steps.filter((s) => s !== moved);
    const again = planSteps({ ...war.input, ...keepOrder(war.input, [...rest, moved]) });
    assert.equal(walkSteps(war, again.steps, bads(again)), '', 'seed ' + seed);
    const stop = again.steps.find((s) => s.stop && s.portal.key === moved.portal.key);
    // another portal of the list has taken its hurdles: it goes, or into the portal's own step
    if (!stop) { assert.ok(moved.tasks.every((t) => t.kind === 'raze') || again.steps.some((s) => s.tasks.length && s.portal.key === moved.portal.key), 'seed ' + seed); gone++; continue; }
    assert.ok(stop.late, 'seed ' + seed);
    const next = again.steps.slice(again.steps.indexOf(stop)).find((s) => !s.stop); // among others put there too
    assert.ok(next.todo.some((e) => stop.ids.has(e.id)), 'seed ' + seed);
    late++;
  }
  assert.ok(late > 500 && gone < late / 10, late + ' ' + gone);
});

test('Ш11 what a move changes is what it is counted to be', () => {
  let n = 0, shut = 0;
  for (let seed = 1; seed <= 700; seed++) {
    const r = rng(seed), { input } = randomWar(r), got = planSteps(input);
    const s = r.pick(got.steps.filter((x) => x.todo.length === x.links.length && !x.done).concat(got.steps.find((x) => x.stop) ?? []));
    if (!s) continue;
    const places = got.places(s);
    for (const to of places.length > 4 ? r.shuffle(places).slice(0, 4) : places) {
      const after = planSteps({ ...input, ...keepOrder(input, to.steps) });
      assert.equal(after.total.fields - got.total.fields, to.fields, 'seed ' + seed);
      assert.ok(Math.abs(after.total.path - got.total.path - to.path) < 1e-6, 'seed ' + seed);
      assert.equal(after.total.bad.length > got.total.bad.length, !!to.why, 'seed ' + seed);
      n++; shut += !!to.why;
    }
  }
  assert.ok(n > 1000 && shut > 50, n + ' ' + shut);
});

test('Ш12 the price of leaving links out is what it costs', () => {
  let paid = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const r = rng(seed), { input } = randomWar(r), got = planSteps(input);
    if (!got.throws.length) continue;
    const ids = r.shuffle(got.throws).slice(0, 1 + r.int(2)).map((e) => e.id), change = skipLinks(input, got, ids);
    const price = priceOf(input, got, change), after = planSteps({ ...input, ...change });
    assert.equal(after.total.fields - got.total.fields, price, 'seed ' + seed);
    assert.deepEqual([after.plan.skipped.map((e) => e.id).sort(), after.own], [[...ids].sort(), true], 'seed ' + seed);
    assert.ok(after.throws.every((e) => !ids.includes(e.id)));
    // the rest is thrown in the order there was
    const left = (g) => g.steps.flatMap((s) => s.links.map((e) => e.id)).filter((id) => !ids.includes(id));
    assert.deepEqual(left(after), left(got), 'seed ' + seed);
    paid += price < 0;
  }
  assert.ok(paid > 300);
});

test('Ш8 a portal the plan takes anyway counts first, others do nothing about it', () => {
  // N ends both links, but Y goes for the plan: only U–N is left, and U is nearer than N
  const N = at('N', 21, 6, 'enl'), U = at('U', -1, 6, 'enl'), Y2 = at('Y', -6, 5, 'enl'), plan = [from(A, B, 1), from(A, Y2, 2)];
  const data = world([A, B, Y2], { links: [link(Y2, N), link(U, N)], names: new Map([N, U, Y2].map((p) => [key(p), p.name])) });
  const taken = (got) => got.steps.flatMap((s) => (s.tasks.some((t) => t.kind === 'raze' || t.enemy) ? [s.portal.name] : [])).sort();
  const input = run(plan, data), got = planSteps(input);
  assert.deepEqual(taken(got), ['U', 'Y']);
  // «Снесут другие» is said of the link: the portal is still the plan's to take
  const others = planSteps({ ...input, ...setRaze(input, got.hurdles, null) });
  assert.deepEqual([taken(others), others.hurdles.map((h) => h.others)], [['Y'], [true, true]]);
});

test('Ш8 the player\'s pick is no stop when the link falls earlier with another portal', () => {
  const Y2 = at('Y', 20, 5, 'enl'), go = (shapes, portals) => {
    const input = run(shapes, world(portals, { links: [link(X, Y2)], names: new Map([X, Y2].map((p) => [key(p), p.name])) })), now = planSteps(input);
    return planSteps({ ...input, ...setRaze(input, now.hurdles, now.hurdles[0].ends.find((p) => p.name === 'X')) });
  };
  const early = go([from(C, Y2, 1), from(A, B, 2)], [A, B, C, Y2]);
  assert.deepEqual([early.steps.some((s) => s.portal.name === 'X'), early.hurdles[0].portal.name, early.hurdles[0].said], [false, 'Y', key(X)]);
  const late = go([from(A, B, 1), from(C, Y2, 2)], [A, B, C, Y2]);
  assert.deepEqual([late.steps.some((s) => s.portal.name === 'X'), late.hurdles[0].portal.name], [true, 'X']);
});

test('Ш8 a hurdle falls with the first in the list of the portals that end it, and nobody stops for nothing', () => {
  let several = 0, dropped = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const r = rng(seed), war = randomWar(r), base = planSteps(war.input);
    let { input } = war;
    const said = new Set();
    for (const h of base.hurdles) if (r.chance(0.4)) { const p = r.pick(h.ends); said.add(p.key); input = { ...input, ...setRaze(input, [h], p) }; }
    for (const got of [base, planSteps(input)]) {
      const goes = new Map(got.steps.filter((s) => s.tasks.some((t) => t.kind === 'raze' || t.enemy)).map((s) => [s.portal.key, s.n]));
      for (const h of got.hurdles) {
        const at = h.ends.map((p) => goes.get(p.key)).filter(Boolean);
        assert.deepEqual([h.step.n, h.portal.key], [Math.min(...at), h.step.portal.key], 'seed ' + seed);
        several += at.length > 1;
      }
      for (const s of got.steps) for (const t of s.tasks) if (t.kind === 'raze') assert.ok(t.ends?.length, 'seed ' + seed);
      assert.equal(walkSteps(war, got.steps, bads(got)), '', 'seed ' + seed);
      // the list kept is the same one
      const again = planSteps({ ...input, ...keepOrder(got === base ? war.input : input, got.steps) });
      assert.deepEqual([show(again), again.steps.map((s) => !!s.late)], [show(got), got.steps.map(() => false)], 'seed ' + seed);
      if (got !== base) dropped += [...said].some((k) => !goes.has(k));
    }
  }
  assert.ok(several > 300 && dropped > 20, several + ' ' + dropped);
});

test('Ш8 the pick is not a stop when a portal taken down on the way ends the hurdle too; it stays the player\'s', () => {
  // the field over D falls with W, that is taken down before A–B; the player has picked T for the field
  const W = at('W', -2, 5, 'enl'), V = at('V', 14, 25, 'enl'), T = at('T', 40, 20, 'enl'), S = at('S', 40, -10, 'enl'), names = new Map([W, V, T, S].map((p) => [key(p), p.name]));
  const input = run([from(A, B, null), from(D, A, null)], world([A, B, D], { links: [link(W, V)], fields: [field([W, T, S])], names }),
    { route: with_(null, (open, note) => { open.start = note(A); }) }), now = planSteps(input);
  const cover = now.hurdles.filter((h) => h.field), pick = planSteps({ ...input, ...setRaze(input, cover, cover[0].ends.find((p) => p.name === 'T')) });
  const go = (got) => got.steps.filter((s) => s.stop).map((s) => s.portal.name);
  assert.deepEqual([go(now), go(pick)], [['W'], ['W']]);
  const h = pick.hurdles.find((x) => x.field);
  assert.deepEqual([h.said, h.portal.name, h.step.n], [key(T), 'W', 1]);
});

test('Ш12 with a link of the player\'s own in the way: why there are no fields, what leaving links out costs all the same', () => {
  const [P, Q] = [at('P', -5, 5), at('Q', 20, 5)], data = world([A, B, C], { links: [link(P, Q, 'res')] }), input = run([tri(A, B, C)], data), got = planSteps(input);
  assert.deepEqual([got.total.fields, shortText(got), got.total.ap], [0, 'мешает ваш линк', 2 * 313]);
  const change = skipLinks(input, got, got.hurdles[0].over), after = planSteps({ ...input, ...change });
  assert.deepEqual([priceOf(input, got, change), after.total.fields, shortText(after)], [-1, 0, 'пропущены линки']);
  const clear = planSteps(run([tri(A, B, C)], world([A, B, C])));
  assert.deepEqual([shortText(clear), clear.total.ap], ['', 3 * 313 + 1250]);
  // whose the link is isn't known: nor is the price
  const dark = { ...input, faction: null }, blind = planSteps(dark);
  assert.deepEqual([shortText(blind), priceOf(dark, blind, change)], ['мешают линки и поля на карте', null]);
});

test('Ш12 a link left out needs no key and no slot, is in nobody\'s way, and stands if it stands', () => {
  const data = world([A, B, C, D], { links: [link(X, Y)] }), input = run([tri(A, B, C), from(D, C)], data, { stock: () => 0 });
  const got = planSteps(input), over = got.hurdles[0].over;
  assert.deepEqual(over.map(String), [linkKey(A, B)]);
  const after = planSteps({ ...input, ...skipLinks(input, got, over) });
  assert.deepEqual([after.hurdles.length, after.total.fields, after.total.of, after.steps.some((s) => s.tasks.some((t) => t.kind === 'raze'))], [0, 0, 1, false]);
  const up = planSteps({ ...input, ...skipLinks(input, got, over), data: world([A, B, C, D], { links: [link(A, B, 'res')] }) });
  assert.deepEqual([up.plan.skipped.length, up.standing.has(linkKey(A, B)), up.total.fields], [0, true, 1]);
});

test('Ш13 the places of a step: not before what is begun, a stop not past its throw, a reason where it can\'t go', () => {
  // D is inside the field A–B–C: after it is closed nothing goes out of D
  const plan = [from(D, A, 1), from(A, B, 2), from(B, C, 3), from(C, A, 4), tri(A, B, C)], data = world([A, B, C, D]);
  const got = planSteps(run(plan, data)), places = got.places(got.steps[0]);
  assert.deepEqual(places.map((p) => [p.after.portal.name, p.fields, !!p.why?.cover, p.why?.cover?.portal.name]), [['A', 0, false, undefined], ['B', 0, false, undefined], ['C', 0, true, 'C']]);
  assert.equal(got.places(got.steps[2])[0].after, null); // «В начало»
  // A is done: the first place is after it
  const begun = planSteps(run(plan, data, { thrown: [linkKey(D, A)] }));
  assert.equal(begun.places(begun.steps[2])[0].after.portal.name, 'D');
  const stop = planSteps(run([from(A, B, 1), from(B, C, 2), from(C, D, 3)], world([A, B, C, neu(D)])));
  assert.deepEqual(show(stop).indexOf('D: захватить') >= 0, true);
  assert.equal(stop.places(stop.steps.find((s) => s.stop)).length, 2); // four throw places and the end, but never after C
});

test('Ш14 our own link across the plan: nothing is taken down unasked', () => {
  const [P, Q] = [at('P', -5, 5), at('Q', 20, 5)], data = world([A, B, C], { links: [link(P, Q, 'res')] }), input = run([tri(A, B, C)], data);
  const got = planSteps(input), h = got.hurdles[0];
  assert.deepEqual([got.steps.some((s) => s.stop), h.mine, h.said, h.others, h.step], [false, true, undefined, false, undefined]);
  assert.deepEqual([got.total.fields, got.total.of, got.total.bad.map((b) => b.by === h)], [0, 1, [true]]);
  const say = (portal) => ({ ...input, route: with_(null, (open, note) => { const ends = [note(P), note(Q)]; open.raze.set([...ends].sort().join('|'), { ends, portal: portal && note(portal) }); }) });
  const others = planSteps(say(null));
  assert.deepEqual([others.total.fields, others.steps.some((s) => s.stop), others.hurdles[0].others], [1, false, true]);
  const flip = planSteps(say(P));
  assert.deepEqual([flip.total.fields, show(flip)[0], flip.hurdles[0].step.n], [1, 'P: перекрасить вирусом', 1]);
  // on a portal of the plan: its links fall and are thrown again, the portal is taken back
  const S = at('S', -6, 2), across = world([A, B, C], { links: [link(C, S, 'res'), link(C, A, 'res'), link(C, B, 'res')] });
  const again = planSteps({ ...run([tri(A, B, C)], across, { thrown: [linkKey(A, C), linkKey(B, C)] }), route: with_(null, (open, note) => { const ends = [note(C), note(S)]; open.raze.set([...ends].sort().join('|'), { ends, portal: note(C) }); }) });
  assert.deepEqual([again.throws.length, again.steps[0].portal.name, again.steps[0].tasks.map(taskText)], [3, 'C', ['перекрасить вирусом', 'снести и захватить']]);
});

test('Ш3 the steps begin and end where the plan says; a stop the first step needs is before it, others are not', () => {
  const plan = [from(A, D), from(B, D), from(C, D)], names = (got) => got.steps.map((s) => s.portal.name);
  const edge = (start, end) => with_(null, (open, note) => { open.start = start && note(start); open.end = end && note(end); });
  for (const p of [A, B, C]) for (const q of [A, B, C]) {
    if (p === q) continue;
    const got = names(planSteps(run(plan, world([A, B, C, D]), { route: edge(p, q) })));
    assert.deepEqual([got[0], got.at(-1)], [p.name, q.name]);
  }
  const far = part(at('F', 0, -1), 5); // nearer to go to before A
  const ring = [from(A, B, null), from(B, far, null)];
  const got = planSteps(run(ring, world([A, B, far]), { route: edge(A, null) }));
  assert.deepEqual(show(got), ['A: →B', 'F: поставить 8 резонаторов', 'B: →F']);
  assert.deepEqual(show(planSteps(run(ring, world([A, part(B, 5), far]), { route: edge(A, null) }))), ['B: поставить 8 резонаторов', 'A: →B', 'F: поставить 8 резонаторов', 'B: →F']);
});

test('Ш7 a field over a portal that only takes links is in nobody\'s way', () => {
  const over = field([A, at('W', 20, 0), at('V', 20, 20)], 'res'), data = world([A, C], { fields: [over] }); // over C, on A
  assert.deepEqual(planSteps(run([from(A, C)], data)).hurdles, []);
  assert.deepEqual(planSteps(run([from(C, A)], data)).hurdles.map((h) => h.field), [true]);
});

test('Ш8 one portal does for two hurdles: taken for the plan, or picked by the player for one of them', () => {
  const near = at('N', -1, 5, 'enl'), other = at('M', -1, 6, 'enl'), Y2 = at('Y', 20, 5, 'enl');
  const names = new Map([near, other, Y2].map((p) => [key(p), p.name]));
  const razed = (got) => got.steps.flatMap((s) => (s.tasks.some((t) => t.kind === 'raze' || t.enemy) ? [s.portal.name] : []));
  // Y goes anyway: it is in the plan
  assert.deepEqual(razed(planSteps(run([from(A, B, 1), from(A, Y2, 2)], world([A, B, Y2], { links: [link(near, Y2)], names })))), ['Y']);
  // Y picked for the one link: the other falls with it
  const pick = with_(null, (open, note) => { const ends = [note(near), note(Y2)]; open.raze.set([...ends].sort().join('|'), { ends, portal: note(Y2) }); });
  assert.deepEqual(razed(planSteps(run([from(A, B)], world([A, B], { links: [link(near, Y2), link(other, Y2)], names }), { route: pick }))), ['Y']);
  // of two that do as well the nearer, whichever way the link is told
  for (const l of [link(near, Y2), link(Y2, near)]) assert.deepEqual(razed(planSteps(run([from(A, B)], world([A, B], { links: [l], names })))), ['N']);
});

test('Ш6 a portal to take before the linking: before every throw, without a word of resonators', () => {
  const first = { ...from(A, B, 1), nitc: { ...from(A, B, 1).nitc, capture: [{ id: 'E', name: 'E', lat: at('E', 3, 3).lat, lng: at('E', 3, 3).lng }] } };
  const E = at('E', 3, 3, 'enl');
  assert.deepEqual(show(planSteps(run([first, from(B, C, 2)], world([A, B, C], { corners: [E] })))), ['E: снести и захватить', 'A: →B', 'B: →C']);
  assert.deepEqual(show(planSteps(run([first, from(B, C, 2)], world([A, B, C], { corners: [{ ...E, faction: 'res' }] })))), ['A: →B', 'B: →C']);
});

test('Ш14 our own field over a source stays in its way; a virus comes before the throws beside its portal', () => {
  const [P, Q, R] = [at('P', -5, -5), at('Q', 20, -5), at('R', 5, 30)], own = [link(P, Q, 'res'), link(Q, R, 'res'), link(R, P, 'res')];
  const got = planSteps(run([from(D, C)], world([C, D], { fields: [field([P, Q, R], 'res')], links: own })));
  assert.deepEqual([got.hurdles.map((h) => [h.field, h.mine]), show(got), got.steps[0].bad], [[[true, true]], ['D: →C'], { by: null }]);
  // S–U is across the second throw, and it is nearer to go to S after the first: but that goes from a neighbour of S
  const S = at('S', -2, 10), U = at('U', 20, 2), route = with_(null, (open, note) => { const ends = [note(S), note(U)]; open.raze.set([...ends].sort().join('|'), { ends, portal: note(S) }); });
  const flip = planSteps(run([from(A, D, 1), from(B, C, 2)], world([A, B, C, D], { links: [link(S, U, 'res'), link(S, A, 'res')] }), { route }));
  assert.deepEqual(flip.hurdles.map((h) => h.over), [[linkKey(B, C)]]);
  assert.deepEqual(show(flip), ['S: перекрасить вирусом', 'A: →D', 'B: →C']);
});

test('Ш14 two links of the plan across each other: the second can\'t be made and closes nothing', () => {
  const E = at('E', 4, 20), got = planSteps(run([from(A, C, 1), from(D, E, 2), from(at('H', 8, 0), B, 3)], world([A, B, C, D, E, at('H', 8, 0)])));
  assert.deepEqual(got.total.bad.map((b) => [b.step.portal.name, b.by]), [['H', { self: true }]]);
});

test('fields that don\'t close: told at the step while a better order has them, not when no order has', () => {
  const [A, B, C, E] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('E', 4, 5)], data = world([A, B, C, E]);
  // the base last: E's triangle over it is lost to C's
  const last = planSteps(run([from(C, A, 1), from(E, A, 2), from(C, B, 3), from(E, B, 4), from(A, B, 5)], data)), s = last.steps.at(-1);
  assert.deepEqual([last.total.fields, last.total.of, lostIn(last, s), shortText(last)], [1, 2, 1, 'часть полей замыкается с одной стороны']);
  const best = planSteps(run([from(A, B, 1), from(E, A, 2), from(E, B, 2), from(C, A, 3), from(C, B, 3)], data));
  assert.deepEqual([best.total.fields, best.total.of, shortText(best), best.steps.map((x) => lostIn(best, x))], [2, 2, '', [0, 0, 0]]);
  // one over the other on one side: no order closes them all, so none is told as lost
  const [G, M, N, T] = [at('G', 0, 14), at('M', 3.5, 7), at('N', 1.5, 7), at('T', 9, 7)], whole = [[A, M], [G, M], [T, M], [A, N], [G, N], [M, N], [A, G], [G, T], [T, A]];
  const mesh = planSteps(run(whole.map((x) => line(...x)), world([A, G, M, N, T])));
  assert.deepEqual([mesh.total.fields, mesh.total.of, mesh.steps.some((x) => x.lost.length > 0), mesh.steps.map((x) => lostIn(mesh, x))], [6, 6, true, mesh.steps.map(() => 0)]);
  // left out by the player: it counts in what there could be
  const { route } = skipLinks(run([line(A, B), line(B, C), line(C, A)], data), planSteps(run([line(A, B), line(B, C), line(C, A)], data)), [linkKey(A, B)]);
  const less = planSteps(run([line(A, B), line(B, C), line(C, A)], data, { route }));
  assert.deepEqual([less.total.fields, less.total.of, shortText(less)], [0, 1, 'пропущены линки']);
});

test('what stands: a field the map shows counts, one it would show and doesn\'t is none', () => {
  const [A, B, C] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5)], shapes = [line(A, B), line(B, C), line(C, A)];
  const links = [link(A, B, 'res'), link(B, C, 'res'), link(C, A, 'res')], count = (over, more) => planSteps(run(shapes, world([A, B, C], { links, ...over }), more)).total.fields;
  assert.equal(count({ fields: [field([A, B, C], 'res')] }), 1);
  assert.equal(count({ whole: () => 1 }), 0);
  assert.equal(count({ whole: () => 5, since: (id) => (id === linkKey(C, A) ? 6 : 1) }), 1); // since then one more link, in a cut load
  assert.equal(count({}), 1); // the map around isn't loaded: they may have it
  assert.equal(planSteps({ shapes: [tri(A, B, C)], faction: 'res', data: world([A, B, C], { links, whole: () => 1 }) }).total.fields, 0);
});

test('fields of a drawing: the player\'s directions and roles count if more close by them; what stood before the plan doesn\'t', () => {
  const [P, Q, R, S] = [at('P', 18.3, 15), at('Q', 15.9, 7.7), at('R', 5.5, 20.9), at('S', 0.1, 26.1)], pairs = [[Q, P], [R, S], [P, R], [S, Q], [R, Q], [S, P]];
  const plain = pairs.map((x) => line(...x)), own = pairs.map((x, i) => line(...x, { dir: [i === 3 || i === 4 ? -1 : 1] })), thrower = with_(null, (open, note) => open.roles.set(note(Q), 'out'));
  // each of them asked again too: one isn't taken for another
  assert.deepEqual([plain, own, plain, own].map((x) => fieldsOf(x)), [4, 4, 4, 4]);
  assert.deepEqual([thrower, null, thrower].map((x) => fieldsOf(plain, x)), [4, 4, 4]);
  const live = (...v) => ({ ...tri(...v), nitc: { live: [1, 1, 1] } });
  assert.deepEqual([[live(A, B, C)], [live(A, B, C), line(A, D), line(D, B)], [tri(A, B, C), line(A, D), line(D, B)]].map((x) => fieldsOf(x)), [0, 1, 2]);
});
