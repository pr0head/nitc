// What the marks of a linking go through: a portal said to be taken down that turns out to have
// more on it, an older word about one end of a link, another tab, another plan in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './fixtures/walk-game.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { flip, strays, throwBack } from '../src/plugins/plan-ways.js';
import { heldUp, lostText, throwWords } from '../src/plugins/run-words.js';
import { createWalk, thrownOf } from '../src/plugins/link-walk.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { coordKey as key, linkKey } from '../src/game/link-rules.js';

const at = (id, lat, lng, faction = 'res', more) => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: 8, resoCount: 8, ...more });
const line = (a, b, dir = 1) => ({ type: 'polyline', latLngs: [a, b].map(({ lat, lng }) => ({ lat, lng })), nitc: { dir: [dir] } });
const link = (a, b, faction = 'enl') => ({ a, b, faction, id: linkKey(a, b) });
const [A, B, C] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5)];
const [X, Y, Z] = [at('X', -5, 5, 'enl'), at('Y', 20, 5, 'enl'), at('Z', 20, 6, 'enl')];
const game = (over) => { const g = createGame({ portals: [A, B, C, X, Y, Z], links: [link(X, Y)], shapes: [line(A, B), line(C, B)], ...over }); g.turn(g.load()); return g; };
const taskOf = (g, kind) => g.steps().flatMap((s) => s.tasks).find((t) => t.kind === kind);
const press = (g, t) => { g.go(g.steps().findIndex((s) => s.tasks.includes(t))); return g.press({ t }); };
const throwTo = (g, a, b) => g.now.plan.links.find((e) => e.id === linkKey(a, b));

test('a portal marked as taken down has a new link in the way: it is to be taken down again, nothing breaks', () => {
  const g = game();
  press(g, taskOf(g, 'raze')); g.turn();
  assert.equal(taskOf(g, 'raze').mark, 'hand');
  g.links.push(link(X, Z)); // the map still shows the first link too
  g.turn(g.load());
  assert.deepEqual([taskOf(g, 'raze').mark, g.now.barred.size], [undefined, 0]);
  assert.ok(press(g, taskOf(g, 'raze')).on);
  g.turn(g.load());
  assert.equal(taskOf(g, 'raze').mark, 'hand');
});

test('a portal marked as taken down, the same link thrown on it again before any load: COMM tells, and it is in the way again', () => {
  const g = game(), told = (time, faction = 'enl') => { g.walk.seeComm([{ kind: 'link_create', time, faction, portals: [X, Y] }]); g.turn(); return taskOf(g, 'raze')?.mark; };
  const before = g.clock;
  press(g, taskOf(g, 'raze')); g.turn();
  assert.equal(told(before), 'hand'); // that very one, told of late
  assert.equal(told(++g.clock), undefined);
  assert.ok(press(g, taskOf(g, 'raze')).on);
  g.turn(g.load());
  assert.equal(taskOf(g, 'raze').mark, 'hand'); // the map is behind, nothing new is told
});

test('what the portal had on the map when it was marked goes with it, in the way or not', () => {
  // the field over C, a corner of it X, is in nobody's way while C only takes
  const over = { id: 'f', faction: 'enl', v: [X, Y, at('W', 9, -9, 'enl')] };
  const setup = () => game({ portals: [A, B, C, X, Y, at('W', 9, -9, 'enl')], links: [link(X, at('V', 5, 5, 'enl'))], fields: [over], shapes: [line(A, B), line(C, B, 0)] });
  const g = setup();
  assert.equal(g.now.hurdles.filter((h) => h.field && h.over.includes(linkKey(C, B))).length, 0);
  press(g, taskOf(g, 'raze')); g.turn();
  g.setRoute(null, [line(A, B), line(C, B)]); g.turn(g.load()); // C throws now
  assert.deepEqual([taskOf(g, 'raze').mark, g.steps().flatMap((s) => s.tasks).length], ['hand', 1]);
  assert.equal(g.now.total.bad.length, 0);
});

