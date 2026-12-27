// What of a large plan has been looked at, and the check of it in parts: what is asked for, how often, and what is said
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkyZone, framesOf, partsOf } from '../src/plugins/sky-zone.js';
import { checkText, clearText, createPlanCheck } from '../src/plugins/plan-check.js';
import { createPlanCheck as checkBefore } from './fixtures/plan-check-before.js';
import { createAreaSnapshotLoader } from '../src/plugins/area-snapshot.js';
import { createCooldown } from '../src/api/retry-after.js';
import { createBudget, RESERVE } from '../src/api/budget.js';
import { greatArc } from '../src/map/geo.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { createFakeMap } from './fixtures/fake-map.js';
import { randomWar, rng } from './fixtures/random-plans.js';
import { createApp } from './fixtures/aside-app.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { planProblems } from '../src/plugins/plan-problems.js';
import { at } from './fixtures/districts.js';

const MIN = 60_000;
const boxHas = (b, [lat, lng], over = 0) => lat >= b.s - over && lat <= b.n + over && lng >= b.w - over && lng <= b.e + over;
const line = (a, b) => [a, b, linkKey(a, b)];
// points on the arc itself, not on the line the map would draw
function onArc(a, b, n = 400) {
  const { A, B } = greatArc([a.lat, a.lng], [b.lat, b.lng]), w = Math.acos(Math.min(1, A.reduce((s, x, i) => s + x * B[i], 0)));
  return Array.from({ length: n + 1 }, (_, k) => { const [u, v] = [Math.sin((1 - k / n) * w), Math.sin(k / n * w)], [x, y, z] = A.map((c, i) => (u * c + v * B[i]) / Math.sin(w)); return [Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI, Math.atan2(y, x) * 180 / Math.PI]; });
}
// every piece there is, asked for and answered
function boxes(zone) {
  const out = [];
  for (let next, t = 1; (next = zone.next(1)); t++) { out.push(next.box); zone.seen({ bbox: next.box, observedAt: t, links: [] }); zone.came(next.piece, { bbox: next.box, links: Array(600) }); assert.ok(t < 500); }
  return out;
}

test('the pieces cover the arcs of the lines, not the straight ways between their ends; over the 180th meridian too', () => {
  const r = rng(4), far = [[{ lat: 60, lng: 30 }, { lat: 60.1, lng: 33.2 }], [{ lat: 55, lng: 179.2 }, { lat: 55.3, lng: -179.1 }], [{ lat: -40, lng: -179.95 }, { lat: -40.02, lng: 179.96 }]];
  for (let i = 0; i < 12; i++) { const a = { lat: r.next() * 130 - 65, lng: r.next() * 360 - 180 }; far.push([a, { lat: a.lat + r.next() - 0.5, lng: ((a.lng + r.next() * 3 - 1.5 + 540) % 360) - 180 }]); }
  let bent = 0;
  for (const [a, b] of far) {
    const zone = createSkyZone();
    zone.plan('a', [line(a, b)], [a, b]);
    const all = boxes(zone);
    for (const p of onArc(a, b)) assert.ok(all.some((box) => boxHas(box, p, 1e-9)), `${JSON.stringify([a, b])}: ${p}`);
    for (const box of all) assert.ok(box.e - box.w < 1 && box.w < box.e && box.w >= -180 && box.e <= 180, 'a piece is on one side of the meridian');
    // the straight way would have missed the arc somewhere
    const mid = onArc(a, b, 2)[1], flat = (a.lat + b.lat) / 2;
    bent += Math.abs(mid[0] - flat) > 0.0004; // more than the margin around a piece
  }
  assert.ok(bent > 5);
});

test('a plan on both sides of the 180th meridian has no box of its own; beside it, it has', () => {
  const zone = createSkyZone(), [a, b, c] = [{ lat: 55, lng: 179.9 }, { lat: 55.1, lng: -179.9 }, { lat: 55.2, lng: 179.7 }];
  zone.plan('a', [line(a, b)], [a, b]);
  assert.equal(zone.area(), null);
  zone.plan('a', [line(a, c)], [a, c]);
  const box = zone.area();
  assert.ok(box.w > 179.6 && box.e < 180 && box.w < box.e);
  for (const p of onArc(a, c)) assert.ok(boxHas(box, p));
});

