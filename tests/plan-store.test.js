import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlanStore } from '../src/state/plan-store.js';
import { createStorage } from './fixtures/storage.js';
import { A, B, OLD, shapes } from './fixtures/old-plans.js';
import { createWorld, DAY, lineNo } from './fixtures/tabs.js';

const { line } = shapes;
const plan = (id, extra) => ({ v: 2, id, type: 'own', name: id, auto: false, note: '', created: 1, updated: 1, view: null, shapes: [line(A, B)], area: null, past: [], ...extra });

test('a plan of a later version or a broken one is neither shown nor touched', () => {
  const disk = createStorage(), tab = disk.openTab();
  const later = JSON.stringify({ ...plan('plater00001'), v: 3 });
  const kept = { 'nitc.plan.plater00001': later, 'nitc.plan.pbroken0001': '{"v":2,', 'nitc.plan.pother00001': JSON.stringify(plan('pnotme00001')) };
  for (const [k, v] of Object.entries(kept)) disk.data.set(k, v);
  const store = createPlanStore({ storage: tab.storage });
  store.load();
  assert.deepEqual(store.all(), []);
  assert.equal(store.put(plan('pgood000001')), 'ok');
  for (const id of ['plater00001', 'pbroken0001', 'pother00001']) store.remove(id);
  for (const [k, v] of Object.entries(kept)) assert.equal(disk.data.get(k), v, k);
  // unknown fields of the present version stay
  disk.data.set('nitc.plan.pextra00001', JSON.stringify({ ...plan('pextra00001'), steps: [1] }));
  store.take('pextra00001');
  assert.equal(store.put({ ...store.get('pextra00001'), note: 'x' }), 'ok');
  assert.deepEqual(disk.json('nitc.plan.pextra00001').steps, [1]);
});

test('a damaged plan: what is sound in it is shown, the text stays till the player changes the plan', () => {
  const { world, a, id } = two(), good = [lineNo(1), lineNo(2)];
  const bad = [null, {}, 5, { type: 'polyline' }, { type: 'polyline', latLngs: [A, null] }, { ...lineNo(7), nitc: { capture: [null] } }, { ...lineNo(8), nitc: { dir: 'x', pin: [1] } }];
  const text = JSON.stringify({ ...world.plan(id), shapes: [good[0], ...bad, good[1]], area: { mode: 'star', ring: [null], base: 5 }, view: { lat: 'x' } }), key = 'nitc.plan.' + id;
  world.disk.data.set(key, text);
  a.close();
  const t = world.openNew(), p = t.plans.active();
  assert.deepEqual([p.id, p.shapes.map((s) => s.latLngs[0].lat), p.area, p.view], [id, [1, 7, 8, 2].map((n) => lineNo(n).latLngs[0].lat), null, null]);
  assert.deepEqual([t.plans.list().length, t.plans.isDamaged(id), t.model.length], [1, true, 4]);
  // all that is written with no change of the plan by the player
  t.settle((m) => { m[0].latLngs[0] = { lat: 1, lng: 1 }; });
  t.plans.markSent(id); t.plans.start({ name: 'Музей' }); t.plans.select(id); t.plans.retry(); t.plans.duplicate(id);
  t.draw(() => {}); t.deliver();
  assert.equal(world.disk.data.get(key), text);
  const again = world.openNew();
  assert.equal(again.plans.isDamaged(id), true); again.close();
  t.draw((m) => m.push(lineNo(9)));
  assert.deepEqual([count(world, id), t.plans.isDamaged(id), t.notices.at(-1)], [5, false, 'План сохранён без повреждённых линий']);
  assert.equal(world.openNew().plans.isDamaged(id), false);
  // no room for the change: nothing is lost by it
  world.disk.data.set(key, text);
  const full = world.openNew(); world.disk.setLimit(10);
  full.plans.select(id); full.draw((m) => m.push(lineNo(9), lineNo(10), lineNo(11)));
  assert.deepEqual([world.disk.data.get(key), full.plans.isDamaged(id), full.plans.unsaved.length], [text, true, 1]);
});

