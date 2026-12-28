// What is new for «Небо»: what has come since the first look, what makes a known thing new again, and how that is kept
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAsk, createSkyMarks, plainOf, SKY_KEY } from '../src/plugins/sky-ask.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { readPlan, revOf, writePlan } from '../src/plugins/plan-format.js';
import { cleanRecipe, seenOf } from '../src/plugins/plan-recipe.js';
import { compareVersions } from '../src/plugins/plan-merge.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { createStorage } from './fixtures/storage.js';
import { createBus } from './fixtures/tabs.js';
import { randomWar, rng } from './fixtures/random-plans.js';
import { at, portalAt } from './fixtures/districts.js';

const MIN = 60_000, DAY = 86_400_000, T0 = 1_800_000_000_000;
const enemy = (id, x, y) => portalAt(id, x, y, { faction: 'enl' });
// a plan of three throws, two links of the other faction across, both from one portal
const A = portalAt('A', 0, 0), B = portalAt('B', 1000, 0), C = portalAt('C', 500, 900), E = enemy('E', 500, -300), F = enemy('F', 480, 400), G = enemy('G', 200, 420), H = enemy('H', 760, 300), K = enemy('K', 1200, 420);
const link = (a, b, faction = 'enl') => ({ id: a.id + b.id, a, b, faction });

// the server's clock and the device's are `skew` apart
function app({ links = [link(E, F)], tab = createStorage().openTab(), skew = 0, bus = createBus(), id = 'p', portals = [] } = {}) {
  const it = { time: T0, links, thrown: [], route: null, faction: 'res', since: new Map(), shapes: [{ type: 'polygon', color: '#a24ac3', latLngs: [A, B, C].map(({ lat, lng }) => ({ lat, lng })) }], land: new Map([A, B, C, E, F, G, H, K, ...portals].map((p) => [coordKey(p), { ...p }])), whole: true, id };
  it.store = createSkyMarks({ storage: tab.storage, bus, now: () => it.time });
  it.ask = createAsk({ store: it.store, clock: () => it.time });
  const real = () => it.time + skew; // as the server has it
  it.count = () => {
    for (const l of it.links) if (!it.since.has(linkKey(l.a, l.b))) it.since.set(linkKey(l.a, l.b), it.time);
    for (const key of [...it.since.keys()]) if (!it.links.some((l) => linkKey(l.a, l.b) === key)) it.since.delete(key);
    const data = { portals: [...it.land.values()], corners: [], links: it.links, fields: it.fields ?? [], names: new Map(), wholes: new Map(), sinces: new Map(it.since) };
    const input = { shapes: it.shapes, route: it.route, thrown: it.thrown, faction: it.faction, data, kept: it.ask.kept(it.id), advise: true };
    it.input = input;
    return it.now = planSteps(input);
  };
  // a load of the map, ms after the last thing
  it.load = (ms = 30_000) => { it.time += ms; const now = it.count(); return it.ask.update({ id: it.id, now, data: it.input.data, at: it.time, whole: it.whole, seen: it.seen ?? null }); };
  it.event = (kind, ...portals) => it.ask.hear([{ kind, time: real(), portals, faction: 'enl' }]);
  it.of = (a, b) => it.now.hurdles.find((h) => h.id === linkKey(a, b));
  it.open = () => it.now.hurdles.filter(it.ask.isNew).map((h) => h.ends.map((p) => p.id).join('')).sort();
  it.raze = (h, p) => { it.route = setRaze(it.input, [h], p).route; };
  it.reload = () => { it.ask = createAsk({ store: it.store, clock: () => it.time }); it.since = new Map(); };
  it.told = (kind, ago, ...portals) => it.ask.hear([{ kind, time: real() - ago, portals, faction: 'enl' }]);
  it.event('capture', C); // there is always something in COMM
  it.load();
  return it;
}

