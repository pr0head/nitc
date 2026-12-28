// «Рисунок», the drawing of the plan: its shapes on the map, the buttons of the
// tools and what they do to the plan. The tools: «Выбрать» (draw-select.js), «Линия»
// and «Треугольник» (draw-pen.js), «Параметры» (draw-params.js); what is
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
// in; a triangle is a fill under them (draw-render.js). «Длины» labels them (draw-lengths.js). Where the
// plan crosses links already on the map a red cross marks the spot, where it
// crosses itself a yellow one (draw-crosses.js).
//
// A shape: {type:'polyline'|'polygon', latLngs:[{lat,lng}], color?, nitc?}
// (nitc: what is pinned to its links, plan-format.js)
import L from 'leaflet';
import './draw-tools.css';
import { bus } from '../state/bus.js';
import { plans } from './plans.js';
import { createMapPane } from '../map/panes.js';
import { geodesicPath } from '../map/geo.js';
import { confirmBox } from '../ui/dialog.js';
import { createPen } from './draw-pen.js';
import { createSelect } from './draw-select.js';
import { createPortalNames } from './portal-names.js';
import { learnPlaces } from '../map/portal-zoom.js';
import { createStrip, restText } from './draw-strip.js';
import { createPlanDock } from './plan-dock.js';
import { createPlanScreen } from './plan-screen.js';
import { createCrossCheck } from './draw-crosses.js';
import { createDrawColor } from './draw-color.js';
import { DEF_COLOR, fullName, linkCount } from './plan-format.js';
import { zoneNames, zonesOf } from './plan-recipe.js';
import { createLengths } from './draw-lengths.js';
import { createSnap } from './draw-snap.js';
import { createDrawBook } from './draw-book.js';
import { createParamsHost } from './draw-params.js';
import { addShapes, paintLinks } from './draw-links.js';
import { createRender } from './draw-render.js';
import { openRoute } from './plan-route.js';

const coarse = matchMedia('(pointer: coarse)');
const touch = () => coarse.matches;

