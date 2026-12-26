// Link order: the steps the link plan (link-plan.js) is built in. A step
// is one portal and every link thrown from it — an agent comes, throws them
// all, moves on. The rule that orders them: no link goes out from under a
// field, so a portal has to have its step before any plan field over it is
// closed (a field closes with the last of its three links).
//
// The second rule: a link makes at most one field on each side. A link that
// would close several plan fields on one side makes only the largest; the
// rest are lost, so an order should close the nested fields one by one (a
// matryoshka: the base first, then the points from the inside out).
//
// The player may say where to begin and where to finish: the step of `start` is
// the first (without one, the walk begins from there), until something is thrown;
// the step of `end` waits until no other is left. Where the player hasn't said, plan-steps.js
// has the walk begin and end at every portal and takes the best list.
//
// The automatic order walks the portals: next is one not under a closed
// field, whose links close no field over a portal still to come and lose no
// field; of those, the one whose links are shared by the most fields still
// open (the base before the points: one crew starts at an anchor), then the nearest to the last step (the first
// step: the one under the most plan fields, the innermost). Where no portal
// fits, the best of the rest goes anyway and the check below flags it.
//
// An order can be set by hand: shape.nitc.step[i] is the step number of side
// i's link (null: not placed). Steps go by number; links without one join
// their portal's step, or are walked in after the numbered ones. Whatever the
// order, it is checked: a step whose portal is under a field closed earlier
// is marked, with the step that closed it.

import { distanceM } from '../map/geo.js';
import { linkWorld } from './link-world.js';
import { closedFields } from '../game/link-rules.js';

const far = (a, b) => distanceM([a.lat, a.lng], [b.lat, b.lng]);

