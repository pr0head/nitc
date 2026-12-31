// A portal said to throw («Кидает») in a plan worked out: one crew comes to it twice at most, at the beginning
// and at the end, and the list stays as it is while the plan is built.
import test from 'node:test';
import assert from 'node:assert/strict';
import { coordKey } from '../src/game/link-rules.js';
import { arrowPlaces, numbersText } from '../src/plugins/draw-linkplan.js';
import { createWalk } from '../src/plugins/link-walk.js';
import { dropOrder, edgesOf, keepOrder, sayEdge, sayRole, setEdge, setRole } from '../src/plugins/plan-edits.js';
import { endPlace } from '../src/plugins/plan-prices.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { emptyRecipe } from '../src/plugins/plan-recipe.js';
import { GOES, planSteps } from '../src/plugins/plan-steps.js';
import { rng } from './fixtures/random-plans.js';

const TYPES = { nest: ['nest', {}], fan: ['star', { way: 'fan' }], wheel: ['star', { way: 'wheel' }] };
const ring = [[55.699, 37.599], [55.699, 37.651], [55.731, 37.651], [55.731, 37.599]].map(([lat, lng]) => ({ lat, lng }));
function zone(seed, mine) {
  const r = rng(seed), n = 14 + r.int(20);
  const portals = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'p' + i, lat: +(55.7 + r.next() * 0.03).toFixed(6), lng: +(37.6 + r.next() * 0.05).toFixed(6), faction: mine ? 'res' : 'neu', level: mine ? 8 : 1, resoCount: mine ? 8 : 0 }));
  return { portals, links: [], fields: [], observedAt: 1 };
}
// → the plan with its anchors said to throw; begin: the number of the portal to begin at
function planOf(what, data, throwers = 1, begin = null) {
  const [type, more] = TYPES[what], base = data.portals.slice(0, type === 'nest' ? 2 : 1), recipe = emptyRecipe(type, { ring, base, ...more });
  let it = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data, faction: 'res', anew: true }).next;
  for (const p of base.slice(0, throwers)) it = setRole({ shapes: it.shapes, route: it.route }, p, 'out');
  if (begin != null) it = setEdge(it, 'start', data.portals[begin]);
  return { input: { shapes: it.shapes, route: it.route, thrown: [], faction: 'res', data }, throwers: base.slice(0, throwers).map(coordKey) };
}
// worked out with the first anchor said to throw, then «Авто» again: the throws are as they were worked out
function formerOf(what, data, begin = null) {
  const [type, more] = TYPES[what], base = data.portals.slice(0, type === 'nest' ? 2 : 1), recipe = emptyRecipe(type, { ring, base, ...more });
  const free = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data, faction: 'res', anew: true }).next, said = setRole(free, base[0], 'out');
  const made = recalc({ recipe, plan: { ...free, shapes: [], route: said.route }, data, faction: 'res', anew: true }).next;
  const it = begin == null ? made : setEdge(made, 'start', data.portals[begin]), input = { thrown: [], faction: 'res', data };
  return { recipe, base, area: made.area, said: { ...input, shapes: it.shapes, route: it.route }, bare: { ...input, ...setRole(it, base[0], null) }, freed: { ...input, ...sayRole({ ...input, ...it }, base[0], null) } };
}
const visits = (now, key) => now.steps.filter((s) => s.portal.key === key && s.todo.length).length;

test('a portal that throws is come to twice at most; a nest and a wheel lose nothing by that', () => {
  for (let seed = 1; seed <= 12; seed++) for (const what of Object.keys(TYPES)) for (const mine of [false, true]) {
    const data = zone(seed, mine), tell = `${what} ${seed} ${mine}`, { input, throwers } = planOf(what, data), now = planSteps(input);
    for (const key of throwers) assert.ok(visits(now, key) <= 2, `${tell}: ${visits(now, key)}`);
    assert.deepEqual(now.total.bad, [], tell);
    const free = planSteps({ ...input, route: null }).total.fields;
    if (what === 'fan') assert.ok(now.total.fields >= free * 0.9, `${tell}: ${free} → ${now.total.fields}`);
    else assert.equal(now.total.fields, free, tell);
  }
});

