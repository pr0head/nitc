// The walk of the linking: which links are thrown, and which step to show when
// the steps have changed under it. No DOM and no map here; the panel is
// draw-linkrun.js.
//
// A plan may be edited in the middle of its linking, and the walk goes on while
// another place is open or the plan is hidden: marks come from the map and COMM
// all the time. A mark holds by the ends of a link, whichever way it is thrown,
// and stays when the link is taken out of the plan: undo brings both back.
//
// Only a link of the agent's own faction is a thrown one: another's in its place
// makes no mark and takes away the one there was, and so does a portal of the
// link that is not ours any more. Whose the agent is may not be known yet: then
// nothing is marked. A link that a load should have shown and didn't has fallen;
// only one COMM has just told of may be late there.
//
// The marks are kept in the order they were made: the order of the steps goes by
// it (draw-linkorder.js).
import { coordKey, linkKey, validPoint } from '../game/link-rules.js';
import { linksOf } from './draw-links.js';
import { showsLink } from './plan-sight.js';

const LATE_MS = 30_000; // the map may be that much behind COMM

// what the player has decided about the links, and nothing the app chooses:
// the automatic direction and order change with the map
export const printOf = (links, route) => [...links.values()].map((e) => [e.id, e.from, e.step, e.seq].join('>')).sort().join(' ') + (route ? JSON.stringify(route) : '');

