import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, gameOf } from './fixtures/walk-game.js';
import { randomWar, rng } from './fixtures/random-plans.js';
import { changeRoute } from '../src/plugins/plan-route.js';
import { leaveOut, putOff, throwBack } from '../src/plugins/plan-ways.js';
import { createWalk } from '../src/plugins/link-walk.js';
import { createPlanMarks } from '../src/state/plan-marks.js';
import { createBus } from './fixtures/tabs.js';
import { createStorage } from './fixtures/storage.js';
import { coordKey as key, linkKey } from '../src/game/link-rules.js';

test('Д the linking played to the end, the tasks marked by hand or seen on the map, closed and opened on the way', () => {
  let stops = 0, byHand = 0, reopened = 0;
  for (let seed = 1; seed <= 500; seed++) {
    const r = rng(seed), war = randomWar(r), g = gameOf(war), tell = `seed ${seed}: `;
    const hand = r.pick([0, 0.5, 1]);
    g.stock();
    g.turn(g.load());
    if (g.now.total.bad.length) continue; // from under a field of ours that stands: not to be finished
    const done = () => g.steps().filter((s) => s.done).map((s) => (s.stop ? s.tasks[0].key : '') + s.links.map((e) => e.id).join());
    for (let k = 0; g.steps().some((s) => !s.done); k++) {
      assert.ok(k < 200, tell + 'goes on for ever');
      const s = g.step(), n = s.n, before = done();
      assert.ok(!s.done, tell + `the step on screen is done: ${n}`);
      if (s.stop) stops++;
      assert.equal(g.now.steps.findIndex((x) => !x.done), g.i, tell + 'a step is passed over');
      for (const t of s.tasks.filter((x) => !x.mark)) {
        assert.equal(g.act(s, t), '', tell);
        if (t.kind === 'keys' || r.chance(hand)) { assert.ok(g.press({ t }).on); byHand++; }
      }
      for (const e of s.todo) {
        assert.equal(g.throw(e), '', tell);
        if (r.chance(hand)) assert.ok(g.press({ e }).on);
      }
      // the step left done stands where it was, with its number
      const at = s.portal.key, was = [...s.tasks.map((t) => t.key), ...s.links.map((e) => e.id)];
      const ways = () => g.now.plan.links.map((e) => e.from.key).join(), went = ways();
      if (r.chance(0.3)) g.stock();
      g.turn(hand === 1 && r.chance(0.5) ? null : g.load());
      if (r.chance(0.2)) { g.reopen(); g.stock(); g.turn(g.load(), true); reopened++; }
      assert.equal(ways(), went, tell + 'a link has turned'); // nor after a reload
      const now = g.steps().find((x) => x.portal.key === at && (s.stop ? x.stop && x.tasks.some((t) => was.includes(t.key)) : x.links.some((e) => was.includes(e.id))));
      assert.ok(now?.done && now.n === n, tell + `step ${n} of ${at} is ${now ? now.n + (now.done ? '' : ', to do again') : 'gone'}`);
      assert.deepEqual(done().filter((x) => before.includes(x)), before, tell + 'what was done has moved');
    }
    g.turn(g.load());
    assert.ok(war.links.every(([a, b]) => g.walk.thrown.has(linkKey(a, b)) && g.links.some((l) => l.id === linkKey(a, b) && l.faction === 'res')), tell + 'not all built');
    assert.equal([...g.walk.tasks.keys()].filter((id) => !id.includes(':')).length, 0, tell + 'throws not confirmed');
    assert.deepEqual(g.steps().filter((s) => !s.done), [], tell);
  }
  assert.ok(stops > 700 && byHand > 700 && reopened > 300, [stops, byHand, reopened].join());
});

