// What the player has changed in the steps of a plan: `route`, one optional field
// of it (plan-format.js). A plan whose steps are all the app's own has none.
//
//   at     [{lat, lng, id?, name?}]  the portals mentioned below, by their number
//                                    here; id and name of those outside the plan
//   steps  [{p, to: [q, …]}]         the player's order: a portal and the other ends
//                                    of its links, as thrown; to: [] is a stop
//   start, end                       the portals to begin and to finish at
//   roles  [[p, 'in' | 'out']]       only takes links, only throws them
//   raze   [[[a, b] | [a, b, c], p | null]]  a link or a field on the map in the
//                                    way: the portal to take down, null: others do it
//   skip   [[a, b]]                  the links left out
//   auto   true                      the list of steps was pinned by the app («Отложить» and
//                                    other ways out of the linking), not made by the player
//   late   [[a, b]]                  the links the player has put off, of that list
//   round  [[a, b]]                  the links on the map that list goes round («Обойти»)
//
// The fields stand in this order, empty ones are not written: the revision of the
// plan depends on it. In the app it is worked on open, by the keys of the portals
// (openRoute), and packed again (packRoute). No DOM and no map here.
//
// The order of a plan without `steps` is the one it was worked out with (plan-calc.js), on the
// sides of its shapes: nitc.calc, ±n: the number of the throw, plus if it goes from the point
// the side begins at. Without it, nitc.step and nitc.seq. A side with calc has the player's
// arrow in nitc.pin, 0 or 1 as nitc.dir is on the others.
//
// NITC up to 1.8.0 reads dir, step and seq alone. Where the order is a list, step and seq are
// a copy of it, and where there is calc, dir too: copyOrder writes them, nothing here reads
// them.
import { coordKey, validPoint } from '../game/link-rules.js';
import { cleanText, eachSide, LINKS_MAX } from './plan-format.js';

const AT_MAX = 3000, STEPS_MAX = 2000, ROLES_MAX = 2000, RAZE_MAX = 500, ID_MAX = 64, NAME_MAX = 200;
const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);
const cut = (n) => +n.toFixed(7);
// a link or a field on the map, by its ends: a link's is its linkKey
export const thingKey = (keys) => [...keys].sort().join('|');

// → {points: key → point, steps: [{p, to}] or null, start, end, roles: key → role,
// raze: thingKey → {ends, portal}, skip: Set of linkKey, auto, late, round: Sets of linkKey}, portals by their keys.
// What is broken is left out, the rest stays: the value may be anybody's
export function openRoute(value) {
  const out = { points: new Map(), steps: null, start: null, end: null, roles: new Map(), raze: new Map(), skip: new Set(), auto: false, late: new Set(), round: new Set() };
  if (!value || typeof value !== 'object') return out;
  const at = list(value.at, AT_MAX).map((p) => {
    if (!validPoint(p) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 360) return null;
    const point = { lat: cut(p.lat), lng: cut(p.lng) }, key = coordKey(point), name = cleanText(p.name, NAME_MAX);
    if (typeof p.id === 'string' && p.id && p.id.length <= ID_MAX) point.id = p.id;
    if (name) point.name = name;
    if (!out.points.has(key)) out.points.set(key, point);
    return key;
  });
  const key = (i) => (Number.isInteger(i) && i >= 0 && i < at.length ? at[i] : null);
  const seen = new Set();
  let ends = 0;
  const steps = [];
  for (const s of list(value.steps, STEPS_MAX)) {
    const p = key(s?.p);
    if (!p || !Array.isArray(s.to)) continue;
    const to = [];
    for (const i of s.to) {
      if (ends >= LINKS_MAX) break;
      const q = key(i), id = q && q !== p && thingKey([p, q]);
      if (!id || seen.has(id)) continue;
      seen.add(id); ends++;
      to.push(q);
    }
    if (to.length || !s.to.length) steps.push({ p, to });
  }
  if (steps.length) out.steps = steps;
  out.start = key(value.start);
  out.end = key(value.end);
  for (const r of list(value.roles, ROLES_MAX)) {
    const p = Array.isArray(r) ? key(r[0]) : null;
    if (p && !out.roles.has(p) && (r[1] === 'in' || r[1] === 'out')) out.roles.set(p, r[1]);
  }
  for (const r of list(value.raze, RAZE_MAX)) {
    if (!Array.isArray(r) || !Array.isArray(r[0]) || (r[0].length !== 2 && r[0].length !== 3)) continue;
    const of = r[0].map(key), portal = r[1] === null ? null : key(r[1]);
    if (of.some((k) => !k) || new Set(of).size !== of.length || (r[1] !== null && !of.includes(portal))) continue;
    if (!out.raze.has(thingKey(of))) out.raze.set(thingKey(of), { ends: of, portal });
  }
  for (const r of list(value.skip, LINKS_MAX)) {
    const [a, b] = Array.isArray(r) && r.length === 2 ? r.map(key) : [];
    if (a && b && a !== b) out.skip.add(thingKey([a, b]));
  }
  out.auto = !!out.steps && value.auto === true;
  for (const [k, max] of out.steps ? [['late', LINKS_MAX], ['round', RAZE_MAX]] : []) for (const r of list(value[k], max)) {
    const [a, b] = Array.isArray(r) && r.length === 2 ? r.map(key) : [];
    if (a && b && a !== b) out[k].add(thingKey([a, b]));
  }
  return out;
}

