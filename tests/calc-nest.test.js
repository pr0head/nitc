import test from 'node:test';
import assert from 'node:assert/strict';
import { calcGround } from '../src/plugins/calc-base.js';
import { nest, pickAnchors } from '../src/plugins/calc-nest.js';
import { emptyRecipe } from '../src/plugins/plan-recipe.js';
import { calcOf } from '../src/plugins/plan-route.js';
import { coordKey, fieldTest, linkKey } from '../src/game/link-rules.js';
import { arcsCross, greatArc } from '../src/map/geo.js';
import { at, district, KINDS, portalAt, square } from './fixtures/districts.js';
import { build, middle, razed, walk } from './fixtures/calc-run.js';
import { rng } from './fixtures/random-plans.js';

const points = (b) => b.made.throws.map((t) => t.map((i) => b.g.list[i]));
function fine(b, d, said, more = {}) {
  assert.deepEqual(b.now.total.bad.map((x) => x.e.id), [], `throws that can't be made ${said}`);
  assert.equal(b.now.total.fields, b.made.fields.length, `fields ${said}`);
  assert.equal(walk(b.shapes, d, { left: razed(b.g), said, ...more }), b.made.fields.length, `fields, throw by throw ${said}`);
}

// a portal that takes links throws none but to another such one; one that throws takes them when it has thrown its eight, or from another such one
function heeded(b, roles) {
  const n = new Map();
  for (const [p, t] of points(b)) {
    const [from, to] = [roles.get(p.key), roles.get(t.key)];
    if (from !== to) { assert.notEqual(from, 'in'); if (to === 'out') assert.equal(n.get(t.key), 8); }
    n.set(p.key, (n.get(p.key) ?? 0) + 1);
  }
}

test('Н1: what is worked out is what «Земля» comes to, and can be built throw by throw', () => {
  for (let seed = 1; seed <= 160; seed++) {
    const r = rng(seed), n = 5 + r.int(seed % 10 ? 60 : 150);
    const d = district({ kind: KINDS[seed % 4], n, side: 800 + r.int(3000), seed, enemy: 0.2 * r.next(), links: r.int(n / 5), own: r.int(6), low: 0.2 });
    const mine = r.shuffle(d.portals.filter((p) => p.faction !== 'enl')), b = build(d, 'nest', { base: mine.slice(0, seed % 3), capture: r.chance(0.4), tie: r.chance(0.6) });
    if (b.made) fine(b, d, `seed ${seed}`);
  }
});

test('Н2: as many layers as the search through all of them finds, on 12 portals', () => {
  // the deepest nest over a and b on one bank, field by field
  const deepest = (d, a, b, tops) => {
    const inner = (p, q) => fieldTest([a, b, p])(q), memo = new Map();
    const of = (p) => { if (!memo.has(p)) memo.set(p, 1 + Math.max(0, ...tops.filter((q) => q !== p && inner(p, q)).map(of))); return memo.get(p); };
    return Math.max(0, ...tops.map(of));
  };
  const bankOf = (a, b, p) => Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
  const all = (d, a, b) => [1, -1].reduce((n, s) => n + deepest(d, a, b, d.portals.filter((p) => p !== a && p !== b && bankOf(a, b, p) === s)), 0);
  let cases = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const d = district({ kind: KINDS[seed % 4], n: 12, side: 1500, seed, neutral: 0 }), [a, b] = d.portals;
    // a portal on the very line of a link is another matter
    if (d.portals.some((p) => d.portals.some((q) => d.portals.some((x) => p !== q && x !== p && x !== q && Math.abs((q.x - p.x) * (x.y - p.y) - (q.y - p.y) * (x.x - p.x)) < 0.2 * Math.hypot(q.x - p.x, q.y - p.y))))) continue;
    cases++;
    assert.equal(build(d, 'nest', { base: [a, b] }).made.layers, all(d, a, b), `two anchors ${seed}`);
    assert.equal(build(d, 'nest', { base: [a] }).made.layers, Math.max(...d.portals.filter((p) => p !== a).map((p) => all(d, a, p))), `one ${seed}`);
    const most = Math.max(...d.portals.flatMap((p, i) => d.portals.slice(i + 1).map((q) => all(d, p, q))));
    assert.equal(build(d, 'nest', {}).made.layers, most, `none ${seed}`);
  }
  assert.ok(cases > 40, cases);
});

