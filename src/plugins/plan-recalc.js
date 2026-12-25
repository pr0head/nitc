// A plan worked out by its parameters: the plan as it is and a load of the map → the plan as it
// would be, what of the player's goes with the old one, and whether to ask. Pure, and runs in
// the worker (calc-worker.js): putting off again what was put off takes a third of a second a
// link. No DOM and no map here.
//
// Kept through a new calculation: the thrown links and the way they were thrown, the arrows,
// roles, links left out, what to take down, where to begin and to finish, colours; the links
// put off are put off anew; the player's own order if it costs no field (keepOwn). The fields
// are always counted by planSteps(), as «Земля» does.
import { coordKey, linkKey } from '../game/link-rules.js';
import { calcGround } from './calc-base.js';
import { nest, pickAnchors } from './calc-nest.js';
import { calcShapes } from './calc-shapes.js';
import { fan, raysOf, wheel } from './calc-star.js';
import { pinArrows } from './plan-edits.js';
import { figures, handEdits } from './plan-figures.js';
import { cleanShapes, DEF_COLOR, eachSide } from './plan-format.js';
import { cleanRecipe, LIMITS, linksHash, PICK_BOTH, recipeHash, tooWide, zonesOf } from './plan-recipe.js';
import { calcOf, changeRoute, copyOrder, openRoute, routeOf } from './plan-route.js';
import { planSteps } from './plan-steps.js';
import { putOff } from './plan-ways.js';

// The player's own order and a new calculation: it stays if with it no field is lost and
// every throw can be made
const keepOwn = (own, calc) => own.fields >= calc.fields && own.bad.length <= calc.bad.length;

class Refusal extends Error { constructor(code, more) { super(code); this.told = { code, ...more }; } }
const refuse = (code, more = {}) => { throw new Refusal(code, more); };

// what the zones have or lack
function check(type, recipe, g) {
  const max = LIMITS[type], km = tooWide(type, zonesOf(recipe)), { all, theirs, under } = g.zoned;
  if (km) refuse('size', { km, max: max.km });
  const n = g.zoned.taken;
  if (n > max.portals) refuse('many', { n, max: max.portals });
  if (type === 'nest' && !recipe.base.length && n > PICK_BOTH) refuse('pick', { n, max: PICK_BOTH });
  g.base.forEach((i, k) => {
    const p = g.list[i], who = type === 'star' ? 'hub' : 'anchor';
    if (p.theirs && !g.raze) refuse('enemy', { who, name: p.name });
    if (g.shut(i)) refuse('under', { who, k, name: p.name, raze: g.raze && g.data.fields.some((f) => f.faction !== g.faction), thrown: !g.under(i) });
  });
  const inside = g.base.filter((i) => g.list[i].zone).length, need = type === 'star' ? 2 : 3 - g.base.length, free = n - inside;
  if (free < need) refuse('few', { n: all });
  if (!g.raze && free - theirs < need) refuse('taken', { n: all, theirs });
  if (under && free - theirs * !g.raze - under < need) refuse('covered', { n: all, under });
}

// the way round the present fan goes: [its first portal, 1 or -1], by the keys
function roundOf(shapes, hub) {
  const seen = [];
  for (const [id, { from }] of calcOf(shapes) ?? []) {
    const p = from === hub ? id.split('|').find((k) => k !== hub) : from;
    if (!seen.includes(p)) seen.push(p);
    if (seen.length === 2) return seen;
  }
  return null;
}

// input: {recipe: the parameters now (plan-recipe.js), all said; plan: {shapes, route, area};
// data; faction; thrown, hold, tasks: as planSteps() takes them; color: for a plan without
// shapes}. progress(0…1).
// → {error: {code, …}} or {same: nothing better was found, the plan is as it was; next: {shapes, route,
// area}; stats, was: of the plan now and before, null: it was empty; lost: what of the player's goes; ask}
export function recalc(input, progress) {
  try { return work(input, progress); } catch (error) {
    if (error instanceof Refusal) return { error: error.told };
    throw error;
  }
}

