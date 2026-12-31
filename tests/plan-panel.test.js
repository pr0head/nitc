// «Параметры» as they are shown, the steps of a new plan and what the host of both does with the map
import test from 'node:test';
import assert from 'node:assert/strict';
import { L, map } from './fixtures/page.js';

const { createParams, createSteps } = await import('../src/plugins/plan-params.js');
const { emptyRecipe, cleanRecipe, recipeOf } = await import('../src/plugins/plan-recipe.js');
const { KINDS } = await import('../src/plugins/plan-types.js'), ZONES_MAX = KINDS.nest.zones.most;
const { recalc } = await import('../src/plugins/plan-recalc.js');
const { figures, numbersOf, outsideZone } = await import('../src/plugins/plan-figures.js');
const { sideIds, readPlan, writePlan } = await import('../src/plugins/plan-format.js');
const { changeRoute } = await import('../src/plugins/plan-route.js');
const { planSteps } = await import('../src/plugins/plan-steps.js');
const { coordKey } = await import('../src/game/link-rules.js');
const { district, portalAt } = await import('./fixtures/districts.js');
const { middle } = await import('./fixtures/calc-run.js');

const D = district({ n: 30, side: 1500, seed: 5, neutral: 0 }), hub = middle(D);
function star(said = {}) {
  const got = recalc({ recipe: emptyRecipe('star', { ring: D.ring, base: [hub], ...said }), plan: { shapes: [], route: null, area: null }, data: D, faction: 'res' });
  return { type: 'star', ...got.next };
}
const stepsOf = (p) => planSteps({ shapes: p.shapes, route: p.route, faction: 'res', data: D });

function panel(plan, more = {}) {
  const work = { busy: null, ask: null, error: null, last: null, edits: null, changed: false, close() {}, ...more }, fits = [], cards = [], shown = [];
  let box = null;
  const recipe = () => ({ ...recipeOf(plan), ...more.recipe });
  const it = createParams({ map, dock: { add: (_, o) => { box = o.el; }, fit: (p, how) => fits.push([p, how]), toPortal: (p) => shown.push(p), setFold() {} }, ov: {}, pane: 'p', nameAt: () => '', idAt: (p) => p.id, card: (p) => cards.push(p), plan: () => plan, recipe, work,
    numbers: () => ({ fresh: more.fresh ?? true, now: numbersOf(stepsOf(plan), recipe()) }), known: () => (more.known === undefined ? 30 : more.known), portalAt: () => ({}), pick() {}, undo() {}, goTo() {}, flash() {}, tooBig: () => null, pale() {}, beyond: () => more.beyond ?? [], begun: () => !!more.begun });
  it.show();
  const [state, sum, body] = box.firstChild.kids, foot = box.kids.find((k) => k.className === 'pp-foot');
  const press = (act, v) => { const b = { dataset: { act, v }, getAttribute: () => null }; box.fire('click', { target: { closest: (sel) => (sel.startsWith('button') ? b : null) }, preventDefault() {} }); };
  return { it, work, fits, cards, shown, state, sum, body, foot, press };
}

test('the numbers under the first line: the portals and the experience; those of the drawing there is while another anchor is worked out', () => {
  const p = star(), n = figures(stepsOf(p), recipeOf(p)), shown = panel(p);
  assert.equal(n.ap, n.links * 313 + n.fields * 1250);
  assert.ok(shown.sum.innerHTML.includes(`Порталов в зоне: 30, в плане: 30, ≈ ${n.ap.toLocaleString('ru-RU')} AP</p>`), shown.sum.innerHTML);
  assert.equal(shown.sum.classes.has('pp-old'), false);
  shown.it.hide();
  const other = panel(p, { changed: true, fresh: false, recipe: { base: [D.portals.find((q) => q !== hub)] } });
  assert.match(other.sum.innerHTML, /^<p class="pp-main">Полей: /);
  assert.equal(other.sum.classes.has('pp-old'), true, 'numbers being counted anew are pale');
});

