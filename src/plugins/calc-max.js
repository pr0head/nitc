// As many fields as the zone allows, on the ground of calc-base.js: a mesh of links (calc-mesh.js)
// and the order they are thrown in. No DOM and no map here.
//
// The order is found from its end: the throw that costs the fewest fields is taken off, the
// last of the plan first, its portal by then under no field. So a plan can be built as far as it
// goes; a link that nobody could throw is dropped, and the mesh filled again without it.
import { better as moreOf, openOnly, side } from './calc-base.js';
import { spotIn } from './calc-common.js';
import { dice, meshOf, pairsOf } from './calc-mesh.js';
import { fieldWorth, onePass } from './calc-pass.js';
import { shorter } from './calc-walk.js';
import { shortest } from './calc-way.js';

// from nothing and from the present drawing: how many moves and how bold they are
const FRESH = { moves: 400000, heat: 1.2 }, PRESENT = { moves: 20000, heat: 0.01 };
// A small zone often has a mesh with no hole in it, and it may not be the first one that can be thrown whole
const SMALL = 60, GOES = 3;
// Of the progress of a mesh what its moves take, the rest is for the orders
const MOVES = 0.75;
export const GUARD_MS = 30000;
// Of the throws that cost as little the one with the least way * a − fields it closes * b + chance * c, m
const WAYS = [[1, 1, 0], [1, 200, 0], [0.2, 100, 0], [1, 1, 150]];
const MORE = [2, 3, 4, 5, 6, 7, 8, 9].flatMap((k) => [[1, 1, 40 * k], [1, 100, 40 * k]]);
// Which of the orders has the most fields is much of a chance, and its way may be twice as long as that of the
// first one: then some more are looked at, for as many fields and less to walk
const LONG = 1.2, NEARBY = [20, 45, 10, 60, 30, 80, 15, 35, 25, 70, 50, 100].flatMap((c) => [[1, 0, c], [1, 10, c]]);
const ROUNDS = 3;

// The triangles of a mesh: what each side of each link has. Those that stood before are no concern of the order
export function facesOf(g, P, mesh) {
  const { N, X, Y, fixed } = P;
  const pairs = mesh.pairs.sort((a, b) => a - b), index = new Map(pairs.map((p, k) => [p, k])), stand = new Set(fixed), up = Uint8Array.from(pairs, (p) => +stand.has(p)), near = Array.from({ length: N }, () => []);
  for (const p of pairs) near[Math.floor(p / N)].push(p % N);
  const E = pairs.length, U = Int32Array.from(pairs, (p) => Math.floor(p / N)), V = Int32Array.from(pairs, (p) => p % N);
  const sides = Array.from({ length: E }, () => []), edges = [], over = [];
  pairs.forEach((p, e) => {
    const i = U[e], j = V[e];
    for (const k of near[j]) {
      const f = index.get(i * N + k), h = index.get(j * N + k);
      if (f === undefined || (up[e] && up[f] && up[h])) continue;
      const s = side(g.xy[i], g.xy[j], g.xy[k]);
      if (Math.abs(s) <= 1e-4) continue;
      const t = edges.length, bank = +(s > 0), covers = g.covers(i, j, k), under = [];
      edges.push([e, f, h]);
      sides[e].push(t * 2 + bank); sides[h].push(t * 2 + bank); sides[f].push(t * 2 + 1 - bank);
      const x1 = Math.min(X[i], X[j], X[k]), x2 = Math.max(X[i], X[j], X[k]), y1 = Math.min(Y[i], Y[j], Y[k]), y2 = Math.max(Y[i], Y[j], Y[k]);
      for (let q = 0; q < g.n; q++) if (X[q] > x1 && X[q] < x2 && Y[q] > y1 && Y[q] < y2 && covers(q)) under.push(q);
      over.push(under);
    }
  });
  return { pairs, E, U, V, up, sides, edges, over, todo: Int32Array.from(pairs.keys()).filter((e) => !up[e] && sides[e].length) };
}

