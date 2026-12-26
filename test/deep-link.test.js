import assert from 'node:assert/strict';
import test from 'node:test';
import { bus } from '../src/state/bus.js';
import { openDeepLink, focusResolvedPortal, portalHash, tidyPath } from '../src/ui/deep-link.js';

const id = 'fda12da4-96c6-4ca6-ab2b-47e61877bfea';
const origin = 'https://example.test';
const opened = [];
const agents = [];
bus.on('openPortal', (event) => opened.push(event));
bus.on('openAgent', (event) => agents.push(event));

function setup(t, hash, zoom = 12, pathname = '/nitc/') {
  opened.length = 0;
  agents.length = 0;
  const moves = [], pins = [], replaced = [];
  for (const [key, value] of Object.entries({
    location: {
      hash, pathname, search: '?test=1',
      get href() { return origin + this.pathname + this.search + this.hash; },
    },
    history: { state: null, replaceState(...args) { replaced.push(args); } },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const engine = {
    map: {
      getZoom: () => zoom,
      setView(...args) { moves.push(args); },
      panBy() { assert.fail('Deep-link routing must not pan the map itself'); },
    },
  };
  const pin = { show(...args) { pins.push(args); } };
  return { engine, pin, moves, pins, replaced };
}

test('opens agent links by nickname once per visit, without moving the map', (t) => {
  const c = setup(t, '#agent=ExampleAgent');
  assert.equal(openDeepLink(c.engine, c.pin), true);
  assert.deepEqual(c.replaced, [[null, '', origin + '/nitc/?test=1']]);
  for (const hash of ['#agent=%D0%AF%20+%23%26p=1', '#agent=ExampleAgent']) {
    location.hash = hash;
    assert.equal(openDeepLink(c.engine, c.pin), true);
  }
  assert.deepEqual(agents, [{ nick: 'ExampleAgent' }, { nick: 'Я +#&p=1' }, { nick: 'ExampleAgent' }]);
  assert.deepEqual(opened, []);
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.pins, []);
});

test('rejects malformed agent links and counts the nickname limit in Unicode characters', (t) => {
  const nick = '🚲'.repeat(80);
  const c = setup(t, '#agent=' + encodeURIComponent(nick));
  assert.equal(openDeepLink(c.engine, c.pin), true);
  for (const value of ['', '%20', '%', '%FF', '..', 'a%2Fb', 'a%00b', 'a&p=other', encodeURIComponent(nick + 'x')]) {
    location.hash = '#agent=' + value;
    assert.equal(openDeepLink(c.engine, c.pin), false, value);
  }
  assert.deepEqual(agents, [{ nick }]);
  assert.deepEqual(opened, []);
});

test('starts a GUID-only link without guessing coordinates before the card loads', (t) => {
  const c = setup(t, `#p=${id}`);
  assert.equal(openDeepLink(c.engine, c.pin), true);
  assert.deepEqual(opened, [{ portal: { id } }]);
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.pins, []);
  assert.deepEqual(c.replaced, [[null, '', origin + '/nitc/?test=1']]);
});

test('shared portal hashes contain only the ID, without coordinates', (t) => {
  const hash = portalHash(id);
  assert.equal(hash, `#p=${id}`);
  const c = setup(t, hash);
  assert.equal(openDeepLink(c.engine, c.pin), true);
  assert.deepEqual(opened, [{ portal: { id } }]);
  assert.deepEqual(c.moves, []);
});

test('shared portal hashes URL-encode the ID and round-trip without extra parameters', (t) => {
  const target = 'portal/+,#&%?';
  const hash = portalHash(target);
  assert.equal(hash, '#p=portal%2F%2B%2C%23%26%25%3F');
  const c = setup(t, hash);
  assert.equal(openDeepLink(c.engine, c.pin), true);
  assert.deepEqual(opened, [{ portal: { id: target } }]);
  assert.deepEqual(c.moves, []);
});

test('after the page has loaded itself anew the card opens and the map stays', (t) => {
  const c = setup(t, `#p=${id}`);
  assert.equal(openDeepLink(c.engine, c.pin, { still: true }), true);
  assert.equal(focusResolvedPortal(c.engine.map, opened[0].portal, { id, lat: 55.75, lng: 37.62 }), true);
  assert.deepEqual(c.moves, []);
});

test('moves to the portal coordinates returned by the GUID-only card request', (t) => {
  const c = setup(t, `#p=${id}`);
  openDeepLink(c.engine, c.pin);
  const requested = opened[0].portal;
  const detail = { id, name: 'Fetched portal', lat: 55.75, lng: 37.62 };
  assert.equal(focusResolvedPortal(c.engine.map, requested, detail), true);
  assert.deepEqual(c.moves, [[[55.75, 37.62], 17]]);
  assert.deepEqual(c.pins, []);
});

test('keeps a closer zoom when resolving a portal by GUID', (t) => {
  const c = setup(t, `#p=${id}`, 19);
  assert.equal(focusResolvedPortal(c.engine.map, { id }, { id, lat: 55.75, lng: 37.62 }), true);
  assert.deepEqual(c.moves, [[[55.75, 37.62], 19]]);
});

test('does not move again when the initial portal already had coordinates', (t) => {
  const c = setup(t, '');
  const requested = { id, lat: 55.75, lng: 37.62 };
  assert.equal(focusResolvedPortal(c.engine.map, requested, { ...requested, lat: 55.76 }), false);
  assert.deepEqual(c.moves, []);
});

test('does not move to missing or invalid coordinates in a fetched card', (t) => {
  const c = setup(t, '');
  for (const detail of [
    null, {}, { lat: null, lng: 37 }, { lat: 55, lng: undefined },
    { lat: NaN, lng: 37 }, { lat: 55, lng: Infinity }, { lat: '55', lng: 37 },
    { lat: 91, lng: 37 }, { lat: -91, lng: 37 }, { lat: 55, lng: 181 }, { lat: 55, lng: -181 },
  ]) {
    assert.equal(focusResolvedPortal(c.engine.map, { id }, detail), false);
  }
  assert.deepEqual(c.moves, []);
});

test('handles successive ID-only links, including a repeat of the same portal', (t) => {
  const c = setup(t, `#p=${id}`);
  for (const target of [id, '00000000-0000-4000-8000-000000000001', id]) {
    location.hash = `#p=${target}`;
    assert.equal(openDeepLink(c.engine, c.pin), true);
  }
  assert.deepEqual(opened.map((event) => event.portal.id), [id, '00000000-0000-4000-8000-000000000001', id]);
  assert.deepEqual(c.moves, []);
});

test('preserves the existing portal link with coordinates and map navigation', (t) => {
  const c = setup(t, `#p=${id},55.75,37.62`, 19);
  assert.equal(openDeepLink(c.engine, c.pin), true);
  assert.deepEqual(c.moves, [[[55.75, 37.62], 19]]);
  assert.deepEqual(opened, [{ portal: { id, lat: 55.75, lng: 37.62, name: '' } }]);
});

test('preserves coordinate pins and their zoom limit', (t) => {
  const c = setup(t, '#ll=55.75,37.62&z=99');
  assert.equal(openDeepLink(c.engine, c.pin), true);
  assert.deepEqual(c.moves, [[[55.75, 37.62], 21]]);
  assert.deepEqual(c.pins, [[55.75, 37.62]]);
  assert.deepEqual(c.replaced, []);
  assert.deepEqual(opened, []);
});

test('coordinate pins keep the current zoom when z is omitted', (t) => {
  const c = setup(t, '#ll=55.75,37.62', 16);
  assert.equal(openDeepLink(c.engine, c.pin), true);
  assert.deepEqual(c.moves, [[[55.75, 37.62], 16]]);
  assert.deepEqual(c.pins, [[55.75, 37.62]]);
  assert.deepEqual(c.replaced, []);
  assert.deepEqual(opened, []);
});

test('ignores malformed links without moving the map or opening a card', (t) => {
  const c = setup(t, '');
  for (const hash of ['', '#p=', '#p=%', '#p=id,55', '#p=id,55,NaN', '#p=id,55,37bad', '#ll=99,37']) {
    location.hash = hash;
    assert.equal(openDeepLink(c.engine, c.pin), false, hash);
  }
  assert.deepEqual(c.moves, []);
  assert.deepEqual(c.pins, []);
  assert.deepEqual(opened, []);
});

test('a doubled slash in the path keeps the address on the same site', (t) => {
  const c = setup(t, `#p=${id}`, 12, '//nitc/');
  tidyPath();
  assert.deepEqual(c.replaced, [[null, '', '/nitc/?test=1#p=' + id]]);
  c.replaced.length = 0;
  assert.equal(openDeepLink(c.engine, c.pin), true);
  assert.deepEqual(c.replaced, [[null, '', origin + '//nitc/?test=1']]);
});
