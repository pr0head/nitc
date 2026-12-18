// Поиск плотных полей на снимке карты и подбор порядка бросков. Учитываем готовые
// стороны, исходящие линки и покрытие полями; дальность и ключи влияют на ранжирование.
// Searches candidate triangles and schedules throws against a map snapshot.
import { arcsCross, distanceM, greatArc } from '../map/geo.js';
import {
  coordKey, fieldBank, fieldSize, fieldTest, latLng as ll, linkKey, outgoingLinks,
  pairKey as key, pointSetKey as fieldId, pointVector, possibleLinkRangeM, validPoint
} from '../game/link-rules.js';

const meters = (a, b) => distanceM(ll(a), ll(b));
const side = (a, b, p) => (b.lng - a.lng) * (p.lat - a.lat) - (b.lat - a.lat) * (p.lng - a.lng);
const EPS = 1e-10;
const EMPTY = new Set();
const compare = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

function triangles(edges, portals) {
  const adj = portals.map(() => []);
  const byId = new Map(edges.map((e) => [e.id, e]));
  for (const e of edges) adj[e.i].push(e.j);
  const fields = [];
  const vectors = new Map(portals.map((p) => [p, pointVector(p)]));
  const vector = (p) => vectors.get(p) ?? pointVector(p);
  for (let i = 0; i < adj.length; i++) {
    for (let j = 0; j < adj[i].length; j++) for (let k = j + 1; k < adj[i].length; k++) {
      const u = adj[i][j], v = adj[i][k], third = byId.get(key(u, v));
      if (!third) continue;
      const ids = [i, u, v], points = ids.map((n) => portals[n]);
      if (Math.abs(side(...points)) <= EPS) continue;
      const size = fieldSize(points);
      const es = [[i, u], [u, v], [v, i]].map(([a, b]) => byId.get(key(a, b)));
      const covers = fieldTest(points, { vector });
      const f = { ids, es, size, over: portals.map((p, n) => covers(p) ? n : -1).filter((n) => n >= 0) };
      for (const e of es) e.fields.push(f);
      fields.push(f);
    }
  }
  return fields;
}

function fieldSide(edge, action, i) {
  return edge.live ? { live: true, dir: null, step: null } : { dir: action.from === i ? 1 : 0, step: action.step };
}

// Choose the last legal throw first, reopening the fields it would close.
function reverseSchedule(graph, portals, data, available, rules, required, score, style) {
  const edges = graph.map((e) => ({ ...e, fields: [] }));
  const fields = triangles(edges, portals).filter((f) => f.es.some((e) => !e.live));
  if (fields.length <= score || [...required].some((id) => !fields.some((f) => fieldId(f.ids.map((i) => portals[i])) === id))) return [];
  const pending = new Set(edges.filter((e) => !e.live && e.fields.length));
  if (pending.size > 100) return [];
  // Идём от финального покрытия к исходному: убирая последний бросок,
  // раскрываем замкнутые им поля и освобождаем попавшие под них порталы.
  const active = new Set(fields), cover = portals.map(() => 0);
  const outgoing = portals.map(() => 0), incoming = portals.map(() => 0);
  const live = (data.fields || []).filter((f) => f.v?.length === 3 && f.v.every(validPoint));
  const tests = live.map((f) => fieldTest(f.v));
  const blocked = portals.map((p) => tests.some((test) => test(p)));
  for (const f of fields) for (const i of f.over) cover[i]++;
  const existing = outgoingLinks(data.links);
  portals.forEach((p, i) => { outgoing[i] = existing.get(coordKey(p))?.size ?? 0; });
  const bank = new Map();
  for (const e of pending) for (const f of e.fields) {
    const third = f.ids.find((i) => i !== e.i && i !== e.j);
    bank.set(f, bank.get(f) || new Map());
    bank.get(f).set(e, fieldBank(portals[e.i], portals[e.j], portals[third]));
  }
  const stock = portals.map(available);
  const capacity = portals.map((p) => possibleLinkRangeM(p, rules.linkRangeBaseM));
  let budget = pending.size + (pending.size <= 50 ? 160 : 35);
  const reversed = [];
  function removeLast(last) {
    if (!pending.size) return true;
    if (--budget < 0) return false;
    const options = [];
    for (const e of pending) {
      const closing = e.fields.filter((f) => active.has(f));
      // Бросок замыкает не больше одного поля с каждой стороны линка.
      if (closing.length > 2 || (closing.length === 2 && bank.get(closing[0]).get(e) === bank.get(closing[1]).get(e))) continue;
      for (const [from, to] of [[e.i, e.j], [e.j, e.i]]) {
        if (blocked[from] || cover[from] || outgoing[from] >= rules.outLinks) continue;
        const walk = last == null ? 0 : meters(portals[from], portals[last]);
        const penalty = Math.max(0, incoming[to] + 1 - stock[to]);
        // Дальность, запас ключей и путь задают предпочтение между направлениями;
        // запрет броска из-под поля и лимит исходящих проверены выше.
        const quality = [Number(e.length > capacity[from]), -closing.length, ...(style === 0 ?
          [outgoing[from], penalty, walk] : [penalty, walk, outgoing[from]])];
        options.push({ e, closing, from, to, quality });
      }
    }
    options.sort((a, b) => compare(a.quality, b.quality) || (style === 0 ? a.e.i - b.e.i : b.e.i - a.e.i) || a.e.j - b.e.j);
    for (const o of options) {
      const { e, closing, from, to } = o;
      pending.delete(e);
      for (const f of closing) {
        active.delete(f);
        for (const i of f.over) cover[i]--;
      }
      outgoing[from]++; incoming[to]++; reversed.push(o);
      if (removeLast(from)) return true;
      // При откате возвращаем счётчики и покрытие в состояние до пробного шага.
      reversed.pop(); outgoing[from]--; incoming[to]--;
      for (const f of closing) {
        active.add(f);
        for (const i of f.over) cover[i]++;
      }
      pending.add(e);
      if (budget < 0) break;
    }
    return false;
  }
  if (!removeLast(null)) return [];
  const order = new Map(reversed.slice().reverse().map(({ e, from }, i) => [e.id, { from, step: i + 1 }]));
  const byId = new Map(edges.map((e) => [e.id, e]));
  return fields.map(({ ids }) => ({
    points: ids.map((i) => portals[i]),
    sides: ids.map((i, k) => {
      const id = key(i, ids[(k + 1) % 3]);
      return fieldSide(byId.get(id), order.get(id), i);
    }),
  }));
}

