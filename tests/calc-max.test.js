import test from 'node:test';
import assert from 'node:assert/strict';
import { calcGround, openOnly } from '../src/plugins/calc-base.js';
import { calcShapes } from '../src/plugins/calc-shapes.js';
import { purseOf } from '../src/plugins/calc-keys.js';
import { allowed } from '../src/plugins/calc-common.js';
import { emptyShare, facesOf, maximum } from '../src/plugins/calc-max.js';
import { meshOf, pairsOf } from '../src/plugins/calc-mesh.js';
import { emptyRecipe } from '../src/plugins/plan-recipe.js';
import { calcOf } from '../src/plugins/plan-route.js';
import { linkInRing } from '../src/plugins/ring.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { arcsCross, greatArc } from '../src/map/geo.js';
import { at, district, KINDS, portalAt, square } from './fixtures/districts.js';
import { build, razed, walk } from './fixtures/calc-run.js';
import { shorter } from '../src/plugins/calc-walk.js';
import { BEFORE } from './fixtures/max-before.js';
import { districtOf, groundOf } from './fixtures/max-run.js';
import { rng } from './fixtures/random-plans.js';

const QUICK = { effort: 0.03 }; // for the rules any mesh will do
const max = (d, said = {}, more = {}) => build(d, 'max', said, { ...QUICK, ...more });
const points = (b) => b.made.throws.map((t) => t.map((i) => b.g.list[i]));
function fine(b, d, said, more = {}) {
  assert.deepEqual(b.now.total.bad.map((x) => x.e.id), [], `throws that can't be made ${said}`);
  assert.equal(b.now.total.fields, b.made.fields.length, `fields ${said}`);
  assert.deepEqual([b.made.gone.length, b.made.turned], [0, 0], `throws the order itself counts on ${said}`);
  assert.equal(walk(b.shapes, d, { left: razed(b.g), said, ...more }), b.made.fields.length, `fields, throw by throw ${said}`);
}

test('М1: what is worked out is what «Земля» comes to, and can be built throw by throw', () => {
  let none = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed), n = 5 + r.int(seed % 10 ? 60 : 160);
    const d = district({ kind: KINDS[seed % 4], n, side: 800 + r.int(3000), seed, enemy: 0.2 * r.next(), links: r.int(n / 5), own: r.int(6), low: 0.2 });
    const b = max(d, { capture: r.chance(0.4) });
    if (!b.made) { none++; continue; }
    fine(b, d, `seed ${seed}`);
  }
  assert.ok(none < 6);
});

// a few portals by hand: a base, three over it one above the other
const BASE = [portalAt('a', 0, 0), portalAt('b', 1000, 0)], OVER = [200, 400, 600].map((y, i) => portalAt('o' + i, 500, y));
const hand = (portals, more = {}) => ({ portals, links: [], fields: [], corners: [], truncated: {}, observedAt: 1, ring: square(-50, -50, 1050, 1050), side: 1000, ...more });
const line = (a, b) => ({ id: a.id + b.id, a, b, faction: 'res' });
test('a few portals: every field there can be; a side of one\'s own that stands is not thrown again, a field that stands is no field of the plan', () => {
  const [a, b] = BASE, c = OVER[2], one = max(hand([a, b, c]));
  assert.deepEqual([one.made.fields.length, one.made.throws.length], [1, 3]);
  const all = max(hand([a, b, ...OVER]));
  assert.deepEqual([all.made.fields.length, all.made.throws.length], [7, 9]);
  fine(all, hand([a, b, ...OVER]), 'five');
  const ready = hand([a, b, c], { links: [line(a, b)] }), got = max(ready);
  fine(got, ready, 'a ready side');
  assert.deepEqual([got.made.fields.length, got.made.throws.length], [1, 2]);
  assert.equal(got.now.plan.links.length, 2);
  assert.equal(max(hand([a, b, c], { links: [line(a, b)], fields: [{ id: 'f', v: [a, b, c], faction: 'res' }] })).made, null);
  // five in a ring whose sides all stand: only the links across it are thrown, and a field is a triangle
  const five = [[0, 0], [600, -200], [1000, 400], [500, 900], [-20, 600]].map(([x, y], i) => portalAt('r' + i, x, y)), ring = { ring: square(-300, -300, 1300, 1300), links: five.map((p, i) => line(p, five[(i + 1) % 5])) };
  const round = max(hand(five, ring));
  fine(round, hand(five, ring), 'a ring');
  assert.deepEqual([round.made.fields.length, round.made.throws.length], [3, 2]);
});

