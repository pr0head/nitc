// The questions of «Небо»: what waits for the player's word, what opens an answered one again, and how the answers are kept
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAsk, createSkyMarks, SKY_KEY } from '../src/plugins/sky-ask.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { planText } from '../src/plugins/plan-question.js';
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
  it.load = (ms = 30_000) => { it.time += ms; const now = it.count(); return it.ask.update({ id: it.id, now, plan: planText(it.id, it.shapes, it.route), data: it.input.data, at: it.time, whole: it.whole, seen: it.seen ?? null }); };
  it.event = (kind, ...portals) => it.ask.hear([{ kind, time: real(), portals, faction: 'enl' }]);
  it.of = (a, b) => it.now.hurdles.find((h) => h.id === linkKey(a, b));
  it.open = () => it.now.hurdles.filter(it.ask.isOpen).map((h) => h.ends.map((p) => p.id).join('')).sort();
  it.raze = (h, p) => { it.route = setRaze(it.input, [h], p).route; };
  it.reload = () => { it.ask = createAsk({ store: it.store, clock: () => it.time }); it.since = new Map(); };
  it.told = (kind, ago, ...portals) => it.ask.hear([{ kind, time: real() - ago, portals, faction: 'enl' }]);
  it.event('capture', C); // there is always something in COMM
  it.load();
  return it;
}

test('a new link that changes the advice of the old ones opens one question, its own', () => {
  let changed = 0;
  for (let seed = 1; changed < 25; seed++) {
    const r = rng(seed), war = randomWar(r), { data } = war.input;
    if (data.links.filter((l) => l.faction === 'enl').length < 4) continue;
    const more = data.links.filter((l) => l.faction === 'enl').at(-1), before = { ...war.input, advise: true, data: { ...data, fields: [], links: data.links.filter((l) => l !== more) } };
    const was = planSteps(before), ask = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) }), plan = 'x';
    ask.hear([{ kind: 'capture', time: 5, portals: [] }]);
    const see = (now, input, time) => ask.update({ id: 'a', now, plan, data: input.data, at: time });
    see(was, before, T0);
    ask.accept(was.hurdles, T0);
    assert.equal(ask.count(was), 0);
    const after = { ...before, data: { ...before.data, links: data.links } }, now = planSteps(after), fresh = now.hurdles.filter((h) => !was.hurdles.some((x) => x.id === h.id));
    see(now, after, T0 + MIN);
    const old = now.hurdles.filter((h) => !fresh.includes(h)), adviceOf = (h) => h.portal?.key ?? h.advice?.key, moved = old.filter((h) => adviceOf(h) !== adviceOf(was.hurdles.find((x) => x.id === h.id)));
    if (fresh.length !== 1) continue;
    // every one open is the new link itself or tells of advice that is another portal now
    for (const h of now.hurdles.filter(ask.isOpen)) assert.ok(h === fresh[0] || (moved.includes(h) && ask.why(h) === 'advice'), `seed ${seed}`);
    assert.ok(ask.isOpen(fresh[0]), `seed ${seed}`);
    for (const h of old) if (!moved.includes(h)) assert.equal(ask.isOpen(h), false, `seed ${seed}: the same advice asks nothing`);
    // counted again by a portal's changes of its own: throws made on the way ask nothing either
    changed += moved.length > 0;
  }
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

// ---- when an answered question opens again ----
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
  test(`in the way of a throw it wasn't in the way of: open; of fewer: not (${say})`, () => {
    const it = app({ skew });
    it.thrown = [linkKey(B, C)]; it.links = [link(G, K)]; it.load(); // across C – A and B – C, the second thrown
    assert.equal(it.of(G, K).over.length, 1);
    it.ask.accept(it.now.hurdles, it.time); it.load();
    assert.deepEqual(it.open(), []);
    it.thrown = []; it.load();
    assert.deepEqual([it.open(), it.ask.why(it.of(G, K))], [['GK'], 'throws']);
    it.ask.accept(it.now.hurdles, it.time);
    it.thrown = [linkKey(B, C)]; it.load();
    assert.deepEqual(it.open(), []);
  });
}

