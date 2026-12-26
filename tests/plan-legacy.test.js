import test from 'node:test';
import assert from 'node:assert/strict';
import { convertOld, readOld, stampOf, stepOld } from '../src/plugins/plan-legacy.js';
import { BROKEN, HALF, NOW, OLD, oldStore } from './fixtures/old-plans.js';
import { createWorld, DAY, lineNo } from './fixtures/tabs.js';
import { nested, TOPS } from './fixtures/nested.js';
import { readPlan } from '../src/plugins/plan-format.js';

test('every kind of old plan comes over as it was, with its type and name', () => {
  const want = {
    drawn: ['own', 'Кафе', false], nest: ['own', 'Вокзал', false], layers: ['nest', '3 дек., 10:33', true],
    fields: ['max', '4 дек., 10:33 (2)', true], star: ['star', '14 дек. 2025, 10:33', true], named: ['own', 'От команды', false],
    unnamed: ['own', 'Импорт 14 дек., 10:33', true], draft: ['own', '8 дек., 09:05', true], noView: ['own', 'Без места', false],
  };
  const { records, active, broken, skipped } = readOld(oldStore());
  assert.deepEqual([records.length, active, broken, skipped], [Object.keys(OLD).length, OLD.noView.id, false, 0]);
  for (const [kind, old] of Object.entries(OLD)) {
    const { plan, entry, copy } = stepOld(records.find((r) => r.id === old.id), undefined, () => null, { now: NOW });
    assert.deepEqual([plan.type, plan.name, plan.auto], want[kind], kind);
    for (const k of ['id', 'created', 'updated', 'view', 'shapes']) assert.deepEqual(plan[k], old[k], `${kind}: ${k}`);
    assert.deepEqual([plan.area, plan.note, plan.past, plan.v], [old.area ?? null, '', [], 2]);
    assert.deepEqual([entry, copy], [[old.id, stampOf(old), stampOf(plan)], false]);
  }
});

test('old nested fields come over as a nest, from the store, a file and a text', () => {
  const old = { ...OLD.draft, id: 'pmbnested01', shapes: nested() };
  const world = createWorld();
  world.old([old]);
  const t = world.openNew();
  assert.deepEqual([world.plan(old.id).type, world.plan(old.id).name, world.plan(old.id).shapes], ['nest', '8 дек., 09:05', old.shapes]);
  assert.equal(t.plans.importOld(oldStore([old])).same, 1);
  t.plans.add(readPlan(JSON.stringify(nested())).plan);
  assert.deepEqual([t.plans.active().type, t.plans.active().name], ['nest', 'Импорт 24 дек.']);
  const other = createWorld(), file = other.openNew();
  assert.equal(file.plans.importOld(oldStore([old])).added, 1);
  assert.equal(other.plan(old.id).type, 'nest');
  assert.equal(convertOld({ ...old, shapes: [...nested(), { type: 'polyline', color: '#a24ac3', latLngs: [TOPS[5], TOPS[6]] }] }, { now: NOW }).type, 'nest');
  // with an area the area says it
  assert.equal(convertOld({ ...old, area: OLD.star.area }, { now: NOW }).type, 'star');
});

test('a plan already here as a drawing of one\'s own stays so, and its nested lines are no change', () => {
  const old = { ...OLD.drawn, id: 'pmbnested01', shapes: nested() };
  for (const noted of [true, false]) {
    const world = createWorld(), plan = { ...convertOld(old, { now: NOW }), type: 'own' };
    world.old([old]);
    world.disk.data.set('nitc.plan.' + old.id, JSON.stringify(plan));
    // noted: the transfer left its mark; else it was cut before that
    if (noted) world.disk.data.set('nitc.plans.old', JSON.stringify({ at: NOW, seen: { [old.id]: [old.id, stampOf(old), stampOf(plan)] } }));
    const before = world.disk.data.get('nitc.plan.' + old.id);
    let t = world.openNew();
    assert.deepEqual([world.disk.data.get('nitc.plan.' + old.id), world.stored().length], [before, 1]);
    t.close();
    world.old([{ ...old, shapes: [...old.shapes, lineNo(1)] }]); // edited in 1.7.7
    t = world.openNew();
    assert.deepEqual([world.stored().length, world.plan(old.id).type, world.plan(old.id).shapes.length], [1, 'own', 10]);
  }
});