test('eighteen portals that forty fields can stand on', () => {
  const portals = [[2646, 7578], [2572, 7450], [2190, 7417], [2150, 8055], [1870, 7120], [1802, 6889], [1918, 8089], [1650, 8410], [1536, 8708], [1893, 9082], [1796, 9439], [1222, 8759], [1561, 7668], [1560, 7350], [1530, 7100], [1400, 7600], [1164, 7325], [1140, 7040]]
    .map(([lat, lng]) => [38.03 + lat / 1e6, -78.47 - lng / 1e6]).map(([lat, lng], i) => ({ id: 'p' + i, name: '', lat, lng, faction: 'res', level: 8, resoCount: 8 }));
  const d = hand(portals, { ring: [[38.03, -78.481], [38.03, -78.475], [38.034, -78.475], [38.034, -78.481]].map(([lat, lng]) => ({ lat, lng })) }), b = build(d, 'max');
  assert.deepEqual(b.now.total.bad, []);
  assert.ok(b.now.total.fields >= 40, `${b.now.total.fields}`);
});

test('links in the way: one\'s own is never taken down; another\'s goes by where its end is, not by whose portal it is', () => {
  const [a, b] = BASE, c = OVER[2], x = portalAt('x', 500, 3000, { faction: 'enl' }), y = portalAt('y', 500, -3000, { faction: 'enl' }), near = { ...c, lat: c.lat + 2e-7 };
  const over = (faction, from = portalAt('z', 480, 100, { faction: 'enl' })) => hand([a, b, c, x, y], { links: [{ id: 'l', a: from, b: y, faction }] });
  const made = (d, capture) => max(d, { capture }).made?.fields.length ?? 0;
  // it lies across the base
  assert.equal(made(over('res'), true), 0);
  assert.deepEqual([made(over('enl'), false), made(over('enl'), true)], [0, 1]);
  assert.equal(made(hand([a, b, c, x, y], { links: [{ id: 'l', a: x, b: y, faction: 'enl' }] }), true), 0, 'it passes through');
  // the end of a link a little off its portal
  const theirs = hand([a, b, { ...c, faction: 'enl' }, y], { links: [{ id: 'l', a: near, b: y, faction: 'enl' }] });
  assert.deepEqual([made(theirs, false), made(theirs, true)], [0, 1]);
  // nobody knows whose the player is: nothing is taken down
  const g = calcGround({ type: 'max', recipe: { ...theirs, ...emptyRecipe('max', { ring: theirs.ring, capture: true }) }, data: theirs, faction: null });
  assert.equal(maximum(g), null);
});

test('М2: on 40 districts no fewer fields than before, and by 40 % more in all', () => {
  let was = 0, is = 0;
  for (const [how, n, fields] of BEFORE) fields.forEach((old, i) => {
    const d = districtOf({ kind: KINDS[i], n, how, seed: 11 + i }), now = maximum(groundOf(d)).fields.length;
    assert.ok(now >= old * 0.97, `${KINDS[i]}, ${n} ${how}: ${old} → ${now}`);
    was += old; is += now;
  });
  assert.ok(is >= was * 1.41, `${was} → ${is}`);
  // the first mesh of this one has no hole, and yet can't be thrown whole
  assert.ok(maximum(groundOf(districtOf({ kind: 'streets', n: 30, how: 'clean', seed: 12 }))).fields.length >= 69);
});

