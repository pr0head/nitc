// The drawing on the map: its links, the fills of its triangles with their
// areas, and the vertices waiting for a portal. What it is and what is done with it
// is draw-tools.js's. Nothing here catches taps: in this raised pane it would
// swallow those meant for the portals under it.
//
// The links of one look are one line of many parts, and a large plan is put on the map a slice a frame:
// hundreds of layers at once would hold the page for a second on a phone.
import L from 'leaflet';
import { bus } from '../state/bus.js';
import { prefs } from '../state/prefs.js';
import { ringArea, fmtArea, geodesicPath } from '../map/geo.js';
import { labelPx, plateHtml, screenArea, thinOut } from '../map/label.js';
import { drawingInk } from './draw-color.js';
import { linksOf } from './draw-links.js';
import { keyOf } from './draw-snap.js';

const FILL = 0.08; // a polygon's fill at full «Рисунки» opacity
const SLICE_MS = 25;
const LEFT = { opacity: 0.35, dashArray: '6,7' }; // a link left out

// ov: the vector pane of the drawing, pane: its labels'; loose: the free vertices (keys);
// onLate(): the last slice of a drawing that has taken several frames is on the map
export function createRender({ map, ov, pane, loose, onLate }) {
  const layer = L.layerGroup();
  let fills = [], lines = [];  // [{el, s}], [{e, look}]
  let strokes = [], own = null; // the lines on the map; while a portal is dragged: [{el, e}] of its links
  let rest = [], frame = 0;    // what of the drawing is not on the map yet
  let areaLabels = [];         // [{marker, lls, m2}], the biggest first, sized like the field overlay's, by the area on screen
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
    placeAreas();
  }
  map.on('zoomend', sizeLabels);
  map.on('rotate', () => placeAreas());
  // A matryoshka's labels fall on one spot: a smaller field's one that would
  // cover a bigger one's is hidden. → the boxes of those shown (upright), for
  // the link lengths to keep clear of
  function placeAreas() {
    const boxes = [];
    for (const { marker } of areaLabels) {
      const el = marker.getElement(), plate = el?.firstElementChild;
      if (!plate) continue;
      const { x, y } = map.latLngToContainerPoint(marker.getLatLng());
      boxes.push({ el, x, y, hw: plate.offsetWidth / 2 + 1, hh: plate.offsetHeight / 2 + 1, c: 1, s: 0 });
    }
    const kept = new Set(thinOut(boxes));
    for (const b of boxes) b.el.style.visibility = kept.has(b) ? '' : 'hidden';
    return [...kept];
  }

  function field(s) {
    const ink = drawingInk(s.color);
    const el = L.polygon(path(s.latLngs, true), { stroke: false, fillColor: ink.color, fillOpacity: fillOpacity(s), interactive: false, ...ov }).addTo(layer);
    fills.push({ el, s });
    // toggled by the layers panel's field highlight. No size threshold: drawn
    // shapes are deliberate and few
    if (s.latLngs.length < 3 || !prefs.highlight.fieldArea || !ink.opacity) return;
    const lls = s.latLngs.map((p) => [p.lat, p.lng]), m2 = ringArea(lls);
    const marker = L.marker(el.getBounds().getCenter(), {
      interactive: false, keyboard: false, pane, opacity: ink.opacity,
      icon: L.divIcon({ className: 'map-lbl', iconSize: null, html: plateHtml(fmtArea(m2), ink.color) }),
    }).addTo(layer);
    areaLabels.push({ marker, lls, m2 });
  }
  // links on the map, those of one look together
  function stroke(list) {
    const looks = new Map();
    for (const { e, look } of list) { const id = JSON.stringify([look.color, look.opacity, look.dashArray]); if (!looks.has(id)) looks.set(id, { look, parts: [] }); looks.get(id).parts.push(path([e.a, e.b])); }
    for (const { look, parts } of looks.values()) strokes.push(L.polyline(parts, look).addTo(layer));
  }
  // as much of the rest as a frame can take; all: at once
  function slice(all = false) {
    cancelAnimationFrame(frame);
    const from = performance.now();
    let i = 0;
    while (i < rest.length && (all || performance.now() - from < SLICE_MS)) rest[i++]();
    rest = rest.slice(i);
    if (rest.length) frame = requestAnimationFrame(() => { slice(); if (!rest.length) onLate(); });
  }

  return {
    show() { layer.addTo(map); },
    hide() { map.removeLayer(layer); },
    areas: placeAreas,
    // left: the links the player has left out (their keys)
    draw(model, left = new Set()) {
      layer.clearLayers(); fills = []; lines = []; areaLabels = []; strokes = []; own = null;
      cancelAnimationFrame(frame); rest = [];
      const free = new Map();
      for (const s of model) {
        for (const v of s.latLngs) if (loose.has(keyOf(v))) free.set(keyOf(v), v);
        if (s.type !== 'polygon') continue;
        rest.push(() => field(s));
      }
      for (const [id, e] of linksOf(model)) lines.push({ e, look: { ...drawingInk(e.color), ...(left.has(id) && LEFT), weight: 2, interactive: false, ...ov } });
      rest.push(() => stroke(lines), () => {
        for (const v of free.values()) {
          L.marker([v.lat, v.lng], { interactive: false, keyboard: false, pane,
            icon: L.divIcon({ className: 'draw-vtx draw-vtx-loose', iconSize: [14, 14] }) }).addTo(layer);
        }
        areaLabels.sort((x, y) => y.m2 - x.m2);
        sizeLabels();
      });
      slice();
    },
    // while the portal at key is dragged: only its links and their fills move
    carry(key, to) {
      const at = (p) => keyOf(p) === key, there = (p) => (at(p) ? to : p);
      if (!own) {
        slice(true);
        for (const el of strokes.splice(0)) layer.removeLayer(el);
        stroke(lines.filter(({ e }) => !at(e.a) && !at(e.b)));
        own = lines.filter(({ e }) => at(e.a) || at(e.b)).map(({ e, look }) => ({ e, el: L.polyline([], look).addTo(layer) }));
      }
      for (const { el, s } of fills) if (s.latLngs.some(at)) el.setLatLngs(path(s.latLngs.map(there), true));
      for (const { el, e } of own) el.setLatLngs(path([e.a, e.b].map(there)));
    },
  };
}
