import { test } from 'node:test';
import assert from 'node:assert/strict';
import { at, coordKey, flush, linkKey, MIN, run, SEC, T0 } from './fixtures/watch-rig.js';
import { createNewsRig } from './fixtures/news-rig.js';
import { cleanKept } from '../src/plugins/sky-news.js';
import { anewText, feedText, lossTitle, newsTitle } from '../src/plugins/sky-words.js';
import { arcsCross, greatArc } from '../src/map/geo.js';
import { linksText } from '../src/plugins/plan-format.js';
import { rng } from './fixtures/random-plans.js';

const A = at(0, 0, 'a'), B = at(1, 0, 'b'), C = at(0.5, 0.9, 'c'), D = at(1.4, 0.9, 'd');
const X = { ...at(0.5, -0.3, 'x'), faction: 'enl' }, Y = { ...at(0.52, 0.3, 'y'), faction: 'enl' }, Z = { ...at(0.3, -0.3, 'z'), faction: 'enl' }, W = { ...at(0.32, 0.25, 'w'), faction: 'enl' };
const small = (more = {}) => { const portals = [A, B, C, D, X, Y, Z, W].map((p) => ({ ...p })); return createNewsRig({ portals: [A, B, C, D], lines: [[A, B], [B, C], [A, C], [B, D], [C, D]], near: [A], world: { portals, links: more.links ?? [], fields: [] }, ...more }); };
const own = (a, b) => ({ id: linkKey(a, b), a, b, faction: 'res' }), foe = (a, b) => ({ id: linkKey(a, b), a, b, faction: 'enl' });
const around = { s: A.lat - 0.02, n: C.lat + 0.02, w: A.lng - 0.03, e: D.lng + 0.03 };
// the plan has been looked at whole, then the watching goes on for a while
const started = async (r, ms = 3 * MIN) => { r.screen(around); r.start(); await flush(); await run(r, ms + 5 * SEC); return r; };
const portal = (r, p) => r.world.portals.find((q) => q.id === p.id);
const take = (r, p, faction, { silent = false, actorId = 'foe', kind = 'capture' } = {}) => { r.change((w) => { w.portals = w.portals.map((q) => (q.id === p.id ? { ...q, faction } : q)); w.links = w.links.filter((l) => ![l.a.id, l.b.id].includes(p.id)); }); if (!silent) r.event(kind, [p], { faction: kind === 'capture' ? faction : 'enl', actorId }); };

