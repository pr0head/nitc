// «Паутина»: portal after portal outwards, each linked to the three before it. The last three always make a
// triangle that holds all the rest, so a portal throws three links and needs three keys at most, and P portals
// give 3P − 6 links and 3P − 8 fields. The portals in this order are its chain; the layers are the fields over its
// middle, two fewer than the portals. Any run of a chain is a web too: from it a web is made larger or smaller
// where it stands. No DOM and no map here.
import { INSIDE, side } from './calc-base.js';
import { spotIn } from './calc-common.js';
import { chainsOf, LAYERS, linksIn } from './type-web.js';

// Of the webs that end with the same two portals so many are kept, those of the shortest way. All of them would take
// N⁴; with these the way is the shortest or nearly so (docs/planner-performance.md)
const KEEP = [[60, 24], [100, 8], [150, 4], [Infinity, 2]], HERE = 4;

// What the search asks of the ground, for portals 0…n−1. ties: whether the first, thrown from last, is or can be linked to the second
const grounds = new WeakMap();
function groundOf(g) {
  if (grounds.has(g)) return grounds.get(g);
  const n = g.n, ties = new Uint8Array(n * n), len = new Float64Array(n * n), x = Float64Array.from({ length: n }, (_, i) => g.xy[i][0]), y = Float64Array.from({ length: n }, (_, i) => g.xy[i][1]);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) {
    len[i * n + j] = g.len(i, j);
    ties[i * n + j] = g.up(i, j) ? 2 : +(g.use(i) && g.use(j) && g.can(i, j));
  }
  const it = { g, n, ties, len, x, y, whole: null };
  grounds.set(g, it);
  return it;
}
// how far inside the triangle of p, a and b portal c is, less what it takes to count as inside
function holds({ x, y, len, n }, p, a, b, c) {
  const s = (i, j, k) => (x[j] - x[i]) * (y[k] - y[i]) - (y[j] - y[i]) * (x[k] - x[i]), way = s(p, a, b) > 0 ? 1 : -1;
  return way * s(p, a, c) > INSIDE * len[p * n + a] && way * s(a, b, c) > INSIDE * len[a * n + b] && way * s(b, p, c) > INSIDE * len[b * n + p];
}
// links the portal has to throw to be the next one after these
const news = ({ ties, n }, p, list) => list.reduce((sum, q) => sum + (ties[p * n + q] === 1), 0);

// The webs of ever more layers by the shortest way. from: chains to go on from, null: any three portals; most: so many portals
// more; keep: see KEEP. → {ways: metres by how many portals are added (of any three, [0] is the triangle), chain(k): the best
// one with k more}
function grow(it, from, most, keep, tell) {
  const { g, n, ties, len } = it, size = n * n * keep;
  const level = () => ({ c: new Int16Array(size).fill(-1), w: new Float64Array(size).fill(Infinity), of: new Int32Array(size) });
  // among the best of its pair, in the order of the way
  const put = (to, a, b, c, w, of) => {
    const first = (a * n + b) * keep;
    let k = first + keep - 1;
    if (w >= to.w[k]) return;
    for (; k > first && to.w[k - 1] > w; k--) { to.w[k] = to.w[k - 1]; to.c[k] = to.c[k - 1]; to.of[k] = to.of[k - 1]; }
    to.w[k] = w; to.c[k] = c; to.of[k] = of;
  };
  const bestOf = ({ w }) => { let k = 0; for (let i = 1; i < size; i++) if (w[i] < w[k]) k = i; return w[k] < Infinity ? k : -1; };
  const levels = [level()], ends = [];
  if (from) from.forEach((chain, k) => { const [c, b, a] = chain.slice(-3); put(levels[0], a, b, c, 0, k); });
  else for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (ties[a * n + b]) for (let c = 0; c < n; c++) {
    if (ties[a * n + c] && ties[b * n + c] && g.room[a] >= news(it, a, [b, c]) && g.room[b] >= news(it, b, [c])) put(levels[0], a, b, c, len[c * n + b] + len[b * n + a], 0);
  }
  for (;;) {
    const now = levels.at(-1), top = bestOf(now);
    if (top < 0) { levels.pop(); break; }
    ends.push(top);
    if (levels.length > most) break;
    tell?.(levels.length / (most + 1));
    const next = level();
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      const first = (a * n + b) * keep;
      if (now.c[first] < 0) continue;
      for (let p = 0; p < n; p++) {
        if (!ties[p * n + a] || !ties[p * n + b]) continue;
        const step = len[p * n + a], worst = (p * n + a) * keep + keep - 1;
        for (let k = first; k < first + keep && now.c[k] >= 0; k++) {
          if (now.w[k] + step >= next.w[worst]) break;
          const c = now.c[k];
          if (ties[p * n + c] && holds(it, p, a, b, c) && g.room[p] >= news(it, p, [a, b, c])) put(next, p, a, b, now.w[k] + step, k);
        }
      }
    }
    levels.push(next);
  }
  return {
    ways: ends.map((k, i) => levels[i].w[k]),
    chain(more) {
      const out = [];
      let k = ends[more];
      for (let i = more; i > 0; i--) { out.push(Math.floor(k / keep / n)); k = levels[i].of[k]; }
      const pair = Math.floor(k / keep);
      return [...(from ? from[levels[0].of[k]] : [levels[0].c[k], pair % n, Math.floor(pair / n)]), ...out.reverse()];
    },
  };
}
const inZone = (it, tell) => it.whole ??= grow(it, null, LAYERS.most - 1, KEEP.find(([n]) => it.n <= n)[1], tell);
const from = (it, chains, most) => grow(it, chains, most, HERE);

