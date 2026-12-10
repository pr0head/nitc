import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capturePreview, hasCaptureTargets, linkBlockText } from '../src/plugins/capture-preview.js';
import { orderSteps } from '../src/plugins/draw-linkorder.js';

const portal = (id, lat, lng, faction = 'res') => ({ id, key: id, name: id, lat, lng, faction });
const a = portal('A', 0, 0), b = portal('B', 0, 0.02), c = portal('C', 0.02, 0.01);
const d = portal('D', 0.004, 0.010, 'enl'), e = portal('E', 0.004, 0.011, 'enl');
const edge = { id: 'D|E', from: d, to: e, step: 1, len: 20 };
const plan = { portals: [d, e], links: [edge], fieldList: [], capture: [a] };
const snapshot = {
  bbox: { s: -1, w: -1, n: 1, e: 1 },
  portals: [a, b, c, d, e], links: [],
  fields: [{ v: [a, b, c], faction: 'res' }],
};

test('preparation simulates only the geometry lost after verified planned captures', () => {
  const live = orderSteps(plan, snapshot);
  const hypothetical = capturePreview(plan, snapshot, 'enl');
  assert.equal(hypothetical.targets[0].status, 'pending');
  assert.deepEqual(live.steps[0].bad, { by: null });
  assert.equal(hypothetical.order.steps[0].bad, null);
  assert.equal(snapshot.fields.length, 1);
  assert.deepEqual(orderSteps(plan, snapshot).steps[0].bad, { by: null });
});

test('unrelated cover and same-faction geometry stay in the preparation preview', () => {
  const other = { v: [portal('X', 0, -0.02), portal('Y', 0, 0.04), portal('Z', 0.03, 0.01)], faction: 'enl' };
  const altered = { ...snapshot, fields: [...snapshot.fields, other] };
  assert.deepEqual(capturePreview(plan, altered, 'enl').order.steps[0].bad, { by: null });
});

test('offscreen, unknown-team, or truncated snapshots never yield an after-capture route', () => {
  const missing = { ...snapshot, portals: [b, c, d, e] };
  assert.equal(capturePreview(plan, missing, 'enl').targets[0].status, 'unknown');
  assert.equal(capturePreview(plan, missing, 'enl').order, null);
  assert.equal(capturePreview(plan, snapshot, undefined).order, null);
  assert.equal(capturePreview(plan, { ...snapshot, truncated: { fields: true } }, 'enl').order, null);
  assert.equal(capturePreview({ ...plan, capture: [] }, snapshot, 'enl'), null);
});

test('already-owned capture targets do not remove real geometry', () => {
  const controlled = { ...snapshot, portals: [{ ...a, faction: 'enl' }, b, c, d, e] };
  const preview = capturePreview(plan, controlled, 'enl');
  assert.equal(preview.targets[0].status, 'owned');
  assert.equal(preview.order, null);
});

test('capture reminders require known pending targets while plan caveats also include unknowns', () => {
  const cases = [
    [capturePreview({ ...plan, capture: [] }, snapshot, 'enl'), false, false],
    [capturePreview(plan, snapshot, 'res'), false, false],
    [capturePreview(plan, { ...snapshot, portals: [b, c, d, e] }, 'enl'), false, true],
    [capturePreview(plan, snapshot, undefined), false, true],
    [capturePreview(plan, snapshot, 'enl'), true, true],
  ];
  for (const [preparation, reminder, caveat] of cases) {
    assert.equal(hasCaptureTargets(preparation, 'pending'), reminder);
    assert.equal(hasCaptureTargets(preparation, 'pending', 'unknown'), caveat);
  }
});

test('names existing fields without a null step number', () => {
  assert.equal(linkBlockText({ by: null }), 'Портал уже под полем');
  assert.match(linkBlockText({ by: 3 }), /3/);
  assert.equal(linkBlockText(null), '');
});