test('the zone 1.8.0 kept till it was drawn to the end is there for that version, and goes with its store', () => {
  const world = createWorld(), draft = () => world.disk.data.has('nitc.area.draft');
  world.old([Object.values(OLD)[0]]); world.disk.data.set('nitc.area.draft', '{"ring":[]}');
  const t = world.openNew();
  assert.equal(draft(), true);
  assert.equal(t.store.legacy.expire(world.time + 61 * DAY), true);
  assert.deepEqual([draft(), world.disk.data.has('nitc.plans')], [false, false]);
  world.old([Object.values(OLD)[1]]); world.disk.data.set('nitc.area.draft', '{"ring":[]}');
  assert.equal(world.openNew().plans.freeOld(), 0);
  assert.deepEqual([draft(), world.disk.data.has('nitc.plans')], [false, false]);
});

const FORK = ' (из другой вкладки)';
const SPLIT = 'План изменён в другой вкладке. Ваш вариант сохранён отдельно';
const count = (world, id) => world.plan(id)?.shapes.length;
// a tab with an open plan of one line; a second tab with the same plan open
function two(name = 'Кафе') {
  const world = createWorld();
  const a = world.openNew();
  a.plans.start({ name });
  a.draw((m) => m.push(lineNo(1)));
  const b = world.openNew(), id = a.plans.active().id;
  assert.equal(b.plans.active().id, id);
  return { world, a, b, id };
}

test('no room: the plan stays in memory, unsaved, and the rest is untouched', () => {
  const { world, a, id } = two();
  a.plans.start({ name: 'Музей' }); a.draw((m) => m.push(lineNo(2)));
  const before = [...world.disk.data];
  world.disk.setLimit(world.disk.size() + 5);
  a.draw((m) => m.push(lineNo(3)));
  assert.deepEqual([...world.disk.data], before);
  assert.deepEqual([a.failures, a.plans.unsaved.map((p) => p.name), a.plans.active().shapes.length], [1, ['Музей'], 2]);
  a.plans.select(id); // leaving it doesn't lose it
  assert.equal(a.plans.unsaved[0].shapes.length, 2);
});

test('unsaved plans are kept once there is room; a storage that throws stops nothing', () => {
  const { world, a, id } = two();
  a.plans.start({ name: 'Музей' }); a.draw((m) => m.push(lineNo(2)));
  const museum = a.plans.active().id;
  world.disk.setLimit(world.disk.size() + 5);
  a.draw((m) => m.push(lineNo(3)));
  a.plans.remove(id); // deleting a plan makes room
  assert.deepEqual([a.plans.unsaved, count(world, museum), a.notices], [[], 2, ['План сохранён']]);
  world.disk.setLimit(world.disk.size() + 5);
  a.draw((m) => m.push(lineNo(4)));
  assert.equal(a.plans.unsaved.length, 1);
  world.disk.setLimit(1e6);
  a.bus.emit('gpsTracksChanged'); // so does deleting a track
  assert.deepEqual([a.plans.unsaved, count(world, museum)], [[], 3]);

  const blocked = createWorld().openNew({ blocked: true });
  blocked.plans.start();
  blocked.draw((m) => m.push(lineNo(1)));
  blocked.plans.heard('nitc.plans');
  blocked.plans.freeOld();
  blocked.marks.save('x', ['a']);
  assert.deepEqual([blocked.plans.list().length, blocked.plans.unsaved.length, blocked.plans.hasOld, blocked.marks.failed], [1, 1, false, true]);
});

test('leaving the page is asked about for an unsaved edit, not for old plans waiting for room', () => {
  const world = createWorld();
  world.old(Object.values(OLD));
  world.disk.setLimit(world.disk.size() + 1500);
  const t = world.openNew();
  assert.ok(t.plans.waiting > 0);
  assert.deepEqual([t.plans.unsaved, t.plans.active()], [[], null]); // no plan opens by itself
  t.plans.select(t.plans.list()[0].id);
  t.draw((m) => { for (let i = 0; i < 30; i++) m.push(lineNo(i)); });
  assert.equal(t.plans.unsaved.length, 1);
});

