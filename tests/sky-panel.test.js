// «Небо» as it is shown: the same things in the way as at «Шаги», with the same portals; nothing is decided there; its words. And what is decided at «Шаги»
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
  'export const load = (url, ctx, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx));'));
// a page with nothing in it but what is written there; what is pressed is found in the text
const el = () => { const it = { style: { setProperty() {} }, dataset: {}, innerHTML: '', hidden: false, kids: [], on: {}, scrollTop: 0, childElementCount: 0, children: [],
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, append: (...k) => it.kids.push(...k), prepend() {}, remove() {}, insertBefore() {}, contains: () => false, focus() {}, blur() {},
  addEventListener: (type, fn) => { it.on[type] = fn; }, removeEventListener() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [], getElementsByTagName: () => [], content: { children: [] } }; it.firstChild = null; return it; };
let phone = false;
Object.assign(globalThis, {
  window: globalThis, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {},
  requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
  matchMedia: () => ({ get matches() { return phone; }, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { documentElement: el(), body: el(), head: el(), activeElement: null, hidden: false, createElement: el, createElementNS: el, createTextNode: el, addEventListener() {}, querySelector: () => null, getElementById: () => null },
});
const L = (await import('leaflet')).default;
L.LayerGroup.include({ addTo() { return this; }, addLayer(l) { this._layers[L.stamp(l)] = l; return this; } });
const { createSky } = await import('../src/plugins/sky-panel.js');
const { createGround } = await import('../src/plugins/plan-ground.js');
const { createAsk, createSkyMarks, plainOf } = await import('../src/plugins/sky-ask.js');
const { tollText } = await import('../src/plugins/plan-raze.js');
const { planProblems } = await import('../src/plugins/plan-problems.js');
const { planSteps } = await import('../src/plugins/plan-steps.js');
const { goRound } = await import('../src/plugins/plan-ways.js');
const { priceFor } = await import('../src/plugins/plan-prices.js');
const { checkedText, groupsOf, inWayText, lostOf, placeNote, stateText, sumOf, sureText, titleText, toDoText } = await import('../src/plugins/sky-words.js');
const { restText } = await import('../src/plugins/draw-strip.js');
const { coordKey, linkKey } = await import('../src/game/link-rules.js');
const { randomWar, rng, withStray } = await import('./fixtures/random-plans.js');
const { portalAt } = await import('./fixtures/districts.js');
const { createStorage } = await import('./fixtures/storage.js');
const { createBus } = await import('./fixtures/tabs.js');

const FULL = { state: 'full', at: Date.UTC(2026, 11, 25, 10, 55), wait: 0, missing: [], fresh: true, seen: 5, of: 5 };
const all = (it) => [it.innerHTML, ...it.kids.map(all)].join('');
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/data-([a-z]+)="([^"]*)"/g)].map(([, k, v]) => [k, v.replaceAll('&quot;', '"').replaceAll('&amp;', '&')]));

