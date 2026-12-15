import test from 'node:test';
import assert from 'node:assert/strict';
import { deepFields, refineFaces } from '../src/plugins/area-fields.js';
import { greatArc } from '../src/map/geo.js';
const p = (lat,lng) => ({lat,lng});
const square = [p(0,0),p(0,.01),p(.01,.01),p(.01,0)];
const graph = [[0,1],[1,2],[2,3],[0,3]].map(([i,j])=>({i,j,id:i+'|'+j,arc:greatArc([square[i].lat,square[i].lng],[square[j].lat,square[j].lng])}));
const fill = (portals,allowed) => refineFaces(graph, portals, allowed, ()=>false, ()=>100, ()=>{}, portals.map(()=>1000));
test('close a convex bounded hole with one diagonal, never crossing another diagonal', () => {
  const edges = fill(square,()=>true);
  assert.equal(edges.length,5);
  assert.ok(['0|2','1|3'].includes(edges.at(-1).id));
});
test('leave the hole if neither diagonal is allowed', () => {
  assert.deepEqual(fill(square,()=>false),graph);
});
test('connect an eligible unused interior portal into the mesh', () => {
  const edges = fill([...square,p(.004,.006)],()=>true);
  assert.equal(edges.filter(e=>e.i===4 || e.j===4).length,4);
});

test('deep planner emits actual fields rather than drawing a pentagon over an opening', () => {
  const shape = [p(0,0),p(0,.01),p(.006,.014),p(.012,.008),p(.01,0)];
  const side = (a,b) => [shape.indexOf(a),shape.indexOf(b)].sort().join('|');
  const perimeter = new Set(['0|1','1|2','2|3','3|4','0|4']);
  const existing = (a,b) => perimeter.has(side(a,b));
  const links = shape.map((a,i)=>({a,b:shape[(i+1)%shape.length]}));
  const rules = {outLinks:8,linkRangeBaseM:160};
  const fields = deepFields(shape,{links,fields:[]},()=>true,()=>0,rules,existing,()=>{},true);
  assert.equal(fields.length,3);
  assert.ok(fields.every(f=>f.points.length===3 && f.sides.some(s=>s.step)));
  for (const f of fields) for (let i=0;i<3;i++) {
    assert.equal(!!f.sides[i].live,existing(f.points[i],f.points[(i+1)%3]));
  }
  assert.deepEqual(deepFields(shape,{links,fields:[]},()=>false,()=>0,rules,existing,()=>{},true),[]);
});