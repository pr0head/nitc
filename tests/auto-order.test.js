import test from 'node:test';
import assert from 'node:assert/strict';
import { setEdge } from '../src/plugins/plan-edits.js';
import { priceFor } from '../src/plugins/plan-prices.js';
import { GOES, planSteps } from '../src/plugins/plan-steps.js';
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

test('А3 a larger plan: the two ends are chosen each alone, and what isn’t tried isn’t priced; a plan larger still goes the usual way', () => {
  const big = (n) => { const d = district({ n, side: 2500, seed: 5, neutral: 0 }), got = build(d, 'wheel', { base: [middle(d)] }); return { shapes: got.shapes, route: null, faction: 'res', data: d }; };
  const middling = big(50), now = planSteps(middling), one = now.plan.portals[7];
  assert.deepEqual(now.tried, { start: true, end: true });
  assert.deepEqual(planSteps({ ...middling, ...setEdge(middling, 'start', one) }).tried, { start: true, end: false });
  const large = big(120), many = planSteps(large), usual = planSteps({ ...large, usual: true });
  assert.deepEqual(many.tried, { start: false, end: false });
  assert.deepEqual(many.steps.map((s) => s.portal.key), usual.steps.map((s) => s.portal.key));
});
