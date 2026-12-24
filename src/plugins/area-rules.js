// Checks proposed throws against the loaded links, fields and outgoing slots.
import { arcsCross, greatArc } from '../map/geo.js';
import { BASE_OUTGOING_LIMIT, coordKey, fieldTest, latLng, linkKey, outgoingLinks, validPoint } from '../game/link-rules.js';

export function reusableAreaEdges(data, faction) {
  const edges = new Set();
  const add = (a, b, team) => {
    if (validPoint(a) && validPoint(b) && (faction ? team === faction : !team)) edges.add(linkKey(a, b));
  };
  for (const l of data.links || []) add(l.a, l.b, l.faction);
  for (const f of data.fields || []) if (f.v?.length === 3) {
    f.v.forEach((v, i) => add(v, f.v[(i + 1) % 3], f.faction));
  }
  return edges;
}

// outLimit: how many links a portal may throw, for all of them or by its key
export function areaRestrictions(data, outLimit = BASE_OUTGOING_LIMIT) {
  const limitOf = typeof outLimit === 'function' ? outLimit : () => outLimit;
  const fields = (data.fields || []).map((f) => f.v).filter((v) => v?.length === 3 && v.every(validPoint));
  const tests = fields.map((vertices) => fieldTest(vertices));
  const outgoing = outgoingLinks(data.links);
  const known = new Map(), covered = new Map(), viable = new Map();
  function add(a, b) {
    if (!validPoint(a) || !validPoint(b) || coordKey(a) === coordKey(b)) return;
    const id = linkKey(a, b);
    if (!known.has(id)) known.set(id, greatArc(latLng(a), latLng(b)));
  }
  for (const l of data.links || []) add(l.a, l.b);
  for (const ps of fields) ps.forEach((v, i) => add(v, ps[(i + 1) % 3]));
  const arcs = [...known.values()];
  return (links) => {
    const taken = new Map();
    return links.every(({ from, to }) => {
      const k = coordKey(from), id = linkKey(from, to);
      if (!covered.has(k)) covered.set(k, tests.some((test) => test(from)));
      if (covered.get(k)) return false;
      const used = (taken.get(k) || 0) + 1;
      taken.set(k, used);
      if (used + (outgoing.get(k)?.size ?? 0) > limitOf(k)) return false;
      if (!viable.has(id)) {
        const arc = greatArc(latLng(from), latLng(to));
        viable.set(id, !known.has(id) && !arcs.some((e) => arcsCross(arc, e)));
      }
      return viable.get(id);
    });
  };
}
