// The recipe of a plan: its type's parameters, what the drawing is worked out from. Kept in
// the plan's field `area`, which NITC up to 1.8.0 has too and reads the first five of:
//
//   ring     the zone, 3 to 40 points: portals inside it are taken. Absent in a plan known
//            by its lines or its base alone: it goes round the portals of the drawing then
//   mode     'layers' a nest, 'star' a star, 'web' a web, 'mosaic' a mosaic, 'fields' as many fields as possible
//   anchor   a star's: the id of its anchor
//   capture  links in the way: false — go round them, true — plan to take them down. A type that always does (razes,
//            plan-types.js) goes by true whatever a plan of before has here
//   start    the portal to begin at, by its id, in the plans of old. Now it is the route's
//
// and, only where they say something:
//
//   rings    a nest's: the other zones
//   names    of the zones, in their order, '' for one without; no parameter and not part of the revision, like the plan's own
//   base     [{lat, lng, id, name, auto}]: a star's anchor, a nest's two; auto: picked by the app
//   tie, way, pass, …  a type's own, said in its file (plan-types.js): tie: a nest's, true — it has no base yet; way: a star's,
//            'fan', absent — 'wheel'; pass: 'once' — «Максимум полей» in one pass; layers: a web's, how many; levels: the same of a mosaic
//   out      [{lat, lng, id, name}]: portals left out
//   down     [{lat, lng, id, name}]: portals out of the zones to be taken down with «Планировать снос», for their links
//            are in the way: the player has said so
//   made     [hash of the links, of the parameters, of the base alone] as the last calculation left
//            them; the first 'old': the plan is of before, its drawing goes with those parameters
//   seen     with capture: ['<when>', '<hash of its id>:<throws it was across>', …], what of the other factions
//            the last calculation has planned to take down: it is not new for «Небо» (sky-ask.js). It is
//            no parameter and not part of the revision
//   held     ['<hash of the zones>', how many portals were in them] at the last calculation: the map on screen may not
//            show the whole zone. No parameter and not part of the revision either. If nothing of the plan was done yet, also
//            '<hash of the drawing and its route>', the way in metres: it takes a map of the whole place to work it out
//
// The five stand first and in this order, always: the revisions of old plans depend on it.
// The value may be anybody's: it is checked field by field, and a broken new one takes
// nothing with it. No DOM and no map here.
import { hasOwn } from '../compat.js';
import { coordKey } from '../game/link-rules.js';
import { cleanText, hashOf, round6 } from './plan-text.js';
import { KINDS, LIMITS, MODE_OF, NONE, TYPE_OF } from './plan-types.js';
import { fitPoint, ringAround, ringSize } from './ring.js';
import { changeRoute, openRoute } from './plan-route.js';

