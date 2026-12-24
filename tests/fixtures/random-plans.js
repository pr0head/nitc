// Random plans on invented portals, and a random map under them.
import { arcsCross, greatArc } from '../../src/map/geo.js';
import { coordKey, fieldTest, linkKey } from '../../src/game/link-rules.js';

// a generator by its seed (mulberry32): a failed case can be run again
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(next() * n);
  return { next, int, chance: (p) => next() < p, pick: (list) => list[int(list.length)],
    shuffle: (list) => { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = int(i + 1); [out[i], out[j]] = [out[j], out[i]]; } return out; } };
}

const arc = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);
const seven = (n) => +n.toFixed(6);
export const randomPoint = (r, size = 0.02) => ({ lat: seven(55.7 + r.next() * size), lng: seven(37.6 + r.next() * size * 1.7) });

// links among the points that cross none of `over` and not each other: [[a, b]]
export function freeLinks(r, points, n, over = []) {
  const arcs = over.map(([a, b]) => arc(a, b)), out = [], have = new Set(over.map(([a, b]) => linkKey(a, b)));
  for (let tries = n * 6; tries > 0 && out.length < n; tries--) {
    const a = r.pick(points), b = r.pick(points);
    if (a === b || have.has(linkKey(a, b))) continue;
    const x = arc(a, b);
    if (arcs.some((y) => arcsCross(x, y))) continue;
    have.add(linkKey(a, b)); arcs.push(x); out.push([a, b]);
  }
  return out;
}

// → {portals, shapes}: links that don't cross, drawn as triangles where three of
// them make one (most of such, or all) and as lines. Portals: ours, level 8, full
export function randomPlan(r, { size = 4 + r.int(9), dense = 2.4 } = {}) {
  const portals = Array.from({ length: size }, (_, i) => ({ id: 'p' + i, name: 'П' + i, ...randomPoint(r), faction: 'res', level: 8, resoCount: 8 }));
  const links = freeLinks(r, portals, Math.ceil(size * dense * (0.4 + 0.6 * r.next())));
  const have = new Set(links.map(([a, b]) => linkKey(a, b))), inTri = new Set(), shapes = [];
  const color = '#a24ac3', at = ({ lat, lng }) => ({ lat, lng });
  for (let i = 0; i < size; i++) for (let j = i + 1; j < size; j++) for (let k = j + 1; k < size; k++) {
    const ps = r.shuffle([portals[i], portals[j], portals[k]]);
    const ids = [linkKey(ps[0], ps[1]), linkKey(ps[1], ps[2]), linkKey(ps[2], ps[0])];
    if (!ids.every((id) => have.has(id)) || r.chance(0.15)) continue;
    ids.forEach((id) => inTri.add(id));
    shapes.push({ type: 'polygon', color, latLngs: ps.map(at) });
  }
  for (const [a, b] of links) if (!inTri.has(linkKey(a, b))) shapes.push({ type: 'polyline', color, latLngs: [at(a), at(b)] });
  return { portals, shapes: r.shuffle(shapes), links };
}

// what is pinned to a share of the links: directions, steps, throws
export function pinSome(r, { shapes, links }, { dir = 0, step = 0 } = {}) {
  const say = new Map(links.map(([a, b]) => [linkKey(a, b), {
    from: r.chance(dir) ? coordKey(r.pick([a, b])) : null, step: r.chance(step) ? 1 + r.int(6) : null, seq: r.chance(step / 2) ? 1 + r.int(20) : null }]));
  return shapes.map((s) => {
    const v = s.latLngs, n = s.type === 'polygon' ? v.length : v.length - 1;
    const rows = { dir: [], step: [], seq: [] };
    for (let i = 0; i < n; i++) {
      const a = v[i], b = v[(i + 1) % v.length], e = say.get(linkKey(a, b));
      rows.dir.push(e.from == null ? null : e.from === coordKey(a) ? 1 : 0);
      rows.step.push(e.step); rows.seq.push(e.seq);
    }
    const nitc = Object.fromEntries(Object.entries(rows).filter(([, row]) => row.some((x) => x != null)));
    return Object.keys(nitc).length ? { ...s, nitc } : s;
  });
}

export const covers = (field, p) => fieldTest(field.v)(p);
export const emptyMap = (portals) => ({ portals, links: [], fields: [], corners: [], truncated: {}, observedAt: 1 });