// ---- one plan, case by case ----
// A–B–C, ours; X–Y of the enemy across A–B, X the nearer; S and T ours beside, S–T may be ours across it
const at = (id, lat, lng, faction = 'res', more) => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: 8, resoCount: 8, ...more });
const [A, B, C, X, Y] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('X', -5, 5, 'enl'), at('Y', 20, 5, 'enl')];
const line = (...v) => ({ type: 'polyline', latLngs: v.map(({ lat, lng }) => ({ lat, lng })) });
const tri = (...v) => ({ ...line(...v), type: 'polygon' });
const nameIn = (g, k) => g.land.get(k)?.name;
const list = (g) => g.steps().map((s) => `${s.done ? '✓' : ''}${s.n} ${s.portal.name}: ${[...s.tasks.map((t) => (t.mark ? '+' : '') + t.kind), ...s.links.map((e) => (g.walk.thrown.has(e.id) ? '+' : '→') + e.to.name)].join(' ')}`);
const game = (over = {}) => { const g = createGame({ portals: [A, B, C, X, Y], links: [{ a: X, b: Y, faction: 'enl' }], shapes: [tri(A, B, C)], keys: new Map([['A', 9], ['B', 9], ['C', 9]]), ...over }); g.stock(); g.turn(g.load()); return g; };
const task = (g, kind) => g.step().tasks.find((t) => t.kind === kind);
const throwOf = (g, p, q) => ({ e: g.now.plan.links.find((e) => e.id === linkKey(p, q)) });
const LATER = 31_000;

test('Д1 Д2 a step is done when all its tasks are; a stop stays where it was done, after a reload too', () => {
  const g = game();
  assert.deepEqual(list(g).map((s) => s.slice(0, 7)), ['1 X: ra', list(g)[1].slice(0, 7), list(g)[2].slice(0, 7)]);
  g.press({ t: task(g, 'raze') });
  g.turn();
  assert.equal(list(g)[0], '✓1 X: +raze');
  assert.deepEqual([g.steps()[0].tasks[0].mark, g.i], ['hand', 1]);
  g.act(g.steps()[0], g.steps()[0].tasks[0]); g.turn(g.load());
  assert.deepEqual([list(g)[0], g.steps()[0].tasks[0].mark], ['✓1 X: +raze', 'map']);
  const before = list(g);
  g.reopen(); g.stock(); g.turn(g.load(), true);
  assert.deepEqual([list(g), g.i, g.steps()[0].portal.name], [before, 1, 'X']);
  // done, but not all of it
  const first = g.step();
  g.throw(first.todo[0]); g.press({ e: first.todo[0] }); g.turn();
  assert.equal(g.step().portal.name, first.todo.length > 1 ? first.portal.name : g.steps()[2].portal.name);
});

test('Д2 the raze is to do again: a new link of the portal, one built anew after the map had seen it gone', () => {
  const g = game();
  g.press({ t: task(g, 'raze') });
  g.links.push({ a: X, b: at('Z', 20, 6, 'enl'), id: linkKey(X, at('Z', 20, 6)), faction: 'enl' });
  g.turn(g.load());
  assert.equal(list(g)[0], '1 X: raze');
  const h = game();
  h.act(h.step(), task(h, 'raze')); h.press({ t: task(h, 'raze') }); h.turn(h.load());
  assert.equal(h.steps()[0].tasks[0].mark, 'map');
  h.land.get(key(X)).faction = 'enl';
  h.links.push({ a: X, b: Y, id: linkKey(X, Y), faction: 'enl' });
  h.turn(h.load());
  assert.equal(list(h)[0], '1 X: raze');
});

test('Д3 a task gone with an edit of the plan is not done', () => {
  const g = game(), only = [line(B, C), line(C, A)];
  g.setRoute(null, only); g.turn();
  assert.equal(g.walk.tasks.size, 0);
  assert.deepEqual(g.steps().filter((s) => s.stop), []);
  // one marked goes out of sight with it, and is there again with the plan as it was
  const h = game();
  h.press({ t: task(h, 'raze') }); h.turn();
  h.setRoute(null, only); h.turn(h.load());
  assert.equal(h.steps().filter((s) => s.stop).length, 0);
  h.setRoute(null, [tri(A, B, C)]); h.turn(h.load());
  assert.equal(list(h)[0], '✓1 X: +raze');
});

