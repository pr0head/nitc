// The marks of a linking with another tab open on the same plan. The storage tells of each key
// by itself, so the other tab may read, and write, between any two writes of the first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './fixtures/walk-game.js';
import { createStorage } from './fixtures/storage.js';
import { createBus } from './fixtures/tabs.js';
import { createPlanMarks } from '../src/state/plan-marks.js';
import { linkKey } from '../src/game/link-rules.js';

const at = (id, lat, lng, faction = 'res', more) => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: 8, resoCount: 8, ...more });
const line = (a, b) => ({ type: 'polyline', latLngs: [a, b].map(({ lat, lng }) => ({ lat, lng })) });
const [A, B, C, D, X, Y] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('D', -8, 5), at('X', -5, 3, 'enl'), at('Y', 20, 3, 'enl')];
const LINES = [line(A, B), line(C, B), line(C, A), line(A, D)], [AB, CB, CA, AD] = [[A, B], [C, B], [C, A], [A, D]].map((v) => linkKey(...v));

// Two tabs of the plan. between: what the second does after each write of the first; it has
// heard of that write alone, the rest are yet to come. late: all of them are made by then, but
// come to it one by one, as in the browser, so what it writes is written after them
function two({ links = [{ a: X, b: Y, faction: 'enl' }], shapes = LINES, late = false, between = () => {} } = {}) {
  const disk = createStorage({ lag: late }), tabs = [disk.openTab(), disk.openTab()], t = { disk, writes: 0, on: false };
  const open = (storage) => {
    const bus = createBus(), store = createPlanMarks({ storage, bus });
    const g = createGame({ portals: [A, B, C, D, X, Y], links, shapes, store });
    g.turn(g.load());
    return Object.assign(g, { store, bus });
  };
  const own = tabs[0].storage;
  const after = (fn) => (...args) => { fn(...args); if (t.on) { t.writes++; if (!late) between(t); } };
  t.one = open({ getItem: own.getItem, setItem: after(own.setItem), removeItem: after(own.removeItem) });
  t.two = open(tabs[1].storage);
  t.hears = (g = t.two, all = true) => { if (late && all) tabs[g === t.one ? 0 : 1].arrive(); g.clock = Math.max(t.one.clock, t.two.clock) + 1; g.walk.sync(g.clock); g.turn(); };
  t.press = (g, id) => { const i = g.steps().findIndex((s) => s.links.some((e) => e.id === id)); g.go(i); g.press({ e: g.step().links.find((e) => e.id === id) }); };
  t.task = (g, kind) => { const i = g.steps().findIndex((s) => s.tasks.some((x) => x.kind === kind)); g.go(i); return g.step().tasks.find((x) => x.kind === kind); };
  t.reset = (g) => { g.store.forget('a'); g.walk.reset(); };
  // the first does it, the second hears of all of it in the end
  t.act = (fn) => {
    t.on = true; t.writes = 0; fn(t.one); t.on = false;
    if (late) for (let n = tabs[1].way.length; n > 0; n--) { tabs[1].arrive(1); between(t); }
    t.hears(); t.hears(t.one);
  };
  t.kept = () => ['done', 'tasks', 'hold'].map((k) => disk.json('nitc.lp.' + k)?.a);
  return t;
}
const sorted = (x) => [...x].sort();
const hand = (g) => [...g.walk.tasks].filter(([k, r]) => !k.startsWith('keys') && (k.includes(':') || r.state !== 'map')).map(([k]) => k);

test('the progress reset with another tab reading after every write: nothing comes back', () => {
  for (const late of [false, true]) for (const twoMarks of [false, true]) {
    const seen = [], t = two({ late, between: (x) => { x.hears(x.two, false); seen.push(sorted(x.two.walk.thrown)); } });
    t.press(t.one, AB); t.press(t.one, CB); t.one.turn(); t.one.press({ t: t.task(t.one, 'raze') }); t.hears();
    if (twoMarks) { t.press(t.two, CA); t.hears(t.one); }
    const was = sorted(t.two.walk.thrown);
    assert.equal(was.length, twoMarks ? 3 : 2);
    t.act(t.reset);
    assert.ok(t.writes >= 3, String(t.writes));
    for (const ids of seen) assert.ok(!ids.length || ids.join() === was.join(), ids.join());
    for (const g of [t.one, t.two]) assert.deepEqual([[...g.walk.thrown], hand(g)], [[], []]);
    assert.deepEqual(t.kept().slice(0, 2), [undefined, undefined]);
    t.two.reopen(); t.two.turn(t.two.load());
    assert.deepEqual([[...t.two.walk.thrown], hand(t.two)], [[], []]);
  }
});

test('the reset meets a tab that has not heard of it: its next mark is written alone', () => {
  const t = two();
  t.press(t.one, AB); t.press(t.one, CB); t.hears();
  t.one.store.forget('a'); t.one.walk.reset();
  t.press(t.two, CA); // both events are still on their way
  assert.deepEqual([t.kept()[0], [...t.two.walk.thrown].length], [undefined, 3]); // it waits
  t.hears();
  assert.deepEqual(t.kept()[0], [CA]); t.hears(t.one);
  for (const g of [t.one, t.two]) assert.deepEqual([[...g.walk.thrown], hand(g)], [[CA], [CA]]);
});

