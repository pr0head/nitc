// «Не получается» of the linking: what can be done about a throw that can't be made —
// put off, thrown from the other end, left out — and about a link thrown to the wrong
// portal: gone round, or taken off with a virus. Each way is an edit of the plan
// (plan-edits.js) with its price in fields. The price is read off the steps as they come
// out of that very edit, so it is what the press brings: every field that closes counts,
// drawn as a triangle or not. No DOM here.
import { GAME } from '../config.js';
import { coordKey, linkKey, validPoint } from '../game/link-rules.js';
import { keepOrder, priceOf, setRaze, skipLinks, turnLink } from './plan-edits.js';
import { reach } from './link-plan.js';
import { changeRoute } from './plan-route.js';
import { planSteps } from './plan-steps.js';
import { inside } from './plan-sight.js';
import { remainingRoute } from './route-rest.js';

export const ROUND_MOST = 180; // links of a plan whose rest is counted anew

const idle = (s) => s.done || (!s.todo?.length && !s.stop);
const has = (s, e) => s.links.some((x) => x.id === e.id);
// the list without throw e; a step left with none is no more
const without = (steps, e) => steps.map((s) => (has(s, e) ? { ...s, links: s.links.filter((x) => x.id !== e.id) } : s)).filter((s) => s.stop || s.links.length);

function result(input, now, change, base = now.total.fields) {
  const after = planSteps({ ...input, ...change });
  return { change, after, fields: after.total.fields - base };
}

// The best of these places in the list for step x: the fewest throws that can't be made,
// then the most fields; of equal ones beside another step of its portal, if near(list, i)
// says so, then the last. → {i, list, bad, …} as reorder() has it, null: no place
function best(now, rest, x, from, near = () => false) {
  let top = null;
  for (let i = from; i <= rest.length; i++) {
    const got = { i, ...now.reorder([...rest.slice(0, i), x, ...rest.slice(i)]), near: near(rest, i) };
    const less = top && (got.bad.length - top.bad.length || top.fields - got.fields || top.near - got.near);
    if (!top || less <= 0) top = got;
  }
  return top;
}
// why there is no good place: the throw that can't be made then, and by what; the
// steps by their numbers of now
function hindrance(now, bad, e) {
  const { e: hit, by } = bad.find((b) => !now.total.bad.some((x) => x.e.id === b.e.id)) ?? bad[0];
  const at = by.cover && now.steps.find((s) => by.cover.links.some((x) => has(s, x)));
  return { why: hit.id === e.id ? 'cover' : 'other', n: at?.n ?? null, to: hit.to };
}

// Throw e of step s made later, by itself: {change, fields, after: the step it goes behind,
// null: the end of the list} or {why}
export function putOff(input, now, s, e) {
  const rest = without(now.steps, e), i = now.steps.indexOf(s);
  // not where it was: behind a step with something to do
  const first = s.todo.length > 1 ? i + 1 : rest.findIndex((x, k) => k >= i && !idle(x) && !has(s, x.links[0] ?? {})) + 1;
  if (!first) return { why: 'last' };
  const got = best(now, rest, { portal: s.portal, links: [e], bad: null, lost: [] }, first);
  if (got.bad.length > now.total.bad.length) return hindrance(now, got.bad, e);
  const behind = rest.slice(got.i).some((x) => !idle(x)) ? rest[got.i - 1] : null;
  return { ...result(input, now, keepOrder(input, got.steps, { app: true, late: e })), behind: behind && (now.steps.find((x) => x === behind) ?? s) };
}

// Throw e made from its other end, no sooner than step s: {change, fields} or {why}
export function throwBack(input, now, s, e) {
  const p = e.to;
  if (p.out >= GAME.outLinks) return { why: 'slots' };
  if (reach(p, e.len) === false) return { why: 'range' };
  const turned = { ...input, ...turnLink(input, e) }, i = now.steps.indexOf(s), rest = without(now.steps, e);
  const lone = { portal: p, links: [{ ...e, from: p, to: e.from }] };
  const mid = planSteps({ ...turned, ...keepOrder(turned, [...rest.slice(0, i), lone, ...rest.slice(i)]) });
  const x = mid.steps.find((t) => t.links.length === 1 && has(t, e)), list = mid.steps.filter((t) => t !== x && !(t.stop && t.done));
  const kin = (t) => !!t && !t.stop && !t.done && t.portal.key === p.key, near = (of, k) => kin(of[k - 1]) || kin(of[k]);
  const from = list.filter((t) => mid.steps.indexOf(t) < mid.steps.indexOf(x)).length;
  const got = best(mid, list, x, from, near);
  if (got.bad.length > now.total.bad.length) {
    const own = got.bad.find((b) => b.e.id === e.id);
    return own?.by.cover === null ? { why: 'covered' } : hindrance(now, got.bad, e);
  }
  // one stop at the portal, not two in a row
  const steps = [];
  for (const t of got.steps) {
    const last = steps.at(-1);
    if (last && kin(last) && kin(t) && (has(last, e) || has(t, e))) steps[steps.length - 1] = { ...last, links: [...last.links, ...t.links] };
    else steps.push(t);
  }
  return result(input, now, keepOrder(turned, steps, { app: true }));
}

