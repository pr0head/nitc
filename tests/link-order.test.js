import test from 'node:test';
import assert from 'node:assert/strict';
import { orderSteps } from '../src/plugins/draw-linkorder.js';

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