test('the advice is another portal because of the map: open; because of the player\'s own throws and edits, or while the page was closed: not', () => {
  // E – F alone falls with E or F; one more link from the other end moves the advice there
  const it = app(), first = it.of(E, F).portal.id, other = first === 'E' ? F : E;
  const more = link(other, other === F ? enemy('X', 500, -500) : enemy('X', 520, 500));
  it.ask.accept(it.now.hurdles, it.time); it.load();
  it.links = [...it.links, more]; it.load();
  assert.equal(it.of(E, F).portal.id, other.id);
  assert.deepEqual([it.open().length, it.ask.why(it.of(E, F)), it.ask.why(it.now.hurdles.find((h) => h.id !== linkKey(E, F)))], [2, 'advice', null]);

  // the same while the page is closed
  const shut = app();
  shut.ask.accept(shut.now.hurdles, shut.time); shut.load();
  shut.reload(); shut.links = [...shut.links, more]; shut.load();
  assert.deepEqual(shut.open().length, 1, 'the new one alone');
  shut.load();
  assert.equal(shut.ask.isOpen(shut.of(E, F)), false);

  // and while its place is still being looked at: it was there before
  const slow = app();
  slow.ask.accept(slow.now.hurdles, slow.time); slow.load();
  slow.reload(); slow.whole = false; slow.load(); slow.links = [...slow.links, more]; slow.load(); slow.whole = true; slow.load();
  assert.equal(slow.ask.isOpen(slow.of(E, F)), false);

  const last = app();
  last.whole = false; last.load(); last.ask.accept(last.now.hurdles, last.time); last.load();
  last.links = [...last.links, more]; last.whole = true; last.load();
  assert.equal(last.of(E, F).portal.id, other.id);
  assert.deepEqual([last.open().length, last.ask.isOpen(last.of(E, F))], [1, false]);

  // by an edit that brings a throw another link is across of, and a portal of the other faction
  const P = enemy('P', 400, 450), Q = portalAt('Q', 560, 450), near = enemy('X', 480, 500), drawn = app({ links: [link(E, F), link(F, near)], portals: [P, Q, near] });
  drawn.ask.accept(drawn.now.hurdles, drawn.time); drawn.load();
  assert.deepEqual([drawn.now.hurdles.length, drawn.of(E, F).portal.id], [1, 'E']);
  drawn.shapes = [...drawn.shapes, { type: 'polyline', color: '#a24ac3', latLngs: [P, Q].map(({ lat, lng }) => ({ lat, lng })) }]; drawn.load();
  assert.equal(drawn.of(E, F).portal.id, 'F');
  assert.deepEqual([drawn.open().length, drawn.ask.isOpen(drawn.of(E, F))], [1, false]);

  // by an edit of the plan: the other link is told to be taken down with this end
  const own = app({ links: [link(E, F), more] }), theirs = own.now.hurdles.find((h) => h.id !== linkKey(E, F));
  own.ask.accept(own.now.hurdles, own.time); own.load();
  const was = own.of(E, F).portal.key;
  own.raze(theirs, null); own.load();
  assert.notEqual(own.of(E, F).portal?.key, undefined);
  assert.deepEqual(own.open(), [], was);

  // a portal of the plan taken by the other faction moves it too
  let moved = 0;
  for (let seed = 1; seed < 400 && !moved; seed++) {
    const war = randomWar(rng(seed)), input = { ...war.input, advise: true, thrown: [], data: { ...war.input.data, fields: [] } }, now = planSteps(input), mine = now.plan.portals.find((p) => p.side !== 'enemy' && now.side(p) === 'mine');
    if (!mine) continue;
    const next = { ...input, data: { ...input.data, portals: input.data.portals.map((p) => (coordKey(p) === mine.key ? { ...p, faction: 'enl' } : p)), links: input.data.links.filter((l) => ![l.a, l.b].some((p) => coordKey(p) === mine.key)) } }, then = planSteps(next);
    const turned = then.hurdles.filter((h) => { const x = now.hurdles.find((q) => q.id === h.id); return x && h.portal && x.portal && h.portal.key !== x.portal.key && h.over.every((id) => x.over.includes(id)); });
    if (!turned.length || then.hurdles.some((h) => !now.hurdles.some((x) => x.id === h.id))) continue;
    const ask = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) });
    ask.update({ id: 'a', now, plan: 'x', data: input.data, at: T0 }); ask.accept(now.hurdles, T0);
    ask.update({ id: 'a', now: then, plan: 'x', data: next.data, at: T0 + MIN });
    assert.deepEqual(turned.map((h) => ask.why(h)), turned.map(() => 'advice'), `seed ${seed}`);
    moved++;
  }
  assert.ok(moved);
});

