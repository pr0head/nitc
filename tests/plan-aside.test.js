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
import { createPresses, findStep } from '../src/plugins/run-presses.js';
import { jobWords, throwWords } from '../src/plugins/run-words.js';
import { emptyRecipe } from '../src/plugins/plan-recipe.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { district, KINDS } from './fixtures/districts.js';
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
const untimed = ({ walk }) => JSON.stringify([[...walk.thrown], [...walk.tasks].map(([key, { at, ...task }]) => [key, task]), [...walk.hold]]);

// a plan made by the calculation, of every type: with one's own fields around, the other faction's and few keys
const MADE = [['max'], ['star', 'fan'], ['star', 'wheel'], ['nest']];
function madeWar(r, seed) {
  const [type, way] = MADE[seed % MADE.length], d = district({ kind: r.pick(KINDS), n: 14 + r.int(16), side: 900 + r.int(900), seed, enemy: r.pick([0, 0.15]), neutral: 0.15, links: r.int(8), own: 4 + r.int(14), low: 0.2 });
  const keys = new Map(d.portals.map((p) => [p.id, r.int(4)])), near = [...d.portals].filter((p) => p.faction !== 'enl').sort((a, b) => Math.hypot(a.x - d.side / 2, a.y - d.side / 2) - Math.hypot(b.x - d.side / 2, b.y - d.side / 2));
  const base = type === 'max' ? [] : type === 'star' ? [near[0]] : [near.at(-1), near.at(-2)];
  const recipe = emptyRecipe(type, { ring: d.ring, base: base.map(({ id, name, lat, lng }) => ({ id, name, lat, lng })), capture: r.chance(0.5), ...(way && { way }) });
  const got = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data: d, faction: 'res', ...(r.chance(0.5) && { keys }) });
  if (!got.next) return null;
  const { shapes, route = null } = got.next, links = planSteps({ shapes, route, faction: 'res', data: d }).plan.links.map((e) => [e.a, e.b]);
  return { type: way ?? type, portals: d.portals, camp: [], links, keys, own: d.fields.filter((f) => f.faction === 'res').length,
    input: { shapes, route, thrown: [], faction: 'res', data: { ...d, names: new Map(d.portals.map((p) => [coordKey(p), p.name])) } } };
}
// one or the other
const anyWar = (r, seed) => (seed % 3 ? null : madeWar(r, seed / 3)) ?? randomWar(r);

test('calculated plans of every type, with fields of one\'s own and few keys: the worker counts what the page does, and the prices', () => {
  const met = new Map();
  let own = 0;
  for (let seed = 1; seed <= 160; seed++) {
    const r = rng(seed + 300), war = madeWar(r, seed);
    if (!war) continue;
    met.set(war.type, (met.get(war.type) ?? 0) + 1); own += war.own > 0;
    const input = { ...war.input, keys: war.keys, names: new Map(), seen: seenOf(war.input.shapes, war.input.data), data: packed({ ...war.input.data, wholes: new Map(), sinces: new Map() }) };
    const count = createCounting(), now = planSteps(input), sent = structuredClone(count(structuredClone({ input })));
    assert.equal(stepsText(wrapSteps(sent.steps, input), { moves: true }), stepsText(now, { moves: true }), `seed ${seed}, ${war.type}`);
    for (const price of [{ edge: 'start', portal: r.pick(now.plan.portals) }, { edge: 'end', portal: r.pick(now.plan.portals) }, { skip: [r.pick(now.plan.links).id] }])
      assert.deepEqual(structuredClone(count(structuredClone({ price }))).price, priceFor(input, now, price), `seed ${seed}, ${war.type}`);
  }
  assert.ok(met.size === 4 && [...met.values()].every((n) => n > 12) && own > 60, JSON.stringify([...met, own]));
});

