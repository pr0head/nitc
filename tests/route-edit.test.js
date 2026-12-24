import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawHistory } from '../src/plugins/draw-history.js';
import { addShapes, movePortal, removeLinks, restore } from '../src/plugins/draw-links.js';
import { editRoute, undoRoute } from '../src/plugins/draw-route.js';
import { changeRoute, moveRoute, openRoute, orderOf, pinOrder } from '../src/plugins/plan-route.js';
import { planParts } from '../src/plugins/plan-format.js';
import { coordKey as key, linkKey } from '../src/game/link-rules.js';
import { A, B, C, D, E, shapes } from './fixtures/old-plans.js';

const { line, tri } = shapes;
const F = { lat: 55.77, lng: 37.65 }, G = { lat: 55.78, lng: 37.66 }; // free, and an enemy portal
const enemy = { ...G, id: 'g', name: 'Чужой' };

// the drawing with its steps, edited and undone as draw-tools.js does it
function open(pin = true) {
  const start = [tri(A, B, C), line(A, D), line(D, E)];
  const base = pin ? pinOrder(start, null, [{ p: D, to: [A, E] }, { p: enemy, to: [] }, { p: C, to: [A, B] }, { p: B, to: [A] }]) : { shapes: start, route: null };
  const t = { ...base, history: createDrawHistory(key), loose: new Set() };
  t.route = changeRoute(t.route, (open, note) => {
    open.start = note(D); open.end = note(B);
    open.roles.set(note(A), 'in'); open.roles.set(note(C), 'out');
    open.raze.set([key(D), key(enemy)].sort().join('|'), { ends: [note(D), note(enemy)], portal: note(enemy) });
    open.skip.add([note(D), note(E)].sort().join('|'));
    open.steps?.[0].to.pop();
  });
  t.shapes = editRoute(t.route, t.shapes).shapes;
  t.edit = (next, moved) => {
    const done = editRoute(t.route, next, moved);
    t.history.record(t.shapes, t.loose, '', done.shapes, moved, done.kept);
    Object.assign(t, { shapes: done.shapes, route: done.route });
  };
  t.carry = (from, to, free = false) => t.edit(movePortal(t.shapes, key(from), to), { from, to, free });
  t.undo = () => {
    const entry = t.history.pop();
    Object.assign(t, undoRoute(entry, t.route, restore(entry, t.shapes)));
    t.history.release(entry, t.loose);
  };
  t.change = (fn) => { t.route = changeRoute(t.route, fn); };
  t.order = (...steps) => Object.assign(t, pinOrder(t.shapes, t.route, steps.map(([p, ...to]) => ({ p, to }))));
  return t;
}
const said = (t) => {
  const { steps, start, end, roles, raze, skip } = openRoute(t.route);
  return { steps, start, end, roles: [...roles], raze: [...raze], skip: [...skip] };
};
// the numbers in the shapes say what the list does, for every link of the plan
function same(t) {
  const list = orderOf([], t.route).links;
  for (const [id, e] of planParts(t.shapes).links) assert.deepEqual([e.step, e.seq], [list.get(id)?.step ?? null, list.get(id)?.seq ?? null], id);
}

test('a portal carried to a free place: the steps follow, the map does not', () => {
  const t = open(), was = said(t), before = structuredClone({ shapes: t.shapes, route: t.route });
  t.carry(D, F);
  const now = said(t);
  assert.deepEqual(now.steps[0], { p: key(F), to: [key(A)] });
  assert.deepEqual([now.start, now.end, now.roles, now.skip], [key(F), key(B), was.roles, [linkKey(F, E)]]);
  assert.deepEqual(now.raze, was.raze); // the enemy's link stands where it stood
  same(t);
  t.undo();
  assert.deepEqual({ shapes: t.shapes, route: t.route }, before);
});

test('carried, then the route is changed, then undone: the change stays, the portal goes back', () => {
  const t = open();
  t.carry(D, F);
  t.order([B, A], [F, A, E], [C, A, B]);
  t.change((r) => { r.start = null; });
  t.undo();
  assert.deepEqual(said(t).steps, [{ p: key(B), to: [key(A)] }, { p: key(D), to: [key(A), key(E)] }, { p: key(C), to: [key(A), key(B)] }]);
  assert.equal(said(t).start, null);
  assert.ok(!openRoute(t.route).points.has(key(F)));
  same(t);
});

