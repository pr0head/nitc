// What the generators of all types (calc-types.js) are made with: how a refusal is said, and what is done to
// the throws of a drawing, whatever its type. A search itself is in the file of its type. No DOM and no map here.
import { coordKey, linkKey } from '../game/link-rules.js';
import { calcShapes } from './calc-shapes.js';
import { zonesOf } from './plan-recipe.js';
import { planSteps } from './plan-steps.js';
import { KINDS } from './plan-types.js';
import { linkInRing } from './ring.js';

export class Refusal extends Error { constructor(code, more) { super(code); this.told = { code, ...more }; } }
export const refuse = (code, more = {}) => { throw new Refusal(code, more); };
// the place of a portal on the ground by its key, -1: it isn't there, or there is no key
export const spotIn = (g) => (key) => g.index.get(key) ?? -1;
// what an anchor of the type is called in a refusal
export const whoOf = (type) => (KINDS[type].anchors === 1 ? 'hub' : 'anchor');

// Nothing comes of the parameters: an anchor under a field of one's own is the first to be told of
export const without = (g, code, more) => { const k = g.base.findIndex(g.shut); refuse(...(k < 0 ? [code, more] : ['under', { who: whoOf(g.type), k, name: g.list[g.base[k]].name }])); };

const sideOf = (i, j) => (i < j ? i + '|' + j : j + '|' + i), sidesOf = ([a, b, c]) => [sideOf(a, b), sideOf(b, c), sideOf(c, a)];
// The throws as a figure of their type: in a star every portal has its link to the anchor, in a nest to
// both; one without it is out with all of its links but the thrown. bare: without the links that close
// nothing, too. → run() of calc-base.js
export function typed(g, throws, { bare = false, ...how } = {}) {
  const own = (p) => g.base.includes(p);
  for (;;) {
    const made = g.run(throws, how), there = new Set(made.throws.map((t) => sideOf(...t))), was = throws.length;
    const held = (p) => own(p) || g.base.every((q) => there.has(sideOf(p, q)) || g.up(p, q));
    throws = made.throws.slice(g.thrown.length).filter((t) => t.every(held));
    if (bare) {
      const sides = new Set(made.fields.flatMap(sidesOf)), closes = (t) => sides.has(sideOf(...t)), used = new Set(throws.filter(closes).flat());
      // a link to the anchor stays for the others of its portal
      throws = throws.filter((t) => closes(t) || t.every(own) || (t.some(own) && t.some((p) => !own(p) && used.has(p))));
    }
    if (throws.length === was) return made;
  }
}
// A throw of a new drawing that has come to nothing may leave its portal without the anchor
export function full(g, made) {
  const kept = typed(g, made.throws.slice(g.thrown.length));
  return kept.throws.length < made.throws.length ? { ...made, ...kept } : made;
}
// The anchor or the base is another one now: of the thrown links those stay that join portals of the
// new drawing or are a side of its fields, the rest are the map's
export function fitting(g, made) {
  const own = new Set(g.base), key = sideOf, old = new Set(g.thrown.map((t) => key(...t)));
  for (const [i, j] of made.throws) if (!old.has(key(i, j))) { own.add(i); own.add(j); }
  const sides = sidesOf, needed = new Set(made.fields.slice(made.early).flatMap(sides));
  const out = new Set(g.thrown.filter(([i, j]) => !(own.has(i) && own.has(j)) && !needed.has(key(i, j))).map((t) => key(...t)));
  // a field that closed before with one of those isn't the plan's
  return { ...made, throws: made.throws.filter((t) => !out.has(key(...t))), fields: made.fields.filter((v, k) => k >= made.early || !sides(v).some((id) => out.has(id))) };
}

// The portals that are the other faction's no more by the steps of the drawing: taken over or taken down for it. → whether a thing in
// the way (inWay, over of the ground) goes with them, so nothing has to be taken down for it alone
export const goesWith = (now) => ({ ends }) => ends.some((key) => now.facts.going.has(key));
// more: what else planSteps() is told
export const stepsFor = (g, made, more) => planSteps({ shapes: calcShapes(g, made), faction: g.faction, data: g.map, thrown: g.thrown.map(([i, j]) => linkKey(g.list[i], g.list[j])), spare: g.recipe.out.map(coordKey), usual: true, ...more });

// The throws of a drawing the parameters allow, whatever the map has in their way: within a zone, none
// of a portal left out. throws: [{from, to}], portals
export function allowed(recipe, throws) {
  const zones = zonesOf(recipe).map(linkInRing), out = new Set(recipe.out.map(coordKey));
  return throws.filter(({ from, to }) => !out.has(coordKey(from)) && !out.has(coordKey(to)) && zones.some((has) => has(from, to)));
}
