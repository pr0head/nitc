import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRecipe, emptyRecipe, LIMITS, linksHash, moveBase, moveStart, nameOf, notedOld, outgrown, OUT_MAX, recipeHash, recipeOf, sameRecipe, tooWide, ZONE_NAME_MAX, zoneNames, zonePoints } from '../src/plugins/plan-recipe.js';
import { readPlan, revOf, writePlan } from '../src/plugins/plan-format.js';
import { compareVersions, diffLines, planDiff, stitch } from '../src/plugins/plan-merge.js';
import { openRoute } from '../src/plugins/plan-route.js';
import { coordKey } from '../src/game/link-rules.js';
import * as old180 from './fixtures/nitc-1.8.0.js';
import * as before from './fixtures/steps-242fe5a.js';
import { A, B, C, D, E, NOW, OLD, oldStore, shapes } from './fixtures/old-plans.js';
import { KINDS } from '../src/plugins/plan-types.js';
import { inRing, ringIssue } from '../src/plugins/ring.js';
import { BASE, nested, TOPS } from './fixtures/nested.js';
import { createWorld } from './fixtures/tabs.js';

const { line, tri } = shapes;
const { ring } = OLD.star.area;
const zone = (d) => ring.map((p) => ({ lat: p.lat + d, lng: p.lng }));
const named = (p, name, extra) => ({ ...p, id: 'id-' + name, name, ...extra });
const TYPE = { layers: 'nest', fields: 'max', star: 'star' };
const plan = (extra) => ({ v: 2, id: 'pmbabcd1234', type: 'nest', name: 'Кафе', auto: false, note: '', created: NOW - 9, updated: NOW - 5,
  view: null, shapes: [tri(A, B, C), tri(A, B, D)], area: null, past: [], ...extra });
const full = {
  star: { ...emptyRecipe('star', { ring, base: [named(A, 'Кафе')], out: [named(D, 'Мост'), named(E, 'Парк')], capture: true }), made: ['abc1', 'def2', 'aa3'] },
  nest: { ...emptyRecipe('nest', { ring, rings: [zone(0.05), zone(0.1)], base: [named(A, 'Вокзал'), named(B, 'Маяк', { auto: true })], out: [named(D, 'Мост')] }), made: ['abc1', 'def2', 'aa3'] },
  max: { ...emptyRecipe('max', { ring, pass: 'once', out: [named(D, 'Мост')] }), made: ['abc1', 'def2', 'aa3'] },
};

test('a plan of old keeps its revision, and opening it writes nothing', () => {
  const world = createWorld();
  for (const old of Object.values(OLD)) {
    const p = plan({ ...old, type: TYPE[old.area?.mode] ?? 'own', note: 'у моста' });
    assert.equal(revOf(p), before.revOf(p), old.name);
    const text = JSON.stringify(p);
    recipeOf(p); recipeOf(p, [named(B, 'Музей')]);
    assert.equal(JSON.stringify(p), text);
    world.disk.data.set('nitc.plan.' + p.id + old.id, JSON.stringify({ ...p, id: p.id + old.id }));
  }
  const kept = new Map(world.disk.data);
  const t = world.openNew();
  for (const p of t.plans.list()) recipeOf(p);
  t.plans.heard(null);
  for (const [k, v] of kept) assert.equal(world.disk.data.get(k), v);
});