test('a capture marked by hand: off with a hurdle that was not there, not with one that was', () => {
  const foe = { ...C, faction: 'enl' }, g = game({ portals: [A, B, foe, X, Y, at('D', -9, 5)], links: [], shapes: [line(foe, A), line(foe, B), line(A, B)] });
  press(g, taskOf(g, 'own')); g.turn(g.load());
  assert.equal(taskOf(g, 'own').mark, 'hand');
  g.links.push(link(foe, X)); g.turn(g.load());
  assert.equal(taskOf(g, 'own').mark, undefined);
  // the map is behind, and the link was there: whether the portal is grey or the enemy's
  for (const faction of ['enl', 'neu']) {
    const h = game({ portals: [A, B, { ...foe, faction, resoCount: 0 }, X, Y], links: [link(foe, X)], shapes: [line(foe, A), line(foe, B), line(A, B)] });
    press(h, taskOf(h, 'own')); h.turn(h.load());
    assert.equal(taskOf(h, 'own').mark, 'hand', faction);
  }
});

test('a link of the enemy on a portal that is ours by a later word is no more', () => {
  const g = game({ shapes: [line(X, B), line(A, B)], links: [link(X, Y), link(at('S', -5, 9, 'enl'), at('T', 5, 9, 'enl'))] });
  assert.ok(g.now.onMap(linkKey(X, Y)));
  Object.assign(g.land.get(key(X)), { faction: 'res' });
  g.turn(g.load({ links: g.links.slice(1), truncated: { links: true } }));
  assert.deepEqual([g.now.onMap(linkKey(X, Y)), g.now.hurdles.length], [false, 1]);
});

test('«Снесут другие»: the throw says what it waits for, the fields are counted as before', () => {
  const g = game(), e = throwTo(g, A, B), before = g.now.total.fields;
  assert.ok(!throwWords(e, g.now, false).bad);
  const said = planSteps({ ...g.input, ...setRaze(g.input, g.now.hurdles, null) }), first = said.throws.find((x) => x.id === e.id);
  assert.deepEqual([throwWords(first, said, false).bad, said.total.fields, said.total.bad.length], [true, before, 0]);
  assert.match(throwWords(first, said, false).sub, /^Ждём, пока другие снимут линк «[XY]» – «[XY]»$/);
  assert.equal(heldUp(said, said.steps), said.steps.filter((s) => s.todo.some((x) => [linkKey(A, B), linkKey(C, B)].includes(x.id) && said.waits.has(x.id))).length);
  assert.ok(heldUp(said, said.steps) > 0 && heldUp(g.now, g.steps()) === 0);
  assert.match(lostText(1), /^1 поле на этом шаге не образуется: /);
});

test('an old word that a portal is the enemy\'s takes no mark away, however fresh the word of the other end', () => {
  const g = game({ portals: [A, { ...B, faction: 'enl' }, C], links: [] });
  const e = throwTo(g, A, B);
  // another tab: B taken, the link thrown and seen on its map
  g.disk.set('done', [e.id]); g.clock += 60_000; g.walk.sync(++g.clock); g.turn();
  assert.ok(g.walk.thrown.has(e.id));
  const near = { w: A.lng - 0.001, e: A.lng + 0.001, s: A.lat - 0.001, n: A.lat + 0.001 };
  g.turn(g.load({ bbox: near, portals: [{ ...A }], truncated: { links: true } }));
  assert.ok(g.walk.thrown.has(e.id));
  // both are the enemy's: one word fresh enough is enough
  const both = game({ portals: [{ ...A, faction: 'enl' }, { ...B, faction: 'enl' }, C], links: [] });
  both.disk.set('done', [e.id]); both.clock += 60_000; both.walk.sync(++both.clock); both.turn();
  assert.ok(both.walk.thrown.has(e.id));
  both.turn(both.load({ bbox: near, portals: [{ ...A, faction: 'enl' }], truncated: { links: true } }));
  assert.ok(!both.walk.thrown.has(e.id));
  // a fresh word of B itself does
  g.turn(g.load({ links: [], truncated: { links: true } }));
  assert.ok(!g.walk.thrown.has(e.id));
});

