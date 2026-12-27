import { test } from 'node:test';
import assert from 'node:assert/strict';
import { at, coordKey, createRig, flush, linkKey, MIN, run, SEC, T0, wideArea } from './fixtures/watch-rig.js';
import { cleanRecord, tabLock } from '../src/plugins/sky-watch.js';

// a small plan: a triangle of about a kilometre
const A = at(0, 0, 'a'), B = at(1, 0, 'b'), C = at(0.5, 0.9, 'c');
const small = (more) => createRig({ portals: [A, B, C], lines: [[A, B], [B, C], [A, C]], ...more });
// across it, and beside it
const X = at(0.5, -0.4, 'x'), Y = at(0.52, 0.4, 'y'), FAR = at(4, 4, 'far'), FAR2 = at(4.4, 4, 'far2');
const started = async (r) => { r.watch.start(); await flush(); await run(r, 2 * SEC); return r; };
const whats = (r) => r.told.filter((x) => ['waits', 'shown', 'missing', 'fell'].includes(x.what)).map((x) => x.what);

// ---- Л: a link COMM has named ----
test('Л1: a link COMM names across the plan is asked for at once, and is told of as shown only when the map has it', async () => {
  const r = await started(small({ mapLate: 90 * SEC }));
  await run(r, 3 * MIN);
  const thrown = r.clock.t;
  const id = r.throw(X, Y);
  while (!r.said('waits').length) await run(r, SEC);
  const named = r.clock.t, asked = r.log.filter((x) => x.kind === 'map' && x.t === named && x.zoom === 13);
  assert.equal(asked.length, 1, 'asked in the same second');
  assert.ok(asked[0].box.s < Y.lat && asked[0].box.n > Y.lat, 'around the end nearest to the plan');
  assert.ok(asked[0].box.n - asked[0].box.s < 0.0095, 'a kilometre across');
  assert.ok(named - thrown < 90 * SEC);
  assert.equal(r.said('shown').length, 0, 'the map is behind');
  await run(r, 2 * MIN);
  assert.deepEqual(whats(r), ['waits', 'shown']);
  assert.equal(r.said('shown')[0].id, id);
});
test('Л1: a link of the plan itself, one beside it and one the map shows already call for nothing', async () => {
  const r = await started(small());
  const quiet = (since) => r.log.filter((x) => x.t > since && x.kind === 'map').length;
  r.throw(A, B, { faction: 'res' }); r.throw(FAR, FAR2);
  await run(r, 65 * SEC);
  assert.deepEqual(whats(r), []);
  r.throw(X, Y, { silent: true });
  await r.look();
  const since = r.clock.t;
  r.event('link_create', [X, Y]);
  await run(r, 65 * SEC);
  assert.deepEqual(whats(r), []);
  assert.ok(quiet(since) <= 2, 'the round alone');
  // the plan crosses itself: a link of it is no trouble even so
  const own = await started(createRig({ portals: [A, B, X, Y], lines: [[A, B], [X, Y]], mapLate: 9 * MIN }));
  own.throw(X, Y, { faction: 'res' }); await run(own, 65 * SEC);
  assert.deepEqual(whats(own), []);
});
test('Л1: a field over a portal of the plan is asked for around that portal', async () => {
  const r = await started(small()), v = [at(-1, -0.5, 'u'), at(1, -0.6, 'v'), at(0, 1.4, 'w')];
  r.event('field_create', v);
  await run(r, 61 * SEC);
  const { box } = r.log.filter((x) => x.kind === 'map' && x.t === r.said('waits')[0].t)[0];
  assert.ok([A, C].some((p) => p.lat > box.s && p.lat < box.n && p.lng > box.w && p.lng < box.e));
});
test('Л2: a map that stays behind is asked again after 30, 60 and 120 seconds, and no more', async () => {
  const r = await started(small({ mapLate: 60 * MIN }));
  await run(r, 4 * MIN);
  r.throw(X, Y);
  await run(r, 6 * MIN);
  const [{ t }] = r.said('waits'), extra = r.log.filter((x) => x.kind === 'map' && x.zoom === 13 && Math.abs((x.box.n + x.box.s) / 2 - Y.lat) < 1e-6 && x.t >= t).map((x) => (x.t - t) / SEC);
  assert.deepEqual(extra, [0, 30, 60, 120]);
  assert.deepEqual(whats(r), ['waits', 'missing']);
});
test('Л2: one that fell, or lost an end, while it was waited for is told of so', async () => {
  for (const [kind, ps] of [['link_destroy', [Y, X]], ['neutralize', [X]], ['capture', [Y]]]) {
    const r = await started(small({ mapLate: 60 * MIN }));
    r.event('link_create', [X, Y]);
    while (!r.said('waits').length) await run(r, SEC);
    r.event(kind, ps);
    await run(r, 61 * SEC);
    assert.deepEqual(whats(r), ['waits', 'fell'], kind);
    await run(r, 3 * MIN);
    assert.equal(r.said('missing').length, 0);
  }
  // both words at once: nothing is told
  const r = await started(small());
  r.event('link_create', [X, Y]); r.event('link_destroy', [X, Y], { time: r.clock.t + 501 });
  await run(r, 61 * SEC);
  assert.deepEqual(whats(r), []);
});
test('Л3: ten links at ten places at once: a frame in 30 seconds at the most, and the round is not behind', async () => {
  const { portals, lines } = wideArea(10, 10, 40), r = await started(createRig({ portals, lines, mapLate: 60 * MIN }));
  await run(r, 5 * MIN);
  const before = r.log.filter((x) => x.kind === 'map' && x.t >= r.clock.t - 4 * MIN).length;
  const since = r.clock.t;
  for (let i = 0; i < 10; i++) { const [p, q] = lines[i * 7], m = { lat: (p.lat + q.lat) / 2, lng: (p.lng + q.lng) / 2 }; r.throw({ ...at(0, 0, 'n' + i), lat: m.lat - 0.004, lng: m.lng - 0.0061 }, { ...at(0, 0, 's' + i), lat: m.lat + 0.004, lng: m.lng + 0.0061 }); }
  await run(r, 8 * MIN);
  assert.equal(r.said('waits').length, 10);
  const small = r.log.filter((x) => x.kind === 'map' && x.zoom === 13 && x.t > since && x.box.n - x.box.s < 0.028).map((x) => x.t);
  assert.ok(small.length >= 10, `${small.length} frames`);
  for (let i = 1; i < small.length; i++) assert.ok(small[i] - small[i - 1] >= 30 * SEC);
  const all = r.log.filter((x) => x.kind === 'map' && x.t > since && x.t <= since + 4 * MIN).length;
  assert.ok(all - small.filter((t) => t <= since + 4 * MIN).length >= before - 1, 'the round goes on beside them');
  assert.ok(r.most(since) <= 5, `${r.most(since)} in a minute`);
});