test('how many portals the zone holds is kept from the calculation: the map needn\'t show all of it', () => {
  const p = star(), sum = (more, plan = p) => { const s = panel(plan, more); s.it.hide(); return s.sum.innerHTML; };
  assert.equal(p.area.held[1], 30);
  assert.match(sum({ known: null }), /Порталов в зоне: 30, в плане: 30, ≈/);
  assert.match(sum({ known: 12 }), /Порталов в зоне: 30, в плане: 30, ≈/, 'as it was counted, whatever part of it is seen');
  // the zone is another now: by the map, and without it only what the plan has
  const ring = recipeOf(p).ring.map((q, i) => (i ? q : { ...q, lat: q.lat + 0.001 }));
  assert.match(sum({ known: 31, recipe: { ring } }), /Порталов в зоне: 31, /);
  assert.match(sum({ known: null, recipe: { ring } }), />Порталов в плане: \d+, ≈/);
  // a plan worked out before it was kept
  const { held, ...area } = p.area;
  assert.match(sum({ known: null }, { ...p, area }), />Порталов в плане: 30, ≈/);
});

test('the way is that of the calculation till the map has shown every portal of the plan, unless the plan is another now or begun', () => {
  const p = star(), full = stepsOf(p), { path } = numbersOf(full, recipeOf(p)), near = (x) => assert.ok(Math.abs(x - path) < 0.1, `${x}, ${path}`);
  near(p.area.held[3]);
  const now = { ...full, total: { ...full.total, path: path - 700 } }, of = (more = {}, q = p) => numbersOf(now, recipeOf(q), { shapes: q.shapes, route: q.route, whole: () => false, ...more }).path;
  near(of());
  // as it comes out of the storage or from another player, and in another colour
  const read = readPlan(writePlan({ id: 'pabcdefgh', name: 'n', updated: 1, past: [], ...p })), got = read.plan ?? read;
  near(of({}, { ...got, shapes: got.shapes.map((s) => ({ ...s, color: '#ffffff' })) }));
  const last = full.plan.portals.at(-1).key;
  near(of({ whole: (key) => key !== last }));
  for (const more of [{ whole: () => true }, { begun: true }, { shapes: p.shapes.slice(1) }, { route: changeRoute(p.route, (o, note) => { o.end = note(D.portals[3]); }) }]) assert.equal(of(more), path - 700, Object.keys(more)[0]);
  // counted, but not the way: something was thrown by then
  assert.equal(of({}, { ...p, area: { ...p.area, held: p.area.held.slice(0, 2) } }), path - 700);
});

test('the card of the comparison tells what of it is what on the map; the map has it so', () => {
  const p = star(), next = star({ way: 'wheel' });
  const result = { better: true, next, was: { fields: 9, links: 9, path: 9000 }, stats: { fields: 8, links: 8, path: 8000 }, lost: { edits: 'links', order: null, marks: 0, late: 0, arrows: 0, edges: [], away: [], roles: 0, skips: 0, gone: 7, added: 0 } };
  const shown = panel(p, { ask: { result } });
  assert.match(shown.state.innerHTML, /Линки на карте: <span><i class="pp-gone"><\/i>исчезнут: 7<\/span><\/p>/, 'what there is none of is not named');
  assert.match(shown.foot.innerHTML, /data-act="apply".*data-act="keep"/);
  const drawn = [...map.layers].flatMap((g) => g.getLayers?.() ?? []).filter((l) => l instanceof L.Polyline && !(l instanceof L.Polygon));
  assert.ok(drawn.some((l) => l.options.color === '#ff6b6b' && l.options.dashArray), 'links to go are dashed');
  shown.it.hide();
});

