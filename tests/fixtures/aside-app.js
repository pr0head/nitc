// The way of the app from the news and the presses to the steps on screen, as draw-crosses.js and
// draw-linkrun.js lead it, with a worker that answers when it is told to (or not at all), or with none.
import { createAside, createCounting } from '../../src/plugins/plan-aside.js';
import { createNow } from '../../src/plugins/plan-now.js';
import { questionOf } from '../../src/plugins/plan-question.js';
import { createSight } from '../../src/plugins/plan-sight.js';
import { createWalk } from '../../src/plugins/link-walk.js';
import { createPresses, findPressed, markOf } from '../../src/plugins/run-presses.js';
import { planSteps } from '../../src/plugins/plan-steps.js';

// deliver(): it reads the next message; die(): it falls
export function createWorkers() {
  const all = { made: 0, alive: [], counted: [], fail: () => false, deliver() { const w = all.alive.find((x) => x.inbox.length); if (w) w.next(); return !!w; } };
  all.make = () => {
    if (all.fail()) throw new Error('no worker');
    const count = createCounting(), w = { inbox: [], postMessage: (m) => w.inbox.push(structuredClone(m)), terminate: () => { all.alive = all.alive.filter((x) => x !== w); },
      next() { const { aside } = w.inbox.shift(); all.counted.push(aside.price ? 'price' : 'steps'); const got = structuredClone(count(aside)); if (all.alive.includes(w)) w.onmessage({ data: got }); },
      die() { w.onerror({ preventDefault() {} }); } };
    all.made++; all.alive.push(w);
    return w;
  };
  return all;
}

// worker: of createWorkers(), null: everything is counted at once, as it was before there was one
export function createApp({ war, worker = null, patience = 1e9 }) {
  const { shapes, route, thrown } = war.input, a = { shapes, route, id: 'a', keys: war.keys, names: new Map(), time: 1e6, stock: 1e6, shows: 0, errors: [], i: 0 };
  const sight = a.sight = createSight(), walk = a.walk = createWalk({ load: () => thrown, save: () => {}, team: () => 'res' });
  const facts = () => ({ id: a.id, model: a.shapes, route: a.route, thrown: [...walk.thrown], tasks: walk.tasks, hold: walk.hold, faction: 'res', keys: a.keys, data: sight.world(), nameOf: (p) => a.names.get(p.id) ?? '', links: 1000 });
  a.ask = () => questionOf(facts());
  const settle = (now) => walk.settle(now, { stockAt: a.keys ? a.stock : null, at: a.time });
  const aside = a.aside = worker && createAside({ worker: worker.make, patience });
  a.now = worker ? createNow({ ask: a.ask, settle, aside, shown: () => show(), trouble: (error) => a.errors.push(error) }) : (() => {
    const it = { now: null, input: null, waits: false, recount() { const go = () => { it.input = a.ask().input(); it.now = planSteps(it.input); }; go(); for (let k = 0; k < 5 && settle(it.now); k++) go(); return true; }, clear() {}, drop() { it.now = null; } };
    return it;
  })();
  function show() {
    a.shows++;
    const { steps, plan } = a.now.now;
    walk.changed();
    walk.holdOn(plan.links, (e) => e.a.resos != null && e.b.resos != null);
    const i = walk.choose(steps);
    walk.show(steps, i, i !== a.i);
    a.i = i;
    behind = false;
    presses.next();
  }
  let behind = false; // as in draw-linkrun.js
  const recount = (here) => { walk.know(sight.world(), sight.seenAt); if (a.now.recount({ here })) show(); else behind = true; };
  const mark = (x) => {
    const got = findPressed(a.now.now.steps, walk, x);
    if (!got) return;
    if (walk.press({ ...got, now: a.now.now, at: x.when })) { behind = true; a.counts(); }
  };
  const presses = a.presses = createPresses({ ready: () => !behind, act: mark });
  // the count that follows a mark, a frame later
  a.counts = () => recount(!worker);
  a.shown = (x) => presses.want(x.t?.key ?? x.e.id) ?? !!markOf(walk, x);
  a.recount = recount;
  a.news = ({ data, events }) => { a.stock = ++a.time; if (data) { sight.take(data); walk.seeMap(data); } else { sight.hear(events); walk.seeComm(events); } recount(false); };
  a.press = (what, on = !a.shown(what)) => { a.time++; presses.add({ key: what.t?.key ?? what.e.id, throws: !what.t, on, when: a.time }); return on; };
  a.go = (i) => { a.i = i; walk.show(a.now.now.steps, i, true); };
  // the steps of the edit are counted before it is made (plan-ground.js), and may be of use after it
  a.edit = (change, here = true) => { const { shapes: s, route: r } = change; if (a.now.input) a.now.foresee?.(change, planSteps({ ...a.now.input, ...change })); a.time++; a.shapes = s; a.route = r ?? null; sight.watch(a.id, s); walk.edit(s, a.route); recount(here); };
  a.plan = (id, s, r = null) => { a.id = id; a.shapes = s; a.route = r; sight.watch(id, s); presses.clear(); behind = false; walk.start(id, s, ++a.time, r); a.i = 0; };
  a.plan('a', shapes, route);
  return a;
}