test('what is there at the first look is known; a link that comes is new, alone, whatever it does to the advice about the others', () => {
  let changed = 0;
  for (let seed = 1; changed < 25; seed++) {
    const r = rng(seed), war = randomWar(r), { data } = war.input;
    if (data.links.filter((l) => l.faction === 'enl').length < 4) continue;
    const more = data.links.filter((l) => l.faction === 'enl').at(-1), before = { ...war.input, advise: true, data: { ...data, fields: [], links: data.links.filter((l) => l !== more) } };
    const was = planSteps(before), ask = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) });
    ask.hear([{ kind: 'capture', time: 5, portals: [] }]);
    const see = (now, input, time) => ask.update({ id: 'a', now, data: input.data, at: time });
    see(was, before, T0);
    assert.equal(ask.count(was), 0);
    const after = { ...before, data: { ...before.data, links: data.links } }, now = planSteps(after), fresh = now.hurdles.filter((h) => !was.hurdles.some((x) => x.id === h.id));
    see(now, after, T0 + MIN);
    if (fresh.length !== 1) continue;
    const adviceOf = (h) => h.portal?.key ?? h.advice?.key;
    assert.deepEqual(now.hurdles.filter(ask.isNew).filter((h) => h !== fresh[0]), [], `seed ${seed}`);
    assert.equal(ask.isNew(fresh[0]), !(fresh[0].mine && fresh[0].portal), `seed ${seed}`);
    assert.equal(ask.why(fresh[0]), null);
    changed += now.hurdles.some((h) => h !== fresh[0] && adviceOf(h) !== adviceOf(was.hurdles.find((x) => x.id === h.id)));
  }
});

test('till all of the place has been seen nothing is new, but what COMM tells was thrown since the look began', () => {
  const it = app({ links: [] });
  it.id = 'q'; it.whole = false; it.load();
  it.links = [link(E, F)]; it.load();
  assert.deepEqual(it.open(), [], 'a piece of the map more');
  it.time += MIN; it.event('link_create', G, H); it.links = [link(E, F), link(G, H)]; it.load();
  assert.deepEqual(it.open(), ['GH']);
  it.whole = true; it.load();
  it.links = [...it.links, link(E, K)]; it.load();
  assert.deepEqual(it.open(), ['EK', 'GH']);
  // the look was over before the page was loaded anew
  it.reload(); it.whole = false; it.load(); it.links = [...it.links, link(F, enemy('X', 500, -500))]; it.whole = true; it.load();
  assert.deepEqual(it.open(), ['EK', 'FX', 'GH']);
});

test('the plan is changed: what it comes across by that is not new, what comes after it is', () => {
  const it = app({ links: [link(G, H)] }), line = (a, b) => ({ type: 'polyline', color: '#a24ac3', latLngs: [a, b].map(({ lat, lng }) => ({ lat, lng })) });
  it.links = [link(G, H), link(E, K)]; it.load(); it.ask.accept(it.now.hurdles, it.time);
  const P = portalAt('P', 900, -250), Q = portalAt('Q', 900, 450), N = enemy('N', 1000, 100), M = enemy('M', 700, 90);
  it.links = [...it.links, link(N, M)]; it.load(); it.ask.accept(it.now.hurdles, it.time);
  it.shapes = [...it.shapes, line(P, Q)]; it.load();
  assert.ok(it.of(N, M)?.over.length); assert.deepEqual(it.open(), []);
  it.links = [...it.links, link(E, F)]; it.load();
  assert.deepEqual(it.open(), ['EF']);
  // what is new stays so with the next change
  it.shapes = it.shapes.slice(0, 1); it.load();
  assert.deepEqual(it.open(), ['EF']);
});

test('a field is no news besides a link of its own; with none of them in the way it is', () => {
  const U = enemy('U', -300, -200), V = enemy('V', 300, -200), W = enemy('W', 0, 400), it = app({ links: [], portals: [U, V, W] }), corners = (a, b, c) => ({ id: 'f', faction: 'enl', v: [a, b, c] });
  it.fields = [corners(U, V, W)]; it.load();
  assert.ok(it.now.hurdles.some((h) => h.field) && it.now.hurdles.some((h) => !h.field));
  assert.ok(it.open().every((ends) => ends.length === 2) && it.open().length, it.open().join());
  assert.ok(plainOf(it.now.hurdles).every((h) => !h.field));
  it.fields = []; it.load(); assert.deepEqual(it.open(), []);
  it.fields = [corners(enemy('X', -3000, -2000), enemy('Y', 4000, -2000), enemy('Z', 500, 5000))]; it.load();
  assert.deepEqual([it.now.hurdles.length, it.open().length, plainOf(it.now.hurdles).length], [1, 1, 1], 'all of the plan is under it');
});