test('a refusal that taking down would end has its button; the hint of where the anchors are looked for is there while one is the app\'s', () => {
  const p = { type: 'nest', shapes: [], route: null, area: cleanRecipe(emptyRecipe('nest', { ring: D.ring })) }, of = (helps) => { const s = panel(p, { error: { code: 'enemy', name: 'Кафе', helps } }); s.it.hide(); return s.state.innerHTML; };
  assert.match(of(true), /data-act="raze" data-v="1">Планировать снос</);
  assert.doesNotMatch(of(false), /<button/);
  const nest = (base) => { const s = panel({ type: 'nest', shapes: [], route: null, area: cleanRecipe(emptyRecipe('nest', { ring: D.ring, base })) }); s.it.hide(); return s.body.innerHTML; };
  const [a, b] = D.portals, text = /ищет опорники внутри зоны/;
  assert.match(nest([{ ...a, auto: true }, { ...b, auto: true }]), text);
  assert.match(nest([a, { ...b, auto: true }]), /<small>выбран вручную<[^]*<small>подобран<[^]*ищет опорники внутри зоны/);
  assert.doesNotMatch(nest([a, b]), text);
  // in the order of the steps
  assert.ok(nest([a, b]).indexOf('Зона вершин') < nest([a, b]).indexOf('Основание'));
});

test('«Мешающие линки» changed: the anchors the app has picked are picked anew, not the player\'s, nor under links thrown, nor among too many', () => {
  const [a, b] = D.portals.map(({ lat, lng, id }) => ({ lat, lng, id })), auto = (p) => ({ ...p, auto: true });
  const changed = (base, more = {}, capture = false) => {
    const said = [], s = panel({ type: 'nest', shapes: [], route: null, area: cleanRecipe(emptyRecipe('nest', { ring: D.ring, base, capture })) }, { change: (...args) => said.push(args), ...more });
    s.press('raze', capture ? '' : '1'); s.it.hide();
    const [[, next, what]] = said;
    return [next.capture, next.base.map((p) => p.id), !!what];
  };
  assert.deepEqual(changed([auto(a), auto(b)]), [true, [], true]);
  assert.deepEqual(changed([auto(a), auto(b)], {}, true), [false, [], true], 'and back: those of the other faction are no good then');
  assert.deepEqual(changed([a, auto(b)]), [true, [a.id], true]);
  assert.deepEqual(changed([a, b]), [true, [a.id, b.id], false]);
  assert.deepEqual(changed([auto(a), auto(b)], { begun: true }), [true, [a.id, b.id], false]);
  assert.deepEqual(changed([auto(a), auto(b)], { known: KINDS.nest.picks + 1 }), [true, [a.id, b.id], false]);
  assert.deepEqual(changed([a, auto(b)], { known: KINDS.nest.picks + 1 }), [true, [a.id], true], 'one is found among any number');
});

