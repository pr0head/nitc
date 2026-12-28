// The link plan (link-plan.js) on the map: an arrow on every link and the numbers of
// the steps. And the words for its lengths and mods.
import { geodesicPath, midpoint } from '../map/geo.js';
import { rangeMods } from '../state/mods.js';
import { plural } from './plan-format.js';
import { lostIn } from './plan-steps.js';
export { pathText as fmtLen } from './plan-steps.js';

const RAR = { common: 'Common', rare: 'Rare', very_rare: 'VR' };

// mods as text: "2× Rare Link Amp + VR Link Amp"
export function ampsText(amps) {

  // the rarity only where one name comes in several
  const all = rangeMods();
  const groups = [];
  for (const m of amps) {
    const g = groups.find((x) => x.m.kind === m.kind);
    if (g) g.n++; else groups.push({ m, n: 1 });
  }
  return groups.map(({ m, n }) => {
    const r = RAR[m.rarity];
    const name = r && all.some((x) => x.name === m.name && x.rarity !== m.rarity) ? `${r} ${m.name}` : m.name;
    return (n > 1 ? `${n}× ` : '') + name;
  }).join(' + ');
}
export const wayText = (w) => `${plural(w.agents, 'агент', 'агента', 'агентов')} + ` + (w.amps ? ampsText(w.amps) : `усиление ×${w.boost.toFixed(1)}`);
// something in the step can't be done or comes to nothing. now: planSteps()
export const troubled = (now, st) => !st.done && (!!st.bad || lostIn(now, st) > 0 || now.total.bad.some((b) => b.step === st));
// the numbers of the steps by their portals (map-pins.js), none for the finished ones; the portal the
// player comes back to has the first of them, or from the step `here` on, if that is farther
const NUMBERS = 3;
export function numbersText(list, here = null) {
  const k = list.length > NUMBERS ? list.indexOf(here) : 0, from = k < NUMBERS ? 0 : Math.min(k, list.length - NUMBERS);
  return (from ? '…' : '') + list.slice(from, from + NUMBERS).join(', ') + (from + NUMBERS < list.length ? '…' : '');
}
export function numberPins(now, here = null) {
  const at = new Map();
  for (const st of now.steps) if (!st.done) at.set(st.portal.key, [...(at.get(st.portal.key) ?? []), st]);
  return [...at].map(([id, list]) => ({ id, at: [list[0].portal.lat, list[0].portal.lng],
    cls: 'lp-num' + (list.some((st) => troubled(now, st)) ? ' bad' : ''), html: `<b>${numbersText(list.map((st) => st.n), here?.n)}</b>` }));
}
// an arrow on every link past the portal it is thrown from (clear of the
// vertex handle), pointing the way it goes: standing at a portal, its own
// links show what to throw from there; an anchor's incoming links leave it
// bare. Where many links leave a portal side by side their arrows stand farther out, where the links
// have parted enough for a finger, and those of links that hardly part one behind another. A link too
// short on screen for that gets the arrow midway. A tap
// on an arrow turns its link; a pinned one has a red outline.
// An arrow keeps its angle on the map, not on the screen: a turn of the map
// turns every arrow with one CSS variable on its container (--map-bearing),
// in the same frame, without drawing them again.
const HEAD_PX = 30, APART_PX = 34, NEXT_PX = 12, FAR_PX = 260; // FAR: as far out as it is looked for with the portal
const following = new WeakSet();
function followBearing(map) {
  if (following.has(map)) return;
  following.add(map);
  const set = () => map.getContainer().style.setProperty('--map-bearing', map.getBearing() + 'deg');
  map.on('rotate', set);
  if (map.getBearing?.()) set();
}
// how far from its portal each arrow is, in px: links: [{id, from: the portal's key, angle, d: how long
// it is, spot(px): the point so far along it}] → id → px, null: midway
export function arrowPlaces(links) {
  const out = new Map(), cells = new Map(), byPortal = new Map(), wants = new Map();
  const cell = (x, y) => Math.floor(x / APART_PX) + ' ' + Math.floor(y / APART_PX);
  const put = (p) => { const k = cell(p.x, p.y); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p); };
  // to the nearest arrow there is, if it is nearer than APART_PX
  const room = (p) => {
    let least = APART_PX;
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const q of cells.get(cell(p.x + i * APART_PX, p.y + k * APART_PX)) ?? []) least = Math.min(least, Math.hypot(p.x - q.x, p.y - q.y));
    return least;
  };
  for (const e of links) {
    if (e.d < HEAD_PX * 2.5) { out.set(e.id, null); put(e.spot(e.d / 2)); continue; }
    if (!byPortal.has(e.from)) byPortal.set(e.from, []);
    byPortal.get(e.from).push(e);
  }
  for (const list of byPortal.values()) {
    list.sort((x, y) => x.angle - y.angle || (x.id < y.id ? -1 : 1));
    list.forEach((e, i) => {
      const gap = (q) => { const g = Math.abs(q.angle - e.angle) % (2 * Math.PI); return Math.min(g, 2 * Math.PI - g); };
      const near = list.length < 2 ? Math.PI : Math.min(gap(list[(i + 1) % list.length]), gap(list[(i + list.length - 1) % list.length]));
      // not past the middle: there it would seem to be of the other portal
      const most = Math.min(FAR_PX, e.d / 2), want = APART_PX / (2 * Math.sin(Math.max(near, 1e-3) / 2));
      wants.set(e, { most, want: Math.max(HEAD_PX, Math.min(most, want)) });
    });
  }
  // those with the least choice first
  const order = [...byPortal.values()].flat().sort((x, y) => wants.get(x).most - wants.get(y).most || x.angle - y.angle || (x.id < y.id ? -1 : 1));
  for (const e of order) {
    const { most, want } = wants.get(e);
    let best = want, widest = -1;
    for (let k = 0; widest < APART_PX && (want + k * NEXT_PX <= most || want - k * NEXT_PX >= HEAD_PX); k++) {
      for (const at of k ? [want + k * NEXT_PX, want - k * NEXT_PX] : [want]) {
        if (at > most || at < HEAD_PX) continue;
        const free = room(e.spot(at));
        if (free > widest) { widest = free; best = at; }
      }
    }
    out.set(e.id, best);
    put(e.spot(best));
  }
  return out;
}
export function arrowPins(r, map) {
  followBearing(map);
  const bearing = map.getBearing?.() || 0, pins = [], shown = [];
  for (const e of r.links) {
    const a = map.latLngToContainerPoint([e.from.lat, e.from.lng]), b = map.latLngToContainerPoint([e.to.lat, e.to.lng]);
    const d = a.distanceTo(b);
    if (d < 24) continue; // too short on screen to carry an arrow
    // along the drawn geodesic (not its tangent: a long link curves
    // away from a straight line on screen), pointing the way it runs there
    const pts = geodesicPath([[e.from.lat, e.from.lng], [e.to.lat, e.to.lng]]).map((q) => map.latLngToContainerPoint(q));
    const along = (want) => {
      let walked = 0, at = b, dir = b.subtract(a);
      for (let k = 1; k < pts.length; k++) {
        const seg = pts[k].subtract(pts[k - 1]), sl = Math.hypot(seg.x, seg.y);
        if (!sl) continue;
        dir = seg;
        if (walked + sl >= want) { at = pts[k - 1].add(seg.multiplyBy((want - walked) / sl)); break; }
        walked += sl;
      }
      return { at, dir };
    };
    const { dir } = along(HEAD_PX);
    // the angle on the map: a turn of it leaves the arrows where they are
    shown.push({ e, id: e.id, from: e.from.key, angle: Math.atan2(dir.y, dir.x) - bearing * Math.PI / 180, d, a, b, pts, along, spot: (px) => along(px).at });
  }
  const places = arrowPlaces(shown);
  for (const { e, a, b, pts, along } of shown) {
    const want = places.get(e.id);
    let at = midpoint([e.from.lat, e.from.lng], [e.to.lat, e.to.lng]);
    let dir = b.subtract(a);
    if (want != null) {
      const spot = along(want);
      at = map.containerPointToLatLng(spot.at);
      dir = spot.dir;
    } else {
      // midway: the way the curve runs at its middle
      const m = map.latLngToContainerPoint(at);
      const k = pts.findIndex((q) => q.distanceTo(a) >= m.distanceTo(a));
      if (k > 0) dir = pts[k].subtract(pts[k - 1]);
    }
    const deg = (Math.atan2(dir.y, dir.x) * 180) / Math.PI - bearing; // on the map, unturned; whole, to be the same at the next zoom
    const stroke = e.pin ? 'stroke="#ff2d2d" stroke-width="2.5"' : 'stroke="#000" stroke-width="1.5"';
    pins.push({ id: e.id, at, cls: 'lp-arrow',
      html: `<svg width="16" height="16" viewBox="0 0 16 16" style="transform:rotate(calc(${deg.toFixed(0)}deg + var(--map-bearing, 0deg)))"><path d="M3 2l11 6-11 6z" fill="#ffe14a" ${stroke} stroke-linejoin="round"/></svg>` });
  }
  return pins;
}
