// Общий блок навигации Leaflet: геопозиция, масштаб и компас. Угол хранит карта;
// стрелка компаса обновляется по событию rotate, а не только при вводе с кнопки.
import L from 'leaflet';
import { mountLocate } from './locate.js';

const ring = '<svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" opacity=".35"/><g class="nitc-needle"><path d="M12 3.5l4 9-4-1.6-4 1.6Z" fill="#ff655e"/><path d="M12 20.5l-4-9 4 1.6 4-1.6Z" fill="currentColor"/></g></svg>';

export function mountNavigation(engine, locateOptions) {
  const { map } = engine;
  const ctl = L.control({ position: 'bottomright' });
  const bar = document.createElement('div');
  bar.className = 'nitc-nav';
  bar.setAttribute('role','group');
  bar.setAttribute('aria-label','Управление картой');
  ctl.onAdd = () => bar;
  L.DomEvent.disableClickPropagation(bar);
  L.DomEvent.disableScrollPropagation(bar);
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
  const zoomState = () => {
    plus.disabled = map.getZoom() >= map.getMaxZoom();
    minus.disabled = map.getZoom() <= map.getMinZoom();
  };
  map.on('zoomend zoomlevelschange', zoomState);
  zoomState();
  const north = button('Север сверху. Потяни компас влево или вправо, чтобы повернуть карту', ring, () => map.setBearing(0));
  north.className = 'nitc-compass';
  north.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight');
  north.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    map.setBearing(map.getBearing() + (e.key === 'ArrowLeft' ? -15 : 15));
  });
  // Отличаем обычный клик (сброс на север) от перетаскивания компаса.
  let drag = null;
  let suppressClick = false;
  north.addEventListener('pointerdown', (e) => {
    suppressClick = false;
    if (e.button !== 0 || !e.isPrimary) return;
    drag = { id:e.pointerId, bearing:map.getBearing(), x:e.clientX };
    north.setPointerCapture(e.pointerId);
  });
  north.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx=e.clientX-drag.x;
    if (!suppressClick && Math.abs(dx)<4) return;
    suppressClick = true;
    map.setBearing(drag.bearing + dx * 1.5);
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    north.addEventListener(event, (e) => { if (drag?.id === e.pointerId) drag = null; });
  }
  north.addEventListener('click', (e) => {
    if (suppressClick && e.detail) e.stopImmediatePropagation();
    suppressClick = false;
  }, true);
  const needle = north.querySelector('.nitc-needle');
  const update = () => needle.setAttribute('transform','rotate(' + map.getBearing() + ' 12 12)');
  map.on('rotate', update);
  update();
}
