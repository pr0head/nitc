import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// the styles imported on the way are nothing here
register('data:text/javascript,' + encodeURIComponent(
  'export const load = (url, ctx, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx));'));
// Leaflet looks at the page as it loads; the pen itself makes one list in it
const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, append() {}, prepend() {}, addEventListener() {}, setAttribute() {}, querySelector: el, querySelectorAll: () => [] });
Object.assign(globalThis, {
  window: globalThis, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  document: { documentElement: el(), createElement: el, addEventListener() {} },
});
const { createPen } = await import('../src/plugins/draw-pen.js');

const at = (lng) => ({ lat: 55, lng });

function drawing() {
  const shapes = [], onMap = new Set(), said = [];
  const map = {
    addLayer(l) { onMap.add(l); l._map = map; return map; },
    removeLayer(l) { onMap.delete(l); l._map = null; return map; },
    hasLayer: (l) => onMap.has(l),
    latLngToContainerPoint: ({ lng }) => ({ distanceTo: (c) => Math.abs(lng * 1000 - c.x), x: lng * 1000 }),
  };
  const pen = createPen({
    map, ov: {}, marks: 'marks', dock: { retract() {}, fill() {}, tall() {}, typing() {}, strip: el(), sees: () => true }, loose: new Set(),
    snap: { place: (p) => ({ p }) }, names: { at: () => null, learn() {} }, reach: () => 10, color: () => '#b563d6',
    shapes: () => shapes, add: (s) => shapes.push(s), flash() {}, changed: () => said.push(pen.say().title),
  });
  // rings and dots of the vertices put
  const marks = () => [...onMap].flatMap((l) => l.getLayers?.() ?? []).length;
  return { pen, shapes, marks, said };
}

test('the start of a chain undone: no ring, and the strip asks for the first portal', () => {
  const { pen, marks, said } = drawing();
  pen.use('line');
  pen.tap(at(37));
  assert.deepEqual([said.at(-1), marks()], ['Линия начата', 1]);
  assert.equal(pen.undo(), false); // nothing of the plan to take back
  assert.deepEqual([said.at(-1), marks(), pen.half], ['Линия', 0, false]);
});

test('the same after every link of the chain is undone', () => {
  const { pen, shapes, marks, said } = drawing();
  pen.use('line');
  pen.tap(at(37)); pen.tap(at(38));
  assert.equal(shapes.length, 1);
  assert.equal(pen.undo(), true);
  shapes.pop(); pen.draw();
  assert.deepEqual([pen.points, marks()], [[at(37)], 1]);
  assert.equal(pen.undo(), false);
  assert.deepEqual([said.at(-1), marks()], ['Линия', 0]);
});

test('a vertex of a triangle undone', () => {
  const { pen, marks, said } = drawing();
  pen.use('tri');
  pen.tap(at(37)); pen.tap(at(38));
  pen.undo(); pen.undo();
  assert.deepEqual([said.at(-1), marks(), pen.half], ['Треугольник · вершина 1 из 3', 0, false]);
});
