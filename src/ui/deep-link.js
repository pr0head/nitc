import { bus } from '../state/bus.js';
import { portalZoom } from '../map/portal-zoom.js';

export function portalHash(id) {
  return `#p=${encodeURIComponent(id)}`;
}

function decode(value) {
  try { return decodeURIComponent(value); } catch { return ''; }
}

// The current address with another hash. Built from the full href: a path
// with a doubled slash (//nitc/) would read as another host and throw.
function withHash(h) {
  const u = new URL(location.href);
  u.hash = h;
  return u.href;
}

// A doubled slash in the path (a hand-made bookmark) is folded back once at
// start, so the address and the links shared from it stay clean.
export function tidyPath() {
  const path = location.pathname.replace(/\/{2,}/g, '/');
  if (path !== location.pathname) history.replaceState(history.state, '', path + location.search + location.hash);
}

function clearHash() {
  history.replaceState(history.state, '', withHash(''));
}

// The address carries the open portal card (p=) and the dropped point
// (ll=…&z=…) side by side; each owner rewrites only its own part. An address
// written here is tagged in its history entry: Back to such an entry is
// history, not a new link (ownHash), and the owners put the address back in
// step instead. A link pasted into the tab makes a fresh, untagged entry, so
// it opens even when the same address was there before.
const PARTS = { p: /[#&](p=[^&]*)/, ll: /[#&](ll=[^&]*(?:&z=[^&]*)?)/ };
export function hashWith(key, value) {
  const h = location.hash;
  const s = Object.keys(PARTS).map((k) => (k === key ? value : PARTS[k].exec(h)?.[1])).filter(Boolean).join('&');
  return s ? '#' + s : '';
}
export function setHash(h) {
  history.replaceState({ ...history.state, nitcHash: h }, '', withHash(h));
}
export const ownHash = (h) => history.state?.nitcHash === h;

// #p=<id> opens a portal after the card loader resolves its coordinates.
// The older #p=<id>,<lat>,<lng> format moves the map immediately.
// #agent=<nickname> opens an agent card without moving the map.
// #ll=<lat>,<lng>[&z=<zoom>] centres on a point and drops a pin; without z
// the current zoom is kept. The link itself is consumed: the open card puts
// #p= back while it stays open (a reload brings it back), a point keeps #ll=
// in step through its pin. An address with both opens both.
// still: the map stays where it is, whatever they open
export function openDeepLink(engine, pin, { still = false } = {}) {
  const h = location.hash;
  const agent = /^#agent=(.*)$/.exec(h);
  if (agent) {
    if (agent[1].includes('&')) return false;
    const nick = decode(agent[1]);
    if (!nick.trim() || nick === '.' || nick === '..' || !/^[^/\\\x00-\x1f\x7f]{1,80}$/u.test(nick)) return false;
    clearHash();
    bus.emit('openAgent', { nick });
    return true;
  }
  const p = /[#&]p=([^,&]+)(?:,(-?[\d.]+),(-?[\d.]+))?(?=&|$)/.exec(h);
  const q = /[#&]ll=(-?[\d.]+),(-?[\d.]+)/.exec(h);
  if (!p && !q) return false;
  if (p) {
    const id = decode(p[1]);
    if (!id) return false;
    if (q && Math.abs(+q[1]) <= 85 && Math.abs(+q[2]) <= 180) {
      setHash(hashWith('p', null)); // the point keeps its #ll=
      pin.show(+q[1], +q[2]);
    } else clearHash();
    if (p[2] === undefined) {
      bus.emit('openPortal', { portal: still ? { id, still } : { id } });
      return true;
    }
    const lat = +p[2], lng = +p[3];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    engine.map.setView([lat, lng], portalZoom(engine.map, { lat, lng }));
    bus.emit('openPortal', { portal: { id, lat, lng, name: '' } });
    return true;
  }
  const lat = +q[1], lng = +q[2];
  if (!(Math.abs(lat) <= 85) || !(Math.abs(lng) <= 180)) {
    clearHash();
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
  if (!requested.still) map.setView([detail.lat, detail.lng], portalZoom(map, detail));
  return true;
}