test('broken entries are left out, the good ones beside them are not', () => {
  const { records, skipped } = readOld(oldStore([...BROKEN, OLD.drawn, HALF]));
  assert.deepEqual(records.map((r) => r.id), [OLD.drawn.id, HALF.id]);
  assert.equal(skipped, BROKEN.length - 1 + 1); // all but the emptied one, and the half
  assert.equal(convertOld(HALF, { now: NOW }).shapes.length, 1);
  for (const raw of ['{"active":', 'null', '{}', '[]']) assert.equal(readOld(raw).broken, true, raw);
  assert.equal(readOld(null).broken, false);
});

// ---- the present plans beside NITC 1.7.7 ----
const OLD_KEY = 'nitc.plans';
const quiet = (fn) => () => { const warn = console.warn; console.warn = () => {}; try { return fn(); } finally { console.warn = warn; } };
const ids = (world) => world.stored().map((p) => p.id).sort();
const lines = (plan) => plan.shapes.map((s) => s.latLngs[0].lat);
// a store of 1.7.7 made by 1.7.7: plans with one line each
function byOld(world, names) {
  const old = world.openOld();
  names.forEach((name, i) => { old.create(name); old.draw((m) => m.push(lineNo(i + 1))); });
  return old;
}
const oldId = (old, name) => old.plans.list().find((p) => p.name === name).id;

test('the old store is only read, whatever is done here', () => {
  const world = createWorld();
  world.disk.data.set(OLD_KEY, oldStore([...BROKEN, ...Object.values(OLD), HALF]));
  const before = world.disk.data.get(OLD_KEY);
  quiet(() => {
    const t = world.openNew();
    assert.equal(world.stored().length, Object.keys(OLD).length + 1);
    assert.equal(t.plans.active().id, HALF.id); // the plan open there is open here
    t.draw((m) => m.push(lineNo(1)));
    t.plans.setText(OLD.star.id, { name: 'База', note: 'через мост' });
    t.plans.select(OLD.star.id);
    t.plans.remove(OLD.star.id);
    t.plans.remove(OLD.drawn.id);
    t.plans.start();
    t.close();
    world.openNew();
  })();
  assert.equal(world.disk.data.get(OLD_KEY), before);
});

test('a second start adds nothing', () => {
  const world = createWorld();
  world.old(Object.values(OLD));
  world.openNew().close();
  const before = [...world.disk.data];
  world.openNew().close();
  assert.deepEqual([...world.disk.data], before);
  assert.deepEqual(world.stored().map((p) => p.name).sort(), Object.values(OLD).map((o) => convertOld(o, { now: NOW }).name).sort());
});

test('what 1.7.7 edits, renames or adds comes over, at once and after a restart', () => {
  for (const live of [true, false]) {
    const world = createWorld();
    const old = byOld(world, ['Кафе', 'Музей']);
    let t = world.openNew();
    const cafe = oldId(old, 'Кафе'), museum = oldId(old, 'Музей');
    if (!live) t.close();
    old.draw((m) => m.push(lineNo(7)));
    old.rename(cafe, 'Депо');
    old.create('Новый'); old.draw((m) => m.push(lineNo(8)));
    if (live) world.deliver(); else t = world.openNew();
    assert.deepEqual([world.stored().length, t.plans.waiting], [3, 0]);
    assert.deepEqual(lines(world.plan(museum)), [2, 7].map((n) => lineNo(n).latLngs[0].lat));
    assert.equal(world.plan(cafe).name, 'Депо');
    assert.equal(world.plan(oldId(old, 'Новый')).name, 'Новый');
    if (live) assert.deepEqual([t.model.length, t.notices], [2, ['План изменён в прежней версии NITC']]);
  }
});

