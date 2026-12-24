import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlanStore } from '../src/state/plan-store.js';
import { createStorage } from './fixtures/storage.js';
import { A, B, C, shapes } from './fixtures/old-plans.js';

const { line } = shapes;
const plan = (id, extra) => ({ v: 2, id, type: 'own', name: id, auto: false, note: '', created: 1, updated: 1, view: null, shapes: [line(A, B)], area: null, past: [], ...extra });

test('a plan of a later version or a broken one is neither shown nor touched', () => {
  const disk = createStorage(), tab = disk.openTab();
  const later = JSON.stringify({ ...plan('plater00001'), v: 3 });
  const kept = { 'nitc.plan.plater00001': later, 'nitc.plan.pbroken0001': '{"v":2,', 'nitc.plan.pother00001': JSON.stringify(plan('pnotme00001')) };
  for (const [k, v] of Object.entries(kept)) disk.data.set(k, v);
  const store = createPlanStore({ storage: tab.storage });
  store.load();
  assert.deepEqual(store.all(), []);
  assert.equal(store.put(plan('pgood000001')), 'ok');
  for (const id of ['plater00001', 'pbroken0001', 'pother00001']) store.remove(id);
  for (const [k, v] of Object.entries(kept)) assert.equal(disk.data.get(k), v, k);
  // unknown fields of the present version stay
  disk.data.set('nitc.plan.pextra00001', JSON.stringify({ ...plan('pextra00001'), steps: [1] }));
  store.take('pextra00001');
  assert.equal(store.put({ ...store.get('pextra00001'), note: 'x' }), 'ok');
  assert.deepEqual(disk.json('nitc.plan.pextra00001').steps, [1]);
});
