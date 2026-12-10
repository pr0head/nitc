import { areaCovered } from './area-session.js';

const DETAIL_ZOOM = 15;
const FRESH_MS = 20_000;
// Один запрос в обычном случае. Плотная область не должна занять очередь карты и COMM.
const MAX_DETAIL_REQUESTS = 7;
const MAX_SPLIT_DEPTH = 3;

function boundsOf(ring) {
  const builder = (n, p) => ({
    w: Math.min(n.w, p.lng), e: Math.max(n.e, p.lng),
    s: Math.min(n.s, p.lat), n: Math.max(n.n, p.lat),
  });
  return ring.reduce(builder, { w: Infinity, e: -Infinity, s: Infinity, n: -Infinity });
}

function fullLod(data) {
  return !data?.portalsOmitted && data?.lod?.has_portals === true && data.lod.min_link_length_m === 0;
}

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

function mergeTiles(tiles, bbox, observedAt) {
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

export function isCompleteAreaSnapshot(ring, data) {
  return fullLod(data) && areaCovered(ring, data);
}

export function createAreaSnapshotLoader({ readViewport, fetchDetail, cooldown, now = Date.now }) {
  let detailed = null, incompleteAt = -Infinity;
  function bestSnapshot(ring, freshOnly, previous = null) {
    const viewport = readViewport();
    const time = now();
    let best = null;
    for (const candidate of [previous, viewport, detailed]) {
      if (!candidate || (freshOnly && (candidate.at <= incompleteAt || time - candidate.at >= FRESH_MS)) ||
          !isCompleteAreaSnapshot(ring, candidate.data)) continue;
      if (!best || candidate.at > best.at) best = candidate;
    }
    return best?.data ?? null;
  }

  const peek = (ring) => bestSnapshot(ring, true);
  const latest = (ring, previous) => bestSnapshot(ring, false, previous && { data: previous, at: previous.observedAt });

  async function fetchArea(bbox, at, signal) {
    const tiles = [];
    let requests = 0;
    async function read(box, depth) {
      if (signal?.aborted) return 'cancelled';
      const wait = cooldown.remaining();
      if (wait > 0) return { status: 'rate', wait };
      if (requests >= MAX_DETAIL_REQUESTS || (depth && now() - at >= FRESH_MS)) return 'incomplete';
      requests++;
      const data = await fetchDetail(box, DETAIL_ZOOM, signal);
      if (signal?.aborted) return 'cancelled';
      if (data == null) return 'failed';
      if (!fullLod(data) || !bboxCovered(box, data)) return 'incomplete';
      if (!isTruncated(data)) {
        if (depth && now() - at >= FRESH_MS) return 'incomplete';
        tiles.push(data);
        return 'ready';
      }
      const children = depth < MAX_SPLIT_DEPTH ? splitBounds(box) : [];
      if (children.length !== 2 || requests + children.length > MAX_DETAIL_REQUESTS) return 'incomplete';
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

  async function load(ring, { refresh = false, signal } = {}) {
    if (signal?.aborted) return { status: 'cancelled' };
    if (!refresh) {
      const current = peek(ring);
      if (current) return { status: 'ready', data: current };
    }
    const wait = cooldown.remaining();
    if (wait > 0) return { status: 'rate', wait };
    const bbox = boundsOf(ring);
    const at = now();
    try {
      const result = await fetchArea(bbox, at, signal);
      if (signal?.aborted) return { status: 'cancelled' };
      if (result.status === 'incomplete') incompleteAt = Math.max(incompleteAt, at);
      if (result.status !== 'ready') return result;
      const { data } = result;
      if (!detailed || detailed.at <= at) detailed = { data, at };
      return { status: 'ready', data: peek(ring) ?? data };
    } catch (e) {
      if (signal?.aborted || e?.name === 'AbortError') return { status: 'cancelled' };
      cooldown.note(e);
      if (cooldown.remaining() > 0) return { status: 'rate', wait: cooldown.remaining() };
      return { status: 'failed' };
    }
  }

  return { peek, latest, load };
}

export function createRouteSnapshot() {
  let activeId = null, complete = null;
  return (id, area, data) => {
    if (activeId !== id || !area) {
      activeId = id;
      complete = null;
    }
    if (area && isCompleteAreaSnapshot(area.ring, data) &&
        (!complete || (data.observedAt ?? 0) >= (complete.observedAt ?? 0))) {
      complete = data;
    }
    return complete ?? data;
  };
}