test('the plans of old as the parameters show them', () => {
  // «Вложенные слои»: the base is the side with the deepest pile
  const layers = recipeOf(plan({ area: OLD.layers.area }));
  assert.deepEqual(layers.base.map(coordKey).sort(), [A, B].map(coordKey).sort());
  assert.deepEqual([layers.ring, layers.type], [ring, 'nest']);
  // one triangle has three sides alike: no base is guessed
  assert.deepEqual(recipeOf(plan({ area: OLD.layers.area, shapes: [tri(A, B, C)] })).base, []);
  // a nest known by its lines alone: the zone goes round its tops, the base is out of it
  const lines = recipeOf(plan({ shapes: nested() }));
  assert.deepEqual(lines.base.map(coordKey).sort(), BASE.map(coordKey).sort());
  assert.deepEqual([lines.capture, ringIssue(lines.ring)], [false, null]);
  assert.deepEqual([TOPS.every(inRing(lines.ring)), BASE.some(inRing(lines.ring)), TOPS.length], [true, false, 9]);
  // once a parameter is changed it is kept with it, and the drawing goes with the parameters it had
  const kept = notedOld({ ...lines, capture: true }, lines);
  assert.deepEqual(cleanRecipe(kept).ring, lines.ring);
  assert.equal(kept.made[1], recipeHash(recipeOf(plan({ shapes: nested() }))));
  // two piles in one drawing: the deeper one
  const pile = [tri(C, D, E), tri(C, D, A), ...nested()];
  assert.deepEqual(recipeOf(plan({ shapes: pile })).base.map(coordKey).sort(), BASE.map(coordKey).sort());

  // a star: by the id on the map, else the vertex every triangle has
  const star = plan({ type: 'star', shapes: [tri(A, B, C), tri(A, C, D), line(A, E)], area: OLD.star.area }), { anchor } = OLD.star.area;
  const by = recipeOf(star);
  assert.deepEqual([by.base.length, coordKey(by.base[0]), by.base[0].id, by.way, by.capture], [1, coordKey(A), anchor, 'wheel', true]);
  assert.equal(coordKey(recipeOf(star, [{ ...E, id: anchor, name: 'Музей' }]).base[0]), coordKey(E));
  assert.deepEqual(recipeOf({ ...star, shapes: [tri(A, B, C), tri(B, D, E), tri(C, D, E)] }).base, []);

  const max = recipeOf(plan({ type: 'max', area: OLD.fields.area }));
  assert.deepEqual([max.ring, max.capture, max.start, max.base], [ring, true, OLD.fields.area.start, []]);
  assert.equal(recipeOf(plan({ type: 'own', area: OLD.fields.area })), null);
});

test('where the plan of old began goes to the route once the portal is found', () => {
  const area = { ...OLD.fields.area }, find = (id) => (id === area.start ? named(C, 'Старт') : null);
  const got = moveStart(area, null, find);
  assert.equal(got.area.start, '');
  assert.equal(openRoute(got.route).start, coordKey(C));
  assert.deepEqual(moveStart(area, null, () => null), { area, route: null });
  const own = { at: [B], start: 0 };
  assert.deepEqual(moveStart(area, own, find), { area, route: own });
});

test('a recipe is the same after sending and reading, and written the same way again', () => {
  for (const [type, r] of Object.entries(full)) {
    const kept = cleanRecipe(r), p = plan({ type, area: kept });
    assert.deepEqual(cleanRecipe(kept), kept);
    assert.deepEqual(recipeOf(p).out, r.out);
    const got = readPlan(writePlan(p), { now: NOW }).plan;
    assert.equal(revOf(got), revOf(p), type);
    assert.deepEqual(Object.keys(got.area), Object.keys(kept));
    assert.equal(recipeHash(got.area), recipeHash(r), type);
    assert.deepEqual(got.area.made, ['abc1', 'def2', 'aa3']);
    assert.equal(linksHash(got.shapes), linksHash(p.shapes));
    // what the released versions take of it
    assert.deepEqual(old180.normalizeArea(got.area), { ring, mode: kept.mode, ...(type === 'star' && { anchor: 'id-Кафе' }), capture: kept.capture, start: '' });
  }
});

