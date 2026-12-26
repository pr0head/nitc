// The linking played on a random war (random-plans.js): a world that takes what the player does,
// the map, COMM and the inventory that tell of it, and the app's own way from them to
// the step on screen, as draw-crosses.js and draw-linkrun.js lead it.
import { planSteps } from '../../src/plugins/plan-steps.js';
import { createSight } from '../../src/plugins/plan-sight.js';
import { createWalk } from '../../src/plugins/link-walk.js';
import { coordKey, fieldTest, linkKey } from '../../src/game/link-rules.js';
import { arcsCross, greatArc } from '../../src/map/geo.js';
import { closedBy } from './random-plans.js';

const arc = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);

export function createGame({ portals, links = [], fields = [], keys = null, shapes, route = null, marks = [], tasks = {}, clock = 1_000_000, store = null, owing }) {
  const land = new Map(portals.map((p) => [coordKey(p), { ...p }])), disk = new Map([['done', marks], ['tasks', tasks], ['hold', null]]);
  const g = { clock, land, links: links.map((l) => ({ ...l, id: linkKey(l.a, l.b) })), fields: [...fields], keys: keys && new Map(keys), shapes, route, disk, saves: 0 };
  let inventory = null, spent = [];

  // ---- the world ----
  const falls = (key) => {
    g.links = g.links.filter((l) => coordKey(l.a) !== key && coordKey(l.b) !== key);
    g.fields = g.fields.filter((f) => !f.v.some((p) => coordKey(p) === key));
  };
  g.load = (over = {}) => ({ observedAt: ++g.clock, bbox: { w: 37, s: 55, e: 39, n: 57 }, lod: { has_portals: true, min_link_length_m: 0 }, truncated: {}, corners: [],
    portals: [...land.values()].map((p) => ({ ...p })), links: g.links.map((l) => ({ ...l })), fields: g.fields.map((f) => ({ ...f })), ...over });
  // task t of step s done on the spot → what can't be, '' if it could
  g.act = (s, t) => {
    const key = coordKey(s.portal), p = land.get(key);
    if (t.kind === 'keys') { g.keys.set(p.id, (g.keys.get(p.id) ?? 0) + t.count); return ''; }
    if (t.kind === 'raze') { if (p.faction !== 'enl') return `razes ${p.name}`; falls(key); Object.assign(p, { faction: 'neu', level: 0, resoCount: 0 }); return ''; }
    if (t.kind === 'virus') { if (p.faction !== 'res') return `flips ${p.name}`; falls(key); p.faction = 'enl'; return ''; }
    if (t.capture) { if (p.faction === 'res') return `takes ${p.name}, ours`; falls(key); Object.assign(p, { faction: 'res', level: 1, resoCount: 1 }); }
    if (t.deploy) Object.assign(p, { level: 8, resoCount: 8 });
    return '';
  };
  g.throw = (e) => {
    const [from, to] = [land.get(e.from.key), land.get(e.to.key)], what = `${from.name} → ${to.name}: `;
    for (const q of [from, to]) if (q.faction !== 'res' || q.resoCount !== 8) return what + `${q.name} is ${q.faction}, ${q.resoCount}`;
    if (g.links.some((l) => l.id === e.id)) return what + 'stands';
    const over = g.links.find((l) => arcsCross(arc(e.from, e.to), arc(l.a, l.b)));
    if (over) return what + 'crosses ' + over.id;
    if (g.fields.some((f) => fieldTest(f.v)(e.from))) return what + 'under a field';
    if (g.keys) { const n = g.keys.get(to.id) ?? 0; if (n < 1) return what + 'no key'; g.keys.set(to.id, n - 1); }
    for (const v of closedBy(g.links.filter((l) => l.faction === 'res').map((l) => [l.a, l.b]), [from, to])) g.fields.push({ id: 'n' + g.clock + g.fields.length, faction: 'res', v });
    g.links.push({ a: from, b: to, id: e.id, faction: 'res' });
    return '';
  };

  // ---- the app ----
  function open() {
    g.sight = createSight();
    g.walk = createWalk({ load: () => disk.get('done'), loadTasks: () => JSON.parse(JSON.stringify(disk.get('tasks'))), team: () => 'res', owing,
      save: (_, ids, records) => { g.saves++; disk.set('done', ids); disk.set('tasks', JSON.parse(JSON.stringify(records))); },
      loadHold: () => JSON.parse(disk.get('hold')), saveHold: (_, record) => disk.set('hold', JSON.stringify(record)),
      // or the marks as the app keeps them (state/plan-marks.js)
      ...(store && { load: store.get, loadTasks: store.tasks, save: store.save, loadHold: store.hold, saveHold: store.saveHold }) });
    g.sight.watch('a', g.shapes);
    g.walk.start('a', g.shapes, ++g.clock, g.route);
  }
  g.reopen = () => { open(); g.i = 0; g.now = null; };
  const notice = () => { spent.push(...g.walk.spent()); };
  // the player reads the inventory anew
  g.stock = () => { if (g.keys) { inventory = { from: ++g.clock, of: new Map(g.keys) }; spent = []; } };
  g.steps = () => g.now.steps;
  g.step = () => g.now.steps[g.i];
  g.count = () => { g.input = { shapes: g.shapes, route: g.route, thrown: [...g.walk.thrown], tasks: g.walk.tasks, hold: g.walk.hold, faction: 'res', data: g.sight.world(),
    stock: inventory ? (id) => Math.max(0, (inventory.of.get(id) ?? 0) - spent.filter(([, ids]) => ids.includes(id)).length) : undefined }; return planSteps(g.input); };
  // a recount, with a load of the map if there is one
  g.turn = (data, anew = false, left = null) => {
    if (data) { g.sight.take(data); g.walk.seeMap(data); }
    g.walk.know(g.sight.world(), g.sight.seenAt);
    notice();
    g.now = g.count();
    for (let k = 0; g.walk.settle(g.now, { stockAt: spent.length ? null : inventory?.from ?? null, at: ++g.clock }); k++) { if (k > 4) throw new Error('never settles'); g.now = g.count(); }
    g.walk.holdOn(g.now.plan.links, (e) => e.a.resos != null && e.b.resos != null, g.now.ends);
    const i = g.walk.choose(g.now.steps, anew, left), moved = i !== g.i;
    g.i = i;
    g.walk.show(g.now.steps, i, moved);
    return g.step();
  };
  g.go = (i) => { g.i = i; g.walk.show(g.now.steps, i, true); };
  g.press = (what) => { const got = g.walk.press({ ...what, s: g.step(), now: g.now, at: ++g.clock }); notice(); if (got?.taken) spent = spent.filter(([id]) => id !== got.taken); return got; };
  g.setRoute = (route, shapes = g.shapes) => { g.route = route; g.shapes = shapes; g.sight.watch('a', shapes); g.walk.edit(shapes, route); };
  open();
  return g;
}

export const gameOf = (war) => createGame({
  portals: [...war.portals, ...war.camp],
  links: [...war.up.map(([a, b]) => ({ a, b, faction: 'res' })), ...war.enemy.map(([a, b]) => ({ a, b, faction: 'enl' }))],
  fields: [...war.input.data.fields.filter((f) => f.faction !== 'res'), ...war.stood.map((v, i) => ({ id: 'o' + i, faction: 'res', v }))], keys: war.keys, shapes: war.input.shapes, marks: war.input.thrown,
});
