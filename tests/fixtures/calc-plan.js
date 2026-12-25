// A plan with an order it was worked out with (nitc.calc): the order the app itself comes to
// for a random drawing, some of its links thrown the other way, written on the sides. No code
// of the calculations here.
import { planSteps } from '../../src/plugins/plan-steps.js';
import { coordKey, linkKey } from '../../src/game/link-rules.js';
import { emptyMap, randomPlan } from './random-plans.js';

// throws: [{id, from: key}] in their order
export function withCalc(shapes, throws) {
  const at = new Map(throws.map((t, i) => [t.id, { n: i + 1, from: t.from }]));
  return shapes.map((s) => {
    const v = s.latLngs, n = s.type === 'polygon' ? v.length : v.length - 1;
    const calc = Array.from({ length: n }, (_, i) => {
      const t = at.get(linkKey(v[i], v[(i + 1) % v.length]));
      return !t ? null : t.from === coordKey(v[i]) ? t.n : -t.n;
    });
    const { calc: _, ...nitc } = s.nitc ?? {};
    return { ...s, nitc: calc.some((x) => x != null) ? { ...nitc, calc } : nitc };
  });
}
export const throwsOf = (now) => now.steps.flatMap((s) => s.links.map((e) => ({ id: e.id, from: e.from.key, to: e.to.key })));

// → {portals, shapes, throws, input}; turned: how many of the links go the other way
export function calcPlan(r, { turned = 0.3, size } = {}) {
  const { portals, shapes } = randomPlan(r, size ? { size } : {}), data = emptyMap(portals);
  const throws = throwsOf(planSteps({ shapes, data, faction: 'res' })).map((t) => (r.chance(turned) ? { ...t, from: t.to, to: t.from } : t));
  const made = withCalc(shapes, throws);
  return { portals, shapes: made, throws, input: { shapes: made, route: null, data, faction: 'res' } };
}
