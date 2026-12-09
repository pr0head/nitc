// Leaflet engine: base tiles, viewport→bbox map loading (debounced, abortable,
// generation-guarded, ETag-cached via the client), and render. One load wins:
// a newer request supersedes an older in-flight one.
import L from 'leaflet';
import './leaflet-global.js';
import 'leaflet-rotate';
import './gestures.js';
import 'leaflet/dist/leaflet.css';
import { MAP } from '../config.js';
import { getMap } from '../api/intel.js';
import { preflightCooldown } from '../api/retry-after.js';
import { adaptMap } from '../adapter/model.js';
import { makeGroups, render, setGroupOpacity, fieldVisible, fcol, ll } from './render.js';
import { createHighlightLayer } from './overlay.js';
import { styleFn, userMarkFn, userCandidates } from './highlight.js';
import { ringArea, fmtArea } from './geo.js';
import { DEFAULT_LAYER_OPACITY, prefs } from '../state/prefs.js';
import { bus, tools } from '../state/bus.js';

// Base maps. Most are EPSG:3857; the Yandex scheme is requested in
// web_mercator to fit that grid. Yandex satellite exists ONLY in EPSG:3395
// (it ignores the projection parameter), so the Yandex hybrid switches the
// whole map to 3395 while it is on — every overlay is drawn from lat/lng, so
// portals, links and fields re-project with it.
const Y = 'https://core-renderer-tiles.maps.yandex.net/tiles';
const yScheme = () => L.tileLayer(
  `${Y}?l=map&projection=web_mercator&x={x}&y={y}&z={z}&scale=1&lang=ru_RU`,
  { maxZoom: 21, attribution: '© Yandex' });
const yHybrid = () => L.layerGroup([
  L.tileLayer('https://core-sat.maps.yandex.net/tiles?l=sat&x={x}&y={y}&z={z}&scale=1&lang=ru_RU',
    { maxZoom: 21, maxNativeZoom: 19, zIndex: 1, attribution: '© Yandex' }),
  L.tileLayer(`${Y}?l=skl&x={x}&y={y}&z={z}&scale=1&lang=ru_RU`, { maxZoom: 21, zIndex: 2 }),
]);
const gTile = (lyrs) => () => L.tileLayer(
  `https://mt{s}.google.com/vt/lyrs=${lyrs}&x={x}&y={y}&z={z}`,
  { subdomains: '0123', maxZoom: 21, attribution: '© Google' });
// 2GIS: real tiles up to z18 everywhere (z19-20 only in some cities, 204
// elsewhere: a grey map), so z19+ scales z18 up; the online_hd set is 512 px
// with larger labels, drawn at 256 for sharp HiDPI
const dgis = () => L.tileLayer(
  `https://tile{s}.maps.2gis.com/tiles?x={x}&y={y}&z={z}&v=1${window.devicePixelRatio > 1 ? '&ts=online_hd' : ''}`,
  { subdomains: '0123', maxZoom: 21, maxNativeZoom: 18, attribution: '© 2ГИС' });

// in panel order
const BASE_MAPS = {
  yandex: { label: 'Yandex', build: yScheme },
  yhyb: { label: 'Yandex гибрид', build: yHybrid, crs: L.CRS.EPSG3395 },
  groad: { label: 'Google', build: gTile('m') },
  ghyb: { label: 'Google гибрид', build: gTile('y') },
  dgis: { label: '2ГИС', build: dgis },
  osm: { label: 'OSM', build: () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }) },
};
const crsOf = (id) => BASE_MAPS[id].crs || L.CRS.EPSG3857;

// Touch: a fingertip is far less precise than the 14 px portal dot, so a tap
// that just misses a portal opens the nearest one within NEAR_PX.
const touch = matchMedia('(pointer: coarse)').matches;
const NEAR_PX = 24;

