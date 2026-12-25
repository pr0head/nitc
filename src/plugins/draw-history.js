// A bounded, in-memory history for one plan's drawing: its lines only, the name
// and the note are not undone. Only user edits push a step. An entry holds the
// shapes before the edit and, as `after`, right after it: what differs from
// those by the time of the undo was changed elsewhere and stays (draw-links.js);
// `route` holds the player's steps before the edit and after it (draw-route.js), `area` and
// `name` the plan's parameters and name (draw-book.js).
import { moveBase } from './plan-recipe.js';
import { moveRoute } from './plan-route.js';

export function createDrawHistory(keyOf, limit = 50) {
  const entries = [];
  return {
    snapshot(model, loose, message) {
      const keys = new Set(model.flatMap((shape) => shape.latLngs.map(keyOf)));
      return { model: structuredClone(model), loose: new Set([...loose].filter((key) => keys.has(key))), message };
    },
    // One edit and all it does to the free vertices, in this order: the way back
    // remembers them as they were. moved: {from, to, free} of a carried portal,
    // free: it stands on none now
    record(model, loose, message, next, moved, route = { was: null, now: null }) {
      this.push({ ...this.snapshot(model, loose, message), after: structuredClone(next), route, moved: moved && { from: moved.from, to: moved.to } });
      if (!moved) return;
      loose.delete(keyOf(moved.from));
      if (moved.free) loose.add(keyOf(moved.to));
    },
    // the free vertices of an entry back; held: the points of a half-drawn shape,
    // which is not in the plan and so in no entry
    release(entry, loose, held = []) {
      const kept = held.map(keyOf).filter((key) => loose.has(key));
      loose.clear();
      for (const key of [...entry.loose, ...kept]) loose.add(key);
    },
    push(entry) {
      entries.push(entry);
      if (entries.length > limit) entries.shift();
    },
    pop: () => entries.pop(),
    get last() { return entries.at(-1) ?? null; },
    get available() { return entries.length > 0; },
    clear() { entries.length = 0; },
    // A portal becoming visible is not a user edit. Carry its snap forward
    // into snapshots of the same loose point instead of undoing that snap.
    settle(key, portal) {
      const snapped = keyOf(portal);
      for (const entry of entries) {
        if (!entry.loose.has(key)) continue;
        let pending = false;
        for (const { latLngs } of entry.model) {
          const i = latLngs.findIndex((point) => keyOf(point) === key);
          if (i < 0) continue;
          if (latLngs.some((point, j) => j !== i && keyOf(point) === snapped)) {
            pending = true; continue;
          }
          latLngs[i] = { lat: portal.lat, lng: portal.lng };
        }
        if (pending) continue;
        entry.loose.delete(key);
        if (entry.route) entry.route = { ...entry.route, was: moveRoute(entry.route.was, key, portal) };
      }
      // what an edit left is compared with the drawing, which takes the snap too
      for (const entry of entries) {
        const { after = [], moved, route } = entry;
        if (route) entry.route = { ...route, now: moveRoute(route.now, key, portal) };
        if (entry.area) entry.area = { was: moveBase(entry.area.was, key, portal), now: moveBase(entry.area.now, key, portal) };
        for (const { latLngs } of after) {
          const i = latLngs.findIndex((point) => keyOf(point) === key);
          if (i >= 0 && !latLngs.some((point) => keyOf(point) === snapped)) latLngs[i] = { lat: portal.lat, lng: portal.lng };
        }
        for (const end of ['from', 'to']) if (moved && keyOf(moved[end]) === key) moved[end] = { lat: portal.lat, lng: portal.lng };
      }
    },
  };
}

export function isDrawUndoKey(event) {
  return !event.defaultPrevented && !event.repeat && !event.isComposing && !event.shiftKey && !event.altKey &&
    (event.ctrlKey || event.metaKey) && (event.code === 'KeyZ' || event.key?.toLowerCase() === 'z') &&
    !event.target?.isContentEditable && !event.target?.closest?.('input, textarea, select, [role="textbox"]');
}