test('carried with nothing said of it, then mentioned: the undo carries that back too', () => {
  const t = open(false);
  t.carry(E, F);
  t.change((r, note) => { r.end = note(F); });
  t.undo();
  assert.equal(said(t).end, key(E));
});

test('carried onto another portal of the plan: one of each, and the undo parts them', () => {
  const t = open(), before = structuredClone({ shapes: t.shapes, route: t.route });
  t.carry(D, C);
  const { steps, roles, start } = said(t);
  // D–A and C–A are one link now, thrown when the first of them was
  assert.deepEqual(steps, [{ p: key(C), to: [key(A)] }, { p: key(enemy), to: [] }, { p: key(C), to: [key(B)] }, { p: key(B), to: [key(A)] }]);
  assert.deepEqual([roles, start], [[[key(A), 'in'], [key(C), 'out']], key(C)]);
  same(t);
  t.undo();
  assert.deepEqual({ shapes: t.shapes, route: t.route }, before);
  // changed since: what is said of the common portal stays with it
  const u = open();
  u.carry(D, C);
  u.change((r) => { r.end = null; });
  const kept = said(u);
  u.undo();
  assert.deepEqual(said(u), kept);
  same(u);
});

test('along a link of the plan: the link that folds leaves the list', () => {
  const t = open();
  t.carry(D, A);
  assert.deepEqual(said(t).steps.map((s) => s.p), [key(enemy), key(C), key(B)]);
  same(t);
});

test('a free vertex takes its portal, in the steps and in what the undo returns', () => {
  const t = open(), free = { lat: 55.7611, lng: 37.6311 }, portal = { lat: 55.7612, lng: 37.6312 };
  t.carry(E, free, true);
  assert.ok(t.loose.has(key(free)));
  t.edit(addShapes(t.shapes, [line(B, D)]));
  t.history.settle(key(free), portal);
  t.shapes = movePortal(t.shapes, key(free), portal);
  t.route = moveRoute(t.route, key(free), portal);
  assert.deepEqual(said(t).skip, [linkKey(D, portal)]);
  t.undo(); // the line: the portal taken stays
  assert.deepEqual(said(t).skip, [linkKey(D, portal)]);
  same(t);
  t.undo(); // the carrying
  assert.deepEqual(said(t).skip, [linkKey(D, E)]);
  same(t);
});

test('a link taken away keeps its record, and the undo puts it in its old place', () => {
  const t = open(), was = said(t), before = structuredClone(t.shapes);
  t.edit(removeLinks(t.shapes, new Set([linkKey(A, D), linkKey(B, C)])));
  assert.deepEqual(said(t), was);
  same(t);
  t.undo();
  assert.deepEqual([said(t), t.shapes], [was, before]);
  // the order set in between is the player's last word
  t.edit(removeLinks(t.shapes, new Set([linkKey(A, D)])));
  t.order([C, A], [B, A, C]);
  t.undo();
  assert.deepEqual(said(t).steps.map((s) => s.p), [key(C), key(B)]);
  same(t);
});

test('the drawing cleared: the steps go with it and come back with it', () => {
  const t = open(), before = structuredClone({ shapes: t.shapes, route: t.route });
  t.edit([]);
  assert.deepEqual([t.shapes, t.route], [[], null]);
  t.undo();
  assert.deepEqual({ shapes: t.shapes, route: t.route }, before);
  // something new was drawn and ordered since
  t.edit([]);
  t.edit([line(A, B)]);
  t.order([A, B]);
  t.undo();
  assert.deepEqual([t.shapes, said(t).steps], [[], [{ p: key(A), to: [key(B)] }]]);
});

test('a plan ordered before the list keeps its numbers through the edits', () => {
  const t = open(false);
  t.route = null;
  t.shapes = [line(A, B, { nitc: { step: [2], seq: [1] } }), line(A, D, { nitc: { step: [1], seq: [2] } })];
  t.carry(D, F);
  assert.deepEqual([t.route, orderOf(t.shapes, t.route).links.get(linkKey(A, F))], [null, { step: 1, seq: 2 }]);
  t.undo();
  assert.deepEqual([t.route, orderOf(t.shapes, t.route).links.get(linkKey(A, D))], [null, { step: 1, seq: 2 }]);
});

test('a portal carried takes its role along: nothing is left of the old place', () => {
  const t = open();
  t.carry(A, F, true);
  assert.deepEqual(said(t).roles, [[key(F), 'in'], [key(C), 'out']].sort((x, y) => (x[0] === key(F)) - (y[0] === key(F))));
});
