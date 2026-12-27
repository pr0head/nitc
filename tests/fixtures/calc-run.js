// A plan of a type worked out on a district, looked at by «Земля» and, apart from any code of
// the calculations, throw by throw.
import assert from 'node:assert/strict';
import { calcGround } from '../../src/plugins/calc-base.js';
import { calcShapes } from '../../src/plugins/calc-shapes.js';
import { maximum } from '../../src/plugins/calc-max.js';
import { onePass } from '../../src/plugins/calc-pass.js';
import { fan, wheel } from '../../src/plugins/calc-star.js';
import { nest, pickAnchors } from '../../src/plugins/calc-nest.js';
import { emptyRecipe } from '../../src/plugins/plan-recipe.js';
import { calcOf } from '../../src/plugins/plan-route.js';
import { planSteps } from '../../src/plugins/plan-steps.js';
import { arcsCross, distanceM, greatArc } from '../../src/map/geo.js';
import { coordKey, fieldBank, fieldSize, fieldTest, linkKey } from '../../src/game/link-rules.js';

const pointOf = (key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng }; };
const arcOf = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);
export const middle = (d, x = 0.5, y = 0.5, ok = (p) => p.faction !== 'enl') =>
  d.portals.filter(ok).reduce((a, b) => (Math.hypot(b.x - x * d.side, b.y - y * d.side) < Math.hypot(a.x - x * d.side, a.y - y * d.side) ? b : a));

// what: 'fan', 'wheel', 'nest', 'max' or 'once', «Максимум полей» in one pass; thrown: [[from, to]]; → {g, made, shapes, now} or {g, made: null}
export function build(d, what, said = {}, { thrown = [], data = d, ...more } = {}) {
  const type = what === 'once' ? 'max' : ['nest', 'max'].includes(what) ? what : 'star', take = { type, data, faction: 'res', thrown };
  let recipe = emptyRecipe(type, { ring: d.ring, way: what, pass: what, ...said }), g = calcGround({ ...take, recipe });
  if (type === 'nest' && recipe.base.length < 2) {
    const got = pickAnchors(g);
    if (!got) return { g, made: null };
    recipe = { ...recipe, base: got.map((i) => g.list[i]) };
    g = calcGround({ ...take, recipe });
  }
  const made = what === 'max' ? maximum(g, more) : what === 'once' ? onePass(g, more) : what === 'nest' ? nest(g, more) : (what === 'fan' ? fan : wheel)(g, more);
  if (!made) return { g, made, recipe };
  const shapes = calcShapes(g, made, { color: '#a24ac3' }), ids = thrown.map(([a, b]) => linkKey(a, b));
  return { g, made, recipe, shapes, now: planSteps({ shapes, faction: 'res', data, thrown: ids, usual: true, spare: recipe.out.map(coordKey) }) };
}

// Every throw in turn: it goes from a portal of ours, or one to be taken, that reaches and isn't under a
// field, with no more than 8 from it, over no link. → the number of fields that close.
// left(thing): what of the map is there when it is built
export function walk(shapes, data, { thrown = [], left = () => true, said = '' } = {}) {
  const calc = calcOf(shapes), known = new Map(data.portals.map((p) => [coordKey(p), p]));
  const links = data.links.filter((l) => left([l.a, l.b], l) && !calc.has(linkKey(l.a, l.b))).map((l) => ({ a: l.a, b: l.b, own: l.faction === 'res', arc: arcOf(l.a, l.b) }));
  const covers = data.fields.filter((f) => left(f.v, f)).map((f) => fieldTest(f.v)), out = new Map();
  for (const l of links) if (l.own) out.set(coordKey(l.a), (out.get(coordKey(l.a)) ?? 0) + 1);
  const early = new Set(thrown.map(([a, b]) => linkKey(a, b)));
  let fields = 0;
  assert.deepEqual([...calc.keys()].slice(0, early.size).sort(), [...early].sort(), `the thrown are first ${said}`);
  for (const [id, { from }] of calc) {
    const a = pointOf(from), b = pointOf(id.split('|').find((k) => k !== from)), arc = arcOf(a, b), p = known.get(from);
    if (!early.has(id)) {
      assert.ok(!covers.some((over) => over(a)), `thrown from under a field ${said}`);
      if (p?.faction === 'res' && p.level && p.resoCount === 8) assert.ok(distanceM([a.lat, a.lng], [b.lat, b.lng]) <= 160 * Math.min(8, p.level + 1) ** 4 + 1, `too far ${said}`);
    }
    out.set(from, (out.get(from) ?? 0) + 1);
    if (!early.has(id)) assert.ok(out.get(from) <= 8, `more than 8 links ${said}`);
    assert.ok(!links.some((l) => arcsCross(l.arc, arc)), `crosses a link ${said}`);
    const own = links.filter((l) => l.own), beside = (k) => own.flatMap((l) => (coordKey(l.a) === k ? [l.b] : coordKey(l.b) === k ? [l.a] : []));
    const far = new Set(beside(coordKey(b)).map(coordKey)), top = new Map();
    for (const c of beside(from)) if (far.has(coordKey(c))) { const bank = fieldBank(a, b, c), size = fieldSize([a, b, c]); if (!(top.get(bank)?.size >= size)) top.set(bank, { size, c }); }
    for (const { c } of top.values()) { fields++; covers.push(fieldTest([a, b, c])); }
    links.push({ a, b, own: true, arc });
  }
  return fields;
}
// with «Планировать снос» what has an end in the zone goes, and what lies across the base of a nest
export const razed = (g) => (ends, it) => it.faction === 'res' || !g.raze || !(over(g, ends) || ends.some((p) => { const q = g.list[g.index.get(coordKey(p))]; return q?.zone || inside(g, p); }));
const over = (g, v) => g.recipe.type === 'nest' && g.base.length === 2 && v.some((p, i) => arcsCross(arcOf(p, v[(i + 1) % v.length]), arcOf(...g.base.map((k) => g.list[k]))));
const inside = (g, p) => { const v = g.recipe.ring; const lat = v.map((q) => q.lat), lng = v.map((q) => q.lng); return p.lat >= Math.min(...lat) && p.lat <= Math.max(...lat) && p.lng >= Math.min(...lng) && p.lng <= Math.max(...lng); };
