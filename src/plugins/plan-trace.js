// A link or a field of the map pointed out: white dashes over a dark line, to be seen on a
// light map and on a dark one. The dashes may pulse, the dark line under them stays.
import L from 'leaflet';
import { geodesicPath } from '../map/geo.js';
import { esc } from '../ui/esc.js';
import { labelSpot } from './ring.js';

const WHITE = '#fff', DARK = '#10151f';
const SMALL = 50, NARROW = 90; // px of a zone on screen and of its name

// points: the ends, the first again for a field closed; ov: {pane, renderer}
export function traceLine(points, into, { ov, pulse = false }) {
  const path = geodesicPath(points.map((p) => (Array.isArray(p) ? p : [p.lat, p.lng])));
  L.polyline(path, { color: DARK, weight: 7, opacity: 0.75, interactive: false, ...ov }).addTo(into);
  L.polyline(path, { color: WHITE, weight: 3, opacity: 1, dashArray: '7,6', interactive: false, className: pulse ? 'dx-pulse' : '', ...ov }).addTo(into);
}

// the name of a zone inside it, as wide as the zone is there, or a little wider in a narrow one; in one too small
// on screen there is none
export function zoneLabel(ring, name, { pane }) {
  const spot = labelSpot(ring);
  if (!name || !spot) return null;
  const m = L.marker(spot.at, { ...(pane && { pane }), interactive: false, keyboard: false, icon: L.divIcon({ className: 'map-lbl zone-lbl', iconSize: null, html: `<span>${esc(name)}</span>` }) });
  let map = null;
  const fit = () => {
    const el = m.getElement()?.firstChild, px = (p) => map.latLngToLayerPoint(p);
    if (!el) return;
    const { x, y } = L.bounds(ring.map(px)).getSize();
    el.hidden = Math.max(x, y) < SMALL;
    el.style.maxWidth = `${Math.max(NARROW, Math.round(px(spot.west).distanceTo(px(spot.east)) - 16))}px`;
  };
  m.on('add', () => { map = m._map; map.on('zoomend', fit); fit(); });
  m.on('remove', () => { map?.off('zoomend', fit); map = null; });
  return m;
}
// the zones of the plan, where they are only shown (moved: area-contour.js); names: those the player has given
export function zoneOutlines(zones, ov, layer, className, names = []) {
  zones.forEach((ring, k) => zoneLabel(ring, names[k], ov)?.addTo(layer));
  for (const ring of zones) L.polygon(ring, { ...ov, color: '#ffc16e', weight: 2, dashArray: '5 5', fillOpacity: 0.04, interactive: false, className }).addTo(layer);
}
