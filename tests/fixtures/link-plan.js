// The part of draw-linkplan.js the order needs, without the map it loads: links
// with their directions — pinned, held by the linking, else toward the busier end —
// and the drawn fields. turned: ids whose automatic direction the map has changed.
import { linksOf } from '../../src/plugins/draw-links.js';
import { coordKey, pairKey } from '../../src/game/link-rules.js';
import { distanceM } from '../../src/map/geo.js';

export function linkPlan(shapes, { hold, turned = new Set() } = {}) {
  const portals = new Map(), deg = new Map();
  const portal = (p) => {
    const key = coordKey(p);
    if (!portals.has(key)) portals.set(key, { key, id: key, lat: p.lat, lng: p.lng });
    return portals.get(key);
  };
  const links = [...linksOf(shapes).values()].map((e) => {
    const a = portal(e.a), b = portal(e.b);
    for (const p of [a, b]) deg.set(p.key, (deg.get(p.key) || 0) + 1);
    return { id: e.id, a, b, pin: e.from, step: e.step, seq: e.seq, len: distanceM([a.lat, a.lng], [b.lat, b.lng]) };
  });
  for (const e of links) {
    const [da, db] = [deg.get(e.a.key), deg.get(e.b.key)];
    const auto = (da !== db ? da < db : e.a.key < e.b.key) !== turned.has(e.id) ? e.a : e.b;
    const from = e.pin ?? hold?.get(e.id) ?? auto.key;
    e.held = !e.pin && !!hold?.has(e.id);
    [e.from, e.to] = from === e.a.key ? [e.a, e.b] : [e.b, e.a];
  }
  const fieldList = shapes.filter((s) => s.type === 'polygon' && s.latLngs.length === 3).map((s) => {
    const ps = s.latLngs.map(portal);
    return { ps, edges: ps.map((p, i) => pairKey(p.key, ps[(i + 1) % 3].key)) };
  });
  return { portals: [...portals.values()], links, fieldList };
}
