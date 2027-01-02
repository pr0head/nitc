// The way round a drawing (calc-way.js), for a nest, a star and the most fields: the same links and fields, every throw possible, and less to walk. The web: calc-web.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { calcGround } from '../src/plugins/calc-base.js';
import { stepsFor } from '../src/plugins/calc-common.js';
import { maximum } from '../src/plugins/calc-max.js';
import { nest } from '../src/plugins/calc-nest.js';
import { calcShapes } from '../src/plugins/calc-shapes.js';
import { fan, wheel } from '../src/plugins/calc-star.js';
import { shortest, STOP } from '../src/plugins/calc-way.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { emptyRecipe, recipeOf } from '../src/plugins/plan-recipe.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { middle, walk } from './fixtures/calc-run.js';
import { district, KINDS as PLACES } from './fixtures/districts.js';

const TYPES = {
  nest: { type: 'nest', turn: false, draw: nest, say: (d) => ({ base: [middle(d, 0.1, 0.2), middle(d, 0.9, 0.2)] }) },
  wheel: { type: 'star', turn: true, draw: wheel, say: (d) => ({ base: [middle(d)], way: 'wheel' }) },
  fan: { type: 'star', turn: true, draw: fan, say: (d) => ({ base: [middle(d)], way: 'fan' }) },
  max: { type: 'max', turn: true, draw: (g) => maximum(g), say: () => ({}) },
};
const calm = (n, seed, kind) => district({ kind, n, side: 200 * Math.sqrt(n), seed });
const busy = (n, seed, kind) => district({ kind, n, side: 200 * Math.sqrt(n), seed, enemy: 0.2, links: 6, own: 4, low: 0.2 });
const groundOf = (d, { type, say }) => calcGround({ type, recipe: emptyRecipe(type, { ring: d.ring, ...say(d) }), data: d, faction: 'res' });
const sides = ({ throws }) => throws.map((t) => [...t].sort((a, b) => a - b).join()).sort();
const none = { shapes: [], route: null, area: null };

for (const [name, kind] of Object.entries(TYPES)) {
  test(`${name}: the same drawing with less to walk, and nothing of it lost`, () => {
    let was = 0, now = 0, n = 0;
    for (const place of PLACES) for (const seed of [1, 2]) for (const d of [calm(30, seed, place), busy(40, seed, place)]) for (const have of [0, 9]) {
      const g = groundOf(d, kind), plain = g.base.some(g.lost) ? null : kind.draw(g), keys = () => have, tell = `${place} ${seed} ${have} ${d.links.length}`;
      if (!plain?.fields.length) continue;
      const made = shortest(g, plain, { keys, turn: kind.turn }), [a, b] = [plain, made].map((m) => stepsFor(g, m, { stock: keys }));
      assert.deepEqual(sides(made), sides(plain), tell);
      if (!kind.turn) assert.deepEqual([...made.throws].map(String).sort(), [...plain.throws].map(String).sort(), `${tell}: each from its own end`);
      assert.ok(made.fields.length >= plain.fields.length && b.total.fields >= a.total.fields, tell);
      assert.equal(b.total.bad.length, a.total.bad.length, tell);
      assert.ok(b.plan.portals.every((q) => q.out <= 8), tell);
      assert.ok(b.total.path + STOP * b.steps.length <= a.total.path + STOP * a.steps.length + 1, tell);
      if (!a.total.bad.length) walk(calcShapes(g, made), d, { said: tell, left: (_, it) => it.faction === 'res' });
      was += a.total.path; now += b.total.path; n++;
    }
    assert.ok(n > 15, `${n}`);
    assert.ok(now < was * 0.92, `${was} ${now}`);
  });
  test(`${name}: «Пересчитать» makes a plan of before shorter, and a second time changes nothing`, () => {
    for (const seed of [1, 2, 3]) {
      const d = calm(30, seed, 'even'), g = groundOf(d, kind), recipe = emptyRecipe(kind.type, { ring: d.ring, ...kind.say(d) }), go = (plan, more) => recalc({ recipe: plan.area ? recipeOf({ type: kind.type, ...plan }) : recipe, plan, data: d, faction: 'res', ...more });
      const count = (p, thrown = []) => planSteps({ shapes: p.shapes, route: p.route, thrown, faction: 'res', data: d }), old = { ...go(none).next, shapes: calcShapes(g, kind.draw(g)) };
      const got = go(old, { anew: true }), [a, b] = [old, got.next].map((p) => count(p));
      assert.ok(b.total.fields >= a.total.fields && b.total.path < a.total.path + 1, `${seed}`);
      assert.equal(go(got.next, { anew: true }).same, true, `${seed}: and stays so`);
      // with a part of it thrown it is never worse than it was
      const ids = b.steps.flatMap((s) => s.links.map((e) => e.id)), thrown = ids.slice(0, Math.ceil(ids.length * 0.4)), more = go(got.next, { anew: true, thrown });
      const [c, e] = [count(got.next, thrown), count(more.next, thrown)];
      assert.ok(thrown.every((id) => e.plan.links.some((l) => l.id === id)), `${seed}`);
      assert.ok(e.total.bad.length === 0 && (e.total.fields > c.total.fields || e.total.path <= c.total.path + 1), `${seed}`);
    }
  });
}
test('a large wheel: the anchor throws eight at most, so it is come to early, and the way is shorter all the same', () => {
  for (const seed of [1, 2]) {
    const d = calm(120, seed, 'even'), g = groundOf(d, TYPES.wheel), plain = wheel(g), made = shortest(g, plain, { turn: true }), [a, b] = [plain, made].map((m) => stepsFor(g, m));
    assert.deepEqual([b.total.bad.length, b.total.fields], [0, a.total.fields]);
    assert.ok(b.total.path < a.total.path * 0.92, `${a.total.path} ${b.total.path}`);
  }
});
