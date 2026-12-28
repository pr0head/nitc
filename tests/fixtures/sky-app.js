// The places of a plan as the app has them: draw-crosses.js itself with its check, its questions and its panel, over
// the app's own transport and adapter. The map is a server with invented data that answers in the form of the API;
// the page is a stub, the clock goes when it is told to.
import { mock } from 'node:test';
import { register } from 'node:module';
import { createFakeMap } from './fake-map.js';
import { createStorage } from './storage.js';

// styles are empty, and import.meta.env is there as in a build
register('data:text/javascript,' + encodeURIComponent(`export async function load(url, ctx, next) {
  if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
  const got = await next(url, ctx);
  return url.includes('/src/') ? { ...got, source: 'import.meta.env ??= {};' + got.source } : got;
}`));

export const START = new Date(2026, 11, 25, 13, 55).getTime();
mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: START });
const { setTimeout: later } = globalThis;
globalThis.setTimeout = (fn, ms = 0, ...rest) => later(fn, ms, ...rest); // the mock never calls one without a time

const listeners = () => { const on = new Map(); return { on, addEventListener(type, fn) { if (!on.has(type)) on.set(type, new Set()); on.get(type).add(fn); }, removeEventListener(type, fn) { on.get(type)?.delete(fn); }, tell(type, e = {}) { for (const fn of [...on.get(type) ?? []]) fn(e); } }; };
const el = () => {
  const found = new Map(), classes = new Set(), it = { ...listeners(), style: { setProperty() {} }, dataset: {}, innerHTML: '', hidden: false, kids: [], children: [], childElementCount: 0, scrollTop: 0, firstChild: null, content: { children: [] },
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle() {}, contains: (c) => classes.has(c) }, append: (...k) => it.kids.push(...k), prepend() {}, remove() {}, insertBefore() {}, contains: () => false, focus() {}, blur() {},
    setAttribute() {}, removeAttribute() {}, getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }), querySelector(s) { if (!found.has(s)) found.set(s, el()); return found.get(s); }, querySelectorAll: () => [], getElementsByTagName: () => [], closest: () => null };
  return it;
};
// a phone; COMM is open, over all of its screen there
export const view = { phone: false, comm: false };
const page = listeners(), doc = { ...listeners(), documentElement: el(), body: el(), head: el(), activeElement: null, hidden: false, createElement: el, createElementNS: el, createTextNode: el, querySelector: (s) => (s === '.comm--open' && view.comm ? el() : null), getElementById: () => null };
export const disk = createStorage(), tab = disk.openTab(), kept = createStorage(), memory = kept.openTab().storage; // memory: what the tab alone remembers
// how many times it has sounded; a page not touched yet has it asleep
export const sound = { rung: 0 };
class AudioContext { state = 'running'; currentTime = 0; destination = {}; createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; } createOscillator() { sound.rung += 0.5; return { frequency: {}, connect() {}, start() {}, stop() {} }; } }
Object.assign(globalThis, {
  window: globalThis, AudioContext, devicePixelRatio: 1, addEventListener: page.addEventListener, removeEventListener: page.removeEventListener, matchMedia: (q) => ({ get matches() { return view.phone && /560px/.test(q); }, addEventListener() {} }),
  requestAnimationFrame: (fn) => setTimeout(fn, 0), cancelAnimationFrame: (id) => clearTimeout(id), localStorage: tab.storage, sessionStorage: memory, location: new URL('https://x.test/nitc/'), document: doc,
});
const L = (await import('leaflet')).default;
L.LayerGroup.include({ addTo() { return this; }, addLayer(l) { this._layers[L.stamp(l)] = l; return this; }, clearLayers() { this._layers = {}; return this; }, remove() { return this; } });
for (const k of ['Marker', 'Path']) L[k].include({ addTo(g) { g.addLayer?.(this); return this; } });

