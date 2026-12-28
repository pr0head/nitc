// draw-crosses.js with the check, the questions and the panel of «Небо» it leads: what the player sees when requests fail, time
// passes, the page is hidden or the plan changes. See fixtures/sky-app.js
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { app, close, comm, draw, event, forgetMe, go, groundText, hide, html, leave, maps, openPlan, panelHtml, pick, pickPlan, press, pressRun, reopen, screen, server, sleep, state, tab, tell, text, wait, whoami } from './fixtures/sky-app.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { goRound } from '../src/plugins/plan-ways.js';
import { keys } from '../src/state/keys.js';

const MIN = 60_000, at = (x, y) => ({ lat: +(55.75 + y / 111_320).toFixed(6), lng: +(37.6 + x / 62_660).toFixed(6) });
const portal = (id, x, y, faction = 'res') => ({ id, name: id, ...at(x, y), faction, level: 8, resoCount: 8 });
const A = portal('A', 0, 0), B = portal('B', 1000, 0), C = portal('C', 500, 900), X = portal('X', 500, -300, 'enl'), Y = portal('Y', 480, 400, 'enl'), Z = portal('Z', 200, 700, 'enl');
const link = (a, b) => ({ id: a.id + b.id, a, b, faction: 'enl' }), tri = (...ps) => ({ type: 'polygon', color: '#a24ac3', latLngs: ps.map(({ lat, lng }) => ({ lat, lng })) });
const plans = () => app.plans.active();
const clock = (t = Date.now()) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
// a new plan on the map away from it, the player known
async function start({ links = [], portals = [], shapes = [tri(A, B, C)], most = {}, me = true } = {}) {
  Object.assign(server, { world: { portals: [A, B, C, X, Y, Z, ...portals], links, fields: [] }, most, me, fail: null });
  await leave(); await wait(3 * MIN); // what the last test has left behind it
  if (me) await whoami(); else forgetMe();
  await screen(null);
  await openPlan(shapes);
  server.log = [];
}
beforeEach(() => hide(false));

test('the count at the place: not checked, then how many are new: none of what was there at the first look; «Понятно» takes the mark off at once', async () => {
  await start({ links: [link(X, Y), link(X, Z)] });
  assert.deepEqual([app.counts.unchecked, app.counts.empty], [true, false], 'the map is away: nothing is known');
  await go('sky'); await wait(2000);
  assert.deepEqual([state(), app.counts.unchecked, app.counts.open], [`Проверено в ${clock()}`, false, 0]);
  assert.match(text(), /\| План пересекают 2 линка \( \| Enlightened 2 \| \)\. Чтобы их убрать, нужно снести 1 портал\. .*Снести: 1 \| «X» \| 2 линка/);
  assert.doesNotMatch(text(), /шаги? \d|Новое|Понятно/);
  server.world.links.push(link(Z, Y)); await press('refresh'); await wait(3000);
  assert.equal(app.counts.open, 1);
  assert.match(text(), /Новое: 1 \| Линк \S+ – \S+ пересёк план/);
  await press('ok');
  assert.deepEqual([app.counts.open, app.counts.links], [0, 3]);
  assert.doesNotMatch(text(), /Новое/);
});

test('the first request fails: the wait told of is kept, and the check goes on by itself; not when the place is left', async () => {
  for (const [no, say, ms] of [[500, 'Пауза: ошибка сервера. Повторю', 30_000], [429, 'Пауза: лимит запросов. Продолжу', 30_000], ['network', 'Пауза: нет связи. Повторю', 10_000]]) {
    await start({ links: [link(X, Y)] });
    server.fail = () => no;
    await go('sky');
    assert.equal(state(), `${say} через ${ms / 1000} с`);
    assert.equal(maps(), 1);
    server.fail = null;
    // the map on screen is answered meanwhile, which ends the pause of an error: no second request before its time
    await wait(ms / 2); await screen(null);
    assert.equal(state(), `${say} через ${ms / 2000} с`);
    assert.equal(maps(), 1);
    await wait(ms / 2 + 2000);
    assert.deepEqual([maps(), app.counts.unchecked, app.counts.links], [2, false, 1], String(no));
    assert.match(state(), /^Проверено в/);
  }
  await start(); server.fail = () => 500;
  await go('sky'); await leave(); server.fail = null; const asked = maps();
  await wait(2 * MIN);
  assert.equal(maps(), asked);
});