// → the field to keep, or null: nothing in it
export function packRoute(open) {
  const at = [], index = new Map(), out = { at };
  const num = (key) => {
    if (!index.has(key)) {
      const { lat, lng, id, name } = open.points.get(key);
      index.set(key, at.length);
      at.push({ lat, lng, ...(id && { id }), ...(name && { name }) });
    }
    return index.get(key);
  };
  if (open.steps?.length) out.steps = open.steps.map(({ p, to }) => ({ p: num(p), to: to.map(num) }));
  if (open.start) out.start = num(open.start);
  if (open.end) out.end = num(open.end);
  if (open.roles.size) out.roles = [...open.roles].map(([p, role]) => [num(p), role]);
  if (open.raze.size) out.raze = [...open.raze.values()].map(({ ends, portal }) => [ends.map(num), portal === null ? null : num(portal)]);
  if (open.skip.size) out.skip = [...open.skip].map((id) => id.split('|').map(num));
  if (open.steps?.length && open.auto) out.auto = true;
  for (const k of ['late', 'round']) if (open.steps?.length && open[k].size) out[k] = [...open[k]].map((id) => id.split('|').map(num));
  return at.length ? out : null;
}

export const cleanRoute = (value) => packRoute(openRoute(value));

// the route with its open form changed by fn; note(p): a portal to mention → its key
export function changeRoute(route, fn) {
  const open = openRoute(route);
  const note = (p) => {
    const key = coordKey(p);
    if (!open.points.has(key)) {
      open.points.set(key, { lat: cut(p.lat), lng: cut(p.lng), ...(p.id && { id: p.id }), ...(p.name && { name: p.name }) });
    }
    return key;
  };
  fn(open, note);
  return packRoute(open);
}

// without what it says of links that are not the plan's (ids)
export function routeOf(route, ids) {
  return changeRoute(route, (open) => {
    open.steps = open.steps?.map(({ p, to }) => ({ p, to: to.filter((q) => ids.has(thingKey([p, q]))), stop: !to.length }))
      .filter((s) => s.stop || s.to.length) ?? null;
    for (const k of ['skip', 'late']) open[k] = new Set([...open[k]].filter((id) => ids.has(id)));
  });
}

// ---- the order ----
// The throws as they were worked out: link → {from: the portal's key, step, seq}, in their
// order; null: the plan has none. A step is the throws of one portal in a row
export function calcOf(shapes) {
  const all = new Map();
  eachSide(shapes, (id, s, i) => {
    const c = s.nitc?.calc?.[i];
    if (c && !all.has(id)) all.set(id, { id, n: Math.abs(c), from: coordKey(s.latLngs[(i + (c > 0 ? 0 : 1)) % s.latLngs.length]) });
  });
  if (!all.size) return null;
  let last = null, step = 0;
  return new Map([...all.values()].sort((x, y) => x.n - y.n || (x.id < y.id ? -1 : 1)).map(({ id, n, from }) => {
    if (from !== last) { step++; last = from; }
    return [id, { from, step, seq: n }];
  }));
}

