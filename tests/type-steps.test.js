// What every type of a plan comes to, written down: the numbers and the steps of plans on invented districts,
// new, after what the player says at «Земля», half thrown and worked out again. It says nothing of what is
// right. It shows which types a change has touched: a change made for one is to leave the others as they are.
//
// The lines are in fixtures/type-steps/. When a change is meant:
//   UPDATE=1 node --test tests/type-steps.test.js
// writes them anew, and git diff shows what it has done to each type.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { recalc } from '../src/plugins/plan-recalc.js';
import { figures } from '../src/plugins/plan-figures.js';
import { cleanRecipe, emptyRecipe, recipeOf } from '../src/plugins/plan-recipe.js';
import { calcOf } from '../src/plugins/plan-route.js';
import { dropOrder, sayEdge, sayRole } from '../src/plugins/plan-edits.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { hashOf } from '../src/plugins/plan-text.js';
import { coordKey } from '../src/game/link-rules.js';
import { district, portalAt, square } from './fixtures/districts.js';
import { middle } from './fixtures/calc-run.js';
import { graphText } from './fixtures/same-steps.js';
import { randomPlan, rng } from './fixtures/random-plans.js';

const DIR = new URL('./fixtures/type-steps/', import.meta.url);
const calm = district({ n: 34, side: 1600, seed: 11 });
const busy = district({ kind: 'clusters', n: 40, side: 2200, seed: 5, enemy: 0.2, links: 7, own: 3, low: 0.2 });
const streets = district({ kind: 'streets', n: 36, side: 1800, seed: 8, enemy: 0.1, links: 4 });
// two anchors far from their zones, on both banks of the base
const banks = (() => {
  const r = rng(3), zones = [[-900, 1500], [-900, 3000], [-600, -2600]].map(([x, y]) => [x, y, x + 1500, y + 900]), base = [portalAt('a', -2500, 0), portalAt('b', 2500, 0)];
  const tops = zones.flatMap(([x1, y1, x2, y2], k) => Array.from({ length: 9 }, (_, i) => portalAt(`z${k}-${i}`, x1 + r.next() * (x2 - x1), y1 + r.next() * (y2 - y1), i % 3 ? {} : { faction: 'neu', level: 0, resoCount: 0 })));
  const rings = zones.map((z) => square(...z));
  return { portals: [...base, ...tops], links: [], fields: [], corners: [], truncated: {}, observedAt: 1, ring: rings[0], rings: rings.slice(1), base };
})();
const twoOf = (d) => [middle(d, 0.1, 0.2), middle(d, 0.9, 0.2)], hub = (d) => [middle(d)];
const keysOf = (d) => new Map(d.portals.map((p, i) => [p.id, i % 4]));

// file → [[name, type, district, parameters, keys]]
const PLANS = {
  nest: [
    ['спокойный район', 'nest', calm, { base: twoOf(calm) }],
    ['без связи вершин', 'nest', calm, { base: twoOf(calm), tie: false }],
    ['опорники подобраны', 'nest', streets, {}],
    ['помехи, обходить', 'nest', busy, { base: twoOf(busy) }],
    ['помехи, обходить, опорники подобраны', 'nest', busy, {}],
    ['помехи, снос', 'nest', busy, { base: twoOf(busy), capture: true }],
    ['три зоны, обе стороны', 'nest', banks, { base: banks.base, rings: banks.rings }],
  ],
  fan: [
    ['спокойный район', 'star', calm, { base: hub(calm), way: 'fan' }],
    ['помехи, обходить', 'star', busy, { base: hub(busy), way: 'fan' }],
    ['помехи, снос', 'star', busy, { base: hub(busy), way: 'fan', capture: true }],
    ['улицы', 'star', streets, { base: hub(streets), way: 'fan' }],
  ],
  wheel: [
    ['спокойный район', 'star', calm, { base: hub(calm), way: 'wheel' }],
    ['помехи, обходить', 'star', busy, { base: hub(busy), way: 'wheel' }],
    ['помехи, снос', 'star', busy, { base: hub(busy), way: 'wheel', capture: true }],
  ],
  max: [
    ['спокойный район', 'max', calm, {}],
    ['помехи, обходить', 'max', busy, {}],
    ['помехи, снос', 'max', busy, { capture: true }],
    ['свои ключи', 'max', streets, { owned: true }, keysOf(streets)],
  ],
};

const code = (d) => { const ids = new Map(d.portals.map((p) => [coordKey(p), p.id])); return (p) => ids.get(p.key) ?? '?'; };
// the numbers, the steps in words, and a mark of all the rest that planSteps() says
function said(what, now, id, more = '') {
  const { fields, path, bad } = now.total, tasks = (s) => s.tasks.map((t) => ({ own: t.enemy ? 'снести' : t.capture ? 'захватить' : 'резонаторы', raze: 'снос', virus: 'вирус', keys: 'ключи' })[t.kind] ?? t.kind).join('+');
  return [`${what}: полей ${fields}, линков ${now.plan.links.length}, путь ${Math.round(path)} м, не кинуть ${bad.length}${more} · ${hashOf(graphText(now))}`,
    '  ' + now.steps.map((s) => `${id(s.portal)}${s.tasks.length ? `(${tasks(s)})` : ''}${s.links.length ? '>' + s.links.map((e) => id(e.to)).join(',') : ''}`).join(' ')].join('\n');
}

