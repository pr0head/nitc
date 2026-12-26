// What the watching has noticed lies over the free part of the map and moves nothing (plan-dock.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
  'export const load = (url, ctx, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx));'));
const media = { '(max-width: 560px)': false }, SIZE = { 'plan-tools': [44, 300], 'plan-dock': [360, 500], 'plan-strip': [300, 60], 'plan-note': [300, 30], 'plan-note plan-word': [280, 40] };
const el = (left = 0, top = 60) => {
  const found = new Map(), it = { style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, kids: [], hidden: false, className: '',
    append(...k) { it.kids.push(...k); }, prepend() {}, after() {}, replaceChildren(...k) { it.kids = k; }, addEventListener() {}, setAttribute() {}, contains: () => false, getBoundingClientRect: () => ({ left: it.offsetLeft, top: it.offsetTop, width: it.offsetWidth, height: it.offsetHeight }),
    get offsetLeft() { return parseFloat(it.style.left) || left; }, get offsetTop() { return parseFloat(it.style.top) || top; }, get offsetWidth() { return it.hidden ? 0 : SIZE[it.className]?.[0] ?? 0; }, get offsetHeight() { return it.hidden ? 0 : SIZE[it.className]?.[1] ?? 0; },
    querySelector(s) { if (!found.has(s)) found.set(s, el()); return found.get(s); }, querySelectorAll: () => [], clientWidth: 1440 };
  return it;
};
Object.assign(globalThis, {
  window: globalThis, devicePixelRatio: 1, innerHeight: 900, addEventListener() {}, removeEventListener() {}, requestAnimationFrame() {}, cancelAnimationFrame() {}, visualViewport: null,
  matchMedia: (q) => ({ get matches() { return !!media[q]; }, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} },
  document: { documentElement: el(), createElement: () => el(), addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
});
const { createPlanDock } = await import('../src/plugins/plan-dock.js');

const outer = el(), found = {}; outer.querySelector = (s) => found[s] ?? null;
const dock = createPlanDock({ container: outer, map: {} }), word = outer.kids.at(-1), row = [];
dock.strip.querySelectorAll = () => row;
const texts = (box) => { const said = box.querySelector('.plan-said'); return said.hidden ? [] : said.kids.map((p) => p.kids.map((x) => x.textContent)); };
const trouble = (n = 1) => dock.say('sky', { text: `Новая помеха ${n}`, button: { label: 'Что делать', onClick() {} } });

test('beside the open panel, which keeps to its own messages', () => {
  dock.open('ground'); dock.say('notice', { text: 'План удалён', button: { label: 'Отменить', onClick() {} } }); trouble();
  assert.deepEqual([texts(dock.dock), texts(word)], [[['План удалён', 'Отменить']], [['Новая помеха 1', 'Что делать']]]);
  assert.deepEqual([word.hidden, word.style.left, word.style.top], [false, '378px', '']);
  dock.say('sky', null); assert.equal(word.hidden, true); assert.equal(texts(dock.dock).length, 1); dock.say('notice', null);
});
test('under the question of the hour, if there is no room beside it', () => {
  const hour = found['.sky-hour'] = el(500, 60); SIZE.hour = [300, 110]; hour.className = 'hour';
  trouble(); assert.equal(word.style.top, '178px');
  hour.hidden = true; dock.place(); assert.equal(word.style.top, ''); dock.say('sky', null); delete found['.sky-hour'];
});
test('on «Рисунок» under the strip, and with no button when the strip has the same one', () => {
  dock.open('draw'); dock.fill(true); trouble(2);
  assert.deepEqual([word.style.left, word.style.top], ['52px', '128px']); assert.deepEqual(texts(word), [['Новая помеха 2', 'Что делать']]); assert.deepEqual(texts(dock.strip), []);
  row.push({ textContent: 'Что делать' }); dock.fill(true); assert.deepEqual(texts(word), [['Новая помеха 2']]);
  row.pop(); dock.fill(true); assert.deepEqual(texts(word), [['Новая помеха 2', 'Что делать']]); dock.say('sky', null);
});
test('a card beside the panel leaves no room: at the bottom; on an upright phone at the top', () => {
  const card = { getBoundingClientRect: () => ({ left: 500 }) }; document.querySelectorAll = (s) => (s.startsWith('.pd:not') ? [card] : []);
  dock.open('ground'); outer.clientWidth = 1000; dock.place(); trouble(); assert.deepEqual([word.style.left, word.style.top, word.style.bottom], ['10px', 'auto', '10px']);
  document.querySelectorAll = () => []; media['(max-width: 560px)'] = true; outer.clientWidth = 360; dock.place();
  assert.deepEqual([word.style.left, word.style.maxWidth, word.style.top, word.style.bottom], ['10px', '290px', '', '']);
});
test('beside a card it lies where nothing is to be pressed, over the panel or the card; if it is all buttons, at the bottom, and a press on it goes no further', () => {
  media['(max-width: 560px)'] = false; outer.clientWidth = 740; outer.clientHeight = 360;
  const at = (left, top, width, height) => ({ getBoundingClientRect: () => ({ left, top, right: left + width, bottom: top + height, width, height }) }), was = outer.getBoundingClientRect;
  outer.getBoundingClientRect = () => ({ left: 0, top: 0, right: 740, bottom: 360, width: 740, height: 360 });
  const card = at(400, 60, 330, 290), over = (...keys) => { document.querySelectorAll = (s) => (s.startsWith('.pd:not') ? [card] : s.startsWith('button') ? keys : []); dock.open('ground'); dock.place(); trouble(); const r = [word.style.left, word.style.top, word.style.bottom, on.at(-1)]; dock.say('sky', null); return r; };
  const on = []; word.classList.toggle = (c, is) => { if (c === 'over') on.push(is); };
  // the message is 280 × 40
  assert.deepEqual(over(), ['10px', 'auto', '10px', true]);
  assert.deepEqual(over(at(20, 310, 100, 36)), ['10px', 'auto', '52px', true], 'over the button at the bottom');
  assert.deepEqual(over(at(20, 310, 100, 36), at(200, 250, 60, 40)), ['10px', 'auto', '112px', true], 'the room between the two is too low');
  assert.deepEqual(over(at(20, 310, 100, 36), at(20, 200, 60, 40)), ['10px', 'auto', '52px', true], 'here it is enough');
  assert.deepEqual(over(at(20, 4, 200, 350), at(410, 310, 0, 0)), ['400px', 'auto', '10px', true], 'the panel is all buttons: over the card');
  assert.deepEqual(over(at(20, 4, 200, 350), at(410, 4, 300, 350)), ['10px', 'auto', '10px', true], 'there is no such place');
  document.querySelectorAll = () => []; dock.place(); trouble(); assert.deepEqual([word.style.bottom, on.at(-1)], ['', false], 'with room beside the panel the map under it takes the presses'); dock.say('sky', null);
  outer.getBoundingClientRect = was;
  assert.match(readFileSync(new URL('../src/plugins/plan-dock.css', import.meta.url), 'utf8'), /\.plan-word\.over \{ pointer-events: auto; /);
});
test('the question of the hour is over all that may cover the screen', () => {
  const src = new URL('../src/', import.meta.url), css = readdirSync(src, { recursive: true }).filter((f) => f.endsWith('.css')).map((f) => readFileSync(new URL(f.replaceAll('\\', '/'), src), 'utf8')).join('\n');
  const own = +/\.sky-hour \{[^}]*z-index: (\d+)/.exec(css)[1], others = [...css.replace(/\.sky-hour \{[^}]*\}/, '').matchAll(/z-index: (\d{1,4});/g)].map((m) => +m[1]);
  assert.ok(others.length > 20 && Math.max(...others) < own, `${own}, ${Math.max(...others)}`);
});
