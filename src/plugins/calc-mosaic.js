// «Мозаика»: where a triangle can be divided down to the level asked for, and the order its links are thrown in for each
// of them to be possible and every field to close.
//
// The order is that of a walk: a portal throws to those visited before it. Every triangle has its last corner after all
// the portals inside, so nothing is thrown from under a field; at one portal the links of the larger triangles go
// first, so none closes two fields on one side. The last portal of all is a corner of the largest triangle. With
// four layers it has nine links and may throw eight: one of them is thrown to it, from the later of the other two corners.
// With links thrown already the same holds for those that are left. No DOM and no map here.
import { coordKey } from '../game/link-rules.js';
import { INSIDE, side } from './calc-base.js';
import { spotIn, stepsFor } from './calc-common.js';
import { calcOf } from './plan-route.js';
import { linksIn } from './plan-text.js';
import { LEVELS, partsOf, treeOf } from './type-mosaic.js';

// keys of a portal at most; the links it can throw are g.room
const KEYS = 4, TOP = LEVELS.at(-1);
// Triangles looked at, the smallest first, so many at a time till one will do, and ways to divide each, more of them where the triangles are few. A short search of
// the order for all of them, a long one for the best, and the real steps of the last few; so many long ones at most for a mosaic begun (docs/planner-performance.md)
const PLACES = 120, MOST = 240, WAYS = 3, MANY = 12, SHORT = 1200, LONG = 12000, GOOD = 16, LAST = 8, HARD = 10;
const CLOSER = 0.97; // the mosaic there is goes elsewhere for a way shorter by this much

// the same numbers each time
function dice(seed) {
  let s = seed | 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- where ----
// How far every triangle of the ground can be divided, by its portals in their order. ties: the two are linked or can be
const grounds = new WeakMap();
function groundOf(g, tell) {
  if (grounds.has(g)) return grounds.get(g);
  const n = g.n, W = Math.ceil(n / 32), ties = new Uint8Array(n * n), near = new Uint32Array(n * W), left = new Uint32Array(n * n * W);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) {
    if (g.up(i, j) || (g.use(i) && g.use(j) && (g.can(i, j) || g.can(j, i)))) { ties[i * n + j] = 1; near[i * W + (j >> 5)] |= 1 << (j & 31); }
    const min = INSIDE * g.len(i, j);
    for (let k = 0; k < n; k++) if (k !== i && k !== j && side(g.xy[i], g.xy[j], g.xy[k]) > min) left[(i * n + j) * W + (k >> 5)] |= 1 << (k & 31);
  }
  const isLeft = (i, j, k) => (left[(i * n + j) * W + (k >> 5)] >>> (k & 31)) & 1;
  // portals inside linked to all three → how many; into `to`
  const inside = (a, b, c, to) => {
    if (!isLeft(a, b, c)) [b, c] = [c, b];
    let count = 0;
    for (let w = 0, ab = (a * n + b) * W, bc = (b * n + c) * W, ca = (c * n + a) * W; w < W; w++) {
      let bits = left[ab + w] & left[bc + w] & left[ca + w] & near[a * W + w] & near[b * W + w] & near[c * W + w];
      for (; bits; bits &= bits - 1) to[count++] = w * 32 + 31 - Math.clz32(bits & -bits);
    }
    return count;
  };
  const place = (a, b, c) => { if (a > b) [a, b] = [b, a]; if (b > c) [b, c] = [c, b]; if (a > b) [a, b] = [b, a]; return (a * n + b) * n + c; };
  // level by level: one of level L has a portal inside that leaves three of level L − 1
  const level = new Uint8Array(n * n * n), found = new Int16Array(n), at = [];
  let list = new Int32Array(1024), count = 0;
  const add = (k) => { if (count === list.length) { const more = new Int32Array(count * 2); more.set(list); list = more; } list[count++] = k; };
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (ties[a * n + b]) for (let c = b + 1; c < n; c++) {
    if (!ties[a * n + c] || !ties[b * n + c] || (!isLeft(a, b, c) && !isLeft(a, c, b))) continue;
    const k = (a * n + b) * n + c;
    level[k] = 1;
    if (inside(a, b, c, found)) add(k);
  }
  for (let L = 2; ; L++) {
    at[L] = list.slice(0, count);
    for (const k of at[L]) level[k] = L;
    tell?.(L / 10);
    if (L === TOP) break;
    count = 0;
    for (const k of at[L]) {
      const c = k % n, b = Math.floor(k / n) % n, a = Math.floor(k / n / n), m = inside(a, b, c, found);
      for (let i = 0; i < m; i++) if (level[place(a, b, found[i])] >= L && level[place(b, c, found[i])] >= L && level[place(a, c, found[i])] >= L) { add(k); break; }
    }
  }
  const it = { g, n, ties, level, place, inside, at, best: new Map() };
  grounds.set(g, it);
  return it;
}
// the smallest triangles of the level: a short way is there
function smallest({ g, n, at }, L) {
  const best = [], areas = [];
  for (const k of at[L]) {
    const v = [Math.floor(k / n / n), Math.floor(k / n) % n, k % n], area = Math.abs(side(...v.map((i) => g.xy[i])));
    if (best.length === MOST && area >= areas[MOST - 1]) continue;
    let i = best.length;
    for (; i && areas[i - 1] > area; i--) { best[i] = best[i - 1]; areas[i] = areas[i - 1]; }
    best[i] = v; areas[i] = area;
    if (best.length > MOST) { best.pop(); areas.pop(); }
  }
  return best;
}

