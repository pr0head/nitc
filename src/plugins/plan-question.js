// What the steps of the plan are counted from, as one question: its text tells whether anything has changed
// since it was asked, its input goes to planSteps(), here or in the worker, as it was at the asking. No DOM here.
import { coordKey } from '../game/link-rules.js';
import { packed } from './plan-aside.js';
import { seenOf } from './link-plan.js';

// The names the map and the plan don't tell of what the steps may speak of: portal → name
function namesFor(model, data, seen, tasks, nameOf) {
  const out = new Map(), done = new Set();
  const name = (p, key = coordKey(p)) => {
    if (done.has(key)) return;
    done.add(key);
    const got = p.name || data.names.get(key) ? '' : nameOf(p);
    if (got) out.set(key, got);
  };
  for (const { latLngs, nitc } of model) {
    for (const { lat, lng } of latLngs) { const key = coordKey({ lat, lng }); name({ ...seen.get(key), lat, lng }, key); }
    nitc?.capture?.forEach((p) => name(p));
  }
  for (const { a, b } of data.links) { name(a); name(b); }
  for (const { v } of data.fields) v.forEach((p) => name(p));
  for (const task of tasks.keys()) if (task.includes(':')) {
    const key = task.slice(task.indexOf(':') + 1), [lat, lng] = key.split(',').map(Number);
    name({ lat, lng }, key);
  }
  return out;
}

// the drawing and its route as text
export const planText = (id, model, route) => JSON.stringify([id, model, route ?? null]);

// id, model, route: the plan; thrown, tasks, hold, faction: as planSteps() takes them; keys: portal's id → how
// many are in hand, null: not known; data: world() of plan-sight.js; nameOf(portal): its name, if the app knows it.
// kept: what of the player's own is to stay, ids (sky-ask.js); spare: the keys of the portals left out of the plan; links: how many the plan has → {id, plan, marks, rest, world, links, input()}, see plan-now.js
export function questionOf({ id, model, route = null, thrown, tasks, hold, faction, keys, data, nameOf, kept = [], spare = [], links }) {
  const seen = seenOf(model, data), names = namesFor(model, data, seen, tasks, nameOf);
  return {
    id, plan: planText(id, model, route),
    marks: JSON.stringify([thrown, [...tasks], hold?.size ? [...hold] : null]),
    rest: JSON.stringify([faction, keys && [...keys], [...names], [...seen], kept, spare]),
    world: data, links,
    input: () => ({ shapes: model, route, thrown, tasks: new Map([...tasks].map(([key, r]) => [key, { ...r }])), hold: hold && new Map(hold), faction, keys, names, seen, data: packed(data), kept, spare, advise: true }),
  };
}
