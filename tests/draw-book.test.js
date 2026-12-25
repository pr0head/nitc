import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawBook } from '../src/plugins/draw-book.js';
import { movePortal, removeLinks } from '../src/plugins/draw-links.js';
import { keepOrder, setEdge, setRole, skipLinks, turnLink } from '../src/plugins/plan-edits.js';
import { handEdits, outdated } from '../src/plugins/plan-figures.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { cleanRecipe, emptyRecipe, rebased, recipeOf } from '../src/plugins/plan-recipe.js';
import { openRoute } from '../src/plugins/plan-route.js';
import { putOff } from '../src/plugins/plan-ways.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { coordKey } from '../src/game/link-rules.js';
import { district } from './fixtures/districts.js';
import { middle } from './fixtures/calc-run.js';
import { createWorld } from './fixtures/tabs.js';

const D = district({ n: 30, side: 1500, seed: 5, neutral: 0 });
const clone = (x) => structuredClone(x);
// a tab with the drawing tools' book over its plans, and a star worked out in it
function open(type = 'star') {
  const world = createWorld(), t = world.openNew(), { plans, bus } = t;
  const byKey = new Map(D.portals.map((p) => [coordKey(p), p]));
  const book = createDrawBook({ plans, portals: () => D.portals, at: (p) => byKey.get(coordKey(p)), save: (s) => bus.emit('drawChanged', s), settled: (s) => bus.emit('drawSettled', s) });
  bus.on('drawLoad', (s) => book.load(s));
  bus.on('routeChanged', () => book.take(plans.active()?.shapes ?? []));
  plans.startTyped(type, emptyRecipe(type, { ring: D.ring, base: type === 'star' ? [middle(D)] : [] }));
  const u = { world, t, plans, book, get plan() { return plans.active(); },
    get recipe() { return recipeOf(plans.active(), D.portals); },
    count(message, change = {}) {
      const got = recalc({ recipe: { ...u.recipe, ...change }, plan: u.plan, data: D, faction: 'res' });
      assert.ok(got.next, JSON.stringify(got.error));
      book.work(got.next, message);
      return got;
    },
    input: () => ({ shapes: u.plan.shapes, route: u.plan.route, faction: 'res', data: D }),
    steps: () => planSteps(u.input()),
    // at «Земля»
    set(change) { plans.setRoute(change.route, { shapes: change.shapes }); },
    all: () => clone({ shapes: u.plan.shapes, route: u.plan.route ?? null, area: u.plan.area, name: u.plan.name }),
  };
  u.count('Рассчитано');
  return u;
}
const others = (u) => D.portals.filter((p) => u.steps().plan.portals.some((q) => q.key === coordKey(p)) && coordKey(p) !== coordKey(u.recipe.base[0]));

test('П5: a parameter and what was worked out by it are undone in one step: shapes, steps, parameters, name', () => {
  for (const type of ['star', 'nest']) {
    const u = open(type), first = u.all();
    const change = type === 'star' ? { base: [others(u)[3]] } : { base: [], tie: false, out: [others(u)[0]] };
    u.book.change('Параметры прежние', { ...u.recipe, ...change });
    u.count();
    const second = u.all();
    assert.notDeepEqual(second.shapes, first.shapes);
    if (type === 'star') assert.notEqual(second.name, first.name, 'the name follows the anchor');
    assert.equal(u.book.undo(), 'Параметры прежние');
    assert.deepEqual(u.all(), first);
    assert.deepEqual(u.world.plan(u.plan.id).area, first.area, 'and so it is in the storage');
    assert.equal(u.book.undo(), 'Рассчитано');
    assert.deepEqual([u.plan.shapes, u.plan.area.made], [[], undefined]);
    assert.equal(u.book.undo(), null);
  }
});

test('П5: undone while it is being worked out: the parameter goes back, the edit before stays', () => {
  const u = open(), e = u.steps().plan.links.at(-1);
  u.book.edit('Удалённое возвращено', removeLinks(u.plan.shapes, new Set([e.id])));
  const edited = u.all();
  u.book.change('Способ прежний', { ...u.recipe, way: 'wheel' });
  assert.equal(outdated(u.plan, u.recipe), true);
  assert.equal(u.recipe.way, 'wheel');
  assert.equal(u.book.undo(), 'Способ прежний');
  assert.deepEqual(u.all(), edited);
  assert.equal(handEdits(u.plan), 'links');
});

