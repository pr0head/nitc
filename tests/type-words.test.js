// What every type of a plan says of itself, written down as in type-steps.test.js: «Параметры», the steps it is
// made by, why it can't be worked out, its name and its numbers.
import test from 'node:test';
import { map } from './fixtures/page.js';
import { district, square } from './fixtures/districts.js';
import { middle } from './fixtures/calc-run.js';
import { same } from './fixtures/written.js';

const { createParams, createSteps } = await import('../src/plugins/plan-params.js');
const { stepsOf } = await import('../src/plugins/plan-create.js');
const { errorText } = await import('../src/plugins/param-words.js');
const { numbersOf } = await import('../src/plugins/plan-figures.js');
const { cleanRecipe, emptyRecipe, nameOf, recipeHash, recipeOf } = await import('../src/plugins/plan-recipe.js');
const { recalc } = await import('../src/plugins/plan-recalc.js');
const { planSteps } = await import('../src/plugins/plan-steps.js');

const D = district({ n: 30, side: 1500, seed: 5, enemy: 0.1, links: 3 }), [a, b] = [middle(D, 0.1, 0.2), middle(D, 0.9, 0.2)], hub = middle(D);
const north = square(0, 1700, 1500, 2400), auto = (p) => ({ ...p, auto: true });
// name → [type, parameters]
const PLANS = {
  'звезда, веер': ['star', { base: [hub], way: 'fan' }], 'звезда, колесо': ['star', { base: [hub], way: 'wheel' }], 'звезда без опоры': ['star', {}],
  'матрёшка': ['nest', { base: [a, b] }], 'матрёшка, опорники подобраны': ['nest', { base: [auto(a), auto(b)], capture: true }], 'матрёшка, один опорник': ['nest', { base: [a] }],
  'матрёшка, две зоны': ['nest', { base: [a, b], rings: [north], names: ['', 'Север'] }], 'матрёшка, пять зон': ['nest', { rings: [1, 2, 3, 4].map((k) => north.map((p) => ({ ...p, lat: p.lat + k / 50 }))) }],
  'паутина': ['web', {}], 'паутина, пять слоёв': ['web', { layers: 5 }],
  'мозаика': ['mosaic', {}], 'мозаика, три слоя': ['mosaic', { levels: 3 }],
  'максимум': ['max', {}], 'один проход': ['max', { pass: 'once', out: [hub] }],
};
const plain = (html) => html.replace(/></g, '>\n<').split('\n').map((t) => '  ' + t).join('\n');

function shown([type, said]) {
  const recipe = emptyRecipe(type, { ring: D.ring, ...said }), got = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data: D, faction: 'res', keys: new Map(D.portals.map((p) => [p.id, 2])) });
  const plan = { type, shapes: [], route: null, area: cleanRecipe(recipe), ...got.next }, now = planSteps({ shapes: plan.shapes, route: plan.route, faction: 'res', data: D });
  const work = { busy: null, ask: null, error: null, still: true, last: got.error ? null : got, edits: null, changed: false, close() {} };
  const numbers = plan.shapes.length ? numbersOf(now, recipeOf(plan)) : null;
  let box = null;
  const it = createParams({ map, dock: { add: (_, o) => { box = o.el; }, fit() {}, toPortal() {}, setFold() {} }, ov: {}, pane: 'p', nameAt: () => '', idAt: (p) => p.id, card() {}, plan: () => plan, recipe: () => recipeOf(plan), work,
    numbers: () => numbers && { fresh: true, now: numbers }, known: () => 30, portalAt: () => ({}), pick() {}, undo() {}, goTo() {}, flash() {}, tooBig: () => null, pale() {}, beyond: () => [] });
  it.show();
  const [, sum, body] = box.firstChild.kids;
  it.hide();
  return [`расчёт: ${got.error ? JSON.stringify(got.error) : 'есть'}`, `имя: «${nameOf(recipeOf(plan))}»`, `хранится: ${Object.keys(plan.area).join()} ${recipeHash(recipeOf(plan))}`, `числа: ${JSON.stringify(numbers)}`,
    plain(sum.innerHTML), plain(body.innerHTML)].join('\n');
}

// what the strip says at each step: of a new plan, and of a portal or a zone changed
function making(type, change = null) {
  const out = [], of = () => emptyRecipe(type, { ring: D.ring, base: ['max', 'web', 'mosaic'].includes(type) ? [] : type === 'star' ? [hub] : [a, b] });
  for (let i = 0; i < stepsOf({ type, change }).length; i++) for (const far of [false, true]) {
    const steps = createSteps({ map, ov: {}, pane: 'p', portalAt: () => ({}), seesPortals: () => !far, enemy: () => false, reach: () => Infinity, tooBig: () => 'big', count: () => 30, look: async () => null, hint() {}, flash() {}, done() {}, go() {} });
    steps.at({ id: 1, type, path: [i], change }, of);
    const { title, text, buttons } = steps.say();
    out.push(`${change ? JSON.stringify(change) + ' ' : ''}шаг ${i + 1}${far ? ', далеко' : ''}: ${title} · ${text} · ${buttons.filter(Boolean).map((x) => x.label).join(', ')}`);
  }
  return out;
}

// each type has what can stand in its own way, and all of them have the rest
const OWN = { star: ['outside', 'under', 'rays'], nest: ['pick', 'enemy', 'under', 'base', 'layers'], web: ['fields'], mosaic: ['fields', 'begun', 'edited'], max: ['fields'] };
const CODES = ['zone', 'size', 'many', 'few', 'taken', 'covered', 'gone', 'faction', 'cut', 'load', 'changed', 'silent', 'worker'];
const refusals = (type) => [...CODES, ...OWN[type]].flatMap((code) => [{}, { helps: true }, { raze: true, none: true }].map((more) => `${code} ${JSON.stringify(more)}: ${JSON.stringify(errorText({ code, n: 7, max: 5, km: 40, theirs: 2, under: 1, name: 'Кафе', ...more }, type))}`));

test('«Параметры» of every type, its name, numbers and what is kept of it', () => same('words-params', Object.entries(PLANS).map(([name, p]) => `# ${name}\n${shown(p)}`).join('\n\n')));
test('the steps every type is made by, and why it can\'t be', () => same('words-make', ['star', 'nest', 'web', 'mosaic', 'max'].map((type) => [`# ${type}`, ...making(type), ...(['max', 'web', 'mosaic'].includes(type) ? [] : making(type, { what: 'base', k: 0 })), ...making(type, { what: 'zone', k: 0 }), ...refusals(type)].join('\n')).join('\n\n')));
