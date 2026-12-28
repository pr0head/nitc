// How close the map comes when the player goes to one portal by its name or a button: near enough to tell it from
// its neighbours. Where the next portal stands close by, a step closer still. Never farther out than the map is.
import { MAP } from '../config.js';
import { bus } from '../state/bus.js';
import { distanceM } from './geo.js';

const APART_PX = 80, SAME_M = 0.5;
const MANY = 30000; // places kept, then only the latest load

const known = new Map(); // where portals stand, as the loads have told: with the map zoomed out it has none
export function learnPlaces(portals) {
  if (known.size > MANY) known.clear();
  for (const p of portals ?? []) known.set(`${p.lat},${p.lng}`, p);
}
bus.on('mapData', (data) => learnPlaces(data?.portals));

const pxM = (lat, zoom) => (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (256 * 2 ** zoom);

// the zoom for the portal at p; places: where the others are
export function closeZoom(p, places = known.values()) {
  const far = APART_PX * pxM(p.lat, MAP.portalZoom), high = far / 111000, wide = high / Math.max(0.01, Math.cos((p.lat * Math.PI) / 180));
  for (const q of places) {
    if (Math.abs(q.lat - p.lat) > high || Math.abs(q.lng - p.lng) > wide) continue;
    const m = distanceM([p.lat, p.lng], [q.lat, q.lng]);
    if (m > SAME_M && m < far) return MAP.portalZoom + 1;
  }
  return MAP.portalZoom;
}
export const portalZoom = (map, p) => Math.max(map.getZoom(), closeZoom(p));
