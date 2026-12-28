// What is left standing in the way of a nest with «Планировать снос», and how many layers more there would be without it:
// links of one's own faction, those with both ends out of the zones, those held by portals left out. For the
// player to know why the nest ends where it does, and to have it taken down all the same. In the worker; no DOM here.
//
// Links fall with a portal, so it is portals that are tried: one with an end of all that is in the way of a vertex. The map
// without its links is the ground anew, and the nest over the same anchors is measured there.
import { coordKey } from '../game/link-rules.js';

const TRIED = 6, TOLD = 3;

// depth(g): how many layers there can be on this ground; ground(recipe, map): another one
// → [{more: layers, own, why: 'own', 'out': held by portals left out, 'half': one end is left out, the other out of the zone, 'far', at: the portal, links: [[end, end]]}], ends: {lat, lng, name}
export function standsOf(g, depth, ground) {
  if (!g.raze || g.base.length < 2) return [];
  const out = new Set(g.recipe.out.map(coordKey)), thrown = new Set(g.thrown.map(([i, j]) => idOf([g.list[i].key, g.list[j].key]))), tally = new Map();
  for (let p = 0; p < g.n; p++) {
    if (!g.list[p].zone || g.base.includes(p)) continue;
    const things = [...g.base.flatMap((q) => (g.up(p, q) ? [] : g.barriers(p, q))), ...g.above(p)];
    if (!things.length || things.some((t) => thrown.has(idOf(t.ends)))) continue;
    for (const key of things[0].ends) {
      if (!things.every((t) => t.ends.includes(key))) continue;
      if (!tally.has(key)) tally.set(key, { key, n: 0, things: new Map() });
      const it = tally.get(key);
      it.n++;
      for (const t of things) it.things.set(idOf(t.ends), t);
    }
  }
  if (!tally.size) return [];
  const now = depth(g), mine = (key) => g.faction != null && g.data.links.some((l) => l.faction === g.faction && (coordKey(l.a) === key || coordKey(l.b) === key));
  const names = new Map(g.map.portals.map((p) => [coordKey(p), p.name])), spot = (key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng, ...(names.get(key) && { name: names.get(key) }) }; };
  const far = ({ key }) => { const { lat, lng } = spot(key); return Math.min(...g.base.map((i) => Math.hypot(lat - g.list[i].lat, (lng - g.list[i].lng) * Math.cos(lat * Math.PI / 180)))); };
  // of the two ends of a link that can be taken down first, then the nearer one
  const ranked = [...tally.values()].sort((x, y) => y.n - x.n || out.has(x.key) - out.has(y.key) || far(x) - far(y) || (x.key < y.key ? -1 : 1));
  const tried = [], got = [];
  for (const it of ranked) {
    // the other end of a link tried, or one of the links of a portal tried
    if (tried.some((x) => [...it.things.keys()].every((id) => x.things.has(id)))) continue;
    if (tried.length >= TRIED) break;
    tried.push(it);
    const holds = (list) => list.some((p) => coordKey(p) === it.key), { map } = g;
    const more = depth(ground(g.recipe, { ...map, links: map.links.filter((l) => !holds([l.a, l.b])), fields: (map.fields ?? []).filter((f) => !holds(f.v ?? [])) })) - now;
    if (more > 0) got.push({ ...it, more });
  }
  return got.sort((x, y) => y.more - x.more).slice(0, TOLD).map(({ key, more, things }) => {
    const own = mine(key), links = [...things.values()].map((t) => t.ends), one = links.length === 1 && links[0].length === 2;
    const why = own ? 'own' : out.has(key) ? 'out' : one && links[0].some((k) => out.has(k)) ? 'half' : 'far';
    return { more, why, at: spot(key), links: links.map((ends) => ends.map(spot)) };
  });
}
const idOf = (ends) => [...ends].sort().join('|');