function host(input) {
  const said = [], tos = [], moves = [], routes = [], plan = { id: 'p', shapes: input.shapes, route: input.route ?? null };
  const dock = { say: (slot, what) => what && said.push(what), folded: false, setFold(on) { dock.folded = on; }, cardFits: true, fit: (p) => moves.push(p), toPortal: (p, how) => tos.push([p.key, !!how?.keep]) };
  const plans = { active: () => plan, setRoute(route, { shapes }) { routes.push(JSON.stringify([route, shapes])); } };
  const price = (what, done) => done(priceFor(input, planSteps({ ...input, advise: true }), what), 1);
  return { said, moves, tos, routes, dock, plans, price, trouble: (e) => { throw e; } };
}
// presses in the panel's own text
const presses = (box) => ({
  html: () => all(box),
  press(what, n = 0) {
    const tag = [...all(box).matchAll(/<button[^>]*data-act[^>]*>/g)].map(([t]) => t).filter((t) => what(attrs(t)))[n];
    assert.ok(tag, 'there is such a button');
    box.on.click({ target: { closest: () => ({ dataset: attrs(tag), parentElement: { children: [] } }) } });
  },
  pick: (ids, value) => box.on.change({ target: { dataset: { raze: ids }, value, blur() {} } }),
});
// nothing is watched
const OFF = { on: false, flood: false, text: () => null, news: { lost: [], feed: [], count: 0, timeOf: () => null, accept() {} } };
// before: what was there at the first look, as input: the rest is new
function sky(input, more = {}) {
  const h = host(input), ask = more.ask ?? createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) }), cards = [], drawn = [], went = [], stepsOf = (x) => planSteps({ ...x, kept: ask.kept('p'), advise: true });
  const it = createSky({ ...h, ov: {}, marks: (pts) => drawn.push(pts), ask, goTo: (place) => went.push(place), bringIn: (p) => h.moves.push(p), cardBeside: (p) => cards.push(p), onRefresh() {}, onCheck() {}, onAnswer: () => p.follow(), onWatch() {}, live: more.live ?? OFF });
  const p = { ...h, ...presses(it.el), it, ask, cards, drawn, went, now: null,
    follow(next = input) {
      p.now = stepsOf(next);
      ask.update({ id: 'p', now: p.now, data: next.data, at: 1e12 });
      it.update({ input: { ...next, advise: true }, now: p.now, status: FULL, load: {}, items: null, itemsState: 'idle', points: [], self: [], seen: true, some: true, draw() {}, ...more.show });
    } };
  if (more.before) ask.update({ id: 'p', now: stepsOf(more.before), data: more.before.data, at: 1e12 });
  p.follow();
  return p;
}
function ground(input, kept = []) {
  const h = host(input), now = planSteps({ ...input, kept, advise: true });
  const it = createGround({ ...h, map: { getZoom: () => 15, on() {} }, ov: {}, pane: 'p', goTo() {}, card() {}, cardBeside() {}, onKeys() {}, onCheck() {}, onReset() {}, foresee() {} });
  it.update({ input: { ...input, advise: true }, now, problems: planProblems({ now, data: input.data, level: 8 }), status: FULL, items: null, keysState: 'ready', stock: null, level: 8, progress: [0, 1], draw() {} });
  return { ...h, ...presses(it.el), it, now };
}
// wars with some links of the player's own across the plan
function war(seed) {
  const r = rng(seed);
  let w = randomWar(r);
  for (let i = 0; i < 4; i++) w = withStray(r, w, planSteps(w.input).throws) || w;
  return w.input;
}
const idsOf = (html, attr = 'h') => new Set([...html.matchAll(new RegExp(`data-${attr}="([^"]*)"`, 'g'))].flatMap(([, ids]) => ids.split(' ')).filter(Boolean));

test('what is in the way at «Небо» is what is at «Шаги», with the same portals, on 300 random plans', () => {
  let many = 0, fields = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const input = war(seed), now = planSteps({ ...input, advise: true }), problems = planProblems({ now, data: input.data, level: 8 }).filter((p) => p.hurdles);
    const there = new Map(problems.flatMap((p) => p.hurdles.map((h) => [h.id, p.portal?.key ?? h.advice?.key ?? '']))), plain = new Set(plainOf(now.hurdles).map((h) => h.id)), { raze, flip, others, left, links, fields: n } = sumOf(now);
    const here = [...[...raze, ...flip].flatMap((x) => x.hurdles.map((h) => [h.id, x.portal.key])), ...[...others, ...left].map((h) => [h.id, ''])];
    assert.deepEqual(here.sort(), [...there].sort(), `seed ${seed}`); // «Шаги» leave the same fields out
    assert.equal(links + n, here.length, 'each once');
    // what is left out are fields, and a link of each is told of
    for (const h of now.hurdles.filter((x) => !plain.has(x.id))) { fields++; assert.ok(h.field && h.ends.some((p, i) => plain.has(linkKey(p, h.ends[(i + 1) % 3]))), `seed ${seed}`); }
    if (!now.hurdles.length) continue;
    many++;
    const shown = sky(input).html();
    assert.deepEqual([...idsOf(shown)].sort(), [...plain].sort(), `seed ${seed}: all of them are on screen`);
    assert.doesNotMatch(shown, /Новое|шаг \d|<select|Решено|Требует решения/);
  }
  assert.ok(many > 100 && fields > 20, `${many} ${fields}`);
});

// ---- the panel ----
const own = (id, x, y, more) => portalAt(id, x, y, { name: id, ...more }), foe = (id, x, y, more) => own(id, x, y, { faction: 'enl', ...more });
const A = own('A', 0, 0), B = own('B', 1000, 0), C = own('C', 500, 900);
const X = foe('X', 500, -300), Y = foe('Y', 480, 400), Z = foe('Z', 700, -300), S = own('S', 300, 1000), T = own('T', 320, 200);
const input = (links, portals = []) => ({ shapes: [{ type: 'polygon', color: '#a24ac3', latLngs: [A, B, C].map(({ lat, lng }) => ({ lat, lng })) }], route: null, thrown: [], faction: 'res', advise: true,
  data: { portals: [A, B, C, X, Y, Z, S, T, ...portals], corners: [], links: links.map(([a, b, faction = 'enl']) => ({ id: a.id + b.id, a, b, faction })), fields: [], names: new Map([A, B, C, X, Y, Z, S, T, ...portals].map((p) => [coordKey(p), p.name])), wholes: new Map(), sinces: new Map() } });