test('what is against a mark is as old as the word of that very thing', () => {
  const id = linkKey(A, B), T = 1000, late = T + 10, early = T - 10;
  // the link told of by COMM at T; then all that is known at once → whether its mark stays
  function stays({ faction = 'res', links = [], seen = 0, heard }) {
    const walk = createWalk({ load: () => [], save: () => {}, team: () => 'res' });
    walk.start('a', [line(A, B)], 1);
    walk.seeComm([{ kind: 'link_create', time: T, faction: 'res', portals: [A, B] }]);
    assert.ok(walk.thrown.has(id));
    walk.know({ portals: [A, B].map((p) => ({ ...p, faction })), corners: [], links, fields: [], seenAt: () => seen }, (k) => heard[k === key(A) ? 0 : 1]);
    return walk.thrown.has(id);
  }
  // both ends are the enemy's: one word later than the throw is enough, whichever it is
  const both = (...heard) => stays({ faction: 'enl', heard });
  assert.deepEqual([both(early, early), both(early, late), both(late, early), both(late, late)], [true, false, false, false]);
  // the enemy's link in its place: when it was seen, not when its portals were heard of
  const alien = (seen, ...heard) => stays({ links: [link(A, B)], seen, heard });
  assert.deepEqual([alien(early, late, late), alien(late, early, early), alien(late, late, late)], [true, false, false]);
  // known by a field on it alone: by its portals
  assert.deepEqual([alien(0, early, early), alien(0, early, late), alien(0, late, early)], [true, false, false]);
});

test('a list written over by an older version gets back what the player has marked, and nothing else', () => {
  const g = game({ links: [], shapes: [line(A, B), line(C, B), line(A, C)] }), [e, f] = [throwTo(g, A, B), throwTo(g, C, B)];
  g.press({ e }); g.turn();
  g.disk.set('done', [f.id]); g.walk.sync(++g.clock); g.turn(); // it has seen the other on the map
  assert.deepEqual([[...g.walk.thrown].sort(), g.disk.get('done')], [[e.id, f.id].sort(), [f.id]]); // reading writes nothing
  assert.deepEqual([...thrownOf(g.disk.get('done'), g.walk.tasks)].sort(), [e.id, f.id].sort());
  const h = throwTo(g, A, C);
  g.press({ e: h }); // the next mark does, over what the other has written
  assert.deepEqual([...g.disk.get('done')].sort(), [e.id, f.id, h.id].sort());
  g.press({ e: h });
  // reset there: what the player said is said still, what the map has shown goes until it shows it again
  g.disk.set('done', []); g.walk.sync(++g.clock);
  assert.deepEqual([...g.walk.thrown], [e.id]);
  g.press({ e }); g.walk.sync(++g.clock);
  assert.deepEqual([[...g.walk.thrown], g.disk.get('done')], [[], []]);
  g.press({ e }); g.disk.set('done', []); g.reopen(); g.turn(); // and on the next opening
  assert.ok(g.walk.thrown.has(e.id));
});

test('what a tab has seen before the word given in another doesn\'t bear it out', () => {
  const g = game({ links: [link(A, B, 'res')] }), id = linkKey(A, B); // seen standing; it has fallen since, and is thrown again
  g.disk.set('done', [id]); g.disk.set('tasks', { [id]: [g.clock += 1000, 'hand'] }); g.walk.sync(++g.clock); g.turn();
  assert.equal(g.walk.tasks.get(id)?.state, 'hand');
  g.turn(g.load());
  assert.equal(g.walk.tasks.get(id), undefined);
});

test('marks by hand stay while the map hasn\'t shown the throw, the others go', () => {
  const g = game({ links: [] }), [e, f] = [throwTo(g, A, B), throwTo(g, C, B)];
  g.throw(f); g.turn(g.load());
  g.press({ e }); g.links = []; g.clock += 60_000; g.turn(g.load());
  assert.deepEqual([...g.walk.thrown], [e.id]);
});

test('to another plan and back: the load from before takes no mark of a later throw away', () => {
  const kept = new Map(), save = (id, ids) => kept.set(id, ids);
  const walk = createWalk({ load: (id) => kept.get(id) ?? [], save, team: () => 'res' }), shapes = [line(A, B), line(C, B)], other = [line(A, C)];
  const old = { observedAt: 100, bbox: { w: 37, s: 55, e: 39, n: 57 }, lod: { min_link_length_m: 0 }, truncated: {}, portals: [A, B, C], corners: [], links: [], fields: [] };
  walk.start('a', shapes, 50); walk.seeMap(old);
  walk.seeComm([{ kind: 'link_create', time: 200, faction: 'res', portals: [A, B] }]);
  assert.ok(walk.thrown.has(linkKey(A, B)));
  for (const [id, list] of [['b', other], ['a', shapes]]) { walk.stop(); walk.start(id, list, 300); walk.seeMap(old); }
  assert.ok(walk.thrown.has(linkKey(A, B)));
});

