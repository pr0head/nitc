import test from 'node:test';
import assert from 'node:assert/strict';
import { createCooldown } from '../src/api/retry-after.js';
import { collectPortalDetails, createCards, PORTAL_MAX_AGE } from '../src/plugins/preflight-check.js';

test('fresh cache is free and at most ten new details run two at a time', async () => {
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
  assert.equal(hits.length,10);
  assert.deepEqual(hits.slice(0,4),[0,3,4,5]);
  assert.equal(details.size,13);
  assert.equal(details.get(34).cache,true);
  assert.equal(details.has(23),false);
});

test('the check takes the fresh cards kept, by hand it reads them all; a name does for any age', async () => {
  const kept=new Map([['a',0],['old',PORTAL_MAX_AGE]]), hits=[]; // id → age
  const cards=createCards({cached:(id,maxAge)=>(kept.get(id)<maxAge?{}:null),get:async(id)=>{ hits.push(id); return {id}; },cooldown:createCooldown()});
  const { signal }=new AbortController(), ids=['a','old','new'], read=()=>hits.splice(0).sort();
  assert.deepEqual([await cards.check(ids,signal,false),read()],[3,['new','old']]);
  assert.deepEqual([await cards.check(ids,signal,true),read()],[3,['a','new','old']]);
  assert.deepEqual([(await cards.names(ids,signal)).size,read()],[3,['new']]);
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

test('one card the server fails on does not stop the others', async () => {
  const cooldown=createCooldown(), signal=new AbortController().signal;
  const got=await collectPortalDetails([1,2,3,4],{ peek:()=>null, cooldown, signal, read:async(id)=>{ if(id===1) throw { status:500 }; return {id}; } });
  assert.deepEqual([[...got.keys()],cooldown.why()],[[2,3,4],null]);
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

test('М12: the check asked again reads the next ten cards, not the same ones', async () => {
  const kept=new Map(), hits=[], opts={cached:(id,maxAge)=>(kept.has(id)&&now-kept.get(id).at<maxAge?kept.get(id):null),cooldown:createCooldown()};
  let now=Date.now();
  const cards=createCards({...opts,get:async(id)=>{ hits.push(id); kept.set(id,{at:now+hits.length}); return {id}; }});
  const { signal }=new AbortController(), ids=Array.from({length:25},(_,i)=>`p${i}`), again=async()=>{ now+=1000; const n=await cards.check(ids,signal,true); return [n,hits.splice(0).map((id)=>+id.slice(1)).sort((a,b)=>a-b)]; };
  const range=(a,b)=>Array.from({length:b-a},(_,i)=>a+i);
  assert.deepEqual(await again(),[10,range(0,10)]);
  assert.deepEqual(await again(),[20,range(10,20)]);
  // the last ones, then those read the longest ago
  assert.deepEqual(await again(),[25,[...range(0,5),...range(20,25)]]);
  assert.deepEqual(await again(),[25,range(5,15)]);
});
