import test from 'node:test';
import assert from 'node:assert/strict';
import { areaScenario, planArea } from '../src/plugins/area-planner.js';

const p = (id,lat,lng,faction) => ({id,lat,lng,faction,level:5,resoCount:8});
const a=p('a',-.001,-.002,'res'), b=p('b',-.001,.002,'res'), c=p('c',.002,0,'enl');
const x=p('x',.004,0,'enl'), y=p('y',-.003,-.003,'enl'), z=p('z',-.003,.003,'enl');
const contour = [p(0,-.002,-.0025),p(1,-.002,.0025),p(2,.003,.0025),p(3,.003,-.0025)];
const enemyLink = {a:c,b:x,faction:'enl'}, outsideLink = {a:y,b:z,faction:'enl'};
const enemyField = {v:[c,x,y],faction:'enl'}, outsideField = {v:[x,y,z],faction:'enl'};

test('a saved contour can reopen before the first map response', () => {
  assert.deepEqual(areaScenario(contour, null, 'res', false),
    { data: null, targets: [], starts: [], enemies: [] });
});

test('leaving enemy portals untouched keeps their links and excludes them from the plan', () => {
  const snapshot = {portals:[a,b,c,x],links:[enemyLink,outsideLink],fields:[enemyField,outsideField]};
  const result = areaScenario(contour,snapshot,'res',false);
  assert.deepEqual(result.data.portals,[a,b,x]);
  assert.deepEqual(result.data.links,snapshot.links);
  assert.deepEqual(result.data.fields,snapshot.fields);
  assert.deepEqual(result.targets,[]);
  assert.deepEqual(result.enemies,[c]);
  assert.equal(planArea(contour,result.data,{mode:'fields'}).candidates.length,0);
});

test('capture includes the enemy vertex without discarding unrelated obstacles', () => {
  const snapshot = {portals:[a,b,c,x],links:[enemyLink,outsideLink],fields:[enemyField,outsideField]};
  const result = areaScenario(contour,snapshot,'res',true);
  assert.deepEqual(result.targets,[c]);
  assert.deepEqual(result.data.links,[outsideLink]);
  assert.deepEqual(result.data.fields,[outsideField]);
  assert.deepEqual(result.data.portals[2],{...c,faction:'res',level:0,resoCount:null});
  assert.equal(snapshot.portals[2].faction,'enl');
  assert.equal(snapshot.links.length,2);
  assert.ok(planArea(contour,{...result.data,fields:[]},{mode:'fields'}).candidates.length>0);
});

test('without a confirmed team the capture mode never removes links', () => {
  const snapshot = {portals:[a,b,c],links:[enemyLink],fields:[enemyField]};
  const result = areaScenario(contour,snapshot,null,true);
  assert.deepEqual(result.targets,[]);
  assert.deepEqual(result.data,snapshot);
});

test('capture matches exported vertex IDs without needing the same coordinate precision',()=>{
  const nearby={...c,lat:c.lat+0.0000002};
  const other={...c,id:'other'};
  const affected={a:nearby,b:x,faction:'enl'}, unrelated={a:other,b:x,faction:'enl'};
  const snapshot={portals:[a,b,c,x],links:[affected,unrelated],fields:[]};
  const result=areaScenario(contour,snapshot,'res',true);
  assert.deepEqual(result.data.links,[unrelated]);
});

test('friendly and unknown edges remain blockers even when they touch a capture target',()=>{
  const friendly={a:c,b:x,faction:'res'}, unknown={a:c,b:z};
  const result=areaScenario(contour,{portals:[a,b,c,x],links:[friendly,unknown]},'res',true);
  assert.deepEqual(result.data.links,[friendly,unknown]);
  assert.deepEqual(result.data.fields,[]);
});
