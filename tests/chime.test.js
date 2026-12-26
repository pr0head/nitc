// The sound: when it may, how often, and that a page without it goes on
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createChime } from '../src/state/chime.js';

const page = ({ state = 'running', Context } = {}) => {
  const p = { t: 1e12, notes: 0, made: 0, settings: { skySound: true, set(x) { Object.assign(p.settings, x); } } };
  const gain = { setValueAtTime() {}, linearRampToValueAtTime() {} };
  class Fake { constructor() { p.made++; this.state = state; this.currentTime = 0; } resume() { this.state = 'running'; return Promise.resolve(); } createGain() { return { gain, connect() {} }; } createOscillator() { return { frequency: {}, connect() {}, start() { p.notes++; }, stop() {} }; } }
  p.chime = createChime({ Context: Context === undefined ? Fake : Context, settings: p.settings, now: () => p.t });
  return p;
};
const soon = () => new Promise((ok) => setImmediate(ok));

test('once in ten seconds, two notes each time; before the page is touched not at all', async () => {
  const p = page({ state: 'suspended' });
  assert.deepEqual([p.chime.asleep, p.chime.ring()], [true, false]);
  assert.equal(p.made, 0, 'nothing is made before a touch');
  p.chime.wake();
  assert.equal(p.chime.asleep, false);
  assert.equal(p.chime.ring(), true); p.t += 9999;
  assert.equal(p.chime.ring(), false); p.t += 1;
  assert.equal(p.chime.ring(), true); await soon();
  assert.equal(p.notes, 4);
});
test('switched off it is silent, switched on it is heard at once', async () => {
  const p = page();
  p.chime.wake(); p.chime.ring(); p.chime.toggle(); p.t += 60_000;
  assert.deepEqual([p.chime.on, p.chime.asleep, p.chime.ring()], [false, false, false]);
  p.chime.toggle(); await soon();
  assert.deepEqual([p.chime.on, p.notes], [true, 4]);
  p.chime.toggle(); p.chime.toggle(); await soon();
  assert.equal(p.notes, 6, 'however lately it sounded');
});
test('a browser without it, or one that refuses', () => {
  const none = page({ Context: null });
  none.chime.wake();
  assert.deepEqual([none.chime.able, none.chime.asleep, none.chime.ring()], [false, false, false]);
  const no = page({ Context: class { constructor() { throw new Error('no'); } } });
  no.chime.wake();
  assert.equal(no.chime.ring(), false);
});
