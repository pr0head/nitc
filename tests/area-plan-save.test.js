import test from 'node:test';
import assert from 'node:assert/strict';
import { pinAreaPlan, sameAreaFields } from '../src/plugins/area-plan-save.js';

const portal = (key) => ({key});
const A=portal('A'), B=portal('B'), C=portal('C'), D=portal('D');
const shape = () => ({type:'polygon',latLngs:[],nitc:{live:[true,null,null]}});

test('saving writes the order and direction on every side of a shared edge',()=>{
  const first=shape(), second=shape(), draft=[first,second];
  const shared={from:A,sides:[{s:first,i:2,first:C},{s:second,i:1,first:A}]};
  const other={from:C,sides:[{s:first,i:1,first:C}]};
  const captured={id:'D',name:'D',lat:42,lng:32,level:6};
  const saved=pinAreaPlan(draft,[{links:[shared]},{links:[other]}],[captured]);
  const loaded=JSON.parse(JSON.stringify(saved));
  assert.equal(loaded[0].nitc.dir[2],0);
  assert.equal(loaded[1].nitc.dir[1],1);
  assert.equal(loaded[0].nitc.seq[2],1);
  assert.equal(loaded[1].nitc.seq[1],1);
  assert.equal(loaded[0].nitc.step[1],2);
  assert.equal(loaded[0].nitc.seq[1],2);
  assert.equal(loaded[0].nitc.live[0],true);
  assert.deepEqual(loaded[0].nitc.capture,[{id:'D',name:'D',lat:42,lng:32}]);
  assert.deepEqual(first.nitc,{live:[true,null,null]});
});

test('same visit retains separate ordinals for throws',()=>{
  const first=shape();
  const links=[{from:A,sides:[{s:first,i:2,first:A}]},{from:A,sides:[{s:first,i:1,first:A}]}];
  const [saved]=pinAreaPlan([first],[{links}]);
  assert.deepEqual(saved.nitc.step.slice(1),[1,1]);
  assert.deepEqual(saved.nitc.seq.slice(1),[2,1]);
});

const made = (...fields) => ({order:{steps:fields.map((ps)=>({fields:[{ps}]}))}});

test('saving compares actual field identities rather than their count',()=>{
  assert.equal(sameAreaFields(made([A,B,C]),made([A,B,D])),false);
  assert.equal(sameAreaFields(made([A,B,C],[A,C,D]),made([D,C,A],[C,B,A])),true);
  assert.equal(sameAreaFields(made([A,B,C]),made()),false);
});