test('two tabs on different plans do not meet', () => {
  const { world, a, b, id } = two();
  b.plans.start({ name: 'Музей' });
  a.draw((m) => m.push(lineNo(2)));
  b.draw((m) => m.push(lineNo(3)));
  a.draw((m) => m.push(lineNo(4)));
  assert.deepEqual([count(world, id), count(world, b.plans.active().id)], [3, 1]);
  world.deliver();
  assert.deepEqual([a.plans.list().length, b.plans.list().length, a.forks, b.forks], [2, 2, [], []]);
});

test('another tab changed the plan and we did not: its version is shown', () => {
  const { a, b, id } = two();
  a.draw((m) => m.push(lineNo(2)));
  b.deliver();
  assert.deepEqual([b.model.length, b.notices, b.plans.active().id], [2, ['План изменён в другой вкладке'], id]);
  a.plans.setText(id, { name: 'База' }); // no lines in it: the drawing is not reloaded
  const { loads, model } = b;
  b.deliver();
  assert.deepEqual([b.plans.active().name, b.loads, b.model === model, b.plans.active().shapes === model], ['База', loads, true, true]);
});

test('an edit over a change not heard of yet: two plans, the marks with ours', () => {
  const { world, a, b, id } = two();
  b.marks.save(id, ['a|b']);
  a.draw((m) => m.push(lineNo(2)));
  const loads = b.loads;
  b.draw((m) => m.push(lineNo(3), lineNo(4)));
  const ours = b.plans.active();
  assert.notEqual(ours.id, id);
  assert.deepEqual([ours.name, b.loads, b.notices.at(-1)], ['Кафе' + FORK, loads, SPLIT]);
  assert.deepEqual([count(world, id), count(world, ours.id)], [2, 3]);
  assert.deepEqual(b.marks.get(ours.id), ['a|b']);
  assert.deepEqual(b.forks, [{ from: id, to: ours.id, moved: true }]);
  b.draw((m) => m.push(lineNo(5))); // and it goes on as one plan
  assert.deepEqual([world.stored().length, count(world, ours.id)], [2, 4]);
});

test('the change is heard of while our edit is unsaved: two plans', () => {
  const { world, a, b, id } = two();
  world.disk.setLimit(world.disk.size() + 5);
  b.draw((m) => m.push(lineNo(3)));
  world.disk.setLimit(1e6);
  a.draw((m) => m.push(lineNo(2), lineNo(4)));
  b.deliver();
  assert.deepEqual([count(world, id), count(world, b.plans.active().id), b.plans.active().id === id], [3, 2, false]);
});

test('deleted in another tab: gone, unless edited here', () => {
  const plain = two();
  plain.a.plans.remove(plain.id);
  plain.b.deliver();
  assert.deepEqual([plain.b.plans.active(), plain.b.model, plain.b.notices], [null, [], ['План удалён в другой вкладке']]);

  const { world, a, b, id } = two();
  // the link run in tab b, with marks of its own in memory
  const walk = { id, done: ['a|b', 'c|d'] };
  b.marks.save(id, ['a|b']);
  b.bus.on('planForked', ({ from, to, moved }) => { if (moved && walk.id === from) { walk.id = to; b.marks.save(to, walk.done); } });
  a.plans.remove(id); a.marks.forget(id);
  b.draw((m) => m.push(lineNo(3)));
  const ours = b.plans.active();
  assert.deepEqual([world.stored().map((p) => p.id), ours.shapes.length, b.notices.at(-1)],
    [[ours.id], 2, 'План удалён в другой вкладке. Ваш вариант сохранён в каталоге']);
  assert.deepEqual([walk.id, b.marks.get(ours.id)], [ours.id, ['a|b', 'c|d']]);
});