function schedule(edges, portals, data, stock, distance, style, rules, required, checkpoint, starTarget = null) {
  edges = edges.map((e) => ({ ...e, fields: [] }));
  const fields = triangles(edges, portals).filter((f) => f.es.some((e) => !e.live));
  for (const f of fields) {
    f.required = required.has(fieldId(f.ids.map((i) => portals[i])));
    f.open = f.es.filter((e) => !e.live).length;
  }
  for (const e of edges) e.faces = e.fields.map((f) => {
    const third = f.ids.find((i) => i !== e.i && i !== e.j);
    return { f, bank: fieldBank(portals[e.i], portals[e.j], portals[third]) };
  });
  const pending = new Set(edges.filter((e) => !e.live && e.fields.length));
  const incident = checkpoint ? portals.map(() => []) : null;
  if (incident) for (const e of pending) {
    incident[e.i].push(e);
    incident[e.j].push(e);
  }
  const byId = new Map(edges.map((e) => [e.id, e]));
  const existing = outgoingLinks(data.links);
  const outgoing = portals.map((p) => existing.get(coordKey(p))?.size ?? 0), incoming = portals.map(() => 0);
  const capacity = portals.map((p) => possibleLinkRangeM(p, rules.linkRangeBaseM));
  const covered = new Set();
  for (const field of data.fields || []) if (field.v?.length === 3 && field.v.every(validPoint)) {
    const covers = fieldTest(field.v);
    portals.forEach((p, i) => { if (covers(p)) covered.add(i); });
  }
  const state = new Map(), made = [];
  let last = null;
  while (pending.size) {
    checkpoint?.();
    let pick = null;
    for (const e of pending) {
      const banks = [], leaders = [], due = [];
      let count = 0;
      for (const { f, bank } of e.faces) {
        if (f.open !== 1) continue;
        count++;
        if (f.required) due.push(f);
        const i = banks.indexOf(bank);
        if (i < 0) { banks.push(bank); leaders.push(f); }
        else if (leaders[i].size < f.size) leaders[i] = f;
      }
      const closing = leaders;
      if (due.some((f) => !closing.includes(f))) continue;
      const now = incident && !closing.length ? EMPTY : new Set();
      for (const f of closing) for (const i of f.over) if (!covered.has(i)) now.add(i);
      let trapped = 0;
      if (incident) {
        for (const i of now) for (const other of incident[i]) {
          if (other === e || !pending.has(other)) continue;
          const j = other.i === i ? other.j : other.i;
          if (covered.has(j) || (i < j && now.has(j))) trapped++;
        }
      } else if (now.size) for (const other of pending) {
        if (other !== e && (now.has(other.i) || now.has(other.j))
          && (covered.has(other.i) || now.has(other.i)) && (covered.has(other.j) || now.has(other.j))) trapped++;
      }
      for (const [from, to] of [[e.i, e.j], [e.j, e.i]]) {
        if (covered.has(from) || outgoing[from] >= rules.outLinks) continue;
        const unavailable = e.length > capacity[from];
        if (starTarget !== null && unavailable) continue;
        const stockPenalty = incoming[to] >= stock[to] ? 1 : 0;
        const loss = count - closing.length;
        if (checkpoint && style === 0 && pick) {
          const prev = pick.score;
          // Дистанция нужна только при равных условиях броска.
          const rank = trapped - prev[0] || loss - prev[1] || Number(unavailable) - prev[2]
            || now.size - prev[3] || stockPenalty - prev[4] || -closing.length - prev[5];
          if (rank > 0) continue;
        }
        const walk = last == null ? 0 : distance(last, from);
        const score = [trapped, loss, Number(unavailable), ...(
          starTarget !== null ? [now.size, -closing.length, Number(to !== starTarget), stockPenalty, walk, e.length]
            : style === 1 ? [now.size, -closing.length, stockPenalty, walk, e.length]
            : style === 2 ? [-closing.length, now.size, walk, stockPenalty, e.length]
              : [now.size, stockPenalty, -closing.length, walk, e.length])];
        if (!pick || compare(score, pick.score) < 0) pick = { e, from, to, closing, now, score };
      }
    }
    if (!pick) break;
    const { e, from, to, closing, now } = pick;
    pending.delete(e);
    state.set(e.id, { from, step: state.size + 1 });
    for (const f of e.fields) f.open--;
    outgoing[from]++; incoming[to]++; last = from;
    made.push(...closing);
    for (const i of now) covered.add(i);
  }
  const built = new Set(made.filter((f) => f.required).map((f) => fieldId(f.ids.map((i) => portals[i]))));
  if ([...required].some((id) => !built.has(id))) return [];
  return made.map(({ ids }) => ({
    points: ids.map((i) => portals[i]),
    sides: ids.map((i, k) => {
      const id = key(i, ids[(k + 1) % 3]);
      return fieldSide(byId.get(id), state.get(id), i);
    }),
  }));
}