test('Д4 keys: how many are missing; a throw takes one, once; the inventory has the last word', () => {
  const hub = at('H', -3, 5), of = [A, B, C, at('D', 9, 1)], shapes = of.map((p) => line(p, hub));
  const g = createGame({ portals: [hub, ...of], shapes, keys: new Map([['H', 3]]) });
  const need = () => g.steps().flatMap((s) => s.tasks).filter((t) => t.kind === 'keys').map((t) => (t.mark ? '+' : '') + t.count);
  g.stock(); g.turn(g.load());
  assert.deepEqual(need(), ['1']);
  const [first, second] = g.now.throws;
  g.throw(first); g.go(g.steps().findIndex((s) => s.links.includes(first))); g.press({ e: first }); g.turn();
  assert.deepEqual(need(), ['1']); // three to throw, two keys
  g.turn(g.load()); // the map has seen the same link
  assert.deepEqual(need(), ['1']);
  g.throw(second); g.turn(g.load());
  assert.deepEqual(need(), ['1']);
  g.go(g.steps().findIndex((s) => s.tasks.length));
  g.press({ t: task(g, 'keys') }); g.turn();
  assert.deepEqual(need(), ['+1']);
  g.stock(); g.turn(); // no such key in it
  const said = g.walk.refused('keys:' + key(hub));
  assert.deepEqual([need(), said], [['1'], true]);
  g.go(g.steps().findIndex((s) => s.tasks.length));
  g.act(g.step(), task(g, 'keys')); g.press({ t: task(g, 'keys') }); g.stock(); g.turn();
  assert.deepEqual(need(), ['+1']);
  assert.deepEqual([g.walk.tasks.get('keys:' + key(hub)).state, g.walk.refused('keys:' + key(hub))], ['map', false]);
});

test('Д5 a mark by hand: pressed again it is off, seen on the map it stays', () => {
  const g = game({ links: [] }), { e } = { e: g.step().todo[0] };
  assert.deepEqual([g.press({ e }).on, g.disk.get('done'), g.disk.get('tasks')[e.id][1]], [true, [e.id], 'hand']);
  assert.deepEqual([g.press({ e }), g.disk.get('done'), g.disk.get('tasks')], [{ on: false, taken: e.id }, [], {}]);
  g.press({ e }); g.throw(e); g.turn(g.load());
  assert.deepEqual([g.walk.tasks.size, g.press({ e }), [...g.walk.thrown]], [0, null, [e.id]]);
  // COMM tells it as well
  const next = g.now.throws[0], tell = (kind, time) => ({ kind, time, faction: 'res', portals: [next.from, next.to].map((p) => ({ ...g.land.get(p.key) })) });
  g.press({ e: next }); g.walk.seeComm([tell('link_create', ++g.clock)]);
  assert.equal(g.walk.tasks.get(next.id).state, 'map');
  assert.ok(g.walk.thrown.has(next.id));
});

test('Д6 Д7 a throw the map goes on not to show is asked about, once; both answers', () => {
  const start = () => { const g = game({ links: [] }), [e] = g.step().todo; g.press({ e }); g.turn(); return { g, e }; };
  const { g, e } = start(), marked = g.clock;
  const see = (ms, over) => { g.clock = marked + ms; g.turn(g.load(over)); return g.walk.question(); };
  assert.equal(see(5000), null);
  assert.equal(see(29_000), null);
  assert.equal(see(LATER, { bbox: null }), null); // a load that couldn't show it
  assert.equal(see(LATER), null);
  assert.equal(see(LATER + 20_000), null); // too soon after the first
  assert.equal(see(2 * LATER, { lod: { has_portals: true, min_link_length_m: 9000 } }), null);
  assert.equal(see(2 * LATER), e.id);
  assert.ok(g.walk.thrown.has(e.id));
  g.walk.answer(e.id, true, ++g.clock);
  for (const n of [3, 4, 5]) assert.equal(see(n * LATER), null);
  assert.deepEqual([g.walk.thrown.has(e.id), g.disk.get('tasks')[e.id][1]], [true, 'sure']);
  g.throw(e);
  see(6 * LATER);
  assert.equal(g.walk.tasks.size, 0);

  const no = start(), t0 = no.g.clock;
  for (const n of [1, 2]) { no.g.clock = t0 + n * LATER; no.g.turn(no.g.load()); }
  no.g.go(2);
  no.g.walk.answer(no.g.walk.question(), false, ++no.g.clock); no.g.turn();
  assert.deepEqual([no.g.walk.question(), no.g.walk.thrown.size, no.g.disk.get('done')], [null, 0, []]);
  assert.ok(no.g.now.throws.some((x) => x.id === no.e.id));
});