// A mosaic: spots: its portals, tris: [{v: three of them by their number, deep, inside: portals}], the largest first. pick(v, level): the portal
// that divides a triangle, -1: none does
function divided(corners, levels, pick) {
  const spots = [...corners], tris = [];
  const go = (v, deep) => {
    const tri = { v, deep, inside: [] };
    tris.push(tri);
    if (deep === levels - 1) return tri.inside;
    const mid = pick(v.map((i) => spots[i]), levels - deep);
    if (mid < 0) return null;
    const m = spots.push(mid) - 1;
    tri.inside.push(m);
    for (const part of partsOf(v, m)) { const more = go(part, deep + 1); if (!more) return null; tri.inside.push(...more); }
    return tri.inside;
  };
  return go([0, 1, 2], 0) && { levels, spots, tris };
}
function anyWay({ level, place, inside, n }, corners, L, random) {
  const found = new Int16Array(n);
  return divided(corners, L, ([a, b, c], left) => {
    const m = inside(a, b, c, found);
    let fit = 0;
    for (let i = 0; i < m; i++) { const p = found[i]; if (level[place(a, b, p)] >= left - 1 && level[place(b, c, p)] >= left - 1 && level[place(a, c, p)] >= left - 1) found[fit++] = p; }
    return fit ? found[Math.floor(random() * fit)] : -1;
  });
}
// the mosaic of a drawing as one of the ground, or null: a portal of it isn't there
function placed(g, drawing) {
  const known = spotIn(g), at = (key) => { const i = known(key); return i < g.n ? i : -1; }, mids = drawing.mids.map(at), corners = drawing.corners.map(at);
  let next = 0;
  return corners.includes(-1) || mids.includes(-1) ? null : divided(corners, drawing.levels, () => mids[next++]);
}