test('М3: the mesh is full; ordered, with nothing in the way, it leaves next to no hole', () => {
  let holes = 0, full = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const d = districtOf({ kind: KINDS[seed % 4], n: 40 + seed * 4, how: seed % 3 ? 'clean' : 'busy', seed }), g = groundOf(d), P = pairsOf(g), mesh = meshOf(P);
    mesh.anneal({ moves: 20000, heat: 1.2 });
    const arc = (p) => { const [a, b] = [g.list[Math.floor(p / P.N)], g.list[p % P.N]]; return greatArc([a.lat, a.lng], [b.lat, b.lng]); };
    const arcs = mesh.pairs.map(arc);
    for (const p of P.all) if (!mesh.has(p)) assert.ok(arcs.some((x) => arcsCross(x, arc(p))), `${seed}: a link more fits in`);
    arcs.forEach((x, i) => assert.ok(!arcs.slice(i + 1).some((y) => arcsCross(x, y)), `${seed}: two links cross`));
    if (!(seed % 3)) continue;
    const share = emptyShare(g, maximum(g).fields);
    assert.ok(share <= 0.055, `${seed}: ${share}`);
    holes += share; full++;
  }
  assert.ok(holes <= full * 0.01, `${holes} of ${full}`);
  // with keys of every third portal alone there are others in the triangles, and still nothing crosses
  for (let seed = 1; seed <= 12; seed++) {
    const g = groundOf(district({ kind: KINDS[seed % 4], n: 50, seed, enemy: 0.2, links: 6, own: 6 })), P = pairsOf(g, (i, j) => j % 3 === 0 && g.can(i, j)), mesh = meshOf(P);
    mesh.anneal({ moves: 8000, heat: 1.2 });
    const arcs = mesh.pairs.map((p) => { const [a, b] = [g.list[Math.floor(p / P.N)], g.list[p % P.N]]; return greatArc([a.lat, a.lng], [b.lat, b.lng]); });
    arcs.forEach((x, i) => assert.ok(!arcs.slice(i + 1).some((y) => arcsCross(x, y)), `${seed}: two links cross`));
  }
});

test('М4: the same plan in whatever order the map has the portals and the links, and time after time', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const d = district({ kind: KINDS[seed % 4], n: 60, seed, enemy: 0.15, links: 8, own: 14 }), b = max(d);
    const thrown = points(b).slice(0, 12), far = { ...d, portals: [...d.portals].reverse(), links: [...d.links].reverse(), fields: [...d.fields].reverse() };
    assert.deepEqual(max(d).shapes, b.shapes);
    assert.deepEqual(max(far).shapes, b.shapes);
    // links with ends that no portal of the map is known at
    const less = (x) => ({ ...x, portals: x.portals.filter((p) => p.x > 500) });
    assert.deepEqual(max(less(far), {}, { thrown }).shapes, max(less(d), {}, { thrown }).shapes);
  }
});

test('М5: «Только с имеющимися ключами»: to no portal more throws than keys, and as good as every key works', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 36, 82]) {
    const r = rng(seed), d = district({ kind: KINDS[seed % 4], n: 50, seed, enemy: seed % 2 ? 0.15 : 0, links: seed % 2 ? 6 : 0 });
    const keys = new Map(d.portals.filter(() => r.chance(0.7)).map((p) => [p.id, 1 + r.int(4)])), b = max(d, { owned: true }, { stock: (id) => keys.get(id) ?? 0 });
    fine(b, d, `seed ${seed}`);
    const to = new Map();
    for (const [, p] of points(b)) to.set(p.id, (to.get(p.id) ?? 0) + 1);
    for (const [id, n] of to) assert.ok(n <= (keys.get(id) ?? 0), `seed ${seed}: ${n} throws to ${id}, ${keys.get(id) ?? 0} keys`);
    const all = max(d).made, some = [...keys.values()].reduce((s, n) => s + n, 0);
    assert.ok(b.made.fields.length >= Math.min(all.fields.length, some) * 0.5, `seed ${seed}: ${b.made.fields.length} of ${all.fields.length}, ${some} keys`);
    const throws = points(b).map(([from, to]) => ({ from, to })), hand = new Map(d.portals.map((p) => [coordKey(p), keys.get(p.id) ?? 0]));
    assert.equal(allowed(b.recipe, throws, (key) => hand.get(key)).length, throws.length);
    const sides = new Set(b.made.fields.flatMap(([i, j, k]) => [[i, j], [j, k], [k, i]].map((t) => t.sort().join())));
    assert.ok(b.made.throws.every((t) => sides.has([...t].sort().join())), `seed ${seed}: a key spent for nothing`);
    const one = coordKey(throws[0].to);
    assert.equal(allowed(b.recipe, throws, (key) => hand.get(key) - (key === one && hand.get(key) - to.get(throws[0].to.id) + 1)).length, throws.length - 1, 'one key fewer');
    assert.equal(allowed({ ...b.recipe, out: [throws[0].to] }, throws).length, throws.filter((t) => ![t.from, t.to].some((p) => coordKey(p) === one)).length, 'its portal left out');
  }
  assert.equal(max(district({ n: 20 }), { owned: true }, { stock: () => 0 }).made, null, 'no key at all');
});