test('Н1: the first look with 39 hurdles makes no sound, and none has a time', async () => {
  const links = Array.from({ length: 39 }, (_, i) => foe({ ...at(0.1 + i * 0.02, -0.2, 'n' + i), faction: 'enl' }, { ...at(0.1 + i * 0.02, 0.1, 's' + i), faction: 'enl' }));
  const r = small({ links });
  r.start(); await flush(); await run(r, 10 * MIN);
  assert.equal(r.now.hurdles.length, 39);
  assert.equal(r.rings, 0);
  assert.equal(r.open(), 0, 'what stood there is not new');
  assert.ok(r.now.hurdles.every((h) => !r.news.timeOf(h.id)));
});
test('Н2: a link that a frame, a piece and the screen have shown is one question and one sound', async () => {
  const r = await started(small());
  r.watch.stir(); // COMM comes before the map
  const t = r.clock.t, id = r.throw(X, Y);
  await run(r, 70 * SEC); r.screen(around); await run(r, 5 * MIN); r.screen(around, 13);
  assert.deepEqual(r.heard.map((x) => x.id), [id]);
  assert.equal(r.rings, 1);
  assert.equal(r.open(), 1);
  assert.deepEqual([r.news.timeOf(id).at, r.news.timeOf(id).nick], [t + 500, 'Кто-то']);
  assert.equal(r.feed('named').length, 0, 'the question has taken the place of the line');
});
test('Н2: the map finds it before COMM tells: one sound, the time and the name come later', async () => {
  const r = await started(small()), t = r.clock.t + 1000, id = r.throw(X, Y, { silent: true });
  await run(r, 3 * SEC); r.screen(around);
  assert.equal(r.rings, 1);
  assert.equal(r.news.timeOf(id).nick, '');
  r.event('link_create', [X, Y], { time: t }); await run(r, 65 * SEC);
  assert.equal(r.rings, 1);
  assert.deepEqual([r.news.timeOf(id).at, r.news.timeOf(id).nick], [t, 'Кто-то']);
});
test('Н3: a portal taken with three links of the plan is one question; taken down first and then taken too', async () => {
  for (const twice of [false, true]) {
    const r = await started(small({ links: [own(A, B), own(B, C), own(B, D)] }));
    if (twice) { take(r, B, 'neu', { kind: 'neutralize' }); await run(r, 61 * SEC); assert.equal(r.news.lost[0].held, false); }
    take(r, B, 'enl'); await run(r, 3 * MIN);
    const { lost } = r.news;
    assert.equal(lost.length, 1);
    assert.deepEqual([lost[0].kind, lost[0].held, lost[0].ids.length, lost[0].nick], ['portal', true, 3, 'Кто-то']);
    assert.equal(r.rings, 1);
    // ours again, and the links are thrown
    take(r, B, 'res', { actorId: 'me' }); await run(r, 65 * SEC);
    assert.equal(r.news.count, 0);
  }
});
test('Н3: the map finds the links gone, then whose the portal is: still one question, one sound', async () => {
  const r = await started(small({ links: [own(A, B), own(B, D)] }));
  take(r, B, 'enl', { silent: true });
  r.screen(around, 13); await run(r, 35 * SEC); r.screen(around, 13); await run(r, 12 * SEC);
  assert.deepEqual(r.news.lost.map((x) => x.kind), ['link', 'link']);
  const { rings } = r;
  r.screen(around, 15); await run(r, 3 * MIN);
  assert.deepEqual(r.news.lost.map((x) => [x.kind, x.ids?.length]), [['portal', 2]]);
  assert.equal(r.rings, rings);
  assert.equal(rings, 1);
});
test('Н3: links gone by the map alone join the question of their portal once the map shows it, taken down too, or never seen before', async () => {
  for (const [faction, seen] of [['neu', true], ['neu', false], ['enl', false]]) {
    const r = small({ links: [own(A, B), own(B, D)], near: [] }); r.screen(around, seen ? 15 : 13); r.start(); await flush(); await run(r, 3 * MIN + 5 * SEC);
    take(r, B, faction, { silent: true }); r.screen(around, 13); await run(r, 35 * SEC); r.screen(around, 13); await run(r, 12 * SEC);
    assert.deepEqual([r.news.lost.map((x) => x.kind), r.rings], [['link', 'link'], 1], `${faction} ${seen}`);
    r.screen(around, 15); await run(r, 2 * SEC);
    assert.deepEqual([r.news.lost.map((x) => [x.kind, x.held, x.ids?.length]), r.rings], [[['portal', faction === 'enl', 2]], 1], `${faction} ${seen}`);
    await run(r, 10 * MIN); assert.deepEqual([r.news.count, r.rings], [1, 1]);
  }
  // a link that fell long before the portal was taken down stays apart
  const r = await started(small({ links: [own(A, B)], near: [] })); r.drop(linkKey(A, B), { silent: true }); r.screen(around); await run(r, 65 * SEC); r.screen(around); await run(r, 20 * MIN); r.screen(around);
  take(r, B, 'neu', { silent: true }); await run(r, 10 * MIN); r.screen(around); await run(r, 2 * SEC); assert.deepEqual(r.news.lost.map((x) => x.kind), ['link']);
});
// what each loss was told as: the kind, how many links are new in it
const saidOf = (r) => { const all = []; r.onHeard = (x) => all.push(newsTitle(r.now, [x])); return all; };
test('И3: a loss at a portal asked about already is another trouble after three minutes: its own time, message and sound, and the question says what is new', async () => {
  // a link fell first, and the portal is taken in 40 minutes, or in four; in two it is the same trouble
  for (const [ms, rings] of [[40 * MIN, 2], [4 * MIN, 2], [2 * MIN, 1]]) {
    const r = await started(small({ links: [own(A, B), own(B, C), own(B, D)] })), said = saidOf(r);
    r.drop(linkKey(A, B)); await run(r, 65 * SEC); assert.equal(r.rings, 1);
    await run(r, ms - 65 * SEC);
    const t = r.clock.t; take(r, B, 'enl'); await run(r, 65 * SEC);
    const [x, ...more] = r.news.lost;
    assert.deepEqual([more.length, x.kind, x.held, x.ids.length, r.rings], [0, 'portal', true, 3, rings], `${ms / MIN} min`);
    if (rings === 1) { assert.equal(anewText(x), ''); continue; }
    assert.deepEqual([x.at, x.anew.what, x.anew.ids.length], [t + 500, 'held', 2]);
    assert.equal(anewText(x), 'Новое: портал захвачен, упало линков: 2');
    assert.deepEqual(said, ['Упал линк плана П a – П b', 'Противник захватил «П b», упало линков плана: 2']);
    assert.equal(lossTitle(x), 'Противник захватил «П b», упало линков плана: 3');
  }
  // the portal is taken down first; it is ours again, one link of its two is thrown, and falls
  {
    const r = await started(small({ links: [own(B, C)] })), said = saidOf(r);
    r.event('neutralize', [B]); r.change((w) => { w.links = []; }); await run(r, 65 * SEC);
    assert.deepEqual([r.news.lost.length, r.rings], [1, 1]);
    await run(r, 40 * MIN); r.event('link_create', [A, B], { faction: 'res', actorId: 'mate', time: r.clock.t }); r.event('link_destroy', [A, B]);
    await run(r, 65 * SEC);
    assert.equal(r.rings, 2);
    assert.deepEqual([said.at(-1), anewText(r.news.lost[0])], ['Упал линк плана П a – П b', 'Новое: упал линк П a – П b']);
  }
  // taken down in the evening, the other faction's forty minutes later
  const r = await started(small({ links: [own(A, B), own(B, C)] })), said = saidOf(r);
  take(r, B, 'neu', { kind: 'neutralize' }); await run(r, 40 * MIN); take(r, B, 'enl'); await run(r, 3 * MIN);
  assert.deepEqual([said, r.rings, r.news.count], [['Портал «П b» снесли, упало линков плана: 2', 'Противник захватил «П b»'], 2, 1]);
  assert.equal(anewText(r.news.lost[0]), 'Новое: портал захвачен');
  // answered, all of it goes
  r.news.accept([r.news.lost[0].key]); await run(r, 5 * MIN);
  assert.deepEqual([r.news.count, r.rings], [0, 2]);
});
for (const mapLate of [20, 45, 90, 115]) test(`И3: the map is ${mapLate} s behind COMM: a portal taken, a link fallen are told of once; answered they don't come back`, async () => {
  for (const answered of [false, true]) for (const gap of [5, 20, 40, 70]) {
    const r = await started(small({ mapLate: mapLate * SEC, links: [own(A, B), own(B, C), own(B, D), own(A, C)] })), said = saidOf(r);
    await run(r, gap * SEC);
    take(r, B, 'enl'); r.drop(linkKey(A, C), { actorId: 'foe2' });
    const look = async (ms) => run(r, ms, (t) => { if (t % (20 * SEC) === 0) r.screen(around); });
    await look(65 * SEC);
    assert.equal(said.length, 2, said.join('; '));
    assert.ok(said.includes('Противник захватил «П b», упало линков плана: 3') && said.includes('Упал линк плана П a – П c'), said.join('; '));
    const count = answered ? 0 : 2;
    if (answered) r.news.accept(r.news.lost.map((x) => x.key ?? x.id));
    for (let i = 0; i < 10; i++) { await look(30 * SEC); assert.equal(r.news.count, count, `${i}: it doesn't come and go`); }
    assert.equal(said.length, 2, said.join('; '));
  }
});
test('И3: an old answer of the map after the time it is trusted for: the question comes back in silence with its time', async () => {
  for (const answered of [false, true]) {
    const r = await started(small({ mapLate: 170 * SEC, links: [own(A, B)] })), t = r.clock.t, look = (now) => { if (now % (20 * SEC) === 0) r.screen(around); };
    r.drop(linkKey(A, B)); await run(r, 65 * SEC, look); assert.equal(r.news.count, 1);
    if (answered) r.news.accept([linkKey(A, B)]);
    await run(r, 8 * MIN, look);
    assert.deepEqual([r.rings, r.news.lost.map((x) => x.at)], [1, answered ? [] : [t + 500]]);
  }
});
test('И3: an event long past is not the reason of what the map finds now', async () => {
  // the link fell, stands again and nobody has told of it; then one answer hasn't got it
  const r = await started(small({ links: [own(A, B)] }));
  r.drop(linkKey(A, B)); await run(r, 65 * SEC); r.news.accept([linkKey(A, B)]);
  r.throw(A, B, { faction: 'res', silent: true }); await run(r, 10 * MIN); r.screen(around);
  const { links } = r.world; r.change((w) => { w.links = []; }); r.screen(around); assert.equal(r.news.count, 0, 'another look first');
  r.change((w) => { w.links = links; }); await run(r, 3 * MIN); assert.deepEqual([r.news.count, r.rings], [0, 1]);
  r.change((w) => { w.links = []; }); r.screen(around); const t = r.clock.t; await run(r, 35 * SEC); assert.deepEqual(r.news.lost.map((x) => [x.at, x.nick]), [[t, '']], 'and it falls indeed');
  // the portal was theirs, is ours again and theirs again, all in silence
  const s = await started(small()); take(s, B, 'enl'); await run(s, 3 * MIN); assert.deepEqual([s.news.lost[0].nick, s.news.lost[0].ids.length], ['Кто-то', 0]);
  take(s, B, 'res', { silent: true }); s.screen(around); await run(s, 10 * MIN); s.screen(around); assert.equal(s.news.count, 0);
  take(s, B, 'enl', { silent: true }); s.screen(around);
  assert.deepEqual([s.news.lost[0].at, s.news.lost[0].nick, s.rings], [s.clock.t, '', 2]);
});
test('a portal taken down is asked about till its links stand again, one the other faction has till it is ours', async () => {
  const r = await started(small({ links: [own(A, B), own(B, C)] }));
  take(r, B, 'neu', { kind: 'neutralize' }); await run(r, 65 * SEC); assert.deepEqual([r.news.count, r.news.lost[0].held], [1, false]);
  take(r, B, 'res', { actorId: 'mate' }); r.throw(A, B, { faction: 'res' }); await run(r, 3 * MIN); r.screen(around);
  assert.deepEqual(r.news.lost[0].ids.map(([id]) => id), [linkKey(B, C)]);
  r.throw(B, C, { faction: 'res' }); await run(r, 3 * MIN); r.screen(around); assert.equal(r.news.count, 0);
  const s = await started(small()); take(s, D, 'enl'); await run(s, 10 * MIN); assert.deepEqual([s.news.count, s.rings], [1, 1]);
  take(s, D, 'res', { actorId: 'mate' }); await run(s, 3 * MIN); assert.equal(s.news.count, 0);
  // or till the plan has no use for it
  take(s, D, 'enl'); await run(s, 3 * MIN); assert.equal(s.news.count, 1);
  s.route = { at: [B, C, D].map(({ lat, lng }) => ({ lat, lng })), skip: [[0, 2], [1, 2]] }; s.count(); assert.equal(s.news.count, 0);
});
test('И3: thrown again and fallen again within a minute or two it is another trouble', async () => {
  const r = await started(small({ links: [own(A, B)] }));
  r.watch.stir(); r.drop(linkKey(A, B)); await run(r, 35 * SEC); assert.equal(r.news.count, 1);
  r.throw(A, B, { faction: 'res' }); await run(r, 40 * SEC); assert.equal(r.news.count, 0);
  r.drop(linkKey(A, B)); await run(r, 65 * SEC);
  assert.deepEqual([r.news.count, r.rings], [1, 2]);
});
test('one demolition told of by its links: one question, whichever of the events comes first; by two agents, or a minute and more apart, they are several', async () => {
  const all = [own(A, B), own(B, C), own(B, D)], fall = (r, how) => { take(r, B, 'neu', { silent: true }); for (const e of how.order) { const time = r.clock.t + 500 + (how.gap ?? 0) * SEC * how.order.indexOf(e); if (e === 'p') r.event('neutralize', [B], { time }); else r.event('link_destroy', [all[e].a, all[e].b], { time, actorId: how.who?.[e] ?? 'foe' }); } };
  for (const [how, n, title] of [
    [{ order: ['p', 0, 1, 2] }, 1, 'Портал «П b» снесли, упало линков плана: 3'], [{ order: ['p', 0, 1, 2], gap: 2 }, 1, 'Портал «П b» снесли, упало линков плана: 3'],
    [{ order: [0, 1, 2] }, 1, 'У портала «П b» упали линки плана: 3'], [{ order: [0, 1, 2], gap: 20 }, 1, 'У портала «П b» упали линки плана: 3'],
    [{ order: [0, 1, 2], who: ['x', 'y', 'z'] }, 3], [{ order: [0, 1], gap: 70 }, 2]]) {
    const r = await started(small({ links: how.order.includes(2) ? all : all.slice(0, 2) })), said = saidOf(r);
    fall(r, how); await run(r, 3 * MIN);
    assert.equal(r.news.count, n, JSON.stringify(how));
    if (title) { assert.equal(lossTitle(r.news.lost[0]), title, JSON.stringify(how)); assert.equal(said.length, 1); }
  }
});
test('the map shows a portal of the plan as the other faction\'s before COMM tells: the message has the links that fell', async () => {
  const r = await started(small({ links: [own(A, B), own(B, C), own(B, D)] })), said = saidOf(r);
  take(r, B, 'enl', { silent: true }); r.screen(around);
  assert.deepEqual([said, r.rings], [['Противник захватил «П b», упало линков плана: 3'], 1]);
  await run(r, 5 * MIN); assert.equal(r.rings, 1);
});
test('Н4: a hurdle gone and back: after 5 minutes in silence, after 15 aloud, with a new event aloud', async () => {
  for (const [ms, event, rings] of [[5 * MIN, false, 1], [15 * MIN, false, 2], [5 * MIN, true, 2]]) {
    const r = await started(small()), id = r.throw(X, Y);
    await run(r, 65 * SEC); r.screen(around);
    assert.equal(r.rings, 1);
    r.drop(id, { silent: !event }); r.screen(around); await run(r, 61 * SEC); r.screen(around);
    assert.equal(r.now.hurdles.length, 0);
    assert.deepEqual(r.feed('clear').map(feedText), ['Больше не мешает: линк П x – П y']);
    await run(r, ms - 61 * SEC);
    r.throw(X, Y, { silent: !event }); r.screen(around); await run(r, 65 * SEC); r.screen(around);
    assert.equal(r.open(), 1);
    assert.equal(r.rings, rings, `${ms / MIN} min, event: ${event}`);
  }
});
test('Н4: the same for one that was answered', async () => {
  for (const [ms, event, rings, open] of [[5 * MIN, false, 1, 0], [15 * MIN, false, 2, 1], [5 * MIN, true, 2, 1]]) {
    const r = await started(small()), id = r.throw(X, Y);
    await run(r, 65 * SEC); r.screen(around);
    r.ask.accept(r.now.hurdles, r.clock.t);
    r.drop(id, { silent: !event }); r.screen(around); await run(r, 61 * SEC); r.screen(around);
    assert.equal(r.feed('clear').length, 0, 'the player has done with it');
    await run(r, ms - 61 * SEC);
    r.throw(X, Y, { silent: !event }); r.screen(around); await run(r, 65 * SEC); r.screen(around);
    assert.deepEqual([r.rings, r.open()], [rings, open], `${ms / MIN} min, event: ${event}`);
  }
});
test('Н4: an event that tells for the first time when a link standing there was thrown opens nothing and makes no sound', async () => {
  const r = small({ links: [foe(X, Y)] });
  await started(r, 1 * MIN);
  r.ask.accept(r.now.hurdles, r.clock.t);
  r.event('link_create', [X, Y], { time: T0 - 10 * SEC }); await run(r, 2 * MIN);
  assert.deepEqual([r.open(), r.rings], [0, 0]);
});
test('Н5: the player has done it: no question about a loss, a hurdle without a sound; who the player is isn\'t known: a stranger', async () => {
  for (const [me, rings, lost] of [['me', 0, 0], [null, 1, 1]]) {
    const r = await started(small({ me, links: [own(A, B)] }));
    r.change((w) => w.links.splice(0, 1)); r.event('link_destroy', [A, B], { actorId: 'me', faction: 'res' });
    await run(r, 61 * SEC); r.screen(around); await run(r, 2 * MIN); r.screen(around);
    assert.deepEqual([r.rings, r.news.count], [rings, lost], String(me));
  }
  const r = await started(small()); r.watch.stir();
  r.change((w) => w.links.push({ ...foe(X, Y), faction: 'res' })); r.event('link_create', [X, Y], { actorId: 'me', faction: 'res' });
  await run(r, 65 * SEC);
  assert.deepEqual([r.open(), r.rings], [1, 0]);
  // found by the map first: COMM is asked who it was before anything is said
  for (const [actorId, rings] of [['me', 0], ['mate', 1], [null, 1]]) {
    const q = await started(small());
    q.change((w) => w.links.push({ ...foe(X, Y), faction: 'res' })); if (actorId) q.event('link_create', [X, Y], { actorId, faction: 'res' });
    await run(q, 12 * SEC); q.screen(around);
    assert.deepEqual([q.open(), q.rings], [1, 0]);
    await run(q, 3 * SEC);
    assert.deepEqual([q.open(), q.rings], [1, rings], String(actorId));
    await run(q, 3 * MIN); assert.equal(q.rings, rings);
  }
});
test('Н6: a hurdle that comes of a change of the plan is silent and has no time', async () => {
  const r = await started(small({ links: [foe(at(1.2, 1.2, 'q'), at(1.6, 0.4, 'v'))] }));
  assert.equal(r.now.hurdles.length, 1);
  r.change((w) => w.links.push(foe(Z, W))); r.event('link_create', [Z, W]); await run(r, 65 * SEC);
  const n = r.rings;
  // one that stood beside the plan is across of it now
  const far = foe({ ...at(0.8, 1.1, 'k'), faction: 'enl' }, { ...at(0.8, 1.4, 'l'), faction: 'enl' });
  r.throw(far.a, far.b); await run(r, 65 * SEC); r.screen(around);
  assert.equal(r.rings, n);
  r.lines = [...r.lines, [C, at(1.3, 1.6, 'm')]]; r.count(); r.screen(around);
  const h = r.now.hurdles.find((x) => x.id === far.id);
  assert.ok(h, 'it is in the way');
  assert.equal(r.rings, n);
  assert.equal(r.news.timeOf(h.id), null);
  await run(r, 3 * MIN); r.screen(around);
  assert.equal(r.rings, n);
});
test('Н7: a link missing from one answer is no loss, from two it is; one only marked is none', async () => {
  const r = await started(small({ links: [own(A, B)] })), was = r.world.links;
  r.change((w) => { w.links = []; }); r.screen(around);
  assert.equal(r.news.count, 0);
  r.change((w) => { w.links = was; }); await run(r, 20 * SEC); r.screen(around);
  await run(r, 4 * MIN);
  assert.equal(r.news.count, 0, 'it was a mistake of the map');
  r.change((w) => { w.links = []; }); r.screen(around); const t = r.clock.t;
  await run(r, 29 * SEC);
  assert.equal(r.news.count, 0);
  await run(r, 5 * SEC);
  assert.equal(r.news.count, 1, 'after the second look');
  assert.deepEqual([r.news.lost[0].kind, r.news.lost[0].at, r.rings], ['link', t, 1]);
  assert.ok(r.log.some((x) => x.kind === 'map' && x.t >= t + 30 * SEC && x.t <= t + 32 * SEC), 'the look was asked for');
  // stands again
  r.change((w) => { w.links = was; }); r.screen(around);
  assert.equal(r.news.count, 0);
  const m = await started(small());
  m.thrown.add(linkKey(A, B)); m.count(); await run(m, 5 * MIN); m.thrown.delete(linkKey(A, B)); m.count(); await run(m, 5 * MIN);
  assert.equal(m.news.count, 0);
});
test('a throw COMM has told of falls before the map has shown it: a loss all the same; by the player\'s own hand, or thrown by the other faction: none', async () => {
  for (const [faction, actorId, n] of [['enl', 'foe', 1], ['res', 'me', 0]]) for (const gap of [0, 40 * SEC]) {
    const r = await started(small({ links: [own(B, C)] })), t = r.clock.t;
    r.event('link_create', [A, B], { faction: 'res', actorId: 'friend', time: t }); if (gap) await run(r, gap);
    r.event('link_destroy', [A, B], { faction, actorId, time: t + gap + SEC }); await run(r, 65 * SEC);
    assert.deepEqual([r.news.lost.map((x) => x.id), r.rings], [n ? [linkKey(A, B)] : [], n], `${faction}, ${gap}`);
    r.news.accept([linkKey(A, B)]); await run(r, 5 * MIN);
    assert.deepEqual([r.news.count, r.rings], [0, n], 'once');
  }
  // the map lags: nothing has fallen
  const r = await started(small({ links: [own(B, C)] }));
  r.event('link_create', [B, D], { faction: 'res', actorId: 'friend' }); await run(r, 5 * MIN);
  assert.deepEqual([r.news.lost, r.rings], [[], 0]);
  // the other faction has both ends: its link along the line of ours falls, that is no loss
  for (const p of [A, C]) take(r, p, 'enl'); await run(r, 2 * MIN); r.news.accept(r.news.lost.map((x) => x.key ?? x.id));
  r.event('link_create', [A, C], { faction: 'enl' }); r.event('link_destroy', [A, C], { faction: 'res' }); await run(r, 65 * SEC);
  assert.deepEqual(r.news.lost, []);
});
test('О6: a loss answered, the link thrown again and fallen again: a question again', async () => {
  const r = await started(small({ links: [own(A, B)] }));
  const fall = async () => { r.drop(linkKey(A, B)); await run(r, 65 * SEC); };
  await fall(); assert.equal(r.news.count, 1);
  r.news.accept(r.news.lost.map((x) => x.id));
  await run(r, 3 * MIN); assert.equal(r.news.count, 0);
  r.throw(A, B, { faction: 'res' }); r.screen(around); await run(r, 3 * MIN);
  await fall();
  assert.deepEqual([r.news.count, r.rings], [1, 2]);
});
test('Н8: a break of two hours is told of in one line and without a sound; what comes after it is news again', async () => {
  const r = await started(small({ links: [own(A, B)] }));
  r.away = true; r.watch.tick(); await run(r, MIN);
  r.clock.t += 60 * MIN; r.throw(X, Y); r.throw(Z, W); r.drop(linkKey(A, B)); r.clock.t += 59 * MIN;
  r.away = false; await run(r, 3 * MIN);
  assert.equal(r.rings, 0);
  assert.equal(r.open(), 3);
  assert.deepEqual(r.feed('away').map(feedText), ['Пока вас не было (2 ч). Новых помех: 2, упало линков: 1']);
  await run(r, 3 * MIN);
  r.throw({ ...at(0.7, -0.3, 'x2'), faction: 'enl' }, { ...at(0.72, 0.3, 'y2'), faction: 'enl' }); await run(r, 65 * SEC);
  assert.equal(r.rings, 1);
  assert.deepEqual(r.feed('away').map(feedText), ['Пока вас не было (2 ч). Новых помех: 2, упало линков: 1']);
  // it is over: what comes in silence later isn't counted in it
  r.change((w) => w.links.push({ ...foe({ ...at(0.9, -0.3, 'x4') }, { ...at(0.92, 0.3, 'y4') }), faction: 'res' })); r.event('link_create', [at(0.9, -0.3, 'x4'), at(0.92, 0.3, 'y4')], { actorId: 'me', faction: 'res' }); await run(r, 65 * SEC);
  assert.equal(r.open(), 5);
  assert.deepEqual(r.feed('away').map(feedText), ['Пока вас не было (2 ч). Новых помех: 2, упало линков: 1']);
  // a short one is not told of, and is silent too
  r.away = true; r.watch.tick(); await run(r, 2 * MIN); r.throw({ ...at(0.8, -0.3, 'x3'), faction: 'enl' }, { ...at(0.82, 0.3, 'y3'), faction: 'enl' }); await run(r, MIN); r.away = false; await run(r, 3 * MIN);
  assert.deepEqual([r.rings, r.open(), r.feed('away').length], [1, 6, 1]);
  // a link gone meanwhile, with no word of COMM
  const s = await started(small({ links: [own(A, B)] }));
  s.away = true; s.watch.tick(); await run(s, 2 * MIN); s.drop(linkKey(A, B), { silent: true }); s.away = false; await run(s, 6 * MIN);
  assert.deepEqual([s.news.count, s.rings], [1, 0]);
});
test('Н8: the plan is watched again the next day: what stood then and has fallen is told of', async () => {
  const links = [own(A, B), own(B, C)], r = await started(small({ links }));
  r.watch.stop();
  const next = small({ links: [links[1]], clock: { t: r.clock.t + 26 * 60 * MIN }, tab: r.tab });
  next.start(); await flush(); await run(next, 6 * MIN);
  assert.deepEqual(next.news.lost.map((x) => [x.kind, x.id]), [['link', links[0].id]]);
  assert.equal(next.rings, 0);
  assert.deepEqual(next.feed('away').map(feedText), ['Пока вас не было (26 ч). Упало линков: 1']);
  // answered, it isn't asked about once more
  next.news.accept([links[0].id]); next.watch.stop();
  const third = small({ links: [links[1]], clock: { t: next.clock.t + 60 * MIN }, tab: r.tab });
  third.start(); await flush(); await run(third, 6 * MIN);
  assert.equal(third.news.count, 0);
});
test('Н8: the page loaded anew keeps the feed, the times and the losses, in silence', async () => {
  const r = await started(small({ links: [own(A, B)] }));
  const id = r.throw(X, Y); r.drop(linkKey(A, B)); await run(r, 65 * SEC);
  const kept = r.watch.record(), next = small({ links: r.world.links, clock: { t: r.clock.t + 5 * SEC }, tab: r.tab, session: r.session });
  assert.equal(next.start({ kept }), true); await flush(); next.screen(around); await run(next, 3 * MIN);
  assert.deepEqual([next.rings, next.open()], [0, 2]);
  assert.equal(next.news.timeOf(id).at, r.news.timeOf(id).at);
  assert.deepEqual(next.news.lost, r.news.lost);
  for (const bad of [null, 5, {}, { id: 'plan', feed: 'x' }, { id: 'plan', feed: [{ key: 'a', at: 1, type: 'near' }, { key: 'b', at: 1, type: 'constructor' }, null], lost: [{ id: 5 }], taken: [{ key: 'k', p: {} }], times: [['a']] }]) {
    const got = cleanKept(bad); if (got) assert.deepEqual([got.feed, got.lost, got.taken, got.times], [[], [], [], []]);
  }
});
test('Н9: five troubles at once: one sound', async () => {
  const r = await started(small({ links: [own(A, C), own(C, D)] }));
  for (let i = 0; i < 3; i++) r.throw({ ...at(0.6 + i * 0.1, -0.3, 'm' + i), faction: 'enl' }, { ...at(0.6 + i * 0.1, 0.2, 'o' + i), faction: 'enl' });
  r.drop(linkKey(A, C)); r.drop(linkKey(C, D), { actorId: 'foe2' });
  await run(r, 70 * SEC); r.screen(around); await run(r, 5 * SEC);
  assert.equal(r.open(), 5);
  assert.equal(r.rings, 1);
});