test('the first request is of all the arcs of the plan: seen whole by one answer, it has nothing left', async () => {
  // a level northern side of nine kilometres: its arc goes to the north of both its ends
  const flat = [[at(0, 5000), at(9000, 5000)], [at(9000, 5000), at(4500, 0)], [at(4500, 0), at(0, 5000)]], t = place({ plan: flat });
  await t.go();
  assert.deepEqual([t.maps(), t.status().state, t.zone.links()], [1, 'full', true]);
  const r = rng(11);
  let bent = 0;
  for (let i = 0; i < 900; i++) {
    const km = 30 + r.next() * 120, ps = Array.from({ length: 3 + r.int(6) }, () => at(r.next() * km * 1000, r.next() * km * 700)), top = Math.max(...ps.map((p) => p.lat));
    const lines = ps.flatMap((p, k) => ps.slice(k + 1).map((q) => [p, q])), one = place({ plan: lines });
    bent += lines.some(([a, b]) => onArc(a, b, 20).some(([lat]) => lat > top + 1e-6));
    await one.go();
    assert.deepEqual([one.maps(), one.status().state, one.zone.links()], [1, 'full', true], `${i}: ${km} km`);
  }
  assert.ok(bent > 3, `${bent} of them bend out of their portals`);
});

test('what is known: any part of a line, and since when all of it', () => {
  const [a, b] = [at(0, 0), at(3000, 0)], zone = createSkyZone(), half = (x, w, e, t) => ({ bbox: { s: 55, n: 56, w: at(w, 0).lng, e: at(e, 0).lng }, observedAt: t, links: [] });
  zone.plan('a', [line(a, b)], [a, b]);
  assert.deepEqual([zone.some(), zone.asOf()], [false, 0]);
  zone.seen(half(0, -100, 1600, 5));
  assert.deepEqual([zone.some(), zone.asOf(), zone.pieces().seen], [true, 0, 0]);
  zone.seen(half(1, 1400, 3100, 9));
  assert.deepEqual([zone.asOf(), zone.asOf(new Set(['none'])), zone.links(5), zone.links(6)], [5, 0, true, false]);
  // how many pieces there were stays as they are divided
  const large = place({ km: 10, dense: 200 }), { first } = large.zone;
  for (let i = 0; i < 6; i++) { const next = large.zone.next(1); large.zone.came(next.piece, { ...large.map.answer(next.box, 13), truncated: { links: true } }); }
  assert.ok(large.zone.pieces().of > first && large.zone.first === first);
});

test('several lines of one place are in one piece, a large plan has larger ones', () => {
  const zone = createSkyZone(), of = (km, n) => { const ps = Array.from({ length: n }, (_, i) => at((i % 7) / 6 * km * 1000, (i * 3 % 5) / 4 * km * 1000)); zone.plan('p' + km, ps.slice(1).map((p, i) => line(ps[i], p)), ps); return zone.pieces().of; };
  assert.equal(of(1, 20), 1);
  assert.equal(of(5, 20), 1);
  assert.equal(of(10, 60), 4);
  const large = of(60, 60);
  assert.ok(large >= 12 && large <= 16, String(large));
});

