import { areaCovered } from './area-session.js';

const DETAIL_ZOOM = 15;
const FRESH_MS = 20_000;

function boundsOf(ring) {
  const builder = (n, p) => ({
    w: Math.min(n.w, p.lng), e: Math.max(n.e, p.lng),
    s: Math.min(n.s, p.lat), n: Math.max(n.n, p.lat),
  });
  return ring.reduce(builder, { w: Infinity, e: -Infinity, s: Infinity, n: -Infinity });
}

export function isCompleteAreaSnapshot(ring, data) {
  return areaCovered(ring, data) && data.lod?.has_portals === true && data.lod.min_link_length_m === 0;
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
      const data = await fetchDetail(bbox, DETAIL_ZOOM, signal);
      if (signal?.aborted) return { status: 'cancelled' };
      if (data == null) return { status: 'failed' };
      if (!isCompleteAreaSnapshot(ring, data)) {
        incompleteAt = Math.max(incompleteAt, at);
        return { status: 'incomplete' };
      }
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
