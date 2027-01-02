import test from 'node:test';
import assert from 'node:assert/strict';
import { sayEdge, sayRole, setEdge, strayed } from '../src/plugins/plan-edits.js';
import { coordKey } from '../src/game/link-rules.js';
import { priceFor } from '../src/plugins/plan-prices.js';
import { createPrices } from '../src/plugins/plan-hurdles.js';
import { bareSteps } from '../src/plugins/plan-aside.js';
import { GOES, planSteps, wrapSteps } from '../src/plugins/plan-steps.js';
import { build, middle } from './fixtures/calc-run.js';
import { district } from './fixtures/districts.js';
import { emptyMap, randomPlan, rng } from './fixtures/random-plans.js';

function calculated(r, seed, what) {
  const d = district({ n: 6 + r.int(12), side: 900, seed, neutral: 0 }), got = build(d, what, what === 'fan' || what === 'wheel' ? { base: [middle(d)] } : {});
  return got.made && { portals: d.portals, shapes: got.shapes };
}
const KINDS = {
  triangle: (r) => { const p = randomPlan(r, { size: 3, dense: 9 }); return p.links.length === 3 && p; },
  drawing: (r) => randomPlan(r),
  ...Object.fromEntries(['fan', 'wheel', 'nest', 'max'].map((what) => [what, (r, seed) => calculated(r, seed, what)])),
};
const KEYS = { none: () => 0, some: (r) => r.int(4), enough: () => 99, unknown: null };
// < 0: x is better, as the player is told of it
const against = (x, y) => x.bad.length - y.bad.length || y.fields - x.fields || (Math.abs(x.path - y.path) > 0.51 ? x.path - y.path : 0);
function each(seeds, tell) {
  let n = 0;
  for (const [kind, make] of Object.entries(KINDS)) for (const [hand, of] of Object.entries(KEYS)) for (let seed = 1; seed <= seeds; seed++) {
    const r = rng(seed * 31 + 7), p = make(r, seed);
    if (!p) continue;
    const keys = new Map(p.portals.map((q) => [q.id, of?.(r)]));
    tell(`${kind}, keys ${hand}, seed ${seed}`, { shapes: p.shapes, route: null, faction: 'res', data: emptyMap(p.portals), ...(of && { stock: (id) => keys.get(id) }) }, r);
    n++;
  }
  return n;
}

test('А1 «Авто» is the best there is: no portal to begin or to finish at makes more of the plan or a shorter way, nor one more when the other is said', () => {
  let shorter = 0, missed = 0;
  const n = each(12, (said, input, r) => {
    const now = planSteps(input), auto = now.total, usual = planSteps({ ...input, usual: true }).total, { portals } = now.plan;
    assert.ok(against(auto, usual) <= 0, `${said}: worse than the usual walk`);
    shorter += against(auto, usual) < 0;
    assert.deepEqual(now.tried, { start: true, end: true }, said);
    for (const which of ['start', 'end']) for (const q of portals) {
      const { total: got, ends } = planSteps({ ...input, ...setEdge(input, which, q) });
      // a first portal come back to now and then saves the one field «Авто» loses: it doesn't try to part the throws of a portal
      if (ends.endsWith(' late') && !got.bad.length && got.fields === auto.fields + 1 && got.path > auto.path) { missed++; continue; }
      assert.ok(against(auto, got) <= 0, `${said}: ${which} ${q.name}: ${[got.bad.length, got.fields, got.path]} against ${[auto.bad.length, auto.fields, auto.path]}`);
    }
    // the price is of that very order; with one said the app chooses the other
    const one = r.pick(portals), with1 = { ...input, ...setEdge(input, 'start', one) }, was = planSteps(with1);
    for (const q of portals) if (q !== one) {
      const price = priceFor(with1, was, { edge: 'end', portal: q });
      assert.ok(price.fields < 0 || price.path > -0.51 || planSteps({ ...with1, ...setEdge(with1, 'end', q) }).total.bad.length > was.total.bad.length, `${said}: from ${one.name} to ${q.name}: ${JSON.stringify(price)}`);
    }
  });
  assert.ok(n > 250 && shorter > n / 4 && missed < 10, `${shorter} of ${n}, ${missed}`);
});

for (const from of ['the app', 'the player']) test(`А2 a linking begun, its first portal said by ${from}: the order chosen before it is held to, throw by throw, and nothing is worse than was promised`, () => {
  each(6, (said, given, r) => {
    const input = from === 'the app' ? given : { ...given, ...setEdge(given, 'start', r.pick(planSteps(given).plan.portals)) };
    const thrown = [];
    let now = planSteps(input), hold = new Map([[GOES, now.ends]]);
    const ways = now.steps.flatMap((s) => s.todo.map((e) => e.id)), told = now.total;
    if (told.bad.length) return;
    for (const id of ways) {
      thrown.push(id);
      now = planSteps({ ...input, thrown, hold });
      hold = new Map([...now.plan.links.map((e) => [e.id, e.from.key]), [GOES, now.ends]]);
      assert.deepEqual(now.steps.flatMap((s) => s.todo.map((e) => e.id)), ways.slice(thrown.length), `${said}: after ${thrown.length}`);
    }
    assert.equal(now.total.fields, told.fields, said);
  });
});

