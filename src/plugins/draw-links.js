// The drawing as links: what the tools of «Рисунок» change is a link or a
// portal, while the plan keeps shapes (plan-format.js). No DOM and no map here:
// every edit takes the shapes and returns new ones, the old stay as they were.
//
// A link is every side between the same two portals, whichever shapes it is in.
// It has its fields: from (the portal it is thrown from, by the player's arrow), step, seq
// (its throw), live (stood before the plan), colour; of a plan worked out by and n: the
// portal and the number of its throw there. In a shape they are kept by the number of the
// side (nitc.dir, step, seq, live, ink; pin and calc), and an edit shifts the numbers, so
// every edit reads the fields by the link's ends, builds the shapes and writes the
// fields back on each side of the link. What dir, step and seq repeat of calc is written by
// plan-route.js (copyOrder) after it.
import { greatArc, arcsCross, distanceM, midpoint } from '../map/geo.js';
import { coordKey, fieldBank, fieldSize, fieldTest, latLng, linkKey, pairKey, pointSetKey } from '../game/link-rules.js';
import { DEF_COLOR, eachSide } from './plan-format.js';

const FIELDS = ['from', 'step', 'seq', 'live', 'by', 'n'];
const point = ({ lat, lng }) => ({ lat, lng });
const colorOf = (s) => s.color || DEF_COLOR;

// → Map id → {id, a, b, from, step, seq, live, by, n, color}: a, b — its ends as
// drawn first, from — the key of one of them. What is pinned comes from the
// first shape that says, the colour from the last one: it is drawn on top.
export function linksOf(shapes) {
  const links = new Map();
  let n = 0;
  eachSide(shapes, (id, s, i) => {
    const v = s.latLngs, a = v[i], b = v[(i + 1) % v.length], at = s.nitc;
    if (!links.has(id)) links.set(id, { id, a, b, from: null, step: null, seq: null, live: null, by: null, n: null, color: null, last: 0 });
    const e = links.get(id), calc = at?.calc?.[i], dir = calc ? at.pin?.[i] : at?.dir?.[i];
    if (dir === 0 || dir === 1) e.from ??= coordKey(dir ? a : b);
    if (calc) { if (!e.n) { e.by = coordKey(calc > 0 ? a : b); e.n = Math.abs(calc); } } else {
      e.step ??= at?.step?.[i] ?? null;
      e.seq ??= at?.seq?.[i] ?? null;
    }
    e.live ??= at?.live?.[i] ?? null;
    e.color = at?.ink?.[i] ?? colorOf(s);
    e.last = n++;
  });
  return links;
}

const captureOf = (shapes) => shapes.find((s) => s.nitc?.capture)?.nitc.capture;
const sidesOf = (s) => {
  const out = [];
  eachSide([s], (id, _, i) => out.push({ id, a: s.latLngs[i], b: s.latLngs[(i + 1) % s.latLngs.length] }));
  return out;
};

// the shapes with the links' fields on their sides. ink: false — the colours are
// right already. painted: the links a colour was just given to; a shape
// whose sides have all come to one colour takes it whole, its fill with them.
function write(shapes, links, { capture, ink = true, painted } = {}) {
  return shapes.map((s, at) => {
    const { dir, step, seq, live, ink: was, calc, pin, capture: _, ...nitc } = s.nitc || {};
    const v = s.latLngs, n = s.type === 'polygon' ? v.length : v.length - 1;
    const row = () => new Array(n).fill(null);
    const out = { dir: row(), step: row(), seq: row(), live: row(), ink: row(), calc: row(), pin: row() };
    let color = colorOf(s), own = s.type === 'polyline';
    for (let i = 0; i < n; i++) {
      const a = coordKey(v[i]), b = coordKey(v[(i + 1) % v.length]), e = a !== b && links.get(pairKey(a, b));
      if (!e) continue;
      if (e.n) out.calc[i] = e.by === a ? e.n : -e.n;
      if (e.from === a || e.from === b) out[e.n ? 'pin' : 'dir'][i] = e.from === a ? 1 : 0;
      for (const k of e.n ? ['live'] : ['step', 'seq', 'live']) out[k][i] = e[k];
      out.ink[i] = e.color;
      if (painted?.has(e.id)) own = true;
    }
    if (!ink) out.ink = was || row();
    else {
      const first = out.ink.find((c) => c != null);
      if (own && first && out.ink.every((c) => c == null || c === first)) color = first;
      out.ink = out.ink.map((c) => (c === color ? null : c));
    }
    for (const k in out) if (out[k].some((x) => x != null)) nitc[k] = out[k];
    if (at === 0 && capture) nitc.capture = capture;
    const { nitc: __, ...rest } = s;
    return { ...rest, color, latLngs: v.map(point), ...(Object.keys(nitc).length ? { nitc } : {}) };
  });
}

