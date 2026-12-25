import test from 'node:test';
import assert from 'node:assert/strict';
import { createSight } from '../src/plugins/plan-sight.js';
import { coordKey } from '../src/game/link-rules.js';

const p = (id, lat, lng) => ({ id, lat, lng });
// a plan link from A to B along the parallel, the enemy's X–Y across it
const A = p('a', 55.70, 37.60), B = p('b', 55.70, 37.64), X = p('x', 55.69, 37.62), Y = p('y', 55.71, 37.62), Z = p('z', 55.71, 37.66);
const plan = [{ type: 'polyline', latLngs: [A, B] }];
const link = (a, b, faction = 'enl') => ({ id: a.id + b.id, a, b, faction });
const field = (...v) => ({ id: v.map((q) => q.id).join(''), v, faction: 'enl' });
const portal = (q, faction, resoCount = 8, extra) => ({ ...q, name: q.id.toUpperCase(), faction, level: 6, resoCount, ...extra });
const ALL = { w: 37.5, s: 55.6, e: 37.8, n: 55.8 };
const load = (observedAt, over = {}) => ({ observedAt, bbox: ALL, lod: { has_portals: true, min_link_length_m: 0 }, truncated: null, portals: [], corners: [], links: [], fields: [], ...over });
const event = (kind, time, faction, ...portals) => ({ kind, time, faction, portals });
function open(shapes = plan) { const s = createSight(); s.watch('one', shapes); return s; }
const ids = (s) => [s.world().links.map((l) => l.id).sort(), s.world().fields.map((f) => f.id).sort()];

test('kept: what crosses the plan, stands on its portals or lies over them', () => {
  const s = open();
  const over = field(X, p('f', 55.71, 37.58), p('g', 55.715, 37.63)); // over nothing of the plan, across it
  const cover = field(p('k', 55.69, 37.59), p('l', 55.72, 37.59), p('m', 55.70, 37.61)), aside = field(Y, Z, p('q', 55.72, 37.62));
  s.take(load(10, { links: [link(X, Y), link(B, Z), link(Y, Z)], fields: [cover, aside, over], portals: [portal(A, 'res'), portal(X, 'enl')], corners: [{ ...B, faction: 'enl' }] }));
  assert.deepEqual(ids(s), [['bz', 'xy'], ['klm', 'xfg']]);
  assert.deepEqual([s.world().portals.map((q) => q.id), s.world().corners.map((q) => q.id)], [['a'], ['b']]);
  assert.equal(s.world(), s.world()); // the same until something changes
});

test('the map moved away, zoomed out or cut: nothing is forgotten', () => {
  const s = open();
  const cover = field(p('k', 55.69, 37.59), p('l', 55.72, 37.59), p('m', 55.70, 37.61));
  s.take(load(10, { links: [link(X, Y)], fields: [cover] }));
  const kept = [['xy'], ['klm']];
  const away = { bbox: { w: 38, s: 55, e: 39, n: 56 } };
  for (const over of [away, { truncated: { links: true, fields: true } }]) { s.take(load(20, over)); assert.deepEqual(ids(s), kept); }
  s.take(load(21, { lod: { min_link_length_m: 5000 }, fields: [cover] }));
  assert.deepEqual(ids(s), kept);
  s.take(load(22, { lod: { min_link_length_m: 2000 }, fields: [cover] })); // longer than that: it would be here
  assert.deepEqual(ids(s), [[], ['klm']]);
  s.take(load(23, { truncated: { links: true } }));
  assert.deepEqual(ids(s), [[], []]); // the fields were not cut
});

test('one end of the link in the load, or only its crossing with the plan, is enough', () => {
  const box = (lat, lng) => ({ bbox: { w: lng - 0.002, e: lng + 0.002, s: lat - 0.002, n: lat + 0.002 } });
  for (const [at, left] of [[[55.69, 37.62], []], [[55.71, 37.62], []], [[55.70, 37.62], []], [[55.705, 37.62], ['xy']]]) {
    const s = open();
    s.take(load(10, { links: [link(X, Y)] }));
    s.take(load(20, box(...at)));
    assert.deepEqual(ids(s)[0], left, at.join());
  }
  const s = open(), cover = field(p('k', 55.65, 37.60), p('l', 55.75, 37.55), p('m', 55.75, 37.62));
  s.take(load(10, { fields: [cover] }));
  s.take(load(20, box(55.73, 37.60)));
  assert.deepEqual(ids(s)[1], ['klm']);
  s.take(load(30, box(55.70, 37.60))); // the portal it lies over
  assert.deepEqual(ids(s)[1], []);
});

