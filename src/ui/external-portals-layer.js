// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
import L from 'leaflet';
import { createMapPane } from '../map/panes.js';
import { bus, tools } from '../state/bus.js';
import { preflightCooldown } from '../api/retry-after.js';
import { attachExternalMarker, externalPortalModel } from './external-portal-card.js';
import { clusterExternalRows, firstSplitZoom } from './external-clusters.js';
import { createListModal } from './dialog.js';
import {
  EXTERNAL_SNAPSHOT_TTL, EXTERNAL_DEBOUNCE_MS, MIN_EXTERNAL_ZOOM, externalViewportReady,
  completeExternalSnapshot, externalBoxes, coveredExternalBox, overlaps, visibleExternalRows,
  fetchExternalPortals, missingFromNetgress, createExternalBudget,
} from './external-portals.js';

const PANE = 'nitcExternalReference';
const CLUSTER_PANE = 'nitcExternalClusters';
const NOTE = 'Красные точки — есть в другом каталоге, но нет в Netgress. Не обязательно удалены.';
const MESSAGES = {
  waiting: 'Ждём данные Netgress.',
  incomplete: 'Участок не подтверждён: неполные данные.',
  loading: 'Сверяем порталы…',
  overflow: 'Слишком много точек: участок не подтверждён.',
  photoOverflow: 'Больше 50 записей в участке. Снять «Только с фото» — сверить без фильтра.',
  error: 'Не удалось сверить участок. Повторите вручную.',
  autoLimit: 'Лимит автосверок достигнут. Можно обновлять вручную.',
};
const MAX_CACHED_AREAS = 6;
const MAX_VISIBLE_MARKERS = 100;
const keyOf = (box) => JSON.stringify([box.w, box.s, box.e, box.n]);