test('nothing but the base is thrown at the first visit while the other portals are to be taken', () => {
  const { input, throwers: [key] } = planOf('nest', zone(3, false)), now = planSteps(input), base = coordKey(input.data.portals[1]);
  const own = now.steps.filter((s) => s.portal.key === key && s.todo.length);
  assert.deepEqual(own.slice(0, -1).flatMap((s) => s.todo.map((e) => e.to.key)).filter((k) => k !== base), []);
  assert.equal(now.steps.at(-1), own.at(-1));
});

test('«Авто» after «Кидает»: nobody is sent back and forth, no field is lost, and the way is no longer', () => {
  for (let seed = 1; seed <= 12; seed++) for (const what of ['nest', 'wheel']) for (const begin of [null, 0]) {
    const data = zone(seed, false), tell = `${what} ${seed} ${begin}`, { base, said, bare } = formerOf(what, data, begin), key = coordKey(base[0]);
    const was = planSteps(said), left = planSteps(bare), pinned = keepOrder(bare, left.steps), dropped = planSteps({ ...bare, ...dropOrder({ ...bare, ...pinned }) }), free = planSteps({ ...said, ...sayRole(said, base[0], null) });
    for (const now of [dropped, free]) {
      assert.ok(visits(now, key) <= 2, `${tell}: ${visits(now, key)}`);
      assert.deepEqual([now.total.fields, now.total.bad], [was.total.fields, []], tell);
    }
    assert.ok(free.total.path <= left.total.path + 1, tell);
    // a role of the other anchor sets it right too
    if (base[1]) for (const role of ['in', 'out']) { const now = planSteps({ ...bare, ...sayRole(bare, base[1], role) }); assert.ok(visits(now, key) <= 2, `${tell} ${role}`); assert.equal(now.total.fields, was.total.fields, `${tell} ${role}`); }
    // one portal in a row is one step
    for (const now of [was, dropped, free]) now.steps.forEach((s, i) => assert.ok(!s.todo.length || !now.steps[i + 1]?.todo.length || now.steps[i + 1].portal.key !== s.portal.key, tell));
  }
});

test('worked out anew with a portal to begin at: a longer way is not kept for beginning with a throw there', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const data = zone(seed, false), { recipe, area, bare } = formerOf('nest', data, 0), plan = { shapes: bare.shapes, route: bare.route, area };
    const { next } = recalc({ recipe, plan, data, faction: 'res', anew: true }), fresh = recalc({ recipe, plan: { ...plan, shapes: [] }, data, faction: 'res', anew: true }).next;
    const path = (it) => planSteps({ ...bare, shapes: it.shapes, route: it.route }).total.path;
    assert.ok(path(next) <= path(fresh) + 1, `${seed}: ${path(next)} > ${path(fresh)}`);
  }
});

test('roles, the beginning and the end pressed in any order: no field is lost, nobody goes back and forth', () => {
  let ends = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const r = rng(seed), data = zone(1 + r.int(20), r.chance(0.3)), { base, bare } = formerOf('nest', data), keys = r.chance(0.3) ? null : new Map(data.portals.map((p) => [p.id, r.int(3)]));
    for (const p of data.portals) if (r.chance(0.4)) Object.assign(p, { faction: 'res', level: 8, resoCount: 8 });
    let it = { ...bare, keys }, tell = 'seed ' + seed;
    const whole = planSteps(it).total.fields;
    if (whole < 12) continue; // a nest of a few layers has no base to speak of
    for (let k = 0; k < 6; k++) {
      const p = r.pick(base), which = r.pick(['start', 'end']), role = r.pick(['in', 'out', null]);
      if (r.chance(0.5)) { it = { ...it, ...sayEdge(it, which, p) }; tell += ` ${which} ${p.id}`; } else { it = { ...it, ...sayRole(it, p, role) }; tell += ` ${p.id} ${role}`; }
      const now = planSteps(it), { start, end } = edgesOf(it.route);
      assert.deepEqual([now.total.fields, now.total.bad], [whole, []], tell);
      for (const b of base) assert.ok(visits(now, coordKey(b)) <= 2, tell);
      ends += !!start && !!end;
    }
  }
  assert.ok(ends > 60, String(ends));
});

