import test from 'node:test';
import assert from 'node:assert/strict';
import { createCooldown, retryAfterSeconds } from '../src/api/retry-after.js';

test('reads delay seconds and HTTP dates', () => {
  const now = Date.parse('2026-12-06T18:00:00Z');
  assert.equal(retryAfterSeconds('60', now), 60);
  assert.equal(retryAfterSeconds('Sun, 06 Dec 2026 18:01:00 GMT', now), 60);
  assert.equal(retryAfterSeconds('Sun, 06 Dec 2026 17:59:00 GMT', now), 0);
});

test('retry guard persists until the longest requested pause expires', () => {
  let now = 0;
  const guard = createCooldown(() => now);
  guard.note({status:429,retryAfter:60});
  assert.equal(guard.canStart(), false);
  now = 1000;
  guard.note({status:429,retryAfter:2});
  assert.equal(guard.remaining(), 59000);
  now = 59999;
  assert.equal(guard.canStart(), false);
  now = 60000;
  assert.equal(guard.canStart(), true);
});
