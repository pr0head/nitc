// The order of the visits where a link may go from either end: a fan and a wheel (calc-star.js), the most fields
// (calc-max.js). A link goes from the one visited later, where the key of the other is in hand already, or, if that one
// has thrown all it can, from the one before: then the key is fetched beforehand. A drawing like that is dense, and hardly
// a change of its order leaves every throw possible: so each is tried for the way alone first, and then only what it touches is looked at
// anew, the triangles with a portal moved and those over it. What the order has to hold to: calc-way.js. No DOM and no map here.
import { side } from './calc-base.js';
import { dice } from './calc-mesh.js';

// walks made better step by step, each of so many steps, and how bold they are: from and to, in roads between neighbours
const RUNS = 3, STEPS = 20000, HOT = 0.5, COLD = 0.03;
const NEAR = 10;   // so many neighbours of a portal it may be put beside
const ROW = 9;     // so many visits at most are moved at once
const KEYS = 4;    // so many keys of a portal are always fine; more only where the drawing has asked for as many already
// in the same roads: a throw that can't be made, a field lost, a stop for a key besides its own metres
const BAD = 8, LOST = 1, KEY = 3;

// list: [[from, to]], places of portals on the ground; need: so many fields at least; stock: place → keys in hand; from: where the
// player is, none: anywhere; stop: metres a stop for a key costs → [[[from, to], …], …]: the best order of each walk, none of a walk where
// some throw can't be made
export function turnsOf(g, list, { need, stock, stop, from = -1 }) {
  if (list.length < 2) return [];
  const { xy } = g, L = list.length, spots = [...new Set(list.flat())], N = spots.length, places = new Map(spots.map((i, p) => [i, p])), ready = (i) => g.list[i].mine && (g.list[i].resoCount ?? 8) === 8;
  const room = spots.map((i) => g.room[i]), hand = spots.map((i) => (ready(i) ? stock(i) : 0)), home = from < 0 ? null : spots.map((i) => g.len(from, i));
  // the links: who throws each, one: always the same; flip: the one visited before throws it
  const A = new Int32Array(L), B = new Int32Array(L), one = new Uint8Array(L), flip = new Uint8Array(L), at = new Map(), id = (i, j) => (i < j ? i + ' ' + j : j + ' ' + i), links = spots.map(() => []);
  list.forEach(([i, j], e) => {
    at.set(id(i, j), e);
    A[e] = places.get(i); B[e] = places.get(j); one[e] = +!(g.can(i, j) && g.can(j, i));
    links[A[e]].push(e); links[B[e]].push(e);
  });
  // so many keys of each at most
  const asked = spots.map((i) => (g.base.includes(i) ? 0 : list.filter(([, j]) => j === i).length)), most = spots.map((i) => (g.base.includes(i) ? Infinity : Math.max(KEYS, ...asked)));
  const other = (e, p) => (A[e] === p ? B[e] : A[e]), idle = spots.map((_, p) => hand[p] >= links[p].length), idles = idle.some(Boolean);
  // the fields: of each its links still to throw with the side it is on, and who is inside
  const sides = [], inside = [], around = spots.map(() => []), over = spots.map(() => []), seen = new Set(), near = new Map(), tie = (i, j) => { if (!near.has(i)) near.set(i, new Set()); near.get(i).add(j); };
  for (const [i, j] of [...list, ...g.standing, ...g.thrown]) { tie(i, j); tie(j, i); }
  for (const [i, j] of list) for (const k of near.get(i)) {
    if (!near.get(j).has(k)) continue;
    const v = [i, j, k], name = [...v].sort((a, b) => a - b).join(' '), t = sides.length;
    if (seen.has(name) || Math.abs(side(xy[i], xy[j], xy[k])) <= 1e-4) continue;
    seen.add(name);
    const covers = g.covers(i, j, k);
    sides.push([[i, j, k], [j, k, i], [k, i, j]].flatMap(([a, b, c]) => { const e = at.get(id(a, b)); return e === undefined ? [] : [e * 2 + ((side(xy[a], xy[b], xy[c]) > 0) === a < b)]; }));
    inside.push(spots.flatMap((p, n) => (!v.includes(p) && covers(p) ? [n] : [])));
    for (const p of new Set(sides[t].flatMap((u) => [A[u >> 1], B[u >> 1]]))) around[p].push(t);
    for (const p of inside[t]) over[p].push(t);
  }
  const T = sides.length, spare = Math.max(0, T - need);
  const len = new Float64Array(N * N);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (i !== j) len[i * N + j] = g.len(spots[i], spots[j]);
  const beside = spots.map((_, i) => spots.map((_, j) => j).filter((j) => j !== i).sort((a, b) => len[i * N + a] - len[i * N + b] || a - b).slice(0, NEAR));
  const road = beside.reduce((sum, [q], i) => sum + len[i * N + q], 0) / N || 1;

  // ---- an order, and what is wrong with it ----
  const seq = new Int32Array(N), pos = new Int32Array(N), count = new Int32Array(L * 2), mine = [], own = [];
  const by = (e) => (one[e] || (pos[A[e]] > pos[B[e]]) !== !!flip[e] ? A[e] : B[e]);
  // of each triangle and each visit what is wrong: throws that can't be made, fields lost, stops for a key; all of them. And how many throws there are
  const ofT = new Int32Array(T), ofP = [0, 1, 2, 3].map(() => new Int32Array(N)), wrong = [0, 0, 0, 0], had = [], visit = [0, 0, 0, 0];
  // of a triangle: who throws the last of it, and how many inside it have something to throw after that
  const closer = (t) => { let last = -1; for (const u of sides[t]) { const p = by(u >> 1); if (last < 0 || pos[p] > pos[last]) last = p; } return last; };
  const shuts = (t) => { const end = pos[closer(t)]; let n = 0; for (const p of inside[t]) if (pos[p] > end && ofP[3][p]) n++; return n; };
  // The throws of a visit from the last to the first: each the one that closes the fewest fields on one side of it, where only
  // one can be made. → how many are lost; `mine`: the throws in that order, if it is asked for, in any if it makes no difference
  function unwind(p, tell = false) {
    mine.length = own.length = 0;
    for (const e of links[p]) if (by(e) === p) { mine.push(e); count[e * 2] = count[e * 2 + 1] = 0; }
    for (const t of around[p]) if (closer(t) === p) { own.push(t); for (const u of sides[t]) if (by(u >> 1) === p && ++count[u] > 1) tell = true; }
    let lost = 0;
    if (!tell) return lost;
    for (let n = 0; n < mine.length; n++) {
      let pick = n, least = Infinity;
      for (let k = n; k < mine.length && least; k++) { const e = mine[k], more = Math.max(0, count[e * 2] - 1) + Math.max(0, count[e * 2 + 1] - 1); if (more < least) { least = more; pick = k; } }
      const e = mine[pick];
      mine[pick] = mine[n]; mine[n] = e;
      lost += least;
      for (let k = own.length - 1; k >= 0; k--) if (sides[own[k]].some((u) => u >> 1 === e)) { for (const u of sides[own[k]]) if (by(u >> 1) === p) count[u]--; own[k] = own.at(-1); own.pop(); }
    }
    return lost;
  }
  function look(p) {
    let early = 0;
    for (const e of links[p]) { const f = by(e); if (f !== p && pos[f] < pos[p]) early++; }
    visit[1] = unwind(p);
    visit[0] = Math.max(0, mine.length - room[p]) + Math.max(0, links[p].length - mine.length - most[p]);
    visit[2] = +(early > hand[p]);
    visit[3] = mine.length;
  }
  const price = ([bad, lost, keys]) => road * (BAD * (bad + Math.max(0, lost - spare)) + LOST * lost) + (road * KEY + stop) * keys;
  const good = () => !wrong[0] && wrong[1] <= spare;
  // metres between two places of the order, before the first and behind the last one too
  const gap = (p, q) => (q < 0 ? 0 : p < 0 ? (home ? home[q] : 0) : len[p * N + q]), who = (i) => (i < 0 || i >= N ? -1 : seq[i]);
  // who has only to be thrown to, with the keys in hand, isn't come to
  function wayOf() {
    let way = 0, last = -1, any = false;
    for (const p of seq) { if (idle[p] && !ofP[3][p]) continue; if (any || home) way += gap(last, p); last = p; any = true; }
    return way;
  }

  const random = dice(N * 7919 + L), found = [], turnOf = new Map([...list.map(([, j], k) => [j, k - L]), ...list.map(([i], k) => [i, k])]);
  // an anchor has more links than it can throw: it is visited before the others, or its links would have to be turned one by one
  const first = (p) => +g.base.includes(spots[p]), begin = spots.map((_, p) => p).sort((p, q) => first(q) - first(p) || turnOf.get(spots[p]) - turnOf.get(spots[q]));
  const old = new Int32Array(N), best = new Int32Array(N), bestFlip = new Uint8Array(L), markT = new Int32Array(T), markP = new Int32Array(N), tris = [], visits = [];
  let stamp = 0;
  for (let run = 0; run < RUNS; run++) {
    flip.fill(0); wrong.fill(0);
    begin.forEach((p, i) => { seq[i] = p; pos[p] = i; });
    for (let p = 0; p < N; p++) { look(p); visit.forEach((x, k) => { wrong[k] += ofP[k][p] = x; }); }
    for (let t = 0; t < T; t++) wrong[0] += ofT[t] = shuts(t);
    let way = wayOf(), paid = price(wrong), least = Infinity;
    const keep = () => { if (way + paid < least - 1e-6 && good()) { least = way + paid; best.set(seq); bestFlip.set(flip); } };
    keep();
    for (let k = 0; k < STEPS; k++) {
      const heat = road * HOT * (COLD / HOT) ** (k / STEPS), limit = -heat * Math.log(random() + 1e-12), p = Math.floor(random() * N), what = random();
      let lo = 0, hi = -1, more = 0, link = -1, moved;
      if (what < 0.06) {
        // a link from its other end: of one that throws too many, if there is any
        const full = wrong[0] ? [...seq].filter((q) => ofP[0][q]) : [], q = full.length ? full[Math.floor(random() * full.length)] : p, some = links[q].filter((e) => !one[e] && (full.length || flip[e]));
        if (!some.length) continue;
        link = some[Math.floor(random() * some.length)];
        flip[link] ^= 1;
        moved = [A[link], B[link]];
      } else {
        const q = beside[p][Math.floor(random() ** 2 * beside[p].length)], i = pos[p], j = pos[q];
        if (what < 0.72) {
          // a visit or a few in a row go beside a neighbour, turned round if need be
          const size = what < 0.4 ? 1 : 2 + Math.floor(random() * (ROW - 1)), a = random() < 0.5 ? i : i - size + 1, b = a + size - 1, after = random() < 0.5, to = after ? j : j - 1;
          if (a < 0 || b >= N || (j >= a && j <= b) || to === a - 1 || to === b) continue;
          const turned = after ? i !== a : i !== b, [x, y] = turned ? [b, a] : [a, b];
          more = gap(who(a - 1), who(b + 1)) - gap(who(a - 1), seq[a]) - gap(seq[b], who(b + 1)) + gap(who(to), seq[x]) + gap(seq[y], who(to + 1)) - gap(who(to), who(to + 1));
          if (!idles && more - paid > limit) continue;
          old.set(seq);
          moved = seq.slice(a, b + 1);
          if (turned) moved.reverse();
          if (to > b) { seq.copyWithin(a, b + 1, to + 1); seq.set(moved, to - size + 1); } else { seq.copyWithin(to + 1 + size, to + 1, a); seq.set(moved, to + 1); }
          lo = Math.min(a, to + 1); hi = Math.max(b, to);
        } else {
          // the road between the two turned round, so that they are side by side
          [lo, hi] = i < j ? [i + 1, j] : [j, i - 1];
          if (lo >= hi) continue;
          more = gap(who(lo - 1), seq[hi]) + gap(seq[lo], who(hi + 1)) - gap(who(lo - 1), seq[lo]) - gap(seq[hi], who(hi + 1));
          if (!idles && more - paid > limit) continue;
          old.set(seq);
          seq.subarray(lo, hi + 1).reverse();
          moved = seq.subarray(lo, hi + 1);
        }
        for (let n = lo; n <= hi; n++) pos[seq[n]] = n;
      }
      stamp++; tris.length = visits.length = had.length = 0;
      const touch = (q) => { if (markP[q] !== stamp) { markP[q] = stamp; visits.push(q); } };
      for (const q of moved) {
        for (const of of [around[q], over[q]]) for (const t of of) if (markT[t] !== stamp) { markT[t] = stamp; tris.push(t); }
        touch(q);
        for (const e of links[q]) { const o = other(e, q); if (link >= 0 || (pos[o] >= lo && pos[o] <= hi)) touch(o); }
      }
      const next = wrong.slice();
      for (const q of visits) { look(q); for (let n = 0; n < 4; n++) { next[n] += visit[n] - ofP[n][q]; had.push(ofP[n][q]); ofP[n][q] = visit[n]; } }
      for (const t of tris) { const n = shuts(t); next[0] += n - ofT[t]; had.push(ofT[t]); ofT[t] = n; }
      if (idles) more = wayOf() - way;
      const pay = price(next);
      if (more + pay - paid > limit) {
        if (link >= 0) flip[link] ^= 1;
        for (let n = lo; n <= hi; n++) { seq[n] = old[n]; pos[seq[n]] = n; }
        visits.forEach((q, n) => { for (let m = 0; m < 4; m++) ofP[m][q] = had[n * 4 + m]; });
        tris.forEach((t, n) => { ofT[t] = had[visits.length * 4 + n]; });
        continue;
      }
      for (let n = 0; n < 4; n++) wrong[n] = next[n]; way += more; paid = pay;
      keep();
    }
    if (least === Infinity) continue;
    flip.set(bestFlip);
    best.forEach((p, i) => { seq[i] = p; pos[p] = i; });
    found.push([...seq].flatMap((p) => { unwind(p, true); return mine.map((e) => (A[e] === p ? list[e] : [list[e][1], list[e][0]])).reverse(); }));
  }
  return found;
}
