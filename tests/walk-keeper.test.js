// The marks that couldn't be written: no room in the storage, or another's writing in it that no
// event has told of. They are written all the same, in a second, and as soon as there is room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './fixtures/walk-game.js';
import { createStorage } from './fixtures/storage.js';
import { createBus } from './fixtures/tabs.js';
import { createPlanMarks } from '../src/state/plan-marks.js';
import { createKeeper } from '../src/plugins/walk-keeper.js';
import { createWalk } from '../src/plugins/link-walk.js';
import { linkKey } from '../src/game/link-rules.js';

const at = (id, lat, lng) => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction: 'res', level: 8, resoCount: 8 });
const line = (a, b) => ({ type: 'polyline', latLngs: [a, b].map(({ lat, lng }) => ({ lat, lng })) });
const [A, B, C, D] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('D', -8, 5)];
const LINES = [line(A, B), line(C, B), line(C, A), line(A, D)], ALL = [[A, B], [C, B], [C, A], [A, D]].map((v) => linkKey(...v)), [AB, CB, CA, AD] = ALL;
const sorted = (x) => [...x].sort();

// A tab with its keeper on a clock of its own; tab.wait(ms) lets it go
function clock() {
  const c = { now: 0, timers: new Map(), n: 0 };
  c.set = (fn, ms) => { c.timers.set(++c.n, { fn, at: c.now + ms }); return c.n; };
  c.clear = (id) => c.timers.delete(id);
  c.wait = (ms) => {
    const end = c.now + ms;
    for (;;) {
      const [id, next] = [...c.timers].sort((a, b) => a[1].at - b[1].at)[0] ?? [];
      if (!next || next.at > end) break;
      c.now = next.at; c.timers.delete(id); next.fn();
    }
    c.now = end;
  };
  return c;
}
function open(disk, c = clock()) {
  const tab = disk.openTab(), bus = createBus(), store = createPlanMarks({ storage: tab.storage, bus }), said = [];
  let keeper = null;
  bus.on('planSaveFailed', () => said.push('failed')); bus.on('planMarksKept', () => said.push('kept'));
  const g = createGame({ portals: [A, B, C, D], shapes: LINES, store, owing: () => keeper?.owing() });
  g.turn(g.load());
  const t = Object.assign(g, { tab, store, said, c, news: 0, wait: c.wait });
  keeper = t.keeper = createKeeper({ walk: g.walk, onNews: () => { t.news++; }, now: () => c.now, setTimer: c.set, clearTimer: c.clear });
  t.mark = (...ids) => { for (const id of ids) { g.go(g.steps().findIndex((s) => s.links.some((e) => e.id === id))); g.press({ e: g.step().links.find((e) => e.id === id) }); g.turn(); } };
  // what a tab opened now would show
  t.later = () => { const walk = createWalk({ load: store.get, loadTasks: store.tasks, team: () => 'res', save: () => assert.fail('opening writes') }); walk.start('a', LINES, 1); return sorted(walk.thrown); };
  return t;
}

test('no room for one of the two keys: the next mark is written as soon as there is, and so is what was not', () => {
  let half = 0;
  for (let room = 0; room < 400; room += 7) for (const more of [[], [CA, AD]]) {
    const disk = createStorage(), t = open(disk);
    t.mark(AB);
    disk.setLimit(disk.size() + room);
    t.mark(CB);
    const { full } = t.walk, records = Object.keys(t.store.tasks('a')).length;
    if (full && records === 2) half++;
    assert.deepEqual([t.said, t.walk.owed], full ? [['failed'], true] : [[], false]);
    disk.setLimit(Infinity);
    t.mark(...more);
    if (!more.length) t.wait(1000);
    assert.deepEqual([t.later(), sorted(t.store.get('a')), t.walk.owed, t.walk.full], [sorted([AB, CB, ...more]), sorted([AB, CB, ...more]), false, false], `room for ${room}`);
    assert.deepEqual(t.said, full ? ['failed', 'kept'] : []);
    if (full && !more.length) assert.equal(t.news, 1); // the line about it goes
  }
  assert.ok(half > 0, 'never one of the two alone');
});

test('the storage stays full: tried ever more rarely, never given up, told of again after it was kept', () => {
  const disk = createStorage(), t = open(disk), room = disk.size();
  disk.setLimit(room);
  t.mark(AB);
  const tries = () => t.said.filter((x) => x === 'failed').length;
  assert.equal(tries(), 1);
  t.wait(999); assert.equal(tries(), 1);
  t.wait(1); assert.equal(tries(), 2);
  t.wait(60_000); assert.ok(tries() >= 6 && tries() <= 8, String(tries()));
  const n = tries();
  t.wait(3_600_000); assert.ok(tries() - n >= 119 && tries() - n <= 121, String(tries() - n));
  assert.equal(t.news, 0); // nothing new to show
  disk.setLimit(Infinity); t.wait(30_000);
  assert.deepEqual([t.later(), t.said.at(-1), t.c.timers.size], [[AB], 'kept', 0]);
  disk.setLimit(disk.size());
  t.mark(CB);
  assert.equal(t.said.at(-1), 'failed');
  disk.setLimit(Infinity); t.wait(1000); // from a second again
  assert.deepEqual(t.later(), sorted([AB, CB]));
});

