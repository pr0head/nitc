import test from 'node:test';
import assert from 'node:assert/strict';
import { arcsCross, greatArc } from '../src/map/geo.js';
import { coordKey } from '../src/game/link-rules.js';
import { numbersOf } from '../src/plugins/plan-figures.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { cleanRecipe, emptyRecipe, recipeOf } from '../src/plugins/plan-recipe.js';
import { changeRoute, openRoute } from '../src/plugins/plan-route.js';
import { setEdge, setRole, skipLinks } from '../src/plugins/plan-edits.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { barredOf, compareWorth, worthOf } from '../src/plugins/plan-worth.js';
import { at, district, KINDS, portalAt } from './fixtures/districts.js';
import { middle } from './fixtures/calc-run.js';
import { rng } from './fixtures/random-plans.js';

const D = district({ n: 40, side: 1600, seed: 11, neutral: 0 }), TYPES = ['fan', 'wheel', 'nest'];
const typeOf = (what) => (what === 'nest' ? 'nest' : 'star');
function plan(what, said = {}, d = D) {
  const type = typeOf(what), recipe = emptyRecipe(type, { ring: d.ring, base: type === 'star' ? [middle(d)] : [], ...(type === 'star' && { way: what }), ...said });
  const got = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
  assert.ok(got.next, JSON.stringify(got.error));
  return { type, ...got.next };
}
const again = (p, data, { change = {}, ...more } = {}) => {
  const recipe = { ...recipeOf(p), ...change };
  return recalc({ recipe, plan: { ...p, area: cleanRecipe(recipe) }, data, faction: 'res', ...more });
};
const input = (p, data = D, more = {}) => ({ shapes: p.shapes, route: p.route, faction: 'res', data, ...more });
const steps = (...args) => planSteps(input(...args));
const worth = (p, data, raze = false) => worthOf((it) => planSteps(input(it, data)), { shapes: p.shapes, route: p.route }, raze);
// another faction's link across the district, between portals far outside of it
function crossed(data, y, id = 'x') {
  const a = portalAt(id + 1, -900, y, { faction: 'enl' }), b = portalAt(id + 2, D.side + 900, y + 60, { faction: 'enl' });
  return { ...data, portals: [...data.portals, a, b], links: [...data.links, { id, a, b, faction: 'enl' }] };
}
const captured = (data, p) => ({ ...data, portals: data.portals.map((q) => (coordKey(q) === coordKey(p) ? { ...q, faction: 'enl' } : q)) });
// a portal of the plan that is no anchor
const vertexOf = (p) => { const base = p.area.base.map(coordKey), ends = new Set(p.shapes.flatMap((s) => s.latLngs.map(coordKey))); return D.portals.find((q) => ends.has(coordKey(q)) && !base.includes(coordKey(q))); };

test('«Обходить»: a new link or a captured portal in the way, and «Пересчитать» goes round it with no fewer fields than could be built', () => {
  for (const what of TYPES) {
    const p = plan(what), nest = what === 'nest';
    // across the nest close to its base, across the star beside its anchor
    const y = nest ? null : middle(D).y + 130;
    for (const data of [captured(D, vertexOf(p)), nest ? null : crossed(D, y)].filter(Boolean)) {
      const was = worth(p, data), got = again(p, data);
      assert.ok(was.bars.size > 0, `${what}: it is in the way`);
      assert.equal(got.same, false, `${what}: a better plan there is`);
      assert.equal(got.better, true);
      assert.equal(got.was.barred, was.bars.size);
      assert.equal(got.stats.barred, 0);
      const now = steps(got.next, data), after = worth(got.next, data);
      assert.equal(after.bars.size, 0, `${what}: every throw can be made`);
      assert.equal(now.hurdles.length, 0);
      assert.ok(!now.steps.some((s) => s.tasks.some((t) => t.enemy)), 'nothing is to be taken from the other faction');
      assert.ok(after.fields >= was.fields, `${what}: ${was.fields} → ${after.fields}`);
      assert.equal(again({ type: p.type, ...got.next }, data).same, true, 'and then there is nothing better');
    }
  }
});

