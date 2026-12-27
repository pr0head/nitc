import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { preflightCooldown } from '../src/api/retry-after.js';
import { api } from '../src/api/client.js';
import { keys } from '../src/state/keys.js';
import { budget } from '../src/api/budget.js';

const item = (id, available_quantity) => ({ portal_id: id, available_quantity });
const page = (items, next_cursor = null) => Response.json({ items, next_cursor });
const left = (id) => keys.stock(60_000)?.left(id);
// the clock ahead of the true one
const real = Date.now;
const later = (t, ms) => { t.mock.method(Date, 'now', () => real() + ms); };
const until = async (condition) => {
  const end = Date.now() + 4000;
  while (!condition() && Date.now() < end) await delay(10);
  assert.ok(condition(), 'timed out waiting for inventory');
};

test('a late paginated walk cannot restore the counts of before a throw', async (t) => {
  const responses = [];
  t.mock.method(globalThis, 'fetch', () => new Promise(resolve => responses.push(resolve)));
  let loading = keys.reload();
  responses.shift()(page([item('X', 2), item('Y', 4)]));
  await loading;
  assert.equal(left('X'), 2);

  loading = keys.reload();
  responses.shift()(page([item('X', 2)], 'second'));
  await until(() => responses.length === 1);
  keys.notice([['0', ['X', 'X']]]);
  assert.deepEqual([left('X'), left('Y')], [1, 4]);
  responses.shift()(page([item('Y', 4)]));
  await loading;
  assert.equal(left('X'), 1); // it began before the throw

  await until(() => responses.length === 1);
  loading = keys.reload(); // joins the one queued refresh
  responses.shift()(page([item('X', 1), item('Y', 4)]));
  await loading;
  assert.equal(left('X'), 1);
});

test('cooldown delays a progress refresh; a partial load takes nothing back', async (t) => {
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
  await until(() => calls.length === 2 && keys.state === 'partial');
  assert.equal(calls.length, 2);
  assert.equal(keys.stock(10 * 60_000).left('X'), 0); // of the last whole load, one less
  await keys.reload();
  assert.equal(calls.length, 2); // the server has failed: not at once
  assert.equal(preflightCooldown.why(), 'server');
  await api.get('/v1/x'); // it answers again, to anybody
  assert.equal(preflightCooldown.why(), null);
  await keys.reload();
  assert.equal(left('X'), 3);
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
  for (let i = 0; i < 25; i++) budget.count();
  await keys.reload();
  assert.equal(calls, 30); // 5 left, and 10 are kept for the map
  later(t, 22 * 60_000);
  await keys.reload();
  assert.equal(calls, 60);
});

test('the player says there are new keys: a load begun after the word, when there is room for it; a throw taken back takes no key', async (t) => {
  let calls = 0;
  const waiting = [];
  t.mock.method(globalThis, 'fetch', () => { calls++; return new Promise((done) => waiting.push(() => done(page([item('X', calls)])))); });
  later(t, 40 * 60_000);
  const first = keys.reload();
  keys.ask(); keys.ask(); // under way already: what it has read may be from before
  waiting.shift()();
  await first;
  await until(() => waiting.length === 1);
  waiting.shift()();
  await until(() => left('X') === 2);
  assert.equal(calls, 2);
  keys.notice([['z', ['X']]]);
  assert.deepEqual([left('X'), keys.stock(60_000).sure], [1, false]);
  keys.unnotice(['z']);
  assert.deepEqual([left('X'), keys.stock(60_000).sure], [2, true]);
});

test('the keys have not come: why, and when they can be asked for again; come, nothing is said', async (t) => {
  let no = true;
  t.mock.method(globalThis, 'fetch', async () => (no ? Response.json({ error: { code: 'rate_limited' } }, { status: 429, headers: { 'Retry-After': '20' } }) : page([item('X', 1)])));
  later(t, 60 * 60_000);
  await keys.reload();
  assert.equal(keys.failed.why, 'limit'); assert.ok(Math.abs(keys.failed.until - Date.now() - 20_000) < 1000);
  no = false; later(t, 61 * 60_000);
  await keys.reload();
  assert.equal(keys.failed, null);
});

test('asked for with a gap: not so soon after a whole load, but once it is over; a link thrown since, a word of new keys or a load that has failed are not waited with', async (t) => {
  let calls = 0, status = 200;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return status === 200 ? page([item('X', 5)]) : Response.json({}, { status }); });
  later(t, 80 * 60_000);
  await keys.reload();
  const gap = 300, soon = () => delay(20);
  calls = 0;
  keys.ask({ gap }); keys.ask({ gap }); await soon();
  assert.equal(calls, 0); assert.equal(keys.failed, null);
  await until(() => calls === 1); await delay(gap + 50);
  assert.equal(calls, 1, 'for all the presses');
  await keys.reload(); calls = 0;
  keys.notice([['thrown', ['X']]]); assert.equal(keys.stock(60_000).sure, false);
  keys.ask({ gap: 60_000 }); await soon();
  assert.deepEqual([calls, keys.stock(60_000).sure], [1, true]);
  keys.ask({ gap: 60_000 }); await soon(); assert.equal(calls, 1);
  keys.ask(); await soon(); assert.equal(calls, 2);
  // noticed while one is under way: another at once
  const going = keys.reload(); keys.notice([['late', ['X']]]); keys.ask({ gap: 60_000 });
  await going; await soon();
  assert.deepEqual([calls, keys.stock(60_000).sure], [4, true]);
  // one put off already, and a word of new keys: at once, and nothing after it
  keys.ask({ gap }); keys.ask(); await soon(); assert.equal(calls, 5);
  await delay(gap + 50); assert.equal(calls, 5);
  const next = keys.reload(); keys.ask(); keys.ask({ gap: 60_000 });
  await next; await soon(); assert.equal(calls, 7, 'nor does a press put the word off');
  status = 500; await keys.reload(); assert.ok(keys.failed);
  status = 200; await api.get('/v1/x'); calls = 0;
  keys.ask({ gap: 60_000 }); await soon(); assert.equal(calls, 1);
});
