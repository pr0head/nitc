// A star: fields around one anchor. Two ways to build it, both on the ground of calc-base.js,
// both → {throws, fields, …} as its run() gives them, or null: fewer than two portals reach
// the anchor, or none can throw. No DOM and no map here.
import { ENOUGH, starFields } from './calc-wheel.js';
import { better, openOnly } from './calc-base.js';
import { full, spotIn, without } from './calc-common.js';
import { shortest } from './calc-way.js';
import { calcOf } from './plan-route.js';
import { GAME } from '../config.js';

// Looks through the choices of the wheel: a number, not seconds, for the plan not to depend on how fast the phone is
export const WHEEL_CHECKS = 20000;

// The portals that may have a link to the anchor: ones that throw it, or that it throws to
export function raysOf(g) {
  const [hub] = g.base, out = [];
  for (let i = 0; i < g.n; i++) {
    if (i === hub || !g.use(i)) continue;
    if (g.up(i, hub) || g.can(i, hub) || g.can(hub, i)) out.push(i);
  }
  return out;
}

// The fan. The portals around the anchor in turn: each throws to the anchor, then to all of
// the former ones it sees, the farthest first: that link closes the largest field, and the
// next ones two each. The turn from a former portal to this one has to be less than half a
// circle, or the link passes on the other side of the anchor and covers those still to throw. Those links
// come at the end, when nobody under them has anything left to throw (seam). now: [portal, 1 or -1], where the plan begins
// and which way it goes: another way round is taken only for more fields
export function fan(g, how) {
  const open = openOnly(g), [all, less] = [fanOf(g, how), open && fanOf(open, how)];
  return less && (!all || less.fields.length > all.fields.length) ? less : all;
}
function fanOf(g, { now = null } = {}) {
  const [hub] = g.base, o = g.xy[hub], rays = raysOf(g);
  if (rays.length < 2) return null;
  const angle = new Map(rays.map((i) => [i, Math.atan2(g.xy[i][1] - o[1], g.xy[i][0] - o[0])]));
  const round = rays.sort((a, b) => angle.get(a) - angle.get(b) || a - b), m = round.length;
  // the turn from a to b, going round this way
  const turn = (a, b, way) => { const d = way * (angle.get(b) - angle.get(a)) % (2 * Math.PI); return d < 0 ? d + 2 * Math.PI : d; };
  // it begins after the widest gap: so the circle needn't close over itself
  const gap = round.map((p, k) => { const q = round[(k + 1) % m]; return m === 1 ? 0 : turn(p, q, 1) || (k === m - 1 ? 2 * Math.PI : 0); }), widest = gap.indexOf(Math.max(...gap));
  const tries = [[round[(widest + 1) % m], 1], [round[widest], -1]], kept = now && angle.has(now[0]) ? now : null;
  if (kept) tries.unshift(kept);
  let best = null;
  const seen = new Set();
  for (const [p, way] of tries) {
    const id = p * 2 + (way > 0);
    if (seen.has(id)) continue;
    seen.add(id);
    const at = round.indexOf(p), order = Array.from({ length: m }, (_, k) => round[(at + way * k + m * m) % m]);
    const made = g.run(sweep(g, hub, order, (a, b) => turn(a, b, way)));
    if (best && best.kept ? made.fields.length > best.fields.length : better(made, best)) best = { ...made, kept: tries[0] === kept && seen.size === 1 };
  }
  return best.throws.length ? { ...best, rays: m } : null;
}

function sweep(g, hub, order, turn) {
  const { xy, list } = g, o = xy[hub], throws = [], chords = [], left = [...g.room];
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const put = (i, j) => { throws.push([i, j]); left[i]--; };
  const rayed = new Set();
  const apart = (p, q) => chords.every(([a, b]) => a === p || b === p || a === q || b === q || !cut(xy[p], xy[q], xy[a], xy[b]));
  for (let k = 0; k < order.length; k++) {
    const p = order[k];
    if (!g.up(p, hub)) { if (g.can(p, hub)) put(p, hub); else if (left[hub] > 0) put(hub, p); else continue; }
    rayed.add(p);
    const to = [], from = []; // former ones this portal throws to; those that have to throw to it
    let edge = null; // the farthest out of those between, as seen from p: what is behind it isn't seen
    for (let m = k - 1; m >= 0; m--) {
      const q = order[m];
      if (!rayed.has(q) || turn(q, p) >= Math.PI - 1e-9) continue;
      const s = area(o, xy[p], xy[q]) > 0 ? 1 : -1, hidden = edge !== null && s * area(xy[p], xy[edge], xy[q]) > 0;
      if (hidden) continue;
      edge = q;
      if (!g.joins(p, q) || !apart(p, q)) continue;
      if (g.can(p, q)) to.push(q); else if (g.can(q, p) && left[q] > 0) from.push(q);
    }
    join(p, to, from);
  }
  // The seam: where the circle comes round to its beginning the last ones see the first ones too, over whatever is nearer to
  // the anchor. From the last one back, so each covers only those that are done
  for (let k = order.length - 1; k > 0; k--) {
    const p = order[k];
    if (!rayed.has(p)) continue;
    const to = [], from = [];
    let edge = null;
    for (let n = 1; n < order.length; n++) {
      const m = (k + n) % order.length, q = order[m];
      if (turn(p, q) >= Math.PI - 1e-9) break;
      if (!rayed.has(q)) continue;
      const s = area(o, xy[p], xy[q]) > 0 ? 1 : -1;
      if (edge !== null && s * area(xy[p], xy[edge], xy[q]) > 0) continue;
      edge = q;
      if (m > k || !g.joins(p, q) || !apart(p, q)) continue;
      if (left[p] > to.length && g.can(p, q)) to.push(q); else if (g.can(q, p) && left[q] > 0) from.push(q);
    }
    join(p, to, from);
  }
  return throws;
  function join(p, to, from) {
    from.sort((a, b) => g.len(p, a) - g.len(p, b));
    for (const q of from) { put(q, p); chords.push([p, q]); }
    to.sort((a, b) => g.len(p, b) - g.len(p, a));
    for (const q of to.slice(0, Math.max(0, left[p]))) { put(p, q); chords.push([p, q]); }
  }
}
const cut = (a, b, c, d) => {
  const t = (p, q, s) => (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]);
  return t(a, b, c) * t(a, b, d) < 0 && t(c, d, a) * t(c, d, b) < 0;
};

