// «Небо» as it is shown: the same things in the way as at «Земля», with the same portals, steps and answers; its words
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
const { createAsk, createSkyMarks } = await import('../src/plugins/sky-ask.js');
const { planProblems } = await import('../src/plugins/plan-problems.js');
const { planSteps } = await import('../src/plugins/plan-steps.js');
const { priceFor } = await import('../src/plugins/plan-prices.js');
const { calmText, checkedText, groupsOf, placeNote, stateText, sumOf, titleText, toDoText } = await import('../src/plugins/sky-words.js');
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
  const said = [], moves = [], routes = [], plan = { id: 'p', shapes: input.shapes, route: input.route ?? null };
  const dock = { say: (slot, what) => what && said.push(what), folded: false, setFold(on) { dock.folded = on; }, cardFits: true, fit: (p) => moves.push(p), center() {} };
  const plans = { active: () => plan, setRoute(route, { shapes }) { routes.push(JSON.stringify([route, shapes])); } };
  const price = (what, done) => done(priceFor(input, planSteps({ ...input, advise: true }), what), 1);
  return { said, moves, routes, dock, plans, price, trouble: (e) => { throw e; } };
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
function sky(input, more = {}) {
  const h = host(input), now = planSteps({ ...input, advise: true }), ask = more.ask ?? createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) }), cards = [], drawn = [];
  const it = createSky({ ...h, ov: {}, marks: (pts) => drawn.push(pts), ask, goTo() {}, bringIn: (p) => h.moves.push(p), cardBeside: (p) => cards.push(p), onRefresh() {}, onCheck() {}, onAnswer() {}, foresee() {} });
  ask.update({ id: 'p', now, plan: 'x', data: input.data, at: 1e12 });
  it.update({ input: { ...input, advise: true }, now, status: FULL, load: {}, items: null, itemsState: 'idle', points: [], self: [], seen: true, some: true, draw() {}, ...more.show });
  return { ...h, ...presses(it.el), it, now, ask, cards, drawn };
}
function ground(input) {
  const h = host(input), now = planSteps({ ...input, advise: true });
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

test('what is in the way at «Небо» is what is at «Земля», with the same portals and steps, on 300 random plans', () => {
  let many = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const input = war(seed), now = planSteps({ ...input, advise: true }), problems = planProblems({ now, data: input.data, level: 8 }).filter((p) => p.hurdles);
    const there = new Map(problems.flatMap((p) => p.hurdles.map((h) => [h.id, `${p.portal?.key ?? h.advice?.key ?? ''} ${p.step?.n ?? ''}`])));
    const groups = groupsOf(now, now.hurdles), here = new Map(groups.flatMap((g) => g.hurdles.map((h) => [h.id, `${g.portal?.key ?? ''} ${h.step?.n ?? ''}`])));
    assert.deepEqual([...here].sort(), [...there].sort(), `seed ${seed}`);
    assert.equal(groups.reduce((s, g) => s + g.hurdles.length, 0), now.hurdles.length, 'each once');
    if (now.hurdles.length > 5 || !now.hurdles.length) continue;
    many++;
    const shown = sky(input);
    assert.deepEqual([...idsOf(shown.html())].sort(), [...there.keys()].sort(), `seed ${seed}: all of them are on screen`);
    assert.match(shown.html(), new RegExp(`Требует решения: ${there.size}<`));
  }
  assert.ok(many > 60);
});