test('Д8 a mark by hand gives way to another\'s link in the place, not to a portal the map is late with', () => {
  const g = game({ links: [] }), [e] = g.step().todo;
  g.press({ e }); g.walk.answer(e.id, true, ++g.clock);
  g.land.get(e.to.key).faction = 'enl'; g.turn(g.load());
  assert.ok(g.walk.thrown.has(e.id));
  g.links.push({ a: e.from, b: e.to, id: e.id, faction: 'enl' }); g.turn(g.load());
  assert.deepEqual([g.walk.thrown.has(e.id), g.walk.tasks.size], [false, 0]);
  // seen on the map, then the portal is lost
  const h = game({ links: [] }), [f] = h.step().todo;
  h.press({ e: f }); h.walk.answer(f.id, true, ++h.clock); h.throw(f); h.turn(h.load());
  h.links = []; h.land.get(f.to.key).faction = 'enl'; h.turn(h.load({ lod: { has_portals: true, min_link_length_m: 90000 } }));
  assert.equal(h.walk.thrown.has(f.id), false);
});

test('Д8 a portal taken by hand is to be taken again: once the map says worse of it', () => {
  const grey = { ...A, faction: 'neu', level: 0, resoCount: 0 };
  const g = game({ portals: [grey, B, C], links: [] }), i = g.steps().findIndex((s) => s.portal.name === 'A'), own = () => g.steps().flatMap((s) => s.tasks).filter((t) => t.kind === 'own').map((t) => t.mark ?? 'to do');
  g.go(i); g.press({ t: task(g, 'own') }); g.turn(g.load());
  assert.deepEqual(own(), ['hand']); // still grey there
  g.act({ portal: grey }, { kind: 'own', capture: true }); g.turn(g.load());
  assert.deepEqual(own(), ['hand']); // ours, without the resonators
  Object.assign(g.land.get(key(A)), { faction: 'enl', resoCount: 8, level: 4 }); g.turn(g.load());
  assert.deepEqual(own(), ['to do']);
});

test('Д13 a new stop before the open step: the same step, one further', () => {
  const g = game({ links: [] }), first = g.step().portal.name, n = g.step().n;
  g.links.push({ a: X, b: Y, id: linkKey(X, Y), faction: 'enl' });
  g.turn(g.load());
  assert.deepEqual([g.steps()[0].portal.name, g.step().portal.name, g.step().n], ['X', first, n + 1]);
});

// S throws to C by the plan, and stands under a link of ours, S–T, across A–B; the player flips it
const [S, T] = [at('S', -4, 5), at('T', 4, 5.5)];
const flipped = () => {
  const up = (a, b) => ({ a, b, faction: 'res' });
  const g = game({ portals: [A, B, C, S, T], links: [up(S, T), up(S, A)], shapes: [tri(A, B, C), line(S, A)], keys: new Map([['A', 9], ['B', 9], ['C', 9], ['S', 9]]),
    route: changeRoute(null, (open, note) => { const ends = [note(S), note(T)]; open.raze.set([...ends].sort().join('|'), { ends, portal: ends[0] }); }) });
  g.go(g.steps().findIndex((s) => s.tasks.some((t) => t.kind === 'virus')));
  return g;
};
test('Д10 Н3 the virus is done: the links of its portal are to throw again, the portal is to take, an old word returns nothing', () => {
  const g = flipped(), own = linkKey(S, A), before = g.clock;
  const mine = () => g.steps().filter((s) => s.portal.name === 'S').flatMap((s) => s.tasks).map((t) => t.kind + (t.mark ? '+' : ''));
  assert.deepEqual([mine(), g.walk.thrown.has(own)], [['virus', 'own'], true]);
  const { t } = { t: task(g, 'virus') };
  g.press({ t });
  assert.equal(g.walk.thrown.has(own), false);
  g.turn(g.load()); // the map is behind: the portal ours, its links up
  assert.deepEqual([mine(), g.walk.thrown.has(own), g.now.throws.some((e) => e.id === own)], [['virus+', 'own'], false, true]);
  g.walk.seeComm([{ kind: 'link_create', time: before, faction: 'res', portals: [S, A] }]);
  assert.equal(g.walk.thrown.has(own), false);
  // taken back: all as it was
  g.go(g.steps().findIndex((s) => s.portal.name === 'S')); g.press({ t: task(g, 'virus') }); g.turn();
  assert.deepEqual([mine(), g.walk.thrown.has(own)], [['virus', 'own'], true]);
  // done, taken anew and thrown from, all by hand before a load
  g.go(g.steps().findIndex((s) => s.portal.name === 'S'));
  for (const kind of ['virus', 'own']) { const x = task(g, kind); g.act(g.step(), x); g.press({ t: x }); }
  g.turn();
  const { e } = throwOf(g, S, A);
  assert.equal(g.throw(e), ''); g.press({ e }); g.turn();
  assert.ok(g.walk.thrown.has(own) && !g.now.throws.some((x) => x.id === own));
  g.turn(g.load());
  assert.deepEqual([mine(), g.walk.thrown.has(own), g.walk.tasks.has(own)], [['virus+', 'own+'], true, false]);
});