test('the server refuses, and there is nothing to wait for: the check has failed, and says so', async () => {
  await start({ links: [link(X, Y)] });
  server.fail = (path) => (path === 'map' ? 403 : 0);
  await go('sky'); await wait(2 * MIN);
  assert.equal(state(), 'Проверить не удалось');
  assert.ok(/План ещё не проверен\./.test(text()) && !/Проверено в|участк/.test(text()), text());
  server.fail = null; await leave(); await wait(MIN); await go('sky'); await wait(2000);
  assert.equal(state(), `Проверено в ${clock()}`);
});

test('a hidden page asks for nothing, the check goes on when it is back', async () => {
  // answers of eight links at most: the plan is looked at in pieces
  const far = [tri(portal('a', 0, 0), portal('b', 30_000, 0), portal('c', 15_000, 25_000))], links = Array.from({ length: 60 }, (_, i) => { const p = at(500 * i, 40); return { id: 's' + i, a: { id: 'p' + i, ...p }, b: { id: 'q' + i, lat: p.lat - 0.0001, lng: p.lng + 0.001 }, faction: 'res' }; });
  await start({ shapes: far, links, most: { links: 8 } });
  await go('sky'); await wait(1000);
  assert.match(state(), /^Проверяю: \d+ из \d+$/);
  await hide(true);
  const asked = maps();
  await wait(5 * MIN);
  assert.equal(maps(), asked);
  await hide(false); await wait(1000);
  assert.ok(maps() > asked);
  // it was hidden before the first one
  await start({ links: [link(X, Y)] });
  await go('sky'); await leave(); await wait(3 * MIN); await hide(true); const before = server.log.length;
  await go('sky'); await wait(5 * MIN);
  assert.equal(server.log.length, before);
  await hide(false); await wait(2000);
  assert.equal(state(), `Проверено в ${clock()}`);
});

test('what was seen long ago is told of as of then, and there is «?»; so it is while the last check fails', async () => {
  await start();
  const then = clock();
  await go('sky'); await wait(1000);
  assert.match(text(), /Плану ничего не мешает\./);
  assert.ok(html().includes('pg-fine'));
  assert.equal(app.counts.unchecked, false);
  await go('draw'); await wait(9 * MIN);
  assert.deepEqual([app.counts.unchecked, app.counts.asOf], [false, 0]);
  await wait(2 * MIN);
  assert.deepEqual([app.counts.unchecked, clock(app.counts.asOf)], [true, then], 'by itself, with no load of the map');
  // three hours later without a connection
  await wait(20 * MIN); server.fail = () => 'network';
  await go('sky');
  assert.match(text(), new RegExp(`На ${then} помех не было\\.`));
  assert.ok(!/Плану ничего не мешает/.test(text()) && !html().includes('pg-fine'));
  server.fail = null; await wait(12_000);
  assert.match(text(), /Плану ничего не мешает\./);
  assert.equal(app.counts.unchecked, false);
  // the panel stays open and the map is away
  const last = clock(); await wait(11 * MIN);
  assert.match(text(), new RegExp(`На ${last} помех не было\\.`));

  // three minutes old, but the check since has failed
  await start({ links: [link(X, Y)] });
  await go('sky'); await wait(1000);
  assert.match(text(), /План пересекает 1 линк/); assert.doesNotMatch(text(), /Так было|не всё/);
  const solved = clock(); await leave(); await wait(3 * MIN); server.fail = () => 500; await go('sky');
  assert.match(text(), new RegExp(`План пересекает 1 линк .*Так было в ${solved}\\.`));
  assert.equal(app.counts.unchecked, true);
  await leave();
  assert.equal(app.counts.unchecked, true, 'left while it waits, it has failed all the same');
});

