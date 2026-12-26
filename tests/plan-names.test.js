// The names of the plan's portals kept on the device: after a reload with no map there they are there all the same
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStorage } from './fixtures/storage.js';
import { createBus } from './fixtures/tabs.js';
const { createPlanNames } = await import('../src/state/plan-names.js');
const { createPlanStore } = await import('../src/state/plan-store.js');
const { createPlanMarks } = await import('../src/state/plan-marks.js');
const { createSkyMarks, SKY_KEY } = await import('../src/plugins/sky-ask.js');
const { createPortalNames } = await import('../src/plugins/portal-names.js');

const at = (i) => ({ id: 'id' + i, name: `Портал ${i}`, lat: 55 + i / 1000, lng: 37 }), bare = ({ lat, lng }) => ({ lat, lng });
const engine = (portals) => ({ getData: () => (portals ? { portals } : null) });

test('М15: the names come back without the map, the map\'s own are stronger, another plan has none of them', () => {
  const { storage } = createStorage().openTab(), kept = () => createPlanNames({ storage, bus: createBus() }), spots = [1, 2, 3].map((i) => bare(at(i)));
  const first = createPortalNames(engine([at(1), at(2), at(9)]), { kept: kept() });
  first.recall('p'); first.keep('p', spots);
  const text = storage.getItem('nitc.names');
  assert.ok(!text.includes('Портал 9'), 'of the plan alone');
  const dead = createPortalNames(engine(null), { kept: kept() });
  assert.equal(dead.at(spots[0]), undefined);
  dead.recall('p');
  assert.deepEqual([dead.at(spots[0]), dead.at(spots[1]).name, dead.at(spots[2])], [{ id: 'id1', name: 'Портал 1' }, 'Портал 2', undefined]);
  dead.keep('p', spots);
  assert.equal(storage.getItem('nitc.names'), text, 'nothing new, nothing written');
  // the map has another name by now
  const next = createPortalNames(engine([{ ...at(1), name: 'Новое' }]), { kept: kept() });
  next.recall('p'); assert.equal(next.at(spots[0]).name, 'Новое');
  next.keep('p', spots);
  assert.deepEqual([...kept().get('p').values()].map((x) => x.name), ['Новое', 'Портал 2']);
  assert.equal(kept().get('q').size, 0);
});

test('М15: only the plans opened last, a copy takes them along, what is broken or doesn\'t fit does no harm', () => {
  let t = 0;
  const { storage } = createStorage().openTab(), bus = createBus(), names = createPlanNames({ storage, bus, now: () => ++t }), one = new Map([['55.0,37.0', { name: 'А', id: 'x' }]]);
  for (let i = 0; i < 12; i++) names.save('p' + i, one);
  assert.deepEqual(Object.keys(JSON.parse(storage.getItem('nitc.names'))).length, 8);
  assert.deepEqual([names.get('p3').size, names.get('p11').size], [0, 1]);
  bus.emit('planForked', { from: 'p11', to: 'copy' });
  assert.equal(names.get('copy').get('55.0,37.0').name, 'А');
  for (const bad of ['', '[]', '{"p":5}', '{"p":{"names":[1]}}', '{"p":{"names":{"k":["",2],"l":[5],"m":["ок",7]}}}', '{']) { storage.setItem('nitc.names', bad); assert.equal(names.get('p').size, 0, bad); names.save('p', one); assert.equal(names.get('p').size, 1, bad); }
  const full = createPlanNames({ storage: { getItem: () => null, setItem() { throw new Error('full'); }, removeItem() { throw new Error('no'); } }, bus: createBus() });
  assert.doesNotThrow(() => full.save('p', one));
});

test('no room: the names give way to a plan, to the marks and to the answers of «Небо»; where that is not enough they stay', () => {
  const room = (more) => { const disk = createStorage(), { storage } = disk.openTab(), names = createPlanNames({ storage, bus: createBus() }); names.save('p', new Map(Array.from({ length: 20 }, (_, i) => ['k' + i, { name: 'Портал ' + i }]))); disk.setLimit(disk.size() + more); return { disk, storage, has: () => names.get('p').size > 0 }; };
  const plan = (n) => ({ v: 2, id: 'p', shapes: [], note: 'я'.repeat(n) });
  const a = room(50), store = createPlanStore({ storage: a.storage });
  assert.deepEqual([store.put(plan(200)), a.has(), store.unsaved], ['ok', false, []]);
  const b = room(50), other = createPlanStore({ storage: b.storage });
  assert.deepEqual([other.put(plan(5000)), b.has(), other.unsaved], ['fail', true, ['p']]);
  const c = room(50), marks = createPlanMarks({ storage: c.storage, bus: createBus() });
  assert.deepEqual([marks.room(200), marks.room(5000), c.has()], [true, false, true], 'asking takes nothing away');
  assert.deepEqual([marks.save('p', ['x'.repeat(200)]), c.has()], [true, false]);
  const d = room(50), sky = createSkyMarks({ storage: d.storage, bus: createBus() });
  sky.save('p', new Map([['x'.repeat(100), [0, 0, 1, null, [], 0, 1]]]));
  assert.deepEqual([d.disk.json(SKY_KEY) !== null, d.has()], [true, false]);
});
