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

function schedule(edges, portals, data, stock, distance, style, rules, required, checkpoint) {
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
          style === 1 ? [now.size, -closing.length, stockPenalty, walk, e.length]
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
export function deepFields(portals, data, allowed, available, rules, existing, check, expanded = false) {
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
  return schedule(graph, portals, data, portals.map(available), distance, 0, rules, new Set(), check);
}