test('the usual values are not written, the first five always are', () => {
  assert.deepEqual(cleanRecipe(emptyRecipe('max', { ring })), { ring, mode: 'fields', capture: true, start: '' });
  assert.deepEqual(Object.keys(cleanRecipe(full.star)), ['ring', 'mode', 'anchor', 'capture', 'start', 'base', 'way', 'out', 'made']);
  assert.deepEqual(Object.keys(cleanRecipe(full.nest)), ['ring', 'mode', 'capture', 'start', 'rings', 'base', 'out', 'made']);
  for (const old of [OLD.layers, OLD.fields, OLD.star]) assert.deepEqual(cleanRecipe(old.area), old.area);
  // a new nest without anchors is known from one of old by a mark; with them it needs none
  const kept = (base) => cleanRecipe(emptyRecipe('nest', { ring, base }));
  assert.deepEqual([kept([]).tie, kept([named(A, 'А'), named(B, 'Б')]).tie], [true, undefined]);
  assert.deepEqual(recipeOf(plan({ area: kept([]) })).base, []);
  // the zone may be missing where the base is there
  assert.equal(cleanRecipe(emptyRecipe('nest', { base: [named(A, 'А')] })).ring, undefined);
  assert.equal(cleanRecipe(emptyRecipe('nest')), null);
  assert.equal(cleanRecipe(emptyRecipe('max', { base: [named(A, 'А')] })), null);
});

test('a broken recipe: what is broken goes, the rest stays', () => {
  const plain = { ring, mode: 'layers', capture: true, start: 'x' };
  const bad = [undefined, null, 7, 'x', {}, [], [null], [7], [{ lat: 'a' }], [[]], [{ lat: 95, lng: 1 }], { length: 5 }];
  for (const mode of ['layers', 'star', 'fields']) for (const v of bad) {
    const said = { ...plain, mode, rings: v, base: v, tie: v, way: v, out: v, pass: v, made: v };
    assert.deepEqual(cleanRecipe(said), { ...plain, mode }, JSON.stringify([mode, v]));
  }
  const many = Array.from({ length: 400 }, (_, i) => ({ lat: 50 + i / 1000, lng: 30 }));
  const got = cleanRecipe({ ...plain, rings: [zone(1), many, zone(2), zone(3)], out: many, base: many.slice(0, 3), made: ['a', 'b', 'c', 'd'] });
  assert.deepEqual([got.rings.length <= KINDS.nest.zones.most - 1, got.out.length, got.base.length, got.made], [true, OUT_MAX, 2, undefined]);
  assert.equal(cleanRecipe({ ...plain, made: ['ok', 'b', '<b>'] }).made, undefined);
  const wild = cleanRecipe(JSON.parse(JSON.stringify({ ...plain, base: [{ ...A, id: 'x'.repeat(65), name: '<img src=x onerror=1>\n' + 'я'.repeat(300), evil: 1 }] })
    .replace('"evil"', '"__proto__"')));
  assert.deepEqual(Object.keys(wild.base[0]), ['lat', 'lng', 'name']);
  assert.equal(wild.base[0].name.length, 200);
  assert.ok(!wild.base[0].name.includes('\n'));
  assert.equal(Object.prototype.evil, undefined);
  for (const v of bad) assert.equal(cleanRecipe(v), null);
  assert.equal(cleanRecipe({ ...plain, start: 'x'.repeat(65) }), null);
  assert.equal(readPlan(writePlan(plan({ area: { ...plain, base: 'x', made: {} } }))).plan.area.start, 'x');
});

test('the parameters’ hash: the names and the start are no part of it, all the rest is', () => {
  for (const [type, r] of Object.entries(full)) {
    const same = recipeHash(r);
    assert.equal(recipeHash({ ...r, start: 'x', made: null, base: r.base.map(({ name, auto, ...p }) => p), out: [...r.out].reverse() }), same, type);
    const other = [{ ring: zone(0.001) }, { out: r.out.slice(1) }, ...(type === 'nest' ? [{ capture: !r.capture }] : []),
      ...(type === 'star' ? [{ way: 'wheel' }] : []), ...(type === 'nest' ? [{ rings: [] }] : []), ...(type === 'max' ? [{ pass: 'most' }] : [{ base: [named(C, 'Х')] }])];
    for (const o of other) assert.notEqual(recipeHash({ ...r, ...o }), same, type + JSON.stringify(o).slice(0, 40));
  }
  assert.equal(linksHash([tri(A, B, C)]), linksHash([line(C, B), line(B, A), tri(C, A, B)]));
  assert.notEqual(linksHash([tri(A, B, C)]), linksHash([line(C, B), line(B, A)]));
});

