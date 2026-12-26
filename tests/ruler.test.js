import test from 'node:test';
import assert from 'node:assert/strict';
import { nextRulerPoints, rulerGeometry } from '../src/plugins/ruler-model.js';

test('a third point starts a fresh measurement, without mutating the old one', () => {
  const a = [0, 0], b = [0, .001], c = [2, 2];
  const one = nextRulerPoints([], a);
  const two = nextRulerPoints(one, b);
  assert.deepEqual(one, [a]);
  assert.deepEqual(two, [a, b]);
  assert.deepEqual(nextRulerPoints(two, c), [c]);
});

test('one point and zero distance are distinct', () => {
  assert.deepEqual(rulerGeometry([], 0), { path: [], distance: null, label: '' });
  assert.equal(rulerGeometry([[0, 0]], 0).distance, null);
  const zero = rulerGeometry([[0, 0], [0, 0]], 0);
  assert.equal(zero.distance, 0);
  assert.equal(zero.label, '0 m');
});

test('distance follows the great circle, in metres and kilometres', () => {
  const short = rulerGeometry([[0, 0], [0, .001]], 0);
  assert.ok(Math.abs(short.distance - 111.3195) < .001);
  assert.equal(short.label, '111 m');
  const long = rulerGeometry([[0, 0], [0, 1]], 0);
  assert.ok(Math.abs(long.distance - 111319.49) < .01);
  assert.equal(long.label, '111 km');
});

test('antimeridian path remains short and endpoints stay in one world copy', () => {
  const a = [0, 179.99], b = [0, -179.99];
  const result = rulerGeometry([a, b], 180);
  assert.ok(result.distance > 2226 && result.distance < 2227);
  assert.ok(result.path.every((p, i, arr) => !i || Math.abs(p[1] - arr[i-1][1]) < 1));
  assert.deepEqual(result.path[0], a);
  assert.ok(Math.abs(result.path.at(-1)[1] - 180.01) < .000001);
  const wrapped = rulerGeometry([a, b], -180);
  assert.equal(wrapped.distance, result.distance);
  assert.ok(Math.abs(wrapped.path[0][1] + 180.01) < .000001);
});

test('antipodal route has finite coordinates with a continuous chosen arc', () => {
  const result = rulerGeometry([[0, 0], [0, 180]], 0);
  assert.ok(result.distance > 20e6 && result.distance < 20.1e6);
  assert.ok(result.path.every((p, i, arr) => p.every(Number.isFinite)
    && (!i || Math.abs(p[1] - arr[i-1][1]) < 2)));
  assert.equal(result.path.at(-1)[1], 180);
});

test('non-equatorial antipodes do not hit the singular interpolation', () => {
  const result = rulerGeometry([[55,37],[-55,217]], 127);
  assert.ok(result.path.every((p,i,arr)=>p.every(Number.isFinite)
    && (!i || Math.abs(p[1]-arr[i-1][1]) < 3)));
});

test('world copy follows the whole long arc, not just point A', () => {
  const result = rulerGeometry([[0,0],[0,179.99]], 180.01);
  assert.equal(result.path[0][1],0);
  assert.ok(Math.abs(result.path.at(-1)[1]-179.99)<1e-8);
});