test('«Планировать снос»: what is taken down bars nothing, and the plan stays', () => {
  for (const what of ['fan', 'wheel']) {
    const p = plan(what, { capture: true }), data = crossed(D, middle(D).y + 130);
    const now = steps(p, data);
    assert.ok(now.hurdles.length > 0);
    assert.equal(barredOf(now, true).size, 0);
    assert.ok(barredOf(now, false).size > 0);
    const got = again(p, data);
    assert.equal(got.stats.barred, 0);
    assert.ok(got.stats.fields >= now.total.fields);
  }
});

test('nothing can be built any more without taking down: said so, and «Планировать снос» is offered only where it helps', () => {
  const p = plan('fan'), hub = p.area.base[0], data = captured(D, hub);
  const got = again(p, data);
  assert.deepEqual([got.error.code, got.error.helps], ['enemy', true]);
  assert.ok(again(p, data, { change: { capture: true } }).next, 'and so it does');
  // one's own field over the anchor is taken down by nobody
  const big = [at(-9000, -9000), at(9000, -9000), at(0, 12000)], under = { ...D, fields: [{ id: 'f', faction: 'res', v: big }] };
  const no = again(p, under);
  assert.deepEqual([no.error.code, no.error.helps], ['under', false]);
});

test('«Начать с» and «Пересчитать»: a fan is built from the portal, a nest from its other anchor', () => {
  for (const what of ['fan', 'nest']) {
    const p = plan(what), now = steps(p), first = now.steps.find((s) => s.todo.length).portal.key;
    const from = what === 'nest' ? p.area.base.map(coordKey).find((k) => k !== first) : now.plan.portals.map((q) => q.key).find((k) => k !== first && k !== coordKey(p.area.base[0]));
    const said = setEdge(input(p), 'start', now.plan.portals.find((q) => q.key === from)), kept = { ...p, shapes: said.shapes ?? p.shapes, route: said.route };
    const got = again(kept, D);
    const after = steps(got.next);
    assert.equal(openRoute(got.next.route).start, from, what);
    assert.equal(after.steps.find((s) => s.todo.length).portal.key, from, `${what}: it begins there`);
    assert.equal(after.total.bad.length, 0);
    assert.ok(after.total.fields >= steps(kept).total.fields);
  }
});

test('a portal leaves the drawing: its role, the start, the end and the links left out go with it, and it is told', () => {
  const p = plan('fan'), hub = coordKey(p.area.base[0]), now = steps(p), order = now.steps.filter((s) => s.todo.length && s.portal.key !== hub);
  const [start, end] = [order[0].portal, order.at(-1).portal], third = order[2].portal, link = now.plan.links.find((e) => [e.a.key, e.b.key].includes(third.key) && [e.a.key, e.b.key].includes(hub));
  let q = { ...p };
  const put = (change) => { q = { ...q, shapes: change.shapes ?? q.shapes, route: change.route }; };
  put(setEdge(input(q), 'start', start)); put(setEdge(input(q), 'end', end)); put(setRole(input(q), third, 'in'));
  put(skipLinks(input(q), steps(q), [link.id]));
  const got = again(q, D, { change: { out: [start, end, third].map(({ lat, lng }) => ({ lat, lng })) } });
  assert.deepEqual([[...got.lost.away].sort(), got.lost.roles, got.lost.skips], [['end', 'start'], 1, 1]);
  const open = openRoute(got.next.route);
  assert.deepEqual([open.start, open.end, open.roles.size, open.skip.size], [null, null, 0, 0]);
  // the portal back in a later calculation brings nothing back by itself
  const back = openRoute(again({ type: 'star', ...got.next }, D, { change: { out: [] } }).next.route);
  assert.deepEqual([back.start, back.end, back.roles.size], [null, null, 0]);
});

test('the keys in hand count: the way and the numbers of the card are those of «Земля»', () => {
  const p = plan('fan'), keys = new Map(D.portals.map((q) => [q.id, 0])), stock = (id) => keys.get(id) ?? 0;
  const free = again(p, D, { change: { out: [vertexOf(p)] } }), got = again(p, D, { change: { out: [vertexOf(p)] }, keys });
  const now = steps(got.next, D, { stock });
  assert.ok(now.steps.some((s) => s.tasks.some((t) => t.kind === 'keys')), 'there are keys to be fetched');
  assert.equal(got.stats.path, now.total.path);
  assert.equal(got.stats.fields, now.total.fields);
  assert.notEqual(got.was.path, free.was.path, 'and so of the plan there was');
  assert.equal(got.was.path, steps(p, D, { stock }).total.path);
});

