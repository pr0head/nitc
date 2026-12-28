// A page and a map with nothing in them, for the panels to be read without a browser. To be imported before them
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
  'export const load = (url, ctx, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx));'));
// a page with nothing in it but what is written there
const made = [];
const el = () => { const it = { style: { setProperty() {} }, dataset: {}, innerHTML: '', hidden: false, classes: new Set(), kids: [],
  classList: { add: (c) => it.classes.add(c), remove: (c) => it.classes.delete(c), toggle: (c, on) => (on ?? !it.classes.has(c) ? it.classes.add(c) : it.classes.delete(c)), contains: (c) => it.classes.has(c) },
  append: (...k) => it.kids.push(...k), prepend() {}, remove() {}, contains: () => false, focus() {}, on: {}, addEventListener(type, fn) { (it.on[type] ??= []).push(fn); }, fire(type, event) { for (const fn of it.on[type] ?? []) fn(event); }, removeEventListener() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [], getElementsByTagName: () => [] };
  let first; Object.defineProperty(it, 'firstChild', { get: () => first ??= el() }); made.push(it); return it; };
Object.assign(globalThis, {
  window: globalThis, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {}, setInterval: () => 0,
  requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  CSS: { escape: String }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { documentElement: el(), body: el(), head: el(), activeElement: null, hidden: false, createElement: el, createElementNS: el, createTextNode: el, addEventListener() {}, querySelector: () => null, getElementById: () => null },
});
export const L = (await import('leaflet')).default;
// on the map: what has been drawn, its style and points
export const map = {
  layers: new Set(), view: 'here', addLayer(l) { map.layers.add(l); return map; }, removeLayer(l) { map.layers.delete(l); return map; }, hasLayer: (l) => map.layers.has(l), on() {},
  zoom: 15, getCenter: () => ({ toString: () => map.view }), getZoom: () => map.zoom, getContainer: el, latLngToContainerPoint: () => ({ distanceTo: () => 0 }),
};
L.LayerGroup.include({ addTo(m) { m.addLayer(this); return this; }, addLayer(l) { this._layers[L.stamp(l)] = l; return this; }, clearLayers() { this._layers = {}; return this; }, remove() { return this; } });
L.Marker.include({ addTo(g) { g.addLayer(this); return this; }, getElement: () => el(), on() { return this; } });
