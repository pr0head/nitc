// What is said of a plan beside its parameters: whether the player has worked on it by hand,
// whether it was made by other parameters, and its numbers, read off the steps «Земля» has
// (plan-steps.js). No DOM and no map here.
import { coordKey } from '../game/link-rules.js';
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
// the drawing was made by other parameters than these
export const outdated = ({ shapes }, recipe) => !!shapes.length && !!recipe.made && recipeHash(recipe) !== recipe.made[1];

// now: planSteps() of the plan; recipe: its parameters. fields, path: as in «Земля»; what else, is by the type
// (`numbers` of plan-types.js)
export function figures(now, recipe) {
  const { total, plan } = now, base = recipe.base.map(coordKey), all = [...plan.links, ...plan.skipped];
  const spots = new Map(all.flatMap((e) => [[e.a.key, e.a], [e.b.key, e.b]]));
  return {
    fields: total.fields, links: plan.links.length, path: total.path, bad: total.bad.length, skipped: plan.skipped.length,
    ...KINDS[recipe.type].numbers({ links: plan.links, all, spots, base, recipe }), // all: the links left out too
  };
}
// what the panel shows of the plan as it is: the figures, and used: how many of its portals are in the zones
export function numbersOf(now, recipe) {
  const has = zonesOf(recipe).map(inRing);
  return { ...figures(now, recipe), used: now.plan.portals.filter((p) => has.some((fn) => fn(p))).length };
}