// A star begins with compatible spokes. Rim edges only connect neighboring
// spokes; a missing rim leaves a gap instead of producing a ray-only route.
export function starFields(anchor, others, data, allowed, available, rules, existing, checkpoint, onBetter) {
  const bearing = p => {
    const rad = Math.PI / 180;
    const a = anchor.lat * rad, b = p.lat * rad, d = (p.lng - anchor.lng) * rad;
    return Math.atan2(Math.sin(d) * Math.cos(b),
      Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d));
  };
  const onSpoke = (a, b, p) => Math.abs(side(a, b, p)) <= EPS
    && (p.lng - a.lng) * (p.lng - b.lng) + (p.lat - a.lat) * (p.lat - b.lat) < 0;
  const eligible = others.filter(p => existing(anchor,p) || (
    allowed(anchor,p) && !others.some(q => q !== p && onSpoke(anchor,p,q))
  ));
  const spokePortals = new Set(eligible);
  const context = others.filter(p => {
    checkpoint?.();
    if (spokePortals.has(p)) return false;
    // A portal without a spoke can still have two live sides of a rim field.
    let liveSides = 0;
    return eligible.some(q => existing(p,q) && ++liveSides === 2);
  });
  const portals = [anchor, ...eligible.concat(context).sort((a,b) => bearing(a) - bearing(b))];
  const index = new Map(portals.map((p,i) => [p,i]));
  if (portals.length < 3) return [];
  const stock = portals.map(available);
  const capacity = portals.map(p => possibleLinkRangeM(p,rules.linkRangeBaseM));
  const distance = (i,j) => meters(portals[i],portals[j]);
  const edge = (i,j,live) => ({i,j,live,id:key(i,j),length:distance(i,j),
    arc:greatArc(ll(portals[i]),ll(portals[j]))});
  const fixed = [];
  for (let i=0; i<portals.length; i++) {
    checkpoint?.();
    for (let j=i+1; j<portals.length; j++) if (existing(portals[i],portals[j])) fixed.push(edge(i,j,true));
  }
  const fixedIds = new Set(fixed.map(e => e.id));
  const options = new Map();
  function newEdge(i,j) {
    if (i>j) [i,j] = [j,i];
    const id = key(i,j);
    if (!options.has(id)) {
      const a = portals[i], b = portals[j];
      let candidate = null;
      if (allowed(a,b) && !others.some(p => p !== a && p !== b && onSpoke(a,b,p))
          && !(i!==0 && onSpoke(a,b,anchor))) {
        const e = edge(i,j,false);
        if (e.length <= Math.max(capacity[i],capacity[j]) && !fixed.some(k => arcsCross(e.arc,k.arc))) candidate = e;
      }
      options.set(id,candidate);
    }
    return options.get(id);
  }

  const fixedRays = new Set(fixed.filter(e=>e.i===0).map(e=>e.j));
  const spokes = [];
  for (let i=1;i<portals.length;i++) {
    checkpoint?.();
    if (spokePortals.has(portals[i]) && (fixedRays.has(i) || newEdge(0,i))) spokes.push(i);
  }
  if (spokes.length<2) return [];
  let best = [];
  function trySpokes(rays) {
    if (rays.length<2) return;
    checkpoint?.();
    let graph = [...fixed, ...rays.filter(i=>!fixedRays.has(i)).map(i=>newEdge(0,i))];
    const known = new Set(fixedIds);
    for (let n=0;n<rays.length;n++) {
      checkpoint?.();
      const a=rays[n], b=rays[(n+1)%rays.length], id=key(Math.min(a,b),Math.max(a,b));
      if (known.has(id)) continue;
      const rim = newEdge(a,b);
      if (rim && !graph.some(e=>arcsCross(rim.arc,e.arc))) {
        graph.push(rim);
        known.add(id);
      }
    }
    while (true) {
      checkpoint?.();
      const fields = schedule(graph,portals,data,stock,distance,1,rules,new Set(),checkpoint,0);
      const incidental = fields.find(f => !f.points.includes(anchor));
      if (!incidental) {
        if (fields.length > best.length) {
          best = fields;
          onBetter?.(best);
        }
        return;
      }

      // Remove the new rim throw that closes this field, not just its display.
      // Keep every live link and run the scheduler again on the reduced graph.
      const last = incidental.sides.reduce((a,b,i,sides) =>
        (b.step ?? 0) > (sides[a].step ?? 0) ? i : a, 0);
      const from = index.get(incidental.points[last]);
      const to = index.get(incidental.points[(last+1)%3]);
      const id = key(from,to);
      const reduced = graph.filter(e => e.id !== id || e.live || e.i === 0);
      if (reduced.length === graph.length) return;
      graph = reduced;
    }
  }

  trySpokes(spokes);
  const optional = spokes.filter(i=>!fixedRays.has(i));
  if (spokes.length <= 8) {
    // All ray subsets on small maps, bounded by 256 trials. Live rays remain even
    // when they are not useful to the plan because we cannot remove them.
    const all = (1 << optional.length) - 1;
    const bits = new Map(optional.map((i,n)=>[i,1 << n]));
    for (let mask=all-1;mask>=0;mask--) {
      trySpokes(spokes.filter(i=>fixedRays.has(i) || (bits.get(i)&mask)));
    }
  } else if (best.length < spokes.length) {
    // On larger contours, first try omitting rays that didn't contribute a field.
    const used = new Set(best.flatMap(f=>f.points));
    const drop = optional.filter(i=>!used.has(portals[i])).concat(optional.filter(i=>used.has(portals[i])));
    const limit = spokes.length <= 20 ? 20 : spokes.length <= 64 ? 12 : 4;
    for (const i of drop.slice(0,limit)) trySpokes(spokes.filter(j=>j!==i));
    if (spokes.length <= 16) {
      // On a neighborhood-sized plan, two blockers need not be adjacent.
      // At most 120 pair trials, sharing the same deadline as the first pass.
      for (let n=0;n<drop.length;n++) for (let m=n+1;m<drop.length;m++) {
        trySpokes(spokes.filter(j=>j!==drop[n]&&j!==drop[m]));
      }
      // A few adjacent rays can block the same wider wedge.
      for (const width of [3,4]) for (let start=0;start<spokes.length;start++) {
        const gap = Array.from({length:width},(_,n)=>spokes[(start+n)%spokes.length]);
        if (gap.some(i=>fixedRays.has(i))) continue;
        trySpokes(spokes.filter(i=>!gap.includes(i)));
      }
    } else {
      for (let n=0;n<Math.min(limit>>1,drop.length-1);n++) {
        trySpokes(spokes.filter(j=>j!==drop[n]&&j!==drop[n+1]));
      }
    }
  }
  return best;
}

