// The crosses on the map: a load that brings one more leaves the others alone (plan-crosses.js)
import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(globalThis, { window: globalThis, devicePixelRatio: 1, addEventListener() {}, document: { documentElement: { style: {} }, createElement: () => ({ style: {}, getContext: () => null }) } });
const L = (await import('leaflet')).default;
const { createCrosses, merged, X_LINK, X_SELF } = await import('../src/plugins/plan-crosses.js');

function rig() {
  let zoom = 15; const layers = [], group = L.layerGroup;
  L.layerGroup = () => { const g = { on: new Set(), addLayer(m) { g.on.add(m); return g; }, removeLayer(m) { g.on.delete(m); }, clearLayers() { g.on.clear(); }, addTo() {} }; layers.push(g); return g; };
  const marker = L.marker; L.marker = (at, { icon }) => ({ at: at.join(), html: icon.options.html, addTo(g) { g.addLayer(this); return this; } });
  const crosses = createCrosses({ map: { getZoom: () => zoom, latLngToContainerPoint: ([lat, lng]) => L.point(lat * zoom, lng * zoom), removeLayer() {} }, pane: 'p' });
  L.layerGroup = group;
  return { crosses, put: () => [...layers[0].on], held: () => [...layers[1].on], zoom: (z) => { zoom = z; }, end() { L.marker = marker; } };
}
const at = (...xs) => xs.map((x) => ({ x: [x, 0], p: 'edge' })), own = (...xs) => xs.map((x) => ({ x: [x, 5], i: 0, k: 1 }));

test('what a load has not changed stays, what is gone goes, a merged one is another', () => {
  const r = rig();
  r.crosses.draw(at(1, 2, 3), own(9)); const was = r.put(); assert.deepEqual(was.map((m) => m.at), ['1,0', '2,0', '3,0', '9,5']);
  assert.ok(was[0].html.includes(X_LINK) && was[3].html.includes(X_SELF));
  r.crosses.draw(at(1, 3, 4), own(9)); const now = r.put();
  assert.deepEqual(now.map((m) => m.at).sort(), ['1,0', '3,0', '4,0', '9,5']);
  assert.deepEqual([was[0], was[2], was[3]].map((m) => now.includes(m)), [true, true, true]);
  // two by one spot: one with their number
  r.zoom(2); r.crosses.draw(at(1, 3, 4), own(9)); assert.deepEqual(r.put().map((m) => [m.at, /<b>(\d)<\/b>/.exec(m.html)?.[1]]).sort(), [['1,0', '3'], ['9,5', undefined]]);
  r.zoom(15); r.crosses.draw(at(1), []); r.crosses.hide(); assert.equal(r.put().length, 0); r.crosses.draw(at(1), []); assert.equal(r.put().length, 1);
  r.end();
});
test('a portal carried: its crosses go along, and after it all are there once', () => {
  const r = rig(), a = { lat: 0, lng: 0 }, b = { lat: 1, lng: 1 }, edge = { a, b, spot: 's' };
  r.crosses.draw(at(1, 2), []);
  r.crosses.carry({ arcs: [edge], links: () => [], points: at(1, 2), own: [] }, 'none', a); assert.equal(r.put().length, 2);
  r.crosses.drop(); r.crosses.draw(at(1, 2), []); assert.deepEqual(r.put().map((m) => m.at), ['1,0', '2,0']);
  r.end();
});

test('a plan that crosses itself very many times: a few hundred marks, their numbers tell of all; up to there each by itself', () => {
  const grid = (n) => Array.from({ length: n * n }, (_, i) => ({ x: i, px: L.point((i % n) * 20, Math.floor(i / n) * 20) }));
  assert.equal(merged(grid(20)).length, 400);
  const many = merged(grid(300));
  assert.ok(many.length <= 500 && many.length > 50, `${many.length} marks`);
  assert.equal(many.reduce((all, m) => all + m.n, 0), 90_000);
});
