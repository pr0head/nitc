// The link run's marks: which links of a plan are thrown. localStorage
// 'nitc.lp.done': {<plan id>: [link ids]}, one key for all plans, read anew before
// each write. NITC 1.7.7 keeps them in the same key.
//
// A plan that splits in two takes its marks along ('planForked').
import { bus as appBus } from './bus.js';
import { browserStorage } from './plan-store.js';

const KEY = 'nitc.lp.done';

export function createPlanMarks({ storage = browserStorage, bus = appBus } = {}) {
  function all() {
    try { return JSON.parse(storage.getItem(KEY) || '{}') || {}; } catch { return {}; }
  }
  const of = (marks, id) => (Object.hasOwn(marks, id) && Array.isArray(marks[id]) ? marks[id] : []);
  function write(marks) {
    try { storage.setItem(KEY, JSON.stringify(marks)); return true; } catch { return false; }
  }
  const api = {
    failed: false, // the last save did not fit
    get: (id) => of(all(), id),
    count: (id) => api.get(id).length,
    save(id, links) {
      const marks = all();
      if (links.length) marks[id] = links; else delete marks[id];
      api.failed = !write(marks);
      if (api.failed) bus.emit('planSaveFailed', { id });
    },
    forget(id) {
      const marks = all();
      if (Object.hasOwn(marks, id)) { delete marks[id]; write(marks); }
    },
  };
  bus.on('planForked', ({ from, to }) => {
    const marks = all(), links = of(marks, from);
    if (links.length) write({ ...marks, [to]: links });
  });
  return api;
}

export const planMarks = createPlanMarks();