test('«Взять ключи» done, a virus put in and taken back: still done, but not after a reset', () => {
  for (const reset of [false, true]) {
    const Q = at('Q', 8, 12), shapes = [line(A, B), line(C, B)];
    const g = createGame({ portals: [A, B, C, Q], links: [link(A, Q, 'res')], shapes, keys: new Map([['A', 1], ['B', 0], ['C', 1]]) });
    g.stock(); g.turn(g.load());
    const t = taskOf(g, 'keys'), s = g.steps().find((x) => x.tasks.includes(t)), e = throwTo(g, A, B);
    assert.equal(t.count, 2);
    g.act(s, t); press(g, t); g.stock(); g.turn();
    assert.equal(taskOf(g, 'keys').mark, 'map');
    g.throw(e); g.press({ e }); g.turn(g.load()); g.stock(); g.turn();
    assert.equal(taskOf(g, 'keys').mark, 'map');
    const way = flip(g.input, g.now, g.load(), strays(g.now, g.step())[0], g.now.plan.portals.find((p) => p.key === key(A))), place = g.walk.place;
    g.setRoute(way.change.route, way.change.shapes); g.walk.accept(); g.turn();
    assert.equal(taskOf(g, 'keys').mark, undefined); // the link that falls with A is thrown again
    if (reset) g.walk.reset();
    g.setRoute(null, shapes); g.walk.accept(); g.walk.reopen(place); g.turn();
    assert.equal(g.steps().flatMap((x) => x.tasks).find((x) => x.kind === 'keys')?.mark, reset ? undefined : 'map');
  }
});

test('one link thrown twice takes two keys, one told of twice only one', () => {
  const g = game({ links: [] }), e = throwTo(g, A, B), ends = [g.land.get(key(A)), g.land.get(key(B))];
  const comm = (kind) => { g.walk.seeComm([{ kind, time: ++g.clock, faction: 'res', portals: ends.map((p) => ({ ...p })) }]); return g.walk.spent().map(([name]) => name); };
  const first = comm('link_create');
  assert.deepEqual([first.length, comm('link_create'), comm('link_destroy')], [1, [], []]);
  const [again] = comm('link_create');
  assert.ok(again && again !== first[0]);
  // told by COMM, late on the map and then there: the same throw, not another
  const late = game({ links: [] });
  late.walk.seeComm([{ kind: 'link_create', time: ++late.clock, faction: 'res', portals: [A, B] }]);
  const [[told]] = late.walk.spent();
  late.clock += 60_000; late.walk.seeMap(late.load());
  assert.ok(!late.walk.thrown.has(e.id));
  late.links.push(link(A, B, 'res')); late.walk.seeMap(late.load());
  assert.deepEqual([late.walk.thrown.has(e.id), late.walk.spent().map(([name]) => name)], [true, [told]]);
  // taken back by the player it is the very throw that was counted
  const h = game({ links: [] }), said = throwTo(h, A, B);
  h.walk.press({ e: said, at: ++h.clock });
  const [[name]] = h.walk.spent();
  assert.equal(h.walk.press({ e: said, at: ++h.clock }).taken, name);
  h.walk.press({ e: said, at: ++h.clock }); h.walk.spent();
  assert.equal(h.walk.answer(said.id, false, ++h.clock), name);
});