export function createMap(el, { onStatus, onPortalClick, onUnauthorized, statusEl } = {}) {
  // preferCanvas: portals/links/fields render onto a single <canvas> instead of
  // thousands of SVG nodes — the big win for smooth panning with 2000+ portals
  // (SVG repositions every DOM node on drag; canvas just translates one element).
  const view = prefs.view; // restore the last map position, if any
  // a base map no longer offered (e.g. removed) falls back to the default
  if (!BASE_MAPS[prefs.baseMap]) prefs.set({ baseMap: 'yandex' });
  const map = L.map(el, {
    center: view ? view.center : MAP.center,
    zoom: view ? view.zoom : MAP.zoom,
    crs: crsOf(prefs.baseMap),
    zoomControl: false, attributionControl: true, worldCopyJump: true,
    rotate: true, bearing: 0, touchRotate: true, shiftKeyRotate: true,
    pitchDrag: false, touchPitch: false, rotateControl: false,
    preferCanvas: true,
    // a margin beyond the viewport, seen while a drag is under way (the canvas
    // redraws on every moveend anyway). Kept small: the canvas is (1+2·padding)²
    // of the screen in device pixels, and every filter change re-rasterizes all
    // of it — 0.5 on a 2× screen was ~23 Mpx and ~250 ms per toggle; 0.1 is
    // Leaflet's default.
    renderer: L.canvas({ padding: 0.1 }),
  });
  // only the tile providers' credits, without Leaflet's own prefix (as IITC)
  map.attributionControl.setPrefix('');
  // Bottom-right, bottom to top: attribution, map status, navigation.
  // Leaflet inserts each later bottom control above the earlier ones.
  if (statusEl) {
    const status = L.control({ position: 'bottomright' });
    status.onAdd = () => { L.DomEvent.disableClickPropagation(statusEl); return statusEl; };
    status.addTo(map);
  }
  map.on('rotate', scheduleLoad);

  let tiles = BASE_MAPS[prefs.baseMap].build().addTo(map);
  const groups = makeGroups(map);
  // A tap no portal takes (and no drawing tool) goes out as 'mapTap' — the
  // field stack (ui/field-stack.js) answers it. An open draw panel with no
  // shape tool picked leaves map taps free.
  let hit = null; // the tap a portal marker itself took
  groups.portals.on('click', (e) => { hit = e.originalEvent; });
  map.on('click', (e) => {
    if (e.originalEvent === hit || tools.drawMode) return; // drawing places free points
    if (touch && prefs.layerOpacity.portals > 0) {
      let near = null, best = NEAR_PX;
      groups.portals.eachLayer((m) => {
        const d = map.latLngToContainerPoint(m.getLatLng()).distanceTo(e.containerPoint);
        if (d < best) { near = m; best = d; }
      });
      if (near) { near.fire('click'); return; }
    }
    bus.emit('mapTap', { lat: e.latlng.lat, lng: e.latlng.lng });
  });
  const highlight = createHighlightLayer().addTo(map); // single canvas, drawn above the portals
  updateHighlightOpacity();

  function updateHighlightOpacity() {
    const { portals, fields } = prefs.layerOpacity;
    // Field labels are normally opaque even when the fill is translucent.
    highlight.setOpacity(portals / 100, Math.min(1, fields / DEFAULT_LAYER_OPACITY.fields));
  }

  let gen = 0;          // generation guard — only the latest load may render
  let inflight = null;  // AbortController of the current request
  let debounce = null;
  let selectedId = null;
  let lastData = null;  // last adapted /map response — filters re-render this, no refetch

  // Render markers, then feed the overlay the arcs/text of the portals that got
  // a highlight style and the area labels of the fields actually shown.
  function paint() {
    if (!lastData) return;
    const f = prefs.filters, h = prefs.highlight;
    const marks = render(groups, lastData, {
      onPortalClick, selectedId, filters: f, layerOpacity: prefs.layerOpacity, style: styleFn(h), userMarks: userMarks(h),
    });
    // field label: area and/or the server's MU (null = not computed yet → "?",
    // never 0 and never our own estimate)
    const labels = [];
    if (h.fieldArea || h.fieldMu) {
      for (const fd of lastData.fields) {
        if (fd.v.length < 3 || !fd.v.every(ll) || !fieldVisible(fd, f)) continue;
        const ring = fd.v.map((v) => [v.lat, v.lng]);
        const text = [
          h.fieldArea ? fmtArea(ringArea(ring)) : null,
          h.fieldMu ? `${fd.mu == null ? '?' : fd.mu.toLocaleString('ru-RU')} MU` : null,
        ].filter(Boolean).join(' · ');
        labels.push({ ring, text, color: fcol(fd.faction) });
      }
    }
    highlight.setData(marks, labels);
  }

  // No portals in the response (zoomed out): favorites/keys still mark their
  // portals from local data, inside the loaded area only. With portals, the
  // regular arcs do it.
  function userMarks(h) {
    const d = lastData;
    if (!(d.lod ? d.lod.has_portals === false : d.portalsOmitted) || !d.bbox) return null;
    const mark = userMarkFn(h);
    if (!mark) return null;
    const { w, s, e, n } = d.bbox, m = 0.01 * Math.max(n - s, 1e-6); // a small margin
    // longitudes compared as an eastward span from w (works for w > e and for
    // unwrapped bounds past ±180)
    const span = e - w >= 360 ? 360 : (((e - w) % 360) + 360) % 360;
    const inLng = (x) => span + 2 * m >= 360 || (((x - w + m) % 360) + 360) % 360 <= span + 2 * m;
    const out = [];
    for (const c of userCandidates(h)) {
      if (!ll(c) || c.lat < s - m || c.lat > n + m || !inLng(c.lng)) continue;
      const st = mark(c.id);
      if (st.top || st.bot) out.push({ ...c, ...st });
    }
    return out;
  }

  function bboxOf() {
    const b = map.getBounds();
    return { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() };
  }

  async function readMapData(bbox, zoom, signal, detail = false) {
    signal?.throwIfAborted();
    const observedAt = Date.now();
    const raw = await getMap(bbox, zoom, signal, detail ? { etag: false, probe: false } : undefined);
    signal?.throwIfAborted();
    if (detail && ![raw?.portals, raw?.links, raw?.fields].every(Array.isArray)) return null;
    return { ...adaptMap(raw), bbox, observedAt };
  }

  async function loadDetail(bbox, zoom, signal) {
    try {
      return await readMapData(bbox, zoom, signal, true);
    } catch (e) {
      if (!signal?.aborted && e?.code === 'unauthorized') onUnauthorized?.();
      throw e;
    }
  }

  async function load() {
    clearTimeout(debounce);
    const my = ++gen;
    inflight?.abort();
    inflight = new AbortController();
    const zoom = map.getZoom();
    onStatus?.({ loading: true, zoom });
    try {
      const bbox = bboxOf();
      const data = await readMapData(bbox, zoom, inflight.signal);
      if (my !== gen) return; // superseded
      lastData = data;
      paint();
      bus.emit('mapData', data); // the draw tools' crossings
      onStatus?.({
        loading: false,
        counts: { portals: data.portals.length, corners: data.corners.length, links: data.links.length, fields: data.fields.length },
        portalsOmitted: data.portalsOmitted,
        truncated: data.truncated,
        lod: data.lod,
        zoom,
      });
      return data;
    } catch (e) {
      if (e?.name === 'AbortError' || my !== gen) return;
      preflightCooldown.note(e);
      if (e?.code === 'unauthorized') { onUnauthorized?.(); return; }
      onStatus?.({ loading: false, error: e?.code || 'request_failed', retryAfter: e?.retryAfter || 0, zoom });
    }
  }

  function scheduleLoad() {
    clearTimeout(debounce);
    debounce = setTimeout(load, MAP.moveDebounceMs);
  }

  map.on('moveend', () => {
    const c = map.getCenter();
    prefs.set({ view: { center: [c.lat, c.lng], zoom: map.getZoom() } });
    scheduleLoad();
  });

  function setBaseMap(id) {
    const def = BASE_MAPS[id];
    if (!def) return;
    map.removeLayer(tiles);
    const crs = crsOf(id);
    if (map.options.crs !== crs) {
      // switch projection in place: same centre/zoom, view fully reset so every
      // layer re-projects (a plain setView would just pan by the tiny offset)
      const c = map.getCenter(), z = map.getZoom();
      map.options.crs = crs;
      map.setView(c, z, { reset: true });
    }
    tiles = def.build().addTo(map); // the tile pane holds only the base map
    prefs.set({ baseMap: id });
  }

  // Merge a filter patch, persist, and re-render loaded data (no network).
  function setFilter(patch) {
    Object.assign(prefs.filters, patch);
    prefs.save();
    paint();
    bus.emit('filtersChanged', prefs.filters); // the agent tracker
  }

  // The slider previews on input; the panel saves the preference on change.
  function setLayerOpacity(row, percent) {
    if (prefs.layerOpacity[row] === percent) return;
    prefs.layerOpacity[row] = percent;
    if (groups[row]) setGroupOpacity(groups[row], row, percent / 100);
    if (row === 'portals' || row === 'fields') updateHighlightOpacity();
    bus.emit('layerOpacityChanged', { row, percent });
  }

  // Merge a highlight patch, persist, re-render the overlay (no network).
  function setHighlight(patch) {
    Object.assign(prefs.highlight, patch);
    prefs.save();
    paint();
    bus.emit('highlightChanged', prefs.highlight); // drawn polygons' area labels
  }

  // Selected portal (or null): its outline turns red on repaint. Portals are
  // rebuilt on every render, so the selection lives here to survive pan/zoom.
  function setSelected(id) { selectedId = id ?? null; paint(); }

  // Loaded viewport data — the portal card counts links/fields from it and the
  // draw tools snap to its portals.
  const getData = () => lastData || { portals: [], corners: [], links: [], fields: [] };

  // a starred portal may carry the "favorite" arc
  bus.on('favoritesChanged', paint);
  bus.on('keysChanged', paint); // key arcs and counts

  // periodic refresh, paused when the tab is hidden
  let timer = setInterval(() => { if (!document.hidden) load(); }, MAP.refreshMs);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleLoad(); });

  function getSnapshot() {
    return lastData ? { data: lastData, at: lastData.observedAt } : null;
  }

  function destroy() { clearInterval(timer); inflight?.abort(); map.remove(); }

  return { map, baseMaps: BASE_MAPS, prefs, setBaseMap, setFilter, setLayerOpacity, setHighlight, setSelected, getData, getSnapshot, load, loadDetail, destroy };
}