test('throws made one after another change the advice and ask nothing', () => {
  let turned = 0;
  for (let seed = 1; seed < 160; seed++) {
    const war = randomWar(rng(seed)), input = { ...war.input, advise: true, thrown: [] }, ask = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) });
    let now = planSteps(input), time = T0;
    const see = () => ask.update({ id: 'a', now, plan: 'x', data: input.data, at: time += MIN });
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

test('an answer kept in the plan closes the question; only the thing itself opens it again; taken back it is a question as before', () => {
  const it = app(), [l] = it.links;
  assert.deepEqual(it.open(), ['EF']);
  it.raze(it.of(E, F), null); it.load();
  assert.deepEqual(it.open(), []);
  // more throws under it and other advice are nothing to it
  it.links = [l, link(F, enemy('X', 500, -500))]; it.load();
  assert.deepEqual(it.open(), ['FX']);
  it.links = [l];
  it.load();
  it.event('link_create', E, F); it.load();
  assert.deepEqual(it.open(), [], 'when it was thrown');
  it.event('link_create', E, F); it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'made']);
  // «Понятно», or another answer
  it.ask.accept([it.of(E, F)], it.time); it.load();
  assert.deepEqual(it.open(), []);
  it.links = []; it.load(); it.load(11 * MIN); it.links = [l]; it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'back']);
  it.raze(it.of(E, F), it.of(E, F).ends[1]); it.load();
  assert.deepEqual(it.open(), []);
  // «Отменить»: it waits as it did
  it.route = null; it.load();
  assert.deepEqual(it.open(), ['EF']);
  // but what was understood before the answer still is
  it.ask.accept([it.of(E, F)], it.time); it.raze(it.of(E, F), null); it.load(); it.route = null; it.load();
  assert.deepEqual(it.open(), []);
});

test('«Оставить» about a link of the player\'s own holds and opens again as «Понятно» does, and is no part of the plan', () => {
  const S = portalAt('S', 300, 1000), T = portalAt('T', 320, 200), l = link(S, T, 'res');
  const kept = () => { const it = app({ links: [l], portals: [S, T] }), rev = revOf(it); it.told('link_create', MIN, S, T); it.load(); it.ask.accept([it.of(S, T)], it.time); it.load(); assert.equal(revOf(it), rev); assert.ok(it.ask.isKept(it.of(S, T))); return it; };
  const opens = (it, why) => { assert.deepEqual([it.open(), it.ask.why(it.of(S, T)), it.ask.isKept(it.of(S, T))], [['ST'], why, false]); };
  let it = kept(); it.reload(); it.load(); assert.ok(it.ask.isKept(it.of(S, T)), 'after a reload');
  it.event('link_create', S, T); it.load(); opens(it, 'made');
  it = kept(); it.links = []; it.load(); it.load(11 * MIN); it.links = [l]; it.load(); opens(it, 'back');
  it = kept(); it.shapes = [...it.shapes, { type: 'polyline', color: '#a24ac3', latLngs: [G, H].map(({ lat, lng }) => ({ lat, lng })) }]; it.load(); opens(it, 'throws');
  // nothing is advised about it any more, and that is no change of the advice
  it = app({ links: [l], portals: [S, T] }); it.ask.accept([it.of(S, T)], it.time); it.links = [l, link(E, F)]; it.load(); assert.deepEqual([it.open(), it.of(S, T).advice, it.ask.isKept(it.of(S, T))], [['EF'], undefined, true]);
  // a virus is picked, and it is left after all: the answer comes before the edit
  it = kept(); it.raze(it.of(S, T), it.of(S, T).ends[0]); it.load(); assert.equal(it.ask.isKept(it.of(S, T)), false);
  it.reload(); it.load(); it.ask.accept([it.of(S, T)], it.time, { leave: true }); it.load(); assert.deepEqual(it.open(), []);
  it.raze(it.of(S, T), undefined); it.load(); assert.ok(it.ask.isKept(it.of(S, T)));
});

test('no answer yet: away and back it is open as it was', () => {
  const it = app(), [l] = it.links;
  it.links = []; it.load(); it.load(2 * MIN); it.links = [l]; it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], null]);
});

