// What the player changes in the steps of the plan on «Земля» and «Линковка». Each
// → {shapes, route}, what to keep in the plan; nothing given is changed itself, so
// what the plan had before is the way back. No DOM here.
import { coordKey } from '../game/link-rules.js';
import { eachSide } from './plan-format.js';
import { changeRoute, openRoute, pinOrder, thingKey } from './plan-route.js';
import { planSteps } from './plan-steps.js';

const spotOf = ({ id, name, lat, lng, outside }) => (outside ? { id, name, lat, lng } : { lat, lng });
// input: what planSteps() took. The order written is the very one its price was
// counted by; a stop done has its place from its mark
export const keepOrder = ({ shapes, route = null }, steps) => {
  const next = pinOrder(shapes, route, steps.filter((s) => !(s.stop && s.done)).map((s) => ({ p: spotOf(s.portal), to: s.links.map((e) => spotOf(e.to)) })));
  // the list says where to begin and to finish
  return { ...next, route: changeRoute(next.route, (open) => { open.start = null; open.end = null; }) };
};
// back to the order the app chooses
export const dropOrder = ({ shapes, route = null }) => pinOrder(shapes, route, null);

// the links left out, the rest thrown in the order there is
export function skipLinks(input, now, ids) {
  const gone = new Set(ids), steps = now.steps.map((s) => ({ ...s, links: s.links.filter((e) => !gone.has(e.id)) }))
    .filter((s) => s.stop || s.links.length);
  const { shapes, route } = keepOrder(input, steps);
  return { shapes, route: changeRoute(route, (open, note) => {
    for (const e of now.plan.links) if (gone.has(e.id)) open.skip.add(thingKey([e.a, e.b].map((p) => note(spotOf(p)))));
  }) };
}
export const returnLinks = ({ shapes, route = null }, ids) => ({ shapes, route: changeRoute(route, (open) => { for (const id of ids) open.skip.delete(id); }) });

// Directions of the links pinned: of(id, first portal's key, second's) → 1 from the
// first, 0 from the second, null: the app's choice, undefined: as it is
function direct(shapes, of) {
  const rows = new Map();
  eachSide(shapes, (id, s, i) => {
    const n = s.latLngs.length, value = of(id, s.latLngs[i], s.latLngs[(i + 1) % n], s.nitc?.dir?.[i] ?? null);
    if (value === undefined) return;
    if (!rows.has(s)) rows.set(s, Array.from({ length: s.type === 'polygon' ? n : n - 1 }, (_, k) => s.nitc?.dir?.[k] ?? null));
    rows.get(s)[i] = value;
  });
  return shapes.map((s) => {
    if (!rows.has(s)) return s;
    const { nitc: was, ...rest } = s, { dir: _, ...nitc } = was || {}, dir = rows.get(s);
    if (dir.some((d) => d != null)) nitc.dir = dir;
    return { ...rest, ...(Object.keys(nitc).length ? { nitc } : {}) };
  });
}
const at = (p, q) => coordKey(p) === coordKey(q);
// link e thrown from its other end, pinned so on every shape that has it
export const turnLink = ({ shapes, route = null }, e) => ({ route, shapes: direct(shapes, (id, a) => (id === e.id ? (at(a, e.to) ? 1 : 0) : undefined)) });
export const dropArrows = ({ shapes, route = null }) => ({ route, shapes: direct(shapes, () => null) });

// The portal takes links ('in'), throws them ('out') or as the app chooses (null).
// Said now, it is stronger than the arrows turned before → {…, arrows: how many of them are gone}
export function setRole({ shapes, route = null }, portal, role) {
  const gone = new Set();
  const next = direct(shapes, (id, a, b, was) => { if (was == null || ![a, b].some((p) => at(p, portal))) return undefined; gone.add(id); return null; });
  return { shapes: next, arrows: gone.size, route: changeRoute(route, (open, note) => {
    const key = note(spotOf(portal));
    if (role) open.roles.set(key, role); else open.roles.delete(key);
  }) };
}

// What to do about the hurdles: portal of theirs to take down (a virus on one's own),
// null: somebody else does it, undefined: as the app advises, one's own stays. Of
// several only those that have the portal are told
export function setRaze({ shapes, route = null }, hurdles, portal) {
  return { shapes, route: changeRoute(route, (open, note) => {
    for (const h of hurdles) {
      if (portal && !h.ends.some((p) => p.key === portal.key)) continue;
      open.raze.delete(h.id);
      if (portal !== undefined) open.raze.set(h.id, { ends: h.ends.map(note), portal: portal && note(portal) });
    }
  }) };
}

// Where to begin (which: 'start') or to finish ('end'); null: as the app chooses. Of one
// portal for both the beginning stays
export function setEdge({ shapes, route = null }, which, portal) {
  return { shapes, route: changeRoute(route, (open, note) => {
    open[which] = portal ? note(spotOf(portal)) : null;
    if (open.start && open.start === open.end) open.end = null;
  }) };
}

// What the change gives or takes, in fields; null: whose the agent is isn't known. The
// plan may come to nothing now for a link of the player's own that stands in its way: both
// sides are counted as if such were gone, or leaving links out would seem to cost nothing
// of: 'fields', the drawn ones, or 'real', all that close
export function priceOf(input, now, change, of = 'fields') {
  if (!now.faction) return null;
  const own = now.hurdles.filter((h) => h.mine && h.said === undefined), next = { ...input, ...change };
  const fields = (it) => planSteps(own.length ? { ...it, ...setRaze(it, own, null) } : it).total[of];
  return fields(next) - (own.length ? fields(input) : now.total[of]);
}
export const rolesOf = (route) => openRoute(route).roles;
export const edgesOf = (route) => { const { start, end } = openRoute(route); return { start, end }; };
