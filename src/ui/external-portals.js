// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
// Compare complete small visible areas, not a census or proof of deletion.
import { MAP } from '../config.js';
import { validReferencePhotoUrl } from './reference-photo.js';

const ENDPOINT = 'https://lanched.ru/PortalGet/getPortals.php';
export const MIN_EXTERNAL_ZOOM = MAP.minPortalZoom;
export const EXTERNAL_SNAPSHOT_TTL = 60_000;
const LIMIT_DEG = 0.012;
const NEAR_METRES = 20;
const MAX_MARKERS = 100;
const VALID_GUID = /^[a-f0-9]{32}\.\d{1,3}$/i;

const names = (name) => typeof name === 'string'
  ? name.trim().replace(/\s+/g, ' ').toLowerCase().replace(/ё/g, 'е') : '';
const point = (p) => Number.isFinite(p?.lat) && Math.abs(p.lat) <= 90 &&
  Number.isFinite(p?.lng) && Math.abs(p.lng) <= 180;
const inView = (p, b) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e;
const sameBox = (a, b) => !!a && !!b && ['s', 'w', 'n', 'e'].every((k) => a[k] === b[k]);

function boxSpan(box) {
  return box && point({ lat: box.s, lng: box.w }) && point({ lat: box.n, lng: box.e }) &&
    box.e > box.w && box.n > box.s ? Math.max(box.e - box.w, box.n - box.s) : NaN;
}

export function validExternalBox(box) {
  return boxSpan(box) <= LIMIT_DEG;
}

const inside = (a, b) => !!a && !!b && a.w >= b.w && a.e <= b.e && a.s >= b.s && a.n <= b.n;
const fresh = (at, now) => Number.isFinite(at) && now >= at && now - at < EXTERNAL_SNAPSHOT_TTL;

export function externalViewportReady(box, state, snapshot, now = Date.now()) {
  return Number.isFinite(boxSpan(box)) && state === 'ready' &&
    sameBox(snapshot?.bbox, box) && fresh(snapshot.observedAt, now) && snapshot.hasPortalList === true &&
    typeof snapshot.lod?.has_portals === 'boolean' && Array.isArray(snapshot.portals) && snapshot.portals.every(point);
}

export function completeExternalSnapshot(box, snapshot, now = Date.now()) {
  return validExternalBox(box) && inside(box, snapshot?.bbox) && fresh(snapshot.observedAt, now) &&
    snapshot.hasPortalList === true && !snapshot.portalsOmitted && snapshot.lod?.has_portals === true &&
    !snapshot.truncated?.portals && Array.isArray(snapshot.portals) && snapshot.portals.every(point);
}

// Cover modest viewports in at most three preplanned boxes. For a wide view
// use only a bounded centre area, not a sweep of the surrounding catalogue.
// Never subdivide a box after a truncated/overflow response.
export function externalBoxes(view) {
  if (!Number.isFinite(boxSpan(view))) return [];
  if (validExternalBox(view)) return [view];
  const width = view.e - view.w, height = view.n - view.s;
  const side = LIMIT_DEG - 1e-8;
  const cols = Math.ceil(width / side), rows = Math.ceil(height / side);
  if (cols * rows > 3) {
    const halfW = Math.min(width, side) / 2, halfH = Math.min(height, side) / 2;
    const c = (view.w + view.e) / 2, l = (view.s + view.n) / 2;
    const central = { w: Math.max(view.w, c - halfW), s: Math.max(view.s, l - halfH),
      e: Math.min(view.e, c + halfW), n: Math.min(view.n, l + halfH) };
    return validExternalBox(central) ? [central] : [];
  }
  const boxes = [];
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    boxes.push({ w: view.w + x * width / cols, s: view.s + y * height / rows,
      e: x === cols - 1 ? view.e : view.w + (x + 1) * width / cols,
      n: y === rows - 1 ? view.n : view.s + (y + 1) * height / rows });
  }
  return boxes.every(validExternalBox) ? boxes : [];
}

export const overlaps = (a, b) => a.w < b.e && a.e > b.w && a.s < b.n && a.n > b.s;

// Detect coverage by the union, including views wholly inside a prior pan.
export function coveredExternalBox(box, entries) {
  const boxes = entries.map((e) => e.box).filter((b) => overlaps(box, b));
  if (boxes.some((b) => inside(box, b))) return true;
  if (!boxes.length) return false;
  const edges = (lo, hi) => [...new Set([box[lo], box[hi], ...boxes.flatMap((b) =>
    [Math.max(box[lo], b[lo]), Math.min(box[hi], b[hi])])])].sort((a,b) => a - b);
  const x = edges('w','e'), y = edges('s','n');
  for (let i=1;i<x.length;i++) for (let j=1;j<y.length;j++) {
    const cell = { w:x[i-1], e:x[i], s:y[j-1], n:y[j] };
    if (!boxes.some((b) => inside(cell, b))) return false;
  }
  return true;
}