// ---- in what order ----
// The links of a mosaic that are not there yet and what is asked of their order, or null: one of them can't be thrown at all.
// → {search(steps, from): {seq, cost, bad}, throws(seq)}. seq: its portals as they are visited; cost: metres, more for what can't be; bad: how many of that.
// A field lost or a key too many can't be in a new plan; one begun may have lost some already, and then as few as can be
function orderOf(g, { spots, tris }, random) {
  const P = spots.length, links = new Map(), key = (a, b) => Math.min(a, b) * P + Math.max(a, b), sides = [[0, 1, 2], [1, 2, 0], [0, 2, 1]];
  for (const { v, deep } of tris) for (const [x, y] of sides) {
    const a = Math.min(v[x], v[y]), b = Math.max(v[x], v[y]), k = key(a, b);
    if (!links.has(k)) links.set(k, { a, b, deep, up: g.up(spots[a], spots[b]) });
  }
  const todo = [...links.values()].filter((e) => !e.up), E = todo.length;
  todo.forEach((e, i) => { e.i = i; });
  const can = new Uint8Array(P * P), len = new Float64Array(P * P);
  for (let i = 0; i < P; i++) for (let j = 0; j < P; j++) if (i !== j) len[i * P + j] = g.len(spots[i], spots[j]);
  for (const { a, b } of todo) {
    for (const [i, j] of [[a, b], [b, a]]) can[i * P + j] = +(g.use(spots[i]) && g.use(spots[j]) && g.can(spots[i], spots[j]));
    if (!can[a * P + b] && !can[b * P + a]) return null;
  }
  // of a triangle: the links yet to be thrown, each with the side of it the triangle is on; the last of them closes it
  const open = tris.map(({ v, inside }) => ({
    inside: Int32Array.from(inside), sides: Int32Array.from(sides.flatMap(([x, y, z]) => { const e = links.get(key(v[x], v[y])); return e.up ? [] : [e.i * 2 + (side(...[e.a, e.b, v[z]].map((i) => g.xy[spots[i]])) > 0)]; })),
  })).filter((t) => t.sides.length);
  // who is to be visited: there is something to throw, or a key to take
  const visited = Int32Array.from(new Set(todo.flatMap((e) => [e.a, e.b])).values()).sort(), N = visited.length;
  const from = new Int32Array(E), to = new Int32Array(E), time = new Int32Array(E), closes = new Uint8Array(E * 2), pos = new Int32Array(P), shut = new Int32Array(P), out = new Int32Array(P), inc = new Int32Array(P);
  const degree = new Int32Array(P);
  for (const { a, b } of todo) { degree[a]++; degree[b]++; }
  const room = spots.map((p) => g.room[p]), begun = g.thrown.length > 0, LATE = 1 << 30, metre = Math.max(1, ...len) * 1.5;
  function look(seq) {
    let way = 0, bad = 0, loss = 0;
    for (let i = 0; i < N; i++) { pos[seq[i]] = i; if (i) way += len[seq[i - 1] * P + seq[i]]; }
    out.fill(0); inc.fill(0); closes.fill(0); shut.fill(LATE);
    // the last one can't throw to all: one of the other two corners throws to it. Its key is taken before all the rest then
    const end = seq[N - 1];
    let early = -1;
    if (degree[end] > room[end]) {
      for (let c = 0; c < 3; c++) if (c !== end && links.get(key(c, end))?.up === false && (early < 0 || pos[c] > pos[early])) early = c;
      if (early >= 0) way += len[end * P + seq[0]];
    }
    for (let i = 0; i < E; i++) {
      const { a, b, deep } = todo[i];
      let f = pos[a] > pos[b] ? a : b, t = f === a ? b : a;
      if (f === end && t === early) [f, t] = [t, f];
      from[i] = f; to[i] = t; time[i] = (pos[f] * 8 + deep) * 64 + i;
      out[f]++; inc[t]++;
      if (!can[f * P + t]) bad++;
    }
    for (const { sides: list, inside } of open) {
      let last = list[0];
      for (let i = 1; i < list.length; i++) if (time[list[i] >> 1] > time[last >> 1]) last = list[i];
      if (closes[last]++) loss++;
      const at = time[last >> 1];
      for (let i = 0; i < inside.length; i++) if (at < shut[inside[i]]) shut[inside[i]] = at;
    }
    for (let i = 0; i < E; i++) if (time[i] > shut[from[i]]) bad++;
    for (let p = 0; p < P; p++) { bad += Math.max(0, out[p] - room[p]); loss += Math.max(0, inc[p] - KEYS); }
    return { cost: way + metre * (bad + loss), bad: begun ? bad : bad + loss };
  }
  return {
    size: N,
    // a walk made better step by step, a worse one taken now and then, ever more seldom
    search(steps, start = null) {
      let seq = Int32Array.from(start ?? [...visited].sort((a, b) => degree[a] - degree[b] || a - b)), now = look(seq);
      let kept = seq.slice(), best = now;
      const next = seq.slice(), heat = metre * (start ? 0.1 : 0.25);
      for (let k = 0; k < steps && N > 1; k++) {
        const i = Math.floor(random() * N), j = Math.floor(random() * N);
        if (i === j) continue;
        next.set(seq);
        if (random() < 0.5) { const p = seq[i]; if (i < j) next.copyWithin(i, i + 1, j + 1); else next.copyWithin(j + 1, j, i); next[j] = p; }
        else next.subarray(Math.min(i, j), Math.max(i, j) + 1).reverse();
        const got = look(next);
        if (got.cost > now.cost && random() >= Math.exp((now.cost - got.cost) / (heat * (1 - k / steps) ** 2 + 1))) continue;
        seq.set(next); now = got;
        if (now.cost < best.cost) { best = now; kept = seq.slice(); }
      }
      return { ...best, seq: kept };
    },
    throws(seq) {
      look(seq);
      return Array.from(time.keys()).sort((i, j) => time[i] - time[j]).map((i) => [spots[from[i]], spots[to[i]]]);
    },
  };
}

