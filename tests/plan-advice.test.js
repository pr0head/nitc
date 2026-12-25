// The virus the app advises against the links of the player's own faction: what the sky used to offer, told
// by the steps now, and chosen for nobody
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapLinks, planSteps } from '../src/plugins/plan-steps.js';
import { planProblems } from '../src/plugins/plan-problems.js';
import { razePick } from '../src/plugins/plan-raze.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { stepsText } from './fixtures/same-steps.js';
import { flipWords } from '../src/plugins/run-words.js';
import { randomWar, rng, withStray } from './fixtures/random-plans.js';
import { offerBefore } from './fixtures/offer-before.js';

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
