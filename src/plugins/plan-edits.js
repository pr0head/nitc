// What the player changes in the steps of the plan on «Шаги» and «Линковка». Each
// → {shapes, route}, what to keep in the plan; nothing given is changed itself, so
// what the plan had before is the way back. No DOM here.
import { coordKey } from '../game/link-rules.js';
import { eachSide } from './plan-format.js';
import { calcOf, changeRoute, copyOrder, openRoute, pinOrder, thingKey } from './plan-route.js';
import { planSteps } from './plan-steps.js';

const spotOf = ({ id, name, lat, lng, outside }) => (outside ? { id, name, lat, lng } : { lat, lng });
const idOf = (e) => thingKey([coordKey(e.a ?? e.from), coordKey(e.b ?? e.to)]);
// input: what planSteps() took. The order written is the very one its price was
// counted by; a stop done has its place from its mark. app: the app pins it, on the way to
// something else the player has asked for: a list of the player's own stays theirs. late: the
// throw put off; set: the throws the player has given a place of their own; round: the ends of the link on the map it goes round
export const keepOrder = ({ shapes, route = null }, steps, { app = false, late = null, set = [], round = null } = {}) => {
  const was = openRoute(route), auto = app && (!was.steps || was.auto);
  const next = pinOrder(shapes, route, steps.filter((s) => !(s.stop && s.done)).map((s) => ({ p: spotOf(s.portal), to: s.links.map((e) => spotOf(e.to)) })));
  return { ...next, route: changeRoute(next.route, (open, note) => {
    open.auto = auto;
    if (late) open.late.add(idOf(late));
    for (const e of set) open.late.delete(idOf(e));
    if (!app) open.round.clear();
    if (round) open.round.add(thingKey(round.map(note)));
    // the player's list says itself where to begin and to finish
    if (!auto) open.start = open.end = null;
  }) };
};
// back to the order the app chooses. input: what planSteps() takes
export function dropOrder(input) {
  const next = pinOrder(input.shapes, input.route ?? null, null);
  return settled({ ...input, ...next }, strayed(next));
}
// The links the list goes round, if none of them is on the map any more and there is still something to throw → {links:
// [their ends], auto: the list was the app's before too}, else null. The map is to have shown all of the plan's place
export function roundGone({ route = null }, now) {
  const { steps, round, points, auto } = openRoute(route);
  if (!steps || !round.size || !now.throws.length || [...round].some(now.onMap)) return null;
  return { links: [...round].map((id) => id.split('|').map((key) => points.get(key))), auto };
}

// the links left out, the rest thrown in the order there is: one worked out holds by itself,
// any other is pinned
export function skipLinks(input, now, ids) {
  const gone = new Set(ids), steps = now.steps.map((s) => ({ ...s, links: s.links.filter((e) => !gone.has(e.id)) }))
    .filter((s) => s.stop || s.links.length);
  const free = !openRoute(input.route).steps && calcOf(input.shapes);
  const { shapes, route = null } = free ? input : keepOrder(input, steps, { app: true });
  return { shapes, route: changeRoute(route, (open, note) => {
    for (const e of now.plan.links) if (gone.has(e.id)) { open.skip.add(thingKey([e.a, e.b].map((p) => note(spotOf(p))))); open.late.delete(e.id); }
  }) };
}
export const returnLinks = ({ shapes, route = null }, ids) => ({ shapes, route: changeRoute(route, (open) => { for (const id of ids) open.skip.delete(id); }) });

// Directions of the links pinned: of(id, first portal, second) → 1 from the
// first, 0 from the second, null: the app's choice, undefined: as it is. Of a link worked out
// with its throw the arrow is nitc.pin, of the others nitc.dir
function direct(shapes, of) {
  const rows = new Map(), where = (s, i) => (s.nitc?.calc?.[i] ? 'pin' : 'dir');
  eachSide(shapes, (id, s, i) => {
    const n = s.latLngs.length, k = where(s, i), value = of(id, s.latLngs[i], s.latLngs[(i + 1) % n], s.nitc?.[k]?.[i] ?? null);
    if (value === undefined) return;
    const row = (name) => Array.from({ length: s.type === 'polygon' ? n : n - 1 }, (_, x) => s.nitc?.[name]?.[x] ?? null);
    if (!rows.has(s)) rows.set(s, { dir: row('dir'), pin: row('pin') });
    rows.get(s)[k][i] = value;
  });
  return shapes.map((s) => {
    if (!rows.has(s)) return s;
    const { nitc: was, ...rest } = s, { dir: _, pin: __, ...nitc } = was || {};
    for (const [k, row] of Object.entries(rows.get(s))) if (row.some((d) => d != null)) nitc[k] = row;
    return { ...rest, ...(Object.keys(nitc).length ? { nitc } : {}) };
  });
}
// links → the keys of the portals they are thrown from: these are the arrows
export const pinArrows = (shapes, from) => (from.size ? direct(shapes, (id, a) => (from.has(id) ? +(from.get(id) === coordKey(a)) : undefined)) : shapes);
// the edit with what the older versions read of it
const told = (shapes, route) => ({ route, shapes: calcOf(shapes) ? copyOrder(shapes, route) : shapes });
const at = (p, q) => coordKey(p) === coordKey(q);
// link e thrown from its other end, pinned so on every shape that has it
export const turnLink = ({ shapes, route = null }, e) => told(direct(shapes, (id, a) => (id === e.id ? (at(a, e.to) ? 1 : 0) : undefined)), route);
export const dropArrows = ({ shapes, route = null }) => told(direct(shapes, () => null), route);

