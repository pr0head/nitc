// The mesh «Максимум полей» is thrown from (calc-max.js): links that cross neither one another nor
// what is on the ground (calc-base.js), as many triangles among them as can be found. No DOM and
// no map here.
//
// It is filled with the shortest links first, then its diagonals are exchanged at random, to
// a worse mesh too while it is «hot», and the best one met is kept. The dice are the same every
// time and the number of moves is given, so the same portals give the same mesh.
import { CROSS } from './calc-base.js';

const WIDE = 32;     // every such move puts in a link from anywhere, taking out what it crosses
const WIDE_MOST = 8; // links, at most
const COLD = 0.02;
// a portal of many links hasn't enough outgoing ones for them
const BUSY = 14, BUSY_COST = 0.5;
// what the longest link costs in triangles while the mesh changes; of two meshes of as many the shorter is kept
const LONG = 0.05, TIE = 0.01;

export function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const bits = (x) => {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
};

// What the meshes of one ground have in common. A pair is a number: i * N + j, i < j.
// may(i, j): can the link be thrown from i. → {N, X, Y, len: of a pair, way: of i * N + j, can it be thrown
// from i, fixed: the pairs that stand already, all: those that can be linked, the shortest first, longest: m,
// bar: what was last in the way of each of them}
export function pairsOf(g, may = g.can) {
  const { n, list } = g, N = list.length, X = Float64Array.from(g.xy, (p) => p[0]), Y = Float64Array.from(g.xy, (p) => p[1]);
  const len = new Float64Array(N * N), way = new Uint8Array(N * N), all = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) len[i * N + j] = Math.sqrt((X[i] - X[j]) ** 2 + (Y[i] - Y[j]) ** 2);
  const use = Array.from({ length: n }, (_, i) => i).filter(g.use);
  for (const [k, i] of use.entries()) for (const j of use.slice(k + 1)) {
    way[i * N + j] = +may(i, j);
    way[j * N + i] = +may(j, i);
    if (way[i * N + j] || way[j * N + i]) all.push(i * N + j);
  }
  all.sort((p, q) => len[p] - len[q] || p - q);
  const pair = ([i, j]) => (i < j ? i * N + j : j * N + i), name = (p) => list[Math.floor(p / N)].key + list[p % N].key;
  // the far ends come in the order the map has them
  const fixed = [...new Set([...g.standing, ...g.thrown].map(pair))].map((p) => [name(p), p]).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, p]) => p);
  return { N, X, Y, len, way, fixed, pair, all: Int32Array.from(all), longest: Math.max(1, len[all.at(-1)] || 0), bar: new Int32Array(all.length).fill(-1) };
}

