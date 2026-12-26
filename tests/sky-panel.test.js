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
const { tollText } = await import('../src/plugins/plan-raze.js');
const { planProblems } = await import('../src/plugins/plan-problems.js');
const { planSteps } = await import('../src/plugins/plan-steps.js');
const { goRound } = await import('../src/plugins/plan-ways.js');
const { priceFor } = await import('../src/plugins/plan-prices.js');
const { adviceText, calmText, checkedText, groupsOf, lostOf, placeNote, priceText, stateText, sumOf, titleText, toDoText } = await import('../src/plugins/sky-words.js');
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
  html: () => all(box).replace(/<span>([^<]*)<\/span>(»)/g, '$1$2'), // the name in the advice, cut on a phone on its side
  press(what, n = 0) {
    const tag = [...all(box).matchAll(/<button[^>]*data-act[^>]*>/g)].map(([t]) => t).filter((t) => what(attrs(t)))[n];
    assert.ok(tag, 'there is such a button');
    box.on.click({ target: { closest: () => ({ dataset: attrs(tag), parentElement: { children: [] } }) } });
  },
  pick: (ids, value) => box.on.change({ target: { dataset: { raze: ids }, value, blur() {} } }),
});
// nothing is watched
const OFF = { on: false, flood: false, text: () => null, news: { lost: [], feed: [], count: 0, timeOf: () => null, accept() {} } };
function sky(input, more = {}) {
  const h = host(input), ask = more.ask ?? createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) }), cards = [], drawn = [], kept = () => ask.kept('p'), now = planSteps({ ...input, kept: kept(), advise: true });
  const it = createSky({ ...h, ov: {}, marks: (pts) => drawn.push(pts), ask, goTo() {}, bringIn: (p) => h.moves.push(p), cardBeside: (p) => cards.push(p), onRefresh() {}, onCheck() {}, onAnswer: () => p.follow(), onWatch() {}, live: more.live ?? OFF, foresee() {} });
  ask.update({ id: 'p', now, plan: 'x', data: input.data, at: 1e12 });
  it.update({ input: { ...input, advise: true }, now, status: FULL, load: {}, items: null, itemsState: 'idle', points: [], self: [], seen: true, some: true, draw() {}, ...more.show });
  const p = { ...h, ...presses(it.el), it, now, ask, cards, drawn,
    // the plan is as the last edit has left it
    follow() {
      const [route] = h.routes.length ? JSON.parse(h.routes.at(-1)) : [input.route], next = { ...input, route };
      p.now = planSteps({ ...next, kept: kept(), advise: true });
      ask.update({ id: 'p', now: p.now, plan: JSON.stringify(route), data: input.data, at: 1e12 });
      it.update({ input: { ...next, advise: true }, now: p.now, status: FULL, load: {}, items: null, itemsState: 'idle', points: [], self: [], seen: true, some: true, draw() {}, ...more.show });
    } };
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
  assert.match(p.html(), /Требует решения: 3<.*Линк вашей фракции S – T пересекает план: 1 линк.*Советуем вирус на «[ST]».*Через «Y» мешают 2 линка.*Снести «Y»: шаг 2.*Отметить все понятными \(2\)/s);
  assert.ok(!/<select/.test(p.html()), 'the choices are folded');
  p.press((d) => d.act === 'fold' && d.fold.includes('step')); p.press((d) => d.act === 'fold' && d.fold === linkKey(X, Y));
  p.press((d) => d.act === 'ok' && d.h === linkKey(X, Y));
  assert.equal(p.ask.count(p.now), 2);
  assert.match(p.html(), /Линк Z – Y пересёк план: 1 линк|Линк Y – Z пересёк план: 1 линк/);
  assert.ok(!/Отметить все/.test(p.html()), 'of one there is no «все»');
  p.press(isAct('ok'));
  assert.equal(p.ask.count(p.now), 1);
  p.press(isAct('keep'));
  assert.match(p.html(), /Вопросов нет\. Из-за ваших линков не кинуть линков плана: 1\./);
  assert.match(p.html(), /▸ Решено: 3</);
  p.press((d) => d.act === 'fold' && d.fold === 'done');
  assert.ok(!/data-act="(ok|keep|flip)"/.test(p.html()));
  p.press((d) => d.act === 'fold' && d.fold.includes('step'));
  assert.match(p.html(), /<select/, 'answered, it folds; it can be opened there');
  assert.equal(p.routes.length, 0);
});

