// The watching in the app itself: draw-crosses.js with sky-live.js over the transport, the player at one place or another.
// See fixtures/sky-app.js
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { account, answerHour, app, blind, close, comm, escapable, event, forgetMe, draw, go, happens, hide, hour, html, leave, maps, openPlan, pick, press, reload, reopen, screen, server, sound, state, stopWatching, tell, text, view, wait, whoami } from './fixtures/sky-app.js';
import { linkKey } from '../src/game/link-rules.js';
import { planMarks } from '../src/state/plan-marks.js';

const MIN = 60_000, at = (x, y) => ({ lat: +(55.75 + y / 111_320).toFixed(6), lng: +(37.6 + x / 62_660).toFixed(6) });
const portal = (id, x, y, faction = 'res', name = id) => ({ id, name, ...at(x, y), faction, level: 8, resoCount: 8 });
const A = portal('A', 0, 0), B = portal('B', 1000, 0), C = portal('C', 500, 900), X = portal('X', 500, -300, 'enl', 'Почта'), Y = portal('Y', 480, 400, 'enl', 'Гидрант'), Z = portal('Z', 200, 700, 'enl', 'Склад');
const link = (a, b, faction = 'enl') => ({ id: a.id + b.id, a, b, faction }), tri = (...ps) => ({ type: 'polygon', color: '#a24ac3', latLngs: ps.map(({ lat, lng }) => ({ lat, lng })) });
const asks = (path, from = 0) => server.log.slice(from).filter((x) => x.path.startsWith(path)).length;
const throws = (a, b, faction = 'enl', who) => { server.world.links.push(link(a, b, faction)); happens('link_create', faction, [a, b], { who }); };
const until = async (ok, most = 70) => { for (let i = 0; i < most && !ok(); i++) await wait(1000); };
const drops = (a, b, faction = 'enl', { silent = false, who } = {}) => { server.world.links = server.world.links.filter((l) => linkKey(l.a, l.b) !== linkKey(a, b)); if (!silent) happens('link_destroy', faction, [a, b], { who }); };
async function start({ links = [], portals = [], shapes = [tri(A, B, C)], place = null, on = true, most = {} } = {}) {
  await stopWatching();
  Object.assign(server, { world: { portals: [A, B, C, X, Y, Z, ...portals].map((p) => ({ ...p })), links, fields: [] }, most, me: true, fail: null, feed: [] });
  await leave(); await wait(3 * MIN);
  await whoami(); await screen(null); await openPlan(shapes); planMarks.forget(app.plans.active().id);
  await go('sky'); await wait(3000); await until(() => !/^Проверяю|^Пауза/.test(state()), 600);
  if (on) { await press('watch'); await wait(1000); }
  await go(place); await wait(1000);
  app.told = []; app.said = {}; app.moves = []; server.log = [];
}
beforeEach(() => { account(null); return hide(false); });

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
  assert.match(text(), /Новое: 1 \| \d\d:\d\d Линк Почта – Гидрант пересёк план: 1 линк \| План снесёт «Почта» \| Агент: Кто-то/);
  assert.deepEqual(app.moves, [], 'the map stays');
  await press('trace', 1); assert.equal(app.moves.length, 1, '«Показать» shows the place at the first press'); assert.match(html(), /sky-q on/);
  await press('trace', 1); assert.doesNotMatch(html(), /sky-q on/); await press('trace', 1);
  await wait(11_000);
  assert.match(html(), /sky-q on"/, 'new no more');
  app.told = [];
  throws(X, Z); await wait(MIN + 3000);
  assert.deepEqual([app.told, app.counts.open], [[], 2]);
});

test('a portal far off the map is told of by the name COMM has for it, with no card asked for', async () => {
  const W = portal('W', 480, 9000, 'enl', 'Маяк');
  await start({ portals: [{ ...W, name: '' }] });
  server.world.links.push({ ...link(X, W), b: { ...W, name: '' } }); happens('link_create', 'enl', [X, W]); await until(() => app.told.length);
  assert.deepEqual(app.told, ['Новая помеха: линк Почта – Маяк пересёк план']);
  assert.equal(asks('portals/W'), 0);
});

