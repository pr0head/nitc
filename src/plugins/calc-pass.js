// «Максимум полей», one pass: a walk that comes to every portal once and never turns back. At each one all the
// links are thrown at once, to portals that have been visited, so nothing is left to come back for. On the
// ground of calc-base.js. No DOM and no map here.
//
// A portal under a field throws nothing, so the walk goes outwards: each next portal is outside of what is
// covered. What is to be taken down is no obstacle once the walk has been at one of its ends, and until then it is one:
// a portal taken down on the side is a way of its own.
//
// Many walks are grown portal by portal, the nearest first, a portal that would cut others off later than the
// rest; the best of them are then changed here and there while that makes them better.
import { side } from './calc-base.js';
import { dice } from './calc-mesh.js';

// What a field is worth, metres: a portal worth two of them is left out if it takes a longer way round. Where the portals
// are far from each other it is more, by how far the nearest one is, or none would be worth its way
const FIELD_M = 125, APART = 0.6;
export function fieldWorth(g) {
  const on = Array.from({ length: g.n }, (_, i) => i).filter(g.use);
  if (on.length < 2) return FIELD_M;
  const near = on.map((i) => on.reduce((least, j) => (j === i ? least : Math.min(least, g.len(i, j))), Infinity)).sort((x, y) => x - y);
  return Math.max(FIELD_M, APART * near[near.length >> 1]);
}
const NEAR = 14, MOST = 8;             // how many portals are looked at for the next one; links of one visit
const LOST = [0, 120, 250, 500], LOOSE = [0, 0.25, 0.6]; // metres for a portal cut off; how much of chance there is in a choice
const WALKS = 96, KEPT = 4, CHANGES = 2400, FULL = 60; // for as many portals as FULL; fewer for more
export const PASS_MS = 15000;

