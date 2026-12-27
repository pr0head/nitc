import test from 'node:test';
import assert from 'node:assert/strict';
import { createBudget, planPause, budget } from '../src/api/budget.js';
import { MAP } from '../src/config.js';

test('sixty a minute, ten of them kept for the map', () => {
  let now = 0;
  const b = createBudget(() => now);
  assert.equal(b.left(), 60);
  for (let i = 0; i < 49; i++) { now = i * 100; b.count(); }
  assert.deepEqual([b.left(), b.wait(1), b.wait(2) > 0], [11, 0, true]);
  b.count();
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
  for (let i = 0; i < 10; i++) b.count();
  assert.equal(b.wait(40), 0);
  b.count();
  assert.equal(b.wait(40), 60_000);
  assert.equal(b.wait(90), b.wait(50));
  now += 60_000;
  assert.equal(b.wait(90), 0);
});

test('the planning asks for nothing over it', () => {
  assert.equal(planPause.canStart(), true);
  for (let i = 0; i < 50; i++) budget.count();
  assert.equal(planPause.canStart(), false);
  assert.ok(planPause.remaining() > 59_000);
});

test('a calm minute keeps the usual debounce', () => {
  const b = createBudget(() => 0);
  assert.equal(b.moveDelay(), MAP.moveDebounceMs);
  for (let i = 0; i < MAP.requestsPerMin / 2; i++) b.count();
  assert.equal(b.moveDelay(), MAP.moveDebounceMs);
});

test('the wait grows as the budget runs out and stops at its maximum', () => {
  const b = createBudget(() => 0);
  let last = 0;
  for (let i = 0; i < MAP.requestsPerMin * 2; i++) {
    b.count();
    assert.ok(b.moveDelay() >= last);
    last = b.moveDelay();
  }
  assert.equal(last, MAP.moveDebounceMaxMs);
});

test('requests older than a minute no longer count', () => {
  let now = 0;
  const b = createBudget(() => now);
  for (let i = 0; i < MAP.requestsPerMin; i++) b.count();
  now = 59999;
  assert.equal(b.spent(), MAP.requestsPerMin);
  now = 60000;
  assert.equal(b.spent(), 0);
  assert.equal(b.moveDelay(), MAP.moveDebounceMs);
});

// a move every two seconds costs a map and a COMM request each, over the
// background polls: the stretched wait keeps the page within the limit
test('non-stop panning stays within the limit', () => {
  for (const every of [600, 1000, 1500, 2000, 2500, 3000]) {
    let now = 0, peak = 0;
    const b = createBudget(() => now);
    for (let i = 0, poll = 0; i < 600; i++) {
      now = i * every;
      for (; poll * 12000 <= now; poll++) b.count(); // five background requests a minute
      if (b.moveDelay() < every) { b.count(); b.count(); }
      peak = Math.max(peak, b.spent());
    }
    assert.ok(peak < MAP.requestsPerMin, `${every} ms: ${peak}`);
  }
});