test('nothing was heard of COMM at the answer: its first page is of what was before, the next event is news', () => {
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
test('two tabs answer different questions: both are kept; an answer lives through a reload', () => {
  const disk = createStorage(), links = [link(E, F), link(G, H)], one = app({ tab: disk.openTab(), links }), two = app({ tab: disk.openTab(), links });
  assert.equal(one.open().length, 2);
  one.ask.accept([one.of(E, F)], one.time); two.ask.accept([two.of(G, H)], two.time);
  assert.equal(Object.keys(disk.json(SKY_KEY).p.marks).length, 2);
  assert.equal(one.ask.sync(), true); assert.equal(one.ask.sync(), false); two.ask.sync();
  assert.deepEqual([one.open(), two.open()], [[], []]);
  one.reload(); one.load();
  assert.deepEqual(one.open(), []);
  // the other plan is another matter
  one.id = 'q'; one.load();
  assert.equal(one.open().length, 2);
  one.id = 'p'; one.load();
  assert.deepEqual(one.open(), []);
});

test('what can\'t be read is thrown away, the rest is used', () => {
  const good = [T0, 0, 1, null, [], 0, T0], id = linkKey(E, F);
  for (const text of ['{', 'null', '[]', '7', JSON.stringify({ p: 1 }), JSON.stringify({ p: { marks: [good] } }), JSON.stringify({ p: { marks: { [id]: 'x' } } }), ...[[], [1], good.slice(0, 6), [...good.slice(0, 7), 5], [...good.slice(0, 7), null, 1], [-1, 0, 1, null, [], 0, 1], ['1', 0, 1, null, [], 0, 1], [1, 0, 1, 5, [], 0, 1], [1, 0, 1, null, 'x', 0, 1], [1, 0, 1, null, [1], 0, 1], [1, 0, 1, null, [], 3, 1], [1, 0, 1, null, [], 0, 'x']].map((m) => JSON.stringify({ p: { marks: { [id]: m } } }))]) {
    const disk = createStorage(), tab = disk.openTab();
    tab.storage.setItem(SKY_KEY, text);
    const it = app({ tab });
    assert.deepEqual(it.open(), ['EF'], text);
    it.ask.accept(it.now.hurdles, it.time); it.reload(); it.load();
    assert.deepEqual(it.open(), [], text);
  }
  const tab = createStorage().openTab();
  tab.storage.setItem(SKY_KEY, JSON.stringify({ p: { marks: { [id]: [T0 * 2, 0, Math.floor(T0 / DAY), null, [], 0, T0], bad: 5 } } }));
  assert.equal(createSkyMarks({ storage: tab.storage, bus: createBus() }).get('p').size, 1);
});

test('a mark of before whose the link was is kept with it: it holds, and knows that from then on', () => {
  const tab = createStorage().openTab(), first = app({ tab }), read = () => JSON.parse(tab.storage.getItem(SKY_KEY)).p.marks[linkKey(E, F)];
  first.ask.accept(first.now.hurdles, first.time);
  assert.equal(read().length, 9);
  tab.storage.setItem(SKY_KEY, JSON.stringify({ p: { at: 1, marks: { [linkKey(E, F)]: read().slice(0, 7) } } }));
  const it = app({ tab });
  assert.deepEqual([it.open(), read()[7]], [[], 'enl']);
  it.links = [link(E, F, 'res')]; it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'side']);
});