// The portal takes links ('in'), throws them ('out') or as the app chooses (null).
// Said now, it is stronger than the arrows turned before → {…, arrows: how many of them are gone}
export function setRole({ shapes, route = null }, portal, role) {
  const gone = new Set();
  const next = direct(shapes, (id, a, b, was) => { if (was == null || ![a, b].some((p) => at(p, portal))) return undefined; gone.add(id); return null; });
  return { arrows: gone.size, ...told(next, changeRoute(route, (open, note) => {
    const key = note(spotOf(portal));
    if (role) open.roles.set(key, role); else open.roles.delete(key);
  })) };
}

// The same by a press of the player: with the throws of portals nothing is said of as the app chooses. input: what
// planSteps() takes
export function sayRole(input, portal, role) {
  // first as if nothing were said of it: what is right without the role is right for it to go on from
  const free = setRole(input, portal, null), key = coordKey(portal), next = settled({ ...input, ...free }, [...(role ? [] : [key]), ...strayed(free).filter((k) => role || k !== key)]);
  return { ...(role ? setRole(next, portal, role) : next), arrows: free.arrows };
}

// how many times one comes to each portal by the calculation (calcOf()): its key → visits
function visitsOf(calc) {
  const visits = new Map(), seen = new Set();
  for (const { from, step } of calc?.values() ?? []) if (!seen.has(step)) { seen.add(step); visits.set(from, (visits.get(from) ?? 0) + 1); }
  return visits;
}
// the portals nothing is said of that one comes to more than twice by it
export const strayed = ({ shapes, route }) => { const { roles } = openRoute(route); return [...visitsOf(calcOf(shapes))].filter(([key, n]) => n > 2 && !roles.has(key)).map(([key]) => key); };
// A plan worked out while a portal was said to throw has its throws one by one between those of others. With nothing
// said of it any more one would go there and back each time (a calculation without roles never comes to an anchor
// more than twice): the throws go from their other ends then, where the way is shorter for it and it costs nothing.
// A list of the player's stays as it is. → {shapes, route}
function settled(input, keys) {
  let { shapes, route = null } = input;
  for (const key of openRoute(route).steps ? [] : keys) {
    const calc = calcOf(shapes);
    if (!(visitsOf(calc).get(key) > 1)) continue;
    const count = (it) => planSteps({ ...input, shapes, route, ...it, usual: true }), was = count({});
    // as if it only took them, so the limits of the others and what is thrown already are looked at
    const portal = was.plan.portals.find((p) => p.key === key), there = portal && count(setRole({ shapes, route }, portal, 'in'));
    const from = new Map((there?.throws ?? []).filter((e) => e.to.key === key && !e.pin && !e.back && calc.get(e.id)?.from === key).map((e) => [e.id, e.from.key]));
    if (!from.size) continue;
    const turned = shapes.map((s) => (s.nitc?.calc ? { ...s, nitc: { ...s.nitc, calc: s.nitc.calc.slice() } } : s));
    eachSide(turned, (id, s, i) => { if (from.has(id) && s.nitc?.calc?.[i]) s.nitc.calc[i] = Math.abs(s.nitc.calc[i]) * (coordKey(s.latLngs[i]) === from.get(id) ? 1 : -1); });
    const next = told(turned, route), x = was.total, y = count(next).total;
    if (y.bad.length <= x.bad.length && y.fields >= x.fields && y.path < x.path - 0.5) ({ shapes } = next);
  }
  return { shapes, route };
}

// What to do about the hurdles: portal of theirs to take down (a virus on one's own),
// null: somebody else does it, undefined: as the app advises, one's own stays. Of
// several only those that have the portal are told. What was said about a field goes with a new word about a link
// of its own: it goes by that link
export function setRaze({ shapes, route = null }, hurdles, portal) {
  return { shapes, route: changeRoute(route, (open, note) => {
    const told = hurdles.filter((h) => !portal || h.ends.some((p) => p.key === portal.key)), links = new Set(told.filter((h) => !h.field).map((h) => h.id));
    for (const id of [...open.raze.keys()]) { const v = id.split('|'); if (v.length === 3 && [[0, 1], [1, 2], [0, 2]].some(([i, k]) => links.has(`${v[i]}|${v[k]}`))) open.raze.delete(id); }
    for (const h of told) {
      open.raze.delete(h.id);
      if (portal !== undefined) open.raze.set(h.id, { ends: h.ends.map(note), portal: portal && note(portal) });
    }
  }) };
}

// Where to begin (which: 'start') or to finish ('end'); null: as the app chooses. Of one
// portal for both the beginning stays
export function setEdge({ shapes, route = null }, which, portal) {
  return { shapes, route: changeRoute(route, (open, note) => {
    open[which] = portal ? note(spotOf(portal)) : null;
    if (open.start && open.start === open.end) open.end = null;
  }) };
}

// The same by a press of the player, see sayRole()
export function sayEdge(input, which, portal) {
  const next = setEdge(input, which, portal);
  return settled({ ...input, ...next }, strayed(next));
}

// What the change gives or takes, in fields; null: whose the agent is isn't known. The
// plan may come to nothing now for a link of the player's own that stands in its way: both
// sides are counted as if such were gone, or leaving links out would seem to cost nothing
export function priceOf(input, now, change) {
  if (!now.faction) return null;
  const own = now.hurdles.filter((h) => h.mine && h.said === undefined), next = { ...input, ...change, advise: false };
  const fields = (it) => planSteps(own.length ? { ...it, ...setRaze(it, own, null) } : it).total.fields;
  return fields(next) - (own.length ? fields({ ...input, advise: false }) : now.total.fields);
}
export const rolesOf = (route) => openRoute(route).roles;
export const edgesOf = (route) => { const { start, end } = openRoute(route); return { start, end }; };