test('a cut answer with something in the way brings it', () => {
  const s = open();
  s.take(load(10, { links: [link(X, Y)], truncated: { portals: true, links: true, fields: true } }));
  assert.deepEqual(ids(s)[0], ['xy']);
});

test('COMM takes away and never brings', () => {
  const s = open();
  s.hear([event('link_create', 5, 'enl', X, Y)]);
  assert.deepEqual(ids(s), [[], []]);
  s.take(load(10, { links: [link(X, Y), link(B, Z)], fields: [field(X, Y, B)] }));
  assert.equal(s.hear([event('link_destroy', 12, 'res', Y, X)]), true);
  assert.deepEqual(ids(s), [['bz'], []]); // and the field on it
  s.take(load(20, { links: [link(X, Y), link(B, Z)], fields: [field(X, Y, B)] }));
  s.hear([event('neutralize', 22, 'res', B)]);
  assert.deepEqual(ids(s), [['xy'], []]);
  s.take(load(30, { links: [link(X, Y)], fields: [field(X, Y, B)] }));
  assert.equal(s.hear([event('field_destroy', 31, 'res', B, X, Y)]), true);
  assert.deepEqual(ids(s), [['xy'], []]);
  s.hear([event('capture', 33, 'res', X)]);
  assert.deepEqual(ids(s), [[], []]);
});

test('the later word counts, whichever comes first', () => {
  const s = open();
  s.hear([event('link_destroy', 12, 'res', X, Y), event('neutralize', 14, 'res', B)]);
  s.take(load(11, { links: [link(X, Y), link(B, Z)], fields: [field(X, Y, B)], portals: [portal(B, 'enl')] }));
  assert.deepEqual(ids(s), [[], []]);
  assert.deepEqual(s.world().portals.map((q) => [q.id, q.faction, q.resoCount]), [['b', 'neu', 0]]);
  s.take(load(15, { links: [link(X, Y)], portals: [portal(B, 'res', 3)] }));
  assert.deepEqual([ids(s)[0], s.world().portals[0].faction], [['xy'], 'res']);
  assert.equal(s.hear([event('link_destroy', 13, 'res', X, Y), event('neutralize', 14.5, 'res', B)]), false); // old news
  assert.deepEqual([ids(s)[0], s.world().portals[0].faction], [['xy'], 'res']);
  s.take(load(14, { portals: [portal(B, 'enl')] })); // an older load
  assert.deepEqual([ids(s)[0], s.world().portals[0].faction], [['xy'], 'res']);
  // the older load has not made the link older: what fell between them did not take it
  s.take(load(14.2, { links: [link(X, Y)] }));
  assert.equal(s.hear([event('link_destroy', 14.5, 'res', X, Y), event('capture', 14.6, 'res', X)]), false);
  assert.deepEqual(ids(s)[0], ['xy']);
});

test('for 30 s after COMM\'s word a load that has the portal as it was before says nothing of it', () => {
  const s = open(), known = () => s.world().portals.filter((q) => q.id === 'b').map((q) => [q.faction, q.resoCount]), old = { links: [link(B, Z)], fields: [field(X, Y, B)], portals: [portal(B, 'enl', 6)] };
  s.take(load(1000, old));
  assert.deepEqual([ids(s), known()], [[['bz'], ['xyb']], [['enl', 6]]]);
  s.hear([event('capture', 2000, 'res', B)]);
  s.take(load(3000, old));
  assert.deepEqual([ids(s), known()], [[[], []], [['res', 1]]]);
  // what is new in it counts: more resonators, a link of the new owner
  s.take(load(4000, { portals: [portal(B, 'res', 5)] }));
  assert.deepEqual(known(), [['res', 5]]);
  s.hear([event('link_create', 5000, 'res', A, B)]);
  s.take(load(6000, { links: [link(B, Z, 'res')], portals: [portal(B, 'res', 5)] }));
  assert.deepEqual([ids(s)[0], known()], [['bz'], [['res', 8]]]);
  // the load of after 30 s is believed whatever it says, and one that bears COMM out ends the waiting
  s.take(load(36_000, old));
  assert.deepEqual([ids(s), known()], [[['bz'], ['xyb']], [['enl', 6]]]);
  s.hear([event('capture', 40_000, 'res', B)]);
  s.take(load(41_000, { portals: [portal(B, 'res', 8)] })); s.take(load(42_000, old));
  assert.deepEqual(known(), [['enl', 6]]);
});

