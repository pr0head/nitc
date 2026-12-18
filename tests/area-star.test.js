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


test('finds a valid star by omitting nearby rays that cannot form a field', () => {
  const hub = p(.05,.05);
  const bounds = [p(.04,.04),p(.04,.06),p(.06,.06),p(.06,.04)];
  const fixture = {"pool":[{"lat":0.05240047695172445,"lng":0.05013631801590764},{"lat":0.04846887131640371,"lng":0.05393207264777248},{"lat":0.047789094623273874,"lng":0.04965235916219878},{"lat":0.05124211148213082,"lng":0.046607972158633666}],"links":[{"a":{"lat":0.05472374762967229,"lng":0.05285609594080597},"b":{"lat":0.05592868573404848,"lng":0.04645428272988647},"faction":"res"},{"a":{"lat":0.05379377995431423,"lng":0.05041127057094127},"b":{"lat":0.046979911690577865,"lng":0.044339574794285},"faction":"res"}]};
  const portals = [hub,...fixture.pool.map(q=>p(q.lat,q.lng))];
  const result = planArea(bounds, {portals,links:fixture.links}, {
    mode:'star', anchor:hub, available:()=>10, rules:{outLinks:8,linkRangeBaseM:160,faction:'enl'},
  });
  assert.equal(result.candidates[0]?.length,1);
  assert.deepEqual(new Set(result.candidates[0][0].points), new Set(portals.slice(0,3)));
});