const isAct = (act) => (d) => d.act === act;

test('what has come since the first look is on top; «Понятно» takes the mark away and leaves the plan as it is', () => {
  const p = sky(input([[X, Y], [S, T, 'res']]), { before: input([[S, T, 'res']]) });
  assert.match(p.html(), /<h4>Новое: 1<\/h4>.*Линк X – Y пересёк план: 1 линк<.*План снесёт «[XY]».*Понятно.*План пересекают 2 линка.*Снести: 1<.*Перекрасить: 1</s);
  p.press(isAct('ok'));
  assert.equal(p.ask.count(p.now), 0);
  assert.doesNotMatch(p.html(), /Новое|Понятно/); assert.match(p.html(), /План пересекают 2 линка/);
  assert.deepEqual([p.routes, p.said], [[], []]);
});

test('what «Следить» does is told once: on top till it was pressed for the first time, else among what is worth knowing', () => {
  const told = (live, before = input([[X, Y]])) => { const html = sky(input([[X, Y]]), { before, live: { ...OFF, ...live } }).html(); return [html.match(/Нажмите «Следить», и NITC сообщит/g)?.length ?? 0, html.indexOf('Нажмите «Следить»') < html.indexOf('План пересекает')]; };
  assert.deepEqual(told({ tried: false }), [1, true]);
  assert.deepEqual(told({ tried: true }), [1, false]);
  assert.deepEqual(told({ tried: false }, input([])), [1, false]); // what is new goes first
  assert.equal(told({ tried: true, on: true })[0], 0);
});

test('several new ones by one portal are one block; «Отметить все понятными» is of them all; the ones thrown anew stand first', () => {
  const before = input([[S, T, 'res']]), store = createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }), ask = createAsk({ store });
  ask.hear([{ kind: 'link_create', time: 5, portals: [S, T] }]);
  const p = sky(input([[X, Y], [Z, Y], [S, T, 'res']]), { before, ask });
  assert.match(p.html(), /Новое: 2<.*Через «Y» мешают 2 линка<.*Отметить все понятными \(2\)/s);
  ask.hear([{ kind: 'link_create', time: 9, portals: [S, T] }]); p.follow();
  assert.match(p.html(), /Новое: 3<\/h4><div class="pg-item sky-q"><button[^>]*>Линк вашей фракции [ST] – [ST] пересекает план: 1 линк<\/button><p class="pg-warn">Линк кинули заново<\/p><p>Советуем вирус на «[ST]»\. Перекрасить или оставить, решите в «Шагах»</);
  assert.match(p.html(), /Отметить все понятными \(3\)/);
  p.press((d) => d.act === 'ok' && d.h.split(' ').length === 3);
  assert.equal(ask.count(p.now), 0);
  assert.deepEqual(p.routes, []);
});

test('more than five new blocks wait behind «Ещё»', () => {
  const far = Array.from({ length: 7 }, (_, i) => [foe('L' + i, 100 + i * 60, -50), foe('M' + i, 100 + i * 60, 40)]), p = sky(input(far, far.flat()), { before: input([], far.flat()) });
  assert.equal(p.html().match(/sky-q/g).length, 5);
  assert.match(p.html(), /Новое: 7<.*>Ещё 2</s);
  p.press(isAct('all'));
  assert.equal(p.html().match(/sky-q/g).length, 7);
});

test('the lists: by portal, the most first, in no order of steps; the ways to «Шаги»', () => {
  const U = foe('U', -200, 100), V = foe('V', 200, 30), p = sky(input([[X, Y], [Z, Y], [S, T, 'res'], [U, V]], [U, V])), { raze } = sumOf(p.now);
  assert.deepEqual(raze.map((x) => x.hurdles.length), raze.map((x) => x.hurdles.length).sort((a, b) => b - a));
  assert.match(p.html(), /Снести: \d<\/h4><button[^>]*><b>«Y»<\/b><span>2 линка<\/span><\/button>.*<h4>Перекрасить: 1<.*<b>«[ST]»<\/b><span>1 линк<\/span><span class="pg-warn">не решено в «Шагах»</s);
  assert.match(p.html(), /Что снести и в каком порядке, решите в «Шагах»\./);
  p.press(isAct('ground')); assert.deepEqual(p.went, ['ground']);
  assert.doesNotMatch(p.html(), /<select|шаги? \d/);
});