test('an answer at «Небо» leaves the plan as the same one at «Земля» does', () => {
  const tried = { others: 0, end: 0, virus: 0, skip: 0 };
  for (let seed = 1; seed < 400 && Object.values(tried).some((n) => n < 8); seed++) {
    const input = war(seed), now = planSteps({ ...input, advise: true });
    for (const h of now.hurdles) {
      const group = groupsOf(now, now.hurdles).find((g) => g.hurdles.includes(h)), alone = group.hurdles.length === 1;
      const same = (what, does) => { const a = sky(input), b = ground(input); does(a); does(b); assert.equal(a.routes.length, 1, `seed ${seed}: ${what}`); assert.deepEqual([a.routes, a.said.map((s) => s.text)], [b.routes, b.said.map((s) => s.text)], `seed ${seed}: ${what}`); tried[what]++; };
      same('others', (p) => p.pick(h.id, 'others'));
      if (h.mine) same('virus', (p) => p.pick(h.id, h.advice.key));
      else { const other = h.ends.find((p) => p.key !== h.portal?.key); same('end', (p) => p.pick(h.id, other.key)); }
      if (!h.field && alone && now.hurdles.length < 5) same('skip', (p) => { if (!p.html().includes('data-act="skip"')) p.press((d) => d.act === 'fold' && d.fold === group.key); p.press((d) => d.act === 'skip' && d.ids === h.over.join(' ')); });
    }
  }
  assert.ok(Object.values(tried).every((n) => n >= 8), JSON.stringify(tried));
});

// ---- the panel ----
const own = (id, x, y, more) => portalAt(id, x, y, { name: id, ...more }), foe = (id, x, y, more) => own(id, x, y, { faction: 'enl', ...more });
const A = own('A', 0, 0), B = own('B', 1000, 0), C = own('C', 500, 900);
const X = foe('X', 500, -300), Y = foe('Y', 480, 400), Z = foe('Z', 700, -300), S = own('S', 300, 1000), T = own('T', 320, 200);
const input = (links, portals = []) => ({ shapes: [{ type: 'polygon', color: '#a24ac3', latLngs: [A, B, C].map(({ lat, lng }) => ({ lat, lng })) }], route: null, thrown: [], faction: 'res', advise: true,
  data: { portals: [A, B, C, X, Y, Z, S, T, ...portals], corners: [], links: links.map(([a, b, faction = 'enl']) => ({ id: a.id + b.id, a, b, faction })), fields: [], names: new Map([A, B, C, X, Y, Z, S, T, ...portals].map((p) => [coordKey(p), p.name])), wholes: new Map(), sinces: new Map() } });
const isAct = (act) => (d) => d.act === act;

test('«Понятно» answers its own question or the whole block, the plan is not touched; answered ones can be answered otherwise', () => {
  const p = sky(input([[X, Y], [Z, Y], [S, T, 'res']]));
  assert.match(p.html(), /Требует решения: 3<.*Линк вашей фракции S – T пересекает план: 1 линк.*Советуем вирус на «[ST]».*Через «Y» мешают 2 линка.*Снести «Y»: шаг 1.*Отметить все понятными \(3\)/s);
  assert.ok(!/<select/.test(p.html()), 'the choices are folded');
  p.press((d) => d.act === 'fold' && d.fold.includes('step')); p.press((d) => d.act === 'fold' && d.fold === linkKey(X, Y));
  p.press((d) => d.act === 'ok' && d.h === linkKey(X, Y));
  assert.equal(p.ask.count(p.now), 2);
  assert.match(p.html(), /Линк Z – Y пересёк план: 1 линк|Линк Y – Z пересёк план: 1 линк/);
  p.press(isAct('ok'), 1);
  assert.equal(p.ask.count(p.now), 1);
  assert.ok(!/Отметить все/.test(p.html()), 'of one there is no «все»');
  p.press(isAct('ok'));
  assert.match(p.html(), /Всё решено\. Мешающих линков: 3\./);
  assert.match(p.html(), /▸ Решено: 3</);
  p.press((d) => d.act === 'fold' && d.fold === 'done');
  assert.ok(!/data-act="ok"/.test(p.html()));
  p.press((d) => d.act === 'fold' && d.fold.includes('step'));
  assert.match(p.html(), /<select/, 'answered, it folds; it can be opened there');
  assert.equal(p.routes.length, 0);
});

