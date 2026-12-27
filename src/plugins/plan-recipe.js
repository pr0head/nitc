// The recipe of a plan: its type's parameters, what the drawing is worked out from. Kept in
// the plan's field `area`, which NITC up to 1.8.0 has too and reads the first five of:
//
//   ring     the zone, 3 to 40 points: portals inside it are taken. Absent in a plan known
//            by its lines or its base alone: it goes round the portals of the drawing then
//   mode     'layers' a nest, 'star' a star, 'fields' as many fields as possible
//   anchor   a star's: the id of its anchor
//   capture  links in the way: false — go round them, true — plan to take them down
//   start    the portal to begin at, by its id, in the plans of old. Now it is the route's
//
// and, only where they say something:
//
//   rings    a nest's: the other zones
//   names    of the zones, in their order, '' for one without; no parameter and not part of the revision, like the plan's own
//   base     [{lat, lng, id, name, auto}]: a star's anchor, a nest's two; auto: picked by the app
//   tie      a nest's: false — the vertices are not linked to one another. A plan of old has
//            neither tie nor base, and its vertices are not; true is written where a new one
//            has no base yet
//   way      a star's: 'fan'; absent — 'wheel'
//   out      [{lat, lng, id, name}]: portals left out
//   owned    only links whose keys are in hand
//   made     [hash of the links, of the parameters, of the base alone] as the last calculation left
//            them; the first 'old': the plan is of before, its drawing goes with those parameters
//   seen     with capture: ['<when>', '<hash of its id>:<throws it was across>', …], what of the other factions
//            the last calculation has planned to take down: an answer «Небо» doesn't ask for (sky-ask.js). It is
//            no parameter and not part of the revision
//
// The five stand first and in this order, always: the revisions of old plans depend on it.
// The value may be anybody's: it is checked field by field, and a broken new one takes
// nothing with it. No DOM and no map here.
import { coordKey, fieldBank, fieldSize, fieldTest, linkKey, validPoint } from '../game/link-rules.js';
import { cleanText, hashOf, round6 } from './plan-text.js';
import { fitPoint, ringAround, ringSize } from './ring.js';
import { changeRoute, openRoute } from './plan-route.js';

// How much can be worked out: portals in the zones and km across a zone. A larger plan opens
// and is built as it is, only a new calculation is refused
export const LIMITS = {
  star: { portals: 300, km: 30 },
  nest: { portals: 1000, km: 30 },
  max: { portals: 300, km: 5 },
};
export const PICK_BOTH = 150; // portals in the zones for both anchors of a nest to be picked by the app
// ZONES_MAX: each zone apart from the others is a load of its own, and a calculation has two dozen (plan-calc.js)
export const ZONES_MAX = 6, OUT_MAX = 300, ZONE_NAME_MAX = 40;
export const MODE_OF = { star: 'star', nest: 'layers', max: 'fields' };
export const TYPE_OF = { star: 'star', layers: 'nest', fields: 'max' };
const OLD = 'old', ID_MAX = 64, NAME_MAX = 200, HASH = /^[a-z0-9]{1,16}$/, SEEN = /^[a-z0-9]{1,16}:\d{1,4}$/, SEEN_MAX = 500;

const cut = (n) => +n.toFixed(7);
const bare = ({ lat, lng }) => ({ lat, lng });
function cleanRing(ring) {
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > 40 || !ring.every(fitPoint)) return null;
  return new Set(ring.map((p) => p.lat + ',' + p.lng)).size < 3 ? null : ring.map(bare);
}
// portals, each once
function cleanPortals(list, max, auto = false) {
  const seen = new Set(), out = [];
  for (const p of Array.isArray(list) ? list : []) {
    if (out.length >= max) break;
    if (!fitPoint(p) || seen.has(coordKey(p))) continue;
    seen.add(coordKey(p));
    const name = cleanText(p.name, NAME_MAX), id = typeof p.id === 'string' && p.id.length <= ID_MAX ? p.id : '';
    out.push({ lat: cut(p.lat), lng: cut(p.lng), ...(id && { id }), ...(name && { name }), ...(auto && p.auto === true && { auto: true }) });
  }
  return out;
}

