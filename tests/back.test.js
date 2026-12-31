// Back takes one layer at a time, a link put into the open tab takes no place of the plan (ui/back.js)
import test from 'node:test';
import assert from 'node:assert/strict';

// a session history: back() lands later, as in a browser
let entries, at, onpop;
const location = { get href() { return entries[at].href; } };
const history = {
  get state() { return entries[at].state; },
  pushState(state, _, href = location.href) { entries.splice(++at, Infinity, { state, href }); },
  replaceState(state, _, href = location.href) { entries[at] = { state, href }; },
  back() { queue.push(() => { if (at) { at--; onpop(); } else left = true; }); },
};
let queue = [], left = false, n = 0;
const land = () => { while (queue.length) queue.shift()(); };
Object.assign(globalThis, { history, location, addEventListener: (type, fn) => { if (type === 'popstate') onpop = fn; } });
// a link: a new entry without a state, then the handler of app.js
async function setup() {
  entries = [{ state: null, href: '/' }]; at = 0; queue = []; left = false;
  const it = await import(`../src/ui/back.js?${n++}`), open = [];
  const layer = (name, options) => { const close = () => { open.splice(open.indexOf(name), 1); it.backClosed(close); }; it.backOpen(close, options); open.push(name); return close; };
  const link = (href) => { entries.splice(++at, Infinity, { state: null, href }); onpop(); it.passLink(); };
  const back = () => { history.back(); land(); return open.join(); };
  return { ...it, open, layer, link, back };
}

test('a link over a place of the plan opens its card on top of it, and Back goes one by one', async () => {
  const { open, layer, link, back } = await setup();
  layer('plan', { stays: true }); layer('place', { stays: true });
  link('/#p=1'); assert.deepEqual(open, ['plan', 'place']);
  layer('card');
  link('/#p=2'); assert.deepEqual(open, ['plan', 'place'], 'the card makes way for the next one');
  assert.equal(location.href, '/#p=2');
  layer('card');
  const seen = []; while (open.length) { const was = open.length; back(); if (open.length !== was) seen.push(open.join()); assert.ok(was - open.length <= 1); }
  assert.deepEqual([seen, left], [['plan,place', 'plan', ''], false]);
});

test('a layer closed by its button after a link takes one entry, and the next Back the next layer', async () => {
  const { open, layer, link, back } = await setup();
  layer('plan', { stays: true }); link('/#ll=1'); const close = layer('card');
  close(); land();
  assert.deepEqual([open, entries.length - 1 - at], [['plan'], 1]);
  while (open.length) back();
  assert.equal(left, false);
});

test('a card whose link is in the address leaves it the address of the new one', async () => {
  const { backOpen, passLink } = await setup();
  backOpen(() => history.replaceState(history.state, '', '/'));
  entries.splice(++at, Infinity, { state: null, href: '/#p=1,2,3' }); onpop(); passLink();
  assert.equal(location.href, '/#p=1,2,3');
});

test('what comes late goes under what is open already', async () => {
  const { open, layer, back, backUnder } = await setup();
  layer('card');
  backUnder(() => { layer('plan', { stays: true }); layer('place', { stays: true }); });
  layer('menu');
  assert.deepEqual([back(), back(), back(), back()], ['card,plan,place', 'plan,place', 'plan', '']);
  back(); assert.equal(left, true);
});

test('a list closed by what is chosen in it: the address changes on the way back, and the card it has opened stays', async () => {
  const { open, layer, passLink, back } = await setup();
  const list = layer('list');
  history.replaceState({ ...history.state, nitcHash: '#p=1' }, '', '/#p=1');
  list(); layer('card'); // its entry waits for the way back
  land(); passLink(); // the browser's 'hashchange': the first entry has another address
  assert.deepEqual(open, ['card']);
  layer('comm'); back(); passLink();
  assert.deepEqual(open, ['card'], 'one Back, one layer');
});
