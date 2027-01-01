// «Паутина» (calc-web.js): what is worked out is a web, is as large as asked for if it can be, and stays where it is
import test from 'node:test';
import assert from 'node:assert/strict';
import { coordKey, fieldTest } from '../src/game/link-rules.js';
import { calcGround } from '../src/plugins/calc-base.js';
import { stepsFor } from '../src/plugins/calc-common.js';
import { maker } from '../src/plugins/calc-web.js';
import { STOP } from '../src/plugins/calc-web-way.js';
import { calcShapes } from '../src/plugins/calc-shapes.js';
import { keepOrder, sayEdge } from '../src/plugins/plan-edits.js';
import { sideIds } from '../src/plugins/plan-format.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { cleanRecipe, emptyRecipe, recipeOf } from '../src/plugins/plan-recipe.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { chainsOf, LAYERS } from '../src/plugins/type-web.js';
import { walk } from './fixtures/calc-run.js';
import { district, KINDS as PLACES, portalAt, square } from './fixtures/districts.js';
import { rng } from './fixtures/random-plans.js';

const calm = (n, seed, kind = 'even') => district({ kind, n, side: 200 * Math.sqrt(n), seed });
const busy = (n, seed, kind = 'even', own = 6) => district({ kind, n, side: 200 * Math.sqrt(n), seed, enemy: 0.25, links: 8, own, low: 0.2 });
const none = { shapes: [], route: null, area: null };
const make = (d, layers = LAYERS.usual, more = {}) => recalc({ recipe: emptyRecipe('web', { ring: d.ring, layers, ...more }), plan: none, data: d, faction: 'res' });
const planOf = (got) => ({ type: 'web', ...got.next });
const change = (d, p, said, more = {}) => recalc({ recipe: { ...recipeOf(p), ...said }, plan: p, data: d, faction: 'res', ...more });
const pointsOf = (key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng }; };
const linksOf = (shapes) => [...sideIds(shapes)].map((id) => id.split('|').map(pointsOf));
// d: with the player's own links of the map too
const chainOf = (p, d = { links: [], fields: [] }) => { const mine = [...d.links.map((l) => [l.faction, l.a, l.b]), ...d.fields.flatMap((f) => f.v.map((q, i) => [f.faction, q, f.v[(i + 1) % 3]]))], at = spots(p); return chainsOf([...linksOf(p.shapes), ...mine.filter(([f, ...ends]) => f === 'res' && ends.every((q) => at.has(coordKey(q)))).map(([, ...ends]) => ends)])[0]; };
const spots = (p) => new Set([...sideIds(p.shapes)].flatMap((id) => id.split('|')));
const stepsOf = (p, d, more = {}) => planSteps({ shapes: p.shapes, route: p.route, faction: 'res', data: d, ...more });

