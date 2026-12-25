// A link or a field of the map pointed out: white dashes over a dark line, to be seen on a
// light map and on a dark one. The dashes may pulse, the dark line under them stays.
import L from 'leaflet';
import { geodesicPath } from '../map/geo.js';

const WHITE = '#fff', DARK = '#10151f';

// points: the ends, the first again for a field closed; ov: {pane, renderer}
export function traceLine(points, into, { ov, pulse = false }) {
  const path = geodesicPath(points.map((p) => (Array.isArray(p) ? p : [p.lat, p.lng])));
  L.polyline(path, { color: DARK, weight: 7, opacity: 0.75, interactive: false, ...ov }).addTo(into);
  L.polyline(path, { color: WHITE, weight: 3, opacity: 1, dashArray: '7,6', interactive: false, className: pulse ? 'dx-pulse' : '', ...ov }).addTo(into);
}

// the zones of the plan, where they are only shown (moved: area-contour.js)
export function zoneOutlines(zones, ov, layer, className) {
  for (const ring of zones) L.polygon(ring, { ...ov, color: '#ffc16e', weight: 2, dashArray: '5 5', fillOpacity: 0.04, interactive: false, className }).addTo(layer);
}
