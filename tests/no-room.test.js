// Favourites and settings that did not fit the storage: said, once, and kept as soon as there is room
import test from 'node:test';
import assert from 'node:assert/strict';

const disk = new Map();
let full = null; // the error a write of anything longer throws
globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, removeItem: (k) => disk.delete(k), setItem(k, v) { if (full && String(v).length > (disk.get(k) ?? '').length) throw full; disk.set(k, String(v)); } };
const { bus } = await import('../src/state/bus.js');
const { prefs } = await import('../src/state/prefs.js');
const { favorites } = await import('../src/state/favorites.js');
const said = []; bus.on('saveFailed', (what) => said.push(what));
const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' }), stored = () => JSON.parse(disk.get('nitc.fav') ?? '[]').map((f) => f.id);

test('a favourite that did not fit is told of once, stays in the page and is kept when a plan or a track has gone', () => {
  favorites.add({ id: 'a', name: 'А', lat: 1, lng: 1 });
  full = quota;
  favorites.add({ id: 'b', name: 'Б', lat: 1, lng: 1 }); favorites.add({ id: 'c', name: 'В', lat: 1, lng: 1 });
  assert.deepEqual([said, stored(), favorites.list().length], [['favorites'], ['a'], 3]);
  bus.emit('gpsTracksChanged'); assert.deepEqual([said.length, stored()], [1, ['a']]);
  full = null; bus.emit('plansChanged');
  assert.deepEqual(stored(), ['a', 'b', 'c']);
  full = quota; favorites.add({ id: 'd', name: 'Г', lat: 1, lng: 1 });
  assert.equal(said.length, 2, 'the next time it is news again');
  full = null; bus.emit('gpsTracksChanged'); said.length = 0;
});

test('the settings too; a storage that is forbidden is no lack of room', () => {
  full = quota; prefs.set({ view: { center: [55.75, 37.6], zoom: 15 } });
  assert.deepEqual([said, disk.has('nitc.prefs')], [['prefs'], false]);
  full = null; bus.emit('plansChanged');
  assert.equal(JSON.parse(disk.get('nitc.prefs')).view.zoom, 15);
  said.length = 0; full = Object.assign(new Error('no'), { name: 'SecurityError' });
  prefs.set({ view: { center: [55.75, 37.6], zoom: 15.25 } }); favorites.add({ id: 'e', name: 'Д', lat: 1, lng: 1 });
  assert.deepEqual(said, []);
});
