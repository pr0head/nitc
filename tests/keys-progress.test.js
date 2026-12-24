import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { preflightCooldown } from '../src/api/retry-after.js';
import { keys } from '../src/state/keys.js';
import { budget } from '../src/api/budget.js';
import { routeVisits, staleKeyTargets } from '../src/plugins/route-visits.js';

const item = (id, available_quantity) => ({ portal_id: id, available_quantity });
const page = (items, next_cursor = null) => Response.json({ items, next_cursor });
const snapshot = () => keys.routeSnapshot(60_000);
// the clock ahead of the true one
const real = Date.now;
const later = (t, ms) => { t.mock.method(Date, 'now', () => real() + ms); };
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
  keys.notice([['0', ['X', 'X']]]);
  assert.equal(keys.stock(60_000).left('X'), 1);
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
  assert.equal(keys.stock(60_000).left('X'), 1);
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
  later(t, 3 * 60_000);
  preflightCooldown.note({ status: 429, retryAfter: 0.22 });
  keys.notice([['1', ['X']]]);
  keys.notice([['1', ['X']]]);
  await Promise.resolve();
  assert.equal(calls.length, 0);
  await until(() => snapshot()?.complete === false);
  assert.equal(calls.length, 2);
  assert.equal(snapshot().complete, false);
  assert.equal(snapshot().stale('X'), true);
  assert.equal(snapshot().free('X'), null);
  await keys.reload();
  assert.equal(snapshot().complete, true);
  assert.equal(snapshot().free('X'), 3);
});

test('three throws in a row: one load in two minutes, the keys counted off meanwhile', async (t) => {
  let calls = 0;
  const answer = () => Promise.resolve(Response.json({ items: [{ portal_id: 'X', available_quantity: 4, contained_quantity: 2 }] }));
  t.mock.method(globalThis, 'fetch', () => { calls++; return answer(); });
  later(t, 10 * 60_000);
  await keys.reload();
  assert.deepEqual([keys.stock(60_000).free('X'), keys.stock(60_000).caps('X'), keys.stock(60_000).left('X')], [4, 2, 6]);
  const n = keys.stock(60_000).n;
  calls = 0;
  keys.notice([['a', ['X']]]);
  await until(() => calls === 1 && keys.state === 'ready' && keys.stock(60_000).n === n + 1);
  keys.notice([['b', ['X']]]); keys.notice([['b', ['X']]]); // seen by COMM, then on the map: one key
  keys.notice([['c', ['X']]]);
  await delay(400);
  assert.equal(calls, 1);
  assert.equal(keys.stock(60_000).left('X'), 4);
  keys.notice([['d', ['Y']]]);
  assert.equal(keys.stock(60_000).left('Y'), 0);
});

test('a load of many pages waits until all of them fit into the minute', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', () => { calls++; return Promise.resolve(page([item('X', 1)], calls % 30 ? 'p' + calls : null)); });
  later(t, 20 * 60_000);
  await keys.reload();
  assert.equal(calls, 30);
  for (let i = 0; i < 25; i++) budget.note();
  await keys.reload();
  assert.equal(calls, 30); // 5 left, and 10 are kept for the map
  later(t, 22 * 60_000);
  await keys.reload();
  assert.equal(calls, 60);
});
