import test from 'node:test';
import assert from 'node:assert/strict';

test('the place of the planning last open is kept over a tab of an older version, which writes the settings without it', async () => {
  const disk = new Map();
  globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)) };
  const open = async (n) => (await import(`../src/state/prefs.js?${n}`)).prefs;
  disk.set('nitc.prefs', JSON.stringify({ draw: true, planPlace: 'ground' })); // kept there before; its own from the first start on
  assert.equal((await open(0)).planPlace, 'ground');
  assert.equal(disk.get('nitc.lp.place'), 'ground');
  disk.clear();
  assert.equal((await open(1)).planPlace, 'draw');
  (await open(1)).set({ draw: true, planPlace: 'run' });
  const { planPlace, ...rest } = JSON.parse(disk.get('nitc.prefs'));
  disk.set('nitc.prefs', JSON.stringify(rest));
  const later = await open(2);
  assert.deepEqual([planPlace, later.planPlace, later.draw], ['run', 'run', true]);
  disk.set('nitc.lp.place', 'elsewhere');
  assert.equal((await open(3)).planPlace, 'draw');
});
