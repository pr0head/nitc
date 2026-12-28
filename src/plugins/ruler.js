import L from 'leaflet';
import { bus, tools } from '../state/bus.js';
import { makeItem } from '../ui/toolbar.js';
import { backOpen, backClosed } from '../ui/back.js';
import { createMapPane } from '../map/panes.js';
import { nextRulerPoints, rulerGeometry } from './ruler-model.js';
import './ruler.css';

const ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="18" height="10" rx="2" transform="rotate(-45 12 12)"/><path d="m8 13 3 3m0-6 2 2m1-5 3 3"/></svg>';

export function mountRuler(container, { map }) {
  const { item, btn } = makeItem(container, { icon: ICON, title: 'Линейка' });
  item.classList.add('ruler-item');
  btn.setAttribute('aria-label', 'Линейка');
  btn.setAttribute('aria-pressed', 'false');
  const status = document.createElement('span');
  status.className = 'ruler-status';
  status.setAttribute('role', 'status');
  status.hidden = true;
  const value = document.createElement('span');
  const next = document.createElement('small');
  next.className = 'ruler-next';
  next.textContent = 'Новый замер: нажмите на карту';
  next.hidden = true;
  status.append(value, next);
  item.append(status);

  const el = map.getContainer();
  const pane = 'nitcRuler';
  createMapPane(map, pane, 660);
  createMapPane(map, 'nitcRulerPoints', 660, { upright: true });
  const style = { pane, renderer: L.svg({ pane }), interactive: false };
  const layer = L.layerGroup();
  let active = false;
  let points = [];

  function draw() {
    layer.clearLayers();
    const { path, label } = rulerGeometry(points, map.getCenter().lng);
    if (path.length > 1) {
      L.polyline(path, { ...style, color: 'var(--input)', weight: 5, opacity: .9 }).addTo(layer);
      L.polyline(path, { ...style, color: 'var(--accent)', weight: 2, dashArray: '7 5' }).addTo(layer);
    }
    const ends = path.length > 1 ? [path[0], path.at(-1)] : path;
    for (const [i, at] of ends.entries()) {
      if (i === 1 && points[0][0] === points[1][0] && points[0][1] === points[1][1]) continue;
      L.marker(at, {
        pane: 'nitcRulerPoints', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'ruler-point', html: i === 0 ? 'A' : 'B',
          iconSize: [20, 20], iconAnchor: [10, 10] }),
      }).addTo(layer);
    }
    const text = points.length === 0 ? 'Выберите точку A'
      : points.length === 1 ? 'Выберите точку B' : 'A–B: ' + label;
    if (value.textContent !== text) value.textContent = text;
    next.hidden = points.length !== 2;
  }

  function close() {
    if (!active) return;
    active = false;
    points = [];
    layer.clearLayers();
    layer.remove();
    el.classList.remove('ruler-on');
    tools.drawMode = false;
    tools.release('ruler');
    btn.classList.remove('on');
    btn.setAttribute('aria-pressed', 'false');
    status.hidden = true;
    backClosed(close);
  }

  function open() {
    tools.activate('ruler'); // closes drawing before taking map clicks
    bus.emit('closePortal');
    map.closePopup();
    active = true;
    tools.drawMode = true; // portal taps must not open the portal card
    points = [];
    layer.addTo(map);
    el.classList.add('ruler-on');
    btn.classList.add('on');
    btn.setAttribute('aria-pressed', 'true');
    status.hidden = false;
    backOpen(close);
    draw();
  }

  btn.addEventListener('click', () => active ? close() : open());
  bus.on('toolActivated', (name) => { if (name !== 'ruler') close(); });
  bus.on('layersOpened', close);
  bus.on('openPortal', close);
  map.on('click', (e) => {
    if (!active) return;
    // Use the actual clicked coordinate, not the centre of a nearby portal.
    const at = e.originalEvent ? map.mouseEventToLatLng(e.originalEvent) : e.latlng;
    points = nextRulerPoints(points, [at.lat, at.lng]);
    draw();
  });
  map.on('moveend', () => { if (active && points.length) draw(); });
  document.addEventListener('keydown', (e) => {
    if (active && e.key === 'Escape' && !document.querySelector('.dlg, .lm:not([hidden])')) close();
  });
}