test('edited in both: two plans with their marks, and 1.7.7 goes on editing the one copy', () => {
  for (const restart of [false, true]) {
    const world = createWorld();
    const old = byOld(world, ['Кафе']);
    let t = world.openNew();
    const id = t.plans.active().id;
    t.marks.save(id, ['a|b']);
    t.draw((m) => m.push(lineNo(5)));
    if (restart) t.close();
    old.draw((m) => m.push(lineNo(6)));
    if (restart) t = world.openNew(); else t.deliver();
    assert.equal(world.stored().length, 2);
    const copy = world.stored().find((p) => p.id !== id);
    assert.equal(copy.name, 'Кафе (из прежней версии)');
    assert.deepEqual([t.marks.get(id), t.marks.get(copy.id)], [['a|b'], ['a|b']]);
    assert.deepEqual([lines(world.plan(id)).length, lines(copy).length], [2, 2]);
    if (restart) t.close();
    old.draw((m) => m.push(lineNo(7)));
    if (restart) t = world.openNew(); else t.deliver();
    assert.deepEqual(ids(world), [id, copy.id].sort());
    assert.equal(lines(world.plan(copy.id)).length, 3);
    assert.equal(lines(world.plan(id)).length, 2);
  }
});

test('deleted here: gone until 1.7.7 changes it', () => {
  const world = createWorld();
  const old = byOld(world, ['Кафе']);
  let t = world.openNew();
  const id = t.plans.active().id;
  t.plans.remove(id);
  t.close();
  t = world.openNew();
  assert.deepEqual(ids(world), []);
  old.draw((m) => m.push(lineNo(5)));
  t.deliver();
  assert.deepEqual(ids(world), [id]);
});

test('deleting, clearing and leaving an empty plan in 1.7.7 deletes nothing here', () => {
  const world = createWorld();
  const old = byOld(world, ['Кафе', 'Музей', 'Депо']);
  world.openNew();
  const before = ids(world);
  old.remove(oldId(old, 'Кафе'));
  old.clear();
  old.create('Пустой');
  old.select(oldId(old, 'Музей'));
  world.deliver();
  world.openNew();
  assert.deepEqual(ids(world), before);
});

test('two tabs taking the same old plans make no doubles', () => {
  const world = createWorld();
  const old = byOld(world, ['Кафе', 'Музей']);
  world.openNew(); world.openNew();
  assert.equal(world.stored().length, 2);
  old.draw((m) => m.push(lineNo(5)));
  world.deliver();
  assert.equal(world.stored().length, 2);
  // both wait for room, one of them frees it
  const full = createWorld();
  full.old(Object.values(OLD));
  full.disk.setLimit(full.disk.size() + 1500);
  const one = full.openNew(), two = full.openNew();
  assert.ok(one.plans.waiting > 0);
  one.plans.freeOld();
  full.deliver();
  assert.deepEqual([one.plans.waiting, two.plans.waiting], [0, 0]);
  assert.deepEqual(ids(full), Object.values(OLD).map((p) => p.id).sort());
});

