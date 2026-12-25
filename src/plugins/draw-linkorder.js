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
// the step of `end` waits until no other is left.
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
// player's: then the first step of `start` goes to the front, while nothing is thrown, and the
// last one of `end` behind all others. world: linkWorld() of the same two, if it is there already.
// Returns { steps, manual, lost }, lost: how many of the drawn triangles don't form. Each step
// lists its portal, links, distance, fields made or lost, drawn or not, and any block from an enclosing field; marks:
// the marks alone say so, no such field is on the map.
export function orderSteps(r, data, thrown = [], { start = null, end = null, calc = false, world = linkWorld(r, data) } = {}) {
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
  const steps = [];
  const byNum = new Map();
  for (const e of r.links.filter((x) => x.step != null).sort((x, y) => x.step - y.step)) {
    const k = e.step + '|' + e.from.key;
    if (!byNum.has(k)) { byNum.set(k, { portal: e.from, links: [] }); steps.push(byNum.get(k)); }
    byNum.get(k).links.push(e);
  }
  const loose = new Map();
  for (const e of r.links.filter((x) => x.step == null)) {
    const s = steps.find((x) => x.portal === e.from);
    if (s) { s.links.push(e); continue; }
    if (!loose.has(e.from)) loose.set(e.from, { portal: e.from, links: [] });
    loose.get(e.from).links.push(e);
  }
  for (const s of steps) s.links.sort(sortLinks);
  const done = new Set([...initial,...steps.flatMap((s) => s.links.map((e) => e.id))]);
  const closed = (f) => f.edges.every((id) => done.has(id));
  const open = (e) => (byLink.get(e.id) ?? []).filter((f) => !closed(f)).length;
  // of two alike the same one is taken however the plan is drawn, as lines or as triangles
  let rest = [...loose.values()].sort((x, y) => (x.portal.key < y.portal.key ? -1 : 1));
  for (const s of rest) s.links.sort(sortLinks);
  const latest = (s) => Math.max(...s.links.map((e) => mark.get(e.id) ?? -1));
  const gone = rest.filter((s) => s.links.every((e) => mark.has(e.id))).sort((x, y) => latest(x) - latest(y));
  // the step begun, while the last throw was from it
  const begun = rest.filter((s) => marked.length && !gone.includes(s) && latest(s) === marked.length - 1);
  for (const s of [...gone, ...begun]) {
    steps.push(s);
    for (const e of s.links) done.add(e.id);
  }
  rest = rest.filter((s) => !steps.includes(s));
  let last = steps.at(-1)?.portal || null;
  if (start && !steps.length) {
    const first = rest.find((s) => s.portal.key === start);
    if (first) {
      steps.push(first);
      for (const e of first.links) done.add(e.id);
      rest = rest.filter((s) => s !== first);
    }
    last = r.portals.find((p) => p.key === start) || null;
  }
  while (rest.length) {
    const left = new Set(rest.map((s) => s.portal));
    const able = rest.length > 1 && end !== start ? rest.filter((s) => s.portal.key !== end) : rest;
    const free = able.filter((s) => !covered.has(s.portal.key) && !under.get(s.portal).some(closed));
    const safe = free.filter((s) => {
      const ids = new Set(s.links.map((e) => e.id));

      // a field these links close, over a portal still to come
      return !s.links.some((e) => byLink.get(e.id)?.some((f) => f.over.length && !closed(f) && f.edges.every((id) => done.has(id) || ids.has(id)) &&
        f.over.some((p) => left.has(p) && p !== s.portal)));
    });

    // fields this step would lose
    const loses = (s) => throwLinks(s.links, new Set(done), byLink).lost.length;
    const whole = safe.filter((s) => !loses(s));
    const pool = whole.length ? whole : safe.length ? safe : free.length ? free : able;
    const score = (s) => [
      // a link shared by many open fields counts as their square: the base of
      // nested fields goes before any of its points (one link in two fields
      // weighs more than two links in one field each)
      -s.links.reduce((n, e) => n + open(e) ** 2, 0),
      last ? far(last, s.portal) : -under.get(s.portal).length,
    ];
    const better = (x, y) => { const a = score(x), b = score(y); return a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1]; };
    const pick = pool.reduce((b, s) => (better(s, b) ? s : b));
    steps.push(pick);
    for (const e of pick.links) done.add(e.id);
    rest = rest.filter((s) => s !== pick);
    last = pick.portal;
  }
  if (calc) {
    const from = marked.length ? -1 : steps.findIndex((s) => s.portal.key === start);
    if (from > 0) steps.unshift(...steps.splice(from, 1));
    const to = end === start ? -1 : steps.map((s) => s.portal.key === end && s.links.some((e) => !initial.has(e.id))).lastIndexOf(true);
    if (to >= 0) steps.push(...steps.splice(to, 1));
  }
  // the check, and what each step makes and loses
  done.clear();
  for (const id of initial) done.add(id);
  const at = new Map(); // field → the step that made it
  const lostAll = [];
  steps.forEach((s, i) => {
    s.n = i + 1;
    s.links.sort(sortLinks);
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

export function shorterOrder(plan, data, start, via = []) {
  const original = plan.order.steps;
  if (!original.length || original.some((s) => s.bad) || plan.order.lost) return null;
  const { fields, initial, covered } = linkWorld(plan, data);
  const completed = new Map();
  for (const f of fields) for (const id of f.edges) {
    if (!completed.has(id)) completed.set(id, []);
    completed.get(id).push(f);
  }
  function simulate(steps) {
    const done = new Set(initial), closed = new Set(), formed = new Set(), blocked = new Set(covered);
    for (const step of steps) for (const e of step.links) {
      if (done.has(e.id)) continue;
      if (blocked.has(e.from.key)) return { blocked: e.from };
      done.add(e.id);
      const ready = (completed.get(e.id) || []).filter((f) =>
        !closed.has(f) && f.edges.every((id) => done.has(id)));
      ready.forEach((f) => closed.add(f));
      for (const field of closedFields(e, ready).made) {
        formed.add(field);
        field.over.forEach((p) => blocked.add(p.key));
      }
    }
    return { formed };
  }
  const baseline = simulate(original).formed;
  if (!baseline) return null;
  const merge = (steps) => {
    const grouped = [];
    for (const { portal, links } of steps) {
      const last = grouped.at(-1);
      if (last?.portal.key === portal.key) last.links.push(...links);
      else grouped.push({ portal, links: links.slice() });
    }
    return grouped;
  };
  const measure = (steps) => {
    let walk = 0, last = start;
    for (const p of [...via, ...steps.map((s) => s.portal)]) {
      if (last) walk += far(last, p);
      last = p;
    }
    return walk;
  };
  let best = merge(original), length = measure(best), budget = 480;
  const before = { walk: measure(original), stops: original.length };
  for (let pass = 0; pass < 3 && budget > 0; pass++) {
    const src = best;
    for (let gap = 1; gap < src.length && budget > 0; gap++) {
      for (let i = 0; i < src.length && budget > 0; i++) for (const j of [i - gap, i + gap]) {
        if (budget <= 0 || j < 0 || j >= src.length) continue;
        budget--;
        const moved = src.slice();
        moved.splice(j, 0, ...moved.splice(i, 1));
        const grouped = merge(moved), walk = measure(grouped);
        if (walk > length || (length - walk < 0.01 && grouped.length >= best.length)) continue;
        const { formed } = simulate(grouped);
        if (!formed || formed.size !== baseline.size || [...baseline].some((f) => !formed.has(f))) continue;
        best = grouped;
        length = walk;
      }
    }
    if (src === best) break;
  }
  const lastVisit = new Map();
  best.forEach((s, i) => {
    const earlier = lastVisit.get(s.portal.key);
    if (earlier != null) {
      const moved = best.slice();
      moved.splice(earlier + 1, 0, ...moved.splice(i, 1));
      s.detour = simulate(moved).blocked?.name || '';
      s.repeat = true;
    }
    lastVisit.set(s.portal.key, i);
  });
  return { steps: best, before, walk: length };
}