test('«Показать» brings the place into sight, pulses it and folds the sheet of an upright phone; pressed again it lets go', () => {
  const p = sky(input([[X, Y], [Z, Y]]), { before: input([]) }), layer = { addLayer() {} }, on = () => { p.drawn.length = 0; p.it.draw(layer); return p.drawn.length; };
  assert.equal(on(), 0);
  p.press(isAct('trace'), 1);
  assert.deepEqual([p.moves, p.tos, p.cards.map((c) => c.id), p.dock.folded], [[], [[coordKey(Y), false]], ['Y'], false], 'to the portal itself, near enough');
  assert.equal(on(), 1);
  assert.match(p.html(), /sky-q on/);
  p.press(isAct('trace'));
  assert.deepEqual([p.tos.length, on()], [1, 0]);
  phone = true;
  try {
    p.press(isAct('trace')); assert.equal(p.dock.folded, true);
    p.it.leave(); p.it.enter(); assert.equal(p.dock.folded, false, 'the next time it is open');
    p.dock.setFold(true); p.it.enter(); assert.equal(p.dock.folded, true, 'folded by hand it stays');
  } finally { phone = false; }
});

test('names are text; those not known are told of by how far they are', () => {
  const far = [foe('P1', 510, -290, { name: '<img onerror=x>' }), foe('P2', 470, 410, { name: '' })], p = sky(input([far], far), { before: input([], far) }), html = p.html();
  assert.ok(!html.includes('<img') && html.includes('&lt;img'));
  assert.match(html, /без имени \(\d+ м от плана\)/);
  assert.match(html, /Названия части порталов/);
});

test('whose the player is isn\'t known: what crosses is shown, not what to do', () => {
  const p = sky({ ...input([[X, Y], [S, T, 'res']]), faction: null });
  assert.match(p.html(), /Не знаем вашу фракцию.*data-act="check"[^>]*>Повторить.*План пересекают 2 линка.*Линк [XY] – [XY].*Линк [ST] – [ST]/s);
  assert.doesNotMatch(p.html(), /data-act="(ok|ground)"|<select|Снести|Перекрасить/);
});

