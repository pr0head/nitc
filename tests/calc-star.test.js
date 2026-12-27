import test from 'node:test';
import assert from 'node:assert/strict';
import { calcGround } from '../src/plugins/calc-base.js';
import { fan, wheel } from '../src/plugins/calc-star.js';
import { emptyRecipe } from '../src/plugins/plan-recipe.js';
import { fieldsOf, planSteps } from '../src/plugins/plan-steps.js';
import { calcOf } from '../src/plugins/plan-route.js';
import { hashOf } from '../src/plugins/plan-text.js';
import { linkInRing } from '../src/plugins/ring.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { arcsCross, greatArc } from '../src/map/geo.js';
import { at, district, KINDS, portalAt, square } from './fixtures/districts.js';
import { build, middle, razed, walk } from './fixtures/calc-run.js';
import { rng } from './fixtures/random-plans.js';

const WAYS = ['fan', 'wheel'];
const points = (b) => b.made.throws.map((t) => t.map((i) => b.g.list[i]));
// less: how many fields the two visits of a portal said to throw may cost
function fine(b, d, said, { less = 0, ...more } = {}) {
  assert.deepEqual(b.now.total.bad.map((x) => x.e.id), [], `throws that can't be made ${said}`);
  assert.ok(b.now.total.fields <= b.made.fields.length && b.now.total.fields >= b.made.fields.length - less, `fields ${said}: ${b.made.fields.length} → ${b.now.total.fields}`);
  assert.equal(walk(b.shapes, d, { left: razed(b.g), said, ...more }), b.made.fields.length, `fields, throw by throw ${said}`);
}

test('С1: what is worked out is what «Земля» comes to, and can be built throw by throw', () => {
  for (let seed = 1; seed <= 90; seed++) {
    const r = rng(seed), n = 5 + r.int(seed % 10 ? 60 : 200);
    const d = district({ kind: KINDS[seed % 4], n, side: 800 + r.int(3000), seed, enemy: 0.2 * r.next(), links: r.int(n / 5), own: r.int(6), low: 0.2 });
    for (const what of WAYS) {
      const b = build(d, what, { base: [middle(d, r.next(), r.next())], capture: r.chance(0.4) });
      if (!b.made) continue;
      fine(b, d, `${what}, seed ${seed}`);
      if (what === 'fan') assert.equal(b.made.gone.length, 0, `throws the fan itself counts on, seed ${seed}`);
    }
  }
});

test('С2: the fan from an anchor anywhere, begun anywhere, has no fewer fields than the wheel', () => {
  let more = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed), n = 6 + r.int(50), d = district({ kind: KINDS[seed % 4], n, side: 1500, seed });
    const [x, y] = [[0.5, 0.5], [0.5, 0], [0, 0]][seed % 3], hub = middle(d, x, y);
    // every fourth zone leaves the anchor out
    const ring = seed % 4 ? d.ring : square(hub.x + 60, -30, 1530, 1530), b = build(d, 'fan', { base: [hub], ring });
    if (!b.made) continue;
    fine(b, d, `seed ${seed}`);
    const w = build(d, 'wheel', { base: [hub], ring });
    assert.ok(b.made.fields.length >= (w.made?.fields.length ?? 0), `seed ${seed}: ${b.made.fields.length} of the fan, ${w.made.fields.length} of the wheel`);
    more += b.made.fields.length - (w.made?.fields.length ?? 0);
    const start = r.int(b.g.n), own = build(d, 'fan', { base: [hub], ring }, { start });
    fine(own, d, `seed ${seed} from ${start}`);
    if (b.made.throws.some(([i]) => i === start)) assert.equal(own.made.throws[0][0], start, 'it begins where it is told to');
  }
  assert.ok(more > 1000);
});

