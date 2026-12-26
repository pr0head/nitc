// draw-tools.js itself, with all it leads: the names of an open plan's portals where the map doesn't answer
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, server, wait } from './fixtures/sky-app.js';

const made = [], { createElement } = document;
document.createElement = (tag) => {
  const el = createElement(tag), found = new Map();
  let kids = null;
  Object.defineProperty(el, 'children', { get: () => kids ??= [1, 2, 3].map(() => document.createElement('i')) });
  Object.assign(el, { querySelector(q) { if (!found.has(q)) found.set(q, document.createElement(q)); return found.get(q); }, replaceChildren() {}, after() {}, before() {}, replaceWith() {}, offsetWidth: 0, offsetHeight: 0, clientHeight: 0, getContext: () => ({ measureText: () => ({ width: 0 }) }), cloneNode: () => document.createElement(tag) });
  made.push(el);
  return el;
};
document.querySelectorAll = () => [];
class Watcher { observe() {} disconnect() {} }
Object.assign(globalThis, { innerWidth: 800, innerHeight: 600, visualViewport: { height: 600, offsetTop: 0, addEventListener() {} }, ResizeObserver: Watcher, MutationObserver: Watcher, getComputedStyle: () => ({ getPropertyValue: () => '' }), history: { state: null, pushState() {}, replaceState() {}, back() {} } });
const L = (await import('leaflet')).default;
const { prefs } = await import('../src/state/prefs.js');
const { planNames } = await import('../src/state/plan-names.js');
const { coordKey } = await import('../src/game/link-rules.js');
const { mountDrawTools } = await import('../src/plugins/draw-tools.js');

const at = (i) => ({ lat: 55.75 + i / 200, lng: 37.6 + (i % 2) / 100 });
const plan = (name, from) => { app.plans.start({ name, shapes: [{ type: 'polygon', color: '#a24ac3', latLngs: [0, 1, 2].map((i) => at(from + i)) }] }); return app.plans.active().id; };
const shown = (text) => made.some((el) => el.innerHTML.includes(text));

test('М15: a plan opened with no map shows the names kept of it, and none of another', async () => {
  server.fail = () => 'network';
  const a = plan('А', 0), b = plan('Б', 10);
  planNames.save(a, new Map([[coordKey(at(0)), { name: 'Первый', id: 'x' }]]));
  planNames.save(b, new Map([[coordKey(at(10)), { name: 'Второй', id: 'y' }]]));
  prefs.set({ draw: true, planPlace: 'ground' });
  const map = Object.assign(Object.create(L.Evented.prototype), app.map, { on: L.Evented.prototype.on, off: L.Evented.prototype.off, getPane: () => document.createElement('div'), getPanes: () => ({}), getSize: () => L.point(800, 600) });
  mountDrawTools(document.createElement('div'), { map, getData: () => null, getSnapshot: () => null, load() {}, loadDetail: async () => null }, { add() {} });
  await wait(3000);
  assert.deepEqual([shown('Второй'), shown('Первый')], [true, false]);
});
