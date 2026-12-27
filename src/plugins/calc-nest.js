// A nest: fields one in another over the link of two anchors, on both of its banks if the
// zones have portals there. On the ground of calc-base.js. No DOM and no map here.
//
// A vertex is seen from the anchors at two angles. One layer lies inside another when both
// of its angles are smaller, so the deepest nest is the longest chain growing in both: sorted
// by the one, the longest growing run of the other.
import { openOnly, side } from './calc-base.js';
import { asTurned, full, spotIn, without } from './calc-common.js';
import { KINDS } from './plan-types.js';

const EPS = 1e-9;

// the vertices a layer over a–b may have, on one bank (1 or -1), by the angle at a
function rowsOf(g, a, b, bank, use) {
  const { xy, n } = g, [ax, ay] = xy[a], [bx, by] = xy[b], out = [];
  for (let p = 0; p < n; p++) {
    if (p === a || p === b || !use(p)) continue;
    const s = side(xy[a], xy[b], xy[p]) * bank;
    if (s <= 0) continue;
    const [px, py] = xy[p];
    out.push({ p, x: Math.atan2(s, (bx - ax) * (px - ax) + (by - ay) * (py - ay)), y: Math.atan2(s, (ax - bx) * (px - bx) + (ay - by) * (py - by)) });
  }
  return out.sort((u, v) => u.x - v.x || v.y - u.y);
}
// how long the chain is, in O(k log k). Of one angle at a the wider at b go first: they are not nested
function depthOf(rows) {
  const tails = [];
  for (const { y } of rows) {
    let lo = 0, hi = tails.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (tails[m] < y - EPS) lo = m + 1; else hi = m; }
    tails[lo] = y;
  }
  return tails.length;
}
// can p be thrown to q, or the other way round. The order of a nest leaves no choice, so the
// player's arrows are looked at when it is there (asTurned)
const linked = (g, p, q) => g.up(p, q) || g.can(p, q, false) || g.can(q, p, false) || (g.room[q] <= 0 && g.over(p, q)) || (g.room[p] <= 0 && g.over(q, p));

// The chain itself, from the inside out. fixed: the vertices the thrown links have, they
// stay; was: those of the present drawing. Of the longest the one with the most of these, then the
// shortest links
function chainOf(g, a, b, bank, { fixed, was }) {
  const rows = rowsOf(g, a, b, bank, (p) => fixed.has(p) || (g.use(p) && linked(g, p, a) && linked(g, p, b)));
  let best = null;
  const more = (n, k, w, o) => !o || n > o.n || (n === o.n && (k > o.k || (k === o.k && w < o.w - 1e-6)));
  for (const [i, r] of rows.entries()) {
    const own = fixed.has(r.p) ? 1 : 0, k = +was.has(r.p), w = g.len(r.p, a) + g.len(r.p, b);
    let from = null;
    // a chain with all of the fixed ones before a longer one without
    for (let j = 0; j < i; j++) { const q = rows[j]; if (q.x < r.x - EPS && q.y < r.y - EPS && (!from || q.f > from.f || (q.f === from.f && more(q.n, q.k, q.w, from)))) from = q; }
    Object.assign(r, { from, n: (from?.n ?? 0) + 1, f: (from?.f ?? 0) + own, k: (from?.k ?? 0) + k, w: (from?.w ?? 0) + w });
    if (!best || r.f > best.f || (r.f === best.f && more(r.n, r.k, r.w, best))) best = r;
  }
  const chain = [];
  for (let r = best; r; r = r.from) chain.push(r.p);
  return chain.reverse();
}

// The deepest nest over a and any of the others: its other anchor. → {b, n} or null
function secondOf(g, a, others, floor = 0) {
  const near = new Uint8Array(g.n);
  for (let p = 0; p < g.n; p++) near[p] = +(p !== a && g.use(p) && linked(g, p, a));
  // first how deep each could be if nothing were in the way
  const banks = (b, use) => [1, -1].reduce((sum, bank) => sum + depthOf(rowsOf(g, a, b, bank, use)), 0);
  const tries = others.filter((b) => b !== a).map((b) => ({ b, most: banks(b, (p) => near[p]) })).filter((t) => t.most > floor)
    .sort((x, y) => y.most - x.most || g.len(a, x.b) - g.len(a, y.b) || x.b - y.b);
  let best = null;
  for (const { b, most } of tries) {
    if (most <= (best?.n ?? floor)) break;
    if (!linked(g, a, b)) continue;
    const n = banks(b, (p) => near[p] && linked(g, p, b));
    if (n > (best?.n ?? floor)) best = { b, n };
  }
  return best;
}

