import test from 'node:test';
import assert from 'node:assert/strict';
import { createBudget } from '../src/api/budget.js';
import { MAP } from '../src/config.js';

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