test('Д11 an edit made at the linking keeps the directions it goes by', () => {
  const g = game(), n = g.walk.hold.size;
  assert.ok(n > 0);
  g.setRoute(changeRoute(null, (open, note) => { open.end = note(C); }));
  g.walk.accept();
  assert.deepEqual([g.walk.hold.size, g.walk.changed()], [n, false]);
});

const dirsOf = (g) => g.now.plan.links.map((e) => e.from.key).join(' ');
test('the directions the linking goes by: after a reload and in another tab the same, whatever the map says since', () => {
  const g = game({ links: [] }), was = dirsOf(g);
  // B is the enemy's since: chosen now, its links would go from it
  const turn = (x) => { Object.assign(x.land.get(key(B)), { faction: 'enl' }); x.turn(x.load()); return dirsOf(x); };
  const free = game({ links: [] }); free.disk.set('hold', null); free.land.get(key(B)).faction = 'enl'; free.reopen(); free.turn(free.load());
  assert.notEqual(dirsOf(free), was);
  assert.equal(turn(g), was);
  g.reopen(); g.turn(g.load());
  assert.equal(dirsOf(g), was);
  // another tab has its own walk on the same store
  const other = game({ links: [] }); other.land.get(key(B)).faction = 'enl'; other.disk.set('hold', g.disk.get('hold')); other.walk.sync(++other.clock); other.turn(other.load());
  assert.equal(dirsOf(other), was);
  // the progress reset, here or in the other tab, frees them
  g.walk.reset();
  assert.equal(g.disk.get('hold'), 'null');
  g.turn(g.load());
  assert.equal(dirsOf(g), dirsOf(free));
  const [e] = other.now.throws;
  other.press({ e }); other.turn();
  assert.equal(dirsOf(other), was);
  for (const [k, v] of [['done', []], ['tasks', {}], ['hold', null]]) other.disk.set(k, v);
  other.walk.sync(++other.clock); other.turn(other.load());
  assert.equal(dirsOf(other), dirsOf(free));
});

test('kept directions: another drawing frees them while nothing is marked; corrections are stronger; one that can\'t be thrown is chosen anew', () => {
  const own = (g) => { g.land.get(key(B)).faction = 'enl'; g.turn(g.load()); return g; }, end = (open, note) => { open.end = note(C); }, more = [tri(A, B, C), line(C, X)];
  const g = game({ links: [] }), was = dirsOf(g), free = own(game({ links: [] })), n = () => JSON.parse(g.disk.get('hold'))?.[0];
  assert.equal(dirsOf(free), was);
  const first = n();
  own(g); g.setRoute(changeRoute(null, end)); assert.equal(g.walk.changed(), true); g.turn();
  assert.equal(dirsOf(g), was); // an edit of the steps: no other links
  g.setRoute(null, more); assert.equal(g.walk.hold.size, 0); g.setRoute(null, [tri(A, B, C)]); assert.equal(g.walk.hold.size, 4); // undone; with where the list begins and ends
  g.setRoute(null, more); assert.equal(g.walk.changed(), true); g.turn();
  assert.notEqual(dirsOf(g).split(' ').slice(0, 3).join(' '), was);
  assert.notEqual(n(), first);
  // kept for another drawing, and nothing marked: not taken
  const [hash, ends] = JSON.parse(g.disk.get('hold'));
  g.disk.set('hold', JSON.stringify([hash + 'x', ends])); g.reopen();
  assert.equal(g.walk.hold.size, 0);
  g.disk.set('done', [linkKey(A, B)]); g.reopen();
  assert.equal(g.walk.hold.size, 4);
  // marked: any edit keeps them
  const h = game({ links: [] }), by = dirsOf(h), [e] = h.now.throws;
  h.throw(e); h.press({ e }); own(h);
  h.setRoute(changeRoute(null, end), more); assert.equal(h.walk.changed(), true); h.turn();
  assert.equal(dirsOf(h).split(' ').slice(0, 3).join(' '), by);
  h.setRoute(null, [tri(A, B, C)]); h.walk.changed(); h.turn();
  // a role and an arrow of the player's
  h.setRoute(changeRoute(null, (open, note) => { open.roles.set(note(C), 'out'); })); h.walk.changed(); h.turn();
  assert.ok(h.now.plan.links.filter((x) => x.id.includes(key(C))).every((x) => x.from.key === key(C)));
  h.setRoute(null); h.walk.changed(); h.turn();
  assert.equal(dirsOf(h), by); // the role taken back, as they were
  // B–F of 100 km, and B is of level 3 since
  const F = { ...C, id: 'F', lat: C.lat + 0.9 }, id = linkKey(B, F), x = game({ portals: [A, B, F, X, Y], links: [], shapes: [tri(A, B, F)] }), now = () => x.now.plan.links.find((q) => q.id === id).from.key;
  assert.equal(now(), key(B));
  x.land.get(key(B)).level = 3; x.turn(x.load());
  assert.notEqual(now(), key(B));
  x.land.get(key(B)).level = 8; x.turn(x.load());
  assert.notEqual(now(), key(B)); // and goes by the new one then
});

