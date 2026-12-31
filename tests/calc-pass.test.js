// «Один проход»: the drawing of «Максимум полей» made in one walk
import test from 'node:test';
import assert from 'node:assert/strict';
import { coordKey } from '../src/game/link-rules.js';
import { onePass } from '../src/plugins/calc-pass.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { emptyRecipe } from '../src/plugins/plan-recipe.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { KINDS, district, portalAt, square } from './fixtures/districts.js';
import { build, razed, walk } from './fixtures/calc-run.js';
import { districtOf, groundOf } from './fixtures/max-run.js';
import { rng } from './fixtures/random-plans.js';

const once = (d, said = {}, more = {}) => build(d, 'once', said, { effort: 0.2, ...more });
const throwsOf = (b) => b.now.steps.filter((s) => s.todo.length).map((s) => s.portal.key);

test('every portal is come to once, every throw can be made, and the fields are those of «Шаги»', () => {
  for (let seed = 1; seed <= 24; seed++) {
    const d = districtOf({ kind: KINDS[seed % 4], n: [12, 30, 50][seed % 3], how: seed % 2 ? 'busy' : 'clean', seed }), b = once(d), said = `seed ${seed}`;
    assert.ok(b.made, said);
    assert.deepEqual(b.now.total.bad, [], said);
    assert.equal(b.now.total.fields, b.made.fields.length, said);
    assert.equal(walk(b.shapes, d, { left: razed(b.g), said }), b.made.fields.length, said);
    const from = b.made.throws.map(([i]) => i), turns = from.filter((i, k) => i !== from[k - 1]);
    assert.equal(new Set(turns).size, turns.length, `${said}: nobody throws at two visits`);
    const seen = throwsOf(b);
    assert.equal(new Set(seen).size, seen.length, `${said}: nor in the steps of «Шаги»`);
  }
});

test('against the maximum: a good deal shorter for the fields it gives up', () => {
  let km = 0, most = 0, fields = 0, all = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const d = districtOf({ kind: KINDS[seed % 4], n: 50, how: 'clean', seed }), a = once(d), b = build(d, 'max', {}, { effort: 0.2 });
    km += a.now.total.path; most += b.now.total.path; fields += a.made.fields.length; all += b.made.fields.length;
    assert.ok(a.made.fields.length <= b.made.fields.length);
  }
  assert.ok(km < most * 0.8, `${Math.round(km)} m, ${Math.round(most)} of the maximum`);
  assert.ok(fields > all * 0.6, `${fields}, ${all} of the maximum`);
});

test('the same again, out of the same map in any order; what is thrown stays; a guard of time', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const d = districtOf({ kind: KINDS[seed % 4], n: 30, how: 'busy', seed }), b = once(d);
    assert.deepEqual(once({ ...d, portals: [...d.portals].reverse(), links: [...d.links].reverse() }).shapes, b.shapes);
    const thrown = b.made.throws.slice(0, 6).map((t) => t.map((i) => b.g.list[i]));
    if (thrown.flat().some((p) => d.portals.find((q) => coordKey(q) === p.key).faction !== 'res')) continue;
    const q = once(d, {}, { thrown });
    assert.equal(q.now.standing.size, thrown.length);
    assert.deepEqual(q.now.total.bad, []);
  }
  let t = 0;
  assert.ok(onePass(groundOf(districtOf({ kind: 'even', n: 60, how: 'clean', seed: 1 })), { guard: 5, now: () => t++ })?.fields.length > 0);
  assert.equal(onePass(groundOf({ ...district({ n: 4, seed: 1 }), portals: [0, 1, 2].map((i) => portalAt('l' + i, 100, i * 300)), ring: square(-9, -9, 900, 900) })), null, 'three in a line');
});

test('a portal of the other faction left out is not taken down in any type, nor anything crossed that only it holds up', () => {
  let stood = 0;
  for (const [type, said] of [['star', { way: 'fan' }], ['star', { way: 'wheel' }], ['nest', { capture: true }], ['max', {}], ['max', { pass: 'once' }]]) for (let seed = 1; seed <= 12; seed++) {
    const r = rng(seed), d = district({ kind: KINDS[seed % 4], n: 26, side: 1500, seed, neutral: 0, enemy: 0.25, links: 6 }), foes = d.portals.filter((p) => p.faction === 'enl');
    const out = r.shuffle([...foes]).slice(0, 3), base = type === 'star' ? [d.portals.find((p) => p.faction === 'res')] : [];
    const got = recalc({ recipe: emptyRecipe(type, { ring: d.ring, base, out, ...said }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
    if (!got.next) continue;
    const now = planSteps({ ...got.next, faction: 'res', data: d, spare: out.map(coordKey) }), left = new Set(out.map(coordKey)), tell = `${type} ${seed}`;
    assert.deepEqual(now.total.bad, [], tell);
    assert.deepEqual(now.hurdles.filter((h) => h.forced), [], `${tell}: only the left out hold it up`);
    for (const s of now.steps) assert.ok(!left.has(s.portal.key), `${tell}: nobody goes there`);
    // links with both ends left out stay, and the plan goes round them
    stood += d.links.filter((l) => [l.a, l.b].every((p) => left.has(coordKey(p)))).length;
  }
  assert.ok(stood > 3, `${stood}`);
});

test('portals far from each other: a field is worth its way there', () => {
  const four = [[0, 0], [200, 0], [200, 200], [0, 200]].map(([x, y], i) => portalAt('s' + i, x, y));
  assert.equal(onePass(groundOf({ ...district({ n: 4, seed: 1 }), portals: four, ring: square(-9, -9, 900, 900) }))?.fields.length, 2);
  for (let seed = 1; seed <= 8; seed++) {
    const d = district({ kind: KINDS[seed % 4], n: 12, side: 3000, seed, neutral: 0 }), a = once(d), b = build(d, 'max', {}, { effort: 0.2 });
    assert.ok(a.made?.fields.length >= b.made.fields.length / 2, `seed ${seed}: ${a.made?.fields.length} of ${b.made.fields.length}`);
  }
});

test('a portal left out gets no new links in one pass, whatever has been thrown to it', () => {
  let seen = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const d = district({ kind: KINDS[seed % 4], n: 20, side: 1000, seed, neutral: 0 }), b = once(d), half = b.made.throws.slice(0, Math.ceil(b.made.throws.length / 3));
    const thrown = half.map((t) => t.map((i) => b.g.list[i])), out = thrown.at(-1)[1], links = thrown.map(([p, q], i) => ({ id: 'l' + i, a: p, b: q, faction: 'res' }));
    const next = once({ ...d, links }, { out: [out] }, { thrown });
    if (!next.made) continue;
    seen++;
    const key = (i) => next.g.list[i].key, was = new Set(thrown.map(([p, q]) => [p.key, q.key].sort().join()));
    assert.deepEqual(next.made.throws.filter(([i, j]) => [key(i), key(j)].includes(out.key) && !was.has([key(i), key(j)].sort().join())), [], `seed ${seed}`);
  }
  assert.ok(seen > 5);
});
