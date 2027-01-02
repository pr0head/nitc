import test from 'node:test';
import assert from 'node:assert/strict';
import { figures, handEdits, outdated } from '../src/plugins/plan-figures.js';
import { errorText, notesText } from '../src/plugins/param-words.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { cleanRecipe, emptyRecipe, recipeOf } from '../src/plugins/plan-recipe.js';
import { calcOf, changeRoute, copyOrder, openRoute, pinOrder } from '../src/plugins/plan-route.js';
import { dropOrder, keepOrder, setEdge, setRaze, setRole, skipLinks, turnLink } from '../src/plugins/plan-edits.js';
import { putOff } from '../src/plugins/plan-ways.js';
import { createAsk, createSkyMarks, plainOf } from '../src/plugins/sky-ask.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { removeLinks } from '../src/plugins/draw-links.js';
import { cleanShapes, eachSide, revOf } from '../src/plugins/plan-format.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { district, KINDS, portalAt, square } from './fixtures/districts.js';
import { build, middle, walk } from './fixtures/calc-run.js';
import { rng } from './fixtures/random-plans.js';
import { createStorage } from './fixtures/storage.js';
import { createBus } from './fixtures/tabs.js';
import * as before from './fixtures/steps-242fe5a.js';

const D = district({ n: 40, side: 1600, seed: 11, neutral: 0 });
// a plan of a type, worked out from nothing; what: 'fan', 'wheel', 'nest', 'max'
function plan(what, said = {}, d = D) {
  const type = ['nest', 'max'].includes(what) ? what : 'star', recipe = emptyRecipe(type, { ring: d.ring, base: type === 'star' ? [middle(d)] : [], ...(type === 'star' && { way: what }), ...said });
  const got = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
  if (d === D) assert.ok(got.next, JSON.stringify(got.error));
  return got.next ? { type, ...got.next } : null;
}
// worked out again: change: of the parameters; marks: the links thrown, in their order
// The plan has the new parameters by then, as the app keeps them, and what its drawing was made by
const again = (p, change = {}, { thrown = [], data = D, ...more } = {}) => {
  const recipe = { ...recipeOf(p), ...change };
  return recalc({ recipe, plan: { ...p, area: cleanRecipe(recipe) }, data, faction: 'res', thrown, ...more });
};
const steps = (p, thrown = [], data = D) => planSteps({ shapes: p.shapes, route: p.route, faction: 'res', data, thrown });
const input = (p, thrown = [], data = D) => ({ shapes: p.shapes, route: p.route, faction: 'res', data, thrown });
const order = (p) => [...calcOf(p.shapes)].map(([id]) => id);
const idsOf = (p) => { const out = new Set(); eachSide(p.shapes, (id) => out.add(id)); return out; };
const TYPES = ['fan', 'wheel', 'nest'];

test('nothing of the player\'s in the plan: replaced unasked; nothing better found: it stays as it is, to the letter', () => {
  for (const what of TYPES) {
    const p = plan(what);
    assert.equal(handEdits(p), null);
    const same = again(p);
    assert.equal(same.same, true);
    assert.equal(same.ask, false);
    assert.deepEqual(same.next.shapes, p.shapes);
    assert.deepEqual(same.next.area.made, p.area.made);
    const less = again(p, { out: [D.portals.find((q) => idsOf(p).has(linkKey(q, p.area.base[0])))] });
    assert.equal(less.same, false);
    assert.equal(less.ask, false, 'П1');
    assert.notDeepEqual(less.next.shapes, p.shapes);
    assert.equal(less.stats.fields, steps(less.next).total.fields);
    assert.deepEqual(cleanShapes(less.next.shapes), less.next.shapes, 'nothing of it is lost in the storage');
  }
});

test('П2: each kind of the player\'s own work asks, what is kept anyway doesn\'t', () => {
  for (const what of TYPES) {
    const p = plan(what), now = steps(p), e = now.plan.links.at(-1), out = { out: [D.portals.find((q) => coordKey(q) === e.a.key || coordKey(q) === e.b.key)] };
    const gone = { ...p, shapes: removeLinks(p.shapes, new Set([e.id])) }, own = { ...p, ...keepOrder(input(p), [...now.steps].reverse()) };
    assert.equal(handEdits(gone), 'links');
    assert.equal(handEdits(own), 'order');
    assert.equal(handEdits({ ...p, area: { ...p.area, made: undefined } }), 'old');
    for (const q of [gone, own, { ...p, area: { ...p.area, made: undefined } }]) assert.equal(again(q, out).ask, true, handEdits(q));
    const s = now.steps.find((x) => x.todo.length > 1), late = putOff(input(p), now, now.steps[0], now.steps[0].todo[0]);
    const kept = [turnLink(input(p), e), skipLinks(input(p), now, [e.id]), setRole(input(p), { ...e.b, outside: false }, 'in'), setEdge(input(p), 'end', s.portal), late.change, keepOrder(input(p), now.steps, { app: true })];
    for (const change of kept.filter(Boolean)) { assert.equal(handEdits({ ...p, ...change }), null); assert.equal(again({ ...p, ...change }).ask, false); }
  }
});