test('Н3: linked, n layers are 3n − 2 fields, else n', () => {
  const [a, b] = [portalAt('a', 0, 0), portalAt('b', 1000, 0)], tops = Array.from({ length: 9 }, (_, i) => portalAt('v' + i, 500 + (i % 2 ? 7 : -7), 100 + i * 90));
  const d = { portals: [a, b, ...tops], links: [], fields: [], corners: [], truncated: {}, side: 1000, ring: square(100, 50, 900, 950) };
  for (let n = 1; n <= 9; n++) {
    const data = { ...d, portals: [a, b, ...tops.slice(0, n)] };
    const [with_, without] = [true, false].map((tie) => build(data, 'nest', { base: [a, b], tie }));
    fine(with_, data, 'linked'); fine(without, data, 'not');
    assert.equal(with_.made.fields.length, 3 * n - 2);
    assert.equal(without.made.fields.length, n);
    assert.equal(with_.made.throws.length, 3 * n);
    assert.deepEqual(points(with_)[0].map((p) => p.id), ['a', 'b']);
    assert.deepEqual(points(build(data, 'nest', { base: [a, b] }, { start: with_.g.index.get(coordKey(b)) }))[0].map((p) => p.id), ['b', 'a'], 'thrown from where the player begins');
  }
});

test('Н4: portals on both banks make two nests on one base; a zone over the base does too', () => {
  const [a, b] = [portalAt('a', 0, 1000), portalAt('b', 1000, 1000)], tops = [1, 2, 3].flatMap((i) => [portalAt('n' + i, 500, 1000 + i * 100), portalAt('s' + i, 480, 1000 - i * 100)]);
  const d = { portals: [a, b, ...tops], links: [], fields: [], corners: [], truncated: {}, side: 1000 }, north = square(300, 1050, 700, 1500), south = square(300, 500, 700, 950);
  const layers = (said) => { const q = build({ ...d, ring: said.ring }, 'nest', { base: [a, b], ...said }); fine(q, d, ''); return q.made.layers; };
  assert.equal(layers({ ring: north }), 3);
  assert.equal(layers({ ring: north, rings: [south] }), 6);
  assert.equal(layers({ ring: square(300, 500, 700, 1500) }), 6);
});

test('Н5: under a field that stays: neither its portals nor an anchor there', () => {
  const S = 2000;
  for (let seed = 1; seed <= 20; seed++) for (const capture of [false, true]) {
    const d = district({ n: 50, side: S, seed, neutral: 0 }), v = [[-900, -900], [S * 0.95, -500], [-500, S * 0.9]].map(([x, y], i) => portalAt('e' + i, x, y, { faction: 'enl' }));
    const data = { ...d, portals: [...d.portals, ...v], links: v.map((a, i) => ({ id: 'e' + i, a, b: v[(i + 1) % 3], faction: 'enl' })), fields: [{ id: 'f', v, faction: 'enl' }] };
    const b = build(data, 'nest', { base: [middle(d, 0.8, 0.8)], capture });
    fine(b, data, `${seed}`);
    assert.equal(b.now.hurdles.length, 0);
    assert.ok(points(b).flat().every((p) => !b.g.lost(b.g.index.get(p.key))));
    const under = d.portals.find((p) => b.g.lost(b.g.index.get(coordKey(p)))), none = build(data, 'nest', { base: [under, middle(d, 0.8, 0.8)], capture });
    if (capture) { // the base crosses a side of that field: planned to be taken down, and the field with it
      fine(none, data, `${seed}`);
      assert.ok(none.now.hurdles.length > 0 && !none.g.base.some(none.g.lost));
    } else {
      assert.equal(none.made, null);
      assert.ok(none.g.base.some(none.g.lost));
    }
  }
});

test('under a field of one\'s own: layers the anchors throw to themselves, from the inside out', () => {
  let more = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const d = district({ n: 40, side: 1500, seed, neutral: 0 }), v = [middle(d, 0.1, 0.1), middle(d, 0.9, 0.1), middle(d, 0.5, 0.9)];
    const data = { ...d, links: v.map((a, i) => ({ id: 'o' + i, a, b: v[(i + 1) % 3], faction: 'res' })), fields: [{ id: 'own', v, faction: 'res' }] };
    for (const base of [v.slice(0, 2), [v[0]], []]) {
      const b = build(data, 'nest', { base }), said = `${seed}, ${base.length} anchors`, covered = new Set(b.g.list.filter((_, i) => b.g.shut(i)).map((p) => p.key));
      fine(b, data, said);
      const [a, c] = b.g.base.map((i) => b.g.list[i].key), all = [...points(b), ...data.links.map((l) => [{ key: coordKey(l.a) }, { key: coordKey(l.b) }])];
      const has = (p, q) => all.some((t) => t.some((x) => x.key === p) && t.some((x) => x.key === q));
      for (const p of new Set(points(b).flat().map((x) => x.key))) if (p !== a && p !== c) assert.ok(has(p, a) && has(p, c), `a vertex without both of its links ${said}`);
      if (base.length === 2) {
        const bare = build({ ...data, portals: d.portals.filter((p) => !covered.has(coordKey(p))) }, 'nest', { base, ring: d.ring });
        assert.ok(b.made.fields.length >= (bare.made?.fields.length ?? 0), said);
        more += b.made.fields.length - (bare.made?.fields.length ?? 0);
      }
    }
  }
  assert.ok(more > 30, `${more} fields more`);
});

