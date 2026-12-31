// «Мозаика» (calc-mosaic.js): every link of it can be thrown in its turn, every field closes, and what can't be built is said so
import test from 'node:test';
import assert from 'node:assert/strict';
import { coordKey, fieldTest, linkKey } from '../src/game/link-rules.js';
import { dropOrder } from '../src/plugins/plan-edits.js';
import { sideIds } from '../src/plugins/plan-format.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { cleanRecipe, emptyRecipe, recipeOf } from '../src/plugins/plan-recipe.js';
import { calcOf } from '../src/plugins/plan-route.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { linksIn } from '../src/plugins/plan-text.js';
import { mosaic, treeOf } from '../src/plugins/type-mosaic.js';
import { walk } from './fixtures/calc-run.js';
import { district, KINDS as PLACES, portalAt } from './fixtures/districts.js';
import { rng } from './fixtures/random-plans.js';

const calm = (n, seed, kind = 'even') => district({ kind, n, side: 200 * Math.sqrt(n), seed });
const busy = (n, seed, kind = 'even', own = 5) => district({ kind, n, side: 200 * Math.sqrt(n), seed, enemy: 0.2, links: 8, own, low: 0.2 });
const none = { shapes: [], route: null, area: null }, FIELDS = { 3: 13, 4: 40 };
const make = (d, levels = 4, more = {}) => recalc({ recipe: emptyRecipe('mosaic', { ring: d.ring, levels }), plan: none, data: d, faction: 'res', ...more });
const planOf = (got) => ({ type: 'mosaic', ...got.next });
const change = (d, p, said = {}, more = {}) => recalc({ recipe: { ...recipeOf(p), ...said }, plan: p, data: d, faction: 'res', ...more });
const stepsOf = (p, d, more = {}) => planSteps({ shapes: p.shapes, route: p.route, faction: 'res', data: d, ...more });
const treeIn = (p, d) => { const { plan, beside } = stepsOf(p, d); return treeOf(linksIn([...plan.links, ...plan.skipped], plan.fieldList, beside)); };
const spots = (p) => new Set([...sideIds(p.shapes)].flatMap((id) => id.split('|'))), same = (a, b) => assert.deepEqual([...a].sort(), [...b].sort());
const pointsOf = (key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng }; };

// The map after these links of the plan, thrown in the order of its steps: its portals so far are ours, what of theirs stood on them is gone, and
// so is all on the portal that has fallen
function after(p, d, count, fallen = null) {
  const now = stepsOf(p, d), thrown = now.steps.flatMap((s) => s.todo).slice(0, count), last = thrown.at(-1)?.id;
  const done = now.steps.slice(0, last ? now.steps.findIndex((s) => s.todo.some((e) => e.id === last)) + 1 : 0), taken = new Set([...done.map((s) => s.portal.key), ...thrown.flatMap((e) => [e.a.key, e.b.key])]);
  const was = new Map(d.portals.map((q) => [coordKey(q), q.faction])), gone = (q) => coordKey(q) === fallen || (taken.has(coordKey(q)) && was.get(coordKey(q)) !== 'res');
  const up = thrown.filter((e) => ![e.a.key, e.b.key].includes(fallen)), ids = new Set(up.map((e) => e.id));
  const fields = p.shapes.filter((s) => s.type === 'polygon' && s.latLngs.every((q, i) => ids.has(linkKey(q, s.latLngs[(i + 1) % 3])))).map((s, i) => ({ id: 'new' + i, v: s.latLngs, faction: 'res' }));
  return { thrown: up.map((e) => e.id), data: { ...d,
    portals: d.portals.map((q) => (coordKey(q) === fallen ? { ...q, faction: 'neu', level: 0, resoCount: 0 } : taken.has(coordKey(q)) ? { ...q, faction: 'res', level: 8, resoCount: 8 } : q)),
    links: [...d.links.filter((l) => ![l.a, l.b].some(gone)), ...up.map((e) => ({ id: e.id, a: e.from, b: e.to, faction: 'res' }))],
    fields: [...d.fields.filter((f) => !f.v.some(gone)), ...fields] } };
}

