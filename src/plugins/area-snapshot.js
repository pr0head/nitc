const DETAIL_ZOOM = 15;
const LINKS_ZOOM = 13; // every link is here, but no portals
const FRESH_MS = 20_000;
// Один запрос в обычном случае. Плотная область не должна занять очередь карты и COMM.
const MAX_DETAIL_REQUESTS = 7;
const MAX_SPLIT_DEPTH = 3;
const MAX_LINK_REQUESTS = 3;

function boundsOf(ring) {
  const builder = (n, p) => ({
    w: Math.min(n.w, p.lng), e: Math.max(n.e, p.lng),
    s: Math.min(n.s, p.lat), n: Math.max(n.n, p.lat),
  });
  return ring.reduce(builder, { w: Infinity, e: -Infinity, s: Infinity, n: -Infinity });
}

// margin: доля стороны, на которую область шире контура с каждой стороны
function widened({ w, s, e, n }, margin) {
  const x = (e - w) * margin, y = (n - s) * margin;
  return { w: w - x, e: e + x, s: s - y, n: n + y };
}

function fullLod(data) {
  return !data?.portalsOmitted && data?.lod?.has_portals === true && data.lod.min_link_length_m === 0;
}

const allLinks = (data) => data?.lod?.min_link_length_m === 0;

function splitBounds({ w, s, e, n }) {
  const horizontal = (e - w) * Math.cos((s + n) * Math.PI / 360) >= n - s;
  if (horizontal) {
    const mid = (w + e) / 2;
    return w < mid && mid < e ? [{ w, s, e: mid, n }, { w: mid, s, e, n }] : [];
  }
  const mid = (s + n) / 2;
  return s < mid && mid < n ? [{ w, s, e, n: mid }, { w, s: mid, e, n }] : [];
}

function bboxCovered(box, data) {
  const b = data.bbox;
  return b && b.w <= box.w && b.s <= box.s && b.e >= box.e && b.n >= box.n;
}

function isTruncated(data) {
  return ['portals', 'links', 'fields'].some((key) => data.truncated?.[key]);
}

export function mergeTiles(tiles, bbox, observedAt) {
  const portals = new Map(), links = new Map(), fields = new Map(), corners = new Map();
  for (const tile of tiles) {
    for (const p of tile.portals) portals.set(p.id, p);
    for (const l of tile.links) links.set(l.id, l);
    for (const f of tile.fields) fields.set(f.id, f);
    for (const c of tile.corners ?? []) corners.set(c.id, c);
  }
  return {
    ...tiles[0], bbox, observedAt, truncated: {}, portalsOmitted: false,
    portals: [...portals.values()], links: [...links.values()], fields: [...fields.values()],
    corners: [...corners.values()].filter((p) => !portals.has(p.id)),
  };
}

// Не считаем область загруженной, если API проредил или обрезал данные: иначе при расчёте
// можно пропустить мешающий линк или накрывающее поле
export function areaCovered(ring, data) {
  const b = data?.bbox;
  return !!b && ring.every((p) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e)
    && !data.portalsOmitted && data.lod?.has_portals !== false && !data.lod?.min_link_length_m && !isTruncated(data);
}

export function isCompleteAreaSnapshot(ring, data) {
  return fullLod(data) && areaCovered(ring, data);
}