const isSeen = (x) => Array.isArray(x) && x.length > 1 && x.length <= SEEN_MAX + 1 && HASH.test(x[0]) && x.every((h, i) => typeof h === 'string' && (!i || SEEN.test(h)));
// hurdles: of planSteps(), by a calculation made at that time
export function seenOf(hurdles, at) {
  const list = hurdles.filter((h) => !h.mine && h.portal).slice(0, SEEN_MAX).map((h) => `${hashOf(h.id)}:${Math.min(h.over.length, 9999)}`);
  return list.length ? [at.toString(36), ...list] : null;
}
// → the recipe to keep, or null: there is none in it
export function cleanRecipe(value) {
  if (!value || typeof value !== 'object') return null;
  const mode = ['fields', 'star'].includes(value.mode) ? value.mode : 'layers', nest = mode === 'layers', star = mode === 'star';
  const ring = cleanRing(value.ring), base = mode === 'fields' ? [] : cleanPortals(value.base, star ? 1 : 2, true);
  if (!ring && !base.length) return null;
  const anchor = star ? base[0]?.id || (typeof value.anchor === 'string' ? value.anchor : '') : '';
  const start = typeof value.start === 'string' ? value.start : '';
  if (start.length > ID_MAX || anchor.length > ID_MAX) return null;
  const said = Array.isArray(value.names) ? value.names : [];
  // a broken zone goes with its name
  const more = (nest && ring && Array.isArray(value.rings) ? value.rings : []).slice(0, ZONES_MAX - 1).map((z, i) => ({ z: cleanRing(z), name: said[i + 1] })).filter(({ z }) => z), rings = more.map(({ z }) => z);
  const names = ring ? [said[0], ...more.map(({ name }) => name)].map((name) => cleanText(name, ZONE_NAME_MAX)) : [];
  while (names.length && !names.at(-1)) names.pop();
  const out = cleanPortals(value.out, OUT_MAX);
  return {
    ...(ring && { ring }), mode, ...(anchor && { anchor }), capture: value.capture === true, start,
    ...(rings.length && { rings }),
    ...(names.length && { names }),
    ...(base.length && { base }),
    ...(nest && (base.length ? value.tie === false : typeof value.tie === 'boolean') && { tie: value.tie }),
    ...(star && value.way === 'fan' && { way: 'fan' }),
    ...(out.length && { out }),
    ...(mode === 'fields' && value.owned === true && { owned: true }),
    ...(Array.isArray(value.made) && value.made.length === 3 && value.made.every((h) => typeof h === 'string' && HASH.test(h)) && { made: [...value.made] }),
    ...(value.capture === true && isSeen(value.seen) && { seen: [...value.seen] }),
  };
}
// what the calculation has answered for, or null: it is no good, too. The record stays as it is
export const seenIn = (area) => cleanRecipe(area)?.seen ?? null;
// the five that NITC up to 1.8.0 knows
export function plainRecipe(value) {
  const { ring, mode, anchor, capture, start } = cleanRecipe(value) ?? {};
  return ring ? { ring, mode, ...(anchor && { anchor }), capture, start } : null;
}

// ---- in the app ----
// Every parameter said: {type, ring or null, rings, names, base, tie, way, out, owned, capture,
// anchor, start, made or null, seen or null}. cleanRecipe() takes it as it is
const open = (type, r = {}) => ({
  type, mode: MODE_OF[type], ring: r.ring ?? null, rings: r.rings ?? [], names: r.names ?? [], base: r.base ?? [],
  tie: type === 'nest' && (r.tie ?? !!r.base), way: type === 'star' && r.way === 'fan' ? 'fan' : 'wheel', out: r.out ?? [], owned: type === 'max' && !!r.owned, capture: r.capture ?? false, anchor: r.anchor ?? '', start: r.start ?? '', made: r.made ?? null, seen: r.seen ?? null,
});
// of a plan about to be made
export const emptyRecipe = (type, said) => open(type, { tie: true, way: 'fan', ...said });

