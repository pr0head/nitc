import test from 'node:test';
import assert from 'node:assert/strict';
import { directLinks } from '../src/plugins/link-directions.js';

// a hub and its points: {hub, links}, every link drawn from the hub
function star(n, { pin, len = 100 } = {}) {
  const portal = (key) => ({ key, deg: 0, inc: 0, out: 0 });
  const hub = portal('hub'), points = Array.from({ length: n }, (_, i) => portal('p' + i));
  const links = points.map((b) => ({ id: b.key, a: hub, b, len, pin: pin ? hub : null }));
  for (const e of links) { e.a.deg++; e.b.deg++; }
  return { hub, links, portals: [hub, ...points] };
}
const rules = { hold: new Map(), ours: () => true, reach: () => true, limit: 8 };
const from = (links) => links.map((e) => e.from.key);

test('toward the busier end; pinned and held ones as they are', () => {
  const { hub, links, portals } = star(3);
  links[0].pin = hub;
  directLinks(links, portals, { ...rules, hold: new Map([['p1', 'hub']]) });
  assert.deepEqual(from(links), ['hub', 'hub', 'p2']);
  assert.deepEqual([hub.out, hub.inc, portals[2].inc, portals[3].out], [2, 1, 1, 1]);
});

test('a portal that cannot reach is thrown to, if the other end can', () => {
  const { links, portals } = star(3);
  directLinks(links, portals, { ...rules, reach: (p) => (p.key === 'p1' ? false : null) });
  assert.deepEqual(from(links), ['p0', 'hub', 'p2']);
});

test('over the limit links are turned, those the linking goes by last, but not the pinned', () => {
  const held = star(10), hold = new Map(held.links.map((e) => [e.id, 'hub']));
  directLinks(held.links, held.portals, { ...rules, hold });
  assert.equal(held.hub.out, 8);
  // but the thrown are thrown
  const thrown = star(10);
  directLinks(thrown.links, thrown.portals, { ...rules, hold, stands: (id) => id !== 'p3' });
  assert.deepEqual(from(thrown.links).map((k, i) => (k === 'hub' ? '' : i)).join(''), '3');
  const some = star(10);
  directLinks(some.links, some.portals, { ...rules, hold: new Map(some.links.slice(0, 8).map((e) => [e.id, 'hub'])) });
  assert.deepEqual(from(some.links).slice(8), ['p8', 'p9']);
  const pinned = star(10, { pin: true });
  directLinks(pinned.links, pinned.portals, rules);
  assert.equal(pinned.hub.out, 10);
});

// a hub over the limit by automatic directions: its points are busier, all goes from it
function overloaded(n) {
  const got = star(n);
  for (const p of got.portals.slice(1)) p.deg = 20;
  return got;
}
const turned = (links) => from(links).filter((k) => k !== 'hub');

test('over the limit by automatic directions: the least loaded ends take the links over', () => {
  const { hub, links, portals } = overloaded(10);
  for (const p of portals.slice(1)) if (!['p4', 'p7'].includes(p.key)) p.out = 1; // they throw something already
  directLinks(links, portals, rules);
  assert.equal(hub.out, 8);
  assert.deepEqual(turned(links), ['p4', 'p7']);
});

test('over the limit a link is not turned to an end that surely cannot reach', () => {
  const near = (...keys) => ({ ...rules, reach: (p) => p.key === 'hub' || (keys.includes(p.key) ? null : false) });
  const some = overloaded(10);
  directLinks(some.links, some.portals, near('p6', 'p9'));
  assert.deepEqual([some.hub.out, turned(some.links)], [8, ['p6', 'p9']]);
  const one = overloaded(10);
  directLinks(one.links, one.portals, near('p6'));
  assert.deepEqual([one.hub.out, turned(one.links)], [9, ['p6']]);
});