test('П3: arrows, links left out, roles, where to begin and finish, what to take down, colours', () => {
  let held = 0;
  for (const what of TYPES) {
    let p = plan(what);
    const now = steps(p), [one, two] = now.plan.links.filter((e) => e.from.out < 7 && e.to.out < 7 && e.calc).slice(-9, -7), out = D.portals.find((q) => ![one.a, one.b, two.a, two.b, ...p.area.base].some((x) => (x.key ?? coordKey(x)) === coordKey(q)));
    p = { ...p, ...turnLink(input(p), one) };
    p = { ...p, ...skipLinks(input(p), steps(p), [two.id]) };
    p = { ...p, ...setEdge(input(p), 'end', two.a) };
    p = { ...p, ...setRaze(input(p), [{ id: 'x', ends: [{ key: '1.0000000,1.0000000', lat: 1, lng: 1 }, { key: '2.0000000,2.0000000', lat: 2, lng: 2 }] }], null) };
    p.shapes = p.shapes.map((s) => ({ ...s, color: '#112233' }));
    const got = again(p, { out: [out] }), open = openRoute(got.next.route), ids = idsOf(got.next);
    assert.ok(got.next.shapes.every((s) => s.color === '#112233'));
    assert.equal(open.raze.size, 1);
    if (ids.has(two.id)) { assert.ok(open.skip.has(two.id)); assert.equal(got.stats.skipped, 1); assert.ok(got.stats.less >= 0); }
    // the end stays, unless it made throws impossible: then it goes alone, and that is said
    if (got.lost.edges.length) { assert.deepEqual(got.lost.edges, ['end']); assert.equal(open.end, null); assert.ok(steps(p).total.bad.length > 0, what); }
    else if (ids.has(two.id)) { assert.equal(open.end, two.a.key); held++; }
    const after = steps(got.next).plan.links.find((e) => e.id === one.id);
    if (what === 'fan' && after) assert.equal(after.from.key, one.to.key, 'the arrow holds');
    if (after?.pin) assert.equal(after.from.key, one.to.key);
    assert.equal(got.lost.arrows, after?.pin ? 0 : 1, what);
    assert.equal(steps(got.next).total.bad.length, 0);
    // a portal not in the new drawing loses its role and is no place to begin at
    const q = { ...p, ...setRole(input(p), { ...now.steps[2].portal }, 'out') }, no = again(q, { out: [D.portals.find((x) => coordKey(x) === now.steps[2].portal.key)] });
    assert.equal(openRoute(no.next.route).roles.size, 0);
  }
  assert.ok(held > 0);
});

test('П4: the player\'s own order stays while it costs nothing; else it is told how much it would', () => {
  let stays = 0, goes = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const d = district({ kind: KINDS[seed % 4], n: 30, side: 1500, seed, neutral: 0 }), p = plan(TYPES[seed % 3], {}, d), now = steps(p, [], d);
    // the same order pinned; or two steps of it changed about
    const list = [...now.steps], i = 1 + (seed % 5);
    if (seed % 2) [list[i], list[i + 1]] = [list[i + 1], list[i]];
    const own = { ...p, ...keepOrder(input(p, [], d), list) }, unused = d.portals.find((q) => ![...idsOf(p)].some((id) => id.includes(coordKey(q)))) ?? d.portals.at(-1);
    const got = again(own, { out: [unused] }, { data: d }), open = openRoute(got.next.route);
    assert.equal(got.ask, true);
    const with_ = steps({ ...got.next, route: changeRoute(own.route, () => {}) }, [], d).total, calc = steps({ ...got.next, ...dropOrder(got.next) }, [], d).total;
    if (open.steps) { stays++; assert.equal(open.auto, false); assert.equal(got.lost.order, null); assert.ok(steps(got.next, [], d).total.fields >= calc.fields); assert.equal(steps(got.next, [], d).total.bad.length, 0); }
    else { goes++; assert.equal(got.lost.order.fields, Math.max(0, calc.fields - with_.fields)); assert.ok(got.lost.order.fields > 0 || got.lost.order.bad > 0); }
  }
  assert.ok(stays > 5 && goes > 2, `${stays} stay, ${goes} go`);
});

test('П6: a link put off is put off again, and the fields told are with it; one that can\'t be is counted', () => {
  let kept = 0, back = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const d = district({ kind: KINDS[seed % 4], n: 30, side: 1500, seed, neutral: 0 }), p = plan(TYPES[seed % 3], {}, d), now = steps(p, [], d);
    const s = now.steps[1 + (seed % 4)], got = s && putOff(input(p, [], d), now, s, s.todo[0]);
    if (!got?.change) continue;
    const q = { ...p, ...got.change }, id = s.todo[0].id;
    assert.ok(openRoute(q.route).late.has(id));
    const r = again(q, { out: [d.portals.find((x) => coordKey(x) === now.steps.at(-1).portal.key)] }, { data: d }), open = openRoute(r.next.route);
    assert.equal(r.ask, false);
    if (!idsOf(r.next).has(id)) { assert.equal(open.late.size, 0); assert.equal(r.lost.late, 0); continue; }
    if (open.late.has(id)) {
      kept++;
      assert.equal(open.auto, true);
      const list = steps(r.next, [], d).steps, at = list.findIndex((x) => x.links.some((e) => e.id === id)), first = calcOf(r.next.shapes);
      assert.ok(list[at].links.length === 1 || at > 0);
      assert.ok([...first.keys()].indexOf(id) < list.slice(0, at).reduce((n, x) => n + x.links.length, 0) + 1, 'later than the calculation has it');
    } else { back++; assert.equal(r.lost.late, 1); assert.equal(open.steps, null); }
    assert.equal(r.stats.fields, steps(r.next, [], d).total.fields);
    assert.equal(r.stats.bad, 0);
  }
  assert.ok(kept > 10, `${kept} kept, ${back} back`);
});

test('П7: a plan of before asks, and its arrows are not taken for the player\'s', () => {
  const p = plan('wheel'), old = { ...p, area: { ring: p.area.ring, mode: 'star', anchor: p.area.anchor, capture: false, start: '' }, shapes: p.shapes.map(({ nitc: { calc, ...n }, ...s }) => ({ ...s, nitc: n })) };
  assert.equal(handEdits(old), 'old');
  const recipe = { ...recipeOf(old, D.portals) };
  assert.equal(recipe.base[0].id, p.area.anchor);
  const got = recalc({ recipe, plan: old, data: D, faction: 'res' });
  assert.equal(got.ask, true);
  assert.equal(got.lost.edits, 'old');
  assert.equal(got.lost.arrows, 0);
  assert.ok(got.next.shapes.every((s) => !s.nitc.pin));
  assert.ok(got.next.area.made);
});