test('«Отметить все понятными» is of those that were there, not of the ones open again; these stand first', () => {
  const it = input([[X, Y], [S, T, 'res'], [Z, C]]), store = createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }), ask = createAsk({ store });
  const now = planSteps(it), xy = now.hurdles.find((h) => h.id === linkKey(X, Y));
  ask.hear([{ kind: 'link_create', time: 5, portals: [X, Y] }]);
  ask.update({ id: 'p', now, plan: 'x', data: it.data, at: 1e12 }); ask.accept([xy], 1e12);
  ask.hear([{ kind: 'link_create', time: 9, portals: [X, Y] }]);
  const p = sky(it, { ask });
  assert.equal(ask.count(p.now), p.now.hurdles.length);
  assert.match(p.html(), /Требует решения: \d<\/h4><div class="pg-item sky-q"><button[^>]*>Линк X – Y пересёк план: 1 линк<\/button><p class="pg-warn">Линк кинули заново</);
  p.press((d) => d.act === 'ok' && d.h.includes(' ') && !d.h.includes(xy.id));
  assert.deepEqual(p.now.hurdles.filter(ask.isOpen).map((h) => h.id), [xy.id]);
});

test('more than five blocks wait behind «Ещё»', () => {
  const far = Array.from({ length: 7 }, (_, i) => [foe('L' + i, 100 + i * 60, -50), foe('M' + i, 100 + i * 60, 40)]), p = sky(input(far, far.flat()));
  assert.equal(p.html().match(/sky-q/g).length, 5);
  assert.match(p.html(), /Требует решения: 7<.*>Ещё 2</s);
  p.press(isAct('all'));
  assert.equal(p.html().match(/sky-q/g).length, 7);
});

test('«Показать» brings the place into sight, pulses it and folds the sheet of an upright phone; pressed again it lets go', () => {
  const p = sky(input([[X, Y], [Z, Y]])), layer = { addLayer() {} }, on = () => { p.drawn.length = 0; p.it.draw(layer); return p.drawn.length; };
  assert.equal(on(), 0);
  p.press(isAct('trace'), 1);
  assert.deepEqual([p.moves.length, p.moves[0].length, p.cards.map((c) => c.id), p.dock.folded], [1, 1, ['Y'], false]);
  assert.equal(on(), 1);
  assert.match(p.html(), /sky-q on/);
  p.press(isAct('trace'));
  assert.deepEqual([p.moves.length, on()], [1, 0]);
  phone = true;
  try {
    p.press(isAct('trace')); assert.equal(p.dock.folded, true);
    p.it.leave(); p.it.enter(); assert.equal(p.dock.folded, false, 'the next time it is open');
    p.dock.setFold(true); p.it.enter(); assert.equal(p.dock.folded, true, 'folded by hand it stays');
  } finally { phone = false; }
});

test('names are text; those not known are told of by how far they are', () => {
  const far = [foe('P1', 510, -290, { name: '<img onerror=x>' }), foe('P2', 470, 410, { name: '' })], p = sky(input([far], far)), html = p.html();
  assert.ok(!html.includes('<img') && html.includes('&lt;img'));
  assert.match(html, /без имени \(\d+ м от плана\)/);
  assert.match(html, /Названия части порталов/);
});

test('whose the player is isn\'t known: nothing is advised, nothing can be answered', () => {
  const p = sky({ ...input([[X, Y], [S, T, 'res']]), faction: null });
  assert.match(p.html(), /Не знаем вашу фракцию.*data-act="check"[^>]*>Повторить.*Требует решения: 2</s);
  assert.ok(!/data-act="ok"|<select|Снести «/.test(p.html()));
});