function nearbyEdges(portals) {
  const projection = Math.cos(portals[0].lat * Math.PI / 180);
  const x = portals.map((p) => p.lng * projection), y = portals.map((p) => p.lat);
  const result = new Set();
  for (let i = 0; i < portals.length; i++) {
    const near = [];
    for (let j = 0; j < portals.length; j++) if (i !== j) {
      const dx = x[i] - x[j], dy = y[i] - y[j];
      near.push({ j, d: dx * dx + dy * dy });
    }
    near.sort((a, b) => a.d - b.d || a.j - b.j);
    for (const { j } of near.slice(0, 6)) result.add(key(i, j));
  }
  return result;
}

// Build non-crossing candidate graphs, keeping already drawn sides and required seed fields.
export function denseFields(portals, data, allowed, available, rules, seed = [], existing = () => false, sparse = false) {
  const edges = [];
  const near = sparse ? nearbyEdges(portals) : null;
  const stock = portals.map(available);
  const n = portals.length, distances = new Float64Array(n * n);
  distances.fill(-1);
  function distance(i, j) {
    if (i === j) return 0;
    const k = Math.min(i, j) * n + Math.max(i, j);
    if (distances[k] < 0) distances[k] = meters(portals[i], portals[j]);
    return distances[k];
  }
  const required = new Set(seed.map(fieldId));
  const keep = new Set(seed.flatMap((f) => f.map((p, i) => linkKey(p, f[(i + 1) % 3]))));
  for (let i = 0; i < portals.length; i++) for (let j = i + 1; j < portals.length; j++) {
    const a = portals[i], b = portals[j];
    const live = existing(a, b);
    if (!live && ((near && !near.has(key(i, j))) || !allowed(a, b))) continue;
    const mandatory = live || keep.has(linkKey(a, b));
    const through = !mandatory && portals.some((p, n) => n !== i && n !== j && Math.abs(side(a, b, p)) <= EPS
      && (p.lng - a.lng) * (p.lng - b.lng) + (p.lat - a.lat) * (p.lat - b.lat) < 0);
    if (!through) edges.push({ i, j, id: key(i, j), mandatory, live, length: distance(i, j), arc: greatArc(ll(a), ll(b)) });
  }
  // Разные приоритеты дают разные непересекающиеся графы; готовые стороны и
  // стороны обязательных полей пробуем добавить первыми при любом приоритете.
  const weights = [
    (e) => e.length,
    (e) => e.length / (1 + Math.min(4, available(portals[e.i]) + available(portals[e.j])) * .18),
    (e) => -e.length,
  ];
  const out = [];
  const tested = new Set();
  const coverage = (fields) => new Set(fields.flatMap((f) => f.points)).size;
  for (const weight of sparse ? weights.slice(0, 1) : weights) {
    const graph = [];
    for (const edge of edges.slice().sort((a, b) => Number(b.mandatory) - Number(a.mandatory) || weight(a) - weight(b))) {
      if (!graph.some((chosen) => arcsCross(edge.arc, chosen.arc))) graph.push(edge);
    }
    const signature = graph.map((e) => e.id).sort().join(';');
    if (tested.has(signature)) continue;
    tested.add(signature);
    // Сначала считаем броски вперёд. Обратный поиск нужен только если он
    // находит больше полей; на широком наборе оставляем быстрый прямой проход.
    let best = 0;
    for (let style = 0; style < (sparse ? 1 : 3); style++) {
      const fields = schedule(graph, portals, data, stock, distance, style, rules, required);
      if (fields.length) out.push(fields);
      best = Math.max(best, fields.length);
    }
    for (let style = 0; !sparse && style < 2; style++) {
      const fields = reverseSchedule(graph, portals, data, available, rules, required, best, style);
      if (fields.length) out.push(fields);
    }
  }
  if (seed.length) {
    let graph = edges.filter((e) => e.mandatory);
    const compatible = edges.filter((e) => e.mandatory || !graph.some((k) => arcsCross(k.arc, e.arc)));
    const triples = triangles(compatible.map((e) => ({ ...e, fields: [] })), portals);
    const byId = new Map(compatible.map((e) => [e.id, e]));
    const used = new Set(seed.flatMap((f) => f));
    let bestSize = seed.length;
    const small = portals.length <= 18;
    const extended = out.some((f) => f.length > seed.length);
    for (let pass = 0; pass < (small ? Math.min(portals.length, 8) : extended ? 0 : 3); pass++) {
      const have = new Set(graph.map((e) => e.id));
      const options = triples.map((f) => ({
        f, extra: f.es.filter((e) => !have.has(e.id)).map((e) => byId.get(e.id)),
        newPortals: f.ids.filter((id) => !used.has(portals[id])).length,
      })).filter(({ extra }) => extra.length && !extra.some((e, i) =>
        graph.some((k) => arcsCross(k.arc, e.arc)) || extra.slice(i + 1).some((k) => arcsCross(k.arc, e.arc))));
      const local = (a, b) => a.extra.length - b.extra.length || a.f.over.length - b.f.over.length || a.f.size - b.f.size;
      const growth = (a, b) => b.newPortals - a.newPortals || local(a, b);
      const pool = new Set([...options.slice().sort(growth).slice(0, small ? 12 : 8), ...options.sort(local).slice(0, small ? 12 : 12)]);
      let winner = null;
      for (const { extra } of pool) {
        const next = [...graph, ...extra];
        for (const style of [0, 1, 2]) {
          const fields = schedule(next, portals, data, stock, distance, style, rules, required);
          if (!fields.length) continue;
          const n = coverage(fields);
          if (n < used.size || (n === used.size && fields.length <= bestSize)) continue;
          if (!winner || n > winner.n || (n === winner.n && fields.length > winner.fields.length)) winner = { next, fields, n };
        }
      }
      if (!winner) break;
      out.push(winner.fields);
      graph = winner.next;
      bestSize = winner.fields.length;
      for (const p of winner.fields.flatMap((f) => f.points)) used.add(p);
    }
  }
  return out.sort((a, b) => b.length - a.length || coverage(b) - coverage(a));
}

