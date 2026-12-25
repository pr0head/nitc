// Tabs over one storage (storage.js): the present plans with their marks and a
// drawing that, like the draw tools, works on the very array 'drawLoad' gives it;
// and NITC 1.7.7 (nitc-1.7.7.js).
import { createPlans } from '../../src/plugins/plans.js';
import { TYPE_OF } from '../../src/plugins/plan-recipe.js';
import { createPlanStore } from '../../src/state/plan-store.js';
import { createPlanMarks } from '../../src/state/plan-marks.js';
import { createStorage } from './storage.js';
import { openOldTab } from './nitc-1.7.7.js';
import { NOW, shapes } from './old-plans.js';

export const DAY = 86400000;
export const spot = (n) => ({ lat: 50 + n / 1000, lng: 37 + n / 1000 });
// the nth line: every one different
export const lineNo = (n) => shapes.line(spot(n), spot(n + 0.5));

export function createBus() {
  const handlers = {};
  return {
    on: (ev, fn) => { (handlers[ev] ||= []).push(fn); },
    emit: (ev, data) => { for (const fn of handlers[ev] || []) fn(data); },
  };
}

export function createWorld({ limit, random = Math.random } = {}) {
  const disk = createStorage({ limit });
  const world = { disk, time: NOW, map: { lat: 55, moves: 0 } };
  const clock = () => ++world.time;
  const map = {
    getCenter: () => ({ lat: world.map.lat, lng: 37 }), getZoom: () => 15, setView() { world.map.moves++; }, fitBounds() { world.map.moves++; },
    once(ev, fn) { fn(); },
  };
  const fresh = new Set();
  Object.assign(world, {
    keys: (prefix) => [...disk.data.keys()].filter((k) => k.startsWith(prefix)),
    stored: () => world.keys('nitc.plan.').map((k) => disk.json(k)),
    plan: (id) => disk.json('nitc.plan.' + id),
    old(plans, active) { disk.data.set('nitc.plans', JSON.stringify({ active: active ?? plans.at(-1)?.id ?? null, plans })); },
    openOld() {
      const tab = disk.openTab();
      return Object.assign(openOldTab({ storage: tab.storage, clock, random, map }), { close: tab.close, tab });
    },
    // crashAfter: the tab dies on the write after that many
    openNew({ crashAfter = Infinity, blocked = false } = {}) {
      const tab = disk.openTab(), bus = createBus();
      Object.assign(tab, { crashAfter, blocked });
      const store = createPlanStore({ storage: tab.storage });
      const marks = createPlanMarks({ storage: tab.storage, bus });
      const plans = createPlans({ store, bus, now: clock });
      const t = { tab, bus, store, marks, plans, model: [], loads: 0, notices: [], failures: 0, forks: [],
        close() { fresh.delete(t); tab.close(); },
        deliver(n = Infinity) { while (tab.events.length && n-- > 0) plans.heard(tab.events.shift()); },
        draw(change) { change(t.model); bus.emit('drawChanged', t.model); },
        // a plan worked out by a recipe; anchor: the name of a star's
        calculated(drawing, recipe, anchor) {
          plans.startTyped(TYPE_OF[recipe.mode], anchor ? { ...recipe, base: [{ ...spot(0), name: anchor }] } : recipe);
          plans.setRecipe(recipe, { save: false });
          t.draw((m) => m.push(...drawing));
        },
        settle(change) { change(t.model); bus.emit('drawSettled', t.model); },
      };
      bus.on('drawLoad', (arr) => { t.model = arr; t.loads++; });
      bus.on('planNotice', (text) => t.notices.push(text));
      bus.on('planSaveFailed', () => { t.failures++; });
      bus.on('planForked', (fork) => t.forks.push(fork));
      fresh.add(t);
      plans.attach(map);
      t.model = plans.active()?.shapes ?? [];
      return t;
    },
    deliver() { for (const t of fresh) t.deliver(); },
  });
  return world;
}
