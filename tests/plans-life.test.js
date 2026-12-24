import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawHistory } from '../src/plugins/draw-history.js';
import { OLD } from './fixtures/old-plans.js';
import { createWorld, lineNo } from './fixtures/tabs.js';

const key = (p) => p.lat + '/' + p.lng;
// a tab with a calculated star open
function star() {
  const world = createWorld(), t = world.openNew();
  t.plans.addCalculated(structuredClone(OLD.star.shapes), OLD.star.area, 'Кафе');
  const id = t.plans.active().id;
  t.plans.setText(id, { name: 'База', note: 'через мост' });
  return { world, t, id };
}
const clear = (t) => { t.model = []; t.bus.emit('drawChanged', t.model); };

test('a cleared plan stays, with its type, settings and note; the undo brings back the lines alone', () => {
  const { world, t, id } = star();
  const history = createDrawHistory(key);
  history.push(history.snapshot(t.model, new Set(), ''));
  clear(t);
  const { type, area, note, name, shapes } = world.plan(id);
  assert.deepEqual([type, area, note, name, shapes], ['star', OLD.star.area, 'через мост', 'База', []]);
  t.plans.setText(id, { name: 'Кафе', note: '' });
  t.model = history.pop().model;
  t.bus.emit('drawChanged', t.model);
  assert.deepEqual([world.plan(id).name, world.plan(id).note, world.plan(id).shapes], ['Кафе', '', OLD.star.shapes]);
});

test('leaving an empty plan keeps it', () => {
  const { world, t, id } = star();
  t.plans.start();
  const empty = t.plans.active().id;
  t.plans.select(id);
  assert.deepEqual([world.plan(empty).shapes, world.plan(empty).name, t.plans.list().length], [[], '24 дек.', 2]);
});

test('a drawing with no plan open makes none', () => {
  const world = createWorld(), t = world.openNew();
  t.draw((m) => m.push(lineNo(1)));
  assert.deepEqual([world.stored(), t.plans.list(), t.plans.active()], [[], [], null]);
});

test('only the player\'s edit dates the plan', () => {
  const { world, t, id } = star();
  const { updated } = world.plan(id);
  t.settle((m) => { m[0].latLngs[0] = { lat: 55.7, lng: 37.7 }; });
  assert.deepEqual([world.plan(id).updated, world.plan(id).shapes[0].latLngs[0].lat], [updated, 55.7]);
  t.draw(() => {}); // a vertex dragged and put back
  t.plans.setText(id, { name: 'База', note: 'через мост' });
  assert.equal(world.plan(id).updated, updated);
  t.draw((m) => { m[0].nitc.dir[1] = 1; });
  assert.ok(world.plan(id).updated > updated);
});

test('a copy is a plan of its own, and the open one stays open', () => {
  const { world, t, id } = star();
  t.plans.markSent(id);
  t.plans.duplicate(id);
  const copy = world.stored().find((p) => p.id !== id);
  assert.deepEqual([copy.name, copy.type, copy.note, copy.past, copy.shapes, t.plans.active().id],
    ['База (копия)', 'star', 'через мост', [], OLD.star.shapes, id]);
  t.draw((m) => m.pop());
  assert.equal(world.plan(copy.id).shapes.length, OLD.star.shapes.length);
});

test('a deleted plan leaves nothing behind', () => {
  const { world, t, id } = star();
  t.marks.save(id, ['a|b']);
  t.plans.remove(id);
  t.marks.forget(id);
  assert.deepEqual([world.stored(), world.disk.json('nitc.lp.done'), t.plans.active(), t.model], [[], {}, null, []]);
});

test('names: the day for a drawing, the anchor for a star, a number within the type', () => {
  const { world, t } = star();
  t.plans.addCalculated([lineNo(1)], OLD.fields.area);
  t.plans.start(); t.plans.start();
  t.plans.addCalculated([lineNo(1)], OLD.star.area, 'Кафе');
  t.plans.addCalculated([lineNo(1)], OLD.star.area, 'Кафе');
  assert.deepEqual(world.stored().map((p) => [p.type, p.name, p.auto]).sort(), [
    ['max', '24 дек.', true], ['own', '24 дек.', true], ['own', '24 дек. (2)', true],
    ['star', 'База', false], ['star', 'Кафе', true], ['star', 'Кафе (2)', true]].sort());
});
