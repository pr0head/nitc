import test from 'node:test';
import assert from 'node:assert/strict';
import { BURNOUT_MS, COOLDOWN_MS, hackOutcome, recentHacks, waitText } from '../src/ui/sleigh-hack.js';

const NOW = 10 * BURNOUT_MS;

test('a fresh sleigh hacks and gives two to four items', () => {
  const r = hackOutcome([], NOW, () => .5);
  assert.equal(r.kind, 'hack');
  assert.ok(r.items.length >= 2 && r.items.length <= 4);
  assert.equal(r.key, false);
});

test('a hack inside five minutes runs into the cooldown', () => {
  const r = hackOutcome([NOW - 60e3], NOW);
  assert.deepEqual(r, { kind: 'cooldown', left: COOLDOWN_MS - 60e3 });
  assert.equal(hackOutcome([NOW - COOLDOWN_MS], NOW).kind, 'hack');
});

test('four hacks in four hours burn the sleigh out until the first one ages', () => {
  const first = NOW - 3 * 3600e3;
  const r = hackOutcome([first, NOW - 2 * 3600e3, NOW - 3600e3, NOW - 600e3], NOW);
  assert.deepEqual(r, { kind: 'burnout', left: first + BURNOUT_MS - NOW });
  assert.equal(recentHacks([NOW - BURNOUT_MS, 'x', NOW + 1], NOW).length, 0);
});

test('a rare roll finds the key', () => {
  assert.equal(hackOutcome([], NOW, () => 0).key, true);
});

test('waits read as m:ss or hours and minutes', () => {
  assert.equal(waitText(277e3), '4:37');
  assert.equal(waitText(3 * 3600e3 + 11.5 * 60e3), '3 ч 12 мин');
});