test('an answer that had to leave portals out has shown the links; one that left links out has not; short links left out, neither', () => {
  const [a, b] = [at(0, 0), at(900, 300)], box = { s: 55, n: 56, w: 37, e: 38 }, key = linkKey(a, b);
  const seen = (more) => { const zone = createSkyZone(); zone.plan('a', [line(a, b)], [a, b]); zone.seen({ bbox: box, observedAt: 5, links: [], ...more }); return [zone.links(), zone.portal(coordKey(a)), zone.pieces().seen]; };
  assert.deepEqual(seen({}), [true, true, 1]);
  assert.deepEqual(seen({ truncated: { portals: true } }), [true, false, 1]);
  assert.deepEqual(seen({ portalsOmitted: true, lod: { has_portals: false, min_link_length_m: 0 } }), [true, false, 1]);
  assert.deepEqual(seen({ truncated: { links: true } }), [false, false, 0]);
  assert.deepEqual(seen({ truncated: { fields: true } }), [false, false, 0]);
  assert.deepEqual(seen({ lod: { min_link_length_m: 300 } }), [false, false, 0]);
  assert.deepEqual(seen({ bbox: { ...box, e: 37.605 } }), [false, true, 0], 'a part of the line is not in it');
  // another drawing keeps what is known of the lines that stay, a new one is looked for in the last loads
  const zone = createSkyZone(), c = at(400, 900), out = { lat: 57, lng: 37.6 };
  zone.plan('a', [line(a, b)], [a, b]); zone.seen({ bbox: box, observedAt: 5, links: [] });
  zone.plan('a', [line(a, b), line(b, c)], [a, b, c]);
  assert.equal(zone.links(), true);
  zone.plan('a', [line(a, b), line(b, out)], [a, b, out]);
  assert.deepEqual([zone.links(1, new Set([key])), zone.links()], [true, false]);
  zone.plan('b', [line(a, b)], [a, b]);
  assert.equal(zone.links(), false, 'another plan begins anew');
});

test('portals beside one another share a frame of a kilometre', () => {
  const ps = [at(0, 0), at(600, 700), at(3000, 0), at(900, 200), at(2200, 100)].map((p) => ({ key: coordKey(p), ...p }));
  assert.deepEqual(framesOf(ps).map((f) => f.portals.map((p) => ps.indexOf(p))), [[0, 1, 3], [2, 4]]);
});

// ---- the check ----
// links: how many for each square kilometre, as short ones evenly. The clock runs with the waiting alone
function place({ km = 10, dense = 0, portals = 0, links = null, plan = null, most, before = false } = {}) {
  const r = rng(9), side = km * 1000, world = { portals: [], links: links ?? [], fields: [] };
  for (let i = 0; i < Math.round(dense * km * km); i++) { const x = r.next() * side, y = r.next() * side; world.links.push({ id: 'l' + i, a: { id: 'a' + i, ...at(x, y) }, b: { id: 'b' + i, ...at(x + 40, y + 30) }, faction: 'enl' }); }
  for (let i = 0; i < Math.round(portals * km * km); i++) world.portals.push({ id: 'w' + i, name: 'W' + i, ...at(r.next() * side, r.next() * side), faction: 'neu', level: 0, resoCount: 0 });
  const t = { now: 1_000_000_000_000, log: [], waits: 0, stockAt: -Infinity, want: { keys: true, cards: [], items: false }, agent: { faction: 'res', level: 8 } };
  const map = t.map = createFakeMap(world, { most, now: () => t.now }), cooldown = createCooldown(() => t.now), budget = createBudget(() => t.now);
  const pause = t.pause = { note: cooldown.note, remaining: (n = 1) => Math.max(cooldown.remaining(), budget.wait(n)), canStart: (n = 1) => pause.remaining(n) === 0, why: () => (budget.wait() > cooldown.remaining() ? 'limit' : cooldown.why()) };
  const zone = t.zone = createSkyZone();
  const fetchDetail = async (box, zoom, signal) => { budget.count(); t.log.push('map ' + zoom); const data = await map.load(box, zoom, signal); t.show(data); return data; };
  const snapshots = createAreaSnapshotLoader({ readViewport: () => null, fetchDetail, cooldown: pause, now: () => t.now });
  t.budget = budget; t.world = world; t.states = [];
  t.check = (before ? checkBefore : createPlanCheck)({
    zone: (points, options) => snapshots.load(points, { maxAge: MIN, ...options }), ...(!before && { parts: zone, load: fetchDetail }),
    shown: () => t.hidden ?? Promise.resolve(), sleep: async (ms, signal) => { t.waits++; await t.hold; if (!signal.aborted) t.now += ms; }, recount() {}, wants: () => t.want,
    keys: { reload: async () => { t.log.push('keys'); budget.count(); t.stockAt = t.now; }, stock: () => (t.stockAt > 0 ? { at: t.stockAt } : null), wait: () => 0 },
    cards: async (ids) => { t.log.push('cards'); return ids.length; }, items: async () => { t.log.push('items'); },
    pause, agent: () => t.agent, onChange() { t.states.push(checkText(t.status())); t.each?.(); }, now: () => t.now });
  t.show = (data) => t.check.seen(data);
  // a net of lines over all of it
  const net = plan ?? (() => { const n = 5, p = (i, j) => at((0.02 + 0.96 * i / n) * side, (0.02 + 0.96 * j / n) * side), out = []; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { if (i < n) out.push([p(i, j), p(i + 1, j)]); if (j < n) out.push([p(i, j), p(i, j + 1)]); } return out; })();
  t.draw = (lines) => {
    const ps = [...new Map(lines.flat().map((p) => [coordKey(p), { key: coordKey(p), lat: p.lat, lng: p.lng }])).values()], keys = ps.map((p) => p.key);
    zone.plan('a', lines.map(([a, b]) => line(a, b)), ps);
    zone.order(new Map(lines.map(([a, b], i) => [linkKey(a, b), i])));
    t.lines = lines;
    t.plan = { id: 'a', ring: [], portals: ps, todo: keys, near: keys.slice(0, 3), here: null };
  };
  t.status = () => t.check.status(t.plan);
  t.draw(net);
  // looks, and waits till it is over
  t.go = async (options) => { const on = t.check.look(t.plan, options); for (let i = 0; i < 20_000 && t.status().state === 'busy'; i++) await null; return on; };
  t.maps = () => t.log.filter((x) => x.startsWith('map')).length;
  return t;
}

