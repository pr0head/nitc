import test from 'node:test';
import assert from 'node:assert/strict';
import { routeCheck } from '../src/plugins/route-check.js';
import { remainingRoute } from '../src/plugins/route-rest.js';

const p=(key,lat,lng)=>({key,id:key,name:key,lat,lng,faction:'res'});
const A=p('A',0,0), B=p('B',0,.01), C=p('C',.01,.005), I=p('I',.003,.005), X=p('X',.02,.005);
const edge=(from,to,len=100)=>({id:[from.key,to.key].sort().join('|'),from,to,len});
const build=(links)=>({links,portals:[...new Set(links.flatMap((e)=>[e.from,e.to]))],order:{steps:links.map((e,i)=>
  ({n:i+1,portal:e.from,links:[e],fields:[],dist:0}))}});
const snap={bbox:{s:-.01,n:.03,w:-.01,e:.03},portals:[A,B,C,I,X],links:[],fields:[]};
test('preflight shares real remaining slots and keys across steps',()=>{
  const aa=edge(A,B,140), ab=edge(A,C,240), ii=edge(I,C);
  const plan=build([aa,ab,ii]);
  const details=new Map([['A',{faction:'res',planning:{fully_deployed:true,outgoing_limit:8,outgoing_links:7,max_link_range_m:200}}]]);
  const rows=routeCheck(plan,new Set(),details,()=>1,'res');
  assert.deepEqual(rows[0].problems,[]);
  assert.deepEqual(rows[1].problems.map((r)=>r.code),['slots','range']);
  assert.ok(rows[2].problems.some((r)=>r.code==='keys'));
  assert.ok(rows[2].unknown.some((r)=>r.code==='slots'));
  const after=routeCheck(plan,new Set([aa.id]),details,()=>null,'res');
  assert.deepEqual(after.map((r)=>r.n),[2,3]);
  assert.ok(!after[0].problems.some((r)=>r.code==='slots'));
  assert.ok(after[0].unknown.some((r)=>r.code==='keys'));
});
test('recalculation keeps completed links and defers a blocked link',()=>{
  const a=edge(A,B), b=edge(A,C), c=edge(B,C), d=edge(I,A);
  const done=new Set([a.id]);
  const result=remainingRoute(build([a,b,c,d]),done,snap,8,new Set([b.id]));
  assert.deepEqual([...done],[a.id]);
  assert.deepEqual(result.steps.flatMap((s)=>s.links.map((e)=>e.id)),[c.id,d.id]);
  assert.deepEqual(result.deferred.map(({e,reason})=>[e.id,reason]),[[b.id,'crossed']]);
});
test('recalculation visits a future covered source before closing the outer triangle',()=>{
  const a=edge(A,B), b=edge(A,C), c=edge(B,C), d=edge(I,A);
  const orders=remainingRoute(build([a,b,c,d]),new Set([a.id,b.id]),snap,8);
  assert.deepEqual(orders.steps.flatMap((s)=>s.links.map((e)=>e.id)),[d.id,c.id]);
  assert.deepEqual(orders.deferred,[]);
});
test('incomplete snapshots and portals already under a field are not recommended',()=>{
  const d=edge(I,A), plan=build([d]);
  const unknown=remainingRoute(plan,new Set(),{...snap,truncated:{fields:true}},8);
  assert.deepEqual(unknown.deferred.map((r)=>r.reason),['snapshot']);
  const fielded=remainingRoute(plan,new Set(),{...snap,fields:[{v:[A,B,C]}]},8);
  assert.equal(fielded.steps.length,0);
  assert.equal(fielded.deferred.length,1);
});
test('recalculation does not propose two mutually crossing links',()=>{
  const d=edge(A,X), e=edge(B,p('T',.01,0));
  const result=remainingRoute(build([d,e]),new Set(),snap,8);
  assert.equal(result.steps.length,1);
  assert.equal(result.deferred.length,1);
});
