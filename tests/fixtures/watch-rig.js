// The watching (sky-watch.js) over an invented world: a map as fake-map.js answers, COMM as the documentation has it, by pages
// with `after` and `more`, both late as much as they are told to be. The clock is the test's, a second at a time.
import { createBudget } from '../../src/api/budget.js';
import { createCooldown } from '../../src/api/retry-after.js';
import { coordKey, fieldTest, linkKey, pointSetKey } from '../../src/game/link-rules.js';
import { arcsCross, greatArc } from '../../src/map/geo.js';
import { createSkyZone } from '../../src/plugins/sky-zone.js';
import { createSkyWatch } from '../../src/plugins/sky-watch.js';
import { createFakeMap } from './fake-map.js';
import { rng } from './random-plans.js';

export const SEC = 1000, MIN = 60_000, T0 = Date.UTC(2026, 11, 25, 10);
const KY = 1 / 111.32, KX = KY / Math.cos(55.75 * Math.PI / 180);
export const at = (x, y, id = `p${x},${y}`) => ({ id, name: 'П ' + id, lat: +(55.75 + y * KY).toFixed(7), lng: +(37.6 + x * KX).toFixed(7), faction: 'res', level: 8, resoCount: 8 });
const arc = (l) => greatArc([l.a.lat, l.a.lng], [l.b.lat, l.b.lng]), flush = async () => { for (let i = 0; i < 6; i++) await new Promise((ok) => setImmediate(ok)); };

// a plan of w × h km: portals strewn evenly, each linked with the next ones to the right and up
export function wideArea(w, h, n, seed = 1) {
  const r = rng(seed), nx = Math.max(2, Math.round(Math.sqrt(n * w / h))), ny = Math.max(2, Math.round(n / nx)), grid = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) grid.push(at((i + r.next() * 0.3) * w / (nx - 1), (j + r.next() * 0.3) * h / (ny - 1), `g${i}-${j}`));
  const lines = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const p = grid[j * nx + i]; if (i + 1 < nx) lines.push([p, grid[j * nx + i + 1]]); if (j + 1 < ny) lines.push([p, grid[(j + 1) * nx + i]]); }
  return { portals: grid, lines };
}

