// The steps of a plan counted aside: what goes to the worker and comes from it (plan-steps.js, plan-aside.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { planSteps, wrapSteps } from '../src/plugins/plan-steps.js';
import { bareSteps, createAside, createCounting, packed } from '../src/plugins/plan-aside.js';
import { seenOf } from '../src/plugins/link-plan.js';
import { coordKey } from '../src/game/link-rules.js';
import { randomWar, rng } from './fixtures/random-plans.js';
import { stepsText } from './fixtures/same-steps.js';
import { movingMap } from './fixtures/moving-map.js';
import { createApp, createWorkers } from './fixtures/aside-app.js';
import { priceFor } from '../src/plugins/plan-prices.js';
import { keepOrder, returnLinks, setEdge, setRaze, setRole, skipLinks, turnLink } from '../src/plugins/plan-edits.js';

// a war's input as it goes to the worker: no functions in it
const plain = (war, r) => {
  const { stock, naming, data, ...input } = war.input, all = new Map(data.portals.map((p) => [coordKey(p), 1 + r.int(9)]));
  return { ...input, keys: war.keys, names: new Map(), seen: seenOf(input.shapes, data), data: { ...data, wholes: all, sinces: new Map() } };
};

test('the steps that come from the worker answer as those counted here, all of them and every function', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed), input = plain(randomWar(r), r), data = packed(input.data);
    const now = planSteps(input), text = stepsText(now, { moves: true });
    const copy = structuredClone(bareSteps(planSteps(structuredClone({ ...input, data }))));
    assert.equal(stepsText(wrapSteps(copy, { ...input, data }), { moves: true }), text, 'seed ' + seed);
  }
});

// what the player does next, by the steps on screen → a change of the plan (plan-edits.js), {t} or {e} marked, or null
function whim(r, { input, now }, i) {
  const s = now.steps[i], p = r.pick(now.plan.portals), h = now.hurdles.length ? r.pick(now.hurdles) : null, x = r.next();
  if (x < 0.4) { const all = [...(s?.tasks ?? []).map((t) => ({ t })), ...(s?.links ?? []).map((e) => ({ e }))]; return all.length ? { press: r.pick(all) } : null; }
  if (x < 0.5) return { edit: turnLink(input, r.pick(now.plan.links)) };
  if (x < 0.6) return { edit: setRole(input, p, r.pick(['in', 'out', null])) };
  if (x < 0.7) return { edit: setEdge(input, r.pick(['start', 'end']), r.chance(0.3) ? null : p) };
  if (x < 0.8 && now.plan.links.length > 2) return { edit: skipLinks(input, now, [r.pick(now.plan.links).id]) };
  if (x < 0.85) return { edit: returnLinks(input, now.plan.skipped.map((e) => e.id)) };
  if (x < 0.95 && h) return { edit: setRaze(input, [h], r.pick([...h.ends, null, undefined])) };
  const open = now.steps.filter((q) => !q.done), step = open.length ? r.pick(open) : null, to = step && r.pick([null, ...now.places(step)]);
  return to ? { edit: keepOrder(input, to.steps, { set: step.links }) } : null;
}
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const text = (now) => stepsText(now);
const marks = ({ walk }) => JSON.stringify([[...walk.thrown], [...walk.tasks], [...walk.hold]]);

test('news one by one, each answered before the next: the steps, the marks and the step on screen are those of a count made at once', () => {
  let turns = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const r = rng(seed), war = randomWar(r), moving = movingMap(r, war), worker = createWorkers(), one = createApp({ war, worker }), two = createApp({ war });
    for (let k = 0; k < 14; k++) {
      const both = (does) => { does(one); while (worker.deliver()); does(two); };
      const what = k && r.chance(0.5) ? whim(r, two.now, two.i) : null;
      if (what?.press) {
        const { t, e } = what.press, at = r.chance(0.3) ? r.int(two.now.now.steps.length) : null;
        both((app) => { const s = app.now.now.steps[app.i]; app.press(t ? { t: s.tasks.find((x) => x.key === t.key) } : { e: s.links.find((x) => x.id === e.id) }); if (at != null && at < app.now.now.steps.length) app.go(at); });
      } else if (what) both((app) => app.edit(what.edit));
      else if (r.chance(0.15)) { const keys = r.chance(0.2) ? null : new Map(war.portals.map((p) => [p.id, r.int(4)])); both((app) => { app.keys = keys; app.recount(false); }); }
      else { const news = moving.next(); both((app) => app.news(news)); }
      const said = `seed ${seed}, ${k}`;
      assert.equal(text(one.now.now), text(two.now.now), said);
      assert.deepEqual([marks(one), one.i], [marks(two), two.i], said);
      turns++;
    }
    assert.deepEqual(one.errors, []);
  }
  assert.equal(turns, 2100);
});