test('«Понятно» leaves the plan and its version as they are: a new one from the chat is a new one', () => {
  const it = app(), plan = { id: 'pabcdef01', type: 'own', name: 'Центр', note: '', area: null, shapes: it.shapes, route: null, updated: T0, past: [] };
  const rev = revOf(plan), text = writePlan(plan);
  it.ask.accept(it.now.hurdles, it.time); it.load();
  assert.deepEqual(it.open(), []);
  const mine = { ...plan, shapes: it.shapes, route: it.route };
  assert.equal(revOf(mine), rev);
  assert.equal(writePlan(mine), text);
  // the other one goes on from this one
  const next = readPlan(writePlan({ ...plan, note: 'новое', past: [rev], updated: T0 + 1 })).plan;
  assert.equal(compareVersions(mine, next), 'newer');
  // an answer that is in the plan makes it a version of one's own
  it.raze(it.of(E, F), null);
  assert.notEqual(revOf({ ...plan, route: it.route }), rev);
});

// ---- when a known one is new again ----
test('more of the plan\'s throws in its way, or another portal advised: nothing new', () => {
  const it = app({ links: [link(G, K)] });
  it.thrown = [linkKey(B, C)]; it.load(); // across C – A and B – C, the second thrown
  assert.equal(it.of(G, K).over.length, 1);
  it.thrown = []; it.load();
  assert.deepEqual([it.of(G, K).over.length, it.open()], [2, []]);
});

for (const skew of [0, 3 * MIN, -3 * MIN]) {
  const say = `the clock of the device ${skew / MIN} min behind`;
  const understood = (more) => { const it = app({ skew, ...more }); it.ask.accept(it.now.hurdles, it.time); it.load(); assert.deepEqual(it.open(), []); return it; };
  const gone = (it, l) => { it.links = it.links.filter((x) => x !== l); };

  test(`COMM tells the link was made anew, and the map has it: open; an old event, or none of the link itself: not (${say})`, () => {
    const it = understood(), [l] = it.links;
    // when it was thrown, the first word of it, is no news
    it.event('link_create', E, F);
    assert.equal(it.load(), false);
    assert.deepEqual(it.open(), []);
    it.event('link_create', E, F);
    assert.equal(it.load(), true);
    assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'made']);
    it.ask.accept(it.now.hurdles, it.time); it.load();
    // a page of old events, or events of others
    it.ask.hear([{ kind: 'link_create', time: T0 + skew - 60 * MIN, portals: [E, F] }]); it.event('link_create', G, H); it.event('capture', E);
    it.load();
    assert.deepEqual(it.open(), []);
    // told of, but the map doesn't show it: there is nothing to ask about
    gone(it, l); it.load(); it.event('link_create', E, F); it.load(10_000);
    assert.deepEqual(it.open(), []);
    it.links = [l]; it.load();
    assert.deepEqual(it.open(), ['EF']);
  });
  test(`the first word COMM has of a link: news only if it was gone since the answer (${say})`, () => {
    // the throw that was answered about, told of late: the map has moved there, or COMM is behind the map
    for (const ago of [20 * MIN, 0]) {
      const it = understood();
      it.told('link_create', ago, E, F); it.load();
      assert.deepEqual(it.open(), []);
      // whatever else is heard, and a page read once more
      it.told('link_create', 0, G, H); it.told('link_create', ago + 30_000, E, F); it.load();
      assert.deepEqual(it.open(), []);
      // the next one is
      it.time += MIN; it.event('link_create', E, F); it.load();
      assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'made']);
    }
    // thrown twice before the answer: the first page has the fall between them too
    const twice = understood();
    twice.ask.hear([{ kind: 'link_destroy', time: twice.time + skew - 40 * MIN, portals: [E, F] }, { kind: 'link_create', time: twice.time + skew - 20 * MIN, portals: [E, F] }]); twice.load();
    assert.deepEqual(twice.open(), []);
    const lately = understood();
    lately.ask.hear([{ kind: 'link_destroy', time: lately.time + skew - 2 * MIN, portals: [E, F] }, { kind: 'link_create', time: lately.time + skew - MIN, portals: [E, F] }]); lately.load();
    assert.deepEqual(lately.open(), [], 'both just before the answer');
    // COMM has seen it fall since: by itself, or with a portal
    for (const fall of [['link_destroy', E, F], ['neutralize', E], ['capture', F]]) {
      const it = understood();
      it.time += 10 * MIN; it.event(...fall); it.time += MIN; it.event('link_create', E, F); it.load();
      assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'made'], fall[0]);
    }
    // the map has: it was away for a minute, and COMM comes after it is back, or before
    for (const late of [true, false]) {
      const it = understood(), [l] = it.links;
      gone(it, l); it.load();
      if (!late) it.event('link_create', E, F);
      it.links = [l]; it.load();
      if (late) { assert.deepEqual(it.open(), []); it.reload(); it.load(); it.event('link_create', E, F); it.load(); }
      assert.deepEqual(it.open(), ['EF']);
    }
  });
  test(`the throw COMM knew of has ended and the map has a new one before COMM: answered at once, its time is no news (${say})`, () => {
    const it = app({ skew }), [l] = it.links;
    it.event('link_create', E, F); it.load();
    gone(it, l); it.load(); it.links = [l]; it.load();
    it.ask.accept(it.now.hurdles, it.time);
    it.told('link_create', 20_000, E, F); it.load();
    assert.deepEqual(it.open(), []);
    it.event('link_create', E, F); it.load();
    assert.deepEqual(it.open(), ['EF']);
  });
  test(`COMM tells of the fall and of the new throw before the map: the time known is that of the new one (${say})`, () => {
    const it = app({ skew }), [l] = it.links;
    it.event('link_create', E, F); it.load();
    it.event('link_destroy', E, F); it.time += 1000; it.event('link_create', E, F);
    gone(it, l); it.load(); it.links = [l]; it.load();
    it.ask.accept(it.now.hurdles, it.time); it.load();
    assert.deepEqual(it.open(), []);
    it.event('link_create', E, F); it.load();
    assert.deepEqual(it.open(), ['EF']);
  });
  test(`COMM comes before the first count, or after a reload (${say})`, () => {
    const it = understood();
    it.reload(); it.told('link_create', 20 * MIN, E, F); it.event('capture', C); it.load();
    assert.deepEqual(it.open(), [], 'not told of before');
    it.reload(); it.told('link_create', 20 * MIN + 30_000, E, F); it.load();
    assert.deepEqual(it.open(), [], 'the same');
    it.reload(); it.event('link_create', E, F); it.load();
    assert.deepEqual(it.open(), ['EF'], 'thrown anew while the page was closed');
  });
  test(`away from the map for less than ten minutes: not; for longer: open (${say})`, () => {
    const it = understood(), [l] = it.links;
    gone(it, l); it.load(); it.load(8 * MIN);
    it.links = [l]; it.load();
    assert.deepEqual(it.open(), []);
    gone(it, l); it.load(); it.load(10 * MIN);
    it.links = [l]; it.load();
    assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'back']);
  });
  test(`away, and the page closed meanwhile (${say})`, () => {
    const it = understood(), [l] = it.links;
    gone(it, l); it.load();
    it.reload(); it.load(5 * MIN); it.links = [l]; it.load();
    assert.deepEqual(it.open(), []);
    gone(it, l); it.load(); it.reload(); it.load(15 * MIN); it.links = [l]; it.load();
    assert.deepEqual(it.open(), ['EF']);
  });
}

