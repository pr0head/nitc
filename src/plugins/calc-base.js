// The ground a plan of any type is worked out on (calc-types.js): which portals may be in it,
// which two of them a link can join and which way it can be thrown, and what a list of
// throws comes to. Runs in the worker; no DOM and no map here.
//
// The geometry is flat: the portals are projected from the middle of the zone (gnomonic),
// where great circles are straight lines, so a link is a segment and «inside a field» a
// matter of signs.
//
// Links in the way (recipe.capture): gone round — all that stands is an obstacle, the other
// faction's portals are not taken; or planned to be taken down — a link of theirs with an end
// in the zone may be crossed and a field with a corner there covers nothing. What exactly
// to take down, and when, is not said here: only planSteps() works that out. A link that
// only passes through stays, unless it lies across the base of a nest: without the base there is
// nothing to build, or the player has said so of a portal at its end (recipe.down). One's own stay in either case, and a portal left out of the plan is not taken down:
// what stands on two or three such portals stays too.
//
// A link of the plan thrown already stands: it is an obstacle and a ready side, its fields
// cover, and it stays in the plan wherever its portals are now. A portal left out or outside
// the zone gets no new links.
//
// A field that stays covers. Under one's own nothing is thrown, but a portal there can be thrown to
// from the corners of the field, so it may be in a plan of any type (use, can). Of another's the
// corners aren't ours, and a link from anywhere else would cross a side: nothing under it is of use.
import { GAME } from '../config.js';
import { coordKey, fieldTest, linkKey, possibleLinkRangeM, validPoint } from '../game/link-rules.js';
import { zonePoints, zonesOf } from './plan-recipe.js';
import { KINDS } from './plan-types.js';
import { mapLinks } from './plan-steps.js';
import { inRing, linkInRing } from './ring.js';

const R = 6371000, rad = Math.PI / 180;
const ON_LINE = 0.01;    // m: a portal this near a link is on it
export const INSIDE = 0.0064;   // m: how far within a field's sides is under it, as fieldTest() has it
export const CROSS = 1e-6;      // m²
const MARGIN = 0.25;     // of the zones' box: how far out a second anchor is looked for

// > 0: c is to the left of a → b
export const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
export function crosses(a, b, c, d) {
  const x = side(a, b, c), y = side(a, b, d);
  if (!((x > CROSS && y < -CROSS) || (x < -CROSS && y > CROSS))) return false;
  const z = side(c, d, a), w = side(c, d, b);
  return (z > CROSS && w < -CROSS) || (z < -CROSS && w > CROSS);
}

function projection(points) {
  const lat = points.map((p) => p.lat), lng = points.map((p) => p.lng);
  const mid = (list) => (Math.min(...list) + Math.max(...list)) / 2 * rad;
  const la = mid(lat), lo = mid(lng), S = Math.sin(la), C = Math.cos(la);
  return (p) => {
    const a = p.lat * rad, d = p.lng * rad - lo, v = Math.cos(a) * Math.cos(d), k = S * Math.sin(a) + C * v;
    return [Math.cos(a) * Math.sin(d) / k * R, (C * Math.sin(a) - S * v) / k * R];
  };
}