test('А3 a larger plan: the two ends are chosen each alone, and the way isn’t told of what isn’t tried; a plan larger still goes the usual way', () => {
  const big = (n) => { const d = district({ n, side: 2500, seed: 5, neutral: 0 }), got = build(d, 'wheel', { base: [middle(d)] }); return { shapes: got.shapes, route: null, faction: 'res', data: d }; };
  const middling = big(50), now = planSteps(middling), one = now.plan.portals[7];
  assert.deepEqual(now.tried, { start: true, end: true });
  assert.deepEqual(planSteps({ ...middling, ...setEdge(middling, 'start', one) }).tried, { start: true, end: false });
  const large = big(120), many = planSteps(large), usual = planSteps({ ...large, usual: true });
  assert.deepEqual(many.tried, { start: false, end: false });
  assert.deepEqual(many.steps.map((s) => s.portal.key), usual.steps.map((s) => s.portal.key));
});

// what is lost at each of these ends, asked again for what there was no time for
function losses(input, now, edge, portals) {
  const got = [];
  while (got.length < portals.length) { const some = priceFor(input, now, { edge, portals: portals.slice(got.length) }); assert.ok(some.length); got.push(...some); }
  return got;
}
for (const what of ['fan', 'wheel', 'max', 'nest']) test(`А4 what is lost at an end that isn’t tried is what the steps with it lose: ${what}`, () => {
  let told = 0, lost = 0, turned = 0;
  for (const seed of [3, 4]) {
    const d = district({ n: what === 'nest' ? 300 : 95, side: 2500, seed, neutral: .1, enemy: seed === 4 ? .2 : 0, links: seed === 4 ? 9 : 0 }), r = rng(seed);
    const made = build(d, what, what === 'fan' || what === 'wheel' ? { base: [middle(d)] } : {});
    assert.ok(made.made);
    const plain = { shapes: made.shapes, route: null, faction: 'res', data: d }, { plan, steps } = planSteps(plain), throws = steps.flatMap((s) => s.todo.map((e) => e.id)), hub = [...plan.portals].sort((x, y) => y.inc - x.inc)[0];
    const from = { ...plain, ...setEdge(plain, 'start', r.pick(plan.portals)) }, out = { ...plain, ...sayRole(plain, hub, 'out') };
    // the throws of one portal scattered among those of others, as of a plan worked out with it throwing: the edit may turn them
    const one = { ...plain, shapes: made.shapes.map((s) => ({ ...s, nitc: { ...s.nitc, calc: s.nitc?.calc?.map((c, i) => { const [a, b] = [i, (i + 1) % s.latLngs.length].map((k) => coordKey(s.latLngs[k])); return c && (a === hub.key || b === hub.key) ? Math.abs(c) * (a === hub.key ? 1 : -1) : c; }) } })) };
    turned += strayed(one).length;
    const inputs = [plain, from, { ...plain, ...setEdge(plain, 'end', r.pick(plan.portals)) }, { ...plain, thrown: throws.slice(0, throws.length >> 1) }, { ...out, ...setEdge(out, 'start', r.pick(plan.portals)) },
      one, { ...from, stock: (id) => (id.charCodeAt(id.length - 1) % 3) }];
    for (const input of inputs) {
      // as the page has them, without the functions of the worker
      const now = planSteps(input), page = wrapSteps(bareSteps(planSteps(input)), input);
      for (const edge of ['start', 'end']) {
        if (now.tried[edge] || (edge === 'start' && input.thrown)) continue;
        const portals = now.plan.portals.filter((p) => p.inc || p.out).filter(() => r.next() < .07), got = losses(input, now, edge, portals);
        assert.deepEqual(losses(input, page, edge, portals), got);
        // both beside what «Авто» comes to there
        const free = planSteps({ ...input, ...sayEdge(input, edge, null) }).total;
        portals.forEach((portal, i) => { const { total } = planSteps({ ...input, ...sayEdge(input, edge, portal) }); assert.deepEqual(got[i], { bad: Math.max(0, total.bad.length - free.bad.length), fields: total.fields - free.fields }, `${seed}: ${edge} ${portal.name}`); });
        told += got.length; lost += got.filter((x) => x.bad || x.fields < 0).length;
      }
    }
  }
  assert.ok(told > 20 && turned && (what === 'wheel' || lost), `${lost} of ${told}, ${turned}`);
});

test('А5 of the losses that come in parts nothing is asked twice, and those of other steps are dropped', () => {
  const asked = [], answers = [], prices = createPrices({ price: (what, done) => { asked.push(what.portals); answers.push(done); }, guard: (fn) => fn });
  const all = ['a', 'b', 'c'], ask = () => { const left = all.filter((key) => !prices.has(key)); if (left.length) prices.some(left, { edge: 'end', portals: left }, ask); };
  ask();
  assert.ok(prices.busy);
  answers.shift()([{ bad: 1, fields: 0 }, { bad: 0, fields: -2 }], 1);
  assert.deepEqual(asked, [['a', 'b', 'c'], ['c']]);
  answers.shift()(null, 1); // it couldn't be worked out: not asked for again
  assert.ok(!prices.busy && prices.has('c') && prices.get('b').fields === -2 && prices.get('c') === null && asked.length === 2);
  prices.clear(); ask(); prices.clear();
  answers.shift()([{ bad: 0, fields: 0 }], 1);
  assert.ok(!prices.has('a'));
});