test('the size that was small enough is taken for the next pieces: a hundred square kilometres of a city, sixteen pieces, no more than eighteen requests for them', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 }); // 25 km² have 5000 links, a quarter of them 1250
  await t.go();
  const { pieces } = t.status();
  assert.deepEqual(pieces, { seen: 16, of: 16 });
  assert.ok(t.log.filter((x) => x === 'map 13').length <= 18, String(t.log));
  assert.equal(t.log[0], 'map 15', 'one answer for all of it is tried first');
  assert.equal(t.log[1], 'map 11', 'then the long links');
  // no more than six a minute after the first one
  const at13 = t.map.asked.slice(1).map((x) => x.at);
  for (let i = 6; i < at13.length; i++) assert.ok(at13[i] - at13[i - 6] >= MIN);
});

test('where there is little the pieces grow again', async () => {
  // a city in one corner of a wide plan
  const t = place({ km: 60 }), r = rng(3);
  for (let i = 0; i < 9000; i++) { const x = r.next() * 14000, y = r.next() * 14000; t.world.links.push({ id: 'c' + i, a: { id: 'x' + i, ...at(x, y) }, b: { id: 'y' + i, ...at(x + 40, y + 30) }, faction: 'enl' }); }
  t.world.portals.push(...Array.from({ length: 4000 }, (_, i) => ({ id: 'w' + i, ...at(r.next() * 60000, r.next() * 60000), faction: 'neu' })));
  await t.go();
  const { pieces, state } = t.status();
  assert.deepEqual([pieces.seen === pieces.of, state], [true, 'links']);
  assert.ok(t.log.filter((x) => x === 'map 13').length <= 30, String(t.log.length));
});

