// A plan worked out by its parameters: the plan as it is and a load of the map → the plan as it
// would be, what of the player's goes with the old one, and whether to ask. Pure, and runs in
// the worker (calc-worker.js): putting off again what was put off takes a third of a second a
// link. No DOM and no map here.
//
// The drawing is what is worked out here: by the parameters, the map and what is thrown already. Who throws, where
// to begin and in what order is of its steps («Шаги»), and no drawing is chosen by it: two of them are compared as the
// app alone would throw them (alone).
//
// Kept through a new calculation: the thrown links and the way they were thrown, the arrows,
// roles, links left out, what to take down, where to begin and to finish, colours; the links
// put off are put off anew; the player's own order if it costs no field (keepOwn). The fields
// are always counted by planSteps(), as «Шаги» does.
//
// Of a drawing made by these very parameters the best goes on (plan-worth.js): the new one, the one there
// is, or what can still be built of that one. One of as many fields as possible is good for any parameters that
// allow it, and what they allow of it is a drawing too.
import { coordKey, linkKey } from '../game/link-rules.js';
import { calcGround } from './calc-base.js';
import { allowed, fitting, Refusal, refuse, typed, whoOf, without } from './calc-common.js';
import { calcShapes } from './calc-shapes.js';
import { MAKERS } from './calc-types.js';
import { dropArrows, pinArrows } from './plan-edits.js';
import { figures, handEdits } from './plan-figures.js';
import { cleanShapes, DEF_COLOR, drawingRev, eachSide, sideIds } from './plan-format.js';
import { cleanRecipe, heldOf, LIMITS, linksHash, rebased, recipeHash, recipeHashes, seenOf, tooWide, workedOut, zonesOf } from './plan-recipe.js';
import { calcOf, changeRoute, copyOrder, openRoute, routeOf } from './plan-route.js';
import { planSteps } from './plan-steps.js';
import { KINDS } from './plan-types.js';
import { putOff } from './plan-ways.js';
import { round6 } from './plan-text.js';
import { inRing } from './ring.js';
import { compareWorth, worthOf } from './plan-worth.js';

// The player's own order and a new calculation: it stays if with it no field is lost and
// no more throws can't be made; the way is the player's
const keepOwn = (own, calc) => own.fields >= calc.fields && own.bars.size <= calc.bars.size;

// The anchors against the map: one that is gone from the game. Those the app has picked are picked anew. A load that
// is not whole tells nothing
function whichStand(type, recipe, { portals, shown }) {
  const { anchors, picks } = KINDS[type];
  if (anchors && !picks && !recipe.base.length) refuse('gone', { who: whoOf(type), none: !recipe.anchor });
  if (!recipe.base.length || shown === 0) return recipe;
  const spot = (p) => round6(p.lat) + ',' + round6(p.lng), there = new Set(portals.map(spot)), base = recipe.base.filter((p) => !p.auto || there.has(spot(p)));
  const k = base.findIndex((p) => !there.has(spot(p)));
  if (k >= 0) refuse('gone', { who: whoOf(type), k, name: base[k].name });
  return base.length < recipe.base.length ? { ...recipe, base } : recipe;
}
// what the zones have or lack
function check(type, recipe, g) {
  const max = LIMITS[type], { picks } = KINDS[type], km = tooWide(type, zonesOf(recipe)), { all, theirs, under } = g.zoned;
  if (km) refuse('size', { km, max: max.km });
  if (KINDS[type].zones.holds) { const p = g.base.map((i) => g.list[i]).find((q) => !q.zone); if (p) refuse('outside', { name: p.name }); }
  const n = g.zoned.taken;
  if (n > max.portals) refuse('many', { n, max: max.portals });
  if (picks && !recipe.base.length && n > picks) refuse('pick', { n, max: picks });
  g.base.forEach((i, k) => {
    const p = g.list[i], who = whoOf(type);
    if (p.theirs && !g.raze) refuse('enemy', { who, name: p.name });
    if (g.lost(i)) refuse('under', { who, k, name: p.name, raze: g.raze });
  });
  const inside = g.base.filter((i) => g.list[i].zone).length, need = 3 - g.base.length, free = n - inside;
  if (free < need) refuse('few', { n: all });
  if (!g.raze && free - theirs < need) refuse('taken', { n: all, theirs });
  if (under && free - theirs * !g.raze - under < need) refuse('covered', { n: all, under, ...(theirs && !g.raze && { theirs }) });
}