test('news one by one, each answered before the next: the steps, the marks and the step on screen are those of a count made at once', () => {
  let turns = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const r = rng(seed), war = anyWar(r, seed), moving = movingMap(r, war), worker = createWorkers(), one = createApp({ war, worker }), two = createApp({ war });
    for (let k = 0; k < 14; k++) {
      const both = (does) => { does(one); while (worker.deliver()); does(two); };
      const what = k && r.chance(0.5) ? whim(r, two.now, two.i) : null;
      if (what?.press) {
        const { t, e } = what.press, at = r.chance(0.3) ? r.int(two.now.now.steps.length) : null;
        both((app) => { const s = app.now.now.steps[app.i]; app.press(t ? { t: s.tasks.find((x) => x.key === t.key) } : { e: s.links.find((x) => x.id === e.id) }); while (worker.deliver()); if (at != null && at < app.now.now.steps.length) app.go(at); });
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

test('marks one upon another, the steps not counted yet: each is shown at once, none is lost, and all comes to what they come to one by one', () => {
  let marked = 0, waited = 0;
  for (let seed = 1; seed <= 250; seed++) {
    const r = rng(seed + 700), war = anyWar(r, seed), moving = movingMap(r, war), worker = createWorkers(), one = createApp({ war, worker }), two = createApp({ war });
    for (let k = 0; k < 8; k++) {
      const news = moving.next();
      for (const app of [one, two]) { app.news(news); while (worker.deliver()); }
      const s = one.now.now.steps[one.i], all = [...(s?.tasks ?? []).map((t) => ({ t })), ...(s?.links ?? []).map((e) => ({ e }))], said = `seed ${seed}, ${k}`;
      if (!all.length) continue;
      for (let n = 1 + r.int(5); n; n--) {
        const what = r.pick(all), was = one.shown(what), on = one.press(what);
        assert.equal(on, !was);
        if (one.presses.size) { waited++; assert.equal(one.shown(what), on, said); }
        two.press(what, on);
        if (r.chance(0.2)) worker.deliver();
        marked++;
      }
      while (worker.deliver());
      assert.equal(one.presses.size, 0, said);
      assert.equal(text(one.now.now), text(two.now.now), said);
      // but for the moment of a mark, which may be one press apart
      assert.deepEqual([untimed(one), one.i], [untimed(two), two.i], said);
    }
    assert.deepEqual(one.errors, []);
  }
  assert.ok(marked > 3000 && waited > 1200, `${marked}, ${waited}`);
});

test('a mark that waits and comes to what was pressed by itself is not pressed over', () => {
  let met = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const worker = createWorkers(), war = randomWar(rng(seed + 2500)), app = createApp({ war, worker }), settled = () => { while (worker.deliver()); };
    app.recount(false); settled();
    const i = app.now.now.steps.findIndex((s) => s.todo.length);
    if (i < 0) continue;
    app.go(i);
    const e = app.now.now.steps[i].todo[0], comm = (kind) => app.news({ events: [{ kind, time: app.time + 1, faction: 'res', portals: [e.a, e.b] }] });
    app.press({ e }); settled();
    comm('link_create');                 // the steps are being counted
    if (!app.now.waits) continue;
    app.walk.tasks.set(e.id, { at: app.time, state: 'hand' }); // and the player takes it back
    assert.equal(app.press({ e }), false);
    comm('link_destroy'); settled();     // it has fallen meanwhile
    assert.deepEqual([app.presses.size, app.shown({ e }), app.walk.thrown.has(e.id)], [0, false, false], 'seed ' + seed);
    met++;
  }
  assert.ok(met > 20, String(met));
});

test('every kind of done task and throw taken back, the steps not counted yet: its words are there at once, and those of keys are right', () => {
  const met = {};
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed + 4000), war = anyWar(r, seed), moving = movingMap(r, war), app = createApp({ war, worker: createWorkers() }), { walk } = app, settled = () => { while (app.workers.deliver()); };
    for (let k = 0; k < 3; k++) { app.news(moving.next()); settled(); }
    const mine = app.now.now.hurdles.find((h) => h.mine);
    if (mine) app.edit(setRaze(app.now.input, [mine], r.pick(mine.ends))); // a virus
    // the inventory is long on its way
    for (const { steps } of [app.now.now]) for (const s of steps) for (const t of s.tasks) if (!t.mark) walk.press({ t, s, now: app.now.now, at: ++app.time });
    app.recount(true);
    const { now } = app.now, done = now.steps.flatMap((s) => s.tasks.filter((t) => t.mark === 'hand').map((t) => [s, t]));
    for (const [s, t] of done) {
      const words = jobWords({ ...t, mark: null }, now, 'вирус');
      assert.ok(words.text && !/undefined|NaN|null/.test(words.text + words.sub), `seed ${seed}, ${t.key}: ${JSON.stringify(words)}`);
      met[t.kind] = (met[t.kind] ?? 0) + 1;
    }
    for (const [s, t] of done.filter(([, x]) => x.kind === 'keys').slice(0, 1)) {
      const words = jobWords({ ...t, mark: null }, now);
      walk.press({ t, s, now, at: ++app.time }); app.recount(true);
      const again = app.now.now.steps.flatMap((q) => q.tasks).find((x) => x.key === t.key && !x.mark);
      if (again && app.now.now.steps.length === now.steps.length) { assert.equal(words.sub.split(' ')[0], jobWords(again, app.now.now).sub.split(' ')[0], `seed ${seed}`); met.same = (met.same ?? 0) + 1; }
    }
    for (const s of now.steps) for (const e of s.links) assert.ok(!/undefined|NaN/.test(Object.values(throwWords(e, now, false, null)).join()));
  }
  for (const kind of ['keys', 'own', 'raze', 'virus', 'same']) assert.ok(met[kind] > (kind === 'virus' ? 3 : 10), JSON.stringify(met));
});

test('a mark that waits for a late worker is kept when another plan is opened, and none gets into that', () => {
  let met = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed + 5000), war = randomWar(r), moving = movingMap(r, war), worker = createWorkers(), app = createApp({ war, worker }), settled = () => { while (worker.deliver()); };
    app.news(moving.next()); settled();
    const e = app.now.now.steps[app.i]?.todo[0];
    if (!e) continue;
    app.walk.press({ e, now: app.now.now, at: ++app.time }); app.recount(false); // counted by the worker, late
    const next = app.now.now.steps[app.i].links.find((x) => x.id !== e.id && !app.walk.thrown.has(x.id));
    if (!next || !app.now.waits) continue;
    app.press({ e: next });
    assert.equal(app.presses.size, 1);
    app.plan('b', randomWar(rng(seed + 1e6)).input.shapes); app.now.clear(); app.recount(false); settled();
    assert.deepEqual([app.presses.size, app.walk.planId, app.walk.thrown.has(next.id)], [0, 'b', false]);
    app.plan('a', war.input.shapes, war.input.route); app.now.clear(); app.recount(false); settled();
    assert.ok(app.walk.thrown.has(e.id) && app.walk.thrown.has(next.id), 'seed ' + seed);
    met++;
  }
  assert.ok(met > 20, String(met));
});

