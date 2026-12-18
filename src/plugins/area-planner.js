// Подбор вложенных слоёв или полей внутри нарисованной области. Источники: контур,
// снимок порталов, линков и полей, запас ключей и общие правила бросков Netgress.
import { AREA_DEADLINE, denseFields, deepFields, starFields } from './area-fields.js';
import { arcsCross, distanceM, geodesicPath, greatArc } from '../map/geo.js';
import { BASE_LINK_RANGE_M, BASE_OUTGOING_LIMIT, coordKey as key, linkKey as pair } from '../game/link-rules.js';
import { reusableAreaEdges } from './area-rules.js';

const EPS = 1e-10;
const MAX_PORTALS = 60;
const WIDE_AFTER = 100;
const MAX_WIDE_PORTALS = 256;
const MAX_RANGE_M = 30000;
const DEEP_STEPS = [384, 640, 1000, 1600, 2400, 3000];
const ll = ({ lat, lng }) => [lat, lng];
const finite = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng)
  && Math.abs(p.lat) < 80 && Math.abs(p.lng) <= 180;
const dist = (a, b) => distanceM(ll(a), ll(b));
const mercator = ({ lat, lng }) => [lng, Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) * 180 / Math.PI];
const turn = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const between = (p, a, b) => Math.abs(turn(a, b, p)) <= EPS
  && p.every((v, i) => v >= Math.min(a[i], b[i]) - EPS && v <= Math.max(a[i], b[i]) + EPS);
function inside(p, ring) {
  let yes = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i];
    if (between(p, a, b)) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1])
      && p[0] < a[0] + (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1])) yes = !yes;
  }
  return yes;
}
const proper = (a, b, c, d) => {
  const otherSides = (x, y) => (x > EPS && y < -EPS) || (y > EPS && x < -EPS);
  return otherSides(turn(a, b, c), turn(a, b, d)) && otherSides(turn(c, d, a), turn(c, d, b));
};
function segmentInside(a, b, ring) {
  const dx = b[0] - a[0], dy = b[1] - a[1], cuts = [0, 1];
  for (let i = 0; i < ring.length; i++) {
    const c = ring[i], d = ring[(i + 1) % ring.length];
    const ex = d[0] - c[0], ey = d[1] - c[1], det = dx * ey - dy * ex;
    const cx = c[0] - a[0], cy = c[1] - a[1];
    if (Math.abs(det) > EPS) {
      const t = (cx * ey - cy * ex) / det, u = (cx * dy - cy * dx) / det;
      if (t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS) cuts.push(t);
    } else {
      for (const p of [c, d]) if (between(p, a, b)) {
        const t = (Math.abs(dx) >= Math.abs(dy) ? (p[0] - a[0]) / dx : (p[1] - a[1]) / dy);
        if (t > EPS && t < 1 - EPS) cuts.push(t);
      }
    }
  }
  cuts.sort((x, y) => x - y);
  return cuts.slice(1).every((t, i) => {
    const m = (t + cuts[i]) / 2;
    return inside([a[0] + dx * m, a[1] + dy * m], ring);
  });
}
const angleAt = (a, b, p) => {
  const x = [b[0] - a[0], b[1] - a[1]], y = [p[0] - a[0], p[1] - a[1]];
  return Math.atan2(Math.abs(x[0] * y[1] - x[1] * y[0]), x[0] * y[0] + x[1] * y[1]);
};
const edgeInside = (a, b, region) => {
  const path = geodesicPath([ll(a), ll(b)]).map(([lat, lng]) => mercator({ lat, lng }));
  return path.slice(1).every((p, i) => segmentInside(path[i], p, region));
};
function spread(points, max, check) {
  if (points.length <= max) return points;
  const picked = [points[0]], rest = points.slice(1).map((p) => ({ p, gap: Infinity }));
  while (picked.length < max) {
    if ((picked.length & 15) === 0) check?.();
    let best = 0;
    for (let i = 0; i < rest.length; i++) {
      rest[i].gap = Math.min(rest[i].gap, dist(rest[i].p, picked.at(-1)));
      if (rest[i].gap > rest[best].gap) best = i;
    }
    picked.push(rest.splice(best, 1)[0].p);
  }
  return picked;
}
// Захват моделируем на копии снимка: в расчёте исчезают чужие связи и поля
// выбранных порталов, а в маршрут добавляется список целей для подготовки.
export function areaScenario(ring, data, faction, capture) {
  if (ring.length < 3 || !ring.every(finite)) return { data, targets: [], starts: [], enemies: [] };
  const contour = ring.map(mercator);
  const portals = data?.portals || [];
  const starts = portals.filter((p) => finite(p) && inside(mercator(p), contour));
  const enemy = (p) => (faction === 'res' || faction === 'enl') &&
    (p.faction === 'res' || p.faction === 'enl') && p.faction !== faction;
  const enemies = starts.filter(enemy);
  if (!enemies.length) return { data, targets: [], starts, enemies };
  const ids = new Set(enemies.filter((p) => p.id != null).map((p) => p.id));
  const coords = new Set(enemies.map((p) => ll(p).join(',')));
  const touches = (p) => finite(p) && (p.id == null || !ids.size ? coords.has(ll(p).join(',')) : ids.has(p.id));
  if (!capture) return { data: { ...data, portals: portals.filter((p) => !touches(p)) }, targets: [], starts, enemies };
  return {
    data: {
      ...data,
      portals: portals.map((p) => touches(p) ? { ...p, faction, level: 0, resoCount: null } : p),
      links: (data.links || []).filter((l) => !enemy(l) || !(touches(l.a) || touches(l.b))),
      fields: (data.fields || []).filter((f) => !enemy(f) || !f.v?.some(touches)),
    },
    targets: enemies,
    starts,
    enemies,
  };
}

