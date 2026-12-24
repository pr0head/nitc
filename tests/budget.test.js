import test from 'node:test';
import assert from 'node:assert/strict';
import { createBudget, planPause, budget } from '../src/api/budget.js';

test('sixty a minute, ten of them kept for the map', () => {
  let now = 0;
  const b = createBudget(() => now);
  assert.equal(b.left(), 60);
  for (let i = 0; i < 49; i++) { now = i * 100; b.note(); }
  assert.deepEqual([b.left(), b.wait(1), b.wait(2) > 0], [11, 0, true]);
  b.note();
  assert.equal(b.wait(1), 60_000 - now); // the oldest one leaves the minute
  assert.equal(b.wait(3), 60_000 + 200 - now);
  now = 60_000;
  assert.deepEqual([b.left(), b.wait(1)], [11, 0]);
  now = 200_000;
  assert.deepEqual([b.left(), b.wait(50)], [60, 0]);
});

test('an inventory of forty pages waits for room; one larger than there can be waits for an empty minute', () => {
  let now = 1000;
  const b = createBudget(() => now);
  for (let i = 0; i < 10; i++) b.note();
  assert.equal(b.wait(40), 0);
  b.note();
  assert.equal(b.wait(40), 60_000);
  assert.equal(b.wait(90), b.wait(50));
  now += 60_000;
  assert.equal(b.wait(90), 0);
});

test('the planning asks for nothing over it', () => {
  assert.equal(planPause.canStart(), true);
  for (let i = 0; i < 50; i++) budget.note();
  assert.equal(planPause.canStart(), false);
  assert.ok(planPause.remaining() > 59_000);
});
