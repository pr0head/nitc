// «Паутина»: portal after portal outwards, each linked to the three before it. The last three always make a
// triangle that holds all the rest, so a portal throws three links and needs three keys at most, and P portals
// give 3P − 6 links and 3P − 8 fields. The portals in this order are its chain; the layers are the fields over its
// middle, two fewer than the portals. Any run of a chain is a web too: from it a web is made larger or smaller
// where it stands. Links that stood before the plan serve as they are, but no layer is all of such: a web of the
// player's own is not to be drawn over again. No DOM and no map here.
import { coordKey } from '../game/link-rules.js';
import { INSIDE } from './calc-base.js';
import { spotIn, stepsFor } from './calc-common.js';
import { STOP, waysOf } from './calc-web-way.js';
import { linksIn } from './plan-text.js';
import { chainsOf, heldIn, LAYERS } from './type-web.js';

// Of the webs that end with the same two portals so many are kept, those of the shortest way. All of them would take
// N⁴; with these the way is the shortest or nearly so (docs/planner-performance.md)
const KEEP = [[60, 24], [100, 8], [150, 4], [Infinity, 2]], HERE = 4;

// What the search asks of the ground, for portals 0…n−1. ties: whether the first, thrown from last, can be linked to the second (1), was before the plan (2) or is by it (3)
const grounds = new WeakMap();
function groundOf(g) {
  if (grounds.has(g)) return grounds.get(g);
  const n = g.n, ties = new Uint8Array(n * n), len = new Float64Array(n * n), x = Float64Array.from({ length: n }, (_, i) => g.xy[i][0]), y = Float64Array.from({ length: n }, (_, i) => g.xy[i][1]);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) {
    len[i * n + j] = g.len(i, j);
    ties[i * n + j] = g.up(i, j) ? (g.live(i, j) ? 2 : 3) : +(g.use(i) && g.use(j) && g.can(i, j));
  }
  const it = { g, n, ties, len, x, y, whole: null };
  grounds.set(g, it);
  return it;
}
// how far inside the triangle of p, a and b portal c is, less what it takes to count as inside
function holds({ x, y, len, n }, p, a, b, c) {
  const px = x[p], py = y[p], ax = x[a] - px, ay = y[a] - py, bx = x[b] - px, by = y[b] - py, cx = x[c] - px, cy = y[c] - py;
  const way = ax * by - ay * bx > 0 ? 1 : -1;
  return way * (ax * cy - ay * cx) > INSIDE * len[p * n + a] && way * (cx * by - cy * bx) > INSIDE * len[b * n + p]
    && way * ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) > INSIDE * len[a * n + b];
}
// links the portal has to throw to be the next one after these
const news = ({ ties, n }, p, list) => list.reduce((sum, q) => sum + (ties[p * n + q] === 1), 0);

const fresh = ({ ties, n }, p, list) => list.some((q) => ties[p * n + q] !== 2);