test('cut between the plan and the note about it: no double, and nothing half-taken', () => {
  const world = createWorld();
  const old = byOld(world, ['Кафе']);
  const id = oldId(old, 'Кафе');
  const cut = world.openNew({ crashAfter: 1 });
  assert.deepEqual([ids(world), world.disk.data.has('nitc.plans.old')], [[id], false]);
  cut.close();
  const t = world.openNew();
  assert.deepEqual(ids(world), [id]);
  old.draw((m) => m.push(lineNo(5))); // still follows the entry
  t.deliver();
  assert.equal(world.plan(id).shapes.length, 2);
  assert.equal(world.stored().length, 1);

  // the room ends exactly at the note: the plan is not left without it
  const tight = createWorld();
  const o2 = byOld(tight, ['Кафе']);
  const plan = JSON.stringify(convertOld(o2.plans.active(), { now: tight.time }));
  tight.disk.setLimit(tight.disk.size() + 'nitc.plan.'.length + oldId(o2, 'Кафе').length + plan.length + 20);
  const w = tight.openNew();
  assert.deepEqual([ids(tight), w.plans.waiting], [[], 1]);
  assert.equal(w.plans.freeOld(), 0);
  const only = tight.stored()[0];
  assert.equal(only.name, 'Кафе');
  w.plans.select(only.id);
  w.draw((m) => { m.pop(); m.push(lineNo(9)); });
  w.close();
  const again = tight.openNew();
  assert.equal(tight.stored().length, 1);
  again.plans.remove(only.id);
  again.close();
  tight.openNew();
  assert.equal(tight.stored().length, 0);
});

test('a store that cannot be read stays for good and stops nothing', quiet(() => {
  const world = createWorld();
  world.disk.data.set(OLD_KEY, '{"active":null,"pl');
  world.disk.data.set('nitc.plans.old', JSON.stringify({ at: NOW, seen: {} }));
  world.time += 61 * DAY;
  const t = world.openNew();
  t.plans.start();
  assert.deepEqual([t.plans.hasOld, t.plans.waiting, world.stored().length], [false, 0, 1]);
  t.plans.freeOld();
  assert.equal(world.disk.data.get(OLD_KEY), '{"active":null,"pl');
}));

test('the marks are common with 1.7.7 and a transfer without copies leaves them alone', () => {
  const world = createWorld();
  const old = byOld(world, ['Кафе']);
  const marks = JSON.stringify({ [oldId(old, 'Кафе')]: ['a|b', 'c|d'], constructor: 1 });
  world.disk.data.set('nitc.lp.done', marks);
  const t = world.openNew();
  assert.equal(world.disk.data.get('nitc.lp.done'), marks);
  assert.equal(t.marks.count(oldId(old, 'Кафе')), 2);
  assert.deepEqual(t.marks.get('toString'), []);
});

test('no room: what did not fit waits where it was, and freeing the room moves it', () => {
  const all = Object.values(OLD);
  const usable = (world, seen = world.disk.json('nitc.plans.old')?.seen ?? {}) =>
    readOld(world.disk.data.get(OLD_KEY) ?? null).records.filter((r) => seen[r.id]?.[1] !== stampOf(r)).map((r) => r.id);
  const world = createWorld();
  world.old(all);
  world.disk.setLimit(world.disk.size() + 1500);
  let t = world.openNew();
  const waiting = t.plans.waiting;
  assert.ok(waiting > 0 && waiting < all.length);
  assert.equal(usable(world).length, waiting);
  assert.deepEqual([...ids(world), ...usable(world)].sort(), all.map((p) => p.id).sort());
  t.close(); t = world.openNew(); // «Позже»
  assert.equal(t.plans.waiting, waiting);
  t.close(); world.time += 61 * DAY; t = world.openNew();
  assert.equal(t.plans.waiting, waiting);
  assert.equal(t.plans.freeOld(), 0);
  assert.equal(world.disk.data.has(OLD_KEY), false);
  assert.deepEqual(ids(world), all.map((p) => p.id).sort());

  // too little even without the copy, and a tab that dies at any write of it
  for (let n = 0; n < 60; n++) {
    for (const room of [400, 1500, 2600]) {
      const tight = createWorld();
      tight.old(all);
      tight.disk.setLimit(tight.disk.size() + room);
      const w = tight.openNew();
      if (n < 59) w.tab.crashAfter = n;
      const left = w.plans.freeOld();
      const here = new Set([...ids(tight), ...readOld(tight.disk.data.get(OLD_KEY) ?? null).records.map((r) => r.id)]);
      const lost = all.filter((p) => !here.has(p.id)).length;
      if (w.tab.dead) assert.ok(lost <= 1, `write ${n}, room ${room}: lost ${lost}`);
      else {
        assert.equal(lost, 0);
        assert.equal(usable(tight).length, left);
        assert.equal(w.plans.waiting, left);
        if (room === 400) assert.ok(left > 0 && left < all.length, `left ${left}`);
      }
    }
  }
});

