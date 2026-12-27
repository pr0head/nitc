import test from 'node:test';
import assert from 'node:assert/strict';
import { createCooldown, retryAfterSeconds } from '../src/api/retry-after.js';
import { budget, planPause } from '../src/api/budget.js';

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

test('what the pause is for: the limit, an error of the server, no connection; an answer ends the last two', () => {
  let now = 0;
  const guard = createCooldown(() => now), said = () => [guard.why(), guard.remaining() / 1000];
  assert.deepEqual(said(), [null, 0]);
  for (const other of [undefined, { status: 404 }, { code: 'origin_denied' }, { name: 'AbortError' }]) guard.note(other);
  assert.deepEqual(said(), [null, 0]);
  guard.note({ code: 'network', status: 0 });
  assert.deepEqual(said(), ['network', 10]);
  guard.note({ code: 'server_error', status: 503, retryAfter: 45 });
  assert.deepEqual(said(), ['server', 45]);
  guard.note({ code: 'network' }); // the longer one stays
  assert.deepEqual(said(), ['server', 45]);
  guard.ok();
  assert.deepEqual(said(), [null, 0]);
  guard.note({ status: 500 });
  assert.deepEqual(said(), ['server', 30]);
  guard.note({ status: 429, retryAfter: 40 });
  assert.deepEqual(said(), ['limit', 40]);
  guard.ok();
  assert.deepEqual(said(), ['limit', 40]);
  now = 40_000;
  assert.deepEqual(said(), [null, 0]);
});

test('what the planning waits for: an error, no connection, or the limit, the longest of them', () => {
  planPause.note({ status: 500 });
  assert.equal(planPause.why(), 'server');
  planPause.note({ code: 'network', retryAfter: 40 });
  assert.equal(planPause.why(), 'network');
  for (let i = 0; i < 60; i++) budget.count();
  assert.equal(planPause.why(), 'limit');
});

test('the map, COMM and score wait for the limit alone, not after an error of the server', () => {
  let now = 0;
  const guard = createCooldown(() => now);
  guard.note({ status: 503, retryAfter: 60 }); guard.note({ code: 'network' });
  assert.deepEqual([guard.remaining(), guard.limited()], [60_000, 0]);
  guard.note({ status: 429, retryAfter: 20 });
  assert.equal(guard.limited(), 20_000);
  guard.ok(); now = 20_000;
  assert.equal(guard.limited(), 0);
});