test('the portals to be taken down out of the zones: a nest\'s alone, kept and told apart only if there are any', () => {
  const [star, nest] = [full.star, full.nest].map((r) => ({ ...r, down: [named(E, 'Маяк')] })), { down, ...bare } = nest;
  assert.equal(recipeHash({ ...bare, down: [] }), recipeHash(full.nest), 'a plan without them is what it was');
  assert.notEqual(recipeHash(nest), recipeHash(full.nest));
  assert.deepEqual(cleanRecipe(nest).down, [named(E, 'Маяк')]);
  assert.ok(!('down' in cleanRecipe(full.nest)) && !('down' in cleanRecipe(star)));
  const many = Array.from({ length: 50 }, (_, i) => ({ lat: 50 + i / 1000, lng: 30 }));
  assert.equal(cleanRecipe({ ...nest, down: many }).down.length, KINDS.nest.down);
  for (const v of [null, 7, 'x', {}, [null], [{ lat: 'a' }]]) assert.ok(!('down' in cleanRecipe({ ...nest, down: v })));
});

test('names, sizes and the place of a plan', () => {
  assert.equal(nameOf(full.star), 'Кафе');
  assert.equal(nameOf(full.nest), 'Вокзал – Маяк');
  assert.equal(nameOf(cleanRecipe(full.nest)), 'Вокзал – Маяк');
  assert.equal(nameOf(emptyRecipe('nest', { ring, base: [named(A, 'Вокзал'), { ...B }] })), '');
  assert.equal(nameOf(full.max), '');
  assert.equal(zonePoints(full.nest).length, 14);
  assert.equal(tooWide('max', [ring]), null);
  assert.ok(tooWide('max', [ring, zone(0).map((p, i) => (i ? p : { ...p, lng: p.lng - 1 }))]) > LIMITS.max.km);
});

test('a zone of old larger than there may be now: a point may make it smaller, not larger', () => {
  const at = (x, y) => ({ lat: 55 + y / 111, lng: 37 + x / 63.8 }), was = [at(0, 0), at(9, 0), at(9, 1), at(0, 1)];
  assert.ok(tooWide('max', [was]) > 8);
  const with1 = (p) => was.map((q, i) => (i === 1 ? p : q));
  const smaller = [at(8, 0), at(8, 0.9), at(7, 0.9), at(0, 0.9)];
  assert.equal(outgrown('max', smaller, was), false, 'still too large, and yet smaller');
  assert.equal(outgrown('max', was, was), false);
  assert.equal(outgrown('max', with1(at(11, 0)), was), true);
  const fits = [at(0, 0), at(3, 0), at(3, 1), at(0, 1)];
  assert.equal(outgrown('max', was, fits), true, 'one that fitted may not outgrow the limit');
  assert.equal(outgrown('max', [at(0, 0), at(4, 0), at(4, 1), at(0, 1)], fits), false);
});

test('an anchor carried to another portal', () => {
  const r = cleanRecipe(full.star), got = moveBase(r, coordKey(A), { ...E, id: 'new', name: 'Парк' });
  assert.deepEqual([got.base, got.anchor, nameOf(got)], [[{ ...E, id: 'new', name: 'Парк' }], 'new', 'Парк']);
  assert.equal(moveBase(r, coordKey(B), E), r);
  assert.equal(moveBase(cleanRecipe(full.nest), coordKey(A), B).base.length, 1);
  assert.equal(cleanRecipe(moveBase(r, coordKey(A), E)).anchor, undefined);
});