// ---- the server ----
const FACTION = { res: 'blue', enl: 'green', neu: 'neutral' }, pos = (p) => ({ latitude: p.lat, longitude: p.lng });
export const server = { world: { portals: [], links: [], fields: [] }, most: {}, me: true, fail: null, hold: null, log: [], events: 0, feed: [], commLate: 0 }; // fail(path): a status, or 'network'; hold: a promise the answers wait for
const fake = () => createFakeMap(server.world, { most: server.most });
const vertex = (p) => ({ id: p.id, position: pos(p) });
const raw = {
  portal: (p) => ({ id: p.id, name: p.name, position: pos(p), faction: FACTION[p.faction], level: p.level ?? 8, resonator_count: p.resoCount ?? 8 }),
  map: (a) => ({ schema: 1, lod: a.lod, portals_omitted: a.portalsOmitted, truncated: a.truncated, portals: a.portals.map(raw.portal), fields: a.fields.map((f) => ({ id: f.id, faction: FACTION[f.faction], mu: 1, vertices: f.v.map(vertex) })),
    links: a.links.map((l) => ({ id: l.id, faction: FACTION[l.faction], source_portal_id: l.a.id, vertices: [vertex(l.a), vertex(l.b)] })) }),
};
globalThis.fetch = async (url, { signal } = {}) => {
  const u = new URL(url, 'http://x'), path = u.pathname.slice(u.pathname.indexOf('/v1/') + 10); // after /v1/intel/
  signal?.throwIfAborted();
  server.log.push({ path: path + (u.searchParams.has('zoom') ? ' ' + u.searchParams.get('zoom') : ''), at: Date.now() });
  const no = server.fail?.(path);
  await server.hold;
  if (no === 'network') throw new TypeError('Failed to fetch');
  const say = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, headers: { get: () => null } });
  if (no) return say({ error: { code: { 429: 'rate_limited', 403: 'forbidden', 451: 'legal_required' }[no] ?? 'server_error' } }, no);
  if (path === 'map') { const [w, s, e, n] = u.searchParams.get('bbox').split(',').map(Number); return say(raw.map(fake().answer({ w, s, e, n }, +u.searchParams.get('zoom')))); }
  if (path === 'me') return server.me ? say({ agent: { id: 'me', nickname: 'Игрок', faction: 'blue', effective_level: 8, ...server.agent } }) : say({ error: { code: 'server_error' } }, 500);
  if (path === 'me/keys') return say({ items: (server.nameless ? [] : server.world.portals).map((p) => ({ portal_id: p.id, name: p.name, position: pos(p), quantity: 9, available_quantity: 9, contained_quantity: 0 })), next_cursor: '' });
  if (path === 'activity') {
    const [w, s, e, n] = u.searchParams.get('bbox').split(',').map(Number), after = u.searchParams.get('after');
    const there = server.feed.filter((x) => Date.parse(x.time) + server.commLate <= Date.now() && ((p) => p.latitude >= s && p.latitude <= n && p.longitude >= w && p.longitude <= e)(x.portals[0]));
    if (after) { const page = there.filter((x) => x.id > +after); return say({ items: page.slice(0, 50), next: '', after: String(page.slice(0, 50).at(-1)?.id ?? after), more: page.length > 50 }); }
    return say({ items: there.slice(-50).reverse(), next: there.length > 50 ? 'more' : '', after: there.length ? String(there.at(-1).id) : '', more: false });
  }
  if (path === 'me/inventory') return say({ items: [] });
  const p = server.world.portals.find((x) => path === 'portals/' + x.id);
  return p ? say({ ...raw.portal(p), planning: { max_link_range_m: 1e6, incoming_links: 0, outgoing_links: 0, outgoing_limit: 8 } }) : say({ error: { code: 'not_found' } }, 404);
};
// an item of COMM as the documentation has it, through the adapter
const item = (kind, faction, time, portals, who = 'x') => ({ id: ++server.events, kind, time: new Date(time).toISOString(), actor_id: who, nickname: 'Кто-то', faction: FACTION[faction], portals: portals.map((p) => ({ id: p.id, name: p.name, ...pos(p) })), mu: null, distance_m: 0 });
export const event = (kind, faction, time, ...portals) => adaptEvent(item(kind, faction, time, portals));
// it happens, and COMM is going to tell of it
export const happens = (kind, faction, portals, { who } = {}) => { server.feed.push(item(kind, faction, Date.now() + 500, portals, who)); };

