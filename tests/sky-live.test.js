// The watching in the app itself: draw-crosses.js with sky-live.js over the transport, the player at one place or another.
// See fixtures/sky-app.js
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { app, close, draw, go, happens, hide, html, leave, maps, openPlan, press, reopen, screen, server, state, text, wait, whoami } from './fixtures/sky-app.js';
import { linkKey } from '../src/game/link-rules.js';
import { planMarks } from '../src/state/plan-marks.js';

const MIN = 60_000, at = (x, y) => ({ lat: +(55.75 + y / 111_320).toFixed(6), lng: +(37.6 + x / 62_660).toFixed(6) });
const portal = (id, x, y, faction = 'res', name = id) => ({ id, name, ...at(x, y), faction, level: 8, resoCount: 8 });
const A = portal('A', 0, 0), B = portal('B', 1000, 0), C = portal('C', 500, 900), X = portal('X', 500, -300, 'enl', 'Почта'), Y = portal('Y', 480, 400, 'enl', 'Гидрант'), Z = portal('Z', 200, 700, 'enl', 'Склад');
const link = (a, b, faction = 'enl') => ({ id: a.id + b.id, a, b, faction }), tri = (...ps) => ({ type: 'polygon', color: '#a24ac3', latLngs: ps.map(({ lat, lng }) => ({ lat, lng })) });
const asks = (path, from = 0) => server.log.slice(from).filter((x) => x.path.startsWith(path)).length;
const throws = (a, b, faction = 'enl', who) => { server.world.links.push(link(a, b, faction)); happens('link_create', faction, [a, b], { who }); };
const until = async (ok, most = 70) => { for (let i = 0; i < most && !ok(); i++) await wait(1000); };
const drops = (a, b, faction = 'enl', { silent = false } = {}) => { server.world.links = server.world.links.filter((l) => linkKey(l.a, l.b) !== linkKey(a, b)); if (!silent) happens('link_destroy', faction, [a, b]); };
async function start({ links = [], portals = [], shapes = [tri(A, B, C)], place = null, on = true } = {}) {
  if (/data-act="watch" title="Остановить/.test(html())) await press('watch');
  Object.assign(server, { world: { portals: [A, B, C, X, Y, Z, ...portals].map((p) => ({ ...p })), links, fields: [] }, most: {}, me: true, fail: null, feed: [] });
  await leave(); await wait(3 * MIN);
  await whoami(); await screen(null); await openPlan(shapes); planMarks.forget(app.plans.active().id);
  await go('sky'); await wait(3000);
  if (on) { await press('watch'); await wait(1000); }
  await go(place); await wait(1000);
  app.told = []; app.said = {}; app.moves = []; server.log = [];
}
beforeEach(() => hide(false));

test('О2: the marks of the throws come and go with the watching, at any place, with «Линковка» never open', async () => {
  for (const place of [null, 'sky', 'ground', 'params']) {
    await start({ place });
    const id = app.plans.active().id, key = linkKey(A, B), marked = () => planMarks.get(id)?.has?.(key) ?? JSON.stringify([...planMarks.get(id) ?? []]).includes(key);
    assert.equal(marked(), false);
    throws(A, B, 'res'); await wait(MIN + 5000);
    assert.equal(marked(), true, `${place}: thrown, the map away from it`);
    drops(A, B, 'res'); await wait(MIN + 5000);
    assert.equal(marked(), false, `${place}: fallen`);
  }
});

test('Л1: COMM names a link across the plan and the map hasn\'t got it: one line and one frame, the steps, the count and the marks as they were; the map shows it: a question', async () => {
  await start();
  const was = JSON.stringify(app.counts), asked = maps();
  happens('link_create', 'enl', [X, Y]);
  await wait(MIN + 2000);
  assert.equal(JSON.stringify(app.counts), was);
  assert.deepEqual(app.told, [], 'nothing is said');
  assert.ok(maps() > asked, 'the map is asked');
  await go('sky');
  assert.equal([...html().matchAll(/COMM сообщает: линк Почта – Гидрант пересёк план\. На карте его ещё нет/g)].length, 1);
  assert.match(text(), /Плану ничего не мешает/);
  await go(null);
  server.world.links.push(link(X, Y)); await wait(2 * MIN + 5000);
  assert.deepEqual([app.counts.open, app.counts.links, app.told], [1, 1, ['Новая помеха: линк Почта – Гидрант пересёк план']]);
  await go('sky');
  assert.doesNotMatch(html(), /COMM сообщает/);
});

test('a new question at another place: one message for eight seconds with the way to it, the map stays; at «Небо» none', async () => {
  for (const place of [null, 'ground', 'run', 'params']) {
    await start({ place });
    throws(X, Y); await until(() => app.told.length);
    assert.deepEqual(app.told, ['Новая помеха: линк Почта – Гидрант пересёк план'], String(place));
  }
  app.moves = [];
  app.said.sky.button.onClick(); await wait(1000);
  assert.equal(app.said.sky, null, 'the message goes');
  assert.match(html(), /sky-q on new/, html());
  assert.match(text(), /Требует решения: 1 \| \d\d:\d\d Линк Почта – Гидрант пересёк план: 1 линк/);
  assert.deepEqual(app.moves, [], 'the map stays');
  await wait(11_000);
  assert.match(html(), /sky-q on"/, 'new no more');
  app.told = [];
  throws(X, Z); await wait(MIN + 3000);
  assert.deepEqual([app.told, app.counts.open], [[], 2]);
});

test('several at once are one message; it waits while something is dragged; what is gone by then is not told of', async () => {
  await start();
  app.busy = true;
  throws(X, Y); throws(X, Z); await wait(MIN + 3000);
  assert.deepEqual(app.told, []);
  app.busy = false; await wait(2000);
  assert.deepEqual(app.told, ['Новых вопросов в «Небе»: 2']);
  await start(); app.busy = true;
  throws(X, Y); await wait(MIN + 3000); drops(X, Y); await wait(MIN + 3000);
  app.busy = false; await wait(3000);
  assert.deepEqual(app.told, []);
});

test('a link of the plan falls, a portal is taken: the loss at any place, «Понятно» answers it, the count is with them', async () => {
  await start({ links: [link(A, B, 'res')] });
  drops(A, B, 'res'); await wait(MIN + 3000);
  assert.deepEqual([app.told, app.counts.open, app.counts.links], [['Упал линк плана A – B'], 1, 0]);
  await go('sky');
  assert.match(text(), /Требует решения: 1 \| \d\d:\d\d Упал линк плана A – B \| Кинуть заново: шаг \d/);
  await press('loss');
  assert.match(html(), /sky-q on/);
  await press('seen');
  assert.equal(app.counts.open, 0);
  assert.match(text(), /Плану ничего не мешает/);
  await start({ links: [link(A, B, 'res'), link(A, C, 'res')] });
  Object.assign(server.world.portals.find((p) => p.id === 'A'), { faction: 'enl' }); server.world.links = [];
  happens('capture', 'enl', [A]); await wait(MIN + 3000);
  assert.deepEqual([app.told, app.counts.open], [['Противник захватил «A»: упало линков плана 2'], 1]);
  // the watching stops, and the portal is taken back
  await go('sky'); await press('watch');
  Object.assign(server.world.portals.find((p) => p.id === 'A'), { faction: 'res' }); await wait(5 * MIN); await press('refresh'); await wait(5000);
  assert.equal(app.counts.open, 0, 'the question goes by the map with the watching off');
});

test('two or three requests a minute at any place, none while the plan or the page is hidden, and it is said', async () => {
  for (const place of [null, 'sky', 'ground']) {
    await start({ place }); await wait(2 * MIN); server.log = [];
    await wait(10 * MIN);
    const n = server.log.filter((x) => /^(map|activity)/.test(x.path)).length;
    assert.ok(n >= 10 && n <= 30, `${place}: ${n}`);
  }
  await start(); await close(); server.log = [];
  assert.deepEqual(app.told, ['Слежение на паузе, пока план скрыт']);
  await wait(5 * MIN);
  assert.equal(server.log.length, 0);
  throws(X, Y); await reopen(); await wait(10_000);
  assert.equal(app.counts.open, 1);
  assert.equal(app.told.length, 1, 'what came during a break is a question without a message');
  await hide(true); server.log = []; await wait(5 * MIN);
  assert.equal(server.log.length, 0);
});

test('the words follow what the watching has seen: no «?» after half an hour of it, «?» ten minutes after it stops', async () => {
  await start(); await wait(30 * MIN);
  assert.deepEqual([app.counts.unchecked, app.counts.asOf], [false, 0]);
  await go('sky');
  assert.match(state(), /^● Слежу · /);
  assert.match(text(), /Плану ничего не мешает/);
  await press('watch');
  assert.match(state(), /^Слежение остановлено в \d\d:\d\d$/);
  await go(null); await wait(13 * MIN);
  assert.equal(app.counts.unchecked, true);
});

test('another plan, no lines left: the watching ends and says so; an edit doesn\'t end it', async () => {
  await start();
  await draw([tri(A, B, C), { type: 'polyline', color: '#a24ac3', latLngs: [at(0, 0), at(200, 700)] }]); await wait(3000);
  await go('sky'); assert.match(state(), /^● Слежу/);
  await go(null); app.told = [];
  await draw([]); await wait(2000);
  assert.deepEqual(app.told, ['Слежение остановлено: в плане не осталось линков']);
  await start();
  const { name } = app.plans.active();
  await openPlan([tri(A, B, X)]); await wait(1000);
  assert.deepEqual(app.told, [`Слежение за планом «${name}» остановлено`]);
  await go('sky');
  assert.doesNotMatch(state(), /Слеж/);
});

test('a refusal of COMM or of the map: the pause is said at «Небо», and at another place once when it is long', async () => {
  await start({ place: 'sky' });
  server.fail = (path) => path === 'activity' && 429; await wait(MIN);
  assert.match(state(), /^Пауза: лимит запросов\. Продолжу через \d+ с$/);
  server.fail = () => 'network'; await go(null); await wait(4 * MIN);
  assert.equal(app.told.filter((x) => /^Слежение: пауза: нет связи/.test(x)).length, 1, app.told.join('; '));
});

test('К2: names and nicknames stay text in the questions, the losses, the feed and the message', async () => {
  const evil = '<img src=x onerror=alert(1)>"\'', E = portal('E', 500, -200, 'enl', evil), F = portal('F', 450, 300, 'enl', evil), G = portal('G', 700, -200, 'enl', evil);
  await start({ portals: [E, F, G], place: 'sky' });
  throws(E, F); happens('capture', 'enl', [G]); await until(() => /sky-q/.test(html()), 130);
  await press('fold');
  assert.match(html(), /&lt;img src=x/);
  assert.doesNotMatch(html(), /<img/);
});