// The webs of ever more layers by the shortest way. from: chains to go on from, null: any three portals; most: so many portals
// more; keep: see KEEP. → {ways: metres by how many portals are added (of any three, [0] is the triangle), chain(k): the best
// one with k more}
function grow(it, from, most, keep, tell) {
  const { g, n, ties, len, x, y } = it, size = n * n * keep;
  const level = () => ({ c: new Int16Array(size).fill(-1), w: new Float64Array(size).fill(Infinity), of: new Int32Array(size) });
  // among the best of its pair, in the order of the way
  const put = (to, a, b, c, w, of) => {
    const first = (a * n + b) * keep;
    let k = first + keep - 1;
    if (w >= to.w[k]) return;
    for (; k > first && to.w[k - 1] > w; k--) { to.w[k] = to.w[k - 1]; to.c[k] = to.c[k - 1]; to.of[k] = to.of[k - 1]; }
    to.w[k] = w; to.c[k] = c; to.of[k] = of;
  };
  // a triangle that stands is something to begin with, but nothing by itself
  const stands = ({ c }, k) => { const p = Math.floor(k / keep), a = Math.floor(p / n), b = p % n; return c[k] >= 0 && ties[a * n + b] === 2 && !fresh(it, a, [b, c[k]]) && ties[b * n + c[k]] === 2; };
  const bestOf = (now, first) => { const { w } = now; let k = 0; const cost = (i) => (first && w[i] < Infinity && stands(now, i) ? 1e12 : w[i]); for (let i = 1; i < size; i++) if (w[i] < Infinity && cost(i) < cost(k)) k = i; return w[k] < Infinity ? k : -1; };
  const levels = [level()], ends = [];
  if (from) from.forEach((chain, k) => { const [c, b, a] = chain.slice(-3); put(levels[0], a, b, c, 0, k); });
  else for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (ties[a * n + b]) for (let c = 0; c < n; c++) {
    if (ties[a * n + c] && ties[b * n + c] && len[c * n + b] + len[b * n + a] < levels[0].w[(a * n + b + 1) * keep - 1] && g.room[a] >= news(it, a, [b, c]) && g.room[b] >= news(it, b, [c])) put(levels[0], a, b, c, len[c * n + b] + len[b * n + a], 0);
  }
  for (;;) {
    const now = levels.at(-1), top = bestOf(now, levels.length === 1 && !from);
    if (top < 0) { levels.pop(); break; }
    ends.push(top);
    if (levels.length > most) break;
    tell?.(levels.length / (most + 1));
    const next = level();
    // Those that end with a, the shortest first: what p adds to each of them is the same, so the first few it can go on from
    // are the best there are
    for (let a = 0; a < n; a++) {
      const ending = [], ax = x[a], ay = y[a];
      for (let k = a * n * keep; k < (a + 1) * n * keep; k++) if (now.c[k] >= 0) ending.push(k);
      ending.sort((i, j) => now.w[i] - now.w[j] || i - j);
      const bs = Int16Array.from(ending, (k) => Math.floor(k / keep) - a * n), cs = Int16Array.from(ending, (k) => now.c[k]);
      for (let p = 0; p < n; p++) {
        if (!ties[p * n + a]) continue;
        const px = x[p], py = y[p], dx = ax - px, dy = ay - py;
        for (let i = 0, found = 0; i < bs.length && found < keep; i++) {
          const b = bs[i], c = cs[i], k = ending[i];
          // on both sides of the line of p and a, as most are, is soon seen
          if ((dx * (y[b] - py) - dy * (x[b] - px)) * (dx * (y[c] - py) - dy * (x[c] - px)) <= 0) continue;
          if (!ties[p * n + b] || !ties[p * n + c] || !holds(it, p, a, b, c) || !fresh(it, p, [a, b, c]) || g.room[p] < news(it, p, [a, b, c])) continue;
          put(next, p, a, b, now.w[k] + len[p * n + a], k);
          found++;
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
// the webs of the zone of so many layers and fewer
function inZone(it, layers, tell) {
  const { whole } = it;
  if (!whole || (whole.layers < layers && whole.ways.length === whole.layers)) it.whole = { layers, ...grow(it, null, layers - 1, KEEP.find(([n]) => it.n <= n)[1], tell) };
  return it.whole;
}
const from = (it, chains, most) => grow(it, chains, most, HERE);

// The chains of a drawing as places on the ground, -1 for a portal that isn't there. links: [[a, b]], points
function chainsOn(g, links) {
  // the far end of a ready side has a number too, beyond the portals
  const known = spotIn(g), at = (key) => { const i = known(key); return i < g.n ? i : -1; };
  return chainsOf(links).map((chain) => chain.map(at));
}
function drawn(g, shapes) {
  const links = shapes.flatMap(({ type, latLngs: v }) => v.slice(type === 'polygon' ? 0 : 1).map((p, i) => (type === 'polygon' ? [p, v[(i + 1) % v.length]] : [v[i], p])));
  // with those that stood before it
  const known = spotIn(g), spots = [...new Map(links.flat().map((p) => [coordKey(p), p])).values()];
  spots.forEach((p, k) => { for (const q of spots.slice(k + 1)) { const [i, j] = [p, q].map((x) => known(coordKey(x))); if (i >= 0 && j >= 0 && g.live(i, j)) links.push([p, q]); } });
  return chainsOn(g, links);
}
// the runs of the chain that can still be built whole
function sound(it, chain) {
  const { ties, n } = it, can = (i, j) => i >= 0 && j >= 0 && (ties[i * n + j] || ties[j * n + i]), runs = [];
  for (let from = 0; from < chain.length;) {
    let to = from + 1;
    while (to < chain.length && chain.slice(Math.max(from, to - 3), to).every((q) => can(chain[to], q))) to++;
    if (to - from > 2) runs.push(chain.slice(from, to));
    // the next one may begin with the last of these
    from = to < chain.length ? Math.max(from + 1, to - 2) : to;
  }
  return runs;
}
// The chain thrown portal by portal, or null: a field that closes on links that stood before may lie over one that is yet to throw
function thrownBy(g, chain) {
  const throws = chain.flatMap((p, k) => [1, 2, 3].filter((j) => k >= j).map((j) => [p, chain[k - j]])), made = g.run(throws), has = new Set(made.throws.flatMap(([i, j]) => [i + ' ' + j, j + ' ' + i]));
  return throws.every(([i, j]) => g.up(i, j) || has.has(i + ' ' + j)) ? made : null;
}

// The same web in the order of the shortest way there is found: the best few by the search are looked at as «Шаги» has them, beside
// the chain itself. keys: portal's id → how many in hand, none said: none
const TRIED = 6;
function wayOf(g, chain, keys = () => 0) {
  const first = thrownBy(g, chain);
  if (!first) return null;
  const ways = waysOf(g, chain, { stock: (i) => keys(g.list[i].id), from: g.thrown.at(-1)?.[0] });
  const worth = (made) => { const { total, steps } = stepsFor(g, made, { stock: keys }); return { made, bad: total.bad.length, fields: total.fields, cost: total.path + STOP * steps.length }; };
  let best = worth(first);
  for (const { throws } of ways.slice(0, TRIED)) {
    const made = g.run(throws);
    if (made.gone.length || made.turned || made.fields.length < first.fields.length) continue;
    const got = worth(made);
    if (got.bad < best.bad || (got.bad === best.bad && (got.fields > best.fields || (got.fields === best.fields && got.cost < best.cost - 0.5)))) best = got;
  }
  return best.made;
}

// The web as large as asked for where it stands, or the largest there can be there; null: it doesn't stand anywhere. Of what is
// left of it on both sides of a portal that is out, that goes on from which it comes out the largest. again: a better one is
// looked for, the thrown links stay
function inPlace(it, chains, want, again) {
  const { g } = it, groups = new Map();
  for (const run of chains.flatMap((chain) => sound(it, chain))) {
    const cut = run.slice(0, Math.max(3, heldIn(run, g.thrown), again ? 0 : want)), key = [...cut].sort((a, b) => a - b).join();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(cut);
  }
  let best = null;
  for (const same of groups.values()) {
    const more = same[0].length < want ? from(it, same, want - same[0].length) : null, chain = more ? more.chain(more.ways.length - 1) : same[0];
    // as near to what is asked for as can be, then with the most of the thrown links in it
    const it2 = { chain, off: Math.abs(want - chain.length), done: g.thrown.filter((t) => t.every((i) => chain.includes(i))).length };
    if (!best || it2.off < best.off || (it2.off === best.off && it2.done > best.done)) best = it2;
  }
  return best?.chain ?? null;
}

export const maker = {
  // search.again: the parameters are those of the drawing there is, and it is to be a better one; search.step: nothing but
  // the number of layers was changed, if anything
  // stock: the keys in hand
  make({ g, recipe, shapes, search, progress, stock }) {
    const want = recipe.layers + 2, { again, step } = search, { thrown } = g, it = groundOf(g), chains = !again || thrown.length ? drawn(g, shapes) : [], was = chains[0]?.length ?? 0;
    let chain = inPlace(it, chains, want, again);
    // It goes elsewhere only where the player was told so: there is no room for one layer more here. Or it has lost some
    // of them with a portal left out
    if (!chain || (!thrown.length && chain.length < want && (chain.length < was || (step && chain.length === was)))) {
      const zone = inZone(it, Math.min(recipe.layers + 1, LAYERS.most), progress), most = zone.ways.length + 2;
      if (most > (chain?.length ?? 2)) chain = zone.chain(Math.min(want, most) - 3);
    }
    let made = null;
    for (; chain?.length > 2 && !made; chain = chain.slice(0, -1)) made = wayOf(g, chain, stock);
    it.stock = stock;
    return made?.fields.length ? { g, recipe, made } : { g, recipe, made: null, none: 'fields' };
  },
  nothing: () => ['fields'],
  whole: true,
  // now, most: layers, of the drawing and here at most; more: metres for one more, null: there is none; moves: it would be in
  // another place; held: the player's own links are gone round and there are fewer layers than asked for
  told(g, { plan, beside }, ground, way, tell) {
    const it = groundOf(g), chains = chainsOn(g, linksIn([...plan.links, ...plan.skipped], plan.fieldList, beside));
    if (!chains.length || chains[0].includes(-1)) return {};
    const now = chains[0].length - 2, here = from(it, chains, LAYERS.most - now), scale = { now, most: now + here.ways.length - 1, more: null, moves: false, held: now < g.recipe.layers && g.standing.length > 0 };
    const moves = here.ways.length < 2, one = !moves ? here.chain(1) : now < LAYERS.most && !g.thrown.length && inZone(it, now + 1, tell).ways.length > now ? inZone(it, now + 1).chain(now) : null;
    const made = one && wayOf(g, one, it.stock);
    return { scale: made ? { ...scale, moves, more: way(made) - way() } : { ...scale, most: now } };
  },
};
