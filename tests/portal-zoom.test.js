// How close the map comes to a portal the player goes to by its name, and that every way to one keeps to it
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { bus } from '../src/state/bus.js';
import { closeZoom, learnPlaces, portalZoom } from '../src/map/portal-zoom.js';

const P = { lat: 55, lng: 37 }, off = (north, east = 0) => ({ lat: 55 + north / 111195, lng: 37 + east / (111195 * Math.cos((55 * Math.PI) / 180)) });
const mapAt = (zoom) => ({ getZoom: () => zoom });

test('17; one closer where the next portal stands close by; the portal itself is no neighbour', () => {
  assert.equal(closeZoom(P, []), 17);
  assert.equal(closeZoom(P, [P, off(300), off(0, -200)]), 17);
  assert.equal(closeZoom(P, [P, off(300), off(0, 40)]), 18);
  assert.equal(closeZoom(P, [off(-40)]), 18);
});

test('never farther out than the map is; the neighbours are known from the loads, with the map zoomed out too', () => {
  assert.deepEqual([12, 14, 17, 17.5, 19].map((z) => portalZoom(mapAt(z), P)), [17, 17, 17, 17.5, 19]);
  bus.emit('mapData', { portals: [P, off(30)] });
  bus.emit('mapData', { portals: [] });
  assert.deepEqual([14, 18, 20].map((z) => portalZoom(mapAt(z), P)), [18, 18, 20]);
  const Q = { lat: 10, lng: 10 };
  assert.equal(portalZoom(mapAt(14), Q), 17);
  learnPlaces([{ lat: 10.0002, lng: 10 }]);
  assert.equal(portalZoom(mapAt(14), Q), 18);
});

test('no place has a zoom of its own for a portal', () => {
  const src = new URL('../src/', import.meta.url), wrong = [];
  for (const dir of ['ui/', 'plugins/']) {
    for (const name of readdirSync(new URL(dir, src)).filter((n) => n.endsWith('.js'))) {
      const text = readFileSync(new URL(dir + name, src), 'utf8');
      // where the portal's card is opened right after the map has moved
      for (const [move] of text.matchAll(/setView\([^;]*;(?=[^;]*\n?[^;]*emit\('openPortal')/g)) if (!move.includes('portalZoom(')) wrong.push(`${name}: ${move}`);
    }
  }
  assert.deepEqual(wrong, []);
});
