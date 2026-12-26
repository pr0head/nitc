import test from 'node:test';
import assert from 'node:assert/strict';
import { planSteps } from '../src/plugins/plan-steps.js';
import { dropOrder, roundGone, setRaze } from '../src/plugins/plan-edits.js';
import { priceFor } from '../src/plugins/plan-prices.js';
import { changeRoute, cleanRoute, openRoute, thingKey } from '../src/plugins/plan-route.js';
import { flip, goRound, strays } from '../src/plugins/plan-ways.js';
import { randomWar, rng, walkSteps, withStray } from './fixtures/random-plans.js';
import { arcsCross, greatArc } from '../src/map/geo.js';
import { coordKey as key, linkKey } from '../src/game/link-rules.js';

const zone = (data) => ({ ...data, observedAt: 1, bbox: { w: 37, s: 55, e: 39, n: 57 }, lod: { has_portals: true, min_link_length_m: 0 }, truncated: {} });
const bads = (now) => new Set(now.total.bad.map((b) => b.e.id));
const arc = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);
// a war with one link of ours thrown to the wrong portal, 2000 of them
function* cases(n) {
  for (let seed = 1, got = 0; got < n; seed++) {
    const r = rng(seed), first = randomWar(r), war = withStray(r, first, planSteps(first.input).throws);
    if (!war) continue;
    got++;
    const now = planSteps(war.input), [h] = strays(now, now.steps.find((s) => s.todo.length));
    yield { war, input: war.input, now, h, data: zone(war.input.data), tell: `seed ${seed}: ` };
  }
}

// the fields there would be without the wrong link, walked
function without(war, clear) {
  const built = {};
  walkSteps({ ...war, up: war.up.filter((l) => l !== war.stray) }, clear.steps, bads(clear), built);
  return built.fields;
}

test('Н1 the wrong link gone round: what is thrown first, what it crosses at the end, each with its reason, the price true', () => {
  const why = { crossed: 0, covered: 0, unsafe: 0 };
  for (const { war, input, now, h, data, tell } of cases(2000)) {
    assert.equal(h?.id, linkKey(...war.stray), tell);
    const way = goRound(input, now, data, h), after = planSteps({ ...input, ...way.change }), clear = planSteps({ ...input, ...setRaze(input, [h], null) });
    assert.equal(after.total.fields - clear.total.fields, way.fields, tell);
    const order = after.steps.flatMap((s) => s.links.map((e) => e.id)), late = way.late.map(({ e }) => e.id);
    assert.deepEqual(order.slice(0, now.marks.length), now.marks, tell + 'the thrown are not first');
    assert.deepEqual(order.slice(order.length - late.length), late, tell + 'the put off are not last');
    const over = now.throws.filter((e) => arcsCross(arc(e.a, e.b), arc(...war.stray))).map((e) => e.id);
    for (const id of over) assert.equal(way.late.find(({ e }) => e.id === id)?.reason, 'crossed', tell);
    for (const { reason } of way.late) why[reason]++;
    // whatever is not at the end can be thrown, in this order
    assert.ok([...bads(after)].every((id) => late.includes(id)), tell);
    const then = {};
    assert.equal(walkSteps(war, after.steps, bads(after), then), '', tell);
    assert.equal(then.fields - without(war, clear), way.fields, tell + 'on the spot');
  }
  assert.ok(Object.values(why).every((n) => n > 50), JSON.stringify(why));
});