test('a link of the player\'s own: undecided till «Шаги» have their word, left standing it is told of as that', async () => {
  const S = portal('S', 300, 1000), T = portal('T', 320, 200);
  await start({ links: [{ ...link(S, T), faction: 'res' }], portals: [S, T] });
  await go('sky'); await wait(2000);
  assert.match(text(), /Перекрасить: 1 \| Нужно вирусов JARVIS[^|]* \| «[ST]» \| 1 линк \| не решено в «Шагах»/);
  assert.equal(app.counts.open, 0);
  await go('ground'); await wait(1000); await pick(linkKey(S, T), '', true); await go('sky'); await wait(1000);
  const left = /Остаются: 1 \| Из-за ваших линков не кинуть линков плана: 1 \| Линк [ST] – [ST] \|/;
  assert.match(text(), left); assert.doesNotMatch(text(), /Перекрасить: |не решено/);
  await leave(); await go('sky'); await wait(1000);
  assert.match(text(), left);
  await openPlan([tri(A, B, Z)]); await go('sky'); await wait(1000);
  assert.doesNotMatch(text(), /Остаются/, 'of the plan that is open');
});

test('some of it is in the way, but not all is checked', async () => {
  const far = [tri(portal('a', 0, 0), portal('b', 30_000, 0), portal('c', 15_000, 25_000))], cut = Array.from({ length: 60 }, (_, i) => { const p = at(500 * i, 40); return { id: 's' + i, a: { id: 'p' + i, ...p }, b: { id: 'q' + i, lat: p.lat - 0.0001, lng: p.lng + 0.001 }, faction: 'res' }; });
  for (const l of cut.splice(0, 2) && cut) for (const p of [l.a, l.b]) p.lat += 0.002; // inside the plan, across nothing
  const P = portal('P', 4000, -900, 'enl'), Q = portal('Q', 4000, 900, 'enl');
  await start({ shapes: far, links: [link(P, Q), ...cut], portals: [P, Q], most: { links: 8 } });
  await go('sky'); await wait(1000);
  assert.match(text(), /План пересекает 1 линк .*Проверено не всё\./);
  assert.ok(!html().includes('pg-fine'));
  assert.ok(app.counts.unchecked && app.counts.links === 1 && app.counts.open === 0 && !app.counts.asOf);
});

test('the plan changes under the open place: what is new in it is looked at at once, and the links it comes across are not new', async () => {
  const far = portal('F', 9000, 200), across = [portal('G', 5000, -500, 'enl'), portal('H', 5000, 900, 'enl')];
  await start({ portals: [far, ...across], links: [link(...across)] });
  await go('sky'); await wait(1000);
  assert.deepEqual([maps(), app.counts.links], [1, 0]);
  await draw([tri(A, B, C), { type: 'polyline', color: '#a24ac3', latLngs: [B, far].map(({ lat, lng }) => ({ lat, lng })) }]); await wait(1000);
  assert.deepEqual([maps(), app.counts.links, app.counts.open, app.counts.unchecked], [2, 1, 0, false]);
  assert.ok(!/План ещё не проверен|не всё/.test(text()), text());
  // a line taken away brings nothing to look at
  await draw([tri(A, B, C)]); await wait(1000);
  assert.equal(maps(), 2);
});