test('«Отметить все понятными» is of those that were there, not of the ones open again; these stand first', () => {
  const it = input([[X, Y], [S, T, 'res'], [Z, C], [Z, foe('W', 720, 300)]]), store = createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }), ask = createAsk({ store });
  const now = planSteps(it), xy = now.hurdles.find((h) => h.id === linkKey(X, Y));
  ask.hear([{ kind: 'link_create', time: 5, portals: [X, Y] }]);
  ask.update({ id: 'p', now, plan: 'x', data: it.data, at: 1e12 }); ask.accept([xy], 1e12);
  ask.hear([{ kind: 'link_create', time: 9, portals: [X, Y] }]);
  const p = sky(it, { ask });
  assert.equal(ask.count(p.now), p.now.hurdles.length);
  assert.match(p.html(), /Требует решения: \d<\/h4><div class="pg-item sky-q"><button[^>]*>Линк X – Y пересёк план: 1 линк<\/button><p class="pg-warn">Линк кинули заново</);
  p.press((d) => d.act === 'ok' && d.h.includes(' ') && !d.h.includes(xy.id));
  assert.deepEqual(p.now.hurdles.filter(ask.isOpen).map((h) => h.id).sort(), [xy.id, linkKey(S, T)].sort());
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
  assert.match(show(new Map()), /Мешают 2 линка \(.*Enlightened 1.*Resistance 1.*\)\. Снести порталов: 1, вирусов: 1\..*class="pg-warn">Нужно вирусов JARVIS: 1, в инвентаре 0, не хватает/s);
  assert.match(show(new Map([['jarvis', 2]])), /в инвентаре 2</);
  assert.match(show(null, 'busy'), /: 1, инвентарь загружается…/);
  const others = sky({ ...input([[X, Y]]), route: null }), h = others.now.hurdles[0];
  others.pick(h.id, 'others');
  const [route] = JSON.parse(others.routes[0]), then = planSteps({ ...input([[X, Y]]), route });
  assert.equal(toDoText(sumOf(then)), 'Оставлено другим: 1 линк.');
  assert.equal(titleText(then, groupsOf(then, then.hurdles)[0]), 'Линк X – Y пересёк план: 1 линк');
});

// ---- what is of the player's own faction ----
const labels = (html) => [...html.matchAll(/<div class="pg-row">(.*?)<\/div>/g)].map(([, r]) => [...r.matchAll(/<button[^>]*>([^<]*)</g)].map(([, t]) => t));
const st = linkKey(S, T), others = { T2: own('T2', 700, 250), S2: own('S2', 250, 1000), P1: own('P1', 200, -500), P2: own('P2', 900, -500), P3: own('P3', 500, 1700) };

test('a link of the player\'s own: «Перекрасить» and «Оставить» in place of «Понятно», what it costs to leave it is in sight', () => {
  const p = sky(input([[S, T, 'res'], [X, Y]]));
  const rows = labels(p.html());
  assert.deepEqual(rows.slice(0, 2), [['Перекрасить', 'Оставить', 'Показать', 'Ещё ▾'], ['Понятно', 'Показать', 'Ещё ▾']]);
  assert.match(p.html(), /Советуем вирус на «[ST]»<\/p><p>Если оставить, не кинуть 1 линк</);
  assert.equal(p.html().match(/Если оставить/g).length, 1, 'of enemies nothing is said');
  // with nothing advised there is nothing to press it for
  const bare = planSteps({ ...input([[S, T, 'res']]), advise: false });
  p.it.update({ input: input([[S, T, 'res']]), now: bare, status: FULL, load: {}, items: null, itemsState: 'idle', points: [], self: [], seen: true, some: true, draw() {} });
  assert.deepEqual(labels(p.html())[0], ['Оставить', 'Показать', 'Ещё ▾']);
});