test('a field that fell does not come back with an older load', () => {
  const s = open(), f = field(X, Y, B);
  s.hear([event('capture', 12, 'res', X)]);
  s.take(load(11, { fields: [f] }));
  assert.deepEqual(ids(s)[1], []);
  s.take(load(13, { fields: [f] }));
  assert.deepEqual(ids(s)[1], ['xyb']);
});

test('whose a portal is and its resonators: the last seen, from a far end only the owner', () => {
  const s = open(), look = () => s.world().portals.concat(s.world().corners).map((q) => [q.id, q.faction, q.resoCount ?? null, q.name ?? null]);
  s.take(load(10, { portals: [portal(A, 'res', 6)] }));
  s.take(load(11, { corners: [{ ...A, faction: 'res' }] }));
  assert.deepEqual(look(), [['a', 'res', 6, 'A']]);
  s.take(load(12, { corners: [{ ...A, faction: 'enl' }] }));
  assert.deepEqual(look(), [['a', 'enl', null, 'A']]);
  s.hear([event('capture', 13, 'res', A)]);
  assert.deepEqual(look(), [['a', 'res', 1, 'A']]);
  s.hear([event('link_create', 14, 'res', A, B)]); // thrown: both are complete
  assert.deepEqual(look().sort(), [['a', 'res', 8, 'A'], ['b', 'res', 8, null]]);
  assert.deepEqual([s.seenAt('55.7000000,37.6000000'), s.seenAt('1,1')], [14, 0]);
});

test('another plan starts anew; an edited one keeps what is known and looks through the last loads', () => {
  const s = open();
  s.take(load(10, { links: [link(X, Y), link(Z, p('w', 55.72, 37.60))] }));
  assert.deepEqual(ids(s)[0], ['xy']);
  s.watch('one', [...plan, { type: 'polyline', latLngs: [A, p('t', 55.73, 37.63)] }]);
  assert.deepEqual(ids(s)[0], ['xy', 'zw']);
  s.watch('two', plan);
  assert.deepEqual(ids(s), [[], []]);
  s.take(load(5, { links: [link(X, Y)] }));
  assert.deepEqual(ids(s)[0], ['xy']);
});

test('a full look at the plan holds through the partial ones after it', () => {
  const s = open();
  s.take(load(100, { links: [link(X, Y)] }));
  const partial = { lod: { has_portals: true, min_link_length_m: 3000 } };
  for (const at of [110, 111, 90]) { s.take(load(at, at === 90 ? {} : partial)); assert.deepEqual(ids(s)[0], ['xy']); }
  s.take(load(120));
  assert.deepEqual(ids(s)[0], []);
});

test('the load of all the plan is looked through for a new link, however many came since', () => {
  const s = open();
  s.take(load(10, { links: [link(Y, Z)] }), true);
  for (let i = 0; i < 12; i++) s.take(load(20 + i, { bbox: { w: 38, s: 55, e: 39, n: 56 } }));
  assert.deepEqual(ids(s)[0], []);
  const C = p('c', 55.72, 37.64), D = p('d', 55.70, 37.65);
  s.watch('one', [...plan, { type: 'polyline', latLngs: [C, D] }]); // across Y–Z
  assert.deepEqual(ids(s)[0], ['yz']);
});

test('whether all there is around a portal has been seen, and when', () => {
  const s = open(), at = () => s.world().whole(coordKey(A));
  assert.equal(at(), 0);
  s.take(load(10, { truncated: { links: true } })); assert.equal(at(), 0);
  s.take(load(11, { lod: { min_link_length_m: 500 } })); assert.equal(at(), 0);
  s.take(load(12)); assert.equal(at(), 12);
  s.take(load(13, { bbox: { w: 38, s: 55, e: 39, n: 56 } })); assert.equal(at(), 12);
});

test('since when a link is known: its first load, anew once it fell', () => {
  const s = open(), since = () => s.world().since('55.6900000,37.6200000|55.7100000,37.6200000');
  assert.equal(since(), 0);
  for (const at of [10, 20]) s.take(load(at, { links: [link(X, Y)] }));
  assert.equal(since(), 10);
  s.take(load(30));
  s.take(load(40, { links: [link(X, Y)] }));
  assert.equal(since(), 40);
});