test('throws made one after another change the advice and ask nothing', () => {
  let turned = 0;
  for (let seed = 1; seed < 160; seed++) {
    const war = randomWar(rng(seed)), input = { ...war.input, advise: true, thrown: [] }, ask = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) });
    let now = planSteps(input), time = T0;
    const see = () => ask.update({ id: 'a', now, data: input.data, at: time += MIN });
    see(); ask.accept(now.hurdles, time); see();
    const advice = new Map(now.hurdles.map((h) => [h.id, h.portal?.key]));
    for (const e of now.throws.slice(0, 5)) {
      input.thrown = [...input.thrown, e.id]; now = planSteps(input); see();
      turned += now.hurdles.some((h) => advice.get(h.id) !== h.portal?.key);
      assert.equal(ask.count(now), 0, `seed ${seed}`);
    }
  }
  assert.ok(turned > 10, 'the advice did change');
});

test('a decision about a new one at «Земля» takes the mark away; only the thing itself makes it new again', () => {
  const it = app(), [l] = it.links;
  it.links = [l, link(G, H)]; it.load();
  assert.deepEqual(it.open(), ['GH']);
  it.raze(it.of(G, H), null); it.load();
  assert.deepEqual(it.open(), []);
  it.route = null; it.load();
  assert.deepEqual(it.open(), [], '«Отменить»: it is known all the same');
  it.raze(it.of(G, H), null); it.load();
  it.event('link_create', G, H); it.load();
  assert.deepEqual(it.open(), [], 'when it was thrown');
  it.event('link_create', G, H); it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(G, H))], [['GH'], 'made']);
  it.ask.accept([it.of(G, H)], it.time); it.load();
  assert.deepEqual(it.open(), []);
  it.links = [l]; it.load(); it.load(11 * MIN); it.links = [l, link(G, H)]; it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(G, H))], [['GH'], 'back']);
});