test('the farthest first: a portal of the fan that sees m former ones closes 2m − 1 fields', () => {
  // four portals on a bow around the anchor, bent towards it: the fourth doesn't see the second, for the link of the third to the first
  const hub = portalAt('h', 0, 0), bow = [[1000, 0], [700, 300], [500, 600], [400, 1000]].map(([x, y], i) => portalAt('b' + i, x, y));
  const d = { portals: [hub, ...bow], links: [], fields: [], corners: [], truncated: {}, ring: square(-50, -50, 1100, 1100), side: 1000 };
  const b = build(d, 'fan', { base: [hub] });
  fine(b, d, 'bow');
  assert.equal(b.made.throws.length, 4 + 1 + 2 + 2);
  assert.equal(b.made.fields.length, 1 + 3 + 3);
});

test('the way round the plan has stays until another one gives more fields', () => {
  const d = district({ n: 40, side: 1500, seed: 5 }), b = build(d, 'fan', { base: [middle(d)] });
  for (const way of [1, -1]) for (const now of [[3, way], [20, way]]) {
    const other = build(d, 'fan', { base: [middle(d)] }, { now });
    assert.ok(other.made.fields.length >= b.made.fields.length || other.made.throws[0][0] === now[0]);
    const again = build(d, 'fan', { base: [middle(d)] }, { now: [other.made.throws[0][0], way] });
    assert.ok(again.made.fields.length >= other.made.fields.length);
  }
});

// the fields of the wheel before its search came here, of seeds 1 to 24: how many, and a hash of them all
const WHEELS = [[23, '149syx1uoaw'], [89, '2gca5q20yaa'], [101, '1syutfqwipy'], [11, '22tazr3wnm6'], [26, '2dp56exyvjo'], [89, '7n50wpotob'], [107, '1j42txqufl4'], [11, '2d4p29omro1'],
  [11, 'g5kzxe9ysc'], [89, '1572bj9ieb0'], [115, '1vrb1fexhsn'], [11, '1xpf7m6gp8w'], [12, '2fopxeanru'], [89, '26xcu5kf60b'], [136, 'xjkybc5378'], [11, '1uvw8i0isqn'],
  [14, 'pi2nyle6m8'], [89, '1fu9691s6r'], [121, '7mdkcshaia'], [11, '1t081j35m5t'], [25, 'b4bucbd37h'], [89, '1sew8tj8h8r'], [116, '1cinhqvu488'], [11, '1wr6g55bxkq']];
test('С3: the wheel is as it always was', () => {
  WHEELS.forEach((was, i) => {
    const seed = i + 1, d = district({ kind: KINDS[seed % 4], n: [12, 40, 90, 200][seed % 4], side: 2000, seed, neutral: 0, links: seed % 2 ? 6 : 0, enemy: seed % 2 ? 0.2 : 0 }), b = build(d, 'wheel', { base: [middle(d)] });
    const fields = (b.made?.fields ?? []).map((v) => v.map((k) => b.g.list[k].key).sort().join('|')).sort();
    assert.deepEqual([fields.length, hashOf(fields.join())], was, `seed ${seed}`);
  });
});

test('С4: a field that stays over a part of the zone: nothing under it is in the plan, nothing is to be taken down', () => {
  const S = 2000;
  for (let seed = 1; seed <= 16; seed++) {
    const d = district({ n: 50, side: S, seed, neutral: 0 }), v = [[-900, -900], [S * 0.95, -500], [-500, S * 0.9]].map(([x, y], i) => portalAt('e' + i, x, y, { faction: 'enl' }));
    const data = { ...d, portals: [...d.portals, ...v], links: v.map((a, i) => ({ id: 'e' + i, a, b: v[(i + 1) % 3], faction: 'enl' })), fields: [{ id: 'f', v, faction: 'enl' }] };
    for (const what of WAYS) for (const capture of [false, true]) {
      const b = build(data, what, { base: [middle(d, 0.8, 0.8)], capture });
      fine(b, data, `${what} ${seed}`);
      assert.ok(b.g.zoned.under > 0);
      assert.equal(b.now.hurdles.length, 0);
      assert.ok(points(b).flat().every((p) => !b.g.lost(b.g.index.get(p.key))));
      const under = d.portals.find((p) => b.g.lost(b.g.index.get(coordKey(p))));
      const none = build(data, what, { base: [under], capture });
      assert.equal(none.made, null);
      assert.ok(none.g.lost(none.g.base[0]), 'and it is known why');
    }
  }
});