function deepPairs(portals, data, check, expanded) {
  // Dense area refinement can consider bridges that are not nearest-neighbour links.
  if (expanded && portals.length <= 256) {
    const pairs = [];
    for (let i = 0; i < portals.length; i++) {
      check();
      for (let j = i + 1; j < portals.length; j++) pairs.push(key(i, j));
    }
    return pairs;
  }
  const x = portals.map((p) => p.lng * Math.cos(portals[0].lat * Math.PI / 180));
  const y = portals.map((p) => p.lat);
  const byX = portals.map((_, i) => i).sort((a, b) => x[a] - x[b] || a - b);
  const byY = byX.slice().sort((a, b) => y[a] - y[b] || a - b);
  const candidates = portals.map(() => new Set());
  for (const sorted of [byX, byY]) for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < Math.min(sorted.length, i + 25); j++) {
      candidates[sorted[i]].add(sorted[j]);
      candidates[sorted[j]].add(sorted[i]);
    }
  }
  const pairs = new Set();
  for (let i = 0; i < portals.length; i++) {
    if ((i & 63) === 0) check();
    const d = (j) => (x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2;
    for (const { j } of [...candidates[i]].map((j) => ({ j, d: d(j) })).sort((a, b) => a.d - b.d || a.j - b.j).slice(0, 8)) {
      pairs.add(key(i, j));
    }
  }
  if (expanded) for (const sorted of [byX, byY]) for (let i = 0; i < sorted.length; i++) {
    if ((i & 63) === 0) check();
    for (const gap of [32, 96]) if (i + gap < sorted.length) pairs.add(key(sorted[i], sorted[i + gap]));
  }
  const index = new Map(portals.map((p, i) => [coordKey(p), i]));
  const add = (a, b) => {
    if (!Number.isFinite(a?.lat) || !Number.isFinite(a?.lng) ||
      !Number.isFinite(b?.lat) || !Number.isFinite(b?.lng)) return;
    const i = index.get(coordKey(a)), j = index.get(coordKey(b));
    if (i != null && j != null && i !== j) pairs.add(key(i, j));
  };
  for (const l of data.links || []) add(l.a, l.b);
  for (const f of data.fields || []) if (f.v?.length === 3) f.v.forEach((v, i) => add(v, f.v[(i + 1) % 3]));
  return pairs;
}

