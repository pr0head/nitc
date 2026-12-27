import test from 'node:test';
import assert from 'node:assert/strict';
import { createBudget } from '../src/api/budget.js';
import { createCooldown } from '../src/api/retry-after.js';
import { createAreaSnapshotLoader } from '../src/plugins/area-snapshot.js';
import { createPlanCalc, MOST, partsOf } from '../src/plugins/plan-calc.js';
import { createPlanCheck } from '../src/plugins/plan-check.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { emptyRecipe } from '../src/plugins/plan-recipe.js';
import { movedPoint } from '../src/plugins/ring.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { arcsCross, distanceM, greatArc } from '../src/map/geo.js';
import { district, portalAt, square } from './fixtures/districts.js';
import { middle } from './fixtures/calc-run.js';

const isIn = (p, b) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e;
// a server as the public one: portals from zoom 15 on, on 13 all links that may show there; cap: how many
// portals or links in one answer
function server(d, { cap = Infinity } = {}) {
  let time = 1_000_000;
  const calls = [], budget = createBudget(() => time), cooldown = createCooldown(() => time);
  const pause = { note: cooldown.note, remaining: (n = 1) => Math.max(cooldown.remaining(), budget.wait(n)), canStart: (n = 1) => pause.remaining(n) === 0, why: (n = 1) => (budget.wait(n) > cooldown.remaining() ? 'limit' : cooldown.why()) };
  const it = { d, calls, slept: [], pause, budget, answer: null, get time() { return time; }, pass: (ms) => { time += ms; } };
  const loader = createAreaSnapshotLoader({ readViewport: () => null, now: () => time, cooldown: pause,
    async fetchDetail(bbox, zoom, signal) {
      budget.count(); calls.push({ bbox, zoom });
      await it.answer?.(calls.length, signal);
      const box = (l) => ({ s: Math.min(l.a.lat, l.b.lat), n: Math.max(l.a.lat, l.b.lat), w: Math.min(l.a.lng, l.b.lng), e: Math.max(l.a.lng, l.b.lng) });
      const meets = (l) => { const b = box(l); return b.s <= bbox.n && b.n >= bbox.s && b.w <= bbox.e && b.e >= bbox.w; };
      const portals = zoom >= 15 ? it.d.portals.filter((p) => isIn(p, bbox)) : [], links = it.d.links.filter(meets), most = zoom >= 15 ? cap : cap * 4;
      return { schema: 1, bbox, observedAt: time, lod: { has_portals: zoom >= 15, min_link_length_m: 0 }, portalsOmitted: zoom < 15, corners: [], fields: it.d.fields,
        portals: portals.slice(0, most), links: links.slice(0, most), truncated: { portals: portals.length > most, links: links.length > most } };
    } });
  it.loader = loader;
  return it;
}
// the worker on the spot: what comes over is cloned, as there
function fakeWorker(log = []) {
  const w = { dead: false, terminate() { w.dead = true; }, postMessage(input) {
    const { data, ...rest } = structuredClone(input);
    queueMicrotask(() => { if (!w.dead) { log.push(rest); w.onmessage({ data: { progress: 0.5 } }); } if (!w.dead) w.onmessage({ data: { result: recalc({ ...rest, data: { ...data, whole: () => data.shown, since: () => data.shown } }) } }); });
  } };
  return w;
}
const calcOn = (s, more = {}) => createPlanCalc({ load: s.loader.load, links: s.loader.links, agent: () => ({ faction: 'res' }), pause: s.pause, worker: () => fakeWorker(), now: () => s.time, sleep: async (ms) => { s.slept.push(ms); s.pass(ms); }, ...more });
const EMPTY = { shapes: [], route: null, area: null };
const star = (d, more) => ({ recipe: emptyRecipe('star', { ring: d.ring, base: [middle(d)], ...more }), plan: EMPTY });

test('one request for a zone; a point moved, a portal left out: none for a minute; «Пересчитать»: the map anew', async () => {
  const s = server(district({ n: 60, side: 2000, seed: 1 })), calc = calcOn(s), first = await calc.start(star(s.d));
  assert.ok(first.next.shapes.length > 50);
  assert.equal(s.calls.length, 1);
  let ring = s.d.ring;
  for (let i = 0; i < 10; i++) {
    s.pass(4000);
    ring = movedPoint(ring, i % 4, { lat: ring[i % 4].lat + (i % 4 < 2 ? -1 : 1) * 0.0006, lng: ring[i % 4].lng + 0.0004 });
    assert.ok((await calc.start(star(s.d, { ring, out: [s.d.portals[i]] }))).next);
  }
  assert.equal(s.calls.length, 1, 'З3');
  await calc.start({ ...star(s.d), refresh: true });
  assert.equal(s.calls.length, 2);
  s.pass(60_001);
  await calc.start(star(s.d));
  assert.equal(s.calls.length, 3);
});

