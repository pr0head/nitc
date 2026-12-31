// The line of the linking about a new photo of the step's portal: when it is there, and what its mark does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from './fixtures/storage.js';
import { createPhotoMarks, PHOTOS_MOST } from '../src/state/photo-marks.js';
import { createSight } from '../src/plugins/plan-sight.js';
import { coordKey } from '../src/game/link-rules.js';
import { photoHtml } from '../src/plugins/run-html.js';

const KEY = 'nitc.lp.photo';

test('a photo marked as sent is known to another tab, and is taken back', () => {
  const disk = createStorage(), one = createPhotoMarks(disk.openTab()), two = createPhotoMarks(disk.openTab());
  one.set('a', true); two.set('b', true); one.set('a', true);
  assert.deepEqual([disk.json(KEY), one.has('b'), two.has('a'), two.has('c')], [['b', 'a'], true, true, false]);
  two.set('a', false);
  assert.deepEqual([one.has('a'), disk.json(KEY)], [false, ['b']]);
});

test('the oldest marks go, a broken record is none, without room the mark holds in the tab', () => {
  const disk = createStorage(), marks = createPhotoMarks(disk.openTab());
  disk.data.set(KEY, '{"a":1}'); assert.equal(marks.has('a'), false);
  disk.data.set(KEY, '[broken'); assert.equal(marks.has('a'), false);
  for (let i = 0; i <= PHOTOS_MOST; i++) marks.set('p' + i, true);
  assert.deepEqual([disk.json(KEY).length, marks.has('p0'), marks.has('p1')], [PHOTOS_MOST, false, true]);
  disk.setLimit(0); marks.set('new', true);
  assert.deepEqual([marks.has('new'), disk.json(KEY).includes('new')], [true, false]);
  disk.setLimit(Infinity); marks.set('more', true);
  assert.deepEqual(disk.json(KEY).slice(-2), ['new', 'more']);
});

test('whether a portal needs a photo is by the last load that has the portal itself', () => {
  const A = { id: 'a', lat: 55.7, lng: 37.6 }, B = { id: 'b', lat: 55.7, lng: 37.64 }, s = createSight(), wants = () => [A, B].map((p) => s.wantsPhoto(coordKey(p)));
  const load = (observedAt, over) => ({ observedAt, bbox: { w: 37.5, s: 55.6, e: 37.8, n: 55.8 }, lod: { min_link_length_m: 0 }, portals: [], corners: [], links: [], fields: [], ...over });
  const portal = (p, photoRewardAvailable) => ({ ...p, name: 'П', faction: 'res', level: 8, resoCount: 8, photoRewardAvailable });
  s.watch('one', [{ type: 'polyline', latLngs: [A, B] }]);
  assert.deepEqual(wants(), [false, false]);
  s.take(load(10, { portals: [portal(A, true), portal(B, false)] }));
  assert.deepEqual(wants(), [true, false]);
  s.take(load(11, { corners: [{ ...A, faction: 'enl' }] })); // from afar, another's by now
  s.hear([{ kind: 'capture', time: 12, faction: 'res', portals: [A] }]);
  assert.deepEqual(wants(), [true, false]);
  s.take(load(50_000, { portals: [portal(A, false)] }));
  assert.deepEqual(wants(), [false, false]);
});

test('the line says it is up to the player, and its mark is one by hand', () => {
  assert.match(photoHtml('1,2', false), /data-act="photo" data-p="1,2" aria-pressed="false".*Сделать новое фото.*по желанию, \+500 AP/);
  assert.match(photoHtml('1,2', true), /class="lr-do lr-photo hand".*aria-pressed="true".*✓/);
});
