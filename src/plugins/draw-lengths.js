// Link lengths on the plan: every edge of the drawn shapes gets its
// great-circle length at the middle of its arc, turned along it — for reading
// a finished plan (ranges, link amps), not for the drawing itself. Toggled by
// the ruler in the draw panel, remembered in prefs.
//
// Nested fields draw the same base again and again, and their edges fan out
// of one or two anchors: labelled naively, they would pile up. So an edge
// shared by several shapes is labelled once, the longest edges are placed
// first, and a label that would overlap one already placed — or does not fit
// along its own edge on screen — is left out. One that would cover a shape's
// area label moves to a quarter of its edge instead. Zooming in brings the
// rest back: the layout is redone on every move.
import L from 'leaflet';
import { prefs } from '../state/prefs.js';
import { coordKey, pairKey } from '../game/link-rules.js';
import { distanceM, midpoint, fmtLength } from '../map/geo.js';
import { labelPx, plateHtml } from '../map/label.js';
import { drawingInk } from './draw-color.js';

const FONT = '-apple-system, system-ui, "Segoe UI", Roboto, Arial, sans-serif';
const END_GAP = 12; // px kept free at each end of an edge (its vertices)
const PAD = 2;      // px between two labels
const PLATE_W = 10, PLATE_H = 1.35; // .map-lbl span: side padding + ring, line height

const measure = document.createElement('canvas').getContext('2d');

// shapes → unique visible edges [{a, b, m, color, opacity}], longest first
function edgesOf(model, defColor) {
  const seen = new Map();
  for (const s of model) {
    const ink = drawingInk(s.color || defColor);
    if (ink.opacity === 0) continue;
    const lls = s.latLngs.map((p) => [p.lat, p.lng]);
    const n = s.type === 'polygon' ? lls.length : lls.length - 1;
    for (let i = 0; i < n; i++) {
      const a = lls[i], b = lls[(i + 1) % lls.length];
      const ka = coordKey(s.latLngs[i]), kb = coordKey(s.latLngs[(i + 1) % lls.length]);
      if (ka === kb) continue;
      const k = pairKey(ka, kb);
      if (!seen.has(k)) seen.set(k, { a, b, m: distanceM(a, b), ...ink });
    }
  }
  return [...seen.values()].sort((x, y) => y.m - x.m);
}

// do two rotated boxes {x, y, hw, hh, c, s} overlap? (separating axes)
function overlap(p, q) {
  for (const [ax, ay] of [[p.c, p.s], [-p.s, p.c], [q.c, q.s], [-q.s, q.c]]) {
    const r = (b) => b.hw * Math.abs(b.c * ax + b.s * ay) + b.hh * Math.abs(-b.s * ax + b.c * ay);
    if (Math.abs((q.x - p.x) * ax + (q.y - p.y) * ay) > r(p) + r(q)) return false;
  }
  return true;
}

// areas: () → the area labels on the map, as boxes for overlap()
export function createLengths({ map, pane, defColor, areas }) {
  const layer = L.layerGroup();
  let model = [], shown = false;

  function layout() {
    layer.clearLayers();
    if (!shown || !prefs.drawLengths || !model.length) return;
    const size = map.getSize(), px = labelPx(0);
    measure.font = `600 ${px}px ${FONT}`;
    const placed = [], taken = areas();
    for (const e of edgesOf(model, defColor)) {
      const pa = map.latLngToContainerPoint(e.a), pb = map.latLngToContainerPoint(e.b);
      const mid = midpoint(e.a, e.b);
      const text = fmtLength(e.m);
      const w = measure.measureText(text).width + PLATE_W;
      // the label centred between two points of the edge, along it; null when
      // it does not fit there
      const spot = (at, p, q) => {
        if (p.distanceTo(q) < w + 2 * END_GAP) return null;
        let ang = Math.atan2(q.y - p.y, q.x - p.x);
        if (ang > Math.PI / 2) ang -= Math.PI; else if (ang <= -Math.PI / 2) ang += Math.PI; // never upside down
        const { x, y } = map.latLngToContainerPoint(at);
        return { at, ang, x, y, hw: w / 2 + PAD, hh: px * PLATE_H / 2 + 1 + PAD, c: Math.cos(ang), s: Math.sin(ang) };
      };
      const clear = (b, of) => b && !of.some((o) => overlap(o, b));
      let box = spot(mid, pa, pb);
      if (!box || box.x < 0 || box.y < 0 || box.x > size.x || box.y > size.y) continue;
      if (!clear(box, taken)) {
        const pm = map.latLngToContainerPoint(mid);
        box = [spot(midpoint(e.a, mid), pa, pm), spot(midpoint(mid, e.b), pm, pb)].find((b) => clear(b, taken) && clear(b, placed));
      }
      if (!clear(box, placed)) continue;
      placed.push(box);
      L.marker(box.at, {
        interactive: false, keyboard: false, pane, opacity: e.opacity,
        icon: L.divIcon({
          className: 'map-lbl', iconSize: null,
          html: plateHtml(text, e.color, `font-size:${px}px;transform:translate(-50%,-50%) rotate(${box.ang.toFixed(3)}rad)`),
        }),
      }).addTo(layer);
    }
  }
  map.on('moveend rotate', () => { if (shown) layout(); });

  return {
    update(m) { model = m; layout(); },
    show() { shown = true; layer.addTo(map); layout(); },
    hide() { shown = false; map.removeLayer(layer); layer.clearLayers(); },
    get on() { return !!prefs.drawLengths; },
    toggle() { prefs.set({ drawLengths: !prefs.drawLengths }); layout(); return !!prefs.drawLengths; },
  };
}