test('the plan across itself: rows that show the place, the way to mend it', () => {
  const p = sky(input([]), { show: { self: Array.from({ length: 32 }, (_, i) => [55 + i, 37.6]) } });
  assert.match(p.html(), /План пересекает сам себя.*Исправить в «Рисунке».*Пересечение 1<.*Пересечение 30<.*…и ещё 2/s);
  p.press((d) => d.act === 'self' && d.i === '2');
  assert.deepEqual(p.moves, [[[57, 37.6]]]);
  assert.match(p.html(), /pg-thing on" data-act="self" data-i="2"/);
});

test('in all: how many and whose, what it takes, the viruses against the inventory', () => {
  const show = (items, itemsState = 'ready') => sky(input([[X, Y], [S, T, 'res']]), { show: { items, itemsState } }).html();
  assert.match(show(new Map()), /План пересекают 2 линка \(.*Enlightened 1.*Resistance 1.*\)\. Чтобы их убрать, нужно снести 1 портал и перекрасить 1 портал\..*class="pg-warn">Нужно вирусов JARVIS: 1, в инвентаре 0, не хватает/s);
  assert.match(show(new Map([['jarvis', 2]])), /в инвентаре 2</);
  assert.match(show(null, 'busy'), /: 1, инвентарь загружается…/);
  assert.match(sky(input([])).html(), /pg-fine">Плану ничего не мешает\.</);
  const others = ground(input([[X, Y]])), [h] = others.now.hurdles;
  others.pick(h.id, 'others');
  const [route] = JSON.parse(others.routes[0]), given = { ...input([[X, Y]]), route }, then = planSteps(given);
  assert.ok(!toDoText(sumOf(then)));
  assert.match(sky(given).html(), /План пересекает 1 линк.*Снимут другие: 1<.*Линк X – Y</s);
  assert.equal(titleText(then, groupsOf(then.hurdles)[0]), 'Линк X – Y пересёк план: 1 линк');
  assert.deepEqual([[1, 0], [5, 0], [0, 1], [0, 3], [1, 2], [2, 1]].map(([links, fields]) => inWayText({ links, fields })),
    ['План пересекает 1 линк', 'План пересекают 5 линков', 'План накрывает 1 поле', 'План накрывают 3 поля', 'План пересекает 1 линк, его накрывают 2 поля', 'План пересекают 2 линка, его накрывает 1 поле']);
});

test('a field: with a link of its own in the way that link alone is told of, by itself it is', () => {
  const field = (...v) => { const given = input([]); given.data.fields = [{ id: 'f', faction: 'enl', v }]; given.data.portals.push(...v); return sky(given); };
  const near = field(foe('U', -300, -200), foe('V', 300, -200), foe('W', 0, 400)), wide = field(foe('U', -3000, -2000), foe('V', 4000, -2000), foe('W', 500, 5000));
  assert.ok(near.now.hurdles.some((h) => h.field)); assert.doesNotMatch(near.html(), /[Пп]ол[ея]/);
  assert.match(wide.html(), /План накрывает 1 поле.*Снести: 1<.*<span>1 поле<\/span>/s);
});

// ---- what is of the player's own faction ----
const labels = (html) => [...html.matchAll(/<div class="pg-row">(.*?)<\/div>/g)].map(([, r]) => [...r.matchAll(/<button[^>]*>([^<]*)</g)].map(([, t]) => t));
const st = linkKey(S, T), others = { T2: own('T2', 700, 250), S2: own('S2', 250, 1000), P1: own('P1', 200, -500), P2: own('P2', 900, -500), P3: own('P3', 500, 1700) };

test('a link of the player\'s own: undecided, left, a virus picked, left to others; nothing of it is picked here', () => {
  const given = input([[S, T, 'res']]), p = sky(given), rings = () => p.it.targets().map(({ p: q, own: mine }) => q.id + mine), g = ground(given);
  assert.match(p.html(), /Нужно вирусов JARVIS.*не решено в «Шагах»/s); assert.equal(rings().length, 1);
  p.ask.accept(p.now.hurdles, 1e12, { leave: true }); p.follow();
  assert.match(p.html(), /План пересекает 1 линк.*Остаются: 1<\/h4><p class="pg-warn">Из-за ваших линков не кинуть линков плана: 1<.*Линк S – T</s);
  assert.doesNotMatch(p.html(), /JARVIS|не решено|pg-fine|Перекрасить: /); assert.deepEqual(rings(), []);
  p.press(isAct('trace')); // what is shown is the link itself
  assert.deepEqual([p.moves.at(-1).length, p.cards.length], [2, 0]);
  g.pick(st, coordKey(T));
  const picked = sky({ ...given, route: JSON.parse(g.routes[0])[0] });
  assert.match(picked.html(), /Перекрасить: 1<.*<b>«T»<\/b><span>1 линк · вирус в плане</s); assert.doesNotMatch(picked.html(), /не решено/);
  const out = ground(given); out.pick(st, 'others');
  assert.match(sky({ ...given, route: JSON.parse(out.routes[0])[0] }).html(), /Снимут другие: 1<.*Линк S – T</s);
});

test('one of the player\'s own that has come: what to do is asked at «Шаги», the panel has the way there', () => {
  const p = sky(input([[S, T, 'res'], [X, Y]]), { before: input([]) });
  assert.deepEqual(labels(p.html()).slice(0, 2).map((r) => r.filter(Boolean).join()).sort(), ['Понятно,Показать', 'Понятно,Показать,К шагам']);
  assert.match(p.html(), /Советуем вирус на «[ST]»\. Перекрасить или оставить, решите в «Шагах»/);
});

test('a virus that takes down what the player keeps: told of at «Шаги» before it is picked', () => {
  // T is an end of both; the other end of the second is one of a third too, so there is no way round
  const [D, E, F] = [own('D', 100, -900), own('E', 700, -700), own('F', 400, -1200)], { P1 } = others, tp = linkKey(T, P1), pf = linkKey(P1, F);
  const given = input([[T, S, 'res'], [T, P1, 'res'], [P1, F, 'res']], [P1, D, E, F]); given.shapes.push({ type: 'polyline', color: '#a24ac3', latLngs: [D, E].map(({ lat, lng }) => ({ lat, lng })) });
  assert.ok(!/который вы оставили/.test(ground(given).html()));
  const show = (kept) => { const g = ground(given, kept); if (!g.html().includes(`data-raze="${tp}"`)) g.press((d) => d.act === 'fold' && d.fold === tp); return g; }, one = show([st]), of = (g, id) => g.now.hurdles.find((h) => h.id === id);
  assert.equal(of(one, tp).advice.id, 'P1', 'the advice spares it');
  assert.equal(one.html().match(/Вирус на «T»\. С ним уйдёт линк, который вы оставили: (S – T|T – S)</g).length, 1);
  assert.ok(!/«P1»[^<]* · уйдёт/.test(one.html()));
  const two = show([st, pf]);
  assert.equal(two.html().match(/Вирус на «(T|P1)»\. С ним уйдёт линк, который вы оставили: /g).length, 2);
  // several of them, a field among them
  const q = T, key = coordKey(T), now = { plan: two.now.plan, standing: two.now.standing, hurdles: ['1', '2', '3', '4'].map((id) => ({ id, kept: true, portal: null, field: false, ends: [{ ...q, key }, { key: id, name: id }] })) }, to = { ...q, key };
  assert.equal(tollText(now, to, []), `С ним уйдут линки, которые вы оставили: ${['1', '2', '3'].map((n) => `T – ${n}`).join(', ')} и ещё 1`);
  now.hurdles[1].field = true; assert.match(tollText(now, to, []), /^С ним уйдут линки и поля, которые вы оставили: /);
  now.hurdles = [now.hurdles[1]]; assert.match(tollText(now, to, []), /^С ним уйдёт поле, которое вы оставили: /);
  assert.equal(tollText(now, to, now.hurdles), '', 'what the virus is for itself');
});

test('one that falls with the virus picked for another: at «Небо» they are of one portal, at «Шаги» it can\'t be left by itself', () => {
  const given = input([[T, S, 'res'], [T, others.P1, 'res']], Object.values(others)), first = ground(given), tp = linkKey(T, others.P1);
  first.pick(st, coordKey(T));
  const next = { ...given, route: JSON.parse(first.routes.at(-1))[0] }, p = sky(next, { before: input([], Object.values(others)) }), g = ground(next);
  assert.match(p.html(), /Перекрасить: 1<.*<b>«T»<\/b><span>2 линка · вирус в плане</s);
  assert.deepEqual(p.now.hurdles.filter(p.ask.isNew).map((h) => h.id), [st], 'nothing is to be said of the other');
  // which link the virus is for is told
  const goes = /^><option value="[^"]*" selected>Вирус на «T»<(?:(?!Оставить).)*?<\/label><p>Уйдёт с вирусом для линка (S – T|T – S)<\/p>/s, at = (html, id) => html.split(`data-raze="${id}"`)[1];
  for (const id of [st, tp]) if (!g.html().includes(`data-raze="${id}"`)) g.press((d) => d.act === 'fold' && d.fold === id);
  assert.match(at(g.html(), tp), goes);
  // the one it is for, and all of them together, can be
  assert.match(at(g.html(), st).split('</label>')[0], />Оставить</);
  const [both] = [...g.html().matchAll(/data-raze="([^"]* [^"]*)"/g)].map((m) => m[1]);
  assert.match(at(g.html(), both).split('</label>')[0], />Оставить</);
});

test('it is of another faction now: new again, the panel says why', () => {
  const ask = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) }), foes = input([[S, T, 'enl']]), ours = input([[S, T, 'res']]);
  let p = sky(ours, { ask, before: foes });
  assert.match(p.html(), /Новое: 1<.*Линк вашей фракции S – T.*pg-warn">Линк теперь вашей фракции<.*Советуем вирус/s);
  p.press(isAct('ok'));
  p = sky(foes, { ask });
  assert.match(p.html(), /Новое: 1<.*pg-warn">Линк теперь другой фракции<.*План снесёт «[ST]»/s);
});