test('portals ready with their keys in hand: once is enough', () => {
  const data = zone(3, true), { input, throwers: [key] } = planOf('nest', data), now = planSteps({ ...input, keys: new Map(data.portals.map((p) => [p.id, 1])) });
  assert.equal(visits(now, key), 1);
  assert.equal(now.total.fields, planSteps(input).total.fields);
});

test('both anchors throw: twice at most to each', () => {
  for (let seed = 1; seed <= 12; seed++) for (const mine of [false, true]) {
    const data = zone(seed, mine), { input, throwers } = planOf('nest', data, 2);
    for (const keys of [null, new Map(data.portals.map((p) => [p.id, 1]))]) {
      const now = planSteps({ ...input, keys });
      for (const key of throwers) assert.ok(visits(now, key) <= 2, `${seed} ${mine}`);
      assert.deepEqual(now.total.bad, [], `${seed} ${mine}`);
    }
  }
});

test('the portal to begin at is the first of the list whenever there is something to do there', () => {
  for (let seed = 1; seed <= 12; seed++) for (const what of Object.keys(TYPES)) for (const count of what === 'nest' ? [0, 1, 2] : [0, 1]) for (const begin of what === 'nest' || what === 'bare' ? [0, 1, 2] : [0, 2]) {
    const data = zone(seed, false), tell = `${what} ${seed} ${count} ${begin}`, { input, throwers } = planOf(what, data, count, begin);
    const now = planSteps({ ...input, keys: new Map(data.portals.map((p) => [p.id, 0]))}), key = coordKey(data.portals[begin]);
    if (!now.plan.portals.some((p) => p.key === key)) continue; // not of the plan
    assert.equal(now.steps[0].portal.key, key, tell);
    if (begin === 2) continue;
    assert.deepEqual(now.total.bad, [], tell);
    // taken, and come back to once
    for (const k of throwers) assert.ok(now.steps.filter((s) => s.portal.key === k).length <= (k === key ? 2 : 3), tell);
  }
});

test('the portal to begin at is the first whatever is marked at another one', () => {
  for (let seed = 1; seed <= 12; seed++) for (const count of [0, 1]) {
    const data = zone(seed, false), { input } = planOf('nest', data, count), keys = new Map(data.portals.map((p) => [p.id, 0])), was = planSteps({ ...input, keys });
    for (const s of was.steps.slice(0, 2)) for (const t of s.tasks) {
      const walk = createWalk({ load: () => [], save() {}, saveHold() {}, team: () => 'res' });
      walk.start('p', input.shapes, 1, null);
      walk.press({ t, s, now: was, at: 1 });
      for (const p of data.portals.slice(0, 2)) {
        const now = planSteps({ ...input, ...setEdge(input, 'start', p), keys, tasks: walk.tasks }), there = now.steps.filter((x) => x.portal.key === coordKey(p));
        if (there.some((x) => x.tasks.some((y) => !y.mark))) assert.equal(now.steps.find((x) => !x.done).portal.key, coordKey(p), `${seed} ${count} ${t.key}`);
      }
    }
  }
});

test('the list pinned: the same steps, and either anchor can be put first, at the price told', () => {
  for (let seed = 1; seed <= 12; seed++) for (const count of [0, 1, 2]) for (const begin of [null, 0, 1]) {
    const data = zone(seed, false), { input: it } = planOf('nest', data, count, begin), input = { ...it, keys: new Map(data.portals.map((p) => [p.id, 0])) }, tell = `${seed} ${count} ${begin}`;
    const list = (now) => now.steps.map((s) => [s.portal.key, s.stop ? 'stop' : s.todo.map((e) => e.to.key).join()].join('>')), was = planSteps(input), pinned = { ...input, ...keepOrder(input, was.steps) }, now = planSteps(pinned);
    assert.ok(now.own);
    assert.deepEqual(list(now), list(was), tell);
    for (const p of data.portals.slice(0, 2)) {
      const to = endPlace(now, 'start', coordKey(p));
      if (!to) { assert.equal(now.steps[0].portal.key, coordKey(p), tell); continue; }
      const next = planSteps({ ...pinned, ...keepOrder(pinned, to.steps) });
      assert.equal(next.steps[0].portal.key, coordKey(p), tell);
      assert.deepEqual([next.total.fields - now.total.fields, Math.round(next.total.path - now.total.path)], [to.fields, Math.round(to.path)], tell);
    }
  }
});

