import test from 'node:test';
import assert from 'node:assert/strict';
import { planArea } from '../src/plugins/area-planner.js';
import { deepFields } from '../src/plugins/area-fields.js';
import { areaRestrictions } from '../src/plugins/area-rules.js';
import { orderSteps } from '../src/plugins/draw-linkorder.js';

const p = (lat, lng) => ({ lat, lng });
const a = p(0,0), b = p(0,.01);
const one = p(.002,.005), two = p(.004,.005), three = p(.006,.005);
const ring = [p(-.001,-.001), p(-.001,.011), p(.008,.011), p(.008,-.001)];
const portals = [a,b,one,two,three,p(.01,.02)];
const base = (c) => c.base.includes(a) && c.base.includes(b);

test('finds three genuine nested layers sharing a single base', () => {
  const r = planArea(ring, { portals });
  assert.equal(r.total,5);
  assert.deepEqual(r.candidates.find(base).chain, [one,two,three]);
});
test('rejects a bow tie and zero-area contour', () => {
  for (const shape of [[ring[0],ring[2],ring[1],ring[3]], [p(0,0),p(0,.01),p(0,.02)]]) {
    assert.equal(planArea(shape,{portals}).error,'ring');
  }
});
test('disallows base across a concave notch even with endpoints inside', () => {
  const notch = [p(-.001,-.001),p(-.001,.004),p(.001,.004),p(.001,.006),
    p(-.001,.006),p(-.001,.011),p(.008,.011),p(.008,-.001)];
  const r = planArea(notch,{portals});
  assert.equal(r.total,5);
  assert.ok(!r.candidates.some(base));
});
test('does not propose an existing link again', () => {
  assert.ok(!planArea(ring,{portals,links:[{a,b}]}).candidates.some(base));
});
test('does not use a base intersected by a live link', () => {
  const links=[{a:p(-.0009,.005),b:p(.007,.005)}];
  assert.ok(!planArea(ring,{portals,links}).candidates.some(base));
});
test('bounded search reports when it samples the available bases', () => {
  const many=Array.from({length:64},(_,i)=>p(.0005+(i%8)*.0004,.001+Math.floor(i/8)*.0008));
  const result=planArea(ring,{portals:many});
  assert.equal(result.total,64);
  assert.equal(result.used,60);
  assert.equal(result.limited,true);
});

function edgeBetween(field, p, q) {
  return field.points.some((a,i) => {
    const b=field.points[(i+1)%3];
    return (a===p && b===q) || (a===q && b===p);
  });
}

test('maximum fields links interior portals and beats a shared-base stack', () => {
  const layers=planArea(ring,{portals}).candidates[0];
  const fields=planArea(ring,{portals},{mode:'fields'}).candidates[0];
  assert.equal(layers.chain.length,3);
  assert.equal(fields.length,7);
  assert.ok(fields.some((f)=>edgeBetween(f,one,two)));
  assert.ok(fields.some((f)=>edgeBetween(f,two,three)));
  const steps=new Map();
  for (const f of fields) for (let i=0;i<3;i++) {
    const {dir,step}=f.sides[i];
    const a=portals.indexOf(f.points[i]), b=portals.indexOf(f.points[(i+1)%3]);
    const edge=(dir===1 ? [a,b] : [b,a]).join('>');
    if (steps.has(step)) assert.equal(steps.get(step),edge);
    steps.set(step,edge);
  }
  assert.equal(steps.size,9);
});
test('maximum fields rejects a blocked interior link', () => {
  const links=[{a:p(.003,.003),b:p(.003,.007)}];
  const result=planArea(ring,{portals,links},{mode:'fields'});
  assert.ok(result.candidates.every((fs)=>fs.every((f)=>!edgeBetween(f,one,two))));
});
test('maximum fields can build a single legal triangle', () => {
  const result=planArea(ring,{portals:[a,b,three]},{mode:'fields'});
  assert.equal(result.candidates[0].length,1);
});

test('closes a field with a friendly side without scheduling that side', () => {
  const rules={outLinks:8,linkRangeBaseM:160,faction:'a'};
  const data={portals:[a,b,three],links:[{a,b,faction:'a'}]};
  const result=planArea(ring,data,{mode:'fields',rules});
  assert.ok(result.candidates.length);
  for (const [field] of result.candidates) {
    const live=field.sides.filter((edge)=>edge.live);
    assert.deepEqual(live,[{live:true,dir:null,step:null}]);
    assert.deepEqual(field.sides.filter((edge)=>!edge.live).map((edge)=>edge.step).sort(),[1,2]);
  }
  assert.equal(planArea(ring,{...data,links:[{a,b,faction:'b'}]},{mode:'fields',rules}).candidates.length,0);
  assert.equal(planArea(ring,{...data,fields:[{v:[a,b,three],faction:'a'}]},{mode:'fields',rules}).candidates.length,0);
});

