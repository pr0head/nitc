// The names of portals by where they stand: a plan keeps only the coordinates.
// Taken from the map as it loads, no requests of its own; what was seen stays
// known when the map zooms out and no longer sends the portals, and of the plans opened last after a reload too.
import { bus } from '../state/bus.js';
import { planNames } from '../state/plan-names.js';
import { coordKey, validPoint } from '../game/link-rules.js';

const MANY = 30000; // portals kept, then only the latest load

// kept: state/plan-names.js
export function createPortalNames(engine, { kept = planNames } = {}) {
  const seen = new Map(); // key → {id, name}
  let load = engine.getData(); // read once somebody asks
  bus.on('mapData', (data) => { read(); load = data; });
  function read() {
    if (!load) return;
    if (seen.size > MANY) seen.clear();
    learn(load.portals); load = null;
  }
  function learn(portals) {
    for (const p of portals) if (validPoint(p) && p.name) seen.set(coordKey(p), { id: p.id, name: p.name });
  }
  return {
    learn,
    // The plan of this id is on screen: what is kept of its portals, for those the map hasn't told of, and what is known
    // now is kept in its turn
    recall(id) { read(); for (const [key, p] of kept.get(id)) if (!seen.has(key)) seen.set(key, p); },
    keep(id, points) {
      const was = kept.get(id), next = new Map();
      for (const p of points) { const key = coordKey(p), got = this.at(p) ?? was.get(key); if (got) next.set(key, got); }
      const text = (names) => JSON.stringify([...names].map(([key, { name, id: portal }]) => [key, name, portal]).sort());
      if (text(was) !== text(next)) kept.save(id, next);
    },
    // → {id, name} or undefined
    at(p) { read(); return seen.get(coordKey(p)); },
  };
}