test('З1: two dozen requests at most for all of it, and a cut answer is never worked with', async () => {
  const d = district({ n: 400, side: 9000, seed: 2 });
  for (const cap of [150, 90, 40, 5]) {
    const s = server(d, { cap }), a = portalAt('far1', -12000, 4000), b = portalAt('far2', 20000, 4000);
    s.d = { ...d, portals: [...d.portals, a, b] };
    const got = await calcOn(s).start({ recipe: emptyRecipe('nest', { ring: d.ring, rings: [square(10000, 0, 14000, 4000)], base: [a, b] }), plan: EMPTY });
    assert.ok(s.calls.length <= MOST, `${s.calls.length} requests`);
    if (cap < 90) assert.deepEqual(got.error, { code: 'cut' });
    if (cap === 150) assert.ok(got.next);
  }
});

test('З2: with the minute spent nothing is asked for till it is over, and then it goes on by itself', async () => {
  const s = server(district({ n: 30, seed: 1 })), seen = [], calc = calcOn(s, { onChange: () => seen.push(calc.state && [calc.state.phase, calc.state.why, s.calls.length]) });
  for (let i = 0; i < 50; i++) s.budget.count();
  assert.ok((await calc.start(star(s.d))).next);
  assert.deepEqual([s.slept, s.calls.length, calc.state], [[60_050], 1, null]);
  assert.deepEqual(seen.find((x) => x[0] === 'held'), ['held', 'limit', 0]);
  // stopped while it waits
  for (let i = 0; i < 50; i++) s.budget.count();
  const other = calcOn(s, { sleep: async () => other.stop() });
  assert.deepEqual([await other.start({ ...star(s.d), refresh: true }), other.state, s.calls.length], [null, null, 1]);
});

test('the limit in the midst of several zones: what has come isn\'t asked for again, by the next try either', async () => {
  const parts = [0, 9000, 18000].map((x, k) => district({ n: 20, side: 2000, seed: 40 + k, kind: 'even' }).portals.map((p, i) => ({ ...portalAt(`z${k}-${i}`, x + p.x, p.y), faction: 'res', level: 8, resoCount: 8 }))), ringAt = (x) => square(x, 0, x + 2000, 2000);
  const input = { recipe: emptyRecipe('nest', { ring: ringAt(0), rings: [ringAt(9000), ringAt(18000)], base: [parts[0][0], parts[2][0]] }), plan: EMPTY, refresh: true };
  const whole = server({ portals: parts.flat(), links: [], fields: [] }); assert.ok((await calcOn(whole).start(input)).next);
  const s = server(whole.d), calc = calcOn(s);
  s.answer = async (n) => { if (n === 3) throw { status: 429, retryAfter: 20 }; };
  assert.ok((await calc.start(input)).next);
  assert.deepEqual([s.calls.length, s.slept], [whole.calls.length + 1, [20_050]], 'the refused one is all that is asked for twice');
  await calc.start(input); assert.equal(s.calls.length, whole.calls.length + 1 + 2, '«Пересчитать» again at once: only what is older than a quarter of a minute');
  // given up after two minutes; the next try goes on from there
  s.pass(60_000); const at = s.calls.length, slept = s.slept.length;
  s.answer = async (n) => { if (n > at + 2) throw { status: 429, retryAfter: 50 }; };
  assert.equal((await calc.start(input)).error.why, 'limit');
  assert.equal(s.slept.length - slept, 2);
  s.answer = null; s.pass(51_000); const left = s.calls.length;
  assert.ok((await calc.start(input)).next);
  assert.equal(s.calls.length - left, whole.calls.length - 2);
});