test('«Взять ключи» marked, a link turned and turned back: still marked', () => {
  const hub = at('H', -3, 5), shapes = [line(A, hub), line(B, hub), line(hub, C)];
  for (const loaded of [false, true]) {
    const g = createGame({ portals: [A, B, C, hub], shapes, keys: new Map([['C', 1]]) });
    g.stock(); g.turn(g.load());
    const t = taskOf(g, 'keys'), s = g.steps().find((x) => x.tasks.includes(t));
    g.act(s, t); press(g, t);
    if (loaded) g.stock();
    g.turn();
    const e = throwTo(g, hub, C), step = g.steps().find((x) => x.todo.includes(e)), way = throwBack(g.input, g.now, step, e);
    g.setRoute(way.change.route, way.change.shapes); g.walk.accept(); g.turn();
    assert.ok(!taskOf(g, 'keys').mark);
    g.setRoute(null, shapes); g.walk.accept(); g.turn();
    assert.equal(taskOf(g, 'keys').mark, loaded ? 'map' : 'hand');
  }
});

// ---- another faction's link in the place of a throw ----
const LATE = 31_000, foes = (g, ...pairs) => { g.links = pairs.map(([a, b]) => ({ ...link(a, b), id: linkKey(a, b) })); };
const lagging = (over = {}) => game({ portals: [A, B, C, X, Y], shapes: [line(A, B)], links: [link(A, B)], ...over });

test('the player\'s mark over a link of the enemy that stood there: the map is behind, then the throw is asked about', () => {
  for (const comm of [false, true]) {
    const g = lagging(), id = linkKey(A, B);
    g.press({ e: throwTo(g, A, B) }); g.turn();
    assert.ok(g.steps().every((s) => s.done), 'the last throw: the plan is built');
    if (comm) g.walk.seeComm([{ kind: 'link_create', time: ++g.clock, faction: 'res', portals: [A, B] }]);
    const holds = (said) => { g.turn(g.load({ truncated: { links: comm } })); // cut or whole, the link is in it
      assert.ok(g.walk.thrown.has(id) && g.steps().every((s) => s.done), said); };
    holds('the first load after it'); assert.equal(g.walk.question(), null);
    g.reopen(); g.turn(); holds('the page reloaded'); assert.equal(g.walk.question(), null);
    g.clock += LATE; holds('30 s'); g.clock += LATE; holds('asked about');
    assert.equal(g.walk.question(), id);
    if (comm) { g.walk.answer(id, true, ++g.clock); g.clock += LATE; holds('it stands, says the player'); assert.equal(g.walk.question(), null); }
    else { g.walk.answer(id, false, ++g.clock); g.turn(g.load()); assert.deepEqual([g.walk.thrown.size, g.steps().every((s) => s.done)], [0, false]); continue; }
    // the map has it at last
    g.links = [{ ...link(A, B, 'res'), id }]; holds('ours');
    assert.equal(g.walk.tasks.size, 0);
  }
});

test('a link of the enemy that has come after the player\'s mark takes it away at once, by the map or by COMM', () => {
  const id = linkKey(A, B), foe = (time) => ({ kind: 'link_create', time, faction: 'enl', portals: [A, B] });
  // there was none
  const fresh = lagging({ links: [] });
  fresh.press({ e: throwTo(fresh, A, B) }); fresh.turn(fresh.load()); foes(fresh, [A, B]); fresh.turn(fresh.load());
  assert.equal(fresh.walk.thrown.has(id), false);
  // it was there, the map has shown it gone, another stands
  const again = lagging();
  again.press({ e: throwTo(again, A, B) }); again.turn(again.load()); foes(again); again.turn(again.load());
  assert.ok(again.walk.thrown.has(id));
  again.reopen(); again.turn(); foes(again, [A, B]); again.turn(again.load());
  assert.equal(again.walk.thrown.has(id), false);
  // a load of a part, or without the short links, doesn't show it gone
  const part = lagging();
  part.press({ e: throwTo(part, A, B) }); foes(part); part.turn(part.load({ bbox: { w: 38, s: 56, e: 39, n: 57 } })); part.turn(part.load({ truncated: { links: true } }));
  foes(part, [A, B]); part.turn(part.load());
  assert.ok(part.walk.thrown.has(id));
  // COMM: thrown after the mark, and one of before it
  for (const [ms, stays] of [[5, false], [-5, true]]) {
    const g = lagging({ clock: 2_000_000 });
    g.clock += 100; g.press({ e: throwTo(g, A, B) }); g.turn(g.load());
    const { at } = g.walk.tasks.get(id);
    g.walk.seeComm([foe(at + ms)]);
    assert.equal(g.walk.thrown.has(id), stays);
  }
});