test('П10, М6: a part is thrown: as many marks and no fewer fields, none of the thrown said to stand from before', () => {
  for (let seed = 1; seed <= 30; seed++) for (const share of [0, 0.1, 0.3, 0.6]) {
    const d = district({ kind: KINDS[seed % 4], n: 36, side: 1600, seed, neutral: 0, enemy: 0.1, links: 4 }), p = plan(TYPES[seed % 3], {}, d);
    if (!p) continue; // the anchor is under a field of theirs
    const thrown = order(p).slice(0, Math.round(order(p).length * share));
    // theirs in the place of a thrown one is down, and its field: while it stands, the mark says nothing
    const taken = (a, b) => thrown.includes([coordKey(a), coordKey(b)].sort().join('|'));
    const shown = { ...d, fields: d.fields.filter(({ v }) => !v.some((q, i) => taken(q, v[(i + 1) % 3]))), links: [...d.links.filter((l) => !taken(l.a, l.b)), ...(seed % 2 ? steps(p, [], d).plan.links.filter((e) => thrown.includes(e.id)).map((e) => ({ id: e.id, a: e.from, b: e.to, faction: 'res' })) : [])] };
    const was = steps(p, thrown, shown).total.fields, got = again(p, {}, { thrown, data: shown });
    assert.ok(got.stats.fields >= was, `${seed} ${share}: ${was} → ${got.stats.fields}`);
    const out = d.portals.find((q) => coordKey(q) === (thrown.at(-1) ?? order(p)[0]).split('|')[seed % 2]);
    if (p.area.base.some((q) => coordKey(q) === coordKey(out))) continue;
    const less = again(p, { out: [out] }, { thrown, data: shown });
    assert.equal(less.lost.marks, 0);
    for (const id of thrown) assert.ok(idsOf(less.next).has(id));
    assert.ok(less.next.shapes.every((s) => !s.nitc.live));
    assert.equal(less.ask, false);
    assert.equal(steps(less.next, thrown, shown).total.bad.length, 0);
  }
});

test('П11: the fan made a wheel, the maximum made one pass: the drawing changes, though the fields are fewer', () => {
  const fan = plan('fan'), wheel = again(fan, { way: 'wheel' });
  assert.equal(wheel.same, false);
  assert.ok(wheel.stats.fields < wheel.was.fields);
  assert.equal(wheel.ask, false);
  const max = plan('max'), once = again(max, { pass: 'once' });
  assert.equal(once.same, false);
  assert.ok(once.stats.fields < once.was.fields && once.stats.path < once.was.path * 0.9, `${Math.round(once.was.path)} → ${Math.round(once.stats.path)} m`);
  const back = again({ type: 'max', ...once.next }, { pass: 'most' });
  assert.ok(back.stats.fields > once.stats.fields);
  assert.equal(again({ type: 'max', ...once.next }, {}, { anew: true }).same, true, 'one pass worked out again is the same');
});

test('П12: another anchor in the middle of the linking: it asks, with the number of marks that go', () => {
  let marks = 0;
  for (const what of TYPES) for (let seed = 1; seed <= 10; seed++) {
    const d = district({ n: 40, side: 1600, seed, neutral: 0 }), p = plan(what, what === 'nest' ? { base: d.portals.slice(0, 2) } : {}, d), thrown = order(p).slice(0, Math.round(order(p).length * 0.3));
    const base = what === 'nest' ? [p.area.base[0], d.portals[5]] : [middle(d, 0.1, 0.9)], got = again(p, { base }, { thrown, data: d });
    if (got.error) continue;
    const ids = idsOf(got.next), gone = thrown.filter((id) => !ids.has(id)).length;
    assert.equal(got.lost.marks, gone);
    assert.equal(got.ask, gone > 0);
    marks += gone;
    const rest = thrown.filter((id) => ids.has(id));
    assert.equal(steps(got.next, rest, d).total.bad.length, 0);
    assert.equal(steps(got.next, rest, d).total.fields, got.stats.fields);
  }
  assert.ok(marks > 50);
});

test('П6: a link put off that has no place later any more is back in the common order, and it is said', () => {
  let back = 0;
  for (const what of TYPES) for (let seed = 1; seed <= 5; seed++) {
    const d = district({ n: 18, side: 1300, seed, neutral: 0 });
    let p = plan(what, what === 'nest' ? { base: d.portals.slice(0, 2) } : {}, d);
    if (!p) continue;
    // it has waited for the others of its portal alone, and those are left out
    const now = steps(p, [], d), s = now.steps.find((x, k) => k > 2 && x.todo.length > 1), [e, ...rest] = s?.todo ?? [], got = e && putOff(input(p, [], d), now, s, e);
    if (!got?.change) continue;
    p = { ...p, ...got.change };
    p = { ...p, ...skipLinks(input(p, [], d), steps(p, [], d), rest.map((x) => x.id)) };
    const next = again(p, { capture: true, out: [d.portals[7 + seed]] }, { data: d });
    if (!next.next || next.same) continue;
    const ids = idsOf(next.next), was = [...openRoute(p.route).late].filter((id) => ids.has(id)).length, is = openRoute(next.next.route).late.size;
    assert.equal(next.lost.late, was - is, `${what} ${seed}`);
    back += was - is;
  }
  assert.ok(back > 0);
});

test('«Начать с» and «Закончить на» together leave no throw that can\'t be made: what spoils the plan is given up and told of', () => {
  const given = new Set();
  for (const what of ['wheel', 'nest']) for (let seed = 1; seed <= 6; seed++) {
    const d = district({ n: 25, side: 1400, seed, neutral: 0 }), p = plan(what, what === 'nest' ? { base: d.portals.slice(0, 2) } : {}, d);
    if (!p) continue;
    const { portals } = steps(p, [], d).plan;
    for (let i = 0; i < 4; i++) {
      const a = portals[i * 2 % portals.length], b = portals[(i * 5 + 3) % portals.length];
      if (a === b) continue;
      let q = { ...p, ...setEdge(input(p, [], d), 'start', a) };
      q = { ...q, ...setEdge(input(q, [], d), 'end', b) };
      const got = again(q, { capture: true }, { data: d });
      assert.equal(steps(got.next, [], d).total.bad.length, 0, `${what} ${seed} ${i}`);
      if (got.lost?.edges.length) given.add(got.lost.edges.join());
      // where to begin is given up for more fields alone, never for a plan of fewer than with nothing said
      if (got.lost?.edges.includes('start')) assert.ok(steps(got.next, [], d).total.fields >= steps(p, [], d).total.fields, `${what} ${seed} ${i}`);
    }
  }
  // to begin somewhere costs nothing
  assert.deepEqual([...given], ['end']);
});