// a shape that lost a side or folded falls into lines, one for each side no
// other shape has. items: [{s, sides}] — sides: the ones left of a shape to
// take apart, else the shape stays; moved: it may have met its double
function regroup(items) {
  const have = new Set(), rings = new Set(), out = [];
  const keep = (it) => {
    const ids = sidesOf(it.s).map((e) => e.id), ring = it.s.type === 'polygon' ? ids.slice().sort().join(' ') : '';
    if (it.moved && rings.has(ring)) { it.drop = true; return; }
    if (ring) rings.add(ring);
    for (const id of ids) have.add(id);
  };
  items.filter((it) => !it.sides && !it.moved).forEach(keep);
  items.filter((it) => it.moved && it.s.type === 'polygon').forEach(keep);
  for (const it of items) {
    if (it.drop) continue;
    if (!it.sides && !(it.moved && it.s.type === 'polyline')) { out.push(it.s); continue; }
    const left = (it.sides || sidesOf(it.s)).filter((e) => !have.has(e.id));
    if (!it.sides) {
      if (left.length) out.push(it.s);
    } else {
      const seen = new Set();
      for (const e of left) if (!seen.has(e.id)) {
        seen.add(e.id);
        out.push({ type: 'polyline', color: colorOf(it.s), latLngs: [point(e.a), point(e.b)] });
      }
    }
    for (const e of left) have.add(e.id);
  }
  return out;
}

// ---- edits ----
// added over the links there are: those keep all they have, the new ones get
// the colour of the shape
export function addShapes(shapes, added, { drop } = {}) {
  const links = linksOf(shapes);
  for (const [id, e] of linksOf(added)) if (!links.has(id)) links.set(id, e);
  return write([...shapes.filter((s) => s !== drop), ...added], links, { capture: captureOf(shapes) });
}

// ids: a Set of links
export function removeLinks(shapes, ids) {
  const links = linksOf(shapes);
  const next = regroup(shapes.map((s) => {
    const sides = sidesOf(s), left = sides.filter((e) => !ids.has(e.id));
    return left.length === sides.length ? { s } : { s, sides: left };
  }));
  return write(next, links, { capture: captureOf(shapes) });
}

export function paintLinks(shapes, ids, color) {
  const links = linksOf(shapes);
  for (const id of ids) if (links.has(id)) links.get(id).color = color;
  return write(shapes, links, { capture: captureOf(shapes), painted: ids });
}

// every link of the portal at key goes to the point `to`. Where it stands on
// another portal of the plan, links and fields that become the same are one.
export function movePortal(shapes, key, to) {
  const dest = coordKey(to), links = new Map();
  const at = (p) => (coordKey(p) === key ? to : p);
  for (const e of linksOf(shapes).values()) {
    const a = at(e.a), b = at(e.b), id = linkKey(a, b);
    if (coordKey(a) === coordKey(b)) continue;
    const there = (k) => (k === key ? dest : k), from = there(e.from), by = there(e.by), was = links.get(id);
    if (!was) { links.set(id, { ...e, id, a, b, from, by }); continue; }
    was.from ??= from;
    if (!was.n) Object.assign(was, { by, n: e.n });
    for (const k of ['step', 'seq', 'live']) was[k] ??= e[k];
    if (e.last > was.last) { was.last = e.last; was.color = e.color; }
  }
  const next = regroup(shapes.map((s) => {
    if (!s.latLngs.some((p) => coordKey(p) === key)) return { s };
    const v = s.latLngs.map(at), moved = { ...s, latLngs: v };
    return new Set(v.map(coordKey)).size < v.length ? { s: moved, sides: sidesOf(moved) } : { s: moved, moved: true };
  }));
  return write(next, links, { capture: captureOf(shapes) });
}

