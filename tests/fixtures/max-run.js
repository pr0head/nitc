// «Максимум полей» on invented districts: what it comes to and how long the whole of a
// calculation takes. No node here: scripts/measure-max.mjs runs it in a browser too.
import { calcGround, side } from '../../src/plugins/calc-base.js';
import { maximum } from '../../src/plugins/calc-max.js';
import { calcShapes } from '../../src/plugins/calc-shapes.js';
import { cleanRecipe, emptyRecipe } from '../../src/plugins/plan-recipe.js';
import { recalc } from '../../src/plugins/plan-recalc.js';
import { planSteps } from '../../src/plugins/plan-steps.js';
import { coordKey } from '../../src/game/link-rules.js';
import { district, KINDS } from './districts.js';

// The share of the ground between the portals that no field covers, 0…1; one's own that stands there does. Fields of a mesh lie one in
// another or apart, so those in none are summed up
export function emptyShare(g, fields) {
  const { xy } = g, ps = g.list.map((_, i) => i).filter(g.use).sort((a, b) => xy[a][0] - xy[b][0] || xy[a][1] - xy[b][1]);
  const half = (list) => list.reduce((h, p) => { while (h.length > 1 && side(xy[h.at(-2)], xy[h.at(-1)], xy[p]) <= 0) h.pop(); h.push(p); return h; }, []).slice(0, -1);
  const hull = [...half(ps), ...half([...ps].reverse())], area = ([a, ...rest]) => rest.slice(1).reduce((s, c, k) => s + Math.abs(side(xy[a], xy[rest[k]], xy[c])), 0);
  const outer = [], own = g.data.fields.filter((f) => f.faction === g.faction).map((f) => f.v.map((p) => g.index.get(coordKey(p)) ?? -1)).filter((v) => v.every(g.use));
  for (const v of [...fields, ...own].sort((x, y) => area(y) - area(x))) {
    const mid = [0, 1].map((k) => (xy[v[0]][k] + xy[v[1]][k] + xy[v[2]][k]) / 3);
    if (!outer.some((w) => new Set(w.map((p, k) => side(xy[p], xy[w[(k + 1) % 3]], mid) > 0)).size === 1)) outer.push(v);
  }
  return hull.length < 3 ? 0 : Math.max(0, 1 - outer.reduce((s, v) => s + area(v), 0) / area(hull));
}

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