test('two tabs that know different levels don\'t turn a link back and forth for ever', () => {
  const F = { ...C, id: 'F', lat: C.lat + 0.9 }, disk = { hold: null, writes: 0 };
  const tabs = [B, F].map((low) => {
    const g = game({ portals: [A, B, F, X, Y].map((p) => (p === low ? { ...p, level: 3 } : p)), links: [], shapes: [tri(A, B, F)] });
    g.saw = -1; g.disk.set = ((set) => (k, v) => { if (k === 'hold') { disk.hold = v; disk.writes++; g.saw = disk.writes; } return set.call(g.disk, k, v); })(g.disk.set);
    return g;
  });
  Map.prototype.set.call(tabs[0].disk, 'hold', 'null'); tabs[0].reopen(); tabs[0].turn(tabs[0].load());
  for (let k = 0; k < 20; k++) for (const g of tabs) if (g.saw !== disk.writes) { const n = disk.writes; Map.prototype.set.call(g.disk, 'hold', disk.hold); g.saw = n; g.walk.sync(++g.clock); g.turn(); }
  assert.ok(disk.writes > 0 && disk.writes < 5, String(disk.writes));
});

test('kept directions: broken or missing they are none, the marks stay', () => {
  const id = linkKey(A, B), good = game({ links: [] });
  for (const bad of [null, 5, 'x', [], [1, {}], ['h', null], ['h', []], ['h', { [id]: 2, x: 0, [linkKey(X, Y)]: 1 }], ['h', { [id]: '1' }], {}]) {
    const g = game({ links: [{ a: A, b: B, faction: 'res' }], marks: [id] });
    g.disk.set('hold', JSON.stringify(bad)); g.reopen();
    assert.deepEqual([g.walk.hold.size, [...g.walk.thrown]], [0, [id]], JSON.stringify(bad));
    g.turn(g.load());
    assert.equal(dirsOf(g), dirsOf(good));
  }
});

test('kept directions: a plan in two takes them along under its new name', () => {
  const disk = new Map(), g = game({ links: [] });
  const walk = createWalk({ load: () => [], save: () => {}, loadHold: (id) => disk.get(id) ?? null, saveHold: (id, record) => disk.set(id, record), team: () => 'res' });
  walk.start('a', g.shapes, 1);
  walk.holdOn(g.now.plan.links, () => true);
  walk.rename('b');
  assert.ok(disk.get('a')[0]);
  assert.deepEqual(disk.get('b'), disk.get('a'));
});

