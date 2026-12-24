// Replays a saved plan against the live map and defers unsafe throws.
import { areaRestrictions } from './area-rules.js';
import { linkWorld } from './link-world.js';
import { arcsCross, distanceM, greatArc } from '../map/geo.js';
import { closedFields, latLng as ll, validPoint } from '../game/link-rules.js';

const inBox = (p, b) => validPoint(p) && b && p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e;

// Keep completed links in the simulation. Prefer the original order when
// moving a throw earlier would not save another source from being covered.
// under: portals the links in done have covered, whatever the map shows yet.
export function remainingRoute(plan, done, data, outLimit, blocked = new Set(), under = []) {
  const pending = plan.links.filter((e) => !done.has(e.id)), accepted = [], steps = [], deferred = [];
  const partial = !data.bbox || data.portalsOmitted || data.lod?.has_portals === false || data.lod?.min_link_length_m ||
    data.truncated?.links || data.truncated?.fields || data.truncated?.portals;
  const allowed = areaRestrictions(data, outLimit);
  const { fields, initial, covered } = linkWorld(plan, data);
  for (const key of under) covered.add(key);
  const added = new Set([...initial, ...done]);
  const byLink = new Map();
  const rank = new Map(plan.order.steps.flatMap((s) => s.links.map((e, i) => [e.id, [s.n, i]])));
  for (const f of fields) for (const id of f.edges) {
    if (!byLink.has(id)) byLink.set(id, []);
    byLink.get(id).push(f);
  }
  const geometry = new Map(pending.map((e) => [e.id, greatArc(ll(e.from), ll(e.to))]));
  let prev = null;
  while (pending.length) {
    const candidates = [];
    for (const e of pending) {
      if (partial || !inBox(e.from, data.bbox) || !inBox(e.to, data.bbox) || blocked.has(e.id)
        || covered.has(e.from.key) || !allowed([...accepted, e])
        || accepted.some((x) => arcsCross(geometry.get(x.id), geometry.get(e.id)))) continue;
      const closing = (byLink.get(e.id) || []).filter((f) => f.edges.every((id) => id === e.id || added.has(id)));
      if (closedFields(e, closing).lost.length) continue;
      const cut = new Set(closing.flatMap((f) => f.over.map((p) => p.key)));
      const loss = pending.filter((q) => q !== e && !covered.has(q.from.key) && cut.has(q.from.key)).length;
      const walk = prev ? distanceM(ll(prev), ll(e.from)) : 0;
      candidates.push({ e, closing, cut, loss, walk });
    }
    candidates.sort((a, b) => a.loss - b.loss || (rank.get(a.e.id)?.[0] ?? 0) - (rank.get(b.e.id)?.[0] ?? 0) || (rank.get(a.e.id)?.[1] ?? 0) - (rank.get(b.e.id)?.[1] ?? 0) || a.walk - b.walk);
    const pick = candidates[0];
    if (!pick) break;
    const { e, closing, cut } = pick;
    pending.splice(pending.indexOf(e), 1);
    added.add(e.id); accepted.push(e);
    for (const k of cut) covered.add(k);
    if (steps.at(-1)?.portal.key === e.from.key) {
      steps.at(-1).links.push(e); steps.at(-1).fields.push(...closing);
    } else steps.push({ n: steps.length + 1, portal: e.from, links: [e], fields: closing, dist: pick.walk, bad: null });
    prev = e.from;
  }
  for (const e of pending) {
    const reason = partial || !inBox(e.from, data.bbox) || !inBox(e.to, data.bbox) ? 'snapshot' :
      blocked.has(e.id) ? 'crossed' : covered.has(e.from.key) ? 'covered' : 'unsafe';
    deferred.push({ e, reason });
  }
  return { steps, deferred };
}
