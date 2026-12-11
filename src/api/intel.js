// Read-only intel endpoints. bbox order is west,south,east,north. These return
// raw API JSON; the adapter turns it into the internal model.
import { api } from './client.js';
import { session } from '../state/session.js';

const bboxStr = (b) => `${b.w},${b.s},${b.e},${b.n}`;

// GET /v1/intel/map?bbox=W,S,E,N&zoom=0..22
export function getMap(bbox, zoom, signal, { etag = true, probe = true } = {}) {
  const z = Math.max(0, Math.min(22, Math.round(zoom)));
  return api.get(`/v1/intel/map?bbox=${bboxStr(bbox)}&zoom=${z}`, { signal, etag, probe });
}

const PORTAL_CACHE_MAX = 512;
const portalCache = new Map();
let cacheToken = null;

function usePortalCache() {
  if (cacheToken !== session.token) {
    portalCache.clear();
    cacheToken = session.token;
  }
}

export function cachedPortal(id, maxAge) {
  usePortalCache();
  const entry = portalCache.get(id);
  return entry && Date.now() - entry.at < maxAge ? entry : null;
}

// GET /v1/intel/portals/{uuid}
export async function getPortal(id, signal, { probe = true } = {}) {
  usePortalCache();
  const token = session.token;
  const data = await api.get(`/v1/intel/portals/${encodeURIComponent(id)}`, { signal, etag: true, probe });
  if (data && token === session.token) {
    portalCache.delete(id);
    portalCache.set(id, { data, at: Date.now() });
    if (portalCache.size > PORTAL_CACHE_MAX) portalCache.delete(portalCache.keys().next().value);
  }
  return data;
}

// GET /v1/intel/activity?bbox=…[&cursor|&after]
export function getActivity(bbox, { cursor, after } = {}, signal) {
  let q = `/v1/intel/activity?bbox=${bboxStr(bbox)}`;
  if (cursor) q += `&cursor=${encodeURIComponent(cursor)}`;
  else if (after) q += `&after=${encodeURIComponent(after)}`;
  return api.get(q, { signal, etag: false });
}

// GET /v1/intel/me — the token owner's profile (no-store: no ETag)
export function getMe(signal) {
  return api.get('/v1/intel/me', { signal });
}

// GET /v1/intel/score — world MU balance of the factions
export function getScore(signal) {
  return api.get('/v1/intel/score', { signal, etag: true });
}

// GET /v1/intel/agents/{id} | /v1/intel/agents?nickname=… (exact, any case)
export function getAgent({ id, nick }, signal) {
  const q = id ? `/v1/intel/agents/${encodeURIComponent(id)}`
    : `/v1/intel/agents?${new URLSearchParams({ nickname: nick })}`;
  return api.get(q, { signal });
}

// GET /v1/intel/me/keys[?cursor=…] — own keys, 128 portals per page (no-store)
export function getKeys(cursor, signal) {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return api.get('/v1/intel/me/keys' + q, { signal });
}

// GET /v1/intel/me/inventory — own items by kind and level (no-store)
export function getInventory(signal) {
  return api.get('/v1/intel/me/inventory', { signal });
}

// GET /v1/intel/rating?kind=links|fields[&cursor=…] — world agent rating,
// 25 per page, one published snapshot per cursor chain (no-store)
export function getRating(kind, cursor, signal) {
  const q = new URLSearchParams({ kind });
  if (cursor) q.set('cursor', cursor);
  return api.get(`/v1/intel/rating?${q}`, { signal });
}

// GET /v1/intel/agents/{id}/medals — the agent's medals with tier dates,
// progress and artwork URLs (no-store)
export function getAgentMedals(id, signal) {
  return api.get(`/v1/intel/agents/${encodeURIComponent(id)}/medals`, { signal });
}

// GET /v1/intel/territorial-rating?kind=fields|links&territory=… — a
// territory's MU balance, top-10 and own place (no-store)
export function getTerritorial(kind, territory, signal) {
  return api.get(`/v1/intel/territorial-rating?${new URLSearchParams({ kind, territory })}`, { signal });
}