// The recipe of a plan, or null: one's own drawing has none. What a plan of old doesn't say
// is told by its drawing. portals: those of the map, a star's anchor is found there by its id.
// Nothing is written: that would change the revision of a plan nobody has touched
export function recipeOf({ type, area, shapes }, portals = []) {
  if (!MODE_OF[type]) return null;
  const kept = cleanRecipe(area && { ...area, mode: MODE_OF[type] }), out = open(type, kept ?? {});
  if (type === 'max') return out;
  if (!out.base.length) {
    if (type === 'star') out.base = hubOf(shapes, out.anchor, portals);
    else if (kept?.tie === undefined) out.base = sideOf(shapes);
  }
  if (!out.ring && out.base.length) {
    const own = new Set(out.base.map(coordKey)), ring = ringAround(shapes.flatMap((s) => s.latLngs).filter((p) => !own.has(coordKey(p))));
    out.ring = ring && ring.map(({ lat, lng }) => ({ lat: cut(lat), lng: cut(lng) }));
  }
  return out;
}

// recipeOf() of the open plan, read again only when it is another
export function recipeReader(plan, portals = () => []) {
  let of = null, got = null;
  return () => {
    const p = plan(), all = got?.base.length ? of.all : portals();
    if (!of || of.p !== p || of.shapes !== p?.shapes || of.area !== p?.area || of.type !== p?.type || of.all !== all) {
      of = { p, shapes: p?.shapes, area: p?.area, type: p?.type, all }; got = p ? recipeOf(p, all) : null;
    }
    return got;
  };
}

const triangles = (shapes) => shapes.filter((s) => s.type === 'polygon' && s.latLngs.length === 3).map((s) => s.latLngs);
// the portal of that id, else the one vertex that every shape of the star has, or every triangle
function hubOf(shapes, id, portals) {
  const known = id && portals.find((p) => p.id === id && validPoint(p));
  if (known) return [{ ...bare(known), id, ...(known.name && { name: known.name }) }];
  const maps = (list) => list.map((v) => new Map(v.map((p) => [coordKey(p), p])));
  const common = (all) => (all.length > 1 ? [...all[0]].filter(([k]) => all.every((m) => m.has(k))) : []);
  const tris = maps(triangles(shapes)), whole = common(maps(shapes.map((s) => s.latLngs)));
  const hubs = whole.length === 1 ? whole : common(tris);
  return hubs.length === 1 ? [{ ...bare(hubs[0][1]), ...(id && { id }) }] : [];
}
// the side with the deepest pile of triangles on it, each inside the next, on both its banks
function sideOf(shapes) {
  const sides = new Map();
  for (const v of triangles(shapes)) v.forEach((a, i) => {
    const b = v[(i + 1) % 3], id = linkKey(a, b);
    if (!sides.has(id)) sides.set(id, { a, b, tops: new Map() });
    sides.get(id).tops.set(coordKey(v[(i + 2) % 3]), v[(i + 2) % 3]);
  });
  const depth = ({ a, b, tops }) => [1, -1].reduce((sum, bank) => {
    const pile = [...tops.values()].filter((p) => fieldBank(a, b, p) === bank).map((p) => ({ p, size: fieldSize([a, b, p]) })).sort((x, y) => x.size - y.size);
    let last = null, n = 0;
    for (const { p } of pile) if (!last || fieldTest([a, b, p])(last)) { last = p; n++; }
    return sum + n;
  }, 0);
  // of equally deep ones that of the most triangles; none, if there is no telling
  const ranked = [...sides.values()].filter((s) => s.tops.size > 1).map((s) => ({ s, n: depth(s) })).sort((x, y) => y.n - x.n || y.s.tops.size - x.s.tops.size);
  const [top, next] = ranked;
  return top && !(next && next.n === top.n && next.s.tops.size === top.s.tops.size) ? [bare(top.s.a), bare(top.s.b)] : [];
}