test('З4: stopped while the answers come, or by the next one: nothing comes of it, no more is asked', async () => {
  const s = server(district({ n: 200, side: 4000, seed: 3 }), { cap: 80 }), seen = [], calc = calcOn(s, { onChange: () => seen.push(calc.state?.phase ?? null) });
  s.answer = (n) => { if (n === 3) calc.stop(); };
  assert.equal(await calc.start(star(s.d)), null);
  assert.equal(s.calls.length, 3);
  assert.equal(calc.state, null);
  assert.deepEqual(seen, ['load', null]);
  s.answer = null;
  const [one, two] = await Promise.all([calc.start(star(s.d)), calc.start(star(s.d, { way: 'wheel' }))]);
  assert.equal(one, null);
  assert.equal(two.next.area.way, undefined);
});

test('a worker that says nothing for half a minute is given up; one that goes on is waited for', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const made = [], s = server(district({ n: 30, seed: 1 }));
  const calc = calcOn(s, { worker: () => { const w = { terminate() { w.dead = true; }, postMessage() { w.asked?.(); } }; w.got = new Promise((ok) => { w.asked = ok; }); made.push(w); return w; } });
  let result;
  calc.start(star(s.d)).then((r) => { result = r; });
  while (!made.length) await new Promise((ok) => { setImmediate(ok); });
  const [w] = made, pass = async (ms) => { t.mock.timers.tick(ms); await new Promise((ok) => { setImmediate(ok); }); };
  await w.got;
  await pass(25_000);
  w.onmessage({ data: { progress: 0 } });
  await pass(29_000);
  assert.equal(result, undefined, 'it has just said something');
  assert.equal(calc.state.phase, 'count');
  await pass(6000);
  assert.deepEqual(result, { error: { code: 'silent' } });
  assert.equal(w.dead, true);
  assert.equal(calc.state, null);
});

test('stopped while it counts: the worker is ended', async () => {
  const made = [], s = server(district({ n: 30, seed: 1 }));
  const calc = calcOn(s, { worker: () => { const w = { terminate() { w.dead = true; }, postMessage() { queueMicrotask(() => { w.onmessage({ data: { progress: 0.4 } }); calc.stop(); }); } }; made.push(w); return w; } });
  assert.equal(await calc.start(star(s.d)), null);
  assert.equal(made[0].dead, true);
  const broken = calcOn(s, { worker: () => ({ terminate() {}, postMessage() { queueMicrotask(() => this.onerror({})); } }) });
  assert.deepEqual((await broken.start(star(s.d))).error, { code: 'worker' });
});

test('«Максимум полей»: one request, the keys go over to the worker, «Пересчитать» is told from a changed parameter; too wide a zone asks for nothing', async () => {
  const d = district({ n: 25, side: 1200, seed: 1 }), s = server(d), log = [], keys = new Map(d.portals.map((p) => [p.id, 2])), calc = calcOn(s, { hand: async () => ({ keys }), worker: () => fakeWorker(log) }), recipe = emptyRecipe('max', { ring: d.ring });
  const first = await calc.start({ recipe, plan: EMPTY });
  assert.ok(first.stats.fields > 10);
  const owned = await calc.start({ recipe: { ...recipe, owned: true }, plan: first.next, keys: new Map([['stale', 1]]) });
  assert.ok(owned.stats.fields > 10);
  assert.equal(s.calls.length, 1);
  s.pass(20_000);
  assert.equal((await calc.start({ recipe, plan: first.next, refresh: true })).same, true);
  assert.deepEqual(log.map((x) => [x.anew, x.keys?.size]), [[false, undefined], [false, 25], [true, undefined]]);
  assert.equal((await calc.start({ recipe: emptyRecipe('max', { ring: square(0, 0, 6000, 900) }), plan: EMPTY })).error.code, 'size');
  assert.equal(s.calls.length, 2);
});

test('«Только с имеющимися ключами»: the keys are asked for once a calculation, only for it; not known: said so, with how long to wait, and the map is not loaded for nothing', async () => {
  const d = district({ n: 25, side: 1200, seed: 1 }), s = server(d), phases = [], recipe = emptyRecipe('max', { ring: d.ring, owned: true });
  let asked = 0, answer = { why: 'limit', wait: 9000 };
  const calc = calcOn(s, { hand: async () => { asked++; return answer; }, onChange: () => { if (calc.state) phases.push(calc.state.phase); } });
  assert.deepEqual((await calc.start({ recipe, plan: EMPTY })).error, { code: 'stock', why: 'limit', wait: 9000 });
  answer = { wait: 0 };
  assert.deepEqual((await calc.start({ recipe, plan: EMPTY })).error, { code: 'stock', why: null, wait: 0 });
  assert.equal(s.calls.length, 0);
  assert.ok((await calc.start({ recipe: { ...recipe, owned: false }, plan: EMPTY })).next);
  assert.equal(asked, 2);
  answer = { keys: new Map() }; phases.length = 0;
  assert.deepEqual((await calc.start({ recipe, plan: EMPTY })).error, { code: 'keys', helps: false });
  assert.deepEqual([...new Set(phases)], ['load', 'keys', 'count']);
  // stopped while they come
  let come;
  const slow = calcOn(s, { hand: () => new Promise((done) => { come = done; }), worker: () => assert.fail('nothing is worked out') }), got = slow.start({ recipe, plan: EMPTY });
  await new Promise((r) => setTimeout(r, 5));
  slow.stop(); come({ keys: new Map() });
  assert.deepEqual([await got, slow.state], [null, null]);
});