test('few keys: triangles of their own rather than a mesh with nothing closed in it', () => {
  // keys of each portal, fields for a portal at least: a mesh thinned to the keys gave 0.12 and 0.57
  for (const [each, least] of [[1, 0.24], [2, 0.7]]) {
    let fields = 0, portals = 0;
    for (const seed of [1, 2, 3, 4]) {
      const d = district({ kind: KINDS[seed % 4], n: 60, seed, neutral: 0 }), b = build(d, 'max', { owned: true }, { stock: () => each, effort: 0.2 }), to = new Map();
      fine(b, d, `${each}, seed ${seed}`);
      for (const [, p] of points(b)) to.set(p.key, (to.get(p.key) ?? 0) + 1);
      assert.ok([...to.values()].every((n) => n <= each), `${each}, seed ${seed}: no more throws than keys`);
      fields += b.made.fields.length; portals += d.portals.length;
    }
    assert.ok(fields >= portals * least, `${each}: ${fields} on ${portals} portals`);
  }
});

test('by the keys in hand nothing comes only where there are none for a single triangle', () => {
  let none = 0, one = 0;
  // in the last of them the search itself finds nothing
  for (const seed of [...Array.from({ length: 150 }, (_, k) => k + 1), 474, 479, 679, 804, 1224, 1786]) {
    const r = rng(seed), d = district({ n: r.pick([10, 14, 30, 60]), kind: KINDS[seed % 4], side: 900, seed, links: r.pick([0, 3, 6]), enemy: 0.2, own: r.pick([0, 3]) });
    const owned = r.chance(0.8), keys = new Map(d.portals.map((p) => [p.id, r.chance(r.pick([0.85, 0.93])) ? 0 : 1 + r.int(2)])), roles = new Map();
    for (const p of d.portals) if (r.chance(0.3)) roles.set(coordKey(p), r.pick(['in', 'out']));
    const b = max(d, { owned }, { roles, ...(owned && { stock: (id) => keys.get(id) }) }), { g } = b, enough = (t, end, has) => t.every((x) => has(x[end]) >= t.filter((y) => y[end] === x[end]).length);
    let any = false;
    for (let i = 0; i < g.n; i++) for (let j = 0; j < i && !any; j++) for (let k = 0; k < j && !any; k++) {
      const sides = [[i, j], [j, k], [k, i]].filter((t) => !g.standing.some((s) => t.every((p) => s.includes(p))));
      for (let w = 0; sides.length && w < 1 << sides.length; w++) {
        const t = sides.map(([p, q], n) => (w >> n & 1 ? [q, p] : [p, q]));
        any ||= t.every(([p, q]) => g.can(p, q)) && enough(t, 0, (p) => g.room[p]) && (!owned || enough(t, 1, (p) => keys.get(g.list[p].id)));
      }
    }
    assert.equal(!!b.made, any, `seed ${seed}`);
    if (any) one++; else none++;
  }
  assert.ok(one > 20 && none > 20, `${one}, ${none}`);
});

test('a shorter way for the same throws: as many fields, every one of them possible', () => {
  let was = 0, now = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const d = district({ kind: KINDS[seed % 4], n: 50, seed, enemy: 0.1, links: 4, own: 3 }), { g, made } = max(d), r = rng(seed), P = pairsOf(g, g.can);
    // the visits thrown about as far as the fields allow
    let throws = made.throws, path = made.path;
    for (let k = 0; k < 400; k++) {
      const next = [...throws], [t] = next.splice(r.int(next.length), 1);
      next.splice(r.int(next.length + 1), 0, t);
      const got = g.run(next);
      if (!got.gone.length && !got.turned && got.fields.length === made.fields.length) { throws = next; path = got.path; }
    }
    const less = shorter(P, facesOf(g, P, { pairs: [...P.fixed, ...throws.map(P.pair)] }), throws), got = g.run(less), name = (t) => t.join('>');
    assert.deepEqual([got.gone.length, got.turned, got.fields.length], [0, 0, made.fields.length], `seed ${seed}`);
    assert.deepEqual(less.map(name).sort(), throws.map(name).sort());
    was += path; now += got.path;
  }
  assert.ok(now < was * 0.7, `${Math.round(was)} m, then ${Math.round(now)} m`);
});

