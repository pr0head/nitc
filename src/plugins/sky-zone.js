// What of the plan's place has been seen, and what to ask for next. A plan too large for one answer of the map is
// looked at in parts: its links in pieces (zoom 13: every link and field, no portals), its portals in frames
// (zoom 15). For each it is known apart when all the links were seen there and when the portals: an answer that
// had to leave portals out has shown the links all the same. Any load counts, that of the screen too.
//
// The time is kept by the lines themselves, cut into short parts along their arcs, not by the pieces: a piece is
// only a way to ask for some of them at once, and another drawing of the plan divides into others. A link of the
// map that crosses a line does it in one of its parts, and a load with this part in it had to have the link.
// No DOM and no requests here.
import { geodesicPath } from '../map/geo.js';
import { coordKey } from '../game/link-rules.js';

export const LINKS_ZOOM = 13, PORTALS_ZOOM = 15;
const PART_M = 500, KM_LAT = 111.32;
const SIDE = 5, WIDE = 30, WIDE_SIDE = 15;  // km: of a piece, of a plan so large that its pieces are the other ones
const FRAME = 1, LEAST = 0.6;               // km: a frame, and what isn't divided any more
const MARGIN = 0.0002;                      // °, around what is asked for
const SPARSE = 500;                         // links in an answer: the next piece may be larger
const LOADS = 8;                            // as many as plan-sight.js looks through for a new line

const kmOf = (b) => { const lat = Math.min(Math.abs(b.s), Math.abs(b.n)); return { x: (b.e - b.w) * KM_LAT * Math.cos(lat * Math.PI / 180), y: (b.n - b.s) * KM_LAT }; };
const within = (x, b) => x.s >= b.s && x.n <= b.n && x.w >= b.w && x.e <= b.e;
const around = (list) => ({ s: Math.min(...list.map((x) => x.s)), n: Math.max(...list.map((x) => x.n)), w: Math.min(...list.map((x) => x.w)), e: Math.max(...list.map((x) => x.e)) });
const wide = (b, by = MARGIN) => ({ s: b.s - by, n: b.n + by, w: Math.max(-180, b.w - by), e: Math.min(180, b.e + by) });
const midOf = (x) => ({ lat: (x.s + x.n) / 2, lng: (x.w + x.e) / 2 });

// The arc a – b in parts: the bounds of each. One over the 180th meridian ends at it on both sides
export function partsOf(a, b) {
  const path = geodesicPath([[a.lat, a.lng], [b.lat, b.lng]]), out = [];
  const add = (p, q) => {
    const turn = Math.floor(((p[1] + q[1]) / 2 + 180) / 360), [x, y] = [p[1], q[1]].map((lng) => lng - turn * 360);
    out.push({ s: Math.min(p[0], q[0]), n: Math.max(p[0], q[0]), w: Math.min(x, y), e: Math.max(x, y), at: 0 });
  };
  for (let i = 1; i < path.length; i++) {
    const [p, q] = [path[i - 1], path[i]], { x, y } = kmOf(around([{ s: p[0], n: p[0], w: p[1], e: p[1] }, { s: q[0], n: q[0], w: q[1], e: q[1] }]));
    const n = Math.max(1, Math.ceil(Math.hypot(x, y) * 1000 / PART_M - 1e-6)), spot = (k) => [p[0] + (q[0] - p[0]) * k / n, p[1] + (q[1] - p[1]) * k / n];
    for (let k = 0; k < n; k++) {
      const u = spot(k), v = spot(k + 1), edge = Math.ceil((Math.min(u[1], v[1]) + 180) / 360) * 360 - 180;
      if (edge > Math.min(u[1], v[1]) && edge < Math.max(u[1], v[1])) { const t = (edge - u[1]) / (v[1] - u[1]), m = [u[0] + (v[0] - u[0]) * t, edge]; add(u, m); add(m, v); } else add(u, v);
    }
  }
  return out;
}

// things with bounds → groups no larger than side km, by a grid laid from their corner
function cells(things) {
  if (!things.length) return [];
  // the longitudes beside one of them, whichever side of the 180th meridian
  const zero = midOf(things[0]).lng, turned = things.map((x) => { const { lat, lng } = midOf(x), by = Math.round((zero - lng) / 360); return { x, lat, lng: lng + by * 360, by }; });
  const all = { s: Math.min(...turned.map((t) => t.lat)), n: Math.max(...turned.map((t) => t.lat)), w: Math.min(...turned.map((t) => t.lng)), e: Math.max(...turned.map((t) => t.lng)) };
  const { x, y } = kmOf(all), side = Math.max(x, y) > WIDE ? WIDE_SIDE : SIDE, count = (km) => Math.max(1, Math.ceil(km / side - 0.05));
  const [nx, ny] = [count(x), count(y)], out = new Map(), place = (v, from, to, n) => Math.min(n - 1, Math.floor((v - from) / ((to - from) || 1) * n));
  for (const t of turned) {
    const key = [place(t.lat, all.s, all.n, ny), place(t.lng, all.w, all.e, nx), t.by].join();
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(t.x);
  }
  return [...out.values()];
}
// one group in two, across its longer side; null: it is small already
function halves(things) {
  const box = around(things), { x, y } = kmOf(box);
  if (things.length < 2 || Math.max(x, y) < LEAST) return null;
  const mid = midOf(box), low = things.filter((t) => { const m = midOf(t); return x >= y ? m.lng < mid.lng : m.lat < mid.lat; });
  return low.length && low.length < things.length ? [low, things.filter((t) => !low.includes(t))] : null;
}

