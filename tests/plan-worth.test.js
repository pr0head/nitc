import test from 'node:test';
import assert from 'node:assert/strict';
import { arcsCross, greatArc } from '../src/map/geo.js';
import { coordKey } from '../src/game/link-rules.js';
import { numbersOf } from '../src/plugins/plan-figures.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { cleanRecipe, emptyRecipe, recipeOf } from '../src/plugins/plan-recipe.js';
import { changeRoute, openRoute } from '../src/plugins/plan-route.js';
import { dropArrows, setEdge, setRole, skipLinks, turnLink } from '../src/plugins/plan-edits.js';
import { planSteps, wrapSteps } from '../src/plugins/plan-steps.js';
import { barredOf, compareWorth, worthOf } from '../src/plugins/plan-worth.js';
import { at, district, KINDS, portalAt, square } from './fixtures/districts.js';
import { middle } from './fixtures/calc-run.js';
import { rng } from './fixtures/random-plans.js';

const D = district({ n: 40, side: 1600, seed: 11, neutral: 0 }), TYPES = ['fan', 'wheel', 'nest'];
const typeOf = (what) => (what === 'nest' ? 'nest' : 'star');
function plan(what, said = {}, d = D) {
  const type = typeOf(what), recipe = emptyRecipe(type, { ring: d.ring, base: type === 'star' ? [middle(d)] : [], ...(type === 'star' && { way: what }), ...said });
  const got = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
  assert.ok(got.next, JSON.stringify(got.error));
  return { type, ...got.next };
}
const planMax = (said) => ({ type: 'max', ...recalc({ recipe: emptyRecipe('max', { ring: D.ring, ...said }), plan: { shapes: [], route: null, area: null }, data: D, faction: 'res' }).next });
const again = (p, data, { change = {}, ...more } = {}) => {
  const recipe = { ...recipeOf(p), ...change };
  return recalc({ recipe, plan: { ...p, area: cleanRecipe(recipe) }, data, faction: 'res', ...more });
};
const input = (p, data = D, more = {}) => ({ shapes: p.shapes, route: p.route, faction: 'res', data, ...more });
const steps = (...args) => planSteps(input(...args));
const worth = (p, data, raze = false) => worthOf((it) => planSteps(input(it, data)), { shapes: p.shapes, route: p.route }, raze);
// another faction's link across the district, between portals far outside of it
function crossed(data, y, id = 'x') {
  const a = portalAt(id + 1, -900, y, { faction: 'enl' }), b = portalAt(id + 2, D.side + 900, y + 60, { faction: 'enl' });
  return { ...data, portals: [...data.portals, a, b], links: [...data.links, { id, a, b, faction: 'enl' }] };
}
const captured = (data, p) => ({ ...data, portals: data.portals.map((q) => (coordKey(q) === coordKey(p) ? { ...q, faction: 'enl' } : q)) });
// the portals of links yet to be thrown without a link of the plan or of the map to the anchor, in a nest to both
function scraps(p, data, thrown = []) {
  const now = steps(p, data, { thrown }), base = p.area.base.map(coordKey), key = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  const there = new Set([...now.plan.links.map((e) => key(e.a.key, e.b.key)), ...data.links.map((l) => key(coordKey(l.a), coordKey(l.b)))]), done = new Set(thrown);
  const ends = new Set(now.plan.links.filter((e) => !done.has(e.id) && !data.links.some((l) => key(coordKey(l.a), coordKey(l.b)) === key(e.a.key, e.b.key))).flatMap((e) => [e.a.key, e.b.key]));
  return [...ends].filter((k) => !base.includes(k) && !base.every((q) => there.has(key(k, q))));
}
// a portal of the plan that is no anchor
const vertexOf = (p) => { const base = p.area.base.map(coordKey), ends = new Set(p.shapes.flatMap((s) => s.latLngs.map(coordKey))); return D.portals.find((q) => ends.has(coordKey(q)) && !base.includes(coordKey(q))); };

