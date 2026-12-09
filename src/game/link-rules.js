// Classic link and field rules shared by the planners: link range (base·L⁴,
// reachable only from a portal with all 8 resonators), the outgoing-link limit,
// "under a field" tests on the sphere and which fields a throw closes. Base
// numbers come from GAME; coordinate and pair keys live here so every module
// matches portals with the same precision.
import { GAME } from '../config.js';
import { greatArc } from '../map/geo.js';

export const BASE_LINK_RANGE_M = GAME.linkRangeBaseM;
export const BASE_OUTGOING_LIMIT = GAME.outLinks;
export const linkRangeM = (level, base = BASE_LINK_RANGE_M) => base * level ** 4;
export const possibleLinkRangeM = (portal, base = BASE_LINK_RANGE_M) =>
  portal.resoCount === 8 && portal.level ? linkRangeM(Math.min(portal.level + 1, 8), base) : Infinity;

export const latLng = ({ lat, lng }) => [lat, lng];
export const validPoint = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);
export const coordKey = (p) => (+p.lat).toFixed(7) + ',' + (+p.lng).toFixed(7);
export const pairKey = (a, b) => a < b ? a + '|' + b : b + '|' + a;
export const linkKey = (a, b) => pairKey(coordKey(a), coordKey(b));
export const pointSetKey = (points) => points.map(coordKey).sort().join('|');

const rad = Math.PI / 180;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (v) => Math.hypot(...v);
const EDGE_EPS = 1e-9;

export function pointVector(p) {
  const phi = p.lat * rad, lambda = p.lng * rad, c = Math.cos(phi);
  return [c * Math.cos(lambda), c * Math.sin(lambda), Math.sin(phi)];
}

// Tests the interior of a great-circle triangle, not its antipodal image.
// A vertex or edge does not prevent a throw. Map inspection can include edges.
export function fieldTest(vertices, { includeBoundary = false, vector = pointVector } = {}) {
  const [a, b, c] = vertices.map(vector);
  const edges = [cross(a, b), cross(b, c), cross(c, a)];
  const sign = Math.sign(dot(edges[0], c));
  const norms = edges.map(length);
  if (!sign || norms.some((n) => n < EDGE_EPS)) return () => false;
  const [u, v, w] = edges.map((e, i) => e.map((x) => x * sign / norms[i]));
  const min = includeBoundary ? -EDGE_EPS : EDGE_EPS;
  return (p) => {
    const x = vector(p);
    return dot(u, x) > min && dot(v, x) > min && dot(w, x) > min;
  };
}

export const fieldBank = (a, b, p) => Math.sign(dot(greatArc(latLng(a), latLng(b)).N, pointVector(p)));

// Spherical excess in steradians; use differences for tiny triangles.
export function fieldSize(vertices) {
  const [a, b, c] = vertices.map(pointVector);
  const triple = dot(a, cross(sub(b, a), sub(c, a)));
  return 2 * Math.atan2(Math.abs(triple), 1 + dot(a, b) + dot(b, c) + dot(c, a));
}

export function outgoingLinks(links = []) {
  const sources = new Map();
  for (const { a, b } of links) {
    if (!validPoint(a) || !validPoint(b) || coordKey(a) === coordKey(b)) continue;
    const k = coordKey(a);
    if (!sources.has(k)) sources.set(k, new Set());
    sources.get(k).add(linkKey(a, b));
  }
  return sources;
}

// A throw closes at most the largest triangle on either side of the link.
export function closedFields(link, candidates) {
  const groups = new Map([[1, []], [-1, []]]);
  const made = [], lost = [];
  for (const f of candidates) {
    const p = f.ps.find((v) => v.key !== link.from.key && v.key !== link.to.key);
    const group = p && groups.get(fieldBank(link.from, link.to, p));
    if (group) group.push(f);
    else lost.push(f);
  }
  for (const group of groups.values()) {
    if (!group.length) continue;
    const ordered = group.map((f) => ({ f, size: fieldSize(f.ps) })).sort((a, b) => b.size - a.size);
    made.push(ordered[0].f);
    lost.push(...ordered.slice(1).map(({ f }) => f));
  }
  return { made, lost };
}