export const zonesOf = (recipe) => (recipe?.ring ? [recipe.ring, ...(recipe.rings ?? [])] : []);
// what the zones are called: '' for the only one if the player has given it no name
export const zoneNames = (recipe) => zonesOf(recipe).map((_, k, all) => recipe.names?.[k] || (all.length > 1 ? `Зона ${k + 1}` : ''));
export const nameless = (area) => { if (!area) return area; const { names, ...rest } = area; return rest; };
// the names as they are in another recipe with the same zones: one may have been changed meanwhile
export const namedAs = (area, from) => area && cleanRecipe({ ...area, names: from?.names });
// all that a view of the plan's place has to take in
export const zonePoints = (recipe) => [...zonesOf(recipe).flat(), ...(recipe?.base ?? [])];
// the name a plan has until the player gives it one; '' if its portals have none
export function nameOf(recipe) {
  const names = (recipe?.base ?? []).map((p) => p.name).filter(Boolean);
  return recipe?.type === 'star' || recipe?.mode === 'star' ? names[0] ?? '' : names.length === 2 ? names.join(' – ') : '';
}
// what makes the zones too large to be worked out: the km across, or null
export function tooWide(type, zones) {
  const km = Math.max(0, ...zones.map(ringSize)) / 1000;
  return km > LIMITS[type].km ? km : null;
}
// A zone changed by a point: too large, unless it was so and is no larger now, for one of old to be made
// smaller point by point
export const outgrown = (type, ring, was) => !!tooWide(type, [ring]) && ringSize(ring) > ringSize(was);

// The portal at `key` has gone to `to`: the anchor with it. The same recipe if it isn't one
export function moveBase(recipe, key, to) {
  if (!recipe?.base?.some((p) => coordKey(p) === key)) return recipe;
  const next = { ...bare(to), ...(to.id && { id: to.id }), ...(to.name && { name: to.name }) };
  const base = recipe.base.map((p) => (coordKey(p) === key ? next : p));
  // two anchors on one portal are one; the drawing has moved with them
  const one = base.filter((p, i) => base.findIndex((q) => coordKey(q) === coordKey(p)) === i), { made } = recipe;
  return { ...recipe, base: one, ...(made && made[2] === baseHash(recipe.base) && { made: [made[0], made[1], baseHash(one)] }), ...(recipe.mode === 'star' && { anchor: to.id ?? '' }) };
}

// Where to begin was the recipe's before it was the route's. → {area, route}; find(id): the
// portal or null. One not found, or with another one said already, stays where it is
export function moveStart(area, route, find) {
  const p = area?.start && !openRoute(route).start ? find(area.start) : null;
  if (!p) return { area, route: route ?? null };
  return { area: { ...area, start: '' }, route: changeRoute(route, (o, note) => { o.start = note(p); if (o.end === o.start) o.end = null; }) };
}

// ---- told apart ----
const spot = (p) => `${round6(p.lat)},${round6(p.lng)}`;
const without = ({ made, seen, ...rest }) => rest;
// the drawing is a calculation's, whatever was done to it since
export const workedOut = (area) => !!area?.made && area.made[0] !== OLD;
// A plan of old whose parameters are about to change: with them it is noted what the drawing was made by
export const notedOld = (next, recipe) => ({ ...next, made: [OLD, ...recipeHashes(recipe)] });
export const sameRecipe = (a, b) => JSON.stringify(a && without(a)) === JSON.stringify(b && without(b));

// What the drawing and the parameters were when the plan was last worked out, by the
// coordinates as they are sent: the same for the player it is sent to
export function linksHash(shapes) {
  const ids = new Set();
  for (const s of shapes) {
    const v = s.latLngs.map(spot);
    for (let i = 0; i < (s.type === 'polygon' ? v.length : v.length - 1); i++) {
      const a = v[i], b = v[(i + 1) % v.length];
      if (a !== b) ids.add(a < b ? a + '|' + b : b + '|' + a);
    }
  }
  return hashOf([...ids].sort().join());
}
export function recipeHash(recipe) {
  const type = TYPE_OF[recipe.mode], r = open(type, cleanRecipe(recipe) ?? {});
  return hashOf(JSON.stringify([type, zonesOf(r).map((z) => z.map(spot)), r.base.map(spot), r.capture, r.tie, r.way, r.out.map(spot).sort(), r.owned]));
}
const baseHash = (base) => hashOf(base.map(spot).sort().join());
// the two of `made`
export const recipeHashes = (recipe) => [recipeHash(recipe), baseHash(recipe.base)];
// the drawing goes with another anchor or base than the parameters now
export const rebased = (area, recipe) => !!area?.made && area.made[2] !== baseHash(recipe.base);
