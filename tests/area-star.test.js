import test from 'node:test';
import assert from 'node:assert/strict';
import { planArea } from '../src/plugins/area-planner.js';
import { starFields } from '../src/plugins/area-fields.js';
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
  const portals = [hub, p(.05240048,.05013632), p(.04846887,.05393207),
    p(.04778909,.04965236), p(.05124211,.04660797)];
  const links = [
    {a:p(.05472375,.05285610), b:p(.05592869,.04645428), faction:'res'},
    {a:p(.05379378,.05041127), b:p(.04697991,.04433957), faction:'res'},
  ];
  const result = planArea(bounds, {portals,links}, {
    mode:'star', anchor:hub, available:()=>10, rules:{outLinks:8,linkRangeBaseM:160,faction:'enl'},
  });
  assert.equal(result.candidates[0]?.length,1);
  assert.deepEqual(new Set(result.candidates[0][0].points), new Set(portals.slice(0,3)));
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