test('«Оставить» about a link of the player\'s own holds till the thing itself changes, and is no part of the plan; «Понятно» is not it', () => {
  const S = portalAt('S', 300, 1000), T = portalAt('T', 320, 200), l = link(S, T, 'res');
  const leave = (it) => { it.ask.accept([it.of(S, T)], it.time, { leave: true }); it.load(); };
  const kept = () => { const it = app({ links: [l], portals: [S, T] }), rev = revOf(it); it.told('link_create', MIN, S, T); it.load(); assert.deepEqual([it.open(), it.ask.isKept(it.of(S, T))], [[], false]); leave(it); assert.equal(revOf(it), rev); assert.ok(it.ask.isKept(it.of(S, T))); return it; };
  const opens = (it, why) => { assert.deepEqual([it.open(), it.ask.why(it.of(S, T)), it.ask.isKept(it.of(S, T)), it.ask.kept('p')], [['ST'], why, false, []]); it.ask.accept([it.of(S, T)], it.time); it.load(); assert.deepEqual([it.open(), it.ask.isKept(it.of(S, T))], [[], false], 'seen, and still to be decided about'); };
  let it = kept(); it.reload(); it.load(); assert.ok(it.ask.isKept(it.of(S, T)), 'after a reload');
  it.event('link_create', S, T); it.load(); opens(it, 'made');
  it = kept(); it.links = []; it.load(); it.load(11 * MIN); it.links = [l]; it.load(); opens(it, 'back');
  it = kept(); it.shapes = [...it.shapes, { type: 'polyline', color: '#a24ac3', latLngs: [G, H].map(({ lat, lng }) => ({ lat, lng })) }]; it.load(); assert.ok(it.ask.isKept(it.of(S, T)), 'across of one more throw');
  // a virus is picked, and it is left after all: the word comes before the edit
  it = kept(); it.raze(it.of(S, T), it.of(S, T).ends[0]); it.load(); assert.equal(it.ask.isKept(it.of(S, T)), false);
  it.reload(); it.load(); leave(it); assert.deepEqual(it.open(), []);
  it.raze(it.of(S, T), undefined); it.load(); assert.ok(it.ask.isKept(it.of(S, T)));
  // one of the other faction can't be left so
  it = app(); it.ask.accept(it.now.hurdles, it.time, { leave: true }); assert.deepEqual(it.ask.kept('p'), []);
});

test('new, away and back: as new as it was', () => {
  const it = app({ links: [] });
  it.links = [link(E, F)]; it.load(); assert.deepEqual(it.open(), ['EF']);
  it.links = []; it.load(); it.load(2 * MIN); it.links = [link(E, F)]; it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], null]);
});

test('nothing was heard of COMM at the first look: its first page is of what was before, the next event is news', () => {
  const tab = createStorage().openTab(), it = app({ tab });
  it.ask = createAsk({ store: it.store }); it.load();
  it.ask.accept(it.now.hurdles, it.time);
  it.ask.hear([{ kind: 'link_create', time: it.time - 5 * MIN, portals: [E, F] }, { kind: 'capture', time: it.time - MIN, portals: [C] }]);
  it.load();
  assert.deepEqual(it.open(), []);
  it.event('link_create', E, F); it.load();
  assert.deepEqual(it.open(), ['EF']);
});

// ---- the storage ----
test('two tabs take the marks off different ones: both are kept; so it is after a reload', () => {
  const disk = createStorage(), one = app({ tab: disk.openTab(), links: [] }), two = app({ tab: disk.openTab(), links: [] });
  for (const it of [one, two]) { it.links = [link(E, F), link(G, H)]; it.load(); assert.equal(it.open().length, 2); }
  one.ask.accept([one.of(E, F)], one.time); two.ask.accept([two.of(G, H)], two.time);
  assert.equal(Object.keys(disk.json(SKY_KEY).p.marks).length, 2);
  assert.equal(one.ask.sync(), true); assert.equal(one.ask.sync(), false); two.ask.sync();
  assert.deepEqual([one.open(), two.open()], [[], []]);
  one.reload(); one.load();
  assert.deepEqual(one.open(), []);
  // the other plan is another matter
  one.id = 'q'; one.load(); one.links = [...one.links, link(E, K)]; one.load();
  assert.deepEqual(one.open(), ['EK']);
});