test('Н2 a virus on an end of it: a stop for it, the links it takes thrown again, the portal taken at once, the price true', () => {
  let fell = 0, taken = 0;
  for (const { war, input, now, h, data, tell } of cases(2000)) {
    for (const p of h.ends) {
      const way = flip(input, now, data, h, p), after = planSteps({ ...input, ...way.change }), clear = planSteps({ ...input, ...setRaze(input, [h], null) });
      assert.equal(after.total.fields - clear.total.fields, way.fields, tell);
      const stop = after.steps.find((s) => s.tasks.some((t) => t.kind === 'virus'));
      assert.equal(stop?.portal.key, p.key, tell + 'no virus');
      const on = now.plan.links.filter((e) => now.standing.has(e.id) && e.id.includes(p.key));
      assert.deepEqual([way.fall, on.every((e) => after.throws.some((x) => x.id === e.id))], [on.length, true], tell);
      fell += on.length;
      const need = after.throws.some((e) => e.id.includes(p.key));
      assert.equal(stop.tasks.some((t) => t.kind === 'own' && t.enemy && t.deploy), need, tell);
      taken += need;
      const then = {};
      assert.equal(walkSteps(war, after.steps, bads(after), then), '', tell);
      assert.equal(then.fields - without(war, clear), way.fields, tell + 'on the spot');
    }
  }
  assert.ok(fell > 300 && taken > 500, `${fell} ${taken}`);
});

const at = (id, lat, lng, faction = 'res') => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: 8, resoCount: 8 });
const line = (a, b, step) => ({ type: 'polyline', latLngs: [a, b].map(({ lat, lng }) => ({ lat, lng })), nitc: { dir: [1], ...(step && { step: [step] }) } });
const world = (portals, links = [], over = {}) => ({ portals, corners: [], links: links.map(([a, b, faction = 'res']) => ({ id: a.id + b.id, a, b, faction })), fields: [], names: new Map(), ...over });

test('Н4 a portal of more throws than eight: none of them is put off for that', () => {
  const hub = at('H', 0, 0), rim = Array.from({ length: 11 }, (_, i) => at('R' + i, 5 * Math.cos(i / 2), 8 * Math.sin(i / 2)));
  const input = { shapes: rim.map((p) => line(hub, p)), faction: 'res', data: world([hub, ...rim]) }, now = planSteps(input);
  assert.deepEqual(goRound(input, now, zone(input.data)), { why: 'same' });
  const S = at('S', 6, 0), T = at('T', 6, 1), far = world([hub, ...rim, S, T], [[S, T], [at('U', 1, -9), at('V', 1, 9)]]);
  const it = { ...input, data: far }, n = planSteps(it), [h] = strays(n, n.steps[0]);
  assert.ok(goRound(it, n, zone(far), h).late.every((d) => d.reason === 'crossed'));
});

test('the rest counted anew without a wrong link: for a better plan only, by a whole load only, not for a huge plan', () => {
  // the field closed over D first: D's throw comes to nothing in this order
  const [A, B, C, D] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('D', 2, 5)];
  const input = { shapes: [line(A, B, 1), line(C, A, 2), line(C, B, 3), line(D, A, 4)], faction: 'res', data: world([A, B, C, D]) }, now = planSteps(input);
  assert.equal(now.total.bad.length, 1);
  const way = goRound(input, now, zone(input.data));
  assert.deepEqual([way.after.total.bad.length, way.late], [0, []]);
  assert.deepEqual(goRound(input, now, { ...zone(input.data), truncated: { links: true } }), { why: 'incomplete' });
  const ok = { ...input, ...way.change };
  assert.deepEqual(goRound(ok, planSteps(ok), zone(input.data)), { why: 'same' });
  const many = Array.from({ length: 181 }, (_, i) => at('M' + i, 0.05 * i, 20)), big = { shapes: many.map((p) => line(p, A)), faction: 'res', data: world([A, ...many]) };
  assert.deepEqual(goRound(big, planSteps(big), zone(big.data)), { why: 'long' });
});

test('a throw marked by hand and not on the map yet is in the way of the others all the same', () => {
  const [A, B, S, T, C, D, U, V] = [at('A', 0, 0), at('B', 0, 10), at('S', -5, 4), at('T', 5, 4), at('C', 20, 0), at('D', 20, 10), at('U', 16, 5), at('V', 24, 5)];
  const input = { shapes: [line(A, B), line(S, T), line(C, D)], faction: 'res', data: world([A, B, S, T, C, D, U, V], [[U, V]]), thrown: [linkKey(A, B)], tasks: new Map([[linkKey(A, B), { at: 1, state: 'hand' }]]) };
  const now = planSteps(input), [h] = strays(now, now.steps[0]);
  assert.equal(h.id, linkKey(U, V));
  assert.deepEqual(goRound(input, now, zone(input.data), h).late.map((d) => d.e.id).sort(), [linkKey(C, D), linkKey(S, T)].sort());
});