test('the plan across itself: rows that show the place, the way to mend it', () => {
  const p = sky(input([]), { show: { self: Array.from({ length: 32 }, (_, i) => [55 + i, 37.6]) } });
  assert.match(p.html(), /План пересекает сам себя.*Исправить в «Рисунке».*Пересечение 1<.*Пересечение 30<.*…и ещё 2/s);
  p.press((d) => d.act === 'self' && d.i === '2');
  assert.deepEqual(p.moves, [[[57, 37.6]]]);
  assert.match(p.html(), /pg-thing on" data-act="self" data-i="2"/);
});

test('in all: how many and whose, what is to be done, the viruses against the inventory', () => {
  const show = (items, itemsState = 'ready') => sky(input([[X, Y], [S, T, 'res']]), { show: { items, itemsState } }).html();
  assert.match(show(new Map()), /Мешают 2 линка \(.*Enlightened 1.*Resistance 1.*\)\. Снести порталов: 1, перекрасить: 1\..*class="pg-warn">Нужно JARVIS Virus \(вирус\): 1, в инвентаре 0, не хватает/s);
  assert.match(show(new Map([['jarvis', 2]])), /в инвентаре 2</);
  assert.match(show(null, 'busy'), /: 1, инвентарь загружается…/);
  const others = sky({ ...input([[X, Y]]), route: null }), h = others.now.hurdles[0];
  others.pick(h.id, 'others');
  const [route] = JSON.parse(others.routes[0]), then = planSteps({ ...input([[X, Y]]), route });
  assert.equal(toDoText(sumOf(then)), 'Оставлено другим: 1 линк.');
  assert.equal(titleText(then, groupsOf(then, then.hurdles)[0]), 'Линк X – Y пересёк план: 1 линк');
});

// ---- the words ----
const THEN = new Date(2026, 11, 25, 13, 55).getTime();
test('empty, solved and not looked at are told apart', () => {
  const none = { links: 0, fields: 0 };
  assert.deepEqual([calmText(none, { seen: true }), calmText(none, { some: true }), calmText(none, {})], ['Плану ничего не мешает.', 'Среди проверенного помех нет.', 'План ещё не проверен.']);
  assert.deepEqual([calmText({ links: 7, fields: 0 }, { seen: true }), calmText({ links: 0, fields: 2 }, { seen: true })], ['Всё решено. Мешающих линков: 7.', 'Всё решено. Мешающих полей: 2.']);
  // not all of it has been looked at, or long ago
  assert.equal(calmText({ links: 7, fields: 0 }, { some: true }), 'Из найденного всё решено. Проверено не всё.');
  assert.deepEqual([calmText(none, { seen: true, asOf: THEN }), calmText({ links: 7, fields: 0 }, { seen: true, asOf: THEN })], ['На 13:55 помех не было.', 'На 13:55 всё решено. Мешающих линков: 7.']);
});
test('the count at the place and the strip of «Рисунок»', () => {
  const n = { open: 2, links: 7, fields: 0, unchecked: true };
  assert.equal(placeNote(n), 'Ждут решения: 2. Проверено не всё');
  assert.deepEqual([{ ...n, open: 0, unchecked: false }, { ...n, open: 0, links: 0 }, { open: 0, links: 0, fields: 0 }, { ...n, open: null, unchecked: false }].map(placeNote), ['Всё решено', 'Проверено не всё', 'Плану ничего не мешает', 'План пересекают линки на карте: 7']);
  assert.deepEqual([{ ...n, open: 0 }, { ...n, asOf: THEN }, { ...n, open: 0, asOf: THEN }, { ...n, open: 0, links: 0, asOf: THEN }].map(placeNote), ['Из найденного всё решено. Проверено не всё', 'Ждут решения: 2. Проверено в 13:55', 'На 13:55 всё решено', 'На 13:55 помех не было']);
  const title = (more) => restText({ empty: false, own: 0, ...n, ...more }, {})?.title;
  assert.deepEqual([title({ open: 0 }), title({ open: 0, asOf: THEN })], ['Мешают линки: 7, всё решено, проверено не всё', 'Мешают линки: 7, на 13:55 всё решено']);
  assert.deepEqual([title(), title({ open: 0, unchecked: false }), title({ open: null }), title({ links: 0, fields: 1, open: 1 }), title({ links: 0, open: 0 })],
    ['Мешают линки: 7, ждут решения: 2', 'Мешают линки: 7, всё решено', 'Мешают линки: 7', 'Мешают поля: 1, ждут решения: 1', undefined]);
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