test('what stands in the way: said with its reason, «Снести» only for what is out of the zone; what was agreed to is listed and taken back', () => {
  const far = [{ lat: 1, lng: 2, name: '<i>Икс' }, { lat: 3, lng: 4 }], own = [{ lat: 5, lng: 6, name: 'Наш' }, { lat: 7, lng: 8, name: 'Свой' }], said = [];
  const stands = [{ more: 5, why: 'far', at: far[0], links: [far] }, { more: 2, why: 'own', at: own[0], links: [own] }, { more: 1, why: 'far', at: far[0], links: [far, [far[0], own[0]]] }], area = (r) => cleanRecipe(emptyRecipe('nest', { ring: D.ring, base: D.portals.slice(0, 2), ...r }));
  const show = (r) => panel({ type: 'nest', shapes: [], route: null, area: area(r) }, { last: { stats: { stands } }, change: (...args) => said.push(args) }), s = show({ capture: true }), html = s.body.innerHTML;
  assert.match(html, /План обходит линк «&lt;i&gt;Икс» – портал без названия: оба конца вне зоны\. Без него слоёв больше: \+5</);
  assert.match(html, /План не сносит линк «Наш» – «Свой»: он вашей фракции\. Без него слоёв больше: \+2</);
  assert.match(html, /План обходит линки портала «&lt;i&gt;Икс»: портал вне зоны\. Без них слоёв больше: \+1</);
  assert.deepEqual([...html.matchAll(/data-act="down" data-v="(\d)"/g)].map((m) => m[1]), ['0', '2']);
  s.press('stand', '0');
  assert.deepEqual([s.fits.at(-1)[0], s.shown], [far, []], 'one link: the whole of it, not of the plan');
  assert.match(s.body.innerHTML, /data-act="stand" data-v="0" aria-pressed="true"[^]*data-act="stand" data-v="1" aria-pressed="false"/);
  s.press('stand', '2');
  assert.deepEqual([s.fits.length, s.shown], [1, [far[0]]], 'links of a portal: the portal told of');
  s.press('stand', '2');
  assert.deepEqual([s.fits.length, s.shown.length, /data-act="stand"[^>]*aria-pressed="true"/.test(s.body.innerHTML)], [1, 1, false], 'pressed again: the map stays, nothing is lit');
  s.press('down', '0'); s.it.hide();
  assert.deepEqual(said.at(-1)[1].down.map(({ lat, lng }) => [lat, lng]), [[1, 2]]);
  const bare = panel({ type: 'nest', shapes: [], route: null, area: area({ capture: true }) }, { last: { stats: { stands: [{ more: 4, why: 'far', at: far[1], links: [[far[1], { lat: 9, lng: 9 }]] }] } } });
  bare.it.hide();
  assert.match(bare.body.innerHTML, /План обходит чужой линк: оба конца вне зоны\. Без него слоёв больше: \+4</, 'no names, and none are made up');
  const t = show({ capture: true, down: [far[0]] });
  assert.match(t.body.innerHTML, /Снос за зоной<[^]*&lt;i&gt;Икс[^]*data-act="nodown" data-v="0"/);
  t.press('nodown', '0'); t.it.hide();
  assert.deepEqual(said.at(-1)[1].down, []);
  const round = show({ down: [far[0]] }); round.it.hide();
  assert.doesNotMatch(round.body.innerHTML, /План обходит|Снос за зоной/);
});

test('«Показать план» stands right under the numbers, above what the plan is made of, in every type', () => {
  for (const type of Object.keys(KINDS).filter((t) => KINDS[t].mode)) {
    const s = panel({ type, shapes: [], route: null, area: cleanRecipe(emptyRecipe(type, { ring: D.ring, base: D.portals.slice(0, KINDS[type].anchors) })) }); s.it.hide();
    const html = s.body.innerHTML;
    assert.ok(html.indexOf('data-act="fit"') >= 0 && html.indexOf('data-act="fit"') < html.indexOf('<h4>'), type);
    assert.equal(html.split('data-act="fit"').length, 2, type);
  }
});