function work({ recipe, plan, data, faction, thrown = [], hold, tasks = new Map(), color = DEF_COLOR }, progress) {
  const { type } = recipe, { shapes, route = null } = plan;
  const count = (it, all = false) => planSteps({ shapes: it.shapes, route: all ? noSkips(it.route) : it.route, thrown, hold, tasks, faction, data });
  const present = shapes.length ? count(plan) : null, open = openRoute(route);
  // what stands of the plan, in the order it was thrown, the way the map has it
  const map = new Map(data.links.filter((l) => l.faction === faction).map((l) => [linkKey(l.a, l.b), l])), links = new Map([...(present?.plan.links ?? []), ...(present?.plan.skipped ?? [])].map((e) => [e.id, e]));
  const up = (present?.marks ?? []).map((id) => { const l = map.get(id), e = links.get(id); return l ? [l.a, l.b] : [e.from, e.to]; });
  // In a plan of before every side has an arrow: the app's, there is no telling which are the player's
  const arrows = new Map(plan.area?.made ? [...links.values()].filter((e) => e.pin).map((e) => [e.id, e.pin.key]) : []);
  const ground = (r) => calcGround({ type, recipe: r, data, faction, roles: open.roles, arrows, thrown: up });

  let g = ground(recipe);
  check(type, recipe, g);
  if (type === 'nest' && recipe.base.length < 2) {
    const got = pickAnchors(g, (x) => progress?.(x * 0.6));
    if (!got) refuse('layers');
    recipe = { ...recipe, base: got.map((i, k) => recipe.base[k] ?? { ...spotOf(g.list[i]), auto: true }) };
    g = ground(recipe);
  }
  progress?.(0.6);
  const start = !up.length && open.start ? g.index.get(open.start) ?? -1 : -1;
  const before = plan.area?.base ?? [], based = !up.length || (before.length === recipe.base.length && before.every((p) => recipe.base.some((q) => coordKey(q) === coordKey(p))));
  let made;
  if (type === 'nest') {
    made = nest(g, { tie: recipe.tie, start, was: new Set([...links.values()].flatMap((e) => [e.a.key, e.b.key]).map((k) => g.index.get(k))) });
    if (!made) refuse(g.base.length === 2 && !g.up(...g.base) && !g.can(...g.base, false) && !g.can(...[...g.base].reverse(), false) ? 'base' : 'layers');
  } else {
    const rays = raysOf(g).length;
    if (rays < 2) refuse('rays', { n: rays });
    const now = recipe.way === 'fan' && roundOf(shapes, g.list[g.base[0]].key)?.map((k) => g.index.get(k));
    made = recipe.way === 'fan' ? fan(g, { start, now: now && now.every((i) => i >= 0) ? [now[0], turnOf(g, ...now)] : null }) : wheel(g);
    if (!made?.fields.length) refuse('rays', { n: rays });
  }
  if (!based) made = fitting(g, made);
  if (!made.throws.length) refuse(type === 'nest' ? 'layers' : 'rays', { n: raysOf(g).length });
  progress?.(0.8);

  // ---- the plan of it ----
  const ink = new Map();
  eachSide(shapes, (id, s, i) => { if (s.nitc?.ink?.[i]) ink.set(id, s.nitc.ink[i]); });
  let drawing = calcShapes(g, made, { color: mostOf(shapes) ?? color, ink });
  const calc = calcOf(drawing), ids = new Set(calc.keys()), portals = new Set([...ids].flatMap((id) => id.split('|'))), upIds = new Set(up.map(([a, b]) => linkKey(a, b)).filter((id) => ids.has(id)));
  // an arrow stays with its link unless the order has no room for it; one against a link thrown is turned
  const pins = new Map([...arrows].filter(([id, from]) => ids.has(id) && !upIds.has(id) && (made.arrows !== false || calc.get(id).from === from) && calc.get(id).from === from));
  const throwsOut = (p) => open.roles.get(p) === 'out', takesIn = (p) => open.roles.get(p) === 'in';
  for (const id of upIds) {
    const { from } = calc.get(id), to = id.split('|').find((k) => k !== from), against = (throwsOut(to) || takesIn(from)) && !(throwsOut(from) || takesIn(to));
    if (arrows.has(id) || against) pins.set(id, from);
  }
  drawing = pinArrows(drawing, pins);
  const kept = changeRoute(routeOf(route, ids), (o) => {
    for (const p of [...o.roles.keys()]) if (!portals.has(p)) o.roles.delete(p);
    for (const k of ['start', 'end']) if (o[k] && !portals.has(o[k])) o[k] = null;
  });
  const free = changeRoute(kept, (o) => { o.steps = null; o.auto = false; o.late.clear(); });
  let next = { shapes: drawing, route: free }, now = count(next, true), order = null, late = 0;
  // where to begin and to finish is the player's word too, but not where it leaves throws that can't be made
  const edges = [];
  for (const k of ['end', 'start']) {
    if (!now.total.bad.length || !openRoute(next.route)[k]) continue;
    const it = { ...next, route: changeRoute(next.route, (o) => { o[k] = null; }) }, got = count(it, true);
    if (got.total.bad.length < now.total.bad.length) { next = it; now = got; edges.push(k); }
  }
  if (open.steps && !open.auto) {
    const own = count({ shapes: drawing, route: kept }, true);
    if (openRoute(kept).steps && keepOwn(own.total, now.total)) { next = { ...next, route: kept }; now = own; order = { kept: true }; } else order = { kept: false, fields: Math.max(0, now.total.fields - own.total.fields), bad: own.total.bad.length };
  } else for (const id of openRoute(kept).late) {
    const it = { shapes: next.shapes, route: next.route, thrown, hold, tasks, faction, data }, at = planSteps(it), s = at.steps.find((x) => x.todo.some((e) => e.id === id));
    if (!s) continue;
    const got = putOff(it, at, s, s.todo.find((e) => e.id === id));
    if (got.why) late++; else { next = got.change; now = null; }
    progress?.(0.9);
  }
  next.shapes = cleanShapes(copyOrder(next.shapes, next.route)); // as the storage will have it
  now ??= count(next, true);

  // ---- against the one there is ----
  const edits = handEdits(plan), old = present && count(plan, true);
  const area = (list) => cleanRecipe({ ...recipe, ...(type === 'star' && { anchor: recipe.base[0].id ?? '' }), made: [linksHash(list), recipeHash(recipe)] });
  // less: the fields the links left out cost
  const told = (it, all) => { const got = figures(count(it), recipe); return { ...got, less: got.skipped ? all.total.fields - got.fields : 0 }; };
  const zone = { portals: g.zoned.all, theirs: g.zoned.theirs, links: g.zoned.links, under: g.zoned.under };
  const same = !!present && !edits && plan.area.made[1] === recipeHash(recipe) &&
    (old.total.fields > now.total.fields || (old.total.fields === now.total.fields && old.total.bad.length <= now.total.bad.length));
  const mine = [...(present?.plan.portals ?? [])].map((p) => p.key), used = same ? new Set(mine) : portals;
  const inPlan = g.list.filter((p) => p.zone && used.has(p.key)).length;
  const stats = { ...(same ? told(plan, old) : told(next, now)), zone: { ...zone, used: inPlan }, stopped: !!made.stopped,
    // most of what is left out is so for their links and portals
    blocked: !g.raze && type === 'star' && zone.portals - inPlan > zone.portals * 0.1 && zone.theirs + zone.links > 0 };
  const was = present && told(plan, old);
  if (same) return { same, next: { shapes, route, area: area(shapes) }, stats, was, lost: null, ask: false };
  const had = new Set(links.keys()), marks = up.filter(([a, b]) => !ids.has(linkKey(a, b))).length;
  const lost = {
    edits, marks, order: order?.kept === false ? order : null, late, edges,
    arrows: [...arrows.keys()].filter((id) => !pins.has(id)).length,
    gone: [...had].filter((id) => !ids.has(id)).length, added: [...ids].filter((id) => !had.has(id)).length,
  };
  return { same, next: { ...next, area: area(next.shapes) }, stats, was, lost, ask: !!present && (!!edits || marks > 0) };
}

