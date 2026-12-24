import test from 'node:test';
import assert from 'node:assert/strict';
import { addShapes, CHAIN, chainTap, chainUndo, linksOf } from '../src/plugins/draw-links.js';
import { coordKey } from '../src/game/link-rules.js';

const p = (lat, lng) => ({ lat, lng });
const [A, B, C, D, HUB] = [p(50, 30), p(50, 30.01), p(50.01, 30), p(50.02, 30.02), p(50.03, 30.03)];
const line = (latLngs) => ({ type: 'polyline', color: '#ff0000', latLngs });

// the pen as draw-pen.js leads it: taps draw, undo goes back through the edits
function pen(shapes = []) {
  const t = {
    shapes, chain: CHAIN, undone: [],
    tap(...points) {
      for (const at of points) {
        const r = chainTap(t.chain, at, t.shapes);
        t.chain = r.chain;
        if (r.add) { t.undone.push(t.shapes); t.shapes = addShapes(t.shapes, [line(r.add)]); }
      }
      return t;
    },
    undo() {
      const r = chainUndo(t.chain, t.shapes);
      t.chain = r.chain;
      if (r.undo) t.shapes = t.undone.pop() ?? t.shapes;
      return t;
    },
    links: () => t.shapes.map((s) => s.latLngs.map(coordKey).join('>')),
  };
  return t;
}
const path = (...pairs) => pairs.map(([a, b]) => coordKey(a) + '>' + coordKey(b));

test('N+1 taps draw N links, each a line and an undo step of its own', () => {
  const t = pen().tap(A, B, C, D);
  assert.deepEqual(t.links(), path([A, B], [B, C], [C, D]));
  assert.equal(t.undone.length, 3);
  assert.deepEqual(t.chain, { last: D, made: 3 });
});

test('a fan through the hub: the way back draws no second link', () => {
  const t = pen().tap(HUB, A, HUB, B, HUB, C);
  assert.deepEqual(t.links(), path([HUB, A], [HUB, B], [HUB, C]));
  assert.equal(linksOf(t.shapes).size, 3);
});

test('the last portal again ends the chain; the next tap starts another', () => {
  const t = pen().tap(A, B, B);
  assert.deepEqual(t.chain, CHAIN);
  assert.deepEqual(t.tap(C).links(), path([A, B]));
  assert.deepEqual(t.tap(D).links(), path([A, B], [C, D]));
});

test('undo: the last link of the chain goes, the chain goes on from its first end', () => {
  const t = pen().tap(A, B, C).undo();
  assert.deepEqual([t.links(), t.chain], [path([A, B]), { last: B, made: 1 }]);
  assert.deepEqual(t.tap(D).links(), path([A, B], [B, D]));
});

test('undo after a link passed over: the last one drawn goes, back to where it began', () => {
  const t = pen().tap(HUB, A, HUB).undo();
  assert.deepEqual([t.links(), t.chain], [[], { last: HUB, made: 0 }]);
  const old = pen([line([A, B])]).tap(C, A, B).undo(); // A–B was there before the chain
  assert.deepEqual([old.links(), old.chain], [path([A, B]), { last: C, made: 0 }]);
});

test('undo with the first point only: the point goes, the drawing stays', () => {
  const t = pen([line([A, B])]).tap(C).undo();
  assert.deepEqual([t.links(), t.chain], [path([A, B]), CHAIN]);
  // the same after a link passed over from it
  const old = pen([line([A, B])]).tap(A, B).undo();
  assert.deepEqual([old.links(), old.chain], [path([A, B]), CHAIN]);
});

test('undo of an ended chain takes back the last edit and does not revive it', () => {
  const t = pen().tap(A, B, C, C).undo();
  assert.deepEqual([t.links(), t.chain], [path([A, B]), CHAIN]);
});

test('a point settled onto a portal between a link and its undo: the chain goes on from the portal', () => {
  const t = pen().tap(A, B, C), portal = p(50.00004, 30.01003);
  // B had no portal of its own; now it has moved in both lines and in what undo keeps
  const settle = (shapes) => shapes.map((s) => ({ ...s, latLngs: s.latLngs.map((q) => (coordKey(q) === coordKey(B) ? portal : q)) }));
  t.shapes = settle(t.shapes); t.undone = t.undone.map(settle);
  t.undo();
  assert.deepEqual(t.chain, { last: portal, made: 1 });
  assert.deepEqual(t.tap(D).links(), path([A, portal], [portal, D]));
});