test('«Обходить»: a captured portal in the way, and «Пересчитать» goes round it, still a nest, with no fewer fields than a new plan has', () => {
  const p = plan('nest'), data = captured(D, vertexOf(p)), was = worth(p, data), got = again(p, data);
  assert.ok(was.bars.size > 0, 'it is in the way');
  assert.deepEqual([got.same, got.better, got.was.barred, got.stats.barred], [false, true, was.bars.size, 0]);
  const now = steps(got.next, data), after = worth(got.next, data);
  assert.equal(after.bars.size, 0, 'every throw can be made');
  assert.equal(now.hurdles.length, 0);
  assert.ok(!now.steps.some((s) => s.tasks.some((t) => t.enemy)), 'nothing is to be taken from the other faction');
  assert.deepEqual(scraps(got.next, data), [], 'nothing is cut off from the anchor');
  assert.ok(after.fields >= again({ type: p.type, shapes: [], route: null, area: p.area }, data).stats.fields, `${after.fields}`);
  assert.equal(again({ type: p.type, ...got.next }, data).same, true, 'and then there is nothing better');
});

test('«Планировать снос»: what is taken down bars nothing, and the plan stays', () => {
  for (const what of ['fan', 'wheel']) {
    const p = plan(what), data = crossed(D, middle(D).y + 130);
    const now = steps(p, data);
    assert.ok(now.hurdles.length > 0);
    assert.equal(barredOf(now, true).size, 0);
    assert.ok(barredOf(now, false).size > 0);
    const got = again(p, data);
    assert.equal(got.stats.barred, 0);
    assert.ok(got.stats.fields >= now.total.fields);
  }
});

test('nothing can be built any more without taking down: said so, and «Планировать снос» is offered only where it helps', () => {
  const p = plan('nest'), hub = p.area.base[0], data = captured(D, hub);
  const got = again(p, data);
  assert.deepEqual([got.error.code, got.error.helps], ['enemy', true]);
  assert.ok(again(p, data, { change: { capture: true } }).next, 'and so it does');
  // one's own field over the whole zone is taken down by nobody
  const big = [at(-9000, -9000), at(9000, -9000), at(0, 12000)], under = { ...D, fields: [{ id: 'f', faction: 'res', v: big }] };
  const no = again(p, under);
  assert.deepEqual([no.error.code, no.error.helps], ['covered', false]);
  // a star has it taken down unasked
  const star = plan('fan'), theirs = captured(D, star.area.base[0]);
  assert.equal(again(star, theirs).error, undefined);
  assert.equal(again(star, under).error.code, 'covered');
});

test('what is said at «Шаги» changes no drawing: «Пересчитать» keeps it, and a new one comes out the same', () => {
  const sides = (it) => { const now = steps(it); return now.plan.links.map((e) => e.id).sort(); };
  for (const what of [...TYPES, 'max', 'once']) for (let seed = 1; seed <= 6; seed++) {
    const r = rng(seed), p = what === 'max' || what === 'once' ? planMax({ pass: what === 'once' ? 'once' : 'most' }) : plan(what), { portals, links } = steps(p).plan;
    let q = p;
    const plain = sides(again(p, D, { anew: true }).next), say = (change) => { if (change) q = { ...q, shapes: change.shapes ?? q.shapes, route: change.route }; };
    for (let k = 0; k < 2; k++) say(setRole(input(q), r.pick(portals), r.pick(['in', 'out'])));
    say(setEdge(input(q), 'start', r.pick(portals))); say(setEdge(input(q), 'end', r.pick(portals))); say(turnLink(input(q), r.pick(links)));
    const got = again(q, D, { anew: true });
    assert.equal(got.error, undefined);
    assert.deepEqual(sides(got.next), plain, `${what} ${seed}`);
    const fresh = recalc({ recipe: recipeOf(p), plan: { shapes: [], route: q.route, area: null }, data: D, faction: 'res' });
    assert.deepEqual(sides(fresh.next), sides(p), `${what} ${seed}, from nothing`);
  }
});

