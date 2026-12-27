// Link plan: what building the plan takes. No DOM and no map engine here; what is
// drawn of it on the map is draw-linkplan.js's. The drawing has no link
// directions, so they are chosen here: a link goes toward the end more plan
// links meet at — the anchors collect the keys, the outgoing links stay on the
// other portals. A portal that can't reach (its level on the map is too low)
// hands the link to the other end when that one can; a portal over the
// outgoing limit hands links to neighbours with room left. That is one way to
// build it, not the only one (anchors can throw links too, crews can split),
// so any link can be turned by hand: a turned link is pinned, kept as it is,
// and the automatic choice works around it. Between ends alike (as many
// links each, two anchors of a base), the link goes from a portal not ours to
// one that is: the one not ours is visited anyway, to be taken.
//
// A pinned direction lives in the plan itself, on each shape that has that
// side: shape.nitc.dir[i] is 1 when side i (vertex i → i+1) is thrown from
// its first vertex, 0 from its second, null when left to the automatic
// choice. A side with the throw it was worked out with (nitc.calc, plan-route.js) has the
// arrow in nitc.pin. Other tools ignore the fields, so the plan stays plain DrawTools.
// The order the links are thrown in is draw-linkorder.js's; one set by hand is
// read by plan-route.js.
//
// Out of it: per portal the keys needed (one per incoming link), the outgoing
// count against the limit, the longest outgoing link and what it takes — the
// mean resonator level, how many level-8 agents make it, or a link-range boost
// past what P8 gives. fieldList are the triangles as drawn; how many fields the plan
// comes to is another matter, counted by the order of the throws: plan-steps.js.
//
// Levels come from the loaded map: the portal level is the floor of the mean,
// so a link up to P(level) range is sure, one up to P(level+1) may be, and the
// card has the exact range with link amps. Portals known only as link ends
// have no level.
import { GAME } from '../config.js';
import { coordKey as keyOf, linkRangeM as rangeOf, pairKey } from '../game/link-rules.js';
import { distanceM } from '../map/geo.js';
import { rangeMods } from '../state/mods.js';
import { directLinks } from './link-directions.js';
import { openRoute, orderOf } from './plan-route.js';
import { reusableAreaEdges } from './area-rules.js';

const RANGE8 = rangeOf(8);
// the fewest level-8 agents whose resonators make a portal of this mean level
const AGENTS = (() => {
  const out = [];
  for (let k = 1; k <= 8; k++) {
    const r = [];
    for (let l = 8; l >= 1; l--) for (let i = 0; i < GAME.resoPerAgent[l] * k; i++) r.push(l);
    out.push(r.slice(0, 8).reduce((s, v) => s + v, 0) / 8); // best mean k agents reach
  }
  return out;
})();
// the best mean level one agent of the level makes with their own resonators
export function soloMean(level) {
  let left = 8, sum = 0;
  for (let l = Math.min(8, Math.max(1, level)); left; l--) { const n = Math.min(left, GAME.resoPerAgent[l]); sum += l * n; left -= n; }
  return sum / 8;
}
const agentsFor = (mean) => AGENTS.findIndex((m) => m >= mean - 1e-9) + 1;
// the fewest of the known range mods (strongest first) that boost range by b,
// at most n of them; among as few, the cheapest: SoftBank (worth more than its
// range) last, then the lower rarity, then the smaller boost → [mods] or null
const RANK = { common: 0, rare: 1, very_rare: 2 };
const cost = (ms, m) => [ms.length, ms.filter((x) => x.type === 'softbank').length, ms.reduce((s, x) => s + (RANK[x.rarity] ?? 1), 0), m];
const less = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };
export function ampsFor(b, n, mods) {
  if (b <= 1) return [];
  let best = null, bestC = null;
  const picked = [];
  (function rec(from) {
    if (picked.length) {
      const m = picked.reduce((s, x, i) => s + x.range * (GAME.stackLinkAmp[i] ?? 0), 0);
      if (m >= b - 1e-9) {
        const c = cost(picked, m);
        if (!best || less(c, bestC)) { best = picked.slice(); bestC = c; }
        return;
      }
    }
    if (picked.length >= n || (best && picked.length >= best.length)) return;
    for (let i = from; i < mods.length; i++) { picked.push(mods[i]); rec(i); picked.pop(); }
  })(0);
  return best;
}
// what a link of len metres takes from its portal: the level and agents for
// it without mods (or P8 and a boost past that), and the ways with fewer
// agents and range mods (state/mods.js). Each agent deploys up to 2 mods, 4
// in all.
export function need(len) {
  const mean = Math.max(1, (len / GAME.linkRangeBaseM) ** 0.25);
  const mods = rangeMods();
  const way = (k) => {
    const b = len / rangeOf(AGENTS[k - 1]);
    if (!mods.length) return { agents: k, boost: b };
    const amps = ampsFor(b, Math.min(4, GAME.modsPerAgent * k), mods);
    return amps && { agents: k, amps };
  };
  const out = mean <= 8 ? { mean, agents: agentsFor(mean) } : { boost: len / RANGE8, agents: 8, amps: mods.length ? way(8)?.amps : null };

  // the two fewest-agent ways with mods
  out.alts = [];
  for (let k = 1; k < out.agents && out.alts.length < (mods.length ? 2 : 1); k++) {
    const w = way(k);
    if (w) out.alts.push(w);
  }
  if (mean > 8 && mods.length && !out.amps) out.unreachable = true;
  return out;
}

