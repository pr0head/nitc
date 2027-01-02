// The way round a drawing (calc-web.js, calc-nest.js, the wheel of calc-star.js): the links stay, the order of the
// visits is looked for. A field closes with the last of its three links, so a portal far out may throw early, as long as
// no field is closed over one that is still to throw. Each portal throws all it has in one visit.
//
// turn: a link may go from its other end, too: then it goes from the one visited later, where the key of the other is in
// hand already. Without it every link goes the way it went.
//
// A key has to be in hand before the throw: where a portal is thrown to before its own visit, it is come to once
// more, for the key. That is counted as «Шаги» will have it, and such a stop is to save more than STOP metres.
// No DOM and no map here.
import { side } from './calc-base.js';
import { stepsFor } from './calc-common.js';
import { dice } from './calc-mesh.js';

// metres; at 100 the way of a web is 3 % shorter, and there are half as many more of such stops
export const STOP = 300;
// walks made better step by step, each of so many steps; fewer where one takes long: WORK is for all of them
const RUNS = 6, STEPS = 6000, WORK = 6e7;
// so many of the best are looked at as «Шаги» has them
const TRIED = 6;

// made: run() of the ground → the same drawing in the order of the shortest way there is found, or as it is. keys: portal's id → how
// many in hand, none said: the way is looked for as if there were none
export function shortest(g, made, { keys, turn = false } = {}) {
  const todo = made.throws.slice(g.thrown.length), need = made.fields.length - made.early;
  const worth = (it) => { const { total, steps } = stepsFor(g, it, { stock: keys }); return { it, bad: total.bad.length, fields: total.fields, cost: total.path + STOP * steps.length }; };
  let best = null;
  for (const { throws } of waysOf(g, todo, { need, turn, stock: (i) => keys?.(g.list[i].id) ?? 0, from: g.thrown.at(-1)?.[0] }).slice(0, TRIED)) {
    const it = g.run(throws);
    if (it.gone.length || it.turned || it.fields.length < made.fields.length) continue;
    best ??= worth(made);
    const got = worth({ ...made, ...it });
    if (got.bad < best.bad || (got.bad === best.bad && (got.fields > best.fields || (got.fields === best.fields && got.cost < best.cost - 0.5)))) best = got;
  }
  return best?.it ?? made;
}

