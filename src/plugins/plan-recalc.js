// A plan worked out by its parameters: the plan as it is and a load of the map → the plan as it
// would be, what of the player's goes with the old one, and whether to ask. Pure, and runs in
// the worker (calc-worker.js): putting off again what was put off takes a third of a second a
// link. No DOM and no map here.
//
// Kept through a new calculation: the thrown links and the way they were thrown, the arrows,
// roles, links left out, what to take down, where to begin and to finish, colours; the links
// put off are put off anew; the player's own order if it costs no field (keepOwn). The fields
// are always counted by planSteps(), as «Земля» does.
//
// Of a drawing made by these very parameters the best goes on (plan-worth.js): the new one, the one there
// is, or what can still be built of that one. One of as many fields as possible is good for any parameters that
// allow it, and what they allow of it is a drawing too.
import { coordKey, linkKey } from '../game/link-rules.js';
import { calcGround } from './calc-base.js';
import { allowed, emptyShare, GUARD_MS, maximum } from './calc-max.js';
import { nest, pickAnchors } from './calc-nest.js';
import { calcShapes } from './calc-shapes.js';
import { fan, raysOf, wheel } from './calc-star.js';
import { pinArrows } from './plan-edits.js';
import { figures, handEdits } from './plan-figures.js';
import { cleanShapes, DEF_COLOR, eachSide, sideIds } from './plan-format.js';
import { cleanRecipe, LIMITS, linksHash, PICK_BOTH, rebased, recipeHash, recipeHashes, seenOf, tooWide, workedOut, zonesOf } from './plan-recipe.js';
import { calcOf, changeRoute, copyOrder, openRoute, routeOf } from './plan-route.js';
import { planSteps } from './plan-steps.js';
import { putOff } from './plan-ways.js';
import { round6 } from './plan-text.js';
import { inRing } from './ring.js';
import { compareWorth, worthOf } from './plan-worth.js';

// The player's own order and a new calculation: it stays if with it no field is lost and
// no more throws can't be made; the way is the player's
const keepOwn = (own, calc) => own.fields >= calc.fields && own.bars.size <= calc.bars.size;

// as many fields as possible take long to be found: only whether there are any, and about how many
const ROUGH = { rough: true, effort: 0.01 };
// The share of the fields that has to come of going round, by a rough look, for it to be worked out in full, too
const CLOSE = 0.8, FEW = 30;

class Refusal extends Error { constructor(code, more) { super(code); this.told = { code, ...more }; } }
const refuse = (code, more = {}) => { throw new Refusal(code, more); };

// The anchors against the map: one that is gone from the game. Those the app has picked are picked anew. A load that
// is not whole tells nothing
function whichStand(type, recipe, { portals, shown }) {
  if (type === 'star' && !recipe.base.length) refuse('gone', { who: 'hub', none: !recipe.anchor });
  if (!recipe.base.length || shown === 0) return recipe;
  const spot = (p) => round6(p.lat) + ',' + round6(p.lng), there = new Set(portals.map(spot)), base = recipe.base.filter((p) => !p.auto || there.has(spot(p)));
  const k = base.findIndex((p) => !there.has(spot(p)));
  if (k >= 0) refuse('gone', { who: type === 'star' ? 'hub' : 'anchor', k, name: base[k].name });
  return base.length < recipe.base.length ? { ...recipe, base } : recipe;
}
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
    if (g.lost(i)) refuse('under', { who, k, name: p.name, raze: g.raze });
  });
  const inside = g.base.filter((i) => g.list[i].zone).length, need = type === 'star' ? 2 : 3 - g.base.length, free = n - inside;
  if (free < need) refuse('few', { n: all });
  if (!g.raze && free - theirs < need) refuse('taken', { n: all, theirs });
  if (under && free - theirs * !g.raze - under < need) refuse('covered', { n: all, under, ...(theirs && !g.raze && { theirs }) });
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

// Nothing comes of the parameters: an anchor under a field of one's own is the first to be told of
const without = (g, code, more) => { const k = g.base.findIndex(g.shut); refuse(...(k < 0 ? [code, more] : ['under', { who: g.type === 'star' ? 'hub' : 'anchor', k, name: g.list[g.base[k]].name }])); };