// ---- undo ----
// entry: {model, after, moved}: the shapes before the edit and right after it,
// moved: {from, to} — the points a portal was carried between. Directions and the
// order set since the edit are not part of it and stay: → the shapes to return to.
export function restore(entry, shapes) {
  const was = linksOf(entry.model), after = linksOf(entry.after), now = linksOf(shapes);
  const from = entry.moved && coordKey(entry.moved.from), to = entry.moved && coordKey(entry.moved.to);
  const there = (p) => (coordKey(p) === from ? entry.moved.to : p);
  // cleared for every link since
  const cleared = (k) => [...after.values()].some((e) => e[k] != null) && ![...now.values()].some((e) => e[k] != null);
  const gone = ['from', 'step', 'seq'].filter(cleared);
  for (const e of was.values()) {
    const id = linkKey(there(e.a), there(e.b)), then = after.get(id), cur = now.get(id);
    if (!cur || !then) { for (const k of gone) e[k] = null; continue; }
    const carried = from && id !== e.id;
    for (const k of FIELDS) if (cur[k] !== then[k]) e[k] = (k === 'from' || k === 'by') && carried && cur[k] === to ? from : cur[k];
  }
  return write(entry.model, was, { ink: false, capture: captureOf(shapes.length ? shapes : entry.model) });
}

// ---- another field on a link ----
const ends = (shapes) => {
  const out = new Map(), add = (p, q) => {
    const k = coordKey(p);
    if (!out.has(k)) out.set(k, new Map());
    out.get(k).set(coordKey(q), q);
  };
  for (const { a, b } of linksOf(shapes).values()) { add(a, b); add(b, a); }
  return out;
};
// the portals linked in the plan to both a and b, whatever shapes the links are in
export function apexes(shapes, a, b, near = ends(shapes)) {
  const other = near.get(coordKey(b));
  return [...(near.get(coordKey(a)) || [])].filter(([k]) => other?.has(k)).map(([, p]) => p);
}
export const arcsOf = (shapes) => [...linksOf(shapes).values()].map((e) => greatArc(latLng(e.a), latLng(e.b)));
const far = (p, q) => distanceM(latLng(p), latLng(q));

// the vertex of the outermost field over a–b on the side of `top`, one of their vertices
const outermost = (tops, a, b, top) => tops.filter((p) => fieldBank(a, b, p) === fieldBank(a, b, top))
  .reduce((x, y) => (fieldSize([a, b, y]) > fieldSize([a, b, x]) ? y : x), top);

// the bases of the fields with a vertex at `top`: [{id, a, b}], a link each
export function basesOf(shapes, top, near = ends(shapes)) {
  const next = [...(near.get(coordKey(top)) || [])], out = [];
  next.forEach(([k, a], i) => {
    for (const [q, b] of next.slice(i + 1)) if (near.get(k).has(q) && fieldBank(a, b, top) !== 0) out.push({ id: pairKey(k, q), a, b });
  });
  return out;
}
// Those a next field may stand on. On the others none can, whatever its portal: an
// end of the base is under a field of the plan that the fields to cover are not
// under, so a link from that end would cross its side; or it can't take in all
// that is linked to the vertex it covers (roomOver), as in a star closed all around.
// One of the plan's own portals may still do there.
export function openBases(shapes, top) {
  const near = ends(shapes), own = [...new Map([...near.values()].flatMap((m) => [...m])).values()], arcs = arcsOf(shapes);
  const fields = shapes.filter((s) => s.type === 'polygon' && s.latLngs.length === 3).map((s) => fieldTest(s.latLngs));
  return basesOf(shapes, top, near).filter(({ a, b }) => {
    const cover = outermost(apexes(shapes, a, b, near), a, b, top);
    if (fields.some((under) => (under(a) || under(b)) && !under(cover))) return false;
    return roomOver(near, a, b, cover) || !!pickField(shapes, a, b, own, { top, arcs, near }).p;
  });
}
// Whether a new portal may be the vertex of a field over a–b that covers `cover`. Whatever hangs together
// with it by links past a and b is inside then, too, or a link would cross a side: so all of it is on the
// one side of a–b, and the sides that take it in from a and from b have to meet
const SLACK = 0.01; // radians: for the sphere; the portals themselves say the last word
function roomOver(near, a, b, cover) {
  const seen = new Set([a, b, cover].map(coordKey)), queue = [cover], bank = fieldBank(a, b, cover);
  const [A, B] = [a, b].map(latLng), turn = (from, to, p) => angleAt(from, to, latLng(p));
  let atA = 0, atB = 0;
  while (queue.length) {
    const p = queue.pop();
    if (fieldBank(a, b, p) !== bank) return false;
    atA = Math.max(atA, turn(A, B, p)); atB = Math.max(atB, turn(B, A, p));
    for (const [k, q] of near.get(coordKey(p)) ?? []) if (!seen.has(k)) { seen.add(k); queue.push(q); }
  }
  return atA + atB < Math.PI + SLACK;
}
// between the links from `from` to p and to q
function angleAt(from, p, q) {
  const u = greatArc(from, p).N, v = greatArc(from, q).N, dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  return Math.acos(Math.max(-1, Math.min(1, dot / (Math.hypot(...u) * Math.hypot(...v)))));
}

