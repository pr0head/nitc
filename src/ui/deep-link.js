import { bus } from '../state/bus.js';

// #p=<id> lets the card loader resolve the location; coordinate links move immediately.
// Portal links are consumed, while #ll= stays in sync with the point's pin.
export function openDeepLink(engine, pin) {
  const h = location.hash;
  const p = /[#&]p=([^,&]+)(?:,(-?[\d.]+),(-?[\d.]+))?(?=&|$)/.exec(h);
  const q = /[#&]ll=(-?[\d.]+),(-?[\d.]+)/.exec(h);
  if (!p && !q) return false;
  if (p) {
    let id;
    try { id = decodeURIComponent(p[1]); } catch { return false; }
    if (!id) return false;
    if (p[2] === undefined) {
      history.replaceState(history.state, '', location.pathname + location.search);
      bus.emit('openPortal', { portal: { id } });
      return true;
    }
    const lat = +p[2], lng = +p[3];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    history.replaceState(history.state, '', location.pathname + location.search);
    engine.map.setView([lat, lng], Math.max(engine.map.getZoom(), 17));
    bus.emit('openPortal', { portal: { id, lat, lng, name: '' } });
    return true;
  }
  const lat = +q[1], lng = +q[2];
  if (!(Math.abs(lat) <= 85) || !(Math.abs(lng) <= 180)) {
    history.replaceState(history.state, '', location.pathname + location.search);
    return false;
  }
  const z = /[#&]z=(\d{1,2})(?![\d.])/.exec(h);
  const zoom = z ? Math.min(Math.max(+z[1], 3), 21) : engine.map.getZoom();
  engine.map.setView([lat, lng], zoom);
  pin.show(lat, lng);
  return true;
}

export function focusResolvedPortal(map, requested, detail) {
  if (Number.isFinite(requested.lat) && Number.isFinite(requested.lng)) return false;
  if (!Number.isFinite(detail?.lat) || !Number.isFinite(detail?.lng)
    || Math.abs(detail.lat) > 90 || Math.abs(detail.lng) > 180) return false;
  map.setView([detail.lat, detail.lng], Math.max(map.getZoom(), 17));
  return true;
}