test('a portal leaves the drawing: its role, the start, the end and the links left out go with it, and it is told', () => {
  const p = plan('fan'), hub = coordKey(p.area.base[0]), now = steps(p), order = now.steps.filter((s) => s.todo.length && s.portal.key !== hub);
  const [start, end] = [order[0].portal, order.at(-1).portal], third = order[2].portal, link = now.plan.links.find((e) => [e.a.key, e.b.key].includes(third.key) && [e.a.key, e.b.key].includes(hub));
  let q = { ...p };
  const put = (change) => { q = { ...q, shapes: change.shapes ?? q.shapes, route: change.route }; };
  put(setEdge(input(q), 'start', start)); put(setEdge(input(q), 'end', end)); put(setRole(input(q), third, 'in'));
  put(skipLinks(input(q), steps(q), [link.id]));
  const got = again(q, D, { change: { out: [start, end, third].map(({ lat, lng }) => ({ lat, lng })) } });
  assert.deepEqual([[...got.lost.away].sort(), got.lost.roles, got.lost.skips], [['end', 'start'], 1, 1]);
  const open = openRoute(got.next.route);
  assert.deepEqual([open.start, open.end, open.roles.size, open.skip.size], [null, null, 0, 0]);
  // the portal back in a later calculation brings nothing back by itself
  const back = openRoute(again({ type: 'star', ...got.next }, D, { change: { out: [] } }).next.route);
  assert.deepEqual([back.start, back.end, back.roles.size], [null, null, 0]);
});

test('the keys in hand count: the way and the numbers of the card are those of «Шаги»', () => {
  const p = plan('fan'), keys = new Map(D.portals.map((q) => [q.id, 0])), stock = (id) => keys.get(id) ?? 0;
  const free = again(p, D, { change: { out: [vertexOf(p)] } }), got = again(p, D, { change: { out: [vertexOf(p)] }, keys });
  const now = steps(got.next, D, { stock });
  assert.ok(now.steps.some((s) => s.tasks.some((t) => t.kind === 'keys')), 'there are keys to be fetched');
  assert.equal(got.stats.path, now.total.path);
  assert.equal(got.stats.fields, now.total.fields);
  assert.notEqual(got.was.path, free.was.path, 'and so of the plan there was');
  assert.equal(got.was.path, steps(p, D, { stock }).total.path);
});

