// «Начать с» and «Закончить на» in an order of the player's own: they put a portal only where «Перенести» would
import test from 'node:test';
import assert from 'node:assert/strict';
import { coordKey } from '../src/game/link-rules.js';
import { keepOrder, sayEdge } from '../src/plugins/plan-edits.js';
import { endPlace, priceFor, whyCode } from '../src/plugins/plan-prices.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { emptyRecipe } from '../src/plugins/plan-recipe.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { middle } from './fixtures/calc-run.js';
import { district } from './fixtures/districts.js';
import { randomPlan, rng } from './fixtures/random-plans.js';

const TYPES = {
  nest: (d) => ['nest', { base: [middle(d, 0.1, 0.2), middle(d, 0.9, 0.2)] }], fan: (d) => ['star', { base: [middle(d)], way: 'fan' }],
  wheel: (d) => ['star', { base: [middle(d)], way: 'wheel' }], max: () => ['max', {}], mosaic: () => ['mosaic', { levels: 3 }], once: () => ['max', { pass: 'once' }],
};
function inputs(what) {
  if (what === 'own') return Array.from({ length: 10 }, (_, i) => {
    const { portals, shapes } = randomPlan(rng(i + 1), { size: 6 + i % 5 });
    return { shapes, route: null, thrown: [], faction: 'res', data: { portals, links: [], fields: [], corners: [], truncated: {}, observedAt: 1 } };
  });
  return [1, 2, 3].flatMap((seed) => {
    const data = district({ n: 18, side: 1200, seed }), [type, more] = TYPES[what](data);
    const got = recalc({ recipe: emptyRecipe(type, { ring: data.ring, ...more }), plan: { shapes: [], route: null, area: null }, data, faction: 'res' });
    return got.error ? [] : [{ shapes: got.next.shapes, route: got.next.route, thrown: [], faction: 'res', data }];
  });
}

for (const what of ['own', ...Object.keys(TYPES)]) test(`${what}: an end that would leave throws that can't be made is refused, the others are not`, () => {
  let shut = 0, free = 0;
  for (const it of inputs(what)) for (const thrown of [0, 3]) {
    const was = planSteps(it), pinned = { ...it, ...keepOrder(it, was.steps), thrown: was.steps.flatMap((s) => s.links.map((e) => e.id)).slice(0, thrown) }, now = planSteps(pinned);
    assert.ok(now.own);
    for (const which of ['start', 'end']) for (const p of now.plan.portals) {
      const to = endPlace(now, which, coordKey(p));
      if (!to) continue;
      const next = planSteps({ ...pinned, ...keepOrder(pinned, to.steps) }), more = next.total.bad.length > now.total.bad.length, tell = `${what} ${which} ${p.id ?? p.key}`;
      assert.equal(!!to.why, more, tell);
      assert.equal(priceFor(pinned, now, { edge: which, portal: p }).why, whyCode(to.why), tell);
      if (to.why) shut++; else free++;
    }
  }
  assert.ok(free > 0, 'some can be chosen');
  if (what !== 'own' && what !== 'wheel') assert.ok(shut > 0, 'and some can not');
});
test('the reason is one of those there are words for', () => {
  assert.deepEqual([null, { cover: {} }, { cover: null }, { self: true }, { id: 'x' }].map(whyCode), [null, 'covers', 'covered', 'self', 'link']);
});
for (const what of Object.keys(TYPES)) test(`${what}: with the app's own order a place to begin or to finish at tells how many throws can't be made for it, whatever is chosen now`, () => {
  const some = { start: 0, end: 0 };
  for (const it of inputs(what)) for (const edge of ['start', 'end']) {
    const now = planSteps(it), told = (from, steps) => now.plan.portals.map((p) => priceFor(from, steps, { edge, portal: p }).bad), all = told(it, now);
    now.plan.portals.forEach((p, i) => assert.equal(all[i], planSteps({ ...it, ...sayEdge(it, edge, p) }).total.bad.length - now.total.bad.length, `${what} ${edge} ${p.id}`));
    some[edge] += all.filter(Boolean).length;
    const worst = now.plan.portals[all.indexOf(Math.max(...all))], chosen = { ...it, ...sayEdge(it, edge, worst) };
    assert.deepEqual(told(chosen, planSteps(chosen)), all);
  }
  // the throws from the first portal are put off where they would cost any
  assert.equal(some.start, 0);
  if (what !== 'wheel') assert.ok(some.end > 0);
});
for (const what of Object.keys(TYPES)) test(`${what}: wherever the player begins, no field is lost for it, and what there is to do there is done first`, () => {
  let n = 0, less = 0, twice = 0;
  for (const given of inputs(what)) for (const have of [null, 0, 2]) {
    const it = { ...given, stock: have === null ? undefined : () => have }, now = planSteps(it);
    for (const p of now.plan.portals) {
      const next = planSteps({ ...it, ...sayEdge(it, 'start', p) }), key = coordKey(p), tell = `${what} ${have} ${p.id}`, mine = next.steps.filter((s) => s.portal.key === key);
      assert.equal(next.total.bad.length, 0, tell);
      assert.ok(next.total.fields >= now.total.fields - 2, tell);
      if (mine.some((s) => s.tasks.length)) assert.equal(next.steps[0], mine[0], tell);
      n++; less += next.total.fields < now.total.fields; twice += mine.length > 1;
    }
  }
  assert.ok(less <= n / 50, `${less} of ${n}`);
  if (what !== 'wheel') assert.ok(twice > 0, 'some are come back to');
});