test('one\'s own link left standing keeps its field up: the price has the throws under it, the words are of links', () => {
  const v = [own('U', -500, -300), own('V', 1500, -300), own('W', 500, 700)], given = input([], v); given.data.fields = [{ id: 'f', faction: 'res', v }];
  const p = sky(given), f = p.now.hurdles.find((h) => h.field), lines = p.now.hurdles.filter((h) => !h.field);
  assert.ok(f.sides.length === lines.length && f.over.some((id) => !lines.some((h) => h.over.includes(id))), 'something is under the field alone');
  p.ask.accept(lines, 1e12, { leave: true }); p.follow();
  const all = new Set([...f.over, ...lines.flatMap((h) => h.over)]).size;
  assert.match(p.html(), new RegExp(`Из-за ваших линков не кинуть линков плана: ${all}<`));
  const g = ground(given, p.ask.kept('p'));
  assert.doesNotMatch(g.html(), /накрывает|и поле|ваше поле/);
});

test('a field of one\'s own left standing', () => {
  const wide = [own('W1', -900, -300), own('W2', 1900, -300), own('W3', 500, 2500)], given = input([]); given.data.fields = [{ id: 'f', faction: 'res', v: wide }]; given.data.portals.push(...wide);
  const p = sky(given), [h] = p.now.hurdles;
  assert.ok(h?.field && h.mine);
  p.ask.accept([h], 1e12, { leave: true }); p.follow();
  assert.match(p.html(), new RegExp(`Из-за ваших полей не кинуть линков плана: ${h.over.length}<.*Поле [^<]* – `, 's'));
  assert.equal(lostOf(p.now, p.ask.isKept).throws, h.over.length);
});

