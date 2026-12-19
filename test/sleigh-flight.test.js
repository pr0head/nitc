import test from 'node:test';
import assert from 'node:assert/strict';
import { moveSleighPress, sleighCatchPlan, sleighInputBusy, sleighProgress, sleighRearAt } from '../src/ui/sleigh-flight.js';

test('a passive draw panel permits the sleigh while vertex selection does not', () => {
  assert.equal(sleighInputBusy({ active: 'draw', drawMode: false }), false);
  assert.equal(sleighInputBusy({ active: 'draw', drawMode: true }), true);
  assert.equal(sleighInputBusy({ active: 'pin', drawMode: false }), true);
});

test('a middle flight keeps the regular sleigh speed', () => {
  const { rear, retimed } = sleighCatchPlan(1000, .45, 700, 1100, 800, 360);
  assert.equal(retimed, null);
  assert.deepEqual(rear, sleighRearAt(.45 + 700 / 5200, 1100, 800, 360));
});

for (const [label, from, w] of [['entering mobile sleigh', .08, 393], ['leaving desktop sleigh', .945, 1100]]) {
  test(label + ' still has a visible rear at the pop and leaves normally afterward', () => {
    const start = 1000, offset = 700, h = 800, y0 = 360;
    const { rear, retimed } = sleighCatchPlan(start, from, offset, w, h, y0);
    assert.ok(retimed);
    assert.ok(rear.x >= 31 && rear.x < w);
    assert.equal(sleighProgress(start, 0, retimed), from);
    const peak = sleighProgress(start + offset, 0, retimed);
    assert.ok(peak >= from && peak < 1);
    assert.deepEqual(rear, sleighRearAt(peak, w, h, y0));
    assert.ok(sleighProgress(start + offset + 5200, 0, retimed) > 1);
  });
}

test('dragging away and back still leaves no tap to activate', () => {
  const start = { id: 1, x: 100, y: 120 };
  const away = { pointerId: 1, clientX: 155, clientY: 120 };
  const back = { pointerId: 1, clientX: 100, clientY: 120 };
  assert.equal(moveSleighPress(start, back), start);
  assert.equal(moveSleighPress(moveSleighPress(start, away), back), null);
  assert.equal(moveSleighPress(start, { ...away, pointerId: 2 }), start);
});