test('the old store goes after 60 days without news, not before; written again, it brings no doubles', () => {
  const world = createWorld();
  const old = byOld(world, ['Кафе']);
  world.openNew().close();
  world.time += 59 * DAY; world.openNew().close();
  assert.equal(world.disk.data.has(OLD_KEY), true);
  world.time += 2 * DAY; world.openNew().close();
  assert.equal(world.disk.data.has(OLD_KEY), false);
  old.rename(oldId(old, 'Кафе'), 'Кафе'); // an old tab open all along saves its store
  assert.equal(world.disk.data.has(OLD_KEY), true);
  world.openNew().close();
  assert.equal(world.stored().length, 1);
  assert.equal(world.disk.data.has(OLD_KEY), false);
});

test('a file with the old store adds what is not here and never touches what is', () => {
  const world = createWorld();
  const text = oldStore([OLD.drawn, OLD.star]);
  const t = world.openNew();
  t.plans.start(); t.draw((m) => m.push(lineNo(1)));
  const open = t.plans.active().id;
  assert.deepEqual(t.plans.importOld(text), { added: 2, same: 0, left: 0, more: 0, big: [] });
  assert.equal(t.plans.active().id, open);
  const id = OLD.drawn.id;
  t.plans.select(id);
  t.draw((m) => m.push(lineNo(5)));
  assert.equal(t.plans.importOld(text).added, 1); // ours has changed: the file's comes beside it
  const copy = world.stored().find((p) => p.name === 'Кафе (из прежней версии)');
  t.plans.select(copy.id);
  t.draw((m) => m.push(lineNo(6)));
  assert.equal(t.plans.importOld(text).added, 1);
  assert.equal(world.plan(copy.id).shapes.length, 3);
  assert.deepEqual(t.plans.importOld(text), { added: 0, same: 2, left: 0, more: 0, big: [] });
  const huge = { ...OLD.drawn, id: 'pmbhuge0001', name: 'Огромный', shapes: Array.from({ length: 1001 }, (_, i) => lineNo(i)) };
  assert.deepEqual(t.plans.importOld(oldStore([huge, OLD.nest])), { added: 1, same: 0, left: 0, more: 0, big: ['Огромный'] });
  assert.equal(world.disk.data.has('nitc.plans.old'), false);
});

test('a file made to choke the app does not: huge lines, a place off the globe, thousands of plans', () => {
  const world = createWorld(), t = world.openNew();
  const hair = { type: 'polyline', latLngs: Array.from({ length: 50000 }, (_, i) => ({ lat: 50 + i % 2 + i * 1e-12, lng: 37 })) };
  const far = { ...OLD.drawn, view: { lat: 1e300, lng: 37, zoom: 15 } };
  assert.deepEqual(t.plans.importOld(oldStore([{ ...OLD.nest, name: 'Огромный', shapes: [hair] }, far])).big, ['Огромный']);
  assert.equal(world.plan(far.id).view, null);
  // one within the limits comes in with its points made one, one left without lines doesn't come
  const few = { ...hair, latLngs: hair.latLngs.slice(0, 3000) }, dot = { ...hair, latLngs: [hair.latLngs[0], hair.latLngs[2]] };
  const some = oldStore([{ ...OLD.nest, id: 'pmbfew00001', shapes: [few] }, { ...OLD.nest, id: 'pmbdot00001', shapes: [dot] }]);
  assert.equal(t.plans.importOld(some).added, 1);
  assert.equal(new Set(world.plan('pmbfew00001').shapes[0].latLngs.map((p) => p.lat)).size, 2);
  const many = oldStore(Array.from({ length: 1200 }, (_, i) => ({ ...OLD.nest, id: 'pmbmany' + String(i).padStart(4, '0') })));
  const got = [1, 2, 3].map(() => { const { added, same, more } = t.plans.importOld(many); return [added, same, more]; });
  assert.deepEqual(got, [[500, 0, 700], [500, 500, 200], [200, 1000, 0]]); // each import of the file takes the next ones
  // digits past the 7th, as a free vertex has, make no other plan of it
  const free = { ...OLD.drawn, id: 'pmbfree0001', shapes: [{ type: 'polyline', latLngs: [{ lat: 55.123456789, lng: 37 }, { lat: 55.2, lng: 37 }] }] };
  world.old([free]); t.plans.heard('nitc.plans');
  assert.equal(t.plans.importOld(oldStore([free])).same, 1);
});