// Walk directed half-edges with the face on the left. Ignore the exterior
// and non-simple boundaries; adding across either could fill outside the mesh.
export function refineFaces(graph, portals, allowed, existing, distance, check, capacity) {
  const adjacency = portals.map(() => []);
  const have = new Set(graph.map(e => e.id));
  const xy = portals.map(p => [p.lng, p.lat]);
  for (const { i, j } of graph) { adjacency[i].push(j); adjacency[j].push(i); }
  const angle = (i,j) => Math.atan2(xy[j][1]-xy[i][1], xy[j][0]-xy[i][0]);
  adjacency.forEach((v,i) => v.sort((a,b) => angle(i,a)-angle(i,b)));
  const seen = new Set();
  const candidates = new Map();
  for (const { i, j } of graph) for (const [a,b] of [[i,j],[j,i]]) {
    check();
    const first = a + ':' + b;
    if (seen.has(first)) continue;
    const ring = [];
    let u = a, v = b;
    while (!seen.has(u + ':' + v)) {
      seen.add(u + ':' + v);
      ring.push(u);
      const next = adjacency[v], w = next[(next.indexOf(u) + next.length - 1) % next.length];
      u = v; v = w;
    }
    if (u !== a || v !== b || ring.length < 3 || new Set(ring).size !== ring.length) continue;
    const [ox,oy] = xy[a];
    const area = ring.reduce((s,n,k) => {
      const [x,y] = xy[n], [xx,yy] = xy[ring[(k+1)%ring.length]];
      return s + (x-ox)*(yy-oy) - (xx-ox)*(y-oy);
    },0);
    if (area <= Number.EPSILON) continue;
    const contains = ([x,y]) => {
      let inside = false;
      for (let k=0;k<ring.length;k++) {
        const [ax,ay] = xy[ring[k]], [bx,by] = xy[ring[(k+1)%ring.length]];
        if ((ay > y) !== (by > y) && x < (bx-ax)*(y-ay)/(by-ay)+ax) inside = !inside;
      }
      return inside;
    };
    const boundary = new Set(ring);
    const interior = xy.map((p,n) => !boundary.has(n) && contains(p) ? n : -1).filter(n => n >= 0);
    if (ring.length === 3 && !interior.length) continue;
    const nodes = [...ring,...interior];
    for (let k=0;k<nodes.length;k++) {
      check();
      for (const q of nodes.slice(k+1)) {
        const i = Math.min(nodes[k],q), j = Math.max(nodes[k],q), id = key(i,j);
        const [x,y] = xy[i], [xx,yy] = xy[j];
        if (have.has(id) || candidates.has(id) || !contains([(x+xx)/2,(y+yy)/2])) continue;
        const a = portals[i], b = portals[j], live = existing(a,b), length = distance(i,j);
        if (!live && (length > Math.max(capacity[i],capacity[j]) || !allowed(a,b) || portals.some((p,n) => n !== i && n !== j
          && Math.abs(side(a,b,p)) <= EPS
          && (p.lng-a.lng)*(p.lng-b.lng)+(p.lat-a.lat)*(p.lat-b.lat) < 0))) continue;
        candidates.set(id,{i,j,id,live,length,unused:Number(!adjacency[i].length)+Number(!adjacency[j].length),arc:greatArc(ll(a),ll(b))});
      }
    }
  }
  const refined = graph.slice();
  for (const edge of [...candidates.values()].sort((a,b) => Number(b.live)-Number(a.live) || b.unused-a.unused || a.length-b.length)) {
    check();
    if (!refined.some(e => arcsCross(e.arc,edge.arc))) refined.push(edge);
  }
  return refined;
}