// does the portal reach len: true, false, 'maybe' (its mean level is between
// two levels), or null (no level known)
export function reach(p, len) {
  if (!p.level) return null;
  if (len <= rangeOf(p.level)) return true;
  return len > rangeOf(Math.min(8, p.level + 1)) ? false : 'maybe';
}
// portals seen in any load, by spot: a plan vertex keeps its name whatever the
// map shows; whose it is and its level are what `data` says
const known = new Map();
function learn(data) {
  for (const p of data.corners || []) if (Number.isFinite(p.lat) && !known.get(keyOf(p))?.name) known.set(keyOf(p), p);
  for (const p of data.portals) if (Number.isFinite(p.lat)) known.set(keyOf(p), p);
}
// those of them this drawing stands on, with what the load has: → key → {id, name}, for a count in the worker
export function seenOf(model, data) {
  learn(data);
  const out = new Map();
  for (const { latLngs } of model) for (const v of latLngs) {
    const key = keyOf(v), p = out.has(key) ? null : known.get(key);
    if (p) out.set(key, { id: p.id, name: p.name });
  }
  return out;
}
// model: the draw tools' shapes; data: the loaded map; faction: the agent's.
// hold: link → the portal it is thrown from, directions the linking goes by already
// (link-walk.js); route: the player's steps (plan-route.js), with the links left
// out: those are listed apart and take no part but in telling the busier ends;
// stands(id): the link is up already, nothing to leave out; sent(id): the portal it was thrown from by the map, or null;
// seen: seenOf() of the page, where it isn't this one that has the loads
// → the plan's portals, directed links and fields; the order is draw-linkorder.js's
export function planLinks(model, data, { faction = null, hold, route = null, stands = () => false, sent, seen = null } = {}) {
  const { roles, start, steps, skip: said } = openRoute(route), skip = new Set([...said].filter((id) => !stands(id)));
  const placed = orderOf(model, route).links;
  if (!seen) learn(data);

  const observed = new Map([...(data.corners || []), ...data.portals].filter((p) => Number.isFinite(p.lat)).map((p) => [keyOf(p), p]));
  const portals = new Map();
  const portal = (v) => {
    const k = keyOf(v);
    if (!portals.has(k)) {
      const p = (seen ?? known).get(k), now = observed.get(k);
      portals.set(k, {
        key: k, lat: +v.lat, lng: +v.lng, id: p?.id, name: p?.name || '', faction: now?.faction,

        // a level counts once all 8 resonators stand: an incomplete portal can't link
        level: now?.level && now.resoCount === 8 ? now.level : 0, onPortal: !!p, observed: now?.resoCount != null,
        resos: now?.resoCount ?? null, // null: a link end seen from afar, count unknown
        deg: 0, inc: 0, out: 0, longest: 0,
      });
    }
    return portals.get(k);
  };
  const edges = new Map();
  const fields = new Map(); // by its corners → {ps, edges}
  const existing = model.some((s)=>s.nitc?.live) ? reusableAreaEdges(data, faction) : new Set();
  for (const s of model) {
    const v = s.latLngs, n = v.length;
    const m = s.type === 'polygon' ? n : n - 1;
    for (let i = 0; i < m; i++) {
      const a = portal(v[i]), b = portal(v[(i + 1) % n]);
      if (a === b) continue;
      const id = pairKey(a.key, b.key);
      if (s.nitc?.live?.[i] && existing.has(id)) continue;
      const c = s.nitc?.calc?.[i], d = c ? s.nitc.pin?.[i] : s.nitc?.dir?.[i];
      let e = edges.get(id);
      if (!e) {
        e = { id, a, b, len: distanceM([a.lat, a.lng], [b.lat, b.lng]), sides: [], pin: null, calc: null, step: placed.get(id)?.step ?? null, seq: placed.get(id)?.seq ?? null };
        edges.set(id, e);
        a.deg++; b.deg++;
      }
      e.sides.push({ s, i, first: a });
      if (e.pin == null && (d === 0 || d === 1)) e.pin = d === 1 ? a : b; // the first shape that says wins
      if (c && !e.calc) { e.calc = c > 0 ? a : b; e.turn = Math.abs(c); }
    }
    if (s.type === 'polygon' && n === 3) {
      const ps = v.map(portal);
      const ks = ps.map((p) => p.key);
      const id = ks.slice().sort().join('|');
      if (new Set(ks).size === 3 && !fields.has(id)) {
        const eid = (x, y) => pairKey(x.key, y.key);
        fields.set(id, { ps, edges: [eid(ps[0], ps[1]), eid(ps[1], ps[2]), eid(ps[2], ps[0])] });
      }
    }
  }
  const links = [...edges.values()].filter((e) => !skip.has(e.id));
  const skipped = [...edges.values()].filter((e) => skip.has(e.id));
  // the link more triangles have than any other
  const sides = new Map();
  for (const f of start || steps ? fields.values() : []) for (const id of f.edges) sides.set(id, (sides.get(id) ?? 0) + 1);
  const [most, next] = [...sides].sort((x, y) => y[1] - x[1]), base = most && most[1] > (next?.[1] ?? 0) ? most[0] : null;
  directLinks(links, [...portals.values()], { begin: start, base, listed: base && steps?.find(({ p, to }) => to.some((q) => pairKey(p, q) === base))?.p, hold, stands, sent, roles, ours: (p) => holdOf(p, faction) === 'mine', reach, limit: GAME.outLinks });
  for (const e of links) e.from.longest = Math.max(e.from.longest, e.len);

  const list = [...portals.values()].sort((x, y) => y.inc - x.inc || y.out - x.out || y.longest - x.longest);
  // anchors: where the most plan links meet, whichever way they are thrown —
  // a base link between two anchors counts for both (at least 3 links, and
  // not one of many alike)
  const top = Math.max(0, ...list.map((p) => p.deg));
  for (const p of list) {
    p.anchor = p.deg >= 3 && p.deg * 2 >= top;
    p.reach = p.longest ? reach(p, p.longest) : true;
  }
  const fieldList = [...fields.values()].filter((f) => !f.edges.some((id) => skip.has(id)));
  return {
    portals: list, links, skipped,
    capture: (model.find((s) => Array.isArray(s.nitc?.capture))?.nitc.capture || [])
      .filter((p) => p && typeof p.name === 'string'),
    fieldList,
    keys: links.length,
    pinned: links.filter((e) => e.pin).length,
    overLimit: list.filter((p) => p.out > GAME.outLinks).length,
    short: list.filter((p) => p.reach === false).length,
    loose: list.filter((p) => !p.onPortal).length,
  };
}
// whose a portal is, for the agent: 'mine' | 'neu' | 'enemy', or null (not
// known: the portal not loaded, or the agent's faction not yet)
export function holdOf(p, mine) {
  if (!mine || !p.onPortal || !p.faction) return null;
  return p.faction === mine ? 'mine' : p.faction === 'neu' ? 'neu' : 'enemy';
}