test('one left standing: the virus advised for another spares it at once; opened again, here or in another tab, it is counted anew', async () => {
  const S = portal('S', 300, 1000), T = portal('T', 320, 200), P = portal('P', 200, -500), mine = (a, b) => ({ ...link(a, b), faction: 'res' }), ts = linkKey(T, S), advised = () => [.../Перекрасить: .*/s.exec(text())?.[0].matchAll(/«(\w)» \| (\d) линк/g) ?? []].map(([, id, n]) => id + n).join(), left = () => /Остаются: (\d)/.exec(text())?.[1];
  await start({ links: [mine(T, S), mine(T, P)], portals: [S, T, P] });
  await go('sky'); await wait(2000);
  assert.deepEqual([advised(), left(), app.counts.open], ['T2', undefined, 0]);
  await go('ground'); await wait(1000); await pick(ts, '', true); await go('sky'); await wait(1000);
  assert.deepEqual([advised(), left()], ['P1', '1']);
  await leave(); await go('sky'); await wait(1000);
  assert.deepEqual([advised(), left()], ['P1', '1'], 'the place opened anew');
  const kept = localStorage.getItem('nitc.sky');
  // made anew, as COMM tells: new, and it is spared no more
  await comm(event('link_create', 'res', Date.now() - 1000, T, S)); await wait(1000);
  await comm(event('link_create', 'res', Date.now(), T, S)); await wait(1000);
  assert.deepEqual([app.counts.open, advised(), left()], [1, 'T2', undefined]);
  assert.match(text(), /Новое: 1 .*Линк кинули заново \| Советуем вирус на «T»\. Перекрасить или оставить, решите в «Шагах»/s);
  localStorage.setItem('nitc.sky', kept); await tell('storage', { key: 'nitc.sky' }); await wait(1000);
  assert.deepEqual([advised(), left(), app.counts.open], ['P1', '1', 0], 'answered in another tab');
});

test('«Оставить» at «Шаги» is known at «Небо»: after a virus taken back, and where nothing was picked', async () => {
  const S = portal('S', 300, 1000), T = portal('T', 320, 200), P = portal('P', 200, -500), mine = (a, b) => ({ ...link(a, b), faction: 'res' }), ts = linkKey(T, S);
  await start({ links: [mine(T, S)], portals: [S, T, P] });
  await go('ground'); await wait(2000);
  assert.match(groundText(), /✓Не выбрано \| Оставить \| .*Нужно вирусов JARVIS/);
  await pick(ts, 'ask', true);
  assert.deepEqual(plans().route ?? null, null, 'nothing is picked');
  await pick(ts, linkKey(T, S).split('|')[0], true); await draw(plans().shapes);
  await go('sky'); await wait(1000); assert.match(text(), /Перекрасить: 1 .*«[ST]» \| 1 линк · вирус в плане/); await go('ground'); await wait(1000);
  await pick(ts, '', true); await draw(plans().shapes);
  assert.match(groundText(), /✓Оставить \| /); assert.ok(!/JARVIS|Не выбрано/.test(groundText()));
  await go('sky');
  assert.match(text(), /Остаются: 1 \| Из-за ваших линков не кинуть линков плана: 1/);
  // with nothing in the plan to take out
  await start({ links: [mine(T, S)], portals: [S, T, P] });
  await go('ground'); await wait(2000);
  const route = JSON.stringify(plans().route ?? null);
  await pick(ts, '', true);
  assert.equal(JSON.stringify(plans().route ?? null), route);
  assert.match(groundText(), /✓Оставить \| /); assert.ok(!/JARVIS/.test(groundText()));
});

test('a check in pieces is as old as its end, not as its first piece', async () => {
  const far = [tri(portal('a', 0, 0), portal('b', 30_000, 0), portal('c', 15_000, 25_000))], links = Array.from({ length: 58 }, (_, i) => { const p = at(1000 + 480 * i, 300); return { id: 's' + i, a: { id: 'p' + i, ...p }, b: { id: 'q' + i, lat: p.lat - 0.0001, lng: p.lng + 0.001 }, faction: 'res' }; });
  await start({ shapes: far, links, most: { links: 8 } });
  await go('sky');
  let took = 0;
  for (; /^Проверяю/.test(state()); took++) await wait(1000);
  assert.ok(took > 120, `${took} s`);
  const done = clock();
  assert.equal(app.counts.unchecked, false);
  await go('draw'); await wait(9 * MIN);
  assert.equal(app.counts.unchecked, false);
  await wait(MIN + 2000);
  assert.deepEqual([app.counts.unchecked, clock(app.counts.asOf)], [true, done]);
});

