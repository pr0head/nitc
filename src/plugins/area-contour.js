// The zones of a plan on the map: their outlines, the points to be moved, the rings in the
// middle of the sides that add one, the portals the plan stands on and those left out; a
// contour being drawn, too. What is done with a point is told to the owner, which keeps the
// parameters (plan-params.js, plan-create.js); the rules are ring.js's.
import L from 'leaflet';
import { zoneLabel } from './plan-trace.js';
import { movedPoint, RING_MIN, ringIssue, sideMiddle, withoutPoint, withPoint } from './ring.js';

const ZONE = '#ffc16e', BASE = '#5fe3c4', DASH = '5 5';
const coarse = matchMedia('(pointer: coarse)');
const grab = () => (coarse.matches ? 36 : 26);
const at = ({ lat, lng }) => ({ lat, lng });
const CROSS = 'Контур не должен пересекать сам себя', SHORT = 'Без этой точки контур пересечёт сам себя', FEW = 'В контуре должно остаться хотя бы три точки';

// change(zones, what): 'move', 'add' or 'drop'; tooBig(ring, was): the text if a zone is too large, or null; was: the ring it was;
// flash(text); dragging(on): a point is under the finger; close(): the first point of a contour
// being drawn is pressed; tapped(latlng): a press that is not for a point
export function createContour({ map, ov, pane, change, tooBig = () => null, flash, dragging = () => {}, close, tapped = () => {} }) {
  const lines = L.layerGroup(), handles = L.layerGroup();
  let it = null, asked = null, drag = null; // it: {zones, names, base, out, points, edit}; asked: [zone, point] offered to be deleted

  const ring = (p, color, radius) => L.circleMarker([p.lat, p.lng], { ...ov, color, radius, weight: 3, fill: false, interactive: false });
  const poly = (points, closed) => (closed ? L.polygon : L.polyline)(points, { ...ov, color: ZONE, weight: 2, dashArray: DASH, fillOpacity: closed ? 0.08 : 0, interactive: false });
  function paint() {
    lines.clearLayers();
    if (!it) return;
    const zones = drag ? it.zones.map((z, i) => (i === drag.zone ? drag.ring : z)) : it.zones;
    for (const z of zones) lines.addLayer(poly(z, true));
    zones.forEach((z, i) => { const label = zoneLabel(z, it.names[i], ov); if (label) lines.addLayer(label); });
    if (it.points?.length > 1) lines.addLayer(poly(it.points, false));
    for (const p of it.base) lines.addLayer(ring(p, BASE, 13));
    for (const p of it.out) lines.addLayer(L.marker([p.lat, p.lng], { pane, interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'ac-out', iconSize: [18, 18], html: '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15"/></svg>' }) }));
  }

  function handle(p, cls, title, { draggable = false, focus = true } = {}) {
    const size = grab(), m = L.marker([p.lat, p.lng], { pane, draggable, keyboard: focus, bubblingMouseEvents: false, title,
      icon: L.divIcon({ className: 'ac-handle ' + cls, iconSize: [size, size] }) }).addTo(handles);
    const el = m.getElement();
    el.setAttribute('role', 'button'); el.setAttribute('aria-label', title);
    el.addEventListener('contextmenu', (e) => e.preventDefault()); // no menu on a long press
    return { m, el };
  }
  // the ring of a zone with the point under the finger; apply: once it is let go
  function carry(m, zone, make) {
    m.on('dragstart', () => { ask(null); drag = { zone, ring: make(at(m.getLatLng())) }; dragging(true); });
    m.on('drag', () => { if (drag) { drag.ring = make(at(m.getLatLng())); paint(); } });
    m.on('dragend', () => {
      const done = drag?.ring;
      drag = null; dragging(false);
      if (done) apply(zone, done, make.what);
    });
  }
  const applied = (what, fn) => Object.assign(fn, { what });
  function apply(zone, next, what) {
    const issue = ringIssue(next), big = !issue && tooBig(next, it.zones[zone]);
    if (issue || big) { flash(big || (issue === 'points' ? 'Точек не больше 40' : issue === 'cross' ? what === 'drop' ? SHORT : CROSS : 'Зона слишком большая')); show(it); return; }
    change(it.zones.map((z, i) => (i === zone ? next : z)), what);
  }
  function drop(zone, i) {
    ask(null);
    if (it.zones[zone].length <= RING_MIN) { flash(FEW); return; }
    apply(zone, withoutPoint(it.zones[zone], i), 'drop');
  }
  // «Удалить точку» by the point
  let button = null;
  function ask(what) {
    button?.remove(); button = null;
    handles.eachLayer((m) => m.getElement()?.classList.toggle('on', !!what && m.zonePoint?.[0] === what[0] && m.zonePoint[1] === what[1]));
    asked = what;
    if (!what) return;
    const p = it.zones[what[0]][what[1]], left = map.latLngToContainerPoint(at(p)).x > map.getSize().x - 140; // no room to the right
    button = L.marker([p.lat, p.lng], { pane, interactive: true, keyboard: false, bubblingMouseEvents: false, zIndexOffset: 1000,
      icon: L.divIcon({ className: 'ac-ask' + (left ? ' ac-left' : ''), iconSize: null, html: '<button type="button" class="ui-btn">Удалить точку</button>' }) }).addTo(map);
    const b = button.getElement().firstChild;
    b.addEventListener('click', (e) => { e.stopPropagation(); drop(...what); });
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
    return b;
  }

  function points() {
    handles.clearLayers();
    if (!it) return;
    if (it.points) {
      it.points.forEach((p, i) => {
        const first = i === 0 && it.points.length >= RING_MIN, { m } = handle(p, 'ac-point' + (first ? ' ac-first' : ''), first ? 'Замкнуть контур' : `Точка ${i + 1}`, { focus: first });
        m.on('click', (e) => (first ? close() : tapped(map.mouseEventToLatLng(e.originalEvent))));
      });
    }
    if (!it.edit) return;
    it.zones.forEach((z, zone) => {
      const of = it.zones.length > 1 ? `, ${it.names[zone] || `зона ${zone + 1}`}` : '';
      // the rings first: a point over one is the point's
      z.forEach((_, i) => {
        const { m } = handle(sideMiddle(z, i), 'ac-mid', `Добавить точку между ${i + 1} и ${(i + 1) % z.length + 1}${of}`, { draggable: true, focus: false });
        carry(m, zone, applied('add', (p) => withPoint(z, i, p)));
        m.on('click', () => apply(zone, withPoint(z, i, at(m.getLatLng())), 'add'));
      });
      z.forEach((p, i) => {
        const { m, el } = handle(p, 'ac-point', `Точка ${i + 1} из ${z.length}${of}`, { draggable: true });
        m.zonePoint = [zone, i];
        m.setZIndexOffset(500);
        carry(m, zone, applied('move', (q) => movedPoint(z, i, q)));
        m.on('click', () => ask(asked && asked[0] === zone && asked[1] === i ? null : [zone, i]));
        el.addEventListener('keydown', (e) => {
          if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); drop(zone, i); }
          if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); ask([zone, i])?.focus(); }
        });
      });
    });
  }

  // what: {zones, names: shown in them, base, out, points: of a contour being drawn, edit: the points can be moved}
  function show(what) {
    // under the finger nothing changes; the edit after it draws all anew
    if (drag) { it = what; return; }
    // the point with the focus keeps it
    const el = document.activeElement, focus = el?.classList?.contains('ac-point') ? [...document.querySelectorAll('.ac-point')].indexOf(el) : -1;
    it = { names: [], base: [], out: [], points: null, edit: false, ...what };
    ask(null);
    lines.addTo(map); handles.addTo(map);
    paint(); points();
    if (focus >= 0) [...document.querySelectorAll('.ac-point')].at(Math.min(focus, document.querySelectorAll('.ac-point').length - 1))?.focus({ preventScroll: true });
  }
  return {
    show,
    hide() { if (drag) { drag = null; dragging(false); } ask(null); it = null; lines.clearLayers(); handles.clearLayers(); lines.remove(); handles.remove(); },
    get asked() { return !!asked; },
    clear() { ask(null); },
  };
}