// ---- the feed ----
test('the feed: the other faction beside the plan, once in 15 minutes for an agent; far off and one\'s own aren\'t told of', async () => {
  const r = await started(small()), K = { ...at(-0.24, 0, 'k'), faction: 'enl' }, L = { ...at(-0.1, 0, 'l'), faction: 'enl' };
  r.event('capture', [K]); r.event('capture', [at(3, 3, 'far')]); r.event('capture', [L], { faction: 'res', actorId: 'mate' });
  await run(r, 65 * SEC);
  assert.deepEqual(r.feed().map(feedText), ['Противник рядом с планом: Кто-то захватил «П k», 240 м от «П a»']);
  assert.equal(r.rings, 0);
  await run(r, 5 * MIN); r.event('neutralize', [L]); await run(r, 65 * SEC);
  assert.deepEqual(r.feed().map(feedText), ['Противник рядом с планом: Кто-то снёс «П l», 100 м от «П a»']);
  r.event('capture', [L], { actorId: 'foe2' }); await run(r, 12 * MIN); r.event('capture', [K]); await run(r, 65 * SEC);
  assert.equal(r.feed('near').length, 3);
});
test('the feed: a portal of the plan is another\'s, a step built by others', async () => {
  const r = small(); portal(r, D).faction = 'neu'; r.change(() => {});
  await started(r);
  take(r, D, 'res', { actorId: 'mate' }); await run(r, 65 * SEC);
  assert.deepEqual(r.feed('owner').map(feedText), ['Портал плана сменил владельца: «П d» теперь ваш']);
  const step = r.now.steps.find((s) => s.links.length);
  for (const e of step.links) r.throw(e.from, e.to, { faction: 'res' });
  await run(r, 65 * SEC); r.screen(around);
  assert.deepEqual(r.feed('step').map(feedText), [`«${step.portal.name}»: шаг построен, ${linksText(step.links.length)}`]);
  assert.equal(r.rings, 0);
});
test('the feed: what COMM has named and the map doesn\'t show; no question and no sound of it', async () => {
  const r = await started(small({ mapLate: 60 * MIN }));
  r.throw(X, Y); await run(r, 65 * SEC);
  assert.deepEqual(r.feed().map(feedText), ['COMM сообщает: линк П x – П y пересёк план. На карте его ещё нет']);
  await run(r, 3 * MIN);
  assert.deepEqual(r.feed().map(feedText), ['COMM сообщает: линк П x – П y пересёк план. На карте он не появился']);
  assert.deepEqual([r.open(), r.rings], [0, 0]);
  assert.ok(coordKey(X));
});
test('Л4: an invented hour of throws and falls, COMM up to a minute late, the map late and cut, some of it untold: after a round of quiet the questions are what the world is', async () => {
  const dbl = (l) => greatArc([l.a.lat, l.a.lng], [l.b.lat, l.b.lng]), cross = (l, m) => !!arcsCross(dbl(l), dbl(m));
  let asked = 0, fell = 0;
  for (let seed = 1; seed <= 24; seed++) {
    const g = rng(seed), size = 0.8 + g.next() * 2.2, n = 3, ours = Array.from({ length: n * n }, (_, i) => at((i % n + g.next() * 0.3) * size / 2, (Math.floor(i / n) + g.next() * 0.3) * size / 2, `o${i}`));
    const foes = Array.from({ length: 14 }, (_, i) => ({ ...at(g.next() * size, g.next() * size, `f${i}`), faction: 'enl' })), lines = [];
    for (let i = 0; i < n * n; i++) { if (i % n < n - 1) lines.push([ours[i], ours[i + 1]]); if (i + n < n * n) lines.push([ours[i], ours[i + n]]); }
    const plan = lines.map(([a, b]) => own(a, b)), told = new Set(), fallen = new Set(), r = createNewsRig({ portals: ours, lines, near: ours.slice(0, 1), world: { portals: [...ours, ...foes], links: [], fields: [] }, commLate: g.int(61) * SEC, mapLate: g.int(41) * SEC, most: g.next() < 0.4 ? { links: 6, portals: 12 } : undefined });
    r.start(); await flush(); await run(r, 4 * MIN);
    const free = (l) => !r.world.links.some((m) => m.id === l.id || cross(l, m)), quietly = () => g.next() < 0.2;
    await run(r, 25 * MIN, () => {
      if (g.next() > 0.03) return;
      const kind = g.next(), pick = (list) => list[g.int(list.length)];
      if (kind < 0.4) { const l = foe(pick(foes), pick(foes)); if (l.a !== l.b && free(l)) r.throw(l.a, l.b, { silent: quietly() }); }
      else if (kind < 0.7) { const l = pick(plan); if (free(l)) { const silent = quietly(); r.throw(l.a, l.b, { faction: 'res', silent }); told[silent ? 'delete' : 'add'](l.id); } }
      else if (r.world.links.length) { const { id } = pick(r.world.links), silent = quietly(); r.drop(id, { silent }); if (told.has(id) && !silent) fallen.add(id); }
    });
    await run(r, 40 * MIN);
    const stands = new Set(r.world.links.map((l) => l.id)), truth = r.world.links.filter((l) => l.faction === 'enl' && plan.some((p) => cross(l, p))).map((l) => l.id).sort();
    assert.deepEqual(r.questions().map((h) => h.id).sort(), truth, `${seed}: in the way`);
    const lost = r.news.lost.flatMap((x) => (x.kind === 'link' ? x.id : x.ids.map(([id]) => id))).sort(), gone = plan.filter((p) => (r.seenLinks.has(p.id) || fallen.has(p.id)) && !stands.has(p.id)).map((p) => p.id).sort();
    assert.deepEqual(lost, gone, `${seed}: fallen`);
    asked += truth.length; fell += gone.length;
  }
  assert.ok(asked > 20 && fell > 20, `${asked} ${fell}`);
});
test('a link of one\'s own faction the map has found, and COMM doesn\'t answer: it is told of in 70 seconds, not later', async () => {
  const r = await started(small()); await run(r, 5 * SEC); r.fail = (kind) => (kind === 'comm' ? { status: 500, code: 'server_error' } : null);
  await run(r, 60 * SEC); r.change((w) => w.links.push({ ...foe(X, Y), faction: 'res' })); r.screen(around); assert.deepEqual([r.open(), r.rings], [1, 0]);
  await run(r, 65 * SEC); assert.equal(r.rings, 0);
  await run(r, 8 * SEC); assert.equal(r.rings, 1);
});
test('the feed keeps the last fifty', async () => {
  const r = await started(small()), K = { ...at(-0.24, 0, 'k'), faction: 'enl' };
  for (let i = 0; i < 60; i++) { r.event('capture', [K], { actorId: 'f' + i }); await run(r, 5 * SEC); }
  await run(r, MIN); assert.equal(r.feed().length, 50); assert.ok(r.feed()[0].at > r.feed()[49].at);
});
test('what a break has brought is counted a little after it is over: no sound, and it is in the line about the break', async () => {
  const r = await started(small()), { count } = r; let late = false; r.count = () => (late ? r.now : count());
  r.away = true; r.watch.tick(); await run(r, MIN); r.clock.t += 60 * MIN; r.throw(X, Y); r.clock.t += 59 * MIN; late = true; r.away = false;
  for (let i = 0; i < 300 && (i < 5 || r.watch.hurries); i++) await run(r, SEC);
  await run(r, 10 * SEC); late = false; r.count(); assert.deepEqual([r.open(), r.rings, r.feed('away').map(feedText)], [1, 0, ['Пока вас не было (2 ч). Новых помех: 1']]);
  // and what comes later is news
  await run(r, 3 * MIN); r.throw(Z, W); await run(r, 65 * SEC); assert.equal(r.rings, 1);
});