test('Р7: a part thrown, a portal left out: every throw can be made, whatever way the linking went by before', () => {
  for (const what of TYPES) for (let seed = 1; seed <= 12; seed++) {
    const d = district({ n: 36, side: 1600, seed, neutral: 0 }), p = plan(what, {}, d), now = steps(p, [], d), thrown = order(p).slice(0, 8);
    // the linking remembers the ways it went by: of a drawing of before, all the other way
    const hold = new Map(now.plan.links.map((e) => [e.id, thrown.includes(e.id) ? e.from.key : e.to.key]));
    const next = now.steps.find((s) => s.todo.some((e) => !thrown.includes(e.id)) && !p.area.base.some((b) => coordKey(b) === s.portal.key)).portal;
    const got = again(p, { out: [d.portals.find((q) => coordKey(q) === next.key)] }, { thrown, hold, data: d });
    const all = planSteps({ ...input(got.next, thrown, d), hold });
    assert.equal(all.total.bad.length, 0, `${what} ${seed}`);
    assert.equal(all.total.fields, got.stats.fields);
    const back = planSteps({ ...input(p, thrown, d), hold });
    for (const e of back.plan.links) assert.equal(e.from.key, now.plan.links.find((x) => x.id === e.id).from.key, 'and after the undo as it was');
  }
});

test('a thrown link against an arrow or a role: the way it was thrown', () => {
  for (const what of TYPES) {
    const p = plan(what), now = steps(p), first = now.steps[0].todo[0], thrown = [first.id];
    const data = { ...D, links: [{ id: 'x', a: first.from, b: first.to, faction: 'res' }] };
    const turned = { ...p, ...turnLink(input(p), first) };
    for (const [q, of] of [[turned], [{ ...p, ...setRole(input(p), first.from, 'in') }, first.from], [{ ...p, ...setRole(input(p), first.to, 'out') }, first.to]]) {
      const got = again(q, { out: [D.portals.find((x) => coordKey(x) === now.steps.at(-1).portal.key)] }, { thrown, data });
      if (got.error) continue;
      assert.equal(steps(got.next, thrown, data).plan.links.find((e) => e.id === first.id).from.key, first.from.key, what);
      // what the player has said of a portal may be too much for its own throws, and for no others
      assert.ok(steps(got.next, thrown, data).total.bad.every(({ e }) => of && [e.from.key, e.to.key].includes(of.key)), what);
    }
  }
});

test('what can\'t be worked out, and why; the plan is not touched', () => {
  const code = (what, said, data = D, more = {}) => {
    const type = what === 'nest' ? 'nest' : 'star', recipe = emptyRecipe(type, { ring: data.ring, base: type === 'star' ? [middle(data)] : [], ...said });
    const got = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data, faction: 'res', ...more });
    return got.error ?? {};
  };
  const tiny = square(-20, -20, -10, -10), big = district({ n: 320, side: 3000, seed: 1 });
  assert.deepEqual(code('nest', { ring: tiny }), { code: 'few', n: 0 });
  assert.deepEqual(code('fan', {}, big), { code: 'many', n: 320, max: 300 });
  assert.equal(code('fan', { ring: square(0, 0, 31000, 9) }).code, 'size');
  assert.deepEqual(code('nest', {}, big), { code: 'pick', n: 320, max: 300 });
  assert.equal(code('nest', { base: [middle(big)] }, big).code, undefined);
  const theirs = { ...D, portals: D.portals.map((p, i) => (i < 38 ? { ...p, faction: 'enl' } : p)) };
  const two = [D.portals[38], D.portals[39]];
  assert.deepEqual(code('nest', { base: two }, theirs), { code: 'taken', n: 40, theirs: 38, helps: true });
  assert.equal(code('nest', { base: two, capture: true }, theirs).code, undefined);
  assert.equal(code('nest', { base: [theirs.portals[0], two[1]] }, theirs).code, 'enemy');
  // a star has all of it taken down, but for the portals left out
  for (const p of [two[1], theirs.portals[0]]) assert.equal(code('fan', { base: [p] }, theirs).code, undefined);
  assert.equal(code('fan', { base: [two[1]], out: theirs.portals.slice(0, 38) }, theirs).code, 'few');
  // the anchor of a star stands in its zone
  const [far, close] = [middle(D, 0.9, 0.9), middle(D, 0.1, 0.1)];
  assert.deepEqual(code('fan', { base: [far], ring: square(-20, -20, 800, 800) }), { code: 'outside', name: far.name });
  assert.equal(code('fan', { base: [close], ring: square(-20, -20, 800, 800) }).code, undefined);
  const low = { ...D, portals: D.portals.map((p) => ({ ...p, level: 1 })) }; // 2560 m: all of them reach
  assert.equal(code('fan', {}, low).code, undefined);
  const wall = { ...D, links: D.portals.filter((p) => p !== middle(D)).map((p) => p).slice(0, 0) };
  assert.equal(code('fan', {}, wall).code, undefined);
  const hub = middle(D), near = 4, box = [[-near, -near], [near, -near], [near, near], [-near, near]].map(([x, y], i) => ({ ...hub, id: 'w' + i, faction: 'enl', lat: hub.lat + y / 110574, lng: hub.lng + x / 62000 }));
  const shut = { ...D, portals: [...D.portals, ...box], links: box.map((a, i) => ({ id: 'w' + i, a, b: box[(i + 1) % 4], faction: 'enl' })) };
  assert.equal(code('fan', {}, shut).code, undefined);
  assert.equal(code('fan', { out: box }, shut).code, 'rays', 'the portals round it left out, their links stay');
  const field = { ...D, fields: [{ id: 'f', faction: 'enl', v: [[-9000, -9000], [9000, -9000], [0, 12000]].map(([x, y]) => ({ lat: hub.lat + y / 110574, lng: hub.lng + x / 62000 })) }] };
  assert.equal(code('fan', {}, field).code, 'under');
  assert.equal(code('nest', { base: [D.portals[0], D.portals[1]] }, field).who, 'anchor');
  // one's own, its corners out of the zone: no link gets there, and there is nothing to take down
  const own = { ...field, fields: [{ ...field.fields[0], faction: 'res' }] };
  assert.equal(code('fan', {}, own).code, 'covered');
  assert.equal(code('nest', {}, own).helps, false);
  const half = { ...own, fields: [{ ...own.fields[0], v: [[-300, -300], [300, -300], [0, 300]].map(([x, y]) => ({ lat: hub.lat + y / 110574, lng: hub.lng + x / 62000 })) }] };
  assert.deepEqual([code('fan', {}, half).code, code('fan', {}, half).name], ['under', hub.name]);
});

