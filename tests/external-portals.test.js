// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EXTERNAL_SNAPSHOT_TTL, createExternalBudget, externalViewportReady, completeExternalSnapshot,
  externalBoxes, coveredExternalBox, visibleExternalRows, fetchExternalPortals, missingFromNetgress, validExternalBox,
} from '../src/ui/external-portals.js';

const bbox = { w: 40.1, e: 40.108, s: 47.404, n: 47.412 };
const data = { bbox, hasPortalList: true, observedAt: 1000, lod: { has_portals: true }, portals: [] };
const row = (n, lat, lng, name = 'Объект ' + n) => ({
  guid: n.toString(16).padStart(32, '0') + '.16', lat, lng, name,
});

test('require a fresh exact viewport and a complete portal snapshot for individual visible boxes', () => {
  assert.equal(externalViewportReady(bbox, 'ready', data, 1500), true);
  assert.equal(externalViewportReady(bbox, 'ready', { ...data, lod: { has_portals: false } }, 1500), true);
  assert.equal(externalViewportReady({ ...bbox, e: 40.109 }, 'ready', data, 1500), false);
  assert.equal(externalViewportReady(bbox, 'loading', data, 1500), false);
  assert.equal(externalViewportReady(bbox, 'error', data, 1500), false);
  assert.equal(externalViewportReady(bbox, 'ready', data, 1000 + EXTERNAL_SNAPSHOT_TTL), false);
  assert.equal(completeExternalSnapshot(bbox, data, 1500), true);
  assert.equal(completeExternalSnapshot({ ...bbox, e: 40.107 }, data, 1500), true);
  assert.equal(completeExternalSnapshot({ ...bbox, e: 40.109 }, data, 1500), false);
  for (const partial of [{ hasPortalList: false }, { portalsOmitted: true }, { lod: null }, { lod: { has_portals: false } },
    { truncated: { portals: 1 } }, { portals: null }, { portals: [{ lat: 1, lng: null }] }]) {
    assert.equal(completeExternalSnapshot(bbox, { ...data, ...partial }, 1500), false);
  }
  assert.equal(completeExternalSnapshot(bbox, data, 1000 + EXTERNAL_SNAPSHOT_TTL), false);
  assert.equal(externalViewportReady(bbox, 'ready', { ...data, hasPortalList: false }, 1500), false);
});

test('plan at most three small visible boxes, or a single centre box for a broad viewport', () => {
  assert.deepEqual(externalBoxes(bbox), [bbox]);
  const modest = { ...bbox, e: 40.125 }, cells = externalBoxes(modest);
  assert.equal(cells.length, 3);
  assert(cells.every(validExternalBox));
  assert.equal(coveredExternalBox(modest, cells.map((box) => ({ box }))), true);
  const broad = { ...bbox, e: 40.2, n: 47.5 }, central = externalBoxes(broad);
  assert.equal(central.length, 1);
  assert(central.every(validExternalBox));
  assert(central[0].w > broad.w && central[0].e < broad.e);
  assert.equal(coveredExternalBox(broad, central.map((box) => ({box}))), false);
  assert.deepEqual(externalBoxes({ ...bbox, e: -179 }), []);
});

test('reuse fully covered overlaps and retain old results unless newer evidence displaces them', () => {
  const prior = { box: bbox, matches: [row(1,47.407,40.103), row(2,47.411,40.107)] };
  const zoomIn = { w:40.102, e:40.106, s:47.405, n:47.409 };
  assert(coveredExternalBox(zoomIn, [prior]));
  assert.deepEqual(visibleExternalRows([prior], zoomIn), [prior.matches[0]]);
  const pan = { ...bbox, w:40.106, e:40.113 };
  assert(!coveredExternalBox(pan,[prior]));
  assert.deepEqual(visibleExternalRows([prior], pan), [prior.matches[1]]);
  const subsequent = { box: pan, matches: [row(3,47.408,40.112)] };
  assert.deepEqual(visibleExternalRows([prior,subsequent], bbox), [prior.matches[0]]);
  assert.deepEqual(visibleExternalRows([prior], bbox, [prior.matches[0]]), [prior.matches[1]]);
});

test('bounded public bbox request uses no pagination, auth, cookies, or photo mode', async () => {
  const match = row(1, 47.408, 40.104);
  let calls = 0;
  const controller = new AbortController();
  const fetcher = async (target, options) => {
    calls++;
    const link = new URL(target);
    assert.equal(link.origin + link.pathname, 'https://lanched.ru/PortalGet/getPortals.php');
    assert.deepEqual(Object.fromEntries(link.searchParams), {
      swlat: '47.40400000', swlng: '40.10000000', nelat: '47.41200000', nelng: '40.10800000', offset: '0',
    });
    assert.deepEqual(options, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      signal: controller.signal });
    return new Response(JSON.stringify({ portalData: [match, { ...match }, row(2, 47.5, 40.104)], nextOffset: -1 }));
  };
  assert.deepEqual(await fetchExternalPortals(bbox, { fetcher, signal: controller.signal }),
    { status: 'ready', rows: [match] });
  await assert.rejects(() => fetchExternalPortals({ ...bbox, e: 55 }, { fetcher }), /viewport/);
  assert.equal(calls, 1);
});