test('«Перекрасить» leaves the plan as the same choice at «Земля» does, of a whole block too; «Оставить» leaves it as it is', () => {
  let flips = 0, blocks = 0, keeps = 0, fields = 0;
  for (let seed = 1; seed < 500 && (flips < 60 || blocks < 8 || fields < 4); seed++) {
    const given = war(seed), now = planSteps({ ...given, advise: true });
    for (const g of groupsOf(now, now.hurdles).filter((g) => g.hurdles[0].mine).slice(0, 2)) {
      const ids = g.hurdles.map((h) => h.id).join(' '), ofIt = (act) => (d) => d.act === act && d.h === ids;
      const a = sky(given), b = ground(given), k = sky(given);
      if (!a.html().includes(`data-act="flip" data-h="${ids}"`)) { a.press(isAct('all')); k.press(isAct('all')); }
      a.press(ofIt('flip')); b.pick(ids, g.portal.key);
      assert.equal(a.routes.length, 1);
      assert.deepEqual([a.routes, a.said.map((s) => s.text)], [b.routes, b.said.map((s) => s.text)], `seed ${seed}`);
      a.follow();
      assert.ok(g.hurdles.every((h) => !a.ask.isOpen(h)) && a.now.hurdles.filter((h) => ids.split(' ').includes(h.id)).every((h) => h.portal && h.step), 'the virus is a step now');
      k.press(ofIt('keep')); keeps++;
      assert.deepEqual([k.routes, k.said], [[], []], 'nothing of the plan');
      assert.deepEqual(k.now.hurdles.filter(k.ask.isKept).map((h) => h.id).sort(), ids.split(' ').sort(), 'all of the block');
      flips++; if (g.hurdles.length > 1) blocks++; if (g.hurdles.some((h) => h.field)) fields++;
    }
  }
  assert.ok(flips >= 60 && blocks >= 8 && keeps === flips, [flips, blocks, fields].join());
});

