import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFits, cleanPlace, deep, EMPTY, escapes, next, PLACES, roomBy, rowStep } from '../src/plugins/plan-state.js';

const at = (place, extra) => ({ ...EMPTY, shown: true, planId: 'a', place, ...extra });
const hidden = (place) => at(place, { shown: false });
const go = (state, type, extra) => next(state, { type, ...extra });

test('«Планы»: the list, or the hidden plan where it was left, without a tool', () => {
  assert.deepEqual(go(EMPTY, 'plans'), { state: EMPTY, catalog: true });
  assert.equal(go(at('run'), 'plans').catalog, true);
  for (const place of PLACES) assert.deepEqual(go(hidden(place), 'plans'), { state: at(place), look: true });
});

test('a plan picked or received opens on the drawing; the open one too, the map moves only if it is out of sight', () => {
  assert.deepEqual(go(at('run', { planId: 'b' }), 'open', { id: 'b', same: true }), { state: at('draw', { planId: 'b' }), look: true });
  assert.deepEqual(go(hidden('ground'), 'open', { id: 'a', same: true }), { state: at('draw'), look: true });
  assert.deepEqual(go(at('sky'), 'open', { id: 'd', added: true }), { state: at('draw', { planId: 'd' }), look: 'whole' });
  assert.deepEqual(go(at('sky'), 'open', { id: 'c' }), { state: at('draw', { planId: 'c' }), look: false });
  assert.deepEqual(go(at('sky'), 'new', { id: 'c' }).state, at('draw', { planId: 'c', tool: 'line' }));
});

test('another place puts the tool away', () => {
  for (const place of PLACES) assert.deepEqual(go(at('draw', { tool: 'line' }), 'place', { place }).state, at(place));
  assert.deepEqual(go(at('run'), 'place', { place: 'draw' }).state, at('draw'));
  assert.deepEqual(go(hidden('draw'), 'place', { place: 'sky' }).state, hidden('draw'));
});

test('× hides, the plan and the place stay', () => {
  assert.deepEqual(go(at('run'), 'hide').state, hidden('run'));
  assert.deepEqual(go(at('draw', { tool: 'sel' }), 'hide').state, hidden('draw'));
});

test('the plan is gone: nothing on screen; changed elsewhere or split: the place stays', () => {
  assert.deepEqual(go(at('ground'), 'loaded', { id: null }).state, { ...hidden('ground'), planId: null });
  assert.deepEqual(go(at('ground'), 'loaded', { id: 'a' }).state, at('ground'));
  assert.deepEqual(go(at('draw', { tool: 'line' }), 'loaded', { id: 'a' }).state, at('draw'));
  assert.deepEqual(go(hidden('run'), 'loaded', { id: 'a' }).state, hidden('run'));
  assert.deepEqual(go(at('run'), 'loaded', { id: 'b' }).state, at('draw', { planId: 'b' })); // no linking of a plan just picked
  assert.deepEqual(go(at('draw', { tool: 'line' }), 'forked', { id: 'b' }).state, at('draw', { tool: 'line', planId: 'b' }));
});

test('the page reloaded: the same place, or nothing without a plan', () => {
  assert.deepEqual(go(EMPTY, 'start', { draw: true, place: 'ground', id: 'a' }), { state: at('ground') });
  assert.deepEqual(go(EMPTY, 'start', { draw: false, place: 'ground', id: 'a' }).state, hidden('ground'));
  assert.equal(go(EMPTY, 'start', { draw: true, place: 'ground', id: null }).state.shown, false);
  for (const bad of ['tools', undefined, null, 3, 'constructor']) assert.equal(cleanPlace(bad), 'draw');
});

test('a tool pressed again goes; the area editor returns where it was opened from', () => {
  assert.deepEqual(go(at('draw', { tool: 'line' }), 'tool', { tool: 'line' }).state, at('draw'));
  assert.deepEqual(go(at('draw', { tool: 'line' }), 'tool', { tool: 'tri' }).state, at('draw', { tool: 'tri' }));
  const params = go(at('ground'), 'params').state;
  assert.deepEqual(params, at('draw', { tool: 'params', back: 'ground' }));
  assert.deepEqual(go(params, 'home').state, at('ground'));
  assert.deepEqual(go(go(at('draw'), 'params').state, 'home').state, at('draw'));
  assert.deepEqual(go(params, 'tool', { tool: 'line' }).state, at('draw', { tool: 'line' }));
  assert.deepEqual(go(params, 'made', { place: 'run' }).state, at('run'));
});

test('Escape closes one layer at a time and never hides the plan', () => {
  const all = { menu: true, color: true, nest: true, favorites: true, half: true, selection: true, fail: true };
  const state = at('draw', { tool: 'line' }), order = [];
  for (let k; (k = escapes(state, all)) !== 'home'; all[k] = false) order.push(k);
  assert.deepEqual(order, ['menu', 'color', 'nest', 'favorites', 'half', 'selection', 'fail']);
  assert.equal(escapes(at('ground'), {}), 'home');
  assert.equal(escapes(at('draw'), {}), null);
  assert.deepEqual([deep(at('draw')), deep(at('sky')), deep(at('draw', { tool: 'sel' })), deep(hidden('sky'))], [false, true, true, false]);
});

test('the top row: the first way that leaves the name its room', () => {
  const row = { menu: 145, short: 46, words: 300, icons: 190 }, step = (width) => rowStep({ ...row, right: width - 48 });
  // 561 and 600 px: a tablet upright with a mouse
  assert.deepEqual([561, 600, 673, 700, 850, 900, 1024, 1440].map(step), [1, 1, 0, 0, 0, 0, 0, 0]);
  const long = { ...row, menu: 260 }; // the nick of 17 letters
  assert.deepEqual([561, 600, 673, 850, 1440].map((w) => rowStep({ ...long, right: w - 48 })), [2, 2, 1, 0, 0]);
  // the card open: the layers button stands left of it
  assert.deepEqual([600, 673, 740, 850].map((w) => rowStep({ ...long, right: w - 48 - 360 })), [3, 3, 3, 2]);
  assert.equal(rowStep({ ...row, right: 10 + 145 + 8 + 300 + 110 + 8 }), 0);
  assert.equal(rowStep({ ...row, right: 10 + 145 + 8 + 300 + 110 + 7 }), 1);
});

test('beside a card the panel shows whole or not at all, the strip gets narrower', () => {
  const by = (width, card) => roomBy({ narrow: false, width, card, dock: 370, strip: 66 });
  assert.deepEqual(by(1280, null), { dock: true, strip: 340 });
  assert.deepEqual(by(1280, 920), { dock: true, strip: 340 });
  assert.deepEqual(by(738, 378), { dock: true, strip: 304 });
  assert.deepEqual(by(737, 377), { dock: false, strip: 303 });
  assert.deepEqual(by(600, 240), { dock: false, strip: 0 });
  assert.equal(by(700, 313).strip, 0);
  assert.equal(by(700, 314).strip, 240);
  assert.deepEqual(roomBy({ narrow: true, width: 360, card: 0 }), { dock: false, strip: 0 });
  assert.deepEqual(roomBy({ narrow: true, width: 360, card: null }), { dock: true, strip: 360 });
  assert.deepEqual([738, 737].map((width) => cardFits({ narrow: false, width, dock: 370 })), [true, false]);
  assert.equal(cardFits({ narrow: true, width: 550, dock: 0 }), false);
});