test('several at once are one message; it waits while something is dragged; what is gone by then is not told of', async () => {
  await start();
  app.busy = true;
  throws(X, Y); throws(X, Z); await wait(MIN + 3000);
  assert.deepEqual(app.told, []);
  app.busy = false; await wait(2000);
  assert.deepEqual(app.told, ['Новое в «Небе»: 2']);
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
  assert.match(text(), /Новое: 1 \| \d\d:\d\d Упал линк плана A – B \| Кинуть заново \|/);
  await press('loss');
  assert.match(html(), /sky-q on/);
  await press('seen');
  assert.equal(app.counts.open, 0);
  assert.match(text(), /Плану ничего не мешает/);
  await start({ links: [link(A, B, 'res'), link(A, C, 'res')] });
  Object.assign(server.world.portals.find((p) => p.id === 'A'), { faction: 'enl' }); server.world.links = [];
  happens('capture', 'enl', [A]); await wait(MIN + 3000);
  assert.deepEqual([app.told, app.counts.open], [['Противник захватил «A», упало линков плана: 2'], 1]);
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

test('COMM has told of no link of the other faction yet: the words are as old as the looks of the map, captures change nothing, the first such link does', async () => {
  const far = [portal('a', 0, 0), portal('b', 14_000, 0), portal('c', 7000, 12_000)];
  const many = Array.from({ length: 40 }, (_, i) => { const p = at(300 + 330 * i, 300); return { id: 's' + i, a: { id: 'p' + i, ...p }, b: { id: 'q' + i, lat: p.lat - 0.0001, lng: p.lng + 0.001 }, faction: 'res' }; });
  await start({ shapes: [tri(...far)], portals: far, links: many, most: { links: 9 }, on: false }); await blind();
  await go('sky'); await press('watch'); await wait(40 * MIN);
  happens('capture', 'enl', [portal('n', 300, 100, 'enl')]); await wait(2 * MIN);
  const N = /COMM пока не показала линков другой фракции: новые помехи ищем по карте, до (\d+) мин/.exec(text());
  assert.ok(N, text()); const age = /^● Слежу · карта: (\d+) мин назад$/.exec(state()); assert.ok(age && +age[1] > 10 && +age[1] <= +N[1], `${state()}, ${N[0]}`);
  assert.match(text(), /На \d\d:\d\d помех не было/); assert.doesNotMatch(text(), /ничего не мешает/);
  assert.match(text(), /Линки: проверены все, последний раз в \d\d:\d\d/);
  assert.equal(app.counts.unchecked, true); assert.ok(app.counts.asOf > 0);
  // the panel of the screen has read one
  await comm(event('link_create', 'enl', Date.now() - 5 * MIN, X, Y)); await wait(3000);
  assert.match(state(), /^● Слежу · (только что|\d+ с назад)$/); assert.match(text(), /Плану ничего не мешает/); assert.doesNotMatch(text(), /COMM пока|последний раз/);
  assert.deepEqual([app.counts.unchecked, app.counts.asOf], [false, 0]);
  // the device remembers it
  await reload(); await go('sky'); await wait(30 * MIN); assert.doesNotMatch(text(), /COMM пока/);
  // a small plan is gone round soon: as before, but whose word it is is said
  await start({ on: false }); await blind(); await go('sky'); await press('watch'); await wait(10 * MIN);
  assert.match(state(), /^● Слежу · карта: /); assert.match(text(), /Плану ничего не мешает/); assert.match(text(), /ищем по карте, до [2-5] мин/);
  assert.equal(app.counts.unchecked, false);
});

test('more events than can be read: the plan isn\'t told to be clear till the map has gone round it', async () => {
  await start({ place: 'sky' }); await wait(3 * MIN); assert.match(text(), /ничего не мешает/);
  let said = 0; for (let i = 0; i < 3 * 60; i++) { for (let k = 0; k < 7; k++) happens('capture', 'enl', [Z]); await wait(1000); if (/Часть событий COMM не прочитали: ищем пропущенное по карте, до \d+ мин/.test(text())) { said++; assert.doesNotMatch(text(), /ничего не мешает/); assert.match(state(), /проверено не всё$/); assert.equal(app.counts.unchecked, true); } }
  assert.ok(said > 20, `${said}`);
  await wait(8 * MIN); assert.doesNotMatch(text(), /не прочитали/); assert.match(text(), /ничего не мешает/); assert.equal(app.counts.unchecked, false);
});

test('another account: the watching ends, the feed and what it knew are cleared', async () => {
  for (const late of [false, true]) {
    await start({ links: [link(A, C, 'res')] }); throws(X, Y); happens('capture', 'enl', [portal('n', 300, 100, 'enl')]); await until(() => app.told.length); await wait(MIN);
    await go('sky'); assert.match(text(), /К сведению \| \d\d:\d\d Противник рядом/); await go(null);
    // the page is loaded anew under it; who the player is it may learn later
    account({ id: 'foe', faction: 'green' }); const told = []; if (late) await reload(); else { await whoami(); told.push(...app.told); await reload(); }
    if (late) { forgetMe(); await reload(); await wait(3000); server.log = []; await wait(2 * MIN); await whoami(); }
    await wait(2 * MIN); told.push(...app.told); assert.equal(told.filter((x) => x === 'Слежение остановлено: вы вошли под другим аккаунтом').length, 1, told.join()); await go('sky');
    assert.doesNotMatch(text(), /Противник рядом|\d\d:\d\d (Линк|Упал)/); assert.doesNotMatch(state(), /^● Слежу/);
    server.log = []; await go(null); await wait(3 * MIN); assert.equal(asks('activity'), 0, 'nothing is asked for');
    assert.equal(sessionStorage.getItem('nitc.sky.watch'), null);
    // what stood for the other faction hasn't fallen
    await go('sky'); await press('watch'); await wait(5 * MIN); assert.doesNotMatch(text(), /Упал|упало/); await press('watch');
    account(null); await whoami();
  }
  // the feed of a watching stopped before, too
  await start(); happens('capture', 'enl', [portal('n', 300, 100, 'enl')]); await wait(MIN + 5000); await go('sky'); await press('watch'); assert.match(text(), /Противник рядом/);
  account({ id: 'foe', faction: 'green' }); await whoami(); await press('watch'); assert.doesNotMatch(text(), /Противник рядом/); await press('watch');
  account(null); await whoami();
});
test('loaded anew before the page knows who the player is: it waits for that, and goes on without after ten seconds', async () => {
  for (const known of [true, false]) {
    await start(); forgetMe(); await reload(); await wait(4000); assert.equal(asks('activity'), 0); server.log = [];
    if (known) { await whoami(); await wait(2000); } else await wait(8000);
    assert.ok(asks('activity') > 0, String(known)); await whoami();
    await go('sky'); assert.match(state(), /^● Слежу/);
  }
});

test('the server doesn\'t let in: the words of the rest of the app, once, and no asking', async () => {
  for (const [status, words] of [[403, 'Слежение остановлено: сервер отклонил запрос'], [451, 'Слежение остановлено: примите условия Netgress']]) {
    await start(); server.fail = (path) => path === 'activity' && status; await wait(2 * MIN);
    assert.deepEqual(app.told, [words]);
    server.log = []; await wait(10 * MIN); assert.equal(asks('activity'), 0); server.fail = null;
    await go('sky'); assert.equal(state(), words); await press('watch'); await wait(2000); assert.match(state(), /^● Слежу/);
  }
});

test('the connection is back: it is asked at once, not in five minutes', async () => {
  await start(); server.fail = () => 'network'; await wait(9 * MIN); server.fail = null; server.log = [];
  await wait(5000); assert.equal(asks('activity'), 0);
  await tell('online', {}); await wait(2000); assert.ok(asks('activity') > 0);
});

test('the plan goes on under another id: so does the watching, with its questions and its feed', async () => {
  await start(); throws(X, Y); happens('capture', 'enl', [portal('n', 300, 100, 'enl')]); await until(() => app.told.length); await wait(MIN);
  const from = app.plans.active().id; app.told = [];
  // another tab has deleted it, this one has changes of its own
  const real = localStorage.getItem('nitc.plan.' + from); assert.ok(real);
  const { shapes } = app.plans.active(); localStorage.removeItem('nitc.plan.' + from);
  await draw([...shapes, { type: 'polyline', color: '#a24ac3', latLngs: [at(0, 0), at(200, 700)] }]); await tell('storage', { key: 'nitc.plan.' + from, newValue: null, oldValue: real });
  assert.notEqual(app.plans.active().id, from, 'it has parted');
  await go('sky'); assert.match(state(), /^● Слежу/); assert.match(text(), /Линк Почта/); assert.match(text(), /Противник рядом/);
  assert.equal(app.told.filter((x) => /Слежение/.test(x)).length, 0, app.told.join());
});

test('a question that comes while a message is on screen is told of with it', async () => {
  await start(); await wait(11 * MIN); throws(X, Y); await until(() => app.told.length); assert.equal(app.told.length, 1);
  const b = at(-500, -1000), t = at(1500, 1500); server.world.links.push(link(X, Z)); await screen({ w: b.lng, s: b.lat, e: t.lng, n: t.lat }); await wait(1000);
  assert.equal(app.told.at(-1), 'Новое в «Небе»: 2');
});

test('a link the map has shown before COMM: the message waits for the names of its ends, no longer than eight seconds', async () => {
  for (const named of [true, false]) {
    await start(); server.nameless = true; if (!named) server.fail = (path) => path.startsWith('portals/') && 500;
    const rang = sound.rung; server.log = [];
    // portals no load and no key has told of
    const P = portal('P' + named, 500, -6000, 'enl', 'Почта'), Q = portal('Q' + named, 480, 6000, 'enl', 'Гидрант'); server.world.portals.push(P, Q); server.world.links.push(link(P, Q)); await until(() => sound.rung > rang, 200); assert.ok(sound.rung > rang);
    if (!named) { assert.deepEqual(app.told, []); await wait(6000); assert.deepEqual(app.told, []); }
    await wait(3000);
    assert.equal(app.told.length, 1, app.told.join()); assert.match(app.told[0], named ? /^Новая помеха: линк Почта – Гидрант пересёк план$/ : /[Бб]ез имени/);
    assert.equal(sound.rung, rang + 1); assert.equal(server.log.filter((x) => x.path.startsWith('portals/')).length, 2);
    server.nameless = false; server.fail = null;
  }
});
test('«Небо» opened by its own button while a message is on screen opens at the question told of', async () => {
  const E = portal('E', 500, -200, 'enl', 'Старый'), F = portal('F', 450, 300, 'enl', 'Знакомый');
  await start({ portals: [E, F], links: [link(E, F)] }); throws(X, Y); await until(() => app.told.length); assert.equal(app.told.length, 1);
  await go('sky'); assert.match(html(), /sky-q on[ "][^>]*><button[^>]*>[^<]*Почта/); assert.equal(app.said.sky, null); await go(null);
  // the message has gone: as ever
  drops(X, Y); await wait(3 * MIN); app.told = []; throws(X, Y); await until(() => app.told.length); assert.equal(app.told.length, 1);
  await wait(20_000); await go('sky'); assert.match(text(), /Почта/); assert.doesNotMatch(html(), /sky-q on/);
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
  server.fail = (path) => path === 'activity' && 429; await until(() => /^Пауза/.test(state()));
  assert.match(state(), /^Пауза: лимит запросов\. Продолжу через \d+ с$/);
  server.fail = () => 'network'; await go(null); await wait(4 * MIN);
  assert.equal(app.told.filter((x) => /^Слежение на паузе: нет связи/.test(x)).length, 1, app.told.join('; '));
});

test('К2: names and nicknames stay text in the questions, the losses, the feed and the message', async () => {
  const evil = '<img src=x onerror=alert(1)>"\'', E = portal('E', 500, -200, 'enl', evil), F = portal('F', 450, 300, 'enl', evil), G = portal('G', 700, -200, 'enl', evil);
  await start({ portals: [E, F, G], place: 'sky' });
  throws(E, F); happens('capture', 'enl', [G]); await until(() => /sky-q/.test(html()), 130);
  assert.match(html(), /&lt;img src=x/);
  assert.doesNotMatch(html(), /<img/);
});

test('the sound: once for one trouble, once for five at once, not oftener than in ten seconds; none for the first look, the advice, the player\'s own', async () => {
  const many = Array.from({ length: 5 }, (_, i) => [portal('n' + i, 520 + i * 40, -200, 'enl'), portal('s' + i, 520 + i * 40, 60, 'enl')]);
  await start({ links: [link(X, Y)], portals: many.flat() }); sound.rung = 0;
  assert.deepEqual([app.counts.open, app.counts.links], [0, 1]);
  await wait(3 * MIN);
  assert.equal(sound.rung, 0, 'what was there before');
  for (const [a, b] of many) throws(a, b);
  await until(() => app.told.length); await wait(5000);
  assert.deepEqual([sound.rung, app.told], [1, ['Новое в «Небе»: 5']]);
  throws(X, Z, 'enl', 'me'); await wait(MIN);
  assert.equal(sound.rung, 1, 'the player\'s own doing');
  await go('sky'); await press('ok'); await wait(MIN);
  assert.equal(sound.rung, 1);
  await press('sound');
  assert.equal(sound.rung, 1, 'switched off');
  drops(X, Z); drops(X, Y); await wait(MIN); throws(X, Y); await wait(MIN);
  assert.deepEqual([sound.rung, app.counts.open], [1, 6]);
  await press('sound');
  assert.equal(sound.rung, 2, 'switched on it is heard');
});

test('Т2: after an hour of work a question with a sound; no answer in a minute stops it, the window stays; «Продолжить» gives another hour', async () => {
  await start(); sound.rung = 0;
  await wait(30 * MIN); await hide(true); await wait(20 * MIN); await hide(false); await wait(29 * MIN);
  assert.equal(hour(), null, 'the pause doesn\'t count');
  await until(hour, 120);
  assert.deepEqual([hour().slice(0, 1), hour().slice(2), sound.rung], [['Слежение работает уже час'], ['Продолжить', 'Остановить'], 1]);
  assert.match(hour()[1], /^Остановится через (60|59) с$/);
  assert.equal(escapable(), false, 'the count is going');
  await answerHour('Продолжить');
  assert.equal(hour(), null);
  await wait(59 * MIN); assert.equal(hour(), null);
  await until(hour, 120); await wait(62_000);
  assert.match(hour()[0], /^Слежение остановлено в \d\d:\d\d$/);
  assert.equal(escapable(), true);
  assert.deepEqual(hour().slice(1), ['Чтобы не тратить запросы впустую', 'Продолжить', 'Закрыть']);
  server.log = []; await wait(10 * MIN);
  assert.equal(server.log.length, 0);
  assert.ok(hour(), 'the notice stays');
  await answerHour('Продолжить'); await wait(MIN);
  assert.equal(hour(), null);
  assert.ok(asks('activity') > 0, 'it goes on');
  await until(hour, 3700); await answerHour('Остановить');
  assert.equal(hour(), null);
  await go('sky');
  assert.match(state(), /^Слежение остановлено в/);
});

test('Т5: loaded anew it goes on with the feed, the questions\' times and the rest of the hour, silent about what was; a copy of the tab doesn\'t', async () => {
  await start();
  throws(X, Y); happens('capture', 'enl', [Z]); await until(() => app.told.length);
  await wait(40 * MIN); app.told = []; sound.rung = 0;
  await go('sky'); const was = text().match(/\d\d:\d\d (Линк|Противник)[^|]*/g);
  assert.equal(was.length, 2, text());
  await go(null);
  await reload(); await wait(5000);
  await go('sky');
  assert.deepEqual(text().match(/\d\d:\d\d (Линк|Противник)[^|]*/g), was);
  assert.equal(state(), '● Слежу. Звук включится после касания');
  assert.deepEqual([app.told, sound.rung, app.counts.open], [[], 0, 1]);
  await go(null); await wait(18 * MIN); assert.equal(hour(), null);
  await until(hour, 240); assert.ok(hour(), 'the rest of the hour');
  await answerHour('Продолжить');
  // another trouble after it: told of
  throws(X, Z); await until(() => app.told.length, 100);
  assert.equal(app.told.length, 1);
  // a copy has the storage of a page that hasn't left
  await reload(() => {}); await go('sky');
  assert.match(state(), /^Слежение уже идёт в другой вкладке/);
  server.log = []; await go(null); await wait(3 * MIN);
  assert.equal(asks('activity'), 0);
  // a page closed for two hours
  await start(); await reload(undefined, 120 * MIN); await go('sky');
  assert.match(state(), /^Слежение остановлено в \d\d:\d\d$/);
});
test('Т5: a link of the plan falls, a portal is taken seconds before the page is loaded anew: a message and a sound after it, with the time', async () => {
  for (const [does, said, line] of [[() => drops(A, B, 'res', { who: 'f1' }), 'Упал линк плана A – B', /\d\d:\d\d Упал линк плана A – B/],
    [() => { Object.assign(server.world.portals.find((p) => p.id === 'A'), { faction: 'enl' }); server.world.links = []; happens('capture', 'enl', [A], { who: 'f1' }); }, 'Противник захватил «A», упало линков плана: 2', /\d\d:\d\d Противник захватил «A», упало линков плана: 2/]]) {
    await start({ links: [link(A, B, 'res'), link(A, C, 'res')] }); await wait(4 * MIN); sound.rung = 0;
    does(); if (app.told.length) throw new Error('too soon');
    await reload(); await tell('click'); await wait(2 * MIN);
    assert.deepEqual([app.told.filter((x) => !/^Слежение работает/.test(x)), app.counts.open], [[said], 1]); assert.equal(sound.rung, 1);
    await go('sky'); assert.match(text(), line);
  }
});
test('on a phone what came under COMM is told of once COMM is closed, if it is a question still; on a computer at once', async () => {
  try {
    view.phone = view.comm = true;
    await start({ place: null }); sound.rung = 0; throws(X, Y); await wait(MIN + 5000);
    assert.deepEqual([app.told, app.counts.open, sound.rung], [[], 1, 1], 'the sound doesn\'t wait');
    await wait(2 * MIN); view.comm = false; await wait(1000);
    assert.deepEqual(app.told, ['Новая помеха: линк Почта – Гидрант пересёк план']); await wait(30_000); assert.equal(app.told.length, 1);
    view.comm = true; await start({ place: null }); throws(X, Y); await wait(MIN + 5000); drops(X, Y); await wait(MIN + 5000); view.comm = false; await wait(5000);
    assert.deepEqual(app.told, [], 'it is gone by then');
    view.comm = true; view.phone = false; await start({ place: null }); throws(X, Y); await until(() => app.told.length); assert.equal(app.told.length, 1);
  } finally { view.phone = view.comm = false; }
});
const taken = (id, faction, { silent = false, kind = 'capture' } = {}) => { Object.assign(server.world.portals.find((p) => p.id === id), { faction }); server.world.links = server.world.links.filter((l) => ![l.a.id, l.b.id].includes(id)); if (!silent) happens(kind, 'enl', [portal(id, ...{ A: [0, 0], B: [1000, 0], C: [500, 900] }[id])], { who: 'f1' }); };
test('a link that waits to be told of has joined the question of its portal by then: it is the portal that is told of, once', async () => {
  try {
    view.phone = view.comm = true;
    await start({ links: [link(A, B, 'res'), link(A, C, 'res')] }); drops(A, B, 'res', { who: 'f1' }); await wait(MIN + 5000); assert.equal(app.counts.open, 1);
    taken('A', 'enl'); await wait(MIN + 5000); assert.deepEqual([app.told, app.counts.open], [[], 1]);
    view.comm = false; await wait(1000); assert.deepEqual(app.told, ['Противник захватил «A», упало линков плана: 2']);
    await wait(30_000); assert.equal(app.told.length, 1);
    await go('sky'); assert.match(text(), /Новое: 1 \| \d\d:\d\d Противник захватил «A»/);
  } finally { view.phone = view.comm = false; }
});
test('several links of one portal gone by the map, COMM not read yet: the words wait for it, no longer than eight seconds; the sound doesn\'t', async () => {
  let waited = 0, cut = 0;
  for (const [i, late] of [0, 3000, ...Array(10).fill(null)].entries()) {
    await start({ links: [link(A, B, 'res'), link(A, C, 'res')] }); await wait(4 * MIN + i * 7000); app.told = []; sound.rung = 0;
    // null: it is no capture, both are taken down and COMM never tells
    if (late == null) { drops(A, B, 'res', { silent: true }); drops(A, C, 'res', { silent: true }); } else { taken('A', 'enl', { silent: true }); server.commLate = late; happens('capture', 'enl', [A], { who: 'f1' }); }
    let rang = 0, said = 0; for (let k = 0; k < 150 && !said; k++) { await wait(1000); if (k === 0 || k === 35) await screen({ s: A.lat - 0.02, n: C.lat + 0.02, w: A.lng - 0.03, e: B.lng + 0.03 }, 13); if (sound.rung) rang ||= Date.now(); if (app.told.length) said = Date.now(); }
    assert.ok(said - rang <= 9000, `${late}: ${said - rang}`); assert.equal(app.told.length, 1);
    if (app.told[0].startsWith('Новое')) {
      const read = server.log.find((x) => x.path.startsWith('activity') && x.at >= rang)?.at;
      if (read && read < said) { cut++; assert.ok(said - read <= 2000, `COMM has been read, and has no word of it: ${said - read}`); } else { waited++; assert.ok(said - rang >= 7000, `${late}: said at once`); }
    }
    server.commLate = 0; await screen(null);
  }
  assert.ok(waited && cut, `${waited} ${cut}`);
});
test('a loss of portals without names waits for them, no longer than eight seconds', async () => {
  for (const come of [true, false]) {
    // portals nobody has read yet
    const y = come ? 3000 : 6000, [P, Q, R] = [portal('P' + y, 0, y, 'res', ''), portal('Q' + y, 1000, y, 'res', ''), portal('R' + y, 500, y + 900, 'res', '')], box = { s: P.lat - 0.02, n: R.lat + 0.02, w: P.lng - 0.03, e: Q.lng + 0.03 };
    server.nameless = true; await start({ shapes: [tri(P, Q, R)], portals: [P, Q, R], links: [link(P, Q, 'res')] }); await wait(2 * MIN); app.told = []; sound.rung = 0; drops(P, Q, 'res', { who: 'f1' }); await until(() => app.counts.open); assert.deepEqual([app.counts.open, app.told], [1, []], `${come}`);
    await wait(3000); assert.deepEqual(app.told, []);
    if (come) { server.nameless = false; for (const p of server.world.portals) p.name = p.id[0]; await screen(box); }
    await wait(come ? 2000 : 7000); assert.deepEqual(app.told, [come ? 'Упал линк плана P – Q' : 'Упал линк плана без имени – без имени']);
    server.nameless = false; await screen(null);
  }
});
test('Т5: what stood when the page left is kept: a link that fell just before, untold by COMM, is told of after it', async () => {
  await start({ links: [link(A, B, 'res'), link(A, C, 'res')] }); await wait(4 * MIN); drops(A, B, 'res', { silent: true });
  await reload(); await wait(5 * MIN); assert.deepEqual([app.told.filter((x) => !/^Слежение работает/.test(x)), app.counts.open], [['Упал линк плана A – B'], 1]);
});
test('COMM falls silent about the other faction: the words go back to the map\'s, till COMM tells of a newer link', async () => {
  await start({ place: 'sky' }); await comm(event('link_create', 'enl', Date.now(), X, Z)); await wait(12 * MIN);
  assert.match(state(), /^● Слежу · (только что|\d+ с назад)$/); assert.doesNotMatch(text(), /COMM пока/);
  server.world.links.push(link(X, Y)); await until(() => app.counts.open, 300); assert.equal(app.counts.open, 1);
  assert.match(state(), /^● Слежу · (только что|\d+ с назад)$/); await wait(7 * MIN);
  assert.match(state(), /^● Слежу · карта: /); assert.match(text(), /COMM пока не показала линков другой фракции/);
  await comm(event('link_create', 'enl', Date.now() - 40 * MIN, X, Z)); await wait(3000); assert.match(state(), /карта: /, 'an old one proves nothing');
  await comm(event('link_create', 'enl', Date.now(), X, Z)); await wait(3000); assert.match(state(), /^● Слежу · (только что|\d+ с назад)$/);
});
test('Т5: loaded anew at «Рисунок» and never at another place: the marks are taken all the same; stopped by hand it doesn\'t go on', async () => {
  await start();
  await reload(); await wait(3000);
  const id = app.plans.active().id, key = linkKey(A, C), marked = () => JSON.stringify([...planMarks.get(id) ?? []]).includes(key);
  throws(A, C, 'res'); await until(marked, 100);
  assert.ok(marked());
  await go('sky'); await press('watch'); await reload(); await go('sky');
  assert.match(state(), /^Проверено в/);
});

test('a line of what COMM has named goes as soon as any load shows it, the screen\'s too', async () => {
  await start({ place: 'sky' });
  happens('link_create', 'enl', [X, Y]); await until(() => /COMM сообщает/.test(html()), 100);
  server.world.links.push(link(X, Y));
  const b = at(-500, -1000), t = at(1500, 1500);
  await screen({ w: b.lng, s: b.lat, e: t.lng, n: t.lat });
  assert.doesNotMatch(html(), /COMM сообщает/);
  assert.equal(app.counts.open, 1);
});

test('a plan too large for one answer: while it is watched it is known as of now, and «Небо» opened anew asks for nothing more', async () => {
  const far = [portal('a', 0, 0), portal('b', 14_000, 0), portal('c', 7000, 12_000)], links = Array.from({ length: 40 }, (_, i) => { const p = at(300 + 330 * i, 300); return { id: 's' + i, a: { id: 'p' + i, ...p }, b: { id: 'q' + i, lat: p.lat - 0.0001, lng: p.lng + 0.001 }, faction: 'res' }; });
  await start({ shapes: [tri(...far)], portals: far, links, most: { links: 9 } });
  await comm(event('link_create', 'enl', Date.now() - 60 * MIN, X, Y)); // COMM does tell of the other faction's links
  await wait(14 * MIN);
  assert.deepEqual([app.counts.unchecked, app.counts.asOf], [false, 0]);
  const asked = maps(); await go('sky'); await wait(2000);
  assert.ok(maps() - asked <= 1, `${maps() - asked}`);
  assert.match(state(), /^● Слежу/);
  assert.match(text(), /Плану ничего не мешает/);
  // the watching over, all of it is as old as it was seen
  await press('watch'); await go(null); await wait(2000);
  assert.equal(app.counts.unchecked, true);
});

test('the message goes when «Небо» is opened by hand; another plan ends the watching at once', async () => {
  await start(); throws(X, Y); await until(() => app.told.length);
  await go('sky');
  assert.equal(app.said.sky, null);
  await go(null); app.told = [];
  await openPlan([tri(A, B, X)]);
  assert.equal(app.told.length, 1);
});

test('the end of the hour once read of doesn\'t come back', async () => {
  await start(); await until(() => hour()?.[0].startsWith('Слежение остановлено'), 3800);
  await answerHour('Закрыть'); await wait(5000);
  assert.equal(hour(), null);
});

test('without a connection for long it is said once at another place, not every second', async () => {
  await start(); await wait(11 * MIN); app.told = [];
  server.fail = () => 'network'; await wait(19 * MIN);
  assert.equal(app.told.length, 1, app.told.join('; '));
  assert.match(app.told[0], /^Слежение на паузе: нет связи\. Повторю через/);
  await go('sky');
  assert.match(state(), /^Пауза: нет связи\. Повторю через/);
  // the server is back, however long it took
  server.fail = null; await wait(6 * MIN); assert.match(state(), /^● Слежу/);
});

test('what came is on top with its time, apart from what was there before; «Отметить все понятными» is of what came', async () => {
  await start({ links: [link(X, Y), link(Z, Y)], place: 'sky' });
  throws(X, Z); await until(() => /\d\d:\d\d (Линк|Через)/.test(text()), 100);
  const n = app.counts.open;
  assert.deepEqual([n, app.counts.links], [1, 3]);
  assert.match(text(), /Новое: 1 \| \d\d:\d\d Линк Почта – [^|]* \|.*План пересекают 3 линка/, 'what is new on top, then all there is');
  assert.doesNotMatch(text(), /Отметить все/);
  throws(X, portal('U', 560, 60, 'enl')); await until(() => app.counts.open === 2, 200);
  assert.match(text(), /Отметить все понятными \(2\)/);
});

test('seven links of the plan fall at once: one question of all of them, their names are text', async () => {
  const ring = Array.from({ length: 8 }, (_, i) => portal('r' + i, i * 200, (i % 2) * 400, 'res', '<b>r</b>' + i)), line = { type: 'polyline', color: '#a24ac3', latLngs: ring.map(({ lat, lng }) => ({ lat, lng })) };
  await start({ shapes: [line], portals: ring, links: ring.slice(1).map((p, i) => link(ring[i], p, 'res')) });
  for (let i = 1; i < 8; i++) drops(ring[i - 1], ring[i], 'res', { who: 'agent' + i });
  await until(() => app.told.length, 100);
  assert.deepEqual([app.told, app.counts.open], [['Новое в «Небе»: 7'], 7]);
  await go('sky');
  assert.match(text(), /Новое: 7 \| \d\d:\d\d Упало линков плана: 7 \| Они снова в шагах плана/);
  await press('fold');
  assert.match(html(), /&lt;b&gt;r&lt;\/b&gt;0 – /);
  assert.doesNotMatch(html(), /<b>r/);
  await press('seen');
  assert.equal(app.counts.open, 0);
});
test('a loss with a name that looks like a tag', async () => {
  const evil = portal('ev', 300, 300, 'res', '<i>x</i>');
  await start({ shapes: [tri(A, B, evil)], portals: [evil], links: [link(A, evil, 'res')], place: 'sky' });
  drops(A, evil, 'res'); await until(() => /Упал линк/.test(html()), 100);
  assert.match(html(), /&lt;i&gt;x/);
  assert.doesNotMatch(html(), /<i>x/);
});
test('a link of the plan gone with no word of COMM is lost after the second look', async () => {
  await start({ links: [link(A, B, 'res')] });
  drops(A, B, 'res', { silent: true }); await until(() => app.told.length, 300);
  assert.deepEqual(app.told, ['Упал линк плана A – B']);
});

test('a link of the player\'s own that is kept: news of it, of the virus for another and of the plan answered elsewhere are silent and open nothing; thrown anew it is a question', async () => {
  const S = portal('S', 450, -250, 'res'), T = portal('T', 520, 350, 'res'), K = portal('K', 640, -260, 'res'), ts = linkKey(T, S), tk = linkKey(T, K), t = ts.split('|').find((k) => tk.includes(k));
  await start({ portals: [S, T, K], links: [link(T, S, 'res'), link(T, K, 'res')], place: 'sky' });
  assert.deepEqual([app.counts.open, app.counts.links], [0, 2]);
  await go('ground'); await pick(ts, '', true); await go(null); app.told = []; sound.rung = 0;
  const quiet = async (open, what) => { await wait(3 * MIN); assert.deepEqual([app.told, sound.rung, app.counts.open], [[], 0, open], what); };
  await quiet(0, 'kept');
  happens('link_create', 'res', [T, S], { who: 'friend' }); await quiet(0, 'when it was thrown');
  await screen(null); await quiet(0, 'the map again');
  // in another tab: a virus for the other link; the kept one goes with it. Then it is taken back
  const { route } = app.plans.active(), h = { id: tk, ends: [T, K] };
  const answer = async (to) => { app.plans.setRoute(to, { shapes: app.plans.active().shapes }); await draw(app.plans.active().shapes); };
  await go('ground'); await pick(tk, t, true); await draw(app.plans.active().shapes); await go(null); app.told = []; await quiet(0, 'the virus is picked');
  await reload(); await quiet(0, 'loaded anew');
  await answer(route); await quiet(0, `taken back ${h.id}`);
  // it falls: a line, no question; and is thrown again by somebody
  drops(T, S, 'res'); await quiet(0, 'fallen');
  await tell('click', {}); // touched, the page may sound again
  throws(T, S, 'res', 'friend'); await until(() => app.told.length, 100); await wait(2000);
  assert.deepEqual([app.told.length, app.counts.open, sound.rung], [1, 1, 1]);
});

test('a loss opened from its message: «Показать» shows the place at the first press, the second puts it out', async () => {
  await start({ links: [link(A, B, 'res')] });
  drops(A, B, 'res'); await until(() => app.told.length);
  app.said.sky.button.onClick(); await wait(1000);
  assert.match(html(), /sky-q on/); assert.deepEqual(app.moves, []);
  await press('loss'); assert.equal(app.moves.length, 1); assert.match(html(), /sky-q on/);
  await press('loss'); assert.equal(app.moves.length, 1); assert.doesNotMatch(html(), /sky-q on/);
});