// Both anchors, or the second one, picked where the player leaves it to the app: the
// deepest nest → [a, b], or null: there is none. A layer under a field is one field and not three, so
// with such portals it is what the nests come to that tells
export function pickAnchors(g, progress) {
  const open = openOnly(g), all = pick(g, progress, open ? () => true : (p) => !g.shut(p));
  const less = open && pick(open, null, (p) => !g.shut(p)), worth = (base) => nest({ ...g, base })?.fields.length ?? 0;
  return less && (!all || worth(less) >= worth(all)) ? less : all;
}
function pick(g, progress, may) {
  const list = Array.from({ length: g.n }, (_, i) => i);
  if (g.base.length === 1) {
    const got = secondOf(g, g.base[0], list.filter(may));
    return got && [g.base[0], got.b];
  }
  const inside = list.filter((p) => g.use(p) && may(p));
  if (inside.length > KINDS.nest.picks) return null;
  let best = null;
  inside.forEach((a, k) => {
    const got = secondOf(g, a, inside.slice(k + 1), best?.n ?? 0);
    if (got) best = { a, ...got };
    progress?.((k + 1) / inside.length);
  });
  return best && [best.a, best.b];
}

// tie: link each vertex to the one inside it; start: the anchor the base is thrown from; was: the vertices
// of the present drawing. → run() of calc-base.js with layers, the number of them, or null:
// not a single one, or no base
export function nest(g, how) {
  const open = openOnly(g), [all, less] = [nestOf(g, how), open && nestOf(open, how)];
  return less && (!all || less.fields.length > all.fields.length) ? less : all;
}
function nestOf(g, { tie = true, start = -1, was = new Set() } = {}) {
  const [a, b] = start === g.base[1] ? [g.base[1], g.base[0]] : g.base;
  if (!linked(g, a, b)) return null;
  const mine = new Map(); // vertex → its thrown links
  for (const [i, j] of g.thrown) for (const p of [i, j]) if (p !== a && p !== b) mine.set(p, [...(mine.get(p) ?? []), p === i ? j : i]);
  // one that gets no new links is a layer only if it has both of its own
  const full = (p) => [a, b].every((q) => g.up(p, q));
  const fixed = new Set([...mine].filter(([p, to]) => (to.includes(a) || to.includes(b)) && (full(p) || (g.use(p) && [a, b].every((q) => linked(g, p, q))))).map(([p]) => p));
  const throws = [], left = new Map([a, b].map((q) => [q, g.room[q]])), fromBase = (p, q) => !g.up(p, q) && !g.can(p, q, false) && g.can(q, p, false);
  const put = (p, q) => { if (!g.up(p, q)) { const t = fromBase(p, q) && (left.get(q) > 0 || !g.over(p, q)) ? [q, p] : [p, q]; throws.push(t); if (left.has(t[0])) left.set(t[0], left.get(t[0]) - 1); } };
  put(a, b);
  let layers = 0;
  for (const bank of [1, -1]) {
    let last = null;
    for (const p of chainOf(g, a, b, bank, { fixed, was })) {
      // one that doesn't throw itself takes a link of the anchor, as long as there are any
      if (!fixed.has(p) && [a, b].some((q) => fromBase(p, q) && left.get(q) <= 0 && !g.over(p, q))) continue;
      // two of the three fields of a layer close with the last throw, so it goes to the vertex inside
      put(p, a);
      put(p, b);
      if (tie && last !== null && g.use(p) && g.use(last) && g.can(p, last, false)) throws.push([p, last]);
      last = p;
      layers++;
    }
  }
  const made = layers ? asTurned(g, throws) : null;
  return made?.throws.length ? { ...made, layers } : null;
}

// see calc-types.js
export const maker = {
  make({ g, recipe, ground, start, was, progress }) {
    if (recipe.base.length < 2) {
      const got = pickAnchors(g, progress);
      if (!got) without(g, 'layers');
      recipe = { ...recipe, base: got.map((i, k) => recipe.base[k] ?? { ...spotOf(g.list[i]), auto: true }) };
      g = ground(recipe);
    }
    const at = spotIn(g);
    // the vertices of before for as many fields, not for fewer
    const [kept, any] = [new Set(was.map(at)), undefined].map((old) => { const it = nest(g, { tie: recipe.tie, start: at(start), was: old }); return it && full(g, it); });
    const made = any?.fields.length > kept?.fields.length ? any : kept;
    if (!made) without(g, g.base.length === 2 && !g.up(...g.base) && !g.can(...g.base, false) && !g.can(...[...g.base].reverse(), false) ? 'base' : 'layers');
    return { g, recipe, made };
  },
  nothing: () => ['layers'],
};
const spotOf = ({ lat, lng, id, name }) => ({ lat, lng, ...(id && { id }), ...(name && { name }) });