test('З5: anchors far away: a short link of the other faction halfway is found, in four requests', async () => {
  const [a, b] = [portalAt('a', 0, 0), portalAt('b', 14000, 0)], tops = [1, 2, 3, 4].map((i) => portalAt('t' + i, 7000 + i * 9, 300 * i)), ring = square(6500, 200, 7600, 1400);
  // across the way from t1 to a, 200 m long, three kilometres from anything
  const [x, y] = [portalAt('x', 3500, 50, { faction: 'enl' }), portalAt('y', 3500, 250, { faction: 'enl' })];
  const d = { portals: [a, b, x, y, ...tops], links: [{ id: 'x', a: x, b: y, faction: 'enl' }], fields: [] }, arc = (p, q) => greatArc([p.lat, p.lng], [q.lat, q.lng]);
  assert.ok(distanceM([x.lat, x.lng], [y.lat, y.lng]) < 210);
  const s = server(d), recipe = emptyRecipe('nest', { ring, base: [a, b] }), calc = calcOn(s), got = await calc.start({ recipe, plan: EMPTY });
  assert.deepEqual(s.calls.map((c) => c.zoom), [15, 15, 15, 13]);
  const sides = got.next.shapes.flatMap((q) => q.latLngs.map((p, i) => [p, q.latLngs[(i + 1) % q.latLngs.length]]));
  assert.ok(sides.length && sides.every(([p, q]) => !arcsCross(arc(p, q), arc(x, y))));
  assert.equal(got.partial, false);
  const free = await calcOn(server({ ...d, links: [] })).start({ recipe, plan: EMPTY });
  assert.ok(free.stats.layers > got.stats.layers);
  // a parameter changed: all four are still fresh
  await calc.start({ recipe: { ...recipe, tie: false }, plan: EMPTY });
  assert.equal(s.calls.length, 4);
  // the land between is too full for three requests: the plan is made, and it is told
  const full = server({ ...d, links: Array.from({ length: 300 }, (_, i) => ({ id: 'z' + i, a: portalAt('', i * 45, -3000), b: portalAt('', i * 45 + 9, -2990), faction: 'enl' })) }, { cap: 20 }), wide = emptyRecipe('nest', { ring, base: [a, portalAt('b', 14000, -3100)] });
  const part = await calcOn(full).start({ recipe: wide, plan: EMPTY });
  assert.equal(part.partial, true);
  assert.ok(part.next);
});

test('З1: three zones, each cut into parts: the two dozen are for all of them together', async () => {
  const parts = [0, 9000, 18000].map((x, k) => district({ n: 90, side: 3000, seed: 30 + k, kind: 'even' }).portals.map((p, i) => ({ ...portalAt(`z${k}-${i}`, x + p.x, p.y), faction: 'res', level: 8, resoCount: 8 }))), ringAt = (x) => square(x, 0, x + 3000, 3000);
  const of = async (cap) => { const s = server({ portals: parts.flat(), links: [], fields: [] }, { cap }); return [s, await calcOn(s).start({ recipe: emptyRecipe('nest', { ring: ringAt(0), rings: [ringAt(9000), ringAt(18000)], base: [parts[0][0], parts[2][0]] }), plan: EMPTY })]; };
  const [s, got] = await of(40), [less, none] = await of(12);
  assert.ok(got.next && s.calls.length > 12 && s.calls.length <= MOST);
  assert.deepEqual([less.calls.length <= MOST, none.error], [true, { code: 'cut' }]);
});

