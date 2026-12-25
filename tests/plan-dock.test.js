// The free part of the map: what the dock puts there and how
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
  'export const load = (url, ctx, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx));'));
const el = () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, append() {}, replaceChildren() {}, addEventListener() {}, setAttribute() {},
  querySelector: el, querySelectorAll: () => [], getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 740 }), clientWidth: 360, offsetHeight: 0 });
Object.assign(globalThis, {
  window: globalThis, devicePixelRatio: 1, innerHeight: 740, addEventListener() {}, removeEventListener() {}, requestAnimationFrame() {}, cancelAnimationFrame() {}, visualViewport: null,
  matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} },
  document: { documentElement: el(), createElement: el, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
});
const L = (await import('leaflet')).default;
const { createPlanDock } = await import('../src/plugins/plan-dock.js');

test('points into the free part: no farther out than minZoom while most of the plan is in sight, the middle one in the middle', () => {
  const size = L.point(360, 740), crs = L.CRS.EPSG3857, done = [];
  let zoom = 12;
  const map = {
    getZoom: () => zoom, getSize: () => size, project: (p, z) => crs.latLngToPoint(L.latLng(p), z), unproject: (p, z) => crs.pointToLatLng(p, z),
    containerPointToLatLng: (p) => crs.pointToLatLng(L.point(p), zoom),
    getBoundsZoom(b, _, pad) { const at = (z) => map.project(b.getSouthEast(), z).subtract(map.project(b.getNorthWest(), z)), room = size.subtract(pad); let z = 21; while (z > 0 && (at(z).x > room.x || at(z).y > room.y)) z--; return z; },
    fitBounds: (points, how) => done.push(['fit', points.length, how.maxZoom]), setView: (at, z) => done.push(['view', at, z]),
  };
  const dock = createPlanDock({ container: el(), map }), half = [{ lat: 55, lng: 37 }, { lat: 55.1, lng: 37.1 }, ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ lat: 55.04 + k / 2000, lng: 37.05 }))], near = [{ lat: 55, lng: 37 }, { lat: 55.004, lng: 37.004 }], wide = [{ lat: 55, lng: 37 }, { lat: 55.1, lng: 37.1 }, { lat: 55.04, lng: 37.05 }];
  dock.fit(near, { minZoom: 15 });
  dock.fit(wide);
  assert.deepEqual(done.splice(0).map(([what]) => what), ['fit', 'fit'], 'what there is room for, and what may be as far out as it takes');
  dock.fit(half, { minZoom: 15, middle: half[5] });
  const [[what, at, z]] = done.splice(0), off = map.project(at, 15).subtract(map.project(half[5], 15));
  assert.deepEqual([what, z], ['view', 15]);
  assert.ok(Math.abs(off.x) < 40 && Math.abs(off.y) < 60, 'the point is by the middle of the map, in that of its free part');
  // 8 of 10 portals are in sight then; of 11 with 8 it would be a piece of the plan, so it is shown whole
  const more = [...half, { lat: 55.1, lng: 37 }];
  dock.fit(more, { minZoom: 15, middle: half[5] });
  dock.fit(half, { minZoom: 15, spots: more, middle: half[5] });
  assert.deepEqual(done.splice(0).map(([how]) => how), ['fit', 'fit']);
  // the map turned a quarter: what was above is beside, where there is less room
  const tall = Array.from({ length: 10 }, (_, k) => ({ lat: 55 + (k - 4.5) * 0.0011, lng: 37 })), straight = map.containerPointToLatLng;
  const both = [...tall, { lat: 55.02, lng: 37 }];
  dock.fit(both, { minZoom: 15, middle: tall[5] });
  map.containerPointToLatLng = (p) => { const { x, y } = L.point(p); return straight([y, 360 - x]); };
  dock.fit(both, { minZoom: 15, middle: tall[5] });
  assert.deepEqual(done.map(([how]) => how), ['view', 'fit']);
});
