import test from 'node:test';
import assert from 'node:assert/strict';
import { routeVisits } from '../src/plugins/route-visits.js';

const portal = (id, faction = 'res', resos = 8, observed = true) => ({ id, key: id, faction, resos, observed });
const step = (portal, ...targets) => ({ portal, links: targets.map(to => ({ id: portal.id + to.id, to })) });

test('prepare a grey source at its throwing stop instead of adding a preliminary visit', () => {
  const grey = portal('A','neu',0);
  const a = step(grey,portal('B'));
  assert.deepEqual(routeVisits([a],{ faction:'res' }).get(a), {before:[],here:[{portal:grey,here:true,capture:true,deploy:true}]});
});

test('place a grey destination before its first inbound link; group its key stop with preparation', () => {
  const grey = portal('B','neu',0);
  const a = step(portal('A'),grey), b = step(grey,portal('C'));
  const order = [a,b];
  const result = routeVisits(order,{faction:'res',freeKeys:id=>id==='B'?0:null});
  assert.deepEqual(result.get(a).before,[{portal:grey,here:false,capture:true,deploy:true,keys:1}]);
  assert.deepEqual(result.get(b),{before:[],here:[]});
  assert.equal(order[0],a);
  assert.equal(a.links[0].to,grey);
});

test('a grey inbound-only destination only needs ownership; do not assume coverage for unseen portals', () => {
  const grey = portal('B','neu',0), unseen = portal('C','neu',0,false);
  const a = step(portal('A'),grey,unseen);
  assert.deepEqual(routeVisits([a],{faction:'res'}).get(a).before,[{portal:grey,here:false,capture:true,deploy:false}]);
  assert.deepEqual(routeVisits([a],{faction:'res',prepare:false}).get(a).before,[]);
});

test('use the existing throwing visit before a later key shortage and count only pending links', () => {
  const key = portal('K'), a = step(portal('A'),key), k = step(key,portal('Z'));
  const b = step(portal('B'),key), c = step(portal('C'),key);
  const result = routeVisits([a,k,b,c],{done:new Set(['AK']),freeKeys:id=>id==='K'?1:null});
  assert.deepEqual(result.get(k).here,[{portal:key,here:true,keys:1}]);
  assert.deepEqual(result.get(c).before,[]);
});

test('unknown inventory is not zero; known shortage is attached before the first uncovered throw', () => {
  const key = portal('K'), a = step(portal('A'),key), b = step(portal('B'),key);
  assert.deepEqual(routeVisits([a,b]).get(b).before,[]);
  const result = routeVisits([a,b],{freeKeys:()=>1});
  assert.deepEqual(result.get(a).before,[]);
  assert.deepEqual(result.get(b).before,[{portal:key,here:false,keys:1}]);
});

test('requires full deployment for an incomplete friendly source; leaves opposing portals to existing capture checks', () => {
  const mine=portal('A','res',4), enemy=portal('B','enl');
  const a=step(mine,enemy), b=step(enemy,portal('C'));
  const result=routeVisits([a,b],{faction:'res'});
  assert.deepEqual(result.get(a).here,[{portal:mine,here:true,deploy:true}]);
  assert.deepEqual(result.get(b),{before:[],here:[]});
});