test('what was seen in the last ten minutes isn\'t asked for again, whatever showed it; by the button, in the last two', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 });
  // the screen has shown a quarter of it
  t.show(t.map.answer({ ...boxOf(at(-100, -100), at(5000, 5000)) }, 13)); t.show({ ...t.map.answer(boxOf(at(-100, -100), at(5000, 5000)), 13), truncated: {} });
  await t.go();
  const { asked } = t.map, quarter = asked.filter((x) => x.zoom === 13 && x.box.n < at(0, 4900).lat && x.box.e < at(4900, 0).lng);
  assert.equal(quarter.length, 0, 'the piece on screen isn\'t asked for');
  const first = asked.length, done = asked.at(-1).at;
  t.now = done + 3 * MIN;
  await t.go();
  assert.equal(asked.length, first, 'three minutes later there is nothing to ask');
  await t.go({ hand: true });
  assert.ok(asked.length > first + 10, 'the button asks for what is older than two');
  const second = asked.length;
  t.now = asked.at(-1).at + 1000;
  await t.go({ hand: true });
  assert.ok(asked.length - second < 14, 'but not for that of the last minute');
  t.now += 11 * MIN;
  const third = asked.length;
  await t.go();
  assert.ok(asked.length > third + 10, 'eleven minutes later all is asked for');
});
const boxOf = (a, b) => ({ s: a.lat, n: b.lat, w: a.lng, e: b.lng });

test('left halfway: no more requests, what is checked stays, and the next time the rest is asked for', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 }), whole = place({ km: 10, dense: 200, portals: 40 });
  await whole.go();
  t.each = () => { if (t.map.asked.length === 9) { t.each = null; t.check.stop(); } };
  await t.go();
  for (let i = 0; i < 200; i++) await null;
  assert.equal(t.map.asked.length, 9);
  assert.equal(t.status().state, 'none');
  const { seen } = t.zone.pieces(t.now - 10 * MIN);
  assert.ok(seen > 0);
  t.now += MIN;
  await t.go();
  assert.equal(t.status().state, whole.status().state);
  assert.equal(t.status().pieces.seen, t.status().pieces.of);
  assert.ok(t.map.asked.length <= whole.map.asked.length + 1, `${t.map.asked.length} of ${whole.map.asked.length}`);
});

test('a plan of one answer: an hour of coming in, of steps and of edits costs no more than before it could be looked at in parts', async () => {
  const cost = async (before, seed) => {
    const r = rng(seed), t = place({ km: 1, dense: 100, portals: 400, before }), all = t.lines;
    for (let end = t.now + 60 * MIN; t.now < end; t.now += 5000 + r.int(60_000)) {
      const what = r.next();
      if (what < 0.15) { const by = r.int(all.length); t.draw(all.filter((_, i) => (i + by) % 7)); await t.go(); }
      else if (what < 0.25) t.check.stop();
      else if (what < 0.3) await t.go({ hand: true });
      else { t.plan = { ...t.plan, here: { portals: [t.plan.portals[r.int(t.plan.portals.length)].key], links: new Set([linkKey(...t.lines[r.int(t.lines.length)])]) } }; await t.go({ step: what < 0.8 }); }
    }
    return t;
  };
  for (let seed = 1; seed <= 6; seed++) {
    const [then, now] = [await cost(true, seed), await cost(false, seed)];
    assert.ok(then.log.length > 20);
    assert.ok(now.log.length <= then.log.length, `seed ${seed}: ${now.log.length} for ${then.log.length}`);
    assert.ok(now.log.every((x) => x !== 'map 13' && x !== 'map 11'));
  }
});

test('«Проблем нет» is reached by one whole answer and by one cut, if the portals are in six frames; otherwise only the links are vouched for', async () => {
  const one = place({ km: 1, dense: 10, portals: 40 });
  await one.go();
  assert.deepEqual([one.status().state, clearText(one.status()), one.maps()], ['full', 'Проблем нет, план можно построить одному', 1]);

  // three kilometres of a city: too many portals for one answer, the plan's own are few
  const [a, b, c] = [at(200, 200), at(2600, 400), at(1200, 2700)], few = place({ km: 3, dense: 60, portals: 1200, plan: [[a, b], [b, c], [c, a]] });
  await few.go();
  assert.deepEqual([few.status().state, clearText(few.status())], ['full', 'Проблем нет, план можно построить одному']);
  assert.match(checkText(few.status()), /^Проверено в \d\d:\d\d$/);
  assert.equal(few.status().near, null);

  const many = place({ km: 10, dense: 40, portals: 120 });
  await many.go();
  assert.deepEqual([many.status().state, checkText(many.status()), clearText(many.status())],
    ['links', 'Линки проверены. Резонаторы дальних порталов посмотрим, когда до них дойдёт очередь', 'Среди проверенного проблем нет']);
  assert.deepEqual(many.status().near, many.plan.near);

  // one piece can't be had, too many links wherever it is asked for
  const lost = place({ km: 10, dense: 40, portals: 120, most: { links: 100 } });
  await lost.go();
  const s = lost.status();
  assert.equal(s.state, 'part');
  assert.match(checkText(s), /^Проверено не всё: \d+ участ\S+ из \d+$/);
  assert.equal(clearText(s), 'Среди проверенного проблем нет');
  assert.equal(lost.log.filter((x) => x.startsWith('map 1')).length - 1, 40, 'no more than forty at once');
});