test('the progress reset in another tab takes the marks that wait here along; another\'s mark does not', () => {
  let met = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const war = randomWar(rng(seed + 6000)), disk = new Map(), worker = createWorkers(), one = createApp({ war, worker, disk }), two = createApp({ war, disk }), settled = () => { while (worker.deliver()); };
    one.recount(false); settled(); two.recount(true);
    const todo = one.now.now.steps.flatMap((s) => s.todo);
    if (todo.length < 4) continue;
    const mark = (app, e) => { app.press({ e }); };
    mark(one, todo[0]); settled(); two.sync();
    mark(one, todo[1]); mark(one, todo[2]);                    // the first is being counted, the second waits
    assert.equal(one.presses.size, 1);
    two.sync(); two.walk.press({ e: todo[3], now: two.now.now, at: ++two.time }); one.sync();
    assert.equal(one.presses.size, 1);
    two.sync(); two.walk.reset(); one.sync(); settled();
    assert.deepEqual([one.presses.size, one.walk.thrown.size, disk.get('a').ids], [0, 0, []], 'seed ' + seed);
    met++;
  }
  assert.ok(met > 20, String(met));
});

test('what waits long is told of, once, till nothing waits; the step of «шаг N» is found by its task, whatever its number', async () => {
  const told = [], done = [];
  let ready = false;
  const presses = createPresses({ ready: () => ready, mark: (x) => done.push(x.key), act: (x) => done.push(x.name), slow: (is) => told.push(is) });
  presses.add({ key: 'a', on: true }); presses.add({ name: 'next' });
  await wait(600); assert.deepEqual(told, []);
  await wait(600); assert.deepEqual(told, [true]);
  ready = true; presses.next();
  assert.deepEqual([told, done], [[true, false], ['a', 'next']]);
  ready = false; presses.add({ key: 'b', on: true }); presses.clear(); await wait(1100);
  assert.deepEqual([told, done.length], [[true, false], 2]);
  const step = (key, done, ...tasks) => ({ portal: { key }, done, tasks: tasks.map((t) => ({ key: t })) });
  const steps = [step('p', true, 'own:p'), step('q', false), step('p', false), step('r', true)];
  assert.deepEqual([{ t: 'own:p', p: 'p' }, { t: 'keys:p', p: 'p' }, { t: 'own:r', p: 'r' }, { t: 'own:s', p: 's' }].map((x) => findStep(steps, x)), [0, 2, 3, -1]);
});