test('the marks changed elsewhere and no event of it: what is marked since is written in a second', () => {
  const disk = createStorage(), t = open(disk), other = createPlanMarks({ storage: disk.openTab().storage, bus: createBus() });
  t.mark(AB);
  other.forget('a');
  t.mark(CB); t.wait(600); t.mark(CA);
  assert.deepEqual([t.later(), t.walk.owed, t.walk.full], [[], true, false]);
  t.wait(400); // of the first of them
  assert.deepEqual([t.later(), sorted(t.walk.thrown), t.walk.owed, t.news], [sorted([CB, CA]), sorted([CB, CA]), false, 1]);
  t.mark(AD);
  assert.deepEqual(t.later(), sorted([CB, CA, AD]));
});

test('back on the page: read in 50 ms, when all of the other tab\'s writes are here, not at once', () => {
  for (const event of [false, true]) {
    const disk = createStorage({ lag: true }), c = clock(), t = open(disk, c), other = open(disk);
    t.mark(AB, CB); other.tab.arrive(); other.walk.sync(1);
    t.mark(CA); // owed by nobody
    t.tab.arrive(); other.tab.arrive(); other.walk.sync(2);
    other.store.forget('a'); other.walk.reset();
    t.tab.arrive(1); t.mark(AD); // the records are gone there, the list is still to come
    t.wait(980);
    if (event) t.keeper.soon(true); else t.keeper.soon();
    t.wait(30); // the second is over meanwhile
    assert.deepEqual([t.walk.owed, t.walk.thrown.size], [true, 4]);
    t.tab.arrive(); t.wait(20);
    assert.deepEqual([sorted(t.walk.thrown), t.later(), t.news], [[AD], [AD], 1]);
    t.keeper.soon(); t.wait(50); assert.equal(t.news, 1); // the same as it was
    t.keeper.soon(true); t.wait(50); assert.equal(t.news, 2);
  }
});

test('the page goes: what is owed is written at once, and nothing else', () => {
  const disk = createStorage(), t = open(disk), other = createPlanMarks({ storage: disk.openTab().storage, bus: createBus() });
  t.mark(AB);
  other.save('a', [AB, CB], other.tasks('a'));
  t.keeper.flush();
  assert.deepEqual([[...t.walk.thrown], t.news], [[AB], 0]);
  t.mark(CA); t.keeper.flush();
  assert.deepEqual([t.later(), t.walk.owed], [sorted([AB, CB, CA]), false]);
  t.wait(5000); assert.deepEqual([t.c.timers.size, t.news], [0, 1]);
});

test('no room, to another plan and back: the marks are here still', () => {
  const disk = createStorage(), t = open(disk);
  t.mark(AB); disk.setLimit(disk.size());
  t.mark(CB);
  t.walk.stop(); t.walk.start('b', [line(A, C)], ++t.clock); t.wait(5000);
  assert.deepEqual([t.walk.owed, t.walk.thrown.size], [false, 0]);
  t.walk.stop(); disk.setLimit(Infinity); t.walk.start('a', LINES, ++t.clock);
  assert.deepEqual([sorted(t.walk.thrown), t.later(), t.walk.owed], [sorted([AB, CB]), sorted([AB, CB]), false]);
});

test('to another plan and back: what another tab has marked meanwhile is not older than what was seen before', () => {
  const disk = createStorage(), t = open(disk), other = createPlanMarks({ storage: disk.openTab().storage, bus: createBus() });
  const old = t.load(); // without the link
  for (const before of [[], [AB]]) { // never marked here, or marked and taken back
    t.mark(...before, ...before);
    t.walk.stop(); other.save('a', [AB], {});
    t.walk.start('a', LINES, t.clock += 1000);
    t.walk.seeMap(old);
    assert.deepEqual([...t.walk.thrown], [AB]);
    t.walk.seeMap(t.load()); // a load of now does take it away
    assert.equal(t.walk.thrown.size, 0);
  }
});

test('no room for the directions: a second look leaves them as they are', () => {
  const kept = { hold: null, fits: true, ids: [], tasks: {} };
  const walk = createWalk({ load: () => kept.ids, loadTasks: () => kept.tasks, save: (_, ids, tasks) => { Object.assign(kept, { ids, tasks }); }, team: () => 'res',
    loadHold: () => kept.hold, saveHold: (_, r) => { if (kept.fits) kept.hold = r; return kept.fits; } });
  walk.start('a', LINES, 1);
  const edge = (from, to) => ({ id: AB, from: { key: AB.split('|')[from] }, to: { key: AB.split('|')[to] } });
  walk.holdOn([edge(0, 1)], () => true);
  walk.press({ e: { id: CB, to: { id: 'B' } }, at: 2 });
  kept.fits = false;
  walk.holdOn([edge(1, 0)], () => true);
  walk.sync(3);
  assert.equal(walk.hold.get(AB), AB.split('|')[1]);
  kept.fits = true; walk.sync(4);
  assert.deepEqual([walk.hold.get(AB), kept.hold[1][AB]], [AB.split('|')[1], 1]);
});
