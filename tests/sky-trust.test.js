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
  r.me = { id: 'foe', faction: 'enl' }; assert.equal(r.trust.ok, false, 'their own');
  r.me = { id: 'me', faction: 'res' }; assert.equal(r.trust.ok, true);
});
test('what is stored may be anything, and there may be no room', () => {
  for (const bad of ['', '5', 'null', '[1]', '{"me":"x"}', '{"me":-1e99}', `{"me":${T0 + DAY}}`, '{']) { const r = rig(); r.storage.setItem(KEY, bad); assert.equal(r.trust.ok, false, bad); }
  const full = { getItem: () => null, setItem() { throw new Error('full'); } }, r = rig(undefined, full);
  r.trust.hear([event('link_create', 'enl')]); assert.equal(r.trust.ok, true);
});
