// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
// Public lookup. Never use the authenticated Netgress transport here.
const ENDPOINT = 'https://lanched.ru/PortalGet/getPortals.php';
const IMAGE = /^https:\/\/lh3\.googleusercontent\.com\/[A-Za-z0-9_-]+(?:=s\d+)?$/;
const PAD = 0.00005;
const IDLE = { status: 'idle' };

function coordinate(value, limit) { return Number.isFinite(value) && Math.abs(value) <= limit; }
export function validReferencePhotoUrl(value) {
  return typeof value === 'string' && value.length <= 4096 && value === value.trim() && IMAGE.test(value);
}

export function referencePhotoKey(portal) {
  if (!coordinate(portal?.lat, 90) || !coordinate(portal?.lng, 180)) return null;
  const coords = [+portal.lat.toFixed(6), +portal.lng.toFixed(6)];
  if (portal.kind === 'external-reference') {
    return typeof portal.guid === 'string' && /^[a-f0-9]{32}\.\d{1,3}$/i.test(portal.guid) ?
      JSON.stringify(['external', portal.guid.toLowerCase(), ...coords]) : null;
  }
  if (!portal.id || (portal.photoRewardAvailable !== true && portal.photoPlaceholder !== true) || portal.photoUrl) return null;
  return JSON.stringify([portal.id, ...coords]);
}

export async function fetchReferencePhoto(portal, { fetcher = fetch, signal } = {}) {
  if (!referencePhotoKey(portal)) return null;
  const { lat, lng } = portal;
  const params = new URLSearchParams({
    nelat: Math.min(90, lat + PAD).toFixed(6), nelng: Math.min(180, lng + PAD).toFixed(6),
    swlat: Math.max(-90, lat - PAD).toFixed(6), swlng: Math.max(-180, lng - PAD).toFixed(6),
    offset: '0', telegram: '1',
  });
  const response = await fetcher(ENDPOINT + '?' + params, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    const error = new Error('Photo provider returned ' + response.status);
    const retry = response.headers?.get?.('retry-after');
    const delay = retry == null ? 0 : /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
    error.retryAfterMs = Math.max(response.status === 429 ? 60_000 : 0, Number.isFinite(delay) ? delay : 0);
    throw error;
  }
  // Successful responses can be JSON served with Content-Type: text/html.
  const data = await response.json();
  if (!Array.isArray(data?.portalData)) throw new Error('Invalid photo response');
  // Never guess if the result page is incomplete or there are multiple exact matches.
  if (data.nextOffset !== -1) return null;
  const latitude = +lat.toFixed(6), longitude = +lng.toFixed(6);
  const exact = data.portalData.filter((row) => coordinate(row?.lat, 90) && coordinate(row?.lng, 180) &&
    +row.lat.toFixed(6) === latitude && +row.lng.toFixed(6) === longitude);
  if (exact.length !== 1 || (portal.kind === 'external-reference' &&
    (typeof exact[0].guid !== 'string' || exact[0].guid.toLowerCase() !== portal.guid.toLowerCase()))) return null;
  const value = exact[0].image, address = typeof exact[0].address === 'string' ? exact[0].address.trim() : '';
  // PortalGet uses this literal when it has no actual address.
  const metadata = address && address.length <= 512 && address.toLowerCase() !== '[unknown location]' ?
    { address } : {};
  if (!validReferencePhotoUrl(value)) {
    return metadata.address ? metadata : null;
  }
  const base = value.replace(/=s\d+$/, '');
  return { preview: base + '=s130', full: base + '=s0', ...metadata };
}

function waitWithAbort(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve(); }, ms);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) { signal.removeEventListener('abort', cancel); cancel(); }
  });
}

export function createReferencePhotos({ lookup = fetchReferencePhoto, timeoutMs = 8000, minIntervalMs = 0,
    maxPerMinute = Infinity, now = Date.now } = {}) {
  const entries = new Map();
  let starts = [], providerUntil = 0;
  function read(portal) {
    const key = referencePhotoKey(portal);
    if (!key) return null;
    const entry = entries.get(key);
    if (entry?.result?.status === 'limited' && now() >= entry.result.retryAt) entries.delete(key);
    return entries.get(key)?.result ?? IDLE;
  }
  return {
    read,
    request(portal, { retryError = true } = {}) {
      const key = referencePhotoKey(portal);
      if (!key) return null;
      read(portal);
      const previous = entries.get(key);
      // A network/server failure is not a completed catalogue answer.
      // Keep it visible until an explicit retry; never retry in the background.
      if (previous && (previous.result.status !== 'error' || !retryError)) return previous.done;
      const controller = new AbortController();
      const entry = { result: { status: 'loading' }, controller };
      entries.set(key, entry);
      let timer;
      entry.done = Promise.resolve().then(async () => {
        controller.signal.throwIfAborted();
        const stamp = now();
        starts = starts.filter((at) => stamp - at < 60_000);
        const retryAt = Math.max(providerUntil, starts.length >= maxPerMinute ? starts[0] + 60_000 : 0);
        if (stamp < retryAt) { entry.result = { status: 'limited', retryAt }; return; }
        const pause = starts.length ? starts.at(-1) + minIntervalMs - stamp : 0;
        if (pause > 0) await waitWithAbort(pause, controller.signal);
        controller.signal.throwIfAborted();
        starts.push(now()); // even an aborted request counts towards the limit
        timer = setTimeout(() => controller.abort(), timeoutMs);
        const photo = await lookup(portal, { signal: controller.signal });
        controller.signal.throwIfAborted();
        entry.result = { status: photo?.preview && photo?.full ? 'found' : 'missing', ...photo };
      }).catch((error) => {
        if (error?.retryAfterMs > 0) {
          providerUntil = Math.max(providerUntil, now() + error.retryAfterMs);
          entry.result = { status: 'limited', retryAt: providerUntil };
        } else entry.result = { status: 'error' };
      }).finally(() => clearTimeout(timer));
      return entry.done;
    },
    cancel(portal) {
      const key = referencePhotoKey(portal), entry = entries.get(key);
      if (entry?.result.status !== 'loading') return;
      entries.delete(key);
      entry.controller.abort();
    },
    failThumbnail(portal, preview) {
      const entry = entries.get(referencePhotoKey(portal));
      if (entry?.result?.preview !== preview) return;
      entry.result = { ...entry.result, status: 'preview-error' };
    },
  };
}
