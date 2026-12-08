// Transport: fetch + Bearer, JSON, ETag revalidation, error → code mapping.
// Business rules (link direction, geometry, antimeridian) do NOT live here —
// that is the adapter's job. This layer only moves bytes and normalizes errors.
import { API_BASE } from '../config.js';
import { session } from '../state/session.js';
import { bus } from '../state/bus.js';
import { retryAfterSeconds } from './retry-after.js';

// Raised for every non-2xx (and network) failure, carrying a stable `code`
// callers can branch on without parsing messages.
export class ApiError extends Error {
  constructor(code, message, { status = 0, retryAfter = 0 } = {}) {
    super(message || code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

// A failed fetch() says nothing about why: the browser hides a CORS refusal
// behind the same TypeError as a dead network. Tell them apart with a no-cors
// probe — it skips the CORS check, so it succeeds whenever the server answers
// at all; then the real request was refused (origin not allowed), not lost.
async function whyFailed() {
  if (navigator.onLine === false) return 'network';
  try {
    await fetch(API_BASE + '/', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(5000) });
    return 'origin_denied';
  } catch {
    return 'network';
  }
}

// path-keyed ETag cache for GETs: { etag, data }. 304 → return cached data.
const etagCache = new Map();
let cacheOwner = null;

// the error object: {error: {code, message}}, or flat {code, message}
const errOf = (body) => (body?.error?.code ? body.error : body?.code ? body : null);

function mapError(status, body) {
  const code = errOf(body)?.code;
  if (code) return code;
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'origin_denied';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'server_error';
  return 'request_failed';
}

async function request(method, path, { body, signal, auth = true, etag = false, probe = true } = {}) {
  const url = API_BASE + path;
  const headers = {};
  const token = auth ? session.token : null;
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  if (etag && cacheOwner !== token) {
    etagCache.clear();
    cacheOwner = token;
  }
  const cached = etag && etagCache.get(path);
  if (cached) headers['If-None-Match'] = cached.etag;

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (e) {
    if (signal?.aborted || e?.name === 'AbortError' || e?.name === 'TimeoutError') throw e; // let callers ignore stale aborts
    const code = probe ? await whyFailed() : 'network';
    throw new ApiError(code, code === 'network' ? 'Сеть недоступна' : 'Сервер отклонил запрос');
  }

  if (auth && session.token !== token) throw new DOMException('Session changed', 'AbortError');
  if (res.status === 304 && cached) return cached.data;
  if (res.status === 204) return null;

  const data = await res.json().catch(() => null);
  if (auth && session.token !== token) throw new DOMException('Session changed', 'AbortError');

  if (!res.ok) {
    if (res.status === 401 && auth && session.token === token) session.clear();
    const code = mapError(res.status, data);
    // the account has not accepted the game's terms: nothing works until it
    // does, in the game app — the map explains it once (app.js)
    if (code === 'legal_required') bus.emit('legalRequired', errOf(data)?.message);
    throw new ApiError(code, errOf(data)?.message, {
      status: res.status,
      retryAfter: retryAfterSeconds(res.headers.get('Retry-After')),
    });
  }

  if (etag && cacheOwner === token && (!auth || session.token === token)) {
    const tag = res.headers.get('ETag');
    if (tag) etagCache.set(path, { etag: tag, data });
  }
  return data;
}

export const api = {
  get: (path, opts) => request('GET', path, opts),
  post: (path, body, opts) => request('POST', path, { ...opts, body }),
  del: (path, opts) => request('DELETE', path, opts),
};