// lines: the plan's; near: the portals of its three nearest steps; budget: shared by several rigs or its own, others(t): requests
// another device spends in that second
export function createRig({ portals, lines, near = portals.slice(0, 3), world = { portals, links: [], fields: [] }, most, clock = { t: T0 }, account = null, lock, born = clock.t - 10 * MIN, mapLate = 0, commLate = 0, id = 'plan', mute = () => false, trusts = () => true }) {
  const now = () => clock.t, budget = createBudget(now), cooldown = createCooldown(now), parts = createSkyZone();
  const pause = { note: (e) => cooldown.note(e), remaining: (n = 1) => Math.max(cooldown.remaining(), budget.wait(n)), canStart: (n = 1) => pause.remaining(n) === 0, why: (n = 1) => (budget.wait(n) > cooldown.remaining() ? 'limit' : cooldown.why()) };
  parts.plan(id, lines.map(([a, b]) => [a, b, linkKey(a, b)]), portals);
  const own = new Set(lines.map(([a, b]) => linkKey(a, b))), arcs = lines.map(([a, b]) => arc({ a, b }));
  const seenLinks = new Set(), log = [], told = [], feed = [];
  const r = { clock, parts, budget, pause, log, told, feed, world, away: false, checking: false, plan: { id, near: near.map(coordKey) }, fail: null, own, seenLinks, stops: [] };
  // what the map tells: the world as it was so long ago
  const history = [];
  r.change = (does) => { does(world); history.push({ t: clock.t, links: [...world.links], fields: [...(world.fields ?? [])], portals: [...world.portals] }); };
  r.change(() => {});
  const past = () => history.filter((h) => h.t <= clock.t - mapLate).at(-1) ?? history[0];
  const spend = (kind, more) => {
    budget.count(); log.push({ t: clock.t, kind, ...more });
    const no = r.fail?.(kind) ?? account?.(clock.t);
    if (no) throw Object.assign(new Error('no'), no);
  };
  r.load = async (box, zoom, signal, by = 'map') => {
    spend(by, { box, zoom });
    await null; signal?.throwIfAborted();
    const data = createFakeMap(past(), { most, now }).answer(box, zoom);
    r.show(data);
    return data;
  };
  // any load of the map
  r.show = (data) => { parts.seen(data); for (const l of data.links) seenLinks.add(linkKey(l.a, l.b)); r.last = data; r.onLoad?.(data); r.watch.seen(data); r.after?.(data); };
  r.screen = (box, zoom = 15) => { budget.count(); r.show(createFakeMap(past(), { most, now }).answer(box, zoom)); };
  const inBox = (e, b) => e.portals[0].lat >= b.s && e.portals[0].lat <= b.n && e.portals[0].lng >= b.w && e.portals[0].lng <= b.e;
  const activity = async (box, after, signal) => {
    spend('comm', { box, after });
    await null; signal?.throwIfAborted();
    const all = feed.filter((e) => e.time + commLate <= clock.t && inBox(e, box) && !mute(e));
    if (after && !after.endsWith(JSON.stringify(box))) throw Object.assign(new Error('bad'), { code: 'invalid_cursor', status: 400 });
    const from = after ? all.findIndex((e) => e.n > parseInt(after, 10)) : Math.max(0, all.length - 50), page = from < 0 ? [] : all.slice(from, from + 50), last = page.at(-1)?.n ?? (after ? parseInt(after, 10) : 0);
    return { events: page.map((e) => ({ ...e })), after: last || after ? last + JSON.stringify(box) : '', more: !!after && from >= 0 && from + 50 < all.length, older: !after && all.length > 50 };
  };
  r.event = (kind, ps, { faction = 'enl', actorId = 'foe', time = clock.t + 500 } = {}) => { const e = { id: 'e' + feed.length, n: feed.length + 1, kind, time, faction, actorId, nick: 'Кто-то', portals: ps }; feed.push(e); return e; };
  // a link thrown, with its event or without
  r.throw = (a, b, { faction = 'enl', silent = false } = {}) => { const l = { id: linkKey(a, b), a, b, faction }; r.change((w) => w.links.push(l)); if (!silent) r.event('link_create', [a, b], { faction }); return l.id; };
  r.drop = (key, { silent = false, ...by } = {}) => { const l = world.links.find((x) => linkKey(x.a, x.b) === key); r.change((w) => w.links.splice(w.links.indexOf(l), 1)); if (!silent) r.event('link_destroy', [l.a, l.b], by); };
  r.watch = createSkyWatch({ parts, plan: () => r.plan, activity, load: r.load, pause, limited: () => cooldown.why() === 'limit', away: () => r.away, checking: () => r.checking,
    crossed: (a, b) => { const x = greatArc([a.lat, a.lng], [b.lat, b.lng]); return arcs.map((y) => arcsCross(x, y)).filter(Boolean); }, owns: (key) => own.has(key),
    covered: (v) => portals.filter(fieldTest(v)), trusts, onMap: (key) => (r.onMap ?? ((k) => seenLinks.has(k)))(key), lock, now, born,
    onEvents(events, how) { told.push(...events.map((e) => ({ what: 'event', how, id: e.id, t: clock.t }))); r.onEvents?.(events, how); }, onNamed(it, what) { told.push({ what, id: it.id, t: clock.t }); r.onNamed?.(it, what); },
    onGone(key, since) { told.push({ what: 'gone', id: key, since, t: clock.t }); r.onGone?.(key, since); }, onBack(b) { told.push({ what: 'back', ...b }); r.onBack?.(b); }, onStop: (why) => r.stops.push(why) });
  r.count = (from = 0, to = Infinity, kind = null) => log.filter((x) => x.t >= from && x.t < to && (!kind || x.kind === kind)).length;
  r.most = (from = 0) => { const ts = log.filter((x) => x.t >= from).map((x) => x.t); return Math.max(0, ...ts.map((t) => ts.filter((u) => u >= t && u < t + MIN).length)); };
  r.said = (what) => told.filter((x) => x.what === what);
  r.look = async () => { const b = parts.area(); r.screen(b, 13); await flush(); };
  return r;
}
export async function run(rigs, ms, each = null) {
  const list = [].concat(rigs), { clock } = list[0];
  for (let left = ms; left > 0; left -= SEC) { clock.t += SEC; each?.(clock.t); for (const r of list) if (!r.asleep) r.watch.tick(); await flush(); }
}
export { flush, linkKey, pointSetKey, coordKey };
