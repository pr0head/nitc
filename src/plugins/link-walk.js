// The walk of the linking: which links are thrown, and which step to show when
// the steps have changed under it. No DOM and no map here; the panel is
// draw-linkrun.js.
//
// A plan may be edited in the middle of its linking, and the walk goes on while
// another place is open or the plan is hidden: marks come from the map and COMM
// all the time. A mark holds by the ends of a link, whichever way it is thrown,
// and stays when the link is taken out of the plan: undo brings both back.
//
// The marks are kept in the order they were made: the order of the steps goes by
// it (draw-linkorder.js).
import { linkKey, validPoint } from '../game/link-rules.js';
import { linksOf } from './draw-links.js';

// what the player has decided about the links, and nothing the app chooses:
// the automatic direction and order change with the map
export const printOf = (links) => [...links.values()].map((e) => [e.id, e.from, e.step, e.seq].join('>')).sort().join(' ');

// load(planId) → the ids of the marked links; save(planId, ids)
export function createWalk({ load, save }) {
  let planId = null, links = new Map(), print = '', shown = '', thrown = new Set(), startedAt = 0;
  let seen = null, seenAt = 0;  // the last map snapshot taken in, and its time
  let fallen = new Set();       // links COMM saw destroyed since it
  let list = [], open = null;   // the steps as last shown, and the one on screen
  const hold = new Map();

  const keep = () => save(planId, [...thrown]);
  const isDone = (st) => st.links.every((e) => thrown.has(e.id));
  // marks in the order of the steps last shown, the links out of it at the end
  function mark(found) {
    const rank = new Map(list.flatMap((s) => s.ids).map((id, i) => [id, i]));
    const fresh = [...found.keys()].filter((id) => links.has(id) && !thrown.has(id))
      .sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || 0);
    for (const id of fresh) thrown.add(id);
    if (fresh.length) keep();
    return fresh.flatMap((id) => found.get(id)); // the portals whose keys may have gone
  }
  // links standing in a snapshot: id → its portals' ids
  function standing(data, only) {
    const out = new Map();
    const see = (a, b) => {
      if (!validPoint(a) || !validPoint(b)) return;
      const id = linkKey(a, b);
      if (!only || only.has(id)) out.set(id, [a.id, b.id]);
    };
    for (const l of data.links || []) see(l.a, l.b);
    for (const f of data.fields || []) if (f.v?.length === 3) f.v.forEach((v, i) => see(v, f.v[(i + 1) % 3]));
    return out;
  }

  // whether the open step's portal has been carried to this step's: the one is in
  // no link of the plan any more, the other was in none, and both link to the same
  function isCarried(step) {
    const ends = (ids) => new Set(ids.flatMap((id) => id.split('|')));
    const was = ends(list.flatMap((s) => s.ids)), to = ends(open.ids);
    return !ends([...links.keys()]).has(open.key) && !was.has(step.portal.key) && step.links.some((e) => to.has(e.to.key));
  }

  const walk = {
    get on() { return planId != null; },
    get planId() { return planId; },
    get thrown() { return thrown; },
    // directions of the plan as it was last on screen; of an edited one, none
    get hold() { return print === shown ? hold : new Map(); },
    start(id, shapes, at) {
      planId = id; startedAt = at;
      links = linksOf(shapes); print = shown = printOf(links);
      thrown = new Set(load(id));
      seen = null; seenAt = 0; fallen = new Set(); list = []; open = null; hold.clear();
    },
    stop() { planId = null; links = new Map(); list = []; open = null; hold.clear(); },
    // the plan goes on under another id; its marks may be only here
    rename(id) { planId = id; keep(); },
    // Another drawing of the same plan. A link that is new in it may stand on the map already: only those are looked
    // up in the old snapshot, or it would return the mark of a fallen link
    edit(shapes) {
      if (planId == null) return;
      const was = links;
      links = linksOf(shapes);
      const added = new Set([...links.keys()].filter((id) => !was.has(id) && !fallen.has(id)));
      if (seen && added.size) mark(standing(seen, added));
      print = printOf(links);
    },
    // → whether the plan is another than the last time asked, that is when it was
    // last on screen: an edit undone meanwhile has changed nothing
    changed() {
      if (print === shown) return false;
      shown = print; hold.clear();
      return true;
    },
    // → {got, portals}: whether a link got its mark, the portals of such links.
    // since: a snapshot older than that says nothing new
    seeMap(data, since = 0) {
      const at = data.observedAt ?? 0;
      if (data === seen || at < Math.max(seenAt, since)) return { got: false, portals: [] };
      seen = data; seenAt = at; fallen = new Set();
      const portals = mark(standing(data));
      return { got: portals.length > 0, portals };
    },
    // Only events since the start count: a new area brings COMM's history, and an
    // old link_create may be of a link long gone (a neutralized portal drops its
    // links without a destroy line). What stands from before, the map shows
    seeComm(events) {
      const portals = [];
      let got = false;
      for (const ev of [...events].sort((a, b) => a.time - b.time)) {
        if (ev.time < startedAt || ev.portals.length < 2) continue;
        const [a, b] = ev.portals, id = linkKey(a, b);
        if (ev.kind === 'link_create') {
          fallen.delete(id);
          const by = mark(new Map([[id, [a.id, b.id]]]));
          if (by.length) { got = true; portals.push(...by); }
        }
        if (ev.kind === 'link_destroy') {
          fallen.add(id);
          if (thrown.delete(id)) { got = true; keep(); }
        }
      }
      return { got, portals };
    },
    reset() { thrown = new Set(); if (planId != null) keep(); list = []; open = null; },

    // Directions the app chose while both portals were known stay with the walk: a
    // portal taken on the way must not turn the links of the step it stands in
    holdOn(edges, known) {
      for (const e of edges) if (!e.pin && !hold.has(e.id) && known(e)) hold.set(e.id, e.from.key);
    },

    // step i is on screen; opened: the player came to it now
    show(steps, i, opened = false) {
      list = steps.map((s) => ({ key: s.portal.key, ids: s.links.map((e) => e.id) }));
      const at = list[i];
      if (!at) { open = null; return; }
      const same = open && !opened && open.key === at.key;
      open = { i, ...at, done: same ? open.done : isDone(steps[i]) };
    },
    // → the number of the step to show among the new steps:
    // the same portal's, while there is something to throw from it or the player
    // had opened it done; else the one its portal was carried to; else the next one
    // to throw, counted by the unfinished steps before the open one: their numbers
    // shift when the thrown go first
    choose(steps) {
      const todo = steps.map((s, i) => i).filter((i) => !isDone(steps[i]));
      if (!open) return todo[0] ?? 0;
      const had = new Set(open.ids);
      const common = (i) => steps[i].links.filter((e) => had.has(e.id)).length;
      const most = (among) => among.filter((i) => steps[i].portal.key === open.key)
        .reduce((best, i) => (best == null || common(i) > common(best) ? i : best), null);
      const same = (open.done ? most(steps.map((s, i) => i)) : null) ?? most(todo);
      if (same != null) return same;
      const carried = todo.find((i) => isCarried(steps[i]));
      if (carried != null) return carried;
      if (!todo.length) return Math.max(0, Math.min(open.i, steps.length - 1));
      const before = list.slice(0, open.i).filter((s) => s.ids.some((id) => links.has(id) && !thrown.has(id))).length;
      return todo[Math.min(before, todo.length - 1)];
    },
  };
  return walk;
}