// ---- the words ----
const THEN = new Date(2026, 11, 25, 13, 55).getTime();
test('nothing in the way, not all seen and long ago are told apart', () => {
  const say = (n, more) => sureText(n, more);
  assert.deepEqual([say(0, { seen: true }), say(0, { some: true }), say(0, {}), say(0, { seen: true, asOf: THEN })], ['Плану ничего не мешает.', 'Среди проверенного помех нет.', 'План ещё не проверен.', 'На 13:55 помех не было.']);
  assert.deepEqual([say(7, { seen: true }), say(7, { some: true }), say(7, { seen: true, asOf: THEN })], ['', 'Проверено не всё.', 'Так было в 13:55.']);
});
test('the count at the place and the strip of «Рисунок»', () => {
  const n = { empty: false, own: 0, open: 2, links: 7, fields: 0, unchecked: true }, sure = { ...n, unchecked: false }, strip = (x) => restText(x, {}), title = (x) => strip(x)?.title;
  assert.deepEqual([sure, n, { ...n, asOf: THEN }, { ...sure, open: 0 }, { ...sure, open: null }, { ...sure, links: 0 }, { ...sure, open: 0, links: 0 }, { ...n, open: 0, links: 0 }, { ...n, open: 0, links: 0, asOf: THEN }, { ...sure, open: 0, links: 0, partly: true }].map(placeNote),
    ['Нового: 2. План пересекают 7 линков', 'Нового: 2. План пересекают 7 линков. Проверено не всё', 'Нового: 2. План пересекают 7 линков. Проверено в 13:55', 'План пересекают 7 линков', 'План пересекают 7 линков', 'Нового: 2', 'Плану ничего не мешает', 'Проверено не всё', 'На 13:55 помех не было', 'Среди проверенного помех нет']);
  assert.deepEqual([sure, n, { ...n, asOf: THEN }, { ...sure, open: 0 }, { ...sure, open: null }, { ...sure, links: 0, fields: 1, open: 1 }, { ...sure, partly: true, open: 0 }, { ...sure, links: 0 }, { ...sure, links: 0, open: 0 }].map(title),
    ['Мешают линки: 7, нового: 2', 'Мешают линки: 7, нового: 2, проверено не всё', 'Мешают линки: 7, нового: 2, проверено в 13:55', 'Мешают линки: 7', 'Мешают линки: 7', 'Мешают поля: 1, нового: 1', 'Мешают линки: 7, проверено не всё', 'Нового в «Небе»: 2', undefined]);
  assert.deepEqual([strip(sure), strip({ ...sure, links: 0 })].map((x) => x.buttons[0].label), ['Показать', 'Показать']);
});
test('the state in one line: short, whatever has happened', () => {
  const t = 1e12, texts = [[FULL], [{ ...FULL, state: 'part' }], [{ ...FULL, state: 'links' }], [{ ...FULL, state: 'busy', progress: { done: 12, of: 22 } }], [{ ...FULL, state: 'busy', wait: 25_000, why: 'limit' }], [{ ...FULL, state: 'none' }],
    [{ ...FULL, state: 'wait', wait: 25_000, why: 'network' }], [{ ...FULL, state: 'failed', why: 'server' }], [FULL, { busy: true }], [FULL, { refused: true }], [FULL, { refused: { why: 'limit', until: t + 9000 } }]].map(([s, load]) => stateText(s, load, t));
  const at = /^Проверено в \d\d:\d\d/;
  assert.ok(at.test(texts[0]) && texts[1] === texts[0] + ', не всё' && texts[2] === texts[0]);
  assert.deepEqual(texts.slice(3), ['Проверяю: 12 из 22', 'Пауза: лимит запросов. Продолжу через 25 с', 'План ещё не проверен', 'Нет связи, повторить можно через 25 с', 'Ошибка сервера', 'Обновляю карту…', 'Карта не обновилась', 'Лимит запросов, повторить можно через 9 с']);
  assert.ok(texts.every((x) => x.length <= 43));
});
test('what has been looked at of a large plan', () => {
  const s = { state: 'part', at: 1e12, wait: 0, missing: [], pieces: { seen: 12, of: 16 }, seen: 4, of: 60, near: ['a'], ready: true };
  assert.equal(checkedText(s), 'Линки: проверено 12 участков из 16. Порталы проверены у ближайших шагов, резонаторы и моды остальных посмотрим, когда до них дойдёт очередь.');
  assert.equal(checkedText({ ...s, state: 'busy', ready: false, pieces: { seen: 1, of: 16 } }), 'Линки: проверено 1 участок из 16.');
  assert.equal(checkedText({ ...s, state: 'full', pieces: { seen: 16, of: 16 }, seen: 60 }), 'Линки: проверены все. Порталы проверены.');
  assert.equal(checkedText({ ...s, missing: ['keys'] }).endsWith('Нет данных об инвентаре.'), true);
});

