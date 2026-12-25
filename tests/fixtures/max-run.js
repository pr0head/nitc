// «Максимум полей» on invented districts: what it comes to and how long the whole of a
// calculation takes. No node here: scripts/measure-max.mjs runs it in a browser too.
import { calcGround } from '../../src/plugins/calc-base.js';
import { emptyShare, maximum } from '../../src/plugins/calc-max.js';
import { calcShapes } from '../../src/plugins/calc-shapes.js';
import { cleanRecipe, emptyRecipe } from '../../src/plugins/plan-recipe.js';
import { recalc } from '../../src/plugins/plan-recalc.js';
import { planSteps } from '../../src/plugins/plan-steps.js';
import { district, KINDS } from './districts.js';

export const clock = (fn) => { const t = performance.now(), got = fn(); return [got, performance.now() - t]; };
export const HOW = { clean: () => ({}), busy: (n) => ({ enemy: 0.2, links: Math.round(n * 0.12) }) };
export const sideOf = (n) => (n > 200 ? 3300 : n > 100 ? 3000 : 2000);
export const districtOf = ({ kind, n, how, seed }) => district({ kind, n, side: sideOf(n), seed, ...HOW[how](n) });
export const groundOf = (d, said = {}, more = {}) => calcGround({ type: 'max', recipe: emptyRecipe('max', { ring: d.ring, ...said }), data: d, faction: 'res', ...more });

// → [{kind, size, how, seed, n, fields, empty, path, ms, bad}]
export function measured({ sizes = [30, 50, 75, 100, 150, 200, 300], seeds = [1, 2, 3] } = {}) {
  const out = [];
  for (const size of sizes) for (const kind of KINDS) for (const how of Object.keys(HOW)) for (const seed of seeds) {
    const d = districtOf({ kind, n: size, how, seed }), g = groundOf(d);
    const [made, ms] = clock(() => maximum(groundOf(d)));
    const now = planSteps({ shapes: calcShapes(g, made), faction: 'res', data: d });
    out.push({ kind, size, how, seed, n: d.portals.filter((p) => p.faction !== 'enl').length,
      fields: now.total.fields, empty: emptyShare(g, made.fields), path: now.total.path, ms, bad: now.total.bad.length });
  }
  return out;
}

// the whole of a calculation as the worker does it: a new plan, a portal left out, «Пересчитать»
export function timed(at) {
  const data = districtOf(at), whole = { ...data, whole: () => 1, since: () => 1 }, recipe = emptyRecipe('max', { ring: data.ring });
  const go = (said, plan, anew) => recalc({ recipe: { ...recipe, ...said }, plan: { ...plan, ...(plan.area && { area: cleanRecipe({ ...recipe, ...said, made: plan.area.made }) }) }, data: whole, faction: 'res', anew });
  const [made, create] = clock(() => go({}, { shapes: [], route: null, area: null }, false)), used = made.next.shapes[0].latLngs[0];
  const [, change] = clock(() => go({ out: [used] }, made.next, false)), [, again] = clock(() => go({}, made.next, true));
  return { ...at, fields: made.stats.fields, create, change, again };
}
