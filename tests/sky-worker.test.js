// «Оставить» on a large plan, whose steps are counted in the worker: what is on screen knows of it at once, the advice comes
// with the steps. See fixtures/sky-app.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { linkKey } from '../src/game/link-rules.js';
import { createCounting } from '../src/plugins/plan-aside.js';

const asked = []; // of the worker, not answered yet
globalThis.Worker = class {
  constructor() { this.count = createCounting(); }
  postMessage(m) { const { aside } = structuredClone(m); asked.push(() => this.onmessage({ data: structuredClone(this.count(aside)) })); }
  terminate() {}
};
const { app, go, groundText, openPlan, pick, screen, server, text, wait, whoami } = await import('./fixtures/sky-app.js');
const work = async () => { while (asked.length) { asked.shift()(); await wait(0); } };

test('«Оставить» on a large plan: said at once, the virus advised for the rest comes from the worker', async () => {
  const at = (x, y) => ({ lat: +(55.75 + y / 111_320).toFixed(6), lng: +(37.6 + x / 62_660).toFixed(6) }), portal = (id, x, y) => ({ id, name: id, ...at(x, y), faction: 'res', level: 8, resoCount: 8 });
  const pts = Array.from({ length: 70 }, (_, i) => portal('p' + i, 100 * i, i % 2 ? 30 : 0)), T = portal('T', 330, 200), S = portal('S', 340, -200), P = portal('P', 820, -200), S2 = portal('S2', 345, -300);
  const mine = (a, b) => ({ id: a.id + b.id, a, b, faction: 'res' }), line = { type: 'polyline', color: '#a24ac3', latLngs: pts.map(({ lat, lng }) => ({ lat, lng })) };
  Object.assign(server, { world: { portals: [...pts, T, S, S2, P], links: [mine(T, S), mine(T, S2), mine(T, P)], fields: [] }, me: true });
  await whoami(); await screen(null); await openPlan([line]);
  await go('sky'); await work(); await wait(3000); await work(); await wait(1000); await work();
  // the portals at «Небо», with the links that fall with each
  const rows = () => [...text().matchAll(/«(\w+)» \| (\d) линк\S* \| не решено в «Земле»/g)].map(([, id, n]) => id + n);
  assert.deepEqual([app.counts.open, app.counts.links, rows()], [0, 3, ['T3']]);
  await go('ground'); await work(); await wait(1000); await work();
  await pick(linkKey(T, S), '', true);
  assert.ok(asked.length, 'they are being counted');
  await work(); await go('sky'); await work(); await wait(1000); await work();
  assert.match(text(), /Остаются: \d \| Из-за ваших линков не кинуть линков плана: 1/);
  assert.ok(rows().includes('P1') && !rows().some((x) => x.startsWith('T')), rows().join());
  // at «Земля», the steps of before still on screen
  await go('ground'); await work(); await wait(1000); await work();
  assert.match(groundText(), /Нужно вирусов JARVIS/);
  await pick(linkKey(T, P), '', true);
  assert.ok(asked.length);
  assert.ok(!/JARVIS|✓Не выбрано \| Оставить \| Вирус на «T»[^|]*\| Вирус на «P»/.test(groundText()), groundText());
  await work();
  assert.equal(app.counts.open, 0);
});