export function createAreaSnapshotLoader({ readViewport, fetchDetail, cooldown, now = Date.now }) {
  let detailed = null, incompleteAt = -Infinity;
  // загруженное не раньше maxAge, если оно накрывает контур
  function peek(ring, maxAge = FRESH_MS) {
    const viewport = readViewport();
    const time = now();
    let best = null;
    for (const candidate of [viewport, detailed]) {
      if (!candidate || candidate.at <= incompleteAt || time - candidate.at >= maxAge || !isCompleteAreaSnapshot(ring, candidate.data)) continue;
      if (!best || candidate.at > best.at) best = candidate;
    }
    return best?.data ?? null;
  }

  // Пауза: по лимиту запросов или после сбоя (why: 'server' | 'network').
  function paused() {
    const wait = cooldown.remaining(), why = cooldown.why();
    return !wait ? null : why === 'limit' ? { status: 'rate', wait } : { status: 'failed', wait, why };
  }

  // links: только линки, без порталов
  async function fetchArea(bbox, at, { signal, maxAge = FRESH_MS, allowance = { left: Infinity }, links = false }) {
    const tiles = [], most = links ? MAX_LINK_REQUESTS : MAX_DETAIL_REQUESTS, whole = links ? allLinks : fullLod;
    let requests = 0;
    async function read(box, depth) {
      if (signal?.aborted) return 'cancelled';
      const pause = paused();
      if (pause) return pause;
      if (requests >= most || allowance.left <= 0 || (depth && now() - at >= maxAge)) return 'incomplete';
      requests++; allowance.left--;
      const data = await fetchDetail(box, links ? LINKS_ZOOM : DETAIL_ZOOM, signal);
      if (signal?.aborted) return 'cancelled';
      if (data == null) return 'failed';
      if (!whole(data) || !bboxCovered(box, data)) return 'incomplete';
      if (!isTruncated(data)) {
        if (depth && now() - at >= maxAge) return 'incomplete';
        tiles.push(data);
        return 'ready';
      }
      const children = depth < MAX_SPLIT_DEPTH ? splitBounds(box) : [];
      if (children.length !== 2 || requests + children.length > most || children.length > allowance.left) return 'incomplete';
      for (const child of children) {
        const outcome = await read(child, depth + 1);
        if (outcome !== 'ready') return outcome;
      }
      return 'ready';
    }
    const result = await read(bbox, 0);
    if (typeof result === 'object') return result;
    if (result !== 'ready') return { status: result };
    // Не используем обрезанные родительские ответы, даже если в них есть полезные объекты.
    if (tiles.length === 1) return { status: 'ready', data: tiles[0] };
    if (tiles.some((tile) => tile.schema !== tiles[0].schema)) return { status: 'incomplete' };
    return { status: 'ready', data: mergeTiles(tiles, bbox, at) };
  }

  // maxAge: загруженное не раньше ещё годится; margin: насколько шире загрузить, чтобы сдвиг
  // точки контура обошёлся без запроса; allowance: {left}, сколько запросов ещё можно на всё
  async function load(ring, { refresh = false, signal, maxAge, margin = 0, allowance } = {}) {
    if (signal?.aborted) return { status: 'cancelled' };
    if (!refresh) {
      const current = peek(ring, maxAge);
      if (current) return { status: 'ready', data: current };
    }
    const pause = paused();
    if (pause) return pause;
    const bbox = widened(boundsOf(ring), margin);
    const at = now();
    try {
      const result = await fetchArea(bbox, at, { signal, maxAge, allowance });
      if (signal?.aborted) return { status: 'cancelled' };
      if (result.status === 'incomplete') incompleteAt = Math.max(incompleteAt, at);
      if (result.status !== 'ready') return result;
      const { data } = result;
      if (!detailed || detailed.at <= at) detailed = { data, at };
      return { status: 'ready', data: peek(ring, maxAge) ?? data };
    } catch (e) {
      return failed(e, signal);
    }
  }
  function failed(e, signal) {
    if (signal?.aborted || e?.name === 'AbortError') return { status: 'cancelled' };
    cooldown.note(e);
    return paused() ?? { status: 'failed' };
  }

  // Все линки между точками, что далеко друг от друга, до трёх запросов. Порталов и полноты
  // области в ответе нет
  async function links(points, { signal, allowance } = {}) {
    const pause = paused();
    if (pause) return pause;
    try { return await fetchArea(boundsOf(points), now(), { signal, allowance, maxAge: Infinity, links: true }); } catch (e) { return failed(e, signal); }
  }

  return { peek, load, links };
}