export function validateAreaRing(ring) {
  if (ring.length < 3 || !ring.every(finite)) return 'vertices';
  if (ring.some((p) => dist(ring[0], p) > MAX_RANGE_M || Math.abs(p.lng - ring[0].lng) > 180)) return 'extent';
  const r = ring.map(mercator);
  if (new Set(ring.map(key)).size !== ring.length) return 'ring';
  const sides = r.map((a, i) => [a, r[(i + 1) % r.length]]);
  for (let i = 0; i < sides.length; i++) for (let j = i + 2; j < sides.length; j++) {
    if (i === 0 && j === sides.length - 1) continue;
    const [a, b] = sides[i], [c, d] = sides[j];
    if (proper(a, b, c, d) || between(a, c, d) || between(b, c, d) || between(c, a, b) || between(d, a, b)) return 'ring';
  }
  if (Math.abs(sides.reduce((s, [a, b]) => s + turn(r[0], a, b), 0)) <= EPS) return 'ring';
  return null;
}

// Сначала проверяем замкнутый контур, затем строим кандидатов внутри него. Границу
// проверяем в проекции карты, а пересечения игровых линков — на сфере.
export function planArea(ring, data, { available = () => 0, mode = 'layers', rules = { outLinks: BASE_OUTGOING_LIMIT, linkRangeBaseM: BASE_LINK_RANGE_M }, deep = false,
  baseline, progress, anchor, allFirst = false, deepBudget = 6000 } = {}) {
  const error = validateAreaRing(ring);
  if (error) return { error, candidates: [], total: 0 };
  const r = ring.map(mercator);
  const all = [...new Map((data.portals || []).filter(finite)
    .filter((p) => inside(mercator(p), r)).map((p) => [key(p), p])).values()];
  const ordered = all.slice().sort((a, b) => available(b) - available(a) || key(a).localeCompare(key(b)));
  const started = performance.now();
  const checkpoint = () => { if (performance.now() - started >= deepBudget) throw AREA_DEADLINE; };
  const live = new Map(), reusable = reusableAreaEdges(data, rules.faction);
  function add(a, b) {
    if (!finite(a) || !finite(b) || key(a) === key(b)) return;
    const id = pair(a, b);
    if (!live.has(id)) live.set(id, greatArc(ll(a), ll(b)));
  }
  for (const l of data.links || []) add(l.a, l.b);
  for (const f of data.fields || []) if (f.v?.length === 3) f.v.forEach((v, i) => add(v, f.v[(i + 1) % 3]));
  // Свои готовые стороны можно использовать без броска. Новые стороны не должны
  // пересекать ни один загруженный линк или сторону существующего поля.
  const existing = (a, b) => reusable.has(pair(a, b)) && edgeInside(a, b, r);
  const memo = new Map();
  const liveArcs = [...live.values()];
  function allowed(a, b) {
    const id = pair(a, b);
    if (!memo.has(id)) {
      const arc = greatArc(ll(a), ll(b));
      memo.set(id, !live.has(id) && edgeInside(a, b, r)
        && !liveArcs.some((x) => arcsCross(x, arc)));
    }
    return memo.get(id);
  }

  if (mode === 'star') {
    const center = finite(anchor) && all.find(p => key(p) === key(anchor));
    if (!center) return { error:'anchor', candidates:[], total:all.length };
    const nearby = all.filter(p=>p!==center).sort((a,b)=>dist(center,a)-dist(center,b));
    const pool = nearby.slice(0,MAX_WIDE_PORTALS-1);
    const result = { anchor:center, total:all.length, used:pool.length+1,
      limited:pool.length<nearby.length, candidates:[] };
    try {
      const fields = starFields(center,pool,data,allowed,available,rules,existing,checkpoint);
      if (fields.length) result.candidates.push(fields);
    } catch (error) {
      if (error !== DEADLINE) throw error;
      result.budgetReached = true;
    }
    return result;
  }

  const rank = (a, b) => b.chain.length - a.chain.length || b.keyStock - a.keyStock || a.walk - b.walk;
  // Углублённый поиск берёт всё больше порталов из того же снимка. При исчерпании
  // времени возвращаем варианты из уже завершённых проходов.
  if (deep && baseline) {
    const result = { deep: true, total: all.length, used: baseline.used, limited: true, candidates: [], extras: [] };
    const limits = allFirst ? [all.length] : [...DEEP_STEPS.filter((n) => n > baseline.used && n < all.length), all.length];
    const starts = [...new Map((baseline.candidates || [])
      .filter((c) => c.base).map((c) => [pair(...c.base), c.base])).values()].slice(0, 2);
    if (allFirst && mode === 'layers') {
      // Каждая точка предлагает соседнее основание. Лучшие короткие пары
      // дополняют основания быстрого варианта, а вершины слоёв берём из всего снимка.
      const byLng = all.slice().sort((a, b) => a.lng - b.lng || a.lat - b.lat);
      const byLat = all.slice().sort((a, b) => a.lat - b.lat || a.lng - b.lng);
      const pairs = new Map(starts.map((base) => [pair(...base), base]));
      for (const sorted of [byLng, byLat]) {
        if (sorted.length < 2) continue;
        const a = sorted[0], b = sorted.at(-1), id = pair(a, b);
        if (!pairs.has(id) && allowed(a, b)) {
          pairs.set(id, [a, b]);
          starts.push([a, b]);
        }
      }
      const local = [];
      for (const sorted of [byLng, byLat]) for (let i = 1; i < sorted.length; i++) {
        const a = sorted[i - 1], b = sorted[i], id = pair(a, b);
        if (pairs.has(id)) continue;
        pairs.set(id, [a, b]);
        local.push({ a, b, stock: available(a) + available(b), d: dist(a, b) });
      }
      local.sort((a, b) => b.stock - a.stock || a.d - b.d);
      for (const { a, b } of local) {
        if (allowed(a, b)) starts.push([a, b]);
        if (starts.length >= 4) break;
      }
    }
    const coverage = (fields) => new Set(fields.flatMap((f) => f.points.map(key))).size;
    const feasible = (points) => points.every((p) => allByKey.has(key(p)));
    const allByKey = new Set(all.map(key));
    let bestCount = -1, bestCoverage = -1;
    try {
      for (const limit of limits) {
        checkpoint();
        const expandLinks = mode === 'fields' && limit === all.length && limit > WIDE_AFTER;
        if (limit <= baseline.used && !expandLinks) continue;
        memo.clear();
        const pool = limit === all.length ? ordered : spread(ordered, limit, checkpoint);
        if (mode === 'fields') {
          let exterior;
          const fields = deepFields(pool, data, allowed, available, rules, existing, checkpoint, expandLinks,
            (value) => { exterior = value; }, () => { result.budgetReached = true; });
          const count = fields.length, size = coverage(fields);
          if (count && (count > bestCount || size > bestCoverage)) {
            const previous = result.candidates;
            const best = previous.reduce((a, b) => a.length >= b.length ? a : b, fields);
            const broad = previous.reduce((a, b) => coverage(a) >= coverage(b) ? a : b, fields);
            result.candidates = [...new Set([best, broad, fields])];
            if (exterior) result.exterior = exterior;
            bestCount = Math.max(bestCount, count);
            bestCoverage = Math.max(bestCoverage, size);
          }
        } else {
          const expanded = [];
          for (const [a, b] of starts) if (feasible([a, b])) addLayers(pool, a, b, expanded, checkpoint);
          result.candidates = [...result.candidates, ...expanded].sort(rank).slice(0, 4);
        }
        result.used = pool.length;
        progress?.({ used: result.used, total: result.total });
        if (result.budgetReached) break;
      }
    } catch (error) {
      if (error !== AREA_DEADLINE) throw error;
      result.budgetReached = true;
    }
    result.limited = result.used < result.total;
    return result;
  }

  const portals = spread(ordered, MAX_PORTALS);
  const wide = all.length > WIDE_AFTER ? spread(ordered, MAX_WIDE_PORTALS) : portals;
  const bases = spread(portals, 16);
  if (mode === 'fields') {
    const candidates = denseFields(portals, data, allowed, available, rules, [], existing);
    if (wide !== portals) candidates.push(...denseFields(wide, data, allowed, available, rules, [], existing, true));
    candidates.sort((a, b) => b.length - a.length);
    return { total: all.length, used: wide.length, limited: all.length > portals.length, linkSearchLimited: wide !== portals, candidates };
  }

  const candidates = [];
  function addLayers(pool, a, b, results, check) {
    const av = mercator(a), bv = mercator(b);
    if (!allowed(a, b)) return;
    for (const side of [-1, 1]) {
      const rows = pool.filter((p) => p !== a && p !== b).map((p) => ({ p, xy: mercator(p) }))
        .filter(({ p, xy }) => side * turn(av, bv, xy) > EPS && allowed(a, p) && allowed(b, p))
        .map(({ p, xy }) => ({ p, left: angleAt(av, bv, xy), right: angleAt(bv, av, xy), n: 1, walk: 0, prev: -1 }))
        .sort((x, y) => x.left - y.left);
      for (let k = 0; k < rows.length; k++) {
        if ((k & 31) === 0) check?.();
        for (let z = 0; z < k; z++) {
          if ((z & 511) === 0 && (k & 15) === 0) check?.();
          const x = rows[k], y = rows[z];
          if (x.left - y.left <= EPS || x.right - y.right <= EPS) continue;
          const walk = y.walk + dist(x.p, y.p);
          if (y.n + 1 > x.n || (y.n + 1 === x.n && walk < x.walk)) Object.assign(x, { n: y.n + 1, prev: z, walk });
        }
      }
      const best = rows.map((x, i) => ({ ...x, i })).sort((x, y) => y.n - x.n || x.walk - y.walk);
      for (const x of [best[0], best.find((y) => y.n === (best[0]?.n ?? 0) - 1)]) {
        if (!x || x.n < 2) continue;
        const chain = [];
        for (let k = x.i; k >= 0; k = rows[k].prev) chain.unshift(rows[k].p);
        results.push({ base: [a, b], chain, walk: x.walk, keyStock: available(a) + available(b) });
      }
    }
  }
  for (let i = 0; i < bases.length; i++) for (let j = i + 1; j < bases.length; j++) {
    addLayers(portals, bases[i], bases[j], candidates);
  }
  candidates.sort(rank);
  const best = candidates.slice(0, 36);
  const extras = [];
  const seeds = best.slice(0, 5);
  if (portals.length <= 18) {
    const depth = seeds[0]?.chain.length ?? 0;
    for (const n of [depth - 1, depth - 2]) {
      for (const c of candidates.filter((x) => x.chain.length === n).slice(0, 2)) if (!seeds.includes(c)) seeds.push(c);
    }
  }
  for (const c of seeds) {
    const seed = c.chain.map((p) => [...c.base, p]);
    const extended = denseFields(portals, data, allowed, available, rules, seed, existing);
    const byCoverage = extended.slice().sort((a, b) => new Set(b.flatMap((f) => f.points)).size - new Set(a.flatMap((f) => f.points)).size || b.length - a.length);
    for (const fields of new Set([...extended.slice(0, 3), byCoverage[0]])) {
      if (fields?.length > seed.length) extras.push({ fields, depth: seed.length });
    }
  }
  if (wide !== portals) {
    const expanded = [], tried = new Set();
    function tryWide(a, b) {
      const id = pair(a, b);
      if (tried.size >= 4 || tried.has(id) || !allowed(a, b)) return;
      tried.add(id);
      addLayers(wide, a, b, expanded);
    }
    for (const { base: [a, b] } of candidates) {
      tryWide(a, b);
      if (tried.size === 4) break;
    }
    for (let i = 0; i < bases.length && tried.size < 4; i++) {
      for (let j = i + 1; j < bases.length && tried.size < 4; j++) tryWide(bases[i], bases[j]);
    }
    const seen = new Set(best.map(({ base, chain }) => [...base, ...chain].map(key).join('|')));
    for (const item of expanded.sort(rank)) {
      const id = [...item.base, ...item.chain].map(key).join('|');
      if (seen.has(id)) continue;
      seen.add(id);
      best.push(item);
      if (best.length >= Math.min(candidates.length, 36) + 4) break;
    }
    best.sort(rank);
  }
  return {
    total: all.length, used: wide.length, limited: all.length > portals.length || portals.length > bases.length,
    candidates: best, extras
  };
}
