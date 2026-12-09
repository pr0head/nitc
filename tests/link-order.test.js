import test from 'node:test';
import assert from 'node:assert/strict';
import { orderSteps, shorterOrder } from '../src/plugins/draw-linkorder.js';

const p=(key,lat,lng)=>({key,lat,lng});
const A=p('A',0,0),B=p('B',0,.01),C=p('C',.01,.005),I=p('I',.003,.005);
const edge=(from,to,step,len=10,seq)=>({from,to,id:[from.key,to.key].sort().join('|'),step,len,seq});
const world=(links,fieldList=[])=>({portals:[A,B,C,I],links,fieldList});
test('a triangle closed by separate links covers the next source even if it was not drawn as a field',()=>{
  const plan=world([edge(A,B,1),edge(B,C,2),edge(C,A,3),edge(I,A,4)]);
  const result=orderSteps(plan);
  assert.equal(result.steps[2].fields.length,1);
  assert.deepEqual(result.steps[3].bad,{by:3});
});
test('two links already on the map count towards a field closed by a new link',()=>{
  const plan=world([edge(C,A,1),edge(I,A,2)]);
  const result=orderSteps(plan,{links:[{a:A,b:B},{a:B,b:C}]});
  assert.equal(result.steps[0].fields.length,1);
  assert.deepEqual(result.steps[1].bad,{by:1});
});
test('the exact order within a visit survives pinning even when the first link is shorter',()=>{
  const plan=world([edge(A,C,1,10,2),edge(A,I,1,3,1)]);
  const result=orderSteps(plan,{links:[{a:A,b:B},{a:B,b:I},{a:B,b:C}]});
  assert.deepEqual(result.steps[0].links.map((e)=>e.to.key),['I','C']);
  assert.deepEqual(result.steps[0].fields.map((f)=>f.ps.find((p)=>p!==A&&p!==B).key),['I','C']);
});
test('a field that already exists blocks the source, not a throw from its vertex to inside',()=>{
  const plan=world([edge(I,A,1),edge(B,I,2)]);
  const result=orderSteps(plan,{fields:[{v:[A,B,C]}]});
  assert.deepEqual(result.steps[0].bad,{by:null});
  assert.equal(result.steps[1].bad,null);
});

test('shorter order merges visits and preserves the same links',()=>{
  const plan=world([edge(A,B,1),edge(C,B,2),edge(A,C,3)]);
  plan.order=orderSteps(plan);
  const route=shorterOrder(plan,{},A);
  assert.ok(route.walk<route.before.walk);
  assert.equal(route.steps.length,2);
  assert.deepEqual(route.steps.flatMap((s)=>s.links.map((e)=>e.id)).sort(),plan.links.map((e)=>e.id).sort());
});

test('shorter order cannot close an outer field before an interior throw',()=>{
  const plan=world([edge(I,A,1),edge(C,A,2)]);
  const data={links:[{a:A,b:B},{a:B,b:C}]};
  plan.order=orderSteps(plan,data);
  const route=shorterOrder(plan,data,C);
  assert.equal(route.steps[0].portal,I);
  assert.equal(route.steps.at(-1).portal,C);
});

test('shorter order preserves the inner field when links close two triangles on one side',()=>{
  const plan=world([edge(A,I,1,3,1),edge(A,C,2,10,2)]);
  const data={links:[{a:A,b:B},{a:B,b:I},{a:B,b:C}]};
  plan.order=orderSteps(plan,data);
  const route=shorterOrder(plan,data,A);
  assert.equal(route.steps.length,1);
  assert.deepEqual(route.steps[0].links.map((e)=>e.to.key),['I','C']);
});

test('route length includes the selected start and the visit for capture',()=>{
  const plan=world([edge(A,B,1)]);
  plan.order=orderSteps(plan);
  const route=shorterOrder(plan,{},C,[I]);
  assert.ok(route.walk>1000);
  assert.equal(route.walk,route.before.walk);
});

test('a blocked baseline is not replaced by a seemingly shorter route',()=>{
  const plan=world([edge(I,A,1)]);
  const data={fields:[{v:[A,B,C]}]};
  plan.order=orderSteps(plan,data);
  assert.equal(shorterOrder(plan,data,A),null);
});