test('one of a few numbers, above the zone: the one drawn is on, one that can\'t be had is off, and a press gives the number', () => {
  const d = district({ n: 45, side: 1400, seed: 2 }), made = (levels) => { const recipe = emptyRecipe('mosaic', { ring: d.ring, levels }), got = recalc({ recipe, plan: { shapes: [], route: null, area: null }, data: d, faction: 'res' }); return [{ type: 'mosaic', ...got.next }, got]; };
  const [p, last] = made(4), changes = [], change = (message, next) => changes.push([message, next.levels]);
  const show = (plan, more) => { const s = panel(plan, { change, still: true, ...more }); s.it.hide(); return s; };
  const buttons = (s) => [...s.body.innerHTML.matchAll(/data-act="levels" data-v="(\d)" class="(\w*)"[^>]*?( disabled)?>/g)].map(([, v, on, off]) => v + (on && '+') + (off ? '-' : ''));
  const s = show(p, { last });
  assert.deepEqual(buttons(s), ['3', '4+']);
  assert.ok(s.body.innerHTML.indexOf('data-act="levels"') < s.body.innerHTML.indexOf('<h4>Зона</h4>'));
  assert.match(s.body.innerHTML, /3 слоя встанут [^<]*, путь около/);
  s.press('levels', '3'); s.press('levels', '4');
  assert.deepEqual(changes, [['Слоёв как было', 3]]);
  assert.deepEqual(buttons(show(p, { last: null })), ['3', '4+'], 'after the page is loaded again');
  assert.deepEqual(buttons(show(p, { last, begun: true })), ['3-', '4+']);
  assert.doesNotMatch(show(p, { last, begun: true }).body.innerHTML, /встанут/);
  // nothing came of «Пересчитать»: the drawing is the one there was; of another number asked for that number is on
  assert.deepEqual(buttons(show(p, { last: null, error: { code: 'load' } })), ['3', '4+']);
  assert.deepEqual(buttons(show(p, { last: null, error: { code: 'load' }, changed: true, recipe: { levels: 3 } })), ['3+', '4']);
  // three asked for and not worked out yet
  assert.deepEqual(buttons(show(p, { last: null, busy: { phase: 'count' }, recipe: { levels: 3 } })), ['3+', '4']);
  // four were asked for and three have come out: it is seen without the last calculation, too
  const [q] = made(3), few = show(q, { last: null, recipe: { levels: 4 } });
  assert.deepEqual(buttons(few), ['3+', '4-']);
  assert.match(few.sum.innerHTML, /4 слоя в этой зоне не выходят, построено 3/);
  assert.doesNotMatch(show(q, { last: null, recipe: { levels: 4 }, begun: true }).sum.innerHTML, /не выходят/);
});

test('where the map shows no portals the panel asks to come closer, not to press them', () => {
  const p = star(), hint = () => { const s = panel(p); s.it.hide(); return /Исключённые порталы<\/h4><p class="pp-hint">([^<]*)/.exec(s.body.innerHTML)[1]; };
  assert.equal(hint(), 'Нет. Нажмите портал на карте, чтобы исключить его. Исключённый портал противника план не сносит');
  map.zoom = 13;
  assert.equal(hint(), 'Нет. Чтобы исключить портал, приблизьте карту и нажмите его. Исключённый портал противника план не сносит');
  map.zoom = 15;
});

test('a portal of the plan outside the zone: said, with a button to take it in, and in the question what becomes of its links', () => {
  const p = star(), far = { lat: 55.9, lng: 37.9 }, said = (more) => { const s = panel(p, more); s.it.hide(); return s; };
  assert.doesNotMatch(said({}).body.innerHTML, /вне зоны/);
  assert.match(said({ beyond: [far] }).body.innerHTML, /Портал вне зоны<\/span><button[^>]*data-act="take">Включить в зону/);
  assert.match(said({ beyond: [far, D.portals[1]] }).body.innerHTML, /Вне зоны порталов плана: 2</);
  assert.doesNotMatch(said({ beyond: [far], busy: { phase: 'calc', since: null, progress: 0 } }).body.innerHTML, /вне зоны/, 'not while it is being worked out');
  const none = { edits: 'links', marks: 0, order: null, late: 0, arrows: 0, edges: [], away: [], roles: 0, skips: 0, gone: 1, added: 1 }, n = { fields: 5, links: 9, path: 100, barred: 0 };
  const ask = { result: { better: true, was: n, stats: n, lost: none, next: { shapes: p.shapes } } }, inPlan = p.shapes[0].latLngs[0];
  // one that stays in the new drawing loses nothing
  assert.match(said({ ask, beyond: [far, inPlan] }).state.innerHTML, /Портал вне зоны, линков с ним не останется/);
  assert.doesNotMatch(said({ ask, beyond: [inPlan] }).state.innerHTML, /вне зоны/);
});

