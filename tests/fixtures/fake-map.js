// A map that answers as the API does: by zoom the portals and the short links left out, by its limits cut.
// Each answer is of the box it was asked for, at the time of the asking.
import { distanceM } from '../../src/map/geo.js';
import { partsOf } from '../../src/plugins/sky-zone.js';

const SHORTEST = (zoom) => (zoom >= 13 ? 0 : zoom === 12 ? 300 : zoom === 11 ? 800 : zoom === 10 ? 2500 : 8000);
const touches = (x, b) => x.s <= b.n && x.n >= b.s && x.w <= b.e && x.e >= b.w;
const has = (b, p) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e;

// world: {portals, links, fields}, may change between the answers; most: {portals, links} in one of them
export function createFakeMap(world, { most = {}, now = () => 1 } = {}) {
  const parts = new WeakMap(), of = (l) => { if (!parts.has(l)) parts.set(l, partsOf(l.a, l.b)); return parts.get(l); };
  const map = { asked: [], fail: null, // fail(): an error to throw, or null
    answer(box, zoom) {
      const shortest = SHORTEST(zoom), whole = zoom >= 15, cap = { portals: 3000, links: 2000, ...most };
      const links = world.links.filter((l) => distanceM([l.a.lat, l.a.lng], [l.b.lat, l.b.lng]) >= shortest && of(l).some((x) => touches(x, box)));
      const portals = whole ? world.portals.filter((p) => has(box, p)) : [];
      const fields = (world.fields ?? []).filter((f) => touches({ s: Math.min(...f.v.map((p) => p.lat)), n: Math.max(...f.v.map((p) => p.lat)), w: Math.min(...f.v.map((p) => p.lng)), e: Math.max(...f.v.map((p) => p.lng)) }, box));
      const shown = portals.slice(0, cap.portals), known = new Set(shown.map((p) => p.id)), corners = new Map();
      for (const l of links.slice(0, cap.links)) for (const p of [l.a, l.b]) if (!known.has(p.id)) corners.set(p.id, { id: p.id, lat: p.lat, lng: p.lng, faction: l.faction });
      return { bbox: box, observedAt: now(), schema: 1, lod: { has_portals: whole, min_link_length_m: shortest }, portalsOmitted: !whole,
        truncated: { portals: portals.length > cap.portals, links: links.length > cap.links }, portals: shown, links: links.slice(0, cap.links), fields, corners: [...corners.values()] };
    },
    async load(box, zoom, signal) {
      signal?.throwIfAborted();
      map.asked.push({ box, zoom, at: now() });
      const error = map.fail?.();
      if (error) throw error;
      return map.answer(box, zoom);
    } };
  return map;
}
