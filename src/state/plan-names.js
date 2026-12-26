// The names of the plans' portals, on this device: a plan keeps only the coordinates, and without a load of the map
// there is nowhere to take the names from. 'nitc.names': {<plan id>: {at, names: {<portal's key>: [name, id]}}}, of the
// plans opened last. A plan, a mark or an answer there is no room for takes their place (writeOver). Never sent, and nothing is told of a failure: they come again with the map.
import { bus as appBus } from './bus.js';
import { browserStorage, NAMES as KEY } from './plan-store.js';

const PLANS = 8, NAMES = 1500, NAME_MAX = 200;
const isRecord = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export function createPlanNames({ storage = browserStorage, bus = appBus, now = () => Date.now() } = {}) {
  function all() {
    try { const got = JSON.parse(storage.getItem(KEY) || '{}'); return isRecord(got) ? got : {}; } catch { return {}; }
  }
  const api = {
    // → Map portal's key → {name, id}
    get(id) {
      const plans = all(), own = Object.prototype.hasOwnProperty.call(plans, id) ? plans[id] : null;
      return new Map(Object.entries(isRecord(own?.names) ? own.names : {}).filter(([, x]) => Array.isArray(x) && typeof x[0] === 'string' && x[0] && (x[1] === undefined || typeof x[1] === 'string'))
        .map(([key, [name, portal]]) => [key, { name: name.slice(0, NAME_MAX), ...(portal && { id: portal }) }]));
    },
    // names: the same Map, all there is to keep
    save(id, names) {
      const plans = all();
      delete plans[id];
      if (names.size) plans[id] = { at: now(), names: Object.fromEntries([...names].slice(0, NAMES).map(([key, { name, id: portal }]) => [key, portal ? [name, portal] : [name]])) };
      const kept = Object.entries(plans).filter(([, p]) => isRecord(p)).sort(([, a], [, b]) => (b.at || 0) - (a.at || 0)).slice(0, PLANS);
      // the plans themselves need the room more
      try { storage.setItem(KEY, JSON.stringify(Object.fromEntries(kept))); } catch { try { storage.removeItem(KEY); } catch { /* no storage at all */ } }
    },
  };
  bus.on('planForked', ({ from, to }) => { const names = api.get(from); if (names.size) api.save(to, names); });
  return api;
}
export const planNames = createPlanNames();
