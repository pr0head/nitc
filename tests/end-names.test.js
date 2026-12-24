import test from 'node:test';
import assert from 'node:assert/strict';
import { createEndNames } from '../src/plugins/end-names.js';

const portal = (i) => ({ id: 'p' + i, lat: 1, lng: i });
function setup() {
  const t = { log: [], news: 0, wait: 0, now: 0, cards: new Map(), answer: (id) => 'N' + id };
  t.names = createEndNames({
    known: [(p) => (p.id === 'p0' ? 'Известный' : ''), (p) => t.cards.get(p.id)],
    ask: async (ids) => { t.log.push(ids.length); const got = new Map(); for (const id of ids) { const name = t.answer(id); if (name != null) { t.cards.set(id, name); got.set(id, {}); } } return got; },
    pause: { remaining: () => t.wait, canStart: () => !t.wait }, onNews: () => { t.news++; }, now: () => t.now,
  });
  return t;
}

test('only the unknown ones are asked for, each once', async () => {
  const t = setup();
  assert.deepEqual([t.names.of(portal(0)), t.names.of(portal(1))], ['Известный', '']);
  await t.names.want([portal(0), portal(1), portal(1), portal(2), { lat: 1, lng: 9 }]);
  assert.deepEqual([t.log, t.news, t.names.of(portal(1))], [[2], 1, 'Np1']);
  t.now += 60_000;
  await t.names.want([portal(0), portal(1), portal(2)]);
  assert.deepEqual(t.log, [2]);
});

test('ten in twenty seconds; none in a pause', async () => {
  const t = setup(), many = Array.from({ length: 14 }, (_, i) => portal(i + 1));
  await t.names.want(many); await t.names.want(many);
  assert.deepEqual(t.log, [10]);
  t.now += 20_000;
  await t.names.want(many);
  assert.deepEqual(t.log, [10, 4]);
  await t.names.want([...many, portal(30)]); // one more just now
  assert.deepEqual(t.log, [10, 4, 1]);
  const held = setup();
  held.wait = 5000;
  await held.names.want(many);
  assert.deepEqual(held.log, []);
});

test('nobody looks any more: what waits is dropped, what is asked for is called off and can be asked again', async () => {
  const t = setup(), many = Array.from({ length: 14 }, (_, i) => portal(i + 1));
  await t.names.want(many);
  t.now += 20_000;
  t.names.want([]);
  await t.names.want([]);
  assert.deepEqual(t.log, [10]);
  // halfway: two have come, the rest was called off
  const signals = [];
  const names = createEndNames({ known: [() => ''], pause: { remaining: () => 0, canStart: () => true }, onNews() {}, now: () => t.now,
    ask: (ids, signal) => new Promise((ok) => { signals.push([ids, signal]); signal.addEventListener('abort', () => ok(new Map(ids.slice(0, 2).map((id) => [id, {}])))); }) });
  const first = names.want(many.slice(0, 5));
  names.want([]);
  await first;
  assert.deepEqual([signals.length, signals[0][1].aborted], [1, true]);
  names.want(many.slice(0, 5));
  assert.deepEqual(signals[1][0], ['p3', 'p4', 'p5']);
});

test('the wait for the next ten ends with the place', async (c) => {
  c.mock.timers.enable({ apis: ['setTimeout'] });
  const t = setup(), many = Array.from({ length: 14 }, (_, i) => portal(i + 1));
  await t.names.want(many);
  t.names.want([]);
  t.now += 20_000; c.mock.timers.tick(20_000);
  assert.deepEqual(t.log, [10]);
});

test('a portal without an answer or a name is not asked for again', async () => {
  const t = setup();
  t.answer = (id) => (id === 'p1' ? null : '');
  await t.names.want([portal(1), portal(2)]);
  t.now += 60_000;
  await t.names.want([portal(1), portal(2)]);
  assert.deepEqual(t.log, [2]);
});
