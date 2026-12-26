// The row of the places keeps its room: it is measured anew when what is written at a place gets another width, and only then
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent('export const load = (url, ctx, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx));'));
let copies = 0; const made = [];
const el = () => {
  const found = new Map(), classes = new Set(), it = { style: {}, dataset: {}, hidden: false, children: [], textContent: '', innerHTML: '', offsetLeft: 0, offsetWidth: 100, scrollWidth: 0, clientWidth: 100,
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    append() {}, prepend() {}, before() {}, remove() {}, setAttribute() {}, addEventListener() {}, contains: () => false, getBoundingClientRect: () => ({ left: 900, top: 0, width: 100, height: 40 }),
    cloneNode() { copies++; return el(); }, querySelector(s) { if (!found.has(s)) found.set(s, el()); return found.get(s); }, querySelectorAll: (s) => (s === 'b' ? ['draw', 'sky', 'ground', 'run'].map((p) => it.querySelector(`[data-place=${p}]`).querySelector('b')) : []) };
  made.push(it);
  return it;
};
Object.assign(globalThis, { window: globalThis, innerWidth: 1440, history: { state: null, pushState() {}, replaceState() {}, back() {} }, location: new URL('https://x.test/nitc/'), addEventListener() {}, removeEventListener() {}, requestAnimationFrame() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, document: { body: el(), documentElement: el(), createElement: el, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] } });
const { createPlanScreen } = await import('../src/plugins/plan-screen.js');

test('another number at a place, the row is measured anew; another note alone, it isn\'t', () => {
  const screen = createPlanScreen({ container: el(), menu: { add() {} }, dock: { lead() {} }, getColor: () => '#fff', onState() {}, look() {}, undo() {}, clear() {} });
  const counts = (more) => { const was = copies; screen.counts({ own: 0, open: 0, links: 0, fields: 0, unchecked: false, empty: false, ...more }); return copies - was; };
  screen.go({ type: 'start', draw: true, place: 'sky', id: 'p1' });
  copies = 0; screen.counts({ own: 0, open: 1, links: 1, fields: 0, unchecked: false, empty: false }); assert.equal(copies, 1);
  assert.equal(counts({ open: 1, links: 5 }), 0, 'the note is another, the number is not');
  assert.equal(counts({ open: 12, links: 5 }), 1);
  assert.equal(counts({ open: 12, links: 5, unchecked: true }), 1, '«?» takes room as well');
  assert.equal(counts({ open: 12, links: 5, unchecked: true, own: 3 }), 1);
  assert.equal(counts({ open: 12, links: 5, unchecked: true, own: 3 }), 0);
});

test('the name of the plan in the bar is text', async () => {
  const { plans } = await import('../src/plugins/plans.js');
  plans.attach({ getCenter: () => ({ lat: 1, lng: 1 }), getZoom: () => 15, once() {}, setView() {} });
  const BAD = '<img src=x onerror=alert(1)>'; plans.start({ name: BAD, shapes: [{ type: 'polyline', color: '#fff', latLngs: [{ lat: 1, lng: 1 }, { lat: 1, lng: 1.01 }] }] });
  made.length = 0;
  const screen = createPlanScreen({ container: el(), menu: { add() {} }, dock: { lead() {} }, getColor: () => '#fff', onState() {}, look() {}, undo() {}, clear() {} });
  screen.start();
  const all = made.map((it) => it.innerHTML).join('');
  assert.ok(all.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!all.includes('<img'));
});
