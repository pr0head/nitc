// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptPortalDetail } from '../src/adapter/model.js';
import { photoRewardNotice } from '../src/ui/photo-reward.js';
import { externalPortalModel } from '../src/ui/external-portal-card.js';
import { referencePhotoKey, fetchReferencePhoto, createReferencePhotos } from '../src/ui/reference-photo.js';

const portal = adaptPortalDetail({ id: 'target', photo_reward_available: true,
  position: { latitude: 47.4140489, longitude: -40.1050021 } });
const base = 'https://lh3.googleusercontent.com/fixture';
const photo = { preview: base + '=s130', full: base + '=s0' };
const exact = { lat: 47.414049, lng: -40.105002, image: base + '=s32' };
const response = (rows, nextOffset = -1) => new Response(JSON.stringify({ portalData: rows, nextOffset }),
  { headers: { 'content-type': 'text/html' } });

test('badges survive independently; reference button is inactive until requested', () => {
  const store = createReferencePhotos();
  const notice = (p) => photoRewardNotice(p, store.read(p));
  assert.match(notice(portal), /Требуется обновить фото/);
  assert.match(notice(portal), /\+500 AP/);
  assert.doesNotMatch(notice(portal), /11 января 2027/);
  assert.match(notice(portal), /class="pd-photo-reference"/);
  assert.doesNotMatch(notice(portal), /<img|<iframe|href=|aria-disabled/);
  for (const p of [{ ...portal, lat: null }, { ...portal, lng: 181 }, { ...portal, photoUrl: base }]) {
    assert.match(notice(p), /Требуется обновить фото/);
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
  assert.equal(image.photoPlaceholder, true);
  assert.equal(image.photoRewardAvailable, true);
  assert.equal(unflagged.photoRewardAvailable, false);
  assert.notEqual(referencePhotoKey(image), null);
  assert.notEqual(referencePhotoKey(unflagged), null);
  const store = createReferencePhotos({ lookup: (p) => fetchReferencePhoto(p, { fetcher: async () => response([exact]) }) });
  assert.match(photoRewardNotice(image, store.read(image)), /Требуется обновить фото/);
  const unflaggedNotice = photoRewardNotice(unflagged, store.read(unflagged));
  assert.match(unflaggedNotice, /Нет фото/);
  assert.match(unflaggedNotice, /pd-photo-reference/);
  assert.doesNotMatch(unflaggedNotice, /500 AP|11 января/);
  await store.request(image);
  assert.deepEqual(store.read(image), { status: 'found', ...photo });
  assert.equal(make(real).photoUrl, real);
  assert.equal(referencePhotoKey(make(real)), null);
  for (const raw of [sentinel+'?v=1', '/assets/netgress-portals/00000000-0000-4000-8000-000000000000.png']) {
    assert.equal(make(raw).photoPlaceholder, true);
  }
  for (const raw of [sentinel.replace('netgress.ru','example.org'), sentinel.replace('netgress.ru','netgress.ru.invalid'), sentinel.replace('https://','https://user@')]) {
    assert.equal(make(raw).photoPlaceholder, false);
    assert.equal(referencePhotoKey(make(raw)), null);
  }
});


test('optional address comes from the same exact lookup record only', async () => {
  const picture=await fetchReferencePhoto(portal, { fetcher: async () => response([
    { ...exact, lng: -40.105, address: 'Неверный сосед' },
    { ...exact, address: '  Проверенный адрес & описание  ' },
  ]) });
  assert.deepEqual(picture, { ...photo, address: 'Проверенный адрес & описание' });
});

test('external station with empty image and the source address placeholder displays neither', async () => {
  const station = externalPortalModel({ guid: '51b1fc89498e5304705ad39500000000.16', name: 'Ж/д станция Хотунок',
    lat:47.443175, lng:40.094447 });
  const row = { ...station, image:'', address:'[Unknown Location]' };
  const lookup = (record) => fetchReferencePhoto(station, { fetcher: async () => response([record]) });
  assert.equal(await lookup(row),null);
  assert.deepEqual(await lookup({...row,address:'  [unknown location]  ',image:base}),photo);
  const store = createReferencePhotos({ lookup: () => lookup(row) });
  await store.request(station);
  assert.deepEqual(store.read(station),{status:'missing'});
});

test('429 photo provider response sets a retry limit instead of repeated requests', async () => {
  const s = createReferencePhotos({ lookup: (p) => fetchReferencePhoto(p, { fetcher: async () => new Response('', { status: 429 }) }) });
  await s.request(portal);
  assert.equal(s.read(portal).status, 'limited');
  assert.ok(s.read(portal).retryAt > Date.now());
});

test('external Lenin reference model is separate and ignores game-shaped input', () => {
  const value = { guid: '97c7ffee72a243b99e4afba74346f886.16', name: 'Lenin', lat: 47.472987, lng: 40.064585,
    id: 'netgress', faction: 'res', level: 8, photoRewardAvailable: true };
  const model = externalPortalModel(value);
  assert.deepEqual(model, { kind: 'external-reference', guid: value.guid, name: value.name, lat: value.lat, lng: value.lng });
  assert.equal(externalPortalModel({ ...value, guid: 'invalid' }), null);
  assert.equal(externalPortalModel({ ...value, lat: null }), null);
});

test('one external point requires both the exact coordinates and known external GUID', async () => {
  const external = externalPortalModel({ guid: '97c7ffee72a243b99e4afba74346f886.16', name: 'Lenin',
    lat: 47.472987, lng: 40.064585 });
  const row = { ...external, image: base, address: 'Адрес из каталога' };
  const lookup = (records) => fetchReferencePhoto(external, { fetcher: async () => response(records) });
  assert.deepEqual(await lookup([row]), { ...photo, address: row.address });
  assert.equal(await lookup([{ ...row, guid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.16' }]), null);
  assert.equal(await lookup([{ ...row, lat: external.lat + 0.000002 }]), null);
  assert.equal(await lookup([row, row]), null);
  const a = createReferencePhotos({ lookup: () => lookup([{ ...row, image: null }]) });
  await a.request(external);
  assert.deepEqual(a.read(external), {status:'missing', address:row.address});
});

test('closing or switching an external card aborts the request and ignores its late result', async () => {
  const a = externalPortalModel({ guid: '97c7ffee72a243b99e4afba74346f886.16', name: 'Lenin',
    lat: 47.472987, lng: 40.064585 });
  const b = { ...a, guid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.16' };
  const calls = [];
  const store = createReferencePhotos({ lookup: (p, {signal}) => new Promise(resolve => calls.push({p, signal, resolve})) });
  const opening = store.request(a);
  await Promise.resolve();
  assert.equal(calls.length, 1);
  store.cancel(a);
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(store.read(a).status, 'idle');
  const next = store.request(b);
  await Promise.resolve();
  calls[1].resolve(photo);
  await next;
  calls[0].resolve({ ...photo, address: 'late' });
  await opening;
  assert.equal(store.read(a).status, 'idle');
  assert.deepEqual(store.read(b), { status: 'found', ...photo });
});

test('external photos respect the request cap and reuse successful lookups', async () => {
  let clock=1000, visits=0;
  const a = externalPortalModel({ guid:'97c7ffee72a243b99e4afba74346f886.16', name:'Lenin', lat:47.472987,lng:40.064585 });
  const b = { ...a,guid:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.16' };
  const store=createReferencePhotos({ now:()=>clock, maxPerMinute:1, lookup: async()=>{visits++;return photo;} });
  await store.request(a); await store.request(a);
  assert.equal(visits,1);
  await store.request(b); assert.equal(store.read(b).status,'limited');
  assert.equal(visits,1);
  clock+=60001;
  await store.request(b); assert.equal(store.read(b).status,'found');
  assert.equal(visits,2);
});