test('Н6: thrown links stay, whatever is left out, and nothing new comes to those portals', () => {
  for (let seed = 1; seed <= 90; seed++) {
    const r = rng(seed), d = district({ kind: KINDS[seed % 4], n: 14 + r.int(50), side: 1800, seed, neutral: 0 }), b = build(d, 'nest', { base: d.portals.slice(0, 1 + (seed % 2)), tie: seed % 5 > 0 });
    if (!b.made) continue;
    const thrown = points(b).slice(0, Math.max(2, Math.round(b.made.throws.length * r.pick([0.15, 0.3, 0.7])))), base = b.recipe.base, isBase = (p) => base.some((q) => coordKey(q) === p.key);
    const ends = [...new Set(thrown.flat())].filter((p) => !isBase(p)), one = r.pick(ends), out = seed % 2 ? [one] : [], x = d.portals.find((p) => coordKey(p) === one.key).x;
    const ring = seed % 2 ? d.ring : x < 900 ? square(x + 5, -30, 1830, 1830) : square(-30, -30, x - 5, 1830);
    const data = { ...d, links: seed % 3 ? thrown.map(([a, c], i) => ({ id: 't' + i, a, b: c, faction: 'res' })) : [] };
    const q = build(d, 'nest', { base, out, ring, tie: b.recipe.tie }, { thrown, data }), said = `seed ${seed}`;
    if (!q.made) continue;
    fine(q, d, said, { thrown });
    const have = calcOf(q.shapes), early = new Set(thrown.map(([a, c]) => linkKey(a, c)));
    for (const [a, c] of thrown) assert.equal(have.get(linkKey(a, c))?.from, a.key, `the way it was thrown ${said}`);
    assert.equal(q.now.standing.size, thrown.length, said);
    for (const p of points(q)) if (!early.has(linkKey(...p))) for (const e of p) if (!isBase(e)) {
      assert.ok(!out.some((o) => o.key === e.key), `a new link of a portal left out ${said}`);
      assert.ok(q.g.list[q.g.index.get(e.key)].zone, `a new link outside the zone ${said}`);
    }
  }
});

test('half thrown and nothing changed: as many fields as before, the same vertices', () => {
  for (let seed = 1; seed <= 90; seed++) for (const share of [0.1, 0.3, 0.6]) {
    const d = district({ kind: KINDS[seed % 4], n: 40, side: 1800, seed, enemy: 0.1, links: 4 }), b = build(d, 'nest', { base: [middle(d, 0.2, 0.5)] });
    if (!b.made) continue;
    const thrown = points(b).slice(0, Math.round(b.made.throws.length * share)), was = new Set(b.made.throws.flat());
    const q = build(d, 'nest', { base: b.recipe.base }, { thrown, was });
    assert.ok(q.made.fields.length >= b.made.fields.length, `${seed} ${share}: ${b.made.fields.length} → ${q.made.fields.length}`);
    assert.deepEqual([...new Set(q.made.throws.flat())].sort(), [...was].sort());
  }
});

test('of the nests as deep the one with the vertices the plan has', () => {
  const [a, b, low, high] = [portalAt('a', 0, 0), portalAt('b', 1000, 0), portalAt('low', 500, 100), portalAt('high', 500, 900)];
  const [left, right] = [portalAt('l', 380, 500), portalAt('r', 600, 480)]; // side by side: one of them only
  const d = { portals: [a, b, low, high, left, right], links: [], fields: [], corners: [], truncated: {}, side: 1000, ring: square(-10, 50, 1010, 950) };
  for (const one of [left, right]) {
    const { g } = build(d, 'nest', { base: [a, b] }), q = build(d, 'nest', { base: [a, b] }, { was: new Set([one, low].map((p) => g.index.get(coordKey(p)))) });
    assert.equal(q.made.layers, 3);
    assert.ok(points(q).flat().some((p) => p.id === one.id), one.id);
  }
});

