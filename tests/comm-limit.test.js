// The limit is one for all that the page asks: a refusal of the COMM panel holds the watching and the planning too
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { app, server, wait } from './fixtures/sky-app.js';
import { planPause } from '../src/api/budget.js';

test('a refusal of the COMM panel for the limit is told to the pause of the requests', async () => {
  // the pictures of the medals are put in by the build
  register('data:text/javascript,' + encodeURIComponent(`export const load = async (url, x, next) => { const got = await next(url, x); return url.endsWith('/medal-art.js') ? { ...got, source: String(got.source).replace('import.meta.glob(', '((...no) => ({}))(') } : got; }`));
  globalThis.ResizeObserver = class { observe() {} };
  const { mountComm } = await import('../src/ui/comm.js'), make = document.createElement, bounds = { getWest: () => 37, getSouth: () => 55, getEast: () => 38, getNorth: () => 56 };
  server.fail = (path) => path === 'activity' && 429;
  assert.equal(planPause.canStart(), true);
  mountComm(make('div'), { map: { ...app.map, getBounds: () => bounds, getPane: () => make('div') } }, { add: () => make('button') }); await wait(1000);
  assert.ok(server.log.some((x) => x.path === 'activity'));
  assert.deepEqual([planPause.canStart(), planPause.why()], [false, 'limit']);
});