// load(planId) → the ids of the marked links; save(planId, ids); team() → the
// agent's faction, null: not known; without it every link is taken for ours
export function createWalk({ load, save, team }) {
  let planId = null, links = new Map(), print = '', shown = '', thrown = new Set(), startedAt = 0;
  let seen = null, seenAt = 0;  // the last map snapshot taken in, and its time
  let fallen = new Set();       // links COMM saw destroyed since it
  let list = [], open = null;   // the steps as last shown, and the one on screen
  const hold = new Map();
  const since = new Map();      // mark → the time of the last load or event that showed its link
  const told = new Map();       // mark → when COMM told of its link, until a load shows it
  const lacked = new Set();     // links a load should have shown and didn't: seen later, they are thrown since
  let spent = [];               // the links thrown since asked, see spent()
  const dropped = new Map();    // link → when its mark was taken away: what is older doesn't return it

  const ours = (faction) => !team || (team() != null && faction === team());
  const theirs = (faction) => !!team?.() && !!faction && faction !== team();
  const keep = () => save(planId, [...thrown]);
  const isDone = (st) => st.links.every((e) => thrown.has(e.id));
  // marks in the order of the steps last shown, the links out of it at the end
  // at: the time of what shows the links
  function mark(found, at) {
    const rank = new Map(list.flatMap((s) => s.ids).map((id, i) => [id, i]));
    const fresh = [...found.keys()].filter((id) => links.has(id) && !thrown.has(id) && !(dropped.get(id) >= at))
      .sort((a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity) || 0);
    for (const id of fresh) { thrown.add(id); since.set(id, at); }
    if (fresh.length) keep();
    return fresh.map((id) => [id, found.get(id)]);
  }
  const spend = (news) => { for (const [id, { ends, to }] of news) spent.push([id, to != null ? [to] : ends]); };
  // the marks for which gone(id) is true, made before `at`, are taken away
  function drop(gone, at) {
    let n = 0;
    for (const id of thrown) {
      if ((since.get(id) ?? 0) >= at || !gone(id)) continue;
      thrown.delete(id); dropped.set(id, at); n++;
    }
    if (n) keep();
    return n > 0;
  }
  // links standing in a snapshot: id → {ends: its portals' ids, to: where it was
  // thrown, if known}. of(faction): whose
  function standing(data, only, of = ours) {
    const out = new Map();
    const see = (a, b, faction, to) => {
      if (!validPoint(a) || !validPoint(b) || !of(faction)) return;
      const id = linkKey(a, b);
      if ((!only || only.has(id)) && !out.has(id)) out.set(id, { ends: [a.id, b.id], to });
    };
    for (const l of data.links || []) see(l.a, l.b, l.faction, l.b.id);
    for (const f of data.fields || []) if (f.v?.length === 3) f.v.forEach((v, i) => see(v, f.v[(i + 1) % 3], f.faction));
    return out;
  }
  const touches = (id, keys) => id.split('|').some((k) => keys.has(k));

  // what the data says against a mark: another faction's link in its place, or a portal
  // at its end that is not ours, and our link isn't there. own: standing(data)
  function against(data, own) {
    const alien = standing(data, null, theirs);
    const lost = new Set([...(data.corners || []), ...(data.portals || [])].filter((p) => validPoint(p) && theirs(p.faction)).map(coordKey));
    return (id) => !own.has(id) && (alien.has(id) || touches(id, lost));
  }

  const portalsOf = (news) => news.flatMap(([, l]) => l.ends);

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
    start(id, shapes, at, route) {
      planId = id; startedAt = at;
      links = linksOf(shapes); print = shown = printOf(links, route);
      thrown = new Set(load(id));
      seen = null; seenAt = 0; fallen = new Set(); list = []; open = null; hold.clear();
      since.clear(); dropped.clear(); told.clear(); lacked.clear();
    },
    stop() { planId = null; links = new Map(); list = []; open = null; hold.clear(); },
    // the plan goes on under another id; its marks may be only here
    rename(id) { planId = id; keep(); },
    // Another drawing of the same plan. A link that is new in it may stand on the map already: only those are looked
    // up in the old snapshot, or it would return the mark of a fallen link
    edit(shapes, route) {
      if (planId == null) return;
      const was = links;
      links = linksOf(shapes);
      const added = new Set([...links.keys()].filter((id) => !was.has(id) && !fallen.has(id)));
      if (seen && added.size) mark(standing(seen, added), seenAt);
      print = printOf(links, route);
    },
    // → whether the plan is another than the last time asked, that is when it was
    // last on screen: an edit undone meanwhile has changed nothing
    changed() {
      if (print === shown) return false;
      shown = print; hold.clear();
      return true;
    },
    // → {got, portals}: whether the marks have changed, the portals of the links
    // that got them. from: a snapshot older than that says nothing new
    seeMap(data, from = 0) {
      const at = data.observedAt ?? 0;
      if (data === seen || at < Math.max(seenAt, from) || (team && !team())) return { got: false, portals: [] };
      seen = data; seenAt = at; fallen = new Set();
      const own = standing(data), wrong = against(data, own);
      // a side of a field may come with the field alone
      const missing = new Set(data.truncated?.fields ? [] : [...links.values()].filter((e) => !own.has(e.id) && showsLink(e, data)).map((e) => e.id));
      const less = drop((id) => wrong(id) || (missing.has(id) && !(told.get(id) > at - LATE_MS)), at);
      for (const id of thrown) if (own.has(id)) { since.set(id, at); told.delete(id); }
      const news = mark(own, at);
      spend(news.filter(([id]) => lacked.has(id)));
      for (const id of missing) lacked.add(id);
      for (const id of own.keys()) lacked.delete(id);
      return { got: less || news.length > 0, portals: portalsOf(news) };
    },
    // All that is known of the plan's portals and links (plan-sight.js), COMM from before
    // the walk with it; heardAt(portal): when it was heard. → whether the marks have changed
    know(world, heardAt) {
      if (planId == null || !team?.()) return false;
      const own = standing(world), wrong = against(world, own);
      let less = false;
      for (const id of [...thrown]) if (wrong(id)) less = drop((x) => x === id, Math.max(...id.split('|').map(heardAt))) || less;
      return mark(own, seenAt).length > 0 || less;
    },
    // Only events since the start count: a new area brings COMM's history, and an
    // old link_create may be of a link long gone (a neutralized portal drops its
    // links without a destroy line: with its own one they go). What stands from
    // before, the map shows
    seeComm(events) {
      const news = [];
      let got = false;
      for (const ev of [...events].sort((a, b) => a.time - b.time)) {
        if (ev.time < startedAt) continue;
        if (team && ((ev.kind === 'neutralize') || (ev.kind === 'capture' && theirs(ev.faction))) && validPoint(ev.portals[0])) {
          const lost = new Set([coordKey(ev.portals[0])]);
          if (drop((id) => touches(id, lost), ev.time)) got = true;
          for (const id of links.keys()) if (touches(id, lost)) fallen.add(id);
        }
        if (ev.portals.length < 2) continue;
        const [a, b] = ev.portals, id = linkKey(a, b);
        if (ev.kind === 'link_create' && ours(ev.faction)) {
          fallen.delete(id);
          const by = mark(new Map([[id, { ends: [a.id, b.id], to: b.id }]]), ev.time);
          if (by.length) { got = true; news.push(...by); told.set(id, ev.time); spend(by); }
        }
        if (ev.kind === 'link_destroy') {
          fallen.add(id);
          if (drop((x) => x === id, ev.time)) got = true;
        }
      }
      return { got, portals: portalsOf(news) };
    },
    // → the links thrown since asked, not those that stood before the walk, each with the portals whose key
    // it may have taken: [[link, [portal ids]]], both ends if it isn't known which
    // way it was thrown
    spent() { const news = spent; spent = []; return news; },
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
    // → the number of the step to show among the new steps, anew: as if none were open:
    // the same portal's, while there is something to throw from it or the player
    // had opened it done; else the one its portal was carried to; else the next one
    // to throw, counted by the unfinished steps before the open one: their numbers
    // shift when the thrown go first
    choose(steps, anew = false) {
      const todo = steps.map((s, i) => i).filter((i) => !isDone(steps[i]));
      if (!open || anew) return todo[0] ?? 0;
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