// Throw e left out of the plan
export function leaveOut(input, now, e) {
  const change = skipLinks(input, now, [e.id]);
  return { change, fields: priceOf(input, now, change) };
}
// Hurdle h falls with this portal; null: others see to it
export const takeDown = (input, now, h, portal) => result(input, now, setRaze(input, [h], portal));

// ---- thrown to the wrong portal ----
// Links of the player's own side, none of the plan's, across what is still to throw and
// nothing said about them: first those from the portal of step s, then those across throw e
export function strays(now, s, e = null) {
  const rank = (h) => (h.ends.some((p) => p.key === s?.portal.key) ? 0 : 2) + (e && h.over.includes(e.id) ? 0 : 1);
  return now.hurdles.filter((h) => h.mine && !h.field && h.said === undefined).sort((x, y) => rank(x) - rank(y));
}
// the fields of the plan if link h were not there
const clear = (input, now, h) => (h ? planSteps({ ...input, ...setRaze(input, [h], null) }).total.fields : now.total.fields);

// The rest of the throws in a new order, with all that stands on the map (data: the whole
// zone of the plan, loaded now) in reckoning, link h with it: the thrown first, as they were
// marked, then what can be made, what can't at the end. → {change, fields, late: [{e,
// reason}]} or {why}. Without h it is of use only if the plan is better for it
export function goRound(input, now, data, h = null) {
  if (now.plan.links.length > ROUND_MOST) return { why: 'long' };
  const stands = (ps) => !ps.some((p) => validPoint(p) && now.goes(coordKey(p)));
  // the marked throws the map hasn't shown yet are there too
  const made = now.plan.links.filter((e) => now.standing.has(e.id) && !now.onMap(e.id)).map((e) => ({ id: e.id, a: e.a, b: e.b, faction: now.faction }));
  const rest = { ...data, links: [...data.links.filter((l) => stands([l.a, l.b])), ...made], fields: (data.fields || []).filter((f) => stands(f.v || [])) };
  const barred = new Set(now.hurdles.filter((x) => x.others || !x.from.length).flatMap((x) => x.over));
  const limit = new Map(now.plan.portals.map((p) => [p.key, Math.max(GAME.outLinks, p.out)]));
  const route = remainingRoute(now.plan, now.standing, rest, (key) => limit.get(key) ?? GAME.outLinks, barred, now.covered);
  if (route.deferred.some((d) => d.reason === 'snapshot')) return { why: 'incomplete' };
  const byId = new Map(now.plan.links.map((e) => [e.id, e])), rank = new Map(now.throws.map((e) => [e.id, 0]));
  now.steps.flatMap((s) => s.todo).forEach((e, i) => rank.set(e.id, i));
  const late = [...route.deferred].sort((x, y) => rank.get(x.e.id) - rank.get(y.e.id)), steps = [];
  const put = (e) => { if (steps.at(-1)?.portal === e.from) steps.at(-1).links.push(e); else steps.push({ portal: e.from, links: [e] }); };
  now.marks.forEach((id) => put(byId.get(id)));
  for (const s of route.steps) steps.push({ portal: s.portal, links: s.links });
  let first = true;
  for (const { e } of late) { if (first) steps.push({ portal: e.from, links: [e] }); else put(e); first = false; }
  const list = keepOrder(input, steps, { app: true, round: h?.ends });
  // those that are gone are not gone round any more
  if (!h) list.route = changeRoute(list.route, (open) => { for (const id of open.round) if (!now.onMap(id)) open.round.delete(id); });
  const got = result(input, now, list, clear(input, now, h));
  if (!h) {
    const worse = got.after.total.bad.length - now.total.bad.length || now.total.fields - got.after.total.fields;
    if (worse >= 0) return { why: 'same' };
  }
  return { ...got, late };
}

// A virus on portal p, an end of link h: {change, fields, fall: how many links of the plan
// fall with it, more: and how many others of the player's side, as far as the data shows, with
// moreFields fields (those with a side in the plan are in the price), far: p lies outside it, so there may be more}
export function flip(input, now, data, h, p) {
  const said = { ...input, ...setRaze(input, [h], p) };
  const got = result(input, now, keepOrder(said, planSteps(said).steps, { app: true }), clear(input, now, h));
  const at = (id) => id.split('|').includes(p.key), known = new Set([...now.plan.links.map((e) => e.id), h.id]), more = new Set();
  const see = (a, b, faction) => { if (validPoint(a) && validPoint(b) && faction === now.faction && !known.has(linkKey(a, b)) && at(linkKey(a, b))) more.add(linkKey(a, b)); };
  for (const l of data.links) see(l.a, l.b, l.faction);
  for (const f of data.fields || []) if (f.v?.length === 3) f.v.forEach((v, i) => see(v, f.v[(i + 1) % 3], f.faction));
  const sides = (f) => f.v.map((v, i) => linkKey(v, f.v[(i + 1) % 3])), plan = new Set([...now.plan.links, ...now.plan.skipped].map((e) => e.id));
  const others = (data.fields || []).filter((f) => f.v?.length === 3 && f.v.every(validPoint) && f.faction === now.faction && f.v.some((v) => coordKey(v) === p.key) && !sides(f).some((id) => plan.has(id)));
  return { ...got, fall: [...now.standing].filter(at).length, more: more.size, moreFields: others.length, far: !data.bbox || !inside(p, data.bbox) };
}
