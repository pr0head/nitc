// The link plan (link-plan.js) on the map: an arrow on every link and the numbers of
// the steps. And the words for its lengths and mods.
import L from 'leaflet';
import { GAME } from '../config.js';
import { geodesicPath, midpoint } from '../map/geo.js';
import { rangeMods } from '../state/mods.js';
import { orderSteps } from './draw-linkorder.js';
import { me } from '../state/me.js';
import { plural } from './plan-format.js';
import { planLinks } from './link-plan.js';
import { lostIn } from './plan-steps.js';
export { pathText as fmtLen } from './plan-steps.js';

// a plan with its order, as the area planner shows it before it is taken
export function linkPlan(model, data) {
  const r = planLinks(model, data, { faction: me.agent?.faction });
  r.order = orderSteps(r, data);
  return r;
}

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
// a link between two anchors that could be thrown the other way: its target
// has room for one more outgoing (turning a vertex's link onto an anchor
// would only swap which one walks)
export const canTurn = (e) => !!(e.from.anchor && e.to.anchor && e.to.out < GAME.outLinks);
// something in the step can't be done or comes to nothing. now: planSteps()
export const troubled = (now, st) => !st.done && (!!st.bad || lostIn(now, st) > 0 || now.total.bad.some((b) => b.step === st));
// the numbers of the steps by their portals, none for the finished ones; the portal the
// player comes back to has them all
export function planNumbers(now, into, pane) {
  const at = new Map();
  for (const st of now.steps) if (!st.done) at.set(st.portal.key, [...(at.get(st.portal.key) ?? []), st]);
  for (const [{ portal }, list] of [...at.values()].map((l) => [l[0], l])) {
    L.marker([portal.lat, portal.lng], {
      interactive: false, keyboard: false, pane,
      icon: L.divIcon({ className: 'lp-num' + (list.some((st) => troubled(now, st)) ? ' bad' : ''), iconSize: [0, 0], html: `<b>${list.map((st) => st.n).join(', ')}</b>` }),
    }).addTo(into);
  }
}
// an arrow on every link just past the portal it is thrown from (clear of the
// vertex handle), pointing the way it goes: standing at a portal, its own
// links show what to throw from there; an anchor's incoming links leave it
// bare. A link too short on screen for that gets the arrow midway. A tap
// on an arrow turns its link (onFlip); a pinned one has a red outline.
// An arrow keeps its angle on the map, not on the screen: a turn of the map
// turns every arrow with one CSS variable on its container (--map-bearing),
// in the same frame, without drawing them again.
const HEAD_PX = 30;
const following = new WeakSet();
function followBearing(map) {
  if (following.has(map)) return;
  following.add(map);
  const set = () => map.getContainer().style.setProperty('--map-bearing', (map.getBearing?.() || 0) + 'deg');
  map.on('rotate', set);
  set();
}
export function planArrows(r, map, into, pane, onFlip) {
  followBearing(map);
  const bearing = map.getBearing?.() || 0;
  for (const e of r.links) {
    const a = map.latLngToContainerPoint([e.from.lat, e.from.lng]), b = map.latLngToContainerPoint([e.to.lat, e.to.lng]);
    const d = a.distanceTo(b);
    if (d < 24) continue; // too short on screen to carry an arrow
    // HEAD_PX along the drawn geodesic (not its tangent: a long link curves
    // away from a straight line on screen), pointing the way it runs there
    const pts = geodesicPath([[e.from.lat, e.from.lng], [e.to.lat, e.to.lng]]).map((q) => map.latLngToContainerPoint(q));
    const want = d >= HEAD_PX * 2.5 ? HEAD_PX : null;
    let at = midpoint([e.from.lat, e.from.lng], [e.to.lat, e.to.lng]);
    let dir = b.subtract(a);
    if (want) {
      let walked = 0;
      for (let k = 1; k < pts.length; k++) {
        const seg = pts[k].subtract(pts[k - 1]), sl = Math.hypot(seg.x, seg.y);
        if (!sl) continue;
        dir = seg;
        if (walked + sl >= want) {
          at = map.containerPointToLatLng(pts[k - 1].add(seg.multiplyBy((want - walked) / sl)));
          break;
        }
        walked += sl;
      }
    } else {

      // midway: the way the curve runs at its middle
      const m = map.latLngToContainerPoint(at);
      const k = pts.findIndex((q) => q.distanceTo(a) >= m.distanceTo(a));
      if (k > 0) dir = pts[k].subtract(pts[k - 1]);
    }
    const deg = (Math.atan2(dir.y, dir.x) * 180) / Math.PI - bearing; // on the map, unturned
    const stroke = e.pin ? 'stroke="#ff2d2d" stroke-width="2.5"' : 'stroke="#000" stroke-width="1.5"';
    L.marker(at, {
      interactive: !!onFlip, keyboard: false, pane, bubblingMouseEvents: false,

      // a finger-sized target around the small arrow
      icon: L.divIcon({ className: 'lp-arrow', iconSize: [32, 32],
        html: `<svg width="16" height="16" viewBox="0 0 16 16" style="transform:rotate(calc(${deg.toFixed(2)}deg + var(--map-bearing)))"><path d="M3 2l11 6-11 6z" fill="#ffe14a" ${stroke} stroke-linejoin="round"/></svg>` }),
    }).on('click', (ev) => { L.DomEvent.stop(ev); onFlip?.(e); }).addTo(into);
  }
}