// The one reader of a plan's order → {own: is it a list, the player's or pinned by the app,
// calc: is it the one worked out, links: id → {step, seq}, stops: key → step}. A step is the
// number of its record: the links that are not listed have none and go where the app puts them.
export function orderOf(shapes, route) {
  const links = new Map(), stops = new Map(), { steps } = openRoute(route);
  if (steps) {
    let seq = 0;
    steps.forEach(({ p, to }, i) => {
      if (!to.length && !stops.has(p)) stops.set(p, i + 1);
      for (const q of to) links.set(thingKey([p, q]), { step: i + 1, seq: ++seq });
    });
    return { own: true, calc: false, links, stops };
  }
  const calc = calcOf(shapes);
  if (calc) return { own: false, calc: true, links: calc, stops };
  eachSide(shapes, (id, s, i) => {
    const step = s.nitc?.step?.[i] ?? null, seq = s.nitc?.seq?.[i] ?? null;
    if (step == null && seq == null) return;
    const e = links.get(id) || { step: null, seq: null };
    links.set(id, { step: e.step ?? step, seq: e.seq ?? seq });
  });
  return { own: [...links.values()].some((e) => e.step != null), calc: false, links, stops };
}

// The shapes with these numbers on the sides of their links: id → {step, seq}
function number(shapes, links) {
  const rows = new Map(shapes.map((s) => {
    const n = s.type === 'polygon' ? s.latLngs.length : s.latLngs.length - 1;
    return [s, { step: new Array(n).fill(null), seq: new Array(n).fill(null) }];
  }));
  eachSide(shapes, (id, s, i) => {
    const e = links.get(id), row = rows.get(s);
    if (e && !s.nitc?.live?.[i]) { row.step[i] = e.step; row.seq[i] = e.seq; }
  });
  return shapes.map((s) => {
    const { nitc: was, ...rest } = s, { step: _, seq: __, ...nitc } = was || {};
    for (const [k, row] of Object.entries(rows.get(s))) if (row.some((x) => x != null)) nitc[k] = row;
    return { ...rest, ...(Object.keys(nitc).length ? { nitc } : {}) };
  });
}

// The order set by the player, both the list and its copy → {shapes, route}.
// steps: [{p, to}], the portals themselves; null: back to the app's order
export function pinOrder(shapes, route, steps) {
  const next = changeRoute(route, (open, note) => {
    open.steps = steps?.length ? steps.map(({ p, to }) => ({ p: note(p), to: to.map(note) })) : null;
    if (!open.steps) { open.auto = false; open.late.clear(); open.round.clear(); }
  });
  return { route: next, shapes: copyOrder(next?.steps ? shapes : number(shapes, new Map()), next) };
}
// what the older versions read of the order, after an edit of the shapes or of the route
export function copyOrder(shapes, route) {
  const calc = calcOf(shapes);
  if (!calc) return route?.steps ? number(shapes, orderOf([], route).links) : shapes;
  const { roles } = openRoute(route), throws = (p, q) => roles.get(p) === 'out' || roles.get(q) === 'in';
  return number(shapes, route?.steps ? orderOf([], route).links : calc).map((s) => {
    if (!s.nitc?.calc) return s;
    const { dir: was, ...nitc } = s.nitc, v = s.latLngs.map(coordKey);
    const dir = nitc.calc.map((c, i) => {
      if (c == null) return was?.[i] ?? null;
      const [a, b] = [v[i], v[(i + 1) % v.length]];
      return nitc.pin?.[i] ?? (throws(a, b) !== throws(b, a) ? +throws(a, b) : +(c > 0));
    });
    return { ...s, nitc: { ...nitc, dir } };
  });
}

// ---- edits of the drawing ----
// The portal at `key` of the plan is at `to` now. What stands on the map (raze,
// round) has not moved. On another portal of the list the two are one, and what they
// both say is taken from the one that was there.
export function moveRoute(route, key, to) {
  if (!openRoute(route).points.has(key) || coordKey(to) === key) return route ?? null;
  return cleanRoute(changeRoute(route, (open, note) => {
    const dest = note({ lat: to.lat, lng: to.lng }), at = (k) => (k === key ? dest : k);
    const link = (id) => id.split('|').map(at);
    open.steps = open.steps?.map(({ p, to: ends }) => ({ p: at(p), to: ends.map(at) }))
      .map((s) => ({ p: s.p, to: s.to.filter((q) => q !== s.p), stop: !s.to.length })).filter((s) => s.stop || s.to.length) ?? null;
    open.start &&= at(open.start);
    open.end &&= at(open.end);
    const role = open.roles.get(key);
    if (role) { open.roles.delete(key); if (!open.roles.has(dest)) open.roles.set(dest, role); }
    for (const k of ['skip', 'late']) open[k] = new Set([...open[k]].map(link).filter(([a, b]) => a !== b).map(thingKey));
  }));
}

// the points of a received route on ours: what was sent is rounded (plan-merge.js)
export function mapRoute(route, exact) {
  return cleanRoute(route && { ...route, at: route.at.map((p) => ({ ...p, ...exact(p) })) });
}