test('what can\'t be read is thrown away, the rest is used', () => {
  const good = [T0, 0, 1, 2, T0, 'enl', null], id = linkKey(E, F), but = (i, v) => good.map((x, k) => (k === i ? v : x));
  const load = (text) => { const tab = createStorage().openTab(); tab.storage.setItem(SKY_KEY, text); return app({ tab }); };
  assert.deepEqual(load(JSON.stringify({ p: { marks: { [id]: good } } })).open(), ['EF'], 'a mark as it should be');
  const bad = [[], [1], good.slice(0, 6), [...good, 1], but(0, -1), but(0, '1'), but(1, null), but(2, 'x'), but(3, 3), but(3, null), but(4, -1), but(5, null), but(5, 7), but(6, 7), [T0, 0, 1, null, [], 0, T0, 'enl', null]];
  for (const text of ['{', 'null', '[]', '7', JSON.stringify({ p: 1 }), JSON.stringify({ p: { marks: [good] } }), JSON.stringify({ p: { marks: { [id]: 'x' } } }), ...[null, 7, '', 'x'.repeat(90), ['a']].map((base) => JSON.stringify({ p: { base, marks: {} } })), ...bad.map((m) => JSON.stringify({ p: { marks: { [id]: m } } }))]) {
    const it = load(text);
    assert.deepEqual(it.open(), [], text);
    it.links = [...it.links, link(G, H)]; it.load(); it.reload(); it.load();
    assert.deepEqual(it.open(), ['GH'], text);
  }
  const tab = createStorage().openTab();
  tab.storage.setItem(SKY_KEY, JSON.stringify({ p: { marks: { [id]: good, bad: 5 } } }));
  assert.equal(createSkyMarks({ storage: tab.storage, bus: createBus() }).get('p').size, 1);
});

test('why a known one is new again is known after a reload, whatever was decided about it, till «Понятно»', () => {
  const S = portalAt('S', 300, 1000), T = portalAt('T', 320, 200);
  const does = {
    side: (it) => { it.links = [link(E, F, 'res')]; it.load(); },
    made: (it) => { it.event('link_create', E, F); it.load(); },
    back: (it) => { const { links } = it; it.links = []; it.load(); it.load(11 * MIN); it.links = links; it.load(); },
  };
  for (const [why, change] of Object.entries(does)) for (const answer of ['fine', 'others', 'end']) {
    const it = app({ portals: [S, T] }), of = () => it.of(E, F), is = (what) => assert.deepEqual([it.open(), it.ask.why(of())], [what === undefined ? [] : ['EF'], what ?? null], `${why}, ${answer}`);
    it.told('link_create', MIN, E, F); it.load();
    if (answer === 'fine') it.ask.accept([of()], it.time); else it.raze(of(), answer === 'end' ? of().ends[0] : null);
    it.load(); is();
    change(it); is(why);
    // the first steps after a reload may be counted before the map is there
    const { links } = it; it.reload(); it.links = []; it.whole = false; it.load(); it.links = links; it.whole = true; it.load(); is(why);
    it.load(); is(why);
    it.ask.accept([of()], it.time); is(); it.reload(); it.load(); is();
  }
  // picked at last: the answer is a new one
  const it = app(); it.ask.accept([it.of(E, F)], it.time); does.side(it); it.raze(it.of(E, F), null); it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [[], null]);
});

test('new again, and away from the map: back it is new as any other; whose it is by what is now', () => {
  const it = app(), { links } = it, turned = [link(E, F, 'res')], state = () => [it.open(), it.ask.why(it.of(E, F))];
  it.told('link_create', MIN, E, F); it.load(); it.ask.accept([it.of(E, F)], it.time); it.event('link_create', E, F); it.load();
  assert.deepEqual(state(), [['EF'], 'made']);
  it.links = []; it.load(); it.links = links; it.load();
  assert.deepEqual(state(), [['EF'], null]);
  it.raze(it.of(E, F), it.of(E, F).ends[0]); it.load(); it.links = turned; it.load();
  assert.deepEqual(state(), [['EF'], 'side']);
  it.links = links; it.load();
  assert.deepEqual(state(), [['EF'], 'side'], 'and once more');
});

