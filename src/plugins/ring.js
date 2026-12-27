// The contour of a zone: 3 to 40 points around the portals a plan is worked out of. Its
// sides are straight on the map as it is drawn, while a link is a great-circle arc. No DOM
// and no map here.
import { distanceM, geodesicPath } from '../map/geo.js';
import { coordKey, latLng, validPoint } from '../game/link-rules.js';

export const RING_MIN = 3, RING_MAX = 40;
const EPS = 1e-10, LAT_MAX = 80;

const mercator = ({ lat, lng }) => [lng, Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI];
const unflat = (x, y) => ({ lat: (Math.atan(Math.exp(y * Math.PI / 180)) * 360) / Math.PI - 90, lng: x });
export const turn = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
export const between = (p, a, b) => Math.abs(turn(a, b, p)) <= EPS
  && p.every((v, i) => v >= Math.min(a[i], b[i]) - EPS && v <= Math.max(a[i], b[i]) + EPS);
const apart = (x, y) => (x > EPS && y < -EPS) || (y > EPS && x < -EPS);
// two sides that have a point in common
const meet = ([a, b], [c, d]) => (apart(turn(a, b, c), turn(a, b, d)) && apart(turn(c, d, a), turn(c, d, b)))
  || between(a, c, d) || between(b, c, d) || between(c, a, b) || between(d, a, b);

// p and the contour as mercator() gives them; the line itself is inside
function insideFlat(p, ring) {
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
function edgeInside(a, b, ring) {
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
function crossesSelf(ring) {
  if (new Set(ring.map(coordKey)).size !== ring.length) return true;
  const r = ring.map(mercator), sides = r.map((a, i) => [a, r[(i + 1) % r.length]]);
  for (let i = 0; i < sides.length; i++) for (let j = i + 2; j < sides.length; j++) {
    if (!(i === 0 && j === sides.length - 1) && meet(sides[i], sides[j])) return true;
  }
  return Math.abs(sides.reduce((s, [a, b]) => s + turn(r[0], a, b), 0)) <= EPS;
}
// A contour round the points, all of them inside with some metres to spare: of eight sides at most, without the
// short ones, for the points of it not to stand too close to the finger. null: there is none
const SPARE_M = 40, SHORT = 0.2;
export function ringAround(points) {
  if (!points.length || !points.every(fitPoint)) return null;
  const flat = points.map(mercator), xs = flat.map(([x]) => x);
  if (Math.max(...xs) - Math.min(...xs) > 180) return null;
  const spare = SPARE_M / 111195 / Math.cos(Math.max(...points.map((p) => Math.abs(p.lat))) * Math.PI / 180);
  // a side: the way it looks, and how far out it is
  const sides = [...Array(8).keys()].map((k) => k * Math.PI / 4).map((a) => ({ a, h: Math.max(...flat.map(([x, y]) => x * Math.cos(a) + y * Math.sin(a))) + spare }));
  const corner = (p, q) => { const s = Math.sin(q.a - p.a); return [(p.h * Math.sin(q.a) - q.h * Math.sin(p.a)) / s, (q.h * Math.cos(p.a) - p.h * Math.cos(q.a)) / s]; };
  const at = (k) => sides[(k + sides.length) % sides.length], far = ([x, y], [u, v]) => Math.hypot(x - u, y - v);
  for (;;) {
    const corners = sides.map((side, k) => corner(side, at(k + 1))), size = Math.max(...corners.map((c) => far(c, corners[0])));
    const long = sides.map((_, k) => far(corners[(k + sides.length - 1) % sides.length], corners[k]));
    // without it the ones beside it meet, at no sharper than a right angle
    const free = long.map((n, k) => ({ n, k })).filter(({ n, k }) => n < size * SHORT && Math.sin(at(k + 1).a - at(k - 1).a) > 0.1 && Math.cos(at(k + 1).a - at(k - 1).a) > -0.1).sort((x, y) => x.n - y.n)[0];
    if (free) { sides.splice(free.k, 1); continue; }
    const ring = corners.map(([x, y]) => unflat(x, y));
    return ring.every(fitPoint) ? ring : null;
  }
}
// The zones with the points in them, too: to each that is outside goes one side of a zone, the one that grows the
// least, drawn out to a point past it. What was in a zone stays in it. null: it can't be done
export function stretched(zones, points) {
  if (!zones.length || !points.every(fitPoint)) return null;
  let next = zones;
  const inside = (p) => next.some((z) => inRing(z)(p)), far = (p) => Math.min(...zones.flat().map((q) => distanceM(latLng(p), latLng(q))));
  // the farthest first: those on the way to it may be in then
  for (const p of [...points].sort((a, b) => far(b) - far(a))) {
    if (inside(p)) continue;
    let best = null;
    next.forEach((ring, k) => ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length], m = sideMiddle(ring, i), d = distanceM(latLng(m), latLng(p)), t = 1 + SPARE_M / Math.max(d, 1);
      const [mx, my] = mercator(m), [px, py] = mercator(p), out = withPoint(ring, i, unflat(mx + (px - mx) * t, my + (py - my) * t));
      const more = distanceM(latLng(a), latLng(out[i + 1])) + distanceM(latLng(out[i + 1]), latLng(b)) - distanceM(latLng(a), latLng(b));
      if ((best && more >= best.more) || ringIssue(out) || !inRing(out)(p) || !ring.every(inRing(out))) return;
      best = { k, ring: out, more };
    }));
    // no side sees it, or there are as many points as there may be: a new contour round them all
    if (!best) {
      const k = next.map((z, i) => ({ i, d: Math.min(...z.map((q) => distanceM(latLng(p), latLng(q)))) })).sort((x, y) => x.d - y.d)[0].i, ring = ringAround([...next[k], p]);
      if (!ring || ringIssue(ring)) return null;
      best = { k, ring };
    }
    next = next.map((z, i) => (i === best.k ? best.ring : z));
  }
  return next;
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

// where a name stands in a zone: {at, west, east}, the middle and the ends of its widest place, one near the
// middle of the zone by preference
export function labelSpot(ring) {
  const flat = ring.map(mercator), ys = flat.map(([, y]) => y), low = Math.min(...ys), high = Math.max(...ys), ROWS = 16;
  let best = null;
  for (let n = 1; n < ROWS; n++) {
    const y = low + (high - low) * n / ROWS, xs = [];
    flat.forEach(([x1, y1], i) => { const [x2, y2] = flat[(i + 1) % flat.length]; if ((y1 > y) !== (y2 > y)) xs.push(x1 + (x2 - x1) * (y - y1) / (y2 - y1)); });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const worth = (xs[i + 1] - xs[i]) * (1 - Math.abs(n / ROWS - 0.5));
      if (!best || worth > best.worth) best = { worth, y, west: xs[i], east: xs[i + 1] };
    }
  }
  return best && { at: unflat((best.west + best.east) / 2, best.y), west: unflat(best.west, best.y), east: unflat(best.east, best.y) };
}

// point p on the side that goes from point i; point i gone; point i at p: new contours
export const withPoint = (ring, i, p) => [...ring.slice(0, i + 1), p, ...ring.slice(i + 1)];
export const withoutPoint = (ring, i) => ring.filter((_, k) => k !== i);
export const movedPoint = (ring, i, p) => ring.map((q, k) => (k === i ? p : q));
// the middle of the side from point i, as it is drawn
export function sideMiddle(ring, i) {
  const [x1, y1] = mercator(ring[i]), [x2, y2] = mercator(ring[(i + 1) % ring.length]);
  return unflat((x1 + x2) / 2, (y1 + y2) / 2);
}