// ---- «Максимум полей» ----
const small = (seed, more = {}) => district({ kind: KINDS[seed % 4], n: 34, side: 1600, seed, neutral: 0, ...more });

test('М6: «Пересчитать» of «Максимум полей»: a part is thrown, the map and the parameters as they were: no fewer fields, as many marks', () => {
  for (let seed = 1; seed <= 4; seed++) {
    const d = small(seed, seed % 2 ? { enemy: 0.15, links: 5 } : {}), p = plan('max', {}, d);
    assert.equal(handEdits(p), null);
    for (const share of [0, 0.1, 0.3, 0.6].filter((_, i) => !i || (i + seed) % 2)) {
      const thrown = order(p).slice(0, Math.round(order(p).length * share)), was = steps(p, thrown, d).total.fields, got = again(p, {}, { thrown, data: d, anew: true });
      assert.ok(got.stats.fields >= was, `${seed} ${share}: ${was} → ${got.stats.fields}`);
      if (!share) assert.ok(got.same || got.stats.fields > was || got.stats.path < got.was.path, `${seed}: nothing better`);
      if (got.same) assert.deepEqual(got.next.shapes, p.shapes);
      if (!got.same) assert.equal(got.lost.marks, 0);
      const now = steps(got.next, thrown, d);
      assert.deepEqual([now.total.bad.length, now.standing.size, got.ask], [0, thrown.length, false]);
    }
  }
});

test('«Пересчитать» of «Максимум полей» gives no fewer fields than a new plan, whatever the drawing was', () => {
  for (let seed = 1; seed <= 4; seed++) {
    const d = small(seed), fresh = steps(plan('max', {}, d), [], d).total.fields, poor = plan('max', { out: d.portals.slice(0, 20) }, d);
    assert.ok(again(poor, { out: [] }, { data: d, anew: true }).stats.fields >= fresh, `${seed}`);
  }
});

test('П9: a portal of «Максимум полей» left out: most of the links stay as they are, the thrown ones all do', () => {
  let kept = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const d = small(seed), p = plan('max', {}, d), thrown = seed % 2 ? order(p).slice(0, 12) : [], r = rng(seed), left = d.portals.filter((q) => order(p).slice(12).some((id) => id.includes(coordKey(q))));
    const out = r.pick(left), got = again(p, { out: [out] }, { thrown, data: d }), ids = idsOf(got.next), was = [...idsOf(p)].filter((id) => !id.includes(coordKey(out)));
    kept += was.filter((id) => ids.has(id)).length / was.length;
    assert.equal(got.same, false);
    assert.ok([...ids].every((id) => !id.includes(coordKey(out)) || thrown.includes(id)), `${seed}: a link of the portal left out`);
    assert.ok(thrown.every((id) => ids.has(id)));
    assert.deepEqual([got.lost.marks, got.ask, steps(got.next, thrown, d).total.bad.length], [0, false, 0]);
  }
  assert.ok(kept / 20 >= 0.8, `${kept / 20} of the links stay`);
});