test('a key is kept for as many links as there can be: against a search through all the ways', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed), n = 5, ends = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (r.chance(0.6)) ends.push([i, j]);
    const keys = Array.from({ length: n }, () => r.int(3)), shut = new Set(ends.flatMap((_, e) => [0, 1].filter(() => r.chance(0.15)).map((k) => e * 2 + k)));
    const takes = (e, p) => !shut.has(e * 2 + ends[e].indexOf(p)), most = (e, left) => {
      if (e === ends.length) return 0;
      let top = most(e + 1, left);
      for (const p of ends[e]) if (left[p] && takes(e, p)) { left[p]--; top = Math.max(top, 1 + most(e + 1, left)); left[p]++; }
      return top;
    };
    const purse = purseOf(ends, takes, keys), kept = ends.map((_, e) => e).filter((e) => !purse.keep(e));
    assert.equal(kept.length, most(0, [...keys]), `seed ${seed}`);
    // and each is thrown with a key, whatever comes first
    const left = [...keys];
    for (const e of kept.reverse()) { const p = ends[e].find((q) => takes(e, q) && purse.spend(e, q)); assert.ok(p != null, `seed ${seed}`); left[p]--; }
    assert.ok(left.every((k) => k >= 0));
  }
});

test('М7: a zone with a notch, a portal that doesn\'t reach, roles and arrows', () => {
  const ring = [at(-30, -30), at(2030, -30), at(2030, 2030), at(1000, 700), at(-30, 2030)], within = linkInRing(ring);
  for (let seed = 1; seed <= 5; seed++) {
    const d = district({ n: 50, seed, neutral: 0 }), b = max(d, { ring });
    fine(b, d, `notch ${seed}`);
    assert.ok(b.made.throws.length > 40);
    for (const [p, q] of points(b)) assert.ok(within(p, q), `a link out of the zone ${seed}`);
    // 160 m · 1.5⁴ and less: nothing but its neighbours
    const weak = { ...d, portals: d.portals.map((p, i) => (i % 5 ? p : { ...p, level: 0.5 })) }, w = max(weak);
    fine(w, weak, `weak ${seed}`);
    const roles = new Map(d.portals.slice(0, 12).map((p, i) => [coordKey(p), i % 2 ? 'in' : 'out'])), arrows = new Map(points(max(d)).slice(5, 15).filter((t) => !t.some((p) => roles.has(p.key))).map(([p, q]) => [linkKey(p, q), q.key]));
    const m = max(d, {}, { roles, arrows });
    fine(m, d, `roles ${seed}`);
    for (const [p, q] of points(m)) {
      assert.notEqual(roles.get(p.key), 'in', 'thrown from a portal that is only thrown to');
      assert.notEqual(roles.get(q.key), 'out', 'thrown to a portal that only throws');
      const arrow = arrows.get(linkKey(p, q));
      if (arrow) assert.equal(p.key, arrow, 'against the arrow');
    }
  }
});

test('М8: a field that stays over a part of the zone: nothing under it is in the plan, nothing is to be taken down', () => {
  const S = 2000;
  for (let seed = 1; seed <= 8; seed++) {
    const d = district({ n: 50, side: S, seed, neutral: 0 }), v = [[-900, -900], [S * 0.95, -500], [-500, S * 0.9]].map(([x, y], i) => portalAt('e' + i, x, y, { faction: 'enl' }));
    const data = { ...d, portals: [...d.portals, ...v], links: v.map((a, i) => ({ id: 'e' + i, a, b: v[(i + 1) % 3], faction: 'enl' })), fields: [{ id: 'f', v, faction: 'enl' }] };
    for (const capture of [false, true]) {
      const b = max(data, { capture });
      fine(b, data, `${seed}`);
      assert.ok(b.g.zoned.under > 0);
      assert.equal(b.now.hurdles.length, 0);
      assert.ok(points(b).flat().every((p) => !b.g.lost(b.g.index.get(p.key))));
    }
  }
});