test('two versions: a recipe worked out anew is no news, other parameters are', () => {
  const p = plan({ area: cleanRecipe(full.nest) }), words = (area) => diffLines(planDiff(p, plan({ area })), () => '');
  assert.ok(sameRecipe(p.area, { ...p.area, made: ['x', 'y', 'z'] }));
  assert.ok(!words({ ...p.area, made: ['x', 'y', 'z'] }).includes('Изменены область или параметры'));
  assert.deepEqual(words({ ...p.area, capture: true }), ['Изменены область или параметры']);
  assert.equal(compareVersions(p, plan({ area: { ...p.area, made: ['x', 'y', 'z'] } })), 'apart');
  // the portals of what came are ours, exactly
  const file = readPlan(writePlan(p)).plan;
  assert.notDeepEqual(file.area.out, p.area.out);
  assert.deepEqual(stitch(file, p).area.out, p.area.out);
  assert.deepEqual(stitch(file, p).area.base, p.area.base);
});

test('the recipe in the catalogue: a copy, an update, two tabs', () => {
  const world = createWorld(), t = world.openNew();
  t.calculated([tri(A, B, C), tri(A, B, D)], full.nest, 'Вокзал');
  const { id, area } = t.plans.active();
  assert.deepEqual(area, cleanRecipe(full.nest));
  t.plans.duplicate(id);
  assert.ok(t.plans.list().every((p) => JSON.stringify(p.area) === JSON.stringify(area)));
  t.plans.replace(id, readPlan(writePlan({ ...t.plans.get(id), area: { ...area, out: [] } })).plan);
  assert.deepEqual([world.plan(id).area.out, world.plan(id).area.base], [undefined, area.base]);
  t.plans.replace(id, readPlan(writePlan({ ...t.plans.get(id), area })).plan);

  // the recipe changed in one tab, the drawing in the other: two plans
  const other = world.openNew(), text = JSON.parse(world.disk.data.get('nitc.plan.' + id));
  other.tab.storage.setItem('nitc.plan.' + id, JSON.stringify({ ...text, area: { ...area, capture: true } }));
  t.draw((m) => m.push(line(C, E)));
  assert.equal(t.forks.length, 1);
  assert.deepEqual([world.plan(t.forks[0].to).area.capture, world.plan(id).area.capture].sort(), [false, true]);
});

test('the names of the zones: kept in their order, cleaned, gone with a broken zone; no parameter and not part of the revision', () => {
  const nest = emptyRecipe('nest', { ring, rings: [zone(0.05), zone(0.1)], base: [named(A, 'Вокзал'), named(B, 'Маяк')] });
  const names = (v, more) => cleanRecipe({ ...nest, names: v, ...more }).names;
  assert.deepEqual(names(['Юг', '', ' Парк\n<b> ']), ['Юг', '', 'Парк <b>']);
  assert.deepEqual([names(['', '', '']), names('Юг'), names([1, {}]), names(undefined)], [undefined, undefined, undefined, undefined]);
  assert.deepEqual(names(['Юг', '', '', 'Лишнее']), ['Юг']);
  assert.equal(names(['я'.repeat(300)])[0].length, ZONE_NAME_MAX);
  assert.deepEqual(names(['1', '2', '3'], { rings: [[A], zone(0.1)] }), ['1', '3']);
  assert.deepEqual(cleanRecipe(emptyRecipe('max', { ring, names: ['Парк', 'нет такой'] })).names, ['Парк']);
  const called = { ...nest, names: ['Юг', 'Север'] };
  assert.equal(recipeHash(called), recipeHash(nest));
  const made = (area) => plan({ area: cleanRecipe(area) });
  assert.equal(revOf(made(called)), revOf(made(nest)));
  assert.deepEqual(recipeOf(made(called)).names, ['Юг', 'Север']);
  assert.deepEqual([zoneNames(called), zoneNames({ ring }), zoneNames({ ring, names: ['Юг'] })], [['Юг', 'Север', 'Зона 3'], [''], ['Юг']]);
  // sent and read again
  assert.deepEqual(readPlan(writePlan(made(called))).plan.area.names, ['Юг', 'Север']);
});
