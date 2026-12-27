import test from 'node:test';
import assert from 'node:assert/strict';
import { addShapes, apexes, basesOf, hasField, hit, linksOf, movePortal, openBases, paintLinks, pickField, removeLinks, restore } from '../src/plugins/draw-links.js';
import { coordKey, linkKey, pointSetKey } from '../src/game/link-rules.js';
import { flip, renumber, unpin } from './fixtures/ground.js';
import { BASE, nested, OUTER, TOPS } from './fixtures/nested.js';

const p = (lat, lng) => ({ lat, lng });
const A = p(50, 30), B = p(50, 30.02), C = p(50.01, 30.01), D = p(50.02, 30.01), E = p(49.99, 30.01), F = p(50.005, 30.04);
const P = { A, B, C, D, E, F };
const nameOf = (key) => Object.keys(P).find((k) => coordKey(P[k]) === key) || key;
const id = (a, b) => linkKey(a, b);
const RED = '#ff0000', BLUE = '#0000ff', GREY = '#888888';
const CAPTURE = [{ id: 'a1', name: 'Музей', ...B }];
const tri = (a, b, c, nitc, color = RED) => ({ type: 'polygon', color, latLngs: [a, b, c], ...(nitc ? { nitc } : {}) });
const line = (a, b, nitc, color = RED) => ({ type: 'polyline', color, latLngs: [a, b], ...(nitc ? { nitc } : {}) });
const nitcOf = (dir, step, seq, live, ink) => ({ dir, step, seq, live, ink });
// what each link has, by its ends: {'AB': [from, step, seq, live, colour]}
const told = (shapes) => Object.fromEntries([...linksOf(shapes).values()].map((e) => {
  const ends = [e.a, e.b].map((x) => nameOf(coordKey(x))).sort().join('');
  return [ends, [e.from && nameOf(e.from), e.step, e.seq, e.live, e.color]];
}).sort(([x], [y]) => (x < y ? -1 : 1)));
const kinds = (shapes) => shapes.map((s) => (s.type === 'polygon' ? '*' : '-') + s.latLngs.map((x) => nameOf(coordKey(x))).join('')).sort();
const captured = (shapes) => shapes.map((s) => s.nitc?.capture?.length || 0);
// every side of a link has to say the same
function agree(shapes) {
  for (const s of shapes) for (const [ends, own] of Object.entries(told([s]))) assert.deepEqual(own, told(shapes)[ends], ends);
}
// before the edit and right after it, as the undo keeps them
const entry = (model, after, moved) => structuredClone({ model, after, moved });

// a triangle with every field, the shape the plan starts with
const full = () => tri(A, B, C, { ...nitcOf([1, 0, null], [2, 1, 3], [2, 1, 3], [true, null, null], [null, BLUE, null]), capture: CAPTURE });

test('Л1 a side goes: the triangle falls into two lines with all the fields', () => {
  const got = removeLinks([full(), line(C, D)], new Set([id(B, C)]));
  assert.deepEqual(kinds(got), ['-AB', '-CA', '-CD']);
  assert.deepEqual(told(got), { AB: ['A', 2, 2, true, RED], AC: [null, 3, 3, null, RED], CD: [null, null, null, null, RED] });
  assert.deepEqual(captured(got), [1, 0, 0]);
  const other = removeLinks([full()], new Set([id(A, B)]));
  assert.deepEqual(told(other), { AC: [null, 3, 3, null, RED], BC: ['C', 1, 1, null, BLUE] });
  assert.equal(other.find((s) => told([s]).BC).color, BLUE);
});

test('Л2 the fields survive on a copy of the side that had none', () => {
  const got = removeLinks([full(), tri(A, B, D)], new Set([id(B, C)]));
  assert.deepEqual(kinds(got), ['*ABD', '-CA']);
  assert.deepEqual(told(got).AB, ['A', 2, 2, true, RED]);
  assert.deepEqual(captured(got), [1, 0]);
  agree(got);
});

test('Л3 a shared side takes every field on it apart, no line comes twice', () => {
  const got = removeLinks([tri(A, B, C), tri(A, B, D), tri(A, C, D), line(A, C)], new Set([id(A, B)]));
  assert.deepEqual(kinds(got), ['*ACD', '-AC', '-BC', '-BD']);
  assert.deepEqual(kinds(removeLinks([tri(A, B, C), tri(A, B, D), tri(B, C, E)], new Set([id(A, B)]))), ['*BCE', '-BD', '-CA', '-DA']);
  assert.deepEqual(kinds(removeLinks([tri(A, B, C), tri(B, C, A)], new Set([id(A, B)]))), ['-BC', '-CA']);
  assert.deepEqual(removeLinks([line(A, B)], new Set([id(A, B)])), []);
});

