// The virus the app advises against the links of the player's own faction: what the sky used to offer, told
// by the steps now, and chosen for nobody
import test from 'node:test';
import assert from 'node:assert/strict';
import { isKept, mapLinks, planSteps } from '../src/plugins/plan-steps.js';
import { planProblems } from '../src/plugins/plan-problems.js';
import { razePick } from '../src/plugins/plan-raze.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { stepsText } from './fixtures/same-steps.js';
import { flipWords } from '../src/plugins/run-words.js';
import { randomWar, rng, withStray } from './fixtures/random-plans.js';
import { offerBefore } from './fixtures/offer-before.js';
import { portalAt } from './fixtures/districts.js';

// wars with some links of the player's own thrown across the plan
function* wars(n) {
  for (let seed = 1; n; seed++) {
    const r = rng(seed);
    let war = randomWar(r), strays = 0;
    for (let i = 0; i < 6; i++) { const more = withStray(r, war, planSteps(war.input).throws); if (more) { war = more; strays++; } }
    // which end a link was thrown from tells nothing
    war.input.data.links.forEach((l, i) => { if (i % 2) [l.a, l.b] = [l.b, l.a]; });
    if (strays) { n--; yield { seed, war, r }; }
  }
}
const advised = (input) => planSteps({ ...input, advise: true });
const across = (input, now) => { const hs = new Set(now.hurdles.filter((h) => !h.field).map((h) => h.id)); return mapLinks(input.data).filter((q) => hs.has(q.key)); };

test('the portals advised are as many as the sky offered, and every link of one\'s own falls with one of them', () => {
  let several = 0;
  for (const { seed, war } of wars(150)) {
    const now = advised(war.input), own = now.hurdles.filter((h) => h.mine && !h.field && !h.portal);
    const old = offerBefore(across(war.input, now), now, 'res').filter((p) => p.own), told = new Set(own.map((h) => h.advice.key));
    assert.equal(told.size, old.length, `seed ${seed}`);
    for (const h of own) assert.ok(h.ends.some((p) => p.key === h.advice.key), `seed ${seed}: an end of its own`);
    several += old.length > 1 && own.length > old.length;
  }
  assert.ok(several > 10, 'one portal for several links is among them');
});

test('not asked for it isn\'t there; asked for it changes nothing else', () => {
  for (const { seed, war } of wars(60)) {
    const plain = planSteps(war.input), now = advised(war.input);
    assert.ok(plain.hurdles.every((h) => !('advice' in h)), `seed ${seed}`);
    assert.ok(now.hurdles.some((h) => h.advice));
    for (const h of now.hurdles) if (h.advice) { assert.equal(h.portal, null, 'it stays all the same'); assert.deepEqual(h.from, []); delete h.advice; }
    assert.equal(stepsText(now), stepsText(plain), `seed ${seed}`);
  }
});

test('answered it is advised no more; those of others and the rest keep theirs', () => {
  for (const { war } of wars(30)) {
    const now = advised(war.input), h = now.hurdles.find((x) => x.advice), change = setRaze(war.input, [h], null);
    const then = advised({ ...war.input, ...change }), same = then.hurdles.find((x) => x.id === h.id);
    assert.equal(same.advice, undefined);
    assert.ok(then.hurdles.every((x) => !x.advice || (x.mine && x.said === undefined)));
  }
});

// ---- what the player keeps ----
test('nothing kept: the steps are those without it, on random plans; something kept: only the advice for the rest is other', () => {
  let moved = 0, idle = 0;
  for (const { seed, war, r } of wars(150)) {
    const now = advised(war.input), text = (x) => { for (const h of x.hurdles) { delete h.advice; delete h.kept; } return stepsText(x); }, advice = (x) => x.hurdles.map((h) => [h.id, h.advice?.key, 'kept' in h]);
    for (const kept of [[], ['no such']]) { const same = advised({ ...war.input, kept }); assert.deepEqual(advice(same), advice(now), `seed ${seed}`); assert.equal(stepsText(same), stepsText(now)); }
    const mine = now.hurdles.filter((h) => h.mine), kept = mine.filter(() => r.chance(0.4)).map((h) => h.id), then = advised({ ...war.input, kept: [...kept, ...now.hurdles.filter((h) => !h.mine).map((h) => h.id)] });
    assert.deepEqual(then.hurdles.filter((h) => h.kept).map((h) => h.id), kept, `seed ${seed}: one's own alone`);
    const stay = then.hurdles.filter(isKept), lost = new Set(stay.flatMap((h) => h.over)), fells = (p) => stay.some((h) => h.ends.some((q) => q.key === p.key));
    for (const h of then.hurdles.filter((x) => x.mine)) {
      if (h.kept || h.over.every((id) => lost.has(id))) { assert.equal(h.advice, undefined, `seed ${seed}`); idle += !h.kept; continue; }
      assert.ok(h.advice && (!fells(h.advice) || h.ends.every(fells)), `seed ${seed}: spared, if another end does`);
      moved += h.advice.key !== now.hurdles.find((x) => x.id === h.id).advice.key;
    }
    assert.equal(text(then), text(now), `seed ${seed}`);
  }
  assert.ok(moved > 5 && idle > 20, [moved, idle].join());
});

