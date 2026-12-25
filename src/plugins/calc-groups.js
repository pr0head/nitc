// «Только с имеющимися ключами» when there are few of them (calc-max.js): a mesh thinned to the keys
// there are is left with chains that close nothing, so here it is built the other way round, out of
// triangles and small groups of them, each link with a key kept for it. No DOM and no map here.
//
// Again and again what is around some portal is taken out and built anew, in another way; it stays unless
// there are fewer triangles then. The dice are the same every time and the number of moves is given.
import { CROSS } from './calc-base.js';
import { dice } from './calc-mesh.js';

const NEAR = 12;    // links of a portal that are looked at, the shortest
const AROUND = 6;   // portals built anew at a time, at most
const TIE = 0.01;   // of as many triangles the shorter links
const IDLE = 500;   // moves in a row that have made nothing better: enough

// P: pairsOf() of calc-mesh.js; keys: of each portal; from: pairs to begin with, as many of them as there are
// keys for. → build({moves, ban: pairs that may not be in it from now on, tick(share): from time to time, true:
// enough}) → {pairs: the fixed ones too, count: of triangles}. Called again it goes on from what it has built
export function groupsOf(P, keys, { from = [], seed = 1 } = {}) {
  const { N, X, Y, way, fixed, all, len, longest } = P, r = dice(seed);
  // ---- the links there may be ----
  const seen = new Int32Array(N), stands = new Set(fixed), said = new Set(from), pairs = [...fixed];
  for (const p of all) {
    const i = Math.floor(p / N), j = p % N;
    if (stands.has(p) || !(said.has(p) || seen[i] < NEAR || seen[j] < NEAR)) continue;
    seen[i]++; seen[j]++;
    pairs.push(p);
  }
  const E = pairs.length, F = fixed.length, U = Int32Array.from(pairs, (p) => Math.floor(p / N)), V = Int32Array.from(pairs, (p) => p % N);
  const at = new Map(pairs.map((p, e) => [p, e])), beside = Array.from({ length: N }, () => []), over = Array.from({ length: E }, () => []);
  for (let e = 0; e < E; e++) { beside[U[e]].push(e); beside[V[e]].push(e); }
  const bank = (a, b, c) => { const s = (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]); return s > CROSS ? 1 : s < -CROSS ? -1 : 0; };
  for (let e = F; e < E; e++) {
    const a = U[e], b = V[e], x1 = Math.min(X[a], X[b]), x2 = Math.max(X[a], X[b]), y1 = Math.min(Y[a], Y[b]), y2 = Math.max(Y[a], Y[b]);
    for (let f = e + 1; f < E; f++) {
      const c = U[f], d = V[f];
      if (a === c || a === d || b === c || b === d || Math.max(X[c], X[d]) < x1 || Math.min(X[c], X[d]) > x2 || Math.max(Y[c], Y[d]) < y1 || Math.min(Y[c], Y[d]) > y2) continue;
      if (bank(a, b, c) * bank(a, b, d) < 0 && bank(c, d, a) * bank(c, d, b) < 0) { over[e].push(f); over[f].push(e); }
    }
  }
  // the triangles of them: three links each; of: those of a link, by: those of a portal
  const T = [], of = Array.from({ length: E }, () => []), by = Array.from({ length: N }, () => []);
  for (let e = 0; e < E; e++) for (const f of beside[U[e]]) {
    const k = U[f] === U[e] ? V[f] : U[f];
    if (k <= V[e]) continue;
    const h = at.get(V[e] * N + k);
    if (h === undefined || (e < F && f < F && h < F) || !bank(U[e], V[e], k)) continue;
    for (const x of [e, f, h]) of[x].push(T.length);
    for (const p of [U[e], V[e], k]) by[p].push(T.length);
    T.push([e, f, h]);
  }

  // ---- what is built ----
  const has = new Uint8Array(E), out = new Uint8Array(E), bar = new Int32Array(E), got = new Uint8Array(T.length), two = new Int32Array(E), holder = new Int32Array(E).fill(-1), spare = Int32Array.from(keys);
  let count = 0, length = 0, mark = 0, rest = keys.reduce((s, x) => s + x, 0); // rest: keys kept for no link
  const asked = new Int32Array(N), dry = new Uint8Array(N), takes = (e, p) => way[(U[e] === p ? V[e] : U[e]) * N + p] > 0;
  // a key of p, one of the links it is kept for thrown to its other end instead if need be
  function free(p) {
    if (spare[p] > 0) return true;
    asked[p] = mark;
    for (const e of beside[p]) {
      if (holder[e] !== p) continue;
      const q = U[e] === p ? V[e] : U[e];
      if (asked[q] === mark || !takes(e, q) || !free(q)) continue;
      holder[e] = q; spare[q]--; spare[p]++;
      return true;
    }
    return false;
  }
  // the link the triangle is without; one of the two put just before is e
  const last = (t, e = -1) => T[t].find((f) => !has[f] && f !== e);
  function put(e) {
    if (e >= F) {
      mark++;
      const p = [U[e], V[e]].find((q) => takes(e, q) && asked[q] !== mark && free(q));
      if (p === undefined) { for (let q = 0; q < N; q++) if (asked[q] === mark) dry[q] = 1; return false; }
      holder[e] = p; spare[p]--; rest--;
      length += len[pairs[e]];
    }
    has[e] = 1;
    for (const f of over[e]) bar[f]++;
    for (const t of of[e]) if (++got[t] === 3) { count++; two[e]--; } else if (got[t] === 2) two[last(t)]++;
    return true;
  }
  function drop(e) {
    has[e] = 0; dry.fill(0);
    spare[holder[e]]++; holder[e] = -1; rest++;
    length -= len[pairs[e]];
    for (const f of over[e]) bar[f]--;
    for (const t of of[e]) if (got[t]-- === 3) { count--; two[e]++; } else if (got[t] === 1) two[last(t, e)]--;
  }
  const idle = (e) => !of[e].some((t) => got[t] === 3), score = () => count - TIE * length / longest;
  // triangles of these portals, the most of them for a key first, till there is no room or no key. → the links put
  function build(ps, bold) {
    const list = [...new Set(ps.flatMap((p) => by[p]))], worth = new Float64Array(list.length), made = [];
    dry.fill(0);
    for (let n = list.length; n;) {
      let m = 0;
      for (let k = 0; k < n; k++) {
        const t = list[k];
        if (got[t] === 3 || 3 - got[t] > rest) continue;
        let gain = got[t] === 2 ? 0 : 1, open = true;
        for (const e of T[t]) if (!has[e]) {
          if (bar[e] || (dry[U[e]] || !takes(e, U[e])) && (dry[V[e]] || !takes(e, V[e]))) { open = false; break; }
          gain += two[e];
        }
        // what has no room or no key now has none till something is taken out
        if (!open) continue;
        worth[m] = gain / (3 - got[t]) * (1 + bold * r());
        list[m++] = t;
      }
      n = m;
      // the best of them there are keys for
      for (let whole = false; !whole && n;) {
        let pick = 0;
        for (let k = 1; k < n; k++) if (worth[k] > worth[pick]) pick = k;
        const mine = [], known = dry.slice();
        whole = true;
        for (const e of T[list[pick]]) if (!has[e]) { if (whole = put(e)) mine.push(e); else break; }
        if (whole) { made.push(...mine); break; }
        list[pick] = list[--n]; worth[pick] = worth[n];
        if (mine.length) { mine.forEach(drop); dry.set(known); }
      }
    }
    return made;
  }
  for (let e = 0; e < F; e++) put(e);
  for (const p of from) { const e = at.get(p); if (e >= F && !has[e] && !bar[e]) put(e); }
  const ends = Array.from({ length: N }, (_, i) => i).filter((i) => by[i].length);
  for (let e = F; e < E; e++) if (has[e] && idle(e)) drop(e);
  const next = ends.map((i) => ends.filter((j) => j !== i).sort((a, b) => len[i * N + a] - len[i * N + b] || a - b).slice(0, AROUND - 1));
  return ({ moves = 4000, ban = new Set(), tick = () => false } = {}) => {
    for (const p of ban) { const e = at.get(p); if (e === undefined || out[e]) continue; if (has[e]) drop(e); out[e] = 1; bar[e]++; }
    if (ends.length) build(ends, 0);
    for (let m = 0, top = score(), since = 0; ends.length && m < moves && m - since < IDLE; m++) {
      if (!(m & 63) && tick(m / moves)) break;
      if (score() > top + 1e-9) { top = score(); since = m; }
      const k = Math.floor(r() * ends.length), ps = [ends[k], ...next[k].slice(0, Math.floor(r() * AROUND))], was = score(), old = [];
      for (const p of ps) for (const e of beside[p]) if (e >= F && has[e]) { old.push(e); drop(e); }
      const now = build(ps, 1.5);
      if (score() >= was) continue;
      now.forEach(drop);
      for (const e of old) put(e);
    }
    for (let e = F; e < E; e++) if (has[e] && idle(e)) drop(e);
    return { pairs: pairs.filter((_, e) => has[e]), count };
  };
}