// a field of one's own over a part of the zone, by portals nearest to these places
function lidded(d, places) {
  const v = [];
  for (const [x, y] of places) v.push(d.portals.filter((p) => p.faction === 'res' && !v.includes(p)).reduce((a, p) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(a.x - x, a.y - y) ? p : a)));
  return { ...d, links: v.map((a, i) => ({ id: 'o' + i, a, b: v[(i + 1) % 3], faction: 'res' })), fields: [{ id: 'own', v, faction: 'res' }] };
}
test('portals under a field of one\'s own are in the plan: thrown to, never from', () => {
  const S = 1500;
  let seen = 0;
  for (let seed = 1; seed <= 14; seed++) {
    const places = [[[0, 0], [S, 0], [S / 2, S]], [[S * 0.3, S * 0.3], [S * 0.7, S * 0.3], [S * 0.5, S * 0.7]]][seed % 2], d = lidded(district({ kind: KINDS[seed % 4], n: 40, side: S, seed }), places), b = max(d, {}, { effort: 0.2 }), v = d.fields[0].v;
    fine(b, d, `${seed}`);
    const covered = d.portals.filter((p) => b.g.shut(b.g.index.get(coordKey(p)))), to = points(b).map(([, p]) => p.key), less = maximum({ ...b.g, use: (i) => b.g.use(i) && !b.g.shut(i) }, { effort: 0.2 });
    if (!covered.length) continue;
    seen++;
    assert.ok(covered.some((p) => to.includes(coordKey(p))), `${seed}: thrown to`);
    assert.ok(b.made.fields.length > less.fields.length, `${seed}: ${less.fields.length} without them, ${b.made.fields.length} with`);
    assert.ok(points(b).every(([from, p]) => !covered.some((q) => coordKey(q) === from.key) && (!covered.some((q) => coordKey(q) === p.key) || v.some((q) => coordKey(q) === from.key))), `${seed}: from its corners`);
    assert.equal(b.g.zoned.under, 0, 'all of them can be reached');
    // the corners are out of the zone: nobody can throw to what is under it
    const far = [[-900, -900], [S * 0.95, -600], [-600, S * 0.9]].map(([x, y], i) => portalAt('w' + i, x, y)), out = { ...d, portals: [...d.portals, ...far], links: far.map((a, i) => ({ id: 'w' + i, a, b: far[(i + 1) % 3], faction: 'res' })), fields: [{ id: 'w', v: far, faction: 'res' }] }, q = max(out);
    fine(q, out, `${seed}, corners out`);
    assert.equal(q.g.zoned.under, d.portals.filter((p) => q.g.shut(q.g.index.get(coordKey(p)))).length);
  }
  assert.ok(seen > 9);
});

test('a large field of one\'s own: never fewer fields than without the portals under it', () => {
  let more = 0;
  for (const seed of [1, 6, 9, 11, 3, 8, 15]) {
    const S = 2000, d = lidded(district({ kind: KINDS[seed % 4], n: 120, side: S, seed, neutral: 0 }), [[S * 0.02, S * 0.02], [S * 0.98, S * 0.04], [S / 2, S * 0.98]]), g = groundOf(d);
    const [all, less] = [g, openOnly(g)].map((x) => maximum(x, { effort: 0.1 }).fields.length);
    assert.ok(all >= less, `seed ${seed}: ${all}, ${less} without them`);
    more += all > less;
  }
  assert.ok(more >= 2, `${more}`);
});

test('М9: thrown links stay in the plan, whatever is left out, and those portals get no new ones', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const r = rng(seed), d = district({ kind: KINDS[seed % 4], n: 14 + r.int(40), side: 1800, seed, neutral: 0 }), b = max(d);
    const thrown = points(b).slice(0, Math.round(b.made.throws.length * 0.3)), ends = [...new Set(thrown.flat().map((p) => p.key))], one = r.pick(ends);
    const spot = d.portals.find((p) => coordKey(p) === one), out = seed % 2 ? [spot] : [];
    const ring = seed % 2 ? d.ring : spot.x < 900 ? square(spot.x + 5, -30, 1830, 1830) : square(-30, -30, spot.x - 5, 1830);
    const data = { ...d, links: seed % 3 ? thrown.map(([a, c], i) => ({ id: 't' + i, a, b: c, faction: 'res' })) : [] };
    const from = (g) => b.made.throws.map((t) => t.map((i) => g.index.get(b.g.list[i].key) ?? -1)).filter((t) => t.every((i) => i >= 0));
    for (const old of [false, true]) {
      const g = groundOf(data, { out, ring }, { thrown }), q = max(data, { out, ring }, { thrown, ...(old && { from: from(g) }) }), said = `${seed} ${old}`;
      if (!q.made) continue;
      const have = calcOf(q.shapes);
      fine(q, data, said, { thrown });
      for (const [a, c] of thrown) assert.equal(have.get(linkKey(a, c))?.from, a.key, `the way it was thrown ${said}`);
      assert.equal(q.now.standing.size, thrown.length, said);
      const early = new Set(thrown.map(([a, c]) => linkKey(a, c)));
      for (const p of points(q)) if (!early.has(linkKey(...p))) for (const e of p) {
        assert.ok(!out.some((o) => coordKey(o) === e.key), `a new link of a portal left out ${said}`);
        assert.ok(q.g.list[q.g.index.get(e.key)].zone, `a new link outside the zone ${said}`);
      }
    }
  }
});

