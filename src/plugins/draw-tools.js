// «Рисунок», the drawing of the plan: its shapes on the map, the buttons of the
// tools and what they do to the plan. The tools: «Выбрать» (draw-select.js), «Линия»
// and «Треугольник» (draw-pen.js), «Параметры» (the area editor, draw-area.js); what is
// shown when, the plate and the other places are plan-screen.js's. With no tool in
// hand the map is as usual and the plan can't be touched.
//
// Every vertex stands on a portal (draw-snap.js): a tap anywhere puts it on
// the nearest portal shown on screen that the shape doesn't use yet, and a
// carried portal lands on the nearest one too. Zoomed out, where the map
// lacks the unlinked portals, a vertex put away from any dot stays free
// (a hollow ring) and takes a portal once zoomed in.
//
// The tools change links and portals, the plan keeps shapes: every edit is worked
// out in draw-links.js and comes back here as new shapes. An undo leaves the
// directions and the order set since.
//
// Geometry belongs to a plan: every save is announced as 'drawChanged' and the
// plans module persists it; a plan switch hands shapes back via 'drawLoad'.
//
// Links are drawn along great circles, one line for each, however many shapes it is
// in; a triangle is a fill under them. «Длины» labels them (draw-lengths.js). Where the
// plan crosses links already on the map a red cross marks the spot, where it
// crosses itself a yellow one (draw-crosses.js).
//
// A shape: {type:'polyline'|'polygon', latLngs:[{lat,lng}], color?, nitc?}
// (nitc: what is pinned to its links, plan-format.js)
import L from 'leaflet';
import './draw-tools.css';
import { bus } from '../state/bus.js';
import { prefs } from '../state/prefs.js';
import { plans } from './plans.js';
import { createMapPane } from '../map/panes.js';
import { ringArea, fmtArea, geodesicPath } from '../map/geo.js';
import { labelPx, screenArea } from '../map/label.js';
import { confirmBox } from '../ui/dialog.js';
import { esc } from '../ui/esc.js';
import { createPen } from './draw-pen.js';
import { createSelect } from './draw-select.js';
import { createPortalNames } from './portal-names.js';
import { createStrip, restText } from './draw-strip.js';
import { createPlanDock } from './plan-dock.js';
import { createPlanScreen } from './plan-screen.js';
import { createCrossCheck } from './draw-crosses.js';
import { createDrawColor, drawingInk } from './draw-color.js';
import { DEF_COLOR, fullName, planCounts } from './plan-format.js';
import { createLengths } from './draw-lengths.js';
import { createSnap, keyOf } from './draw-snap.js';
import { loadAreaDraft, normalizeArea } from './area-session.js';
import { createDrawHistory } from './draw-history.js';
import { addShapes, linksOf, paintLinks, restore } from './draw-links.js';

const coarse = matchMedia('(pointer: coarse)');
const touch = () => coarse.matches;