// ---- one trouble, one question, one message, one sound, with the map behind COMM ----
const four = () => [own(A, B), own(B, C), own(B, D), own(A, C)];
// what is told is told only if it is a question still, as in the page: → the messages; gone: for how many seconds it was no question once it was one
function witness(r) {
  const it = { said: [], dry: 0, gone: 0, seen: false }, fresh = new Set(); r.onHeard = (x) => fresh.add(x);
  it.second = () => {
    for (const x of fresh) if (r.news.lost.some((y) => (y.key ?? y.id) === (x.x?.key ?? x.x?.id))) it.said.push(newsTitle(r.now, [x])); else it.dry++;
    fresh.clear(); if (r.news.lost.some((y) => y.kind === 'portal')) it.seen = true; else if (it.seen) it.gone++;
  };
  return it;
}
const raze = (r, p) => take(r, p, 'neu', { kind: 'neutralize', actorId: 'f1' });
test('П1: taken 200 to 350 s after it was taken down, the map showing it before COMM tells: another trouble, with its own time and name', async () => {
  for (const gap of [200, 230, 260, 290, 320, 350]) for (const moves of [false, true]) {
    const r = await started(small({ links: four() })), it = witness(r), go = (s) => run(r, s * SEC, (t) => { if (moves && t % (20 * SEC) === 0) r.screen(around); it.second(); });
    raze(r, B); await go(gap); const t = r.clock.t; take(r, B, 'enl', { actorId: 'f2' }); await go(240);
    const [x, ...more] = r.news.lost;
    assert.deepEqual([it.said, it.dry, r.rings], [['Портал «П b» снесли, упало линков плана: 3', 'Противник захватил «П b»'], 0, 2], `${gap} ${moves}`);
    assert.deepEqual([more.length, x.at, x.who, anewText(x)], [0, t + 500, 'f2', 'Новое: портал захвачен'], `${gap} ${moves}`);
  }
});
test('П1: the player\'s own capture is not the reason of the other faction\'s', async () => {
  const r = await started(small({ links: four() }));
  r.event('capture', [B], { faction: 'res', actorId: 'me' }); await run(r, 130 * SEC); take(r, B, 'enl', { silent: true }); r.screen(around); await run(r, 5 * SEC);
  const [x] = r.news.lost; assert.deepEqual([x.held, x.who, x.nick, r.rings], [true, null, '', 1]);
  r.event('capture', [B], { actorId: 'f2', time: r.clock.t - 6 * SEC }); await run(r, 65 * SEC);
  assert.deepEqual([r.news.lost[0].who, r.news.lost.length, r.rings], ['f2', 1, 1], 'COMM tells who it was, and that is no other trouble');
});
for (const mapLate of [20, 25, 45, 90]) test(`П2: the map ${mapLate} s behind, taken down and taken within a minute: the question stays, with a word for the sound`, async () => {
  for (const gap of [3, 15, 30, 60]) for (const moves of [false, true]) {
    const r = await started(small({ mapLate: mapLate * SEC, links: four() })), it = witness(r), go = (s) => run(r, s * SEC, (t) => { if (moves && t % (20 * SEC) === 0) r.screen(around); it.second(); });
    raze(r, B); await go(gap); take(r, B, 'enl', { actorId: 'f2' }); await go(6 * 60);
    const [x, ...more] = r.news.lost;
    assert.deepEqual([it.said.length, it.dry, it.gone, r.rings], [1, 0, 0, 1], `${gap} ${moves}: ${it.said}`);
    assert.deepEqual([more.length, x.held, x.ids.length], [0, true, 3], `${gap} ${moves}`);
  }
});
for (const mapLate of [0, 20, 45, 90]) test(`П2: the map ${mapLate} s behind, won back for a minute and lost again: another trouble, never «nothing in the way»`, async () => {
  for (const ours of [20, 45, 60, 90]) for (const moves of [false, true]) for (const shift of ours < 60 ? [0, 25, 45] : [0]) {
    const r = await started(small({ mapLate: mapLate * SEC, links: four() }), 3 * MIN + shift * SEC), it = witness(r), go = (s) => run(r, s * SEC, (t) => { if (moves && t % (20 * SEC) === 0) r.screen(around); it.second(); });
    take(r, B, 'enl', { actorId: 'f1' }); await go(130); take(r, B, 'res', { actorId: 'mate' }); await go(ours); const t = r.clock.t; take(r, B, 'enl', { actorId: 'f2' }); await go(6 * 60);
    assert.deepEqual([it.said.length, it.dry, r.rings, r.news.lost[0]?.held, r.news.lost[0]?.who, r.news.lost[0]?.at], [2, 0, 2, true, 'f2', t + 500], `${ours} ${moves}: ${it.said}`);
  }
});
test('П2: evenings of troubles at a portal, by chance, the map 0 to 90 s behind: each has one question, one message, one sound', async () => {
  for (let seed = 1; seed <= 40; seed++) {
    const g = rng(seed * 104729), mapLate = [0, 20, 45, 90][seed % 4], r = await started(small({ mapLate: mapLate * SEC, links: four() })), it = witness(r), phase = g.int(20), moves = g.chance(0.5);
    const go = (s) => run(r, s * SEC, (t) => { if (moves && (t / SEC | 0) % 20 === phase) r.screen(around); it.second(); });
    await go(g.int(60)); const back = g.chance(0.4), gap = [3 + g.int(57), 61 + g.int(110), 185 + g.int(216)][g.int(3)]; let n;
    if (back) { take(r, B, 'enl', { actorId: 'f1' }); await go(70 + g.int(260)); take(r, B, 'res', { actorId: 'mate' }); await go(30 + g.int(90)); n = 2; } else { raze(r, B); await go(gap); n = gap > 180 ? 2 : 1; }
    take(r, B, 'enl', { actorId: 'f2' }); await go(7 * 60);
    assert.deepEqual([it.said.length, it.dry, r.rings, r.news.lost.length, r.news.lost[0]?.held, n === 1 || r.news.lost[0]?.who === 'f2'], [n, 0, n, 1, true, true], `${seed}: ${mapLate} s, ${back ? 'back' : gap}: ${it.said}`);
  }
});
test('П3: three to ten minutes without an answer, COMM or the map failing first: what came is told of aloud, once', async () => {
  for (const no of [{ code: 'origin_denied' }, { status: 500, code: 'server_error' }]) for (const ms of [3 * MIN, 10 * MIN]) for (const first of ['comm', 'map']) {
    const r = await started(small({ links: four() })), it = witness(r), t = r.clock.t; r.fail = (k) => (r.clock.t < t + ms && (k === first || r.clock.t > t + 3 * SEC) ? no : null);
    await run(r, 100 * SEC); take(r, B, 'enl'); await run(r, ms + 5 * MIN, it.second);
    assert.deepEqual([r.watch.on, it.said, it.dry, r.rings], [true, ['Противник захватил «П b», упало линков плана: 3'], 0, 1], `${JSON.stringify(no)} ${ms / MIN} ${first}`);
  }
});
test('Т5: a link fallen, a portal taken or taken down seconds before the page is loaded anew: after it a message with the time and the name', async () => {
  const words = { link: 'Упал линк плана П a – П b', portal: 'Противник захватил «П b», упало линков плана: 3', raze: 'Портал «П b» снесли, упало линков плана: 3' };
  let n = 0;
  for (const what of ['link', 'portal', 'raze']) for (const before of [0, 4, 9, 14]) for (const leaves of [true, false]) for (const reads of [false, true]) {
    const r = await started(small({ links: four() })), t = r.clock.t, had = r.rings;
    if (what === 'link') r.drop(linkKey(A, B), { actorId: 'f1' }); else if (what === 'portal') take(r, B, 'enl', { actorId: 'f1' }); else raze(r, B);
    await run(r, before * SEC); if (r.rings > had) continue; // told of already
    const kept = JSON.parse(JSON.stringify(r.watch.record())); if (leaves) r.news.leave();
    const q = small({ world: r.world, clock: { t: r.clock.t + 3 * SEC }, tab: r.tab, session: r.session }), it = witness(q);
    const e = q.event({ link: 'link_destroy', portal: 'capture', raze: 'neutralize' }[what], what === 'link' ? [A, B] : [B], { actorId: 'f1', time: t + 500 });
    if (reads) q.news.hear([e]); // the page has read it for itself, before it was known who the player is
    q.start({ kept }); await flush(); q.screen(around); it.second(); await run(q, 3 * MIN, it.second);
    assert.deepEqual([it.said, it.dry, q.rings], [[words[what]], 0, 1], `${what} ${before} ${leaves} ${reads}`);
    const [x] = q.news.lost; assert.deepEqual([x.at, x.nick, q.news.lost.length], [t + 500, 'Кто-то', 1], `${what} ${before} ${leaves}`); n++;
  }
  assert.ok(n >= 12, `${n}`);
});
test('a loss found while the portals have no names yet is named once they have', async () => {
  const r = small({ links: four() }), names = r.world.portals.map((p) => p.name); r.change((w) => { w.portals = w.portals.map((p) => ({ ...p, name: '' })); }); await started(r);
  r.drop(linkKey(A, C), { actorId: 'f3' }); await run(r, 65 * SEC); take(r, B, 'enl'); await run(r, 65 * SEC);
  assert.deepEqual([r.news.lost.map((x) => lossTitle(x)).sort()], [['Противник захватил портал без имени, упало линков плана: 3', 'Упал линк плана без имени – без имени']]);
  r.change((w) => { w.portals = w.portals.map((p, i) => ({ ...p, name: names[i] })); }); r.screen(around); await run(r, 2 * SEC);
  assert.deepEqual([r.news.lost.map((x) => lossTitle(x)).sort(), r.news.lost.flatMap((x) => x.ids ?? []).flatMap(([, ends]) => ends.map((p) => p.name)).includes('')], [['Противник захватил «П b», упало линков плана: 3', 'Упал линк плана П a – П c'], false]);
});
test('found by the map and told of aloud, then read by the page itself, then by the watching: still one sound', async () => {
  for (const what of ['link', 'portal', 'both']) {
    const r = await started(small({ links: four() })), t = r.clock.t, had = r.rings;
    if (what === 'portal') take(r, B, 'enl', { silent: true }); else r.drop(linkKey(A, B), { silent: true });
    r.screen(around); await run(r, 45 * SEC); r.screen(around); await run(r, 20 * SEC); assert.equal(r.rings, had + 1, what);
    if (what === 'both') { take(r, B, 'enl', { silent: true }); r.screen(around); await run(r, 15 * SEC); }
    const e = what === 'link' ? r.event('link_destroy', [A, B], { actorId: 'f1', time: t + 500 }) : r.event('capture', [B], { actorId: 'f1', time: t + 500 }); r.hear([e]);
    await run(r, 3 * MIN); assert.deepEqual([r.rings, r.news.lost.length, r.news.lost[0].at], [had + 1, 1, t + 500], what);
  }
});
test('Т5: seconds before the page is loaded anew a link falls untold by COMM, a portal with no link yet is taken: they are news after it as well', async () => {
  for (const what of ['link', 'portal']) {
    const r = await started(small({ links: [own(B, C)] })), t = r.clock.t; if (what === 'link') r.drop(linkKey(B, C), { silent: true }); else take(r, A, 'enl', { actorId: 'f1' });
    const kept = JSON.parse(JSON.stringify(r.watch.record())); r.news.leave();
    const q = small({ world: r.world, clock: { t: t + 3 * SEC }, tab: r.tab, session: r.session }), it = witness(q); if (what === 'portal') q.event('capture', [A], { actorId: 'f1', time: t + 500 });
    q.start({ kept }); await flush(); await run(q, 5 * MIN, it.second);
    assert.deepEqual([it.said, it.dry, q.rings], [[what === 'link' ? 'Упал линк плана П b – П c' : 'Противник захватил «П a»'], 0, 1], what);
  }
});
test('COMM falls silent about the other faction: known by the first link the map finds, once; not by one COMM tells of late, one far off, or one that was there', async () => {
  const lost = async (does, more) => { const r = small(more); r.start(); await flush(); await run(r, 9 * MIN); const t = r.clock.t; does(r); await run(r, 16 * MIN); return r.silences.map((x) => (x - t) / MIN); };
  const [first, ...again] = await lost((r) => { r.throw(X, Y, { silent: true }); r.throw(Z, W, { silent: true }); }); assert.ok(first > 5 && first < 9 && !again.length, `${first} ${again}`);
  assert.deepEqual(await lost((r) => r.throw(X, Y)), []);
  assert.deepEqual(await lost((r) => r.throw(X, Y), { commLate: 4 * MIN }), []);
  assert.deepEqual(await lost((r) => r.throw(X, { ...at(0.5, 60, 'far'), faction: 'enl' }, { silent: true })), []);
  assert.deepEqual(await lost(() => {}, { links: [foe(X, Y)] }), []);
  assert.deepEqual(await lost((r) => r.throw(X, D, { faction: 'res', silent: true })), [], 'its own faction\'s');
  // the page has read of it by itself
  assert.deepEqual(await lost((r) => { r.throw(X, Y, { silent: true }); r.news.hear([{ id: 'own', kind: 'link_create', time: r.clock.t, faction: 'enl', actorId: 'foe', nick: 'Кто-то', portals: [X, Y] }]); }), []);
});
test('stopped and begun again: a link that came in between is the first look\'s, without a sound', async () => {
  const r = await started(small(), 5 * MIN); r.watch.stop(); await run(r, 5 * MIN); r.throw(X, Y, { silent: true }); await run(r, 20 * MIN);
  r.start(); await flush(); await run(r, 5 * MIN); assert.deepEqual([r.open(), r.rings], [1, 0]);
});