test('a vertex settling by itself gives way to the other tab', () => {
  const { world, a, b, id } = two();
  a.draw((m) => m.push(lineNo(2)));
  b.settle((m) => { m[0].latLngs[0] = { lat: 1, lng: 1 }; });
  assert.deepEqual([world.stored().length, b.model.length, b.plans.active().id], [1, 2, id]);
  assert.equal(b.model[0].latLngs[0].lat, lineNo(1).latLngs[0].lat);
});

test('no second plan over what is not an edit, or over the very same edit', () => {
  // only the place on the map and the exchanged versions have changed there
  const { world, a, b, id } = two();
  world.map.lat = 60;
  a.plans.markSent(id);
  a.plans.start({ name: 'Музей' }); // leaving the plan notes the place
  const past = world.plan(id).past;
  assert.equal(past.length, 1);
  world.map.lat = 55;
  const { loads } = b;
  b.draw((m) => m.push(lineNo(3)));
  assert.deepEqual([b.forks, count(world, id), world.plan(id).view.lat, world.plan(id).past, b.loads], [[], 2, 60, past, loads]);
  b.deliver(); // the news comes after our own write
  assert.deepEqual([b.loads, b.model.length], [loads, 2]);

  const same = two();
  same.a.draw((m) => m.push(lineNo(2)));
  same.b.draw((m) => m.push(lineNo(2)));
  assert.deepEqual([same.b.forks, same.world.stored().length], [[], 1]);
});

test('the name is changed while another tab writes a note: both stay', () => {
  const { world, a, b, id } = two();
  const shown = { ...b.plans.get(id) }; // the window opens in b
  a.plans.setText(id, { note: 'сбор в 19:00' });
  b.plans.setText(id, { name: 'База', note: shown.note }, shown); // no news of it has come yet
  assert.deepEqual([world.stored().length, world.plan(id).name, world.plan(id).note], [1, 'База', 'сбор в 19:00']);
  const { updated } = world.plan(id);
  b.plans.setText(id, { note: 'сбор в 19:00' }, shown); // the very same there already
  b.plans.setText(id, {}, shown);
  assert.deepEqual([world.stored().length, world.plan(id).updated], [1, updated]);
});

test('the same field is changed in both tabs: two plans, each with its text', () => {
  const { world, a, b, id } = two();
  b.marks.save(id, ['a|b']);
  const shown = { ...b.plans.get(id) };
  a.plans.setText(id, { note: 'сбор в 19:00' });
  b.deliver();
  b.plans.setText(id, { note: 'сбор в 20:00' }, shown);
  const ours = b.plans.active();
  assert.deepEqual([world.plan(id).note, ours.id === id, world.plan(ours.id).note, ours.name, b.notices.at(-1)],
    ['сбор в 19:00', false, 'сбор в 20:00', 'Кафе' + FORK, SPLIT]);
  assert.deepEqual(b.marks.get(ours.id), ['a|b']);
  b.draw((m) => m.push(lineNo(9))); // the drawing on screen is that plan's
  assert.deepEqual([count(world, ours.id), count(world, id)], [2, 1]);

  const gone = two(), was = { ...gone.b.plans.get(gone.id) };
  gone.a.plans.remove(gone.id);
  gone.b.deliver();
  gone.b.plans.setText(gone.id, { note: 'сбор в 20:00' }, was);
  assert.deepEqual(gone.world.stored().map((p) => [p.note, p.shapes.length]), [['сбор в 20:00', 1]]);
});

test('fields of a plan unknown to this version survive a write over another tab\'s', () => {
  const { world, b, id } = two();
  world.disk.data.set('nitc.plan.' + id, JSON.stringify({ ...world.plan(id), steps: [1, 2] }));
  b.draw((m) => m.push(lineNo(3)));
  assert.deepEqual([world.stored().length, count(world, id), world.plan(id).steps], [1, 2, [1, 2]]);
});

test('a copy that did not fit is not said to be in place', () => {
  const { world, b, id } = two();
  world.disk.setLimit(world.disk.size() + 5);
  b.plans.duplicate(id);
  assert.match(b.notices.at(-1), /не сохранена/);
  assert.deepEqual([b.plans.unsaved.length, b.failures], [1, 1]);
});