// ---- З: the requests ----
const PLANS = [['1 km', 1, 1, 9], ['5×5', 5, 5, 30], ['10×10', 10, 10, 60], ['100×60', 100, 60, 60], ['200×150', 200, 150, 80]];
// minutes, by the plan (§3.5): a link of the plan gone without a word of COMM, one thrown from afar, both at the worst and with the second look
const GONE = { '1 km': 4, '5×5': 13, '10×10': 26, '100×60': 90, '200×150': 320 };
for (const [name, w, h, n] of PLANS) test(`З1: an hour over ${name}: at the most 3 requests a minute, 5 with incidents, the delays as they are promised`, async () => {
  const { portals, lines } = wideArea(w, h, n), r = await started(createRig({ portals, lines }));
  await run(r, 30 * MIN);
  assert.ok(r.most(T0 + 10 * SEC) <= 3, `${r.most(T0)} in a quiet minute`);
  assert.ok(r.count(T0, T0 + 30 * MIN) <= 61, `${r.count(T0, T0 + 30 * MIN)} in half an hour`);
  // something every three minutes, told by COMM: the map shows it within half a minute of its word
  const since = r.clock.t, late = [];
  for (let i = 0; i < 10; i++) {
    const [p, q] = lines[(i * 5) % lines.length], m = { lat: (p.lat + q.lat) / 2, lng: (p.lng + q.lng) / 2 }, d = 0.0004;
    const t = r.clock.t, key = r.throw({ ...at(0, 0, 'n' + i), lat: m.lat - d, lng: m.lng - d * 1.7 }, { ...at(0, 0, 's' + i), lat: m.lat + d, lng: m.lng + d * 1.7 });
    r.watch.stir();
    for (let k = 0; k < 170 + i * 3; k++) { await run(r, SEC); if (r.seenLinks.has(key) && late.length <= i) late.push((r.clock.t - t) / SEC); }
  }
  assert.equal(late.length, 10);
  assert.ok(Math.max(...late) <= 32, `the worst ${Math.max(...late)} s`);
  assert.ok(late.reduce((s, x) => s + x, 0) / 10 <= 20, 'on average');
  assert.ok(r.most(since) <= 5, `${r.most(since)} in a busy minute`);
});
for (const [name, w, h, n] of PLANS.slice(0, 4)) test(`З1: ${name}, COMM is silent: the round finds a link come from afar and one of the plan gone`, async () => {
  const { portals, lines } = wideArea(w, h, n), r = createRig({ portals, lines, mute: () => true }), mid = lines[Math.floor(lines.length / 2)];
  r.world.links.push({ id: 'own', a: mid[0], b: mid[1], faction: 'res' }); r.change(() => {});
  await started(r); await run(r, 5 * MIN);
  // from afar, over all of it
  let t = r.clock.t, i = 0;
  const cy = (portals[0].lat + portals.at(-1).lat) / 2, key = r.throw({ ...at(-6, 0, 'w'), lat: cy }, { ...at(w + 6, 0, 'e'), lat: cy + 0.0011 });
  while (!r.seenLinks.has(key) && i++ < 600) await run(r, SEC);
  assert.ok((r.clock.t - t) / MIN <= (w > 1 ? 3.1 : 4.1), `from afar: ${(r.clock.t - t) / MIN} min`);
  // gone: a load that should have shown it, and then the second look
  r.drop(linkKey(...mid), { silent: true });
  t = r.clock.t; i = 0;
  let doubted = false;
  r.onLoad = (d) => { const b = d.bbox, p = mid.some((q) => q.lat > b.s && q.lat < b.n && q.lng > b.w && q.lng < b.e); if (!doubted && p && !d.lod.min_link_length_m) { doubted = true; r.watch.doubt(linkKey(...mid), mid, d.observedAt); } };
  while (!r.said('gone').length && i++ < GONE[name] * 60) await run(r, 1 * SEC);
  assert.ok(r.said('gone').length, `not found in ${GONE[name]} min`);
  assert.ok(r.said('gone')[0].t - r.said('gone')[0].since >= 30 * SEC, 'the second look is not sooner than in 30 s');
  assert.ok(r.most(T0 + 10 * SEC) <= 5);
});
test('З1: a dense city: pieces too large for an answer are divided, all are seen in their turn', async () => {
  const { portals, lines } = wideArea(10, 10, 60), r = createRig({ portals, lines, most: { links: 55 } }), { first } = r.parts;
  for (let i = 0; i < 500; i++) { const x = (i % 25) * 0.4, y = Math.floor(i / 25) * 0.5; r.world.links.push({ id: 'z' + i, a: at(x, y, 'za' + i), b: at(x + 0.05, y + 0.05, 'zb' + i), faction: 'enl' }); }
  r.change(() => {});
  await started(r);
  // the check has begun it and got half the way
  for (let i = 0; i < 6; i++) { const q = r.parts.next(r.clock.t); r.parts.came(q.piece, await r.load(q.box, q.zoom, null, 'check')); }
  await run(r, 55 * MIN);
  assert.ok(r.parts.pieces().of > first + 3, 'divided');
  const { of } = r.parts.pieces(), old = (r.clock.t - r.parts.asOf()) / MIN;
  assert.ok(r.parts.asOf() && old <= of * 3 + 6, `${of} pieces, the oldest seen ${old} min ago`);
  assert.ok(r.most(T0 + 70 * SEC) <= 3);
});
test('З2: this page and another device together stay within the limit of 60', async () => {
  const sent = [], account = (t) => { while (sent.length && t - sent[0] >= MIN) sent.shift(); sent.push(t); return sent.length > 60 ? { status: 429, code: 'rate_limited', retryAfter: 20 } : null; };
  const { portals, lines } = wideArea(10, 10, 40), clock = { t: T0 }, rigs = [0, 1].map(() => createRig({ portals, lines, clock, account }));
  for (const r of rigs) { r.watch.start(); r.watch.stir(); }
  await flush();
  // each has a map and COMM of its own on screen, and things go on
  await run(rigs, 20 * MIN, (t) => { for (const r of rigs) { if ((t / SEC) % 10 === 0) { r.budget.count(); account(t); } if ((t / SEC) % 45 === 0) r.watch.stir(); } });
  assert.ok(rigs.every((r) => r.most() <= 5));
  assert.ok(sent.length <= 30, `${sent.length} in the last minute`);
});
test('З3: the frame of the step is on screen: the request goes to the links instead', async () => {
  const { portals, lines } = wideArea(10, 10, 40), r = await started(createRig({ portals, lines }));
  await run(r, 10 * MIN);
  const zooms = (since) => r.log.filter((x) => x.kind === 'map' && x.t > since).map((x) => x.zoom), since = r.clock.t;
  assert.ok(zooms(T0).includes(15) && zooms(T0).includes(13) && zooms(T0).includes(11), 'all the three in their turn');
  await run(r, 12 * MIN, (t) => { if ((t / SEC) % 30 === 0) for (const p of portals.slice(0, 3)) r.screen({ s: p.lat - 0.004, n: p.lat + 0.004, w: p.lng - 0.006, e: p.lng + 0.006 }); });
  assert.ok(!zooms(since).slice(1).includes(15), 'no frame');
  assert.ok(r.count(since, Infinity, 'map') >= 11, 'and no request less');
});
test('З3: everything is on screen: the map is not asked at all', async () => {
  const r = await started(small()), since = r.clock.t, b = { s: A.lat - 0.01, n: C.lat + 0.01, w: A.lng - 0.01, e: B.lng + 0.01 };
  await run(r, 5 * MIN, (t) => { if ((t / SEC) % 30 === 0) r.screen(b); });
  assert.equal(r.count(since, Infinity, 'map'), 0);
  assert.ok(r.count(since, Infinity, 'comm') >= 4);
});
test('З4: with 30 requests free it is silent, and says so; it asks with 31', async () => {
  const r = await started(small()), spend = (n) => { for (let i = 0; i < n; i++) r.budget.count(); };
  await run(r, 70 * SEC);
  while (r.budget.left() > 30) spend(1);
  const n = r.log.length;
  let least = 60;
  await run(r, 59 * SEC, () => { while (r.budget.left() > 30) spend(1); least = Math.min(least, r.budget.left()); });
  assert.equal(r.log.length, n);
  assert.equal(r.watch.status().state, 'held');
  assert.equal(r.watch.status().held.why, 'limit');
  await run(r, 70 * SEC);
  assert.ok(r.log.length > n);
  assert.equal(r.watch.status().state, 'on');
});
test('З4: the first minute after the page was loaded counts as if 20 had been spent', async () => {
  const some = async (born, spent) => { const r = small({ born }); for (let i = 0; i < spent; i++) r.budget.count(); r.watch.start(); await flush(); await run(r, 5 * SEC); return r.log.length; };
  assert.equal(await some(T0, 9), 1);
  assert.equal(await some(T0, 10), 0);
  assert.equal(await some(T0 - 2 * MIN, 29), 1);
  assert.equal(await some(T0 - 2 * MIN, 30), 0);
});
for (const kind of ['comm', 'map', 'other']) test(`З5: a refusal for the limit (${kind}): a pause as long as it asks, then half the pace, then as before`, async () => {
  const r = await started(small());
  await run(r, 3 * MIN);
  const no = { status: 429, code: 'rate_limited', retryAfter: 90 };
  let when = 0;
  if (kind === 'other') { r.pause.note(no); when = r.clock.t; } else { r.fail = (k) => { if (k !== kind) return null; r.fail = null; when = r.clock.t; return no; }; while (!when) await run(r, SEC); }
  await run(r, 3 * SEC);
  assert.equal(r.watch.status().state, 'held');
  await run(r, 85 * SEC);
  assert.equal(r.log.filter((x) => x.t > when).length, 0, 'silent till then');
  await run(r, 5 * SEC);
  const since = r.clock.t;
  await run(r, 8 * MIN);
  assert.ok([4, 5].includes(r.count(since, Infinity, 'comm')), `${r.count(since, Infinity, 'comm')} in 8 minutes at half the pace`);
  assert.ok(r.count(since, Infinity, 'map') <= 4);
  await run(r, 4 * MIN);
  const then = r.clock.t;
  await run(r, 8 * MIN);
  assert.equal(r.count(then, Infinity, 'comm'), 8, 'as before');
});
test('З5: an error of the server and no connection: again after 30 seconds, 1, 2 and 5 minutes, an answer brings back the usual way', async () => {
  for (const no of [{ status: 500, code: 'server_error' }, { status: 0, code: 'network' }]) {
    const r = await started(small());
    r.fail = () => no;
    const times = [];
    await run(r, 25 * MIN);
    for (const x of r.log.slice(1)) if (!times.length || x.t - times.at(-1) > SEC) times.push(x.t);
    assert.deepEqual(times.slice(1, 6).map((t, i) => Math.round((t - times[i]) / 30000) / 2), [0.5, 1, 2, 5, 5], no.code);
    assert.equal(r.watch.status().held.why, no.code === 'network' ? 'network' : 'server');
    r.fail = null;
    const n = r.log.length;
    r.watch.retry(); await run(r, SEC);
    assert.ok(r.log.length > n, 'at once when it is asked to');
    const since = r.clock.t; await run(r, 5 * MIN);
    assert.ok(r.count(since) >= 8);
  }
});
test('З6: 200 events a minute: less around the plan is read, then the rest is left; no check of it all', async () => {
  const r = await started(small()), P = at(0.4, 0.2, 'busy');
  const boxes = new Set();
  await run(r, 20 * MIN, () => { for (let i = 0; i < 4; i++) r.event(i % 2 ? 'capture' : 'neutralize', [P]); });
  for (const x of r.log) if (x.kind === 'comm') boxes.add(x.box.n - x.box.s);
  assert.equal(boxes.size, 4, 'four sizes');
  assert.ok([...boxes].every((x, i, all) => !i || x < all[i - 1]));
  assert.equal(r.watch.status().flood, true);
  const news = r.log.filter((x) => x.kind === 'comm' && !x.after);
  assert.ok(news.length >= 5, 'a fresh first page');
  assert.ok(r.log.filter((x) => x.kind === 'map').length <= 21, 'the map as before');
  await run(r, 4 * MIN);
  assert.equal(r.watch.status().flood, false, 'it is over');
});
// the map shows all of it now
const seenAll = (r) => { r.screen(r.parts.area(), 13); return r.clock.t; };
test('З6: a stretch of COMM left unread isn\'t known till the map has gone round the plan, then it is again', async () => {
  const P = at(0.4, 0.2, 'busy'), flood = (r, n) => { for (let i = 0; i < n; i++) r.event(i % 2 ? 'capture' : 'neutralize', [P], { time: r.clock.t - 1000 + i }); };
  // the server doesn't take the pointer, and there is more on the first page than was read
  for (const [n, missed] of [[40, false], [80, true]]) {
    const r = await started(small({ near: [] })); r.event('capture', [A]); await run(r, 5 * MIN);
    r.checking = true; const seen = r.clock.t; seenAll(r); await run(r, 3 * MIN);
    assert.ok(r.watch.knownAt(seen) >= r.clock.t - MIN - SEC);
    const read = r.watch.knownAt(seen);
    r.fail = (k) => (k === 'comm' ? (r.fail = null, { status: 400, code: 'invalid_cursor' }) : null); flood(r, n); await run(r, 63 * SEC);
    assert.equal(r.watch.status().missed, missed, `${n}`);
    if (!missed) { assert.ok(r.watch.knownAt(seen) >= r.clock.t - MIN - SEC); continue; }
    assert.ok(r.watch.knownAt(seen) <= read + MIN + SEC, 'as of the last word before');
    await run(r, 10 * MIN); assert.equal(r.watch.status().missed, true); assert.ok(r.watch.knownAt(seen) <= read + MIN + SEC, 'however long it goes on');
    r.screen({ s: A.lat - 0.001, n: A.lat + 0.001, w: A.lng - 0.001, e: A.lng + 0.001 }, 13); assert.equal(r.watch.status().missed, true, 'a look at a corner of the plan is not all of it');
    const kept = cleanRecord(JSON.parse(JSON.stringify(r.watch.record()))); assert.deepEqual(kept.comm.hole, r.watch.record().comm.hole);
    // and once more, with the first of them not made up for
    r.fail = (k) => (k === 'comm' ? (r.fail = null, { status: 400, code: 'invalid_cursor' }) : null); flood(r, n); await run(r, 63 * SEC); assert.ok(r.watch.knownAt(seen) <= read + MIN + SEC);
    const anew = seenAll(r); assert.equal(r.watch.status().missed, false); await run(r, 2 * MIN);
    assert.ok(r.watch.knownAt(anew) >= r.clock.t - MIN - SEC);
  }
  // left unread for being too much
  const r = await started(small()); r.event('capture', [A]); await run(r, MIN); const t = seenAll(r); r.checking = true; await run(r, 2 * MIN);
  const read = r.watch.knownAt(t); await run(r, 4 * MIN, () => { for (let i = 0; i < 6; i++) r.event('capture', [P]); });
  assert.ok(r.watch.knownAt(t) <= read + MIN + SEC); r.checking = false;
  assert.equal(r.watch.status().missed, true);
  await run(r, 6 * MIN); assert.equal(r.watch.status().missed, false, 'the round of a small plan is short');
  for (const bad of [{ from: 'x', to: 5 }, { from: 5 }]) { const kept = r.watch.record(); assert.equal(cleanRecord({ ...kept, comm: { ...kept.comm, hole: bad } }), null); }
});
test('З6: after ten quiet minutes more around the plan is read again, step by step, and nothing is told of twice', async () => {
  const r = await started(small()), P = at(0.4, 0.2, 'busy'), size = () => { const { box } = r.log.filter((x) => x.kind === 'comm').at(-1); return box.n - box.s; };
  const full = size(); await run(r, 9 * MIN, () => { for (let i = 0; i < 6; i++) r.event('capture', [P]); }); await run(r, 2 * MIN); const least = size(); assert.ok(least < full / 2);
  // read in two or three pages each time it is still much
  await run(r, 15 * MIN, (t) => { if (t % (2 * SEC)) return; for (let i = 0; i < 3; i++) r.event('capture', [P]); }); assert.equal(size(), least);
  const told = r.said('event').map((x) => x.id); await run(r, 9 * MIN); assert.equal(size(), least);
  await run(r, 3 * MIN); const next = size(); assert.ok(next > least && next < full);
  r.watch.more(); await run(r, 29 * MIN); assert.equal(size(), full);
  assert.equal(r.said('event').filter((x) => told.includes(x.id)).length, told.length);
  assert.equal(r.watch.status().missed, false);
  r.watch.more(); await run(r, 12 * MIN); assert.equal(size(), full, 'no more than there is');
});
test('З6: a drawing changed a little goes on with the same feed', async () => {
  const r = await started(small());
  await run(r, 2 * MIN);
  const D = { ...B, lat: B.lat + 0.0008 };
  r.parts.plan('plan', [[A, D, linkKey(A, D)], [D, C, linkKey(D, C)]], [A, D, C]);
  await run(r, 2 * MIN);
  assert.equal(new Set(r.log.filter((x) => x.kind === 'comm').map((x) => JSON.stringify(x.box))).size, 1);
  // far out of it: anew, and what was read is not told of as news
  r.event('capture', [A]); await run(r, 65 * SEC);
  const E = at(20, 0, 'e');
  r.event('capture', [E], { time: r.clock.t - 3 * MIN });
  r.parts.plan('plan', [[A, E, linkKey(A, E)]], [A, E]);
  const told = r.told.length;
  await run(r, 65 * SEC);
  assert.equal(new Set(r.log.filter((x) => x.kind === 'comm').map((x) => JSON.stringify(x.box))).size, 2);
  assert.deepEqual(r.told.slice(told).filter((x) => x.what === 'event').map((x) => x.how), ['first']);
});
test('З7: the first page is no news, an empty one neither; the first event after it is', async () => {
  const r = small();
  r.event('capture', [A], { time: T0 - MIN });
  await started(r);
  assert.deepEqual(r.said('event').map((x) => x.how), ['first']);
  r.event('capture', [B]); await run(r, 61 * SEC);
  assert.deepEqual(r.said('event').map((x) => x.how), ['first', 'news']);
  const e = await started(small());
  await run(e, 5 * MIN);
  assert.deepEqual(e.said('event'), []);
  e.event('capture', [B]); await run(e, 61 * SEC);
  assert.deepEqual(e.said('event').map((x) => x.how), ['news']);
});
test('З7: a pointer the server does not take any more: the first page, what is later than the last event read is news', async () => {
  const r = await started(small());
  r.event('capture', [A]); await run(r, 61 * SEC);
  let once = true;
  r.fail = (k) => { if (k !== 'comm' || !once) return null; once = false; return { status: 400, code: 'invalid_cursor' }; };
  r.event('capture', [B]);
  await run(r, 63 * SEC);
  assert.deepEqual(r.said('event').map((x) => [x.id, x.how]), [['e0', 'news'], ['e1', 'news']]);
});

