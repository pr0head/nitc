import test from 'node:test';
import assert from 'node:assert/strict';
import { planSteps } from '../src/plugins/plan-steps.js';
import { dropArrows, dropOrder, edgesOf, keepOrder, returnLinks, rolesOf, setEdge, setRaze, setRole, skipLinks, turnLink } from '../src/plugins/plan-edits.js';
import { printOf } from '../src/plugins/link-walk.js';
import { linksOf } from '../src/plugins/draw-links.js';
import { coordKey as key, linkKey } from '../src/game/link-rules.js';
import { randomWar, rng } from './fixtures/random-plans.js';

const at = (id, lat, lng, faction = 'res') => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: 8, resoCount: 8 });
const bare = ({ lat, lng }) => ({ lat, lng });
const tri = (...v) => ({ type: 'polygon', color: '#a24ac3', latLngs: v.map(bare) });
const line = (a, b) => ({ type: 'polyline', color: '#a24ac3', latLngs: [a, b].map(bare) });
const [A, B, C, X, Y, Z] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('X', -5, 5, 'enl'), at('Y', 20, 5, 'enl'), at('Z', 20, 6, 'enl')];
const world = (portals, over = {}) => ({ portals, corners: [], links: [], fields: [], names: new Map(), ...over });
const go = (shapes, data = world([A, B, C]), over = {}) => { const input = { shapes, route: null, data, faction: 'res', ...over }; return { input, now: planSteps(input) }; };
const link = (now, a, b) => now.plan.links.find((e) => e.id === linkKey(a, b));

test('a link turned: the same on every shape that has it, the shapes given are left as they were', () => {
  const { input, now } = go([tri(A, B, C), line(B, A)]), e = link(now, A, B), before = JSON.stringify(input);
  const next = { ...input, ...turnLink(input, e) }, after = planSteps(next), again = link(after, A, B);
  assert.equal(again.from.key, e.to.key);
  assert.ok(again.pin && again.sides.every(({ s, i, first }) => s.nitc.dir[i] === (first.key === again.from.key ? 1 : 0)));
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(dropArrows(next).shapes, input.shapes);
});

test('a role takes the arrows off the portal\'s links; an arrow turned after it is stronger', () => {
  const { input, now } = go([tri(A, B, C)]), turned = { ...input, ...turnLink(input, link(now, A, B)) };
  const bySelf = { ...turned, ...turnLink(turned, link(planSteps(turned), B, C)) };
  const role = setRole(bySelf, now.plan.portals.find((p) => p.key === key(A)), 'out');
  assert.equal(role.arrows, 1);
  const next = { ...bySelf, shapes: role.shapes, route: role.route }, after = planSteps(next);
  assert.deepEqual([link(after, A, B).from.key, link(after, A, C).from.key, !!link(after, B, C).pin], [key(A), key(A), true]);
  const back = planSteps({ ...next, ...turnLink(next, link(after, A, B)) });
  assert.equal(link(back, A, B).from.key, key(B));
  const auto = setRole(next, after.plan.portals.find((p) => p.key === key(A)), null);
  assert.deepEqual([rolesOf(next.route).get(key(A)), auto.route], ['out', null]);
});

test('what to take down: one record for each hurdle that has the portal, none as advised', () => {
  const data = world([A, B, C], { links: [{ id: 1, a: X, b: Y, faction: 'enl' }, { id: 2, a: X, b: Z, faction: 'enl' }] }), { input, now } = go([tri(A, B, C)], data);
  const pick = (value) => ({ ...input, ...setRaze(input, now.hurdles, value) }), ends = now.hurdles.flatMap((h) => h.ends);
  const y = pick(ends.find((p) => p.key === key(Y)));
  assert.equal(y.route.raze.length, 1);
  assert.deepEqual(planSteps(y).hurdles.map((h) => h.said), [key(Y), undefined]);
  const none = planSteps(pick(null));
  assert.deepEqual([none.hurdles.map((h) => h.others), none.steps.some((s) => s.stop)], [[true, true], false]);
  assert.equal(setRaze(pick(null), now.hurdles, undefined).route, null);
});

test('where to begin and to finish; one portal for both; a list says it itself', () => {
  const { input, now } = go([tri(A, B, C)]), p = (x) => now.plan.portals.find((q) => q.key === key(x));
  const begin = setEdge(input, 'start', p(B));
  assert.deepEqual(edgesOf(begin.route), { start: key(B), end: null });
  assert.deepEqual(edgesOf(setEdge(begin, 'end', p(B)).route), { start: key(B), end: null });
  assert.equal(setEdge(begin, 'start', null).route, null);
  const kept = keepOrder({ ...input, ...begin }, now.steps);
  assert.deepEqual([edgesOf(kept.route), planSteps({ ...input, ...kept }).own], [{ start: null, end: null }, true]);
  assert.deepEqual(dropOrder(kept), { shapes: input.shapes, route: null });
});

test('links left out and returned: the plan as it was, in the order it has got', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { input } = randomWar(rng(seed)), now = planSteps(input);
    if (!now.throws.length) continue;
    const ids = [now.throws[0].id], out = { ...input, ...skipLinks(input, now, ids) }, back = planSteps({ ...out, ...returnLinks(out, ids) });
    assert.deepEqual([back.plan.skipped.length, back.plan.links.length], [0, now.plan.links.length], 'seed ' + seed);
  }
});

test('the linking takes any change of the route for a change of the plan', () => {
  const { input, now } = go([tri(A, B, C)]), was = printOf(linksOf(input.shapes), null);
  const role = setRole(input, now.plan.portals[0], 'in');
  assert.notEqual(printOf(linksOf(role.shapes), role.route), was);
  assert.equal(printOf(linksOf(input.shapes), undefined), was);
});