test('the portals of the plan in no zone: the anchor of a star is one, those of a nest are not, nor what is thrown', () => {
  const p = star(), r = recipeOf(p), all = new Set(p.shapes.flatMap((s) => s.latLngs).map(coordKey)), tiny = { ...r, ring: [[0, 0], [0, 1e-5], [1e-5, 0]].map(([y, x]) => ({ lat: 10 + y, lng: 10 + x })) };
  assert.deepEqual(outsideZone(p.shapes, r), []);
  assert.equal(outsideZone(p.shapes, tiny).length, all.size);
  assert.equal(outsideZone(p.shapes, { ...tiny, type: 'nest' }).length, all.size - 1);
  assert.deepEqual(outsideZone(p.shapes, tiny, [...sideIds(p.shapes)]), []);
  assert.deepEqual(outsideZone(p.shapes, { ...r, ring: null }), []);
});

test('the name of a portal left out shows it and opens its card; one whose id nobody knows is a name alone', () => {
  const p = star(), [a, b] = D.portals, s = panel(p, { recipe: { out: [{ ...a, name: '<b>Кафе' }, { lat: b.lat, lng: b.lng, name: 'Мост' }] } }), html = s.body.innerHTML;
  s.press('card', '0'); s.it.hide();
  assert.deepEqual([s.shown.length, s.cards.map((c) => c.id)], [1, [a.id]], 'the map goes to it too');
  assert.match(html, /data-act="card" data-v="0" title="Показать портал">&lt;b&gt;Кафе<\/button>/);
  assert.doesNotMatch(html, /data-act="card" data-v="1"/);
  assert.match(html, /<b title="Мост">Мост<\/b>/);
});

// ---- the steps of a new plan ----
function making(type, held, more = {}) {
  const said = [], out = [];
  let state = { id: 1, type, path: [0] }, p = null;
  const steps = createSteps({ map, ov: {}, pane: 'p', portalAt: () => ({ p }), seesPortals: () => true, enemy: (q) => held.includes(q), reach: () => Infinity, tooBig: () => 'big', count: () => 30, look: async () => null, hint() {}, ...more,
    flash: (text) => said.push(text), done: (r) => out.push(r),
    go(ev) { state = { ...state, path: ev.type === 'back' ? state.path.slice(0, -1) : [...state.path, ev.step] }; steps.at(state); } });
  steps.at(state);
  return { steps, said, out, pick(q) { p = q; steps.tap({ lat: q.lat, lng: q.lng }); }, back() { state = { ...state, path: state.path.slice(0, -1) }; steps.at(state); },
    close() { for (const q of D.ring) steps.tap(q); steps.close(); return out.at(-1); } };
}
test('an anchor the other faction holds turns the taking down on, another one picked instead turns it off again', () => {
  const [bad, good, second] = D.portals, told = 'Портал держит противник, поэтому включено «Планировать снос»', u = making('nest', [bad]);
  u.close();
  u.pick(bad);
  assert.equal(u.said.at(-1), told, 'said at the step it leads to');
  u.back();
  assert.equal(u.said.at(-1), null, 'and hushed with the step');
  u.pick(good); u.pick(second);
  assert.equal(u.said.at(-1), null);
  assert.equal(u.out.at(-1).capture, false);
  // a star has everything taken down anyway, and it isn't asked about; its anchor is in the zone
  const s = making('star', [bad]), out = making('star', []);
  s.pick(bad);
  assert.ok(!s.said.includes(told));
  assert.equal(s.close().capture, true);
  out.pick(portalAt('far', 9000, 9000)); out.close();
  assert.deepEqual([out.said.at(-1), out.out.length], ['Опора должна быть внутри зоны', 0]);
  // of two anchors one is enough, whichever
  const n = making('nest', [bad]);
  n.close(); n.pick(good); n.pick(bad);
  assert.equal(n.out.at(-1).capture, true);
  assert.equal(n.said.at(-1), told, 'of the last one, over the plan made');
  n.pick(second);
  assert.equal(n.out.at(-1).capture, false);
  const m = making('nest', [bad]);
  m.close(); m.pick(bad); m.pick(good);
  assert.equal(m.out.at(-1).capture, true);
});

