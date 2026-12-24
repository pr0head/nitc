// Auto-snap for the draw tools: a vertex always stands on a portal. A tap
// anywhere takes the nearest portal shown on screen (layer filters apply; at a
// far zoom the link/field ends are the portals there are), skipping the
// portals the shape already uses. Nothing to snap to → a reason to show.
//
// That holds while the map knows every portal on screen. Zoomed out, the
// server sends only the linked ones (the grey portals are left out), so a
// vertex can't be told where it belongs: there it snaps only to a dot within
// reach, and is otherwise left free, where it was put. A free vertex snaps to
// the nearest portal close by once the map has the portals in full (zoom in).
//
// A dragged vertex is let go where the agent means it: it takes a portal only
// within reach of the drop, else it stays free there — whatever the zoom, so
// a portal's links can be moved to where there are no portals (yet) on screen.
// By the place it was carried from it changes nothing.
import { portalVisible, cornerVisible, ll } from '../map/render.js';
import { coordKey } from '../game/link-rules.js';

export const NO_PORTALS = 'Нет порталов для привязки — приблизьте карту или сместитесь туда, где они есть';
export const NO_FREE = 'Свободных порталов на экране нет';
export const LOOSE = 'Вершина не привязана — приблизьте карту, она встанет на портал';
export const LOOSE_FAR = 'Вершина не привязана — рядом нет портала';
const AUTO_PX = 30; // a free vertex this close to a portal takes it on zoom-in

export const keyOf = coordKey;

export function createSnap({ map, engine }) {

  // the portals shown on screen right now, with their screen points
  function targets() {
    const d = engine.getData(), f = engine.prefs.filters, size = map.getSize(), out = [];
    const add = (p) => {
      const pt = map.latLngToContainerPoint([p.lat, p.lng]);
      if (pt.x >= 0 && pt.x <= size.x && pt.y >= 0 && pt.y <= size.y) out.push({ p, pt });
    };
    for (const p of d.portals) if (ll(p) && portalVisible(p, f)) add(p);
    for (const p of d.corners || []) if (ll(p) && cornerVisible(p, f)) add(p);
    return out;
  }

  // the map has every portal on screen: no LOD omission, no truncation
  function full() {
    const d = engine.getData();
    return !d.portalsOmitted && d.lod?.has_portals !== false && !d.truncated?.portals;
  }

  // → { p } the nearest free portal to latlng, or { err }
  function nearest(latlng, taken = new Set()) {
    const ts = targets();
    if (!ts.length) return { err: NO_PORTALS };
    const c = map.latLngToContainerPoint(latlng);
    let best = null, bd = Infinity;
    for (const t of ts) {
      if (taken.has(keyOf(t.p))) continue;
      const d = c.distanceTo(t.pt);
      if (d < bd) { bd = d; best = t.p; }
    }
    return best ? { p: best } : { err: NO_FREE };
  }

  // where a vertex put at latlng goes: { p } a portal, { free: true } stay
  // as put (portals not all known), or { err }. reach: px around latlng a dot
  // counts as aimed at while the portals are not all known.
  function place(latlng, taken, reach) {
    if (full()) return nearest(latlng, taken);
    const r = nearest(latlng, taken);
    if (r.p && map.latLngToContainerPoint(latlng).distanceTo(map.latLngToContainerPoint([r.p.lat, r.p.lng])) <= reach) return r;
    return { free: true };
  }

  // where a portal's links carried from `from` and dropped at latlng go: { same } —
  // nowhere, it was let go by its place and nothing else is closer; { p } a
  // portal within reach (px), of the map or of the plan; else { free }
  function drop(latlng, reach, from, plan = []) {
    const R = Math.max(reach, AUTO_PX), c = map.latLngToContainerPoint(latlng);
    const far = (p) => c.distanceTo(map.latLngToContainerPoint([p.lat, p.lng]));
    const home = far(from), taken = new Set([keyOf(from)]);
    let best = nearest(latlng, taken).p, bd = best ? far(best) : Infinity;
    for (const p of plan) if (!taken.has(keyOf(p)) && far(p) < bd) { best = p; bd = far(p); }
    if (home <= R && home <= bd) return { same: true };
    return bd <= R ? { p: best } : { free: true, msg: full() ? LOOSE_FAR : LOOSE };
  }

  // a free vertex v (not one of `taken`), now that the portals may be known:
  // → the portal close by to take, or null
  function settle(v, taken) {
    if (!full() || !map.getBounds().contains([v.lat, v.lng])) return null;
    const r = nearest(v, taken);
    if (!r.p) return null;
    const d = map.latLngToContainerPoint([v.lat, v.lng]).distanceTo(map.latLngToContainerPoint([r.p.lat, r.p.lng]));
    return d <= AUTO_PX ? r.p : null;
  }

  return { targets, nearest, place, drop, settle, full };
}
