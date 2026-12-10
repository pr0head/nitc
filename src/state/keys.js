// Own portal keys (/v1/intel/me/keys): the whole set, every page, replaced
// wholesale on each reload. "No key for this portal" is only certain once all
// pages are in (`ready`). Personal data: kept in memory only, never stored.
//
// Reloaded at start, every few minutes while the tab is visible, and on demand
// (inventory window). Each page is one request from the shared budget, so the
// walk is capped.
import { getKeys } from '../api/intel.js';
import { bus } from './bus.js';
import { preflightCooldown } from '../api/retry-after.js';

const MAX_PAGES = 40; // 40 × 128 = 5120 portals with keys
const REFRESH_MS = 5 * 60 * 1000;

let byId = new Map(); // portal id → { id, name, lat, lng, qty, free, inCaps }
let state = 'idle';   // idle | loading | ready | partial | error
let loadedAt = 0;
let running = null;
let revision = 0;
const stale = new Map(); // portal ID → revision when progress was observed
let progressRefresh = false;
let progressTimer = null;

// Coalesce one batch of progress. Never join a walk that already started:
// its first pages may predate the change, even if it finishes later.
function queueProgressRefresh() {
  if (!progressRefresh || running || progressTimer != null) return;
  progressTimer = setTimeout(() => {
    progressTimer = null;
    if (running) return; // the current walk schedules again when it settles
    if (!preflightCooldown.canStart()) { queueProgressRefresh(); return; }
    keys.reload();
  }, Math.max(100, preflightCooldown.remaining()));
}

const num = (v) => (typeof v === 'number' ? v : Number(v)) || 0;

async function walk() {
  const next = new Map();
  const visited = new Set();
  let cursor = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    if (!preflightCooldown.canStart() || visited.has(cursor))
      return page ? { index: next, complete: false } : null;
    visited.add(cursor);
    let r;
    try {
      r = await getKeys(cursor);
      if (!Array.isArray(r?.items)) throw new Error('incomplete_inventory');
    } catch (error) {
      preflightCooldown.note(error);
      if (page) return { index: next, complete: false };
      throw error;
    }
    for (const k of r.items) {
      next.set(k.portal_id, {
        id: k.portal_id, name: k.name || '',
        lat: num(k.position?.latitude), lng: num(k.position?.longitude),
        qty: num(k.quantity), free: num(k.available_quantity), inCaps: num(k.contained_quantity),
      });
    }
    cursor = r?.next_cursor || '';
    if (!cursor) return { index: next, complete: true };
  }
  return { index: next, complete: false };
}

export const keys = {
  get state() { return state; },
  get ready() { return state === 'ready'; },
  get loadedAt() { return loadedAt; },
  snapshot(maxAge) {
    if (!loadedAt || Date.now() - loadedAt >= maxAge) return null;
    const index = byId, at = loadedAt, complete = state === 'ready';
    return { at, complete, free: (id) => index.get(id)?.free ?? (complete ? 0 : null) };
  },
  routeSnapshot(maxAge) {
    const snapshot = keys.snapshot(maxAge);
    if (!snapshot) return null;
    const pending = new Set(stale.keys());
    return { ...snapshot, stale: (id) => pending.has(id),
      free: (id) => pending.has(id) ? null : snapshot.free(id) };
  },
  invalidateRouteCounts(ids) {
    const portals = [...new Set(ids)].filter((id) => id != null);
    if (!portals.length) return;
    revision += 1;
    for (const id of portals) stale.set(id, revision);
    progressRefresh = true;
    queueProgressRefresh();
  },
  get(id) { return byId.get(id) || null; },
  qty(id) { return byId.get(id)?.qty || 0; },
  get size() { return byId.size; },
  list() { return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')); },
  // One walk at a time; refresh keeps showing the last set until new pages arrive.
  reload({ maxAge = 0 } = {}) {
    if (loadedAt && Date.now() - loadedAt < maxAge) return Promise.resolve();
    if (running) return running;
    if (!preflightCooldown.canStart()) return Promise.resolve();
    const startedRevision = revision;
    progressRefresh = false;
    if (progressTimer != null) clearTimeout(progressTimer);
    progressTimer = null;
    if (!loadedAt) state = 'loading';
    running = walk().then((result) => {
      if (!result) { if (!loadedAt) state = 'idle'; return; }
      byId = result.index; state = result.complete ? 'ready' : 'partial'; loadedAt = Date.now();
      if (result.complete) {
        for (const [id, changed] of stale) if (changed <= startedRevision) stale.delete(id);
      }
    }).catch((error) => {
      preflightCooldown.note(error);
      if (!loadedAt) state = 'error';
    }).finally(() => {
      running = null;
      queueProgressRefresh();
      bus.emit('keysChanged');
    });
    bus.emit('keysChanged');
    return running;
  },
  start() {
    keys.reload();
    setInterval(() => { if (!document.hidden) keys.reload(); }, REFRESH_MS);
  },
};