// The chains of a drawing as places on the ground, -1 for a portal that isn't there. links: [[a, b]], points
function chainsOn(g, links) {
  // the far end of a ready side has a number too, beyond the portals
  const known = spotIn(g), at = (key) => { const i = known(key); return i < g.n ? i : -1; };
  return chainsOf(links, (i, j) => { const [p, q] = [at(i), at(j)]; return p >= 0 && q >= 0 && g.up(p, q); }).map((chain) => chain.map(at));
}
const drawn = (g, shapes) => chainsOn(g, shapes.flatMap(({ type, latLngs: v }) => v.slice(type === 'polygon' ? 0 : 1).map((p, i) => (type === 'polygon' ? [p, v[(i + 1) % v.length]] : [v[i], p]))));
// The run of the chain that can still be built, whole: that with the most of the thrown links, then the longest. null: there is none
function sound(g, chain) {
  const { ties, n } = groundOf(g), can = (i, j) => i >= 0 && j >= 0 && (ties[i * n + j] || ties[j * n + i]), runs = [];
  for (let from = 0; from < chain.length;) {
    let to = from + 1;
    while (to < chain.length && chain.slice(Math.max(from, to - 3), to).every((q) => can(chain[to], q))) to++;
    runs.push(chain.slice(from, to));
    // the next one may begin with the last of these
    from = to < chain.length ? Math.max(from + 1, to - 2) : to;
  }
  const done = (run) => g.thrown.filter((t) => t.every((i) => run.includes(i))).length;
  return runs.filter((run) => run.length > 2).reduce((a, b) => (a && (done(a) - done(b) || a.length - b.length) >= 0 ? a : b), null);
}
// how many of the chain are not to go: the links thrown join them
const heldOf = (g, chain) => Math.max(0, ...g.thrown.filter((t) => t.every((i) => chain.includes(i))).flat().map((i) => chain.indexOf(i) + 1));

// The web as large as asked for where it stands, or the largest there can be there; null: it doesn't stand anywhere. again: a
// better one is looked for, the thrown links stay
function inPlace(g, chains, want, again) {
  const it = groundOf(g), kept = chains.map((chain) => sound(g, chain)).filter(Boolean);
  const cut = kept.map((chain) => chain.slice(0, Math.max(3, heldOf(g, chain), again ? 0 : want))), [first] = cut;
  if (!first || first.length >= want) return first ?? null;
  const same = cut.filter((c) => c.length === first.length), more = from(it, same, want - first.length);
  return more.chain(more.ways.length - 1);
}

export const maker = {
  // search.again: the parameters are those of the drawing there is, and it is to be a better one
  make({ g, recipe, shapes, search, progress }) {
    const want = recipe.layers + 2, { again } = search, stays = !again || g.thrown.length > 0, it = groundOf(g);
    let chain = stays ? inPlace(g, drawn(g, shapes), want, again) : null;
    if (!chain || (chain.length < want && !g.thrown.length)) {
      const zone = inZone(it, progress), most = zone.ways.length + 2;
      if (most > (chain?.length ?? 2)) chain = zone.chain(Math.min(want, most) - 3);
    }
    const made = chain && g.run(chain.flatMap((p, k) => [1, 2, 3].filter((j) => k >= j).map((j) => [p, chain[k - j]])));
    return made?.fields.length ? { g, recipe, made } : { g, recipe, made: null, none: 'fields' };
  },
  nothing: () => ['fields'],
  whole: true,
  // now, most: layers, of the drawing and here at most; least: with fewer some thrown links are out; more: metres for one more, null: there is none;
  // moves: it would be in another place; held: the player's own links are gone round and there are fewer layers than asked for
  told(g, { plan }) {
    const it = groundOf(g), chains = chainsOn(g, linksIn([...plan.links, ...plan.skipped], plan.fieldList));
    if (!chains.length || chains[0].includes(-1)) return {};
    const now = chains[0].length - 2, here = from(it, chains, LAYERS.most - now), one = here.ways[1] ?? null, scale = { now, most: now + here.ways.length - 1, least: Math.max(0, heldOf(g, chains[0]) - 2), more: one, moves: false, held: now < g.recipe.layers && g.standing.length > 0 };
    if (one != null || now >= LAYERS.most || g.thrown.length) return { scale };
    const way = (chain) => chain.slice(1).reduce((sum, p, k) => sum + g.len(chain[k], p), 0), more = inZone(it).ways[now];
    return { scale: more == null ? scale : { ...scale, more: more - Math.min(...chains.map(way)), moves: true } };
  },
};
