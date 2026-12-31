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
// the step of `end` waits until no other is left, unless the base of a nest is thrown in it. Where the player hasn't said, plan-steps.js
// has the walk begin and end at every portal and takes the best list.
//
// The automatic order walks the portals: next is one not under a closed
// field, whose links close no field over a portal still to come and lose no
// field; of those, the one whose links are shared by the most fields still
// open (the base before the points: one crew starts at an anchor), then the nearest to the last step (the first
// step: the one under the most plan fields, the innermost). Where no portal
// fits, the best of the rest goes anyway and the check below flags it.
//
// In an order worked out a portal said to throw («Кидает») may have its throws one by one between
// those of others. One crew would go to it and back each time, so they are gathered (gather()) in
// two visits at most: one at the beginning, the other behind all the rest.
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

const NEST = 4; // fields over one link
// steps of one portal in a row are one
const inRow = (list) => list.reduce((to, s) => { if (to[to.length - 1]?.portal === s.portal) to[to.length - 1].links.push(...s.links); else to.push(s); return to; }, []);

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
// player's: then steps of one portal in a row are one, the first step of `start` goes to the front, while nothing is thrown (after that only
// the step begun can), and the last one of `end` behind all others. out: the keys of the portals said to throw; ready(p):
// p can be thrown to at once, its key is in hand; fresh: nothing of the plan is done yet; begin, finish: the portals the player begins and finishes at. world: linkWorld() of the same two, if it is there already.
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
export function createOrder(r, data, thrown = [], { calc = false, out = new Set(), ready = () => false, fresh = !thrown.length, begin = null, finish = null, world = linkWorld(r, data) } = {}) {
  const { fields, covered: seen } = world, initial = new Set(world.initial);
  const byLink = fieldsByLink(fields);
  // the link more fields share than any other, if they are as many as a nest has
  const [most, next] = [...byLink].sort((x, y) => y[1].length - x[1].length), base = most?.[1].length >= NEST && most[1].length > (next?.[1].length ?? 0) ? most[0] : null;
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
  // a role or an arrow has a link go from another portal than it was worked out for
  if (calc) placed.splice(0, placed.length, ...inRow(placed));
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
  let asWas = null; // the steps as worked out
  const wait = new Map(); // portal said to throw, in several steps → its throws still to make, if any
  for (const p of calc && out.size ? [...new Set(placed.map((s) => s.portal))].sort((x, y) => (x.key < y.key ? -1 : 1)) : []) {
    const of = placed.filter((s) => s.portal === p), left = of.flatMap((s) => s.links.filter((e) => !initial.has(e.id)));
    if (!out.has(p.key) || of.length < 2) continue;
    asWas ??= placed.map((s) => ({ ...s, links: [...s.links] }));
    wait.set(p, left);
    for (const s of of) { s.links = s.links.filter((e) => initial.has(e.id)); if (!s.links.length) placed.splice(placed.indexOf(s), 1); }
  }
  const doneFirst = () => { if (calc && marked.length) placed.sort((x, y) => over(y) - over(x) || (over(x) ? latest(x) - latest(y) : 0)); };
  doneFirst();
  const late = []; // the last visits, behind everything else
  // not if it makes a throw impossible
  if (wait.size && !gather()) { placed.splice(0, placed.length, ...asWas); late.length = 0; doneFirst(); }
  const here = calc && marked.length ? [...placed, ...late].find((s) => !over(s) && latest(s) === marked.length - 1) : null;
  rest = rest.filter((s) => !placed.includes(s));

  // ---- a portal that throws, in two visits ----
  // At the first one go: the link more of its fields share than any other (the base of a nest), if its other end is not
  // to be visited for throws of its own; the links to portals ready for them, unless a field closed so covers one
  // still to throw. All the rest wait for the end. The fewest throws that can't be made are best, then
  // the most fields, then the shortest way. Once the player has left, nothing is added to the first visit
  function gather() {
    const last = known.get(marked[marked.length - 1])?.from, front = inRow(placed.filter(over)), others = inRow(placed.filter((s) => !over(s)));
    if (others[0] && others[0].portal === last && front[front.length - 1]?.portal === last) others[0].links.unshift(...front.pop().links);
    const busy = new Set(others.map((s) => s.portal)), throwers = new Set(r.links.map((e) => e.from)), rear = +!!others[0]?.links.some((e) => initial.has(e.id));
    const count = (e) => (byLink.get(e.id) ?? []).length;
    // what has been thrown in the visit that goes on: it is chosen for the whole of it, for the rest to stay as it was
    const made = [], before0 = new Set(initial);
    if ([...wait].some(([p, left]) => p === last && left.length)) for (let i = marked.length - 1; i >= 0 && known.get(marked[i]).from === last; i--) { made.unshift(known.get(marked[i])); before0.delete(marked[i]); }
    for (const [p, left] of wait) if (p === last && left.length) left.push(...made);
    const came = known.get(marked[marked.length - 1 - made.length])?.from ?? r.portals.find((p) => p.key === begin); // where the player comes from
    // those of the list that cover nobody still to throw, after these
    function open(list, before) {
      const done = new Set(before0), got = [];
      throwLinks(before, done, byLink);
      for (const e of list) {
        const next = new Set(done);
        if (throwLinks([e], next, byLink).made.some((f) => f.over.some((p) => busy.has(p)))) continue;
        done.add(e.id); got.push(e);
      }
      return got;
    }
    // the links in turn, the next is the one that brings the fewest triangles to nothing
    function sparing(list, before) {
      const done = new Set([...before0, ...before.map((e) => e.id)]), rest = [...list].sort((x, y) => count(y) - count(x) || sortLinks(y, x)), got = [];
      while (rest.length) {
        let best = 0, least = Infinity;
        for (let i = 0; i < rest.length && least; i++) { const n = throwLinks([rest[i]], new Set(done), byLink).lost.length; if (n < least) { least = n; best = i; } }
        const [e] = rest.splice(best, 1);
        done.add(e.id); got.push(e);
      }
      return got;
    }
    // portal → [[the first throws, the last ones], …]
    const picks = new Map([...wait].filter(([, left]) => left.length).map(([p, left]) => {
      const all = r.links.filter((e) => e.from === p), most = Math.max(...all.map(count)), only = all.filter((e) => count(e) === most).length === 1;
      const top = left.filter((e) => only && count(e) === most && (!throwers.has(e.to) || out.has(e.to.key)));
      const splits = others.length ? [top] : [[]];
      if (others.length && (fresh || last === p)) splits.push([...top, ...open(left.filter((e) => !top.includes(e) && ready(e.to)), top)]);
      // where the player begins it isn't thrown at once if that is no better: its other end would be taken before
      if (top.length) splits[begin === p.key ? 'unshift' : 'push']([]);
      // from the outside in every throw closes a field on each side of it
      const orders = (list, before) => { const up = [...list].sort(sortLinks), down = [...up].reverse(), base = (of) => [...of].sort((x, y) => (count(y) === most) - (count(x) === most)); return [base(down), base(up), down, up, sparing(list, before)]; };
      return [p, splits.flatMap((first) => { const rest = orders(left.filter((e) => !first.includes(e)), others.flatMap((s) => s.links).concat(first)); return orders(first, []).map((x, i) => [x, rest[i]]); })];
    }));
    const taken = new Map([...picks].map(([p, of]) => [p, of[0]])), steps = (ends, i) => ends.filter((p) => taken.get(p)[i].length).map((p) => ({ portal: p, links: taken.get(p)[i] }));
    const comes = (ends) => worth([...others.slice(0, rear), ...steps(ends, 0), ...others.slice(rear), ...steps(ends, 1)], before0, came);
    const less = (x, y) => x.bad < y.bad || (x.bad === y.bad && (x.fields > y.fields || (x.fields === y.fields && x.path < y.path - 0.5)));
    const ends = [...picks.keys()].sort((x, y) => (x.key === finish) - (y.key === finish));
    let best = comes(ends);
    for (const [p, of] of picks) for (const pick of of.slice(1)) {
      const was = taken.get(p);
      taken.set(p, pick);
      const got = comes(ends);
      if (less(got, best)) best = got; else taken.set(p, was);
    }
    if (ends.length > 1 && ends[ends.length - 1].key !== finish && less(comes([...ends].reverse()), best)) ends.reverse();
    const [first, end] = [0, 1].map((i) => steps(ends, i).map((s) => ({ ...s, links: s.links.filter((e) => !made.includes(e)) })).filter((s) => s.links.length));
    // the visit that goes on is one step with what has been thrown in it
    const on = first.find((s) => s.portal === last) ?? (others.length ? null : end.find((s) => s.portal === last));
    if (on && made.length) {
      on.links = [...made, ...on.links];
      for (const s of front) s.links = s.links.filter((e) => !made.includes(e));
    }
    const ahead = (list) => list.sort((x, y) => (y === on) - (x === on));
    placed.splice(0, placed.length, ...inRow(front.filter((s) => s.links.length)), ...(rear ? [] : ahead(first)), ...others.slice(0, rear), ...(rear ? first : []), ...others.slice(rear));
    late.push(...ahead(end));
    return best.bad <= worth(asWas, before0).bad;
  }
  // what the throws still to make come to in these steps
  function worth(steps, before, was = null) {
    const done = new Set(before), shut = new Set(covered);
    let bad = 0, made = 0, path = 0;
    for (const s of steps) {
      if (was) path += far(was, s.portal);
      was = s.portal;
      for (const e of s.links) {
        if (done.has(e.id)) continue;
        if (shut.has(e.from.key)) { bad++; continue; }
        for (const f of throwLinks([e], done, byLink).made) { made++; for (const p of f.over) shut.add(p.key); }
      }
    }
    return { bad, fields: made, path };
  }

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
    const steps = [...placed, ...wander(start, end), ...late];
    if (calc) {
      const from = steps.findIndex((s) => (marked.length ? s === here : true) && s.portal.key === start && (!late.includes(s) || s === here)), first = steps.findIndex((s) => !over(s));
      if (from > first) steps.splice(first, 0, ...steps.splice(from, 1));
      const to = end === start ? -1 : steps.map((s) => s.portal.key === end && !over(s)).lastIndexOf(true);
      // but the base of a nest: put off, it would close all the fields over it at once, and only one on each side would be made.
      // Thrown already, its step goes on where it is
      if (to >= 0 && !steps[to].links.some((e) => e.id === base && (!initial.has(e.id) || steps[to] === here))) steps.push(...steps.splice(to, 1));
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