test('a new line between the same portals is looked at too, if its arc is not in what was loaded; so it is while the answer is on its way', async () => {
  const [p, q, s] = [portal('a', 0, 20_000), portal('b', 40_000, 20_000), portal('c', 20_000, 0)], open = { type: 'polyline', color: '#a24ac3', latLngs: [p, s, q].map(({ lat, lng }) => ({ lat, lng })) };
  await start({ shapes: [open], portals: [p, q, s] });
  await go('sky'); await wait(1000);
  assert.deepEqual([maps(), app.counts.unchecked], [1, false]);
  await draw([tri(p, s, q)]); await wait(1000);
  assert.deepEqual([maps(), app.counts.unchecked], [2, false]);

  await start({ shapes: [open], portals: [p, q, s] });
  let answer;
  server.hold = new Promise((ok) => { answer = ok; });
  await go('sky'); await draw([tri(p, s, q)]); server.hold = null; answer(); await wait(1000);
  assert.deepEqual([maps(), app.counts.unchecked], [2, false]);
});

test('«?» stays till all is checked, however the pieces divide', async () => {
  // thirty-odd pieces at first, more than forty once those in the middle, far from the nearest steps, are divided
  const ends = Array.from({ length: 9 }, (_, i) => portal('e' + i, 60_000 * (i % 2) + 3000 * i, 11_000 * i)), links = [];
  for (const i of [3, 4]) for (let k = 0; k < 2000; k++) { const u = (k + 0.5) / 2000, [x, y] = [0, 1].map((j) => { const of = (n) => (j ? 11_000 * n : 60_000 * (n % 2) + 3000 * n); return of(i) + (of(i + 1) - of(i)) * u; }); links.push({ id: `s${i} ${k}`, a: { id: `p${i} ${k}`, ...at(x + 300, y + 900) }, b: { id: `q${i} ${k}`, ...at(x + 330, y + 910) }, faction: 'enl' }); }
  await start({ shapes: [{ type: 'polyline', color: '#a24ac3', latLngs: ends.map(({ lat, lng }) => ({ lat, lng })) }], portals: ends, links, most: { links: 70 } });
  await go('sky');
  let most = 0, least = 99;
  for (let i = 0; i < 40 && /^Проверяю/.test(state()); i++) {
    await wait(10_000);
    const [, seen, of] = /проверено (\d+) участ\S+ из (\d+)/.exec(text()) ?? [];
    if (!of) continue;
    most = Math.max(most, +of); least = Math.min(least, +of);
    if (+seen < +of) assert.equal(app.counts.unchecked, true, `${seen} of ${of}`);
  }
  assert.ok(least <= 40 && most > 40, `${least} – ${most}`);
});

test('a plan of more than forty pieces: «?» is of the nearest steps, the words are of all the links', async () => {
  const far = (i) => [90_000 * (i % 2) + 3000 * i, 20_000 * i], ends = Array.from({ length: 13 }, (_, i) => portal('e' + i, ...far(i))), P = portal('P', 1000, -900, 'enl'), Q = portal('Q', 1000, 2500, 'enl');
  const cut = Array.from({ length: 900 }, (_, i) => { const p = at(100 * i, -300_000), k = Math.floor(i / 75), u = (i % 75 + 0.5) / 75, [a, b] = [far(k), far(k + 1)], q = at(a[0] + (b[0] - a[0]) * u + 400, a[1] + (b[1] - a[1]) * u + 1500); return { id: 's' + i, a: { id: 'p' + i, ...q }, b: { id: 'q' + i, lat: q.lat + 0.0001, lng: q.lng + 0.0004 }, faction: 'enl', p }; });
  await start({ shapes: [{ type: 'polyline', color: '#a24ac3', latLngs: ends.map(({ lat, lng }) => ({ lat, lng })) }], portals: [...ends, P, Q], links: [link(P, Q), ...cut], most: { links: 60 } });
  await go('sky');
  let near = 0;
  for (let i = 0; i < 80 && /^Проверяю|^Пауза/.test(state()); i++) {
    await wait(10_000);
    assert.equal(app.counts.partly, !/Линки: проверены все/.test(text()), text());
    if (app.counts.partly && !app.counts.unchecked && app.counts.links) { near++; assert.match(text(), /План пересекает 1 линк .*Проверено не всё\./); }
  }
  assert.ok(near, `the nearest steps were seen before the rest: ${text()}`);
});

