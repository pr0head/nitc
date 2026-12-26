// Own portal keys (/v1/intel/me/keys): the whole set, every page, replaced
// wholesale on each reload. "No key for this portal" is only certain once all
// pages are in (`ready`). Personal data: kept in memory only, never stored.
//
// Reloaded at start, every few minutes while the tab is visible, and on demand
// (inventory window). Each page is one request from the shared budget, so the
// walk is capped, and starts only if as many pages as the last time fit.
//
// A link noticed since the last whole load may have taken a key: left() counts it
// off until a load begun after it is in.
import { getKeys } from '../api/intel.js';
import { bus } from './bus.js';
import { planPause } from '../api/budget.js';
import { preflightCooldown } from '../api/retry-after.js';

const MAX_PAGES = 40; // 40 × 128 = 5120 portals with keys
const REFRESH_MS = 5 * 60 * 1000;
const PROGRESS_MS = 2 * 60 * 1000; // between the loads for the links thrown

let byId = new Map(); // portal id → { id, name, lat, lng, qty, free, inCaps }
let state = 'idle';   // idle | loading | ready | partial | error
let loadedAt = 0;
let running = null;
let pages = 1;        // of the last load
let full = null;      // the last whole load: {at, n, index}
let failed = null;    // {why, until}: the last load has not come whole, and when it can be asked for again
let revision = 0;
const noticed = new Map(); // link → {ids: the portals a key may be gone of, at: revision}
let progressRefresh = false;
let progressTimer = null;
let progressAt = -Infinity;
let asked = false, askGap = 0, askTimer = null; // see ask()
const askAgain = () => keys.ask({ gap: askGap });

// Coalesce one batch of progress, a load in two minutes at most. Never join a walk
// that already started: its first pages may predate the change, even if it
// finishes later.
function queueProgressRefresh() {
  if (!progressRefresh || running || progressTimer != null) return;
  progressTimer = setTimeout(() => {
    progressTimer = null;
    if (running) return; // the current walk schedules again when it settles
    if (!planPause.canStart(pages)) { queueProgressRefresh(); return; }
    progressAt = Date.now();
    keys.reload();
  }, Math.max(100, planPause.remaining(pages), progressAt + PROGRESS_MS - Date.now()));
}

const pauseNow = () => ({ why: planPause.why(pages), until: Date.now() + planPause.remaining(pages) });
const num = (v) => (typeof v === 'number' ? v : Number(v)) || 0;

async function walk() {
  const next = new Map();
  const visited = new Set();
  let cursor = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    pages = page + 1;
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
  get failed() { return failed; },
  // The last whole load, if it is not older: {at, from: when it began, n: its number, sure: no link has been
  // noticed since, free(id), caps(id), left(id): both without the keys such links may have taken}
  stock(maxAge) {
    if (!full || Date.now() - full.at >= maxAge) return null;
    const { at, from, n, index } = full, spent = new Map();
    for (const { ids } of noticed.values()) for (const id of ids) spent.set(id, (spent.get(id) || 0) + 1);
    const free = (id) => index.get(id)?.free ?? 0, caps = (id) => index.get(id)?.inCaps ?? 0;
    return { at, from, n, sure: !noticed.size, free, caps, left: (id) => Math.max(0, free(id) + caps(id) - (spent.get(id) || 0)) };
  },
  // how long until a load may start
  wait: () => planPause.remaining(pages),
  // links seen thrown: [[link, the portals whose key it may have taken], …]
  notice(links) {
    const news = links.map(([id, ids]) => [id, ids.filter((p) => p != null)]).filter(([, ids]) => ids.length);
    if (!news.length) return;
    revision += 1;
    for (const [id, ids] of news) noticed.set(id, { ids: [...new Set(ids)], at: revision });
    progressRefresh = true;
    queueProgressRefresh();
  },
  // they were not thrown after all
  unnotice(ids) { for (const id of ids) noticed.delete(id); },
  // The player says there are new ones: a load begun after this word, as soon as there is
  // room for it among the requests. gap: so long after the last one, ms, if that came whole and
  // no link has been noticed since: a throw is looked at at once
  ask({ gap = 0 } = {}) {
    askGap = asked ? Math.min(askGap, gap) : gap;
    asked = true;
    clearTimeout(askTimer);
    if (running) return;
    const wait = planPause.remaining(pages), rest = full && !failed && !noticed.size ? Math.min(askGap, full.at + askGap - Date.now()) : 0;
    if (wait > Math.max(rest, 0)) { failed = pauseNow(); askTimer = setTimeout(askAgain, wait); }
    else if (rest > 0) askTimer = setTimeout(askAgain, rest);
    else keys.reload();
  },
  get(id) { return byId.get(id) || null; },
  qty(id) { return byId.get(id)?.qty || 0; },
  get size() { return byId.size; },
  list() { return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')); },
  // One walk at a time; refresh keeps showing the last set until new pages arrive.
  reload({ maxAge = 0 } = {}) {
    if (loadedAt && Date.now() - loadedAt < maxAge) return Promise.resolve();
    if (running) return running;
    if (!planPause.canStart(pages)) return Promise.resolve();
    const startedRevision = revision, from = Date.now();
    progressRefresh = asked = false; failed = null;
    if (progressTimer != null) clearTimeout(progressTimer);
    progressTimer = null;
    if (!loadedAt) state = 'loading';
    running = walk().then((result) => {
      failed = result?.complete ? null : pauseNow();
      if (!result) { if (!loadedAt) state = 'idle'; return; }
      byId = result.index; state = result.complete ? 'ready' : 'partial'; loadedAt = Date.now();
      if (result.complete) {
        full = { at: loadedAt, from, n: (full?.n ?? 0) + 1, index: byId };
        for (const [id, { at }] of noticed) if (at <= startedRevision) noticed.delete(id);
      }
    }).catch((error) => {
      preflightCooldown.note(error);
      failed = pauseNow();
      if (!loadedAt) state = 'error';
    }).finally(() => {
      running = null;
      if (asked) askAgain(); else queueProgressRefresh();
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
