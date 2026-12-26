// The link run's marks: what of a plan is done. Three localStorage keys, each one for
// all plans, read anew before each write; on this device only, never sent.
//
// 'nitc.lp.done': {<plan id>: [link ids]}, the thrown links in the order of their
// marks. Older versions, 1.7.7 and 1.8.0, keep them in the same key and know no other.
// 'nitc.lp.tasks': {<plan id>: {<task>: [at, state, …]}}, what is known besides of
// the tasks of the steps (link-walk.js has the record).
// 'nitc.lp.hold': {<plan id>: [plan's hash, {<link id>: 0 or 1}]}, the directions the linking
// goes by. Without them the app chooses anew, so a failure to keep them is not told of.
//
// Another tab hears of each key by itself and may read between two writes: a mark by hand is
// in the first two, and where there is a record the link is thrown (link-walk.js). So the
// records are written first and go first, and reading writes nothing.
//
// A plan that splits in two takes its marks along ('planForked').
import { hasOwn } from '../compat.js';
import { bus as appBus } from './bus.js';
import { browserStorage } from './plan-store.js';

const KEY = 'nitc.lp.done', TASKS = 'nitc.lp.tasks', HOLD = 'nitc.lp.hold', PROBE = 'nitc.lp.room';
export const MARK_KEYS = [TASKS, KEY, HOLD]; // in the order they are written and go

const isList = (x) => Array.isArray(x), isTasks = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export function createPlanMarks({ storage = browserStorage, bus = appBus } = {}) {
  function all(key) {
    try { return JSON.parse(storage.getItem(key) || '{}') || {}; } catch { return {}; }
  }
  const pick = (marks, id, ok) => (hasOwn(marks, id) && ok(marks[id]) ? marks[id] : null);
  function write(key, marks) {
    try { storage.setItem(key, JSON.stringify(marks)); return true; } catch { return false; }
  }
  function put(key, id, value) {
    const marks = all(key);
    if (value) marks[id] = value;
    else if (hasOwn(marks, id)) delete marks[id];
    else return true;
    return write(key, marks);
  }
  const api = {
    failed: false, // the last save did not fit
    get: (id) => pick(all(KEY), id, isList) ?? [],
    tasks: (id) => pick(all(TASKS), id, isTasks) ?? {},
    count: (id) => new Set([...api.get(id), ...Object.keys(api.tasks(id))]).size,
    // → whether it did fit
    save(id, links, tasks = null) {
      const rest = tasks == null || put(TASKS, id, Object.keys(tasks).length ? tasks : null);
      const done = put(KEY, id, links.length ? links : null);
      const was = api.failed;
      api.failed = !done || !rest;
      if (api.failed) bus.emit('planSaveFailed', { id }); else if (was) bus.emit('planMarksKept');
      return !api.failed;
    },
    // whether so many characters more would fit
    room(n) {
      try { storage.setItem(PROBE, '-'.repeat(n)); storage.removeItem(PROBE); return true; } catch { return false; }
    },
    hold: (id) => pick(all(HOLD), id, isList),
    saveHold: (id, record) => put(HOLD, id, record),
    forget(id) { for (const key of MARK_KEYS) put(key, id, null); },
  };
  bus.on('planForked', ({ from, to }) => {
    const links = api.get(from), tasks = api.tasks(from), hold = api.hold(from);
    if (Object.keys(tasks).length) put(TASKS, to, tasks);
    if (links.length) put(KEY, to, links);
    if (hold) put(HOLD, to, hold);
  });
  return api;
}

export const planMarks = createPlanMarks();
