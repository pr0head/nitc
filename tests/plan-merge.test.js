import test from 'node:test';
import assert from 'node:assert/strict';
import { readPlan, revOf, round6, writePlan } from '../src/plugins/plan-format.js';
import { cleanRoute } from '../src/plugins/plan-route.js';
import { compareVersions, diffLines, mergePast, planDiff, stitch } from '../src/plugins/plan-merge.js';
import { linkKey } from '../src/game/link-rules.js';
import { A, B, C, D, OLD, shapes } from './fixtures/old-plans.js';
import { createWorld, lineNo } from './fixtures/tabs.js';

const { line, tri } = shapes;
const plan = (extra) => ({ v: 2, id: 'pmbabcd1234', type: 'star', name: 'Кафе', auto: false, note: '', created: 1, updated: 1,
  view: null, shapes: [tri(A, B, C)], area: null, past: [], ...extra });

// a player: one tab over a storage of their own
function player() {
  const world = createWorld(), t = world.openNew();
  return { world, t, plans: t.plans,
    get: (id) => world.plan(id),
    send(id) { const text = writePlan(t.plans.get(id)); t.plans.markSent(id); return text; },
    // what the player is told, and what happens on «Обновить» or when the plan is new
    receive(text, answer = 'replace') {
      const { plan: file } = readPlan(text, { now: world.time }), ours = t.plans.get(file.id);
      if (!ours) { t.plans.add(file); return 'new'; }
      const how = compareVersions(ours, file);
      if (answer === 'separate') t.plans.add(file, { separate: true });
      else if (answer === 'replace' && how !== 'same') t.plans.replace(file.id, file);
      return how;
    },
    edit(id, n) { t.plans.select(id); t.draw((m) => m.push(lineNo(n))); } };
}
function shared() {
  const a = player();
  a.t.calculated(structuredClone(OLD.star.shapes), OLD.star.area, 'Кафе');
  return { a, id: a.plans.active().id };
}

test('the same, newer, older, apart: by the revisions exchanged', () => {
  const ours = plan(), next = plan({ shapes: [tri(A, B, D)] });
  assert.equal(compareVersions(ours, plan({ name: 'База', past: ['x'] })), 'same');
  assert.equal(compareVersions(ours, { ...next, past: [revOf(ours)] }), 'newer');
  assert.equal(compareVersions({ ...ours, past: [revOf(next)] }, next), 'older');
  assert.equal(compareVersions(ours, next), 'apart');
});

test('three players: a second variant of the same version is apart, not newer', () => {
  const { a, id } = shared(), b = player(), c = player();
  const text = a.send(id);
  assert.deepEqual([b.receive(text), c.receive(text)], ['new', 'new']);
  b.edit(id, 1); c.edit(id, 2);
  assert.equal(a.receive(b.send(id)), 'newer');
  assert.equal(a.receive(c.send(id), 'cancel'), 'apart');
});

test('to and fro is newer each time, whatever the clocks', () => {
  const { a, id } = shared(), b = player();
  b.world.time -= 1e10;
  assert.equal(b.receive(a.send(id)), 'new');
  for (let n = 1; n < 30; n++) {
    const [from, to] = n % 2 ? [b, a] : [a, b];
    from.edit(id, n);
    assert.equal(to.receive(from.send(id)), 'newer', `round ${n}`);
    assert.equal(revOf(to.get(id)), revOf(from.get(id)));
    assert.equal(from.receive(to.send(id)), 'same');
  }
});

test('each has had the other\'s version: the file is newer, its author saw ours', () => {
  const x = plan(), y = plan({ note: 'иначе' });
  for (const [mine, theirs] of [[1, 9], [9, 1]]) {
    const ours = { ...x, updated: mine, past: [revOf(y)] }, file = { ...y, updated: theirs, past: [revOf(x)] };
    assert.equal(compareVersions(ours, file), 'newer');
  }
});

