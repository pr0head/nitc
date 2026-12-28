import test from 'node:test';
import assert from 'node:assert/strict';
import { changeRoute } from '../src/plugins/plan-route.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { linkBlockText, planSteps } from '../src/plugins/plan-steps.js';
import { soloMean } from '../src/plugins/link-plan.js';
import { cardsWanted, planProblems, wantsItems } from '../src/plugins/plan-problems.js';
import { coordKey as key, linkKey, linkRangeM } from '../src/game/link-rules.js';

// a thousandth of a degree north is 111 m
const at = (id, lat, lng, faction = 'res', more) => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: faction === 'neu' ? 0 : 8, resoCount: faction === 'neu' ? 0 : 8, ...more });
const line = (a, b, nitc) => ({ type: 'polyline', latLngs: [a, b].map(({ lat, lng }) => ({ lat, lng })), ...(nitc && { nitc }) });
const tri = (...v) => ({ type: 'polygon', latLngs: v.map(({ lat, lng }) => ({ lat, lng })) });
const from = (a, b, step) => line(a, b, { dir: [1], ...(step && { step: [step] }) });
const link = (a, b, faction = 'enl') => ({ id: a.id + b.id, a, b, faction });
const field = (v, faction = 'enl') => ({ id: v.map((p) => p.id).join(''), v, faction });
const world = (portals, over = {}) => ({ portals, corners: [], links: [], fields: [], names: new Map(), whole: () => 1, ...over });
const keys = (free = {}, caps = {}, spent = {}) => ({ free: (id) => free[id] ?? 0, caps: (id) => caps[id] ?? 0, left: (id) => Math.max(0, (free[id] ?? 0) + (caps[id] ?? 0) - (spent[id] ?? 0)) });
const plenty = { free: () => 99, caps: () => 0, left: () => 99 };
const look = (shapes, data, { route, thrown, faction = 'res', ...over } = {}) => {
  const now = planSteps({ shapes, data, route, thrown, faction, stock: over.stock ? over.stock.left : () => null });
  return planProblems({ now, data, level: 8, stock: plenty, ...over });
};
const codes = (list) => list.map((p) => p.code);
const star = (hub, n, r = 4) => Array.from({ length: n }, (_, i) => at('s' + i, hub.at + r * Math.cos(i), r * Math.sin(i) * 1.7));

const [A, B, C, D] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('D', 2, 5)];
const X = at('X', -5, 5, 'enl'), Y = at('Y', 20, 5, 'enl');

test('П nothing is wrong: the list is empty', () => {
  assert.deepEqual(look([tri(A, B, C)], world([A, B, C])), []);
  assert.deepEqual(look([tri(A, B, C)], world([A, B, C]), { self: 2 }), [{ code: 'self', n: 2 }]);
});

test('П links and fields in the way, theirs and ours; all that one portal ends is one row', () => {
  const [one] = look([tri(A, B, C)], world([A, B, C], { links: [link(X, Y)] }));
  assert.deepEqual([one.code, one.hurdles.length, one.step.n, one.portal.key], ['raze', 1, 1, key(X)]);
  const base = [at('W', -10, -20, 'enl'), at('V', -10, 40, 'enl')], far = (i) => at('T' + i, 40 + i, 5, 'enl');
  const fields = Array.from({ length: 10 }, (_, i) => field([...base, far(i)]));
  const rows = look([tri(A, B, C)], world([A, B, C], { fields }));
  assert.deepEqual([codes(rows), rows[0].hurdles.length], [['raze'], 10]);
  const mixed = look([tri(A, B, C)], world([A, B, C], { fields: [field([X, base[0], far(1)])], links: [link(X, Y), link(X, at('Y2', 20, 6, 'enl'))] }));
  assert.deepEqual([codes(mixed), mixed[0].hurdles.map((h) => h.field)], [['raze'], [false, false, false]]); // a side of the field is a link too, and the field falls with it
  assert.deepEqual(codes(look([tri(A, B, C)], world([A, B, C], { links: [link(at('P', -5, 5), at('Q', 20, 5), 'res')] }))), ['stays']);
  const own = look([tri(A, B, C)], world([A, B, C], { fields: [field([...base, far(1)], 'res')] }));
  assert.deepEqual([codes(own), own[0].hurdles[0].under.size, own[0].step], [['stays'], 3, null]);
  // a thrown link is in nobody's way any more
  assert.deepEqual(look([from(A, B)], world([A, B], { links: [link(X, Y)] }), { thrown: [linkKey(A, B)] }), []);
});