// The vertex of the next field over the link a–b, one of `portals`, the nearest
// that fits. top: a vertex of the fields on it, the outermost on that side is
// covered; without it the link has no field yet and either side will do.
// expect(cover) — given while not all the portals are known: {at, near(p)}, the
// spot the vertex should be at and whether a portal is close enough to it.
// arcs, near: arcsOf() and ends() of the shapes, if there already.
// → {p} a portal, {at} a spot without one, or {} — nothing fits
export function pickField(shapes, a, b, portals, { top, expect, arcs = arcsOf(shapes), near: linked } = {}) {
  const tops = apexes(shapes, a, b, linked), cover = top ? outermost(tops, a, b, top) : null;
  const used = new Set([a, b, ...tops].map(coordKey));
  const fits = (p) => !used.has(coordKey(p)) && fieldBank(a, b, p) !== 0 && (!cover || fieldTest([a, b, p])(cover)) &&
    [a, b].every((v) => { const arc = greatArc(latLng(v), latLng(p)); return !arcs.some((x) => arcsCross(arc, x)); });
  const [lat, lng] = midpoint(latLng(a), latLng(b)), from = cover || { lat, lng };
  const { at, near = () => true } = expect?.(cover) || {};
  const p = portals.map((x) => ({ x, d: far(from, x) })).sort((x, y) => x.d - y.d).find(({ x }) => near(x) && fits(x))?.x;
  return p ? { p } : at ? { at } : {};
}
export const hasField = (shapes, points) => shapes.some((s) => s.type === 'polygon' && s.latLngs.length === 3 && pointSetKey(s.latLngs) === pointSetKey(points));

// ---- what is under a tap ----
const toSegment = (x, y, [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx - x, ay + t * dy - y);
};
// All in screen pixels. portals: [{key, x, y}]; links: [{id, ka, kb, path:
// [[x, y], …]}]; reach: {portal, link}. A portal goes first, but takes no more
// than a third of its shortest link: the middle of that one must be left to it.
// → {portal: key}, {link: id} or null
export function hit({ x, y }, { portals, links }, reach) {
  const room = new Map();
  for (const { ka, kb, path } of links) {
    const len = Math.hypot(path[0][0] - path.at(-1)[0], path[0][1] - path.at(-1)[1]) / 3;
    for (const k of [ka, kb]) room.set(k, Math.min(room.get(k) ?? Infinity, len));
  }
  let best = null, bd = Infinity;
  for (const p of portals) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd && d <= Math.min(reach.portal, room.get(p.key) ?? Infinity)) { bd = d; best = { portal: p.key }; }
  }
  if (best) return best;
  bd = reach.link;
  for (const { id, path } of links) {
    for (let i = 1; i < path.length; i++) {
      const d = toSegment(x, y, path[i - 1], path[i]);
      if (d < bd || (d === bd && !best)) { bd = d; best = { link: id }; }
    }
  }
  return best;
}

// ---- the chain of the line tool ----
// {last, made}: the portal the next link goes from, and how many links of the
// plan the chain has drawn
export const CHAIN = { last: null, made: 0 };
// → {chain, add}: add — the ends of the link to draw
export function chainTap(chain, p, shapes) {
  if (!chain.last) return { chain: { last: p, made: 0 } };
  if (coordKey(chain.last) === coordKey(p)) return { chain: CHAIN };
  if (linksOf(shapes).has(linkKey(chain.last, p))) return { chain: { ...chain, last: p } };
  return { chain: { last: p, made: chain.made + 1 }, add: [chain.last, p] };
}
// shapes: before the undo, the chain's last link is the last of them.
// → {chain, undo}: undo — whether an edit of the plan is to be taken back
export function chainUndo(chain, shapes) {
  if (chain.made) return { chain: { last: point(shapes.at(-1).latLngs[0]), made: chain.made - 1 }, undo: true };
  return chain.last ? { chain: CHAIN, undo: false } : { chain, undo: true };
}