test('every link can be thrown in its turn and every field closes: districts of all kinds, three layers and four', () => {
  for (const kind of PLACES) for (const [n, seed] of [[60, 1], [110, 3]]) for (const levels of [3, 4]) {
    const d = calm(n, seed, kind), got = make(d, levels), tell = `${kind} ${n} ${seed} ${levels}`;
    assert.ok(!got.error, tell);
    const p = planOf(got), now = stepsOf(p, d);
    assert.deepEqual([now.total.fields, now.total.bad.length, now.plan.links.length, now.plan.portals.length], levels === 4 ? [40, 0, 42, 16] : [13, 0, 15, 7], tell);
    assert.ok(now.plan.portals.every((q) => q.inc <= 4 && q.out <= 8), tell);
    assert.equal(walk(p.shapes, d, { said: tell }), FIELDS[levels], tell);
    assert.deepEqual([treeIn(p, d).levels, got.stats.tall], [levels, levels], tell);
  }
});
test('with links and portals in the way: as much, and nothing of the player\'s own goes', () => {
  let four = 0;
  for (const kind of PLACES) for (const [n, seed] of [[45, 1], [70, 2], [110, 4]]) {
    const d = busy(n, seed, kind), got = make(d), tell = `${kind} ${n} ${seed}`;
    if (got.error) { assert.equal(got.error.code, 'fields', tell); continue; }
    const p = planOf(got), now = stepsOf(p, d), { tall } = got.stats;
    four += tall === 4;
    // beside a link of the player's own one of its sides may close a field more
    assert.ok(now.total.fields >= FIELDS[tall] && !now.total.bad.length, tell);
    assert.ok(!now.hurdles.some((h) => h.mine), tell);
    assert.ok(walk(p.shapes, d, { said: tell, left: (_, it) => it.faction === 'res' }) >= FIELDS[tall], tell);
  }
  assert.ok(four > 8, `${four}`);
});
test('the same number of layers over every place', () => {
  const d = calm(60, 5), p = planOf(make(d)), fields = p.shapes.map((s) => fieldTest(s.latLngs)), r = rng(1), [a, b, c] = treeIn(p, d).corners.map(pointsOf);
  let looked = 0;
  for (let i = 0; i < 200; i++) {
    let [x, y] = [r.next(), r.next()];
    if (x + y > 1) [x, y] = [1 - x, 1 - y];
    const at = { lat: a.lat + (b.lat - a.lat) * x + (c.lat - a.lat) * y, lng: a.lng + (b.lng - a.lng) * x + (c.lng - a.lng) * y };
    assert.equal(fields.filter((has) => has(at)).length, 4); looked++;
  }
  assert.equal(looked, 200);
});
test('no room for four layers: three are made and four stay asked for; no room for three: it is said', () => {
  const d = calm(14, 3), got = make(d);
  assert.deepEqual([got.stats.tall, recipeOf(planOf(got)).levels, got.stats.choice.other], [3, 4, null]);
  // the zone is made larger: four again
  const wide = calm(60, 3), more = recalc({ recipe: { ...recipeOf(planOf(got)), ring: wide.ring }, plan: planOf(got), data: wide, faction: 'res' });
  assert.equal(more.stats.tall, 4);
  assert.equal(make(calm(5, 1)).error.code, 'fields');
});
test('the order the map has its portals in changes nothing', () => {
  for (const seed of [1, 2]) {
    const d = busy(60, seed), r = rng(seed), mixed = { ...d, portals: d.portals.map((p) => [r.next(), p]).sort((a, b) => a[0] - b[0]).map(([, p]) => p) };
    assert.deepEqual(make(mixed).next.shapes, make(d).next.shapes);
  }
});
test('another number of layers: at once where the way is the shortest, as told beforehand, and back to the same place', () => {
  for (const [k, kind] of PLACES.entries()) {
    const seed = k + 1, d = calm(50, seed, kind), first = make(d), p = planOf(first), tell = `${kind} ${seed}`, { other } = first.stats.choice;
    const less = change(d, p, { levels: 3 }), q = planOf(less), back = change(d, q, { levels: 4 });
    assert.equal(less.ask, false, tell);
    same(spots(q), spots(planOf(make(d, 3))));
    assert.equal(other.levels, 3);
    assert.ok(Math.abs(less.stats.path - other.path) < 1, `${tell}: ${less.stats.path} ${other.path}`);
    assert.equal(other.moves, ![...spots(q)].every((k) => spots(p).has(k)), tell);
    assert.ok(less.stats.path < first.stats.path, tell);
    same(spots(planOf(back)), spots(p));
  }
});
test('«Пересчитать» never makes it worse, and a portal left out beside it doesn\'t move it', () => {
  for (const kind of PLACES) {
    const d = busy(60, 2, kind), keys = new Map(), got = make(d, 4, { keys }), p = planOf(got), anew = change(d, p, {}, { anew: true, keys });
    assert.ok(anew.stats.path <= got.stats.path + 1 && anew.stats.fields === got.stats.fields, kind);
    const away = d.portals.filter((q) => !spots(p).has(coordKey(q))).slice(0, 2);
    for (const q of away) assert.ok(change(d, p, { out: [q] }, { keys }).stats.path <= got.stats.path + 1, kind);
  }
});
test('a portal of it left out: another mosaic, without it', () => {
  for (const kind of PLACES) {
    const d = busy(60, 3, kind), p = planOf(make(d));
    for (const key of [...spots(p)].filter((_, i) => i % 5 === 0)) {
      const got = change(d, p, { out: [pointsOf(key)] });
      assert.ok(!spots(got.next).has(key));
      assert.ok(got.stats.fields >= FIELDS[4] && got.stats.bad === 0 && got.stats.tall === 4, `${kind} ${key}`);
    }
  }
});
test('a mosaic that stands is not offered again', () => {
  const d = calm(60, 4), p = planOf(make(d, 3)), built = after(p, d, 99).data, next = make(built, 3);
  assert.equal(next.stats.fields, 13);
  assert.ok([...spots(planOf(next))].some((k) => !spots(p).has(k)));
});