test('adds fields without sacrificing the deepest stack in a wider contour', () => {
  const point = ([x,y]) => p((745-y)/100000,x/100000);
  const outline=[[178,51],[1136,225],[1270,722],[451,780],[12,611]].map(point);
  const marks=[[219,181],[229,248],[266,378],[300,616],[326,174],[442,332],
    [572,373],[447,468],[420,518],[460,575],[759,496],[972,477]].map(point);
  const result=planArea(outline,{portals:marks});
  const basePlan=result.candidates[0];
  const extended=result.extras.find(({depth,fields})=>depth===basePlan.chain.length && fields.length>depth);
  assert.equal(basePlan.chain.length,6);
  assert.ok(extended);
  assert.ok(extended.fields.some((f)=>!f.points.includes(basePlan.base[0]) || !f.points.includes(basePlan.base[1])));
});

test('connects the inner vertices and covers all twelve portals in the second contour', () => {
  const point = ([x,y]) => p((760-y)/100000,x/100000);
  const outline=[[117,119],[314,104],[971,184],[994,538],[776,653],[350,726],[132,592]].map(point);
  const marks=[[207,182],[217,249],[254,379],[288,617],[314,175],[430,333],
    [560,374],[435,469],[407,519],[448,577],[747,497],[959,478]].map(point);
  const result=planArea(outline,{portals:marks});
  const extended=result.extras.find(({depth,fields})=>depth===6 && fields.length>=15 &&
    new Set(fields.flatMap((f)=>f.points)).size===12 && fields.some((f)=>edgeBetween(f,marks[5],marks[6])));
  assert.ok(extended);
});

test('an existing field blocks outgoing but not incoming to a covered portal', () => {
  const field = [p(0,0),p(0,.01),p(.01,.005)];
  const inner = p(.003,.005);
  const allowed = areaRestrictions({fields:[{v:field}]},8);
  assert.equal(allowed([{from:inner,to:field[0]}]),false);
  assert.equal(allowed([{from:field[0],to:inner}]),true);
});
test('existing links consume slots, cannot be thrown twice and block crossing', () => {
  const a=p(0,0), b=p(.01,.01), c=p(0,.01), d=p(.01,0), e=p(.02,0);
  const data={links:[{a,b}]};
  assert.equal(areaRestrictions(data,1)([{from:a,to:e}]),false);
  assert.equal(areaRestrictions(data,8)([{from:b,to:a}]),false);
  assert.equal(areaRestrictions(data,8)([{from:c,to:d}]),false);
  assert.equal(areaRestrictions(data,8)([{from:e,to:a}]),true);
});

test('wide search uses portals omitted by the baseline and respects a live obstacle', () => {
  const p=(lat,lng)=>({lat,lng});
  const ring=[p(47,39),p(47,39.01),p(47.01,39.01),p(47.01,39)];
  let seed=42;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  const portals=Array.from({length:220},(_,id)=>({...p(47.0001+.0098*rand(),39.0001+.0098*rand()),id,level:6,resoCount:8,key:String(id)}));
  const data={portals,links:[{a:p(47.0001,39.005),b:p(47.0099,39.005),faction:'enl'}],fields:[]};
  const rules={outLinks:8,linkRangeBaseM:160};
  const {total,used,candidates}=planArea(ring,data,{mode:'fields',rules});
  assert.equal(total,220);
  assert.equal(used,220);
  const fields=candidates[0];
  const coverage=(fs)=>new Set(fs.flatMap((f)=>f.points));
  const baseline=candidates.find((fs)=>coverage(fs).size===60);
  assert.ok(baseline);
  const before=coverage(baseline), after=coverage(fields);
  assert.ok(after.size>200);
  assert.ok([...after].some((point)=>!before.has(point)));

  const links=new Map();
  const pair=(a,b)=>a<b ? a+'|'+b : b+'|'+a;
  for (const f of fields) for (let i=0; i<3; i++) {
    const a=f.points[i], b=f.points[(i+1)%3], k=pair(a.key,b.key);
    const {dir,step}=f.sides[i];
    const [from,to]=dir===1 ? [a,b] : [b,a];
    const link={id:k,from,to,step};
    if (links.has(k)) assert.deepEqual(links.get(k),link);
    else links.set(k,link);
  }
  const plan={portals,links:[...links.values()],fieldList:fields.map(({points:ps})=>
    ({ps,edges:ps.map((p,i)=>pair(p.key,ps[(i+1)%3].key))}))};
  assert.ok(areaRestrictions(data,rules.outLinks)(plan.links));
  const order=orderSteps(plan,data);
  assert.equal(order.lost,0);
  assert.ok(order.steps.every((step)=>!step.bad));
  assert.equal(order.steps.flatMap((step)=>step.fields).length,fields.length);
});