test('the link is of the other faction: it is new again, whatever it was, with or without COMM, after a reload', () => {
  const turned = [link(E, F, 'res')];
  for (const [say, answer] of Object.entries({ 'Понятно': (it) => it.ask.accept([it.of(E, F)], it.time), 'Снести': (it) => it.raze(it.of(E, F), it.of(E, F).ends[0]), 'Снесут другие': (it) => it.raze(it.of(E, F), null) })) for (const away of [false, true]) {
    const it = app(), foes = it.links, asks = (why) => assert.deepEqual([it.open(), it.ask.why(it.of(E, F)), it.ask.isKept(it.of(E, F))], [['EF'], why, false], say);
    answer(it); it.load(); it.load(); assert.deepEqual(it.open(), [], say);
    if (away) { it.reload(); it.load(9 * 60 * MIN); }
    it.links = turned; it.load(); asks('side');
    it.load(); asks('side');
    // and back again: an answer about the one's own doesn't either
    it.ask.accept([it.of(E, F)], it.time); it.load(); assert.deepEqual(it.open(), [], say);
    it.links = foes; it.load(); asks('side');
  }
  // the player is of the other faction
  const it = app(); it.ask.accept([it.of(E, F)], it.time); it.faction = 'enl'; it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'side']);
});

test('no room, or no storage at all: what is known holds while the page is open, nobody is told, and are written once there is', () => {
  const disk = createStorage({ limit: 10 }), it = app({ tab: disk.openTab() });
  it.ask.accept(it.now.hurdles, it.time); it.load(); it.ask.sync(); it.load();
  assert.deepEqual(it.open(), []);
  assert.equal(disk.json(SKY_KEY), null);
  disk.setLimit(Infinity);
  it.load(2 * DAY);
  assert.equal(Object.keys(disk.json(SKY_KEY).p.marks).length, 1);
  // and those of the plan that was open before
  const full = createStorage({ limit: 10 }), two = app({ tab: full.openTab() });
  two.ask.accept(two.now.hurdles, two.time); two.id = 'q'; two.load(); two.ask.accept(two.now.hurdles, two.time); two.id = 'p'; two.load();
  assert.deepEqual(two.open(), []);
  two.id = 'r'; full.setLimit(Infinity); two.load();
  assert.deepEqual(Object.keys(full.json(SKY_KEY)).sort(), ['p', 'q', 'r']);
  const shut = createStorage().openTab();
  shut.blocked = true;
  const none = app({ tab: shut });
  none.ask.accept(none.now.hurdles, none.time); none.load();
  assert.deepEqual(none.open(), []);
});

test('twenty plans and three hundred marks of each are kept, the old ones go; a mark of what is not on the map for a week goes too', () => {
  const disk = createStorage(), bus = createBus();
  let time = T0;
  const store = createSkyMarks({ storage: disk.openTab().storage, bus, now: () => time++ }), mark = [1, 0, 1, 0, 1, 'enl', null];
  for (let i = 0; i < 21; i++) store.save('plan' + i, new Map([['x', mark]]));
  assert.deepEqual([Object.keys(disk.json(SKY_KEY)).length, store.get('plan0').size, store.get('plan1').size], [20, 0, 1]);
  store.save('plan5', new Map(Array.from({ length: 310 }, (_, i) => ['m' + i, mark])));
  assert.deepEqual([store.get('plan5').size, store.get('plan5').has('m309'), store.get('plan5').has('m0')], [300, true, false]);
  // with some of them left out the first look is to be had again, or they would be new
  store.save('full', new Map(Array.from({ length: 300 }, (_, i) => ['m' + i, mark])), 'base'); assert.equal(store.base('full'), 'base');
  store.save('full', new Map([['m300', mark]]), 'base'); assert.equal(store.base('full'), null);

  const it = app(), [l] = it.links;
  it.ask.accept(it.now.hurdles, it.time);
  it.links = []; it.load(); it.load(6 * DAY);
  assert.equal(it.store.get('p').size, 1);
  it.load(2 * DAY);
  assert.equal(it.store.get('p').size, 0);
  it.links = [l]; it.load();
  assert.deepEqual(it.open(), ['EF']);

  // opened a week later: till its place has been seen nobody knows that it isn't there
  const late = app(), [had] = late.links;
  late.ask.accept(late.now.hurdles, late.time);
  late.reload(); late.whole = false; late.links = []; late.load(8 * DAY); late.links = [had]; late.whole = true; late.load();
  assert.deepEqual(late.open(), []);
});

