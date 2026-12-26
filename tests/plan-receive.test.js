// A pasted text on its way into the catalog (plan-receive.js), the windows answered on the spot
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createStorage } from './fixtures/storage.js';

const pasted = { text: '', said: [] };
globalThis.pasted = pasted;
const stubs = { 'draw-share.js': 'export const importPlanBox = async () => ({ text: globalThis.pasted.text });',
  'dialog.js': 'const say = async (what) => { globalThis.pasted.said.push(what); return null; }; export { say as alertBox, say as choiceBox, say as confirmBox };' };
register('data:text/javascript,' + encodeURIComponent(`const stubs = ${JSON.stringify(stubs)}; export const load = (url, ctx, next) => { const own = stubs[url.split('/').at(-1)]; return own ? { format: 'module', source: own, shortCircuit: true } : next(url, ctx); };`));
Object.assign(globalThis, { window: globalThis, addEventListener() {}, document: { addEventListener() {}, hidden: false }, localStorage: createStorage().openTab().storage });
const { plans } = await import('../src/plugins/plans.js');
const { receivePlan } = await import('../src/plugins/plan-receive.js');
plans.attach({ getCenter: () => ({ lat: 1, lng: 1 }), getZoom: () => 15, once() {}, setView() {} });

const line = { type: 'polyline', color: '#a24ac3', latLngs: [{ lat: 55, lng: 37 }, { lat: 55, lng: 37.01 }] };
const old = (name) => JSON.stringify([{ ...line, nitc: { plan: name } }]);
async function receive(text) {
  const had = new Set(plans.list().map((p) => p.id));
  Object.assign(pasted, { text, said: [] });
  await receivePlan({ getData: () => ({ portals: [], links: [] }) }, { shown() {} });
  return plans.list().find((p) => !had.has(p.id));
}

test('a plan of an old version: a name that version gave by itself is one of ours, the player\'s stays', async () => {
  const p = await receive(old('Импорт 2025-12-26 07:48'));
  assert.equal(p.name, 'Импорт 26 дек. 2025, 07:48');
  assert.equal(p.auto, true);
  const own = await receive(old('Парк 2025-12-26'));
  assert.deepEqual([own.name, own.auto], ['Парк 2025-12-26', false]);
  assert.deepEqual(pasted.said, []);
});

test('an invisible mark before the text does not make it a damaged one', async () => {
  assert.equal((await receive(`\uFEFF${old('Из блокнота')}\n`))?.name, 'Из блокнота');
  assert.deepEqual(pasted.said, []);
});