test('a base thrown back from the other anchor stays so once that one is taken', () => {
  const data = zone(3, false), { input } = planOf('nest', data, 0), base = (now) => now.plan.links.find((e) => [e.a.key, e.b.key].every((k) => [0, 1].some((i) => k === coordKey(data.portals[i]))));
  const from = data.portals.findIndex((p) => coordKey(p) === base(planSteps(input)).from.key), next = { ...input, ...setEdge(input, 'start', data.portals[from]) }, now = planSteps(next), e = base(now);
  assert.ok(e.back && e.to.key === coordKey(data.portals[from]));
  assert.equal(now.steps[1].portal.key, e.from.key);
  const ours = { ...data, portals: data.portals.map((p, i) => (i < 2 ? { ...p, faction: 'res', level: 8, resoCount: 8 } : p)) };
  assert.equal(base(planSteps({ ...next, data: ours, hold: new Map([[e.id, e.from.key]]) })).from.key, e.from.key);
  // the player's arrow is stronger, and so is the other's «Принимает»
  assert.equal(base(planSteps({ ...next, ...setRole(next, e.from, 'in') })).from.key, coordKey(data.portals[from]));
});

test('while it is built, portal after portal taken and marked, the rest of the list stays as it was', () => {
  for (let seed = 1; seed <= 8; seed++) for (const what of Object.keys(TYPES)) for (const [count, begin] of what === 'nest' ? [[1], [2], [0, 0], [0, 1], [1, 0], [1, 1], [2, 0], ['former'], ['former', 0]] : [[1], [1, 0], ['former']]) {
    const data = zone(seed, false), { input } = count === 'former' ? { input: formerOf(what, data, begin).freed } : planOf(what, data, count, begin), tell = `${what} ${seed} ${count} ${begin}`;
    const taken = new Set(), thrown = [], { steps: all, total: { fields: first } } = planSteps(input);
    // of more than 24 steps with the beginning said the ends are looked at only once it is begun
    if (begin != null && all.length > 24) continue;
    let was = null, goes = null, back = [];
    for (;;) {
      const portals = data.portals.map((p) => (taken.has(coordKey(p)) ? { ...p, faction: 'res', level: 8, resoCount: 8 } : p));
      const now = planSteps({ ...input, thrown, data: { ...data, portals }, hold: new Map([...(goes ? [[GOES, goes]] : []), ...back]), keys: new Map(data.portals.map((p) => [p.id, taken.has(coordKey(p)) ? 3 : 0])) });
      const left = now.steps.flatMap((s) => s.todo.map((e) => e.from.key + '>' + e.to.key));
      // a fan may still change the order of the links within a step
      const told = (list) => (what === 'fan' ? list.map((x, i) => [list.slice(0, i).filter((y, k) => y.split('>')[0] !== list[k + 1].split('>')[0]).length, x].join(' ')).sort() : list);
      if (was) assert.deepEqual(told(left), told(was.slice(1)), `${tell} after ${thrown.length}`);
      if (what === 'fan') assert.ok(now.total.fields >= first, tell); else assert.equal(now.total.fields, first, tell);
      if (!left.length) break;
      const next = now.steps.find((s) => s.todo.length);
      for (const s of now.steps.slice(0, now.steps.indexOf(next) + 1)) taken.add(s.portal.key);
      thrown.push(next.todo[0].id); was = left; goes = now.ends; back = now.plan.links.filter((e) => e.back).map((e) => [e.id, e.from.key]);
    }
  }
});