test('a nest: the zone first, then the anchors by hand or by the app; both by the app only among as many as it can look through, and that is said before', async () => {
  const [a, b] = D.portals, press = (u, label) => u.steps.say().buttons.filter(Boolean).find((x) => x.label === label), out = (u) => u.out.map((r) => r.base.map((p) => p.id));
  const u = making('nest', []);
  assert.match(u.steps.say().title, /^Зона вершин/);
  u.close();
  assert.deepEqual([u.steps.say().title, u.steps.say().text], ['Основание, 1 из 2', 'В зоне 30 порталов. Нажмите первый опорник или доверьте выбор приложению']);
  press(u, 'Подобрать оба').onClick();
  u.pick(a);
  assert.equal(u.steps.say().text, 'Нажмите второй опорник или доверьте выбор приложению');
  press(u, 'Подобрать второй').onClick();
  u.pick(b);
  assert.deepEqual(out(u), [[], [a.id], [a.id, b.id]]);
  assert.ok(u.out.every((r) => r.ring.length === D.ring.length));
  // back at the zone its points are all there
  u.back(); u.back();
  assert.equal(u.steps.say().title, `Зона вершин. Точек: ${D.ring.length}`);
  // too many: the button says why and does nothing, the anchors are the player's
  const { picks } = KINDS.nest, many = making('nest', [], { count: () => picks + 1 }), at = making('nest', [], { count: () => picks });
  many.close(); at.close();
  assert.equal(!!press(at, 'Подобрать оба').off, false);
  assert.equal(press(many, 'Подобрать оба').off, true);
  assert.equal(many.steps.say().text, `В зоне ${picks + 1} портал, оба опорника подбираем до ${picks}. Нажмите первый опорник`);
  press(many, 'Подобрать оба').onClick();
  assert.deepEqual([many.said.at(-1), many.out.length], [`Чтобы подобрать оба, вернитесь на шаг и уменьшите зону: нужно не больше ${picks} порталов`, 0]);
  many.pick(a);
  assert.equal(!!press(many, 'Подобрать второй').off, false, 'the second one is found among as many as there are');
  // the map on screen doesn't tell: a load is asked once for a zone, and dropped with the steps
  const asked = [], hints = [];
  let got;
  const far = making('nest', [], { count: () => null, look: (r, signal) => { asked.push(signal); return new Promise((done) => { got = done; }); }, hint: () => hints.push(1) });
  far.close();
  assert.equal(far.steps.say().text, 'Нажмите первый опорник или доверьте выбор приложению', 'not known yet');
  const before = hints.length;
  got(picks + 5); await new Promise((done) => setTimeout(done));
  assert.ok(hints.length > before);
  assert.equal(press(far, 'Подобрать оба').off, true);
  far.pick(a); far.back();
  assert.equal(asked.length, 1);
  const gone = making('nest', [], { count: () => null, look: (r, signal) => { asked.push(signal); return new Promise(() => {}); } });
  gone.close(); gone.steps.at(null);
  assert.equal(asked.at(-1).aborted, true);
  // one that failed says nothing, and the plan can be made
  const failed = making('nest', [], { count: () => null, look: async () => { throw new Error('no'); } });
  failed.close(); await new Promise((done) => setTimeout(done));
  press(failed, 'Подобрать оба').onClick();
  assert.equal(failed.out.length, 1);
});