test('the revisions kept: after a plan is added, replaced, put beside, refused', () => {
  const { a, id } = shared(), b = player();
  const first = revOf(a.get(id));
  b.receive(a.send(id));
  assert.deepEqual([a.get(id).past, b.get(id).past], [[first], [first]]);
  a.edit(id, 1);
  const second = revOf(a.get(id)), text = a.send(id);
  assert.deepEqual(a.get(id).past, [first, second]);

  b.world.time += 1000; // a date in the future would be taken for now
  b.receive(text, 'cancel');
  assert.deepEqual([b.get(id).past, revOf(b.get(id))], [[first], first]);
  b.receive(text, 'separate');
  const beside = b.world.stored().find((p) => p.id !== id);
  assert.deepEqual([beside.past, beside.name, revOf(beside), b.get(id).past], [[], 'Кафе (2)', second, [first]]);
  b.receive(text);
  assert.deepEqual([b.get(id).past, revOf(b.get(id)), b.get(id).updated], [[first, second], second, a.get(id).updated]);

  // ours goes, but the version of it sent to someone is still known as an old one
  b.edit(id, 2);
  const third = revOf(b.get(id)), mine = b.send(id);
  a.edit(id, 3);
  b.world.time += 1000;
  assert.equal(b.receive(a.send(id)), 'apart');
  assert.deepEqual([new Set(b.get(id).past), b.receive(mine, 'cancel')], [new Set([first, second, third, revOf(a.get(id))]), 'older']);

  assert.deepEqual(mergePast(['a', 'b'], ['c', 'a'], ['b']), ['c', 'a', 'b']);
  const many = Array.from({ length: 25 }, (_, i) => 'r' + i);
  assert.deepEqual(mergePast(many, ['new']), [...many.slice(6), 'new']);
});

test('a name given here stays, one the app gave follows the file; a rename is no edit', () => {
  const { a, id } = shared(), b = player(), c = player();
  const text = a.send(id);
  b.receive(text); c.receive(text);
  b.plans.setText(id, { name: 'База' });
  a.edit(id, 1);
  const again = a.t.plans.get(id);
  again.name = 'Музей'; // the anchor has changed, the name is still the app's
  const next = a.send(id);
  assert.deepEqual([b.receive(next), c.receive(next)], ['newer', 'newer']);
  assert.deepEqual([b.get(id).name, b.get(id).auto, c.get(id).name, c.get(id).auto], ['База', false, 'Музей', true]);
  assert.equal(b.get(id).type, 'star');
});

test('the marks stay after a replacement: the links stand on our exact points', () => {
  const { a, id } = shared(), b = player();
  const at = (i) => ({ lat: 55.7500004 + i / 1000, lng: 37.6200003 + i / 700 });
  a.t.draw((m) => m.splice(0, m.length, tri(at(0), at(1), at(2)), line(at(0), at(3))));
  const mark = linkKey(at(0), at(1));
  a.t.marks.save(id, [mark]);
  b.receive(a.send(id));
  b.edit(id, 1);
  const moves = a.world.map.moves, loads = a.t.loads;
  assert.equal(a.receive(b.send(id)), 'newer');
  const now = a.get(id);
  assert.deepEqual(now.shapes[0].latLngs, [at(0), at(1), at(2)]);
  assert.equal(linkKey(now.shapes[0].latLngs[0], now.shapes[0].latLngs[1]), mark);
  assert.deepEqual([a.t.marks.get(id), now.shapes.length], [[mark], 3]);
  // the open plan is drawn anew, the map stays; the next line lands in it
  assert.deepEqual([a.world.map.moves, a.t.loads, a.t.model], [moves, loads + 1, now.shapes]);
  a.t.draw((m) => m.push(lineNo(7)));
  assert.equal(a.get(id).shapes.length, 4);
  assert.deepEqual(stitch({ shapes: [line(B, C)] }, { shapes: [] }).shapes, [line(B, C)]);
});