test('the arrows of links side by side stand apart, no farther than the middle of the link', () => {
  const link = (i, deg, d) => { const a = deg * Math.PI / 180; return { id: 'e' + i, from: 'p', angle: a, d, spot: (px) => ({ x: px * Math.cos(a), y: px * Math.sin(a) }) }; };
  const apart = (links) => { const at = arrowPlaces(links), p = links.map((e) => e.spot(at.get(e.id))); return Math.min(...p.flatMap((x, i) => p.slice(i + 1).map((y) => Math.hypot(x.x - y.x, x.y - y.y)))); };
  const fan = (n, step, d) => Array.from({ length: n }, (_, i) => link(i, i * step, d));
  assert.equal(arrowPlaces([link(0, 10, 500)]).get('e0'), 30);
  for (const [n, step] of [[8, 12], [8, 5], [8, 2], [4, 0.2]]) {
    const links = fan(n, step, 900), at = arrowPlaces(links);
    assert.ok(apart(links) >= 32, `${n} × ${step}°: ${apart(links)}`);
    for (const px of at.values()) assert.ok(px >= 30 && px <= 450);
  }
  assert.ok([...arrowPlaces(fan(3, 10, 100)).values()].every((px) => px <= 50));
  assert.equal(arrowPlaces([link(0, 0, 60)]).get('e0'), null);
});

test('the label of a portal with many steps: the first three, or those from the present one on', () => {
  const list = [1, 3, 7, 10, 13, 16, 19, 22], of = (n, here) => numbersText(list.slice(0, n), here);
  assert.deepEqual([1, 2, 3, 4, 8].map((n) => of(n)), ['1', '1, 3', '1, 3, 7', '1, 3, 7…', '1, 3, 7…']);
  assert.deepEqual([1, 7, 10, 19, 22, 5].map((here) => of(8, here)), ['1, 3, 7…', '1, 3, 7…', '…10, 13, 16…', '…16, 19, 22', '…16, 19, 22', '1, 3, 7…']);
  assert.equal(of(3, 7), '1, 3, 7');
});

test('the portal to finish at is never the first step instead, and the list stays as it is to the end', () => {
  // two fields over one side
  const at = (id, y, x) => ({ id, name: id, lat: 55.7 + y / 1000, lng: 37.6 + x / 1000, faction: 'res', level: 8, resoCount: 8 });
  const [A, B, C, D] = [at('A', 0, 0), at('B', 0, 10), at('C', 6, 5), at('D', 12, 4)], tri = (...v) => ({ type: 'polygon', color: '#a24ac3', latLngs: v.map(({ lat, lng }) => ({ lat, lng })) });
  const two = { shapes: [tri(A, B, C), tri(A, B, D)], route: null, thrown: [], faction: 'res', data: { portals: [A, B, C, D], links: [], fields: [], observedAt: 1 } };
  for (const p of [A, B, C, D]) {
    const got = planSteps({ ...two, ...sayEdge(two, 'end', p) }), of = got.steps.filter((s) => s.portal.key === coordKey(p) && s.todo.length);
    if (of.length) assert.equal(got.steps.filter((s) => s.todo.length).at(-1), of.at(-1), p.id);
  }
  // one pass: throw after throw
  let asked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const data = zone(seed, true), one = recalc({ recipe: emptyRecipe('max', { ring, pass: 'once' }), plan: { shapes: [], route: null, area: null }, data, faction: 'res', anew: true }).next;
    const input = { shapes: one.shapes, route: one.route, thrown: [], faction: 'res', data }, free = planSteps(input), first = free.steps.find((s) => s.todo.length).portal.key;
    for (const s of free.steps.filter((x) => x.todo.length && x.portal.key !== first).slice(0, 4)) {
      const said = { ...input, ...sayEdge(input, 'end', s.portal) }, got = planSteps(said), order = (x) => x.steps.flatMap((q) => q.todo.map((e) => e.id)), all = order(got);
      asked++;
      // the one with the link most fields share stays where it was: put off, it would lose them
      const list = got.steps.filter((q) => q.todo.length), i = list.findIndex((q) => q.portal.key === s.portal.key);
      assert.ok(i === list.length - 1 || i === free.steps.indexOf(s), `${seed} ${s.portal.id}: ${i}`);
      if (got.total.bad.length) continue;
      const hold = new Map([[GOES, got.ends]]);
      for (const n of [1, Math.ceil(all.length / 2)]) assert.deepEqual(order(planSteps({ ...said, thrown: all.slice(0, n), hold })), all.slice(n), `${seed} ${s.portal.id} after ${n}`);
    }
  }
  assert.ok(asked > 20);
});
