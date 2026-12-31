import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFits, cleanPlace, deep, EMPTY, escapes, feedBy, next, PLACES, roomBy, rowStep } from '../src/plugins/plan-state.js';

const at = (place, extra) => ({ ...EMPTY, shown: true, planId: 'a', place, ...extra });
const hidden = (place) => at(place, { shown: false });
const go = (state, type, extra) => next(state, { type, ...extra });

test('the places stand in the order of the work: drawn, planned, thrown, watched', () => {
  assert.deepEqual(PLACES, ['draw', 'ground', 'run', 'sky']);
});

test('«Планы»: the list, or the hidden plan where it was left, without a tool', () => {
  assert.deepEqual(go(EMPTY, 'plans'), { state: EMPTY, catalog: true });
  for (const place of PLACES) assert.deepEqual(go(at(place), 'plans'), { state: hidden(place) }); // lit: pressed again it puts the plan away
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

test('a tool pressed again goes; «Параметры» return where it was opened from', () => {
  assert.deepEqual(go(at('draw', { tool: 'line' }), 'tool', { tool: 'line' }).state, at('draw'));
  assert.deepEqual(go(at('draw', { tool: 'line' }), 'tool', { tool: 'tri' }).state, at('draw', { tool: 'tri' }));
  const params = go(at('ground'), 'params').state;
  assert.deepEqual(params, at('draw', { tool: 'params', back: 'ground' }));
  assert.deepEqual(go(params, 'home').state, at('ground'));
  assert.deepEqual(go(go(at('draw'), 'params').state, 'home').state, at('draw'));
  assert.deepEqual(go(params, 'tool', { tool: 'line' }).state, at('draw', { tool: 'line' }));
});

test('Escape closes one layer at a time and never hides the plan', () => {
  const all = { menu: true, color: true, favorites: true, half: true, selection: true, point: true, fail: true };
  const state = at('draw', { tool: 'line' }), order = [];
  for (let k; (k = escapes(state, all)) !== 'home'; all[k] = false) order.push(k);
  assert.deepEqual(order, ['menu', 'color', 'favorites', 'half', 'selection', 'point', 'fail']);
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
  assert.deepEqual([858, 857].map((width) => cardFits({ narrow: false, width, dock: 370 })), [true, false]);
  assert.equal(cardFits({ narrow: true, width: 550, dock: 0 }), false);
});

// ---- the steps of a new plan ----
const steps = (state, ...evs) => evs.reduce((s, [type, extra]) => go(s, type, extra).state, state);
const bare = (s) => { const { make, ...rest } = s; return rest; };

test('К: a new plan begins over whatever is open, or over nothing; the steps go on and back, one at a time', () => {
  for (const from of [EMPTY, at('draw', { tool: 'line' }), at('run'), hidden('ground')]) {
    const first = go(from, 'make', { plan: 'nest' }).state;
    assert.deepEqual([first.shown, first.tool, first.planId, first.make.type, first.make.path], [true, null, from.planId, 'nest', [0]]);
    assert.equal(deep(first), true);
    assert.equal(escapes(first, {}), 'home');
    const third = steps(first, ['step', { step: 1 }], ['step', { step: 2 }]);
    assert.deepEqual(third.make.path, [0, 1, 2]);
    assert.equal(third.make.id, first.make.id);
    assert.deepEqual(steps(third, ['home']).make.path, [0, 1]);
    // a step may be passed over, and back is to where it was
    assert.deepEqual(steps(first, ['step', { step: 2 }], ['home']).make.path, [0]);
    // given up: at the first step, by «Отмена» or ×
    for (const gone of [steps(first, ['home']), steps(third, ['cancel']), steps(third, ['home'], ['home'], ['home'])]) assert.deepEqual(gone, from);
  }
});

test('К: «Планы», another tool of the map or another new plan: the steps are given up, then what was pressed', () => {
  const open = go(at('ground'), 'make', { plan: 'star' }).state, none = go(EMPTY, 'make', { plan: 'star' }).state, away = go(hidden('sky'), 'make', { plan: 'star' }).state;
  assert.deepEqual(go(open, 'plans'), { state: hidden('ground') });
  assert.deepEqual(go(none, 'plans'), { state: EMPTY });
  assert.deepEqual(go(away, 'plans'), { state: hidden('sky') });
  assert.deepEqual(go(open, 'hide').state, hidden('ground'));
  const again = go(open, 'make', { plan: 'max' }).state;
  assert.deepEqual([again.make.type, again.make.was.place], ['max', 'ground']);
  assert.notEqual(again.make.id, open.make.id);
  assert.deepEqual(go(open, 'open', { id: 'z', added: true }).state, at('draw', { planId: 'z' }), 'a plan received');
});

test('К: the open plan changed or deleted in another tab: the steps go on, only what they return to is another', () => {
  const open = steps(at('ground'), ['make', { plan: 'nest' }], ['step', { step: 1 }]);
  const same = go(open, 'loaded', { id: 'a' }).state;
  assert.deepEqual(same.make.path, [0, 1]);
  assert.deepEqual(go(same, 'cancel').state, at('ground'));
  const gone = go(open, 'loaded', { id: null }).state;
  assert.deepEqual([gone.shown, gone.make.path], [true, [0, 1]]);
  assert.deepEqual(go(gone, 'cancel').state, { ...hidden('ground'), planId: null });
  assert.deepEqual(go(go(open, 'forked', { id: 'b' }).state, 'cancel').state, at('ground', { planId: 'b' }));
});

test('К: all said: the plan opens on its parameters; the new plan handed over in between leaves no trace', () => {
  const made = steps(at('run'), ['make', { plan: 'star' }], ['step', { step: 1 }], ['loaded', { id: 'n' }], ['typed', { id: 'n' }]);
  assert.deepEqual(made, at('draw', { planId: 'n', tool: 'params' }));
});

test('К: a portal or a contour of the open plan: back to the parameters, done or given up; a plan changed meanwhile ends it', () => {
  const params = go(at('ground'), 'params').state, change = { what: 'base', k: 1 };
  const step = go(params, 'make', { plan: 'nest', change }).state;
  assert.deepEqual([step.make.change, step.tool, deep(step)], [change, null, true]);
  assert.deepEqual(go(step, 'home').state, params);
  assert.deepEqual(go(step, 'cancel').state, params);
  assert.deepEqual(go(step, 'loaded', { id: 'a' }).state, at('draw'));
  assert.deepEqual(bare(go(hidden('draw'), 'make', { plan: 'nest', change }).state), bare(hidden('draw')));
  assert.equal(go(hidden('draw'), 'make', { plan: 'nest', change }).state.make, null);
});

test('the open COMM: beside what stands on the left, under what is said there', () => {
  const tools = { right: 58, bottom: 336 }, params = { right: 426, bottom: 603 }, steps = { right: 370, bottom: 775 }, hint = { right: 235, bottom: 96 };
  const by = (columns, lines = []) => Object.values(feedBy({ columns, lines }));
  assert.deepEqual(by([]), [10, 0], 'nothing there: at the edge');
  assert.deepEqual(by([tools]), [66, 0]);
  assert.deepEqual(by([tools], [hint]), [66, 104], 'the hint is over it');
  assert.deepEqual(by([tools, params]), [434, 0]);
  assert.deepEqual(by([steps]), [378, 0]);
  assert.deepEqual(by([tools, params], [hint]), [434, 0], 'a line beside is not in the way');
});
