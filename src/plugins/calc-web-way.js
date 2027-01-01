// The way round a web (calc-web.js). Its portals needn't be visited from the inside out: a field closes with the
// last of its three links, so an outer portal may throw early, as long as the links between those it is linked to
// are not there yet. Here is the order of the visits for the shortest way with every throw possible and every field closed. Each
// portal throws all it has in one visit. A link goes from the outer end, as in the chain: three keys and three throws a portal at most.
//
// A key has to be in hand before the throw: where a portal is thrown to before its own visit, it is come to once
// more, for the key. That is counted as «Шаги» will have it, and such a stop is to save more than STOP metres.
// No DOM and no map here.
import { side } from './calc-base.js';
import { dice } from './calc-mesh.js';

// metres; at 100 the way is 3 % shorter, and there are half as many more of such stops
export const STOP = 300;
// walks made better step by step, each of so many steps
const RUNS = 6, STEPS = 6000;

// chain: the places of the portals on the ground, the inside first; stock: place → keys in hand; from: where the player is, -1: anywhere
// → [{throws: [[from, to]], cost}], the best first, each of another order; [] if none was found
export function waysOf(g, chain, { stock = () => 0, from = -1, runs = RUNS, steps = STEPS } = {}) {
  const P = chain.length, xy = chain.map((i) => g.xy[i]), links = [], at = new Map();
  for (let p = 1; p < P; p++) for (let q = p - 1; q >= Math.max(0, p - 3); q--) {
    // from the inner end only where the outer one can't throw
    const up = g.up(chain[p], chain[q]), out = g.can(chain[p], chain[q]);
    if (!up && !out && !g.can(chain[q], chain[p])) return [];
    at.set(p * P + q, links.length);
    links.push({ p, q, up, from: out ? p : q, to: out ? q : p });
  }
  const todo = links.filter((e) => !e.up), L = links.length, E = todo.length;
  if (!E) return [];
  // the fields: three of four in a row; of each its links with the side it is on, and who is inside
  const tris = [];
  for (let a = 2; a < P; a++) for (let b = a - 1; b > a - 3 && b > 0; b--) for (let c = b - 1; c >= Math.max(0, a - 3); c--) {
    const of = [[a, b, c], [b, c, a], [a, c, b]].map(([x, y, z]) => at.get(x * P + y) * 2 + (side(xy[x], xy[y], xy[z]) > 0)), over = g.covers(chain[a], chain[b], chain[c]);
    if (of.some((s) => !links[s >> 1].up)) tris.push({ of, inside: chain.flatMap((i, k) => (k !== a && k !== b && k !== c && over(i) ? [k] : [])) });
  }
  const len = new Float64Array(P * P), home = from < 0 ? null : chain.map((i) => g.len(from, i));
  for (let i = 0; i < P; i++) for (let j = 0; j < P; j++) if (i !== j) len[i * P + j] = g.len(chain[i], chain[j]);
  const metre = Math.max(...len) * 1.5, hand = chain.map(stock), ready = chain.map((i) => g.list[i].mine && (g.list[i].resoCount ?? 8) === 8), room = chain.map((i) => g.room[i]);
  const busy = [...new Set(todo.flatMap(({ p, q }) => [p, q]))].sort((a, b) => a - b), N = busy.length;
  const pos = new Int32Array(P), time = new Int32Array(L), closes = new Uint8Array(L * 2), shut = new Int32Array(P), inc = new Int32Array(P), out = new Int32Array(P), due = new Int32Array(P), road = [];
  const LATE = 1 << 30;
  // seq: who is visited in turn
  function look(seq) {
    for (let i = 0; i < N; i++) pos[seq[i]] = i;
    inc.fill(0); out.fill(0); closes.fill(0); shut.fill(LATE); due.fill(LATE); time.fill(-1);
    let bad = 0, way = 0;
    for (let k = 0; k < L; k++) {
      const { up, from: f, to: t } = links[k];
      if (up) continue;
      time[k] = pos[f] * 32 + Math.min(out[f], 31); // the links of a portal in turn: to the nearest in the chain first
      out[f]++; inc[t]++;
    }
    for (const { of, inside } of tris) {
      let last = of[0];
      if (time[of[1] >> 1] > time[last >> 1]) last = of[1];
      if (time[of[2] >> 1] > time[last >> 1]) last = of[2];
      if (closes[last]++) bad++;
      const then = time[last >> 1];
      for (let i = 0; i < inside.length; i++) if (then < shut[inside[i]]) shut[inside[i]] = then;
    }
    for (const p of busy) if (out[p]) bad += (pos[p] * 32 + out[p] - 1 > shut[p]) + Math.max(0, out[p] - room[p]);
    // when a portal has to have been come to: before the first throw to it there is no key for
    for (let k = 0; k < L; k++) if (time[k] >= 0) {
      const { from: f, to: t } = links[k];
      if (pos[f] < due[t] && (!ready[t] || inc[t] > hand[t])) {
        let before = 0;
        if (ready[t] && hand[t]) for (let m = 0; m < L; m++) if (time[m] >= 0 && m !== k && links[m].to === t && time[m] < time[k]) before++;
        if (!ready[t] || before >= hand[t]) due[t] = pos[f];
      }
    }
    // the visits, each with what it is: its number in seq, or -1, a stop
    road.length = 0;
    let stops = 0;
    for (let i = 0; i < N; i++) if (out[seq[i]]) road.push(seq[i], i);
    for (;;) {
      let t = -1;
      for (const p of busy) if (due[p] < LATE && (t < 0 || due[p] < due[t])) t = p;
      if (t < 0) break;
      const last = due[t];
      due[t] = LATE;
      if (out[t] && pos[t] < last) continue;
      let best = 0, least = Infinity;
      for (let i = 0; i < road.length; i += 2) {
        const next = road[i], prev = i ? road[i - 2] : -1, a = prev >= 0 ? len[prev * P + t] : home ? home[t] : 0, more = a + len[t * P + next] - (prev >= 0 ? len[prev * P + next] : home ? home[next] : 0);
        if (more < least) { least = more; best = i; }
        if (road[i + 1] === last) break;
      }
      road.splice(best, 0, t, -1);
      stops++;
    }
    for (let i = 0; i < road.length; i += 2) way += i ? len[road[i - 2] * P + road[i]] : home ? home[road[i]] : 0;
    return { bad, cost: way + STOP * stops + metre * bad };
  }
  const found = new Map(), random = dice(P * 7919 + E);
  const keep = (now, seq) => {
    if (now.bad) return;
    look(seq);
    const throws = links.map((_, k) => k).filter((k) => time[k] >= 0).sort((a, b) => time[a] - time[b]).map((k) => [chain[links[k].from], chain[links[k].to]]);
    found.set(throws.join(' '), { throws, cost: now.cost });
  };
  for (let run = 0; run < runs; run++) {
    let now = look(busy), best = now;
    const seq = Int32Array.from(busy), next = seq.slice(), kept = seq.slice(), heat = metre * 0.2;
    for (let k = 0; k < steps; k++) {
      const i = Math.floor(random() * N), j = Math.floor(random() * N);
      if (i === j) continue;
      next.set(seq);
      if (random() < 0.6) { const p = seq[i]; if (i < j) next.copyWithin(i, i + 1, j + 1); else next.copyWithin(j + 1, j, i); next[j] = p; }
      else next.subarray(Math.min(i, j), Math.max(i, j) + 1).reverse();
      const got = look(next);
      if (got.cost > now.cost && random() >= Math.exp((now.cost - got.cost) / (heat * (1 - k / steps) ** 3 + 1))) continue;
      seq.set(next); now = got;
      if (now.cost < best.cost) { best = now; kept.set(seq); }
    }
    keep(best, kept);
  }
  return [...found.values()].sort((a, b) => a.cost - b.cost);
}