// from: pairs to begin with, after the fixed ones; ban: pairs that may not be in it
export function meshOf(P, { from = [], ban = new Set() } = {}) {
  const { N, X, Y, len, way, fixed, all, longest, bar } = P, W = (N + 31) >> 5;
  const near = new Int32Array(N * W), deg = new Int32Array(N), stays = new Set(fixed);
  const U = new Int32Array(3 * N + fixed.length), V = new Int32Array(U.length), at = new Int32Array(N * N); // at: of a pair, its place in U and V + 1
  let m = 0, busy = 0, length = 0;
  const has = (p) => at[p] > 0;
  function add(p) {
    const i = Math.floor(p / N), j = p % N;
    near[i * W + (j >> 5)] |= 1 << (j & 31);
    near[j * W + (i >> 5)] |= 1 << (i & 31);
    if (deg[i]++ >= BUSY) busy++;
    if (deg[j]++ >= BUSY) busy++;
    length += len[p];
    U[m] = i; V[m] = j;
    at[p] = ++m;
  }
  function del(p) {
    const i = Math.floor(p / N), j = p % N, k = at[p] - 1;
    near[i * W + (j >> 5)] &= ~(1 << (j & 31));
    near[j * W + (i >> 5)] &= ~(1 << (i & 31));
    if (--deg[i] >= BUSY) busy--;
    if (--deg[j] >= BUSY) busy--;
    length -= len[p];
    m--;
    U[k] = U[m]; V[k] = V[m];
    at[U[k] * N + V[k]] = k + 1;
    at[p] = 0;
  }
  // how many triangles the link is or would be a side of
  function common(p) {
    const i = Math.floor(p / N) * W, j = (p % N) * W;
    let c = 0;
    for (let w = 0; w < W; w++) c += bits(near[i + w] & near[j + w]);
    return c;
  }
  // the first link from the place k on that crosses this one, or -1
  function hit(p, k = 0) {
    const i = Math.floor(p / N), j = p % N, x = X[i], y = Y[i], dx = X[j] - x, dy = Y[j] - y;
    for (; k < m; k++) {
      const a = U[k], b = V[k];
      if (a === i || b === i || a === j || b === j) continue;
      const ax = X[a] - x, ay = Y[a] - y, bx = X[b] - x, by = Y[b] - y, u = dx * ay - dy * ax, v = dx * by - dy * bx;
      if (!((u > CROSS && v < -CROSS) || (u < -CROSS && v > CROSS))) continue;
      const ex = bx - ax, ey = by - ay, z = ey * ax - ex * ay, w = ex * (dy - ay) - ey * (dx - ax);
      if ((z > CROSS && w < -CROSS) || (z < -CROSS && w > CROSS)) return k;
    }
    return -1;
  }
  // every link that still fits, the shortest first; what was in the way of one is looked at first the next time
  function fill() {
    for (let c = 0; c < all.length; c++) {
      const p = all[c];
      if (has(p) || (bar[c] >= 0 && has(bar[c])) || ban.has(p)) continue;
      const k = hit(p);
      if (k < 0) add(p); else bar[c] = U[k] * N + V[k];
    }
  }
  for (const p of fixed) add(p);
  for (const p of from) if (!has(p) && !ban.has(p) && (way[p] || way[(p % N) * N + Math.floor(p / N)]) && hit(p) < 0) add(p);
  fill();

  // the nearest corner of a triangle on that bank of the link (1 or -1), or -1
  function apex(i, j, bank) {
    const x = X[i], y = Y[i], dx = X[j] - x, dy = Y[j] - y;
    let best = -1, least = Infinity;
    for (let w = 0; w < W; w++) for (let set = near[i * W + w] & near[j * W + w]; set; set &= set - 1) {
      const k = (w << 5) + 31 - Math.clz32(set & -set), s = (dx * (Y[k] - y) - dy * (X[k] - x)) * bank;
      if (s > CROSS && s < least) { least = s; best = k; }
    }
    return best;
  }
  const free = (p) => way[p] || way[(p % N) * N + Math.floor(p / N)];
  // Is there a portal in the triangle i, j, k, k at the left of i → j. With none in the two
  // triangles on a link nothing but the link itself is in the way of their other diagonal
  function holds(i, j, k) {
    const x1 = X[i], y1 = Y[i], x2 = X[j], y2 = Y[j], x3 = X[k], y3 = Y[k];
    const a = Math.min(x1, x2, x3), b = Math.max(x1, x2, x3), c = Math.min(y1, y2, y3), d = Math.max(y1, y2, y3);
    for (let q = 0; q < N; q++) {
      const x = X[q], y = Y[q];
      if (x < a || x > b || y < c || y > d || q === i || q === j || q === k) continue;
      if ((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1) > -CROSS && (x3 - x2) * (y - y2) - (y3 - y2) * (x - x2) > -CROSS && (x1 - x3) * (y - y3) - (y1 - y3) * (x - x3) > -CROSS) return true;
    }
    return false;
  }

  // moves, heat: how many and how bold at first; tick(share): from time to time, true: enough
  function anneal({ moves, heat, seed = 1, tick = () => false }) {
    const r = dice(seed), score = () => tri - TIE * length / longest;
    let tri = 0, T = heat, best, top;
    for (let k = 0; k < m; k++) tri += common(U[k] * N + V[k]);
    tri /= 3;
    const keep = () => { const s = score(); if (s <= top) return; top = s; best.n = m; best.U.set(U.subarray(0, m)); best.V.set(V.subarray(0, m)); };
    best = { n: 0, U: new Int32Array(U.length), V: new Int32Array(U.length) }; top = -Infinity;
    keep();
    if (!all.length) return;
    const worse = (gain) => gain < 0 && (gain < -20 * T || r() >= Math.exp(gain / T));
    for (let it = 0; it < moves; it++) {
      if (!(it & 255)) {
        const share = it / moves;
        if (tick(share)) break;
        T = heat * (1 - share) ** 2 + COLD;
      }
      const busy0 = busy, length0 = length;
      if (it % WIDE === WIDE - 1) {
        const p = all[Math.floor(r() * all.length)];
        if (has(p) || ban.has(p)) continue;
        const out = [];
        for (let k = hit(p); k >= 0 && out.length <= WIDE_MOST; k = hit(p, k + 1)) out.push(U[k] * N + V[k]);
        if (out.length > WIDE_MOST || out.some((q) => stays.has(q))) continue;
        let gain = 0;
        for (const q of out) { gain -= common(q); del(q); }
        gain += common(p);
        add(p);
        // the hole is closed with short ones
        const put = [p], round = [...new Set([p, ...out].flatMap((q) => [Math.floor(q / N), q % N]))].sort((a, b) => a - b), more = [];
        round.forEach((i, k) => { for (const j of round.slice(k + 1)) { const q = i * N + j; if (free(q) && !has(q) && !ban.has(q) && !out.includes(q)) more.push(q); } });
        for (const q of more.sort((a, b) => len[a] - len[b] || a - b)) if (hit(q) < 0) { gain += common(q); add(q); put.push(q); }
        if (worse(gain - LONG * (length - length0) / longest - (busy - busy0) * BUSY_COST)) { for (const q of put.reverse()) del(q); for (const q of out) add(q); } else { tri += gain; keep(); }
        continue;
      }
      const k = Math.floor(r() * m), i = U[k], j = V[k], p = i * N + j;
      if (stays.has(p)) continue;
      const a = apex(i, j, 1), b = apex(i, j, -1);
      if (a < 0 || b < 0) continue;
      const q = a < b ? a * N + b : b * N + a;
      if (!free(q) || has(q) || ban.has(q)) continue;
      // the four are convex: the diagonals cross
      const dx = X[b] - X[a], dy = Y[b] - Y[a], s = dx * (Y[i] - Y[a]) - dy * (X[i] - X[a]), t = dx * (Y[j] - Y[a]) - dy * (X[j] - X[a]);
      if (!((s > CROSS && t < -CROSS) || (s < -CROSS && t > CROSS))) continue;
      let gain = -common(p);
      del(p);
      gain += common(q);
      add(q);
      if (worse(gain - LONG * (length - length0) / longest - (busy - busy0) * BUSY_COST) || ((holds(i, j, a) || holds(j, i, b)) && hit(q) >= 0)) { del(q); add(p); } else { tri += gain; keep(); }
    }
    while (m) del(U[m - 1] * N + V[m - 1]);
    for (let k = 0; k < best.n; k++) add(best.U[k] * N + best.V[k]);
    fill();
  }
  return { anneal, has, del, common, get pairs() { return Array.from({ length: m }, (_, k) => U[k] * N + V[k]); } };
}
