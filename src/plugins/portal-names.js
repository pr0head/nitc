// The names of portals by where they stand: a plan keeps only the coordinates.
// Taken from the map as it loads, no requests of its own; what was seen stays
// known when the map zooms out and no longer sends the portals.
import { bus } from '../state/bus.js';
import { coordKey, validPoint } from '../game/link-rules.js';

const MANY = 30000; // portals kept, then only the latest load

export function createPortalNames(engine) {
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
    // → {id, name} or undefined
    at(p) { read(); return seen.get(coordKey(p)); },
  };
}