test('Л4 a portal carried to a free one takes its links along, thrown from the new place', () => {
  // A sorts before the others, F after: the direction must not follow the order of the keys
  const shapes = [tri(A, B, C, { ...nitcOf([1, null, 0], [1, 2, 3], [1, 2, 3], [null, null, true], [BLUE, null, null]), capture: CAPTURE }), line(A, D, { dir: [0] })];
  const got = movePortal(shapes, coordKey(A), F);
  assert.deepEqual(told(got), { BC: [null, 2, 2, null, RED], BF: ['F', 1, 1, null, BLUE], CF: ['F', 3, 3, true, RED], DF: ['D', null, null, null, RED] });
  assert.deepEqual(captured(got), [1, 0]);
});

test('Л5 a portal carried onto one of the plan: links and fields merge', () => {
  // onto its neighbour: the triangle folds, the shift of the sides moves no field to another link
  const fold = movePortal([tri(A, B, C, nitcOf([1, 0, 1], [1, 2, 3], [1, 2, 3], [null, null, true], [null, BLUE, null]))], coordKey(B), A);
  assert.deepEqual(kinds(fold), ['-AC']);
  assert.deepEqual(told(fold), { AC: ['C', 2, 2, true, RED] }); // B–C comes first, C–A was drawn last
  // onto another: two fields over one base become one
  const same = movePortal([tri(A, B, C, { dir: [null, 1, null], step: [null, 4, null] }, BLUE), tri(A, B, D, { dir: [1, 0, null], step: [1, 5, null] })], coordKey(D), C);
  assert.deepEqual(kinds(same), ['*ABC']);
  assert.deepEqual(told(same), { AB: ['A', 1, null, null, RED], AC: [null, null, null, null, RED], BC: ['B', 4, null, null, RED] });
  // the same with the field that stays drawn later
  assert.deepEqual(kinds(movePortal([tri(A, B, D), tri(A, B, C)], coordKey(D), C)), ['*ABC']);
  // the direction of either is the direction of both
  for (const model of [[line(A, C), line(A, D, { dir: [0] })], [line(A, D, { dir: [0] }), line(A, C)]]) {
    assert.deepEqual(told(movePortal(model, coordKey(D), C)).AC[0], 'C');
  }
  // a line on a side of the field is that link
  assert.deepEqual(kinds(movePortal([line(A, D), tri(A, B, C)], coordKey(D), C)), ['*ABC']);
  // a quadrilateral folds over its diagonal
  const four = { type: 'polygon', color: RED, latLngs: [A, E, B, C], nitc: { step: [1, 2, 3, 4] } };
  const flat = movePortal([four], coordKey(C), E);
  assert.deepEqual(told(flat), { AE: [null, 1, null, null, RED], BE: [null, 2, null, null, RED] });
  assert.deepEqual(kinds(flat), ['-AE', '-EB']);
});

test('Л6 a new triangle over a link: the link stays what it was', () => {
  const got = addShapes([line(A, B, { ...nitcOf([1], [2], [3], [true]), capture: CAPTURE })], [tri(A, B, C, undefined, BLUE)]);
  assert.deepEqual(told(got), { AB: ['A', 2, 3, true, RED], AC: [null, null, null, null, BLUE], BC: [null, null, null, null, BLUE] });
  assert.equal(got[1].color, BLUE); // its fill
  assert.deepEqual(captured(got), [1, 0]);
  agree(got);
});

test('Л7 a matryoshka in place of the outer field: the base keeps its fields', () => {
  const outer = full();
  const got = addShapes([outer], [tri(A, B, E, undefined, RED), tri(A, B, D, undefined, RED)], { drop: outer });
  assert.deepEqual(kinds(got), ['*ABD', '*ABE']);
  assert.deepEqual(told(got).AB, ['A', 2, 2, true, RED]);
  assert.equal(told(got).AC, undefined);
  assert.deepEqual(captured(got), [1, 0]);
  agree(got);
});

