// The open plan as «Рисунок» works on it: its shapes, the edits of them and of the parameters,
// what a calculation puts in their place, and the way back. An edit goes to the plan with the
// player's steps (draw-route.js) and the parameters (plan-recipe.js), one write for all.
//
// A parameter is taken at once, and its entry of the undo is there from that moment; the
// drawing worked out by it goes into the same entry, so both are undone in one step. No DOM
// and no map here.
import { coordKey } from '../game/link-rules.js';
import { createDrawHistory } from './draw-history.js';
import { restore } from './draw-links.js';
import { editRoute, undoRoute } from './draw-route.js';
import { cleanRecipe, moveBase, moveStart, namedAs, notedOld, recipeOf } from './plan-recipe.js';
import { moveRoute } from './plan-route.js';

// save(shapes): the edit goes to the storage with the shapes; settled(shapes): the same for free
// vertices that took their portals; portals(): those of the map; at(point): the portal there, or
// undefined; walk: {place(), back(place)}: where the linking is, to be there again after an undo
export function createDrawBook({ plans, save, settled, portals = () => [], at = () => undefined, walk = null, limit }) {
  const loose = new Set(); // free vertices (keys) put this session, waiting for the portals
  const history = createDrawHistory(coordKey, limit);
  let model = [], asked = null; // the entry of a parameter whose drawing is not there yet

  const now = () => plans.active();
  function put({ shapes, route, hub }, area, name) {
    plans.setRoute(route, { save: false });
    if (area !== undefined) plans.setRecipe(area, { save: false, name, hub });
    model = shapes;
  }
  // was, done: {shapes, route, area, name} of before and after; an entry of its own
  function record(message, was, done, moved, more) {
    history.record(was.shapes, loose, message, done.shapes, moved, { was: was.route, now: done.route });
    return Object.assign(history.last, { area: { was: was.area, now: done.area }, name: { was: was.name, now: done.name } }, more);
  }
  const state = () => ({ shapes: model, route: now()?.route ?? null, area: now()?.area ?? null, name: now()?.name });

  // the anchor carried to another portal: the parameters go with it
  function carried(plan, { from, to }) {
    const recipe = plan?.area && recipeOf(plan, portals()), next = moveBase(recipe, coordKey(from), { ...to, ...said(at(to)) });
    return next === recipe || !(plan.area.base || plan.area.anchor) ? undefined : next;
  }
  const said = (p) => p && { id: p.id, name: p.name };

  return {
    loose,
    get shapes() { return model; },
    get available() { return history.available; },
    // another plan, or its new version
    load(shapes) { model = shapes; history.clear(); loose.clear(); asked = null; },
    // the same drawing, as changed at another place
    take(shapes) { model = shapes; },

    // one edit of the drawing: the shapes it leaves; moved: as in draw-history.js
    edit(message, next, moved) {
      const was = state(), done = editRoute(was.route, next, moved);
      put(done, moved && carried(now(), moved));
      record(message, was, state(), moved);
      asked = null;
      save(model);
    },
    // the parameters are these now. join: the same thing goes on (another change before the last one
    // was looked at), one entry for them. → the entry
    change(message, recipe, { join = false } = {}) {
      const was = state(), find = (id) => [...model.flatMap((s) => s.latLngs).map((p) => ({ ...p, ...said(at(p)) })), ...portals()].find((p) => p.id === id);
      const of = model.length && !was.area?.made && recipeOf(now(), portals());
      const { area, route } = moveStart(cleanRecipe(of ? notedOld(recipe, of) : recipe), was.route, find);
      put({ shapes: model, route }, area);
      const done = state();
      if (join && asked && asked === history.last) {
        Object.assign(asked, { route: { ...asked.route, now: done.route }, area: { ...asked.area, now: done.area }, name: { ...asked.name, now: done.name } });
      } else asked = record(message, was, done);
      save(model);
      return asked;
    },
    // A zone has another name now, which asks for no calculation. Of a parameter that waits for its drawing, a zone
    // just added, the name is part; undone, it leaves the zones of before with the names they have now
    rename(recipe) {
      const part = !!asked && asked === history.last, zones = (area) => area?.rings?.length ?? 0;
      const entry = this.change('Прежнее название зоны', recipe, { join: part });
      if (!part) asked = null;
      else if (entry.area.was && zones(entry.area.was) === zones(entry.area.now)) entry.area = { ...entry.area, was: namedAs(entry.area.was, entry.area.now) };
    },
    // these entries undone, as far as they are the last ones
    drop(entries) { while (history.last && entries.has(history.last)) this.undo(); },
    // The plan worked out: {shapes, route, area, hub}, see plan-recalc.js. message: an entry of its own; without it the drawing
    // goes with the parameter it was asked by
    work(next, message) {
      const was = state();
      put(next, next.area);
      const place = walk?.place() ?? null, done = state(), entry = !message && asked === history.last ? asked : null;
      if (entry) Object.assign(entry, { after: structuredClone(done.shapes), route: { ...entry.route, now: done.route }, area: { ...entry.area, now: done.area }, name: { ...entry.name, now: done.name }, worked: true, place });
      else record(message || (was.shapes.length ? 'План возвращён' : 'Рисунок убран'), was, done, undefined, { worked: true, place });
      asked = null;
      save(model);
    },
    // held: the points of a half-drawn shape. → the message, or null: nothing to undo
    undo(held) {
      const entry = history.pop();
      if (!entry) return null;
      const p = now(), { area, name } = entry;
      put(undoRoute(entry, p?.route, restore(entry, model)), area?.was, name && p?.name === name.now ? name.was : undefined);
      history.release(entry, loose, held);
      asked = null;
      save(model);
      if (entry.place) walk.back(entry.place);
      return entry.message;
    },

    // the free vertex of vs at i takes a portal, if find(vertex, the others of its shape) has one
    settle(find, others) {
      if (!loose.size) return;
      const done = new Set();
      const take = (vs, i) => {
        const k = coordKey(vs[i]);
        if (!loose.has(k)) return false;
        const p = find(vs[i], new Set(vs.filter((_, j) => j !== i).map(coordKey)));
        if (!p) return false;
        done.add(k);
        history.settle(k, p); others.moved(k, p);
        plans.setRoute(moveRoute(now()?.route, k, p), { save: false });
        const area = now()?.area, next = area && moveBase(area, k, { ...p, ...said(at(p)) });
        if (next !== area) plans.setRecipe(next, { save: false });
        vs[i] = { lat: p.lat, lng: p.lng };
        return true;
      };
      let shapes = false;
      for (const s of model) s.latLngs.forEach((_, i) => { if (take(s.latLngs, i)) shapes = true; });
      others.settle(take);
      for (const k of done) loose.delete(k);
      // a new list: who reads the plan goes by it
      if (shapes) settled(model = [...model]);
      return shapes;
    },
  };
}