test('a transfer never writes over a plan', () => {
  // the copy deleted, then a line in 1.7.7: the plan itself is untouched
  const world = createWorld();
  const old = byOld(world, ['Кафе']);
  const t = world.openNew(), id = t.plans.active().id;
  t.plans.setText(id, { name: 'База', note: 'через мост' });
  old.draw((m) => m.push(lineNo(5))); t.deliver();
  const ours = JSON.stringify(world.plan(id));
  const copyId = world.stored().find((p) => p.id !== id).id;
  t.plans.remove(copyId);
  old.draw((m) => m.push(lineNo(6))); t.deliver();
  assert.equal(JSON.stringify(world.plan(id)), ours);
  assert.equal(world.plan(copyId).shapes.length, 3);
  // the copy edited, then an undo in 1.7.7: the edit stays
  t.plans.select(copyId);
  t.draw((m) => m.push(lineNo(7)));
  old.draw((m) => m.pop()); t.deliver();
  assert.equal(world.plan(copyId).shapes.length, 4);

  // the id worked out for the copy holds something unreadable
  const other = createWorld();
  const o2 = byOld(other, ['Кафе']);
  const t2 = other.openNew(), id2 = t2.plans.active().id;
  t2.draw((m) => m.push(lineNo(8)));
  o2.draw((m) => m.push(lineNo(5)));
  const entry = o2.plans.active();
  const first = stepOld(entry, other.disk.json('nitc.plans.old').seen[id2], t2.store.legacy.at).plan.id;
  other.disk.data.set('nitc.plan.' + first, '{"v":9}');
  t2.deliver();
  assert.equal(other.disk.data.get('nitc.plan.' + first), '{"v":9}');
  assert.equal(other.plan(id2).shapes.length, 2);
  assert.equal(other.keys('nitc.plan.').length, 3);
});

test('the open plan is redrawn when 1.7.7 changes it: the next line lands on the new drawing', () => {
  const world = createWorld();
  const old = byOld(world, ['Кафе']);
  const t = world.openNew(), id = t.plans.active().id, loads = t.loads;
  old.draw((m) => m.push(lineNo(5))); t.deliver();
  assert.equal(t.loads, loads + 1); // 'drawLoad' is what empties the undo
  t.draw((m) => m.push(lineNo(6)));
  assert.equal(world.plan(id).shapes.length, 3);
  assert.equal(world.stored().length, 1);
});

test('a name and a note given here survive a rename and a line in 1.7.7', () => {
  const world = createWorld();
  const old = byOld(world, ['Кафе']);
  const t = world.openNew(), id = t.plans.active().id;
  t.plans.setText(id, { name: 'База', note: 'через мост' });
  old.rename(id, 'Депо'); t.deliver();
  old.draw((m) => m.push(lineNo(5))); t.deliver();
  const ours = world.plan(id);
  assert.deepEqual([ours.name, ours.note, ours.shapes.length], ['База', 'через мост', 1]);
  const copies = world.stored().filter((p) => p.id !== id);
  assert.deepEqual(copies.map((p) => [p.name, p.shapes.length]), [['Депо (из прежней версии)', 2]]);
});