test('a portal what is kept falls with: advised if every end is such; with the virus picked it is kept no more', () => {
  const at = (id, x, y) => portalAt(id, x, y), [A, B, C, T, P, S] = [at('A', 0, 0), at('B', 1000, 0), at('C', 500, 900), at('T', 320, 200), at('P', 200, -500), at('S', 300, 1000)];
  const link = (a, b) => ({ id: a.id + b.id, a, b, faction: 'res' }), id = (a, b) => planSteps({ ...base, data: { ...base.data, links: [link(a, b)] } }).hurdles[0].id;
  const base = { shapes: [{ type: 'polygon', color: '#a24ac3', latLngs: [A, B, C] }], route: null, thrown: [], faction: 'res', data: { portals: [A, B, C, T, P, S], corners: [], links: [], fields: [], names: new Map(), wholes: new Map(), sinces: new Map() } };
  const input = { ...base, data: { ...base.data, links: [link(T, S), link(T, P)] } }, ts = id(T, S), tp = id(T, P), of = (now, x) => now.hurdles.find((h) => h.id === x);
  assert.deepEqual(advised(input).hurdles.map((h) => h.advice.id), ['T', 'T']);
  assert.equal(of(advised({ ...input, kept: [ts] }), tp).advice.id, 'P');
  // a link at the other end too, in the way of another throw: there is no way round
  const [D, E, F] = [at('D', 100, -900), at('E', 700, -700), at('F', 400, -1200)], two = { ...input, shapes: [...input.shapes, { type: 'polyline', color: '#a24ac3', latLngs: [D, E] }], data: { ...input.data, portals: [...input.data.portals, D, E, F], links: [link(T, P), link(T, S), link(P, F)] } };
  const kept = advised(two).hurdles.map((h) => h.id).filter((x) => x !== tp), now = advised({ ...two, kept });
  assert.equal(kept.length, 2);
  assert.ok(['T', 'P'].includes(of(now, tp).advice.id));
  // none is spared: the one the fewer of them fall with, whichever it is
  const G = at('G', 420, 1100);
  for (const more of ['T', 'P']) {
    const data = { ...two.data, portals: [...two.data.portals, G], links: [...two.data.links, more === 'T' ? link(T, G) : link(P, at('H', 500, -1200))] }, all = { ...two, data }, others = advised(all).hurdles.map((h) => h.id).filter((x) => x !== tp);
    assert.equal(others.length, 3);
    assert.equal(of(advised({ ...all, kept: others }), tp).advice.id, more === 'T' ? 'P' : 'T');
  }
  const h = of(advised(input), tp), change = setRaze(input, [h], h.ends.find((p) => p.id === 'T')), then = advised({ ...input, ...change, kept: [ts] });
  assert.deepEqual([of(then, ts).kept, isKept(of(then, ts)), of(then, ts).portal.id], [true, false, 'T']);
  const left = of(advised({ ...input, ...setRaze(input, [of(advised(input), ts)], null), kept: [ts] }), ts);
  assert.equal('kept' in left, false, 'left to others: that is another answer');
});

test('«Оставить» stays the first, the advised portal is told of; links that fall with one are one block', () => {
  const { war } = [...wars(150)].find(({ war }) => { const by = Object.groupBy(advised(war.input).hurdles.filter((h) => h.advice), (h) => h.advice.key); return Object.values(by).some((x) => x.length > 1) && Object.keys(by).length > 1; });
  const now = advised(war.input), stays = planProblems({ now, data: war.input.data }).filter((p) => p.code === 'stays');
  assert.equal(stays.length, new Set(now.hurdles.filter((h) => h.advice).map((h) => h.advice.key)).size);
  for (const { hurdles } of stays) {
    const options = [...razePick(now, hurdles).matchAll(/<option[^>]*>([^<]*)/g)].map(([, text]) => text);
    assert.equal(options[0], 'Оставить');
    assert.equal(options.filter((x) => x.endsWith(' · советуем')).length, 1);
    assert.match(options.find((x) => x.endsWith(' · советуем')), new RegExp(`^Вирус на «${hurdles[0].advice.name}»`));
  }
});

test('«Не получается» of the linking marks the same portal among its two ways', () => {
  assert.deepEqual(['Кафе', 'Музей'].map((name) => flipWords({ fall: 0, fields: 0 }, { name }, name === 'Музей').text), ['Вирус на «Кафе»', 'Вирус на «Музей» · советуем']);
});
