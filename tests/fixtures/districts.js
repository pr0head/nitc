// Invented districts for the calculations: portals evenly, in clusters, along streets or on
// both banks of a river; the other faction's links and fields, one's own, grey portals.
import { arcsCross, greatArc } from '../../src/map/geo.js';
import { coordKey, linkKey } from '../../src/game/link-rules.js';
import { rng } from './random-plans.js';

const LAT = 55.75, LNG = 37.6, KX = 1 / (111320 * Math.cos(LAT * Math.PI / 180)), KY = 1 / 110574;
// a point by metres from the corner of the district
export const at = (x, y) => ({ lat: +(LAT + y * KY).toFixed(7), lng: +(LNG + x * KX).toFixed(7) });
export const square = (x1, y1, x2, y2) => [at(x1, y1), at(x2, y1), at(x2, y2), at(x1, y2)];
export const portalAt = (id, x, y, more = {}) => ({ id, name: 'П' + id, ...at(x, y), x, y, faction: 'res', level: 8, resoCount: 8, ...more });
export const KINDS = ['even', 'clusters', 'streets', 'river'];

// n portals in a square of side metres; enemy, neutral: shares of them; links: how many of the other
// faction's, own: of one's own; low: the share of ours with a low level
export function district({ kind = 'even', n = 60, side = 2000, seed = 1, enemy = 0, neutral = 0.2, links = 0, own = 0, low = 0 } = {}) {
  const r = rng(seed * 7919 + n), pts = [], g = () => { let u = 0; for (let i = 0; i < 6; i++) u += r.next(); return u - 3; };
  const centers = Array.from({ length: Math.max(3, Math.round(n / 18)) }, () => [r.next() * side, r.next() * side]);
  const min = side / Math.sqrt(n) * (kind === 'even' ? 0.55 : 0.16);
  for (let guard = 0; pts.length < n && guard < n * 4000; guard++) {
    let x = r.next() * side, y = r.next() * side;
    if (kind === 'clusters' && r.chance(0.8)) { const c = r.pick(centers); x = c[0] + g() * side * 0.07; y = c[1] + g() * side * 0.07; }
    if (kind === 'streets' && r.chance(0.85)) { const o = (r.int(5) + 0.5) * side / 5 + g() * side * 0.008; if (r.chance(0.5)) y = o; else x = o; }
    if (x < 0 || y < 0 || x > side || y > side) continue;
    if (kind === 'river' && Math.abs(x - side / 2 - Math.sin(y / side * 4) * side * 0.12) < side * 0.11) continue;
    if (pts.some((p) => Math.hypot(p[0] - x, p[1] - y) < min)) continue;
    pts.push([x, y]);
  }
  const portals = pts.map(([x, y], i) => {
    const f = r.next(), faction = f < enemy ? 'enl' : f < enemy + neutral ? 'neu' : 'res';
    return portalAt('d' + i, x, y, { faction, ...(faction === 'neu' ? { level: 0, resoCount: 0 } : { level: faction === 'res' && r.chance(low) ? 1 + r.int(3) : 8, resoCount: 8 }) });
  });
  const have = [], arc = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);
  const add = (faction, count) => {
    const ps = portals.filter((p) => p.faction === faction);
    let got = 0;
    for (let tries = 0; got < count && tries < count * 60 && ps.length > 2; tries++) {
      const a = r.pick(ps), near = ps.filter((q) => q !== a).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y)).slice(0, 5), b = r.pick(near), x = arc(a, b);
      if (have.some((l) => linkKey(l.a, l.b) === linkKey(a, b) || arcsCross(l.arc, x))) continue;
      have.push({ id: 'l' + have.length, a, b, faction, arc: x }); got++;
    }
  };
  add('enl', links); add('res', own);
  const fields = [], has = new Set(have.map((l) => linkKey(l.a, l.b)));
  for (const f of ['enl', 'res']) {
    const ps = portals.filter((p) => p.faction === f && have.some((l) => l.a === p || l.b === p));
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) if (has.has(linkKey(ps[i], ps[j]))) for (let k = j + 1; k < ps.length; k++) {
      if (has.has(linkKey(ps[i], ps[k])) && has.has(linkKey(ps[j], ps[k]))) fields.push({ id: 'f' + fields.length, v: [ps[i], ps[j], ps[k]], faction: f });
    }
  }
  return { portals, links: have.map(({ arc: _, ...l }) => l), fields, corners: [], truncated: {}, observedAt: 1, ring: square(-30, -30, side + 30, side + 30), side };
}

// the map once these throws are made: [[from, to]]; their fields too, by the number of them on each bank
export function afterThrows(data, throws, closed) {
  const links = throws.map(([a, b], i) => ({ id: 't' + i, a, b, faction: 'res' })), keys = new Set(throws.flat().map(coordKey));
  return { ...data, portals: data.portals.map((p) => (keys.has(coordKey(p)) ? { ...p, faction: 'res', level: 8, resoCount: 8 } : p)), links: [...data.links, ...links], fields: [...data.fields, ...closed.map((v, i) => ({ id: 'tf' + i, v, faction: 'res' }))] };
}
