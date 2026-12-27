// «Параметры» as they are shown, the steps of a new plan and what the host of both does with the map
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
  'export const load = (url, ctx, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx));'));
// a page with nothing in it but what is written there
const made = [];
const el = () => { const it = { style: { setProperty() {} }, dataset: {}, innerHTML: '', hidden: false, classes: new Set(), kids: [],
  classList: { add: (c) => it.classes.add(c), remove: (c) => it.classes.delete(c), toggle: (c, on) => (on ?? !it.classes.has(c) ? it.classes.add(c) : it.classes.delete(c)), contains: (c) => it.classes.has(c) },
  append: (...k) => it.kids.push(...k), prepend() {}, remove() {}, contains: () => false, focus() {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [], getElementsByTagName: () => [] };
  let first; Object.defineProperty(it, 'firstChild', { get: () => first ??= el() }); made.push(it); return it; };
Object.assign(globalThis, {
  window: globalThis, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {}, setInterval: () => 0,
  requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: clearTimeout,
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  CSS: { escape: String }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  document: { documentElement: el(), body: el(), head: el(), activeElement: null, hidden: false, createElement: el, createElementNS: el, createTextNode: el, addEventListener() {}, querySelector: () => null, getElementById: () => null },
});
const L = (await import('leaflet')).default;
// on the map: what has been drawn, its style and points
const map = {
  layers: new Set(), view: 'here', addLayer(l) { map.layers.add(l); return map; }, removeLayer(l) { map.layers.delete(l); return map; }, hasLayer: (l) => map.layers.has(l), on() {},
  zoom: 15, getCenter: () => ({ toString: () => map.view }), getZoom: () => map.zoom, getContainer: el, latLngToContainerPoint: () => ({ distanceTo: () => 0 }),
};
L.LayerGroup.include({ addTo(m) { m.addLayer(this); return this; }, addLayer(l) { this._layers[L.stamp(l)] = l; return this; }, clearLayers() { this._layers = {}; return this; }, remove() { return this; } });
L.Marker.include({ addTo(g) { g.addLayer(this); return this; }, getElement: () => el(), on() { return this; } });
const { createParams, createSteps } = await import('../src/plugins/plan-params.js');
const { worthAnew } = await import('../src/plugins/plan-ground.js');
const { emptyRecipe, cleanRecipe, recipeOf, ZONES_MAX } = await import('../src/plugins/plan-recipe.js');
const { recalc } = await import('../src/plugins/plan-recalc.js');
const { figures, numbersOf } = await import('../src/plugins/plan-figures.js');
const { planSteps } = await import('../src/plugins/plan-steps.js');
const { coordKey } = await import('../src/game/link-rules.js');
const { district } = await import('./fixtures/districts.js');
const { middle } = await import('./fixtures/calc-run.js');

const D = district({ n: 30, side: 1500, seed: 5, neutral: 0 }), hub = middle(D);
function star(said = {}) {
  const got = recalc({ recipe: emptyRecipe('star', { ring: D.ring, base: [hub], ...said }), plan: { shapes: [], route: null, area: null }, data: D, faction: 'res' });
  return { type: 'star', ...got.next };
}
const stepsOf = (p) => planSteps({ shapes: p.shapes, route: p.route, faction: 'res', data: D });

function panel(plan, more = {}) {
  const work = { busy: null, ask: null, error: null, last: null, edits: null, changed: false, close() {}, ...more }, fits = [];
  let box = null;
  const recipe = () => ({ ...recipeOf(plan), ...more.recipe });
  const it = createParams({ map, dock: { add: (_, o) => { box = o.el; }, fit: (p, how) => fits.push([p, how]), setFold() {} }, ov: {}, pane: 'p', nameAt: () => '', plan: () => plan, recipe, work,
    numbers: () => ({ fresh: more.fresh ?? true, now: numbersOf(stepsOf(plan), recipe()) }), known: () => 30, portalAt: () => ({}), pick() {}, undo() {}, goTo() {}, flash() {}, tooBig: () => null, pale() {} });
  it.show();
  const [state, sum, body] = box.firstChild.kids, foot = box.kids.find((k) => k.className === 'pp-foot');
  return { it, work, fits, state, sum, body, foot };
}

test('the keys and the layers are of the drawing: with another anchor said and not worked out yet they aren\'t shown', () => {
  const p = star(), n = figures(stepsOf(p), recipeOf(p)).keys, shown = panel(p);
  assert.match(shown.sum.innerHTML, new RegExp(`ключей опоры: ${n}`));
  assert.match(shown.sum.innerHTML, /Порталов в зоне: 30, в плане: 30/);
  assert.equal(shown.sum.classes.has('pp-old'), false);
  shown.it.hide();
  const other = panel(p, { changed: true, fresh: false, recipe: { base: [D.portals.find((q) => q !== hub)] } });
  assert.doesNotMatch(other.sum.innerHTML, /ключей/);
  assert.match(other.sum.innerHTML, /^<p class="pp-main">Полей: /);
  assert.equal(other.sum.classes.has('pp-old'), true, 'numbers being counted anew are pale');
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

test('a refusal that taking down would end has its button; the hint of two picked anchors is there while both are the app\'s', () => {
  const p = star(), of = (helps) => { const s = panel(p, { error: { code: 'enemy', name: 'Кафе', helps } }); s.it.hide(); return s.state.innerHTML; };
  assert.match(of(true), /data-act="raze" data-v="1">Планировать снос</);
  assert.doesNotMatch(of(false), /<button/);
  const nest = (base) => { const s = panel({ type: 'nest', shapes: [], route: null, area: cleanRecipe(emptyRecipe('nest', { ring: D.ring, base })) }); s.it.hide(); return s.body.innerHTML; };
  const [a, b] = D.portals, text = /приложение ищет внутри зоны/;
  assert.match(nest([{ ...a, auto: true }, { ...b, auto: true }]), text);
  assert.doesNotMatch(nest([a, { ...b, auto: true }]), text);
});

test('where the map shows no portals the panel asks to come closer, not to press them', () => {
  const p = star(), hint = () => { const s = panel(p); s.it.hide(); return /Исключённые порталы<\/h4><p class="pp-hint">([^<]*)/.exec(s.body.innerHTML)[1]; };
  assert.equal(hint(), 'Нет. Нажмите портал на карте, чтобы исключить его');
  map.zoom = 13;
  assert.equal(hint(), 'Нет. Чтобы исключить портал, приблизьте карту и нажмите его');
  map.zoom = 15;
});

// ---- the steps of a new plan ----
function making(type, held) {
  const said = [], out = [];
  let state = { id: 1, type, path: [0] }, p = null;
  const steps = createSteps({ map, ov: {}, pane: 'p', portalAt: () => ({ p }), seesPortals: () => true, enemy: (q) => held.includes(q), reach: () => Infinity, tooBig: () => 'big', hint() {},
    flash: (text) => said.push(text), done: (r) => out.push(r),
    go(ev) { state = { ...state, path: ev.type === 'back' ? state.path.slice(0, -1) : [...state.path, ev.step] }; steps.at(state); } });
  steps.at(state);
  return { steps, said, out, pick(q) { p = q; steps.tap({ lat: q.lat, lng: q.lng }); }, back() { state = { ...state, path: state.path.slice(0, -1) }; steps.at(state); },
    close() { for (const q of D.ring) steps.tap(q); steps.close(); return out.at(-1); } };
}
test('an anchor the other faction holds turns the taking down on, another one picked instead turns it off again', () => {
  const [bad, good, second] = D.portals, u = making('star', [bad]);
  u.pick(bad);
  assert.equal(u.said.at(-1), 'Портал держит противник, поэтому включено «Планировать снос»', 'said at the step it leads to');
  u.back();
  assert.equal(u.said.at(-1), null, 'and hushed with the step');
  u.pick(good);
  assert.equal(u.said.at(-1), null);
  assert.equal(u.close().capture, false);
  // of two anchors one is enough, whichever
  const n = making('nest', [bad]);
  n.pick(good); n.pick(bad); n.back(); n.pick(second);
  assert.equal(n.close().capture, false);
  const m = making('nest', [bad]);
  m.pick(bad); m.pick(good);
  assert.equal(m.close().capture, true);
});

test('«Начать с» at «Земля»: «Пересчитать» is advised where it would build from the portal and the plan doesn\'t yet', () => {
  const p = star(), now = stepsOf(p), first = now.steps.find((s) => s.todo.length).portal.key, other = now.plan.portals.map((q) => q.key).find((k) => k !== first && k !== coordKey(hub));
  assert.equal(worthAnew(p, first, now, 0), false, 'it begins there');
  assert.equal(worthAnew(p, first, now, -3), true, 'but at a loss');
  assert.equal(worthAnew(p, other, now, 0), true);
  assert.equal(worthAnew(p, coordKey(hub), now, 0), false, 'a fan can\'t begin at its anchor');
  assert.equal(worthAnew({ ...p, area: { ...p.area, way: 'wheel' } }, other, now, 0), false, 'nor is a wheel built from any');
  assert.equal(worthAnew({ type: 'own', shapes: p.shapes, area: null }, other, now, 0), false);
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