test('several of one\'s own by one portal: the throws are counted once, each can be answered apart', () => {
  const p = sky(input([[T, S, 'res'], [T, others.S2, 'res'], [T, others.P1, 'res']], Object.values(others)));
  const mine = p.now.hurdles, all = new Set(mine.flatMap((h) => h.over)).size, sum = mine.reduce((s, h) => s + h.over.length, 0);
  assert.ok(all < sum, 'some of them are in the way of the same');
  assert.match(p.html(), new RegExp(`Через «T» мешают 3 линка вашей фракции.*Если оставить, не кинуть ${all} линка?<`, 's'));
  p.press((d) => d.act === 'fold' && d.fold.includes('mine')); p.press((d) => d.act === 'fold' && d.fold === st);
  p.press((d) => d.act === 'keep' && d.h === st);
  assert.deepEqual(mine.filter(p.ask.isKept).map((h) => h.id), [st]);
  // the rest go with the virus picked, the one kept goes with them: it is no question, and costs nothing
  p.pick(mine.filter((h) => h.id !== st).map((h) => h.id).join(' '), coordKey(T)); p.follow();
  assert.equal(p.ask.count(p.now), 0);
  assert.match(p.html(), /pg-fine">Всё решено\. Мешающих линков: 3\./);
  assert.equal(p.now.hurdles.filter(p.ask.isKept).length, 0);
});

test('a virus that takes down what the player keeps: told before it is picked, at the advice and at the choice, here and at «Земля»', () => {
  // T is an end of both; the other end of the second is one of a third too, so there is no way round
  const [D, E, F] = [own('D', 100, -900), own('E', 700, -700), own('F', 400, -1200)], { P1 } = others, tp = linkKey(T, P1), pf = linkKey(P1, F);
  const given = input([[T, S, 'res'], [T, P1, 'res'], [P1, F, 'res']], [P1, D, E, F]); given.shapes.push({ type: 'polyline', color: '#a24ac3', latLngs: [D, E].map(({ lat, lng }) => ({ lat, lng })) });
  const p = sky(given), of = (id) => p.now.hurdles.find((h) => h.id === id), more = () => p.press((d) => d.act === 'fold' && d.fold.includes('mine'));
  assert.ok(!/который вы оставили/.test(p.html()));
  p.pick(st, '');
  assert.equal(of(tp).advice.id, 'P1');
  assert.ok(!/С ним уйд/.test(p.html()), 'the advice spares it');
  more(); p.press((d) => d.act === 'fold' && d.fold === tp);
  assert.match(p.html(), /<option value="[^"]*">Вирус на «T» · уйдёт и оставленный линк<.*<p class="pg-warn">Вирус на «T»\. С ним уйдёт линк, который вы оставили: (S – T|T – S)</s);
  assert.ok(!/«P1»[^<]* · уйдёт/.test(p.html()));
  p.pick(pf, '');
  if (!p.html().includes('data-raze')) more();
  const at = of(tp).advice.id, text = p.html();
  assert.match(text, new RegExp(`Вирус на «${at === 'T' ? 'P1' : 'T'}»\\. С ним`), 'the other end at the choice');
  assert.match(text, new RegExp(`Советуем вирус на «${at}»</p><p class="pg-warn sky-toll" title="[^"]*">С ним уйдёт линк, который вы оставили: `));
  assert.ok(!new RegExp(`Вирус на «${at}»\\. С ним`).test(text), 'once');
  // «Земля» with the same steps
  const g = ground(given, p.ask.kept('p'));
  assert.equal(g.html().match(/Вирус на «(T|P1)»\. С ним уйдёт линк, который вы оставили: /g).length, 2);
  // picked all the same: it is told of as falling, not as kept
  p.pick(tp, coordKey(T)); p.follow();
  assert.deepEqual([p.ask.count(p.now), p.ask.isKept(of(st)), lostOf(p.now, p.ask.isKept).links], [0, false, 1]);
  assert.equal(tollText(p.now, of(st).portal, []), '');
  // several of them, a field among them
  const now = { plan: p.now.plan, standing: p.now.standing, hurdles: ['1', '2', '3', '4'].map((id) => ({ id, kept: true, portal: null, field: false, ends: [of(tp).ends[0], { key: id, name: id }] })) }, q = of(tp).ends[0];
  assert.equal(tollText(now, q, []), `С ним уйдут линки, которые вы оставили: ${['1', '2', '3'].map((n) => `${q.name} – ${n}`).join(', ')} и ещё 1`);
  now.hurdles[1].field = true; assert.match(tollText(now, q, []), /^С ним уйдут линки и поля, которые вы оставили: /);
  now.hurdles = [now.hurdles[1]]; assert.match(tollText(now, q, []), /^С ним уйдёт поле, которое вы оставили: /);
  assert.equal(tollText(now, q, now.hurdles), '', 'what the virus is for itself');
});

test('all its throws can\'t be made for a link kept: that is said in place of the price, and nothing is advised', () => {
  // S2 – T is in the way of the throw S – T is, P1 – T of another one
  const p = sky(input([[T, S, 'res'], [T, others.S2, 'res'], [T, others.P1, 'res']], Object.values(others))), s2 = p.now.hurdles.find((h) => h.id === linkKey(T, others.S2)), tp = p.now.hurdles.find((h) => h.id === linkKey(T, others.P1));
  const price = (...hs) => priceText(p.now, { hurdles: hs.map((x) => p.now.hurdles.find((h) => h.id === x.id)) });
  assert.deepEqual(s2.over, p.now.hurdles.find((h) => h.id === st).over);
  p.pick(st, '');
  assert.equal(price(s2), 'Этот линк и так не кинуть: мешает линк, который вы оставили');
  assert.match(p.html(), /<p>Этот линк и так не кинуть: мешает линк, который вы оставили</);
  assert.equal(price(tp), `Если оставить, не кинуть ${tp.over.length} ${tp.over.length > 1 ? 'линка' : 'линк'}`);
  assert.equal(price(s2, tp), price(tp), 'only what it costs besides');
  const row = labels(p.html()).find((r) => !r.includes('Перекрасить'));
  assert.deepEqual(row, ['Оставить', 'Показать', 'Ещё ▾']);
  const there = planProblems({ now: p.now, data: input([]).data, level: 8 }).filter((x) => x.code === 'stays').map((x) => x.hurdles.map((h) => h.id));
  assert.equal(there.length, 3, 'at «Земля» what is kept is apart');
  const words = (kept, ...over) => priceText({ hurdles: kept }, { hurdles: [{ over }] }), k = (field, ...over) => ({ kept: true, portal: null, field, over });
  assert.equal(words([k(false, 'a', 'b', 'c')], 'a', 'b', 'c'), 'Эти 3 линка и так не кинуть: мешает линк, который вы оставили');
  assert.equal(words([k(false, 'a'), k(false, 'b'), k(true, 'x')], 'a', 'b'), 'Эти 2 линка и так не кинуть: мешают линки, которые вы оставили');
  assert.equal(words([k(true, 'a')], 'a'), 'Этот линк и так не кинуть: мешает поле, которое вы оставили');
  assert.equal(words([{ ...k(false, 'a'), portal: {} }], 'a'), 'Если оставить, не кинуть 1 линк', 'one that falls is in the way of nothing');
});

test('the advice on a phone on its side: the name can be cut, what comes after it can\'t', () => {
  const ask = createAsk({ store: createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }) }), long = '«Старая» мельница & «Новая»', S1 = { ...S, name: long }, given = input([[S1, T, 'res']]);
  given.data.portals = given.data.portals.map((p) => (p === S ? S1 : p)); given.data.names.set(coordKey(S), long);
  const p = sky(given, { ask }); p.pick(st, coordKey(S)); p.follow();
  for (const time of [5, 9]) { ask.hear([{ kind: 'link_create', time, portals: [S, T] }]); p.follow(); }
  assert.match(all(p.it.el), /<p class="sky-advice" title="[^"]*шаг \d, как вы выбрали"><span>Вирус на ««Старая» мельница &amp; «Новая»<\/span>»: шаг \d, как вы выбрали<\/p>/);
});

