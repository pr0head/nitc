// Whether COMM is believed about the other faction's links (sky-trust.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTrust } from '../src/plugins/sky-trust.js';
import { createStorage } from './fixtures/storage.js';

const DAY = 86_400_000, T0 = Date.UTC(2026, 11, 26), KEY = 'nitc.sky.comm';
const rig = (me = { id: 'me', faction: 'res' }, storage = createStorage().openTab().storage, clock = { t: T0 }) => { const r = { me, storage, clock }; r.trust = createTrust({ me: () => r.me, storage, now: () => clock.t }); return r; };
const event = (kind, faction) => ({ kind, faction, time: T0, portals: [] });

test('only a link of the other faction proves that COMM shows them', () => {
  const r = rig();
  assert.equal(r.trust.ok, false);
  r.trust.hear([event('capture', 'enl'), event('neutralize', 'enl'), event('link_destroy', 'enl'), event('field_create', 'enl'), event('link_create', 'res'), event('link_create', 'neu')]);
  assert.equal(r.trust.ok, false);
  r.trust.hear([event('link_create', 'enl')]);
  assert.equal(r.trust.ok, true);
});
test('the device keeps it for a week since the last one, and for the account that has seen it', () => {
  const r = rig(); r.trust.hear([event('link_create', 'enl')]); assert.equal(r.trust.ok, true);
  const later = (days, me) => rig(me, r.storage, { t: T0 + days * DAY }).trust.ok;
  assert.deepEqual([later(6), later(8), later(1, { id: 'other', faction: 'res' }), later(1, { id: 'foe', faction: 'enl' })], [true, false, false, false]);
  r.clock.t += 5 * DAY; r.trust.hear([event('link_create', 'enl')]); assert.equal(r.trust.ok, true);
  assert.equal(later(11), true);
  r.clock.t += 8 * DAY; assert.equal(r.trust.ok, false, 'in an open page too');
  // several accounts beside each other, the old ones go
  for (let i = 0; i < 8; i++) { const q = rig({ id: 'p' + i, faction: 'enl' }, r.storage, { t: r.clock.t + i }); q.trust.hear([event('link_create', 'res')]); assert.equal(q.trust.ok, true); }
  assert.deepEqual(Object.keys(JSON.parse(r.storage.getItem(KEY))), ['p7', 'p6', 'p5', 'p4', 'p3']);
});
test('events that came before the player was known count once it is known whose the player is', () => {
  const r = rig(null); r.trust.hear([event('link_create', 'enl')]); assert.equal(r.trust.ok, false);
  r.me = { id: 'me', faction: 'res' }; assert.equal(r.trust.ok, true);
  const q = rig(null); q.trust.hear([event('link_create', 'enl')]); q.me = { id: 'foe', faction: 'enl' }; assert.equal(q.trust.ok, false, 'their own');
});
test('what one account was told of proves nothing for another on the same page', () => {
  const r = rig(); r.trust.hear([event('link_create', 'enl'), event('link_create', 'res')]); assert.equal(r.trust.ok, true);
  r.me = { id: 'other', faction: 'res' }; assert.equal(r.trust.ok, false);
  r.me = { id: 'foe', faction: 'enl' }; assert.equal(r.trust.ok, false);
  r.trust.hear([event('link_create', 'res')]); assert.equal(r.trust.ok, true);
  r.me = { id: 'me', faction: 'res' }; assert.equal(r.trust.ok, true, 'its own is remembered');
  // out for a moment, and another comes in
  const q = rig(); assert.equal(q.trust.ok, false); q.trust.hear([event('link_create', 'enl')]); q.me = null; assert.equal(q.trust.ok, false); q.me = { id: 'other', faction: 'res' }; assert.equal(q.trust.ok, false);
});
test('lost when COMM has kept silent: what was thrown before doesn\'t bring it back, nor does a page loaded anew; a newer link does', () => {
  const r = rig(); assert.equal(r.trust.lose(), false, 'there was none'); r.trust.hear([event('link_create', 'enl')]);
  r.clock.t += 60_000; assert.equal(r.trust.lose(), true); assert.equal(r.trust.ok, false);
  r.clock.t += 60_000; r.trust.hear([event('link_create', 'enl')]); assert.equal(r.trust.ok, false);
  const again = rig(undefined, r.storage, r.clock); again.trust.hear([event('link_create', 'enl')]); assert.equal(again.trust.ok, false);
  for (const x of [r, again]) { x.trust.hear([{ ...event('link_create', 'enl'), time: r.clock.t }]); assert.equal(x.trust.ok, true); }
  assert.equal(rig(undefined, r.storage, r.clock).trust.ok, true);
});
test('what is stored may be anything, and there may be no room', () => {
  for (const bad of ['', '5', 'null', '[1]', '{"me":"x"}', '{"me":-1e99}', `{"me":${T0 + DAY}}`, `{"me":${-T0}}`, '{']) { const r = rig(); r.storage.setItem(KEY, bad); assert.equal(r.trust.ok, false, bad); }
  const full = { getItem: () => null, setItem() { throw new Error('full'); } }, r = rig(undefined, full);
  r.trust.hear([event('link_create', 'enl')]); assert.equal(r.trust.ok, true);
});