test('from the present drawing alone: a part of it thrown, no fewer fields', () => {
  let was = 0, is = 0;
  for (let seed = 1; seed <= 6; seed++) for (const share of [0, 0.3, 0.6]) {
    const d = districtOf({ kind: KINDS[seed % 4], n: 40, how: seed % 2 ? 'busy' : 'clean', seed }), b = build(d, 'max', {}, { effort: 0.2 }), thrown = points(b).slice(0, Math.round(b.made.throws.length * share));
    const q = build(d, 'max', {}, { thrown, from: b.made.throws });
    fine(q, d, `${seed} ${share}`, { thrown });
    assert.ok(q.made.fields.length >= b.made.fields.length * 0.9, `${seed} ${share}: ${b.made.fields.length} → ${q.made.fields.length}`);
    was += b.made.fields.length; is += q.made.fields.length;
  }
  assert.ok(is >= was * 0.99, `${was} → ${is}`);
});

test('«Планировать снос»: what has an end in the zone may be crossed, what passes through not, one\'s own never', () => {
  let more = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const d = districtOf({ kind: KINDS[seed % 4], n: 50, how: 'busy', seed }), wall = [portalAt('w1', -500, 900, { faction: 'enl' }), portalAt('w2', 2500, 1100, { faction: 'enl' })], mine = d.portals.filter((p) => p.faction === 'res').slice(0, 2);
    const own = { id: 'own', a: mine[0], b: mine[1], faction: 'res' }, crossed = (l) => d.links.some((x) => arcsCross(...[l, x].map(({ a, b }) => greatArc([a.lat, a.lng], [b.lat, b.lng]))));
    const data = { ...d, portals: [...d.portals, ...wall], links: [...d.links, { id: 'wall', a: wall[0], b: wall[1], faction: 'enl' }, ...(crossed(own) ? [] : [own])] };
    const no = max(data), yes = max(data, { capture: true });
    fine(no, data, `${seed}`); fine(yes, data, `${seed}, with razing`);
    assert.deepEqual(no.now.hurdles, []);
    assert.ok(yes.now.hurdles.every((h) => h.link?.id !== 'wall' && h.link?.id !== 'own' && h.id !== 'wall' && h.id !== 'own'));
    more += yes.made.fields.length - no.made.fields.length;
  }
  assert.ok(more > 100, `${more} fields more`);
});

test('too long: the best of what there is by then, and it is said; ended from outside by progress; no field: null', () => {
  const d = district({ n: 80, seed: 4 }), g = groundOf(d);
  let t = 0;
  const cut = maximum(g, { now: () => (t += 100), guard: 2000 });
  assert.equal(cut.stopped, true);
  assert.deepEqual([cut.gone.length, cut.fields.length > 60], [0, true]);
  assert.equal(build(d, 'max', {}, { now: () => (t += 100), guard: 2000 }).now.total.bad.length, 0);
  assert.equal(maximum(g, QUICK).stopped, false);
  const seen = [];
  maximum(g, { from: cut.throws, fresh: true, ...QUICK, progress: (x) => seen.push(x) });
  assert.ok(seen.length > 5 && seen.every((x, i) => x >= (seen[i - 1] ?? 0) && x <= 1.0001) && seen.at(-1) === 1, seen.join(' '));
  assert.throws(() => maximum(g, { progress: () => { throw new Error('stop'); } }), /stop/);
  const line = { ...d, portals: [0, 1, 2, 3].map((i) => portalAt('l' + i, 0, i * 300)), links: [], fields: [] };
  assert.equal(max(line).made, null, 'all on one line');
  assert.equal(max({ ...line, portals: line.portals.slice(0, 2) }).made, null);
});