// link → the fields it is a side of
export function fieldsByLink(fields) {
  const out = new Map();
  for (const f of fields) for (const id of f.edges) { if (!out.has(id)) out.set(id, []); out.get(id).push(f); }
  return out;
}
// throw links in turn over the done set (changed): → {made, lost} fields
function throwLinks(links, done, byLink) {
  const made = [], lost = [];
  for (const e of links) {
    if (done.has(e.id)) continue;
    done.add(e.id);
    const fresh = (byLink.get(e.id) ?? []).filter((f) => !f.gone && f.edges.every((id) => done.has(id)) && !made.includes(f) && !lost.includes(f));
    if (!fresh.length) continue;
    const closing = closedFields(e, fresh);
    made.push(...closing.made);
    lost.push(...closing.lost);
  }
  return { made, lost };
}
// r: the plan from linkPlan (portals, directed links and fields); data: the
// loaded map, used to identify existing links and fields over plan portals.
// thrown: the links marked as thrown, in the order of the marks; they stand, seen on
// the map or not, and their steps go first (after the numbered ones), so that
// throwing in order moves nothing of what is left.
// start, end: portal keys. calc: the numbers are those the plan was worked out with, not the
// player's: then the first step of `start` goes to the front, while nothing is thrown (after that only
// the step begun can), and the last one of `end` behind all others. world: linkWorld() of the same two, if it is there already.
// Returns { steps, manual, lost }, lost: how many of the drawn triangles don't form. Each step
// lists its portal, links, distance, fields made or lost, drawn or not, and any block from an enclosing field; marks:
// the marks alone say so, no such field is on the map.
export function orderSteps(r, data, thrown = [], { start = null, end = null, ...more } = {}) {
  const order = createOrder(r, data, thrown, more);
  return order.checked(order.walk(start, end));
}
// The same for several starts and ends: walk(start, end) → the steps in their order, checked(steps) → as
// orderSteps() returns them, here: the portal of the step begun, of an order worked out. What doesn't depend
// on the two is worked out once
export function createOrder(r, data, thrown = [], { calc = false, world = linkWorld(r, data) } = {}) {
  const { fields, covered: seen } = world, initial = new Set(world.initial);
  const byLink = fieldsByLink(fields);
  const known = new Map(r.links.map((e) => [e.id, e]));
  const marked = [...thrown].filter((id) => known.has(id));
  const mark = new Map(marked.map((id, i) => [id, i]));
  const covered = new Set(seen);
  // what the thrown links have closed, in the order they were thrown
  const standing = new Set([...initial].filter((id) => !mark.has(id)));
  for (const f of throwLinks(marked.map((id) => known.get(id)), standing, byLink).made) for (const p of f.over) covered.add(p.key);
  for (const id of marked) initial.add(id);
  const sortLinks = (x,y) => (x.seq ?? Infinity) - (y.seq ?? Infinity) || y.len - x.len;
  const under = new Map(r.portals.map((p) => [p, []]));
  for (const f of fields) for (const p of f.over) under.get(p).push(f);
  // the numbered links as steps (by number, then portal), the rest by portal
  const manual = r.links.some((e) => e.step != null);
  const placed = []; // the steps with a place of their own: numbered, thrown, begun
  const byNum = new Map();
  for (const e of r.links.filter((x) => x.step != null).sort((x, y) => x.step - y.step)) {
    const k = e.step + '|' + e.from.key;
    if (!byNum.has(k)) { byNum.set(k, { portal: e.from, links: [] }); placed.push(byNum.get(k)); }
    byNum.get(k).links.push(e);
  }
  const loose = new Map();
  for (const e of r.links.filter((x) => x.step == null)) {
    const s = placed.find((x) => x.portal === e.from);
    if (s) { s.links.push(e); continue; }
    if (!loose.has(e.from)) loose.set(e.from, { portal: e.from, links: [] });
    loose.get(e.from).links.push(e);
  }
  // of two alike the same one is taken however the plan is drawn, as lines or as triangles
  let rest = [...loose.values()].sort((x, y) => (x.portal.key < y.portal.key ? -1 : 1));
  for (const s of [...placed, ...rest]) s.links.sort(sortLinks);
  const latest = (s) => Math.max(...s.links.map((e) => mark.get(e.id) ?? -1));
  const gone = rest.filter((s) => s.links.every((e) => mark.has(e.id))).sort((x, y) => latest(x) - latest(y));
  // the step begun, while the last throw was from it
  const begun = rest.filter((s) => marked.length && !gone.includes(s) && latest(s) === marked.length - 1);
  placed.push(...gone, ...begun);
  // an order worked out: what is thrown goes first too, in the order of the throws
  const over = (s) => s.links.every((e) => initial.has(e.id));
  if (calc && marked.length) placed.sort((x, y) => over(y) - over(x) || (over(x) ? latest(x) - latest(y) : 0));
  const here = calc && marked.length ? placed.find((s) => !over(s) && latest(s) === marked.length - 1) : null;
  rest = rest.filter((s) => !placed.includes(s));

  // ---- the walk ----
  // Counted by numbers: a step of `rest` is its index, a field too. When the walk begins, of each field:
  // how many steps have links of it still to throw; of each link how many open fields it is a side of
  const done0 = new Set([...initial, ...placed.flatMap((s) => s.links.map((e) => e.id))]);
  const n = rest.length, at = new Map(rest.map((s, i) => [s.portal, i])), stepOf = new Map(), num = new Map(fields.map((f, i) => [f, i]));
  const every = [], ends = []; // the links of the steps: [step, link]; portal of step → where it is
  rest.forEach((s, i) => { ends.push(s.portal); for (const e of s.links) { stepOf.set(e.id, i); every.push(e.id); } });
  const slot = new Map(every.map((id, i) => [id, i])), home = every.map((id) => stepOf.get(id));
  const sides = fields.map((f) => f.edges.map((id) => slot.get(id) ?? -1).filter((x) => x >= 0));
  const turns = fields.map((f) => [...new Set(f.edges.filter((id) => !done0.has(id)).map((id) => stepOf.get(id) ?? -1))]); // -1: never
  const inside = fields.map((f) => f.over.map((p) => at.get(p) ?? -1).filter((x) => x >= 0));
  const roof = rest.map((s) => under.get(s.portal).length);
  const pending0 = turns.map((x) => x.length), open0 = every.map((id) => (byLink.get(id) ?? []).filter((f) => pending0[num.get(f)]).length);
  const shut0 = rest.map((s) => +(covered.has(s.portal.key) || under.get(s.portal).some((f) => !pending0[num.get(f)])));
  const apart = new Map(); // from a portal → to each step
  const road = (p) => { if (!apart.has(p)) apart.set(p, ends.map((q) => far(p, q))); return apart.get(p); };
  const its = rest.map(() => []); // step → the fields with links of it to throw
  turns.forEach((of, f) => { for (const i of of) if (i >= 0) its[i].push(f); });
  // how many fields step i loses if it closes these now
  const losses = new Map();
  function losesOf(i, closing) {
    if (closing.length < 2) return 0;
    const key = i + ':' + [...closing].sort((x, y) => x - y);
    if (!losses.has(key)) losses.set(key, countLost(i, closing));
    return losses.get(key);
  }
  function countLost(i, closing) {
    const done = new Set(closing.flatMap((f) => fields[f].edges)), now = new Set(closing.map((f) => fields[f])), left = rest[i].links.filter((e) => done.has(e.id) && !done0.has(e.id));
    for (const e of left) done.delete(e.id);
    let lost = 0;
    for (const e of left) {
      done.add(e.id);
      const fresh = (byLink.get(e.id) ?? []).filter((f) => now.has(f) && f.edges.every((id) => done.has(id)));
      if (fresh.length) lost += closedFields(e, fresh).lost.length;
    }
    return lost;
  }
  function wander(start, end) {
    const out = [], pending = pending0.slice(), open = open0.slice(), shut = shut0.slice(), took = new Uint8Array(n);
    const weight = new Float64Array(n), closers = rest.map(() => []), lost = new Array(n).fill(0); // lost: null: to be counted
    every.forEach((_, x) => { weight[home[x]] += open[x] ** 2; });
    const ripe = (f) => { const i = turns[f].find((x) => x < 0 || !took[x]); if (i >= 0) { closers[i].push(f); lost[i] = null; } };
    for (let f = 0; f < fields.length; f++) if (pending[f] === 1) ripe(f);
    let last = placed[placed.length - 1]?.portal || null;
    const take = (i) => {
      took[i] = 1; out.push(rest[i]); last = ends[i];
      for (const f of its[i]) {
        if (--pending[f] === 1) ripe(f);
        else if (!pending[f]) {
          for (const x of sides[f]) { weight[home[x]] -= 2 * open[x] - 1; open[x]--; }
          for (const j of inside[f]) shut[j] = 1;
        }
      }
    };
    if (start && !placed.length) {
      const first = rest.findIndex((s) => s.portal.key === start);
      if (first >= 0) take(first);
      last = r.portals.find((p) => p.key === start) || null;
    }
    const over = end !== start ? rest.findIndex((s) => s.portal.key === end) : -1;
    while (out.length < n) {
      const only = out.length === n - 1, way = last && road(last);
      let best = -1, rank = 9;
      for (let i = 0; i < n; i++) {
        if (took[i] || (!only && i === over)) continue;
        // 0: loses nothing, 1: covers nobody still to come, 2: isn't under a field, 3: is
        let k = 3;
        if (!shut[i]) k = closers[i].some((f) => inside[f].some((j) => j !== i && !took[j])) ? 2 : (lost[i] ??= losesOf(i, closers[i])) ? 1 : 0;
        if (k > rank) continue;
        // a link shared by many open fields counts as their square: the base of
        // nested fields goes before any of its points (one link in two fields
        // weighs more than two links in one field each)
        if (k < rank || weight[i] > weight[best] || (weight[i] === weight[best] && (way ? way[i] < way[best] : roof[i] > roof[best]))) { best = i; rank = k; }
      }
      take(best);
    }
    return out;
  }
  function walk(start = null, end = null) {
    const steps = [...placed, ...wander(start, end)];
    if (calc) {
      const from = steps.findIndex((s) => (marked.length ? s === here : true) && s.portal.key === start), first = steps.findIndex((s) => !over(s));
      if (from > first) steps.splice(first, 0, ...steps.splice(from, 1));
      const to = end === start ? -1 : steps.map((s) => s.portal.key === end && !over(s)).lastIndexOf(true);
      if (to >= 0) steps.push(...steps.splice(to, 1));
    }
    return steps;
  }

  // ---- the check, and what each step makes and loses ----
  function checked(steps) {
    const done = new Set(initial);
    const at = new Map(); // field → the step that made it
    const lostAll = [];
    steps.forEach((s, i) => {
      s.n = i + 1;
      s.dist = i ? far(steps[i - 1].portal, s.portal) : 0;
      const f = under.get(s.portal).find((x) => at.has(x));
      const pending = s.links.some((e) => !done.has(e.id));
      s.bad = pending && covered.has(s.portal.key) ? { by: null, ...(seen.has(s.portal.key) ? {} : { marks: true }) } : pending && f ? { by: at.get(f) } : null;
      const { made, lost } = throwLinks(s.links, done, byLink);
      for (const x of lost) x.gone = true;
      s.fields = made; s.lost = lost;
      lostAll.push(...lost.filter((x) => !x.implicit)); // a scheme of the area planner promises each triangle it draws
      for (const x of made) at.set(x, s.n);
    });
    for (const f of fields) delete f.gone;
    return { steps, manual, lost: lostAll.length };
  }
  return { walk, checked, here: here?.portal.key ?? null };
}
