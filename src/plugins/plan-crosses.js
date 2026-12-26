// The crosses of the plan on the map: a red one where it crosses a link that stands, a yellow one where two of
// its own links cross. Those a few pixels apart merge into one with a count. While a portal is dragged
// only the crosses of its links are looked for, they go along with it.
import L from 'leaflet';
import { arcsCross, greatArc } from '../map/geo.js';
import { coordKey, pairKey } from '../game/link-rules.js';

export const X_LINK = '#ff2d2d', X_SELF = '#e0b000';
const MERGE_PX = 8, MOST = 500; // no more marks of a colour than MOST: a plan can cross itself a hundred thousand times
const icon = (col) => `<svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 3l8 8M11 3l-8 8" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M3 3l8 8M11 3l-8 8" stroke="${col}" stroke-width="2.5" stroke-linecap="round"/></svg>`;

// an edge by where its ends are, either way round: a plan edge snapped onto
// portals and the link between them get the same one
const spot = (a, b) => pairKey(coordKey(a), coordKey(b));

// points on the screen → [{x, px, n}]: those close by as one. More than MOST: by squares, wider ones until they are few
export function merged(pts) {
  let ms = [];
  for (const p of pts) {
    const m = ms.find((k) => k.px.distanceTo(p.px) < MERGE_PX);
    if (m) m.n++; else if (ms.push({ ...p, n: 1 }) > MOST) break;
  }
  for (let size = MERGE_PX * 2; ms.length > MOST; size *= 2) {
    const cells = new Map();
    for (const p of pts) {
      const key = `${Math.floor(p.px.x / size)},${Math.floor(p.px.y / size)}`, m = cells.get(key);
      if (m) m.n++; else cells.set(key, { ...p, n: 1 });
    }
    ms = [...cells.values()];
  }
  return ms;
}

// plan shapes → their edges as arcs (a shared side of nested fields once)
export function planArcs(model) {
  const seen = new Set();
  const out = [];
  for (const s of model) {
    const v = s.latLngs, n = v.length;
    const edges = s.type === 'polygon' ? n : n - 1;
    for (let i = 0; i < edges; i++) {
      const a = v[i], b = v[(i + 1) % n];
      const ka = `${a.lat},${a.lng}`, kb = `${b.lat},${b.lng}`;
      if (ka === kb) continue;
      const key = pairKey(ka, kb);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ spot: spot(a, b), a, b, arc: greatArc([a.lat, a.lng], [b.lat, b.lng]) });
    }
  }
  return out;
}
// where links of the map cross the plan: [{x: the point, q: the link, p: the edge}]; a link standing where an edge
// is is the plan's own
export function linkCrossings(plan, links) {
  const ours = new Set(plan.map((p) => p.spot)), out = [], others = links.filter((q) => !ours.has(q.key));
  for (const p of plan) for (const q of others) {
    const x = arcsCross(p.arc, q.arc);
    if (x) out.push({ x, q, p });
  }
  return out;
}
// where the plan crosses itself: [{x, i, k: of the edges, links: [[a, b], [a, b]]}]
export function selfCrossings(plan) {
  const out = [];
  for (let i = 0; i < plan.length; i++) {
    for (let k = i + 1; k < plan.length; k++) {
      const x = arcsCross(plan[i].arc, plan[k].arc);
      if (x) out.push({ x, i, k, links: [plan[i], plan[k]].map((p) => [p.a, p.b]) });
    }
  }
  return out;
}

export function createCrosses({ map, pane }) {
  const layer = L.layerGroup(), dragged = L.layerGroup(); // dragged: crosses of the links being carried
  let drawn = null, placed = new Map(), still = null; // placed: what is drawn → its marker; still: {own, plan, links}: the edges of the dragged portal and what they may cross

  // before, after: Maps of what is drawn → its marker, for the same ones to stay
  function marks(pts, col, cls = 'draw-x', into = layer, before = null, after = null) {
    for (const m of merged(pts.map((x) => ({ x, px: map.latLngToContainerPoint(x) })))) {
      const key = [col, m.x, m.n].join(' '), there = before?.get(key);
      if (there) { after.set(key, there); continue; }
      const marker = L.marker(m.x, {
        interactive: false, keyboard: false, pane,
        icon: L.divIcon({ className: cls, iconSize: [14, 14], html: icon(col) + (m.n > 1 ? `<b>${m.n}</b>` : '') }),
      }).addTo(into);
      after?.set(key, marker);
    }
  }

  return {
    marks,
    get carried() { return !!still; },
    // those a load has not changed are left as they are, a zoom merges others
    draw(points, own) {
      const now = [map.getZoom(), points.map((h) => h.x).join(' '), own.map((c) => c.x).join(' ')].join(';');
      if (now === drawn) return;
      drawn = now;
      const after = new Map();
      marks(points.map((h) => h.x), X_LINK, 'draw-x', layer, placed, after);
      marks(own.map((c) => c.x), X_SELF, 'draw-x', layer, placed, after);
      for (const [key, marker] of placed) if (!after.has(key)) layer.removeLayer(marker);
      placed = after;
    },
    // Portal key carried to `to`; arcs: the edges of the plan, links(): of the map, points, own: the crossings there are
    carry({ arcs, links, points, own: selves }, key, to) {
      if (!still) {
        const own = new Set(arcs.filter((e) => [e.a, e.b].some((p) => coordKey(p) === key))), ours = new Set(arcs.map((e) => e.spot));
        still = { own: [...own], plan: arcs.filter((e) => !own.has(e)), links: links().filter((q) => !ours.has(q.key)) };
        layer.clearLayers(); placed = new Map();
        marks(points.filter(({ p }) => !own.has(p)).map((h) => h.x), X_LINK);
        marks(selves.filter(({ i, k }) => !own.has(arcs[i]) && !own.has(arcs[k])).map((c) => c.x), X_SELF);
      }
      dragged.clearLayers();
      const at = (p) => (coordKey(p) === key ? to : p);
      const moving = still.own.map(({ a, b }) => greatArc(...[a, b].map(at).map((p) => [p.lat, p.lng])));
      const across = (others) => moving.flatMap((arc) => others.map((q) => arcsCross(arc, q.arc)).filter(Boolean));
      marks(across(still.links), X_LINK, 'draw-x', dragged);
      marks(across(still.plan), X_SELF, 'draw-x', dragged);
    },
    // it is put down
    drop() { if (still) { still = drawn = null; layer.clearLayers(); dragged.clearLayers(); } },
    show() { layer.addTo(map); dragged.addTo(map); },
    hide() { layer.clearLayers(); placed = new Map(); dragged.clearLayers(); still = drawn = null; map.removeLayer(layer); map.removeLayer(dragged); },
  };
}
