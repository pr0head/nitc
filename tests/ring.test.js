import test from 'node:test';
import assert from 'node:assert/strict';
import { inRing, labelSpot, linkInRing, movedPoint, nextIssue, ringAround, ringIssue, ringSize, sideMiddle, stretched, withoutPoint, withPoint } from '../src/plugins/ring.js';
import { rng } from './fixtures/random-plans.js';

const p = (lat, lng) => ({ lat, lng });
const at = (x, y) => p(55.75 + y / 1000, 37.6 + x / 1000);
const square = [at(0, 0), at(10, 0), at(10, 10), at(0, 10)];

test('a contour: three points at least, forty at most, no crossing, no larger than allowed', () => {
  assert.equal(ringIssue(square), null);
  assert.equal(ringIssue(square.slice(0, 3)), null);
  assert.equal(ringIssue(square.slice(0, 2)), 'points');
  assert.equal(ringIssue(null), 'points');
  assert.equal(ringIssue([...square.slice(0, 3), p(NaN, 1)]), 'points');
  assert.equal(ringIssue([square[0], square[2], square[1], square[3]]), 'cross');
  const round = (n) => Array.from({ length: n }, (_, i) => at(10 * Math.cos(2 * Math.PI * i / n), 10 * Math.sin(2 * Math.PI * i / n)));
  assert.equal(ringIssue(round(40)), null);
  assert.equal(ringIssue(round(41)), 'points');
  assert.equal(ringIssue(square, 1), 'size');
  assert.equal(ringIssue(square, 2), null);
  // three points of one line, and a side that comes back along another
  assert.equal(ringIssue([at(0, 0), at(5, 0), at(10, 0)]), 'cross');
  assert.equal(ringIssue([at(0, 0), at(10, 0), at(10, 10), at(5, 0)]), 'cross');
  // across the 180th meridian: refused, not taken for a zone around the world
  assert.equal(ringIssue([p(10, 179.99), p(10, -179.99), p(10.01, -179.99)], 30), 'size');
});

test('the size is that of the two points farthest apart, wherever the contour begins', () => {
  const long = [at(0, 0), at(20, 1), at(-20, 2)];
  for (const r of [long, [long[1], long[2], long[0]]]) assert.ok(Math.abs(ringSize(r) - 2505) < 15, String(ringSize(r)));
});

test('a zone drawn out to portals outside it: they are in, nothing of it is lost, and it grows by no more than it has to', () => {
  const [near] = stretched([square], [at(15, 5)]);
  assert.equal(near.length, 5);
  assert.deepEqual(near.filter((q) => !square.includes(q)).length, 1);
  assert.ok(near.at(near.findIndex((q) => !square.includes(q))).lng > at(15, 5).lng, 'some metres past it');
  assert.ok(inRing(near)(at(15, 5)) && !inRing(near)(at(5, 12)) && !inRing(near)(at(17, 5)));
  // one already in changes nothing; of two zones the nearer one goes
  assert.deepEqual(stretched([square], [at(5, 5)]), [square]);
  const other = square.map((q) => p(q.lat, q.lng + 0.04)), two = stretched([square, other], [at(37, 5)]);
  assert.equal(two[0], square); assert.ok(inRing(two[1])(at(37, 5)));
  assert.equal(stretched([], [at(1, 1)]), null);
  const r = rng(9);
  for (let n = 0; n < 300; n++) {
    const size = 3 + n % 38, ring = Array.from({ length: size }, (_, i) => { const a = 2 * Math.PI * i / size, d = 4 + r.next() * 8; return at(d * Math.cos(a), d * Math.sin(a)); });
    if (ringIssue(ring)) continue;
    const points = Array.from({ length: 1 + n % 4 }, () => at(r.next() * 60 - 30, r.next() * 60 - 30)), [got] = stretched([ring], points);
    assert.equal(ringIssue(got), null, `${n}`);
    for (const q of [...points, ...ring]) assert.ok(inRing(got)(q), `${n}`);
  }
});

test('a point that spoils the contour being drawn is told before it is put', () => {
  assert.equal(nextIssue([], at(0, 0)), null);
  assert.equal(nextIssue([at(0, 0)], at(0, 0)), 'cross');
  assert.equal(nextIssue([at(0, 0), at(10, 0)], at(5, 0)), 'cross');
  assert.equal(nextIssue([at(0, 0), at(10, 0), at(10, 10)], at(5, -5)), 'cross');
  assert.equal(nextIssue([at(0, 0), at(10, 0), at(10, 10)], at(0, 10)), null);
  assert.equal(nextIssue([at(0, 0), at(10, 0)], at(100, 0), 5), 'size');
  assert.equal(nextIssue(Array.from({ length: 40 }, (_, i) => at(i, i * i / 40)), at(60, 0)), 'many');
});