test('kept directions beside a tab of an older version: neither harms the other', () => {
  const tab = createStorage().openTab(), marks = createPlanMarks({ storage: tab.storage, bus: createBus() }), rec = ['h', { 'a|b': 1 }];
  marks.saveHold('a', rec); marks.save('a', ['a|b'], {});
  // as 1.7.7 and 1.8.0 write: the thrown links alone, all plans at once
  const old = (fn) => { const all = JSON.parse(tab.storage.getItem('nitc.lp.done') || '{}'); fn(all); tab.storage.setItem('nitc.lp.done', JSON.stringify(all)); };
  old((all) => { all.a = ['a|b', 'b|c']; all.z = ['x|y']; });
  assert.deepEqual([marks.get('a'), marks.hold('a'), marks.get('z')], [['a|b', 'b|c'], rec, ['x|y']]);
  assert.deepEqual(JSON.parse(tab.storage.getItem('nitc.lp.done')).a, ['a|b', 'b|c']); // lists as ever
  tab.storage.setItem('nitc.lp.hold', '{broken');
  assert.deepEqual([marks.hold('a'), marks.get('a')], [null, ['a|b', 'b|c']]);
  assert.equal(marks.saveHold('a', rec), true);
  assert.deepEqual(marks.hold('a'), rec);
});

test('Д12 both keys go with the plan: a plan in two, one deleted', () => {
  const tab = createStorage().openTab(), bus = createBus(), marks = createPlanMarks({ storage: tab.storage, bus });
  const rec = { 'raze:x': [5, 'hand', null, ['x|y'], null, { kind: 'raze' }] };
  const dirs = ['h', { 'a|b': 0 }];
  marks.save('a', ['a|b'], rec); marks.saveHold('a', dirs);
  bus.emit('planForked', { from: 'a', to: 'b' });
  assert.deepEqual([marks.get('b'), marks.tasks('b'), marks.count('b')], [['a|b'], rec, 2]);
  marks.save('b', ['a|b']); // the tasks not told of stay
  assert.deepEqual(marks.tasks('b'), rec);
  marks.forget('a');
  assert.deepEqual([marks.hold('a'), marks.hold('b')], [null, dirs]);
  assert.deepEqual([marks.get('a'), marks.tasks('a'), marks.tasks('b')], [[], {}, rec]);
  marks.save('b', [], {}); marks.saveHold('b', null);
  assert.deepEqual(['nitc.lp.done', 'nitc.lp.tasks', 'nitc.lp.hold'].map((k) => tab.storage.getItem(k)), ['{}', '{}', '{}']);
});

test('two tabs: what one has marked the other takes over, and does not write away', () => {
  const g = game({ links: [] }), [e, f] = g.now.throws, other = game({ links: [], });
  for (const [k, v] of g.disk) other.disk.set(k, v);
  other.press({ e }); // the other tab writes
  for (const k of ['done', 'tasks']) g.disk.set(k, other.disk.get(k));
  g.walk.sync(++g.clock);
  assert.deepEqual([[...g.walk.thrown], g.walk.tasks.get(e.id).state], [[e.id], 'hand']);
  g.press({ e: f });
  assert.deepEqual(g.disk.get('done'), [e.id, f.id]);
  g.disk.set('done', [f.id]); g.disk.set('tasks', {}); g.walk.sync(++g.clock);
  assert.deepEqual([...g.walk.thrown], [f.id]);
});

test('records of another make are left out, none of them breaks the walk', () => {
  const g = game({ tasks: { 'own:x': 5, 'raze:y': [1, 'done'], 'keys:z': [1, 'hand', 3, 'x', 7, null], [linkKey(A, B)]: [1, 'hand', {}, {}, {}, {}] } });
  assert.deepEqual([...g.walk.tasks.keys()], [linkKey(A, B)]);
});

test('Д9 a throw put off or left out: the step stays while there is something to do in it, else the next one opens', () => {
  for (const way of [putOff, (input, now, s, e) => leaveOut(input, now, e)]) for (const rest of [0, 1]) {
    const g = game({ links: [], shapes: [line(A, B), line(A, C), line(B, C)].map((s) => ({ ...s, nitc: { dir: [1] } })) }), s = g.step(), next = g.steps()[1];
    assert.equal(s.todo.length, 2);
    const [x, e] = s.todo;
    if (!rest) { g.throw(x); g.press({ e: x }); g.turn(); }
    const got = way(g.input, g.now, g.step(), e);
    g.setRoute(got.change.route, got.change.shapes); g.walk.accept(); g.turn(null, false, e.id);
    assert.deepEqual(g.step().todo.map((q) => q.id), rest ? [x.id] : next.links.map((q) => q.id));
  }
});