// The steps of an agent with no key in hand: each has to be taken on the way, and the order is made for that
const walked = (g, made) => stepsFor(g, made, { stock: () => 0 });
const COUNT = (tree) => 3 * tree.spots.length - 8;
// the throws as they come out; a field more, on a link of the player's own beside the mosaic, is none of its
function thrown(g, tree, throws) {
  const made = g.run(throws);
  return { ...made, fields: made.fields.filter((v) => v.every((i) => tree.spots.includes(i))) };
}
// a new drawing is good if it gives every field as it is thrown and as «Шаги» have it → with the way of the steps, or null
function checked(g, tree, order, seq) {
  const made = thrown(g, tree, order.throws(seq));
  if (made.gone.length || made.turned || made.fields.length !== COUNT(tree)) return null;
  const { total } = walked(g, made);
  return total.bad.length || total.fields < made.fields.length ? null : { made, tree, way: total.path };
}
// the new mosaic of the shortest way found in the zone, or null
function inZone(it, L, tell) {
  if (it.best.has(L)) return it.best.get(L);
  const { g } = it, random = dice(L * 7919 + it.n), corners = smallest(it, L);
  let best = null;
  for (let from = 0; from < corners.length && !best; from += PLACES) {
    const some = corners.slice(from, from + PLACES), tries = [], ways = Math.min(MANY, Math.max(WAYS, Math.ceil(PLACES / some.length)));
    some.forEach((v, k) => {
      const seen = new Set();
      for (let way = 0; way < ways; way++) {
        const tree = anyWay(it, v, L, random), id = tree?.spots.join();
        if (!tree || seen.has(id)) continue;
        seen.add(id);
        // of a triangle that stands no field closes
        if (tree.tris.some((t) => [[0, 1], [1, 2], [0, 2]].every(([x, y]) => g.up(tree.spots[t.v[x]], tree.spots[t.v[y]])))) continue;
        const order = orderOf(g, tree, random);
        if (order) tries.push({ tree, order, ...order.search(SHORT) });
      }
      tell?.(0.4 + 0.4 * (k + 1) / some.length);
    });
    tries.sort((a, b) => a.cost - b.cost);
    const fine = tries.slice(0, GOOD * 2).map((t, k) => (k < GOOD || t.bad ? { ...t, ...t.order.search(LONG, t.bad ? null : t.seq) } : t)).filter((t) => !t.bad).sort((a, b) => a.cost - b.cost);
    let left = LAST;
    for (const t of fine) {
      const got = checked(g, t.tree, t.order, t.seq);
      if (got && (!best || got.way < best.way)) best = got;
      if (got && !--left) break;
    }
    tell?.(1);
  }
  it.best.set(L, best);
  return best;
}
// The drawing there is, its links thrown in the best order; null: some of them can't be. Nothing is thrown yet: with every field, too
function again(g, tree, shapes) {
  const order = orderOf(g, tree, dice(tree.spots.length));
  if (!order) return null;
  const known = spotIn(g), before = [...calcOf(shapes) ?? []].map(([id, { from }]) => [from, id.split('|').find((k) => k !== from)].map(known)).filter((t) => !t.includes(-1) && !g.up(...t));
  const lists = [before], tries = [];
  // an order is rare when much was thrown in another one than the steps had
  for (let k = 0; order.size && (k < 2 || (k < HARD && tries.every((t) => t.bad))); k++) tries.push(order.search(LONG));
  for (const { bad, seq } of tries) if (!bad) lists.push(order.throws(seq));
  let best = null;
  for (const throws of lists) {
    const made = thrown(g, tree, throws);
    if (tree.tris.some((t) => [[0, 1], [1, 2], [0, 2]].some(([x, y]) => !joined(g, made, tree.spots[t.v[x]], tree.spots[t.v[y]])))) continue;
    if (!g.thrown.length && made.fields.length !== COUNT(tree)) continue;
    const { total } = walked(g, made), got = { made, tree, way: total.path }, more = made.fields.length - (best?.made.fields.length ?? 0);
    if (!total.bad.length && (!best || more > 0 || (!more && got.way < best.way))) best = got;
  }
  return best;
}
const joined = (g, made, i, j) => g.up(i, j) || made.throws.some(([a, b]) => (a === i && b === j) || (a === j && b === i));