const { adaptEvent, adaptMap } = await import('../../src/adapter/model.js');
const { getMap } = await import('../../src/api/intel.js');
const { bus } = await import('../../src/state/bus.js');
const { me } = await import('../../src/state/me.js');
const { session } = await import('../../src/state/session.js');
const { plans } = await import('../../src/plugins/plans.js');
export async function stopWatching() { if (!plans.active()) return; await go('sky'); if (/title="Остановить/.test(html())) await press('watch'); }
// The page is loaded anew: what its tab and the device keep is all that is left. how(): what happens to the page on its way; ms: so long there is none
export async function reload(how = () => { page.tell('pagehide'); hide(true); }, ms = 1000) {
  how();
  const was = [...kept.data], place = app.place;
  if (document.hidden) hide(false);
  await stopWatching();
  await go(null); cross.hide(); await settle();
  // the page before lets go of the plan's marks
  const { id } = plans.active(); plans.start({ name: 'x', shapes: [] }); plans.select(id);
  for (const k of [...kept.data.keys()]) memory.removeItem(k);
  for (const [k, v] of was) memory.setItem(k, v);
  mock.timers.setTime(Date.now() + ms);
  app.told = [];
  cross = build(); cross.update(plans.active().shapes); cross.show(); await settle();
  if (place) await go(place);
}
const { emptyRecipe } = await import('../../src/plugins/plan-recipe.js');
const { createCrossCheck } = await import('../../src/plugins/draw-crosses.js');
session.set('test');

// time goes on, a second at a time, and what has been asked for is answered
const settle = async () => { for (let i = 0; i < 12; i++) { await new Promise((ok) => setImmediate(ok)); mock.timers.tick(0); } };
export async function wait(ms) { await settle(); for (let left = ms; left > 0; left -= 1000) { mock.timers.tick(Math.min(1000, left)); await settle(); } }

const spot = { lat: 55.75, lng: 37.6 };
const flat = (x) => Object.assign(L.CRS.EPSG3857.latLngToPoint(L.latLng(x), 15), { distanceTo: () => 99 });
const map = { containerPointToLatLng: (p) => L.CRS.EPSG3857.pointToLatLng(L.point(p), 15), getZoom: () => 15, setView() {}, getCenter: () => spot, on() {}, once() {}, addLayer() { return map; }, removeLayer() { return map; }, hasLayer: () => false, getContainer: el, getBounds: () => ({ contains: () => true }), latLngToContainerPoint: flat, latLngToLayerPoint: flat };
let data = null;
async function read(bbox, zoom, signal) { const observedAt = Date.now(); return { ...adaptMap(await getMap(bbox, zoom, signal, { etag: false, probe: false })), bbox, observedAt }; }
const engine = { getData: () => data, getSnapshot: () => data && { data, at: data.observedAt }, loadDetail: read, load() {} };
const panels = {}, heads = {}, dock = { add: (key, what) => { panels[key] = what.el; heads[key] = what.head; }, say(slot, what) { app.said[slot] = what; if (what) app.told.push(what.text); }, fit: (p) => app.moves.push(p), center() {}, toPortal: (p) => app.moves.push([p]), setFold() {}, sees: () => true, free: () => ({}), folded: false, cardFits: false };
export const app = { said: {}, told: [], moves: [], busy: false, counts: null, place: null, bus, plans, me, map, dock };
const build = () => createCrossCheck({ container: { append(it) { app.hour = it; } }, map, engine, names: { at: (p) => !server.nameless && server.world.portals.find((x) => x.lat === p.lat && x.lng === p.lng) }, ov: {}, markerPane: 'p', dock, goTo() {}, recipe: () => emptyRecipe('max'), onParams() {}, onCounts: (n) => { app.counts = n; }, gesture: () => app.busy, goSky() { app.place = 'sky'; cross.open('sky', { tap: false }); } });
let cross = build();
plans.attach(map);

// The map on screen loads what is in the box, null: it is away from the plan and shows nothing
export async function screen(box, zoom = 15) {
  data = box ? await read(box, zoom).catch(() => null) : { ...adaptMap({ schema: 1, lod: { has_portals: true, min_link_length_m: 0 } }), bbox: { w: 0, s: 0, e: 0.1, n: 0.1 }, observedAt: Date.now() };
  if (data) bus.emit('mapData', data);
  await settle();
}
export async function openPlan(shapes) {
  plans.start({ name: 'Центр', shapes });
  cross.update(plans.active().shapes);
  await settle();
}
// another plan of those there are
export async function pickPlan(id) { plans.select(id); cross.update(plans.active().shapes); await settle(); }
// the page asleep for so long: no timer goes
export const sleep = (ms) => mock.timers.setTime(Date.now() + ms);
export async function draw(shapes) { bus.emit('drawChanged', shapes); cross.update(shapes); await settle(); }
export async function go(place) { app.place = place; cross.open(place, { tap: true }); await settle(); }
export const leave = () => go(null);
// × and the plan open again
export async function close() { cross.hide(); await settle(); }
export async function reopen() { cross.show(); await settle(); }
export async function hide(on) { doc.hidden = on; doc.tell('visibilitychange'); await settle(); }
export async function comm(...events) { bus.emit('commEvents', events); await settle(); }
export async function whoami() { await me.load().catch(() => {}); await settle(); }
export const forgetMe = () => { me.agent = null; };
export const account = (agent) => { server.agent = agent; };
const all = (it) => [it.innerHTML, ...it.kids.map(all)].join('\n');
const sky = () => panels.sky.kids[0];
export const html = () => all(sky());
export const panelHtml = (key) => (heads[key] ? all(heads[key]) : '') + all(panels[key]);
export const groundText = () => all(panels.sky.kids[1]).replace(/<option[^>]*selected>/g, '✓').replace(/<[^>]*>/g, '|').replace(/[|\s]*\|[|\s]*/g, ' | ');
export const text = () => html().replace(/<[^>]*>/g, '|').replace(/[|\s]*\|[|\s]*/g, ' | ');
export const state = () => /role="status"[^>]*>([^<]*)</.exec(html())?.[1];
export async function press(act, n = 0) {
  const tag = [...html().matchAll(/<button[^>]*>/g)].map(([t]) => t).filter((t) => t.includes(`data-act="${act}"`) && !t.includes(' disabled'))[n];
  if (!tag) throw new Error(`no button ${act}: ${text()}`);
  sky().tell('click', { target: { closest: () => ({ dataset: Object.fromEntries([...tag.matchAll(/data-([a-z]+)="([^"]*)"/g)].map(([, k, v]) => [k, v.replaceAll('&quot;', '"')])) }) } });
  await settle();
}
// the window of the hour: its text, null while it is hidden; and its buttons
export const hour = () => { if (app.hour.hidden) return null; const [title, text, row] = app.hour.kids; return [title.textContent, text.textContent, ...row.kids.filter((b) => !b.hidden).map((b) => b.textContent)]; };
export async function answerHour(label) { app.hour.kids[2].kids.find((b) => b.textContent === label).tell('click'); await settle(); }
// whether Escape closes it
export const escapable = () => cross.hour.isOver;
// COMM has shown nothing of the other faction's links on this device yet, nor in this page
export async function blind() {
  const place = app.place;
  await stopWatching(); await go(null); cross.hide(); await settle();
  memory.removeItem('nitc.sky.watch'); tab.storage.removeItem('nitc.sky.comm');
  cross = build(); cross.update(plans.active().shapes); cross.show(); await settle(); await go(place);
}
// a button of «Линковка»
export async function pressRun(act) {
  const tag = [...panelHtml('run').matchAll(/<button[^>]*>/g)].map(([t]) => t).find((t) => t.includes(`data-act="${act}"`) && !t.includes(' disabled'));
  if (!tag) throw new Error(`no button ${act}: ${panelHtml('run')}`);
  const b = { dataset: Object.fromEntries([...tag.matchAll(/data-([a-z]+)="([^"]*)"/g)].map(([, k, v]) => [k, v])) };
  panels.run.tell('click', { target: { closest: (s) => (s === '[data-act]' ? b : null) } }); await settle();
}
// an event of the page itself
export async function tell(type, e) { page.tell(type, e); await settle(); }
// a choice in a list: ids of the hurdles, what is picked
// at «Шаги» with ground
export async function pick(ids, value, ground = false) { panels.sky.kids[+ground].tell('change', { target: { dataset: { raze: ids }, value, blur() {} } }); await settle(); }
export const maps = (from = 0) => server.log.slice(from).filter((x) => x.path.startsWith('map')).length;
cross.show();