test('what the steps on screen were counted from stays as it was when a load bears a mark out: they are of one count till the answer', () => {
  let met = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const r = rng(seed + 1500), war = randomWar(r), { data } = war.input, worker = createWorkers(), app = createApp({ war, worker });
    const load = (at, off) => ({ observedAt: at, bbox: { w: 37, s: 55, e: 39, n: 57 }, lod: { has_portals: true, min_link_length_m: 0 }, truncated: {}, portals: data.portals, corners: [],
      links: data.links.filter((l) => ![l.a, l.b].some((p) => coordKey(p) === off)), fields: data.fields.filter((f) => !f.v.some((p) => coordKey(p) === off)) });
    const settled = () => { while (worker.deliver()); };
    app.news({ data: load(2000) }); settled();
    const { steps } = app.now.now, i = steps.findIndex((s) => s.tasks.some((t) => t.kind === 'raze' && !t.mark));
    if (i < 0) continue;
    const t = steps[i].tasks.find((x) => x.kind === 'raze' && !x.mark);
    app.go(i); app.press({ t }); settled();
    if (app.walk.tasks.get(t.key)?.state !== 'hand') continue;
    app.news({ data: load(3000, t.key.slice(t.key.indexOf(':') + 1)) });
    assert.deepEqual([app.walk.tasks.get(t.key)?.state, app.now.waits], ['map', true], 'seed ' + seed);
    assert.equal(text(planSteps(app.now.input)), text(app.now.now), 'seed ' + seed);
    met++;
  }
  assert.ok(met > 20, String(met));
});