test('under a field of one\'s own: portals the anchor or another corner throws to, and an anchor three corners throw to', () => {
  let more = 0;
  for (let seed = 1; seed <= 20; seed++) for (const what of WAYS) {
    const d = district({ n: 30, side: 1500, seed, neutral: 0 }), v = [middle(d, 0.1, 0.1), middle(d, 0.9, 0.1), middle(d, 0.5, 0.9)];
    const data = { ...d, links: v.map((a, i) => ({ id: 'o' + i, a, b: v[(i + 1) % 3], faction: 'res' })), fields: [{ id: 'own', v, faction: 'res' }] };
    const b = build(data, what, { base: [v[0]] }), hub = coordKey(v[0]), covered = new Set(b.g.list.filter((_, i) => b.g.shut(i)).map((p) => p.key));
    fine(b, data, `${what} ${seed}`);
    const bare = build({ ...data, portals: d.portals.filter((p) => !covered.has(coordKey(p))) }, what, { base: [v[0]], ring: d.ring });
    more += b.made.fields.length - (bare.made?.fields.length ?? 0);
    assert.ok(b.made.fields.length >= (bare.made?.fields.length ?? 0), `${what} ${seed}`);
    assert.ok(points(b).every(([p]) => !covered.has(p.key)));
    const rays = new Set(points(b).filter((t) => t.some((p) => p.key === hub)).flat().map((p) => p.key)), stands = new Set(v.map(coordKey));
    assert.ok(points(b).flat().every((p) => rays.has(p.key) || stands.has(p.key)), `each has its link to the anchor ${what} ${seed}`);
    const inner = build(data, what, { base: [d.portals.find((p) => covered.has(coordKey(p)))] });
    if (inner.made) { fine(inner, data, `anchor under it, ${what} ${seed}`); assert.ok(inner.made.fields.length <= 3); }
  }
  assert.ok(more > 100, `${more} fields more`);
});

test('С5: thrown links stay in the plan, whatever is left out, and those portals get no new ones', () => {
  for (let seed = 1; seed <= 60; seed++) for (const what of WAYS) {
    const r = rng(seed), d = district({ kind: KINDS[seed % 4], n: 14 + r.int(40), side: 1800, seed, neutral: 0 }), hub = middle(d);
    const b = build(d, what, { base: [hub] });
    if (!b.made) continue;
    const thrown = points(b).slice(0, Math.round(b.made.throws.length * 0.3)), ends = [...new Set(thrown.flat().map((p) => p.key))].filter((k) => k !== coordKey(hub));
    if (!ends.length) continue;
    const one = r.pick(ends), out = seed % 2 ? [d.portals.find((p) => coordKey(p) === one)] : [], x = d.portals.find((p) => coordKey(p) === ends[0]).x;
    const ring = seed % 2 ? d.ring : x < 900 ? square(x + 5, -30, 1830, 1830) : square(-30, -30, x - 5, 1830);
    const data = { ...d, links: seed % 3 ? thrown.map(([a, c], i) => ({ id: 't' + i, a, b: c, faction: 'res' })) : [] };
    const q = build(d, what, { base: [hub], out, ring }, { thrown, data });
    if (!q.made) continue;
    const said = `${what} ${seed}`, have = calcOf(q.shapes);
    fine(q, d, said, { thrown });
    for (const [a, c] of thrown) assert.equal(have.get(linkKey(a, c))?.from, a.key, `the way it was thrown ${said}`);
    assert.equal(q.now.standing.size, thrown.length, said);
    const early = new Set(thrown.map(([a, c]) => linkKey(a, c)));
    for (const p of points(q)) if (!early.has(linkKey(...p))) for (const e of p) {
      assert.ok(!out.some((o) => coordKey(o) === e.key), `a new link of a portal left out ${said}`);
      if (e.key !== coordKey(hub)) assert.ok(q.g.list[q.g.index.get(e.key)].zone, `a new link outside the zone ${said}`);
    }
    assert.ok(q.shapes.every((s) => !s.nitc.live), 'a thrown link is a link of the plan, not something that stood before it');
  }
});

