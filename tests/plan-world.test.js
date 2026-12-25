// What is known of the map stays the same object until something the steps of the plan go by changes
// (plan-sight.js): a load of the map that says nothing new costs no calculation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSight } from '../src/plugins/plan-sight.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { coordKey } from '../src/game/link-rules.js';
import { randomWar, rng } from './fixtures/random-plans.js';
import { movingMap } from './fixtures/moving-map.js';
import { stepsText } from './fixtures/same-steps.js';

const at = (id, lat, lng, faction = 'res', more = {}) => ({ id, name: id.toUpperCase(), lat, lng, faction, level: 8, resoCount: 8, ...more });
const A = at('a', 55.70, 37.60), B = at('b', 55.70, 37.64), C = at('c', 55.72, 37.62), X = at('x', 55.69, 37.62, 'enl'), Y = at('y', 55.71, 37.625, 'enl');
const ALL = { w: 37.5, s: 55.6, e: 37.8, n: 55.8 };
const shapes = [{ type: 'polygon', latLngs: [A, B, C].map(({ lat, lng }) => ({ lat, lng })) }];
const link = (a, b, faction = 'enl') => ({ id: a.id + b.id, a, b, faction }), field = (faction, ...v) => ({ id: v.map((p) => p.id).join(''), v, faction });
const load = (observedAt, over = {}) => ({ observedAt, bbox: ALL, lod: { has_portals: true, min_link_length_m: 0 }, truncated: null, corners: [], portals: [A, B, C, X, Y], links: [link(X, Y)], fields: [], ...over });
const open = (id = 'one') => { const s = createSight(); s.watch(id, shapes); return s; };
// the answers of now kept as they are
const still = ({ portals, corners, links, fields, names, wholes, sinces }) => { const was = new Map(wholes), had = new Map(names); return { portals, corners, links, fields, names: had, whole: (k) => was.get(k) ?? 0, since: (id) => sinces.get(id) ?? 0 }; };
const steps = (data) => planSteps({ shapes, faction: 'res', data });

test('the same answer of the map again: the same object, whatever is around the plan', () => {
  const s = open();
  s.take(load(10));
  const world = s.world();
  for (const over of [{}, { portals: [Y, X, C, B, A] }, { portals: [...load(1).portals, at('q', 55.75, 37.7)], links: [link(X, Y), link(at('q', 55.75, 37.7), at('w', 55.76, 37.7))] },
    { portals: [A], truncated: { portals: true, links: true } }, { bbox: { w: 37, s: 55, e: 37.1, n: 55.1 }, portals: [], links: [] }]) {
    s.take(load(s.world().whole(coordKey(A)) + 100, over));
    assert.equal(s.world(), world);
  }
  s.watch('one', shapes);
  assert.equal(s.hear([{ kind: 'link_destroy', time: 5, faction: 'enl', portals: [X, Y] }]), false);
  assert.equal(s.world(), world);
  assert.ok(world.whole(coordKey(A)) > 100 && world.seenAt([X, Y].map(coordKey).sort().join('|')) > 10, 'the times go on');
  s.watch('two', shapes);
  assert.notEqual(s.world(), world);
});

test('another owner, level, resonators, name, link, field or number of the portal: another object', () => {
  const change = { faction: 'enl', level: 7, resoCount: 7, name: 'Другое', id: 'new' };
  const news = [...Object.entries(change).map(([k, v]) => ({ portals: [{ ...A, [k]: v }, B, C, X, Y] })),
    { links: [] }, { links: [link(X, Y, 'mac')] }, { links: [link(Y, X)] }, { links: [link(X, Y), link(A, B, 'res')] }, { fields: [field('enl', X, Y, at('z', 55.7, 37.5))] }, { portals: [A, B, C, X, { ...Y, name: 'Игрек' }] }];
  for (const over of news) {
    const s = open();
    s.take(load(10));
    const world = s.world();
    s.take(load(20, over));
    assert.notEqual(s.world(), world, JSON.stringify(over));
    const again = s.world();
    s.take(load(30, over));
    assert.equal(s.world(), again);
  }
  for (const event of [{ kind: 'capture', faction: 'enl', portals: [A] }, { kind: 'link_destroy', faction: 'enl', portals: [X, Y] }]) {
    const s = open();
    s.take(load(10));
    const world = s.world();
    assert.equal(s.hear([{ time: 20, ...event }]), true);
    assert.notEqual(s.world(), world);
  }
});

test('a cut load and then a whole one with the same things in it: what a whole one proves is told', () => {
  // three links stand and no field is seen: whether there is one the first whole load tells
  const s = open(), three = { links: [link(A, B, 'res'), link(B, C, 'res'), link(C, A, 'res')] };
  s.take(load(10, { ...three, truncated: { fields: true, links: true } }));
  const before = s.world(), had = steps(before).total.fields;
  s.take(load(20, three));
  assert.notEqual(s.world(), before);
  assert.deepEqual([had, steps(s.world()).total.fields], [1, 0]);
  // a side fallen and thrown again since: the whole load knows nothing of the field it may have closed
  const all = s.world();
  s.hear([{ kind: 'link_destroy', time: 30, faction: 'res', portals: [C, A] }]);
  s.take(load(40, { ...three, truncated: { fields: true, links: true } }));
  assert.notEqual(s.world(), all);
  assert.equal(steps(s.world()).total.fields, 1);
  // a corner of the plan where nothing stands
  const t = open(), none = { portals: [B, C, X, Y], links: [] }, bare = () => steps(t.world()).plan.portals.find((p) => p.key === coordKey({ lat: 55.7, lng: 37.61 }))?.bare;
  t.watch('one', [{ type: 'polyline', latLngs: [{ lat: 55.7, lng: 37.61 }, { lat: B.lat, lng: B.lng }] }]);
  t.take(load(10, { ...none, truncated: { portals: true } }));
  const unknown = t.world();
  t.take(load(20, none));
  assert.notEqual(t.world(), unknown);
  t.take(load(30, none));
  const known = t.world();
  t.take(load(40, none));
  assert.equal(t.world(), known);
});

test('at random: the object is the same only when the steps by all that has come are', () => {
  let same = 0, other = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed), war = randomWar(r), { input } = war, m = movingMap(r, war, { quiet: 0.7 }), heard = [], s = createSight();
    const tell = (to, { data, events }) => (data ? to.take(data) : to.hear(events)), count = (data) => stepsText(planSteps({ ...input, data }));
    s.watch('a', input.shapes);
    let world = null, first = null, text = null; // first: the object with its answers as they were when it came
    for (let k = 0; k < 12; k++) {
      const news = m.next();
      heard.push(news);
      tell(s, news);
      const next = s.world();
      if (next !== world) { other++; world = next; first = still(next); text = null; continue; }
      same++;
      // what one who begins anew makes of all that has come
      const fresh = createSight();
      fresh.watch('a', input.shapes);
      for (const x of heard) tell(fresh, x);
      text ??= count(first);
      assert.equal(text, count(fresh.world()), `seed ${seed}, ${k}`);
    }
  }
  assert.ok(same > 800 && other > 800, `${same} the same, ${other} others`);
});
