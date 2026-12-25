// A shorter way for the throws of «Максимум полей» (calc-max.js): the visits to the portals change
// places in the order while the plan has as many fields and every throw can still be made. Which
// links there are and which way they go stays. No DOM and no map here.

const TRIES = 8;   // places for a visit that are looked at closer, the nearest first
const ROUNDS = 12;
const STEP = 16;   // a visit has 8 throws at most: there is room for another one between any two

// P: pairsOf() of calc-mesh.js; F: facesOf() of these throws; throws: [[from, to]], every one of them possible;
// late(): it is time to stop. → the same throws in their new order
export function shorter(P, F, throws, late = () => false) {
  const { N, len, pair } = P, { E, pairs, up, sides, edges, over } = F;
  const at = new Map(pairs.map((p, e) => [p, e])), from = new Int32Array(E).fill(-1), time = new Float64Array(E).fill(Infinity), moved = new Float64Array(E), mark = new Int32Array(E);
  let stamp = 0;
  const visits = [], mine = Array.from({ length: N }, () => []), covers = Array.from({ length: N }, () => []); // of a portal: its throws, the triangles over it
  for (let e = 0; e < E; e++) if (up[e]) time[e] = -1;
  for (const [i, j] of throws) {
    const e = at.get(pair([i, j]));
    from[e] = i;
    mine[i].push(e);
    if (visits.at(-1)?.p === i) visits.at(-1).list.push(e); else visits.push({ p: i, list: [e] });
  }
  over.forEach((under, t) => { for (const p of under) covers[p].push(t); });
  const number = () => visits.forEach(({ list }, k) => list.forEach((e, n) => { time[e] = k * STEP + n; }));
  const now = (e) => (mark[e] === stamp ? moved[e] : time[e]);
  // when the triangle closes; the fields an edge closes: the triangles on one side of it are one in another
  const done = (t, of) => { const [a, b, c] = edges[t]; return Math.max(of(a), of(b), of(c)); };
  const was = (e) => time[e];
  function closes(e, of) {
    let left = 0, right = 0;
    const x = of(e);
    if (x < 0 || x === Infinity) return 0;
    for (const u of sides[e]) if (done(u >> 1, of) === x) { if (u & 1) left = 1; else right = 1; }
    return left + right;
  }
  // the visit put right before the place k: is it as good
  function fits({ p, list }, k) {
    stamp++;
    list.forEach((e, n) => { mark[e] = stamp; moved[e] = (k - 1) * STEP + STEP / 2 + n; });
    const last = moved[list.at(-1)];
    for (const t of covers[p]) if (done(t, now) < last) return false;
    const near = new Set();
    for (const e of list) for (const u of sides[e]) {
      const t = u >> 1, end = done(t, now);
      for (const q of over[t]) for (const f of mine[q]) if (now(f) > end) return false;
      for (const f of edges[t]) near.add(f);
    }
    let gain = 0;
    for (const e of near) gain += closes(e, now) - closes(e, was);
    return gain >= 0;
  }
  const d = (a, b) => (a && b ? len[a.p * N + b.p] : 0);
  number();
  for (let round = 0, better = true; better && round < ROUNDS; round++) {
    better = false;
    for (let i = 0; i < visits.length; i++) {
      if (!(i & 31) && late()) return throwsOf();
      const v = visits[i], a = visits[i - 1], b = visits[i + 1], out = d(a, v) + d(v, b) - d(a, b);
      if (out < 1) continue;
      const places = [];
      for (let k = 0; k <= visits.length; k++) {
        if (k === i || k === i + 1) continue;
        const gain = out - d(visits[k - 1], v) - d(v, visits[k]) + d(visits[k - 1], visits[k]);
        if (gain > 1) places.push([gain, k]);
      }
      places.sort((x, y) => y[0] - x[0] || x[1] - y[1]);
      const [, k] = places.slice(0, TRIES).find(([, place]) => fits(v, place)) ?? [];
      if (k === undefined) continue;
      visits.splice(i, 1);
      visits.splice(k > i ? k - 1 : k, 0, v);
      // two visits to one portal in a row are one
      for (let q = visits.length - 1; q > 0; q--) if (visits[q].p === visits[q - 1].p) { visits[q - 1].list.push(...visits[q].list); visits.splice(q, 1); }
      number();
      better = true;
      if (k > i) i--;
    }
  }
  return throwsOf();
  function throwsOf() { return visits.flatMap(({ p, list }) => list.map((e) => { const i = Math.floor(pairs[e] / N); return [p, i === p ? pairs[e] % N : i]; })); }
}