test('the keys and the cards come after the first answer, or after the frames, and never wait for the pieces', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 });
  t.want = { keys: true, cards: ['x'], items: true };
  await t.go();
  const first = t.log.indexOf('map 13');
  for (const what of ['keys', 'cards', 'items']) assert.ok(t.log.indexOf(what) > 0 && t.log.indexOf(what) < first, `${what}: ${t.log}`);
  assert.ok(t.log.indexOf('keys') > t.log.lastIndexOf('map 15'), 'after the frames of the nearest steps');
});

test('how far it is, and a pause in the middle: the check waits and goes on by itself', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 });
  let n = 0;
  t.map.fail = () => (++n === 8 ? Object.assign(new Error('down'), { status: 503, retryAfter: 100 }) : null);
  await t.go();
  assert.ok(t.states.includes('Пауза: ошибка сервера. Повторю через 2 мин'), String([...new Set(t.states)]));
  assert.ok(t.states.some((x) => /^Проверяю: \d+ из \d+$/.test(x)));
  assert.equal(t.status().state, 'links');
  for (const x of t.states) { const m = /^Проверяю: (\d+) из (\d+)$/.exec(x); if (m) assert.ok(+m[1] <= +m[2], x); }
});

test('a request that a pause has cut off is not one of the forty', async () => {
  const t = place({ km: 10, dense: 40, portals: 120, most: { links: 100 } });
  let n = 0, no = 0;
  t.map.fail = () => (++n % 5 ? null : (no++, Object.assign(new Error('down'), { status: 503, retryAfter: 20 })));
  await t.go();
  assert.ok(no >= 8);
  assert.equal(t.map.asked.length - no, 41, 'the first one, and forty with an answer');
});

test('who the player is has come after all else was asked for: that is asked for again, what was seen isn\'t', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 });
  t.agent = null; t.want = { keys: false, cards: [], items: false };
  t.each = () => { if (t.map.asked.length === 9 && !t.agent) { t.agent = { faction: 'res', level: 8 }; t.want = { keys: true, cards: ['x'], items: false }; } };
  await t.go();
  assert.deepEqual([t.status().state, t.log.filter((x) => x === 'keys').length], ['links', 1]);
  const whole = place({ km: 10, dense: 200, portals: 40 });
  await whole.go();
  assert.ok(t.map.asked.length <= whole.map.asked.length + 1, `${t.map.asked.length} for ${whole.map.asked.length}`);
});

test('hidden for hours in the middle: what has got old is looked at anew', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 });
  let show;
  t.each = () => { if (t.map.asked.length === 9 && !show) { t.hidden = new Promise((ok) => { show = ok; }); } };
  const on = t.go();
  for (let i = 0; i < 3000 && !show; i++) await null;
  for (let i = 0; i < 300; i++) await null;
  assert.equal(t.map.asked.length, 9);
  t.now += 180 * MIN; t.hidden = null; show();
  await on;
  assert.ok(t.zone.links(t.now - 10 * MIN));
});

test('room in the minute is left for the map and COMM', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 });
  for (let i = 0; i < 48; i++) t.budget.count();
  let least = 60;
  t.map.fail = () => { least = Math.min(least, t.budget.left()); return null; };
  await t.go();
  assert.equal(least, RESERVE);
  assert.ok(t.states.some((x) => x.startsWith('Пауза: лимит запросов. Продолжу через ')));
  assert.equal(t.status().state, 'links');
  assert.equal(t.zone.links(), true);
  // what is checked is told, the pause after it isn't in the way
  for (let i = 0; i < 60; i++) t.budget.count();
  assert.match(checkText(t.status()), /^Линки проверены\. /);
});

