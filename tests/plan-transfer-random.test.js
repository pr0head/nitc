// Chains of random actions in NITC 1.7.7 (its own code) and in up to two tabs of
// the present version over one storage, with late 'storage' events, tabs that die
// in the middle of a write and little room. After every action nothing a player
// has made may be missing, and nothing they have deleted may be back.
import test from 'node:test';
import { stampOf } from '../src/plugins/plan-legacy.js';
import { createWorld, lineNo } from './fixtures/tabs.js';

const CHAINS = +process.env.CHAINS || 2000, ACTIONS = 45, ONLY = process.env.CHAIN;
const OLD_KEY = 'nitc.plans';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lineOf = (shape) => shape.latLngs[0].lat;
const linesOf = (plans) => plans.flatMap((p) => p.shapes.map(lineOf));

function chain(seed) {
  const random = rng(seed), pick = (list) => list[Math.floor(random() * list.length)], int = (a, b) => a + Math.floor(random() * (b - a + 1));
  const world = createWorld({ random }), { disk } = world;
  const log = [];
  const fail = (why) => { throw new Error(`chain ${seed}: ${why}\n${log.join('\n')}`); };
  let serial = 0, old = null, tabs = [], file = null;
  const ours = new Map();    // line, name or note made in the present version → what it is
  const theirs = new Set();  // lines made in 1.7.7 and kept by it at least once
  const gone = new Set();    // ids of plans deleted here
  const origin = new Map();  // our plan → the 1.7.7 plan it is a copy of
  const stamps = new Map();  // the 1.7.7 plans as last written there
  const refused = new Set(); // 1.7.7 plans, as they were, whose plan here was deleted

  const oldPlans = () => disk.json(OLD_KEY)?.plans ?? [];
  const seen = () => disk.json('nitc.plans.old')?.seen ?? {};
  // what is not in the storage because it did not fit is in a tab, marked so
  const kept = () => [...world.stored(), ...tabs.flatMap((t) => t.plans.unsaved)];
  const texts = (plans) => plans.map((p) => p.name + '\n' + p.note).join('\n');
  const forget = (plans) => {
    for (const n of linesOf(plans)) { ours.delete(n); theirs.delete(n); }
    const text = texts(plans);
    for (const [key, kind] of ours) if (kind === 'text' && text.includes(key)) ours.delete(key);
  };
  function missing() {
    const all = kept(), lines = new Set(linesOf(all)), text = texts(all);
    const inOld = new Set(linesOf(oldPlans()));
    return {
      ours: [...ours].filter(([key, kind]) => (kind === 'line' ? !lines.has(key) : !text.includes(key))).map(([key]) => key),
      theirs: [...theirs].filter((n) => !lines.has(n) && !inOld.has(n)),
    };
  }
  function check() {
    const m = missing();
    if (m.ours.length) fail(`made here and missing: ${m.ours}`);
    if (m.theirs.length) fail(`made in 1.7.7 and missing: ${m.theirs}`);
    for (const id of gone) if (world.plan(id)) fail(`deleted and back: ${id}`);
  }

  // ---- 1.7.7 ----
  // removed: the lines the player takes away there
  function inOld(name, fn) {
    log.push('old: ' + name);
    const removed = fn() ?? [];
    for (const n of removed) theirs.delete(n);
    for (const p of oldPlans()) {
      if (stamps.get(p.id) === stampOf(p)) continue;
      stamps.set(p.id, stampOf(p));
      // edited and undone before anyone looked: as it was when it was deleted here
      const undone = refused.has(p.id + stampOf(p));
      for (const n of linesOf([p])) if (undone) theirs.delete(n); else theirs.add(n);
      for (const id of gone) if (id === p.id || origin.get(id) === p.id) gone.delete(id);
    }
  }
  const oldActions = {
    line: () => { const n = ++serial; old.draw((m) => m.push(lineNo(n))); },
    create: () => { old.create('Старый ' + ++serial); const n = ++serial; old.draw((m) => m.push(lineNo(n))); },
    undo: () => { if (!old.model.length) return []; const n = lineOf(old.model.at(-1)); if (old.model.length === 1) old.clear(); else old.draw((m) => m.pop()); return [n]; },
    rename: () => { const p = pick(old.plans.list()); if (p) old.rename(p.id, 'Имя ' + ++serial); },
    remove: () => { const p = pick(old.plans.list()); if (!p) return []; const lines = linesOf([p]); old.remove(p.id); return lines; },
    select: () => { const p = pick(old.plans.list()); if (p) old.select(p.id); },
    restart: () => { old.close(); old = world.openOld(); },
  };

  // ---- the present version ----
  // the player closes a tab in spite of the question: its unsaved plans go
  function close(t) {
    const lost = t.plans.unsaved;
    tabs = tabs.filter((x) => x !== t);
    t.close();
    if (!lost.length) return;
    const m = missing();
    for (const key of [...m.ours, ...m.theirs]) { ours.delete(key); theirs.delete(key); }
  }
  const text = (t, field) => {
    const p = pick(t.plans.list());
    if (!p) return;
    const value = (field === 'name' ? 'Н' : 'З') + ++serial + ';';
    for (const q of [p, world.plan(p.id)]) for (const [key, kind] of ours) if (kind === 'text' && q?.[field].includes(key)) ours.delete(key);
    ours.set(value, 'text');
    t.plans.setText(p.id, { [field]: value });
  };
  const actions = {
    deliver: (t) => t.deliver(int(1, 4)),
    line: (t) => { if (!t.plans.active()) t.plans.start(); const n = ++serial; ours.set(lineOf(lineNo(n)), 'line'); t.draw((m) => m.push(lineNo(n))); },
    note: (t) => text(t, 'note'),
    name: (t) => text(t, 'name'),
    select: (t) => { const p = pick(t.plans.list()); if (p) t.plans.select(p.id); },
    remove: (t) => {
      const p = pick(t.plans.list());
      if (!p) return;
      forget([p, world.plan(p.id)].filter(Boolean));
      // an entry of 1.7.7 changed and not yet taken brings the plan back by right
      const marks = seen();
      const news = oldPlans().some((r) => (r.id === p.id || origin.get(p.id) === r.id) && marks[r.id]?.[1] !== stampOf(r));
      for (const [id, [home, stamp]] of Object.entries(marks)) if (home === p.id) refused.add(id + stamp);
      t.plans.remove(p.id);
      t.marks.forget(p.id);
      if (!news) gone.add(p.id);
    },
    file: (t) => { file ??= disk.data.get(OLD_KEY); if (!file) return; gone.clear(); for (let n = int(1, 2); n; n--) t.plans.importOld(file); },
    free: (t) => {
      const crash = random() < 0.3;
      if (crash) t.tab.crashAfter = int(0, 12);
      const before = oldPlans();
      const left = t.plans.freeOld();
      if (!t.tab.dead) { t.tab.crashAfter = Infinity; if (left !== t.plans.waiting) fail('waiting is wrong'); return; }
      close(t);
      const m = missing();
      if (!m.theirs.length) return;
      // cut between two writes: one plan may be left without a copy in the browser
      if (!before.some((p) => { const lines = new Set(linesOf([p])); return m.theirs.every((n) => lines.has(n)); })) fail(`more than one plan lost: ${m.theirs}`);
      for (const n of m.theirs) theirs.delete(n);
    },
    close,
  };
  function open(crashAfter) {
    const t = world.openNew({ crashAfter });
    if (t.tab.dead) t.close(); else { t.tab.crashAfter = Infinity; tabs.push(t); }
  }

  old = world.openOld();
  for (let n = int(1, 3); n; n--) inOld('create', oldActions.create);
  if (random() < 0.5) disk.setLimit(disk.size() + int(100, 6000));
  const names = ['line', 'line', 'line', 'create', 'undo', 'rename', 'remove', 'select', 'restart'];
  const ourNames = ['deliver', 'deliver', 'deliver', 'line', 'line', 'line', 'note', 'name', 'select', 'select', 'remove', 'file', 'free', 'close'];
  for (let i = 0; i < ACTIONS; i++) {
    if (random() < 0.4) { const name = pick(names); inOld(name, oldActions[name]); }
    else if (!tabs.length || (tabs.length < 2 && random() < 0.15)) {
      const crashAfter = random() < 0.25 ? int(0, 5) : Infinity;
      log.push(`open, dies after ${crashAfter}`);
      open(crashAfter);
    } else { const t = pick(tabs), name = pick(ourNames); log.push(`tab ${tabs.indexOf(t)}: ${name}`); actions[name](t); }
    for (const t of tabs) for (const { from, to, moved } of t.forks.splice(0)) if (!moved) origin.set(to, from);
    for (const [id, [home]] of Object.entries(seen())) origin.set(home, id);
    check();
  }

  log.push('the end');
  if (!tabs.length) open(Infinity);
  for (const t of tabs) t.deliver();
  const t = tabs[0];
  t.plans.syncOld();
  check();
  const here = new Set(linesOf(kept()));
  if (!t.plans.waiting) for (const n of theirs) if (!here.has(n)) {
    // still in the old store, not waiting: the player has deleted its plan here
    const entry = oldPlans().find((p) => linesOf([p]).includes(n));
    if (seen()[entry.id]?.[1] !== stampOf(entry)) fail(`left behind in the old store: ${n}`);
  }
}

test('random chains beside NITC 1.7.7 lose nothing and bring nothing back', () => {
  if (ONLY) { chain(+ONLY); return; }
  for (let seed = 1; seed <= CHAINS; seed++) chain(seed);
});