test('«С „Планировать снос“ полей выйдет больше» is said only when it is so', () => {
  let more = 0, less = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const d = district({ n: 22, side: 1300, seed, neutral: 0, enemy: 0.25, links: 5 }), base = [middle(d)], ring = d.ring;
    const of = (capture) => recalc({ recipe: emptyRecipe('star', { ring, base, way: 'fan', capture }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
    const round = of(false), raze = of(true);
    if (!round.next || !raze.next) continue;
    if (round.stats.more) { more++; assert.ok(raze.stats.fields > round.stats.fields, `seed ${seed}`); } else { less++; assert.ok(raze.stats.fields <= round.stats.fields, `seed ${seed}: ${round.stats.fields} → ${raze.stats.fields}`); }
  }
  assert.ok(more > 3 && more + less > 10, `${more} and ${less}`);
  // there is something in the way and a portal is left without a place, yet it wouldn't give more
  const d = district({ n: 14, side: 1300, seed: 58, neutral: 0, enemy: 0.1, links: 2, low: 0.5 });
  const { stats } = recalc({ recipe: emptyRecipe('star', { ring: d.ring, base: [middle(d)], way: 'fan' }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
  assert.ok(stats.zone.theirs + stats.zone.links > 0 && stats.zone.used < stats.zone.portals);
  assert.equal(stats.more, false);
});

test('two drawings: fewer impossible throws, then more fields, then what the player asked for, then the way', () => {
  const w = (bars, fields, heed, path) => ({ bars: { size: bars }, fields, heed, path });
  const list = [w(0, 5, 0, 900), w(0, 5, 1, 900), w(0, 9, 0, 900), w(0, 9, 0, 100), w(1, 99, 1, 1)];
  assert.deepEqual([...list].sort(compareWorth).map((x) => list.indexOf(x)), [3, 2, 1, 0, 4]);
  assert.equal(compareWorth(w(0, 5, 0, 100), w(0, 5, 0, 100.3)), 0);
});

test('random: obstacles come up between the calculations; no impossible throw is left and no buildable field is lost', () => {
  let hit = 0, runs = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed * 53), what = TYPES[seed % 3], raze = seed % 2 === 0;
    let d = district({ kind: r.pick(KINDS), n: 12 + r.int(20), side: 1500, seed, neutral: 0.15, links: r.int(4), enemy: 0.1 });
    const base = what === 'nest' ? [] : [middle(d)];
    const first = recalc({ recipe: emptyRecipe(typeOf(what), { ring: d.ring, base, capture: raze, ...(what !== 'nest' && { way: what }) }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
    if (!first.next) continue;
    let p = { type: typeOf(what), ...first.next };
    for (let k = 0; k < 4; k++) {
      const used = new Set(p.shapes.flatMap((s) => s.latLngs.map(coordKey))), own = new Set(p.area.base.map(coordKey));
      if (r.chance(0.5)) { const q = r.pick(d.portals.filter((x) => used.has(coordKey(x)) && !own.has(coordKey(x)))); if (q) { const kk = coordKey(q), of = (list) => list.some((x) => coordKey(x) === kk); d = { ...d, portals: d.portals.map((x) => (x === q ? { ...x, faction: 'enl' } : x)), links: d.links.filter((l) => !of([l.a, l.b])), fields: d.fields.filter((f) => !of(f.v)) }; } }
      if (r.chance(0.7)) { const y = r.next() * 1500, z = r.next() * 1500, a = portalAt(`a${k}`, -700, y, { faction: 'enl' }), b = portalAt(`b${k}`, 2200, z, { faction: 'enl' }); d = { ...d, portals: [...d.portals, a, b], links: [...d.links, { id: `o${k}`, a, b, faction: 'enl' }] }; }
      const of = (it) => worthOf((x) => planSteps(input(x, d)), { shapes: it.shapes, route: changeRoute(it.route, (o) => { o.skip.clear(); }) }, raze), was = of(p), got = again(p, d);
      runs++;
      if (got.error) { assert.ok(got.error.code); break; }
      const now = of(got.next);
      if (was.bars.size) hit++;
      assert.equal(now.bars.size, 0, `seed ${seed}.${k} ${what} ${raze}`);
      assert.ok(now.fields >= was.fields, `seed ${seed}.${k} ${what} ${raze}: ${was.fields} → ${now.fields}`);
      p = { type: p.type, ...got.next };
    }
  }
  assert.ok(hit > 25 && runs > 80, `${hit} of ${runs}`);
});

test('arcs: the quick look at the sides changes no answer', () => {
  // the crossing as it was worked out for every pair
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const slow = (p, q) => {
    const like = (U, V) => U.every((x, i) => Math.abs(x - V[i]) < 1e-9);
    if (like(p.A, q.A) || like(p.A, q.B) || like(p.B, q.A) || like(p.B, q.B)) return false;
    const L = cross(p.N, q.N), len = Math.hypot(...L);
    if (len < 1e-12) return false;
    const within = (x, P) => dot(cross(x.A, P), x.N) > 1e-12 && dot(cross(P, x.B), x.N) > 1e-12;
    return [1, -1].some((s) => { const P = L.map((x) => s * x / len); return within(p, P) && within(q, P); });
  };
  const r = rng(77);
  let yes = 0;
  for (const span of [0.002, 0.05, 3, 60]) for (let i = 0; i < 1500; i++) {
    const pt = () => [55 + (r.next() - 0.5) * span, 37 + (r.next() - 0.5) * span * 1.6], [a, b, c, e] = [pt(), pt(), pt(), pt()];
    const p = greatArc(a, b), q = greatArc(c, i % 10 ? e : a), got = arcsCross(p, q);
    assert.equal(!!got, slow(p, q), JSON.stringify([a, b, c, e]));
    yes += !!got;
  }
  assert.ok(yes > 700);
});

test('the numbers of «Параметры» in the worker are those of the steps', async () => {
  const p = plan('fan'), recipe = recipeOf(p), keys = new Map(D.portals.map((q) => [q.id, 1])), got = [];
  const { packed } = await import('../src/plugins/plan-count.js');
  globalThis.self = { postMessage: (m) => got.push(structuredClone(m)) };
  await import('../src/plugins/calc-worker.js');
  const data = { ...D, names: new Map(), wholes: new Map([[coordKey(D.portals[0]), 5]]), sinces: new Map() };
  self.onmessage({ data: structuredClone({ count: { ...input(p), thrown: [], tasks: new Map(), keys, recipe, data: packed(data) } }) });
  assert.deepEqual(got, [{ numbers: numbersOf(steps(p, D, { stock: (id) => keys.get(id) ?? 0 }), recipe) }]);
  const error = console.error; console.error = () => {};
  self.onmessage({ data: { count: { shapes: null } } });
  console.error = error;
  assert.deepEqual(got[1], { numbers: null });
  assert.ok(got[0].numbers.used > 30);
});

test('the numbers aside: the last asked is counted, a worker that fails is told of and another one takes over', async () => {
  const { createPlanCounter } = await import('../src/plugins/plan-count.js');
  const made = [], out = [];
  const counter = createPlanCounter({ worker: () => { const w = { sent: [], dead: false, postMessage: (m) => w.sent.push(m.count), terminate() { w.dead = true; } }; made.push(w); return w; },
    onDone: (n) => out.push(n), onFail: (input) => out.push(['fail', input]) });
  for (const x of [1, 2, 3]) counter.ask(x);
  assert.deepEqual(made.map((w) => w.sent), [[1]]);
  made[0].onmessage({ data: { numbers: 'one' } });
  assert.deepEqual([out, made[0].sent], [[], [1, 3]], 'of 1 nothing is told: there is a later one, 2 is let go');
  made[0].onmessage({ data: { numbers: 'three' } });
  assert.deepEqual(out, ['three']);
  counter.ask(4); made[0].onmessage({ data: { numbers: null } });
  assert.deepEqual([out.at(-1), made[0].dead], [['fail', 4], true]);
  counter.ask(5);
  assert.deepEqual(made[1].sent, [5]);
  counter.stop(); made[1].onmessage({ data: { numbers: 'late' } });
  assert.deepEqual([out.length, made[1].dead], [2, true]);
});