const noSkips = (route) => (openRoute(route).skip.size ? changeRoute(route, (o) => { o.skip.clear(); }) : route);
const spotOf = ({ lat, lng, id, name }) => ({ lat, lng, ...(id && { id }), ...(name && { name }) });
// round the anchor from p to q: which way is the shorter
function turnOf(g, p, q) {
  const o = g.xy[g.base[0]], [a, b] = [g.xy[p], g.xy[q]];
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]) > 0 ? 1 : -1;
}
function mostOf(shapes) {
  const n = new Map();
  for (const { color } of shapes) if (color) n.set(color, (n.get(color) ?? 0) + 1);
  return [...n].reduce((a, b) => (b[1] > (a?.[1] ?? 0) ? b : a), null)?.[0];
}
// The anchor or the base is another one now: of the thrown links those stay that join portals of the
// new drawing or are a side of its fields, the rest are the map's
function fitting(g, made) {
  const own = new Set(g.base), key = (i, j) => (i < j ? i + '|' + j : j + '|' + i), old = new Set(g.thrown.map((t) => key(...t)));
  for (const [i, j] of made.throws) if (!old.has(key(i, j))) { own.add(i); own.add(j); }
  const sides = ([a, b, c]) => [key(a, b), key(b, c), key(c, a)], needed = new Set(made.fields.slice(made.early).flatMap(sides));
  const out = new Set(g.thrown.filter(([i, j]) => !(own.has(i) && own.has(j)) && !needed.has(key(i, j))).map((t) => key(...t)));
  // a field that closed before with one of those isn't the plan's
  return { ...made, throws: made.throws.filter((t) => !out.has(key(...t))), fields: made.fields.filter((v, k) => k >= made.early || !sides(v).some((id) => out.has(id))) };
}
