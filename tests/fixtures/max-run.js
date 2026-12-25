// «Максимум полей» on invented districts: the calculation of before beside the new one, and how
// long the whole of a new one takes. No node here: scripts/measure-max.mjs runs it in a browser too.
import { areaScenario, planArea } from '../../src/plugins/area-planner.js';
import { calcGround } from '../../src/plugins/calc-base.js';
import { emptyShare, maximum } from '../../src/plugins/calc-max.js';
import { calcShapes } from '../../src/plugins/calc-shapes.js';
import { cleanRecipe, emptyRecipe } from '../../src/plugins/plan-recipe.js';
import { recalc } from '../../src/plugins/plan-recalc.js';
import { planSteps } from '../../src/plugins/plan-steps.js';
import { GAME } from '../../src/config.js';
import { coordKey } from '../../src/game/link-rules.js';
import { district, KINDS } from './districts.js';

export const clock = (fn) => { const t = performance.now(), got = fn(); return [got, performance.now() - t]; };
export const HOW = { clean: () => ({}), busy: (n) => ({ enemy: 0.2, links: Math.round(n * 0.12) }) };
export const sideOf = (n) => (n > 200 ? 3300 : n > 100 ? 3000 : 2000);
export const districtOf = ({ kind, n, how, seed }) => district({ kind, n, side: sideOf(n), seed, ...HOW[how](n) });
export const groundOf = (d, said = {}, more = {}) => calcGround({ type: 'max', recipe: emptyRecipe('max', { ring: d.ring, ...said }), data: d, faction: 'res', ...more });

// Both searches of before, the quick one and the deep one; the most fields of any answer. → [{points, sides}]
export function before(d) {
  const { data } = areaScenario(d.ring, d, 'res', false), said = { mode: 'fields', rules: { ...GAME, faction: 'res' } };
  const quick = planArea(d.ring, data, said), deep = planArea(d.ring, data, { ...said, deep: true, baseline: quick, allFirst: true });
  return [...quick.candidates, ...deep.candidates, ...(deep.exterior ? [deep.exterior] : [])].reduce((a, b) => (b.length > a.length ? b : a), []);
}
function wayOf(fields) {
  const from = new Map();
  for (const { points, sides } of fields) sides.forEach(({ step, dir }, i) => { if (step != null) from.set(step, points[dir === 1 ? i : (i + 1) % 3]); });
  return [...from].sort((a, b) => a[0] - b[0]).map(([, p]) => p).reduce((s, p, i, list) => s + (i ? Math.hypot(p.x - list[i - 1].x, p.y - list[i - 1].y) : 0), 0);
}

// → [{kind, size, how, seed, n, was, is: {fields, empty, path, ms}}]
export function compared({ sizes = [30, 50, 75, 100, 150, 200, 300], seeds = [1, 2, 3] } = {}) {
  const out = [];
  for (const size of sizes) for (const kind of KINDS) for (const how of Object.keys(HOW)) for (const seed of seeds) {
    const d = districtOf({ kind, n: size, how, seed }), g = groundOf(d);
    const [old, a] = clock(() => before(d)), [made, b] = clock(() => maximum(groundOf(d)));
    const now = planSteps({ shapes: calcShapes(g, made), faction: 'res', data: d });
    out.push({ kind, size, how, seed, n: d.portals.filter((p) => p.faction !== 'enl').length,
      was: { fields: old.length, empty: emptyShare(g, old.map((f) => f.points.map((p) => g.index.get(coordKey(p))))), path: wayOf(old), ms: a },
      is: { fields: now.total.fields, empty: emptyShare(g, made.fields), path: now.total.path, ms: b, bad: now.total.bad.length } });
  }
  return out;
}

// the whole of a calculation as the worker does it: a new plan, a portal left out, «Пересчитать»
export function timed(at) {
  const data = districtOf(at), whole = { ...data, whole: () => 1, since: () => 1 }, recipe = emptyRecipe('max', { ring: data.ring });
  const go = (said, plan, anew) => recalc({ recipe: { ...recipe, ...said }, plan: { ...plan, ...(plan.area && { area: cleanRecipe({ ...recipe, ...said, made: plan.area.made }) }) }, data: whole, faction: 'res', anew });
  const [made, create] = clock(() => go({}, { shapes: [], route: null, area: null }, false)), used = made.next.shapes[0].latLngs[0];
  const [, change] = clock(() => go({ out: [used] }, made.next, false)), [, again] = clock(() => go({}, made.next, true)), [, was] = clock(() => before(data));
  return { ...at, fields: made.stats.fields, create, change, again, was };
}