test('put off, thrown back, left out at random in the middle of a linking: the thrown stay thrown, the price is what comes', () => {
  const did = { putOff: 0, throwBack: 0, leaveOut: 0 };
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed), g = gameOf(randomWar(r)), tell = `seed ${seed}: `;
    g.stock(); g.turn(g.load());
    for (let k = 0; k < 12 && g.steps().some((s) => !s.done); k++) {
      // «Сначала: …»: a stop may have come before the open step
      if (g.now.before(g.step()).length) g.go(g.steps().findIndex((x) => !x.done));
      const s = g.step();
      if (r.chance(0.5) && s.todo.length) {
        const e = r.pick(s.todo), name = r.pick(Object.keys(did));
        const got = { putOff: () => putOff(g.input, g.now, s, e), throwBack: () => throwBack(g.input, g.now, s, e), leaveOut: () => leaveOut(g.input, g.now, e) }[name]();
        if (got.change) {
          const was = g.now.total.fields, thrown = [...g.walk.thrown], other = s.todo.length > 1 || s.tasks.some((t) => !t.mark);
          g.setRoute(got.change.route, got.change.shapes); g.walk.accept();
          assert.equal(g.walk.changed(), false);
          g.turn(null, false, name === 'throwBack' ? null : e.id);
          assert.deepEqual([...g.walk.thrown], thrown, tell);
          assert.equal(g.now.total.fields - was, got.fields, tell + name);
          if (!other && name === 'putOff' && got.behind) assert.ok(!g.step().links.some((x) => x.id === e.id), tell + 'the same throw again: ' + e.from.name + '→' + e.to.name + ' behind ' + got.behind.n + ' open ' + g.i + ' ' + list(g).join('; '));
          did[name]++;
          continue;
        }
      }
      for (const t of s.tasks.filter((x) => !x.mark)) { assert.equal(g.act(s, t), '', tell); g.press({ t }); }
      for (const e of s.todo) if (!g.now.total.bad.some((b) => b.e.id === e.id)) { assert.equal(g.throw(e), '', tell); g.press({ e }); }
      if (g.step().todo.some((e) => g.now.total.bad.some((b) => b.e.id === e.id))) break; // can't be made: a war has such
      g.turn(g.load());
    }
  }
  assert.ok(Object.values(did).every((n) => n > 60), JSON.stringify(did));
});

test('Д4 keys marked by hand were taken for the throws of then: one turned since asks for its own', () => {
  const hub = at('H', -3, 5), shapes = [line(A, hub), line(hub, B)].map((s) => ({ ...s, nitc: { dir: [1] } }));
  const g = createGame({ portals: [A, B, hub], shapes, keys: new Map([['B', 1]]) });
  g.stock(); g.turn(g.load());
  g.press({ t: g.now.steps.flatMap((s) => s.tasks).find((t) => t.kind === 'keys') }); g.turn();
  const need = () => g.steps().flatMap((s) => s.tasks).map((t) => [t.mark ?? null, t.count]);
  assert.deepEqual(need(), [['hand', 1]]);
  g.setRoute(null, [shapes[0], { ...shapes[1], nitc: { dir: [0] } }]); g.turn();
  assert.deepEqual(need(), [[null, 2]]);
});

test('one task after another, each seen at once: the step stays with its number till the last of them, then «Дальше» is the one that opens', () => {
  let steps = 0, parts = 0, other = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const g = gameOf(randomWar(rng(seed)));
    g.stock(); g.turn(g.load());
    if (g.now.total.bad.length) continue;
    for (let k = 0; k < 150 && g.steps().some((s) => !s.done); k++) {
      const s = g.step(), next = g.steps().slice(g.i + 1).find((x) => !x.done), work = [...s.tasks.filter((t) => !t.mark).map((t) => ({ t })), ...s.todo.map((e) => ({ e }))];
      work.forEach((what, i) => {
        assert.equal(what.t ? g.act(s, what.t) : g.throw(what.e), '', `seed ${seed}`);
        g.press(what); g.turn(g.load());
        if (i === work.length - 1) return;
        parts++;
        assert.deepEqual([g.step().n, g.step().portal.key], [s.n, s.portal.key], `seed ${seed}: the step has moved`);
      });
      steps++;
      if (next && g.step().portal.key !== next.portal.key) other++;
    }
  }
  assert.ok(parts > 1000 && other < steps / 100, [steps, parts, other].join()); // what is done may make another way shorter
});