const sidesOf = (shapes) => shapes.flatMap(({ type, latLngs: v }) => v.slice(type === 'polygon' ? 0 : 1).map((p, i) => (type === 'polygon' ? [p, v[(i + 1) % v.length]] : [v[i], p])));

export const maker = {
  // Begun, it stays as it is, whatever number of layers is asked for: hardly ever would the thrown links do for another. Till then it is where the
  // way is the shortest, and fewer layers if so many don't come out
  make({ g, recipe, shapes, progress }) {
    const drawing = shapes.length ? treeOf(sidesOf(shapes)) : null, tree = drawing && placed(g, drawing);
    if (g.thrown.length) { const got = tree && again(g, tree, shapes); return { g, recipe, made: got?.made ?? null, none: drawing ? 'begun' : 'edited' }; }
    const it = groundOf(g, progress);
    for (const L of LEVELS.filter((n) => n <= recipe.levels).reverse()) {
      const got = inZone(it, L, progress), here = tree?.levels === L ? again(g, tree, shapes) : null, best = here && (!got || got.way > here.way * CLOSER) ? here : got;
      if (best) return { g, recipe, made: best.made };
    }
    return { g, recipe, made: null, none: 'fields' };
  },
  nothing: (g) => [g.thrown.length ? 'begun' : 'fields'],
  whole: true,
  // other: the other number of layers: metres of its way, and whether it would be in another place; null: it can't be there
  told(g, { plan, beside }, ground, way, tell) {
    const drawing = treeOf(linksIn([...plan.links, ...plan.skipped], plan.fieldList, beside));
    if (!drawing || g.thrown.length) return {};
    const L = LEVELS.find((n) => n !== drawing.levels), got = inZone(groundOf(g), L, tell);
    if (!got) return { choice: { other: null } };
    const now = new Set([...drawing.corners, ...drawing.mids]), then = new Set(got.tree.spots.map((i) => coordKey(g.list[i]))), [few, many] = now.size < then.size ? [now, then] : [then, now];
    return { choice: { other: { levels: L, path: way(got.made), moves: [...few].some((k) => !many.has(k)) } } };
  },
};