test('begun: at every throw the rest can be thrown, and «Пересчитать» keeps the drawing and all that is thrown', () => {
  for (const [kind, seed] of [['even', 1], ['clusters', 2], ['streets', 3], ['river', 1]]) for (const levels of [3, 4]) {
    const d = busy(80, seed, kind), got = make(d, levels), p = planOf(got), links = sideIds(p.shapes);
    for (let k = 1; k <= links.size; k += levels === 3 ? 2 : 5) {
      const { thrown, data } = after(p, d, k), tell = `${kind} ${levels}, ${k} thrown`, now = stepsOf(p, data, { thrown });
      assert.deepEqual([now.total.bad.length, now.total.fields], [0, FIELDS[got.stats.tall]], tell);
      const anew = change(data, p, {}, { thrown, anew: true });
      assert.ok(!anew.error, tell);
      same(sideIds(anew.next.shapes), links);
      assert.deepEqual([anew.stats.fields, anew.stats.bad], [FIELDS[got.stats.tall], 0], tell);
      // whatever number is asked for
      const other = change(data, p, { levels: 7 - levels }, { thrown });
      same(sideIds(other.next.shapes), links);
      assert.equal(other.stats.choice, undefined);
    }
  }
});
test('begun, and a portal has fallen: it is made whole again, or it is said that it can\'t be', () => {
  const told = { whole: 0, not: 0, better: 0 };
  for (const [kind, seed] of [['even', 2], ['clusters', 1], ['streets', 2], ['river', 3]]) {
    const d = busy(80, seed, kind), p = planOf(make(d)), links = sideIds(p.shapes);
    for (const key of spots(p)) for (const k of [21, 42]) {
      const { thrown, data } = after(p, d, k, key), was = stepsOf(p, data, { thrown }), got = change(data, p, {}, { thrown, anew: true });
      if (got.error) { assert.equal(got.error.code, 'begun'); assert.ok(was.total.bad.length, 'some of the links can\'t be thrown, as it is said'); told.not++; continue; }
      same(sideIds(got.next.shapes), links);
      assert.equal(got.stats.bad, 0);
      told.whole++; told.better += was.total.bad.length > 0;
    }
  }
  assert.ok(told.whole > 40 && told.not > 10 && told.better > 2, JSON.stringify(told));
});
test('begun, and a portal of it left out: with all its links thrown nothing changes, else it can\'t be', () => {
  const d = busy(80, 1), p = planOf(make(d)), { thrown, data } = after(p, d, 20), done = new Set(thrown);
  for (const key of spots(p)) {
    const all = [...sideIds(p.shapes)].filter((id) => id.split('|').includes(key)).every((id) => done.has(id)), got = change(data, p, { out: [pointsOf(key)] }, { thrown });
    if (all) same(sideIds(got.next.shapes), sideIds(p.shapes)); else assert.equal(got.error?.code, 'begun');
  }
});
test('thrown in an order of the player\'s own, with fields lost: the rest is still thrown', () => {
  const d = calm(60, 2), p = planOf(make(d, 3)), all = [...calcOf(p.shapes)], byKey = new Map(d.portals.map((q) => [coordKey(q), q]));
  // the sides of the largest triangle first
  const { corners } = treeIn(p, d), outer = all.filter(([id]) => id.split('|').every((k) => corners.includes(k))).map(([id]) => id);
  const links = outer.map((id) => { const [a, b] = id.split('|').map((k) => byKey.get(k)); return { id, a, b, faction: 'res' }; }), data = { ...d, links, fields: [{ id: 'f', v: corners.map((k) => byKey.get(k)), faction: 'res' }] };
  const got = change(data, p, {}, { thrown: outer, anew: true });
  assert.equal(got.error?.code, 'begun', 'all that is inside is under a field');
  // one at a time, whichever can be thrown: what is left of it is told as it is
  const r = rng(5);
  for (let i = 0; i < 6; i++) {
    const { thrown, data: now } = after(p, d, 2 + i), next = stepsOf(p, now, { thrown }).steps.flatMap((s) => s.todo), e = next[r.int(next.length)], more = { ...now, links: [...now.links, { id: 'mine', a: e.a, b: e.b, faction: 'res' }] };
    const it = change(more, p, {}, { thrown: [...thrown, e.id], anew: true });
    if (it.error) assert.equal(it.error.code, 'begun'); else { same(sideIds(it.next.shapes), sideIds(p.shapes)); assert.equal(it.stats.bad, 0); }
  }
});

