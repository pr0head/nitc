import test from 'node:test';
import assert from 'node:assert/strict';
import { denseFields } from '../src/plugins/area-fields.js';
import { planArea } from '../src/plugins/area-planner.js';
import { orderSteps, shorterOrder } from '../src/plugins/draw-linkorder.js';

import { sameAreaFields } from '../src/plugins/area-plan-save.js';
import { areaRestrictions } from '../src/plugins/area-rules.js';

const coords=[[38.032646,-78.477578],[38.032572,-78.47745],[38.03219,-78.477417],[38.03215,-78.478055],[38.03187,-78.47712],[38.031802,-78.476889],[38.031918,-78.478089],[38.03165,-78.47841],[38.031536,-78.478708],[38.031893,-78.479082],[38.031796,-78.479439],[38.031222,-78.478759],[38.031561,-78.477668],[38.03156,-78.47735],[38.03153,-78.4771],[38.0314,-78.4776],[38.031164,-78.477325],[38.03114,-78.47704]];
const pairs=[[0,1],[0,10],[1,2],[1,3],[1,4],[1,5],[1,6],[1,9],[1,10],[1,11],[1,12],[1,13],[1,14],[1,15],[1,17],[2,13],[2,15],[3,6],[3,9],[3,10],[4,5],[4,14],[5,14],[5,17],[6,7],[6,10],[6,11],[7,8],[7,10],[7,11],[8,10],[8,11],[9,10],[10,11],[11,12],[11,15],[11,16],[11,17],[12,15],[13,15],[13,17],[14,17],[15,16],[15,17],[16,17]];
const portals=coords.map(([lat,lng],id)=>({id,key:String(id).padStart(2,'0'),lat,lng,level:6,resoCount:8}));
const data={portals,links:[],fields:[]};
const rules={outLinks:8,linkRangeBaseM:160};
const pair=(a,b)=>a<b?a+'|'+b:b+'|'+a;

function check(fields) {
  const links=new Map();
  for(const f of fields) for(let i=0;i<3;i++) {
    const a=f.points[i], b=f.points[(i+1)%3], k=pair(a.key,b.key);
    const {dir,step}=f.sides[i];
    const [from,to]=dir===1 ? [a,b] : [b,a];
    if(links.has(k)) assert.deepEqual(links.get(k),{id:k,from,to,step});
    else links.set(k,{id:k,from,to,step});
  }
  const plan={portals,links:[...links.values()],fieldList:fields.map(({points:ps})=>
    ({ps,edges:ps.map((p,i)=>pair(p.key,ps[(i+1)%3].key))}))};
  const order=orderSteps(plan,data);
  assert.equal(order.lost,0);
  assert.ok(order.steps.every((s)=>!s.bad));
  assert.equal(order.steps.flatMap((s)=>s.fields).length,40);
  const outgoing=new Map();
  for(const {from} of links.values()) outgoing.set(from.id,(outgoing.get(from.id)||0)+1);
  assert.ok([...outgoing.values()].every((n)=>n<=rules.outLinks));
  const optimized=shorterOrder({...plan,order},data,portals.at(-1));
  assert.ok(optimized.walk<=optimized.before.walk);
  const scheduled=optimized.steps.flatMap((s,step)=>s.links.map((e,seq)=>({...e,step,seq})));
  assert.equal(scheduled.length,45);
  assert.equal(new Set(scheduled.map((e)=>e.id)).size,45);
  assert.ok(areaRestrictions(data,rules.outLinks)(scheduled));
  const replayed=orderSteps({...plan,links:scheduled},data);
  assert.ok(replayed.steps.every((s)=>!s.bad));
  assert.equal(replayed.lost,0);
  assert.ok(sameAreaFields({order},{order:replayed}));
  return links.size;
}

test('closes all forty fields on the reference set of forty-five links without a prescribed order',()=>{
  const permitted=new Set(pairs.map(([a,b])=>pair(a,b)));
  const variants=denseFields(portals,data,(a,b)=>permitted.has(pair(a.id,b.id)),()=>0,rules);
  assert.equal(variants[0].length,40);
  assert.equal(check(variants[0]),45);
});
test('maximum fields reaches forty over the same eighteen portals without a prescribed graph',()=>{
  const [s,n,w,e]=[Math.min(...coords.map(p=>p[0]))-.001,Math.max(...coords.map(p=>p[0]))+.001,
    Math.min(...coords.map(p=>p[1]))-.001,Math.max(...coords.map(p=>p[1]))+.001];
  const ring=[[s,w],[s,e],[n,e],[n,w]].map(([lat,lng])=>({lat,lng}));
  const {candidates}=planArea(ring,data,{mode:'fields',rules});
  assert.equal(candidates[0].length,40);
  assert.equal(check(candidates[0]),45);
});