function deepGraph(edges, portals, check) {
  const rad = Math.PI / 180;
  const lat = portals[0].lat * rad, lng = portals[0].lng * rad;
  const sin = Math.sin(lat), cos = Math.cos(lat);
  const projected = portals.map((p) => {
    const a = p.lat * rad, d = p.lng * rad - lng, v = Math.cos(a) * Math.cos(d);
    const scale = sin * Math.sin(a) + cos * v;
    return [Math.cos(a) * Math.sin(d) / scale, (cos * Math.sin(a) - sin * v) / scale];
  });
  const xs = projected.map(([x]) => x), ys = projected.map(([, y]) => y);
  const cell = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-9) / 64;
  const pad = 1e-12, cells = new Map(), graph = [];
  let count = 0;
  for (const edge of edges.sort((a, b) => Number(b.live) - Number(a.live) || a.length - b.length || a.i - b.i || a.j - b.j)) {
    if ((count++ & 63) === 0) check();
    const [a, b] = projected[edge.i], [c, d] = projected[edge.j];
    const x0 = Math.floor((Math.min(a, c) - pad) / cell), x1 = Math.floor((Math.max(a, c) + pad) / cell);
    const y0 = Math.floor((Math.min(b, d) - pad) / cell), y1 = Math.floor((Math.max(b, d) + pad) / cell);
    const blocks = [], seen = new Set();
    let crossing = false;
    for (let x = x0; x <= x1 && !crossing; x++) for (let y = y0; y <= y1 && !crossing; y++) {
      if ((blocks.length & 255) === 255) check();
      const id = x + ',' + y;
      blocks.push(id);
      for (const other of cells.get(id) || []) {
        if (seen.has(other)) continue;
        seen.add(other);
        if (arcsCross(edge.arc, other.arc)) { crossing = true; break; }
      }
    }
    if (crossing) continue;
    graph.push(edge);
    for (const id of blocks) {
      if (!cells.has(id)) cells.set(id, []);
      cells.get(id).push(edge);
    }
  }
  return graph;
}

// На больших наборах не храним матрицу всех пар: строим граф по соседям,
// проверяем пересечения и периодически проверяем доступное время.
// Extend the boundary after all earlier throws; the original plan remains an option.
function appendExterior(best, refined, portals, data, stock, distance, rules, allowed, capacity, optionalCheck, preferOuterHull = false) {
    const edgeUse = new Map(), index = new Map(portals.map((p,i)=>[coordKey(p),i]));
    for (const f of best) f.points.forEach((p,k)=>{
      const u=index.get(coordKey(p)),v=index.get(coordKey(f.points[(k+1)%3])), id=key(u,v);
      const e=edgeUse.get(id)??{u,v,n:0};e.n++;edgeUse.set(id,e);
    });
    const real = refined.filter(e => edgeUse.has(e.id)||e.live);
    const boundary = [...new Set([...edgeUse.values()].filter(e=>e.n===1).flatMap(e=>[e.u,e.v]))];
    // Keep perimeter densification bounded in addition to the shared deadline.
    if (boundary.length > 200) return null;
    const hullEdges = new Set();
    if (preferOuterHull) {
    const nbs=portals.map(()=>new Set());
    for(const {i,j} of real){nbs[i].add(j);nbs[j].add(i);}
    const done=new Set(),hullNodes=new Set();
    const half=(nodes)=>{const h=[];for(const k of nodes){while(h.length>1&&side(portals[h.at(-2)],portals[h.at(-1)],portals[k])<=0)h.pop();h.push(k);}return h.slice(0,-1);};
    for(const anchor of boundary){
      if(done.has(anchor))continue; const q=[anchor];done.add(anchor);for(const n of q)for(const k of nbs[n])if(!done.has(k)){q.push(k);done.add(k);}
      const order=q.sort((i,j)=>portals[i].lng-portals[j].lng||portals[i].lat-portals[j].lat);const h=[...half(order),...half(order.slice().reverse())];
      h.forEach((k,i)=>{hullNodes.add(k);hullEdges.add(key(k,h[(i+1)%h.length]));});
    }
    for (const k of hullNodes) if(!boundary.includes(k))boundary.push(k);
    }
    if (boundary.length > 200) return null;
    const candidates = [];
    for (const [k,u] of boundary.entries()) {
      optionalCheck();
      for (const v of boundary.slice(k+1)) {
        const i=Math.min(u,v),j=Math.max(u,v),id=key(i,j),a=portals[i],b=portals[j],length=distance(i,j);
        if(edgeUse.has(id)||length>Math.max(capacity[i],capacity[j])||!allowed(a,b)||portals.some((p,n)=>n!==i&&n!==j&&Math.abs(side(a,b,p))<=EPS&&(p.lng-a.lng)*(p.lng-b.lng)+(p.lat-a.lat)*(p.lat-b.lat)<0))continue;
        const arc=greatArc(ll(a),ll(b)); if(real.some(e=>arcsCross(arc,e.arc)))continue;
        candidates.push({i,j,id,length,arc,live:false});
      }
    }
    const graph2 = real.slice();
    for (const e of candidates.sort((a,b)=>Number(hullEdges.has(b.id))-Number(hullEdges.has(a.id))||a.length-b.length)) {
      optionalCheck();
      if(!graph2.some(k=>arcsCross(e.arc,k.arc)))graph2.push(e);
    }
    const old = new Map(), earlier = [], oldFields = [];
    let lastStep = 0;
    for(const f of best) {
      oldFields.push({v:f.points,faction:rules.faction});
      f.sides.forEach((state,i)=>{
        const a=f.points[i], b=f.points[(i+1)%3], k=linkKey(a,b);
        if (!state.step || old.has(k))return;
        old.set(k,{step:state.step,origin:coordKey(state.dir?a:b)});
        earlier.push({a:state.dir?a:b,b:state.dir?b:a,faction:rules.faction});
        lastStep = Math.max(lastStep,state.step);
      });
    }
    const fixedEdges = new Set(real.map(e=>e.id));
    const input = {...data, links:[...(data.links??[]),...earlier], fields:[...(data.fields??[]),...oldFields]};
    const pool = graph2.map(e=>({...e,live:e.live||fixedEdges.has(e.id)}));
    const used = portals.map((p,i)=>Math.max(0,stock[i]-earlier.filter(e=>coordKey(e.b)===coordKey(p)).length));
    for (const style of [0]) {
      const ext = schedule(pool,portals,input,used,distance,style,rules,new Set(),optionalCheck);
      const append=ext.map(({points,sides})=>({points,sides:sides.map((s,i)=>{
        if (!s.live)return {...s,step:s.step+lastStep};
        const a=points[i], b=points[(i+1)%3], previous=old.get(linkKey(a,b));
        return previous ? {step:previous.step,dir:Number(previous.origin===coordKey(a))}:s;
      })}));
      const full = [...best,...append];
      if(append.length)return full;
    }
  return null;
}

