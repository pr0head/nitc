import test from 'node:test';
import assert from 'node:assert/strict';
import { planArea } from '../src/plugins/area-planner.js';
const p=(lat,lng)=>({lat,lng,faction:'enl'});
const a=p(.005,.005), b=p(.002,.003), c=p(.002,.007), d=p(.008,.007), e=p(.008,.003);
const ring=[p(0,0),p(0,.01),p(.01,.01),p(.01,0)];
const options={mode:'star',anchor:a,available:()=>10,rules:{outLinks:8,linkRangeBaseM:2000,faction:'enl'}};
test('star uses the drawn contour, forming only fields around the chosen anchor',()=>{
  const result=planArea(ring,{portals:[a,b,c,d,e,p(.011,.005)]},options);
  assert.equal(result.total,5);
  assert.equal(result.anchor,a);
  assert.equal(result.candidates[0].length,4);
  assert.ok(result.candidates[0].every(f=>f.points.includes(a)));
});
test('star requires a portal in the region, and rays alone are not a plan',()=>{
  assert.equal(planArea(ring,{portals:[a,b,c]},{...options,anchor:p(.011,.005)}).error,'anchor');
  assert.deepEqual(planArea(ring,{portals:[a,b]},options).candidates,[]);
});
test('star reuses an existing friendly spoke without another throw',()=>{
  const result=planArea(ring,{portals:[a,b,c],links:[{a,b,faction:'enl'}]},options);
  const [field]=result.candidates[0];
  const k=field.points.findIndex((from,i)=>[from,field.points[(i+1)%3]].includes(a)&&[from,field.points[(i+1)%3]].includes(b));
  assert.ok(field.sides[k].live);
  assert.ok(!field.sides[k].step);
});
test('a live crossing prevents a proposed star wedge',()=>{
  const north=p(.0035,.002), south=p(.0035,.0045);
  const data={portals:[a,b,c],links:[{a:north,b:south,faction:'res'}]};
  assert.deepEqual(planArea(ring,data,options).candidates,[]);
});
test('outgoing slots and link range constrain real throws',()=>{
  const data={portals:[a,b,c].map(point=>({...point,level:1,resoCount:8}))};
  assert.deepEqual(planArea(ring,data,{...options,rules:{...options.rules,outLinks:0}}).candidates,[]);
  assert.deepEqual(planArea(ring,data,{...options,rules:{...options.rules,linkRangeBaseM:1}}).candidates,[]);
});
