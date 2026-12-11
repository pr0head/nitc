import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { preflightCooldown } from '../src/api/retry-after.js';
import { keys } from '../src/state/keys.js';
import { routeVisits, staleKeyTargets } from '../src/plugins/route-visits.js';

const item = (id, available_quantity) => ({ portal_id: id, available_quantity });
const page = (items, next_cursor = null) => Response.json({ items, next_cursor });
const snapshot = () => keys.routeSnapshot(60_000);
const until = async (condition) => {
  const end = Date.now() + 4000;
  while (!condition() && Date.now() < end) await delay(10);
  assert.ok(condition(), 'timed out waiting for inventory');
};

test('a late paginated walk cannot restore stale counts or move the key stop past its deadline', async (t) => {
  const x = { id: 'X', key: 'X' };
  const steps = Array.from({ length: 4 }, (_, n) => {
    const portal = { id: String(n), key: String(n) };
    return { portal, links: [{ id: String(n), to: x }] };
  });
  const done = new Set();
  const visits = () => routeVisits(steps, { done, freeKeys: snapshot().free });
  const responses = [];
  t.mock.method(globalThis, 'fetch', () => new Promise(resolve => responses.push(resolve)));
  let loading = keys.reload();
  responses.shift()(page([item('X', 2), item('Y', 4)]));
  await loading;
  assert.equal(visits().get(steps[2]).before[0].keys, 2);

  loading = keys.reload();
  responses.shift()(page([item('X', 2)], 'second'));
  await until(() => responses.length === 1);
  done.add('0');
  keys.invalidateRouteCounts(['X', 'X']);
  assert.equal(snapshot().free('X'), null);
  assert.equal(snapshot().free('Y'), 4);
  assert.deepEqual(staleKeyTargets(steps[1], done, snapshot()), [x]);
  assert.deepEqual(visits().get(steps[3]).before, []);
  responses.shift()(page([item('Y', 4)]));
  await loading;
  assert.equal(snapshot().free('X'), null);

  await until(() => responses.length === 1);
  loading = keys.reload(); // joins the one queued refresh
  responses.shift()(page([item('X', 1), item('Y', 4)]));
  await loading;
  assert.equal(snapshot().free('X'), 1);
  assert.deepEqual(staleKeyTargets(steps[1], done, snapshot()), []);
  assert.equal(visits().get(steps[2]).before[0].keys, 2);
});

test('cooldown delays a progress refresh; partial responses cannot clear invalidation', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', (url) => {
    calls.push(url);
    if (calls.length === 1) return Promise.resolve(page([item('X', 8)], 'page'));
    if (calls.length === 2) return Promise.resolve(new Response('{}', { status: 500 }));
    return Promise.resolve(page([item('X', 3)]));
  });
  preflightCooldown.note({ status: 429, retryAfter: 0.22 });
  keys.invalidateRouteCounts(['X']);
  keys.invalidateRouteCounts(['X']);
  await Promise.resolve();
  assert.equal(calls.length, 0);
  await until(() => snapshot().complete === false);
  assert.equal(calls.length, 2);
  assert.equal(snapshot().complete, false);
  assert.equal(snapshot().stale('X'), true);
  assert.equal(snapshot().free('X'), null);
  await keys.reload();
  assert.equal(snapshot().complete, true);
  assert.equal(snapshot().free('X'), 3);
});
