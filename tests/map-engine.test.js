// The loads of the map (engine.js), over a map that is anything to anyone: only what is told of a load is looked at
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const stub = `const any = globalThis.any; export default any; export const makeGroups = any, render = any, setGroupOpacity = any, fieldVisible = any, portalVisible = any, fcol = any, ll = any, createHighlightLayer = any;`;
register('data:text/javascript,' + encodeURIComponent(`const stub = ${JSON.stringify(stub)};
export const resolve = (name, ctx, next) => (/^leaflet|leaflet-global|gestures|render\\.js|overlay\\.js|\\.css$/.test(name) ? { url: 'stub:' + name, shortCircuit: true } : next(name, ctx));
export async function load(url, ctx, next) {
  if (url.startsWith('stub:')) return { format: 'module', source: stub, shortCircuit: true };
  const got = await next(url, ctx);
  return url.includes('/src/') ? { ...got, source: 'import.meta.env ??= {};' + got.source } : got;
}`));
globalThis.any = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 15 : k === Symbol.iterator ? function* () {} : k === 'then' ? undefined : globalThis.any), apply: () => globalThis.any, construct: () => globalThis.any, set: () => true });
Object.assign(globalThis, { window: globalThis, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), document: any, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
const { createMap } = await import('../src/map/engine.js');
const { bus } = await import('../src/state/bus.js');
const { session } = await import('../src/state/session.js');

test('a load of the map is told of, a failed one too: with its reason, for whoever waits for it', async (t) => {
  const told = [], engine = createMap(any);
  t.after(() => engine.destroy());
  for (const name of ['mapData', 'mapFailed']) bus.on(name, (x) => told.push([name, x.code]));
  session.set('test');
  let status = 200;
  globalThis.fetch = async () => ({ ok: status < 400, status, json: async () => (status < 400 ? { schema: 1, portals: [], links: [], fields: [] } : { error: { code: 'rate_limited' } }), headers: { get: () => null } });
  await engine.load();
  status = 429; await engine.load();
  assert.deepEqual(told, [['mapData', undefined], ['mapFailed', 'rate_limited']]);
});