test('why a question is open again is known after a reload, whatever the answer was, till it is answered', () => {
  const S = portalAt('S', 300, 1000), T = portalAt('T', 320, 200), more = { type: 'polyline', color: '#a24ac3', latLngs: [G, H].map(({ lat, lng }) => ({ lat, lng })) };
  const does = {
    side: (it) => { it.links = [link(E, F, 'res')]; it.load(); },
    made: (it) => { it.event('link_create', E, F); it.load(); },
    back: (it) => { const { links } = it; it.links = []; it.load(); it.load(11 * MIN); it.links = links; it.load(); },
    throws: (it) => { it.shapes = [...it.shapes, more]; it.load(); },
  };
  for (const [why, change] of Object.entries(does)) for (const answer of ['fine', 'others', 'end']) {
    if (why === 'throws' && answer !== 'fine') continue; // an answer picked holds for them too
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

test('open again, and away from the map: back it is a question as any other; whose it is by what is now', () => {
  const it = app(), { links } = it, turned = [link(E, F, 'res')], state = () => [it.open(), it.ask.why(it.of(E, F))];
  it.told('link_create', MIN, E, F); it.load(); it.ask.accept([it.of(E, F)], it.time); it.event('link_create', E, F); it.load();
  assert.deepEqual(state(), [['EF'], 'made']);
  it.links = []; it.load(); it.links = links; it.load();
  assert.deepEqual(state(), [['EF'], null]);
  it.raze(it.of(E, F), it.of(E, F).ends[0]); it.load(); it.links = turned; it.load();
  assert.deepEqual(state(), [['EF'], 'side']);
  it.links = links; it.load();
  assert.deepEqual(state(), [['EF'], null], 'of the faction it was answered about again');
  // a mark of before the reason was kept with it
  const tab = createStorage().openTab(), id = linkKey(E, F);
  const old = app({ tab, id: 'q' }); old.raze(old.of(E, F), old.of(E, F).ends[0]);
  tab.storage.setItem(SKY_KEY, JSON.stringify({ p: { at: 1, marks: { [id]: [0, 0, Math.floor(T0 / DAY), null, [], 2, T0, 'res mine'] } } }));
  old.id = 'p'; old.load();
  assert.deepEqual([old.open(), old.ask.why(old.of(E, F))], [['EF'], 'side']);
});

test('the link is of the other faction: no answer goes over to it, whatever it was, with or without COMM, after a reload', () => {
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

test('no room, or no storage at all: the answers hold while the page is open, nobody is told, and are written once there is', () => {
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
  assert.deepEqual(Object.keys(full.json(SKY_KEY)).sort(), ['p', 'q']);
  const shut = createStorage().openTab();
  shut.blocked = true;
  const none = app({ tab: shut });
  none.ask.accept(none.now.hurdles, none.time); none.load();
  assert.deepEqual(none.open(), []);
});

test('twenty plans and three hundred marks of each are kept, the old ones go; a mark of what is not on the map for a week goes too', () => {
  const disk = createStorage(), bus = createBus();
  let time = T0;
  const store = createSkyMarks({ storage: disk.openTab().storage, bus, now: () => time++ }), mark = [1, 0, 1, null, [], 0, 1];
  for (let i = 0; i < 21; i++) store.save('plan' + i, new Map([['x', mark]]));
  assert.deepEqual([Object.keys(disk.json(SKY_KEY)).length, store.get('plan0').size, store.get('plan1').size], [20, 0, 1]);
  store.save('plan5', new Map(Array.from({ length: 310 }, (_, i) => ['m' + i, mark])));
  assert.deepEqual([store.get('plan5').size, store.get('plan5').has('m309'), store.get('plan5').has('m0')], [300, true, false]);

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

test('a plan deleted takes its answers with it, one that goes on under another id or is copied has them too', () => {
  const bus = createBus(), it = app({ bus });
  it.ask.accept(it.now.hurdles, it.time);
  bus.emit('planForked', { from: 'p', to: 'q', moved: true });
  it.id = 'q'; it.load();
  assert.deepEqual(it.open(), []);
  it.store.forget('p');
  assert.deepEqual([it.store.get('p').size, it.store.get('q').size], [0, 1]);
});

// ---- «Планировать снос»: the calculation has answered ----
// the app with what a calculation of now has seen
const calculated = (it) => { it.seen = seenOf(it.now.hurdles, it.time); };

test('what the calculation has planned to take down is no question; what is new since is', () => {
  const it = app({ links: [link(E, F), link(G, H)] });
  assert.equal(it.open().length, 2, 'without it both are asked about');
  calculated(it); it.load();
  assert.deepEqual([it.open(), it.ask.count(it.now), it.now.hurdles.length], [[], 0, 2]);
  it.load(); it.reload(); it.load();
  assert.deepEqual(it.open(), [], 'after a reload');
  it.links = [...it.links, link(E, K)]; it.load();
  assert.deepEqual(it.open(), ['EK'], 'a link the calculation has not seen');
  it.links = it.links.slice(0, 2); it.load();
  assert.deepEqual(it.open(), []);
  // calculated with it: answered
  it.links = [...it.links, link(E, K)]; it.load(); assert.deepEqual(it.open(), ['EK']);
  calculated(it); it.load();
  assert.deepEqual(it.open(), [], 'the next calculation has seen it');
  // going round everything: nothing is answered but by the player
  it.ask.accept([it.of(E, F)], it.time);
  it.seen = null; it.load();
  assert.deepEqual(it.open(), ['EK', 'GH'].sort());
});

test('an answer of the calculation opens again as the others do, and is used up', () => {
  const it = app({ links: [link(E, F), link(G, H)] });
  calculated(it); it.load();
  // fell and thrown again
  it.time += MIN; it.event('link_destroy', E, F); it.links = [link(G, H)]; it.load();
  it.time += MIN; it.event('link_create', E, F); it.links = [link(E, F), link(G, H)]; it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'made']);
  // away once more: the mark goes, the answer doesn't come back
  it.links = [link(G, H)]; it.load(); it.reload(); it.load();
  it.links = [link(E, F), link(G, H)]; it.load();
  assert.deepEqual(it.open(), ['EF']);
  // the other faction's: of the player's own now
  it.links = [link(E, F), link(G, H, 'res')]; it.load();
  assert.ok(it.open().includes('GH'));
  // thrown after the calculation, before the plan was first looked at
  const late = app({ links: [link(E, F)] });
  calculated(late); late.time += MIN; late.event('link_create', E, F); late.id = 'q'; late.load();
  assert.deepEqual(late.open(), ['EF']);
});

test('the calculation answers for the throws it has seen in the way, not for one more', () => {
  const it = app({ links: [link(E, F)] });
  calculated(it); it.load();
  assert.deepEqual(it.open(), []);
  const more = enemy('M', 480, -900);
  it.shapes = [...it.shapes, { type: 'polyline', color: '#a24ac3', latLngs: [portalAt('N', 200, -100), portalAt('O', 900, -120)].map(({ lat, lng }) => ({ lat, lng })) }];
  it.land.set(coordKey(more), more); it.load();
  assert.deepEqual([it.open(), it.ask.why(it.of(E, F))], [['EF'], 'throws']);
  calculated(it); it.load();
  assert.deepEqual(it.open(), []);
  // seen by another device for the first time, with more throws than then
  it.seen = [it.seen[0], it.seen[1].replace(/:\d+$/, ':1')]; it.id = 'q'; it.load();
  assert.ok(it.of(E, F).over.length > 1);
  assert.deepEqual(it.open(), ['EF']);
});

test('a link of the player’s own faction is asked about all the same; an answer picked and taken back is the calculation’s again', () => {
  const it = app({ links: [link(E, F), link(G, H, 'res')] });
  calculated(it); it.load();
  assert.equal(it.seen.length, 2, 'only that of the other faction is noted');
  assert.deepEqual([it.open(), it.of(G, H).portal ?? null], [['GH'], null]);
  it.raze(it.of(E, F), it.of(E, F).ends[0]); it.load();
  assert.deepEqual([it.of(E, F).said !== undefined, it.ask.isOpen(it.of(E, F))], [true, false]);
  it.route = null; it.load();
  assert.equal(it.ask.isOpen(it.of(E, F)), false);
});

test('it holds in a second tab, for a copy and for the receiver of the plan, and the revision knows nothing of it', () => {
  const browser = createStorage(), it = app({ tab: browser.openTab() });
  calculated(it); it.load();
  const two = app({ tab: browser.openTab() });
  two.seen = it.seen; two.load();
  assert.deepEqual(two.open(), []);
  // used up in one tab, so it is in the other
  it.time += MIN; it.event('link_destroy', E, F); it.links = []; it.load();
  it.time += MIN; it.event('link_create', E, F); it.links = [link(E, F)]; it.load();
  assert.deepEqual(it.open(), ['EF']);
  two.ask.sync(); two.load();
  assert.deepEqual(two.open(), ['EF']);
  // by chat: the marks stay on the device, the recipe goes
  const area = cleanRecipe({ mode: 'fields', ring: [A, B, C].map(({ lat, lng }) => ({ lat, lng })), capture: true, anchor: '', start: '', seen: it.seen });
  const plan = { id: 'pabcdef01', type: 'max', name: 'Центр', note: '', area, shapes: it.shapes, route: null, updated: T0, past: [] };
  assert.deepEqual(area.seen, it.seen);
  const got = readPlan(writePlan(plan)), read = got.plan ?? got.plans?.[0] ?? got;
  assert.deepEqual(read.area.seen, it.seen);
  const { seen, ...before } = area;
  assert.deepEqual([revOf(plan), revOf({ ...plan, area: null }) === revOf(plan)], [revOf({ ...plan, area: before }), false]);
  const other = app(); other.seen = read.area.seen; other.load();
  assert.deepEqual(other.open(), []);
});

test('what the watching keeps leaves the calculation’s answers as they are: one used up stays so after a reload', () => {
  const it = app();
  calculated(it); it.load();
  it.time += MIN; it.event('link_destroy', E, F); it.links = []; it.load();
  it.time += MIN; it.event('link_create', E, F); it.links = [link(E, F)]; it.load();
  assert.deepEqual(it.open(), ['EF']);
  const own = it.store.calc('p');
  assert.ok(own.length > 1, 'used up');
  it.store.setStood('p', it.store.stood('p')); assert.deepEqual(it.store.calc('p'), own);
  it.reload(); it.load();
  assert.deepEqual([it.open(), it.store.calc('p')], [['EF'], own]);
});