test('П5: after a role given at «Земля» the undo returns the order, the role stays, and so do later skips and arrows', () => {
  const u = open(), now = u.steps(), s = now.steps.find((x) => x.todo.length > 1);
  u.set(putOff(u.input(), now, s, s.todo[0]).change);
  u.set(setEdge(u.input(), 'end', now.steps[2].portal));
  const first = u.all(), was = openRoute(first.route);
  assert.ok(was.auto && was.late.size === 1);
  const out = u.steps().steps[2].portal; // the end of the route goes with its portal
  u.book.change('Портал возвращён', { ...u.recipe, out: [out] });
  u.count();
  const mid = openRoute(u.plan.route);
  assert.equal(mid.end, null);
  const after = u.steps(), taken = after.plan.portals.at(-1), link = after.plan.links.find((e) => first.shapes.some((x) => x.latLngs.some((p) => coordKey(p) === e.a.key)) && was.points.has(e.a.key));
  u.set(setRole(u.input(), taken, 'in'));
  if (link) u.set(skipLinks(u.input(), u.steps(), [link.id]));
  const role = [...openRoute(u.plan.route).roles];
  u.book.undo();
  const back = openRoute(u.plan.route);
  assert.deepEqual([back.steps, back.auto, back.late, back.end], [was.steps, was.auto, was.late, was.end]);
  assert.deepEqual([...back.roles], role);
  if (link) assert.ok(back.skip.has(link.id));
  assert.deepEqual(u.plan.area, first.area);
  assert.equal(u.steps().total.fields > 0, true);
});

test('П5: the player\'s own order goes with a new calculation and is back after the undo', () => {
  const u = open(), now = u.steps();
  u.set(keepOrder(u.input(), [...now.steps].reverse()));
  const first = u.all();
  const got = u.count('План возвращён');
  assert.ok(got.lost.order.fields > 0 || got.lost.order.bad > 0, 'what it would cost is told');
  assert.equal(openRoute(u.plan.route).steps, null);
  u.set(turnLink(u.input(), u.steps().plan.links[4]));
  u.book.undo();
  assert.deepEqual(openRoute(u.plan.route).steps, openRoute(first.route).steps);
  assert.equal(openRoute(u.plan.route).auto, false);
});

test('several changes joined before one calculation are one step back; a change after the drawing is there is its own', () => {
  const u = open(), first = u.all(), [a, b, c] = others(u);
  u.book.change('Портал возвращён', { ...u.recipe, out: [a] });
  u.book.change('Портал возвращён', { ...u.recipe, out: [a, b] }, { join: true });
  u.count();
  const second = u.all();
  u.book.change('Портал возвращён', { ...u.recipe, out: [a, b, c] }, { join: true });
  assert.equal(u.book.undo(), 'Портал возвращён');
  assert.deepEqual(u.all(), second);
  u.book.undo();
  assert.deepEqual(u.all(), first);
});

test('the anchor carried to another portal: the parameters and the name follow, it is an edit by hand; the undo returns them', () => {
  const u = open(), first = u.all(), from = u.recipe.base[0], to = D.portals.find((p) => !u.steps().plan.portals.some((q) => q.key === coordKey(p))) ?? others(u)[0];
  const at = ({ lat, lng }) => ({ lat, lng });
  u.book.edit('Вершина возвращена', u.plan.shapes.map((s) => ({ ...s, latLngs: s.latLngs.map((p) => (coordKey(p) === coordKey(from) ? at(to) : p)) })), { from: at(from), to: at(to) });
  assert.deepEqual([u.recipe.base[0].id, u.plan.area.anchor, u.plan.name], [to.id, to.id, to.name]);
  assert.equal(handEdits(u.plan), 'links');
  u.book.undo();
  assert.deepEqual(u.all(), first);
});

test('Ф11: only the parameters changed: kept through a reload; an own name is not touched', () => {
  const u = open(), q = others(u)[2];
  u.plans.setText(u.plan.id, { name: 'Наш план' });
  u.book.change('Опора прежняя', { ...u.recipe, base: [q] });
  assert.equal(u.plan.name, 'Наш план');
  const again = u.world.openNew();
  assert.deepEqual(again.plans.active().area.base.map(coordKey), [coordKey(q)]);
  assert.equal(again.plans.active().name, 'Наш план');
  assert.deepEqual(again.plans.active().area, cleanRecipe(u.recipe));
});