test('a contour drawn point by point with nothing wrong can be closed, unless its last side crosses', () => {
  const r = rng(5);
  let closed = 0;
  for (let n = 0; n < 400; n++) {
    const points = [];
    for (let i = 0; i < 9; i++) { const q = at(r.next() * 20, r.next() * 20); if (!nextIssue(points, q)) points.push(q); }
    if (points.length < 3) continue;
    const ring = points.map((q) => [q.lng, q.lat]), T = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const cross = (a, b, c, d) => T(a, b, c) * T(a, b, d) < 0 && T(c, d, a) * T(c, d, b) < 0;
    const last = [ring.at(-1), ring[0]];
    const spoilt = ring.slice(1, -2).some((a, i) => cross(...last, a, ring[i + 2]));
    assert.equal(ringIssue(points), spoilt ? 'cross' : null);
    closed += !spoilt;
  }
  assert.ok(closed > 100);
});

test('points added, moved, taken off; the middle of a side lies on it', () => {
  const m = sideMiddle(square, 3), more = withPoint(square, 3, m);
  assert.equal(more.length, 5);
  assert.deepEqual(more.at(-1), m);
  assert.ok(Math.abs(m.lng - 37.6) < 1e-9 && m.lat > 55.7549 && m.lat < 55.7551);
  assert.equal(inRing(square)(m), true);
  assert.deepEqual(withoutPoint(more, 4), square);
  assert.deepEqual(movedPoint(square, 0, m)[0], m);
  assert.equal(square.length, 4);
});

test('in a zone with a notch a link across the notch is not inside, though both its ends are', () => {
  const notch = [at(0, 0), at(10, 0), at(10, 10), at(6, 10), at(6, 3), at(4, 3), at(4, 10), at(0, 10)];
  const inside = inRing(notch), link = linkInRing(notch);
  const [a, b, c] = [at(2, 8), at(8, 8), at(5, 1)];
  assert.deepEqual([a, b, c, at(5, 8), at(11, 1)].map(inside), [true, true, true, false, false]);
  assert.equal(link(a, b), false);
  assert.equal(link(a, c), false);
  assert.equal(link(at(2, 1), at(8, 1)), true);
});

test('a contour round the points: all of them inside, near, sound, with few points to drag', () => {
  let seed = 11;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let n = 0; n < 400; n++) {
    const lat = r() * 140 - 70, lng = r() * 300 - 150, long = 0.0005 + r() * 0.2, wide = r() < 0.3 ? 0 : long * r(), turned = r() * 7;
    const points = [...Array(1 + Math.floor(r() * 12))].map(() => { const [x, y] = [(r() - 0.5) * long, (r() - 0.5) * wide]; return { lat: lat + x * Math.sin(turned) + y * Math.cos(turned), lng: lng + x * Math.cos(turned) - y * Math.sin(turned) }; });
    const ring = ringAround(points), size = ringSize(ring), sides = ring.map((p, i) => ringSize([p, ring[(i + 1) % ring.length]]));
    assert.ok(points.every(inRing(ring)), 'inside');
    assert.equal(ringIssue(ring), null);
    assert.ok(ring.length >= 4 && ring.length <= 8);
    assert.ok(size <= ringSize(points) * 1.5 + 200, `${size} round ${ringSize(points)}`);
    assert.ok(Math.min(...sides) > 30, `${Math.min(...sides)} of ${size}`);
  }
  assert.equal(ringAround([]), null);
  assert.equal(ringAround([{ lat: 10, lng: 179.9 }, { lat: 10, lng: -179.9 }]), null, 'over the 180th meridian');
});

test('the name of a zone stands inside it, at its widest near the middle', () => {
  const at = (list) => list.map(([lat, lng]) => ({ lat, lng }));
  const square = at([[55, 37], [55, 37.1], [55.1, 37.1], [55.1, 37]]), got = labelSpot(square);
  assert.ok(Math.abs(got.at.lat - 55.05) < 0.001 && Math.abs(got.at.lng - 37.05) < 1e-9);
  assert.ok(Math.abs(got.west.lng - 37) < 1e-9 && Math.abs(got.east.lng - 37.1) < 1e-9);
  // a horseshoe: its middle is outside
  const shoe = at([[55, 37], [55, 37.1], [55.1, 37.1], [55.1, 37.07], [55.03, 37.07], [55.03, 37.03], [55.1, 37.03], [55.1, 37]]), spot = labelSpot(shoe);
  for (const p of [spot.at, { ...spot.at, lng: spot.west.lng + 1e-6 }, { ...spot.at, lng: spot.east.lng - 1e-6 }]) assert.ok(inRing(shoe)(p));
});
