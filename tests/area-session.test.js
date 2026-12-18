import test from 'node:test';
import assert from 'node:assert/strict';
import { areaButtons, areaCanRefine, areaCovered, areaCoverageIssue, clearAreaDraft, loadAreaDraft, normalizeArea, saveAreaDraft, shouldFitArea } from '../src/plugins/area-session.js';

import { planArea } from '../src/plugins/area-planner.js';

const ring = [{ lat: 47, lng: 39 }, { lat: 47.03, lng: 39 }, { lat: 47, lng: 39.03 }];
const area = { ring, mode: 'fields', capture: true, start: '2' };

test('a saved contour retains its mode and choices without sharing vertex references', () => {
  const values = new Map();
  globalThis.localStorage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  assert.equal(saveAreaDraft(area), true);
  const loaded = loadAreaDraft();
  assert.deepEqual(loaded, area);
  loaded.ring[0].lat = 46;
  assert.deepEqual(loadAreaDraft(), area);
  assert.equal(saveAreaDraft({ ring: [ring[0], ring[1], ring[0]] }), false);
  assert.deepEqual(loadAreaDraft(), area);
  values.set('nitc.area.draft', '{');
  assert.equal(loadAreaDraft(), null);
  delete globalThis.localStorage;
});

test('editing or recalculating a saved plan leaves the independent draft untouched', () => {
  const values = new Map();
  globalThis.localStorage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  try {
    const savedPlan = { ...area, ring: ring.map((point) => ({ ...point, lat: point.lat - 1 })), start: 'other' };
    assert.equal(saveAreaDraft(savedPlan, { fromSavedPlan: true }), false);
    assert.equal(loadAreaDraft(), null);
    assert.equal(saveAreaDraft(area), true);
    assert.equal(saveAreaDraft(savedPlan, { fromSavedPlan: true }), false);
    assert.deepEqual(loadAreaDraft(), area);
    assert.equal(saveAreaDraft(savedPlan), true);
    assert.deepEqual(loadAreaDraft(), savedPlan);
  } finally {
    delete globalThis.localStorage;
  }
});