test('Ф10: where to begin moves from the parameters of old to the steps with the first change, and back with the undo', () => {
  const u = open(), p = others(u)[1];
  u.plans.active().area = { ...u.plan.area, start: p.id };
  u.book.load(u.plan.shapes);
  const first = u.all();
  u.book.change('Способ прежний', { ...u.recipe, way: 'wheel' });
  assert.deepEqual([u.plan.area.start, openRoute(u.plan.route).start], ['', coordKey(p)]);
  u.book.undo();
  assert.deepEqual(u.all(), first);
});

test('Ф6: the parameters changed in one tab, the drawing in another: two plans, nothing is lost', () => {
  const u = open(), id = u.plan.id, two = u.world.openNew(), q = others(u)[0], e = u.steps().plan.links[0].id;
  assert.equal(two.plans.active().id, id);
  u.book.change('Портал возвращён', { ...u.recipe, out: [q] });
  two.draw((shapes) => { shapes.splice(0, shapes.length, ...removeLinks(shapes, new Set([e]))); });
  u.world.deliver();
  const list = u.world.stored();
  assert.equal(list.length, 2);
  assert.deepEqual(list.map((p) => p.area.out?.length ?? 0).sort(), [0, 1]);
});

test('a plan of before: its first changed parameter is noted with what the drawing was made by, so it is out of date after a reload too; undone, the plan is as it was', () => {
  const u = open(), area = cleanRecipe({ ...u.plan.area, made: null });
  u.plans.setRecipe(area); // as if of 1.8.0
  const first = u.all();
  assert.deepEqual([handEdits(u.plan), outdated(u.plan, u.recipe)], ['old', false]);
  u.book.change('Способ прежний', { ...u.recipe, way: 'wheel' });
  u.book.change('Портал возвращён', { ...u.recipe, out: [others(u)[0]] });
  const again = u.world.openNew().plans.active();
  assert.deepEqual([handEdits(again), outdated(again, recipeOf(again, D.portals))], ['old', true]);
  assert.equal(outdated(again, { ...recipeOf(again, D.portals), way: 'fan', out: [] }), false, 'back to the first parameters');
  u.book.undo(); u.book.undo();
  assert.deepEqual(u.all(), first);
});

test('the name given by the player after a parameter was changed stays when the change is undone', () => {
  const u = open();
  u.book.change('Опора прежняя', { ...u.recipe, base: [others(u)[3]] });
  u.count();
  u.plans.setText(u.plan.id, { name: 'Мой план' });
  u.book.undo();
  assert.equal(u.plan.name, 'Мой план');
});

test('the anchor carried to another portal: the drawing goes with it, the parameters say so', () => {
  const u = open(), from = u.recipe.base[0], to = others(u)[2];
  u.book.edit('Портал на прежнем месте', movePortal(u.plan.shapes, coordKey(from), to), { from, to });
  assert.equal(coordKey(u.recipe.base[0]), coordKey(to));
  assert.equal(rebased(u.plan.area, u.recipe), false);
  u.book.undo();
  assert.equal(rebased(u.plan.area, u.recipe), false);
  assert.equal(rebased(u.plan.area, { ...u.recipe, base: [to] }), true);
});

test('worked out anew in the middle of the linking, then undone: the linking is where it was', () => {
  const u = open(), at = { id: u.plan.id, at: { open: { key: 'x' } } }, back = [];
  let now = at;
  const book = createDrawBook({ plans: u.plans, portals: () => D.portals, save() {}, settled() {}, walk: { place: () => now, back: (p) => back.push(p) } });
  book.load(u.plan.shapes);
  const got = recalc({ recipe: { ...u.recipe, way: 'wheel' }, plan: u.plan, data: D, faction: 'res' });
  book.work(got.next, 'План возвращён');
  now = { id: u.plan.id, at: null }; // the plan is another, the linking has begun anew
  book.undo();
  assert.deepEqual(back, [at]);
  // by a parameter too, and with no linking there is nothing to go back to
  now = at; book.change('Способ прежний', { ...u.recipe, way: 'wheel' }); book.work(got.next); book.undo();
  assert.deepEqual(back, [at, at]);
  now = null; book.work(got.next, 'План возвращён'); book.undo();
  assert.equal(back.length, 2);
});