// Portals [{key, lat, lng}] → frames, each no larger than 1 km, the first ones first
export function framesOf(portals) {
  const out = [];
  for (const p of portals) {
    const at = { s: p.lat, n: p.lat, w: p.lng, e: p.lng };
    const had = out.find((f) => { const { x, y } = kmOf(around([f.box, at])); return Math.max(x, y) <= FRAME && f.box.w * p.lng >= 0; });
    if (had) { had.box = around([had.box, at]); had.portals.push(p); } else out.push({ box: at, portals: [p] });
  }
  return out;
}
// a frame as it is asked for: a kilometre across, what it is of in the middle
const frameBox = ({ box }) => {
  const m = midOf(box), y = FRAME / 2 / KM_LAT, x = y / Math.cos(m.lat * Math.PI / 180);
  return wide({ s: Math.min(box.s, m.lat - y), n: Math.max(box.n, m.lat + y), w: Math.min(box.w, m.lng - x), e: Math.max(box.e, m.lng + x) }, 0);
};

const allLinks = (d) => !!d.bbox && !d.lod?.min_link_length_m && !d.truncated?.links && !d.truncated?.fields;
const allPortals = (d) => allLinks(d) && !d.portalsOmitted && d.lod?.has_portals !== false && !d.truncated?.portals;