// Segments and points by the squares of a grid, to look at the near ones only. What lies
// outside the box is in its outer squares
function grid(box, count) {
  const K = Math.max(4, Math.min(96, Math.ceil(Math.sqrt(count) * 2))), cells = Array.from({ length: K * K }, () => ({ lines: [], spots: [] }));
  const w = Math.max(box.x2 - box.x1, 1) / K, h = Math.max(box.y2 - box.y1, 1) / K;
  const cx = (x) => Math.max(0, Math.min(K - 1, Math.floor((x - box.x1) / w))), cy = (y) => Math.max(0, Math.min(K - 1, Math.floor((y - box.y1) / h)));
  // fn(cell) of every square the segment passes, till it says true
  function along(a, b, fn) {
    if (a[0] > b[0]) [a, b] = [b, a];
    const dx = b[0] - a[0], from = cx(a[0] - ON_LINE), to = cx(b[0] + ON_LINE);
    for (let c = from; c <= to; c++) {
      let y1 = a[1], y2 = b[1];
      if (dx > ON_LINE) {
        const at = (x) => a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (x - a[0]) / dx));
        if (c > from) y1 = at(box.x1 + c * w - ON_LINE);
        if (c < to) y2 = at(box.x1 + (c + 1) * w + ON_LINE);
      }
      for (let r = cy(Math.min(y1, y2) - ON_LINE), last = cy(Math.max(y1, y2) + ON_LINE); r <= last; r++) if (fn(cells[r * K + c])) return true;
    }
    return false;
  }
  return {
    along,
    line: (s) => along(s.a, s.b, (cell) => { cell.lines.push(s); }),
    spot: (i, p) => { for (let c = cx(p[0] - ON_LINE); c <= cx(p[0] + ON_LINE); c++) for (let r = cy(p[1] - ON_LINE); r <= cy(p[1] + ON_LINE); r++) cells[r * K + c].spots.push(i); },
  };
}