export const AREA_DEADLINE = Symbol();

export function deepFields(portals, data, allowed, available, rules, existing, check, expanded = false, onExterior, onDeadline) {
  if (portals.length < 3) return [];
  const n = portals.length;
  const distances = new Map();
  function distance(i, j) {
    if (i === j) return 0;
    const k = Math.min(i, j) * n + Math.max(i, j);
    if (!distances.has(k)) {
      if (distances.size >= 100000) distances.clear();
      distances.set(k, meters(portals[i], portals[j]));
    }
    return distances.get(k);
  }
  const edges = [];
  let count = 0;
  for (const id of deepPairs(portals, data, check, expanded)) {
    if ((count++ & 63) === 0) check();
    const [i, j] = id.split('|').map(Number), a = portals[i], b = portals[j];
    const live = existing(a, b);
    if (!live && (!allowed(a, b) || portals.some((p, k) => k !== i && k !== j && Math.abs(side(a, b, p)) <= EPS
      && (p.lng - a.lng) * (p.lng - b.lng) + (p.lat - a.lat) * (p.lat - b.lat) < 0))) continue;
    edges.push({ i, j, id, live, length: distance(i, j), arc: greatArc(ll(a), ll(b)) });
  }
  const graph = deepGraph(edges, portals, check);
  check();
  const stock = portals.map(available);
  const baseline = schedule(graph, portals, data, stock, distance, 0, rules, new Set(), check);
  if (!expanded) return baseline;
  // A deadline during optional hole refinement must not discard a valid plan.
  let best = baseline;
  try {
    const capacity = portals.map(p => possibleLinkRangeM(p, rules.linkRangeBaseM));
    const drawn = new Set(baseline.flatMap(f => f.points.map((p,i) => linkKey(p,f.points[(i+1)%3]))));
    const mesh = graph.filter(e => e.live || drawn.has(linkKey(portals[e.i],portals[e.j])));
    const walk = (fields) => {
      const byStep = new Map();
      for (const { points, sides } of fields) sides.forEach((side, i) => {
        if (side.step) byStep.set(side.step, points[side.dir ? i : (i + 1) % 3]);
      });
      const order = [...byStep].sort(([a],[b]) => a-b).map(([, p]) => p);
      return order.slice(1).reduce((n,p,i) => n + meters(order[i],p), 0);
    };
    let exteriorMesh = mesh;
    const refined = refineFaces(mesh, portals, allowed, existing, distance, check, capacity);
    if (refined.length > mesh.length) {
      // Field identities can change when a diagonal changes which triangle is
      // closed by a throw. Preserve all covered portals, not the old triangles.
      const before = new Set(baseline.flatMap(f => f.points.map(coordKey)));
      const filled = schedule(refined, portals, data, stock, distance, 0, rules, new Set(), check);
      const after = new Set(filled.flatMap(f => f.points.map(coordKey)));
      if (filled.length > baseline.length && [...before].every(k => after.has(k))) {
        best = filled;
        exteriorMesh = refined;
        // A second order may close a smaller triangle before a larger competing
        // one. Retain it only if it preserves every prior field and costs no extra
        // walking between throw points. Keep the first fill if the budget expires.
        const extra = schedule(refined, portals, data, stock, distance, 2, rules, new Set(), check);
        const ids = new Set(extra.map(f => fieldId(f.points)));
        if (extra.length > filled.length && filled.every(f => ids.has(fieldId(f.points))) && walk(extra) <= walk(filled)) best = extra;
      }
    }
    if (onExterior) {
      const outer = appendExterior(best, exteriorMesh, portals, data, stock, distance, rules, allowed, capacity, check);

      if (outer) onExterior(outer);
      // A perimeter-first trial can close wider external wedges before a
      // shorter competing diagonal is selected. Shares the existing budget.
      const hull = appendExterior(best, exteriorMesh, portals, data, stock, distance, rules, allowed, capacity, check, true);
      if (hull && (!outer || hull.length > outer.length)) {

        const covered = new Set(hull.flatMap(f => f.points.map(coordKey)));
        if (!outer || (outer.every(f => f.points.every(p => covered.has(coordKey(p)))) &&
            walk(hull) <= walk(outer) * 1.05)) onExterior(hull);
      }
    }
    return best;
  } catch (error) {
    if (error !== AREA_DEADLINE || !onDeadline) throw error;
    onDeadline();
    return best;
  }
}
