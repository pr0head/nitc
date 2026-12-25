import test from 'node:test';
import assert from 'node:assert/strict';
import { playLong } from './fixtures/long-linking.js';

// more of them: LONG=5000 node --test tests/long-linking.test.js, LONG_FROM=…
const from = Number(process.env.LONG_FROM) || 1, n = Number(process.env.LONG) || 150;

test('long linkings at random: nothing throws, no mark of a standing link is lost, every step can be left', (t) => {
  const stat = {};
  for (let seed = from; seed < from + n; seed++) playLong(seed, stat);
  const { wrong = [], ...seen } = stat;
  t.diagnostic(JSON.stringify(seen));
  assert.deepEqual(wrong.slice(0, 20), [], `${wrong.length} in all`);
  for (const [what, least] of Object.entries({ events: 40, corrections: 2, 'taken back': 0.3, reloads: 1, switches: 1, asked: 0.05, 'written over': 1, resets: 0.3, 'heard between': 3, full: 0.5, 'events lost': 0.05, 'by the timer': 1 })) assert.ok(seen[what] > least * n, `${what}: ${seen[what]}`);
});