// Fields there are, but none worth its way: they are worth more then
export function onePass(g, more) {
  const field = fieldWorth(g);
  for (let k = 1; k <= 16; k *= 2) { const got = passes(g, field * k, more); if (got !== 'none') return got; }
  return null;
}
// → run() of it, null: there is no field, 'none': there are some, but not in the best walk
function passes(g, field, { progress = () => {}, effort = 1, guard = PASS_MS, now = () => performance.now() } = {}) {
  const worthOf = (it) => it.fields * field - it.path;
  const { n, xy, list } = g, N = list.length, began = now();
  let stopped = false;
  const late = () => (stopped ||= now() - began > guard);
  const all = Array.from({ length: n }, (_, i) => i).filter((i) => g.use(i) && !g.shut(i));
  if (all.length < 2 && !g.thrown.length) return null;

  // ---- what stands from the start ----
  const spots = (things) => things.map(({ ends }) => ends.map((k) => g.index.get(k) ?? -1));
  const lids = new Map(all.map((i) => [i, spots(g.over(i))])), way = new Uint8Array(N * N), first = new Map(); // way: 1 — may be thrown, 2 — once some things are down
  const before = [...new Set(g.thrown.flatMap(([i, j]) => [j, i]))].filter((i) => i < n);
  for (const i of all) for (const j of new Set([...all, ...before.filter(g.use)])) if (g.can(i, j)) { // no new links to one left out since
    const key = i < j ? i * N + j : j * N + i;
    if (!first.has(key)) first.set(key, spots(g.inWay(i, j)));
    way[i * N + j] = first.get(key).length ? 2 : 1;
  }
  const base = g.run([]), own = [...g.standing, ...g.thrown], here = g.thrown.at(-1)?.[0] ?? -1;

  // ---- one walk ----
  const has = new Uint8Array(N * N), seen = new Uint8Array(N), under = new Uint8Array(N), out = new Int32Array(N);
  const f = new Int32Array(1 << MOST), from = new Int8Array(1 << MOST);
  let near, done, lines, // done: the visited that may still be thrown to
     throws, visits, fields, path, last;
  function begin() {
    has.fill(0); seen.fill(0); out.fill(0); under.set(base.shut.subarray(0, N));
    near = Array.from({ length: N }, () => []); done = []; lines = []; throws = []; visits = []; fields = 0; path = 0; last = here;
    for (const [i, j] of own) if (!has[i * N + j]) join(i, j);
    for (const i of before) { seen[i] = 1; done.push(i); }
  }
  function join(i, j) { has[i * N + j] = has[j * N + i] = 1; near[i].push(j); near[j].push(i); }
  const isDown = (things, p) => things.every((ends) => ends.some((k) => k === p || (k >= 0 && seen[k])));
  const cut = (a, b, [i, j]) => {
    if (a === i || a === j || b === i || b === j) return false;
    const A = xy[a], B = xy[b], C = xy[i], D = xy[j];
    if (Math.max(C[0], D[0]) < Math.min(A[0], B[0]) || Math.min(C[0], D[0]) > Math.max(A[0], B[0]) || Math.max(C[1], D[1]) < Math.min(A[1], B[1]) || Math.min(C[1], D[1]) > Math.max(A[1], B[1])) return false;
    return side(A, B, C) * side(A, B, D) < 0 && side(C, D, A) * side(C, D, B) < 0;
  };
  // Of the portals p can throw to, which and in what order: the most fields, then the most links, for they are the sides of the
  // next ones. A link closes a field on each side of it where p has a link to a neighbour of the other end
  function pick(p, to) {
    const m = to.length, free = Math.min(m, g.room[p]), left = new Int32Array(m), right = new Int32Array(m), l0 = new Uint8Array(m), r0 = new Uint8Array(m);
    for (let c = 0; c < m; c++) for (const k of near[to[c]]) {
      const d = to.indexOf(k), s = side(xy[p], xy[to[c]], xy[k]);
      if (Math.abs(s) <= 1e-4) continue;
      if (d >= 0) { if (s > 0) left[c] |= 1 << d; else right[c] |= 1 << d; } else if (has[p * N + k]) { if (s > 0) l0[c] = 1; else r0[c] = 1; }
    }
    let best = 0, top = -1;
    f[0] = 0;
    for (let set = 1; set < 1 << m; set++) {
      let size = 0, most = -1;
      for (let c = 0; c < m; c++) if (set >> c & 1) {
        size++;
        const rest = set & ~(1 << c), got = f[rest] + (l0[c] || (left[c] & rest) ? 1 : 0) + (r0[c] || (right[c] & rest) ? 1 : 0);
        if (got > most) { most = got; from[set] = c; }
      }
      f[set] = most;
      if (size <= free && most * 16 + size > top) { top = most * 16 + size; best = set; }
    }
    const order = [];
    for (let set = best; set; set &= ~(1 << from[set])) order.push(to[from[set]]);
    return order.reverse();
  }
  // → whether p could be visited now
  function visit(p) {
    if (seen[p] || under[p] || !isDown(lids.get(p), p)) return false;
    let to = [];
    for (const q of done) {
      const w = way[p * N + q];
      if (!w || has[p * N + q]) continue;
      if (w === 2 && !isDown(first.get(p < q ? p * N + q : q * N + p), p)) continue;
      if (!lines.some((l) => cut(p, q, l))) to.push(q);
    }
    if (!to.length && (visits.length || before.length)) return false;
    if (to.length > MOST) to = to.sort((a, b) => g.len(p, a) - g.len(p, b) || a - b).slice(0, MOST);
    let shut = false;
    for (const q of pick(p, to)) {
      const best = [null, null];
      for (const k of near[p]) if (has[k * N + q]) {
        const s = side(xy[p], xy[q], xy[k]), bank = +(s > 0), size = Math.abs(s);
        if (size > 1e-4 && !(best[bank]?.size >= size)) best[bank] = { k, size };
      }
      join(p, q); lines.push([p, q]); throws.push([p, q]);
      for (const t of best) if (t) { fields++; const over = g.covers(p, q, t.k); for (const k of all) if (!under[k] && over(k)) { under[k] = 1; shut ||= !!seen[k]; } }
    }
    // no link gets to a portal under a field, nor to a link that ends there
    if (shut) { done = done.filter((k) => !under[k]); lines = lines.filter((l) => !under[l[0]] && !under[l[1]]); }
    if (last >= 0) path += g.len(last, p);
    last = p; seen[p] = 1; done.push(p); visits.push(p);
    return true;
  }
  const result = () => ({ visits, throws, fields, path });
  function walk(order) { begin(); for (const p of order) visit(p); return result(); }

  // ---- a walk grown ----
  const hullOf = (ps) => {
    const s = [...ps].sort((a, b) => xy[a][0] - xy[b][0] || xy[a][1] - xy[b][1]);
    const half = (l) => l.reduce((h, p) => { while (h.length > 1 && side(xy[h.at(-2)], xy[h.at(-1)], xy[p]) <= 0) h.pop(); h.push(p); return h; }, []).slice(0, -1);
    return s.length < 3 ? s : [...half(s), ...half([...s].reverse())];
  };
  // how many of the others a visit of p would cut off
  function cuts(p, hull, rest) {
    if (hull.length < 2) return 0;
    const next = hullOf([...hull, p]), at = next.indexOf(p);
    if (at < 0 || next.length < 3) return 0;
    const [a, b] = [next.at(at - 1), next[(at + 1) % next.length]], tri = [xy[a], xy[p], xy[b]];
    let k = 0;
    for (const q of rest) if (q !== p && side(tri[0], tri[1], xy[q]) > 0 && side(tri[1], tri[2], xy[q]) > 0 && side(tri[2], tri[0], xy[q]) > 0) k++;
    return k;
  }
  function grow(start, lost, loose, r) {
    begin();
    let rest = all.filter((p) => !seen[p]), hull = hullOf(done);
    const go = (p) => { if (!visit(p)) return false; hull = hullOf([...hull, p]); rest = rest.filter((q) => !seen[q] && !under[q]); return true; };
    if (start >= 0) go(start);
    while (rest.length) {
      const by = rest.map((p) => ({ p, d: last < 0 ? 0 : g.len(last, p) })).sort((x, y) => x.d - y.d || x.p - y.p);
      const some = by.slice(0, NEAR).map((x) => ({ ...x, cost: x.d * (1 + loose * r()) + lost * cuts(x.p, hull, rest) })).sort((x, y) => x.cost - y.cost || x.p - y.p);
      if (!some.some((x) => go(x.p)) && !by.slice(NEAR).some((x) => go(x.p))) break;
    }
    return result();
  }

  // ---- the search ----
  const scale = Math.min(1, (FULL / Math.max(1, all.length)) ** 2), walks = Math.max(12, Math.ceil(WALKS * effort * scale)), changes = Math.ceil(CHANGES * effort * Math.min(1, (FULL / Math.max(1, all.length)) ** 1.5));
  const r = dice(7), int = (k) => Math.floor(r() * k);
  // it begins at the edge of the zone, or anywhere
  const edge = hullOf(all), tops = [];
  let any = false; // whether a walk had fields
  for (let k = 0; k < walks && !late(); k++) {
    const start = g.thrown.length ? -1 : k % 3 ? edge[int(edge.length)] : all[int(all.length)];
    const got = grow(start, LOST[k % LOST.length], LOOSE[Math.floor(k / LOST.length) % LOOSE.length], r);
    any ||= got.fields > base.early;
    tops.push(got); tops.sort((a, b) => worthOf(b) - worthOf(a)); tops.length = Math.min(tops.length, KEPT);
    progress(0.4 * (k + 1) / walks);
  }
  let best = tops[0];
  if (!best) return null;
  for (const [k, top] of tops.entries()) {
    let it = top;
    for (let c = 0; c < changes / tops.length && !late(); c++) {
      const next = change(it.visits), got = next && walk(next);
      if (got && worthOf(got) > worthOf(it) + 0.01) it = got;
      if (!(c % 20)) progress(0.4 + 0.6 * (k + c * tops.length / changes) / tops.length);
    }
    if (worthOf(it) > worthOf(best)) best = it;
  }
  // a visit left out, put in or moved, a part of the walk the other way round
  function change(order) {
    const m = order.length, next = [...order], what = r();
    if (m < 3) return null;
    if (what < 0.3) {
      const in_ = new Set(order), rest = all.filter((p) => !in_.has(p) && !before.includes(p));
      if (rest.length) { const p = rest[int(rest.length)]; next.splice(beside(next, p), 0, p); return next; }
    }
    if (what < 0.4) { next.splice(int(m), 1); return next; }
    if (what < 0.75) {
      const i = int(m), part = next.splice(i, 1 + int(3));
      if (!next.length) return null;
      next.splice(beside(next, part[0]), 0, ...(r() < 0.5 ? part : part.reverse()));
      return next;
    }
    const i = int(m), j = Math.min(m, i + 2 + int(12));
    return [...next.slice(0, i), ...next.slice(i, j).reverse(), ...next.slice(j)];
  }
  // next to one of the portals nearest to it, before or after
  function beside(order, p) {
    const by = order.map((q, i) => ({ i, d: g.len(p, q) })).sort((x, y) => x.d - y.d).slice(0, 5);
    return by[int(by.length)].i + int(2);
  }

  progress(1);
  // a throw that is no side of a field only costs a key
  let made = g.run(best.throws);
  const key = (i, j) => (i < j ? i * N + j : j * N + i), sides = new Set(made.fields.flatMap(([a, b, c]) => [key(a, b), key(b, c), key(c, a)])), useful = best.throws.filter((t) => sides.has(key(...t)));
  if (useful.length < best.throws.length) made = g.run(useful);
  return made.fields.length > made.early ? { ...made, stopped } : any && !stopped ? 'none' : null;
}
