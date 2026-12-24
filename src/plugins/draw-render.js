// The drawing on the map: its links, the fills of its triangles with their
// areas, and the vertices waiting for a portal. What it is and what is done with it
// is draw-tools.js's. Nothing here catches taps: in this raised pane it would
// swallow those meant for the portals under it.
import L from 'leaflet';
import { bus } from '../state/bus.js';
import { prefs } from '../state/prefs.js';
import { ringArea, fmtArea, geodesicPath } from '../map/geo.js';
import { labelPx, screenArea } from '../map/label.js';
import { esc } from '../ui/esc.js';
import { drawingInk } from './draw-color.js';
import { linksOf } from './draw-links.js';
import { keyOf } from './draw-snap.js';

const FILL = 0.08; // a polygon's fill at full «Рисунки» opacity
const LEFT = { opacity: 0.35, dashArray: '6,7' }; // a link left out

// ov: the vector pane of the drawing, pane: its labels'; loose: the free vertices (keys)
export function createRender({ map, ov, pane, loose }) {
  const layer = L.layerGroup();
  let fills = [], lines = [];  // [{el, s}], [{el, e}]
  let areaLabels = [];         // [{marker, lls}], sized like the field overlay's, by the area on screen
  const path = (points, closed) => geodesicPath(points.map((p) => [p.lat, p.lng]), closed);
  // The layers panel's «Рисунки» opacity fades only the polygons' fill: the
  // lines, vertices and labels stay, so a plan can be read as bare links
  // without being drawn as them.
  const fillOpacity = (s) => FILL * drawingInk(s.color).opacity * prefs.layerOpacity.drawings / 100;
  bus.on('layerOpacityChanged', ({ row }) => { if (row === 'drawings') for (const { el, s } of fills) el.setStyle({ fillOpacity: fillOpacity(s) }); });
  function sizeLabels() {
    for (const { marker, lls } of areaLabels) {
      const el = marker.getElement();
      if (el) el.style.fontSize = labelPx(screenArea(lls.map((ll) => map.latLngToLayerPoint(ll)))) + 'px';
    }
  }
  map.on('zoomend', sizeLabels);

  return {
    show() { layer.addTo(map); },
    hide() { map.removeLayer(layer); },
    // left: the links the player has left out (their keys)
    draw(model, left = new Set()) {
      layer.clearLayers(); fills = []; lines = []; areaLabels = [];
      const free = new Map();
      for (const s of model) {
        for (const v of s.latLngs) if (loose.has(keyOf(v))) free.set(keyOf(v), v);
        if (s.type !== 'polygon') continue;
        const ink = drawingInk(s.color);
        const el = L.polygon(path(s.latLngs, true), { stroke: false, fillColor: ink.color, fillOpacity: fillOpacity(s), interactive: false, ...ov }).addTo(layer);
        fills.push({ el, s });
        // toggled by the layers panel's field highlight. No size threshold: drawn
        // shapes are deliberate and few
        if (s.latLngs.length < 3 || !prefs.highlight.fieldArea || !ink.opacity) continue;
        const lls = s.latLngs.map((p) => [p.lat, p.lng]);
        const marker = L.marker(el.getBounds().getCenter(), {
          interactive: false, keyboard: false, pane, opacity: ink.opacity,
          icon: L.divIcon({ className: 'map-lbl', iconSize: null, html: `<span style="color:${esc(ink.color)}">${fmtArea(ringArea(lls))}</span>` }),
        }).addTo(layer);
        areaLabels.push({ marker, lls });
      }
      for (const [id, e] of linksOf(model)) {
        lines.push({ e, el: L.polyline(path([e.a, e.b]), { ...drawingInk(e.color), ...(left.has(id) && LEFT), weight: 2, interactive: false, ...ov }).addTo(layer) });
      }
      for (const v of free.values()) {
        L.marker([v.lat, v.lng], { interactive: false, keyboard: false, pane,
          icon: L.divIcon({ className: 'draw-vtx draw-vtx-loose', iconSize: [14, 14] }) }).addTo(layer);
      }
      sizeLabels();
    },
    // while the portal at key is dragged: only its links and their fills move
    carry(key, to) {
      const own = (p) => keyOf(p) === key, there = (p) => (own(p) ? to : p);
      for (const { el, s } of fills) if (s.latLngs.some(own)) el.setLatLngs(path(s.latLngs.map(there), true));
      for (const { el, e } of lines) if (own(e.a) || own(e.b)) el.setLatLngs(path([e.a, e.b].map(there)));
    },
  };
}
