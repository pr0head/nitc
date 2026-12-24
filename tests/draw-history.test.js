import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawHistory, isDrawUndoKey } from '../src/plugins/draw-history.js';

const key = (p) => p.lat + '/' + p.lng;
const p = (lat, lng) => ({ lat, lng });
const line = (lat) => ({ type: 'polyline', color: '#ffaabb', latLngs: [p(lat, 1), p(lat, 2)], nitc: { dir: [1], step: [3] } });

test('drawing undo is bounded and returns independent snapshots in reverse order', () => {
  const history = createDrawHistory(key, 2);
  const model = [line(1)];
  for (const msg of ['oldest', 'second', 'last']) history.push(history.snapshot(model, new Set(), msg));
  model[0].nitc.step[0] = 9;
  assert.equal(history.pop().message, 'last');
  const earlier = history.pop();
  assert.equal(earlier.message, 'second');
  assert.deepEqual(earlier.model, [line(1)]);
  assert.equal(history.available, false);
});

test('automatic snaps update pending historical vertices without adding an undo step', () => {
  const history = createDrawHistory(key);
  const model = [line(1), line(2)];
  const loose = new Set([key(p(1, 1)), key(p(8, 8))]);
  history.push(history.snapshot(model, loose, 'edit'));
  history.settle(key(p(1, 1)), p(1.001, 1));
  const result = history.pop();
  assert.deepEqual(result.model[0].latLngs[0], p(1.001, 1));
  assert.deepEqual(result.model[1], line(2));
  assert.equal(result.loose.size, 0);
  assert.equal(history.available, false);
});

test('a snap reaches what an edit left and where it carried a portal', () => {
  const history = createDrawHistory(key), at = p(1.001, 1);
  history.push({ ...history.snapshot([], new Set(), 'edit'), after: [line(1), line(2)], moved: { from: p(3, 3), to: p(1, 1) } });
  history.settle(key(p(1, 1)), at);
  const entry = history.pop();
  assert.deepEqual([entry.after[0].latLngs, entry.after[1], entry.moved], [[at, p(1, 2)], line(2), { from: p(3, 3), to: at }]);
});

test('snap propagation does not create duplicate vertices; switching can drop all history', () => {
  const history = createDrawHistory(key);
  const model = [line(1)];
  const loose = new Set([key(p(1, 1))]);
  history.push(history.snapshot(model, loose, 'earlier'));
  history.settle(key(p(1, 1)), p(1, 2));
  assert.deepEqual(history.pop().model, model);
  history.push(history.snapshot(model, loose, 'later'));
  history.clear();
  assert.equal(history.pop(), undefined);
});

test('Ctrl/Cmd+Z works on non-Latin layouts and leaves native editing and redo alone', () => {
  const e = { ctrlKey: true, code: 'KeyZ', key: 'я' };
  assert.equal(isDrawUndoKey(e), true);
  assert.equal(isDrawUndoKey({ metaKey: true, key: 'Z' }), true);
  for (const extra of [{ shiftKey: true }, { isComposing: true }, { repeat: true },
    { target: { isContentEditable: true } }, { target: { closest: () => true } }]) {
    assert.equal(isDrawUndoKey({ ...e, ...extra }), false);
  }
});