export async function fetchExternalPortals(box, { fetcher = fetch, signal, photoOnly = false } = {}) {
  if (!validExternalBox(box)) throw new Error('Invalid compare viewport');
  const params = new URLSearchParams({
    swlat: box.s.toFixed(8), swlng: box.w.toFixed(8), nelat: box.n.toFixed(8), nelng: box.e.toFixed(8),
    offset: '0',
  });
  // The documented telegram variant includes image metadata but at most
  // 50 rows. Do not fetch any image or paginate a truncated response.
  if (photoOnly) params.set('telegram','1');
  const response = await fetcher(ENDPOINT + '?' + params, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal,
  });
  if (!response.ok) {
    const error = new Error('External portal search failed');
    error.retryAfterMs = retryMs(response);
    throw error;
  }
  const data = await response.json();
  if (!Array.isArray(data?.portalData) || !Number.isInteger(data.nextOffset) ||
      data.portalData.length > (photoOnly ? 50 : 1000)) throw new Error('Invalid external portal response');
  if (data.nextOffset !== -1) return { status: 'overflow' };
  const rows = new Map();
  for (const p of data.portalData) {
    if (!point(p) || typeof p.guid !== 'string' || !VALID_GUID.test(p.guid) ||
        typeof p.name !== 'string' || p.name.length > 512) throw new Error('Invalid external portal');
    const guid = p.guid.toLowerCase();
    const previous = rows.get(guid), hasPhoto = !photoOnly || validReferencePhotoUrl(p.image);
    if (previous && (previous.lat !== p.lat || previous.lng !== p.lng || previous.name !== p.name ||
        previous.hasPhoto !== hasPhoto)) throw new Error('Conflicting external portal record');
    rows.set(guid, { guid, name: p.name, lat: p.lat, lng: p.lng, hasPhoto });
  }
  const visible = [...rows.values()].filter((p) => inView(p,box));
  // Keep the ambiguity guard even if a nearby record lacks a photo.
  const selected = photoOnly ? visible.filter((p) => p.hasPhoto &&
    !visible.some((n) => n !== p && nearby(n,p))) : visible;
  return { status: 'ready', rows: selected.map(({hasPhoto,...row}) => row) };
}

function nearby(a, b) {
  if (+a.lat.toFixed(6) === +b.lat.toFixed(6) && +a.lng.toFixed(6) === +b.lng.toFixed(6)) return true;
  if (Math.abs(a.lat - b.lat) > 0.0002) return false;
  const dx = (a.lng - b.lng) * Math.cos((a.lat + b.lat) * Math.PI / 360);
  return Math.hypot(a.lat - b.lat, dx) * 111_195 <= NEAR_METRES;
}

// A portal just inside the checked area may match a native portal just
// outside it. Require the complete native response to cover its 20 m margin.
function marginCovered(p, box) {
  const lat = NEAR_METRES / 111_195;
  const lng = lat / Math.cos(Math.min(90, Math.abs(p.lat) + lat) * Math.PI / 180);
  return !!box && p.lat - lat > box.s && p.lat + lat < box.n &&
    p.lng - lng > box.w && p.lng + lng < box.e;
}

export function missingFromNetgress(rows, portals, box, nativeCoverage = box) {
  const local = portals.filter(point);
  const localNames = new Set(local.map((p) => names(p.name)).filter(Boolean));
  const sameName = (p) => localNames.has(names(p.name));
  const missing = [];
  for (const external of rows) {
    if (!inView(external,box) || !marginCovered(external,nativeCoverage) ||
        sameName(external) || local.some((p) => nearby(external, p)) ||
        rows.some((p) => p !== external && nearby(external, p))) continue;
    missing.push(external);
    if (missing.length > MAX_MARKERS) return { status: 'overflow' };
  }
  return { status: 'ready', rows: missing };
}

// Verified matches remain in memory briefly. Newer completed coverage may
// remove a point previously missing, and positive native matches always win.
export function visibleExternalRows(entries, view, native = []) {
  const rows = new Map(), newer = [];
  const known = native.filter(point);
  const knownNames = new Set(known.map((p) => names(p.name)).filter(Boolean));
  for (const e of [...entries].reverse()) {
    for (const p of e.matches) {
      if (!inView(p, view) || rows.has(p.guid) || newer.some((n) => inView(p, n)) ||
          knownNames.has(names(p.name)) || known.some((n) => nearby(p, n))) continue;
      rows.set(p.guid, p);
    }
    newer.push(e.box);
  }
  return [...rows.values()];
}

// Local courtesy limits per comparison; at most one optional Netgress detail
// and one PortalGet search. PortalGet gives no exact server-side quota.
const AUTO_LIMIT = 30;
const GAP_MS = 4000;
const WINDOW_MS = 60_000;
const WINDOW_LIMIT = 6;
export const EXTERNAL_DEBOUNCE_MS = 1000;

export function createExternalBudget() {
  let starts = [], automatic = 0, blockedUntil = 0;
  function waitTime(now) {
    starts = starts.filter((at) => now - at < WINDOW_MS);
    const gap = starts.length ? starts.at(-1) + GAP_MS - now : 0;
    const window = starts.length >= WINDOW_LIMIT ? starts[0] + WINDOW_MS - now : 0;
    return Math.max(0, gap, window, blockedUntil - now);
  }
  return {
    autoAvailable: () => automatic < AUTO_LIMIT,
    waitTime,
    begin(now, auto) {
      if ((auto && automatic >= AUTO_LIMIT) || waitTime(now)) return false;
      starts.push(now);
      if (auto) automatic++;
      return true;
    },
    honorRetryAfter(now, ms) {
      if (Number.isFinite(ms) && ms > 0) blockedUntil = Math.max(blockedUntil, now + ms);
    },
  };
}

function retryMs(response, now = Date.now()) {
  const value = response.headers?.get?.('retry-after');
  const parsed = value == null ? 0 : /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  const wait = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  return response.status === 429 ? Math.max(wait, 60_000) : wait;
}
