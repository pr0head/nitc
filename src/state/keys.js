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
  get(id) { return byId.get(id) || null; },
  qty(id) { return byId.get(id)?.qty || 0; },
  get size() { return byId.size; },
  list() { return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')); },
  // One walk at a time; refresh keeps showing the last set until new pages arrive.
  reload({ maxAge = 0 } = {}) {
    if (loadedAt && Date.now() - loadedAt < maxAge) return Promise.resolve();
    if (running) return running;
    if (!preflightCooldown.canStart()) return Promise.resolve();
    if (!loadedAt) state = 'loading';
    bus.emit('keysChanged');
    running = walk().then((result) => {
      if (!result) { if (!loadedAt) state = 'idle'; return; }
      byId = result.index; state = result.complete ? 'ready' : 'partial'; loadedAt = Date.now();
    }).catch((error) => {
      preflightCooldown.note(error);
      if (!loadedAt) state = 'error';
    }).finally(() => {
      running = null;
      bus.emit('keysChanged');
    });
    return running;
  },
  start() {
    keys.reload();
    setInterval(() => { if (!document.hidden) keys.reload(); }, REFRESH_MS);
  },
};