test('the same plan in whatever order the map has the portals', () => {
  for (let k = 0; k < 3; k++) {
    const d = district({ n: 60, seed: 3, enemy: 0.1, links: 5 }), base = d.portals.filter((p) => p.faction === 'res').slice(0, k), b = build(d, 'nest', { base });
    assert.deepEqual(build({ ...d, portals: [...d.portals].reverse(), links: [...d.links].reverse() }, 'nest', { base }).shapes, b.shapes);
  }
});

test('«Планировать снос» for a nest: what has an end in the zone may be crossed, what passes through not', () => {
  const arc = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);
  let over = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const d = district({ n: 60, side: 2000, seed, enemy: 0.2, links: 10, own: 5 }), [e, w] = [portalAt('w', -500, 1000, { faction: 'enl' }), portalAt('e', 2500, 1100, { faction: 'enl' })];
    const data = { ...d, portals: [...d.portals, e, w], links: [...d.links, { id: 'thru', a: e, b: w, faction: 'enl' }] }, b = build(data, 'nest', { base: [middle(d, 0.5, 0.2)], capture: true });
    if (!b.made) continue;
    fine(b, data, `${seed}`);
    for (const l of data.links) for (const t of points(b)) if (arcsCross(arc(...t), arc(l.a, l.b))) { over++; assert.equal(l.faction, 'enl'); assert.notEqual(l.id, 'thru'); }
  }
  assert.ok(over > 20);
});

test('roles; and arrows, which never cost a nest a field', () => {
  let kept = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed), d = district({ n: 30, side: 1500, seed, neutral: 0 }), base = d.portals.slice(0, 2), b = build(d, 'nest', { base });
    if (!b.made) continue;
    const roles = new Map(r.shuffle(d.portals).slice(0, 4).map((p) => [coordKey(p), r.pick(['in', 'out'])])), q = build(d, 'nest', { base }, { roles });
    if (q.made) { fine(q, d, `${seed} roles`); heeded(q, roles); }
    const arrows = new Map(r.shuffle(points(b)).slice(0, 2).map(([p, t]) => [linkKey(p, t), t.key])), a = build(d, 'nest', { base }, { arrows });
    fine(a, d, `${seed} arrows`);
    assert.equal(a.made.fields.length, b.made.fields.length);
    if (a.made.arrows !== false) { kept++; for (const [p, t] of points(a)) if (arrows.has(linkKey(p, t))) assert.equal(arrows.get(linkKey(p, t)), p.key); }
  }
  assert.ok(kept > 5);
});

test('the second anchor is looked for around the zones too, both of them inside', () => {
  const tops = Array.from({ length: 6 }, (_, i) => portalAt('v' + i, 500 + (i % 2) * 60, 300 + i * 100)), [a, b] = [portalAt('a', 0, 0), portalAt('b', 1000, 100)];
  const data = { portals: [a, b, ...tops], links: [], fields: [], corners: [], truncated: {} }, recipe = emptyRecipe('nest', { ring: square(0, 200, 1000, 900), base: [a] });
  const pick = (r) => { const g = calcGround({ type: 'nest', recipe: r, data, faction: 'res' }), got = pickAnchors(g); return got?.map((i) => g.list[i].id); };
  assert.deepEqual(pick(recipe), ['a', 'b']);
  const both = pick({ ...recipe, base: [] });
  assert.ok(!both.includes('a') && !both.includes('b'));
});

test('no layer, no base: null', () => {
  const [a, b, c] = [portalAt('a', 0, 0), portalAt('b', 1000, 0), portalAt('c', 500, 500)], data = { portals: [a, b, c], links: [], fields: [], corners: [] };
  const go = (d, ring) => nest(calcGround({ type: 'nest', recipe: emptyRecipe('nest', { ring, base: [a, b] }), data: d, faction: 'res' }));
  assert.equal(go(data, square(300, 300, 700, 700)).layers, 1);
  assert.equal(go(data, square(300, 600, 700, 700)), null);
  const [x, y] = [portalAt('x', 500, -100, { faction: 'enl' }), portalAt('y', 500, 100, { faction: 'enl' })];
  assert.equal(go({ ...data, portals: [...data.portals, x, y], links: [{ id: 'l', a: x, b: y, faction: 'enl' }] }, square(300, 300, 700, 700)), null);
});