test('deep search reaches portals outside the fast pool without crossing the existing link', () => {
  const ring=[p(55.74,37.57),p(55.74,37.61),p(55.77,37.61),p(55.77,37.57)];
  let seed=414;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  const portals=Array.from({length:270},(_,id)=>({
    ...p(55.741+.028*rand(),37.571+.038*rand()),id,key:String(id),level:6,resoCount:8,
  }));
  const data={portals,links:[{a:p(55.7401,37.59),b:p(55.7699,37.59),faction:'enl'}]};
  const rules={outLinks:8,linkRangeBaseM:160};
  const baseline=planArea(ring,data,{mode:'fields',rules});
  const updates=[];
  const result=planArea(ring,data,{mode:'fields',rules,deep:true,baseline,allFirst:true,deepBudget:10000,progress:(value)=>updates.push(value)});
  assert.equal(baseline.used,256);
  assert.deepEqual(updates,[{used:270,total:270}]);
  assert.equal(result.limited,false);
  const fields=result.candidates[0];
  const links=new Map();
  for (const {points,sides} of fields) for (let i=0;i<3;i++) {
    const a=points[i], b=points[(i+1)%3], k=[a.key,b.key].sort().join('|');
    const {dir,step}=sides[i];
    links.set(k,{id:k,from:dir===1?a:b,to:dir===1?b:a,step});
  }
  assert.ok(areaRestrictions(data,rules.outLinks)([...links.values()]));
  const order=orderSteps({portals,links:[...links.values()],fieldList:fields.map(({points:ps})=>
    ({ps,edges:ps.map((a,i)=>[a.key,ps[(i+1)%3].key].sort().join('|'))}))},data);
  assert.equal(order.lost,0);
  assert.ok(order.steps.every((step)=>!step.bad));
  assert.ok(fields.length>baseline.candidates[0].length);
  assert.ok(new Set(fields.flatMap((f)=>f.points)).size>256);
});

test('deep search reports only completed coverage at its deadline', () => {
  const baseline={used:3,candidates:[]}, updates=[];
  const data={portals:[a,b,one,two,three]};
  const result=planArea(ring,data,{mode:'fields',deep:true,baseline,deepBudget:0,progress:(value)=>updates.push(value)});
  assert.equal(result.budgetReached,true);
  assert.equal(result.used,3);
  assert.equal(result.total,5);
  assert.deepEqual(result.candidates,[]);
  assert.deepEqual(updates,[]);
});

test('full layer pass can find a base even after an empty quick result', () => {
  const portals = [a,b,one,two,three];
  const result = planArea(ring, { portals }, {
    mode: 'layers', deep: true, allFirst: true, baseline: { used: 2, candidates: [] },
  });
  assert.equal(result.used, portals.length);
  assert.ok(result.candidates.some((c) => c.chain.length >= 2));
});

test('refinement considers non-local links even when the fast pool already counted every portal', () => {
  const anchors = [p(0,0),p(.015,0),p(.006,.025)];
  const all = anchors.flatMap((a) => [a,...Array.from({ length: 33 }, (_,i) =>
    p(a.lat + .00005*(1 + Math.floor(i/6)),a.lng + .00005*(1 + i%6)))]);
  const data = { portals: all };
  const permitted = (a,b) => anchors.includes(a) && anchors.includes(b);
  const rules = { outLinks: 8, linkRangeBaseM: 30000 };
  const never = () => false, check = () => {};
  assert.equal(deepFields(all,data,permitted,()=>0,rules,never,check).length,0);
  const fields = deepFields(all,data,permitted,()=>0,rules,never,check,true);
  assert.equal(fields.length,1);
  assert.deepEqual(new Set(fields[0].points),new Set(anchors));
});

test('the 102-portal full-pool pass actually runs and a wide pass can use all 300 portals', () => {
  const bounds = [p(-.001,-.001),p(-.001,.031),p(.031,.031),p(.031,-.001)];
  let seed = 2;
  const random = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);
  const all = Array.from({ length: 300 }, () => p(.001 + random()*.028,.001 + random()*.028));
  for (const n of [102,300]) {
    const data = { portals: all.slice(0,n) };
    const mode = 'fields';
    const baseline = planArea(bounds,data,{ mode });
    assert.equal(baseline.used,Math.min(n,256));
    assert.equal(baseline.linkSearchLimited,true);
    const deep = planArea(bounds,data,{ mode, baseline, deep:true, allFirst:true });
    assert.equal(deep.used,n);
    assert.ok(deep.candidates.some((fields) => new Set(fields.flatMap((f) => f.points)).size === n));
    assert.ok(deep.candidates[0].length > baseline.candidates[0].length);
  }
});

test('deadline during optional refinement keeps the valid plan and reports the time limit', (t) => {
  const bounds = [p(0,0),p(0,.02),p(.02,.02),p(.02,0)];
  const portals = Array.from({length:101}, (_,i) => ({
    ...p(.002 + .001*Math.floor(i/11) + i*1e-8, .002 + .001*(i%11) + i*1e-8), faction:'enl',
  }));
  t.mock.method(performance, 'now', () => new Error().stack.includes('refineFaces') ? 100 : 0);
  const result = planArea(bounds, {portals}, {
    mode:'fields', rules:{outLinks:8,linkRangeBaseM:2000,faction:'enl'}, available:()=>10,
    deep:true, baseline:{used:101,candidates:[]}, allFirst:true, deepBudget:50,
  });
  assert.equal(result.budgetReached,true);
  assert.equal(result.used,101);
  assert.ok(result.candidates[0].length > 0);
});