// The wheel: every portal to the anchor and to the next one, the order found by starFields().
// → with stopped: true if it has had to stop looking; null, too, if no field comes of it
export function wheel(g, how) {
  const open = openOnly(g), [all, less] = [wheelOf(g, how), open && wheelOf(open, how)];
  return less && (!all || less.fields.length > all.fields.length) ? less : all;
}
function wheelOf(g, { checks = WHEEL_CHECKS } = {}) {
  const [hub] = g.base, { list } = g;
  if (raysOf(g).length < 2) return null;
  const spots = new Map(list.map((p, i) => [p, i])), i = (p) => spots.get(p);
  const others = list.filter((p, k) => k !== hub && g.use(k));
  const data = {
    links: [...g.standing, ...g.thrown].map(([a, b]) => ({ a: list[a], b: list[b], faction: g.faction })),
    fields: [...g.data.fields, ...g.run([]).fields.map((v) => ({ v: v.map((k) => list[k]), faction: g.faction }))],
  };
  let left = checks, stopped = false, fields = [];
  const checkpoint = () => { if (left-- <= 0) throw ENOUGH; };
  try {
    fields = starFields(list[hub], others.sort((a, b) => g.len(hub, i(a)) - g.len(hub, i(b)) || i(a) - i(b)), data, (a, b) => g.joins(i(a), i(b)),
      { ...GAME, faction: g.faction }, (a, b) => g.up(i(a), i(b)), checkpoint, (found) => { fields = found; });
  } catch (error) {
    if (error !== ENOUGH) throw error;
    stopped = true;
  }
  const steps = new Map();
  for (const { points, sides } of fields) sides.forEach(({ dir, step }, k) => {
    if (step != null) steps.set(step, dir === 1 ? [i(points[k]), i(points[(k + 1) % 3])] : [i(points[(k + 1) % 3]), i(points[k])]);
  });
  const throws = [...steps].sort((a, b) => a[0] - b[0]).map(([, t]) => t);
  if (!throws.length && !g.thrown.length) return null;
  return { ...g.run(throws), rays: new Set(throws.flat()).size - 1, stopped };
}

// the way round the present fan goes: [its first portal, 1 or -1], by the keys
function roundOf(shapes, hub) {
  const seen = [];
  for (const [id, { from }] of calcOf(shapes) ?? []) {
    const p = from === hub ? id.split('|').find((k) => k !== hub) : from;
    if (!seen.includes(p)) seen.push(p);
    if (seen.length === 2) return seen;
  }
  return null;
}
// round the anchor from p to q: which way is the shorter
function turnOf(g, p, q) {
  const o = g.xy[g.base[0]], [a, b] = [g.xy[p], g.xy[q]];
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]) > 0 ? 1 : -1;
}

// see calc-types.js
export const maker = {
  make({ g, recipe, shapes, stock }) {
    const rays = raysOf(g).length, at = spotIn(g);
    if (rays < 2) without(g, 'rays', { n: rays });
    const now = recipe.way === 'fan' && roundOf(shapes, g.list[g.base[0]].key)?.map(at);
    const made = recipe.way === 'fan' ? fan(g, { now: now && now.every((i) => i >= 0) ? [now[0], turnOf(g, ...now)] : null }) : wheel(g);
    if (!made?.fields.length) without(g, 'rays', { n: rays });
    // a fan is thrown round its anchor, a wheel in any order
    const whole = full(g, made);
    return { g, recipe, made: recipe.way === 'fan' ? whole : shortest(g, whole, { keys: stock, turn: true }) };
  },
  nothing: (g) => ['rays', { n: raysOf(g).length }],
  // a fan goes round as the one there is: what is left of it may go another way, and more may come of that
  follows: (recipe) => recipe.way === 'fan',
};
