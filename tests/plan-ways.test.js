import test from 'node:test';
import assert from 'node:assert/strict';
import { planSteps } from '../src/plugins/plan-steps.js';
import { leaveOut, putOff, throwBack } from '../src/plugins/plan-ways.js';
import { randomWar, rng, walkSteps } from './fixtures/random-plans.js';
import { linkKey } from '../src/game/link-rules.js';

const at = (id, lat, lng, faction = 'res', more) => ({ id, name: id, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: 8, resoCount: 8, ...more });
const world = (portals, over = {}) => ({ portals, corners: [], links: [], fields: [], names: new Map(), ...over });
const line = (...v) => ({ type: 'polyline', latLngs: v.map(({ lat, lng }) => ({ lat, lng })) });
const tri = (...v) => ({ ...line(...v), type: 'polygon' });
const bads = (now) => new Set(now.total.bad.map((b) => b.e.id));

test('Ш12 the price of each way out is what the press brings; no throw gets impossible for it', () => {
  const seen = { off: 0, back: 0, out: 0, no: 0, behind: 0 };
  for (let seed = 1; seed <= 1500; seed++) {
    const r = rng(seed), war = randomWar(r), { input } = war, now = planSteps(input), open = now.steps.filter((s) => s.todo.length), tell = `seed ${seed}: `;
    if (!open.length) continue;
    const s = r.chance(0.6) ? open[0] : r.pick(open), e = r.pick(s.todo), i = now.steps.indexOf(s);
    for (const [name, way] of [['off', putOff(input, now, s, e)], ['back', throwBack(input, now, s, e)], ['out', leaveOut(input, now, e)]]) {
      if (way.why) { seen.no++; assert.ok(['last', 'cover', 'other', 'slots', 'range', 'covered'].includes(way.why), way.why); continue; }
      seen[name]++;
      const after = planSteps({ ...input, ...way.change }), t = after.steps.find((x) => x.links.some((q) => q.id === e.id));
      assert.equal(after.total.fields - now.total.fields, way.fields, tell + name);
      assert.ok(after.total.bad.length <= now.total.bad.length, tell + name + ' makes throws impossible');
      // and what comes of it when the list is walked
      const [was, then] = [{}, {}], went = walkSteps(war, after.steps, bads(after), then);
      walkSteps(war, now.steps, bads(now), was);
      assert.equal(then.fields - was.fields, way.fields, tell + name + ' on the spot');
      if (name === 'out') { assert.equal(t, undefined); continue; }
      assert.equal(went, '', tell + name);
      assert.equal(t.links.find((q) => q.id === e.id).from.key, name === 'off' ? s.portal.key : e.to.key, tell + name);
      // what stood before the open step stands before it
      assert.deepEqual(after.steps.flatMap((x) => x.links).map((q) => q.id).slice(0, now.steps.slice(0, i).flatMap((x) => x.links).length), now.steps.slice(0, i).flatMap((x) => x.links).map((q) => q.id), tell + name);
      if (name !== 'off') continue;
      assert.deepEqual(t.links.map((q) => q.id), [e.id], tell);
      const later = after.steps.slice(after.steps.indexOf(t) + 1).filter((x) => x.todo.length);
      if (way.behind) { seen.behind++; assert.ok(later.length && now.steps.includes(way.behind), tell); } else assert.deepEqual(later, [], tell + 'not the end');
    }
  }
  assert.ok(seen.off > 500 && seen.back > 500 && seen.out > 900 && seen.no > 60 && seen.behind > 50, JSON.stringify(seen));
});

test('Ш13 put off: where the most of the plan is left, then as late as it goes; or why it can\'t be', () => {
  const [A, B, C, D] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('D', 2, 5)];
  // D is under the field once it is closed: its throws can't wait for that
  const shapes = [{ ...line(D, A), nitc: { dir: [1], step: [1] } }, { ...tri(A, B, C), nitc: { dir: [1, 0, 1], step: [2, 3, 3] } }];
  const input = { shapes, faction: 'res', data: world([A, B, C, D]) }, now = planSteps(input);
  const s = now.steps.find((x) => x.portal.name === 'D'), e = s.todo[0];
  const way = putOff(input, now, s, e), last = now.steps.at(-1);
  assert.deepEqual([way.behind?.portal.name, way.fields], ['A', 0]);
  // the last throw of all has nowhere to go
  assert.deepEqual(putOff(input, now, last, last.todo[0]).why, undefined); // behind its other one
  assert.equal(putOff({ ...input, thrown: [linkKey(C, B)] }, ...(([n]) => [n, n.steps.at(-1), n.steps.at(-1).todo[0]])([planSteps({ ...input, thrown: [linkKey(C, B)] })])).why, 'last');
  // right before the field closes
  const close = { ...input, thrown: [linkKey(A, B), linkKey(B, C)] }, then = planSteps(close), d = then.steps.find((x) => x.portal.name === 'D');
  assert.equal(putOff(close, then, d, d.todo[0]).why, 'cover');
  assert.equal(putOff(close, then, d, d.todo[0]).n, then.steps.at(-1).n);
});

test('from the other end: beside the other throws of that portal; or why it can\'t be', () => {
  const [A, B, C, D] = [at('A', 0, 0), at('B', 0, 10), at('C', 8, 5), at('D', 20, 5)];
  const input = { shapes: [line(A, B), line(B, C), line(C, D)], faction: 'res', data: world([A, B, C, D]) }, now = planSteps(input);
  const s = now.steps.find((x) => x.todo.length), e = s.todo[0];
  const way = throwBack(input, now, s, e), after = planSteps({ ...input, ...way.change }), mine = after.steps.filter((x) => x.portal.key === e.to.key);
  assert.equal(mine.length, 1);
  const far = (level) => { const F = at('F', 0, 900, 'res', { level }), it = { shapes: [{ ...line(A, F), nitc: { dir: [1] } }], faction: 'res', data: world([A, F]) }, n = planSteps(it), q = n.steps[0]; return throwBack(it, n, q, q.todo[0]).why; };
  assert.deepEqual([far(1), far(8)], ['range', undefined]);
  const hub = at('H', 0, 0), rim = Array.from({ length: 9 }, (_, i) => at('R' + i, 5 * Math.cos(i), 8 * Math.sin(i)));
  const star = { shapes: rim.map((p, i) => ({ ...line(hub, p), nitc: { dir: [i < 8 ? 1 : 0] } })), faction: 'res', data: world([hub, ...rim]) }, n = planSteps(star);
  const last = n.steps.find((x) => x.portal.name === 'R8');
  assert.equal(throwBack(star, n, last, last.todo[0]).why, 'slots');
});