test('news, edits, presses, other plans at any time, a worker late, fallen, silent or none: always the steps of one count and of the plan as it is, and in the end those of now', async () => {
  const quiet = console.error, stat = { late: 0, shown: 0, here: 0, fell: 0, none: 0, prices: 0 };
  console.error = () => {};
  try {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed + 9000), war = randomWar(r), moving = movingMap(r, war), worker = createWorkers(), app = createApp({ war, worker, patience: seed % 7 ? 1e9 : 3 });
      if (seed % 5 === 0) worker.fail = () => r.chance(0.5);
      const other = randomWar(rng(seed + 1e6)).input.shapes, prices = [];
      for (let k = 0; k < 30; k++) {
        const { now } = app, x = r.next(), what = now.now && x < 0.25 ? whim(r, now, app.i) : null, said = `seed ${seed}, ${k}`;
        if (what?.press) { app.press(what.press); stat.here++; } else if (what) { app.edit(what.edit, r.chance(0.7)); stat.here++; }
        else if (x < 0.5) app.news(moving.next());
        else if (x < 0.55) { app.keys = r.chance(0.2) ? null : new Map(war.portals.map((p) => [p.id, r.int(4)])); app.recount(false); }
        else if (x < 0.58) { app.names.set(r.pick([...war.camp, ...war.portals]).id, 'Имя ' + k); app.recount(false); }
        else if (x < 0.62) { const back = app.id !== 'a'; app.plan(back ? 'a' : 'b', back ? war.input.shapes : other); app.now.clear(); app.recount(false); }
        else if (x < 0.66 && worker.alive.length) { r.pick(worker.alive).die(); stat.fell++; }
        else if (now.now && x < 0.76) { const of = now.now, { input } = now, end = r.pick(of.plan.portals); now.price({ edge: 'end', portal: end }, (got) => { prices.push(1); assert.equal(now.now, of, 'a price of other steps'); assert.deepEqual(got, priceFor(input, planSteps(input), { edge: 'end', portal: end }), said); }); }
        else if (seed % 7 && worker.deliver()) stat.late++;
        if (r.chance(0.1)) await wait(r.int(8));
        if (!now.now) { stat.none++; continue; }
        assert.equal(JSON.stringify([app.id, app.shapes, app.route]), JSON.stringify([app.id, now.input.shapes, now.input.route]), said + ': of another plan');
        assert.equal(text(now.now), text(planSteps(now.input)), said + ': not of one count');
        // where a link is held once it is on screen is asked with the next news, as ever
        if (!now.waits) { stat.shown++; assert.equal(text(now.now), text(planSteps({ ...app.ask().input(), hold: now.input.hold })), said + ': not those of now'); }
      }
      for (let k = 0; k < 200 && (app.now.waits || worker.alive.some((w) => w.inbox.length)); k++) if (!worker.deliver()) await wait(2);
      app.recount(false);
      for (let k = 0; k < 200 && app.now.waits; k++) if (!worker.deliver()) await wait(2);
      assert.equal(app.now.waits, false, `seed ${seed}: waits for ever`);
      assert.equal(text(app.now.now), text(planSteps({ ...app.ask().input(), hold: app.now.input.hold })), `seed ${seed}: in the end`);
      app.now.drop(); app.aside.stop();
      stat.prices += prices.length;
      assert.deepEqual(app.errors, [], 'seed ' + seed);
    }
  } finally { console.error = quiet; }
  for (const [k, n] of Object.entries(stat)) assert.ok(n > 30, `${k}: ${n}`);
});

// ---- who is asked, and in what order ----
const quietly = async (does) => { const error = console.error, told = []; console.error = (e) => told.push(e); try { await does(told); } finally { console.error = error; } };
// a plan told from the others by its number, and a worker that says what it was sent and answers by hand
const asked = (n) => { const r = rng(n), input = plain(randomWar(r), r); return { ...input, data: packed(input.data) }; };
function hands(more = {}) {
  const made = [], out = [];
  const aside = createAside({ patience: 1e9, ...more, worker: more.worker ?? (() => { const w = { sent: [], dead: false, postMessage: (m) => w.sent.push(m.aside), terminate() { w.dead = true; } }; made.push(w); return w; }) });
  const steps = (input, name) => aside.steps(input, { done: (now) => out.push([name, stepsText(now) === stepsText(planSteps(input))]), here: () => out.push([name, 'here']) });
  const price = (input, name) => aside.price(input, planSteps(input), { skip: [] }, (got) => out.push([name, got]));
  const count = createCounting(), answer = (w) => w.onmessage({ data: structuredClone(count(structuredClone(w.sent.at(-1)))) });
  return { made, out, aside, steps, price, answer };
}

