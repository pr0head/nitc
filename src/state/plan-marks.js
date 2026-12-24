// The link run's marks: what of a plan is done. Two localStorage keys, each one for
// all plans, read anew before each write; on this device only, never sent.
//
// 'nitc.lp.done': {<plan id>: [link ids]}, the thrown links in the order of their
// marks. NITC 1.7.7 keeps them in the same key.
// 'nitc.lp.tasks': {<plan id>: {<task>: [at, state, …]}}, what is known besides of
// the tasks of the steps (link-walk.js has the record).
//
// A plan that splits in two takes its marks along ('planForked').
import { bus as appBus } from './bus.js';
import { browserStorage } from './plan-store.js';

const KEY = 'nitc.lp.done', TASKS = 'nitc.lp.tasks';
export const MARK_KEYS = [KEY, TASKS];

const isList = (x) => Array.isArray(x), isTasks = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export function createPlanMarks({ storage = browserStorage, bus = appBus } = {}) {
  function all(key) {
    try { return JSON.parse(storage.getItem(key) || '{}') || {}; } catch { return {}; }
  }
  const pick = (marks, id, ok) => (Object.hasOwn(marks, id) && ok(marks[id]) ? marks[id] : null);
  function write(key, marks) {
    try { storage.setItem(key, JSON.stringify(marks)); return true; } catch { return false; }
  }
  function put(key, id, value) {
    const marks = all(key);
    if (value) marks[id] = value;
    else if (Object.hasOwn(marks, id)) delete marks[id];
    else return true;
    return write(key, marks);
  }
  const api = {
    failed: false, // the last save did not fit
    get: (id) => pick(all(KEY), id, isList) ?? [],
    tasks: (id) => pick(all(TASKS), id, isTasks) ?? {},
    count: (id) => api.get(id).length + Object.keys(api.tasks(id)).filter((k) => k.includes(':')).length,
    save(id, links, tasks = null) {
      const done = put(KEY, id, links.length ? links : null);
      const rest = tasks == null || put(TASKS, id, Object.keys(tasks).length ? tasks : null);
      api.failed = !done || !rest;
      if (api.failed) bus.emit('planSaveFailed', { id });
    },
    forget(id) { put(KEY, id, null); put(TASKS, id, null); },
  };
  bus.on('planForked', ({ from, to }) => {
    const links = api.get(from), tasks = api.tasks(from);
    if (links.length) put(KEY, to, links);
    if (Object.keys(tasks).length) put(TASKS, to, tasks);
  });
  return api;
}

export const planMarks = createPlanMarks();
