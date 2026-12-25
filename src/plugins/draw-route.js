// The player's steps (plan-route.js) through the edits of the drawing: a portal
// carried, a free vertex taking its portal, the drawing cleared, and the undo of
// each. A link taken away leaves its record: it does nothing, and the undo finds
// the link in its old place. No DOM and no map here.
import { coordKey } from '../game/link-rules.js';
import { changeRoute, copyOrder, moveRoute, openRoute } from './plan-route.js';

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// An edit that leaves these shapes → {shapes, route, kept}: kept — for the entry
// of the undo. moved: {from, to} of a carried portal
export function editRoute(route, shapes, moved) {
  const was = route ?? null;
  const now = !shapes.length ? null : moved ? moveRoute(was, coordKey(moved.from), moved.to) : was;
  return { shapes: copyOrder(shapes, now), route: now, kept: { was, now } };
}

// The undo of an edit, shapes: the drawing it returns to. The steps go back with
// it unless they were changed since; then only the portal is carried back, and
// where it had met another one it can't be told what was whose: it stays. Of a plan worked
// out anew (entry.worked) the order goes back, which is of the drawing of before, and what the
// calculation dropped; the rest of what was said since stays
export function undoRoute(entry, route, shapes) {
  const { was, now } = entry.route;
  let back = route ?? null;
  if (same(back, now)) back = was;
  else if (entry.worked) back = before(was, now, back);
  else if (entry.moved) {
    const to = coordKey(entry.moved.to), there = (list) => list.some((p) => coordKey(p) === to);
    if (!there(entry.model.flatMap((s) => s.latLngs)) && !there(was?.at ?? [])) back = moveRoute(back, to, entry.moved.from);
  }
  return { shapes: copyOrder(shapes, back), route: back };
}

function before(was, dropped, route) {
  const w = openRoute(was), n = openRoute(dropped);
  return changeRoute(route, (o, note) => {
    const at = (key) => note(w.points.get(key)), all = (id) => { id.split('|').forEach(at); return id; };
    o.steps = w.steps && w.steps.map(({ p, to }) => ({ p: at(p), to: to.map(at) }));
    o.auto = w.auto; o.late = new Set([...w.late].map(all));
    for (const [p, role] of w.roles) if (!n.roles.has(p) && !o.roles.has(p)) o.roles.set(at(p), role);
    for (const id of w.skip) if (!n.skip.has(id)) o.skip.add(all(id));
    for (const k of ['start', 'end']) if (w[k] && !n[k] && !o[k]) o[k] = at(w[k]);
    if (o.end === o.start) o.end = null;
  });
}