test('a plan deleted takes its marks with it, one that goes on under another id or is copied has them too', () => {
  const bus = createBus(), it = app({ bus });
  it.ask.accept(it.now.hurdles, it.time);
  bus.emit('planForked', { from: 'p', to: 'q', moved: true });
  it.id = 'q'; it.load();
  assert.deepEqual(it.open(), []);
  it.store.forget('p');
  assert.deepEqual([it.store.get('p').size, it.store.get('q').size], [0, 1]);
});

// ---- the calculation has had its own look ----
// the app with what a calculation of now has seen
const calculated = (it) => { it.seen = seenOf(it.now.hurdles, it.time); };
const opened = (it, id) => { it.id = id; it.load(); return it.open(); };

test('what has come after the calculation is new at the first look, and so is what is thrown anew since', () => {
  const it = app({ links: [link(E, F), link(G, H)] });
  calculated(it); it.links = [...it.links, link(E, K)]; it.ask = createAsk({ store: it.store, clock: () => it.time });
  it.event('capture', C);
  assert.deepEqual(opened(it, 'q'), ['EK'], 'a link the calculation has not seen');
  it.reload(); it.load();
  assert.deepEqual(it.open(), ['EK'], 'after a reload');
  // calculated with it
  it.time += MIN; calculated(it); it.load();
  assert.deepEqual(it.open(), []);
  // going round everything: nothing comes of that
  it.seen = null; it.load();
  assert.deepEqual(it.open(), []);
  // thrown after the calculation, before the plan was first looked at
  const late = app({ links: [link(E, F)] });
  calculated(late); late.time += MIN; late.event('link_create', E, F);
  assert.deepEqual(opened(late, 'q'), ['EF']);
  // one of the player's own is not in what it has seen: nothing can be told of it
  const own = app({ links: [link(E, F), link(G, H, 'res')] });
  calculated(own);
  assert.equal(own.seen.length, 2);
  assert.deepEqual(opened(own, 'q'), []);
});

test('a calculation takes the mark off what it has seen, not off what has come after it', () => {
  const it = app({ links: [] });
  it.links = [link(E, F)]; it.load(); assert.deepEqual(it.open(), ['EF']);
  it.time += MIN; calculated(it);
  it.time += MIN; it.links = [link(E, F), link(G, H)]; it.event('link_create', G, H); it.load();
  assert.deepEqual(it.open(), ['GH']);
  // of another faction since: that is after it too, whatever is looked at next
  it.whole = false; it.time += MIN; calculated(it); it.load();
  it.links = [link(E, F, 'res'), link(G, H)]; it.load(); it.load(); it.whole = true; it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'side']);
});

test('it is so for a copy and for the receiver of the plan, and the revision knows nothing of it', () => {
  const it = app();
  calculated(it); it.load();
  const area = cleanRecipe({ mode: 'fields', ring: [A, B, C].map(({ lat, lng }) => ({ lat, lng })), capture: true, anchor: '', start: '', seen: it.seen });
  const plan = { id: 'pabcdef01', type: 'max', name: 'Центр', note: '', area, shapes: it.shapes, route: null, updated: T0, past: [] };
  assert.deepEqual(area.seen, it.seen);
  const got = readPlan(writePlan(plan)), read = got.plan ?? got.plans?.[0] ?? got;
  assert.deepEqual(read.area.seen, it.seen);
  const { seen, ...before } = area;
  assert.deepEqual([revOf(plan), revOf({ ...plan, area: null }) === revOf(plan)], [revOf({ ...plan, area: before }), false]);
  const other = app({ links: [link(E, F), link(G, H)] }); other.seen = read.area.seen;
  assert.deepEqual(opened(other, 'q'), ['GH']);
});

test('what the watching keeps leaves what is known as it is', () => {
  const it = app();
  calculated(it); it.load();
  const base = it.store.base('p');
  assert.ok(base.endsWith('@' + it.seen[0]));
  it.store.setStood('p', it.store.stood('p')); assert.equal(it.store.base('p'), base);
  it.reload(); it.load();
  assert.deepEqual([it.open(), it.store.base('p')], [[], base]);
});