// ---- Т: the way of it ----
test('З4: the caution of the first minute is no limit; what it promises is kept', async () => {
  for (const [age, spent] of [[10, 21], [40, 15], [0, 25]]) {
    const r = small({ born: T0 - age * SEC }); for (let i = 0; i < spent; i++) r.budget.count();
    r.watch.start(); await flush(); await run(r, SEC);
    const { state, held } = r.watch.status(); assert.deepEqual([state, held.why], ['held', 'young']);
    assert.ok(held.until <= T0 + (60 - age) * SEC, `${(held.until - T0) / SEC}`);
    await run(r, held.until - r.clock.t - SEC); assert.equal(r.log.length, 0);
    await run(r, 2 * SEC); assert.ok(r.log.length > 0, 'it begins then'); assert.equal(r.watch.status().state, 'on');
  }
  // at the server's word it is one
  const r = small({ born: T0 }); r.pause.note({ status: 429, code: 'rate_limited', retryAfter: 90 }); r.watch.start(); await flush(); await run(r, SEC);
  assert.equal(r.watch.status().held.why, 'limit');
});
test('a server that says no is not asked again', async () => {
  for (const [no, why, n] of [[{ status: 403, code: 'legal_required' }, 'legal', 1], [{ status: 451, code: 'legal_required' }, 'legal', 1], [{ status: 403, code: 'origin_denied' }, 'denied', 1], [{ status: 403, code: 'forbidden' }, 'denied', 1]]) {
    const r = await started(small()); await run(r, 5 * MIN);
    const was = r.log.length; r.fail = (k) => (k === 'comm' ? no : null); await run(r, 5 * MIN);
    assert.deepEqual([r.stops, r.log.slice(was).filter((x) => x.kind === 'comm').length, r.watch.status().stopped.why], [[why], n, why], JSON.stringify(no));
    const then = r.log.length; await run(r, 10 * MIN); assert.equal(r.log.length, then);
  }
});
test('an answer that can\'t be read never ends the watching: it asks on as after a 500, whichever of the two requests failed first', async () => {
  for (const first of ['comm', 'map', null]) for (const code of ['origin_denied', 'network']) {
    const r = await started(small()); await run(r, 5 * MIN);
    const from = r.clock.t, till = from + 40 * MIN; r.fail = (k) => (r.clock.t < till && (!first || k === first || r.clock.t > from + 2 * MIN) ? { code } : null);
    let paused = 0; await run(r, 40 * MIN, () => { if (r.watch.status().state === 'held') { assert.equal(r.watch.status().held.why, 'network'); paused++; } });
    const failed = r.log.filter((x) => x.t > from + 3 * MIN && x.t <= till).map((x) => x.t), gaps = [...new Set(failed)].map((t, i, all) => t - all[i - 1]).slice(1);
    assert.deepEqual([r.stops, r.watch.on, paused > 30 * 60], [[], true, true], `${first} ${code}`);
    assert.ok(failed.length >= 7 && failed.length <= 24 && gaps.slice(-4).every((g) => g >= 5 * MIN && g < 6 * MIN), `${first}: ${gaps}`);
    await run(r, 6 * MIN); assert.equal(r.watch.status().state, 'on', 'the server is back');
  }
});
test('from an error to an answer it is a pause in words too, and COMM is asked when it was promised', async () => {
  for (const first of ['comm', 'map']) for (const no of [{ status: 500, code: 'server_error' }, { code: 'network' }]) {
    const r = await started(small()); await run(r, 5 * MIN); const till = r.clock.t + 12 * MIN; const off = []; let since = 0, promised = 0;
    r.fail = (k) => { if (r.clock.t >= till || (!since && k !== first)) return null; if (promised && k === 'comm') off.push((r.clock.t - promised) / SEC); since ||= r.clock.t; return no; };
    await run(r, 11 * MIN, () => { const { state, held } = r.watch.status(); if (!since) return; assert.equal(state, 'held', `${first} ${(r.clock.t - since) / SEC}`); promised = held.until || promised; });
    assert.ok(off.length >= 3 && off.every((x) => x >= 0 && x <= 1), `${first}: ${off}`);
    // «↻»: it is asked now, and is no «Слежу» till there is an answer
    r.watch.retry(); assert.deepEqual(r.watch.status().held, { until: 0, why: no.status ? 'server' : 'network' });
    r.fail = null; await run(r, 3 * SEC); assert.equal(r.watch.status().state, 'on');
  }
});
test('what came while nothing answered for ten minutes is news: the player was there all the while; a longer silence is a break', async () => {
  for (const [ms, how] of [[3 * MIN, 'news'], [10 * MIN, 'news'], [25 * MIN, 'back']]) {
    const r = await started(small()); await run(r, 5 * MIN); const till = r.clock.t + ms; r.fail = () => (r.clock.t < till ? { status: 500 } : null);
    await run(r, MIN); const e = r.event('capture', [A]); await run(r, ms + 6 * MIN);
    assert.deepEqual([r.told.find((x) => x.id === e.id).how, r.said('back').length], [how, how === 'back' ? 1 : 0], `${ms / MIN} min`);
  }
});
test('COMM has kept silent about a link the map has found: only if it was read there all the while, and five minutes later', async () => {
  const h = (r, a, b, over = [linkKey(A, B)]) => ({ id: linkKey(a, b), ends: [a, b], over, field: false, since: r.clock.t });
  const r = await started(small()); seenAll(r); await run(r, 3 * MIN);
  assert.equal(r.watch.untold(h(r, X, Y), r.clock.t), false, 'the place hasn\'t been looked at since COMM is read');
  await run(r, 4 * MIN); seenAll(r); await run(r, 2 * MIN);
  const it = h(r, X, Y), far = h(r, X, at(0.5, 400, 'far')); assert.equal(r.watch.untold(it, it.since), null, 'too early'); assert.equal(r.watch.untold(far, far.since), false, 'COMM isn\'t read there');
  assert.equal(r.watch.untold(it, 5), false, 'it was there before');
  await run(r, 4 * MIN + 50 * SEC); assert.equal(r.watch.untold(it, it.since), null);
  await run(r, 75 * SEC); assert.equal(r.watch.untold(it, it.since), true);
  // the server doesn't answer about COMM: nothing is said of it
  const q = await started(small()); await run(q, 7 * MIN); seenAll(q); await run(q, MIN); const y = h(q, X, Y); q.fail = (k) => (k === 'comm' ? { status: 500 } : null);
  await run(q, 9 * MIN); assert.equal(q.watch.untold(y, y.since), null); q.fail = null; await run(q, 6 * MIN); assert.notEqual(q.watch.untold(y, y.since), false);
  // a stretch is left unread, or there was a break: what was seen before proves nothing
  for (const spoil of [async (s) => { s.fail = (k) => (k === 'comm' ? (s.fail = null, { status: 400, code: 'invalid_cursor' }) : null); for (let i = 0; i < 80; i++) s.event('capture', [B], { time: s.clock.t - 1000 + i }); }, async (s) => { s.away = true; await run(s, 3 * MIN); s.away = false; }]) {
    const s = await started(small()); await run(s, 7 * MIN); seenAll(s); await run(s, MIN); const z = h(s, X, Y); await spoil(s); await run(s, 9 * MIN); assert.equal(s.watch.untold(z, z.since), false);
  }
});
test('Т1: what was asked of COMM when the page was hidden for a moment is asked again at once', async () => {
  const r = await started(small()); await run(r, 3 * MIN);
  const n = r.count(0, Infinity, 'comm'); while (r.count(0, Infinity, 'comm') === n) { await flush(); r.clock.t += SEC; r.watch.tick(); }
  r.away = true; r.watch.tick(); await flush(); await run(r, 5 * SEC); r.away = false; await run(r, 3 * SEC);
  assert.equal(r.count(0, Infinity, 'comm'), n + 2);
});
test('Т1: away for less than a minute it goes on as if nothing had been, from a minute on it is a break', async () => {
  for (const [ms, how] of [[45 * SEC, 'news'], [65 * SEC, 'back']]) {
    const r = await started(small()); await run(r, 3 * MIN); const { from } = r.watch;
    r.away = true; r.watch.tick(); await run(r, ms); r.event('capture', [A], { time: r.clock.t - 20 * SEC }); r.away = false; await run(r, 62 * SEC);
    assert.deepEqual([r.said('event').at(-1).how, r.said('back').length, r.watch.from === from], [how, how === 'back' ? 1 : 0, how === 'news']);
  }
});
test('Т2: a pause for the limit isn\'t in the hour of work', async () => {
  const r = await started(small()); await run(r, 20 * MIN);
  r.fail = (k) => (k === 'comm' ? (r.fail = null, { status: 429, code: 'rate_limited', retryAfter: 30 * 60 }) : null); await run(r, 32 * MIN);
  await run(r, 35 * MIN); assert.deepEqual([r.watch.status().ask, r.stops], [null, []], '57 minutes of work, 87 in all');
  await run(r, 6 * MIN); assert.ok(r.watch.status().ask != null || r.stops[0] === 'hour');
});
test('Т1: the page or the plan is hidden: nothing is asked, what was asked for is dropped; back, COMM at once', async () => {
  const r = await started(small());
  await run(r, 2 * MIN);
  r.away = true; r.watch.tick();
  assert.equal(r.watch.status().state, 'rest');
  const n = r.log.length;
  await run(r, 5 * MIN);
  assert.equal(r.log.length, n);
  r.event('capture', [A], { time: r.clock.t - 2 * MIN });
  r.away = false; r.watch.tick(); await flush(); await run(r, SEC);
  assert.equal(r.log[n].kind, 'comm');
  assert.ok(r.log.length <= n + 2, 'and the round goes on');
  assert.equal(r.said('event').at(-1).how, 'back');
  // for a moment: no break
  const t = r.said('back').length; r.away = true; r.watch.tick(); await run(r, 4 * SEC); r.away = false; await run(r, 3 * SEC);
  assert.equal(r.said('back').length, t);
});
test('Т2: an hour of work, breaks do not count; with no answer in a minute it stops, «Продолжить» gives another', async () => {
  const r = small();
  r.event('capture', [A]); await started(r);
  await run(r, 30 * MIN);
  r.away = true; await run(r, 15 * MIN); r.away = false;
  await run(r, 29 * MIN);
  assert.equal(r.watch.status().ask, null);
  await run(r, 70 * SEC);
  const { ask } = r.watch.status();
  assert.ok(ask > 0 && ask <= MIN);
  r.watch.more();
  assert.equal(r.watch.status().ask, null);
  await run(r, 59 * MIN);
  assert.equal(r.watch.status().ask, null);
  await run(r, 3 * MIN);
  assert.deepEqual(r.stops, ['hour']);
  assert.equal(r.watch.status().state, 'stopped');
  const n = r.log.length; await run(r, 5 * MIN);
  assert.equal(r.log.length, n);
  r.watch.more(); await flush(); await run(r, 3 * SEC);
  assert.equal(r.watch.status().state, 'on');
  assert.ok(r.said('back').at(-1).ms > 4 * MIN, 'it goes on from where it was');
  assert.ok(r.log.find((x, i) => i >= n && x.kind === 'comm').after, 'with the same feed');
});
test('Т3: the clock ran on for 40 minutes without a tick: a break, not work', async () => {
  const r = await started(small());
  await run(r, 25 * MIN);
  r.clock.t += 40 * MIN;
  const n = r.log.length;
  await run(r, 3 * SEC);
  assert.ok(r.log.length - n <= 2, 'no heap of requests');
  assert.ok(Math.abs(r.said('back').at(-1).ms - 40 * MIN) < 5 * SEC);
  assert.equal(r.watch.status().state, 'on');
  await run(r, 20 * MIN);
  assert.equal(r.watch.status().ask, null, 'the hour is not over');
  await run(r, 15.5 * MIN);
  assert.notEqual(r.watch.status().ask, null);
});
test('Т4: another plan, none, one with no links: it stops and says which; the plan under another id goes on', async () => {
  for (const [p, why] of [[{ id: 'other', near: [] }, 'plan'], [null, 'empty']]) {
    const r = await started(small());
    r.plan = p; r.away = true; r.watch.tick();
    assert.deepEqual(r.stops, [why]);
    assert.equal(r.watch.status().stopped.id, 'plan');
    const n = r.log.length; r.away = false; await run(r, 2 * MIN);
    assert.equal(r.log.length, n);
  }
  const r = await started(small());
  r.watch.rename('plan', 'copy'); r.plan = { ...r.plan, id: 'copy' };
  await run(r, 2 * MIN);
  assert.equal(r.watch.on, true);
});
test('Т5: the page loaded anew goes on with the hour and the feed it had', async () => {
  const r = await started(small());
  await run(r, 40 * MIN);
  const kept = cleanRecord(JSON.parse(JSON.stringify(r.watch.record())));
  const next = small({ clock: { t: r.clock.t + 4 * SEC } });
  assert.equal(next.watch.start({ kept }), true);
  await flush(); await run(next, 2 * SEC);
  assert.equal(next.log[0].kind, 'comm');
  assert.equal(next.log[0].after, kept.comm.after, 'from where it was');
  await run(next, 18 * MIN);
  assert.equal(next.watch.status().ask, null);
  await run(next, 3 * MIN);
  assert.equal(next.watch.on, next.stops.length === 0);
  assert.ok(next.stops[0] === 'hour' || next.watch.status().ask != null, 'the hour is the one that was');
  assert.equal(small().watch.start({ kept: { ...kept, id: 'other' } }), false);
  for (const bad of [null, {}, { ...kept, id: 5 }, { ...kept, worked: 'x' }, { ...kept, comm: null }, { ...kept, comm: { ...kept.comm, margin: 9 } }, { ...kept, comm: { ...kept.comm, box: { s: 1 } } }]) assert.equal(cleanRecord(bad), null);
});
// the lock as the browser has it
function browserLocks() {
  const held = new Map();
  return { request(name, { ifAvailable }, fn) { if (held.has(name)) { if (ifAvailable) return Promise.resolve(fn(null)); throw new Error('waits'); } held.set(name, 1); return Promise.resolve(fn({ name })).finally(() => held.delete(name)); } };
}
test('Т5: one tab watches; the other says so and does not begin by itself; a hidden one lets go', async () => {
  const locks = browserLocks(), clock = { t: T0 }, [p, q] = [0, 1].map(() => small({ clock, lock: tabLock(locks) }));
  p.watch.start(); await flush(); await run([p, q], 2 * SEC);
  q.watch.start(); await flush(); await run([p, q], 6 * SEC);
  assert.equal(p.watch.status().state, 'on');
  assert.deepEqual(q.stops, ['other']);
  assert.equal(q.log.length, 0);
  p.watch.stop(); await run([p, q], MIN);
  assert.equal(q.watch.on, false, 'not by itself');
  q.watch.start(); await flush(); await run([p, q], 2 * SEC);
  assert.equal(q.watch.status().state, 'on');
  // from one tab to the other and back
  q.away = true; q.watch.tick(); p.watch.start(); await flush(); await run([p, q], 3 * SEC);
  assert.equal(p.watch.status().state, 'on');
  p.away = true; q.away = false; q.watch.tick(); await flush(); p.watch.tick(); await run([p, q], 4 * SEC);
  assert.equal(q.watch.status().state, 'on', 'the lock comes a moment later');
  const none = small({ lock: tabLock(null) });
  none.watch.start(); await flush(); await run(none, SEC);
  assert.equal(none.watch.status().state, 'on', 'no locks in the browser');
});
test('Т6: after a break of 1, 12 and 90 minutes: how much is asked for', async () => {
  const { portals, lines } = wideArea(100, 60, 60), spent = {};
  for (const ms of [1, 12, 90]) {
    const r = createRig({ portals, lines });
    r.event('capture', [portals[0]]); await started(r);
    await run(r, 20 * MIN);
    r.away = true; r.watch.tick();
    for (let i = 0; i < 400; i++) r.event('capture', [portals[0]], { time: r.clock.t + i });
    r.clock.t += ms * MIN; r.away = false;
    const since = r.clock.t;
    r.watch.tick(); await flush(); await run(r, 5 * SEC);
    assert.equal(r.count(since, Infinity, 'comm'), 5, 'five pages at the most');
    await run(r, 5 * MIN);
    spent[ms] = r.count(since, Infinity, 'map');
    const then = r.clock.t; await run(r, 5 * MIN);
    assert.ok(r.count(then, Infinity, 'map') <= 6, 'and then as before');
    assert.ok(r.most(since + 10 * SEC) <= 9, `${r.most(since + 10 * SEC)} in a minute`);
  }
  assert.ok(spent[1] <= 6, `${spent[1]}`);
  assert.ok(spent[12] >= 18 && spent[12] <= 22, `${spent[12]}`);
  assert.ok(spent[90] >= 18 && spent[90] <= 22, `${spent[90]}`);
  // a small plan is soon seen anew
  const r = await started(small());
  await run(r, 5 * MIN); r.away = true; r.watch.tick(); r.clock.t += 90 * MIN; r.away = false;
  const since = r.clock.t; await run(r, 5 * MIN);
  assert.ok(r.count(since, Infinity, 'map') <= 7, `${r.count(since, Infinity, 'map')}`);
});
test('while COMM has told of no link of the other faction, what the map has shown is as old as its last look; how long the round takes is told no shorter than it is', async () => {
  for (const [size, n] of [[1, 9], [10, 49], [60, 60]]) {
    const { portals, lines } = wideArea(size, size, n), r = createRig({ portals, lines, trusts: () => r.trusted });
    r.trusted = false; r.watch.start(); await flush();
    let oldest = 0, least = r.watch.roundMs; // before it has gone round once
    await run(r, 49 * MIN, (t) => { const seen = r.parts.asOf(); if (seen) { oldest = Math.max(oldest, t - seen); least = Math.min(least, r.watch.roundMs); assert.equal(r.watch.knownAt(seen), seen); assert.ok(r.watch.roundMs >= t - seen); } });
    if (size === 60) assert.ok(!oldest && least > 49 * MIN, `${least / MIN}`);
    if (size < 60) assert.ok(least >= oldest * 0.7 && least <= oldest * 2.5 + 2 * MIN, `${size} km: ${least / MIN} told, ${oldest / MIN} min indeed`);
    // it has to wait
    r.checking = true; await run(r, 5 * MIN); if (r.parts.asOf()) assert.ok(r.watch.roundMs >= r.clock.t - r.parts.asOf()); r.checking = false;
    r.trusted = true; const seen = r.parts.asOf(); if (seen >= r.watch.from) assert.ok(r.watch.knownAt(seen) >= r.clock.t - 31 * SEC - MIN);
  }
});
test('what the map has shown is known up to COMM\'s last word, if the watching has gone on since; after a break only what is seen anew', async () => {
  const { portals, lines } = wideArea(1, 1, 9), r = createRig({ portals, lines });
  const before = r.clock.t - 20 * MIN;
  r.watch.start(); await flush(); await run(r, 5 * MIN);
  const seen = r.clock.t; await run(r, 15 * MIN);
  assert.ok(r.clock.t - r.watch.knownAt(seen) <= MIN + SEC, 'known as of the last reading');
  assert.equal(r.watch.knownAt(before), before, 'seen before the watching');
  // COMM doesn't answer
  r.fail = (kind) => kind === 'comm' && { code: 'network' }; const last = r.watch.knownAt(seen); await run(r, 5 * MIN);
  assert.equal(r.watch.knownAt(seen), last);
  r.fail = null; r.away = true; await run(r, 20 * MIN); r.away = false; await run(r, 3 * MIN);
  assert.equal(r.watch.knownAt(seen), seen, 'the break has parted them');
});
test('Л2: a place too crowded to be shown whole is asked for again in ten minutes', async () => {
  const { portals, lines } = wideArea(1, 1, 9), crowd = Array.from({ length: 30 }, (_, i) => { const a = at(0.3 + i * 0.001, 0.3, 'm' + i), b = at(0.3 + i * 0.001, 0.301, 'n' + i); return { id: linkKey(a, b), a, b, faction: 'enl' }; });
  const most = { links: 20 }, r = createRig({ portals, lines, most, world: { portals, links: crowd, fields: [] } });
  r.watch.start(); await run(r, 15 * MIN); assert.equal(r.parts.links(), false);
  most.links = 1000; await run(r, 14 * MIN); assert.equal(r.parts.links(), true);
});