test('Л8 a side painted alone, then all of them: the shape takes the colour', () => {
  const one = paintLinks([full(), tri(A, B, D)], new Set([id(A, B)]), BLUE);
  assert.deepEqual(one.map((s) => [s.color, s.nitc.ink]), [[RED, [BLUE, BLUE, null]], [RED, [BLUE, null, null]]]);
  assert.deepEqual(told(one).AB, ['A', 2, 2, true, BLUE]);
  const all = paintLinks(one, new Set([id(C, A)]), BLUE);
  assert.deepEqual([all[0].color, all[0].nitc.ink], [BLUE, undefined]);
  assert.deepEqual(captured(all), [1, 0]);
  const lone = paintLinks([line(A, B)], new Set([id(A, B)]), BLUE);
  assert.deepEqual([lone[0].color, lone[0].nitc], [BLUE, undefined]);
  // a field whose sides are covered by others keeps its fill when something else is edited
  const covered = [tri(A, B, C, undefined, GREY), tri(A, B, D), tri(B, C, D), tri(A, C, D)];
  assert.equal(addShapes(covered, [line(E, F)])[0].color, GREY);
});

const removed = (model, ...ids) => { const after = removeLinks(model, new Set(ids)); return { after, e: entry(model, after) }; };

test('Л9 undo leaves the directions and the order set since', () => {
  const { after, e } = removed([tri(A, B, C, { dir: [1, null, null] }), line(C, D)], id(B, C));
  flip(after, C, D); flip(after, A, B); renumber(after, [[A, C], [C, D], [A, B]]);
  const got = restore(e, after);
  assert.deepEqual(kinds(got), ['*ABC', '-CD']);
  assert.deepEqual(told(got), { AB: ['B', 3, 3, null, RED], AC: [null, 1, 1, null, RED], BC: [null, null, null, null, RED], CD: ['C', 2, 2, null, RED] });
});

test('Л10 a link comes back with its step, but not after the order was reset', () => {
  const plan = () => [tri(A, B, C, { dir: [1, 0, null], step: [1, 2, 3], seq: [1, 2, 3] })];
  const kept = removed(plan(), id(B, C));
  assert.deepEqual(told(restore(kept.e, kept.after)).BC, ['C', 2, 2, null, RED]);
  const reset = removed(plan(), id(B, C));
  unpin(reset.after, 'step');
  assert.deepEqual(told(restore(reset.e, reset.after)), { AB: ['A', null, null, null, RED], AC: [null, null, null, null, RED], BC: ['C', null, null, null, RED] });
  unpin(reset.after, 'dir');
  assert.deepEqual(told(restore(reset.e, reset.after)).BC, [null, null, null, null, RED]);
});

test('Л11 undo of a carried portal keeps the turn its link got on the new place', () => {
  const model = [tri(A, B, C, { dir: [1, null, null] })], after = movePortal(model, coordKey(A), F);
  const e = entry(model, after, { from: A, to: F });
  assert.deepEqual(told(restore(e, after)), told(model));
  flip(after, F, B); flip(after, F, C); // from B; from F or C, whichever it was not
  const c = told(after).CF[0];
  assert.deepEqual(told(restore(e, after)), { AB: ['B', null, null, null, RED], AC: [c === 'F' ? 'A' : c, null, null, null, RED], BC: [null, null, null, null, RED] });
});

test('Л12 undo of a merge gives both links their own fields back', () => {
  const model = [line(A, C, { dir: [1], step: [1], seq: [1] }), line(B, C, { dir: [0], step: [2], seq: [2] }, BLUE), line(A, B, { step: [3] })];
  const after = movePortal(model, coordKey(A), B);
  assert.deepEqual(told(after), { BC: ['B', 1, 1, null, BLUE] });
  assert.deepEqual(told(restore(entry(model, after, { from: A, to: B }), after)), told(model));
});

test('Л13 undo of a cleared drawing returns all of it', () => {
  const model = [full(), line(C, D)];
  assert.deepEqual(restore(entry(model, []), []), model.map((s) => ({ ...s, nitc: s.nitc && { ...s.nitc } })).map(({ nitc, ...s }) => (nitc ? { ...s, nitc } : s)));
  // the list of portals to capture is the present one while there are shapes
  const now = [line(C, D, { capture: [...CAPTURE, ...CAPTURE] })];
  assert.deepEqual(captured(restore(entry([full()], now), now)), [2]);
});

