// The order of the wheel (calc-star.js): a star of rays to the anchor and links between
// neighbouring ones, looked through for the most fields around it. No DOM and no map here.
import { arcsCross, distanceM, greatArc } from '../map/geo.js';
import {
  coordKey, fieldBank, fieldSize, fieldTest, latLng as ll, outgoingLinks,
  pairKey as key, pointVector, possibleLinkRangeM, validPoint,
} from '../game/link-rules.js';

export const ENOUGH = Symbol(); // what checkpoint() throws to end the search

const meters = (a, b) => distanceM(ll(a), ll(b));
const side = (a, b, p) => (b.lng - a.lng) * (p.lat - a.lat) - (b.lat - a.lat) * (p.lng - a.lng);
const EPS = 1e-10;
const EMPTY = new Set();
const compare = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

function triangles(edges, portals) {
  const adj = portals.map(() => []);
  const byId = new Map(edges.map((e) => [e.id, e]));
  for (const e of edges) adj[e.i].push(e.j);
  const fields = [];
  const vectors = new Map(portals.map((p) => [p, pointVector(p)]));
  const vector = (p) => vectors.get(p) ?? pointVector(p);
  for (let i = 0; i < adj.length; i++) {
    for (let j = 0; j < adj[i].length; j++) for (let k = j + 1; k < adj[i].length; k++) {
      const u = adj[i][j], v = adj[i][k], third = byId.get(key(u, v));
      if (!third) continue;
      const ids = [i, u, v], points = ids.map((n) => portals[n]);
      if (Math.abs(side(...points)) <= EPS) continue;
      const size = fieldSize(points);
      const es = [[i, u], [u, v], [v, i]].map(([a, b]) => byId.get(key(a, b)));
      const covers = fieldTest(points, { vector });
      const f = { ids, es, size, over: portals.map((p, n) => covers(p) ? n : -1).filter((n) => n >= 0) };
      for (const e of es) e.fields.push(f);
      fields.push(f);
    }
  }
  return fields;
}

function fieldSide(edge, action, i) {
  return edge.live ? { live: true, dir: null, step: null } : { dir: action.from === i ? 1 : 0, step: action.step };
}

// The throws in turn: each time the one that leaves the fewest links without a portal to throw them, loses the
// fewest fields, covers the fewest portals, closes the most fields; the anchor, portals[0], is thrown to rather than
// thrown from. → the fields in the order they close
function schedule(edges, portals, data, distance, rules, checkpoint) {
  edges = edges.map((e) => ({ ...e, fields: [] }));
  const fields = triangles(edges, portals).filter((f) => f.es.some((e) => !e.live));
  for (const f of fields) f.open = f.es.filter((e) => !e.live).length;
  for (const e of edges) e.faces = e.fields.map((f) => {
    const third = f.ids.find((i) => i !== e.i && i !== e.j);
    return { f, bank: fieldBank(portals[e.i], portals[e.j], portals[third]) };
  });
  const pending = new Set(edges.filter((e) => !e.live && e.fields.length)), incident = portals.map(() => []);
  for (const e of pending) { incident[e.i].push(e); incident[e.j].push(e); }
  const byId = new Map(edges.map((e) => [e.id, e])), existing = outgoingLinks(data.links);
  const outgoing = portals.map((p) => existing.get(coordKey(p))?.size ?? 0), capacity = portals.map((p) => possibleLinkRangeM(p, rules.linkRangeBaseM));
  const covered = new Set();
  for (const field of data.fields || []) if (field.v?.length === 3 && field.v.every(validPoint)) {
    const covers = fieldTest(field.v);
    portals.forEach((p, i) => { if (covers(p)) covered.add(i); });
  }
  const state = new Map(), made = [];
  let last = null;
  while (pending.size) {
    checkpoint();
    let pick = null;
    for (const e of pending) {
      const banks = [], closing = [];
      let count = 0;
      for (const { f, bank } of e.faces) {
        if (f.open !== 1) continue;
        count++;
        const i = banks.indexOf(bank);
        if (i < 0) { banks.push(bank); closing.push(f); } else if (closing[i].size < f.size) closing[i] = f;
      }
      const now = closing.length ? new Set() : EMPTY;
      for (const f of closing) for (const i of f.over) if (!covered.has(i)) now.add(i);
      let trapped = 0;
      for (const i of now) for (const other of incident[i]) {
        if (other === e || !pending.has(other)) continue;
        const j = other.i === i ? other.j : other.i;
        if (covered.has(j) || (i < j && now.has(j))) trapped++;
      }
      for (const [from, to] of [[e.i, e.j], [e.j, e.i]]) {
        if (covered.has(from) || outgoing[from] >= rules.outLinks || e.length > capacity[from]) continue;
        const walk = last == null ? 0 : distance(last, from);
        const score = [trapped, count - closing.length, now.size, -closing.length, Number(to !== 0), walk, e.length];
        if (!pick || compare(score, pick.score) < 0) pick = { e, from, closing, now, score };
      }
    }
    if (!pick) break;
    const { e, from, closing, now } = pick;
    pending.delete(e);
    state.set(e.id, { from, step: state.size + 1 });
    for (const f of e.fields) f.open--;
    outgoing[from]++; last = from;
    made.push(...closing);
    for (const i of now) covered.add(i);
  }
  return made.map(({ ids }) => ({
    points: ids.map((i) => portals[i]),
    sides: ids.map((i, k) => {
      const id = key(i, ids[(k + 1) % 3]);
      return fieldSide(byId.get(id), state.get(id), i);
    }),
  }));
}