test('«Максимум полей»: the map has changed: what has come up is taken down, and where its portals are left out it is gone round; what is refused, with the number', () => {
  const d = small(5), p = plan('max', {}, d), walls = [300, 600, 900, 1200].map((y) => [portalAt('w' + y, 5, y, { faction: 'enl' }), portalAt('v' + y, 1595, y + 40, { faction: 'enl' })]);
  const data = { ...d, portals: [...d.portals, ...walls.flat()], links: walls.map(([a, b], i) => ({ id: 'w' + i, a, b, faction: 'enl' })) };
  assert.ok(steps(p, [], data).hurdles.length > 0);
  const down = again(p, {}, { data, anew: true });
  assert.ok(steps(down.next, [], data).hurdles.length > 0);
  const out = walls.flat(), got = again(p, { out }, { data, anew: true }), now = steps(got.next, [], data);
  assert.equal(got.same, false);
  assert.deepEqual([now.total.bad.length, now.hurdles], [0, []]);
  assert.ok(got.stats.fields < down.stats.fields);
  const refused = (d, said) => recalc({ recipe: emptyRecipe('max', { ring: d.ring, ...said }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' }).error;
  const big = district({ n: 301, side: 3000, seed: 1 });
  assert.deepEqual(refused(big), { code: 'many', n: 301, max: 300 });
  const wide = refused(d, { ring: square(0, 0, 5200, 900) });
  assert.deepEqual([wide.code, wide.max, wide.km > 5], ['size', 5, true]);
  assert.deepEqual(refused({ ...d, portals: d.portals.slice(0, 2) }), { code: 'few', n: 2 });
  assert.equal(refused({ ...d, portals: [0, 1, 2, 3].map((i) => portalAt('l' + i, 100, i * 300)) }).code, 'fields');
});

test('a field of one\'s own with its corners out of the zone, and the other faction in it: the plan is worked out', () => {
  const d = small(5), v = [portalAt('f1', -500, -400), portalAt('f2', 700, -400), portalAt('f3', -500, 700)], foe = portalAt('foe', 1500, 60, { faction: 'enl' });
  const data = { ...d, portals: [...d.portals, ...v, foe], links: v.map((a, i) => ({ id: 'o' + i, a, b: v[(i + 1) % 3], faction: 'res' })), fields: [{ id: 'o', v, faction: 'res' }] };
  const got = recalc({ recipe: emptyRecipe('max', { ring: d.ring }), plan: { shapes: [], route: null, area: null }, data, faction: 'res' });
  assert.ok(got.stats.fields > 40 && got.stats.zone.theirs === 1);
});

test('«Максимум полей» with nothing left to add: the plan stays, it is no refusal', () => {
  const d = { ...D, portals: [portalAt('a', 100, 100), portalAt('b', 900, 100), portalAt('c', 500, 800)] }, p = plan('max', {}, d), all = steps(p, [], d).throws.map((e) => e.id);
  assert.equal(all.length, 3);
  const got = again(p, {}, { data: d, thrown: all, anew: true });
  assert.deepEqual([got.error, got.same], [undefined, true]);
  // thrown or not, a drawing that can't be thrown any more is refused
  const wall = [portalAt('w', 5, 400, { faction: 'enl' }), portalAt('v', 1590, 420, { faction: 'enl' })], data = { ...d, portals: [...d.portals, ...wall], links: [{ id: 'w', a: wall[0], b: wall[1], faction: 'enl' }] };
  assert.equal(again(p, { out: wall }, { data, anew: true }).error.code, 'fields');
  assert.equal(again(p, {}, { data, anew: true }).error, undefined);
});

test('a parameter changed and changed back: the way is about as long as that of a new plan', () => {
  for (const seed of [1, 22, 52, 53]) {
    const d = district({ kind: KINDS[seed % 4], n: 80, side: 1400, seed, enemy: 0.12, neutral: 0.05, links: 8 });
    const first = recalc({ recipe: emptyRecipe('max', { ring: d.ring }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
    const over = again({ type: 'max', ...first.next }, { pass: 'once' }, { data: d }), back = again({ type: 'max', ...over.next }, { pass: 'most' }, { data: d });
    const share = back.stats.path / first.stats.path;
    assert.ok(share < 1.35 && share > 1 / 1.35, `seed ${seed}: ${Math.round(first.stats.path)} m new, ${Math.round(back.stats.path)} m after`);
    assert.ok(Math.abs(back.stats.fields - first.stats.fields) <= first.stats.fields * 0.03);
  }
});

test('a link of the plan stands on the map the other way round: its outgoing one counts where it goes from', () => {
  let seen = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const d = small(seed), p = plan('max', {}, d), now = steps(p, [], d), full = now.plan.portals.find((q) => q.out === 8 && q.inc > 0);
    if (!full) continue;
    const e = now.plan.links.find((x) => x.to === full), at = (k) => d.portals.find((q) => coordKey(q) === k), data = { ...d, links: [{ id: 'other', a: at(full.key), b: at(e.from.key), faction: 'res' }] };
    seen++;
    for (const it of [p, { type: 'max', ...again(p, {}, { data, anew: true }).next }]) {
      const then = steps(it, [], data), out = then.plan.links.filter((x) => x.from.key === full.key).length, link = then.plan.links.find((x) => x.id === e.id);
      if (link) assert.equal(link.from.key, full.key, `seed ${seed}: as it was thrown`);
      assert.ok(out <= 8, `seed ${seed}: ${out} from it`);
      if (it !== p) assert.deepEqual(then.total.bad, [], `seed ${seed}`);
    }
  }
  assert.ok(seen > 3, `${seen}`);
});

test('a part of the zone is under a field and the other faction holds another: both are named', () => {
  const ps = [[100, 100], [300, 100], [200, 300], [900, 900]].map(([x, y], i) => portalAt('z' + i, x, y, { faction: i ? 'res' : 'enl' })), v = [portalAt('l1', 700, 700), portalAt('l2', 1200, 750), portalAt('l3', 900, 1300)];
  const data = { ...D, portals: [...ps, ...v], links: [], fields: [{ id: 'l', v, faction: 'enl' }] }, go = () => recalc({ recipe: emptyRecipe('nest', { ring: square(0, 0, 1000, 1000), out: [v[0]] }), plan: { shapes: [], route: null, area: null }, data, faction: 'res' });
  const { error } = go();
  assert.deepEqual([error.code, error.under, error.theirs, error.n], ['covered', 1, 1, 5]);
  assert.match(errorText(error, 'max').text, /^В зоне 5 порталов: у противника 1, под полями 1\. /);
  assert.match(errorText({ code: 'covered', n: 4, under: 3 }, 'max').text, /^В зоне 4 портала, и 3 из них под полями\. /);
});

test('a link that stood before the plan has fallen and is left out, then stands again: it is still left out', () => {
  const d = small(3, { own: 5 }), p = plan('max', {}, d), live = (list) => { const out = new Set(); eachSide(list, (id, s, i) => { if (s.nitc?.live?.[i]) out.add(id); }); return out; };
  const down = { ...d, links: d.links.filter((l) => l.faction !== 'res'), fields: d.fields.filter((f) => f.faction !== 'res') }, input = { shapes: p.shapes, route: p.route, thrown: [], faction: 'res', data: down };
  const id = [...live(p.shapes)][0], it = { ...p, ...skipLinks(input, planSteps(input), [id]) }, far = d.portals.find((x) => !id.includes(coordKey(x)));
  assert.equal(openRoute(it.route).skip.size, 1);
  const got = again(it, { out: [far] }, { data: d });
  assert.ok(live(got.next.shapes).has(id));
  assert.deepEqual([[...openRoute(got.next.route).skip], got.lost.skips], [[id], 0]);
});

test('what is told of a plan: the numbers of «Шаги», and whether it was made by these parameters', () => {
  const p = plan('fan'), f = figures(steps(p), recipeOf(p));
  assert.deepEqual([f.fields, f.ap], [steps(p).total.fields, steps(p).total.ap]);
  assert.equal(outdated(p, recipeOf(p)), false);
  assert.equal(outdated(p, { ...recipeOf(p), way: 'wheel' }), true);
  const n = plan('nest');
  assert.ok(figures(steps(n), recipeOf(n)).layers * 3 >= figures(steps(n), recipeOf(n)).fields);
  // what the older versions count is there too: a triangle for every field
  assert.equal(n.shapes.filter((s) => s.type === 'polygon').length, figures(steps(n), recipeOf(n)).fields);
});

test('Ф9: a star of old on 400 portals and 20 km: its steps are as they were, only a new calculation is refused, with the numbers', () => {
  const d = district({ n: 400, side: 14000, seed: 3, neutral: 0 }), hub = middle(d), at = ({ lat, lng }) => ({ lat, lng });
  const shapes = d.portals.filter((p) => p !== hub).map((p) => ({ type: 'polyline', color: '#a24ac3', latLngs: [at(p), at(hub)], nitc: { dir: [1] } }));
  const p = { type: 'star', shapes, route: null, area: { ring: d.ring, mode: 'star', anchor: hub.id, capture: false, start: '' } };
  assert.equal(outdated(p, recipeOf(p)), false, 'and there is nothing to say of it');
  assert.equal(steps(p, [], d).plan.links.length, 399);
  assert.deepEqual(again(p, {}, { data: d }).error, { code: 'many', n: 400, max: 300 });
  assert.equal(again(p, { capture: true }, { data: d }).error.code, 'many');
});

test('Ф9: a «Максимум» of old, more than 300 portals or wider than 5 km: the same steps and revision, it is built as it was, only a new calculation is refused, with the number', () => {
  for (const [n, side, code] of [[320, 3000, 'many'], [60, 8000, 'size']]) {
    const d = district({ n, side, seed: 3, neutral: 0 }), b = build(d, 'max', {}, { effort: 0.02 });
    // as the version before had them: arrows and numbers, and nothing of the calculation
    const shapes = copyOrder(b.shapes, null).map(({ nitc: { calc, pin, ...nitc }, ...s }) => ({ ...s, nitc })), area = { ring: d.ring, mode: 'fields', capture: false, start: '' };
    const p = { type: 'max', shapes, route: null, area }, file = { v: 2, id: 'pmbabcd1234', name: 'Поля', auto: false, note: '', created: 1, updated: 1, view: null, past: [], ...p }, input = { shapes, route: null, thrown: [], faction: 'res', data: d };
    const print = (x) => JSON.stringify([x.total.fields, x.total.path, x.total.bad.length, x.steps.map((s) => [s.portal.key, s.links.map((e) => [e.id, e.from.key])])]);
    assert.equal(print(planSteps(input)), print(before.planSteps(input)));
    assert.deepEqual([planSteps(input).total.fields, planSteps(input).total.bad.length], [b.made.fields.length, 0]);
    assert.equal(revOf(file), before.revOf(file));
    assert.equal(outdated(p, recipeOf(p)), false);
    assert.equal(handEdits(p), 'old');
    const { error } = again(p, {}, { data: d });
    assert.equal(error.code, code);
    assert.ok(code === 'many' ? error.n === n && error.max === 300 : error.km > 8 && error.max === 5, JSON.stringify(error));
    assert.deepEqual(cleanRecipe(recipeOf(p)), cleanRecipe(emptyRecipe('max', { ring: d.ring })), 'its parameters are there');
    // a part of it thrown, the same
    const thrown = planSteps(input).steps.flatMap((s) => s.todo).slice(0, 40).map((e) => e.id);
    assert.equal(print(planSteps({ ...input, thrown })), print(before.planSteps({ ...input, thrown })));
  }
});

test('М9: the anchor is gone from the game: it says so and asks for another; one the app has picked is picked anew', () => {
  const said = (got, type) => errorText(got.error, type).text, off = (d, ...points) => ({ ...d, portals: d.portals.filter((q) => !points.some((p) => coordKey(p) === coordKey(q))) });
  for (const what of ['fan', 'wheel']) {
    const p = plan(what), [hub] = p.area.base, data = off(D, hub);
    assert.equal(said(again(p, {}, { data }), 'star'), `Опорного портала${hub.name ? ` «${hub.name}»` : ''} больше нет. Выберите другой`);
    // a plan of before knows it by its id alone
    const old = { type: 'star', shapes: p.shapes.slice(0, 1), route: null, area: { ring: D.ring, mode: 'star', anchor: 'gone-id', capture: false, start: '' } };
    assert.deepEqual(recipeOf(old, data.portals).base, []);
    assert.equal(said(again(old, {}, { data }), 'star'), 'Опорного портала больше нет. Выберите другой');
    assert.equal(said(again({ ...old, area: { ...old.area, anchor: '' } }, {}, { data }), 'star'), 'Опора не задана. Выберите её');
    // not all of the map has come: nothing is said of what isn't there
    assert.notEqual(again(p, {}, { data: { ...data, shown: 0 } }).error?.code, 'gone');
  }
  const nest = plan('nest'), [a, b] = nest.area.base;
  assert.ok(a.auto && b.auto);
  const got = again(nest, {}, { data: off(D, a) });
  assert.ok(got.next && got.stats.fields > 0 && !got.next.area.base.some((p) => coordKey(p) === coordKey(a)) && got.next.area.base.some((p) => coordKey(p) === coordKey(b)));
  const { auto, ...mine } = b;
  assert.match(said(again(nest, { base: [a, mine] }, { data: off(D, b) }), 'nest'), /^Опорного портала.* больше нет\. Выберите другой$/);
});

test('«Планировать снос» notes what of the other factions it was counted with: nothing of it is new then, all else is', () => {
  let some = 0;
  for (const seed of [1, 4, 9, 22, 31, 40]) for (const type of ['max', 'nest']) {
    const d = district({ kind: KINDS[seed % 4], n: 40, side: 1200, seed, enemy: 0.15, neutral: 0.05, links: 10 });
    const got = recalc({ recipe: emptyRecipe(type, { ring: d.ring, capture: true }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res', at: 1_800_000_000_000 });
    if (!got.next) continue;
    const { area, shapes } = got.next, now = steps(got.next, [], d), theirs = now.hurdles.filter((h) => !h.mine);
    assert.deepEqual(cleanRecipe(area), area);
    const ask = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) }), see = (seen) => { ask.update({ id: 'a', now, plan: 'x', data: d, at: 1_800_000_100_000, seen }); return now.hurdles.filter((h) => !h.mine && ask.isNew(h)).length; };
    assert.equal(see(area.seen ?? null), 0, `seed ${seed}`);
    // of another calculation, that has seen none of these
    const other = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) });
    other.update({ id: 'a', now, data: d, at: 1_800_000_100_000, seen: [1_800_000_000_000..toString(36), 'zzz:1'] });
    assert.equal(other.count(now), plainOf(theirs).filter((h) => h.portal).length, `seed ${seed}`);
    some += theirs.length;
    // it makes no other revision, and nothing is out of date by it
    const { seen, ...bare } = area;
    assert.equal(revOf({ type, note: '', shapes, area }), revOf({ type, note: '', shapes, area: bare }));
    assert.deepEqual(outdated({ type, ...got.next }, recipeOf({ type, ...got.next })), outdated({ type, ...got.next, area: bare }, recipeOf({ type, ...got.next, area: bare })));
    // going round: nothing is noted
    assert.equal(again({ type, ...got.next }, { capture: false }, { data: d }).next?.area.seen, undefined);
  }
  assert.ok(some > 20, String(some));
});

test('an anchor that throws, by its role: when its eight are gone it takes links, as at «Шаги», and no zone comes to nothing', () => {
  const zones = [[-1000, 1800], [-1000, 3600], [-1000, 5400]].map(([x, y]) => [x, y, x + 1500, y + 1200]), base = [portalAt('a', -2500, 0), portalAt('b', 2500, 0)];
  const r = rng(3), tops = zones.flatMap(([x1, y1, x2, y2], k) => Array.from({ length: 12 }, (_, i) => portalAt(`z${k}-${i}`, x1 + r.next() * (x2 - x1), y1 + r.next() * (y2 - y1))));
  const data = { portals: [...base, ...tops].map((p) => ({ faction: 'res', level: 8, resoCount: 8, ...p })), links: [], fields: [], corners: [], truncated: {} };
  const rings = zones.map((z) => square(...z)), recipe = emptyRecipe('nest', { ring: rings[0], rings: rings.slice(1), base });
  const count = (it) => planSteps({ shapes: it.shapes, route: it.route, thrown: [], faction: 'res', data }), go = (it) => recalc({ recipe, plan: it, data, faction: 'res', anew: true });
  const first = go({ shapes: [], route: null, area: null }).next, { layers } = go(first).stats;
  assert.ok(layers > 10, `${layers} layers`);
  for (const role of ['out', 'in']) {
    const roled = { ...first, ...setRole({ shapes: first.shapes, route: first.route }, base[1], role) }, got = go(roled), it = got.same ? roled : got.next, now = count(it), a = now.plan.portals.find((p) => p.key === coordKey(base[1]));
    assert.deepEqual([got.stats.layers, got.stats.bare, now.total.bad.length, now.total.fields], [layers, [], 0, count(first).total.fields], role);
    assert.deepEqual(role === 'out' ? [a.out, a.inc > 0] : [a.out, a.inc > 8], [role === 'out' ? 8 : 0, true]);
  }
  // both of them alike: the link between them is still thrown
  for (const role of ['out', 'in']) {
    const both = base.reduce((q, p) => ({ ...q, ...setRole({ shapes: q.shapes, route: q.route }, p, role) }), first);
    assert.equal(go(both).stats.layers, layers, `both ${role}`);
  }
  // a zone with nothing to nest is told of
  const bare = recalc({ recipe: { ...recipe, rings: [...recipe.rings, square(6000, 9000, 6500, 9500)], names: ['', '', '', 'Парк'] }, plan: { shapes: [], route: null, area: null }, data, faction: 'res' });
  assert.deepEqual(bare.stats.bare, [3]);
  assert.match(notesText(bare, ['Зона 1', 'Зона 2', 'Зона 3', 'Парк'], 'nest')[0], /^Нет вершин в зонах: Парк\./);
});

test('a portal left out doesn\'t come back once its links have fallen', () => {
  let seen = 0;
  for (const [type, more] of [['star', { way: 'fan' }], ['star', { way: 'wheel' }], ['max', { pass: 'once' }]]) for (let seed = 1; seed <= 6; seed++) {
    const d = district({ kind: KINDS[seed % 4], n: 20, side: 1000, seed, neutral: 0 }), hub = middle(d), at = (k) => d.portals.find((p) => coordKey(p) === k);
    const one = recalc({ recipe: emptyRecipe(type, { ring: d.ring, ...(type === 'star' && { base: [hub] }), ...more }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' }).next;
    const todo = steps(one, [], d).steps.flatMap((s) => s.links), half = todo.slice(0, Math.ceil(todo.length / 2)), stand = half.map((e) => ({ id: e.id, a: at(e.from.key), b: at(e.to.key), faction: 'res' }));
    const out = at(half.flatMap((e) => [e.from.key, e.to.key]).find((k) => type !== 'star' || k !== coordKey(hub))), key = coordKey(out);
    const recipe = { ...recipeOf({ type, area: one.area, shapes: one.shapes }, d.portals), out: [out] };
    const two = recalc({ recipe, plan: { ...one, area: cleanRecipe(recipe) }, data: { ...d, links: stand }, faction: 'res', thrown: half.map((e) => e.id) }).next;
    if (!two) continue;
    // the other faction takes it
    const links = stand.filter((l) => coordKey(l.a) !== key && coordKey(l.b) !== key), data = { ...d, links, portals: d.portals.map((p) => (p === out ? { ...p, faction: 'enl' } : p)) };
    const three = recalc({ recipe: recipeOf({ type, area: two.area, shapes: two.shapes }, d.portals), plan: two, data, faction: 'res', thrown: links.map((l) => l.id).filter((id) => idsOf(two).has(id)), anew: true });
    if (!three.next) continue;
    seen++;
    assert.deepEqual([...idsOf(three.next)].filter((id) => id.includes(key)), [], `${type} ${JSON.stringify(more)} ${seed}`);
  }
  assert.ok(seen > 9);
});

test('a layer with a side that stood before the plan is counted', () => {
  const [a, b] = [portalAt('a', 0, 0), portalAt('b', 1000, 0)], tops = [300, 600, 900].map((y, i) => portalAt('t' + i, 500, y));
  const d = { portals: [a, b, ...tops], links: [{ id: 'own', a: tops[1], b: a, faction: 'res' }], fields: [], ring: square(-50, 100, 1050, 1000) };
  const got = recalc({ recipe: emptyRecipe('nest', { ring: d.ring, base: [a, b] }), plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' });
  assert.equal(got.stats.layers, 3);
});
