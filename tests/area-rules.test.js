import test from 'node:test';
import assert from 'node:assert/strict';
import { areaRestrictions, reusableAreaEdges } from '../src/plugins/area-rules.js';
import { linkKey } from '../src/game/link-rules.js';

const p = (lat, lng) => ({ lat, lng });

test('an existing field blocks outgoing but not incoming to a covered portal', () => {
  const field = [p(0, 0), p(0, 0.01), p(0.01, 0.005)], inner = p(0.003, 0.005);
  const allowed = areaRestrictions({ fields: [{ v: field }] }, 8);
  assert.equal(allowed([{ from: inner, to: field[0] }]), false);
  assert.equal(allowed([{ from: field[0], to: inner }]), true);
});

test('existing links consume slots, cannot be thrown twice and block crossing', () => {
  const a = p(0, 0), b = p(0.01, 0.01), c = p(0, 0.01), d = p(0.01, 0), e = p(0.02, 0), data = { links: [{ a, b }] };
  assert.equal(areaRestrictions(data, 1)([{ from: a, to: e }]), false);
  assert.equal(areaRestrictions(data, 8)([{ from: b, to: a }]), false);
  assert.equal(areaRestrictions(data, 8)([{ from: c, to: d }]), false);
  assert.equal(areaRestrictions(data, 8)([{ from: e, to: a }]), true);
});

test('ready sides are the links and the sides of the fields of one\'s own', () => {
  const [a, b, c, d] = [p(0, 0), p(0, 0.01), p(0.01, 0.005), p(0.02, 0)];
  const edges = reusableAreaEdges({ links: [{ a, b: d, faction: 'res' }, { a: b, b: d, faction: 'enl' }, { a: c, b: d }], fields: [{ v: [a, b, c], faction: 'res' }] }, 'res');
  assert.deepEqual([...edges].sort(), [[a, d], [a, b], [b, c], [c, a]].map((e) => linkKey(...e)).sort());
});