test('a week and more later the map is away yet: what is known holds till the place has been seen', async () => {
  await start({ links: [link(X, Y)] });
  await go('sky'); await wait(1000);
  const { id } = app.plans.active(), kept = () => Object.keys(JSON.parse(tab.storage.getItem('nitc.sky'))[id]?.marks ?? {}).length;
  await leave(); await openPlan([tri(A, B, Z)]);
  sleep(9 * 24 * 60 * MIN); await screen(null);
  await pickPlan(id); // what was known of its place is forgotten
  server.fail = (path) => (path === 'map' ? 500 : 0);
  await go('sky'); await wait(5000); await screen(null); await wait(1000);
  assert.deepEqual([app.counts.links, kept()], [0, 1]);
  server.fail = null; await wait(MIN);
  assert.deepEqual([app.counts.open, app.counts.links], [0, 1]);
});

test('the plan is hidden with ×: the check stops', async () => {
  const far = [tri(portal('a', 0, 0), portal('b', 30_000, 0), portal('c', 15_000, 25_000))], links = Array.from({ length: 60 }, (_, i) => { const p = at(500 * i, 40); return { id: 's' + i, a: { id: 'p' + i, ...p }, b: { id: 'q' + i, lat: p.lat - 0.0001, lng: p.lng + 0.001 }, faction: 'enl' }; });
  await start({ shapes: far, links, most: { links: 8 } });
  await go('sky'); await wait(2000);
  assert.match(state(), /^Проверяю/);
  await close(); const asked = maps();
  await wait(3 * MIN);
  assert.equal(maps(), asked);
  await reopen(); await go(null); await go('sky'); await wait(MIN);
  assert.ok(maps() > asked, 'open again it goes on');
});

test('a half of the plan has been on screen: that much is checked, though no piece of it is whole', async () => {
  await start(); server.fail = (path) => (path === 'map' ? 500 : 0);
  await go('sky'); await wait(1000);
  assert.match(text(), /План ещё не проверен\./);
  server.fail = null;
  const [u, v] = [at(-2000, -2000), at(500, 2000)]; await screen({ s: u.lat, w: u.lng, n: v.lat, e: v.lng });
  assert.match(text(), /Среди проверенного помех нет\./);
});

test('the cards of the portals wait for the page too', async () => {
  // too weak for their links: the range is asked of their cards
  const ps = Array.from({ length: 6 }, (_, i) => ({ ...portal('W' + i, 4000 * (i % 2), 300 * i), level: 1 }));
  await start({ shapes: [{ type: 'polyline', color: '#a24ac3', latLngs: ps.map(({ lat, lng }) => ({ lat, lng })) }], portals: ps });
  const cards = () => server.log.filter((x) => x.path.startsWith('portals/')).length;
  server.fail = (path) => { if (path.startsWith('portals/')) hide(true); };
  await go('sky'); await wait(MIN);
  assert.ok(cards() >= 1 && cards() <= 2, String(cards()));
  server.fail = null; await hide(false); await wait(5000);
  assert.ok(cards() >= 5, String(cards()));
});

test('who the player is couldn\'t be learnt: the button is there while the pieces are looked at, and asks for that alone', async () => {
  const far = [tri(portal('a', 0, 0), portal('b', 30_000, 0), portal('c', 15_000, 25_000))], links = Array.from({ length: 60 }, (_, i) => { const p = at(500 * i, 40); return { id: 's' + i, a: { id: 'p' + i, ...p }, b: { id: 'q' + i, lat: p.lat - 0.0001, lng: p.lng + 0.001 }, faction: 'res' }; });
  await start({ shapes: far, links, most: { links: 8 }, me: false });
  await go('sky'); await wait(31_000);
  assert.match(state(), /^Проверяю/);
  assert.match(text(), /Не знаем вашу фракцию.*Повторить/);
  assert.ok(!/Загружаем ваш профиль/.test(text()));
  server.me = true; const asked = maps();
  await press('who');
  assert.ok(!/Не знаем вашу фракцию/.test(text()));
  assert.equal(maps(), asked, 'the pieces are not begun anew');
});

