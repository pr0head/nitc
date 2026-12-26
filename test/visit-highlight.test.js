import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('visit and capture arcs follow the player\'s own record; unknown gets no arc', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const server = await createServer({
    configFile: false,
    envFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    mode: 'production',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  t.after(() => server.close());
  const { adaptPortal, adaptPortalDetail } = await server.ssrLoadModule('/src/adapter/model.js');
  const { styleFn, TOP_COLOR, BOT_COLOR, ARC_OPTS, userMarkFn } = await server.ssrLoadModule('/src/map/highlight.js');

  const raw = (visited, captured) => ({
    id: 'test-portal', faction: 'neutral', position: { latitude: 55.75, longitude: 37.62 }, visited, captured,
  });
  // rule → does it mark [unvisited, visited only, captured, not sent, malformed]
  const portals = [raw(false, false), raw(true, false), raw(true, true), raw(undefined, undefined), raw(null, 'false')];
  const rules = {
    unvisited: [true, false, false, false, false],
    uncaptured: [true, true, false, false, false],
    visited: [false, true, true, false, false],
    captured: [false, false, true, false, false],
  };
  for (const [rule, marks] of Object.entries(rules)) {
    assert.ok(ARC_OPTS.some(([key]) => key === rule));
    portals.forEach((p, i) => {
      for (const adapt of [adaptPortal, adaptPortalDetail]) {
        const top = styleFn({ top: rule, bottom: 'none', text: 'none' })(adapt(p));
        assert.deepEqual(top, { top: marks[i] ? TOP_COLOR : null, bot: null, text: '' }, `${rule} #${i}`);
        const bottom = styleFn({ top: 'none', bottom: rule, text: 'none' })(adapt(p));
        assert.deepEqual(bottom, { top: null, bot: marks[i] ? BOT_COLOR : null, text: '' }, `${rule} #${i}`);
      }
    });
    // a server rule: nothing to mark where the map sends no portals
    assert.equal(userMarkFn({ top: rule, bottom: rule }), null);
  }
  assert.equal(adaptPortal(portals[3]).visited, null);
  assert.equal(adaptPortalDetail(portals[4]).captured, null);
});