// type: see `ground` of plan-types.js; recipe: plan-recipe.js, all its parameters said; data: a load of the
// map; faction: the agent's; thrown: [[from, to]], points, in the order thrown. What the player says at «Шаги», who throws
// and where to begin, is of the steps and not of the drawing: nothing of it comes here
export function calcGround({ type, recipe, data, faction = null, thrown = [] }) {
  const { ground: { beyond, over: across } } = KINDS[type];
  const tests = zonesOf(recipe).map(inRing), inZone = (p) => tests.some((has) => has(p));
  const raze = recipe.capture && !!faction, theirs = (f) => !!faction && !!f && f !== 'neu' && f !== faction;
  const known = new Map(data.portals.filter(validPoint).map((p) => [coordKey(p), p]));
  const out = new Set(recipe.out.map(coordKey)), agreed = new Set(recipe.down.map(coordKey)), base = recipe.base.map(coordKey);
  const flat = projection(zonePoints(recipe));

  // ---- the portals ----
  const corners = zonesOf(recipe).flat(), wide = (k) => { const v = corners.map((p) => p[k]), min = Math.min(...v), max = Math.max(...v), m = (max - min) * MARGIN; return (x) => x >= min - m && x <= max + m; };
  const lat = wide('lat'), lng = wide('lng');
  const ps = new Map(), zoned = { all: 0, taken: 0, theirs: 0, under: 0 }; // taken: all but those left out; under: a field, and no link gets there
  const put = (p, key, zone) => {
    const mine = p.faction === faction;
    ps.set(key, { key, lat: +(+p.lat).toFixed(7), lng: +(+p.lng).toFixed(7), id: p.id, name: p.name, theirs: theirs(p.faction), mine, zone,
      // one to be taken yet will have 8 resonators of any level
      level: mine ? p.level : 0, resoCount: mine ? p.resoCount : null, cap: mine ? possibleLinkRangeM(p) : Infinity });
  };
  for (const [key, p] of known) {
    const zone = inZone(p);
    if (!zone && !(beyond && lat(p.lat) && lng(p.lng))) continue;
    if (zone) { zoned.all++; if (!out.has(key)) { zoned.taken++; if (theirs(p.faction)) zoned.theirs++; } }
    if (out.has(key) || (theirs(p.faction) && !(raze && zone))) continue;
    put(p, key, zone);
  }
  for (const p of recipe.base) if (!ps.has(coordKey(p))) put({ ...p, ...known.get(coordKey(p)) }, coordKey(p), inZone(p));
  const bound = new Set(); // the ends of the thrown that wouldn't be here but for them
  for (const p of thrown.flat()) { const key = coordKey(p); if (!ps.has(key)) { put({ ...p, ...known.get(key) }, key, false); bound.add(key); } }
  // the same in whatever order the map has them
  const list = [...ps.values()].sort((a, b) => a.lat - b.lat || a.lng - b.lng), n = list.length;
  const index = new Map(list.map((p, i) => [p.key, i])), at = (p) => index.get(coordKey(p)) ?? -1;

  // ---- what stands ----
  const falls = (p) => raze && !out.has(coordKey(p)) && (inZone(p) || agreed.has(coordKey(p)) || (theirs(known.get(coordKey(p))?.faction) && base.includes(coordKey(p))));
  const ours = new Set(thrown.map(([a, b]) => linkKey(a, b))), lines = [], standing = [], left = { links: 0 }, down = [], lids = []; // down, lids: the links and the fields to be taken down
  // the far ends of those of the agent's are numbered in turn, whatever order the map has them in
  const seen = [...mapLinks(data)].sort((a, b) => (a.key < b.key ? -1 : 1)), onBase = new Set(); // those of the other factions over the base
  if (raze && across && base.length === 2) {
    const [a, b] = base.map((k) => flat(ps.get(k)));
    for (const q of seen) if (q.faction !== faction && crosses(flat(q.a), flat(q.b), a, b) && ![q.a, q.b].every((p) => out.has(coordKey(p)))) onBase.add(q.key);
  }
  for (const q of seen) {
    if (ours.has(q.key)) continue;
    if (theirs(q.faction) && [q.a, q.b].some(inZone)) left.links++;
    if (q.faction !== faction && (falls(q.a) || falls(q.b) || onBase.has(q.key))) { down.push({ ends: [q.a, q.b].map(coordKey), a: flat(q.a), b: flat(q.b) }); continue; }
    if (faction && q.faction === faction && (at(q.a) >= 0 || at(q.b) >= 0)) {
      // the far end of a ready side may be anywhere
      for (const p of [q.a, q.b]) if (at(p) < 0) { index.set(coordKey(p), list.length); list.push({ key: coordKey(p), lat: +(+p.lat).toFixed(7), lng: +(+p.lng).toFixed(7), far: true, mine: true, cap: 0 }); }
      standing.push([at(q.a), at(q.b)]);
    }
    lines.push({ ends: [q.a, q.b].map(coordKey), a: flat(q.a), b: flat(q.b), i: at(q.a), j: at(q.b) });
  }
  const throwsUp = thrown.map(([a, b]) => [at(a), at(b)]);
  for (const [i, j] of throwsUp) lines.push({ ends: [list[i].key, list[j].key], a: flat(list[i]), b: flat(list[j]), i, j });
  const N = list.length, xy = list.map(flat), up = new Set([...standing, ...throwsUp].map(([i, j]) => pair(i, j)));
  function pair(i, j) { return i < j ? i * N + j : j * N + i; }
  const liveKeys = new Set(standing.map(([i, j]) => pair(i, j)));
  const len = (i, j) => Math.sqrt((xy[i][0] - xy[j][0]) ** 2 + (xy[i][1] - xy[j][1]) ** 2);

  // the fields that stay; one made of the thrown links is met again when they are thrown in turn
  // lost: under another's, lid: portal → the corners of a field over it
  const under = new Uint8Array(N), lost = new Uint8Array(N), lid = new Map(), stays = [];
  for (const f of data.fields ?? []) {
    if (f.v?.length !== 3 || !f.v.every(validPoint)) continue;
    if (f.faction !== faction && f.v.some((v, i) => falls(v) || onBase.has(linkKey(v, f.v[(i + 1) % 3])))) { lids.push({ ends: f.v.map(coordKey), field: true, over: fieldTest(f.v) }); continue; }
    if (f.faction === faction && f.v.some((v, i) => ours.has(linkKey(v, f.v[(i + 1) % 3])))) continue;
    stays.push(f);
    const over = fieldTest(f.v);
    for (let i = 0; i < n; i++) if (over(list[i])) { under[i] = 1; lid.set(i, f.v.map(at)); if (f.faction !== faction) lost[i] = 1; }
  }

  // ---- which two can be joined ----
  const xs = list.slice(0, n).map((_, i) => xy[i]), span = (k) => { let min = Infinity, max = -Infinity; for (let i = 0; i < n; i++) if (list[i].zone) { min = Math.min(min, xs[i][k]); max = Math.max(max, xs[i][k]); } return min > max ? [0, 1] : [min, max]; };
  const [[x1, x2], [y1, y2]] = [span(0), span(1)];
  const map = grid({ x1, x2, y1, y2 }, n + lines.length);
  lines.forEach(map.line);
  for (let i = 0; i < n; i++) map.spot(i, xy[i]);
  const inRings = !beyond ? zonesOf(recipe).map(linkInRing) : null;
  const whole = (i, j) => !inRings || inRings.some((has) => has(list[i], list[j]));
  const memo = new Uint8Array(N * N); // of a pair: 1 — it can be joined, 2 — it can't
  function free(i, j) {
    const a = xy[i], b = xy[j], d = len(i, j);
    if (d <= 2 * ON_LINE) return false;
    return !map.along(a, b, ({ lines: near, spots }) => near.some((l) => l.i !== i && l.j !== i && l.i !== j && l.j !== j && crosses(a, b, l.a, l.b))
      || spots.some((k) => k !== i && k !== j && Math.abs(side(a, b, xy[k])) <= ON_LINE * d
        && between(xy[k], a, b, d))) && whole(i, j);
  }
  // a link not there yet, with nothing in its way
  function joins(i, j) {
    const id = pair(i, j);
    if (i === j || up.has(id)) return false;
    return (memo[id] ||= free(i, j) ? 1 : 2) === 1;
  }

  // What is to be taken down before a link i–j can be there, and before anything is thrown from i: [{ends: the keys of its portals, field}]
  const inWay = (i, j) => down.filter((l) => crosses(xy[i], xy[j], l.a, l.b)), over = (i) => lids.filter((l) => l.over(list[i]));
  // the first of the links that stay across i–j, or null
  const blocks = (i, j) => (l) => ![l.i, l.j].some((k) => k === i || k === j) && crosses(xy[i], xy[j], l.a, l.b);
  const barrier = (i, j) => lines.find(blocks(i, j)) ?? null;
  // all of them, and the fields of another's that stay over i
  const barriers = (i, j) => lines.filter(blocks(i, j)), above = (i) => (lost[i] ? stays.filter((f) => f.faction !== faction && fieldTest(f.v)(list[i])).map((f) => ({ ends: f.v.map(coordKey) })) : []);

  // ---- what is thrown ----
  const sent = Array.from({ length: N }, () => new Set());
  for (const [i, j] of [...standing, ...throwsUp]) sent[i].add(j);
  const room = sent.map((to) => Math.max(0, GAME.outLinks - to.size));

  // what a triangle covers
  const covers = (a, b, c) => {
    const v = side(xy[a], xy[b], xy[c]) > 0 ? [xy[a], xy[b], xy[c]] : [xy[a], xy[c], xy[b]], min = v.map((p, i) => INSIDE * Math.hypot(v[(i + 1) % 3][0] - p[0], v[(i + 1) % 3][1] - p[1]));
    return (k) => side(v[0], v[1], xy[k]) > min[0] && side(v[1], v[2], xy[k]) > min[1] && side(v[2], v[0], xy[k]) > min[2];
  };

  // The throws in turn, after those thrown already. One that can't be made, its portal under
  // a field by then or without a link left, goes from its other end if it can, else is left
  // out: what comes back can be built. → {throws: [[from, to]], those thrown first, fields: [[a, b, c]] as
  // they close, early: how many of them by the links thrown already, gone: the throws left out, turned:
  // how many go from the other end, path}. sure: they are throws of the drawing there is, looked at by planSteps(): the map is not in
  // their way
  function run(throws, { sure = false } = {}) {
    const has = new Uint8Array(N * N), near = Array.from({ length: N }, () => []), shut = sure ? new Uint8Array(N) : Uint8Array.from(under), free = [...room];
    const made = [], fields = [], gone = [];
    let back = 0, path = 0, last = -1;
    const put = (i, j) => { has[i * N + j] = has[j * N + i] = 1; near[i].push(j); near[j].push(i); };
    const close = (i, j) => {
      const [p, q] = near[i].length < near[j].length ? [i, j] : [j, i], top = [null, null];
      for (const k of near[p]) if (k !== q && has[k * N + q]) {
        const s = side(xy[i], xy[j], xy[k]), bank = +(s > 0), size = Math.abs(s);
        if (size > 1e-4 && (!top[bank] || size > top[bank].size)) top[bank] = { k, size };
      }
      put(i, j);
      for (const t of top) if (t) {
        fields.push([i, j, t.k]);
        const over = covers(i, j, t.k);
        for (let k = 0; k < n; k++) if (!shut[k] && over(k)) shut[k] = 1;
      }
    };
    for (const [i, j] of standing) if (!has[i * N + j]) put(i, j);
    for (const [i, j] of throwsUp) { made.push([i, j]); if (!has[i * N + j]) close(i, j); }
    const first = made.length, early = fields.length;
    for (const t of throws) {
      let [i, j] = t;
      if (has[i * N + j]) continue;
      const able = (a, b) => !shut[a] && free[a] > 0 && len(a, b) <= list[a].cap;
      const barred = made.some(([a, b], k) => k >= first && a !== i && b !== i && a !== j && b !== j && crosses(xy[i], xy[j], xy[a], xy[b]));
      if (barred || (!able(i, j) && !able(j, i))) { gone.push(t); continue; }
      if (!able(i, j)) { [i, j] = [j, i]; back++; }
      free[i]--;
      made.push([i, j]);
      if (last >= 0 && last !== i) path += len(last, i);
      last = i;
      close(i, j);
    }
    return { throws: made, fields, early, gone, turned: back, path, shut };
  }
  const start = run([]), based = base.map((k) => index.get(k));
  const able = (i, j) => !start.shut[i] && room[i] > 0 && len(i, j) <= list[i].cap;
  const can = (i, j) => able(i, j) && joins(i, j);
  const use = (i) => i >= 0 && i < n && list[i].zone && !bound.has(list[i].key) && !lost[i];
  for (const [i, v] of lid) if (list[i].zone && (lost[i] || !v.some((c) => c >= 0 && (use(c) || based.includes(c)) && can(c, i)))) zoned.under++;

  return {
    type, recipe, faction, raze, list, n, xy, zoned: { ...zoned, links: left.links }, thrown: throwsUp, standing, data: { links: seen, fields: stays }, map: data, index, base: based,
    len, joins, run, covers, room, inWay, over, barrier, barriers, above,
    // the link stands: the plan's own or one's on the map; it was there before the plan
    up: (i, j) => up.has(pair(i, j)), live: (i, j) => liveKeys.has(pair(i, j)),
    // under a field, so nothing is thrown from it; lost: under another's, so nothing to it either
    shut: (i) => !!start.shut[i], lost: (i) => !!lost[i],
    // use: may get new links: in a zone, not left out, not lost; can: may be thrown, whatever else the plan has
    use, can,
  };
}
const between = (p, a, b, d) => { const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / d; return t > 0 && t < d; };

// The ground without the portals under a field: links to those take outgoing ones of its corners, so
// a star or a nest is tried without them, too. null: there are none
export const openOnly = (g) => (Array.from({ length: g.n }, (_, i) => i).some((i) => g.use(i) && g.shut(i)) ? { ...g, use: (i) => g.use(i) && !g.shut(i) } : null);

// of two results the better: more fields, then a shorter way; the first of equals
export const better = (a, b) => !b || a.fields.length > b.fields.length || (a.fields.length === b.fields.length && a.path < b.path - 0.5);