test('a web without ready sides: three links and three fields a portal, three keys and three throws at most', () => {
  for (const kind of PLACES) for (const seed of [1, 2, 3]) for (const layers of [3, 8, 12]) {
    const d = calm(40, seed, kind), got = make(d, layers), tell = `${kind} ${seed} ${layers}`;
    assert.ok(!got.error, tell);
    const p = planOf(got), n = spots(p).size, now = stepsOf(p, d), { scale } = got.stats;
    assert.equal(chainOf(p, d)?.length, n, tell);
    assert.deepEqual([now.plan.links.length, now.total.fields, now.total.bad.length], [3 * n - 6, 3 * n - 8, 0], tell);
    assert.ok(now.plan.portals.every((q) => q.inc <= 3 && q.out <= 3), tell);
    assert.equal(walk(p.shapes, d, { said: tell }), 3 * n - 8);
    assert.deepEqual([scale.now, got.stats.tall], [n - 2, n - 2], tell);
    assert.ok(n - 2 === layers || (n - 2 < layers && scale.more == null), `${tell}: ${n - 2}`);
  }
});
test('what is in the way: nothing crosses, nothing goes from under a field, and none of the player\'s own goes', () => {
  let webs = 0;
  for (const kind of PLACES) for (const seed of [1, 2, 3, 4]) {
    const d = busy(45, seed, kind), got = make(d), tell = `${kind} ${seed}`;
    if (got.error) { assert.equal(got.error.code, 'fields', tell); continue; }
    webs++;
    const p = planOf(got), now = stepsOf(p, d);
    assert.ok(chainOf(p, d), tell);
    assert.equal(now.total.bad.length, 0, tell);
    assert.ok(!now.hurdles.some((h) => h.mine), tell);
    assert.equal(got.stats.tall, got.stats.scale.now, tell);
    // beside links that stand «Шаги» may find an order for a field more
    const n = walk(p.shapes, d, { said: tell, left: (_, it) => it.faction === 'res' });
    assert.equal(n, p.shapes.filter((s) => s.type === 'polygon').length, tell);
    assert.ok(now.total.fields >= n, tell);
  }
  assert.ok(webs > 10);
});
test('as large as any there is, and the way no longer: against all of them on small zones', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const d = calm(12, seed), recipe = emptyRecipe('web', { ring: d.ring, layers: 24 }), g = calcGround({ type: 'web', recipe, data: d, faction: 'res' });
    const inside = (p, a, b) => { const has = fieldTest([p, a, b].map((i) => g.list[i])); return (c) => has(g.list[c]); };
    const best = [];
    const on = (chain, way) => {
      const k = chain.length - 2, [c, b, a] = chain.slice(-3);
      best[k] = Math.min(best[k] ?? Infinity, way);
      for (let p = 0; p < g.n; p++) if (!chain.includes(p) && [a, b, c].every((q) => g.can(p, q)) && inside(p, a, b)(c)) on([...chain, p], way + g.len(a, p));
    };
    for (let c = 0; c < g.n; c++) for (let b = 0; b < g.n; b++) for (let a = 0; a < g.n; a++) if (a !== b && b !== c && a !== c && g.can(a, b) && g.can(a, c) && g.can(b, c)) on([c, b, a], g.len(b, c) + g.len(a, b));
    const most = best.length - 1;
    if (most < 3) continue;
    const { made } = maker.make({ g, recipe, shapes: [], search: {} }), p = { shapes: calcShapes(g, made) }, chain = chainOf(p, d), at = new Map(g.list.map((q, i) => [q.key, i]));
    assert.equal(chain.length - 2, most, `${seed}`);
    const ways = chainsOf(linksOf(p.shapes)).map((c) => c.slice(1).reduce((s, k, i) => s + g.len(at.get(c[i]), at.get(k)), 0));
    assert.ok(Math.min(...ways) <= best[most] + 0.5, `${seed}: ${ways} ${best[most]}`);
  }
});
test('the order of the visits: much shorter than from the inside out, and nothing of the web is lost by it', () => {
  let met = 0;
  for (const kind of PLACES) for (const seed of [1, 2]) for (const d of [calm(40, seed, kind), busy(40, seed, kind)]) for (const have of [0, 9]) {
    const recipe = emptyRecipe('web', { ring: d.ring, layers: 12 }), g = calcGround({ type: 'web', recipe, data: d, faction: 'res' }), stock = () => have, { made } = maker.make({ g, recipe, shapes: [], search: {}, stock });
    if (!made) continue;
    // with the player's own links, ready sides; of those beside the web another chain may come, and that one is no order of these links
    const sides = (m) => m.throws.map((t) => [...t].sort((a, b) => a - b).join()).sort().join(' '), chains = chainsOf([...made.throws, ...g.standing].map((t) => t.map((i) => g.list[i]))).map((c) => c.map((k) => g.index.get(k)));
    const plain = chains.map((c) => g.run(c.flatMap((p, k) => [1, 2, 3].filter((j) => k >= j).map((j) => [p, c[k - j]])))).find((m) => sides(m) === sides(made)), tell = `${kind} ${seed} ${have} ${d.links.length}`;
    if (!plain) continue;
    met++;
    const [was, now] = [plain, made].map((m) => stepsFor(g, m, { stock }));
    assert.equal(now.total.bad.length, 0, tell);
    // with a ready side a field more may close
    assert.ok(d.links.length ? now.total.fields >= was.total.fields : now.total.fields === was.total.fields, tell);
    assert.ok(now.plan.portals.every((q) => q.inc <= 3 && q.out <= 3), tell);
    assert.ok(now.total.path < was.total.path * (d.links.length ? 1.001 : 0.95), `${tell}: ${was.total.path} ${now.total.path}`);
    assert.ok((now.steps.length - was.steps.length) * STOP < was.total.path - now.total.path + 1, `${tell}: a stop more is worth it`);
  }
  assert.ok(met > 20, `${met}`);
});
test('a plan from before in the order of its chain: «Пересчитать» makes its way shorter', () => {
  for (const seed of [1, 2, 3]) {
    const d = calm(40, seed), recipe = emptyRecipe('web', { ring: d.ring, layers: 8 }), g = calcGround({ type: 'web', recipe, data: d, faction: 'res' }), p = planOf(make(d, 8)), chain = chainOf(p).map((k) => g.index.get(k));
    const old = { ...p, shapes: calcShapes(g, g.run(chain.flatMap((q, k) => [1, 2, 3].filter((j) => k >= j).map((j) => [q, chain[k - j]])))) }, was = stepsOf(old, d).total, got = change(d, old, {}, { anew: true }), now = stepsOf(got.next, d).total;
    assert.ok(now.fields >= was.fields && now.path < was.path * 0.95, `${seed}: ${was.path} ${now.path}`);
  }
});
test('the order the map has its portals in changes nothing', () => {
  for (const seed of [1, 2, 3]) {
    const d = busy(40, seed), r = rng(seed), mixed = { ...d, portals: [...d.portals].map((p) => [r.next(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p) };
    assert.deepEqual(make(mixed).next?.shapes, make(d).next?.shapes);
  }
});

test('a layer less and a layer more: the web stays where it is', () => {
  let more = 0;
  for (const kind of PLACES) for (const seed of [1, 2]) {
    const d = calm(45, seed, kind), tell = `${kind} ${seed}`;
    let p = null, scale = null;
    { const got = make(d, 9); p = planOf(got); ({ scale } = got.stats); }
    for (const by of [-1, -2, 1, 1, 1, 1, -3]) {
      const was = chainOf(p, d), n = scale.now + by, went = scale;
      if (n > scale.most) { assert.ok(went.moves || went.more == null, tell); break; }
      const got = change(d, p, { layers: n });
      p = planOf(got); ({ scale } = got.stats);
      const now = chainOf(p, d), few = Math.min(was.length, now.length);
      assert.equal(now.length, n + 2, tell);
      assert.deepEqual([...now.slice(0, few)].sort(), [...was.slice(0, few)].sort(), `${tell}: from ${was.length} to ${now.length}`);
      if (by > 0) more++;
    }
  }
  assert.ok(more > 12);
});
test('where there is no room for another layer here, it is told beforehand that the web goes elsewhere, or that there is none', () => {
  let moved = 0;
  for (const [k, kind] of PLACES.entries()) for (const seed of [k + 1, k + 5]) {
    const d = calm(40, seed, kind);
    for (const layers of [6, 9, 12]) {
      const got = make(d, layers), p = planOf(got), { scale } = got.stats, next = change(d, p, { layers: scale.now + 1 }), tell = `${kind} ${seed} ${layers}`;
      assert.equal(next.stats.scale.now, scale.now + (scale.more != null), tell);
      const kept = chainOf(p, d).every((k) => spots(planOf(next)).has(k));
      if (!scale.moves) assert.ok(kept, tell); else moved++;
    }
  }
  assert.ok(moved > 0);
});
test('a portal left out: what comes is a web, without it', () => {
  let n = 0;
  for (const kind of PLACES) for (const seed of [1, 2]) {
    const d = busy(45, seed, kind, 2), got = make(d, 8);
    if (got.error) continue;
    const p = planOf(got);
    for (const key of [...spots(p)].filter((_, i) => i % 2 === seed % 2)) {
      const next = change(d, p, { out: [pointsOf(key)] }), tell = `${kind} ${seed} ${key}`;
      if (next.error) continue;
      assert.ok(chainOf(next.next, d), tell); assert.ok(!spots(next.next).has(key), tell); n++;
    }
  }
  assert.ok(n > 25);
});

test('what is thrown stays, in whatever order, and no layer of it can be taken off', () => {
  let held = 0;
  for (const kind of PLACES) for (const seed of [1, 2]) for (const share of [0.25, 0.6, 1]) for (const end of [false, true]) {
    const d = calm(30, seed, kind);
    let p = planOf(make(d, 7));
    if (end) p = { ...p, ...sayEdge({ ...p, thrown: [], faction: 'res', data: d }, 'end', stepsOf(p, d).plan.portals[0]) };
    const all = stepsOf(p, d).steps.flatMap((s) => s.links.map((e) => e.id)), thrown = all.slice(0, Math.ceil(all.length * share)), tell = `${kind} ${seed} ${share} ${end}`;
    for (const said of [{ layers: 9 }, { layers: 7 }, { layers: 3 }, {}]) {
      const got = change(d, p, said, { thrown, anew: !said.layers });
      assert.ok(!got.error, `${tell} ${JSON.stringify(got.error)}`);
      const next = planOf(got), sides = sideIds(next.shapes), { scale } = got.stats;
      assert.ok(thrown.every((id) => sides.has(id)), tell);
      assert.ok(scale.now >= got.stats.least && !scale.moves, tell);
      if (said.layers === 3 && scale.now === got.stats.least) held++;
    }
  }
  assert.ok(held > 20);
});
test('«Пересчитать»: the web moves only for a better one', () => {
  for (const seed of [1, 2, 3, 4]) {
    const d = calm(50, seed), p = planOf(change(d, planOf(make(d, 12)), { layers: 8 })), was = stepsOf(p, d).total, got = change(d, p, {}, { anew: true }), now = stepsOf(got.next, d).total;
    assert.ok(now.fields > was.fields || (now.fields === was.fields && now.path <= was.path + 0.5));
    assert.equal(change(d, planOf(got), {}, { anew: true }).same, true, 'and stays there');
  }
});
test('a drawing edited by hand: what is left of the web stays where it is, and it is asked about', () => {
  const d = calm(40, 1), p = planOf(make(d, 8)), [gone] = sideIds(p.shapes), cut = { ...p, shapes: p.shapes.filter((s) => !sideIds([s]).has(gone)) }, was = chainOf(cut), got = change(d, cut, { layers: 7 });
  assert.equal(got.ask, true);
  assert.ok(was.length > 3 && was.filter((k) => spots(got.next).has(k)).length >= was.length - 1);
});

test('the player\'s own links: gone round, and it is said if there are fewer layers than asked for', () => {
  let said = 0;
  for (const seed of [1, 2, 3, 4]) {
    const d = busy(50, seed, 'even', 20), got = make(d);
    if (got.error) continue;
    const { scale } = got.stats;
    const all = make({ ...d, links: d.links.filter((l) => l.faction !== 'res'), fields: d.fields.filter((f) => f.faction !== 'res') }).stats.scale;
    assert.ok(!all.held && all.now >= scale.now);
    if (all.now > scale.now) { assert.equal(scale.held, true); said++; }
  }
  assert.ok(said > 0);
  assert.equal(make(calm(20, 1)).stats.scale.held, false);
});
test('a portal with hardly a link left isn\'t given more than it can throw', () => {
  const d = calm(40, 2), p = planOf(make(d, 8)), last = chainOf(p, d).at(-1), far = Array.from({ length: 7 }, (_, i) => portalAt('far' + i, -4000 - i * 50, -4000 + i * 300)), hub = d.portals.find((q) => coordKey(q) === last);
  const full = { ...d, portals: [...d.portals, ...far], links: far.map((q, i) => ({ id: 'f' + i, a: hub, b: q, faction: 'res' })) }, got = make(full, 8), now = stepsOf(got.next, full);
  assert.equal(now.total.bad.length, 0);
  assert.equal(now.total.fields, 3 * spots(got.next).size - 8);
});
test('a large zone is worked out too, up to what is said to be the most', () => {
  const d = calm(300, 1), got = make(d), more = calm(301, 1);
  assert.equal(got.stats.scale.now, LAYERS.usual);
  assert.equal(got.stats.bad, 0);
  // a page that hears nothing for long takes the worker for lost: there is a word of the search after the drawing as well
  const p = planOf(got), told = [];
  recalc({ recipe: { ...recipeOf(p), layers: 24 }, plan: p, data: calm(60, 1), faction: 'res' }, (x) => told.push(x));
  assert.ok(told.length > 3 && told.every((x) => x >= 0 && x <= 1));
  assert.deepEqual([make(more).error.code, make(more).error.max], ['many', 300]);
});
test('too few portals, or none that can be joined: it is said', () => {
  const three = [portalAt('a', 0, 0), portalAt('b', 900, 0), portalAt('c', 400, 700)], d = (portals) => ({ portals, links: [], fields: [], corners: [], truncated: {}, observedAt: 1, ring: square(-50, -50, 1000, 1000) });
  assert.equal(make(d(three.slice(0, 2))).error.code, 'few');
  const got = make(d(three));
  assert.deepEqual([got.stats.fields, got.stats.scale.now, got.stats.scale.more], [1, 1, null]);
  const row = Array.from({ length: 5 }, (_, i) => portalAt('r' + i, i * 200, 100));
  assert.equal(make(d(row)).error.code, 'fields');
});
test('the parameter: a whole number from the least to the most, anything else is as in a new plan', () => {
  const d = calm(20, 1), of = (layers) => cleanRecipe({ mode: 'web', ring: d.ring, layers });
  for (const bad of ['x', {}, 1e9, -3, 0, 2, 25, 5.5, null, undefined]) { assert.ok(!('layers' in of(bad)), String(bad)); assert.equal(recipeOf({ type: 'web', area: of(bad), shapes: [] }).layers, LAYERS.usual); }
  for (const n of [LAYERS.least, LAYERS.most]) assert.equal(of(n).layers, n);
});
test('an order of the player\'s own and a layer more: nothing of the plan is lost by it', () => {
  const d = calm(40, 3), p = planOf(make(d, 7)), input = { ...p, thrown: [], faction: 'res', data: d }, own = { ...p, ...keepOrder(input, stepsOf(p, d).steps) }, got = change(d, own, { layers: 8 });
  assert.equal(stepsOf(got.next, d).total.bad.length, 0);
  assert.equal(got.stats.scale.now, 8);
});

// the map once the plan is built: its links and its fields are the player's own
function built(d, p) {
  const by = new Map(d.portals.map((q) => [coordKey(q), q])), mine = (q) => ({ ...by.get(q), faction: 'res', level: 8, resoCount: 8 }), sides = [...sideIds(p.shapes)].map((id) => id.split('|')), used = spots(p);
  return { ...d, portals: d.portals.map((q) => (used.has(coordKey(q)) ? mine(coordKey(q)) : q)), links: sides.map(([a, b], i) => ({ id: 'w' + i, a: mine(a), b: mine(b), faction: 'res' })),
    fields: p.shapes.filter((s) => s.type === 'polygon').map((s, i) => ({ id: 'f' + i, faction: 'res', v: s.latLngs.map((q) => mine(coordKey(q))) })) };
}
test('a web of the player\'s own stands there: another one is drawn beside it or round it, never the same again', () => {
  let made = 0;
  for (const kind of PLACES) for (const seed of [1, 2]) {
    const d = calm(50, seed, kind), p = planOf(make(d, 5)), there = built(d, p), got = make(there, 6), tell = `${kind} ${seed}`;
    if (got.error) continue;
    made++;
    const next = planOf(got), now = stepsOf(next, there), stood = sideIds(p.shapes), { scale, tall } = got.stats;
    assert.equal(now.total.bad.length, 0, tell);
    assert.equal(tall, scale.now, tell);
    // every layer but the first has a link of its own
    const chain = chainOf(next, there);
    chain.forEach((k, i) => { if (i > 2) assert.ok([1, 2, 3].some((j) => !stood.has([k, chain[i - j]].sort().join('|'))), tell); });
    assert.ok(now.total.fields >= tall - 1, tell);
  }
  assert.ok(made >= 6, `${made}`);
});
test('several layers more at once: the web stays where it is all the same, and grows as far as it was told', () => {
  let short = 0;
  for (const kind of PLACES) for (const seed of [1, 5, 9]) {
    const d = calm(40, seed, kind), got = make(d, 6), p = planOf(got), { scale } = got.stats;
    if (scale.moves || scale.more == null) continue;
    for (const by of [2, 4]) {
      const next = change(d, p, { layers: scale.now + by }), tell = `${kind} ${seed} ${by}`;
      assert.ok([...spots(p)].every((k) => spots(next.next).has(k)), tell);
      assert.equal(next.stats.scale.now, Math.min(scale.most, scale.now + by), tell);
      if (scale.most < scale.now + by) short++;
    }
  }
  assert.ok(short > 0);
});
test('the price of a layer is what the way comes to with it, here or in another place', () => {
  const met = { here: 0, there: 0 };
  for (const kind of PLACES) for (const seed of [1, 2, 3]) {
    const d = calm(40, seed, kind), got = make(d, 7), { scale } = got.stats;
    if (scale.more == null) continue;
    const next = change(d, planOf(got), { layers: scale.now + 1 });
    assert.ok(Math.abs(next.stats.path - got.stats.path - scale.more) < 1, `${kind} ${seed}: ${scale.more}, ${next.stats.path - got.stats.path}`);
    met[scale.moves ? 'there' : 'here']++;
  }
  assert.ok(met.here > 3 && met.there > 0, JSON.stringify(met));
});
test('one link is thrown and a portal is left out: the larger part of the web goes on', () => {
  let n = 0, few = 0;
  for (const kind of PLACES) for (const seed of [1, 3]) {
    const d = calm(32, seed, kind), got = make(d, 8), p = planOf(got), [first] = stepsOf(p, d).steps.flatMap((s) => s.links.map((e) => e.id));
    for (const key of chainOf(p).filter((_, i) => i % 3 === seed % 3)) {
      const next = change(d, p, { out: [pointsOf(key)] }, { thrown: [first] });
      assert.ok(sideIds(next.next.shapes).has(first));
      n++;
      if (next.stats.fields <= got.stats.fields / 2) few++;
    }
  }
  assert.ok(n > 20 && few <= n / 8, `${few} of ${n}`);
});
test('the web goes nowhere once something is thrown', () => {
  let shut = 0;
  for (const kind of PLACES) for (const seed of [1, 2, 3]) {
    const d = calm(40, seed, kind), got = make(d, 9), p = planOf(got), thrown = stepsOf(p, d).steps.flatMap((s) => s.links.map((e) => e.id)).slice(0, 4);
    if (!got.stats.scale.moves) continue;
    const next = change(d, p, { layers: got.stats.scale.now + 1 }, { thrown });
    assert.ok([...spots(p)].every((k) => spots(next.next).has(k)));
    assert.deepEqual([next.stats.scale.moves, next.stats.scale.more], [false, null]);
    shut++;
  }
  assert.ok(shut > 0);
});
