// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clusterExternalRows, firstSplitZoom } from '../src/ui/external-clusters.js';

const row = (n,x,y) => ({guid:String(n),lat:y,lng:x});
const project = p => ({x:p.lng,y:p.lat});
test('cluster nearby reference points with stable membership under pan and reordered input', () => {
  const points = [row(3,60,0),row(1,0,0),row(4,160,50),row(2,30,0)];
  const groups = clusterExternalRows(points, project);
  assert.deepEqual(groups.map(g=>g.rows.map(r=>r.guid)),[['1','2','3'],['4']]);
  assert.equal(groups[0].x,30);
  const pan = clusterExternalRows(points.reverse(),p=>({x:p.lng+200,y:p.lat-100}));
  assert.deepEqual(pan.map(g=>g.key),groups.map(g=>g.key));
});

test('visible cluster centres are separated; exact coincident points form a single cluster', () => {
  const rows = [row(1,0,0),row(2,0,0),row(3,30,25),row(4,100,49),row(5,130,48),row(6,100,10)];
  const groups = clusterExternalRows(rows,project);
  for (let i=0;i<groups.length;i++) for(let j=i+1;j<groups.length;j++)
    assert(Math.hypot(groups[i].x-groups[j].x,groups[i].y-groups[j].y)>=42);
  assert.equal(groups.flatMap(g=>g.rows).length,rows.length);
  assert.equal(clusterExternalRows([row(1,0,0),row(2,0,0)],project).length,1);
});

test('choose the first zoom that visibly splits a cluster; if unavailable offer its members', () => {
  const projectAt = (p,z) => ({x:p.lng*2**(z-15),y:p.lat*2**(z-15)});
  assert.equal(firstSplitZoom([row(1,0,0),row(2,12,0)],15,21,projectAt),17);
  assert.equal(firstSplitZoom([row(1,0,0),row(2,12,0)],15,16,projectAt),null);
  assert.equal(firstSplitZoom([row(1,0,0),row(2,0,0)],15,21,projectAt),null);
});