const DRAW = ['line', 'tri'];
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
  let counts = { own: 0, links: 0, fields: 0, open: null }, watch = null; // what crosses the plan; its own crossings before an edit

  const snap = createSnap({ map, engine });
  const names = createPortalNames(engine);
  const book = createDrawBook({ plans, at: (p) => names.at(p), portals: () => engine.getData()?.portals ?? [],
    save: (shapes) => bus.emit('drawChanged', shapes), settled: (shapes) => bus.emit('drawSettled', shapes),
    walk: { place: () => crosses.walk.place(), back: (place) => crosses.walk.back(place) } });
  const { loose } = book;
  // one edit of the drawing: the shapes it leaves; moved: as in draw-history.js
  function edit(message, next, moved) {
    watch = crosses.own.length;
    dock.retract();
    book.edit(message, next, moved); redraw();
  }
  function undo() {
    if (!active || select.dragging || !pen.undo() || params.undo()) return;
    const message = book.undo(pen.points);
    if (message == null) { pen.cancel(); hint(); return; }
    settleLoose();
    redraw(); pen.draw(); pen.list.render();
    flash(message, { err: false });
  }
  // the names of its portals, for the next time the map doesn't answer
  let keeps = null;
  const keepNames = () => { keeps ??= setTimeout(() => { keeps = null; const id = plans.active()?.id; if (id && book.shapes.length) names.keep(id, book.shapes.flatMap((s) => s.latLngs)); }, 1000); };
  for (const told of ['mapData', 'drawLoad', 'drawSettled', 'drawChanged']) bus.on(told, keepNames);
  // a plan switch (or its new version) replaces the model wholesale
  function loadPlan(shapes) {
    const id = plans.active()?.id;
    if (id) names.recall(id);
    book.load(shapes);
  }
  bus.on('drawLoad', (arr) => {
    loadPlan(Array.isArray(arr) ? arr : []);
    setTool(null); redraw();
    screen.go({ type: 'loaded', id: plans.active()?.id ?? null });
  });

  bus.on('routeChanged', () => { book.take(plans.active()?.shapes ?? []); redraw(); });

  // ---- the panels ----
  const dock = createPlanDock({ container, map });
  dock.onClose(() => screen.go({ type: 'home' }));
  for (const el of [dock.tools, dock.strip, dock.dock]) L.DomEvent.disableClickPropagation(el);
  L.DomEvent.disableScrollPropagation(dock.dock);
  const strip = createStrip(dock);
  const goTo = (place) => screen.go({ type: 'place', place, tap: true });
  // why the last tap did nothing, or what the edit did
  const flash = (text, { err = true, button, ms = 3500 } = {}) => dock.say('flash', text && { text, err, button }, ms);
  // what happened to the plan stays for its time, whatever the tool says meanwhile
  // Its button, once pressed, takes it away
  bus.on('planNotice', (what) => {
    const { ms = 5000, button, ...said } = typeof what === 'string' ? { text: what } : what;
    dock.say('notice', { ...said, button: button && { ...button, onClick() { dock.say('notice', null); button.onClick(); } } }, ms);
  });

  // the strip and the undo, after anything that changes what they say
  function hint() {
    undoBtn.disabled = select.dragging || !(book.available || pen.half);
    lit.params.hidden = plans.active()?.type === 'own';
    strip.set(screen.state.make ? params.say() : !active || tool === 'params' ? null : DRAW.includes(tool) ? pen.say() : tool ? select.say()
      : restText({ empty: !book.shapes.length, ...counts }, { onShow: showOwn, onSky: () => goTo('sky') }));
  }
  bus.on('mapData', () => { settleLoose(); if (active || screen.state.make) hint(); if (tool === 'params') params.update(); }); // the names may have come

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

  const crosses = createCrossCheck({ container, map, engine, names, ov: OV, markerPane: PANE, dock, goTo,
    onCounts(n) {
      counts = n; screen.counts(n); hint();
      if (watch != null && n.own > watch && screen.state.place === 'draw') flash('Линки плана пересеклись: построится только один', { button: { label: 'Отменить', onClick: undo } });
      watch = null;
    },
    recipe: () => params.recipe(), onParams: () => params.update(),
    onLive: (state) => screen.live(state),
    onNames: (portals) => { names.learn(portals); learnPlaces(portals); keepNames(); },
    gesture: () => !!(select.dragging || pen.half), goSky: () => screen.go({ type: 'place', place: 'sky', tap: false }),
  });

  // ---- the tools ----
  const shared = { map, ov: OV, marks: PANE, dock, snap, names, loose, shapes: () => book.shapes, flash, changed: () => hint() };
  const pen = createPen({ ...shared, reach: () => (touch() ? 22 : 10), color: () => color,
    add: (shape, message) => edit(message, addShapes(book.shapes, [shape])) });
  const select = createSelect({ ...shared, strip, touch, byHand: () => (plans.active()?.type ?? 'own') === 'own',
    zones: () => { const r = params.recipe(); return { zones: zonesOf(r), names: zoneNames(r) }; }, dropped: (p) => params.dropped(p), edit, carry, undo, repaint: () => palette.open() });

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
    if (select.links.size) edit('Цвет возвращён', paintLinks(book.shapes, new Set(select.links), value)); else pen.draw();
  } });
  palette.set(color);
  const lengths = createLengths({ map, pane: SHAPES_PANE, areas: () => render.areas() });
  // a switch of the view, not a tool: it stays lit whatever the tool
  const lenBtn = button('len', 'Длины', () => press(lenBtn, lengths.toggle()));
  const undoBtn = button('undo', 'Отменить', undo);
  undoBtn.setAttribute('aria-keyshortcuts', 'Control+Z Meta+Z');
  lit.params = button('params', 'Параметры', () => screen.go({ type: tool === 'params' ? 'home' : 'params' }));
  function press(b, on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  press(lenBtn, lengths.on);

  // the panes of the drawing while another one is worked out
  const pale = (on) => { for (const name of [SHAPES_PANE, SHAPE_OV.pane]) map.getPane(name).classList.toggle('draw-pale', on); };
  const params = createParamsHost({ map, engine, dock, plans, book, crosses, snap, names, ov: OV, pane: PANE, color: () => color, undo, redraw, pale, flash,
    go: (ev) => screen.go(ev), hint: () => hint() });

  function setTool(t, options) {
    params.hide();
    tool = t;
    for (const [k, b] of Object.entries(lit)) press(b, k === t);
    pen.use(t); select.use(t === 'sel', onTap); palette.close();
    if (t === 'params') params.open(options);
    hint();
  }

  // ---- the plan shown and hidden ----
  const screen = createPlanScreen({
    container, menu, dock, undo, clear: clearAll, getColor: () => color,
    onState(state, was, { type, tap, options }) {
      if (type === 'loaded' || (state.make && !state.make.change && !was.make)) dock.say('flash', null); // whatever it was, it was of another plan
      else if (!state.shown || state.place !== was.place) dock.retract();
      const { make } = state, there = state.shown && !(make && !make.change); // of a plan about to be made nothing is there yet
      if (there !== active) (there ? attach : detach)();
      const place = state.tool === 'params' ? 'params' : state.place;
      dock.open(!state.shown ? null : make ? 'make' : place);
      if (make || was.make) params.make(make);
      if (state.tool !== tool || options) setTool(state.tool, options);
      crosses.open(there && !make && place !== 'draw' ? place : null, { tap });
      map.getContainer().style.cursor = make || DRAW.includes(tool) || tool === 'params' ? 'crosshair' : '';
      hint();
    },
    // the map to the plan; not whole: unless a portal of it is in sight already
    look(whole) {
      const all = book.shapes.flatMap((s) => s.latLngs);
      if (whole || !all.some(dock.sees)) dock.fit(all);
    },
    layers: {
      color: { open: () => palette.isOpen, close: () => palette.close() },
      favorites: { open: () => pen.list.isOpen, close: () => pen.list.close() },
      half: { open: () => pen.half, close: () => { pen.cancel(); hint(); } },
      selection: { open: () => select.any, close: () => select.clear() },
      point: params.point,
      hour: { open: () => crosses.hour.isOver, close: () => crosses.hour.close() },
      fail: { open: () => crosses.fail.isOpen, close: () => crosses.fail.close() },
    },
  });
  function attach() {
    active = true;
    render.show(); redraw(); crosses.show(); lengths.show();
  }
  function detach() {
    active = false;
    setTool(null);
    render.hide(); crosses.hide(); lengths.hide();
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
    if (screen.state.make || (active && tool === 'params')) params.tap(at(e)); else onTap(at(e));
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
    if (active && !select.dragging && book.settle(snap.settle, { moved: select.settle, settle: pen.settle })) redraw();
  }

  // ---- render ----
  const render = createRender({ map, ov: SHAPE_OV, pane: SHAPES_PANE, loose, onLate: () => lengths.layout() });
  function redraw() {
    const { shapes } = book;
    render.draw(shapes, openRoute(plans.active()?.route).skip); lengths.update(shapes); select.sync(); crosses.update(shapes);
    hint();
  }
  bus.on('highlightChanged', redraw);

  // the plan while a portal is dragged: only its links and their crosses move
  function carry(key, to) {
    if (!to) { redraw(); return; }
    render.carry(key, to);
    crosses.carry(key, to);
  }

  async function clearAll() {
    const p = plans.active();
    if (!p || !book.shapes.length) return;
    const msg = `Очистить рисунок? Из плана «${fullName(p)}» исчезнут все линки: ${linkCount(book.shapes)}. ` +
      'Сам план, его параметры и заметка останутся.';
    if (!(await confirmBox(msg, 'Очистить')) || !active || plans.active()?.id !== p.id || !book.shapes.length) return;
    pen.cancel();
    edit('Рисунок восстановлен', []);
  }

  loadPlan(plans.active()?.shapes ?? []);
  screen.start();
}
