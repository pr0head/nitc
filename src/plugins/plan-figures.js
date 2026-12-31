// What is said of a plan beside its parameters: whether the player has worked on it by hand,
// whether it was made by other parameters, and its numbers, read off the steps «Шаги» have
// (plan-steps.js). No DOM and no map here.
import { coordKey } from '../game/link-rules.js';
import { drawingRev, eachSide } from './plan-format.js';
import { linksHash, recipeHash, workedOut, zonesOf } from './plan-recipe.js';
import { KINDS } from './plan-types.js';
import { inRing } from './ring.js';
import { openRoute } from './plan-route.js';

// What of the plan is the player's own work, for it not to be worked out anew unasked: 'old':
// a plan of before, there is no telling; 'links': the drawing was changed; 'order'; null: nothing
export function handEdits({ shapes, route, area }) {
  if (!shapes.length) return null;
  if (!workedOut(area)) return 'old';
  if (linksHash(shapes) !== area.made[0]) return 'links';
  const { steps, auto } = openRoute(route);
  return steps && !auto ? 'order' : null;
}
// The portals of the drawing no zone has: [{lat, lng}]. A new calculation takes nothing to them. The anchors of a nest may
// stand anywhere, and what is thrown already stays; thrown: links
export function outsideZone(shapes, recipe, thrown = []) {
  const zones = zonesOf(recipe).map(inRing), done = new Set(thrown), out = new Map();
  if (!zones.length) return [];
  const free = new Set(KINDS[recipe.type].zones.holds ? [] : recipe.base.map(coordKey));
  eachSide(shapes, (id, { latLngs: v }, i) => {
    if (!done.has(id)) for (const p of [v[i], v[(i + 1) % v.length]]) if (!free.has(coordKey(p))) out.set(coordKey(p), p);
  });
  return [...out.values()].filter((p) => !zones.some((has) => has(p))).map(({ lat, lng }) => ({ lat, lng }));
}
// the drawing was made by other parameters than these
export const outdated = ({ shapes }, recipe) => !!shapes.length && !!recipe.made && recipeHash(recipe) !== recipe.made[1];

// now: planSteps() of the plan; recipe: its parameters. fields, path, ap: as in «Шаги»; what else, is by the type
// (`numbers` of plan-types.js)
export function figures(now, recipe) {
  const { total, plan } = now, base = recipe.base.map(coordKey), all = [...plan.links, ...plan.skipped];
  const spots = new Map(all.flatMap((e) => [[e.a.key, e.a], [e.b.key, e.b]]));
  return {
    fields: total.fields, links: plan.links.length, path: total.path, ap: total.ap, portals: plan.portals.length, bad: total.bad.length, skipped: plan.skipped.length,
    ...KINDS[recipe.type].numbers({ links: plan.links, all, spots, base, recipe, fields: plan.fieldList, thrown: now.marks, beside: now.beside }), // all: the links left out too; fields: as they are drawn
  };
}
// What the panel shows of the plan as it is: the figures, and used: how many of its portals are in the zones.
// begun: something of the plan is done; whole(key): whether the map has shown all there is around the portal. Until it has for
// all of them, whose they are and what stands there isn't known, and the way comes out shorter: it is that of the calculation then
export function numbersOf(now, recipe, { shapes, route = null, begun = false, whole = () => true } = {}) {
  const has = zonesOf(recipe).map(inRing), got = figures(now, recipe), { held } = recipe;
  if (held?.length === 4 && !begun && now.plan.portals.some((p) => !whole(p.key)) && drawingRev(shapes, route) === held[2]) got.path = held[3];
  return { ...got, used: now.plan.portals.filter((p) => has.some((fn) => fn(p))).length };
}