test('one that falls with the virus picked for another is no question', () => {
  const given = input([[T, S, 'res'], [T, others.P1, 'res']], Object.values(others)), p = sky(given), one = p.now.hurdles.find((h) => h.id === st);
  assert.equal(p.ask.count(p.now), 2);
  p.pick(one.id, coordKey(T)); p.follow();
  assert.equal(p.ask.count(p.now), 0);
  assert.ok(!/Если оставить|data-act="keep"/.test(p.html()));
  // the list tells what it falls with, not that it stays
  const other = p.now.hurdles.find((h) => h.id !== st);
  p.press((d) => d.fold === 'done'); p.press((d) => d.act === 'fold' && d.fold.includes('mine')); p.press((d) => d.act === 'fold' && d.fold === other.id);
  // it can't be left to stand by itself: which link the virus is for is told, here and at «Земля»
  const goes = /^><option value="[^"]*" selected>Вирус на «T»<(?:(?!Оставить).)*?<\/label><p>Уйдёт с вирусом для линка (S – T|T – S)<\/p>/s, at = (html, id) => html.split(`data-raze="${id}"`)[1];
  assert.match(at(p.html(), other.id), goes);
  const [route] = JSON.parse(p.routes.at(-1)), g = ground({ ...given, route });
  for (const id of [st, other.id]) if (!g.html().includes(`data-raze="${id}"`)) g.press((d) => d.act === 'fold' && d.fold === id);
  assert.match(at(g.html(), other.id), goes);
  // the one it is for, and all of them together, can be
  for (const it of [p, g]) {
    if (!it.html().includes(`data-raze="${st}"`)) it.press((d) => d.act === 'fold' && d.fold === st);
    assert.match(at(it.html(), st).split('</label>')[0], />Оставить</);
  }
  const [both] = [...g.html().matchAll(/data-raze="([^"]* [^"]*)"/g)].map((m) => m[1]);
  assert.match(at(g.html(), both).split('</label>')[0], />Оставить</);
  assert.equal(sumOf(p.now, p.ask.isKept).flip, 1);
});

test('left standing it is told of as that: no «Всё решено», no virus for it, no ring', () => {
  const p = sky(input([[S, T, 'res'], [X, Y]]), { show: { items: new Map() } }), rings = () => p.it.targets().map(({ p: q, own: mine }) => q.id + mine).sort();
  assert.match(p.html(), /вирусов: 1\..*Нужно вирусов JARVIS/s, 'the advice counts while it is open');
  assert.equal(rings().length, 2);
  p.press(isAct('keep')); p.press(isAct('ok'));
  assert.match(p.html(), /<p class="sky-calm">Вопросов нет\. Из-за ваших линков не кинуть линков плана: 1\.</);
  assert.ok(!/Всё решено|pg-fine|вирусов|JARVIS/.test(p.html()), p.html());
  assert.match(p.html(), /Снести порталов: 1\./);
  assert.equal(rings().length, 1); assert.match(rings()[0], /false$/);
  p.press((d) => d.fold === 'done');
  assert.match(p.html(), /Остаётся: 1 линк плана не кинуть/);
  assert.ok(!/Советуем вирус/.test(p.html()));
  p.press(isAct('trace')); // what is shown is the link itself
  assert.deepEqual([p.moves.at(-1).length, p.cards.length], [2, 0]);
});

