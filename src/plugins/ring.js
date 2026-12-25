// The contour of a zone: 3 to 40 points around the portals a plan is worked out of. Its
// sides are straight on the map as it is drawn, while a link is a great-circle arc. No DOM
// and no map here.
import { distanceM, geodesicPath } from '../map/geo.js';
import { coordKey, latLng, validPoint } from '../game/link-rules.js';

export const RING_MIN = 3, RING_MAX = 40;
const EPS = 1e-10, LAT_MAX = 80;

export const mercator = ({ lat, lng }) => [lng, Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI];
export const turn = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
export const between = (p, a, b) => Math.abs(turn(a, b, p)) <= EPS
  && p.every((v, i) => v >= Math.min(a[i], b[i]) - EPS && v <= Math.max(a[i], b[i]) + EPS);
const apart = (x, y) => (x > EPS && y < -EPS) || (y > EPS && x < -EPS);
// two sides that have a point in common
const meet = ([a, b], [c, d]) => (apart(turn(a, b, c), turn(a, b, d)) && apart(turn(c, d, a), turn(c, d, b)))
  || between(a, c, d) || between(b, c, d) || between(c, a, b) || between(d, a, b);

// p and the contour as mercator() gives them; the line itself is inside
export function insideFlat(p, ring) {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if (between(p, a, b)) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1])
      && p[0] < a[0] + (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1])) yes = !yes;
  }
  return yes;
}
function segmentInside(a, b, ring) {
  const dx = b[0] - a[0], dy = b[1] - a[1], cuts = [0, 1];
  for (let i = 0; i < ring.length; i++) {
    const c = ring[i], d = ring[(i + 1) % ring.length];
    const ex = d[0] - c[0], ey = d[1] - c[1], det = dx * ey - dy * ex;
    const cx = c[0] - a[0], cy = c[1] - a[1];
    if (Math.abs(det) > EPS) {
      const t = (cx * ey - cy * ex) / det, u = (cx * dy - cy * dx) / det;
      if (t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS) cuts.push(t);
    } else {
      for (const p of [c, d]) if (between(p, a, b)) {
        const t = (Math.abs(dx) >= Math.abs(dy) ? (p[0] - a[0]) / dx : (p[1] - a[1]) / dy);
        if (t > EPS && t < 1 - EPS) cuts.push(t);
      }
    }
  }
  cuts.sort((x, y) => x - y);
  return cuts.slice(1).every((t, i) => {
    const m = (t + cuts[i]) / 2;
    return insideFlat([a[0] + dx * m, a[1] + dy * m], ring);
  });
}
// the link a–b, points, whole inside the contour (flat)
export function edgeInside(a, b, ring) {
  const path = geodesicPath([latLng(a), latLng(b)]).map(([lat, lng]) => mercator({ lat, lng }));
  return path.slice(1).every((p, i) => segmentInside(path[i], p, ring));
}

export const fitPoint = (p) => validPoint(p) && Math.abs(p.lat) < LAT_MAX && Math.abs(p.lng) <= 180;
// fn(point): is it in the zone; fn(a, b): is the link whole in it
export const inRing = (ring) => { const flat = ring.map(mercator); return (p) => fitPoint(p) && insideFlat(mercator(p), flat); };
export const linkInRing = (ring) => { const flat = ring.map(mercator); return (a, b) => edgeInside(a, b, flat); };

// the distance between the two points farthest apart, in metres
export function ringSize(ring) {
  let most = 0;
  for (let i = 0; i < ring.length; i++) for (let k = i + 1; k < ring.length; k++) most = Math.max(most, distanceM(latLng(ring[i]), latLng(ring[k])));
  return most;
}

// does the closed contour meet itself, or have no area
export function crossesSelf(ring) {
  if (new Set(ring.map(coordKey)).size !== ring.length) return true;
  const r = ring.map(mercator), sides = r.map((a, i) => [a, r[(i + 1) % r.length]]);
  for (let i = 0; i < sides.length; i++) for (let j = i + 2; j < sides.length; j++) {
    if (!(i === 0 && j === sides.length - 1) && meet(sides[i], sides[j])) return true;
  }
  return Math.abs(sides.reduce((s, [a, b]) => s + turn(r[0], a, b), 0)) <= EPS;
}
// what is wrong with a zone: null, 'points' (too few, too many or no points at all),
// 'size' (larger than km, or over the 180th meridian) or 'cross'
export function ringIssue(ring, km = Infinity) {
  if (!Array.isArray(ring) || ring.length < RING_MIN || ring.length > RING_MAX || !ring.every(fitPoint)) return 'points';
  if (ring.some((p) => Math.abs(p.lng - ring[0].lng) > 180) || ringSize(ring) > km * 1000) return 'size';
  return crossesSelf(ring) ? 'cross' : null;
}
// A contour being drawn, not closed yet: what the next point would spoil, 'many', 'size',
// 'cross' or null
export function nextIssue(points, p, km = Infinity) {
  if (points.length >= RING_MAX) return 'many';
  if (!fitPoint(p) || points.some((q) => Math.abs(q.lng - p.lng) > 180) || ringSize([...points, p]) > km * 1000) return 'size';
  if (points.some((q) => coordKey(q) === coordKey(p))) return 'cross';
  const r = [...points, p].map(mercator), n = r.length;
  if (n < 3) return null;
  const last = [r[n - 2], r[n - 1]];
  // back along the side before it
  if (between(r[n - 1], r[n - 3], r[n - 2]) || between(r[n - 3], ...last)) return 'cross';
  for (let i = 0; i + 3 < n; i++) if (meet([r[i], r[i + 1]], last)) return 'cross';
  return null;
}

// point p on the side that goes from point i; point i gone; point i at p: new contours
export const withPoint = (ring, i, p) => [...ring.slice(0, i + 1), p, ...ring.slice(i + 1)];
export const withoutPoint = (ring, i) => ring.filter((_, k) => k !== i);
export const movedPoint = (ring, i, p) => ring.map((q, k) => (k === i ? p : q));
// the middle of the side from point i, as it is drawn
export function sideMiddle(ring, i) {
  const [x1, y1] = mercator(ring[i]), [x2, y2] = mercator(ring[(i + 1) % ring.length]);
  const y = (y1 + y2) / 2;
  return { lat: (Math.atan(Math.exp(y * Math.PI / 180)) * 360) / Math.PI - 90, lng: (x1 + x2) / 2 };
}