test('half thrown and nothing changed: as many fields as before', () => {
  for (let seed = 1; seed <= 40; seed++) for (const what of WAYS) for (const share of [0.1, 0.3, 0.6]) {
    const d = district({ kind: KINDS[seed % 4], n: 40, side: 1800, seed, enemy: 0.1, links: 4 }), b = build(d, what, { base: [middle(d)] });
    if (!b.made) continue;
    const thrown = points(b).slice(0, Math.round(b.made.throws.length * share)), now = [b.made.throws[0][0], 1];
    const q = build(d, what, { base: [middle(d)] }, { thrown, now });
    assert.ok(q.made.fields.length >= b.made.fields.length, `${what} ${seed} ${share}: ${b.made.fields.length} → ${q.made.fields.length}`);
  }
});

test('the same plan in whatever order the map has the portals', () => {
  for (const what of WAYS) {
    const d = district({ n: 60, seed: 3, enemy: 0.1, links: 5 }), base = [middle(d)], b = build(d, what, { base });
    const other = build({ ...d, portals: [...d.portals].reverse(), links: [...d.links].reverse() }, what, { base });
    assert.deepEqual(other.shapes, b.shapes);
  }
});

test('a zone with a notch: links stay in it; an anchor outside is reached over its side', () => {
  const ring = [at(-30, -30), at(2030, -30), at(2030, 2030), at(1000, 700), at(-30, 2030)], within = linkInRing(ring);
  for (let seed = 1; seed <= 20; seed++) for (const what of WAYS) {
    const d = district({ n: 60, side: 2000, seed }), b = build(d, what, { base: [middle(d, 0.5, 0.2)], ring });
    for (const [p, q] of points(b)) assert.ok(within(p, q), `${what} ${seed}`);
    const above = middle(d, 0.5, 0.95), far = build(d, what, { base: [above], ring });
    if (!far.made) continue;
    fine(far, d, `${what} ${seed}`);
    for (const t of points(far)) if (!t.some((p) => p.key === coordKey(above))) assert.ok(within(...t));
  }
});

test('levels, roles and arrows', () => {
  const said = (b) => new Map(points(b).map(([p, q]) => [linkKey(p, q), p.key]));
  for (let seed = 1; seed <= 40; seed++) for (const what of WAYS) {
    const r = rng(seed), d = district({ n: 30, side: 1500, seed, neutral: 0 }), hub = middle(d), b = build(d, what, { base: [hub] });
    // a portal of the first level reaches 2560 m at most here, so it takes a wide zone
    const wide = { ...d, portals: d.portals.map((p) => (p !== hub && r.chance(0.3) ? { ...p, ...at(p.x * 9, p.y * 9), level: 1 } : p)) };
    const w = build(wide, what, { base: [hub], ring: square(-300, -300, 14000, 14000) });
    if (w.made) fine(w, wide, `${what} ${seed}`);
    const some = r.shuffle(d.portals.filter((p) => p !== hub)).slice(0, 3), roles = new Map([[coordKey(some[0]), 'in'], [coordKey(some[1]), 'out'], [coordKey(some[2]), 'in']]);
    const q = build(d, what, { base: [hub] }, { roles });
    fine(q, d, `${what} ${seed} roles`, { less: 3 });
    const n = new Map(); // one that takes links throws only to another such one; one that throws takes them when it has thrown its eight
    for (const [p, t] of points(q)) {
      const [from, to] = [roles.get(p.key), roles.get(t.key)];
      if (from !== to) { assert.notEqual(from, 'in'); if (to === 'out') assert.equal(n.get(t.key), 8); }
      n.set(p.key, (n.get(p.key) ?? 0) + 1);
    }
    const arrows = new Map(r.shuffle(points(b)).slice(0, 4).map(([p, t]) => [linkKey(p, t), t.key])), a = build(d, what, { base: [hub] }, { arrows });
    fine(a, d, `${what} ${seed} arrows`);
    if (what === 'fan' || a.made.arrows !== false) for (const [id, from] of said(a)) if (arrows.has(id)) assert.equal(from, arrows.get(id), `an arrow not kept ${what} ${seed}`);
    if (what === 'wheel') assert.equal(a.made.fields.length, b.made.fields.length, 'an arrow never costs the wheel a field');
  }
});