test('the reset lets the directions go in the other tab too, whenever it reads', () => {
  for (const k of [1, 2, 3]) {
    const t = two({ between: (x) => { if (x.writes === k) x.two.walk.sync(++x.two.clock); } });
    t.press(t.one, AB); t.hears();
    t.on = true; t.writes = 0;
    t.one.walk.stop(); t.one.store.forget('a'); // no other directions come after it
    t.on = false;
    assert.deepEqual([t.writes, t.two.walk.hold.size > 0], [3, k < 3]);
    t.two.walk.sync(++t.two.clock);
    assert.equal(t.two.walk.hold.size, 0, `read after write ${k}`);
  }
});

test('a mark put on and taken off with another tab reading, and marking, after every write', () => {
  for (const late of [false, true]) for (const marks of [false, true]) {
    let own = [CA, AD];
    const t = two({ late, between: (x) => { x.hears(x.two, false); if (marks && own.length) x.press(x.two, own.shift()); } });
    t.press(t.one, AB); t.hears();
    t.act((g) => t.press(g, CB));
    const has = (more) => sorted([...more, ...(marks ? [CA, AD] : [])]);
    for (const g of [t.one, t.two]) assert.deepEqual(sorted(g.walk.thrown), has([AB, CB]));
    own = [];
    t.act((g) => t.press(g, AB));
    for (const g of [t.one, t.two]) assert.deepEqual([sorted(g.walk.thrown), sorted(hand(g))], [has([CB]), has([CB])]);
    assert.deepEqual(sorted(t.kept()[0]), has([CB]));
  }
});

test('what a tab learns while a reset comes to it key by key brings nothing back', () => {
  for (const at of [1, 2, 3]) for (const left of [false, true]) {
    const t = two({ late: true, between: (x) => {
      if (++n !== at) return;
      x.two.walk.seeComm([{ kind: 'link_create', time: x.two.clock += 1000, faction: 'res', portals: [A, D] }]); x.two.turn();
    } });
    let n = 0;
    t.press(t.one, AB); t.press(t.one, CB); t.one.turn(); t.hears(); t.hears(t.one);
    t.act(t.reset);
    if (left) { t.two.walk.stop(); t.two.reopen(); t.hears(t.one); }
    for (const g of [t.one, t.two]) assert.deepEqual([[...g.walk.thrown], hand(g)], [[AD], []], `after write ${at}`);
  }
});

test('two tabs that mark before hearing of each other keep both marks', () => {
  const t = two();
  t.press(t.one, AB); t.press(t.two, CB); t.press(t.one, CA);
  t.hears(); t.hears(t.one);
  for (const g of [t.one, t.two]) assert.deepEqual(sorted(g.walk.thrown), sorted([AB, CB, CA]));
  t.press(t.one, AB); t.press(t.two, CB); // taken back the same way
  t.hears(); t.hears(t.one);
  for (const g of [t.one, t.two]) assert.deepEqual([...g.walk.thrown], [CA]);
});

test('what another tab has learnt from the map and marked as done stays under a mark of a tab that has not heard of it', () => {
  const t = two(), { two: g } = t;
  g.walk.seeComm([{ kind: 'link_create', time: ++g.clock, faction: 'res', portals: [A, B] }]);
  g.press({ t: t.task(g, 'raze') });
  t.press(t.one, CB);
  t.hears(t.one); t.hears();
  for (const x of [t.one, g]) assert.deepEqual([sorted(x.walk.thrown), sorted(hand(x)).length], [sorted([AB, CB]), 2]);
});

test('the plan goes on under a new id after another tab has deleted it: the marks are only here, and stay', () => {
  const t = two();
  t.press(t.one, AB); t.press(t.one, CB);
  t.two.store.forget('a');
  t.one.bus.emit('planForked', { from: 'a', to: 'b' }); t.one.walk.rename('b');
  assert.deepEqual([sorted(t.disk.json('nitc.lp.done').b), Object.keys(t.disk.json('nitc.lp.tasks').b).length], [sorted([AB, CB]), 2]);
});

test('the plan deleted, or in two, with another tab reading after every write', () => {
  const t = two({ between: (x) => x.hears() });
  t.press(t.one, AB); t.press(t.one, CB); t.hears();
  t.act((g) => { g.bus.emit('planForked', { from: 'a', to: 'b' }); g.walk.rename('b'); });
  assert.deepEqual([sorted(t.disk.json('nitc.lp.done').b), sorted(Object.keys(t.disk.json('nitc.lp.tasks').b))], [sorted([AB, CB]), sorted([AB, CB])]);
  assert.deepEqual(sorted(t.two.walk.thrown), sorted([AB, CB]));
  t.act((g) => g.store.forget('a'));
  assert.deepEqual([t.kept().slice(0, 2), [...t.two.walk.thrown]], [[undefined, undefined], []]);
  assert.deepEqual(sorted(t.one.walk.thrown), sorted([AB, CB]));
});

test('marks that don\'t fit are only here: they are written once there is room', () => {
  const t = two(), size = t.disk.size();
  t.disk.setLimit(size + 20);
  t.press(t.one, AB);
  assert.deepEqual([t.one.store.failed, [...t.one.walk.thrown], t.kept()[0]], [true, [AB], undefined]);
  t.disk.setLimit(Infinity);
  t.press(t.one, CB);
  assert.deepEqual([sorted(t.kept()[0]), sorted(Object.keys(t.kept()[1]))], [sorted([AB, CB]), sorted([AB, CB])]);
});