test('the choice is changed in «Решено», and back', () => {
  const p = sky(input([[S, T, 'res']])), key = p.now.hurdles[0].advice.key, more = () => { if (!p.html().includes('data-raze')) p.press((d) => d.act === 'fold' && d.fold.includes('mine')); };
  // still to be chosen: the list doesn't say it is
  more();
  assert.match(p.html(), /<option value="ask" selected>Не выбрано<\/option><option value="">Оставить</);
  p.pick(st, 'ask');
  assert.deepEqual([p.ask.count(p.now), p.routes.length], [1, 0]);
  p.pick(st, '');
  assert.deepEqual([p.ask.count(p.now), p.routes.length], [0, 0], '«Оставить» in the list is the same answer');
  p.press((d) => d.fold === 'done'); more();
  assert.match(p.html(), /<option value="" selected>Оставить</); assert.ok(!/Не выбрано/.test(p.html()));
  p.pick(st, key); p.follow();
  assert.match(p.html(), /pg-fine">Всё решено.*Вирус на «[ST]».*: шаг \d/s);
  p.pick(st, ''); p.follow();
  assert.deepEqual([p.ask.count(p.now), p.now.hurdles[0].said, p.ask.isKept(p.now.hurdles[0])], [0, undefined, true], 'it is not asked about again');
  assert.match(p.html(), /Вопросов нет\./);
});

test('asked again about what the plan has already: each answer closes it', () => {
  for (const [value, act, kept, edits] of [['T', 'flip', false, 1], ['others', 'ok', false, 1], ['T', 'keep', true, 2], ['others', 'keep', true, 2]]) {
    const p = sky(input([[S, T, 'res']]));
    p.pick(st, value === 'T' ? coordKey(T) : value); p.follow();
    p.ask.hear([{ kind: 'link_create', time: 5, portals: [S, T] }]); p.follow(); p.ask.hear([{ kind: 'link_create', time: 9, portals: [S, T] }]); p.follow();
    assert.deepEqual([p.ask.count(p.now), p.ask.why(p.now.hurdles[0])], [1, 'made']);
    assert.deepEqual(labels(p.html())[0].slice(0, 2), [value === 'T' ? 'Перекрасить' : 'Снимут другие', 'Оставить']);
    p.press(isAct(act)); if (p.routes.length > 1) p.follow();
    assert.deepEqual([p.ask.count(p.now), !!p.ask.isKept(p.now.hurdles[0]), p.routes.length], [0, kept, edits], value + act);
  }
});

test('it is of another faction now: the answer to the other question doesn\'t hold, the panel says why', () => {
  const store = createSkyMarks({ storage: createStorage().openTab().storage, bus: createBus() }), ask = createAsk({ store }), foes = input([[S, T, 'enl']]), ours = input([[S, T, 'res']]);
  let p = sky(foes, { ask }); p.press(isAct('ok'));
  p = sky(ours, { ask });
  assert.match(p.html(), /Требует решения: 1<.*Линк вашей фракции S – T.*pg-warn">Линк теперь вашей фракции<.*Советуем вирус/s);
  assert.deepEqual(labels(p.html())[0], ['Перекрасить', 'Оставить', 'Показать', 'Ещё ▾']);
  p.press(isAct('keep'));
  p = sky(foes, { ask });
  assert.match(p.html(), /Требует решения: 1<.*pg-warn">Линк теперь другой фракции<.*Снести «[ST]»: шаг/s);
  // one picked for the plan: it is in it still, and that is what is asked about
  p.pick(st, coordKey(S)); p.follow();
  assert.equal(ask.count(p.now), 0);
  const at = p;
  p = sky({ ...ours, route: JSON.parse(at.routes[0])[0] }, { ask });
  assert.match(p.html(), /Линк теперь вашей фракции<.*Вирус на «S»: шаг \d</s);
  assert.ok(!/как вы выбрали/.test(p.html()));
  const later = sky({ ...ours, route: JSON.parse(at.routes[0])[0] }, { ask: createAsk({ store }) });
  assert.match(later.html(), /Линк теперь вашей фракции<.*Вирус на «S»: шаг \d</s, 'after a reload too');
  assert.ok(!/как вы выбрали/.test(later.html()));
  p.press(isAct('flip'));
  assert.deepEqual([ask.count(p.now), p.routes.length], [0, 0]);
});

test('the throws it is in the way of are left out: it costs nothing any more', () => {
  const p = sky(input([[S, T, 'res']]));
  p.press(isAct('keep'));
  assert.equal(lostOf(p.now, p.ask.isKept).throws, 1);
  p.press((d) => d.fold === 'done'); p.press((d) => d.act === 'fold' && d.fold.includes('mine')); p.press(isAct('skip')); p.follow();
  assert.deepEqual([p.now.hurdles.length, lostOf(p.now, p.ask.isKept)], [0, null]);
  assert.match(p.html(), /Плану ничего не мешает/);
});

test('a field of one\'s own left standing', () => {
  const wide = [own('W1', -900, -300), own('W2', 1900, -300), own('W3', 500, 2500)], given = input([]); given.data.fields = [{ id: 'f', faction: 'res', v: wide }]; given.data.portals.push(...wide);
  const p = sky(given), [h] = p.now.hurdles;
  assert.ok(h?.field && h.mine);
  assert.equal(priceText(p.now, { hurdles: [h] }), `Если оставить, не кинуть ${h.over.length} линка`);
  p.press(isAct('keep'));
  assert.match(p.html(), new RegExp(`Из-за ваших полей не кинуть линков плана: ${h.over.length}\\.`));
  assert.equal(adviceText(p.now, { hurdles: [h] }, { kept: true }), `Остаётся: ${h.over.length} линка плана не кинуть`);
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
  // asked for only while something waits
  const rest = (open, more) => { const { text, buttons } = restText({ empty: false, own: 0, ...n, open, ...more }, {}); return [text, buttons[0].label]; };
  assert.deepEqual([rest(2), rest(0), rest(null), rest(0, { lost: { throws: 1, links: 1, fields: 0 } })],
    [['Их нужно убрать или обойти.', 'Что делать'], ['Решения можно посмотреть и изменить в «Небе».', 'Показать'], ['', 'Показать'], ['Решения можно посмотреть и изменить в «Небе».', 'Показать']]);
});
test('a large plan, its nearest steps are seen: no «?», but nothing is said of all of it, at the place and on the strip', () => {
  const n = { empty: false, own: 0, open: 0, links: 1, fields: 0, unchecked: false, partly: true, asOf: 0 }, title = (more) => restText({ ...n, ...more }, {})?.title;
  assert.deepEqual([n, { ...n, links: 0 }, { ...n, open: 1 }, { ...n, unchecked: true, asOf: THEN }, { ...n, lost: { throws: 3, links: 1, fields: 0 } }].map(placeNote),
    ['Из найденного всё решено. Проверено не всё', 'Среди проверенного помех нет', 'Ждут решения: 1. Проверено не всё', 'Из найденного всё решено. Проверено не всё', 'По найденному вопросов нет. Проверено не всё. Из-за ваших линков не кинуть линков плана: 3']);
  assert.deepEqual([title(), title({ unchecked: true, asOf: THEN }), title({ links: 0 })], ['Мешают линки: 1, всё решено, проверено не всё', 'Мешают линки: 1, всё решено, проверено не всё', undefined]);
});
test('no question is open, but links of one\'s own stay: said on top, at the place and on the strip', () => {
  const lost = { throws: 3, links: 2, fields: 0 }, n = { open: 0, links: 7, fields: 0, lost }, all = 'Из-за ваших линков не кинуть линков плана: 3';
  assert.deepEqual([calmText(n, { seen: true, some: true }), calmText(n, { some: true }), calmText(n, { seen: true, asOf: THEN })],
    [`Вопросов нет. ${all}.`, `По найденному вопросов нет. Проверено не всё. ${all}.`, `На 13:55 вопросов нет. ${all}.`]);
  assert.deepEqual([n, { ...n, unchecked: true }, { ...n, unchecked: true, asOf: THEN }, { ...n, open: 2 }].map(placeNote),
    [`Вопросов нет. ${all}`, `По найденному вопросов нет. Проверено не всё. ${all}`, `На 13:55 вопросов нет. ${all}`, 'Ждут решения: 2']);
  const title = (more) => restText({ empty: false, own: 0, ...n, ...more }, {}).title;
  assert.deepEqual([title(), title({ unchecked: true }), title({ unchecked: true, asOf: THEN }), title({ open: 2 })],
    ['Мешают линки: 7, не кинуть линков плана: 3', 'Мешают линки: 7, не кинуть линков плана: 3, проверено не всё', 'Мешают линки: 7, не кинуть линков плана: 3, проверено в 13:55', 'Мешают линки: 7, ждут решения: 2']);
  assert.match(calmText({ ...n, lost: { throws: 3, links: 1, fields: 1 } }, { seen: true }), /ваших линков и полей/);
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
    const given = input([[...stray, 'res'], [A, B, 'res'], [A, C, 'res']], [P]), p = sky({ ...given, thrown: [linkKey(A, B), linkKey(A, C)] });
    assert.equal(p.now.hurdles.find((h) => h.id === ap).advice.id, 'P');
    const more = (it) => it.press((d) => d.act === 'fold' && d.fold.includes('mine')); more(p);
    assert.match(p.html(), />Вирус на «P» · советуем</);
    assert.match(p.html(), />Вирус на «A» · упадут 2 линка плана</);
    assert.match(p.html(), /<p class="pg-warn">Вирус на «A»\. С ним упадут 2 линка плана, их кинете заново</);
    assert.ok(!/«P»[^<]*упад/.test(p.html()));
    // where nothing of the plan stands there is nothing to tell of
    const bare = sky(input([[...stray, 'res']], [P])); more(bare);
    assert.ok(!/упад/.test(bare.html()));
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

test('В4: a link gone round is answered at «Небо» for as long as the order goes round it; gone, «Земля» offers the old order with its price', () => {
  // D takes a link from every corner; the one of A is crossed by S1 – T1, and so is a side
  const D = own('D', 520, 330), S1 = own('S1', 150, 330), T1 = own('T1', 330, 100), stray = linkKey(S1, T1);
  const given = input([[S1, T1, 'res']], [D, S1, T1]);
  given.shapes.push(...[A, B, C].map((p) => ({ type: 'polyline', color: '#a24ac3', latLngs: [p, D].map(({ lat, lng }) => ({ lat, lng })) })));
  const now = planSteps(given), h = now.hurdles.find((x) => x.id === stray), whole = { ...given.data, observedAt: 1, bbox: { w: 30, s: 50, e: 45, n: 60 }, lod: { has_portals: true, min_link_length_m: 0 }, truncated: {} };
  const { route, shapes } = goRound(given, now, whole, h).change, round = { ...given, route, shapes };
  const p = sky(round);
  assert.equal(p.ask.count(p.now), 0); assert.match(p.html(), /Вопросов нет\. Из-за ваших линков не кинуть линков плана: 2/);
  assert.equal(sky(given).ask.count(now), 1, 'taken back it is a question');
  const free = { ...round, data: { ...given.data, links: [] } }, g = ground(free);
  assert.match(g.html(), /Сбросить порядок · путь/); assert.ok(!/обходит/.test(g.html()), 'not seen yet');
  const shown = (seen) => { g.it.update({ input: free, now: planSteps(free), problems: [], status: FULL, items: null, keysState: 'ready', stock: null, level: 8, progress: [0, 6], seen, draw() {} }); return g.html(); };
  const text = shown(true);
  assert.match(text, /Порядок обходит линк «(S1|T1)» – «(S1|T1)», а его больше нет.*>Вернуть прежний порядок · путь [^<]*</s, text);
  assert.ok(!/Сбросить порядок/.test(text), 'once');
  g.press(isAct('unorder'));
  assert.equal(JSON.parse(g.routes.at(-1))[0], null); assert.match(g.said.at(-1).text, /^Порядок перестроен/);
});