test('П a field goes by its own link that is in the way, and is not told of; by itself in the way it is', () => {
  // X – Y crosses the plan, the third corner is far to the side: all of the plan is under the field
  const [E, F, G] = [at('E', -5, 5, 'enl'), at('F', 30, 8, 'enl'), at('G', -5, -60, 'enl')], shapes = [tri(A, B, C)], ef = linkKey(E, F);
  for (const faction of ['enl', 'res']) {
    const data = world([A, B, C], { fields: [field([E, F, G], faction)] }), input = { shapes, data, faction: 'res', advise: true }, now = planSteps(input), mine = faction === 'res';
    const f = now.hurdles.find((h) => h.field), h = now.hurdles.find((x) => x.id === ef), rows = (more) => look(shapes, data, more).map((p) => [p.code, p.hurdles.filter((x) => x.field).length, p.hurdles.some((x) => x.id === ef)]);
    assert.ok(f && h && f.sides.includes(ef));
    assert.deepEqual(rows(), [[mine ? 'stays' : 'raze', 0, true]]);
    // left to others: nobody is sent to take the field down
    const all = now.hurdles.filter((x) => !x.field), route = setRaze(input, all, null).route, then = planSteps({ ...input, route });
    assert.deepEqual(rows({ route }), [['others', 0, true]]);
    assert.ok(then.hurdles.every((x) => x.others) && !then.steps.some((s) => s.tasks.some((t) => ['raze', 'virus'].includes(t.kind))));
    // what was said of the field before goes with a new word about its link; by itself it is told of
    const said = setRaze(input, [f], null).route;
    assert.ok(look(shapes, data, { route: said }).some((p) => p.code === 'others' && p.hurdles[0].field));
    const end = h.ends.find((p) => p.key === key(E)), taken = planSteps({ ...input, route: setRaze({ shapes, route: said }, [h], end).route });
    assert.deepEqual([taken.hurdles.find((x) => x.field).said, taken.hurdles.every((x) => x.portal?.key === key(E))], [undefined, true]);
    if (!mine) continue;
    // kept with its links, all of them: what is under it can't be thrown either
    const kept = planSteps({ ...input, kept: all.map((x) => x.id) });
    assert.ok(kept.hurdles.every((x) => x.kept)); assert.equal(planSteps({ ...input, kept: [f.id] }).hurdles.some((x) => x.kept), false);
  }
});

test('П another portal picked for one of several: it parts from the rest; others and unknown ones by themselves', () => {
  const Y2 = at('Y2', 20, 6, 'enl'), data = world([A, B, C], { links: [link(X, Y), link(X, Y2)] }), shapes = [tri(A, B, C)];
  const input = { shapes, data, faction: 'res' }, now = planSteps(input), of = (more) => look(shapes, data, more).map((p) => [p.code, p.portal?.key ?? null, p.hurdles?.length]);
  assert.deepEqual(of(), [['raze', key(X), 2]]);
  const h = now.hurdles.find((x) => x.ends.some((p) => p.key === key(Y2)));
  assert.deepEqual(of({ route: setRaze(input, [h], h.ends.find((p) => p.key === key(Y2))).route }).map((x) => [x[0], x[2]]), [['raze', 1], ['raze', 1]]);
  assert.deepEqual(of({ route: setRaze(input, [h], null).route }), [['raze', of({ route: setRaze(input, [h], null).route })[0][1], 1], ['others', null, 1]]);
  assert.deepEqual(of({ faction: null }).slice(1), [['blocked', null, 2]]);
});

test('П viruses: a row only when there are fewer than it takes', () => {
  const [P, Q] = [at('P', -5, 5), at('Q', 20, 5)], data = world([A, B, C], { links: [link(P, Q, 'res')] });
  const route = changeRoute(null, (open, note) => { const ends = [note(P), note(Q)]; open.raze.set([...ends].sort().join('|'), { ends, portal: ends[0] }); });
  const go = (items) => look([tri(A, B, C)], data, { route, items }).filter((p) => p.code === 'virus');
  assert.deepEqual(go(new Map()), [{ code: 'virus', kind: 'jarvis', need: 1, have: 0 }]);
  assert.deepEqual([go(new Map([['jarvis', 1]])), go(null), go(new Map([['ada', 3]])).length], [[], [], 1]);
  assert.equal(wantsItems(look([tri(A, B, C)], data, { route })), true);
  assert.equal(wantsItems(look([tri(A, B, C)], data)), false);
});

