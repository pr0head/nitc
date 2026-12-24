import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptPortalDetail } from '../src/adapter/model.js';
import { photoRewardNotice } from '../src/ui/photo-reward.js';
import { referencePhotoKey, fetchReferencePhoto, createReferencePhotos } from '../src/ui/reference-photo.js';

const portal = adaptPortalDetail({ id: 'target', photo_reward_available: true,
  position: { latitude: 47.4140489, longitude: -40.1050021 } });
const base = 'https://lh3.googleusercontent.com/fixture';
const photo = { preview: base + '=s130', full: base + '=s1600' };
const exact = { lat: 47.414049, lng: -40.105002, image: base + '=s32' };
const response = (rows, nextOffset = -1) => new Response(JSON.stringify({ portalData: rows, nextOffset }),
  { headers: { 'content-type': 'text/html' } });

test('badges survive independently; reference button is inactive until requested', () => {
  const store = createReferencePhotos();
  const notice = (p) => photoRewardNotice(p, store.read(p));
  assert.match(notice(portal), /Нужно новое фото/);
  assert.match(notice(portal), /\+500 AP/);
  assert.match(notice(portal), /11 января 2027/);
  assert.match(notice(portal), /class="pd-photo-reference"/);
  assert.doesNotMatch(notice(portal), /<img|<iframe|href=|aria-disabled/);
  for (const p of [{ ...portal, lat: null }, { ...portal, lng: 181 }, { ...portal, photoUrl: base }]) {
    assert.match(notice(p), /Нужно новое фото/);
    assert.doesNotMatch(notice(p), /pd-photo-reference/);
  }
  assert.equal(notice({ ...portal, photoRewardAvailable: false }), '');
  for (const [lat, lng] of [[null, 1], ['', ' '], [false, 0], [1, null]]) {
    assert.equal(referencePhotoKey(adaptPortalDetail({
      id: 'bad', photo_reward_available: true, position: { latitude: lat, longitude: lng },
    })), null);
  }
  assert.notEqual(referencePhotoKey({ ...portal, lat: 0, lng: 0 }), null);
});

test('send only a tiny public lookup; match both coordinates even when neighbour is first', async () => {
  let calls = 0;
  const controller = new AbortController();
  const fetcher = async (input, options) => {
    calls++;
    const u = new URL(input);
    assert.equal(u.origin + u.pathname, 'https://lanched.ru/PortalGet/getPortals.php');
    assert.deepEqual(Object.fromEntries(u.searchParams), {
      nelat: '47.414099', nelng: '-40.104952', swlat: '47.413999', swlng: '-40.105052',
      offset: '0', telegram: '1',
    });
    assert.deepEqual(options, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      signal: controller.signal });
    return response([{ ...exact, lng: -40.105 }, exact]);
  };
  assert.deepEqual(await fetchReferencePhoto(portal, { fetcher, signal: controller.signal }), photo);
  assert.equal(calls, 1);
});

test('no guess for wrong coordinates, ambiguous matches, truncated result or missing image', async () => {
  for (const fixture of [response([{ ...exact, lat: 47.41405 }]), response([exact, exact]),
    response([exact], 50), response([{ ...exact, image: null }]), new Response('', { status: 404 })]) {
    assert.equal(await fetchReferencePhoto(portal, { fetcher: async () => fixture }), null);
  }
});

test('only the exact Google photo host and supported image paths are accepted', async () => {
  for (const image of [base + '\n', 'http://lh3.googleusercontent.com/fixture', base + '?cookie=abc',
    base + '#t', base + '/path', 'https://lh3.googleusercontent.com.bad.invalid/fixture',
    'https://user@lh3.googleusercontent.com/fixture', 'https://evil.invalid/fixture', 'data:image/svg+xml,test']) {
    assert.equal(await fetchReferencePhoto(portal, { fetcher: async () => response([{ ...exact, image }]) }), null);
  }
});

test('network, throttling and malformed responses take the error path', async () => {
  for (const invalid of [new Response('<html>', { status: 200 }), new Response('{}', { status: 200 }),
    new Response('', { status: 500 })]) {
    const store = createReferencePhotos({ lookup: (p) => fetchReferencePhoto(p, { fetcher: async () => invalid }) });
    await store.request(portal);
    assert.deepEqual(store.read(portal), { status: 'error' });
  }
  const store = createReferencePhotos({ lookup: async () => { throw new TypeError('Network/CORS'); } });
  await store.request(portal);
  assert.equal(store.read(portal).status, 'error');
});

test('loading is explicit, cache isolated per portal, and duplicate requests share one promise', async () => {
  let calls = 0, finish;
  const store = createReferencePhotos({ lookup: () => { calls++; return new Promise((resolve) => { finish = resolve; }); } });
  assert.equal(store.read(portal).status, 'idle');
  assert.equal(calls, 0);
  const a = store.request(portal);
  assert.equal(a, store.request(portal));
  assert.equal(store.read(portal).status, 'loading');
  const other = { ...portal, id: 'another' };
  assert.equal(store.read(other).status, 'idle');
  await Promise.resolve();
  finish(photo);
  await a;
  assert.equal(calls, 1);
  assert.deepEqual(store.read(portal), { status: 'found', ...photo });
  assert.equal(store.read(other).status, 'idle');
  assert.equal(store.read({ ...portal, photoUrl: base }), null);
  store.failThumbnail(portal, photo.preview);
  assert.equal(store.read(portal).status, 'preview-error');
  assert.equal(store.read(portal).full, photo.full);
});