test('М8: the links of the plan that stand count for the advice of a virus, and are told of before it is picked', () => {
  const P = own('P', 1100, 800), ap = linkKey(A, P);
  for (const stray of [[A, P], [P, A]]) {
    const given = input([[...stray, 'res'], [A, B, 'res'], [A, C, 'res']], [P]), g = ground({ ...given, thrown: [linkKey(A, B), linkKey(A, C)] });
    assert.equal(g.now.hurdles.find((h) => h.id === ap).advice.id, 'P');
    assert.match(g.html(), />Вирус на «P» · советуем</);
    assert.match(g.html(), />Вирус на «A» · упадут 2 линка плана</);
    assert.match(g.html(), /<p class="pg-warn">Вирус на «A»\. С ним упадут 2 линка плана, их кинете заново</);
    assert.ok(!/«P»[^<]*упад/.test(g.html()));
    // where nothing of the plan stands there is nothing to tell of
    assert.ok(!/упад/.test(ground(input([[...stray, 'res']], [P])).html()));
  }
});

test('В6: nothing is left of the plan to do: «План построен», the marks can still be taken away', () => {
  const up = [[A, B, 'res'], [B, C, 'res'], [A, C, 'res']], show = (links) => {
    const given = input(links), g = ground(given), thrown = links.map(([a, b]) => linkKey(a, b)), now = planSteps({ ...given, thrown });
    g.it.update({ input: given, now, problems: planProblems({ now, data: given.data, level: 8 }), status: FULL, items: null, keysState: 'ready', stock: null, level: 8, progress: [links.length, 3], draw() {} });
    return g.html();
  };
  const built = show(up), part = show(up.slice(0, 2));
  assert.match(built, />План построен</);
  assert.ok(!/линковку|Нажмите стрелку|Проблем нет/.test(built), built);
  assert.match(built, /title="Отмечено линков: 3 из 3">Сбросить отметки</);
  assert.ok(!/План построен/.test(part)); assert.match(part, /Продолжить линковку.*Сбросить отметки/s); assert.match(part, /Нажмите стрелку/);
});

test('В4: a link gone round stays, by the word of «Небо», for as long as the order goes round it; gone, «Шаги» offer the old order with its price', () => {
  // D takes a link from every corner; the one of A is crossed by S1 – T1, and so is a side
  const D = own('D', 520, 330), S1 = own('S1', 150, 330), T1 = own('T1', 330, 100), stray = linkKey(S1, T1);
  const given = input([[S1, T1, 'res']], [D, S1, T1]);
  given.shapes.push(...[A, B, C].map((p) => ({ type: 'polyline', color: '#a24ac3', latLngs: [p, D].map(({ lat, lng }) => ({ lat, lng })) })));
  const now = planSteps(given), h = now.hurdles.find((x) => x.id === stray), whole = { ...given.data, observedAt: 1, bbox: { w: 30, s: 50, e: 45, n: 60 }, lod: { has_portals: true, min_link_length_m: 0 }, truncated: {} };
  const { route, shapes } = goRound(given, now, whole, h).change, round = { ...given, route, shapes };
  const p = sky(round, { before: input([], [D, S1, T1]) });
  assert.equal(p.ask.count(p.now), 0, 'nothing to be told of'); assert.match(p.html(), /Остаются: 1<\/h4><p class="pg-warn">Из-за ваших линков не кинуть линков плана: 2</); assert.doesNotMatch(p.html(), /не решено/);
  assert.match(sky(given).html(), /не решено в «Шагах»/, 'taken back it is to be decided about');
  const free = { ...round, data: { ...given.data, links: [] } }, g = ground(free);
  assert.match(g.html(), /Сбросить порядок · путь/); assert.ok(!/обходит/.test(g.html()), 'not seen yet');
  const shown = (seen) => { g.it.update({ input: free, now: planSteps(free), problems: [], status: FULL, items: null, keysState: 'ready', stock: null, level: 8, progress: [0, 6], seen, draw() {} }); return g.html(); };
  const text = shown(true);
  assert.match(text, /Порядок обходит линк «(S1|T1)» – «(S1|T1)», а его больше нет.*>Вернуть прежний порядок · путь [^<]*</s, text);
  assert.ok(!/Сбросить порядок/.test(text), 'once');
  g.press(isAct('unorder'));
  assert.equal(JSON.parse(g.routes.at(-1))[0], null); assert.match(g.said.at(-1).text, /^Порядок перестроен/);
});