test('the difference in words: each kind of change, and a line for the rest', () => {
  const key = (p) => round6(p.lat) + ',' + round6(p.lng);
  const M = { lat: 55.758, lng: 37.612 }, names = new Map([[A, 'Кафе'], [B, 'Музей'], [C, 'Депо'], [D, 'Дача'], [M, 'Маяк']].map(([p, n]) => [key(p), n]));
  const nameOf = (p) => names.get(key(p)) || '';
  const lines = (ours, file, by = nameOf) => diffLines(planDiff(plan(ours), plan(file)), by);
  assert.deepEqual(lines({}, { shapes: [tri(A, B, C), tri(A, B, M)] }), ['Добавлен портал: «Маяк»', 'Линков: 3 → 5 (добавлено 2)', 'Полей: 1 → 2']);
  // the fields that close, however they are drawn: here D–B crosses A–C
  assert.deepEqual(lines({}, { shapes: [tri(A, B, C), tri(A, B, D)] }), ['Добавлен портал: «Дача»', 'Линков: 3 → 5 (добавлено 2)']);
  assert.deepEqual(lines({ shapes: [line(A, B), line(B, C)] }, { shapes: [line(A, B), line(B, C), line(C, A)] }), ['Линков: 2 → 3 (добавлено 1)', 'Полей: 0 → 1']);
  assert.deepEqual(lines({}, { shapes: [line(A, D)] }),
    ['Добавлен портал: «Дача»', 'Убраны порталы: «Музей», «Депо»', 'Линков: 3 → 1 (добавлено 1, убрано 3)', 'Полей: 1 → 0']);
  assert.deepEqual(lines({ shapes: [line(A, B)] }, { shapes: [line(A, C)] }).at(-1), 'Линков: 1 (добавлено 1, убрано 1)');
  const far = { lat: 10, lng: 10 };
  assert.equal(lines({}, { shapes: [tri(A, B, C), line(D, far)] })[0], 'Добавлено порталов: 2');
  assert.equal(diffLines({ ...planDiff(plan(), plan()), portals: { added: [A, B, C, D], removed: [] } }, nameOf)[0], 'Добавлены порталы: «Кафе», «Музей» и ещё 2');
  const pinned = (nitc) => ({ shapes: [tri(A, B, C, { nitc })] });
  const order = ['Изменены направления или порядок бросков'];
  assert.deepEqual(lines({}, pinned({ dir: [1, null, null] })), order);
  assert.deepEqual(lines(pinned({ step: [1, 1, 2] }), pinned({ step: [2, 1, 1] })), order);
  assert.deepEqual(lines(pinned({ dir: [1, null, null] }), { shapes: [tri(B, A, C, { nitc: { dir: [0, null, null] } })] }),
    ['Линки те же, изменены цвета или другие детали']);
  assert.deepEqual(lines({}, { area: OLD.star.area }), ['Изменены область или параметры']);
  assert.deepEqual(lines({}, { note: 'через мост' }), ['Изменена заметка']);
  assert.deepEqual(diffLines(planDiff(plan(), plan({ note: 'через мост' })), nameOf, { note: false }), [], 'its text is shown beside');
  assert.deepEqual(lines({}, { shapes: [{ ...tri(A, B, C), color: '#ffffff' }] }), ['Линки те же, изменены цвета или другие детали']);
});

test('the difference in words: what is taken down now, by the names of the portals', () => {
  const key = (p) => round6(p.lat) + ',' + round6(p.lng), P = { lat: 55.7612345, lng: 37.6 }, Q = { lat: 55.7512345, lng: 37.63, name: 'Паровоз' }, S = { lat: 55.7, lng: 37.5 };
  const names = new Map([[A, 'Кафе'], [P, 'Мурал'], [S, 'Склад']].map(([p, n]) => [key(p), n])), nameOf = (p) => names.get(key(p)) || '';
  const route = (raze, more) => ({ route: cleanRoute({ at: [P, Q, S, A], ...(raze && { raze }), ...more }) });
  const lines = (a, b, more) => diffLines(planDiff(plan(a), plan(b)), nameOf, more), steps = 'Изменены шаги: порядок, остановки или пропуски';
  const link = [0, 1], other = [1, 2];
  assert.deepEqual(lines(route([[link, 1]]), route([[link, 0]])), ['Снести «Мурал» вместо «Паровоз»']);
  assert.deepEqual(lines(route([[link, 1]]), route([[link, 0]]), { virus: () => true }), ['Вирус на «Мурал» вместо «Паровоз»']);
  assert.deepEqual(lines(route([[link, 1]]), route([[link, 0]], { start: 3 })), ['Снести «Мурал» вместо «Паровоз»', steps]);
  assert.deepEqual(lines({}, route([[link, 0]])), ['Снести «Мурал»']);
  assert.deepEqual(lines(route([[link, 0]]), {}), ['Снос «Мурал» больше не выбран']);
  assert.deepEqual(lines(route([[link, 0]]), route([[link, null]])), ['Снесут другие: раньше «Мурал»']);
  assert.deepEqual(lines(route([[link, null]]), route([[link, 0]])), ['Снести «Мурал»: раньше это делали другие']);
  // one portal for several in the way is said once; the same choice listed another way is no change
  assert.deepEqual(lines(route([[link, 1], [other, 1]]), route([[link, 0], [other, 1]])), ['Снести «Мурал» вместо «Паровоз»']);
  assert.deepEqual(lines(route([[link, 1], [other, 1]]), route([[other, 1], [link, 1]])), ['Линки те же, изменены цвета или другие детали']);
  const many = [0, 1, 2, 3].flatMap((x) => [0, 1, 2, 3].filter((y) => y > x).map((y) => [x, y]));
  assert.deepEqual(lines(route(many.map((e) => [e, e[0]])), route(many.map((e) => [e, e[1]]))).slice(0, 3),
    ['Снести «Паровоз» вместо «Мурал»', 'Снести «Склад» вместо «Мурал»', 'Снос изменён ещё в местах: 4']);
});