export function mountExternalPortals(container, engine, { lookup = fetchExternalPortals } = {}) {
  const { map } = engine;
  const dotPane = createMapPane(map, PANE, 610, { interactive: true });
  const clusterPane = createMapPane(map, CLUSTER_PANE, 611, { upright: true, interactive: true });
  const clusterTheme = (t) => clusterPane.classList.toggle('external-clusters-dark', t?.dark === true);
  clusterTheme(engine.baseTuneNow());
  bus.on('baseThemeChanged',clusterTheme);
  const renderer = L.svg({ pane: PANE });
  const markers = L.layerGroup().addTo(map);
  const drawn = new Map();
  let visibleGuids = new Set(), listModal = null, listKey = null;
  const budget = createExternalBudget();
  const wrapper = document.createElement('section');
  wrapper.className = 'tb-external';
  wrapper.innerHTML = '<div class="tb-external-options" role="group" aria-label="Слой «Нет в Netgress»">' +
    '<label class="tb-external-toggle"><input type="checkbox"> Нет в Netgress</label>' +
    '<label class="tb-external-photo-only"><input type="checkbox"> Только с фото</label></div>' +
    '<div class="tb-external-body" hidden><p class="tb-external-legend"></p>' +
    '<button type="button" class="ui-btn">Обновить вручную</button>' +
    '<p class="tb-external-status" role="status"></p></div>';
  container.append(wrapper);
  const toggle = wrapper.querySelector('.tb-external-toggle input'), body = wrapper.querySelector('.tb-external-body');
  const photosOnly = wrapper.querySelector('.tb-external-photo-only input');
  const button = wrapper.querySelector('button'), status = wrapper.querySelector('[role=status]');
  wrapper.querySelector('.tb-external-legend').textContent = NOTE;
  toggle.checked = engine.prefs.externalPortals === true;
  photosOnly.checked = engine.prefs.externalPhotosOnly !== false;

  let entries = [], current = null, expires, disposed = false;
  let moving = false, drawing = false, autoTimer, scheduledKey = null, viewKey = null;
  let attempted = new Set(), stopped = false, notice = '', autoMessage = '';
  let visibleCount = 0, visibleArea = false, fullCoverage = false;
  const viewport = () => {
    const b = map.getBounds();
    return { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() };
  };
  const enabled = () => !disposed && toggle.checked && !document.hidden && !moving && !drawing;
  const ready = (box = viewport()) => keyOf(viewport()) === keyOf(box) &&
    externalViewportReady(box, engine.getViewportState(), engine.getData());
  const liveEntries = () => entries.filter((e) => e.until > Date.now());
  const waitTime = () => Math.max(budget.waitTime(Date.now()), preflightCooldown.remaining());
  function syncView() {
    const key = keyOf(viewport());
    if (key !== viewKey) {
      viewKey = key; attempted = new Set(); stopped = false; notice = autoMessage = '';
    }
  }
  function nextBox(auto) {
    const cached = liveEntries();
    return externalBoxes(viewport()).find((b) =>
      !coveredExternalBox(b, cached) && (!auto || !attempted.has(keyOf(b))));
  }
  function paint() {
    body.hidden = !toggle.checked;
    photosOnly.disabled = !toggle.checked;
    if (!toggle.checked || disposed) return;
    button.disabled = !enabled() || !ready() || !!current || !nextBox(false);
    const coverage = visibleArea ? (moving ? 'По последней сверке.' :
      'По последней сверке: ' + visibleCount + (fullCoverage ? ' · весь кадр.' : ' · часть кадра.')) : '';
    const message = current ? MESSAGES.loading : notice || autoMessage ||
      (!enabled() || !ready() ? MESSAGES.waiting : !externalBoxes(viewport()).length ?
        'Участок карты не поддерживается.' : '');
    status.textContent = [coverage, message].filter(Boolean).join(' ');
  }

  function cancelAuto() {
    clearTimeout(autoTimer); autoTimer = null; scheduledKey = null;
  }
  function cancelRequest() {
    cancelAuto(); current?.abort(); current = null;
  }
  function closeList() {
    listModal?.close(); listKey = null;
  }
  function dropMarker(key) {
    const marker = drawn.get(key);
    if (!marker) return;
    if (listKey === key) closeList();
    markers.removeLayer(marker.layer); drawn.delete(key);
  }

  function project(row, zoom = map.getZoom()) {
    return map.project([row.lat,row.lng], zoom);
  }
  function openCluster(group) {
    if (!drawn.has(group.key)) return;
    const max = Number.isFinite(map.getMaxZoom()) ? map.getMaxZoom() : 21;
    const bounds = group.rows.map((p) => [p.lat,p.lng]);
    const limit = Math.min(max, map.getBoundsZoom(bounds, false, [60,60]));
    const zoom = firstSplitZoom(group.rows, map.getZoom(), limit, project);
    if (zoom !== null) {
      map.setView(map.unproject([group.x,group.y],map.getZoom()), zoom);
      return;
    }
    // Coincident or still inseparable at the maximum appropriate zoom:
    // reuse the existing keyboard-accessible scrolling list and portal card.
    if (!listModal) listModal = createListModal('Нет в Netgress', 'external-cluster-box');
    listKey = group.key;
    listModal.setTitle('Нет в Netgress: ' + group.rows.length);
    listModal.list.replaceChildren();
    for (const p of group.rows) {
      const portal = externalPortalModel(p);
      if (!portal) continue;
      const item = document.createElement('div'), button = document.createElement('button');
      item.className = 'lm-item'; button.type = 'button'; button.className = 'lm-row';
      const name = document.createElement('span'), coords = document.createElement('span');
      name.className = 'lm-name'; name.textContent = portal.name; button.title = portal.name;
      coords.className = 'lm-meta'; coords.textContent = portal.lat.toFixed(6) + ', ' + portal.lng.toFixed(6);
      button.append(name,coords); item.append(button); listModal.list.append(item);
      button.addEventListener('click', () => {
        if (!visibleGuids.has(p.guid)) return closeList();
        closeList(); bus.emit('openExternalPortal', portal);
      });
    }
    listModal.open();
    listModal.list.querySelector('button')?.focus();
  }
  function canOpen(pointer) {
    if (drawing || tools.drawMode) return false;
    return !(pointer && Number.isFinite(pointer.clientX) && Number.isFinite(pointer.clientY) &&
      engine.clickPortalAtPointer?.(pointer));
  }
  function addMarker(group) {
    if (group.rows.length === 1) {
      const p = group.rows[0];
      const marker = L.circleMarker([p.lat, p.lng], {
        pane: PANE, renderer, radius: 9, weight: 3, color: 'var(--danger)',
        fill: true, fillOpacity: 0, dashArray: '4 3', bubblingMouseEvents: false, className: 'external-portal-dot',
      }).addTo(markers);
      attachExternalMarker(marker,p,canOpen);
      return marker;
    }
    const label = 'Точек вне Netgress: ' + group.rows.length;
    const marker = L.marker(map.unproject([group.x,group.y],map.getZoom()), {
      pane: CLUSTER_PANE, keyboard: true, bubblingMouseEvents: false, title: label,
      icon: L.divIcon({ className: 'external-portal-cluster',
        html: '<span class="external-cluster-count">' + group.rows.length + '</span>',
        iconSize: [32,32], iconAnchor: [16,16] }),
    }).addTo(markers);
    const open = (event) => { if (canOpen(event?.originalEvent)) openCluster(group); };
    marker.on('click',open);
    const el = marker.getElement();
    el?.setAttribute('aria-label',label);
    el?.setAttribute('role','button');
    el?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault(); event.stopPropagation(); open();
      }
    });
    return marker;
  }
  function clear() {
    cancelRequest();
    clearTimeout(expires); entries = [];
    bus.emit('closeExternalPortal');
    for (const key of drawn.keys()) dropMarker(key);
    visibleGuids.clear(); closeList();
    visibleCount = 0; visibleArea = fullCoverage = false;
    attempted = new Set(); stopped = false; notice = autoMessage = ''; viewKey = null;
    paint();
  }

  function draw() {
    if (disposed || !toggle.checked) return;
    clearTimeout(expires);
    entries = liveEntries();
    const view = viewport();
    const visibleEntries = entries.filter((e) => overlaps(e.box, view));
    const native = ready(view) ? [...(engine.getData().portals || []), ...(engine.getData().corners || [])] : [];
    // Positive observations can disprove an old missing marker even in a
    // partial native response. Never use partial native data to add one.
    if (native.length) for (const e of entries) {
      e.matches = visibleExternalRows([e], e.box, native);
    }
    const allRows = visibleExternalRows(visibleEntries, view), rows = allRows.slice(0, MAX_VISIBLE_MARKERS);
    visibleCount = allRows.length > rows.length ? rows.length + ' из ' + allRows.length : rows.length;
    visibleArea = visibleEntries.length > 0;
    fullCoverage = coveredExternalBox(view, visibleEntries);
    const ids = new Set(rows.map((p) => p.guid));
    for (const guid of visibleGuids) if (!ids.has(guid)) bus.emit('closeExternalPortal',guid);
    visibleGuids = ids;
    const groups = clusterExternalRows(rows, project), keep = new Set(groups.map((g) => g.key));
    for (const key of drawn.keys()) if (!keep.has(key)) dropMarker(key);
    for (const g of groups) {
      const signature = JSON.stringify(g.rows.map((p) => [p.guid,p.name,p.lat,p.lng]));
      const old = drawn.get(g.key);
      if (old?.signature === signature) {
        if (g.rows.length > 1) {
          old.group.x = g.x; old.group.y = g.y;
          const center = map.unproject([g.x,g.y],map.getZoom());
          if (!old.layer.getLatLng().equals(center)) old.layer.setLatLng(center);
        }
        continue;
      }
      if (old) dropMarker(g.key);
      drawn.set(g.key,{ layer:addMarker(g), signature, group:g });
    }
    if (entries.length) expires = setTimeout(draw, Math.max(0, Math.min(...entries.map((e) => e.until)) - Date.now()));
    paint();
  }

  function scheduleAuto() {
    if (!enabled() || current || !ready()) { cancelAuto(); paint(); return; }
    syncView();
    if (stopped || !nextBox(true)) { cancelAuto(); paint(); return; }
    if (!budget.autoAvailable()) { cancelAuto(); autoMessage = MESSAGES.autoLimit; paint(); return; }
    if (scheduledKey === viewKey && autoTimer) return;
    cancelAuto();
    const wait = waitTime();
    if (wait > 0) autoMessage = 'Следующая сверка через ' + Math.ceil(wait / 1000) + ' с.';
    scheduledKey = viewKey;
    autoTimer = setTimeout(() => {
      const key = scheduledKey;
      autoTimer = null; scheduledKey = null;
      if (key === keyOf(viewport())) compare(true);
    }, Math.max(EXTERNAL_DEBOUNCE_MS, wait));
    paint();
  }

  async function compare(auto) {
    if (!enabled() || current || !ready()) return;
    syncView();
    if (auto && (stopped || !budget.autoAvailable())) { paint(); return; }
    const view = viewport(), key = viewKey, box = nextBox(auto), photoOnly = photosOnly.checked;
    if (!box) { paint(); return; }
    const now = Date.now(), wait = waitTime();
    if (wait > 0) {
      autoMessage = 'Повторите через ' + Math.ceil(wait / 1000) + ' с.';
      if (auto) scheduleAuto();
      paint(); return;
    }
    if (!budget.begin(now, auto)) return;
    cancelAuto(); attempted.add(keyOf(box)); stopped = false; notice = autoMessage = '';
    const request = new AbortController();
    current = request;
    const active = () => current === request && enabled() && photosOnly.checked === photoOnly && keyOf(viewport()) === key;
    const timeout = setTimeout(() => request.abort(), 12000);
    paint();
    try {
      let observed = engine.getData();
      // The public Netgress contract supports independent bbox and detail zoom
      // (as used in area planning). Only request this small visible box; never
      // use the links-only LOD as proof that a portal is absent.
      if (!completeExternalSnapshot(box, observed)) {
        observed = await engine.loadDetail(box, MIN_EXTERNAL_ZOOM, request.signal);
      }
      if (!active()) return;
      request.signal.throwIfAborted();
      if (!completeExternalSnapshot(box, observed)) {
        entries = entries.filter((e) => !overlaps(e.box, box));
        notice = MESSAGES.incomplete; stopped = true; return;
      }
      const response = await lookup(box, { signal: request.signal, photoOnly });
      if (!active()) return;
      request.signal.throwIfAborted();
      if (!completeExternalSnapshot(box, observed)) {
        entries = entries.filter((e) => !overlaps(e.box, box));
        notice = MESSAGES.incomplete; stopped = true; return;
      }
      if (response.status !== 'ready') {
        notice = photoOnly ? MESSAGES.photoOverflow : MESSAGES.overflow; stopped = true; return;
      }
      const matches = missingFromNetgress(response.rows, [...observed.portals, ...(observed.corners || [])], box, observed.bbox);
      if (matches.status !== 'ready') { notice = MESSAGES.overflow; stopped = true; return; }
      // A newer verified box supersedes old missing results in its interior.
      for (const e of entries) e.matches = e.matches.filter((p) =>
        p.lat < box.s || p.lat > box.n || p.lng < box.w || p.lng > box.e);
      entries = [...liveEntries().filter((e) => keyOf(e.box) !== keyOf(box)), {
        box, matches: matches.rows, until: Math.min(Date.now() + EXTERNAL_SNAPSHOT_TTL,
          observed.observedAt + EXTERNAL_SNAPSHOT_TTL),
      }].slice(-MAX_CACHED_AREAS);
    } catch (error) {
      if (active()) {
        preflightCooldown.note(error);
        budget.honorRetryAfter(Date.now(), error?.retryAfterMs);
        notice = MESSAGES.error; stopped = true;
      }
    } finally {
      clearTimeout(timeout);
      if (current === request) {
        current = null; draw(); scheduleAuto();
      }
    }
  }

  toggle.addEventListener('change', () => {
    engine.prefs.set({ externalPortals: toggle.checked });
    clear(); draw(); scheduleAuto();
  });
  photosOnly.addEventListener('change', () => {
    engine.prefs.set({ externalPhotosOnly: photosOnly.checked });
    // Mode switches discard all old results immediately, including pending
    // callbacks. Both modes retain the same existing request budget.
    clear(); draw(); scheduleAuto();
  });
  map.on('movestart zoomstart', () => {
    moving = true; cancelRequest(); paint();
  });
  map.on('moveend zoomend', () => {
    moving = false; syncView(); draw(); scheduleAuto();
  });
  map.on('rotate resize', () => {
    cancelRequest(); syncView(); draw(); scheduleAuto();
  });
  bus.on('drawToolChanged', (active) => {
    if (disposed) return;
    drawing = active === true;
    dotPane.style.display = clusterPane.style.display = drawing ? 'none' : '';
    if (drawing) { cancelRequest(); closeList(); bus.emit('closeExternalPortal'); paint(); }
    else { draw(); scheduleAuto(); }
  });
  bus.on('mapViewportState', (state) => {
    if (disposed) return;
    if (state === 'error') { clear(); return; }
    if (state === 'ready') { if (!moving) draw(); scheduleAuto(); }
    else { cancelAuto(); paint(); }
  });
  const visibility = () => {
    if (document.hidden) { cancelRequest(); paint(); }
    else { draw(); scheduleAuto(); }
  };
  document.addEventListener('visibilitychange', visibility);
  map.on('unload', () => {
    disposed = true; clear(); listModal?.el.remove(); document.removeEventListener('visibilitychange', visibility);
  });
  button.addEventListener('click', () => compare(false));
  draw(); scheduleAuto();
}