test('whose link it is: of the step\'s portal first, one spoken of already isn\'t offered; others that fall with a virus are told', () => {
  const [A, B, S, T, U, V] = [at('A', 0, 0), at('B', 0, 10), at('S', -5, 4), at('T', 5, 4), at('U', -5, 6), at('V', 5, 6)], W = at('W', -9, 4);
  const input = { shapes: [line(A, B)], faction: 'res', data: world([A, B, S, T, U, V, W], [[S, T], [U, V], [S, W]]) }, now = planSteps(input);
  assert.equal(strays(now, now.steps[0]).length, 2);
  assert.deepEqual(strays(now, { portal: { key: key(U) } }).map((h) => h.id), [linkKey(U, V), linkKey(S, T)]);
  const h = now.hurdles.find((x) => x.id === linkKey(S, T)), way = flip(input, now, zone(input.data), h, h.ends.find((p) => p.key === key(S)));
  assert.deepEqual([way.fall, way.more, way.far], [0, 1, false]);
  const field = (...v) => ({ id: v.map((p) => p.id).join(''), faction: 'res', v }), near = { ...zone(input.data), fields: [field(S, W, T), field(A, B, S), field(U, V, T)] };
  assert.equal(flip(input, now, near, h, h.ends.find((p) => p.key === key(S))).moreFields, 1); // A–B–S has a side in the plan, U–V–T stays
  assert.ok(flip(input, now, { ...zone(input.data), bbox: { w: 37.6, s: 55.7, e: 37.7, n: 55.8 } }, h, h.ends.find((p) => p.key === key(S))).far);
  const said = planSteps({ ...input, ...way.change });
  assert.deepEqual(strays(said, said.steps[0]).map((x) => x.id), [linkKey(U, V)]);
});

test('В4 the order gone round a link: the link is answered, gone it gives the old order back at the price told', () => {
  let better = 0, kept = 0;
  for (const { input, now, h, data, tell } of cases(700)) {
    const way = goRound(input, now, data, h), then = { ...input, ...way.change }, after = planSteps(then), it = after.hurdles.find((x) => x.id === h.id);
    if (it) { kept++; assert.deepEqual([it.round, it.kept, it.portal], [true, true, null], tell); }
    assert.equal(roundGone(then, after), null, tell + 'it stands');
    // sent to another player, or read anew
    assert.deepEqual(cleanRoute(JSON.parse(JSON.stringify(then.route))), then.route, tell);
    // it has fallen
    const clean = { ...then, data: { ...then.data, links: then.data.links.filter((l) => linkKey(l.a, l.b) !== h.id) } }, free = planSteps(clean), gone = roundGone(clean, free);
    assert.equal(gone.links.map((l) => linkKey(...l)).join(), h.id, tell); assert.equal(gone.auto, openRoute(way.change.route).auto, tell);
    const cost = priceFor(clean, free, { order: true }), back = planSteps({ ...clean, ...dropOrder(clean) });
    assert.deepEqual([back.total.fields - free.total.fields, back.total.path - free.total.path], [cost.fields, cost.path], tell);
    if (cost.fields > 0) better++;
    assert.equal(roundGone({ ...clean, ...dropOrder(clean) }, back), null, tell);
    // a throw drawn since and in its way: a question again
    const [e] = after.throws.filter((x) => it?.over.includes(x.id));
    if (e) {
      const less = changeRoute(then.route, (o) => { o.steps = o.steps.map(({ p, to }) => ({ p, to: to.filter((q) => thingKey([p, q]) !== e.id) })).filter((s) => s.to.length); });
      assert.equal(planSteps({ ...then, route: less }).hurdles.find((x) => x.id === h.id).round, undefined, tell);
    }
  }
  assert.ok(better > 20 && kept > 300, `${better} ${kept}`);
});
