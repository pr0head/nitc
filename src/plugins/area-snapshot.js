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

function complete(ring, data) {
  return areaCovered(ring, data) && data.lod?.has_portals === true && data.lod.min_link_length_m === 0;
}

export function createAreaSnapshotLoader({ readViewport, fetchDetail, account, cooldown, now = Date.now }) {
  let detailed = null, owner = account(), incompleteAt = -Infinity;
  function syncAccount() {
    const current = account();
    if (owner !== current) { owner = current; detailed = null; incompleteAt = -Infinity; }
    return current;
  }
  function peek(ring) {
    if (!syncAccount()) return null;
    const displayed = readViewport();
    const viewport = displayed?.at > incompleteAt ? displayed : null;
    const time = now();
    let best = null;
    for (const candidate of [viewport, detailed]) {
      if (!candidate || time - candidate.at >= FRESH_MS || !complete(ring, candidate.data)) continue;
      if (!best || candidate.at > best.at) best = candidate;
    }
    return best?.data ?? null;
  }

  async function load(ring, { refresh = false, signal } = {}) {
    const token = syncAccount();
    if (!token || signal?.aborted) return { status: 'cancelled' };
    if (!refresh) {
      const current = peek(ring);
      if (current) return { status: 'ready', data: current };
    }
    const wait = cooldown.remaining();
    if (wait > 0) return { status: 'rate', wait };
    const bbox = boundsOf(ring);
    const at = now();
    const cancelled = () => signal?.aborted || account() !== token;
    try {
      const response = await fetchDetail(bbox, DETAIL_ZOOM, signal);
      if (cancelled()) return { status: 'cancelled' };
      const data = response ? { ...response, bbox, observedAt: at } : null;
      if (!complete(ring, data)) {
        incompleteAt = Math.max(incompleteAt, at);
        if (detailed?.at <= at) detailed = null;
        return { status: 'incomplete' };
      }
      if (!detailed || detailed.at <= at) detailed = { data, at };
      return { status: 'ready', data: peek(ring) ?? data };
    } catch (e) {
      if (cancelled() || e?.name === 'AbortError') return { status: 'cancelled' };
      cooldown.note(e);
      if (cooldown.remaining() > 0) return { status: 'rate', wait: cooldown.remaining() };
      return { status: 'failed' };
    }
  }

  return { peek, load };
}