test('П steps that can\'t be made, fields that won\'t be', () => {
  const plan = [from(A, B, 1), from(B, C, 2), from(C, A, 3), tri(A, B, C), from(D, A, 4)];
  const [step] = look(plan, world([A, B, C, D]));
  assert.deepEqual([step.code, step.step.portal.name, step.by.portal.name, linkBlockText({ by: step.by.n })], ['step', 'D', 'C', 'Под полем шага 3: отсюда не кинуть']);
  const under = look([tri(A, B, C), from(D, A)], world([A, B, C, D], { links: [link(A, B, 'res'), link(B, C, 'res'), link(C, A, 'res')], fields: [field([A, B, C], 'res')] }));
  assert.deepEqual([under[0].code, under[0].by, linkBlockText({ by: null })], ['step', null, 'Портал уже под полем']);
  // A–B last: the two fields over it close on one side, only the larger is made
  const E = at('E', 4, 5), nest = [tri(A, B, C), tri(A, B, E), from(C, A, 1), from(E, A, 2), from(C, B, 3), from(E, B, 4), from(A, B, 5)];
  const lost = look(nest, world([A, B, C, E])).filter((p) => p.code === 'lost');
  assert.deepEqual(lost.map((p) => [p.step.portal.name, p.n]), [['A', 2]]);
});

test('П outgoing: the slots of the card, else eight less the links on the map; none are taken on a portal not ours', () => {
  const H = at('H', 0, 0), points = Array.from({ length: 11 }, (_, i) => at('s' + i, 3 + i / 5, i - 5)), out = (n) => points.slice(0, n).map((p) => from(H, p));
  const row = (n, data, over) => look(out(n), data, over).find((p) => p.out)?.out;
  assert.equal(row(8, world([H, ...points])), undefined);
  assert.deepEqual(row(8, world([H, ...points], { links: [link(H, at('Z', -9, 0), 'res')] })), { need: 8, free: 7, sbul: 1, have: null });
  assert.equal(row(8, world([{ ...H, faction: 'enl' }, ...points], { links: [link(H, at('Z', -9, 0))] })), undefined);
  const card = (limit, used) => (id) => (id === 'H' ? { outgoing_limit: limit, outgoing_links: used, fully_deployed: true, max_link_range_m: 655360 } : null);
  assert.equal(row(8, world([H, ...points]), { card: card(16, 8) }), undefined);
  assert.deepEqual(row(8, world([H, ...points]), { card: card(16, 9), items: new Map([['softbank_very_rare', 2]]) }), { need: 8, free: 7, sbul: 1, have: 2 });
  // links already thrown take their slots
  assert.deepEqual(row(8, world([H, ...points]), { thrown: [linkKey(H, points[0])], card: card(8, 3) }), { need: 7, free: 5, sbul: 1, have: null });
  // what was thrown since the card, and what fell: the map has shown all of it later
  const told = (time, used) => (id) => (id === 'H' ? { ...card(8, used)(id), at: time } : null), whole = () => 20;
  const up = points.slice(0, 2).map((p) => link(H, p, 'res'));
  assert.deepEqual(row(9, world([H, ...points], { links: up, whole }), { card: told(10, 0) }), { need: 7, free: 6, sbul: 1, have: null });
  assert.deepEqual(row(9, world([H, ...points], { links: up, whole }), { card: told(10, 8) }), { need: 7, free: 6, sbul: 1, have: null });
  assert.deepEqual(row(9, world([H, ...points], { links: up, whole }), { card: told(30, 4) }), { need: 7, free: 4, sbul: 1, have: null }); // two of them the map lacks
});