// LIMITS: how much of a type can be worked out. A larger plan opens and is built as it is, only a new calculation is refused
export { LIMITS, MODE_OF, TYPE_OF };
export const OUT_MAX = 300, ZONE_NAME_MAX = 40;
const OLD = 'old', ID_MAX = 64, NAME_MAX = 200, HASH = /^[a-z0-9]{1,16}$/, SEEN = /^[a-z0-9]{1,16}:\d{1,4}$/;
export const SEEN_MAX = 500;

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
const isHash = (h) => typeof h === 'string' && HASH.test(h);
const isHeld = (x) => Array.isArray(x) && isHash(x[0]) && Number.isInteger(x[1]) && x[1] >= 0 && x[1] < 1e6 && (x.length === 2 || (x.length === 4 && isHash(x[2]) && Number.isFinite(x[3]) && x[3] >= 0));
// → the recipe to keep, or null: there is none in it
export function cleanRecipe(value) {
  if (!value || typeof value !== 'object') return null;
  // the plans of old have said nothing of theirs
  const mode = typeof value.mode === 'string' && hasOwn(TYPE_OF, value.mode) ? value.mode : 'layers', kind = KINDS[TYPE_OF[mode]], one = kind.anchors === 1;
  const ring = cleanRing(value.ring), base = kind.anchors ? cleanPortals(value.base, kind.anchors, true) : [];
  if (!ring && !base.length) return null;
  const anchor = one ? base[0]?.id || (typeof value.anchor === 'string' ? value.anchor : '') : '';
  const start = typeof value.start === 'string' ? value.start : '';
  if (start.length > ID_MAX || anchor.length > ID_MAX) return null;
  const said = Array.isArray(value.names) ? value.names : [];
  // a broken zone goes with its name
  const more = (ring && Array.isArray(value.rings) ? value.rings : []).slice(0, kind.zones.most - 1).map((z, i) => ({ z: cleanRing(z), name: said[i + 1] })).filter(({ z }) => z), rings = more.map(({ z }) => z);
  const names = ring ? [said[0], ...more.map(({ name }) => name)].map((name) => cleanText(name, ZONE_NAME_MAX)) : [];
  while (names.length && !names.at(-1)) names.pop();
  const out = cleanPortals(value.out, OUT_MAX), down = cleanPortals(value.down, kind.down ?? 0), own = kind.own.filter((o) => o.keep(value, base)).map(({ key }) => [key, value[key]]);
  return {
    ...(ring && { ring }), mode, ...(anchor && { anchor }), capture: value.capture === true, start,
    ...(rings.length && { rings }),
    ...(names.length && { names }),
    ...(base.length && { base }),
    // the revision of a plan is by the order of these
    ...Object.fromEntries(own),
    ...(out.length && { out }),
    ...(down.length && { down }),
    ...(Array.isArray(value.made) && value.made.length === 3 && value.made.every((h) => typeof h === 'string' && HASH.test(h)) && { made: [...value.made] }),
    ...(value.capture === true && isSeen(value.seen) && { seen: [...value.seen] }),
    ...(isHeld(value.held) && { held: [...value.held] }),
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
// Every parameter said: {type, ring or null, rings, names, base, tie, way, pass, out, down, capture,
// anchor, start, made or null, seen or null, held or null}. cleanRecipe() takes it as it is
const open = (type, r = {}) => ({
  type, mode: MODE_OF[type], ring: r.ring ?? null, rings: r.rings ?? [], names: r.names ?? [], base: r.base ?? [],
  ...NONE, ...Object.fromEntries(KINDS[type].own.map((o) => [o.key, o.open(r)])), out: r.out ?? [], down: r.down ?? [], capture: !!KINDS[type].razes || (r.capture ?? false), anchor: r.anchor ?? '', start: r.start ?? '', made: r.made ?? null, seen: r.seen ?? null, held: r.held ?? null,
});
// of a plan about to be made
export const emptyRecipe = (type, said) => open(type, { ...Object.fromEntries(KINDS[type].own.map((o) => [o.key, o.fresh])), ...said });

// The recipe of a plan, or null: one's own drawing has none. What a plan of old doesn't say
// is told by its drawing. portals: those of the map, a star's anchor is found there by its id.
// Nothing is written: that would change the revision of a plan nobody has touched
export function recipeOf({ type, area, shapes }, portals = []) {
  if (!MODE_OF[type]) return null;
  const kept = cleanRecipe(area && { ...area, mode: MODE_OF[type] }), out = open(type, kept ?? {});
  const { baseOf } = KINDS[type];
  if (!baseOf) return out;
  if (!out.base.length) out.base = baseOf({ shapes, anchor: out.anchor, tie: kept?.tie, portals });
  if (!out.ring && out.base.length) {
    const own = new Set(KINDS[type].zones.holds ? [] : out.base.map(coordKey)), ring = ringAround(shapes.flatMap((s) => s.latLngs).filter((p) => !own.has(coordKey(p))));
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
  return names.length === KINDS[recipe?.type ?? TYPE_OF[recipe?.mode]]?.anchors ? names.join(' – ') : '';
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
  return { ...recipe, base: one, ...(made && made[2] === baseHash(recipe.base) && { made: [made[0], made[1], baseHash(one)] }), ...(KINDS[TYPE_OF[recipe.mode]]?.anchors === 1 && { anchor: to.id ?? '' }) };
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
const without = ({ made, seen, held, ...rest }) => rest;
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
  // The first eight are as they are in the plans made already, the last of them a parameter that is no more; a later one is there only if it says something
  const more = KINDS[type].own.filter(({ key, none }) => !['tie', 'way'].includes(key) && r[key] !== none).map(({ key }) => [key, r[key]]);
  if (r.down.length) more.push(['down', r.down.map(spot).sort()]);
  return hashOf(JSON.stringify([type, zonesOf(r).map((z) => z.map(spot)), r.base.map(spot), r.capture, r.tie, r.way, r.out.map(spot).sort(), false, ...more]));
}
// how many portals the zones hold, as the last calculation has counted them; null: not counted, or the zones have been changed since
const zonesHash = (recipe) => hashOf(JSON.stringify(zonesOf(recipe).map((z) => z.map(spot))));
// way: {rev: drawingRev(), path} or null
export const heldOf = (recipe, n, way = null) => [zonesHash(recipe), n, ...(way ? [way.rev, +way.path.toFixed(1)] : [])];
export const heldIn = (recipe) => (recipe?.held?.[0] === zonesHash(recipe) ? recipe.held[1] : null);
const baseHash = (base) => hashOf(base.map(spot).sort().join());
// the two of `made`
export const recipeHashes = (recipe) => [recipeHash(recipe), baseHash(recipe.base)];
// the drawing goes with another anchor or base than the parameters now
export const rebased = (area, recipe) => !!area?.made && area.made[2] !== baseHash(recipe.base);