test('Л14 another field: over the outer one, on the side of the picked vertex, clear of the plan', () => {
  const at = (n) => p(50 + n / 1000, 30.01), portals = [-4, 2, 4, 6, 8, 10, 12].map(at);
  const next = (shapes, top, list = portals, expect) => pickField(shapes, A, B, list, { top, expect });
  // the first field: the portal nearest to the middle of the link, on either side
  assert.deepEqual(next([line(A, B)]).p, at(2));
  assert.deepEqual(next([line(A, B)], undefined, [-4, 6].map(at)).p, at(-4));
  let shapes = [line(A, B)], top;
  for (const n of [2, 4, 6, 8, 10]) {
    const { p: apex } = next(shapes, top);
    assert.deepEqual(apex, at(n));
    assert.equal(hasField(shapes, [A, B, apex]), false);
    shapes = addShapes(shapes, [tri(A, B, apex)]);
    top = apex;
  }
  assert.equal(apexes(shapes, A, B).length, 5);
  // whichever of the vertices is picked, the outermost field counts, not the last one drawn
  for (const n of [2, 4, 8]) assert.deepEqual(next([tri(A, B, at(2)), tri(A, B, at(8)), tri(A, B, at(4))], at(n)).p, at(10));
  // the side is that of the vertex, whatever stands on the other; nothing further there → nothing
  const both = [tri(A, B, at(4)), tri(A, B, at(-2)), tri(A, B, at(-4))];
  assert.deepEqual(next(both, at(4)).p, at(6));
  assert.deepEqual(next(both, at(-2), [...portals, at(-6)]).p, at(-6));
  assert.deepEqual(next(both, at(-2)), {});
  assert.deepEqual(next([tri(A, B, at(12))], at(12)), {});
  // a link of the plan in the way
  const wall = line(p(50.005, 29.99), p(50.005, 30.03));
  assert.deepEqual(next([tri(A, B, at(2)), wall], at(2)).p, at(4));
  assert.deepEqual(next([tri(A, B, at(4)), wall], at(4)), {});
  // a field made of lines is a field
  assert.deepEqual(next([line(A, B), line(at(6), A), line(B, at(6))], at(6)).p, at(8));
  // not all the portals known: only the one by the expected spot, over the outer field
  const seen = [];
  const expect = (near) => (cover) => { seen.push(cover); return { at: p(50.0065, 30.01), near }; };
  assert.deepEqual(next([tri(A, B, at(4)), tri(A, B, at(2))], at(2), portals, expect((x) => x.lat === 50.006)), { p: at(6) });
  assert.deepEqual(next([tri(A, B, at(4))], at(4), portals, expect(() => false)), { at: p(50.0065, 30.01) });
  assert.deepEqual(next([line(A, B)], undefined, portals, expect(() => false)), { at: p(50.0065, 30.01) });
  assert.deepEqual(seen, [at(4), at(4), null]);
});

test('Л14 the bases under a vertex, and those a field may still stand on', () => {
  const [a, b] = BASE, ids = (list) => list.map((e) => e.id).sort();
  const all = nested();
  for (const top of TOPS) for (const of of [basesOf, openBases]) assert.deepEqual(ids(of(all, top)), [id(a, b)]);
  // from an end of the base each field has a base of its own, only the outer one can be covered
  assert.equal(basesOf(all, a).length, 9);
  assert.deepEqual(ids(openBases(all, a)), [id(b, OUTER)]);
  // two fields that share only the vertex
  const two = [tri(A, B, C), tri(C, D, F)];
  assert.deepEqual(ids(basesOf(two, C)), [id(A, B), id(D, F)].sort());
  // over AB it would have to take in F, too, that is linked to C: no place for that
  assert.deepEqual(ids(openBases(two, C)), [id(D, F)]);
  assert.deepEqual(ids(basesOf(two, A)), [id(B, C)]);
  // lines make a field too, two of them do not, nor do three portals in a row
  assert.deepEqual(ids(basesOf([line(A, B), line(B, C), line(C, A)], C)), [id(A, B)]);
  assert.deepEqual(basesOf([line(B, C), line(C, A)], C), []);
  assert.deepEqual(basesOf([], C), []);
});

