// Общий блок навигации Leaflet: геопозиция, масштаб и компас. Угол хранит карта;
// стрелка компаса обновляется по событию rotate, а не только при вводе с кнопки.
import L from 'leaflet';
import { prefs } from '../state/prefs.js';
import { mountLocate } from './locate.js';

const ring = '<svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" opacity=".35"/><g class="nitc-needle"><path d="M12 3.5l4 9-4-1.6-4 1.6Z" fill="#ff655e"/><path d="M12 20.5l-4-9 4 1.6 4-1.6Z" fill="currentColor"/></g></svg>';

const lockBadge = '<svg class="nitc-compass-lock" width="12" height="12" viewBox="0 0 16 16" hidden aria-hidden="true"><rect x="4" y="7" width="8" height="6" rx="1" fill="currentColor"/><path d="M6 7V5a2 2 0 1 1 4 0v2" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const HOLD_MS = 500;
const MOVE_MOUSE_PX = 4;
const MOVE_TOUCH_PX = 10;

export function mountNavigation(engine, locateOptions, mapStatus) {
  const { map } = engine;
  const ctl = L.control({ position: 'bottomright' });
  // the plate and the map status panel that opens from its zoom chip
  const wrap = document.createElement('div');
  wrap.className = 'nitc-nav-wrap';
  const bar = document.createElement('div');
  bar.className = 'nitc-nav';
  bar.setAttribute('role','group');
  bar.setAttribute('aria-label','Управление картой');
  wrap.append(bar);
  ctl.onAdd = () => wrap;
  L.DomEvent.disableClickPropagation(wrap);
  L.DomEvent.disableScrollPropagation(wrap);
  ctl.addTo(map);
  function button(title, icon, change) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = title;
    btn.setAttribute('aria-label',title);
    btn.innerHTML = icon;
    btn.addEventListener('click',change);
    bar.append(btn);
    return btn;
  }
  mountLocate(engine, bar, locateOptions);
  const plus = button('Приблизить','+', (e) => map.zoomIn(map.options.zoomDelta * (e.shiftKey ? 3 : 1)));
  const minus = button('Отдалить','−', (e) => map.zoomOut(map.options.zoomDelta * (e.shiftKey ? 3 : 1)));
  for (const b of [plus, minus]) b.className = 'nitc-zoom';
  const zoomState = () => {
    plus.disabled = map.getZoom() >= map.getMaxZoom();
    minus.disabled = map.getZoom() <= map.getMinZoom();
  };
  map.on('zoomend zoomlevelschange', zoomState);
  zoomState();
  const north = button('Север сверху', ring + lockBadge, () => map.setBearing(0));
  north.className = 'nitc-compass';
  const badge = north.querySelector('.nitc-compass-lock');
  const status = document.createElement('span');
  status.className = 'nitc-compass-status';
  status.setAttribute('role', 'status');
  bar.append(status);

  let locked = false;
  let touchWasEnabled = false;
  let shiftWasEnabled = false;
  function showLockState() {
    const state = locked ? 'Поворот заблокирован' : 'Поворот разрешён';
    const action = locked ? 'разблокировать поворот' : 'зафиксировать угол';
    north.title = 'Север сверху. Удержание или L: ' + action;
    north.setAttribute('aria-description', state + '. Удержание или L: ' + action);
    north.setAttribute('aria-keyshortcuts', locked ? 'L' : 'L ArrowLeft ArrowRight');
    north.classList.toggle('is-locked', locked);
    badge.toggleAttribute('hidden', !locked);
  }
  function setLocked(value) {
    locked = value;
    if (locked) {
      touchWasEnabled = Boolean(map.touchRotate?.enabled());
      shiftWasEnabled = Boolean(map.shiftKeyRotate?.enabled());
      map.touchRotate?.disable();
      map.shiftKeyRotate?.disable();
      if (map.touchGestures) map.touchGestures._rotating = false;
      if (shiftWasEnabled && map.options.scrollWheelZoom) map.scrollWheelZoom.enable();
    } else {
      if (touchWasEnabled) map.touchRotate.enable();
      if (shiftWasEnabled) {
        const wheelWasEnabled = map.scrollWheelZoom.enabled();
        if (wheelWasEnabled) map.scrollWheelZoom.disable();
        map.shiftKeyRotate.enable();
        if (wheelWasEnabled) map.scrollWheelZoom.enable();
      }
    }
    showLockState();
  }
  function toggleLock() {
    setLocked(!locked);
    prefs.set({ rotationLocked: locked });
    status.textContent = locked ? 'Поворот заблокирован' : 'Поворот разрешён';
  }
  if (prefs.rotationLocked) map.setBearing(0);
  setLocked(prefs.rotationLocked);

  north.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    if (e.code === 'KeyL' || e.key.toLowerCase() === 'l') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) toggleLock();
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    if (!locked) map.setBearing(map.getBearing() + (e.key === 'ArrowLeft' ? -15 : 15));
  });

  // Нажатие сбрасывает угол, удержание фиксирует его, а движение оставляет перетаскивание.
  let press = null;
  let suppressClick = false;
  function stopHold() {
    if (press) clearTimeout(press.timer);
  }
  north.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary || press) return;
    suppressClick = false;
    press = {
      id: e.pointerId, bearing: map.getBearing(), x: e.clientX, y: e.clientY,
      threshold: e.pointerType === 'touch' ? MOVE_TOUCH_PX : MOVE_MOUSE_PX,
    };
    north.setPointerCapture(e.pointerId);
    press.timer = setTimeout(() => {
      press.held = true;
      suppressClick = true;
      toggleLock();
    }, HOLD_MS);
  });
  north.addEventListener('pointermove', (e) => {
    if (!press || press.id !== e.pointerId || press.held) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (!suppressClick && Math.hypot(dx, dy) < press.threshold) return;
    stopHold();
    suppressClick = true;
    if (!locked) map.setBearing(press.bearing + dx * 1.5);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    north.addEventListener(event, (e) => {
      if (press?.id !== e.pointerId) return;
      stopHold();
      press = null;
    });
  }
  north.addEventListener('contextmenu', (e) => e.preventDefault());
  north.addEventListener('click', (e) => {
    if (suppressClick && (e.detail || e.pointerType)) e.stopImmediatePropagation();
    suppressClick = false;
  }, true);
  map.once('unload', stopHold);
  const needle = north.querySelector('.nitc-needle');
  const update = () => needle.setAttribute('transform','rotate(' + map.getBearing() + ' 12 12)');
  map.on('rotate', update);
  update();
  mapStatus?.mount(map, bar, wrap);
}