test('steps aside: of those asked for only the last are counted next, and of those let go nothing is told', () => {
  const { made, out, aside, steps, answer } = hands(), [a, b, c, d] = [1, 2, 3, 4].map(asked);
  steps(a, 'a'); steps(b, 'b'); steps(c, 'c');
  assert.deepEqual(made.map((w) => w.sent.map((m) => m.input)), [[a]]);
  answer(made[0]);
  assert.deepEqual([out, made[0].sent.map((m) => m.input)], [[], [a, c]], 'of a nothing is told: there are later ones, b is let go');
  answer(made[0]);
  assert.deepEqual(out, [['c', true]]);
  steps(d, 'd'); aside.forget(); answer(made[0]);
  assert.equal(out.length, 1);
  steps(a, 'a'); aside.stop(); made[0].onmessage({ data: { failed: true } });
  steps(b, 'b');
  made[0].onmessage({ data: { steps: null } });
  assert.deepEqual([out.length, made.length, made[0].dead], [1, 2, true], 'a stopped one tells nothing, whatever it answers');
  answer(made[1]);
  assert.deepEqual(out.at(-1), ['b', true]);
});

test('prices aside: one after another, after the steps, none lost, and let go with the steps they are of', () => {
  const { made, out, aside, steps, price, answer } = hands(), [a, b] = [11, 12].map(asked), sent = () => made[0].sent;
  for (const n of [1, 2, 3]) price(a, n);
  steps(b, 'b');
  assert.deepEqual([sent().length, sent()[0].input], [1, a], 'the input goes with the first of them');
  answer(made[0]);
  assert.deepEqual([sent()[1].price, sent()[1].input], [undefined, b], 'the steps go before the prices that wait');
  answer(made[0]);
  assert.equal(sent()[2].input, a, 'the worker has other steps now: the input goes again');
  answer(made[0]);
  assert.equal(sent()[3].input, undefined, 'and once only');
  answer(made[0]);
  const right = priceFor(a, planSteps(a), { skip: [] });
  assert.deepEqual(out, [[1, right], ['b', true], [2, right], [3, right]]);
  price(a, 4); price(a, 5); aside.forgetPrices(); answer(made[0]);
  assert.deepEqual([out.length, sent().length], [4, 5]);
});

test('a worker that falls, is silent, gets it wrong or can not start: it is counted here, a new one takes over, after two in a row there is none', () => quietly(async (told) => {
  const { made, out, aside, steps, price, answer } = hands(), [a, b, c] = [21, 22, 23].map(asked);
  steps(a, 'a'); made[0].onmessage({ data: { failed: true } });
  await wait(5);
  assert.deepEqual([out, made[0].dead], [[['a', 'here']], false], 'an input it can not count is no fault of the worker');
  steps(b, 'b'); made[0].onerror({ preventDefault() {} });
  await wait(5);
  assert.deepEqual([out.at(-1), made[0].dead, aside.works], [['b', 'here'], true, true]);
  steps(c, 'c'); made[0].onmessage({ data: { steps: null } }); answer(made[1]);
  assert.deepEqual([out.at(-1), out.length], [['c', true], 3], 'the one that has fallen is not heard');
  price(a, 1); price(a, 2); steps(b, 'b');
  made[1].onerror({}); await wait(80); made[2].onmessageerror();
  assert.equal(aside.works, false);
  await wait(200);
  const right = priceFor(a, planSteps(a), { skip: [] });
  assert.deepEqual(out.slice(3), [[1, right], ['b', 'here'], [2, right]], 'nothing asked is lost');
  assert.equal(made.length, 3);

  const silent = hands({ patience: 5 });
  silent.steps(a, 'a'); await wait(60);
  assert.deepEqual([silent.out, silent.made[0].dead, told.length > 0], [[['a', 'here']], true, true]);
  const none = hands({ worker: () => { throw new Error('no worker'); } });
  none.steps(a, 'a'); await wait(20); none.steps(b, 'b'); await wait(20);
  assert.deepEqual([none.out, none.aside.works], [[['a', 'here'], ['b', 'here']], false]);
}));