// A star begins with compatible rays. Links of the rim only join neighbouring ones; where one
// can't be, a gap is left. allowed(a, b): the link may be thrown; existing(a, b): it is there. onBetter(fields): of
// each better one found. → [{points, sides: [{dir, step} or {live}]}]
export function starFields(anchor, others, data, allowed, rules, existing, checkpoint, onBetter) {
  const bearing = p => {
    const rad = Math.PI / 180;
    const a = anchor.lat * rad, b = p.lat * rad, d = (p.lng - anchor.lng) * rad;
    return Math.atan2(Math.sin(d) * Math.cos(b),
      Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d));
  };
  const onSpoke = (a, b, p) => Math.abs(side(a, b, p)) <= EPS
    && (p.lng - a.lng) * (p.lng - b.lng) + (p.lat - a.lat) * (p.lat - b.lat) < 0;
  const eligible = others.filter(p => existing(anchor,p) || (
    allowed(anchor,p) && !others.some(q => q !== p && onSpoke(anchor,p,q))
  ));
  const spokePortals = new Set(eligible);
  const context = others.filter(p => {
    checkpoint();
    if (spokePortals.has(p)) return false;
    // A portal without a spoke can still have two live sides of a rim field.
    let liveSides = 0;
    return eligible.some(q => existing(p,q) && ++liveSides === 2);
  });
  const portals = [anchor, ...eligible.concat(context).sort((a,b) => bearing(a) - bearing(b))];
  const index = new Map(portals.map((p,i) => [p,i]));
  if (portals.length < 3) return [];
  const capacity = portals.map(p => possibleLinkRangeM(p,rules.linkRangeBaseM));
  const distance = (i,j) => meters(portals[i],portals[j]);
  const edge = (i,j,live) => ({i,j,live,id:key(i,j),length:distance(i,j),
    arc:greatArc(ll(portals[i]),ll(portals[j]))});
  const fixed = [];
  for (let i=0; i<portals.length; i++) {
    checkpoint();
    for (let j=i+1; j<portals.length; j++) if (existing(portals[i],portals[j])) fixed.push(edge(i,j,true));
  }
  const fixedIds = new Set(fixed.map(e => e.id));
  const options = new Map();
  function newEdge(i,j) {
    if (i>j) [i,j] = [j,i];
    const id = key(i,j);
    if (!options.has(id)) {
      const a = portals[i], b = portals[j];
      let candidate = null;
      if (allowed(a,b) && !others.some(p => p !== a && p !== b && onSpoke(a,b,p))
          && !(i!==0 && onSpoke(a,b,anchor))) {
        const e = edge(i,j,false);
        if (e.length <= Math.max(capacity[i],capacity[j]) && !fixed.some(k => arcsCross(e.arc,k.arc))) candidate = e;
      }
      options.set(id,candidate);
    }
    return options.get(id);
  }

  const fixedRays = new Set(fixed.filter(e=>e.i===0).map(e=>e.j));
  const spokes = [];
  for (let i=1;i<portals.length;i++) {
    checkpoint();
    if (spokePortals.has(portals[i]) && (fixedRays.has(i) || newEdge(0,i))) spokes.push(i);
  }
  if (spokes.length<2) return [];
  let best = [];
  function trySpokes(rays) {
    if (rays.length<2) return;
    checkpoint();
    let graph = [...fixed, ...rays.filter(i=>!fixedRays.has(i)).map(i=>newEdge(0,i))];
    const known = new Set(fixedIds);
    for (let n=0;n<rays.length;n++) {
      checkpoint();
      const a=rays[n], b=rays[(n+1)%rays.length], id=key(Math.min(a,b),Math.max(a,b));
      if (known.has(id)) continue;
      const rim = newEdge(a,b);
      if (rim && !graph.some(e=>arcsCross(rim.arc,e.arc))) {
        graph.push(rim);
        known.add(id);
      }
    }
    while (true) {
      checkpoint();
      const fields = schedule(graph,portals,data,distance,rules,checkpoint);
      const incidental = fields.find(f => !f.points.includes(anchor));
      if (!incidental) {
        if (fields.length > best.length) {
          best = fields;
          onBetter?.(best);
        }
        return;
      }

      // Remove the new rim throw that closes this field, not just its display.
      // Keep every live link and run the scheduler again on the reduced graph.
      const last = incidental.sides.reduce((a,b,i,sides) =>
        (b.step ?? 0) > (sides[a].step ?? 0) ? i : a, 0);
      const from = index.get(incidental.points[last]);
      const to = index.get(incidental.points[(last+1)%3]);
      const id = key(from,to);
      const reduced = graph.filter(e => e.id !== id || e.live || e.i === 0);
      if (reduced.length === graph.length) return;
      graph = reduced;
    }
  }

  trySpokes(spokes);
  const optional = spokes.filter(i=>!fixedRays.has(i));
  if (spokes.length <= 8) {
    // All ray subsets on small maps, bounded by 256 trials. Live rays remain even
    // when they are not useful to the plan because we cannot remove them.
    const all = (1 << optional.length) - 1;
    const bits = new Map(optional.map((i,n)=>[i,1 << n]));
    for (let mask=all-1;mask>=0;mask--) {
      trySpokes(spokes.filter(i=>fixedRays.has(i) || (bits.get(i)&mask)));
    }
  } else if (best.length < spokes.length) {
    // On larger contours, first try omitting rays that didn't contribute a field.
    const used = new Set(best.flatMap(f=>f.points));
    const drop = optional.filter(i=>!used.has(portals[i])).concat(optional.filter(i=>used.has(portals[i])));
    const limit = spokes.length <= 20 ? 20 : spokes.length <= 64 ? 12 : 4;
    for (const i of drop.slice(0,limit)) trySpokes(spokes.filter(j=>j!==i));
    if (spokes.length <= 16) {
      // On a neighborhood-sized plan, two blockers need not be adjacent.
      // At most 120 pair trials, sharing the same deadline as the first pass.
      for (let n=0;n<drop.length;n++) for (let m=n+1;m<drop.length;m++) {
        trySpokes(spokes.filter(j=>j!==drop[n]&&j!==drop[m]));
      }
      // A few adjacent rays can block the same wider wedge.
      for (const width of [3,4]) for (let start=0;start<spokes.length;start++) {
        const gap = Array.from({length:width},(_,n)=>spokes[(start+n)%spokes.length]);
        if (gap.some(i=>fixedRays.has(i))) continue;
        trySpokes(spokes.filter(i=>!gap.includes(i)));
      }
    } else {
      for (let n=0;n<Math.min(limit>>1,drop.length-1);n++) {
        trySpokes(spokes.filter(j=>j!==drop[n]&&j!==drop[n+1]));
      }
    }
  }
  return best;
}
