import test from 'node:test';
import assert from 'node:assert/strict';
import { closedFields, coordKey, fieldTest, linkKey, linkRangeM, outgoingLinks } from '../src/game/link-rules.js';
import { fieldsAt } from '../src/map/stack.js';
import { areaRestrictions } from '../src/plugins/area-rules.js';
import { linkWorld } from '../src/plugins/link-world.js';

const p = (key, lat, lng) => ({ key, lat, lng });

test('field coverage follows great-circle edges at high latitude', () => {
  const a = p('A', 70, -10), b = p('B', 70, 10), c = p('C', 72, 0);
  const below = p('below', 70.1, 0), inside = p('inside', 71, 0);
  const data = { fields: [{ v: [a, b, c] }] };
  assert.equal(fieldTest(data.fields[0].v)(below), false);
  assert.equal(areaRestrictions(data)([{ from: below, to: p('D', 70, 0) }]), true);
  assert.equal(areaRestrictions(data)([{ from: inside, to: a }]), false);
  const plan = { portals: [a, b, c, inside, below], links: [] };
  assert.deepEqual([...linkWorld(plan, data).covered], ['inside']);
});

test('coverage handles the antimeridian and does not include the antipodal triangle', () => {
  const ring = [p('A', 0, 179.6), p('B', 0, -179.6), p('C', 1, 180)];
  const inside = p('inside', .3, -180), opposite = p('opposite', -.3, 0), edge = p('edge', 0, 180);
  for (const vertices of [ring, ring.slice().reverse()]) {
    const covers = fieldTest(vertices);
    assert.ok(covers(inside));
    assert.ok(!covers(opposite));
    assert.ok(!covers(edge));
    assert.ok(!covers(vertices[0]));
    assert.equal(fieldsAt([{ v: vertices }], edge).length, 1);
    assert.equal(fieldsAt([{ v: vertices }], opposite).length, 0);
  }
  assert.equal(fieldTest([ring[0], ring[0], ring[1]])(inside), false);
});

test('uses the same coordinate precision and counts a known outgoing link only once', () => {
  const a = p('A', 1.12345671, 2), same = p('other-id', 1.123456714, 2), near = p('near', 1.12345682, 2);
  const b = p('B', 1.2, 2.3);
  assert.equal(coordKey(a), coordKey(same));
  assert.notEqual(coordKey(a), coordKey(near));
  assert.equal(linkKey(a, b), linkKey(b, same));
  assert.equal(outgoingLinks([{ a, b }, { a: same, b }]).get(coordKey(a)).size, 1);
  assert.equal(linkRangeM(8), 655360);
});

test('a throw closes only the largest triangle on each side', () => {
  const a = p('A', 60, .01), b = p('B', 60, .02);
  const field = (apex) => ({ ps: [a, b, apex] });
  const inner = field(p('I', 60.001, .015)), outer = field(p('O', 60.005, .015));
  const other = field(p('Q', 59.999, .015));
  assert.deepEqual(closedFields({ from: a, to: b }, [inner, outer, other]), {
    made: [outer, other], lost: [inner],
  });
});