export function createSkyZone() {
  let id = null, lines = new Map(), pieces = [], level = 0; // lines: the link → {parts, rank}; a piece: {parts, depth}; level: how many times the last ones had to be divided
  let portals = new Map(), loads = [];                      // portals: key → {key, lat, lng, at}
  let version = 0, first = 0, overview = 0, cut = null;                  // first: pieces by the first division; overview: when the long links were asked for; the box one answer was too small for, {box, at}

  const parts = () => [...lines.values()].flatMap((l) => l.parts);
  const oldest = (piece) => { let at = Infinity; for (const p of piece.parts) if (p.at < at) at = p.at; return at; };
  const rankOf = (piece) => { let rank = Infinity; for (const p of piece.parts) if (p.line.rank < rank) rank = p.line.rank; return rank; };
  function mark(d, some, all) {
    const { bbox: box, observedAt: at = 0 } = d;
    if (allLinks(d)) for (const p of some) if (p.at < at && within(p, box)) p.at = at;
    if (allPortals(d)) for (const p of all) if (p.at < at && p.lat >= box.s && p.lat <= box.n && p.lng >= box.w && p.lng <= box.e) p.at = at;
  }
  const box = () => { const all = [...parts(), ...[...portals.values()].map((p) => ({ s: p.lat, n: p.lat, w: p.lng, e: p.lng }))]; return all.length ? around(all) : null; };

  const zone = {
    get id() { return id; },
    // the plan goes on under another id
    rename(from, to) { if (id === from) id = to; },
    // changes with every line or portal that wasn't there
    get version() { return version; },
    // The lines of the plan [[a, b, link id]] and its portals. What is known of those that were there is kept; the
    // new ones are looked for in the last loads. → whether anything has changed
    plan(next, sides, ps) {
      if (next !== id) { id = next; lines = new Map(); portals = new Map(); pieces = []; loads = []; level = overview = 0; cut = null; }
      const had = lines, was = portals, fresh = [], news = [];
      const ids = new Set(sides.map(([, , key]) => key)), same = had.size === ids.size && [...ids].every((key) => had.has(key));
      if (!same) {
        lines = new Map();
        for (const [a, b, key] of sides) {
          if (lines.has(key)) continue;
          const line = had.get(key) ?? { rank: Infinity, parts: partsOf(a, b) };
          if (!had.has(key)) for (const p of line.parts) { p.line = line; fresh.push(p); }
          lines.set(key, line);
        }
        pieces = cells(parts()).map((list) => ({ parts: list, depth: 0 }));
        first = pieces.length;
      }
      portals = new Map(ps.map(({ lat, lng, key = coordKey({ lat, lng }) }) => [key, was.get(key) ?? { key, lat, lng, at: 0 }]));
      for (const [key, p] of portals) if (!was.has(key)) news.push(p);
      if (fresh.length || news.length) { version++; for (const d of loads) mark(d, fresh, news); }
      return !same || news.length > 0 || was.size !== portals.size;
    },
    // where the lines come in the steps: link id → its place, the nearest first
    order(ranks) { for (const [key, line] of lines) line.rank = ranks.get(key) ?? Infinity; },
    // a load of the map, whole or cut
    seen(data) {
      if (!data?.bbox || id == null || loads.includes(data)) return;
      loads = [...loads, data].slice(-LOADS);
      mark(data, parts(), portals.values());
    },

    // ---- what is known ----
    // whether the links along these lines (all: null) were seen since; the portals
    links(since = 1, ids = null) { return [...lines].every(([key, l]) => (ids && !ids.has(key)) || l.parts.every((p) => p.at >= since)); },
    // the lines all seen since, but those in had
    whole(since, had) { return [...lines].filter(([key, l]) => !had.has(key) && l.parts.every((p) => p.at >= since)).map(([key]) => key); },
    // whether any of them, a part of one will do; and as of when all of them are known, 0: not all are
    some() { for (const l of lines.values()) if (l.parts.some((p) => p.at)) return true; return false; },
    asOf(ids = null) { let at = Infinity; for (const [key, l] of lines) if (!ids || ids.has(key)) for (const p of l.parts) if (p.at < at) at = p.at; return at === Infinity ? 0 : at; },
    portal: (key, since = 1) => (portals.get(key)?.at ?? 0) >= since,
    // how many pieces the plan has before any is divided
    get first() { return first; },
    pieces: (since = 1) => ({ seen: pieces.filter((p) => oldest(p) >= since).length, of: pieces.length }),

    // ---- what to ask for ----
    // The box of all of it, by the arcs: a line between two portals bends to the north of both. null: there is nothing,
    // or it is on both sides of the 180th meridian
    area() { const b = box(); return b && b.e - b.w <= 180 ? wide(b) : null; },
    // whether all of it is in that box
    inside(b) { const now = box(); return !now || (!!b && within(now, b)); },
    // one answer was too small for all of it; whether that is known
    tooLarge(at) { cut = { box: box(), at }; },
    isLarge(since) { const now = cut && box(); return !!now && cut.at >= since && within(cut.box, now); },
    // the long links of the whole place: {box, zoom}; null: there is no need
    far(since) {
      if (pieces.length <= 2 || overview >= since) return null;
      const all = box(), { x, y } = kmOf(all);
      if (all.e - all.w > 180) return null; // on both sides of the 180th meridian
      return { box: wide(all), zoom: Math.max(x, y) <= 15 ? 11 : 10, done: (at) => { overview = at; } };
    },
    frames(keys, since) { return framesOf(keys.map((key) => portals.get(key)).filter((p) => p && p.at < since)); },
    frame: (f) => ({ box: frameBox(f), zoom: PORTALS_ZOOM, halves: () => halves(f.portals.map((p) => ({ s: p.lat, n: p.lat, w: p.lng, e: p.lng, p })))?.map((list) => ({ box: around(list), portals: list.map((x) => x.p) })) ?? [] }),
    // the pieces to look at: never seen first, among them the nearest steps', then the oldest; ids: along these lines alone
    due(since, ids = null) {
      const wanted = ids && new Set([...ids].flatMap((key) => lines.get(key)?.parts ?? []));
      return pieces.filter((p) => !p.lost && oldest(p) < since && (!wanted || p.parts.some((x) => wanted.has(x)))).map((piece) => ({ piece, at: oldest(piece), rank: rankOf(piece) }))
        .sort((x, y) => !!x.at - !!y.at || (x.at ? x.at - y.at : 0) || x.rank - y.rank).map((x) => x.piece);
    },
    // The first of them as it is asked for: as small as the last answers were enough for
    next(since, ids) {
      for (;;) {
        const [piece] = zone.due(since, ids);
        if (!piece) return null;
        const two = piece.depth < level ? halves(piece.parts) : null;
        if (!two) return { box: wide(around(piece.parts)), zoom: LINKS_ZOOM, piece };
        pieces.splice(pieces.indexOf(piece), 1, ...two.map((list) => ({ parts: list, depth: piece.depth + 1 })));
      }
    },
    // What has come for it, null: nothing. One cut is divided, and so are the next ones; lost: it can't be, or there is no answer
    came(piece, data) {
      if (data && allLinks(data)) { if (level && (data.links?.length ?? 0) < SPARSE) level--; return; }
      const two = data && halves(piece.parts), i = pieces.indexOf(piece);
      if (!two) { piece.lost = true; return; }
      level = piece.depth + 1;
      if (i >= 0) pieces.splice(i, 1, ...two.map((list) => ({ parts: list, depth: level })));
    },
    // those that couldn't be had are asked for again
    again() { for (const p of pieces) delete p.lost; },
  };
  return zone;
}
export { allLinks, allPortals };