// The drawing the parameters give, on the map of the ground. → {g, made: run() of calc-base.js, recipe:
// with the anchors picked; none: instead of made, why there is no drawing of as many fields as possible}. For as many fields as possible: search — as maximum() has it, links: of the drawing there is
function draw({ recipe, ground, start, was, round, links, search, rebased: moved, progress }) {
  const { type } = recipe;
  let g = ground(recipe), made;
  check(type, recipe, g);
  if (type === 'nest' && recipe.base.length < 2) {
    const got = pickAnchors(g, progress);
    if (!got) without(g, 'layers');
    recipe = { ...recipe, base: got.map((i, k) => recipe.base[k] ?? { ...spotOf(g.list[i]), auto: true }) };
    g = ground(recipe);
  }
  const at = (key) => g.index.get(key) ?? -1, from = start ? at(start) : -1;
  if (type === 'nest') {
    // the vertices of before for as many fields, not for fewer
    const [kept, any] = [new Set(was.map(at)), undefined].map((old) => { const it = nest(g, { tie: recipe.tie, start: from, was: old }); return it && full(g, it); });
    made = any?.fields.length > kept?.fields.length ? any : kept;
    if (!made) without(g, g.base.length === 2 && !g.up(...g.base) && !g.can(...g.base, false) && !g.can(...[...g.base].reverse(), false) ? 'base' : 'layers');
  } else if (type === 'max') {
    const from = links.map((e) => [at(e.a.key), at(e.b.key)]).filter((t) => t.every((i) => i >= 0));
    const round = search.stock && !search.rough && g.raze && g.zoned.theirs + g.zoned.links > 0 ? ground({ ...recipe, capture: false }) : null, part = round ? 0.6 : 1;
    made = maximum(g, { ...search, from: from.length ? from : null, fresh: search.fresh || !from.length, guard: GUARD_MS * part, progress: (x) => progress?.(x * part) });
    // The keys share out by chance: with little in the way there may come more of going round it. That is worked
    // out where a rough look says it may be so, and on a few portals always: there is time for both
    if (made && round && (g.n <= FEW || maximum(round, { stock: search.stock, fresh: true, ...ROUGH })?.fields.length >= made.fields.length * CLOSE)) {
      const got = maximum(round, { ...search, fresh: true, guard: GUARD_MS * (1 - part), progress: (x) => progress?.(part + (1 - part) * x) });
      const same = got && g.run(got.throws.slice(round.thrown.length).map((t) => t.map((i) => at(round.list[i].key))));
      if (same && !same.gone.length && !same.turned && same.fields.length > made.fields.length) made = { ...same, stopped: got.stopped };
    }
    // is it the keys
    if (!made) return { g, recipe, made, none: search.stock && maximum(g, { fresh: true, ...ROUGH }) ? 'keys' : 'fields' };
  } else {
    const rays = raysOf(g).length;
    if (rays < 2) without(g, 'rays', { n: rays });
    const now = recipe.way === 'fan' && round(g.list[g.base[0]].key)?.map(at);
    made = recipe.way === 'fan' ? fan(g, { start: from, now: now && now.every((i) => i >= 0) ? [now[0], turnOf(g, ...now)] : null }) : wheel(g);
    if (!made?.fields.length) without(g, 'rays', { n: rays });
    made = full(g, made);
  }
  if (g.thrown.length && moved(recipe)) made = fitting(g, made);
  // with an anchor under a field what is thrown already may be all there is
  if (!made.throws.length || (made.throws.length <= g.thrown.length && g.base.some(g.shut))) without(g, type === 'nest' ? 'layers' : 'rays', { n: raysOf(g).length });
  return { g, made, recipe };
}

// input: {recipe: the parameters now (plan-recipe.js), all said; plan: {shapes, route, area};
// data; faction; thrown, hold, tasks: as planSteps() takes them; keys: portal's id → how many in hand,
// null: not known; color: for a plan without shapes; anew: it is «Пересчитать», so as many fields as possible are
// looked for from nothing, too; at: when it is}. progress(0…1).
// → {error: {code, …, helps: taking down would}} or {same: nothing better was found, the plan is as it was;
// next: {shapes, route, area, hub: the name of the portal with the most links, for as many fields as possible}; stats, was: of the plan now and before, null: it was empty; better: the new one
// is; lost: what of the player's goes; ask}
export function recalc(input, progress) {
  try { return work(input, progress); } catch (error) {
    if (error instanceof Refusal) return { error: error.told };
    throw error;
  }
}