test('П the range of one agent, L1 to L8', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(soloMean), [1, 1.5, 2.5, 3.5, 4, 4.75, 5.125, 5.625]);
  assert.deepEqual([Math.round(linkRangeM(soloMean(2)) / 100), Math.round(linkRangeM(soloMean(5)) / 1000), Math.round(linkRangeM(soloMean(8)) / 1000)], [8, 41, 160]);
  for (let level = 1; level <= 8; level++) {
    const range = linkRangeM(soloMean(level));
    for (const share of [0.99, 1.01]) {
      const G = at('G', 0, 0, 'neu'), F = at('F', range * share / 111195 * 1000, 0);
      const row = look([from(G, F)], world([G, F]), { level }).find((p) => p.range);
      assert.equal(!!row, share > 1, `L${level} ${share}`);
      if (row) assert.deepEqual([row.range.amps.length, row.range.amps[0].n], [1, 1]);
    }
  }
});

test('П a portal of ours reaches less than the player could make it: the level to raise it to', () => {
  const weak = at('A', 0, 0, 'res', { level: 3 }), F = at('F', 180, 0); // 20 km, P3 reaches 13
  const [row] = look([from(weak, F)], world([weak, F]));
  assert.deepEqual([row.range.mean, Math.round(row.range.reaches)], [3.4, 12960]);
  const card = () => ({ fully_deployed: true, max_link_range_m: 21000, outgoing_limit: 8, outgoing_links: 0 });
  assert.deepEqual(look([from(weak, F)], world([weak, F]), { card }), []);
  assert.deepEqual(look([from({ ...weak, faction: 'enl' }, F)], world([{ ...weak, faction: 'enl' }, F])), []); // it will be the player's own
  // amps stand there already: only the card knows
  const amped = at('A', 0, 0), away = at('F', 7200, 0); // 800 km, P8 reaches 655
  assert.equal(look([from(amped, away)], world([amped, away])).filter((p) => p.range).length, 1);
  assert.deepEqual(look([from(amped, away)], world([amped, away]), { card: () => ({ ...card(), max_link_range_m: 1_300_000 }) }), []);
  // too far for one agent whatever the mods
  const Z = at('Z', 40_000, 0);
  const far = look([from(weak, Z)], world([weak, Z]), { level: 2 }).find((p) => p.range);
  assert.deepEqual([far.range.amps, far.range.agents > 1], [null, true]);
});

test('П more than two mods are not one agent\'s to deploy', () => {
  const H = at('H', 0, 0), points = Array.from({ length: 11 }, (_, i) => at('s' + i, 3 + i / 5, i - 5));
  const used = (n) => () => ({ outgoing_limit: 8 + n, outgoing_links: 8 + n, fully_deployed: true, max_link_range_m: 1e6 });
  const go = (more) => look([...points.map((p) => from(H, p)), ...more], world([H, ...points, ...more.map((s, i) => at('m' + i, s.latLngs[1].lat, 0))]), { card: (id) => (id === 'H' ? used(0)() : null) }).find((p) => p.portal?.id === 'H');
  assert.deepEqual([go([]).out.sbul, go([]).alone], [2, true]);
  const many = Array.from({ length: 8 }, (_, i) => from(H, at('q' + i, -3 - i / 5, i - 4)));
  assert.deepEqual([go(many).out.sbul, go(many).alone], [3, false]);
});

test('П keys: portals of three throws and more, what is in capsules, what is missing', () => {
  const H = at('H', 0, 0), points = Array.from({ length: 5 }, (_, i) => at('s' + i, 3 + i / 5, i - 2)), onto = (n) => points.slice(0, n).map((p) => from(p, H));
  const row = (n, stock) => look(onto(n), world([H, ...points]), { stock }).find((p) => p.keys);
  assert.equal(row(2, keys()), undefined);
  assert.deepEqual([row(3, keys()).keys, row(3, keys()).ok], [{ need: 3, free: 0, caps: 0, miss: 3, unpack: 0 }, false]);
  assert.deepEqual([row(5, keys({ H: 1 }, { H: 10 })).keys, row(5, keys({ H: 1 }, { H: 10 })).ok], [{ need: 5, free: 1, caps: 10, miss: 0, unpack: 4 }, true]);
  assert.deepEqual(row(5, keys({ H: 3 }, { H: 1 }, { H: 1 })).keys, { need: 5, free: 2, caps: 1, miss: 2, unpack: 1 });
  // two problems of a portal are one row
  const weak = { ...H, level: 1 };
  const both = look([...onto(3), from(weak, at('F', 100, 0))], world([weak, ...points, at('F', 100, 0)]), { stock: keys() });
  assert.deepEqual([both.length, !!both[0].range, !!both[0].keys], [1, true, true]);
});