test('a provider timeout does not retry automatically; a new explicit request can succeed', async () => {
  let calls = 0;
  const store = createReferencePhotos({ timeoutMs: 5, lookup: (_, { signal }) => {
    if (++calls > 1) return photo;
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  } });
  await store.request(portal);
  assert.equal(store.read(portal).status, 'error');
  await new Promise(resolve => setTimeout(resolve, 10));
  await store.request(portal, { retryError:false });
  assert.equal(calls, 1);
  await store.request(portal);
  assert.equal(calls, 2);
  assert.deepEqual(store.read(portal), {status:'found',...photo});
});

test('failed photo button stays usable; explicit retry shares one new request and caches success', async () => {
  let calls=0, finish;
  const store=createReferencePhotos({lookup:()=>{
    if (++calls===1) throw new TypeError('Network');
    return new Promise(resolve => {finish=resolve;});
  }});
  await store.request(portal);
  const notice=photoRewardNotice(portal,store.read(portal));
  assert.match(notice,/Повторить запрос/);
  assert.doesNotMatch(notice,/aria-disabled/);
  assert.equal(calls,1);
  await store.request(portal,{retryError:false});
  assert.equal(calls,1);
  const a=store.request(portal);
  assert.equal(store.request(portal),a);
  assert.equal(store.read(portal).status,'loading');
  await Promise.resolve();
  finish(photo); await a;
  await store.request(portal);
  assert.equal(calls,2);
  assert.deepEqual(store.read(portal),{status:'found',...photo});
});

test('complete empty answer stays cached even when explicitly requested again', async () => {
  let calls=0;
  const store=createReferencePhotos({lookup:async()=>{calls++;return null;}});
  await store.request(portal);
  assert.equal(store.read(portal).status,'missing');
  assert.match(photoRewardNotice(portal,store.read(portal)),/aria-disabled="true"/);
  await store.request(portal);
  assert.equal(calls,1);
});

test('retry cannot bypass the provider Retry-After or concurrent request cap', async () => {
  let clock=1000, calls=0;
  const store=createReferencePhotos({now:()=>clock,maxPerMinute:2,lookup:async()=>{
    if (++calls===1) throw Object.assign(new Error('throttled'),{retryAfterMs:60_000});
    return photo;
  }});
  await store.request(portal); await store.request(portal);
  assert.equal(calls,1);
  assert.equal(store.read(portal).status,'limited');
  clock+=60_001;
  await store.request(portal);
  assert.equal(calls,2);
  assert.deepEqual(store.read(portal),{status:'found',...photo});
});

test('the actual Netgress empty-photo image must allow old-photo lookup, not take precedence', async () => {
  const sentinel = 'https://netgress.ru/assets/netgress-portals/00000000-0000-4000-8000-000000000000.png';
  const real = 'https://netgress.ru/assets/netgress-portals/12345678-4321-4321-8000-000000000001.png';
  const make = (photo_url, photo_reward_available = true) => adaptPortalDetail({
    id: 'target', position: { latitude: 47.4140489, longitude: -40.1050021 }, photo_url, photo_reward_available,
  });
  const image = make(sentinel), unflagged = make(sentinel, false);
  assert.equal(image.photoUrl, '');
  assert.equal(unflagged.photoUrl, '');
  assert.notEqual(referencePhotoKey(image), null);
  // the old photo serves a retake: nothing to look up where the game asks for none
  assert.equal(referencePhotoKey(unflagged), null);
  const store = createReferencePhotos({ lookup: (p) => fetchReferencePhoto(p, { fetcher: async () => response([exact]) }) });
  assert.match(photoRewardNotice(image, store.read(image)), /Нужно новое фото/);
  assert.equal(photoRewardNotice(unflagged, store.read(unflagged)), '');
  await store.request(image);
  assert.deepEqual(store.read(image), { status: 'found', ...photo });
  assert.equal(make(real).photoUrl, real);
  assert.equal(referencePhotoKey(make(real)), null);
  for (const raw of [sentinel+'?v=1', '/assets/netgress-portals/00000000-0000-4000-8000-000000000000.png']) {
    assert.equal(make(raw).photoUrl, '');
  }
  for (const raw of [sentinel.replace('netgress.ru','example.org'), sentinel.replace('netgress.ru','netgress.ru.invalid'), sentinel.replace('https://','https://user@')]) {
    assert.equal(make(raw).photoUrl, raw);
    assert.equal(referencePhotoKey(make(raw)), null);
  }
});


test('429 photo provider response sets a retry limit instead of repeated requests', async () => {
  const s = createReferencePhotos({ lookup: (p) => fetchReferencePhoto(p, { fetcher: async () => new Response('', { status: 429 }) }) });
  await s.request(portal);
  assert.equal(s.read(portal).status, 'limited');
  assert.ok(s.read(portal).retryAt > Date.now());
});