test('Л14 «Добавить поле» promises no more than there is: what is linked to the covered vertex has to fit under the field', () => {
  const net = []; // places all round, near and far
  for (let i = -30; i <= 30; i++) for (let j = -30; j <= 30; j++) net.push(p(50 + i * 0.0021 + 1e-5, 30 + j * 0.0033 + 1e-5));
  const ring = (n) => Array.from({ length: n }, (_, k) => p(50 + 0.01 * Math.cos(2 * Math.PI * k / 7), 30 + 0.0155 * Math.sin(2 * Math.PI * k / 7))), hub = p(50, 30);
  const star = (v, closed) => v.flatMap((a, k) => (k + 1 < v.length || closed ? [tri(hub, a, v[(k + 1) % v.length])] : []));
  const check = (shapes, top, own) => {
    const open = openBases(shapes, top).map((e) => e.id);
    for (const b of basesOf(shapes, top)) if (pickField(shapes, b.a, b.b, [...own, ...net], { top }).p) assert.ok(open.includes(b.id), b.id);
    return open.length;
  };
  // closed all around, no portal of the ring can be covered; the anchor neither
  const all = ring(7), closed = star(all, true);
  for (const top of [...all, hub]) assert.equal(check(closed, top, [...all, hub]), 0);
  // a star open on one side: its ends can
  const part = ring(4), shapes = star(part, false);
  assert.ok(part.some((top) => check(shapes, top, [...part, hub]) > 0));
  // a portal of the plan will do where a new one can't
  const far1 = p(50.03, 30.01), out = [tri(A, B, C), line(far1, p(50.03, 30.05)), line(C, far1)];
  assert.deepEqual(openBases(out, C).map((e) => e.id), [id(A, B)]);
  assert.deepEqual(pickField(out, A, B, [far1], { top: C }).p, far1);
});

test('Л14 the next layer covers the outermost of nested fields and keeps what they have', () => {
  const [a, b] = BASE, all = nested(), out = (lat, lng = 37.031) => p(lat, lng);
  const list = [...TOPS, out(56.2125), out(56.2), out(56.225), out(56.2132, 37.0312), out(56.3)];
  for (const top of [OUTER, TOPS[7]]) {
    const { p: apex } = pickField(all, a, b, list, { top });
    assert.deepEqual(apex, out(56.2125));
    const got = addShapes(all, [tri(a, b, apex, undefined, BLUE)]);
    assert.deepEqual(got.slice(0, 9).map((s) => s.nitc), all.map((s) => s.nitc));
    assert.deepEqual([got[9].color, got[9].nitc], [BLUE, { dir: [0, null, null], step: [1, null, null], ink: ['#a24ac3', null, null] }]);
    assert.deepEqual(pickField(got, a, b, list, { top: apex }).p, out(56.2));
  }
});

test('Л15 a tap: a portal before a link, the middle of a short link is the link, a fill is nothing', () => {
  const portals = [{ key: 'a', x: 0, y: 0 }, { key: 'b', x: 200, y: 0 }, { key: 'c', x: 100, y: 200 }, { key: 'd', x: 230, y: 0 }];
  const seg = (ka, kb) => ({ id: ka + kb, ka, kb, path: [ka, kb].map((k) => portals.find((x) => x.key === k)).map(({ x, y }) => [x, y]) });
  const scene = { portals, links: [seg('a', 'b'), seg('b', 'c'), seg('a', 'c'), seg('b', 'd')] }, finger = { portal: 22, link: 14 };
  const at = (x, y, reach = finger) => hit({ x, y }, scene, reach);
  assert.deepEqual(at(15, 0), { portal: 'a' });
  assert.deepEqual(at(15, 0, { portal: 10, link: 8 }), { link: 'ab' });
  assert.deepEqual(at(215, 3), { link: 'bd' });
  assert.deepEqual(at(206, 3), { portal: 'b' });
  assert.deepEqual(at(100, -13), { link: 'ab' });
  assert.equal(at(100, -15), null);
  assert.equal(at(100, 60), null);
  assert.deepEqual(at(185, 13), { link: 'bc' }); // the nearest of those in reach
});

test('Л16 no edit touches the shapes it was given', () => {
  const freeze = (o) => { if (o && typeof o === 'object') { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };
  const shapes = freeze([full(), tri(A, B, D), line(C, D)]), ids = new Set([id(A, B)]);
  const text = JSON.stringify(shapes);
  addShapes(shapes, freeze([tri(A, B, E)]), { drop: shapes[1] });
  paintLinks(shapes, ids, BLUE);
  movePortal(shapes, coordKey(A), F); movePortal(shapes, coordKey(A), C);
  pickField(shapes, A, B, [E], { top: C }); openBases(shapes, A);
  const after = freeze(removeLinks(shapes, ids));
  restore(freeze({ model: shapes, after }), after);
  assert.equal(JSON.stringify(shapes), text);
  assert.equal(pointSetKey([A, B, C]), pointSetKey(shapes[0].latLngs));
});