function tale([name, type, d, given, keys = null]) {
  const id = code(d), out = [`# ${name}`], recipe = emptyRecipe(type, { ring: d.ring, ...given }), stock = keys ? (p) => keys.get(p) ?? 0 : undefined;
  const work = (r, plan, more) => recalc({ recipe: r, plan, data: d, faction: 'res', keys, ...more });
  const input = (p, thrown = []) => ({ shapes: p.shapes, route: p.route, thrown, faction: 'res', data: d, stock });
  const tell = (what, p, thrown) => { const now = planSteps(input(p, thrown)), f = figures(now, recipeOf(p)); out.push(said(what, now, id, f.layers ? `, слоёв ${f.layers}` : '')); return now; };
  const again = (what, p, change = {}, more = {}) => {
    const r = { ...recipeOf(p), ...change }, got = work(r, { ...p, area: cleanRecipe(r) }, more);
    if (got.error) { out.push(`${what}: отказ ${JSON.stringify(got.error)}`); return null; }
    const next = { type, ...got.next };
    tell(`${what}${got.same ? ', план прежний' : ''}${got.ask ? ', спросит' : ''}`, next, more.thrown);
    return next;
  };
  const first = work(recipe, { shapes: [], route: null, area: null });
  if (first.error) return [...out, `отказ ${JSON.stringify(first.error)}`].join('\n');
  const p = { type, ...first.next }, now = tell('новый', p);
  // the anchors; of as many fields as possible those of the most links
  const base = recipeOf(p).base, busiest = [...now.plan.portals].sort((a, b) => b.out + b.inc - a.out - a.inc || (a.key < b.key ? -1 : 1));
  const main = base.length ? base.map((b) => now.plan.portals.find((q) => q.key === coordKey(b))) : busiest.slice(0, 2), side = busiest.find((q) => !main.includes(q));
  const say = (it, ...list) => list.reduce((q, [how, a, b]) => ({ ...q, ...how(input(q), a, b) }), it);
  const [a, b = side] = main, name1 = id(a), name2 = id(b);
  const steps = [
    [`${name1} кидает`, [sayRole, a, 'out']], [`${name1} принимает`, [sayRole, a, 'in']], [`${name2} кидает`, [sayRole, b, 'out']],
    [`оба кидают`, [sayRole, a, 'out'], [sayRole, b, 'out']], [`${name1} кидает, потом авто`, [sayRole, a, 'out'], [sayRole, a, null]],
    [`начать с ${name1}`, [sayEdge, 'start', a]], [`закончить на ${name1}`, [sayEdge, 'end', a]], [`начать с ${name2}, закончить на ${name1}`, [sayEdge, 'start', b], [sayEdge, 'end', a]],
    [`начать с ${id(side)}`, [sayEdge, 'start', side]], [`${name1} кидает, начать с ${name1}`, [sayRole, a, 'out'], [sayEdge, 'start', a]],
  ];
  for (const [what, ...list] of steps) tell(what, say(p, ...list));
  const roled = say(p, [sayRole, a, 'out'], [sayEdge, 'start', a]);
  tell('роль и начало, порядок сброшен', { ...roled, ...dropOrder(input(roled)) });
  again('роль и начало, пересчитать', roled, {}, { anew: true });
  again(`без ${id(side)}`, p, { out: [{ lat: side.lat, lng: side.lng }] });
  const half = [...calcOf(p.shapes).keys()].slice(0, Math.floor(now.plan.links.length / 2));
  tell('половина брошена', p, half);
  again('половина брошена, пересчитать', p, {}, { thrown: half, anew: true });
  return out.join('\n');
}

// one's own drawing has no parameters: the order is all the app's
function drawing(seed) {
  const r = rng(seed), { portals, shapes } = randomPlan(r, { size: 6 + seed % 5 }), d = { portals, links: [], fields: [], corners: [], truncated: {}, observedAt: 1 }, id = code(d);
  const it = { shapes, route: null, thrown: [], faction: 'res', data: d }, now = planSteps(it), a = now.plan.portals[0];
  return [`# рисунок ${seed}`, said('как есть', now, id), ...[[`${id(a)} кидает`, sayRole(it, a, 'out')], [`начать с ${id(a)}`, sayEdge(it, 'start', a)], [`закончить на ${id(a)}`, sayEdge(it, 'end', a)]]
    .map(([what, change]) => said(what, planSteps({ ...it, ...change }), id))].join('\n');
}

function same(name, text) {
  const file = new URL(`${name}.txt`, DIR);
  if (process.env.UPDATE) { mkdirSync(DIR, { recursive: true }); writeFileSync(file, text + '\n'); return; }
  const was = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trimEnd().split('\n'), is = text.split('\n'), off = is.findIndex((x, i) => x !== was[i]);
  assert.ok(off < 0 && is.length === was.length, `«${name}» isn't what it was. Line ${off + 1}, ${is.slice(0, off + 1).findLast((x) => x.startsWith('#'))}\nwas: ${was[off]}\nnow: ${is[off]}`);
}
for (const [name, list] of Object.entries(PLANS)) test(`${name}: the plans and the steps as they were written down`, () => same(name, list.map(tale).join('\n\n')));
test('own: the steps of drawings as they were written down', () => same('own', Array.from({ length: 12 }, (_, i) => drawing(i + 1)).join('\n\n')));
