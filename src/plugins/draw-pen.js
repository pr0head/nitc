// The two drawing tools. The line is a chain: each portal tapped is linked to the
// one before it, the last one tapped again ends the chain; every link is in the plan
// at once, an edit of its own. The triangle takes three taps, a tap on a vertex
// takes it back.
//
// With a mouse the portal the next vertex would take is ringed and the shape-to-be
// is traced to it. The vertices may also be picked from the favorites
// (draw-favorites.js), for portals too far apart to tap on one screen.
import L from 'leaflet';
import { geodesicPath } from '../map/geo.js';
import { coordKey } from '../game/link-rules.js';
import { CHAIN, chainTap, chainUndo, hasField } from './draw-links.js';
import { drawingInk } from './draw-color.js';
import { createFavList } from './draw-favorites.js';
import { LOOSE } from './draw-snap.js';
import { favLabel } from '../state/favorites.js';

const RED = '#ff2d2d', LAST = '#5fe3c4'; // over a vertex to take back; round the portal the line goes on from

// ov: {pane, renderer}; marks: the pane of the markers; reach(): px around a vertex
// a tap hits it; loose: the keys of vertices without a portal; shapes(): the plan's;
// add(shape, message): a new shape into the plan; changed(): the strip and the undo anew
export function createPen({ map, ov, marks, dock, snap, names, loose, reach, color, shapes, add, flash, changed }) {
  let tool = null, chain = CHAIN, pts = [];
  const temp = L.layerGroup(), preview = L.layerGroup();
  const drawing = () => tool === 'line' || tool === 'tri';
  // the vertices put and not yet a part of a shape
  const points = () => (tool === 'line' ? (chain.last ? [chain.last] : []) : pts);
  const half = () => points().length > 0;

  function put(p) {
    dock.retract(); // from here on the undo is of this vertex
    if (tool === 'line') {
      const got = chainTap(chain, p, shapes());
      chain = got.chain;
      if (got.add) add({ type: 'polyline', color: color(), latLngs: got.add }, 'Добавление линии отменено');
    } else {
      pts = [...pts, p];
      if (pts.length === 3) {
        const latLngs = pts;
        pts = [];
        if (hasField(shapes(), latLngs)) flash('Такое поле уже есть');
        else add({ type: 'polygon', color: color(), latLngs }, 'Добавление треугольника отменено');
      }
    }
    draw(true); list.render(); changed();
  }
  // the vertex tapped again: the line ends there, the triangle lets it go
  function again(i) {
    if (tool === 'line') chain = CHAIN; else pts = pts.filter((_, k) => k !== i);
    draw(); list.render(); changed();
  }
  function cancel() { chain = CHAIN; pts = []; draw(); list.render(); }

  // the vertex under a screen point, or -1
  function vertexAt(latlng) {
    const c = map.latLngToContainerPoint(latlng);
    let hit = -1, bd = reach();
    points().forEach((p, i) => { const d = map.latLngToContainerPoint(p).distanceTo(c); if (d <= bd) { bd = d; hit = i; } });
    return hit;
  }
  const taken = () => new Set(points().map(coordKey));
  function tap(latlng) {
    const hit = vertexAt(latlng);
    if (hit >= 0) { again(hit); return; }
    const r = snap.place(latlng, taken(), reach());
    if (r.err) { flash(r.err); return; }
    const p = { lat: (r.p || latlng).lat, lng: (r.p || latlng).lng };
    if (r.free) { loose.add(coordKey(p)); flash(LOOSE, { err: false }); }
    put(p);
  }

  const list = createFavList({
    dock, state: () => ({ line: tool === 'line', points: points() }), onToggle: () => changed(),
    onPick(f) {
      const p = { lat: f.lat, lng: f.lng }, i = points().findIndex((q) => coordKey(q) === coordKey(p));
      if (i >= 0) { again(i); return; }
      const before = points();
      names.learn([{ ...p, id: f.id, name: favLabel(f) }]);
      put(p);
      if (!dock.sees(p)) dock.fit([...before, p], { maxZoom: map.getZoom() });
    },
  });

  // ---- on the map ----
  // added: the last vertex was just put, it pulses once to show where it landed
  function draw(added = false) {
    temp.clearLayers();
    const at = points();
    if (!at.length) { temp.remove(); return; }
    temp.addTo(map);
    if (at.length > 1) {
      L.polyline(geodesicPath(at.map((p) => [p.lat, p.lng])), { ...drawingInk(color()), weight: 2, dashArray: '4,4', interactive: false, ...ov }).addTo(temp);
    }
    if (tool === 'line') L.circleMarker(at[0], { radius: 13, color: LAST, weight: 3, fill: false, interactive: false, ...ov }).addTo(temp);
    at.forEach((p, i) => (tool === 'tri' || loose.has(coordKey(p))) && L.marker(p, {
      interactive: false, keyboard: false, pane: marks,
      icon: L.divIcon({
        className: 'draw-vtx' + (added && i === at.length - 1 ? ' draw-vtx-new' : '') + (loose.has(coordKey(p)) ? ' draw-vtx-loose' : ''),
        iconSize: [12, 12],
      }),
    }).addTo(temp));
  }
  // over a placed vertex, that vertex is ringed red instead
  let frame = 0, at = null;
  function trace() {
    frame = 0;
    preview.clearLayers();
    if (!drawing() || !at) { preview.remove(); return; }
    preview.addTo(map);
    const hit = vertexAt(at), vs = points();
    if (hit >= 0) {
      L.circleMarker(vs[hit], { radius: 11, color: RED, weight: 2, fill: false, interactive: false, ...ov }).addTo(preview);
      return;
    }
    // zoomed out with no dot in reach the vertex would stay free: traced to
    // the cursor itself, with a dashed ring
    const r = snap.place(at, taken(), reach());
    if (r.err) return;
    const c = [(r.p || at).lat, (r.p || at).lng], ink = drawingInk(color());
    L.circleMarker(c, { radius: r.p ? 11 : 7, ...ink, weight: 2, dashArray: r.p ? null : '3,3', fill: false, interactive: false, ...ov }).addTo(preview);
    for (const e of vs) {
      L.polyline(geodesicPath([[e.lat, e.lng], c]), { ...ink, weight: 2, opacity: 0.7 * ink.opacity, dashArray: '4,6', interactive: false, ...ov }).addTo(preview);
    }
  }

  return {
    // t: line, tri or null; what was half-drawn goes
    use(t) { cancel(); tool = t; if (!drawing()) list.close(); at = null; trace(); },
    tap, cancel, draw, list,
    get half() { return half(); },
    get points() { return points(); },
    // the mouse over the map (null: away)
    hover(latlng) {
      if (!drawing()) return;
      at = latlng;
      if (!latlng) preview.clearLayers(); else if (!frame) frame = requestAnimationFrame(trace);
    },
    // → whether an edit of the plan is to be taken back; what is not in the plan
    // yet goes first
    undo() {
      if (tool === 'tri' && pts.length) { again(pts.length - 1); return false; }
      if (tool !== 'line') return true;
      const got = chainUndo(chain, shapes());
      chain = got.chain;
      if (!got.undo) { draw(); list.render(); changed(); }
      return got.undo;
    },
    // vertices without a portal: fix(points, i) may move one onto its portal
    settle(fix) {
      const at = points().map((p) => ({ ...p })), moved = at.map((_, i) => fix(at, i)).some(Boolean);
      if (!moved) return;
      if (tool === 'line') chain = { ...chain, last: at[0] }; else pts = at;
      draw();
    },
    // for the strip
    say() {
      const fav = { label: list.isOpen ? 'Скрыть избранное' : '★ Из избранного', on: list.isOpen, onClick: () => (list.isOpen ? list.close() : list.open()) };
      if (tool === 'tri') return { title: `Треугольник · вершина ${pts.length + 1} из 3`, text: 'Нажмите портал', buttons: [fav] };
      const name = chain.last && names.at(chain.last)?.name;
      return !chain.last ? { title: 'Линия', text: 'Нажмите первый портал', buttons: [fav] }
        : { title: name ? `Линия от «${name}»` : 'Линия начата', buttons: [fav],
          text: `Нажмите следующий портал. Чтобы закончить, нажмите ${name ? `«${name}»` : 'последний'} ещё раз.` };
    },
  };
}