test('photo-only mode makes one documented metadata request, filters strict image links and never returns them', async () => {
  const a=row(1,47.407,40.103), b=row(2,47.408,40.104), c=row(3,47.409,40.105);
  const image='https://lh3.googleusercontent.com/fixture=s130';
  let calls=0;
  const fetcher=async (target,options)=>{
    calls++;
    const link=new URL(target);
    assert.equal(link.searchParams.get('telegram'),'1');
    assert.equal(link.searchParams.get('offset'),'0');
    assert.equal(options.credentials,'omit');
    return new Response(JSON.stringify({portalData:[{...a,image,address:'not retained'},{...b,image:''},
      {...c,image:'https://lh3.googleusercontent.com.evil.example/fake'}],nextOffset:-1}));
  };
  assert.deepEqual(await fetchExternalPortals(bbox,{photoOnly:true,fetcher}),{status:'ready',rows:[a]});
  assert.equal(calls,1);
  const overflow=async()=>new Response(JSON.stringify({portalData:[{...a,image}],nextOffset:50}));
  assert.deepEqual(await fetchExternalPortals(bbox,{photoOnly:true,fetcher:overflow}),{status:'overflow'});
  const huge=async()=>new Response(JSON.stringify({portalData:Array.from({length:51},(_,i)=>row(i,47.408,40.104)),nextOffset:-1}));
  await assert.rejects(()=>fetchExternalPortals(bbox,{photoOnly:true,fetcher:huge}),/Invalid external portal response/);
  const duplicate=async()=>new Response(JSON.stringify({portalData:[{...a,image},{...b,lat:a.lat+.00001,lng:a.lng,image:''}],nextOffset:-1}));
  assert.deepEqual(await fetchExternalPortals(bbox,{photoOnly:true,fetcher:duplicate}),{status:'ready',rows:[]});
});

test('do not paginate or return partial results; conflicting records fail closed', async () => {
  let calls = 0;
  const match = row(1, 47.408, 40.104);
  const remote = (portalData, nextOffset) => async () => {
    calls++; return new Response(JSON.stringify({ portalData, nextOffset }));
  };
  assert.deepEqual(await fetchExternalPortals(bbox, { fetcher: remote([match], 1000) }), { status: 'overflow' });
  assert.equal(calls, 1);
  await assert.rejects(() => fetchExternalPortals(bbox, { fetcher: remote([match, { ...match, lng: 40.105 }], -1) }),
    /Conflicting/);
  await assert.rejects(() => fetchExternalPortals(bbox, { fetcher: remote([row(1, null, 40.104)], -1) }),
    /Invalid external portal/);
  const a = row(10,47.408,40.104), upper = {...a,guid:a.guid.toUpperCase()};
  assert.deepEqual(await fetchExternalPortals(bbox,{fetcher:remote([upper,a],-1)}),{status:'ready',rows:[a]});
  await assert.rejects(() => fetchExternalPortals(bbox,{fetcher:remote([upper,{...a,lng:40.109}],-1)}),/Conflicting/);
});

test('candidate markers exclude exact matches, moved/near portals, same names and ambiguous neighbouring records', () => {
  const certain = row(7, 47.411, 40.107);
  const external = [row(1, 47.407, 40.104), row(2, 47.408, 40.104),
    row(3, 47.409, 40.104, 'Озеро Ёлкино'), row(4, 47.410, 40.104), row(5, 47.41008, 40.104), certain];
  const netgress = [{ lat: 47.4070001, lng: 40.104 }, { lat: 47.40806, lng: 40.104 },
    { lat: 47.4099, lng: 40.104, name: '  озеро  елкино ' }];
  assert.deepEqual(missingFromNetgress(external, netgress, bbox), { status: 'ready', rows: [certain] });
});


test('a nearby native match beyond a detailed edge cannot produce a missing candidate', () => {
  const edge = row(10,47.40405,40.104), inside = row(11,47.408,40.106);
  const wider = {...bbox,s:47.403};
  assert.deepEqual(missingFromNetgress([edge,inside],[],bbox),{status:'ready',rows:[inside]});
  assert.deepEqual(missingFromNetgress([edge],[],bbox,wider),{status:'ready',rows:[edge]});
  assert.deepEqual(missingFromNetgress([edge],[{lat:47.40398,lng:40.104}],bbox,wider),{status:'ready',rows:[]});
  assert.deepEqual(missingFromNetgress([row(12,47.4038,40.104)],[],bbox,wider),{status:'ready',rows:[]});
});

test('manual and auto share the same 4 second and 6 per-minute budget', () => {
  const b = createExternalBudget();
  assert.equal(b.begin(0, true), true);
  assert.equal(b.begin(3999, false), false);
  for (const t of [4000, 8000, 12000, 16000, 20000]) assert.equal(b.begin(t, t % 8000 === 0), true);
  assert.equal(b.waitTime(24000), 36000);
  assert.equal(b.begin(59999, false), false);
  assert.equal(b.begin(60000, false), true);
});

test('auto is capped within a page session; manual cannot evade the same time limiter', () => {
  const b = createExternalBudget();
  for (let i=0;i<30;i++) assert.equal(b.begin(60_000*i, true), true);
  assert.equal(b.autoAvailable(), false);
  assert.equal(b.begin(60_000*30, true), false);
  assert.equal(b.begin(60_000*30, false), true);
  assert.equal(b.begin(60_000*30+1000, false), false);
});

test('provider throttle is respected even when browser cannot read Retry-After', async () => {
  let first;
  try { await fetchExternalPortals(bbox, { fetcher: async () => new Response('', {status:429}) }); }
  catch(e) { first=e; }
  assert.equal(first.retryAfterMs, 60000);
  let second;
  try { await fetchExternalPortals(bbox, { fetcher: async () => new Response('', {status:503,headers:{'retry-after':'120'}}) }); }
  catch(e) { second=e; }
  assert.equal(second.retryAfterMs, 120000);
  const b=createExternalBudget();
  b.honorRetryAfter(1000, second.retryAfterMs);
  assert.equal(b.waitTime(1000), 120000);
  assert.equal(b.begin(120999, false),false);
  assert.equal(b.begin(121000, true),true);
});
