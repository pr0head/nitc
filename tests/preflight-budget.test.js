import test from 'node:test';
import assert from 'node:assert/strict';
import { createCooldown } from '../src/api/retry-after.js';
import { collectPortalDetails, pendingPortalIds } from '../src/plugins/preflight-check.js';

test('preflight prioritizes remaining route order without duplicate portal IDs', () => {
  const edge=(id,portal)=>({id,from:{id:portal}});
  const plan={order:{steps:[{links:[edge('a',1),edge('b',1),edge('c',2)]},{links:[edge('d',3),edge('e',2)]}]}};
  assert.deepEqual(pendingPortalIds(plan,new Set(['a','b'])),[2,3]);
});

test('fresh cache is free and at most twenty new details run two at a time', async () => {
  const ids=Array.from({length:35},(_,i)=>i);
  const hits=[];
  let active=0, peak=0;
  const details=await collectPortalDetails(ids,{
    peek:(id)=>[1,2,34].includes(id)?{id,cache:true}:null,
    read:async(id)=>{
      hits.push(id); peak=Math.max(peak,++active);
      await new Promise((ok)=>setImmediate(ok));
      active--;
      return {id};
    },
    cooldown:createCooldown(),signal:new AbortController().signal,
  });
  assert.equal(peak,2);
  assert.equal(hits.length,20);
  assert.deepEqual(hits.slice(0,4),[0,3,4,5]);
  assert.equal(details.size,23);
  assert.equal(details.get(34).cache,true);
  assert.equal(details.has(23),false);
});

test('Retry-After stops queued reads without discarding available details', async () => {
  let now=1000;
  const cooldown=createCooldown(()=>now);
  const calls=[];
  const opts={
    peek:(id)=>id===3?{id}:null,
    read:async(id)=>{
      calls.push(id);
      if(id===1) throw { status:429,retryAfter:9 };
      return {id};
    },
    cooldown,signal:new AbortController().signal,
  };
  assert.deepEqual([...(await collectPortalDetails([1,2,3,4,5],opts)).keys()],[3,2]);
  assert.deepEqual(calls,[1,2]);
  assert.equal(cooldown.remaining(),9000);
  await collectPortalDetails([4,5],opts);
  assert.deepEqual(calls,[1,2]);
  now+=9000;
  await collectPortalDetails([4,5],opts);
  assert.deepEqual(calls,[1,2,4,5]);
});

test('aborted detail completion is not reused as a current result', async () => {
  const controller=new AbortController();
  const calls=[];
  const result=await collectPortalDetails([1,2,3],{
    peek:()=>null,
    read:async(id)=>{calls.push(id);controller.abort();return {id};},
    cooldown:createCooldown(),signal:controller.signal,
  });
  assert.deepEqual(calls,[1]);
  assert.equal(result.size,0);
});
