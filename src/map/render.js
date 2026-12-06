// Draws the internal model onto Leaflet layer groups. Pure rendering: no fetch,
// no API rules (those are in the adapter). Rebuilt wholesale on each data load
// or filter change. Filters run here against already-loaded data (no refetch).
//
// Drawing rules:
//   fields row → field FILL only (no edges)
//   links row  → standalone links AND the 3 edges of every field
//   portals       → fixed-size dot, black outline; selected = thicker red outline
//   links and field edges follow great circles (geodesicPath), not straight
//   lines on the projected map
//   corner portals (link/field ends with no portal data) → smaller dot under
//                   the portals; portals row only (no level to filter by)
//   own-data markers (no portals sent: favorites/keys highlight) → corner-sized
//                   dot in the highlight colours, above the corners; no filter
//                   applies (no level or faction known), no text
import L from 'leaflet';
import { FACTION } from '../config.js';
import { geodesicPath } from './geo.js';

export const fcol = (id) => FACTION[id]?.color || FACTION.neu.color;
export const ll = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

export const PORTAL_R = 7;
const CORNER_R = 4;
const SEL_COL = '#ff2d2d';

// One cell of the type × faction matrix (prefs filters.show). Only the two
// factions have columns; anything else is never hidden by it.
const shown = (f, row, fac) => (fac === 'res' || fac === 'enl' ? !!f.show[row][fac] : true);

// Shared visibility predicates — the renderer and the highlight overlay must
// agree on exactly what is shown. Unclaimed portals are level 0 of the level
// range (no faction column); claimed ones obey the range (level clamped 1..8)
// and their faction's portals cell.
export function portalVisible(p, f) {
  const lvl = p.faction === 'neu' ? 0 : Math.max(1, Math.min(8, p.level || 1));
  return lvl >= f.minLevel && lvl <= f.maxLevel && shown(f, 'portals', p.faction);
}
export const fieldVisible = (fd, f) => shown(f, 'fields', fd.faction);
export const cornerVisible = (p, f) => shown(f, 'portals', p.faction);
const linkVisible = (l, f) => shown(f, 'links', l.faction);

export function makeGroups(map) {
  // z-order: fields under links under portals.
  const fields = L.layerGroup().addTo(map);
  const links = L.layerGroup().addTo(map);
  const portals = L.featureGroup().addTo(map); // a group: its markers' clicks reach the engine
  return { fields, links, portals };
}

// great-circle geometry, computed once per adapted object (a load builds new ones)
const ring = (fd) => (fd.geo ||= geodesicPath(fd.v.map((p) => [p.lat, p.lng]), true));
const path = (l) => (l.geo ||= geodesicPath([[l.a.lat, l.a.lng], [l.b.lat, l.b.lng]]));
const okField = (fd) => fd.v.length >= 3 && fd.v.every(ll);

const dotStyle = (opacity, fill) => ({ opacity, fillOpacity: opacity * fill, interactive: opacity > 0 });

function dot(latlng, { fillOpacity = 0.9, ...options }, opacity) {
  return L.circleMarker(latlng, { ...options, dotFillOpacity: fillOpacity, ...dotStyle(opacity, fillOpacity) });
}

// Updates only the affected paths. Leaflet batches their redraw on the canvas.
export function setGroupOpacity(group, row, opacity) {
  if (row === 'portals') {
    group.eachLayer((marker) => marker.setStyle(dotStyle(opacity, marker.options.dotFillOpacity)));
  } else {
    const style = row === 'fields' ? { fillOpacity: opacity } : { opacity };
    group.eachLayer((path) => path.setStyle(style));
  }
}

// style(p) → { top, bot, text } from the highlight rules, or null.
// Returns the overlay marks (arcs/text) for portals that got a style, plus the
// lower halves of two-colour own-data markers.
export function render(groups, data, { onPortalClick, selectedId, filters: f, layerOpacity, style, userMarks }) {
  const fieldsAlpha = layerOpacity.fields / 100, linksAlpha = layerOpacity.links / 100, portalsAlpha = layerOpacity.portals / 100;
  groups.fields.clearLayers();
  groups.links.clearLayers();
  groups.portals.clearLayers();

  for (const fd of data.fields) {
    if (!okField(fd) || !fieldVisible(fd, f)) continue;
    L.polygon(ring(fd), {
      stroke: false, fillColor: fcol(fd.faction), fillOpacity: fieldsAlpha, interactive: false,
    }).addTo(groups.fields);
  }

  for (const fd of data.fields) {
    if (!okField(fd) || !linkVisible(fd, f)) continue;
    L.polygon(ring(fd), {
      fill: false, color: fcol(fd.faction), weight: 1.2, opacity: linksAlpha, interactive: false,
    }).addTo(groups.links);
  }
  for (const l of data.links) {
    if (!ll(l.a) || !ll(l.b) || !linkVisible(l, f)) continue;
    L.polyline(path(l), {
      color: fcol(l.faction), weight: 1.3, opacity: linksAlpha, interactive: false,
    }).addTo(groups.links);
  }

  // a click opens the regular card: the id is real, /portals/{id} has the rest
  for (const p of data.corners || []) {
    if (!ll(p) || !cornerVisible(p, f)) continue;
    const sel = p.id === selectedId;
    dot([p.lat, p.lng], {
      radius: CORNER_R,
      color: sel ? SEL_COL : '#000',
      weight: sel ? 2.5 : 1,
      fillColor: fcol(p.faction),
    }, portalsAlpha).on('click', () => onPortalClick?.({ id: p.id, name: '', lat: p.lat, lng: p.lng }))
      .addTo(groups.portals);
  }

  // own-data markers ({id,name,lat,lng,top,bot}): corner-sized, in the slot
  // colours; two colours → the overlay paints the lower half
  const marks = [];
  for (const u of userMarks || []) {
    if (!ll(u)) continue;
    const sel = u.id === selectedId;
    const color = sel ? SEL_COL : '#000', weight = sel ? 2.5 : 1;
    dot([u.lat, u.lng], {
      radius: CORNER_R, color, weight, fillColor: u.top || u.bot, fillOpacity: 1,
    }, portalsAlpha).on('click', () => onPortalClick?.({ id: u.id, name: u.name, lat: u.lat, lng: u.lng }))
      .addTo(groups.portals);
    if (u.top && u.bot) marks.push({ lat: u.lat, lng: u.lng, r: CORNER_R, half: u.bot, outline: color, weight });
  }

  for (const p of data.portals) {
    if (!ll(p) || !portalVisible(p, f)) continue;
    const st = style ? style(p) : null;
    const styled = !!(st && (st.top || st.bot || st.text || st.photo));
    const sel = p.id != null && p.id === selectedId;
    const m = dot([p.lat, p.lng], {
      radius: PORTAL_R,
      color: sel ? SEL_COL : '#000',
      weight: sel ? 2.5 : 1.2,
      fillColor: fcol(p.faction),
      fillOpacity: styled ? 1 : 0.9, // a styled portal is drawn opaque
    }, portalsAlpha);
    m.on('click', () => onPortalClick?.(p));
    m.addTo(groups.portals);
    if (styled) marks.push({ lat: p.lat, lng: p.lng, r: PORTAL_R, ...st });
  }
  return marks;
}