test('news, edits, presses, other plans at any time, a worker late, fallen, silent or none: always the steps of one count and of the plan as it is, and in the end those of now', async () => {
  const quiet = console.error, stat = { late: 0, shown: 0, here: 0, fell: 0, none: 0, prices: 0 };
  console.error = () => {};
  try {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed + 9000), war = anyWar(r, seed), moving = movingMap(r, war), worker = createWorkers(), app = createApp({ war, worker, patience: seed % 7 ? 1e9 : 3, first: seed % 7 && seed % 11 ? 1e9 : 2 });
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
// mute: it says nothing by itself, not even its first word
function hands({ mute = false, ...more } = {}) {
  const made = [], out = [];
  const aside = createAside({ patience: 1e9, ...more, worker: more.worker ?? (() => { const w = { sent: [], dead: false, hello: () => w.onmessage({ data: { hello: true } }), postMessage({ aside: m }) { if (!m.hello) w.sent.push(m); else if (!mute) w.hello(); }, terminate() { w.dead = true; } }; made.push(w); return w; }) });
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

// the time of a test is its own: the delays are what is tested, not how busy the machine is
const clock = (t) => { t.mock.timers.enable({ apis: ['setTimeout'] }); return async (ms) => { for (let i = 0; i < ms; i++) { t.mock.timers.tick(1); await Promise.resolve(); } }; };

test('a worker whose file is long on its way: waited for once, a moment, then all is counted here till it is heard', (t) => quietly(async (told) => {
  const pass = clock(t);
  const { made, out, aside, steps, price, answer } = hands({ mute: true, first: 40 }), [a, b, c] = [31, 32, 33].map(asked);
  aside.wake(); aside.wake();
  assert.equal(made.length, 1);
  steps(a, 'a'); await pass(10); steps(b, 'b'); await pass(5);
  assert.deepEqual([out, made[0].sent, aside.works], [[], [], true]);
  await pass(60);
  assert.deepEqual([out, made[0].sent, aside.works], [[['b', 'here']], [], false], 'of the two only the last');
  const right = priceFor(a, planSteps(a), { skip: [] });
  price(a, 1); steps(c, 'c'); await pass(50);
  assert.deepEqual([out.slice(1), made.length, made[0].dead], [[[1, right], ['c', 'here']], 1, false], 'no second worker, nor a second wait');
  made[0].hello(); assert.equal(aside.works, true);
  steps(a, 'a'); answer(made[0]);
  assert.deepEqual([out.at(-1), told], [['a', true], []]);

  // the word comes while a question waits for it
  const late = hands({ mute: true, first: 1000 });
  late.steps(a, 'a'); await pass(5); late.made[0].hello(); late.answer(late.made[0]);
  assert.deepEqual(late.out, [['a', true]]);
  // silent once heard: the next question doesn't wait for the next worker
  const silent = hands({ patience: 30, first: 1000 });
  silent.steps(a, 'a'); await pass(5); silent.steps(b, 'b'); await pass(60);
  assert.deepEqual([silent.out, silent.made.length], [[['b', 'here']], 2]);
}));

test('a silent worker: the plan opens with what is counted here, and nothing is counted here for nobody', (t) => quietly(async () => {
  const pass = clock(t);
  const war = randomWar(rng(7)), worker = createWorkers(), app = createApp({ war, worker, first: 20 });
  app.sight.watch('a', app.shapes); app.now.warm(); await pass(50);
  assert.deepEqual([app.now.now, app.now.waits, app.shows], [null, false, 0]);
  app.recount(false);
  assert.equal(text(app.now.now), text(planSteps(app.ask().input())), 'at once: it has been waited for');
  const other = createWorkers(), soon = createApp({ war, worker: other, first: 40 });
  soon.sight.watch('a', soon.shapes); soon.now.warm(); await pass(15); soon.recount(false);
  assert.equal(soon.now.now, null);
  await pass(60);
  assert.ok(soon.now.now && soon.shows === 1, 'the place has opened meanwhile');
}));

test('a worker that falls, is silent, gets it wrong or can not start: it is counted here, a new one takes over, after two in a row there is none', (t) => quietly(async (told) => {
  const pass = clock(t);
  const { made, out, aside, steps, price, answer } = hands(), [a, b, c] = [21, 22, 23].map(asked);
  steps(a, 'a'); made[0].onmessage({ data: { failed: true } });
  await pass(5);
  assert.deepEqual([out, made[0].dead], [[['a', 'here']], false], 'an input it can not count is no fault of the worker');
  steps(b, 'b'); made[0].onerror({ preventDefault() {} });
  await pass(5);
  assert.deepEqual([out.at(-1), made[0].dead, aside.works], [['b', 'here'], true, true]);
  steps(c, 'c'); made[0].onmessage({ data: { steps: null } }); answer(made[1]);
  assert.deepEqual([out.at(-1), out.length], [['c', true], 3], 'the one that has fallen is not heard');
  price(a, 1); price(a, 2); steps(b, 'b');
  made[1].onerror({}); await pass(80); made[2].onmessageerror();
  assert.equal(aside.works, false);
  await pass(200);
  const right = priceFor(a, planSteps(a), { skip: [] });
  assert.deepEqual(out.slice(3), [[1, right], ['b', 'here'], [2, right]], 'nothing asked is lost');
  assert.equal(made.length, 3);

  const silent = hands({ patience: 5 });
  silent.steps(a, 'a'); await pass(60);
  assert.deepEqual([silent.out, silent.made[0].dead, told.length > 0], [[['a', 'here']], true, true]);
  const none = hands({ worker: () => { throw new Error('no worker'); } });
  none.steps(a, 'a'); await pass(20); none.steps(b, 'b'); await pass(20);
  assert.deepEqual([none.out, none.aside.works], [[['a', 'here'], ['b', 'here']], false]);
}));
