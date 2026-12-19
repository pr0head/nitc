import test from 'node:test';
import assert from 'node:assert/strict';
import { planArea } from '../src/plugins/area-planner.js';
import { starFields } from '../src/plugins/area-fields.js';
import { coordKey, linkKey } from '../src/game/link-rules.js';
import { areaRestrictions } from '../src/plugins/area-rules.js';
import { orderSteps } from '../src/plugins/draw-linkorder.js';
import { linkWorld } from '../src/plugins/link-world.js';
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


test('keeps both valid wedges after omitting a rim that makes an exterior field', () => {
  const keyed = p => ({...p, key:coordKey(p)});
  const hub = keyed(p(.05,.05));
  const bounds = [p(.04,.04),p(.04,.06),p(.06,.06),p(.06,.04)];
  const portals = [hub, ...[p(.05240048,.05013632), p(.04846887,.05393207),
    p(.04778909,.04965236), p(.05124211,.04660797)].map(keyed)];
  const links = [
    {a:p(.05472375,.05285610), b:p(.05592869,.04645428), faction:'res'},
    {a:p(.05379378,.05041127), b:p(.04697991,.04433957), faction:'res'},
  ];
  const data = {portals,links};
  const result = planArea(bounds, data, {
    mode:'star', anchor:hub, available:()=>10, rules:{outLinks:8,linkRangeBaseM:160,faction:'enl'},
  });
  const fields = result.candidates[0];
  const vertices = ps => ps.map(point => portals.indexOf(point)).sort();
  assert.deepEqual(fields.map(f => vertices(f.points)).sort(), [[0,1,3],[0,2,3]]);
  const throws = new Map();
  const fieldList = fields.map(({points:ps,sides}) => ({ps,edges:sides.map(({step,dir},i) => {
    const a=ps[i], b=ps[(i+1)%3], id=linkKey(a,b);
    const [from,to] = dir === 1 ? [a,b] : [b,a];
    if (step != null) throws.set(id,{id,from,to,step});
    return id;
  })}));
  const plan = {portals,fieldList,links:[...throws.values()]};
  assert.equal(plan.links.length, 5);
  assert.ok(areaRestrictions(data,8)(plan.links));
  const order = orderSteps(plan,data);
  assert.equal(order.lost, 0);
  assert.ok(order.steps.every(step => !step.bad));
  assert.deepEqual(linkWorld(plan,data).fields.map(f => vertices(f.ps)).sort(), [[0,1,3],[0,2,3]]);
});

test('a friendly rim is reused and does not add a throw or key', () => {
  const result = planArea(ring, {portals:[a,b,c], links:[{a:b,b:c,faction:'enl'}]}, options);
  assert.equal(result.candidates[0]?.length,1);
  const field = result.candidates[0][0];
  const rim = field.points.findIndex((src,i) => src!==a && field.points[(i+1)%3]!==a);
  assert.ok(field.sides[rim].live);
  assert.equal(field.sides.filter(side=>side.step).length,2);
});

test('star considers the same number of fields with a clockwise or counterclockwise contour', () => {
  for (const lat of [0,45,65,75,-55]) {
    const lng = 15, cos = Math.cos(lat*Math.PI/180);
    const hub = p(lat,lng);
    const contour = [p(lat-.02,lng-.02/cos),p(lat-.02,lng+.02/cos),
      p(lat+.02,lng+.02/cos),p(lat+.02,lng-.02/cos)];
    const portals = [hub, ...Array.from({length:6}, (_,i) =>
      p(lat + .008*Math.cos(i*Math.PI/3), lng + .008*Math.sin(i*Math.PI/3)/cos))];
    for (const reversed of [false,true]) {
      const area = reversed ? contour.slice().reverse() : contour;
      const snapshot = reversed ? portals.slice().reverse() : portals;
      const result = planArea(area, {portals:snapshot}, {...options,anchor:hub});
      assert.equal(result.candidates[0]?.length,6);
      assert.ok(result.candidates[0].every(field=>field.points.includes(hub)));
    }
  }
});

test('the first checked star survives interruption while trying alternative spokes', () => {
  const interruption = new Error('test deadline');
  let checked;
  const checkpoint = () => { if (checked) throw interruption; };
  assert.throws(() => starFields(a,[b,c,d,e],{portals:[a,b,c,d,e]},()=>true,
    options.available,options.rules,()=>false,checkpoint,fields=>{ checked = fields; }),
    error => error === interruption);
  assert.equal(checked?.length,4);
  assert.ok(checked.every(field=>field.points.includes(a)));
});

test('can omit a group of spokes when known links leave a gap in their rim', () => {
  const hub = p(.05,.05);
  const at = (bearing, radius) => p(.05 + radius*Math.sin(bearing), .05 + radius*Math.cos(bearing));
  const bounds = [p(.038,.038),p(.038,.062),p(.062,.062),p(.062,.038)];
  const portals = [hub, ...Array.from({length:12}, (_,i)=>at(i*Math.PI/6,.005))];
  const links = [0,1,3,4,2].map(i=>{
    const bearing = (i+.35+8*.013)*Math.PI/6;
    return {a:at(bearing,.0038),b:at(bearing,.0055),faction:'res'};
  });
  const result = planArea(bounds, {portals,links}, {
    ...options, anchor:hub, rules:{...options.rules, linkRangeBaseM:160},
  });
  assert.equal(result.candidates[0]?.length,8);
  assert.ok(result.candidates[0].every(field=>field.points.includes(hub)));
});

test('star returns a checked plan when the planner deadline expires', (t) => {
  let checks = 0;
  t.mock.method(performance, 'now', () => checks++);
  const data = {portals:[a,b,c,d,e]};
  const complete = planArea(ring, data, options).candidates[0];
  assert.equal(complete.length, 4);
  const end = checks;
  // Advance a deterministic clock by one unit per checkpoint, not wall time.
  // Some budget must expire after a legal plan was found but before search ends.
  let interrupted;
  for (let budget = 1; budget < end; budget++) {
    checks = 0;
    const result = planArea(ring, data, {...options, deepBudget:budget});
    if (result.budgetReached && result.candidates[0]?.length === complete.length) {
      interrupted = result;
      break;
    }
  }
  assert.ok(interrupted, 'no complete star survived an interrupted search');
  assert.deepEqual(interrupted.candidates[0], complete);
});

test('one incidental exterior field does not discard the two remaining star fields', () => {
  const hub = {...p(.05,.05), level:1, resoCount:8};
  const at = (bearing, radius, level) => {
    const rad = bearing * Math.PI / 180;
    return {...p(hub.lat + radius*Math.sin(rad),hub.lng + radius*Math.cos(rad)),level,resoCount:8};
  };
  const b = at(0,.003,8), c = at(17.5,.004,1), d = at(35,.003,8), e = at(185,.003,8);
  const bounds = [p(.03,.03),p(.03,.07),p(.07,.07),p(.07,.03)];
  // The hub cannot reach c, but its two existing links would form b–c–d
  // if the new b–d rim were thrown. Dropping that rim preserves both other wedges.
  const data = {portals:[hub,b,c,d,e],links:[{a:b,b:c,faction:'enl'},{a:c,b:d,faction:'enl'}]};
  const result = planArea(bounds, data, {
    ...options, anchor:hub, rules:{...options.rules, linkRangeBaseM:24},
  });
  const fields = result.candidates[0];
  assert.equal(fields?.length, 2);
  assert.ok(fields.every(field => field.points.includes(hub) && field.points.includes(e)));
  assert.ok(fields.some(field => field.points.includes(b)));
  assert.ok(fields.some(field => field.points.includes(d)));
});