// ---- the host ----
test('a plan just made is fitted to the screen once, unless the map was moved meanwhile; a change leaves the map where it is', async () => {
  const { createParamsHost } = await import('../src/plugins/draw-params.js'), { me } = await import('../src/state/me.js');
  me.agent ??= { faction: 'res' };
  globalThis.Worker = class { terminate() { this.dead = true; } postMessage(input) { setTimeout(() => { if (!this.dead) this.onmessage({ data: { result: recalc({ ...input, data: { ...input.data, whole: () => 1, since: () => 1 } }) } }); }); } };
  const { phone } = await import('../src/ui/phone.js');
  for (const [moved, small] of [[false, false], [false, true], [true, false]]) {
    phone.matches = small;
    let plan = { id: 'p' + moved + small, type: 'star', shapes: [], route: null, area: cleanRecipe(emptyRecipe('star', { ring: D.ring, base: [hub] })) };
    const fits = [], work = (next) => { plan = { ...plan, ...next }; }, plans = { active: () => plan };
    map.view = 'here';
    const host = createParamsHost({ map, engine: { getData: () => D }, plans, dock: { add() {}, fit: (points, how) => fits.push([points, how]), say() {}, retract() {}, setFold() {} }, ov: {}, pane: 'p',
      book: { shapes: [], change: (_, area) => { plan = { ...plan, area: cleanRecipe(area) }; }, work },
      crosses: { zone: async () => { if (moved) map.view = 'there'; return { status: 'ready', data: { ...D, observedAt: Date.now() } }; }, facts: () => ({ thrown: [], tasks: new Map(), keys: null }), numbers: null, update() {} },
      snap: { nearest: () => ({}), targets: () => [] }, names: { at: () => null }, color: () => '#a24ac3', go() {}, undo() {}, redraw() {}, pale() {}, flash() {}, hint() {} });
    const settled = async (made) => { for (let i = 0; i < 200 && !made(); i++) await new Promise((done) => setTimeout(done, 10)); await new Promise((done) => setTimeout(done, 20)); };
    host.open({ fresh: true });
    await settled(() => plan.shapes.length);
    assert.ok(plan.shapes.length, 'it is worked out');
    assert.equal(fits.length, moved ? 0 : 1);
    if (!moved) {
      const [points, how] = fits[0], ends = new Set(plan.shapes.flatMap((s) => s.latLngs.map(coordKey)));
      assert.ok(points.length > D.ring.length, 'the zone and the portals');
      // on a phone, either way up, not so far out that no portal is seen, and one of the plan is there
      assert.equal(how.minZoom, small ? 15 : undefined);
      assert.equal(!!how.middle && ends.has(coordKey(how.middle)), small);
    }
    host.hide();
    phone.matches = false;
  }
});

test('the zones in the panel: a name to go to, a pencil and, if there are others, a cross; the last of them allowed is told of', () => {
  const zone = (d) => D.ring.map(({ lat, lng }) => ({ lat: lat + d, lng })), body = (n, names) => {
    const s = panel({ type: 'nest', shapes: [], route: null, area: cleanRecipe(emptyRecipe('nest', { ring: D.ring, rings: Array.from({ length: n - 1 }, (_, k) => zone((k + 1) / 50)), names })) }); s.it.hide(); return s.body.innerHTML; };
  const acts = (html, act) => html.split(`data-act="${act}"`).length - 1, one = body(1), two = body(2, ['', '<i>Юг']), all = body(ZONES_MAX);
  assert.deepEqual([one, two, all].map((h) => ['see', 'name', 'nozone', 'zone'].map((a) => acts(h, a))), [[1, 1, 0, 1], [2, 2, 2, 1], [ZONES_MAX, ZONES_MAX, ZONES_MAX, 0]]);
  assert.match(two, />Зона 1<.*>&lt;i&gt;Юг</);
  assert.match(all, new RegExp(`не больше ${ZONES_MAX} зон`)); assert.doesNotMatch(two, /не больше/);
  assert.doesNotMatch(one + two, /заново/);
});