test('what is loaded: all at once while it is no wider than 5 km, else by parts', () => {
  const ring = square(0, 0, 1000, 1000), of = (more) => partsOf(emptyRecipe('nest', { ring, ...more }));
  assert.deepEqual(of({}), { areas: [ring], between: null });
  assert.equal(of({ base: [portalAt('a', -800, 0), portalAt('b', 1800, 0)] }).areas.length, 1);
  assert.equal(of({ base: [portalAt('a', -8000, 0), portalAt('b', 1800, 0)] }).areas.length, 3);
  assert.equal(of({ base: [portalAt('a', -8000, 0), portalAt('b', 1200, 0)] }).areas.length, 2, 'an anchor beside the zone comes with it');
  assert.equal(of({ rings: [square(1500, 0, 2500, 1000)], base: [portalAt('a', 500, 500)] }).areas.length, 1);
  assert.equal(of({ rings: [square(9000, 0, 9900, 1000)] }).areas.length, 2);
});

test('what is refused without a request, and what isn\'t known', async () => {
  const s = server(district({ n: 30, seed: 1 }));
  assert.equal((await calcOn(s).start(star(s.d, { ring: null }))).error.code, 'zone');
  const wide = (await calcOn(s).start(star(s.d, { ring: square(0, 0, 40000, 1000) }))).error;
  assert.equal(wide.code, 'size');
  assert.ok(wide.km > 40 && wide.max === 30);
  assert.equal(s.calls.length, 0);
  let player = null, asked = 0;
  const unknown = { agent: () => player, who: async () => { asked++; } };
  assert.equal((await calcOn(s, unknown).start(star(s.d))).error.code, 'faction');
  assert.equal(asked, 1);
  assert.equal(s.calls.length, 0);
  const known = await calcOn(s, { ...unknown, who: async () => { player = { faction: 'res' }; } }).start(star(s.d));
  assert.ok(known.next, 'learnt in time');
});

test('an error of the server, a lost connection', async () => {
  for (const [error, why] of [[{ status: 500 }, 'server'], [{ code: 'network' }, 'network'], [{ status: 429, retryAfter: 7 }, 'limit']]) {
    const s = server(district({ n: 30, seed: 1 }));
    s.answer = async () => { throw error; };
    const got = await calcOn(s).start(star(s.d));
    assert.equal(got.error.code, 'load');
    assert.equal(got.error.why, why);
    assert.ok(got.error.wait > 0);
  }
});

test('З6: «Земля» right after the calculation loads nothing of the map', async () => {
  const s = server(district({ n: 60, side: 3000, seed: 4 })), got = await calcOn(s).start(star(s.d));
  s.pass(30_000);
  const keys = new Set(got.next.shapes.flatMap((q) => q.latLngs.map(coordKey))), portals = s.d.portals.filter((p) => keys.has(coordKey(p))).map((p) => ({ ...p, key: coordKey(p) }));
  const check = createPlanCheck({ zone: (points, options) => s.loader.load(points, { maxAge: 60_000, ...options }), recount() {}, wants: () => ({ cards: [] }),
    keys: { stock: () => ({ at: s.time }), reload: async () => {}, wait: () => 0 }, cards: async () => 0, items: async () => {}, pause: s.pause, agent: () => ({ faction: 'res', level: 8 }), onChange() {}, now: () => s.time });
  const plan = { id: 'p', ring: s.d.ring, portals };
  assert.equal(check.look(plan), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(check.status(plan).state, 'full');
  assert.equal(s.calls.length, 1);
  check.stop();
});

test('the links of the plan the map shows are thrown ones, the way the map has them', async () => {
  const d = district({ n: 30, side: 1500, seed: 6, neutral: 0 }), s = server(d), first = await calcOn(s).start(star(d)), [a, , c] = first.next.shapes[0].latLngs;
  const at = (p) => d.portals.find((q) => coordKey(q) === coordKey(p));
  s.d = { ...d, links: [{ id: 'own', a: at(c), b: at(a), faction: 'res' }] };
  s.pass(61_000);
  const again = await calcOn(s).start({ recipe: { ...star(d).recipe, way: 'wheel' }, plan: { ...first.next } });
  const side = again.next.shapes.flatMap((q) => q.latLngs.map((p, i) => [p, q.latLngs[(i + 1) % q.latLngs.length], q.nitc.calc?.[i]])).find(([p, q, n]) => n != null && linkKey(p, q) === linkKey(a, c));
  assert.equal(side[2], coordKey(side[0]) === coordKey(c) ? 1 : -1, 'the first throw, from c');
});