function work({ recipe, plan, data, faction, thrown = [], hold, tasks = new Map(), keys = null, color = DEF_COLOR, anew = false, at: when = 0 }, progress) {
  const { type } = recipe, max = type === 'max', { shapes, route = null } = plan;
  const stock = keys ? (id) => keys.get(id) ?? 0 : undefined, owned = max && recipe.owned;
  if (owned && !keys) refuse('stock');
  recipe = whichStand(type, recipe, data);
  const count = (it) => planSteps({ shapes: it.shapes, route: it.route, thrown, hold, tasks, faction, data, stock });
  // the links left out counted too: the worth of a drawing is without them
  const whole = (it) => ({ shapes: it.shapes, route: noSkips(it.route) });
  const present = shapes.length ? count(plan) : null, open = openRoute(route);
  // what stands of the plan, in the order it was thrown, the way the map has it
  const map = new Map(data.links.filter((l) => l.faction === faction).map((l) => [linkKey(l.a, l.b), l])), links = new Map([...(present?.plan.links ?? []), ...(present?.plan.skipped ?? [])].map((e) => [e.id, e]));
  const up = (present?.marks ?? []).map((id) => { const l = map.get(id), e = links.get(id); return l ? [l.a, l.b] : [e.from, e.to]; });
  // In a plan of before every side has an arrow: the app's, there is no telling which are the player's
  const arrows = new Map(workedOut(plan.area) ? [...links.values()].filter((e) => e.pin).map((e) => [e.id, e.pin.key]) : []);
  const ground = (r) => calcGround({ type, recipe: r, data, faction, roles: open.roles, arrows, thrown: up });
  const mine = [...new Set([...links.values()].flatMap((e) => [e.a.key, e.b.key]))];
  const unchanged = plan.area?.made?.[1] === recipeHash(recipe); // the drawing was made by these parameters
  const drawn = (r, tell, more, of = shapes) => draw({ recipe: r, ground, links: [...links.values()], search: { stock: owned ? stock : null, fresh: anew || unchanged, ...more }, start: up.length ? null : open.start, was: mine, round: (hub) => roundOf(of, hub), rebased: (x) => rebased(plan.area, x), progress: tell });
  // what comes of the same parameters with the links in the way taken down, or null; as many fields as possible
  // take long to be found, so there it is only whether there are any
  const razed = (r, tell) => { try { const got = drawn({ ...r, capture: true }, tell, { fresh: true, ...ROUGH }); return got.made && got; } catch (error) { if (error instanceof Refusal) return null; throw error; } };

  const helped = (code) => (!recipe.capture && ['taken', 'covered', 'enemy', 'under', 'base', 'layers', 'rays', 'fields', 'keys'].includes(code) ? { helps: !!razed(recipe) } : {});
  // the share of it all that the drawing takes; by the keys in hand what taking down would give is looked at in the end
  const main = max ? (owned && !recipe.capture ? 0.65 : 0.85) : 0.6;
  let fresh;
  try { fresh = drawn(recipe, (x) => progress?.(x * main)); } catch (error) {
    if (error instanceof Refusal) Object.assign(error.told, helped(error.told.code));
    throw error;
  }
  const { g } = fresh, raze = g.raze;
  recipe = fresh.recipe;
  progress?.(max ? main + 0.03 : 0.7);

  // ---- the plan of a drawing ----
  const ink = new Map();
  eachSide(shapes, (id, s, i) => { if (s.nitc?.ink?.[i]) ink.set(id, s.nitc.ink[i]); });
  const worth = (it, now) => worthOf(count, whole(it), raze, now, openRoute(it.route).skip);
  // how much of what the player asked for the steps have; what is thrown has begun without it
  const heed = (now) => {
    const list = now.steps.filter((s) => s.todo.length), first = now.steps.find((s) => !s.done);
    return (!up.length && !!open.start && first?.portal.key === open.start) + (!!open.end && list.at(-1)?.portal.key === open.end);
  };
  // stays: it is of the drawing there is, and so is the order
  function dress(made, stays = false) {
    let drawing = calcShapes(g, made, { color: mostOf(shapes) ?? color, ink });
    const calc = calcOf(drawing), ids = new Set(calc.keys()), portals = new Set([...ids].flatMap((id) => id.split('|'))), upIds = new Set(up.map(([a, b]) => linkKey(a, b)).filter((id) => ids.has(id)));
    // an arrow stays with its link unless the order has no room for it; one against a link thrown is turned
    const pins = new Map([...arrows].filter(([id, from]) => ids.has(id) && !upIds.has(id) && calc.get(id).from === from));
    const throwsOut = (p) => open.roles.get(p) === 'out', takesIn = (p) => open.roles.get(p) === 'in';
    for (const id of upIds) {
      const { from } = calc.get(id), to = id.split('|').find((k) => k !== from), against = (throwsOut(to) || takesIn(from)) && !(throwsOut(from) || takesIn(to));
      if (arrows.has(id) || against) pins.set(id, from);
    }
    drawing = pinArrows(drawing, pins);
    // what is said of a portal or a link goes with it, of a side that stood before the plan too: it may fall
    const sides = sideIds(drawing);
    const lost = { roles: 0, away: [], skips: [...open.skip].filter((id) => !sides.has(id)).length, late: 0, edges: [], order: null };
    const kept = changeRoute(routeOf(route, sides), (o) => {
      for (const p of [...o.roles.keys()]) if (!portals.has(p)) { o.roles.delete(p); lost.roles++; }
      for (const k of ['start', 'end']) if (o[k] && !portals.has(o[k])) { o[k] = null; lost.away.push(k); }
    });
    const free = changeRoute(kept, (o) => { o.steps = null; o.auto = false; o.late.clear(); });
    const first = stays ? kept : free;
    let next = { shapes: drawing, route: first }, value = worth(next);
    // where to begin and to finish is the player's word too, but not where it leaves throws that can't be made
    for (const out of value.bars.size ? [['end'], ['start'], ['start', 'end']] : []) {
      if (!value.bars.size || !out.every((k) => openRoute(first)[k])) continue;
      const it = { ...next, route: changeRoute(first, (o) => { for (const k of out) o[k] = null; }) }, got = worth(it);
      if (got.bars.size < value.bars.size) { next = it; value = got; lost.edges = out; }
    }
    if (stays) { /* the links put off are where they were */ } else if (open.steps && !open.auto) {
      const own = openRoute(kept).steps && worth({ shapes: drawing, route: kept });
      if (own && keepOwn(own, value)) { next = { ...next, route: kept }; value = own; }
      else lost.order = own ? { fields: Math.max(0, value.fields - own.fields), bad: own.bars.size } : { fields: 0, bad: 0 };
    } else for (const id of openRoute(kept).late) {
      const it = { shapes: next.shapes, route: next.route, thrown, hold, tasks, faction, data, stock }, at = planSteps(it), s = at.steps.find((x) => x.todo.some((e) => e.id === id));
      if (!s) continue;
      const got = putOff(it, at, s, s.todo.find((e) => e.id === id));
      if (got.why) lost.late++; else { next = got.change; value = null; }
      progress?.(0.9);
    }
    next.shapes = cleanShapes(copyOrder(next.shapes, next.route)); // as the storage will have it
    value ??= worth(next);
    return { next, value: { ...value, heed: heed(value.now) }, lost, ids, pins, portals };
  }
  // What can still be built of the drawing there is, by its throws in their order, and is still of its type
  // (typed). Where a throw left out makes another one impossible, that one goes too, and so on. stays: the
  // order is as it is said. → dress(), or null: no field is left
  function rest(throws, stays) {
    const at = (p) => g.index.get(p.key) ?? -1;
    for (;;) {
      const made = typed(g, throws.map((e) => [at(e.from), at(e.to)]).filter(([i, j]) => i >= 0 && j >= 0), { sure: true, bare: true });
      if (!made.fields.length) return null;
      // one that goes from its other end now may be short of a key there
      const got = dress(made, stays), todo = todoOf(got.value.now), next = max ? fine(todo) : todo;
      if (next.length === todo.length && (!got.value.bars.size || next.length >= throws.length)) return got;
      throws = next;
    }
  }
  const todoOf = (now) => now.steps.flatMap((s) => s.todo);
  const idOf = new Map(data.portals.map((p) => [coordKey(p), p.id])), fine = (list) => allowed(recipe, list, owned ? (key) => (idOf.has(key) ? stock(idOf.get(key)) : 0) : null);

  let best = fresh.made && dress(fresh.made);
  progress?.(max ? main + 0.07 : 0.85);
  // ---- against the one there is ----
  const edits = handEdits(plan), old = present && worth(plan, open.skip.size ? undefined : present), had = old && { ...old, heed: heed(old.now) };
  const better = !!best && (!had || compareWorth(best.value, had) < 0);
  // what the parameters allow of it, and whether that is all
  const left = max && present && !edits ? fine(todoOf(had.now)) : null, plain = !!present && !edits && (max ? fine(todoOf(present)).length === todoOf(present).length : unchanged);
  let same = plain && !better;
  if (plain ? had.bars.size : left?.length) {
    const tries = [rest(left ?? todoOf(had.now), true)];
    // a throw the order alone is in the way of may be made from the other end or in another order
    const every = open.skip.size ? count(whole(plan)) : present, late = new Set(every.total.bad.filter(({ by }) => by.cover).map(({ e }) => e.id));
    if (late.size) tries.push(rest((max ? fine : (list) => list)(todoOf(every).filter((e) => late.has(e.id) || !had.bars.has(e.id))), false));
    for (const less of tries) if (less && (!best || compareWorth(less.value, best.value) < 0) && (!plain || compareWorth(less.value, had) < 0)) { best = less; same = false; }
    // a fan goes round as the one there is: what is left of it may go another way, and more may come of that
    if (best && tries.includes(best) && recipe.way === 'fan') {
      const got = drawn(recipe, undefined, undefined, best.next.shapes).made, more = got && dress(got);
      if (more && compareWorth(more.value, best.value) < 0) best = more;
    }
  }
  // No drawing comes of it, but the one there is can be thrown to the end: over a link that only passes, say
  if (!best) {
    same = !!present && (!edits || edits === 'order') && !had.bars.size && fine(todoOf(present)).length === todoOf(present).length;
    if (!same) refuse(fresh.none, helped(fresh.none));
  }
  const { next, ids, pins, portals, lost: gone } = best ?? {};
  const area = (list, of) => cleanRecipe({ ...recipe, ...(type === 'star' && { anchor: recipe.base[0].id ?? '' }), made: [linksHash(list), ...recipeHashes(recipe)], seen: raze ? seenOf(of.hurdles, when) : null });
  // the numbers of «Земля»; less: the fields the links left out cost
  const told = (it, now, all) => { const got = figures(now, recipe); return { ...got, less: got.skipped ? all().total.fields - got.fields : 0 }; };
  // the steps with the links left out: often there already
  const counted = (it, value) => (openRoute(it.route).skip.size || value.bars.size ? count(it) : value.now);
  // of several zones those the drawing has nothing of
  const bare = (used) => { const zones = zonesOf(recipe), spots = g.list.filter((p) => used.has(p.key)); return zones.length > 1 ? zones.map(inRing).flatMap((has, k) => (spots.some(has) ? [] : [k])) : []; };
  const zone = { portals: g.zoned.all, theirs: g.zoned.theirs, links: g.zoned.links, under: g.zoned.under };
  const used = same ? new Set(mine) : portals, inPlan = g.list.filter((p) => p.zone && used.has(p.key)).length;
  const was = present && { ...told(plan, present, () => count(whole(plan))), barred: had.bars.size, can: had.fields };
  const then = same ? present : counted(next, best.value), now = same ? was : told(next, then, () => count(whole(next)));
  // would there be more with the links in the way taken down
  const more = !raze && zone.theirs + zone.links > 0 && (max ? owned : inPlan < zone.portals) ? razed(recipe, (x) => progress?.(max ? main + 0.07 + (0.93 - main) * x : 0.9)) : null;
  // most of what is left empty of a zone of as many fields as possible is so for them, unless there are too few keys
  const empty = max && !owned && !raze && zone.theirs + zone.links > 0 && emptyShare(g, fresh.made?.fields ?? []) > 0.1;
  const stats = { ...now, zone: { ...zone, used: inPlan }, bare: bare(used), stopped: !!fresh.made?.stopped, empty, barred: same ? had.bars.size : best.value.bars.size,
    more: !!more && more.made.fields.length > now.fields };
  if (same) return { same, better, next: { shapes, route, area: area(shapes, then) }, stats, was, lost: null, ask: false };
  const marks = up.filter(([a, b]) => !ids.has(linkKey(a, b))).length;
  const lost = {
    edits, marks, ...gone,
    arrows: [...arrows.keys()].filter((id) => !pins.has(id)).length,
    gone: [...links.keys()].filter((id) => !ids.has(id)).length, added: [...ids].filter((id) => !links.has(id)).length,
  };
  return { same, better, next: { ...next, area: area(next.shapes, then), ...(max && { hub: hubName(next.shapes, data.portals) }) }, stats, was, lost, ask: !!present && (!!edits || marks > 0) };
}