test('П what isn\'t known: portals, the inventory, vertices without a portal', () => {
  const bare = { ...B, resoCount: null, level: 0 };
  assert.deepEqual(codes(look([tri(A, B, C)], world([A, C], { corners: [bare] }))), ['unseen']);
  assert.deepEqual(codes(look([tri(A, B, C)], world([A, C], { corners: [bare] }), { faction: null })), ['agent']);
  assert.deepEqual(codes(look([tri(A, B, C)], world([A, B, C]), { stock: null })), ['stock']);
  assert.deepEqual(codes(look([tri(A, B, C)], world([A, B, C], { links: [link(A, B, 'res'), link(B, C, 'res'), link(C, A, 'res')] }), { stock: null })), []);
  const loose = look([tri(A, B, at('nowhere', 9.5, 5.5))], world([A, B]));
  assert.deepEqual([codes(loose), loose[0].portals.length], [['loose'], 1]);
  assert.deepEqual(codes(look([tri(A, B, at('nowhere', 9.5, 5.5))], world([A, B], { whole: () => 0 }))), []); // nobody has looked there
});

const taken = (faction, over) => { const s = tri(A, B, C); s.nitc = { capture: [{ id: 'T', name: 'Башня', lat: 55.72, lng: 37.61 }] }; return look([s], world([A, B, C, ...(faction ? [{ ...at('T', 20, 10, faction), lat: 55.72, lng: 37.61 }] : [])]), over); };
test('П portals to take before: known ones are steps, one not seen is a problem', () => {
  assert.deepEqual(codes(taken('enl')), []);
  assert.deepEqual(codes(taken('res')), []);
  const [row] = taken(null);
  assert.deepEqual([row.code, row.portals.map((p) => p.name)], ['unseen', ['Башня']]);
  assert.deepEqual(codes(taken(null, { faction: null })), ['agent']);
});

test('П the geometry lost with the portals to take is counted off; the rest of it stays', () => {
  // T is a vertex of an enemy field over D: once it is taken D throws
  const T = at('T', 20, 5, 'enl'), cover = field([at('W', -10, -20, 'enl'), at('V', -10, 40, 'enl'), T]);
  const s = line(D, C, { dir: [1], capture: [{ id: 'T', name: 'T', lat: T.lat, lng: T.lng }] });
  const go = (fields) => planSteps({ shapes: [s], data: world([C, D, T], { fields }), faction: 'res' });
  assert.deepEqual(go([cover]).steps.map((x) => [x.portal.name, x.bad]), [['T', null], ['D', null]]);
  const other = field([at('W', -10, -20), at('V', -10, 40), at('U', 30, 5)], 'res');
  assert.deepEqual(go([cover, other]).total.bad.length, 1);
});

test('the cards asked for: more links out than eight, or a throw the level doesn\'t prove', () => {
  const H = at('H', 0, 0), points = Array.from({ length: 11 }, (_, i) => at('s' + i, 3 + i / 5, i - 5)), F = at('F', 180, 0);
  const go = (shapes, portals, over) => { const data = world(portals, over); return cardsWanted(planSteps({ shapes, data, faction: 'res' }), data); };
  assert.deepEqual(go(points.slice(0, 8).map((p) => from(H, p)), [H, ...points]), []);
  assert.deepEqual(go(points.slice(0, 8).map((p) => from(H, p)), [H, ...points], { links: [link(H, X, 'res')] }), ['H']);
  assert.deepEqual(go(points.slice(0, 9).map((p) => from(H, p)), [H, ...points]), ['H']);
  assert.deepEqual(go([from({ ...A, level: 3 }, F)], [{ ...A, level: 3 }, F]), ['A']);
  assert.deepEqual(go([from({ ...A, level: 4 }, F)], [{ ...A, level: 4 }, F]), []);
  assert.deepEqual(go([from(at('N', 0, 0, 'enl', { level: 3 }), F)], [at('N', 0, 0, 'enl', { level: 3 }), F]), []);
});