test('«Планировать снос»: only links with an end in the zone are crossed, one\'s own never', () => {
  const arc = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);
  let over = 0, more = 0;
  for (let seed = 1; seed <= 30; seed++) for (const what of WAYS) {
    const d = district({ n: 60, side: 2000, seed, enemy: 0.2, links: 10, own: 5 }), [e, w] = [portalAt('w', -500, 1000, { faction: 'enl' }), portalAt('e', 2500, 1100, { faction: 'enl' })];
    const data = { ...d, portals: [...d.portals, e, w], links: [...d.links, { id: 'thru', a: e, b: w, faction: 'enl' }] };
    const [round, down] = [false, true].map((capture) => build(data, what, { base: [middle(d, 0.5, 0.3)], capture }));
    if (!round.made || !down.made) continue;
    for (const b of [round, down]) fine(b, data, `${what} ${seed}`);
    for (const l of data.links) for (const t of points(down)) if (arcsCross(arc(...t), arc(l.a, l.b))) { over++; assert.equal(l.faction, 'enl'); assert.notEqual(l.id, 'thru'); }
    for (const l of data.links) for (const t of points(round)) assert.ok(!arcsCross(arc(...t), arc(l.a, l.b)));
    assert.ok(points(round).flat().every((p) => !p.theirs), 'gone round, their portals are not taken');
    more += down.made.fields.length - round.made.fields.length;
  }
  assert.ok(over > 100 && more > 0);
});

test('300 portals, the most there can be, and the limit of the wheel is in checks, not in seconds', () => {
  const d = district({ n: 300, side: 3000, seed: 2 }), recipe = emptyRecipe('star', { ring: d.ring, base: [middle(d)] }), g = calcGround({ type: 'star', recipe, data: d, faction: 'res' });
  assert.ok(fan(g).fields.length > 600);
  const all = wheel(g);
  assert.equal(all.stopped, false);
  assert.equal(all.fields.length, 299);
  // where links are in the way there is much to try
  const busy = district({ n: 100, side: 1500, seed: 3, enemy: 0.2, links: 12, own: 4 }), b = calcGround({ type: 'star', recipe: emptyRecipe('star', { ring: busy.ring, base: [middle(busy)] }), data: busy, faction: 'res' });
  const [cut, again] = [0, 1].map(() => wheel(b, { checks: 500 }));
  assert.equal(cut.stopped, true);
  assert.deepEqual(again.throws, cut.throws);
  assert.equal(wheel(b).stopped, false);
});

test('Р4: the number of fields of a plan of 300 portals takes no longer than its steps, and is the same', () => {
  const d = district({ n: 300, side: 3000, seed: 4 }), { shapes } = build(d, 'fan', { base: [middle(d)] }), time = (fn) => { const t = performance.now(), got = fn(); return [got, performance.now() - t]; };
  const steps = () => planSteps({ shapes, faction: 'res', data: d }).total.fields;
  steps();
  // the best of three: the machine may be busy with something else
  const best = (fn) => [1, 2, 3].map(() => time(fn)).reduce((a, b) => (b[1] < a[1] ? b : a));
  const [n, one] = best(steps), [m, of] = best(() => fieldsOf(shapes));
  assert.equal(m, n);
  assert.ok(of < one * 1.5 + 60, `${Math.round(of)} ms against ${Math.round(one)}`);
});
