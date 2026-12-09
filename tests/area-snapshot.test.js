import test from 'node:test';
import assert from 'node:assert/strict';
import { createCooldown } from '../src/api/retry-after.js';
import { planArea } from '../src/plugins/area-planner.js';
import { createAreaSnapshotLoader, createRouteSnapshot, isCompleteAreaSnapshot } from '../src/plugins/area-snapshot.js';

const bbox = { w: 37.55, s: 55.74, e: 37.653, n: 55.76 };
const ring = [{ lng: bbox.w, lat: bbox.s }, { lng: bbox.e, lat: bbox.s },
  { lng: bbox.e, lat: bbox.n }, { lng: bbox.w, lat: bbox.n }];
const portal = (id, lat, lng) => ({ id, lat, lng, faction: 'res', level: 8, resoCount: 8 });
const a = portal('a', 55.743, 37.553);
const b = portal('b', 55.756, 37.555);
const c = portal('c', 55.750, 37.650);
const exterior1 = portal('e1', 55.738, 37.6);
const exterior2 = portal('e2', 55.762, 37.6);
const crossing = { id: 'outside', a: exterior1, b: exterior2, faction: 'enl' };
const detail = {
  lod: { has_portals: true, min_link_length_m: 0 },
  portals: [a, b, c], corners: [], links: [], fields: [],
};

function fixture(response = detail) {
  let now = 100, viewport = null, fetch = async () => response;
  const calls = [];
  const loader = createAreaSnapshotLoader({
    readViewport: () => viewport,
    now: () => now,
    cooldown: createCooldown(() => now),
    async fetchDetail(b, z, signal) {
      calls.push({ bbox: b, zoom: z, signal });
      const observedAt = now;
      const data = await fetch();
      return data ? { ...data, bbox: b, observedAt } : null;
    },
  });
  return { ...loader, calls, setTime: (t) => { now = t; },
    setViewport: (v) => { viewport = v; }, fetch: (f) => { fetch = f; } };
}

test('6.5 km contour makes one detailed request independent of visible map bounds', async () => {
  const x = fixture();
  x.setViewport({ data: { ...detail, bbox: { ...bbox, e: 37.59 } }, at: 90 });
  const result = await x.load(ring);
  assert.equal(result.status, 'ready');
  assert.deepEqual(x.calls, [{ bbox, zoom: 15, signal: undefined }]);
  assert.ok(planArea(ring, result.data, { mode: 'fields' }).candidates.length > 0);
  assert.equal((await x.load(ring)).data, result.data);
  assert.equal(x.calls.length, 1);
});

test('fresh whole viewport costs no new request; old data is revalidated', async () => {
  const x = fixture();
  const data = { ...detail, bbox };
  x.setViewport({ data, at: 99 });
  assert.equal((await x.load(ring)).data, data);
  assert.equal(x.calls.length, 0);
  x.setTime(20_099);
  assert.notEqual((await x.load(ring)).data, data);
  assert.equal(x.calls.length, 1);
});

test('full response retains blockers with both endpoints outside the contour', async () => {
  const x = fixture({ ...detail, links: [crossing] });
  const result = await x.load(ring);
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.data.links, [crossing]);
  assert.equal(planArea(ring, result.data, { mode: 'fields' }).candidates.length, 0);
});

test('incomplete detail is never usable and invalidates older complete data', async () => {
  for (const flags of [
    { portalsOmitted: true }, { truncated: { links: true } }, { truncated: { fields: true } },
    { truncated: { portals: true } }, { lod: { has_portals: true, min_link_length_m: 50 } },
    { lod: { has_portals: false, min_link_length_m: 0 } }, { lod: null },
  ]) {
    const x = fixture();
    x.setViewport({ data: { ...detail, bbox }, at: 70 });
    assert.equal((await x.load(ring, { refresh: true })).status, 'ready');
    x.setTime(110);
    x.fetch(async () => ({ ...detail, ...flags }));
    assert.equal((await x.load(ring, { refresh: true })).status, 'incomplete');
    assert.equal(x.peek(ring), null);
  }
});

test('retry-after blocks repeat requests but never retries on its own', async () => {
  const x = fixture();
  x.fetch(async () => { throw Object.assign(new Error(), { status: 429, retryAfter: 6 }); });
  assert.deepEqual(await x.load(ring), { status: 'rate', wait: 6_000 });
  assert.deepEqual(await x.load(ring), { status: 'rate', wait: 6_000 });
  assert.equal(x.calls.length, 1);
  x.setTime(6_101);
  x.fetch(async () => detail);
  assert.equal((await x.load(ring)).status, 'ready');
  assert.equal(x.calls.length, 2);
});

test('an aborted request cannot populate the local snapshot or start another fetch', async () => {
  const x = fixture();
  let resolve;
  x.fetch(() => new Promise((done) => { resolve = done; }));
  const c = new AbortController();
  const aborted = x.load(ring, { signal: c.signal });
  c.abort();
  resolve(detail);
  assert.equal((await aborted).status, 'cancelled');
  assert.equal(x.peek(ring), null);
  assert.deepEqual(await x.load(ring, { signal: c.signal }), { status: 'cancelled' });
  assert.equal(x.calls.length, 1);
  x.fetch(async () => detail);
  assert.equal((await x.load(ring)).status, 'ready');
});

test('route coverage rejects a viewport refresh that hides short links or clips the contour', () => {
  const full = { ...detail, bbox };
  assert.equal(isCompleteAreaSnapshot(ring, full), true);
  assert.equal(isCompleteAreaSnapshot(ring, { ...full, lod: { has_portals: true, min_link_length_m: 200 } }), false);
  assert.equal(isCompleteAreaSnapshot(ring, { ...full, bbox: { ...bbox, e: 37.59 } }), false);
  assert.equal(isCompleteAreaSnapshot(ring, { ...full, truncated: { fields: true } }), false);
});

test('calculated result outlives the freshness window until a newer complete snapshot', async () => {
  const x = fixture();
  const data = { ...detail, bbox, observedAt: 99 };
  x.setViewport({ data, at: 99 });
  assert.equal((await x.load(ring)).data, data);
  x.setTime(30_000);
  x.setViewport({ at: 29_999, data: { ...data, lod: { has_portals: false } } });
  assert.equal(x.latest(ring, data), data);
  assert.equal(x.peek(ring), null);
  const refreshed = await x.load(ring);
  assert.equal(x.calls.length, 1);
  assert.equal(x.latest(ring, data), refreshed.data);
});

test('missing map payload is a load failure, not incomplete geographic coverage', async () => {
  const x = fixture(null);
  assert.equal((await x.load(ring)).status, 'failed');
  assert.equal(x.peek(ring), null);
});

test('route reuses the full area across refreshes and edits without sharing it between plans', () => {
  const useSnapshot = createRouteSnapshot();
  const full = { ...detail, bbox, observedAt: 100, links: [crossing] };
  const partial = { ...full, observedAt: 110, links: [], lod: { has_portals: true, min_link_length_m: 200 } };
  assert.equal(useSnapshot('plan-a', { ring }, full), full);
  for (const observed of [partial, partial, { ...full, observedAt: 90, links: [] }]) {
    assert.equal(useSnapshot('plan-a', { ring }, observed), full);
  }
  const newer = { ...full, observedAt: 120, links: [] };
  assert.equal(useSnapshot('plan-a', { ring }, newer), newer);
  assert.equal(useSnapshot('plan-b', { ring }, partial), partial);
  assert.equal(useSnapshot('manual', null, partial), partial);
});