test('a step of the linking looks around itself: the frame of its portal and the pieces along its lines', async () => {
  const t = place({ km: 10, dense: 200, portals: 40 });
  await t.go();
  const { asked } = t.map, first = asked.length, at0 = t.status().at;
  const here = { portals: [t.plan.portals.at(-1).key], links: new Set([linkKey(...t.lines.at(-1))]) };
  t.plan = { ...t.plan, here };
  t.now += 11 * MIN;
  await t.go({ step: true });
  const got = asked.slice(first);
  assert.ok(got.length >= 2 && got.length <= 4, String(got.length));
  assert.equal(got[0].zoom, 15);
  assert.ok(boxHas(got[0].box, here.portals[0].split(',').map(Number)));
  assert.equal(await t.go({ step: true }), false, 'and not again');
  assert.ok(t.status().at >= at0);
});

// ---- the marks of the linking by the pieces ----
test('a link of the plan has fallen and the map comes in pieces: its mark goes once and doesn\'t come back, the others stay', async () => {
  let fell = 0, cuts = 0;
  for (let seed = 1; fell < 40; seed++) {
    const r = rng(seed), war = randomWar(r, { order: false }), ups = war.up.map(([a, b]) => linkKey(a, b));
    if (ups.length < 3) continue;
    const world = { portals: [...war.portals, ...war.camp], fields: [], links: [...war.up.map(([a, b], i) => ({ id: 'u' + i, a, b, faction: 'res' })), ...war.enemy.map(([a, b], i) => ({ id: 'n' + i, a, b, faction: 'enl' }))] };
    war.input = { ...war.input, thrown: [], data: undefined };
    const app = createApp({ war, disk: new Map() }), map = createFakeMap(world, { most: { links: 4 + r.int(6) }, now: () => ++app.time }), whole = createFakeMap(world, { now: () => ++app.time });
    const all = boxOf({ lat: 55, lng: 37 }, { lat: 56, lng: 38 });
    app.news({ data: whole.answer(all, 15) });
    for (const id of ups) assert.ok(app.walk.thrown.has(id), `seed ${seed}: it stands`);
    const gone = r.pick(ups), zone = createSkyZone();
    world.links = world.links.filter((l) => linkKey(l.a, l.b) !== gone);
    zone.plan('a', war.links.map(([a, b]) => line(a, b)), war.portals);
    const since = ++app.time;
    let was = true, went = 0;
    for (let next; (next = zone.next(since)); ) {
      const data = map.answer(next.box, next.zoom);
      cuts += data.truncated.links;
      zone.seen(data); app.news({ data }); zone.came(next.piece, data);
      const is = app.walk.thrown.has(gone);
      assert.ok(was || !is, `seed ${seed}: it is back`);
      went += was && !is; was = is;
    }
    if (zone.links(since)) assert.equal(went, 1, `seed ${seed}`);
    for (const id of ups) assert.equal(app.walk.thrown.has(id), id !== gone || !went, `seed ${seed}`);
    app.news({ data: map.answer(all, 13) });
    assert.ok(!went || !app.walk.thrown.has(gone));
    fell += went;
  }
  assert.ok(cuts > 40, 'cut answers were among them');
});

test('of a large plan only the portals of the nearest steps are told of as not known', () => {
  const war = randomWar(rng(5)), dark = { ...war.input, thrown: [], data: { ...war.input.data, portals: [], corners: [], links: [], fields: [] } }, now = planSteps(dark);
  now.plan.portals.forEach((p) => { p.onPortal = true; });
  const unseen = (near) => planProblems({ now, data: dark.data, near }).find((p) => p.code === 'unseen')?.portals.length ?? 0, keys = now.throws.map((e) => e.from.key);
  assert.ok(unseen(null) > 2);
  assert.equal(unseen([keys[0]]), 1);
  assert.equal(unseen([]), 0);
});