// The drawing the parameters give, on the map of the ground → as make() of calc-types.js; input: what that takes; rebased(recipe):
// it goes with another anchor than the drawing there is
function draw({ recipe, ground, rebased: moved, ...input }) {
  const maker = MAKERS[recipe.type], first = ground(recipe);
  check(recipe.type, recipe, first);
  const got = maker.make({ ...input, g: first, recipe, ground }), { g } = got;
  if (!got.made) return got;
  const made = g.thrown.length && moved(got.recipe) ? fitting(g, got.made) : got.made;
  // with an anchor under a field what is thrown already may be all there is
  if (!made.throws.length || (made.throws.length <= g.thrown.length && g.base.some(g.shut))) without(g, ...maker.nothing(g));
  return { ...got, made };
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
  const { type } = recipe, maker = MAKERS[type], { long } = maker, parts = !!maker.parts?.(recipe), { shapes, route = null } = plan;
  const stock = keys ? (id) => keys.get(id) ?? 0 : undefined, spare = recipe.out.map(coordKey);
  recipe = whichStand(type, recipe, data);
  const count = (it) => planSteps({ shapes: it.shapes, route: it.route, thrown, hold, tasks, faction, data, stock, spare });
  const free = (it) => planSteps({ shapes: it.shapes, route: it.route, thrown, tasks, faction, data, stock, spare });
  // the links left out counted too: the worth of a drawing is without them
  const whole = (it) => ({ shapes: it.shapes, route: noSkips(it.route) });
  const present = shapes.length ? count(plan) : null, open = openRoute(route);
  // what stands of the plan, in the order it was thrown, the way the map has it
  const map = new Map(data.links.filter((l) => l.faction === faction).map((l) => [linkKey(l.a, l.b), l])), links = new Map([...(present?.plan.links ?? []), ...(present?.plan.skipped ?? [])].map((e) => [e.id, e]));
  const up = (present?.marks ?? []).map((id) => { const l = map.get(id), e = links.get(id); return l ? [l.a, l.b] : [e.from, e.to]; });
  // In a plan of before every side has an arrow: the app's, there is no telling which are the player's
  const calculated = workedOut(plan.area), arrows = new Map(calculated ? [...links.values()].filter((e) => e.pin).map((e) => [e.id, e.pin.key]) : []);
  const ground = (r, map = data) => calcGround({ type, recipe: r, data: map, faction, thrown: up });
  const mine = [...new Set([...links.values()].flatMap((e) => [e.a.key, e.b.key]))];
  const unchanged = plan.area?.made?.[1] === recipeHash(recipe); // the drawing was made by these parameters
  // made in another way of the same type («Один проход», say): that drawing is nothing to begin with
  const otherWay = KINDS[type].own.some(({ key, control }) => control?.list?.some(([v]) => v !== recipe[key] && plan.area?.made?.[1] === recipeHash({ ...recipe, [key]: v })));
  // nothing but a parameter that is a number was changed
  const stepped = unchanged || KINDS[type].own.some(({ key, control }) => control?.scale && Array.from({ length: control.scale.most - control.scale.least + 1 }, (_, i) => control.scale.least + i).some((v) => plan.area?.made?.[1] === recipeHash({ ...recipe, [key]: v })));
  const drawn = (r, tell, more, of = shapes) => draw({ recipe: r, ground, stock, links: otherWay ? [] : [...links.values()], search: { fresh: anew || unchanged, again: anew && unchanged, step: stepped, ...more }, was: mine, shapes: of, rebased: (x) => rebased(plan.area, x), progress: tell });
  // what comes of the same parameters with the links in the way taken down, or null
  const razed = (r, tell) => { try { const got = drawn({ ...r, capture: true }, tell, { fresh: true }); return got.made && got; } catch (error) { if (error instanceof Refusal) return null; throw error; } };

  const helped = (code) => (!recipe.capture && ['taken', 'covered', 'enemy', 'under', 'base', 'layers'].includes(code) ? { helps: !!razed(recipe) } : {});
  // the share of it all that the drawing takes
  const main = long ? 0.85 : 0.6;
  let fresh;
  try { fresh = drawn(recipe, (x) => progress?.(x * main)); } catch (error) {
    if (error instanceof Refusal) Object.assign(error.told, helped(error.told.code));
    throw error;
  }
  const { g } = fresh, raze = g.raze;
  recipe = fresh.recipe;
  const fieldM = maker.fieldM?.(recipe, g), isBetter = (x, y) => compareWorth(x, y, fieldM) < 0;
  progress?.(long ? main + 0.03 : 0.7);

  // ---- the plan of a drawing ----
  const ink = new Map();
  eachSide(shapes, (id, s, i) => { if (s.nitc?.ink?.[i]) ink.set(id, s.nitc.ink[i]); });
  // as it is to be thrown by the player's word, and the drawing alone, whatever that is
  const worth = (it, now) => worthOf(count, whole(it), raze, now, openRoute(it.route).skip);
  const alone = (it) => worthOf(free, whole(unsaid(it, calculated)), raze, undefined, openRoute(it.route).skip);
  // stays: it is of the drawing there is, and so is the order
  function dress(made, stays = false) {
    let drawing = calcShapes(g, made, { color: mostOf(shapes) ?? color, ink });
    const calc = calcOf(drawing), ids = new Set(calc.keys()), portals = new Set([...ids].flatMap((id) => id.split('|'))), upIds = new Set(up.map(([a, b]) => linkKey(a, b)).filter((id) => ids.has(id)));
    // an arrow stays with its link; one against a link thrown is turned
    let pins = new Map([...arrows].filter(([id]) => ids.has(id) && !upIds.has(id)));
    const throwsOut = (p) => open.roles.get(p) === 'out', takesIn = (p) => open.roles.get(p) === 'in';
    for (const id of upIds) {
      const { from } = calc.get(id), to = id.split('|').find((k) => k !== from), against = (throwsOut(to) || takesIn(from)) && !(throwsOut(from) || takesIn(to));
      if (arrows.has(id) || against) pins.set(id, from);
    }
    const bareOne = drawing;
    drawing = pinArrows(bareOne, pins);
    // what is said of a portal or a link goes with it, of a side that stood before the plan too: it may fall
    const sides = sideIds(drawing);
    const lost = { roles: 0, away: [], skips: [...open.skip].filter((id) => !sides.has(id)).length, late: 0, edges: [], order: null };
    const kept = changeRoute(routeOf(route, sides), (o) => {
      for (const p of [...o.roles.keys()]) if (!portals.has(p)) { o.roles.delete(p); lost.roles++; }
      for (const k of ['start', 'end']) if (o[k] && !portals.has(o[k])) { o[k] = null; lost.away.push(k); }
    });
    const free = changeRoute(kept, (o) => { o.steps = null; o.auto = false; o.late.clear(); });
    const first = stays ? kept : free;
    let next = { shapes: drawing, route: first }, told = worth(next);
    // where the order has no room for the arrows those stay that go its way
    const said = pins, fit = new Map([...pins].filter(([id, from]) => calc.get(id).from === from));
    if (told.bars.size && fit.size < pins.size) {
      const it = { ...next, shapes: pinArrows(bareOne, fit) }, got = worth(it);
      if (got.bars.size < told.bars.size) { next = it; told = got; pins = fit; drawing = it.shapes; }
    }
    // where to begin and to finish is the player's word too, but not where it leaves throws that can't be made
    for (const out of told.bars.size ? [['end'], ['start'], ['start', 'end']] : []) {
      if (!told.bars.size || !out.every((k) => openRoute(first)[k])) continue;
      const it = { ...next, route: changeRoute(first, (o) => { for (const k of out) o[k] = null; }) }, got = worth(it);
      if (got.bars.size < told.bars.size) { next = it; told = got; lost.edges = out; }
    }
    // it may have been that place alone that left the arrows no room
    if (lost.edges.length && pins !== said) {
      const it = { ...next, shapes: pinArrows(bareOne, said) }, got = worth(it);
      if (got.bars.size <= told.bars.size) { next = it; told = got; pins = said; drawing = it.shapes; }
    }
    if (stays) { /* the links put off are where they were */ } else if (open.steps && !open.auto) {
      const own = openRoute(kept).steps && worth({ shapes: drawing, route: kept });
      if (own && keepOwn(own, told)) { next = { ...next, route: kept }; told = own; }
      else lost.order = own ? { fields: Math.max(0, told.fields - own.fields), bad: own.bars.size } : { fields: 0, bad: 0 };
    } else for (const id of openRoute(kept).late) {
      const it = { shapes: next.shapes, route: next.route, thrown, hold, tasks, faction, data, stock, spare }, at = planSteps(it), s = at.steps.find((x) => x.todo.some((e) => e.id === id));
      if (!s) continue;
      const got = putOff(it, at, s, s.todo.find((e) => e.id === id));
      if (got.why) lost.late++; else { next = got.change; told = null; }
      progress?.(0.9);
    }
    next.shapes = cleanShapes(copyOrder(next.shapes, next.route)); // as the storage will have it
    told ??= worth(next);
    return { next, told, value: alone(next), lost, ids, pins, portals };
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
      const got = dress(made, stays), todo = todoOf(got.value.now), next = parts ? fine(todo) : todo;
      if (next.length === todo.length && (!got.value.bars.size || next.length >= throws.length)) return got;
      throws = next;
    }
  }
  const todoOf = (now) => now.steps.flatMap((s) => s.todo);
  const fine = (list) => allowed(recipe, list);

  let best = fresh.made && dress(fresh.made);
  progress?.(long ? main + 0.07 : 0.85);
  // ---- against the one there is ----
  const edits = handEdits(plan), had = present && alone(plan), old = present && worth(plan, open.skip.size ? undefined : present);
  const better = !!best && (!had || isBetter(best.value, had));
  // A portal left out may have links of the plan that were thrown before. Once they have fallen they are to be thrown again, and
  // not to it: the drawing there is won't do
  const parted = (list) => list.filter(({ from, to }) => !spare.includes(from.key) && !spare.includes(to.key));
  const back = !!present && !edits && !parts && parted(todoOf(present)).length < todoOf(present).length;
  // what the parameters allow of it, and whether that is all
  const left = back ? parted(todoOf(had.now)) : parts && present && !edits ? fine(todoOf(had.now)) : null, plain = !!present && !edits && !back && (parts ? fine(todoOf(present)).length === todoOf(present).length : unchanged);
  let same = plain && !better;
  if (!maker.whole && (plain ? had.bars.size : left?.length)) {
    const tries = [rest(left ?? todoOf(had.now), true)];
    // a throw the order alone is in the way of may be made from the other end or in another order
    const every = free(whole(unsaid(plan, calculated))), late = new Set(every.total.bad.filter(({ by }) => by.cover).map(({ e }) => e.id));
    if (late.size) tries.push(rest((parts ? fine : parted)(todoOf(every).filter((e) => late.has(e.id) || !had.bars.has(e.id))), false));
    for (const less of tries) if (less && (!best || isBetter(less.value, best.value)) && (!plain || isBetter(less.value, had))) { best = less; same = false; }
    if (best && tries.includes(best) && maker.follows?.(recipe)) {
      const got = drawn(recipe, undefined, undefined, best.next.shapes).made, more = got && dress(got);
      if (more && isBetter(more.value, best.value)) best = more;
    }
  }
  // No drawing comes of it, but the one there is can be thrown to the end: over a link that only passes, say
  if (!best) {
    same = !!present && !back && (!edits || edits === 'order') && !had.bars.size && fine(todoOf(present)).length === todoOf(present).length;
    if (!same) refuse(fresh.none, helped(fresh.none));
  }
  const { next, ids, pins, portals, lost: gone } = best ?? {};
  const begun = thrown.length || tasks.size || hold?.size;
  const area = (list, of, way) => cleanRecipe({ ...recipe, ...(KINDS[type].anchors === 1 && { anchor: recipe.base[0].id ?? '' }), made: [linksHash(list), ...recipeHashes(recipe)], seen: raze ? seenOf(of.hurdles, when) : null, held: heldOf(recipe, g.zoned.all, begun ? null : { rev: drawingRev(list, way), path: of.total.path }) });
  // the numbers of «Шаги»; less: the fields the links left out cost
  const told = (it, now, all) => { const got = figures(now, recipe); return { ...got, less: got.skipped ? all().total.fields - got.fields : 0 }; };
  // the steps with the links left out: often there already
  const counted = (it, value) => (openRoute(it.route).skip.size || value.bars.size ? count(it) : value.now);
  // of several zones those the drawing has nothing of
  const bare = (used) => { const zones = zonesOf(recipe), spots = g.list.filter((p) => used.has(p.key)); return zones.length > 1 ? zones.map(inRing).flatMap((has, k) => (spots.some(has) ? [] : [k])) : []; };
  const zone = { portals: g.zoned.all, theirs: g.zoned.theirs, links: g.zoned.links, under: g.zoned.under };
  const used = same ? new Set(mine) : portals, inPlan = g.list.filter((p) => p.zone && used.has(p.key)).length;
  const was = present && { ...told(plan, present, () => count(whole(plan))), barred: old.bars.size, can: old.fields };
  const then = same ? present : counted(next, best.told), now = same ? was : told(next, then, () => count(whole(next)));
  // would there be more with the links in the way taken down
  const more = !raze && zone.theirs + zone.links > 0 && inPlan < zone.portals ? razed(recipe, () => progress?.(0.9)) : null;
  // the way of another drawing by the app's own order, of the one chosen without that
  const way = (made) => (made ? free({ shapes: calcShapes(g, made), route: null }) : (same ? had : best.value).now).total.path;
  const stats = { ...now, zone: { ...zone, used: inPlan }, bare: bare(used), stopped: !!fresh.made?.stopped, ...maker.told?.(g, then, ground, way, (x) => progress?.(0.9 + x / 10)), barred: same ? old.bars.size : best.told.bars.size,
    more: !!more && more.made.fields.length > now.fields };
  if (same) return { same, better, next: { shapes, route, area: area(shapes, then, route) }, stats, was, lost: null, ask: false };
  const marks = up.filter(([a, b]) => !ids.has(linkKey(a, b))).length;
  const lost = {
    edits, marks, ...gone,
    arrows: [...arrows.keys()].filter((id) => !pins.has(id)).length,
    gone: [...links.keys()].filter((id) => !ids.has(id)).length, added: [...ids].filter((id) => !links.has(id)).length,
  };
  return { same, better, next: { ...next, area: area(next.shapes, then, next.route), ...(KINDS[type].byHub && { hub: hubName(next.shapes, data.portals) }) }, stats, was, lost, ask: !!present && (!!edits || marks > 0) };
}

// The name of the portal with the most links, '' if it has none: a plan for as many fields as possible is called by it. Of
// equal ones that whose key comes first, the same each time
function hubName(shapes, portals) {
  const n = new Map();
  for (const key of [...sideIds(shapes)].flatMap((id) => id.split('|'))) n.set(key, (n.get(key) ?? 0) + 1);
  const [key] = [...n].reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a), ['', 0]);
  return portals.find((p) => coordKey(p) === key)?.name ?? '';
}
// without what the player says at «Шаги»: the drawing and the order it was worked out with
const unsaid = ({ shapes, route }, calculated) => ({ shapes: calculated ? dropArrows({ shapes }).shapes : shapes, route: changeRoute(route, (o) => { o.steps = o.start = o.end = null; o.auto = false; for (const k of ['roles', 'late', 'round']) o[k].clear(); }) });
const noSkips = (route) => (openRoute(route).skip.size ? changeRoute(route, (o) => { o.skip.clear(); }) : route);
function mostOf(shapes) {
  const n = new Map();
  for (const { color } of shapes) if (color) n.set(color, (n.get(color) ?? 0) + 1);
  return [...n].reduce((a, b) => (b[1] > (a?.[1] ?? 0) ? b : a), null)?.[0];
}