test('explicit reset clears the draft but not a stored plan or a draft behind saved-plan editing', () => {
  const values = new Map([['nitc.plans', 'saved plans']]);
  globalThis.localStorage = {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  try {
    assert.equal(saveAreaDraft(area), true);
    assert.equal(clearAreaDraft({ fromSavedPlan: true }), false);
    assert.deepEqual(loadAreaDraft(), area);
    assert.equal(clearAreaDraft(), true);
    assert.equal(loadAreaDraft(), null);
    assert.equal(values.get('nitc.plans'), 'saved plans');
  } finally {
    delete globalThis.localStorage;
  }
});

test('rejects invalid contours and ignores untrusted settings instead of restoring them', () => {
  assert.equal(normalizeArea({ ring: [...ring, { lat: 90, lng: 39 }] }), null);
  assert.equal(normalizeArea({ ring: Array(41).fill(ring[0]) }), null);
  assert.deepEqual(normalizeArea({ ring, mode: 'unknown', capture: 'true', start: 5 }),
    { ring, mode: 'layers', capture: false, start: '' });
});

test('rejects incomplete or truncated map snapshots even when the bounds cover the contour', () => {
  const bbox = { s: 46.9, n: 47.1, w: 38.9, e: 39.1 };
  assert.equal(areaCovered(ring, { bbox }), true);
  assert.equal(areaCovered(ring, {}), false);
  assert.equal(areaCovered(ring, { bbox: { ...bbox, n: 47.01 } }), false);
  for (const type of ['portals','links','fields']) {
    assert.equal(areaCovered(ring, { bbox, truncated: { [type]: true } }), false);
  }
  assert.equal(areaCovered(ring, { bbox, portalsOmitted: true }), false);
  assert.equal(areaCovered(ring, { bbox, lod: { has_portals: false } }), false);
  assert.equal(areaCovered(ring, { bbox, lod: { min_link_length_m: 10 } }), false);
});

test('distinguishes wide-area map limits from unloaded or off-screen contours', () => {
  const bbox = { s: 46.9, n: 47.1, w: 38.9, e: 39.1 };
  assert.equal(areaCoverageIssue(ring, null), 'unloaded');
  assert.equal(areaCoverageIssue(ring, { bbox: { ...bbox, n: 47.01 } }), 'bounds');
  assert.equal(areaCoverageIssue(ring, { bbox, lod: { has_portals: false } }), 'detail');
  assert.equal(areaCoverageIssue(ring, { bbox, lod: { min_link_length_m: 10 } }), 'detail');
  assert.equal(areaCoverageIssue(ring, { bbox, truncated: { links: true } }), 'truncated');
  assert.equal(areaCoverageIssue(ring, { bbox }), null);
});

test('saved plans show area actions while legacy plans offer only safe recovery', () => {
  const actions = (html) => Array.from(html.matchAll(/data-area-action="([^"]+)"/g), (match) => match[1]);
  assert.deepEqual(actions(areaButtons(area, null)), ['fit', 'edit', 'recalculate']);
  assert.deepEqual(actions(areaButtons(null, area)), ['create', 'restore']);
  assert.deepEqual(actions(areaButtons(null, null)), ['create']);
});

test('opening a contour fits distant and partially visible drafts, not an already visible or empty one', () => {
  const bounds = { contains: ({ lat, lng }) => lat >= 46.9 && lat <= 47.1 && lng >= 38.9 && lng <= 39.1 };
  const distant = ring.map((p) => ({ ...p, lng: p.lng + 2 }));
  const partial = [...ring.slice(0, 2), distant[2]];
  assert.equal(shouldFitArea([], bounds), false);
  assert.equal(shouldFitArea(ring, bounds), false);
  assert.equal(shouldFitArea(partial, bounds), true);
  assert.equal(shouldFitArea(distant, bounds), true);
  assert.equal(shouldFitArea(distant, bounds, { recalculate: true }), false);
});

test('field refinement runs even when the first sketch already uses every portal', () => {
  let seed = 412;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const portals = Array.from({ length: 120 }, (_, i) => ({
    id: String(i), lat: 47 + rand() * .03, lng: 39 + rand() * .03, faction: 'neutral',
  }));
  const ring = [{ lat: 47, lng: 39 }, { lat: 47, lng: 39.03 },
    { lat: 47.03, lng: 39.03 }, { lat: 47.03, lng: 39 }];
  const data = { portals, links: [], fields: [] };
  const baseline = planArea(ring, data, { mode: 'fields' });
  assert.equal(baseline.used, baseline.total);
  assert.equal(new Set(baseline.candidates[0].flatMap((f) => f.points.map((p) => p.id))).size, baseline.total);
  assert.equal(areaCanRefine(baseline), true);
  const deep = planArea(ring, data, { mode: 'fields', deep: true, baseline, allFirst: true, deepBudget: 6000 });
  assert.ok(deep.candidates[0]?.length > baseline.candidates[0].length);
  const small = { ...data, portals: portals.slice(0, 12) };
  const layers = planArea(ring, small, { mode: 'layers' });
  assert.equal(layers.used, layers.total);
  assert.equal(layers.linkSearchLimited, undefined);
  assert.equal(areaCanRefine(layers), false);
  assert.equal(areaCanRefine(planArea(ring, small, { mode: 'fields' })), false);
  assert.equal(areaCanRefine({ used: 60, total: 100 }), true);
  assert.equal(areaCanRefine({ used: 0, total: 100, error: 'invalid' }), false);
});

test('star draft round-trips its anchor independently of the route start', () => {
  const ring = [{lat:0,lng:0},{lat:0,lng:.01},{lat:.01,lng:0}];
  assert.deepEqual(normalizeArea({ring,mode:'star',anchor:'hub',start:'first'}),
    {ring,mode:'star',anchor:'hub',start:'first',capture:false});
  assert.equal(normalizeArea({ring,mode:'fields',anchor:'hub'}).anchor, undefined);
});