test('events of COMM as the server gives them: when a link was thrown is no news, a throw after it is', async () => {
  await start({ links: [link(X, Y)] });
  await go('sky'); await wait(1000);
  await comm(event('link_create', 'enl', Date.now() - 20 * MIN, X, Y), event('capture', 'enl', Date.now() - MIN, Z)); await wait(1000);
  assert.equal(app.counts.open, 0);
  await comm(event('link_create', 'enl', Date.now(), Y, X)); await wait(1000);
  assert.equal(app.counts.open, 1);
  assert.match(text(), /Линк кинули заново/);
});

test('«Линковка»: the names of the portals are text', async () => {
  const bad = (p) => ({ ...p, name: `<img src=x title="${p.id}" onerror=alert(1)>` }), was = server.world;
  await start();
  server.world = { ...server.world, portals: server.world.portals.map(bad) };
  await screen({ w: 37.59, s: 55.74, e: 37.63, n: 55.77 });
  await go('run'); await wait(2000);
  const said = panelHtml('run');
  assert.match(said, /<b class="ui-title"><button type="button" class="pg-to" title="&lt;img[^<]*>&lt;img src=x title=&quot;[ABC]&quot; onerror=alert\(1\)&gt;<\/button><\/b>/);
  assert.ok(!said.includes('<img'), said);
  await leave(); server.world = was;
});

test('«Линковка»: the link gone round has fallen; the old order taken back, nothing more is said of it', async () => {
  const portals = [
    ['p0', 55.718459, 37.603944, 'res', 6],
    ['p1', 55.71509, 37.604041, 'res', 1],
    ['p2', 55.706258, 37.602279, 'res', 4],
    ['p3', 55.710914, 37.626919, 'neu', 0],
    ['p4', 55.706493, 37.624923, 'res', 8],
    ['e0', 55.720046, 37.602439, 'enl', 8],
    ['e1', 55.710814, 37.639589, 'enl', 8],
    ['e2', 55.709375, 37.61517, 'enl', 8],
    ['e4', 55.709429, 37.63498, 'enl', 8],
    ['s0', 55.707295, 37.61926, 'res', 8],
    ['s1', 55.716569, 37.610429, 'res', 8]].map(([id, lat, lng, faction, resoCount]) => ({ id, name: id, lat, lng, faction, level: faction === 'neu' ? 0 : 8, resoCount })), of = (id) => portals.find((p) => p.id === id);
  const stray = { id: 'stray', a: of('s0'), b: of('s1'), faction: 'res' }, shapes = [
    { type: 'polygon', color: '#a24ac3', latLngs: [{ lat: 55.71509, lng: 37.604041 }, { lat: 55.718459, lng: 37.603944 }, { lat: 55.710914, lng: 37.626919 }], nitc: {dir: [null, 1, null], step: [5, 5, 5], seq: [null, null, 12]} },
    { type: 'polygon', color: '#a24ac3', latLngs: [{ lat: 55.706258, lng: 37.602279 }, { lat: 55.710914, lng: 37.626919 }, { lat: 55.718459, lng: 37.603944 }], nitc: {dir: [null, 0, null], step: [null, 5, 3], seq: [null, null, 3]} },
    { type: 'polyline', color: '#a24ac3', latLngs: [{ lat: 55.710914, lng: 37.626919 }, { lat: 55.706493, lng: 37.624923 }] }];
  await start({ links: [stray], portals, shapes });
  await go('run'); await wait(2000);
  const input = { shapes: plans().shapes, faction: 'res', data: { portals: server.world.portals, links: [stray], fields: [], corners: [], names: new Map(portals.map((p) => [coordKey(p), p.name])), whole: () => 1 } }, now = planSteps(input);
  const way = goRound(input, now, { ...input.data, observedAt: 1, bbox: { w: 37, s: 55, e: 39, n: 57 }, lod: { has_portals: true, min_link_length_m: 0 }, truncated: {} }, now.hurdles.find((h) => h.id === linkKey(stray.a, stray.b)));
  app.plans.setRoute(way.change.route, { shapes: way.change.shapes }); await draw(plans().shapes); await wait(2000);
  assert.ok(!/обходит/.test(panelHtml('run')), 'it stands');
  server.world.links = [];
  await pressRun('refresh'); await screen({ w: 37.59, s: 55.70, e: 37.65, n: 55.73 }); await wait(40_000);
  assert.match(panelHtml('run'), /Порядок обходит линк «s0» – «s1», а его больше нет.*Вернуть прежний порядок · [^<]*\+1 поле</s);
  await pressRun('unorder'); await draw(plans().shapes);
  assert.ok(app.told.some((t) => /^Порядок перестроен/.test(t)));
  assert.ok(!/обходит|Вернуть прежний/.test(panelHtml('run')), panelHtml('run'));
  await leave();
});

test('«Проверить ещё раз» in «Линковка» meets the limit: one pause is told; the keys alone, and it says so till they come', async () => {
  await start(); await go('run'); await wait(2000);
  const said = () => panelHtml('run').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  server.fail = () => 429;
  await wait(3 * MIN); await pressRun('refresh'); await wait(1000);
  app.bus.emit('mapFailed'); await wait(1000);
  assert.ok(!/ Лимит запросов\. Повторить/.test(said().replace(/Ключи не загрузились \. Лимит запросов\. Повторить/, '')), said());
  server.fail = null; await wait(40_000);
  assert.ok(!/Лимит/.test(said()), said());
  server.fail = (path) => path === 'me/keys' && 429;
  await wait(MIN); await pressRun('refresh'); await screen(null); await wait(1000);
  assert.match(said(), /Ключи не загрузились \. Лимит запросов\. Повторить можно через \d+ с/);
  server.fail = null; await wait(40_000); await pressRun('refresh'); await wait(1000);
  assert.ok(!/Ключи не загрузились/.test(said()), said());
  await leave();
});

test('a damaged note of what the calculation has seen: the steps are counted all the same, and the record stays as it is', async () => {
  for (const seen of [5, 'abc', {}, [1, 2], ['zz'], { join: 1 }]) {
    await start({ links: [link(X, Y)] });
    const p = plans(), key = 'nitc.plan.' + p.id, area = { ring: [A, B, C].map(({ lat, lng }) => ({ lat, lng })), mode: 'fields', capture: true, start: '', seen, later: { x: 1 } };
    const raw = JSON.stringify({ ...JSON.parse(tab.storage.getItem(key)), type: 'max', area, future: 7 });
    tab.storage.setItem(key, raw); app.plans.heard(key); await pickPlan(p.id);
    await go('sky'); await wait(2000);
    assert.ok(!/Не получилось посчитать/.test(text()), JSON.stringify(seen));
    assert.equal(app.counts.links, 1, JSON.stringify(seen));
    assert.equal(tab.storage.getItem(key), raw);
    await leave();
  }
});

test('«Проверить ещё раз» in «Линковка» pressed again and again: the keys once in half a minute, a throw just marked is looked at at once', async () => {
  await start(); await go('run'); await wait(3 * MIN);
  const loads = () => server.log.filter((x) => x.path === 'me/keys').length;
  await pressRun('refresh'); await screen(null); await wait(1000);
  const n = loads();
  for (let i = 0; i < 5; i++) { await pressRun('refresh'); await screen(null); await wait(3000); }
  assert.equal(loads(), n);
  await wait(20_000); assert.equal(loads(), n + 1, 'and once more for them all');
  const m = loads(); keys.notice([['t', ['A']]]);
  await pressRun('refresh'); await screen(null); await wait(1000);
  assert.deepEqual([loads(), keys.stock(MIN).sure], [m + 1, true]);
  await leave();
});