// list: [[from, to]], places of portals on the ground; need: so many fields at least; stock: place → keys in hand; from: where the
// player is, -1: anywhere → [{throws: [[from, to]], cost}], the best first, each of another order; [] if none was found
export function waysOf(g, list, { need = 0, turn = false, stock = () => 0, from = -1, runs = RUNS, steps = STEPS } = {}) {
  if (list.length < 2) return [];
  const spots = [...new Set([...list.map(([i]) => i), ...list.map(([, j]) => j)])], places = new Map(spots.map((i, k) => [i, k])), at = new Map(), id = (i, j) => (i < j ? i + ' ' + j : j + ' ' + i);
  const todo = list.map(([i, j], k) => { at.set(id(i, j), k); return { from: places.get(i), to: places.get(j), either: turn && g.can(i, j) && g.can(j, i) }; });
  const near = new Map(), tie = (i, j) => { if (!near.has(i)) near.set(i, new Set()); near.get(i).add(j); };
  for (const [i, j] of [...list, ...g.standing, ...g.thrown]) { tie(i, j); tie(j, i); }
  const P = spots.length, L = todo.length, xy = g.xy;
  // the fields: of each its links still to throw with the side it is on, its size and who of those to throw is inside
  const tris = [], seen = new Set(), thrower = spots.map((i) => list.some(([a]) => a === i) || turn);
  for (const [i, j] of list) for (const k of near.get(i)) {
    if (!near.get(j).has(k)) continue;
    const v = [i, j, k], name = [...v].sort((a, b) => a - b).join(' '), size = Math.abs(side(xy[i], xy[j], xy[k]));
    if (seen.has(name) || size <= 1e-4) continue;
    seen.add(name);
    const over = g.covers(i, j, k);
    tris.push({ size, of: [[i, j, k], [j, k, i], [k, i, j]].flatMap(([a, b, c]) => { const e = at.get(id(a, b)); return e === undefined ? [] : [e * 2 + ((side(xy[a], xy[b], xy[c]) > 0) === a < b)]; }), inside: spots.flatMap((p, n) => (!v.includes(p) && thrower[n] && over(p) ? [n] : [])) });
  }
  const len = new Float64Array(P * P), home = from < 0 ? null : spots.map((i) => g.len(from, i));
  for (let i = 0; i < P; i++) for (let j = 0; j < P; j++) if (i !== j) len[i * P + j] = g.len(spots[i], spots[j]);
  const metre = len.reduce((a, b) => Math.max(a, b), 0) * 1.5, hand = spots.map(stock), ready = spots.map((i) => g.list[i].mine && (g.list[i].resoCount ?? 8) === 8), room = spots.map((i) => g.room[i]);
  // who throws: the rest are come to for their keys alone
  const busy = spots.map((_, k) => k).filter((k) => thrower[k]), N = busy.length;
  const pos = new Int32Array(P), time = new Int32Array(L), ends = new Int32Array(L), largest = new Int32Array(L * 2), shut = new Int32Array(P), inc = new Int32Array(P), out = new Int32Array(P), due = new Int32Array(P), got = new Int32Array(P), road = [];
  const line = new Int32Array(L), first = new Int32Array(P + 1);
  const LATE = 1 << 30;
  // seq: who is visited in turn
  function look(seq) {
    for (let i = 0; i < N; i++) pos[seq[i]] = i;
    inc.fill(0); out.fill(0); largest.fill(-1); shut.fill(LATE); due.fill(LATE); got.fill(0);
    let bad = 0, way = 0, lost = 0;
    for (let k = 0; k < L; k++) {
      let { from: f, to: t, either } = todo[k];
      if (either && pos[t] > pos[f]) [f, t] = [t, f];
      ends[k] = f * P + t;
      time[k] = pos[f] * 512 + out[f]++; // the links of a portal in the turn they are listed
      inc[t]++;
    }
    for (let n = 0; n < tris.length; n++) {
      const { of, inside, size } = tris[n];
      let last = of[0];
      for (let i = 1; i < of.length; i++) if (time[of[i] >> 1] > time[last >> 1]) last = of[i];
      // a link closes one field on each side, the largest
      const other = largest[last];
      if (other >= 0) lost++;
      if (other < 0 || tris[other].size < size) largest[last] = n;
      const then = time[last >> 1];
      for (let i = 0; i < inside.length; i++) if (then < shut[inside[i]]) shut[inside[i]] = then;
    }
    for (let i = 0; i < N; i++) { const p = seq[i]; if (out[p]) bad += (i * 512 + out[p] - 1 > shut[p]) + Math.max(0, out[p] - room[p]); }
    // the throws in turn; a portal has to have been come to before the first throw to it there is no key for
    first.fill(0);
    for (let k = 0; k < L; k++) first[(time[k] >> 9) + 1]++;
    for (let i = 0; i < N; i++) first[i + 1] += first[i];
    for (let k = 0; k < L; k++) line[first[time[k] >> 9] + (time[k] & 511)] = k;
    let stops = 0;
    const late = [];
    for (let n = 0; n < L; n++) {
      const e = ends[line[n]], t = e % P, f = (e - t) / P;
      if (got[t]++ < hand[t] && ready[t]) continue;
      if (due[t] < LATE) continue;
      due[t] = pos[f];
      if (!out[t] || pos[t] >= pos[f]) late.push(t);
    }
    road.length = 0;
    for (let i = 0; i < N; i++) if (out[seq[i]]) road.push(seq[i], i);
    // what is late is so in the order of the throws: each stop goes where it makes the way longest the least
    for (const t of late) {
      let best = 0, least = Infinity;
      for (let i = 0; i < road.length; i += 2) {
        const next = road[i], prev = i ? road[i - 2] : -1, a = prev >= 0 ? len[prev * P + t] : home ? home[t] : 0, more = a + len[t * P + next] - (prev >= 0 ? len[prev * P + next] : home ? home[next] : 0);
        if (more < least) { least = more; best = i; }
        if (road[i + 1] === due[t]) break;
      }
      road.splice(best, 0, t, -1);
      stops++;
    }
    for (let i = 0; i < road.length; i += 2) way += i ? len[road[i - 2] * P + road[i]] : home ? home[road[i]] : 0;
    bad += Math.max(0, need - tris.length + lost);
    return { bad, cost: way + STOP * stops + metre * bad };
  }
  const found = new Map(), random = dice(P * 7919 + L);
  const keep = (now, seq) => {
    if (now.bad) return;
    look(seq);
    const throws = Array.from(line, (k) => [spots[Math.floor(ends[k] / P)], spots[ends[k] % P]]);
    found.set(throws.join(' '), { throws, cost: now.cost });
  };
  const work = N + L * 3 + tris.reduce((sum, t) => sum + 4 + t.inside.length, 0), most = Math.min(steps, Math.ceil(WORK / runs / work));
  // where the links give way a short road through the portals is nearly the answer. One with more links than it can throw,
  // an anchor, goes before it
  const begin = [Int32Array.from(busy)], links = new Int32Array(P);
  for (const { from: f, to: t } of todo) { links[f]++; links[t]++; }
  const heavy = busy.filter((p) => links[p] > room[p]), others = busy.filter((p) => links[p] <= room[p]), start = heavy.length ? others.reduce((to, p) => { to[p] = len[heavy.at(-1) * P + p]; return to; }, new Float64Array(P)) : home;
  for (let k = 0; turn && others.length && k < runs - 1; k++) begin.push(Int32Array.from([...heavy, ...roadOf(others, len, P, start, k)]));
  for (let run = 0; run < runs; run++) {
    const seq = begin[run % begin.length].slice(), next = seq.slice(), kept = seq.slice(), heat = metre * (turn ? 0.02 : 0.2);
    let now = look(seq), best = now;
    for (let k = 0; k < most; k++) {
      const i = Math.floor(random() * N), what = random();
      next.set(seq);
      if (what < 0.45) { const j = Math.floor(random() * N), p = seq[i]; if (i === j) continue; if (i < j) next.copyWithin(i, i + 1, j + 1); else next.copyWithin(j + 1, j, i); next[j] = p; }
      else if (what < 0.7) {
        // a run of visits as it is, to another place
        const size = 2 + Math.floor(random() * Math.min(12, N - i - 2)), j = Math.floor(random() * (N - size + 1));
        if (i + size > N || i === j) continue;
        const piece = seq.slice(i, i + size);
        if (i < j) next.copyWithin(i, i + size, j + size); else next.copyWithin(j + size, j, i);
        next.set(piece, j);
      } else { const j = Math.floor(random() * N); if (i === j) continue; next.subarray(Math.min(i, j), Math.max(i, j) + 1).reverse(); }
      const it = look(next);
      if (it.cost > now.cost && random() >= Math.exp((now.cost - it.cost) / (heat * (1 - k / most) ** 3 + 1))) continue;
      seq.set(next); now = it;
      if (now.cost < best.cost) { best = now; kept.set(seq); }
    }
    keep(best, kept);
  }
  return [...found.values()].sort((a, b) => a.cost - b.cost);
}