const DRAW = ['line', 'tri'];
const FILL = 0.08; // a polygon's fill at full «Рисунки» opacity
const svg = (body) => `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICON = {
  sel: svg('<path d="M5 3l14 8-6 2-2 6z"/>'),
  line: svg('<circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/><path d="M6.5 17.5l11-11"/>'),
  tri: svg('<path d="M12 4l8 16H4z"/>'),
  len: svg('<path d="M3 15.5L15.5 3 21 8.5 8.5 21zM7.5 11l2 2M10.5 8l2 2M13.5 5l2 2"/>'),
  undo: svg('<path d="M9 5l-5 5 5 5M4 10h10a5 5 0 010 10h-2"/>'),
  params: svg('<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'),
};

export function mountDrawTools(container, engine, menu) {
  const map = engine.map;
  // Separate panes above the portals: the finished plan below, tools and
  // previews clear above it.
  const PANE = 'nitcDraw';
  const SHAPES_PANE = 'nitcDrawShapes';
  createMapPane(map, PANE, 640, { upright: true });
  createMapPane(map, SHAPES_PANE, 639, { upright: true });
  function vectors(name, zIndex) {
    createMapPane(map, name, zIndex);
    return { pane: name, renderer: L.svg({ pane: name }) };
  }
  const OV = vectors('nitcDrawGeo', 640);
  const SHAPE_OV = vectors('nitcDrawShapesGeo', 639);

  let active = false, tool = null, color = DEF_COLOR;
  let model = [];           // the shapes of the open plan
  const loose = new Set();  // free vertices (keys) put this session, waiting for the portals
  let counts = { own: 0, sky: 0 }, watch = null; // what crosses the plan; its own crossings before an edit

  const snap = createSnap({ map, engine });
  const names = createPortalNames(engine);
  const history = createDrawHistory(keyOf);
  const save = () => bus.emit('drawChanged', model);
  // one edit of the drawing: the shapes it leaves, and the way back; moved: as in draw-history.js
  function edit(message, next, moved) {
    watch = crosses.own.length;
    dock.retract();
    history.record(model, loose, message, next, moved);
    model = next; save(); redraw();
  }
  function undo() {
    if (!active || select.dragging || !pen.undo()) return;
    const entry = history.pop();
    if (!entry) { pen.cancel(); hint(); return; }
    select.nest.close();
    model = restore(entry, model);
    history.release(entry, loose, pen.points);
    save();
    settleLoose();
    redraw(); pen.draw(); pen.list.render();
    flash(entry.message, { err: false });
  }
  // a plan switch (or its new version) replaces the model wholesale
  bus.on('drawLoad', (arr) => {
    model = Array.isArray(arr) ? arr : [];
    history.clear(); loose.clear();
    setTool(null); redraw();
    screen.go({ type: 'loaded', id: plans.active()?.id ?? null });
  });

  bus.on('routeChanged', () => { model = plans.active()?.shapes ?? []; redraw(); });
  // ---- the panels ----
  const dock = createPlanDock({ container, map });
  dock.onClose(() => screen.go({ type: 'home' }));
  for (const el of [dock.tools, dock.strip, dock.dock]) L.DomEvent.disableClickPropagation(el);
  L.DomEvent.disableScrollPropagation(dock.dock);
  const strip = createStrip(dock);
  const goTo = (place) => screen.go({ type: 'place', place, tap: true });
  // why the last tap did nothing, or what the edit did
  const flash = (text, { err = true, button } = {}) => dock.say('flash', { text, err, button }, 3500);
  // what happened to the plan stays for its time, whatever the tool says meanwhile
  bus.on('planNotice', (text) => dock.say('notice', { text }, 5000));

  // the strip and the undo, after anything that changes what they say
  function hint() {
    undoBtn.disabled = select.dragging || !(history.available || pen.half);
    strip.set(!active || tool === 'params' ? null : DRAW.includes(tool) ? pen.say() : tool ? select.say()
      : restText({ empty: !model.length, ...counts }, { onShow: showOwn, onSky: () => goTo('sky') }));
  }
  bus.on('mapData', () => { settleLoose(); if (active) hint(); }); // the names may have come

  // a pair of links of the plan that cross, the next one at each press
  let ownAt = 0, ownMark = null;
  function showOwn() {
    const pair = crosses.own[ownAt++ % crosses.own.length];
    if (!pair) return;
    ownMark?.remove();
    const mark = ownMark = L.layerGroup(pair.links.map((ends) => L.polyline(geodesicPath(ends.map((p) => [p.lat, p.lng])),
      { color: '#ffe14a', weight: 7, opacity: 0.6, interactive: false, className: 'draw-flash', ...OV }))).addTo(map);
    dock.fit(pair.links.flat());
    setTimeout(() => mark.remove(), 2500);
  }

  const crosses = createCrossCheck({ map, engine, ov: OV, markerPane: PANE, dock, save, goTo,
    onCounts(n) {
      counts = n; screen.counts(n); hint();
      if (watch != null && n.own > watch && screen.state.place === 'draw') flash('Линки плана пересеклись: построится только один', { button: { label: 'Отменить', onClick: undo } });
      watch = null;
    },
    onArea(action) {
      const area = action === 'restore' ? loadAreaDraft() : action === 'create' ? null : normalizeArea(plans.active()?.area);
      if (area || action === 'create') screen.go({ type: 'params', options: {
        area, fromRoute: true, savedPlan: action === 'edit' || action === 'recalculate', recalculate: action === 'recalculate',
      } });
    },
  });

  // ---- the tools ----
  const shared = { map, ov: OV, marks: PANE, dock, snap, names, loose, shapes: () => model, flash, changed: () => hint() };
  const pen = createPen({ ...shared, reach: () => (touch() ? 22 : 10), color: () => color,
    add: (shape, message) => edit(message, addShapes(model, [shape])) });
  const select = createSelect({ ...shared, strip, touch, edit, carry, undo, repaint: () => palette.open() });

  // pressing the lit-up tool again puts it away
  const toggle = (t) => screen.go({ type: 'tool', tool: t });
  function button(key, title, onClick, html = ICON[key]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'draw-btn'; b.innerHTML = html;
    b.title = title; b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick);
    dock.tools.append(b);
    return b;
  }
  const lit = {
    sel: button('sel', 'Выбрать', () => toggle('sel')),
    line: button('line', 'Линия', () => toggle('line')),
    tri: button('tri', 'Треугольник', () => toggle('tri')),
  };
  const palette = createDrawColor({ container, button: button('color', 'Цвет', () => palette.toggle(), ''), onApply(value) {
    color = value;
    palette.set(value);
    if (select.links.size) edit('Цвет возвращён', paintLinks(model, new Set(select.links), value)); else pen.draw();
  } });
  palette.set(color);
  const lengths = createLengths({ map, pane: SHAPES_PANE });
  // a switch of the view, not a tool: it stays lit whatever the tool
  const lenBtn = button('len', 'Длины', () => press(lenBtn, lengths.toggle()));
  const undoBtn = button('undo', 'Отменить', undo);
  undoBtn.setAttribute('aria-keyshortcuts', 'Control+Z Meta+Z');
  lit.params = button('params', 'Параметры', () => {
    if (tool === 'params') { screen.go({ type: 'home' }); return; }
    const area = normalizeArea(plans.active()?.area); // none: the last contour drawn
    screen.go({ type: 'params', options: area ? { area, savedPlan: true } : undefined });
  });
  function press(b, on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  press(lenBtn, lengths.on);

  let area = null, areaLoad = null, areaRequest = null;
  function openArea(options) {
    if (area) { area.show(options); return; }
    const request = areaRequest = { options, taps: [] };
    areaLoad ||= import('./draw-area.js').catch((err) => { areaLoad = null; throw err; });
    // Не открываем редактор, если за время загрузки уже закрыли или сменили инструмент.
    areaLoad.then(({ createAreaTool }) => {
      if (areaRequest !== request) return;
      area = createAreaTool({
        map, engine, dock, ov: OV, markerPane: PANE, getColor: () => color,
        apply: (shapes, anchor, area, replacement, snapshot) => {
          plans.addCalculated(shapes, area, anchor);
          screen.go({ type: 'made', place: replacement ? 'run' : 'ground', data: snapshot, tap: true });
        },
      });
      areaRequest = null;
      const fitted = area.show(request.options);
      // Taps made while loading belong to the old viewport.
      if (!fitted) for (const at of request.taps) area.tap(at);
    }, () => {
      if (areaRequest !== request) return;
      screen.go({ type: 'home' });
      flash('Не удалось загрузить планировщик. Обновите страницу или повторите попытку.');
    });
  }

  function setTool(t, options) {
    areaRequest = null;
    area?.hide();
    tool = t;
    for (const [k, b] of Object.entries(lit)) press(b, k === t);
    pen.use(t); select.use(t === 'sel', onTap); palette.close();
    map.getContainer().style.cursor = DRAW.includes(t) || t === 'params' ? 'crosshair' : '';
    if (t === 'params') openArea(options);
    hint();
  }

  // ---- the plan shown and hidden ----
  const screen = createPlanScreen({
    container, menu, dock, undo, clear: clearAll, getColor: () => color,
    onState(state, was, { type, tap, data, options }) {
      if (!state.shown || state.place !== was.place || type === 'loaded') dock.retract();
      if (state.shown !== was.shown) (state.shown ? attach : detach)();
      dock.open(!state.shown ? null : state.tool === 'params' ? 'params' : state.place);
      if (state.tool !== tool || options) setTool(state.tool, options);
      crosses.open(state.shown && state.place !== 'draw' ? state.place : null, { tap, data, steps: !!data && state.place === 'ground' });
      hint();
    },
    // the map to the plan; not whole: unless a portal of it is in sight already
    look(whole) {
      const all = model.flatMap((s) => s.latLngs);
      if (whole || !all.some(dock.sees)) dock.fit(all);
    },
    layers: {
      color: { open: () => palette.isOpen, close: () => palette.close() },
      nest: { open: () => select.nest.isOpen, close: () => select.nest.close() },
      favorites: { open: () => pen.list.isOpen, close: () => pen.list.close() },
      half: { open: () => pen.half, close: () => { pen.cancel(); hint(); } },
      selection: { open: () => select.any, close: () => select.clear() },
    },
  });
  function attach() {
    active = true;
    layer.addTo(map); redraw(); crosses.show(); lengths.show();
  }
  function detach() {
    active = false;
    setTool(null);
    map.removeLayer(layer); crosses.hide(); lengths.hide();
  }

  // ---- the taps ----
  // One click on a portal reports twice — as portalClick (at the portal's
  // centre) and as the map's own click a few pixels away. Either copy can
  // arrive first; both mean the same portal, so the second is dropped —
  // or it would take back what the first one just did.
  const DUP_MS = 350, DUP_PX = 20;
  let lastPt = null, lastAt = 0;
  function isDup(latlng) {
    if (!lastPt || performance.now() - lastAt > DUP_MS) return false;
    return map.latLngToContainerPoint(lastPt).distanceTo(map.latLngToContainerPoint(latlng)) < DUP_PX;
  }
  function onTap(latlng) {
    if (!active || !tool || tool === 'params' || isDup(latlng)) return;
    lastPt = latlng; lastAt = performance.now();
    (tool === 'sel' ? select : pen).tap(latlng);
  }
  const at = (e) => (e.originalEvent ? map.mouseEventToLatLng(e.originalEvent) : e.latlng);
  map.on('click', (e) => {
    if (active && tool === 'params') {
      if (area) area.tap(at(e)); else areaRequest?.taps.push(at(e));
    } else onTap(at(e));
  });
  bus.on('portalClick', (p) => { if (p) onTap(L.latLng(p.lat, p.lng)); });
  // a mouse only: a finger is not over the map between taps
  if (!touch()) {
    const over = (latlng) => { pen.hover(latlng); select.hover(latlng); };
    map.on('mousemove', (e) => { if (active && tool) over(at(e)); });
    map.on('mouseout movestart', () => over(null));
  }

  // with the portals in full, a free vertex close to one takes it
  function settleLoose() {
    if (!active || select.dragging || !loose.size) return;
    const settled = new Set();
    // vertex i of vs takes a portal close by, if it is free and there is one
    const settle = (vs, i) => {
      const k = keyOf(vs[i]);
      if (!loose.has(k)) return false;
      const p = snap.settle(vs[i], new Set(vs.filter((_, j) => j !== i).map(keyOf)));
      if (!p) return false;
      settled.add(k);
      history.settle(k, p);
      vs[i] = { lat: p.lat, lng: p.lng };
      return true;
    };
    let shapes = false;
    for (const sh of model) sh.latLngs.forEach((_, i) => { if (settle(sh.latLngs, i)) shapes = true; });
    pen.settle(settle);
    for (const key of settled) loose.delete(key);
    if (shapes) { bus.emit('drawSettled', model); redraw(); }
  }

  // ---- render ----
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

  // nothing here catches taps: in this raised pane it would swallow those meant
  // for the portals under it
  function redraw() {
    layer.clearLayers(); fills = []; lines = []; areaLabels = [];
    const free = new Map();
    for (const s of model) {
      for (const v of s.latLngs) if (loose.has(keyOf(v))) free.set(keyOf(v), v);
      if (s.type !== 'polygon') continue;
      const ink = drawingInk(s.color);
      const el = L.polygon(path(s.latLngs, true), { stroke: false, fillColor: ink.color, fillOpacity: fillOpacity(s), interactive: false, ...SHAPE_OV }).addTo(layer);
      fills.push({ el, s });
      // toggled by the layers panel's field highlight. No size threshold: drawn
      // shapes are deliberate and few
      if (s.latLngs.length < 3 || !prefs.highlight.fieldArea || !ink.opacity) continue;
      const lls = s.latLngs.map((p) => [p.lat, p.lng]);
      const marker = L.marker(el.getBounds().getCenter(), {
        interactive: false, keyboard: false, pane: SHAPES_PANE, opacity: ink.opacity,
        icon: L.divIcon({ className: 'map-lbl', iconSize: null, html: `<span style="color:${esc(ink.color)}">${fmtArea(ringArea(lls))}</span>` }),
      }).addTo(layer);
      areaLabels.push({ marker, lls });
    }
    for (const e of linksOf(model).values()) {
      lines.push({ e, el: L.polyline(path([e.a, e.b]), { ...drawingInk(e.color), weight: 2, interactive: false, ...SHAPE_OV }).addTo(layer) });
    }
    for (const v of free.values()) {
      L.marker([v.lat, v.lng], { interactive: false, keyboard: false, pane: SHAPES_PANE,
        icon: L.divIcon({ className: 'draw-vtx draw-vtx-loose', iconSize: [14, 14] }) }).addTo(layer);
    }
    sizeLabels(); lengths.update(model); select.sync(); crosses.update(model);
    hint();
  }
  bus.on('highlightChanged', redraw);

  // the plan while a portal is dragged: only its links and their crosses move
  function carry(key, to) {
    if (!to) { redraw(); return; }
    const own = (p) => keyOf(p) === key, there = (p) => (own(p) ? to : p);
    for (const { el, s } of fills) if (s.latLngs.some(own)) el.setLatLngs(path(s.latLngs.map(there), true));
    for (const { el, e } of lines) if (own(e.a) || own(e.b)) el.setLatLngs(path([e.a, e.b].map(there)));
    crosses.carry(key, to);
  }

  async function clearAll() {
    const p = plans.active();
    if (!p || !model.length) return;
    const msg = `Очистить рисунок? Из плана «${fullName(p)}» исчезнут все линки: ${planCounts(model).links}. ` +
      'Сам план, его параметры и заметка останутся.';
    if (!(await confirmBox(msg, 'Очистить')) || !active || plans.active()?.id !== p.id || !model.length) return;
    pen.cancel();
    edit('Рисунок восстановлен', []);
  }

  model = plans.active()?.shapes ?? [];
  screen.start();
}