// → {throws: [[from, to]], stuck: the pairs nobody can throw, fields, path}
function orderOf(g, P, F, [a, b, c], seed) {
  const { N, len, way } = P, { U, V, pairs, edges, over, sides } = F, r = c ? dice(seed) : null;
  const left = Int32Array.from(F.todo), count = new Int32Array(F.E * 2), shut = Int32Array.from({ length: N }, (_, i) => +(i >= g.n || g.shut(i))), room = Int32Array.from({ length: N }, (_, i) => g.room[i]);
  const off = new Uint8Array(edges.length), throws = [], order = [];
  sides.forEach((list, e) => { for (const t of list) count[e * 2 + (t & 1)]++; });
  for (const under of over) for (const k of under) shut[k]++;
  let m = left.length, last = -1, fields = 0, path = 0;
  while (m) {
    let pick = -1, from = -1, least = Infinity, best = Infinity;
    for (let k = 0; k < m; k++) {
      const e = left[k], x = count[e * 2], y = count[e * 2 + 1], loss = (x > 1 ? x - 1 : 0) + (y > 1 ? y - 1 : 0);
      if (loss > least) continue;
      const i = U[e], j = V[e], gain = (x > 0) + (y > 0);
      for (let z = 0; z < 2; z++) {
        const p = z ? j : i, q = z ? i : j;
        if (!way[p * N + q] || shut[p] || room[p] <= 0) continue;
        const s = (last < 0 ? 0 : len[last * N + p] * a) - gain * b + (r ? r() * c : 0);
        if (loss < least || s < best) { least = loss; best = s; pick = k; from = p; }
      }
    }
    if (pick < 0) break;
    const e = left[pick], to = U[e] === from ? V[e] : U[e];
    left[pick] = left[--m];
    fields += (count[e * 2] > 0) + (count[e * 2 + 1] > 0);
    room[from]--;
    if (last >= 0) path += len[last * N + from];
    last = from;
    throws.push([from, to]);
    order.push(e);
    for (const u of sides[e]) {
      const t = u >> 1;
      if (off[t]) continue;
      off[t] = 1;
      for (const f of edges[t]) for (const v of sides[f]) if (v >> 1 === t) count[f * 2 + (v & 1)]--;
      for (const k of over[t]) shut[k]--;
    }
  }
  if (m) fields = closing(F, order.reverse());
  return { throws: throws.reverse(), stuck: Array.from(left.subarray(0, m), (e) => pairs[e]), fields, path };
}
// Without the links nobody can throw some of the triangles are gone, and smaller ones close in their place
function closing({ E, up, sides, edges }, order) {
  const turn = new Int32Array(E).fill(-1), closed = new Set();
  order.forEach((e, k) => { turn[e] = k; });
  edges.forEach((of, t) => {
    if (of.some((e) => !up[e] && turn[e] < 0)) return;
    const e = of.reduce((x, y) => (turn[y] > turn[x] ? y : x));
    closed.add(sides[e].find((u) => u >> 1 === t) & 1 ? ~e : e);
  });
  return closed.size;
}

const better = (a, b) => !b || a.fields > b.fields || (a.fields === b.fields && a.path < b.path - 0.5);

// The best of the orders; a link that nobody can throw is dropped, and what comes in its place is tried in turn.
// again(from, ban): the mesh without them. → orderOf() with of: the mesh it is of, near: how short a way may be, whole: every field there can be
function settle(g, P, mesh, late, step, again) {
  let best = null, now = mesh, near = Infinity, of = null;
  const ban = new Set(), first = facesOf(g, P, mesh);
  for (let round = 0; round < ROUNDS; round++) {
    let top = null;
    const F = round ? facesOf(g, P, now) : first;
    for (const w of WAYS) {
      const got = orderOf(g, P, F, w, 1);
      if (w === WAYS[0]) near = Math.min(near, got.path);
      if (better(got, top)) top = got;
      if (late()) break;
    }
    if (better(top, best)) { best = top; of = F; }
    step((round + 1) / (ROUNDS + 1));
    if (!top.stuck.length || late()) break;
    for (const p of top.stuck) ban.add(p);
    if (round === ROUNDS - 1) break;
    now = again(now.pairs, ban);
  }
  if (best.stuck.length) for (const [k, w] of MORE.entries()) {
    if (late() || best.fields === first.edges.length) break;
    const got = orderOf(g, P, first, w, k + 2);
    if (better(got, best)) { best = got; of = first; }
  }
  return { ...best, of, near, whole: best.fields >= first.edges.length };
}

// One field, where the search has found none: any triangle that can be thrown. → its throws, or null
function lone(g, P) {
  const { N, X, Y, way, all, fixed, pair } = P, stands = new Set(fixed), beside = Array.from({ length: N }, () => new Set());
  for (const p of [...fixed, ...all]) beside[Math.floor(p / N)].add(p % N);
  for (const p of [...fixed, ...all]) {
    const i = Math.floor(p / N), j = p % N;
    for (const k of beside[j]) {
      if (!beside[i].has(k) || Math.abs(side([X[i], Y[i]], [X[j], Y[j]], [X[k], Y[k]])) <= 1e-4) continue;
      const links = [[i, j], [j, k], [i, k]].filter((t) => !stands.has(pair(t)));
      // each of them one way or the other
      for (let ways = links.length ? 1 << links.length : 0; ways--;) {
        const throws = links.map(([a, b], n) => (ways >> n & 1 ? [b, a] : [a, b])), times = (q) => throws.filter((t) => t[0] === q).length;
        if (throws.every(([a, b]) => way[a * N + b] && times(a) <= g.room[a])) return throws;
      }
    }
  }
  return null;
}