test('beside links of the player\'s own: a side of the mosaic that stands, and one that closes a field more', () => {
  const ps = [['a', 100, 100], ['b', 900, 100], ['c', 500, 800], ['m', 500, 350], ['ab', 470, 200], ['bc', 640, 430], ['ac', 360, 430], ['x', 500, 20]].map(([id, x, y]) => portalAt(id, x, y)), by = Object.fromEntries(ps.map((p) => [p.id, p]));
  const seven = ps.slice(0, 7), ring = calm(12, 1).ring.map((p) => ({ lat: p.lat < 55.7501 ? 55.745 : 55.77, lng: p.lng < 37.6001 ? 37.595 : 37.63 }));
  const map = (portals, ...own) => ({ portals, links: own.map(([p, q], i) => ({ id: 'own' + i, a: by[p], b: by[q], faction: 'res' })), fields: [], corners: [], truncated: {}, observedAt: 1, ring });
  for (const own of [[], ['a', 'm'], ['b', 'm'], ['a', 'b'], ['m', 'bc']]) {
    const d = map(seven, ...(own.length ? [own] : [])), got = make(d, 3), tell = own.join('–');
    assert.ok(!got.error, tell);
    assert.deepEqual([got.stats.tall, got.stats.fields, got.stats.bad], [3, 13, 0], tell);
    assert.equal(walk(got.next.shapes, d, { said: tell }), 13, tell);
  }
  const d = map(ps, ['x', 'a'], ['x', 'b']), got = make(d, 3);
  assert.ok(!got.error);
  assert.deepEqual([got.stats.tall, got.stats.bad], [3, 0]);
  assert.ok(got.stats.fields >= 13 && walk(got.next.shapes, d) >= 13);
});
test('among many links of the player\'s own four layers come out where they can', () => {
  for (const [kind, n, own, seed] of [['clusters', 100, 25, 3], ['even', 100, 25, 5], ['even', 45, 6, 4]]) {
    const d = district({ kind, n, side: 200 * Math.sqrt(n), seed, enemy: 0.2, links: 8, own, low: 0.2 }), got = make(d), tell = `${kind} ${n} ${seed}`;
    assert.equal(got.stats.tall, 4, tell);
    assert.ok(walk(got.next.shapes, d, { said: tell, left: (_, it) => it.faction === 'res' }) >= 40, tell);
  }
});
test('links of the plan that stand unmarked are the linking begun, too', () => {
  const d = calm(60, 1), p = planOf(make(d)), { data } = after(p, d, 5), now = stepsOf(p, data), { begun, tall } = mosaic.numbers({ all: now.plan.links, fields: now.plan.fieldList, thrown: now.marks, beside: now.beside });
  assert.deepEqual([begun, tall], [true, 4]);
  same(sideIds(change(data, p, { levels: 3 }).next.shapes), sideIds(p.shapes));
});
test('begun and changed by hand: it is said so', () => {
  const d = calm(60, 1), p = planOf(make(d)), { thrown, data } = after(p, d, 5), at = p.shapes.findLastIndex((s) => s.type === 'polygon');
  const less = { ...p, shapes: [...p.shapes.filter((s, i) => i !== at && !s.latLngs.some((q) => coordKey(q) === [...spots(p)].find((k) => !thrown.some((id) => id.includes(k)))))] }, got = change(data, less, {}, { thrown, anew: true });
  assert.equal(got.error?.code, 'edited');
});
test('what a drawing is: told by its links in any order, with those that stood before it, and not of one changed by hand', () => {
  for (const levels of [3, 4]) {
    const d = calm(60, 6), p = planOf(make(d, levels)), links = [...sideIds(p.shapes)].map((id) => id.split('|').map(pointsOf)), it = treeOf(links);
    assert.deepEqual([it.levels, it.corners.length, it.mids.length], [levels, 3, levels === 3 ? 4 : 13]);
    assert.deepEqual(treeOf([...links].reverse().map(([a, b]) => [b, a])), it);
    assert.deepEqual(treeOf([...links, ...links]), it, 'a link said twice is one');
    assert.equal(treeOf(links.slice(1)), null);
    assert.equal(treeOf([...links, [links[0][0], portalAt('x', -500, -500)]]), null);
  }
  assert.equal(treeOf([]), null);
  // of an own link that was there the drawing is a mosaic still
  const d = calm(60, 7), p = planOf(make(d, 3)), [id] = sideIds(p.shapes), [a, b] = id.split('|').map((k) => d.portals.find((q) => coordKey(q) === k)), own = { ...d, links: [{ id: 'own', a, b, faction: 'res' }] }, q = planOf(make(own, 3));
  assert.equal(treeIn(q, own).levels, 3);
});
test('the parameter: only three and four are kept, and another type has none of it', () => {
  const ring = calm(12, 1).ring;
  for (const [levels, kept] of [[3, 3], [4, 4], [5, undefined], ['4', undefined], [null, undefined]]) {
    assert.equal(cleanRecipe({ ring, mode: 'mosaic', levels })?.levels, kept);
    assert.equal(recipeOf({ type: 'mosaic', shapes: [], area: { ring, mode: 'mosaic', levels } }).levels, kept ?? 4);
  }
  assert.equal(cleanRecipe({ ring, mode: 'web', layers: 5, levels: 3 }).levels, undefined);
});
test('what the choice says: what can\'t be had and why, what the other number comes to', () => {
  const { off, warn, hint } = mosaic.own[0].control, state = { asked: 4, now: 4, begun: false, told: null }, other = { levels: 3, path: 812, moves: true };
  const all = (more) => { const s = { ...state, ...more }; return [off(3, s), off(4, s), warn(s), hint(s)]; };
  assert.deepEqual(all({}), ['', '', '', '']);
  assert.deepEqual(all({ told: { other } }), ['', '', '', '3 слоя встанут в другом месте, путь около 812 м']);
  assert.deepEqual(all({ asked: 3, now: 3, told: { other: { levels: 4, path: 2940, moves: false } } })[3], '4 слоя встанут здесь же, путь около 2,9 км');
  assert.deepEqual(all({ now: 3 }), ['', 'в этой зоне не выходят', '4 слоя в этой зоне не выходят, построено 3. Обведите зону больше', '']);
  assert.deepEqual(all({ asked: 3, now: 3, told: { other: null } }), ['', 'в этой зоне не выходят', '', '']);
  assert.deepEqual(all({ now: 3, begun: true }), ['', 'линковка начата', '', '']);
  assert.deepEqual(all({ begun: true, told: { other } }), ['линковка начата', '', '', '']);
  assert.deepEqual(all({ now: 0 }), ['', '', '', '']);
});
test('the app\'s own order said anew is as good', () => {
  const d = calm(60, 8), p = planOf(make(d)), q = { ...p, ...dropOrder({ ...p, thrown: [], faction: 'res', data: d }) }, now = stepsOf(q, d);
  assert.deepEqual([now.total.fields, now.total.bad.length], [40, 0]);
});