// The name of the portal with the most links, '' if it has none: a plan for as many fields as possible is called by it. Of
// equal ones that whose key comes first, the same each time
function hubName(shapes, portals) {
  const n = new Map();
  for (const key of [...sideIds(shapes)].flatMap((id) => id.split('|'))) n.set(key, (n.get(key) ?? 0) + 1);
  const [key] = [...n].reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a), ['', 0]);
  return portals.find((p) => coordKey(p) === key)?.name ?? '';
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
const sideOf = (i, j) => (i < j ? i + '|' + j : j + '|' + i), sidesOf = ([a, b, c]) => [sideOf(a, b), sideOf(b, c), sideOf(c, a)];
// The throws as a figure of their type: in a star every portal has its link to the anchor, in a nest to
// both; one without it is out with all of its links but the thrown. bare: without the links that close
// nothing, too. → run() of calc-base.js
function typed(g, throws, { bare = false, ...how }) {
  const own = (p) => g.base.includes(p);
  for (;;) {
    const made = g.run(throws, how), there = new Set(made.throws.map((t) => sideOf(...t))), was = throws.length;
    const held = (p) => own(p) || g.base.every((q) => there.has(sideOf(p, q)) || g.up(p, q));
    throws = made.throws.slice(g.thrown.length).filter((t) => t.every(held));
    if (bare) {
      const sides = new Set(made.fields.flatMap(sidesOf)), closes = (t) => sides.has(sideOf(...t)), used = new Set(throws.filter(closes).flat());
      // a link to the anchor stays for the others of its portal
      throws = throws.filter((t) => closes(t) || t.every(own) || (t.some(own) && t.some((p) => !own(p) && used.has(p))));
    }
    if (throws.length === was) return made;
  }
}
// A throw of a new drawing that has come to nothing may leave its portal without the anchor
function full(g, made) {
  const kept = typed(g, made.throws.slice(g.thrown.length), { arrows: made.arrows !== false });
  return kept.throws.length < made.throws.length ? { ...made, ...kept } : made;
}
// The anchor or the base is another one now: of the thrown links those stay that join portals of the
// new drawing or are a side of its fields, the rest are the map's
function fitting(g, made) {
  const own = new Set(g.base), key = sideOf, old = new Set(g.thrown.map((t) => key(...t)));
  for (const [i, j] of made.throws) if (!old.has(key(i, j))) { own.add(i); own.add(j); }
  const sides = sidesOf, needed = new Set(made.fields.slice(made.early).flatMap(sides));
  const out = new Set(g.thrown.filter(([i, j]) => !(own.has(i) && own.has(j)) && !needed.has(key(i, j))).map((t) => key(...t)));
  // a field that closed before with one of those isn't the plan's
  return { ...made, throws: made.throws.filter((t) => !out.has(key(...t))), fields: made.fields.filter((v, k) => k >= made.early || !sides(v).some((id) => out.has(id))) };
}