// from: the links of the present drawing, [[i, j]], to begin with them, null: there are none; fresh: begin
// from nothing (too); now(), guard: the clock and
// how long it may take, ms; effort: the share of the moves to make.
// → {throws, fields, …} as run() of the ground gives them, with stopped: true if it was too long; null: not a field comes of it
//
// Links to the portals under a field take outgoing ones of its corners, so it is worked out without those, too, and
// the better one taken: what they add is then never paid for with fields
export function maximum(g, { progress = () => {}, guard = GUARD_MS, effort = 1, ...how } = {}) {
  const open = openOnly(g);
  if (!open) return search(g, { progress, guard, effort, ...how });
  const all = search(g, { ...how, progress: (s) => progress(s / 2), guard: guard / 2, effort });
  const less = search(open, { ...how, progress: (s) => progress(0.5 + s / 2), guard: guard / 2, effort });
  const best = less && moreOf(less, all) ? less : all;
  return best && { ...best, stopped: !!(all?.stopped || less?.stopped) };
}

function search(g, { from = null, fresh = !from, progress, now = () => performance.now(), guard, effort }) {
  const began = now();
  let stopped = false;
  const late = () => (stopped ||= now() - began > guard);
  const P = pairsOf(g, g.can), starts = [...(from ? [{ ...PRESENT, from: from.map(P.pair) }] : []), ...(fresh ? Array.from({ length: g.n <= SMALL ? GOES : 1 }, (_, k) => ({ ...FRESH, seed: k + 1 })) : [])]
    .map((x) => ({ ...x, moves: Math.ceil(x.moves * effort) }));
  const all = starts.reduce((s, x) => s + x.moves, 0), meshed = (from, ban) => meshOf(P, { from, ban });
  let best = null, whole = false, done = 0;
  for (const { moves, heat, from, seed } of starts) {
    if (best && (late() || (seed > 1 && whole))) break;
    const mesh = meshOf(P, { from }), share = moves / all, at = (x) => progress(done + share * x);
    mesh.anneal({ moves, heat, seed, tick: (x) => { at(x * MOVES); return late(); } });
    const got = settle(g, P, mesh, late, (x) => at(MOVES + (1 - MOVES) * x), meshed);
    whole = got.whole;
    if (better(got, best)) best = got;
    done += share;
  }
  for (const [k, w] of NEARBY.entries()) {
    if (late() || best.path <= best.near * LONG) break;
    const got = orderOf(g, P, best.of, w, k + 2);
    if (better(got, best)) best = { ...best, ...got };
  }
  progress(1);
  let made = g.run(best.throws);
  // a throw that is no side of a field after all only costs a key
  const sides = new Set(made.fields.flatMap(([a, b, c]) => [[a, b], [b, c], [c, a]].map(P.pair))), useful = best.throws.filter((t) => sides.has(P.pair(t)));
  if (useful.length < best.throws.length) made = g.run(useful);
  const less = g.run(shorter(P, facesOf(g, P, { pairs: [...new Set([...P.fixed, ...useful.map(P.pair)])] }), useful, late));
  if (!less.gone.length && !less.turned && better(less, made)) made = less;
  if (made.fields.length <= made.early) made = g.run(lone(g, P) ?? []);
  return made.fields.length > made.early ? { ...made, stopped } : null;
}

// see calc-types.js
export const maker = {
  // search: {fresh}, as maximum() has it; links: of the drawing there is
  make({ g, recipe, links, search, stock, progress }) {
    const at = spotIn(g), from = links.map((e) => [at(e.a.key), at(e.b.key)]).filter((t) => t.every((i) => i >= 0));
    const made = recipe.pass === 'once' ? onePass(g, { progress }) : maximum(g, { ...search, from: from.length ? from : null, fresh: search.fresh || !from.length, progress });
    if (!made) return { g, recipe, made, none: 'fields' };
    // one pass comes to each portal once as it is
    return { g, recipe, made: recipe.pass === 'once' ? made : { ...shortest(g, made, { keys: stock, turn: true }), stopped: made.stopped } };
  },
  nothing: () => ['fields'],
  // less of one pass is no walk of its own
  parts: (recipe) => recipe.pass !== 'once', long: true,
  // the fields of one pass are weighed against the way
  fieldM: (recipe, g) => (recipe.pass === 'once' ? fieldWorth(g) : Infinity),
};