// A short road through them all, whatever is thrown: the nearest next, then pieces turned round and moved while it gets shorter.
// home: metres to each from where it begins, null: it begins at any; which: the first is the which-th nearest to that
function roadOf(list, len, P, home, which) {
  const n = list.length, d = (a, b) => (a < 0 ? (home ? home[b] : 0) : b < 0 ? 0 : len[a * P + b]);
  const left = new Set(list), road = [];
  let p = home ? [...list].sort((a, b) => home[a] - home[b] || a - b)[which % n] : list[Math.floor(which * n / RUNS) % n];
  for (;;) { road.push(p); left.delete(p); if (!left.size) break; let q = -1; for (const o of left) if (q < 0 || len[p * P + o] < len[p * P + q]) q = o; p = q; }
  for (let better = true; better;) {
    better = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = i ? road[i - 1] : -1, b = j < n - 1 ? road[j + 1] : -1;
      if (d(a, road[j]) + d(road[i], b) >= d(a, road[i]) + d(road[j], b) - 1e-6) continue;
      for (let x = i, y = j; x < y; x++, y--) [road[x], road[y]] = [road[y], road[x]];
      better = true;
    }
    for (let i = 0; i < n; i++) for (let size = 1; size <= 3 && i + size < n; size++) {
      const a = i ? road[i - 1] : -1, b = i + size < n ? road[i + size] : -1, save = d(a, road[i]) + d(road[i + size - 1], b) - (b < 0 ? 0 : d(a, b));
      let to = -1, gain = 1e-6;
      for (let k = 0; save > gain && k <= n; k++) {
        if (k >= i && k <= i + size) continue;
        const x = k ? road[k - 1] : -1, y = k < n ? road[k] : -1, less = save - d(x, road[i]) - d(road[i + size - 1], y) + (y < 0 ? 0 : d(x, y));
        if (less > gain) { gain = less; to = k; }
      }
      if (to < 0) continue;
      const piece = road.splice(i, size);
      road.splice(to > i ? to - size : to, 0, ...piece);
      better = true;
    }
  }
  return road;
}