test('«С „Планировать снос“ полей выйдет больше» is said only when it is so', () => {
  let more = 0, less = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const d = district({ n: 22, side: 1300, seed, neutral: 0, enemy: 0.25, links: 5 }), base = [middle(d, 0.1, 0.1), middle(d, 0.9, 0.1)], ring = d.ring;
    const of = (capture) => recalc({ recipe: emptyRecipe('nest', { ring, base, capture }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
    const round = of(false), raze = of(true);
    if (!round.next || !raze.next) continue;
    if (round.stats.more) { more++; assert.ok(raze.stats.fields > round.stats.fields, `seed ${seed}`); } else { less++; assert.ok(raze.stats.fields <= round.stats.fields, `seed ${seed}: ${round.stats.fields} → ${raze.stats.fields}`); }
  }
  assert.ok(more > 3 && more + less > 10, `${more} and ${less}`);
});

test('two drawings: fewer impossible throws, then more fields, then the way; or the fields against the way', () => {
  const w = (bars, fields, path) => ({ bars: { size: bars }, fields, path });
  const list = [w(0, 5, 900), w(0, 5, 800), w(0, 9, 900), w(0, 9, 100), w(1, 99, 1)], order = (m) => [...list].sort((x, y) => compareWorth(x, y, m)).map((x) => list.indexOf(x));
  assert.deepEqual(order(), [3, 2, 1, 0, 4]);
  assert.deepEqual(order(10), [3, 1, 2, 0, 4]);
  assert.equal(compareWorth(w(0, 5, 100), w(0, 5, 100.3)), 0);
});

test('random: obstacles come up between the calculations; no impossible throw is left, nothing is cut off from the anchor, and a new plan has no more fields', () => {
  let hit = 0, runs = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed * 53), what = TYPES[seed % 3], raze = what !== 'nest' || seed % 2 === 0;
    let d = district({ kind: r.pick(KINDS), n: 12 + r.int(20), side: 1500, seed, neutral: 0.15, links: r.int(4), enemy: 0.1 });
    const base = what === 'nest' ? [] : [middle(d)];
    const first = recalc({ recipe: emptyRecipe(typeOf(what), { ring: d.ring, base, capture: raze, ...(what !== 'nest' && { way: what }) }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
    if (!first.next) continue;
    let p = { type: typeOf(what), ...first.next };
    for (let k = 0; k < 4; k++) {
      const used = new Set(p.shapes.flatMap((s) => s.latLngs.map(coordKey))), own = new Set(p.area.base.map(coordKey));
      if (r.chance(0.5)) { const q = r.pick(d.portals.filter((x) => used.has(coordKey(x)) && !own.has(coordKey(x)))); if (q) { const kk = coordKey(q), of = (list) => list.some((x) => coordKey(x) === kk); d = { ...d, portals: d.portals.map((x) => (x === q ? { ...x, faction: 'enl' } : x)), links: d.links.filter((l) => !of([l.a, l.b])), fields: d.fields.filter((f) => !of(f.v)) }; } }
      if (r.chance(0.7)) { const y = r.next() * 1500, z = r.next() * 1500, a = portalAt(`a${k}`, -700, y, { faction: 'enl' }), b = portalAt(`b${k}`, 2200, z, { faction: 'enl' }); d = { ...d, portals: [...d.portals, a, b], links: [...d.links, { id: `o${k}`, a, b, faction: 'enl' }] }; }
      const of = (it) => worthOf((x) => planSteps(input(x, d)), { shapes: it.shapes, route: changeRoute(it.route, (o) => { o.skip.clear(); }) }, raze), was = of(p), got = again(p, d);
      runs++;
      if (got.error) { assert.ok(got.error.code); break; }
      const now = of(got.next);
      if (was.bars.size) hit++;
      assert.equal(now.bars.size, 0, `seed ${seed}.${k} ${what} ${raze}`);
      assert.deepEqual(scraps(got.next, d), [], `seed ${seed}.${k} ${what} ${raze}`);
      const fresh = recalc({ recipe: recipeOf(p), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' }).next;
      assert.ok(!fresh || now.fields >= of(fresh).fields, `seed ${seed}.${k} ${what} ${raze}: ${now.fields}`);
      p = { type: p.type, ...got.next };
    }
  }
  assert.ok(hit > 5 && runs > 80, `${hit} of ${runs}`);
});

test('random, «Максимум полей»: a part is thrown, obstacles come up, a parameter changes; no impossible throw is left, none of it is worse', () => {
  let hit = 0, runs = 0;
  for (const seed of [...Array.from({ length: 70 }, (_, i) => i + 1), 263]) {
    const r = rng(seed * 53);
    let d = district({ kind: r.pick(KINDS), n: 12 + r.int(20), side: 1500, seed, neutral: 0.1, links: r.int(4), enemy: 0.1 }), thrown = [], had = new Set();
    let hand = new Map(d.portals.map((x) => [x.id, r.int(4)]));
    const recipe = emptyRecipe('max', { ring: d.ring });
    const count = (it) => planSteps(input(it, d, { thrown, keys: hand })), of = (it) => worthOf(count, { shapes: dropArrows({ shapes: it.shapes }).shapes, route: changeRoute(it.route, (o) => { o.roles.clear(); o.start = o.end = null; }) }, true); // the drawing, whatever is said at «Шаги»
    const first = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data: d, faction: 'res', keys: hand });
    if (!first.next) continue;
    let p = { type: 'max', ...first.next };
    for (let k = 0; k < 3; k++) {
      // the player's word on the way of the throws
      for (let n = r.int(4); n > 0; n--) {
        const { plan: { links, portals } } = count(p), it = input(p, d, { thrown }), to = [() => turnLink(it, r.pick(links)), () => setRole(it, r.pick(portals), r.pick(['in', 'out'])), () => setEdge(it, r.pick(['start', 'end']), r.pick(portals))][r.int(3)]();
        if (to) p = { ...p, ...to };
      }
      // what is thrown spends a key; the map shows it
      if (k) for (const e of count(p).steps.flatMap((s) => s.todo).slice(0, r.int(5))) {
        if ([e.from, e.to].some((q) => d.portals.find((x) => coordKey(x) === q.key).faction !== 'res') || count(p).hurdles.some((h) => h.over.includes(e.id))) break;
        thrown = [...thrown, e.id]; had.add(e.from.key).add(e.to.key);
        const id = d.portals.find((x) => coordKey(x) === e.to.key).id;
        hand = new Map(hand).set(id, Math.max(0, hand.get(id) - 1));
        d = { ...d, links: [...d.links, { id: 't' + e.id, a: e.from, b: e.to, faction: 'res' }] };
      }
      if (r.chance(0.5)) { const q = r.pick(d.portals.filter((x) => x.faction === 'res' && !had.has(coordKey(x)))); if (q) { const kk = coordKey(q), on = (list) => list.some((x) => coordKey(x) === kk); d = { ...d, portals: d.portals.map((x) => (x === q ? { ...x, faction: 'enl' } : x)), links: d.links.filter((l) => !on([l.a, l.b])), fields: d.fields.filter((f) => !on(f.v)) }; } }
      if (r.chance(0.7)) { const faction = r.pick(['enl', 'res']), a = portalAt(`a${k}`, -700, r.next() * 1500, { faction }), b = portalAt(`b${k}`, 2200, r.next() * 1500, { faction }); d = { ...d, portals: [...d.portals, a, b], links: [...d.links, { id: `o${k}`, a, b, faction }] }; }
      const said = `seed ${seed}.${k}`, change = r.chance(0.3) ? { out: [r.pick(d.portals.filter((x) => !had.has(coordKey(x))))] } : {}, was = of(p), got = again(p, d, { change, thrown, keys: hand, anew: r.chance(0.5) });
      runs++;
      if (got.error) { assert.ok(['fields', 'few'].includes(got.error.code), `${said}: ${got.error.code}`); break; }
      const now = of(got.next), all = count(got.next), done = new Set(thrown);
      if (was.bars.size) hit++;
      assert.equal(now.bars.size, 0, said);
      assert.equal(all.total.fields, got.stats.fields, said);
      if (!change.out && !was.bars.size) assert.ok(now.fields >= was.fields, `${said}: ${was.fields} → ${now.fields}`);
      for (const id of thrown) assert.ok(all.marks.includes(id), `${said}: the mark of a thrown link`);
      for (const e of all.plan.links) if (!done.has(e.id)) {
        assert.ok(!(got.next.area.out ?? []).some((o) => [e.a.key, e.b.key].includes(coordKey(o))), `${said}: a link of a portal left out`);
      }
      p = { type: 'max', ...got.next };
    }
  }
  assert.ok(hit > 40 && runs > 200, `${hit} of ${runs}`);
});

test('a throw that can no longer be made takes others with it: all of them are left out, until none is impossible', () => {
  for (const [seed, capture] of [[242, true], [183, true], [134, true], [205, true], [392, false], [143, false], [403, false], [634, false]]) {
    const r = rng(seed * 53), d = district({ n: 14 + r.int(22), side: 1500, seed, neutral: 0.1, enemy: 0.1, links: 3 });
    const none = { shapes: [], route: null, area: null }, first = recalc({ recipe: emptyRecipe('nest', { ring: d.ring, capture }), plan: none, data: d, faction: 'res' });
    const p = { type: 'nest', ...first.next };
    const thrown = [], count = (x) => planSteps(input(x, d, { thrown }));
    // links thrown here and there, not in the order of the steps
    for (let k = 0; k < 2 + r.int(8); k++) {
      const n = count(p), bad = new Set(n.total.bad.map((b) => b.e.id)), can = n.steps.flatMap((s) => s.todo).filter((e) => !bad.has(e.id));
      if (!can.length) break;
      thrown.push((r.chance(0.2) ? can[0] : r.pick(can)).id);
    }
    const was = worthOf(count, p, capture), got = again(p, d, { thrown }), now = worthOf(count, got.next, capture);
    assert.ok(was.bars.size > 0, `seed ${seed}`);
    assert.equal(now.bars.size, 0, `seed ${seed}`);
    assert.ok(now.fields >= was.fields, `seed ${seed}: ${was.fields} → ${now.fields}`);
    assert.deepEqual(scraps(got.next, d, thrown), [], `seed ${seed}`);
    const kept = new Set(count(got.next).plan.links.map((e) => e.id));
    assert.ok(thrown.every((id) => kept.has(id)), `seed ${seed}: what is thrown stays`);
  }
});

test('«Планировать снос» and a link of the others across the base of a nest: it is planned to be taken down', () => {
  const p = plan('nest'), [a, b] = p.area.base, own = D.portals.filter((q) => p.area.base.some((x) => coordKey(x) === coordKey(q)));
  // through the middle of the base, square to it, with both ends far from the zone
  const [mx, my] = [(own[0].x + own[1].x) / 2, (own[0].y + own[1].y) / 2], [dx, dy] = [own[1].y - own[0].y, own[0].x - own[1].x], k = 4000 / Math.hypot(dx, dy);
  const across = (faction) => { const [u, v] = [portalAt('u', mx + dx * k, my + dy * k, { faction }), portalAt('v', mx - dx * k, my - dy * k, { faction })]; return { ...D, portals: [...D.portals, u, v], links: [...D.links, { id: 'uv', a: u, b: v, faction }] }; };
  const enemy = across('enl');
  assert.ok([...worth(p, enemy).bars.values()].some((e) => [e.a.key, e.b.key].includes(coordKey(a)) && [e.a.key, e.b.key].includes(coordKey(b))), 'it lies across the base');
  const no = again(p, enemy);
  assert.deepEqual([no.error?.code, no.error?.helps], ['base', true], '«Обходить» has nothing to go round by, and says what helps');
  const got = again(p, enemy, { change: { capture: true } });
  assert.ok(got.next, JSON.stringify(got.error));
  assert.equal(worth(got.next, enemy, true).bars.size, 0);
  assert.ok(steps(got.next, enemy).hurdles.length > 0, '«Шаги» have it taken down');
  assert.ok(got.stats.fields > 0);
  // a field of theirs with that link for a side goes with it
  const w = portalAt('w', mx + 9000, my + 9000, { faction: 'enl' }), [u, v] = enemy.portals.slice(-2);
  assert.ok(again(p, { ...enemy, portals: [...enemy.portals, w], links: [...enemy.links, { id: 'vw', a: v, b: w, faction: 'enl' }, { id: 'wu', a: w, b: u, faction: 'enl' }], fields: [{ id: 'f', v: [u, v, w], faction: 'enl' }] }, { change: { capture: true } }).next);
  // one's own is taken down by nobody
  assert.equal(again(p, across('res'), { change: { capture: true } }).error?.code, 'base');
});

test('a portal for whose link to the anchor there is no room is not in a new plan either', () => {
  // the anchor throws all of its links itself: eight, and there are more portals than that
  const plans = (d, type, base, said) => {
    const recipe = emptyRecipe(type, { ring: d.ring, base, ...said }), first = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
    const p = { type, ...first.next }, change = setRole(input(p, d), steps(p, d).plan.portals.find((q) => q.key === coordKey(base[0])), 'out');
    return recalc({ recipe, plan: { shapes: [], route: change.route, area: null }, data: d, faction: 'res' }).next;
  };
  let none = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const d = district({ n: 10 + (seed % 3), side: 1000, seed, neutral: 0 });
    for (const [type, base, said] of [['star', [middle(d)], { way: 'fan' }], ['star', [middle(d)], { way: 'wheel' }], ['nest', d.portals.slice(0, 2), {}]]) {
      const next = plans(d, type, base, said);
      if (!next) { none++; continue; }
      assert.deepEqual(scraps(next, d), [], `seed ${seed} ${type} ${said.way}`);
      assert.equal(worth(next, d).bars.size, 0);
    }
  }
  // a nest of nine: seven or eight portals whole, not nine
  const a = portalAt('a', 0, 0), b = portalAt('b', 1000, 0), tops = Array.from({ length: 9 }, (_, i) => portalAt('t' + i, 500, 100 + i * 90)), d = { portals: [a, b, ...tops], links: [], fields: [], corners: [], truncated: {}, side: 1000, ring: square(-10, -10, 1010, 1010) };
  assert.deepEqual(scraps(plans(d, 'nest', [a, b], {}), d), []);
  assert.ok(none < 6, `${none}`);
});

test('the vertices of before are kept for as many fields, not for fewer; and what is left out costs no fields', () => {
  for (const [seed, what, fields, ends] of [[82, 'nest', 26, 'Пd28,Пd0'], [187, 'nest', 8, 'Пd22,Пd2'], [6, 'fan', 24, 'Пd10,Пd13'], [28, 'nest', 27, 'Пd21,Пd17']]) {
    const r = rng(seed * 53), d = district({ n: 14 + r.int(22), side: 1500, seed, neutral: 0.1, enemy: 0.1, links: 3 + r.int(6) }), p = plan(what, {}, d);
    const now = steps(p, d), one = now.plan.links.find((e) => [e.a, e.b].every((q) => ends.split(',').includes(d.portals.find((x) => coordKey(x) === q.key).name))), change = skipLinks(input(p, d), now, [one.id]);
    // a link of the others comes up across the one that is left out
    const { a, b } = one, lat = (a.lat + b.lat) / 2, lng = (a.lng + b.lng) / 2, dx = (b.lng - a.lng) * 0.084, dy = (b.lat - a.lat) * 0.1485, put = (k) => ({ lat: +(lat + dx * k).toFixed(6), lng: +(lng - dy * k).toFixed(6) });
    const data = { ...d, links: [...d.links, { id: 'x', faction: 'enl', a: put(1), b: put(-1) }] };
    const got = again({ ...p, shapes: change.shapes ?? p.shapes, route: change.route }, data);
    assert.equal(got.stats.barred, 0);
    assert.ok(got.stats.fields >= fields, `seed ${seed} ${what}: ${got.stats.fields}`);
  }
});

test('a link the player has left out is no impossible throw, whatever lies across it', () => {
  const p = plan('fan'), data = crossed(D, middle(D).y + 130), bad = [...worth(p, data).bars.keys()];
  assert.ok(bad.length > 0);
  const count = (it) => planSteps(input(it, data));
  assert.equal(worthOf(count, p, false, undefined, new Set(bad)).bars.size, 0);
  assert.equal(worthOf(count, p, false, undefined, new Set(bad.slice(1))).bars.size, 1);
});

test('arcs: the quick look at the sides changes no answer', () => {
  // the crossing as it was worked out for every pair
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const slow = (p, q) => {
    const like = (U, V) => U.every((x, i) => Math.abs(x - V[i]) < 1e-9);
    if (like(p.A, q.A) || like(p.A, q.B) || like(p.B, q.A) || like(p.B, q.B)) return false;
    const L = cross(p.N, q.N), len = Math.hypot(...L);
    if (len < 1e-12) return false;
    const within = (x, P) => dot(cross(x.A, P), x.N) > 1e-12 && dot(cross(P, x.B), x.N) > 1e-12;
    return [1, -1].some((s) => { const P = L.map((x) => s * x / len); return within(p, P) && within(q, P); });
  };
  const r = rng(77);
  let yes = 0;
  for (const span of [0.002, 0.05, 3, 60]) for (let i = 0; i < 1500; i++) {
    const pt = () => [55 + (r.next() - 0.5) * span, 37 + (r.next() - 0.5) * span * 1.6], [a, b, c, e] = [pt(), pt(), pt(), pt()];
    const p = greatArc(a, b), q = greatArc(c, i % 10 ? e : a), got = arcsCross(p, q);
    assert.equal(!!got, slow(p, q), JSON.stringify([a, b, c, e]));
    yes += !!got;
  }
  assert.ok(yes > 700);
});

test('the numbers of «Параметры» by the steps from the worker are those of the steps counted here', async () => {
  const p = plan('fan'), recipe = recipeOf(p), keys = new Map(D.portals.map((q) => [q.id, 1])), got = [];
  const { packed } = await import('../src/plugins/plan-aside.js');
  globalThis.self = { postMessage: (m) => got.push(structuredClone(m)) };
  await import('../src/plugins/calc-worker.js');
  const data = packed({ ...D, names: new Map(), wholes: new Map([[coordKey(D.portals[0]), 5]]), sinces: new Map() }), asked = { ...input(p), thrown: [], tasks: new Map(), keys, names: new Map(), data };
  self.onmessage({ data: structuredClone({ aside: { input: asked } }) });
  const numbers = numbersOf(wrapSteps(got[0].steps, asked), recipe);
  assert.deepEqual(numbers, numbersOf(steps(p, D, { stock: (id) => keys.get(id) ?? 0 }), recipe));
  assert.ok(numbers.used > 30);
  const error = console.error; console.error = () => {};
  self.onmessage({ data: { aside: { input: { shapes: null } } } });
  console.error = error;
  assert.deepEqual(got[1], { failed: true });
});
