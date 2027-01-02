// The steps the plan is built in, all of them: the throws in their order
// (draw-linkorder.js) and before each what it needs — a portal in the way taken
// down, the portals of the link taken and complete, a key in hand. One calculation
// for «Шаги», «Линковка», «Небо» and the prices of the player's changes. No DOM and
// no map here.
//
// A link stands (it is thrown) if it is marked so or the map shows it and it is the
// agent's faction's. A step is unfinished while something in it is not done.
//
// In the way of a throw (a hurdle) is a link of the map that crosses it, or a field
// over the portal it goes from. The other faction's: the app picks a portal to take
// down, the fewest for all of them. One's own is never taken down unasked: the
// throws wait until the player picks a portal for a virus or says that others do it.
//
// Links are thrown only between two portals of ours with all 8 resonators each.
//
// Every task stands in an unfinished step no later than the first throw that needs
// it (its deadline): in the portal's own step if that is early enough, else in
// a stop, a step without throws. All tasks of a portal are done together. The order
// of the throws doesn't depend on the tasks.
//
// A task done (link-walk.js keeps the marks) stays in the list where it was done: in the
// step it was a part of, or in a stop of its own before the throws it stood before.
import { GAME } from '../config.js';
import { arcsCross, distanceM, greatArc } from '../map/geo.js';
import { coordKey, fieldBank, fieldSize, fieldTest, latLng, linkKey, pointSetKey, validPoint } from '../game/link-rules.js';
import { linkWorld } from './link-world.js';
import { createOrder, fieldsByLink } from './draw-linkorder.js';
import { holdOf, planLinks } from './link-plan.js';
import { changeRoute, openRoute, orderOf } from './plan-route.js';
import { eachSide, hashOf, plural } from './plan-format.js';

const far = (a, b) => distanceM(latLng(a), latLng(b));
const arcOf = (a, b) => greatArc(latLng(a), latLng(b));
const pointAt = (key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng }; };

// ---- what is on the map ------------------------------------------------------
// the links of a load as arcs, each once; the sides of a field are links too
const linksOf = new WeakMap(); // the links of a load → {fields: of the same load, out}
export function mapLinks(data) {
  const had = linksOf.get(data.links);
  if (had?.fields === data.fields) return had.out;
  const seen = new Set(), out = [];
  const add = (a, b, faction, sent = false) => { // sent: from a, a side of a field doesn't tell
    if (!validPoint(a) || !validPoint(b)) return;
    const key = linkKey(a, b);
    if (seen.has(key) || coordKey(a) === coordKey(b)) return;
    seen.add(key);
    out.push({ key, a, b, faction, sent, arc: arcOf(a, b) });
  };
  for (const l of data.links) add(l.a, l.b, l.faction, true);
  for (const f of data.fields) if (f.v.length === 3) f.v.forEach((v, i) => add(v, f.v[(i + 1) % 3], f.faction));
  linksOf.set(data.links, { fields: data.fields, out });
  return out;
}

// ---- the fewest portals ------------------------------------------------------
// things: [[portal key, …]], the ends of links and the vertices of fields: each
// falls with any one of them; cost(key): among as few the cheaper. → [keys]
// The search branches on the portals of a thing not covered; a greedy answer bounds
// it from the start, and a maximal matching of what is left (things without a
// portal in common need one each) prunes. A search budget keeps a huge case
// to the best found so far.
function greedyCover(things, cost) {
  let rest = things;
  const ids = [];
  let c = 0;
  while (rest.length) {
    const deg = new Map();
    for (const e of rest) for (const k of e) deg.set(k, (deg.get(k) || 0) + 1);
    let w = null;
    for (const [k, d] of deg) {
      if (w == null || d > deg.get(w) || (d === deg.get(w) && cost(k) < cost(w))) w = k;
    }
    ids.push(w); c += cost(w);
    rest = rest.filter((e) => !e.includes(w));
  }
  return { ids, n: ids.length, c };
}
function matching(things) {
  const used = new Set();
  let m = 0;
  for (const e of things) if (!e.some((k) => used.has(k))) { for (const k of e) used.add(k); m++; }
  return m;
}
export function coverOf(things, cost) {
  let best = greedyCover(things, cost);
  let budget = 50000;
  const set = [];
  (function search(rest, c) {
    if (!rest.length) {
      if (set.length < best.n || (set.length === best.n && c < best.c)) best = { ids: set.slice(), n: set.length, c };
      return;
    }
    if (--budget < 0) return;
    const lb = set.length + matching(rest);
    if (lb > best.n || (lb === best.n && c >= best.c)) return;
    const deg = (w) => rest.reduce((s, e) => s + e.includes(w), 0);
    for (const w of [...rest[0]].map((k) => [k, deg(k)]).sort((x, y) => y[1] - x[1]).map(([k]) => k)) {
      set.push(w);
      search(rest.filter((e) => !e.includes(w)), c + cost(w));
      set.pop();
    }
  })(things, 0);
  return best.ids;
}

// ---- the steps ---------------------------------------------------------------
const TOGETHER = 24, ALONE = 80, SAME_WAY = 0.5; // see choose(): steps, steps, metres
// where the list begins and ends, chosen by the app, as the linking keeps it among its directions (link-walk.js)
export const GOES = '>';
const LATE = 'late';
// shapes, route: the plan (plan-route.js); thrown: the marked links in the order of
// the marks; hold: directions the linking goes by; faction: the agent's, null: not
// known, then no tasks; data: the map (plan-sight.js); stock(id): the keys of a portal in
// hand, null: not known; naming(portal): its name, if neither the plan nor the map has it.
// tasks: what is marked besides, key → record (link-walk.js). usual: nothing is tried, see choose(). advise: a virus is advised against the links of the
// player's own faction, for a place to show it, kept: the ids of those the player leaves to stand; of a hundred of them the search takes as long as the steps, so prices and
// new calculations go without.
// spare: the keys of the portals the player has left out of the plan: no portal of the other faction is taken down there while
// another end of what is in the way will do.
// What goes to the worker (plan-aside.js) has no functions in it: keys, portal's id → how many, and
// names, portal → its name, stand for stock and naming, seen for the portals the app has seen (link-plan.js),
// and in data wholes and sinces for whole and since
// → {plan, steps, hurdles, standing, total, own, …}, see the end of it
export function planSteps(input) {
  const { shapes, route = null, thrown = [], tasks = new Map(), hold, faction = null, data: known, keys = null, names = null, seen, spare = [] } = input;
  const { stock = keys ? (id) => keys.get(id) ?? 0 : () => null, naming = names ? (p) => names.get(coordKey(p)) ?? '' : () => '' } = input;
  const { wholes, sinces, whole = wholes && ((key) => wholes.get(key) ?? 0), since = sinces && ((id) => sinces.get(id) ?? 0) } = known, data = { ...known, whole, since };
  const open = openRoute(route), list = orderOf(shapes, route);
  const seenLinks = mapLinks(data), at = new Map(seenLinks.map((q) => [q.key, q]));
  // what the player has marked and the map doesn't show yet: a portal down, or flipped
  const byHand = (key) => ['hand', 'sure'].includes(tasks.get(key)?.state);
  const down = new Map(), turned = new Set(); // portal → what fell with it
  for (const [key, { state, ends, info }] of tasks) {
    if (state !== 'hand' || !ends?.length || !key.includes(':')) continue; // of a throw: link-walk.js
    const p = key.slice(key.indexOf(':') + 1);
    down.set(p, new Set([...(down.get(p) ?? []), ...ends]));
    if (info?.kind === 'virus') turned.add(p);
  }
  const touches = (id, set) => id.split('|').some((k) => set.has(k));
  // another faction's link in the place of ours: ours isn't there, whatever the mark says
  const alien = (id) => !!faction && at.has(id) && at.get(id).faction !== faction && !byHand(id);
  const marked = [...thrown].filter((id) => !alien(id)), marks = new Set(marked);
  const isUp = (id) => marks.has(id) || (at.has(id) && !alien(id) && !touches(id, turned));
  // on the map it goes the way it was thrown, whatever the plan says
  const sent = (id) => { const q = at.get(id); return q?.sent && isUp(id) && (!faction || q.faction === faction) ? coordKey(q.a) : null; };
  const plan = planLinks(shapes, data, { faction, hold, route, stands: isUp, sent, seen });
  const wanting = new Map(); // portal → how many keys to it are missing
  const portals = new Map(plan.portals.map((p) => [p.key, p])), ids = new Set(plan.links.map((e) => e.id));
  const nameAt = (key, p) => portals.get(key)?.name || data.names?.get(key) || open.points.get(key)?.name || naming(p) || '';
  for (const p of plan.portals) {
    p.name ||= nameAt(p.key, p);
    p.bare = !p.onPortal && !!data.whole?.(p.key); // there is no portal there, or the map just isn't loaded
  }
  const place = (p) => { const key = coordKey(p); return portals.get(key) ?? { key, id: p.id, lat: p.lat, lng: p.lng, name: nameAt(key, p), outside: true }; };

  // ---- what is in the way of which throw ----
  const things = [];
  const fallen = (id, ends) => ends.some((p) => down.get(p.key)?.has(id));
  const add = (t) => { if (!fallen(t.id, t.ends)) things.push(t); };
  for (const q of seenLinks) {
    if (ids.has(q.key)) continue;
    const over = plan.links.filter((e) => arcsCross(e.arc ??= arcOf(e.a, e.b), q.arc)).map((e) => e.id);
    if (over.length) add({ id: q.key, field: false, faction: q.faction, ends: [q.a, q.b].map(place), over });
  }
  const drawn = new Set([...ids, ...plan.skipped.map((e) => e.id)]);
  for (const f of data.fields) {
    if (f.v?.length !== 3 || !f.v.every(validPoint)) continue;
    if (f.faction === faction && f.v.every((v, i) => drawn.has(linkKey(v, f.v[(i + 1) % 3])))) continue;
    const under = new Set(plan.portals.filter(fieldTest(f.v)).map((p) => p.key));
    const over = under.size ? plan.links.filter((e) => under.has(e.from.key)).map((e) => e.id) : [];
    if (over.length) add({ id: pointSetKey(f.v), field: true, faction: f.faction, ends: f.v.map(place), over, under });
  }

  // ---- the portals that go: taken down, taken over, flipped ----
  const virus = new Set();
  let hurdles, throws, leaving;
  for (let grown = true; grown;) {
    const falls = (e) => virus.has(e.a.key) || virus.has(e.b.key);
    throws = plan.links.filter((e) => !isUp(e.id) || falls(e));
    const left = new Set(throws.map((e) => e.id));
    hurdles = things.map((t) => ({ ...t, over: t.over.filter((id) => left.has(id)) })).filter((t) => t.over.length)
      .map((t) => ({ ...t, mine: !!faction && t.faction === faction, said: open.raze.has(t.id) ? open.raze.get(t.id).portal : undefined, portal: null }));
    const before = virus.size;
    for (const h of hurdles) if (h.mine && h.said) virus.add(h.said);
    grown = virus.size > before;
  }
  // A field one of whose own links is in the way as well falls with that link: while nothing is said about the field itself
  // it goes by what is said about them, and isn't told of. sides: those links
  const lines = new Map(hurdles.filter((h) => !h.field).map((h) => [h.id, h]));
  for (const h of hurdles) if (h.field && h.said === undefined) { const own = h.ends.map((p, i) => linkKey(p, h.ends[(i + 1) % 3])).filter((id) => lines.has(id)); if (own.length) h.sides = own; }
  const sidesOf = (h) => (h.sides ?? []).map((id) => lines.get(id));
  const flipped = new Set([...virus, ...turned]), side = (p) => sideOf(p, flipped, faction);
  const targets = plan.capture.filter(validPoint).map((c) => {
    const now = [...data.portals, ...(data.corners || [])].find((p) => validPoint(p) && coordKey(p) === coordKey(c));
    return { portal: { ...place(c), id: c.id, name: nameAt(coordKey(c), c) || c.name }, side: turned.has(coordKey(c)) ? 'enemy' : holdOf({ onPortal: true, faction: now?.faction }, faction) };
  });
  leaving = new Set(throws.flatMap((e) => [e.from, e.to]).filter((p) => ['neu', 'enemy'].includes(side(p))).map((p) => p.key));
  for (const t of targets) if (t.side && t.side !== 'mine') leaving.add(t.portal.key);
  const razed = new Set(faction ? hurdles.filter((h) => !h.mine && h.said).map((h) => h.said) : []);
  const foreign = hurdles.filter((h) => faction && !h.mine && h.said === undefined);
  const sources = throws.map((e) => e.from), near = new Map();
  const cost = (key) => {
    if (!near.has(key)) { const p = hurdles.flatMap((h) => h.ends).find((q) => q.key === key); near.set(key, Math.min(...sources.map((q) => far(p, q)))); }
    return near.get(key);
  };
  const free = foreign.filter((h) => !h.ends.some((p) => leaving.has(p.key) || razed.has(p.key)) && !sidesOf(h).some((x) => x.said === null));
  const leftOut = new Set(spare), endsOf = (h) => { const all = h.ends.map((p) => p.key), some = all.filter((key) => !leftOut.has(key)); h.forced = !some.length; return some.length ? some : all; };
  for (const key of coverOf(free.map(endsOf), cost)) razed.add(key);
  const goes = (key) => leaving.has(key) || razed.has(key) || virus.has(key) || down.has(key);
  // how each hurdle is dealt with: others — somebody else does it; from — the portals still
  // to take down or to flip that end it; none of both: it stays. One said to be down already
  // ends nothing that was not there then
  for (const h of [...lines.values(), ...hurdles.filter((x) => x.field)]) {
    h.others = !!faction && h.said === null;
    // the list goes round it: it stays, by the player's word as well, unless it is in the way of a throw that isn't of the list
    if (h.mine && h.said === undefined && open.round.has(h.id) && h.over.every((id) => list.links.has(id))) h.round = true;
    if (h.sides ? sidesOf(h).every((x) => x.kept) : h.round || (h.mine && h.said === undefined && input.kept?.includes(h.id))) h.kept = true;
    h.from = !faction || h.others ? [] : h.ends.map((p) => p.key).filter((k) => (h.mine ? virus.has(k) : leaving.has(k) || razed.has(k) || virus.has(k)));
    if (!h.from.length && sidesOf(h).some((x) => x.others)) h.others = true;
  }

  // ---- the order of the throws, as if all that were done ----
  const others = new Set(hurdles.filter((h) => h.others).map((h) => h.id));
  const stays = (v, id) => !others.has(id) && !v.some((p) => goes(coordKey(p)));
  const after = {
    links: data.links.filter((l) => validPoint(l.a) && validPoint(l.b) && stays([l.a, l.b], linkKey(l.a, l.b)) && !(ids.has(linkKey(l.a, l.b)) && alien(linkKey(l.a, l.b)))),
    fields: data.fields.filter((f) => f.v?.length === 3 && f.v.every(validPoint) && stays(f.v, pointSetKey(f.v))),
    whole: data.whole, since: data.since,
  };
  const todo = new Set(throws.map((e) => e.id));
  // what stands without a mark gets one as soon as the linking opens: the order is the same before that
  const up = [...new Set([...marked, ...seenLinks.map((q) => q.key)])].filter((id) => ids.has(id) && !todo.has(id));
  const world = linkWorld(plan, after), throwers = new Set([...open.roles].filter(([, role]) => role === 'out').map(([key]) => key));
  const ordered = () => createOrder(plan, after, up, {
    calc: list.calc, world, out: throwers, begin: open.start, finish: open.end, fresh: !up.length && !tasks.size,
    ready: (p) => side(p) === 'mine' && p.resos === 8 && stock(p.id) > 0,
  });
  let orders = ordered();
  const standing = new Set(plan.links.filter((e) => !todo.has(e.id)).map((e) => e.id));

  // ---- who needs what ----
  const byEnd = new Map(); // portal → the throws from it and to it
  for (const e of throws) for (const { key } of [e.from, e.to]) { if (!byEnd.has(key)) byEnd.set(key, []); byEnd.get(key).push(e.id); }
  const touching = (keys) => throws.filter((e) => keys.has(e.from.key) || keys.has(e.to.key)).map((e) => e.id);
  const needs = new Map(); // portal key → {portal, tasks, ids: the throws that need it}
  const need = (portal, task, of) => {
    if (!needs.has(portal.key)) needs.set(portal.key, { portal, tasks: [], ids: new Set() });
    const n = needs.get(portal.key);
    if (task) n.tasks.push(task);
    for (const id of of) n.ids.add(id);
  };
  if (faction) {
    for (const key of virus) {
      const beside = seenLinks.filter((q) => coordKey(q.a) === key || coordKey(q.b) === key).flatMap((q) => [coordKey(q.a), coordKey(q.b)]);
      const portal = place(hurdles.flatMap((h) => h.ends).find((p) => p.key === key));
      const going = plan.links.filter((e) => isUp(e.id) && (e.a.key === key || e.b.key === key)), to = going.map((e) => (e.a.key === key ? e.b : e.a));
      // and what is under the fields of the plan that fall with it can be thrown only after that
      const lids = plan.links.filter((e) => isUp(e.id) && to.includes(e.a) && to.includes(e.b)).map((e) => fieldTest([portal, e.a, e.b]));
      need(portal, { kind: 'virus', fall: going.length }, [...touching(new Set([key, ...beside])), ...throws.filter((e) => lids.some((over) => over(e.from))).map((e) => e.id)]);
    }
    for (const p of plan.portals) {
      const of = byEnd.get(p.key) ?? [], s = side(p);
      if (!of.length) continue;
      if (s === 'neu' || s === 'enemy') need(p, { kind: 'own', enemy: s === 'enemy', capture: true, deploy: true }, of);
      else if (s === 'mine' && p.resos != null && p.resos < 8) need(p, { kind: 'own', enemy: false, capture: false, deploy: true, resos: p.resos }, of);
    }
    for (const { portal, side: s } of targets) {
      if (!s || s === 'mine') continue;
      const has = needs.get(portal.key)?.tasks.some((t) => t.kind === 'own');
      need(portal, has ? null : { kind: 'own', enemy: s === 'enemy', capture: true, deploy: false }, todo);
    }
    for (const key of razed) if (!needs.get(key)?.tasks.some((t) => t.kind === 'own')) {
      need(hurdles.flatMap((h) => h.ends).find((p) => p.key === key), { kind: 'raze' }, []);
    }
  }

  // ---- what of it is done ----
  // A mark of the portal holds until the map says worse of it than it was, or shows a hurdle
  // there that wasn't known. → the tasks done, portal → [task]
  const finished = new Map(), rank = (t) => (t.enemy ? 2 : t.capture ? 1 : 0);
  const finish = (key, t) => { if (!finished.has(key)) finished.set(key, []); finished.get(key).push(t); };
  for (const [key, n] of needs) for (const t of n.tasks) {
    t.key = (t.kind === 'virus' ? 'raze' : t.kind) + ':' + key;
    const r = tasks.get(t.key);
    if (t.kind !== 'own' || r?.state !== 'hand' || rank(t) > rank(r.info ?? {}) || hurdles.some((h) => h.from.includes(key))) continue;
    n.tasks = n.tasks.filter((x) => x !== t);
    finish(key, { ...t, ...r.info, mark: r.state, needed: true });
  }
  for (const [key, n] of needs) if (!n.tasks.length) needs.delete(key);
  // what no task ends stays in the way
  for (const h of hurdles) h.from = h.from.filter((key) => needs.has(key));
  const crossed = new Map();
  const crosses = (id) => { if (!crossed.has(id)) crossed.set(id, across(id)); return crossed.get(id); };
  const across = (id) => {
    const v = id.split('|').map(pointAt);
    if (v.length === 3) return plan.portals.some(fieldTest(v));
    const arc = arcOf(...v);
    return plan.links.some((e) => arcsCross(e.arc ??= arcOf(e.a, e.b), arc));
  };
  // and those the map doesn't ask for any more
  const kept = (needed) => {
    const out = new Map([...finished].map(([key, list]) => [key, [...list]]));
    for (const [key, r] of tasks) {
      const i = key.indexOf(':'), p = key.slice(i + 1);
      if (i < 0 || !r.info || needed.has(key) || out.get(p)?.some((t) => t.key === key)) continue;
      if (r.info.kind === 'own' || r.info.kind === 'keys' ? !portals.has(p) && !targets.some((t) => t.portal.key === p) : !r.ends?.some(crosses)) continue;
      if (!out.has(p)) out.set(p, []);
      out.get(p).push({ ...r.info, key, mark: r.state });
    }
    return out;
  };
  const spotAt = (key, name = '') => {
    const { lat, lng } = pointAt(key), known = data.portals.find((p) => validPoint(p) && coordKey(p) === key);
    const p = targets.find((t) => t.portal.key === key)?.portal ?? place(known ?? { lat, lng });
    return p.name ? p : { ...p, name };
  };

  // ---- a list of throw steps → the whole list ----
  // base: [{portal, links}]; spots: [{key, at}], the player's places for the stops: before
  // the step of that number in base; start: the portal the list begins at
  const auto = !list.own, begun = standing.size > 0;
  function arrange(base, spots, start = open.start) {
    const pos = new Map(), left = base.map((s) => s.links.filter((e) => todo.has(e.id)));
    left.forEach((links, i) => links.forEach((e) => { if (!pos.has(e.id)) pos.set(e.id, i); }));
    const f = left.findIndex((links) => links.length);
    const steps = base.map((s, i) => ({ ...s, i, todo: left[i], tasks: [] }));
    if (f < 0) return number(settled(steps, new Set()));
    const first = (of) => { let min = Infinity; for (const id of of) min = Math.min(min, pos.get(id) ?? Infinity); return min; };
    const jobs = new Map([...needs].map(([key, n]) => [key, { portal: n.portal, tasks: n.tasks.map((t) => ({ ...t })), needed: new Set(n.ids), due: first(n.ids) }]));
    // A hurdle that several of these portals end falls with the first of them in the list.
    // Where a portal will stand is known if it throws or the player has put it; of the others
    // the one needed soonest goes first, or the player's pick if the hurdle is in the way before
    // the step of the last throw is where the player stands: what is left to do there is still its own
    const here = steps.find((s) => s.links.some((e) => e.id === up[up.length - 1]));
    const ownStep = (key, due) => steps.find((s) => (s.todo.length || s === here) && s.i <= due && s.portal.key === key);
    const falls = hurdles.filter((h) => h.from.length), due = (key) => jobs.get(key).due, giver = new Map(); // hurdle → the key of its job
    const stands = new Map([...jobs.keys()].map((key) => {
      const k = spots.findIndex((s) => s.key === key);
      return [key, k < 0 ? ownStep(key, due(key))?.i ?? Infinity : Math.min(spots[k].at, due(key)) - 1 + (k + 1) / (spots.length + 1)];
    }));
    const least = (keys, of) => keys.reduce((x, y) => (of(y) < of(x) ? y : x));
    for (const h of falls) {
      const set = least(h.from, (key) => stands.get(key)), soonest = least(h.from, due), over = first(h.over);
      giver.set(h, stands.get(set) <= over ? set : h.said && due(soonest) > over ? h.said : soonest);
    }
    const give = () => {
      for (const j of jobs.values()) { j.ids = new Set(j.needed); for (const t of j.tasks) delete t.ends; }
      for (const h of falls) {
        const j = jobs.get(giver.get(h)), task = j.tasks.find((t) => t.kind === 'raze' || t.kind === 'virus') ?? j.tasks[0];
        for (const id of h.over) j.ids.add(id);
        (task.ends ??= []).push(h);
      }
      for (const j of jobs.values()) j.due = first(j.ids);
    };
    give();
    // keys: enough of them for the first throws, the rest is taken on the way
    if (faction) {
      const onto = new Map();
      for (const links of left) for (const e of links) { if (!onto.has(e.to.key)) onto.set(e.to.key, []); onto.get(e.to.key).push(e.id); }
      for (const [key, of] of onto) {
        const portal = portals.get(key), have = portal.id != null ? stock(portal.id) : null;
        if (have == null || have >= of.length) continue; // enough, or not known
        wanting.set(key, of.length - have);
        const short = of.slice(have);
        if (!jobs.has(key)) jobs.set(key, { portal, tasks: [], needed: new Set(), ids: new Set(), due: Infinity });
        const j = jobs.get(key), t = { key: 'keys:' + key, kind: 'keys', count: of.length - have, ids: new Set(short), of };
        // marked: they were taken for the throws there were then
        const had = tasks.get(t.key)?.info;
        if (had && (!had.of || of.every((id) => had.of.includes(id)))) { if (!j.tasks.length) jobs.delete(key); continue; }
        j.tasks.push(t);
        for (const id of short) { j.needed.add(id); j.ids.add(id); }
        j.due = Math.min(j.due, pos.get(short[0]));
      }
    }

    // the stop of its own the player has begun with other tasks of this job → [the link of the
    // next step of throws, its number]
    const begunAs = ({ portal, tasks: list }) => [...tasks].find(([key, r]) => r.spot && Array.isArray(r.step) && key.endsWith(':' + portal.key) && list.some((t) => r.step.includes(t.key)))?.[1].spot;
    // A stop of the player's list at a portal that throws later in it stays apart while something is to do between the two
    const apart = (key, own) => {
      const k = spots.findIndex((s) => s.key === key);
      return !!own && k >= 0 && (steps.some((s) => s.todo.length && s.i >= spots[k].at && s.i < own.i)
        || spots.some((s, x) => x > k && s.at <= own.i && Number.isFinite(jobs.get(s.key)?.due) && !ownStep(s.key, jobs.get(s.key).due)));
    };
    const joined = (job) => { const own = begunAs(job) ? null : ownStep(job.portal.key, job.due); return apart(job.portal.key, own) ? null : own; };
    const seq = steps.slice(), stops = [];
    for (const job of jobs.values()) {
      if (!Number.isFinite(job.due)) continue;
      const own = joined(job);
      if (own) { own.tasks = job.tasks; job.step = own; continue; }
      stops.push(job.step = { portal: job.portal, links: [], todo: [], tasks: job.tasks, ids: job.ids, due: job.due, stop: true, bad: null, lost: [], spot: spots.findIndex((s) => s.key === job.portal.key) });
    }
    const before = (i) => seq.findIndex((s) => s === steps[i]);
    const listed = stops.filter((s) => s.spot >= 0).sort((x, y) => x.spot - y.spot);
    for (const s of listed) {
      const { at: want } = spots[s.spot];
      s.want = want;
      const next = Math.min(want, s.due);
      seq.splice(next < steps.length ? before(next) : seq.length, 0, s);
    }
    const starts = auto && !begun ? start : null, atWork = [];
    const first0 = () => { const stop = seq.findIndex((x) => x.stop); return stop < 0 ? before(f) : Math.min(before(f), stop); };
    // a stop the player has begun is where it was, and nothing new comes before it
    for (const s of stops.filter((x) => x.spot < 0)) {
      const was = begunAs(s);
      if (!was) continue;
      const [link, n] = was, next = seq.findIndex((x) => x.links.some((e) => e.id === link));
      const gone = new Set([...tasks].filter(([key, x]) => key.includes(':') && x.spot?.[1] < n && !jobs.get(key.slice(key.indexOf(':') + 1))?.step?.stop).map(([, x]) => x.spot[1])).size;
      const at = Math.max(first0(), Math.min(n - 1 - gone, next < 0 ? Infinity : next, before(s.due)));
      seq.splice(at, 0, s);
      atWork.push(s);
    }
    // the way goes on from the stop done last, if no throw was made since
    const [end] = [...tasks].filter(([key, r]) => key.includes(':') && r.spot && !jobs.get(key.slice(key.indexOf(':') + 1))?.step).sort(([, x], [, y]) => y.spot[1] - x.spot[1]);
    const from0 = (j) => {
      if (!end || j !== first0()) return seq[j - 1]?.portal;
      const next = seq.findIndex((x) => x.links.some((e) => e.id === end[1].spot[0]));
      return next >= 0 && next < j ? seq[j - 1]?.portal : pointAt(end[0].slice(end[0].indexOf(':') + 1));
    };
    for (const s of stops.filter((x) => x.spot < 0 && !atWork.includes(x)).sort((x, y) => x.due - y.due)) {
      const to = before(s.due);
      let from = Math.max(first0(), ...atWork.map((x) => seq.indexOf(x) + 1).filter((i) => i <= to));
      if (starts === s.portal.key) { seq.splice(from, 0, s); continue; }
      // before the player's first step only what that step needs, and before the one being thrown from
      const start = starts ? seq.findIndex((x) => x.portal.key === starts) : steps[f] === here ? before(f) : -1;
      if (start >= 0 && start < to) from = Math.max(from, start + 1);
      let best = to, least = Infinity;
      for (let j = from; j <= to; j++) {
        const a = from0(j), b = seq[j].portal;
        const detour = (a ? far(a, s.portal) : 0) + far(s.portal, b) - (a ? far(a, b) : 0);
        if (detour < least - 1e-6) { least = detour; best = j; }
      }
      seq.splice(best, 0, s);
    }

    // Now that all have their places each hurdle goes to the first. A stop with nothing left
    // to take down is no more, nor one the portal's own step is early enough for without
    // what others have taken; then the rest is looked at again
    const idle = (t) => !t.ends && (t.kind === 'raze' || (t.kind === 'virus' && !t.fall));
    for (let changed = true; changed;) {
      const place = new Map(seq.map((s, i) => [s, i]));
      for (const h of falls) giver.set(h, least(h.from.filter((key) => jobs.get(key).step), (key) => place.get(jobs.get(key).step)));
      give();
      changed = false;
      for (const j of jobs.values()) {
        if (!j.step?.stop) continue;
        const gone = j.tasks.every(idle), own = gone ? null : joined(j);
        if (!gone && !own) continue;
        seq.splice(seq.indexOf(j.step), 1);
        if (own) own.tasks = j.tasks;
        j.step = own;
        changed = true;
      }
    }
    // The portal the player begins at is the first of what is left, whatever is marked elsewhere. If its own step can't
    // be, for what it needs is done elsewhere, what is to do at the portal itself is done first, its throws are come back for
    const own0 = starts && starts === open.start ? jobs.get(starts) : null;
    const from = first0();
    if (own0?.step?.stop) seq.splice(from, 0, ...seq.splice(seq.indexOf(own0.step), 1));
    else if (own0?.step && own0.tasks.length && seq.indexOf(own0.step) > from) {
      own0.step.tasks = [];
      seq.splice(from, 0, own0.step = { portal: own0.portal, links: [], todo: [], tasks: own0.tasks, ids: own0.ids, due: own0.due, stop: true, bad: null, lost: [], spot: -1 });
    }
    for (const { step, ids, due: last } of jobs.values()) if (step) { step.ids = ids; if (step.stop) { step.due = last; step.late = step.want > last; } }
    return number(settled(seq, new Set([...jobs.values()].flatMap((j) => (j.step ? j.tasks.map((t) => t.key) : [])))));
  }
  // the list with the tasks done in it. needed: the keys of those still to do
  function settled(seq, needed) {
    const stops = [], front = new Map(); // step → how many done tasks stand first in it
    for (const [key, list] of kept(needed)) for (const t of list) {
      const { spot, step, at: time } = tasks.get(t.key), beside = (s) => s.tasks.some((x) => step?.includes(x.key));
      const own = seq.find((s) => s.portal.key === key && (s.stop ? beside(s) : s.links.some((e) => e.id === step)));
      if (own) { const n = front.get(own) ?? 0; own.tasks = [...own.tasks.slice(0, n), t, ...own.tasks.slice(n)]; front.set(own, n + 1); continue; }
      const same = stops.find((s) => s.portal.key === key && (beside(s) || s.with.has(t.key)));
      if (!same) { stops.push({ portal: spotAt(key, t.name), links: [], todo: [], tasks: [t], ids: new Set(), stop: true, bad: null, lost: [], put: spot, time, with: new Set(step) }); continue; }
      same.tasks.push(t);
      for (const k of step ?? []) same.with.add(k);
      if (time > same.time) Object.assign(same, { put: spot, time });
    }
    for (const s of stops.sort((x, y) => (x.put?.[1] ?? 0) - (y.put?.[1] ?? 0) || x.time - y.time)) {
      // before the throws it was done before, there with the number it had
      const [link, n = 1] = s.put ?? [], next = seq.findIndex((x) => x.links.some((e) => e.id === link));
      seq.splice(Math.min(n - 1, next < 0 ? seq.length : next), 0, s);
    }
    return seq;
  }
  const number = (seq) => seq.map((s, i) => Object.assign(s, { n: i + 1, done: !s.todo.length && s.tasks.every((t) => t.mark), dist: i ? far(seq[i - 1].portal, s.portal) : 0 }));

  // ---- what comes of it ----
  const byLink = fieldsByLink(world.fields);
  const banks = new Map(world.fields.map((f) => [f, new Map()])); // field → its side by each of its links
  for (const f of world.fields) f.size = fieldSize(f.ps);
  // as closedFields in game/link-rules.js, each side of each field worked out once
  function close(e, fresh) {
    const top = new Map();
    for (const f of fresh) {
      const by = banks.get(f);
      if (!by.has(e.id)) { const p = f.ps.find((v) => v.key !== e.from.key && v.key !== e.to.key); by.set(e.id, p ? fieldBank(e.from, e.to, p) : 0); }
      const bank = by.get(e.id);
      if (bank && (!top.has(bank) || f.size > top.get(bank).size)) top.set(bank, f);
    }
    return [...top.values()];
  }
  const everyLink = [...plan.links], crossing = new Map();
  for (let i = 0; i < everyLink.length; i++) for (let k = i + 1; k < everyLink.length; k++) {
    const [x, y] = [everyLink[i], everyLink[k]];
    if (!arcsCross(x.arc ??= arcOf(x.a, x.b), y.arc ??= arcOf(y.a, y.b))) continue;
    for (const [p, q] of [[x, y], [y, x]]) { if (!crossing.has(p.id)) crossing.set(p.id, []); crossing.get(p.id).push(q.id); }
  }
  const barred = new Map(); // throw → what stays in its way
  const waits = new Map(); // throw → what others are to take away first
  for (const h of hurdles) if (h.others || !h.from.length) for (const id of h.over) { const to = h.others ? waits : barred; if (!to.has(id)) to.set(id, h); }
  // What the thrown links have closed covers too. They are thrown again here in turn, with
  // those that fall by a virus of the plan: a field one of them has cost doesn't come of itself
  const went = [...new Set([...marked, ...seenLinks.map((q) => q.key)])].filter((id) => ids.has(id) && isUp(id)), again = new Set(went);
  const covered = new Set(world.covered), stood = new Set([...world.initial, ...standing]), then = new Set([...stood].filter((id) => !again.has(id)));
  // the fields of the plan that stand, by their corners: a side of each is a link of the plan
  const upFields = new Set(after.fields.filter((f) => (!faction || f.faction === faction) && f.v.some((v, i) => ids.has(linkKey(v, f.v[(i + 1) % 3])))).map((f) => pointSetKey(f.v)));
  const byId = new Map(plan.links.map((e) => [e.id, e]));
  for (const id of went) {
    then.add(id);
    for (const f of close(byId.get(id), (byLink.get(id) || []).filter((x) => x.edges.every((k) => then.has(k))))) {
      if (f.ps.some((p) => virus.has(p.key))) continue;
      upFields.add(pointSetKey(f.ps));
      for (const p of f.over) covered.add(p.key);
    }
  }

  // Walks the list: a throw that can't be made closes nothing. → {fields: there will be at the
  // end, those that stand with them, path, bad: [{e, by}], made: step → its fields, gains:
  // throw → how many, lost: how many triangles come to nothing}
  function tally(steps) {
    const done = new Set(stood), under = new Map([...covered].map((k) => [k, null])), bad = [], made = new Map(), gains = new Map();
    let fields = upFields.size, path = 0, lost = 0;
    for (const s of steps) {
      path += s.dist;
      const got = [];
      for (const e of s.todo) {
        const by = barred.get(e.id) || (under.has(e.from.key) && { cover: under.get(e.from.key) }) ||
          (crossing.get(e.id)?.some((id) => done.has(id)) && { self: true });
        if (by) { bad.push({ e, step: s, by }); continue; }
        done.add(e.id);
        const ready = (byLink.get(e.id) || []).filter((x) => x.edges.every((id) => done.has(id))), made = close(e, ready);
        lost += ready.length - made.length;
        for (const f of made) {
          got.push(f);
          gains.set(e.id, (gains.get(e.id) ?? 0) + 1);
          fields++;
          for (const p of f.over) if (!under.has(p.key)) under.set(p.key, s);
        }
      }
      made.set(s, got);
    }
    return { fields, path, bad, made, gains, lost };
  }

  // ---- where to begin and to finish ----
  // Where the player hasn't said, the app tries every portal, so that nothing the player can pick there is
  // better: fewer throws that can't be made, then more fields, then a shorter way with its stops. Of
  // a large plan the two aren't tried together (TOGETHER), of a larger one not at all (ALONE); there only what
  // the other places lose is told (atEdge()), not the way. Once something is done the linking stays with what was chosen (GOES)
  // while no other way makes more of the plan: a mark is not to turn the list about for a hundred metres.
  // The portal the player begins at needn't throw all it has at once: that may close a field over portals still to
  // throw. Where it costs fields only what is to do there is done first, or the throws that cost nothing, and it is come back to for the rest (putOff)
  // → {steps, start, tried: {start, end}: whether they can be, goes: two portals, '' for the usual walk, '?' while
  // the player says it, and LATE if the throws of the first portal are put off}
  function choose() {
    const was = hold?.get(GOES)?.split(' '), free = [!open.start && !begun, !open.end], got = pick(free, begun || tasks.size ? was : null);
    const late = got.late || (begun && was?.[2] === LATE);
    return { ...got, goes: [...[got.start, got.end].map((key, i) => (free[i] ? key ?? '' : was?.[i] ?? '?')), ...(late ? [LATE] : [])].join(' ') };
  }
  let weigh = null; // quick(), one for all the lists
  function pick(free, goes) {
    const plain = { steps: orders.walk(open.start, open.end), start: open.start, end: open.end }, n = new Set(plain.steps.map((s) => s.portal)).size;
    const both = n <= TOGETHER || begun, tried = { start: true, end: true };
    if (list.own || !throws.length || input.usual) return { ...plain, tried };
    const { here } = orders, off = !!open.start && (begun ? here === open.start && list.calc : true), few = n > ALONE || (!both && !(free[0] && free[1]));
    if (n > ALONE) tried.start = tried.end = false; else if (few) Object.assign(tried, { start: !free[0], end: !free[1] });
    // what was thrown in the first visit to a portal come back to later stays a step of its own
    const led = begun && goes?.[2] === LATE && open.start && list.calc ? leading() : new Set(), walk = (from, to) => split(orders.walk(from, to), led);
    if (few && !off) return { ...plain, steps: split(plain.steps, led), tried };
    // the step begun goes on, if it was to be the first
    const first = few ? [open.start] : begun ? (here && here !== open.end ? (here === (open.start ?? goes?.[0]) ? [here] : [null, here]) : [null]) : free[0] ? [null, ...[...portals.keys()].sort()] : [open.start];
    const last = few ? [open.end] : free[1] ? [null, ...[...new Set(throws.map((e) => e.from.key))].sort()] : [open.end];
    const tries = [];
    const worth = weigh ??= quick();
    for (const start of first) for (const end of last) {
      // It doesn't begin where it is to finish, but where the player says both. Nor is the player sent from the step begun to
      // come back to it, but where it was to finish there already
      if (!few && end && ((end === start && !begun && (free[0] || free[1])) || (free[1] && begun && (end === start || (end === here && end !== goes?.[1]))) || (!both && start))) continue;
      const steps = walk(start, end);
      tries.push({ steps, start, end, ...worth(steps) });
    }
    if (off) tries.push(...putOff(tries, walk, worth, led));
    const fits = (x) => (begun || (x.start ?? '') === (open.start ?? goes[0])) && (x.end ?? '') === (open.end ?? goes[1]), was = goes ? tries.filter(fits) : [];
    const kept = was.find((x) => !!x.late === (goes[2] === LATE)) ?? was[0], [usual] = tries, onto = new Map();
    for (const e of throws) onto.set(e.to.key, (onto.get(e.to.key) ?? 0) + 1);
    tries.sort((x, y) => x.bad - y.bad || y.fields - x.fields || x.path - y.path);
    const good = tries.filter((x) => x.bad === tries[0].bad && x.fields === tries[0].fields);
    if (good.includes(kept)) return { ...kept, tried };
    if (needs.size || tasks.size || throws.some((e) => stock(e.to.id) < onto.get(e.to.key))) {
      let least = Infinity;
      for (const x of good) {
        if (x.path > least + SAME_WAY) { x.path = Infinity; continue; }
        x.path = arrange(x.steps.map(({ portal, links }) => ({ portal, links, bad: null, lost: [] })), [], x.start).reduce((sum, s) => sum + s.dist, 0);
        least = Math.min(least, x.path);
      }
    }
    const least = Math.min(...good.map((x) => x.path)), same = (x) => x.path <= least + SAME_WAY;
    return { ...(good.includes(usual) && same(usual) ? usual : good.find(same)), tried };
  }
  // What the plan comes to with this portal to begin (which: 'start') or to finish at ('end'; null: as the app chooses), by the
  // throws alone → {bad: how many can't be made, fields}. Far cheaper than the steps counted anew
  function atEdge(which, key) {
    const was = { start: open.start, end: open.end }, kept = orders;
    open[which] = key;
    if (open.start === open.end) open.end = null; // as setEdge() has it
    try {
      if (list.calc && throwers.size) orders = ordered(); // their visits depend on the two
      const { steps } = choose(), { bad, fields } = (weigh ??= quick())(steps);
      return { bad, fields };
    } finally { Object.assign(open, was); orders = kept; }
  }
  // the throws the linking began with, one after another from the portal the player begins at
  function leading() {
    const from = new Map(plan.links.map((e) => [e.id, e.from.key])), n = up.findIndex((id) => from.get(id) !== open.start);
    return new Set(n < 0 ? up : up.slice(0, n));
  }
  // the steps with these throws, all of one portal, in a step before all the rest
  function split(steps, ids) {
    if (!ids.size) return steps;
    const all = steps.flatMap((s) => s.links), set = [...ids].map((id) => all.find((e) => e.id === id)).filter(Boolean);
    if (!set.length) return steps;
    return [{ portal: set[0].from, links: set }, ...steps.map((s) => (s.links.some((e) => ids.has(e.id)) ? { ...s, links: s.links.filter((e) => !ids.has(e.id)) } : s)).filter((s) => s.links.length)];
  }
  // The same lists with the throws of the first portal where they would be if it weren't the first, as far as that is
  // no worse for the plan. It is still the first step: for what is to do there, else for the throws from it that cost
  // nothing, or the one that costs the least. If there is neither, it isn't the first with its throws in front either
  function putOff(tries, walk, worth, led) {
    const less = (x, y) => x.bad > y.bad || (x.bad === y.bad && x.fields < y.fields), best = tries.reduce((x, y) => (less(x, y) ? y : x));
    const leads = (steps) => arrange(steps.map(({ portal, links }) => ({ portal, links, bad: null, lost: [] })), [])[0]?.portal.key === open.start;
    const all = [...new Set(tries.map((x) => x.end))].map((end) => { const steps = walk(null, end); return { steps, start: open.start, end, late: true, ...worth(steps) }; }).filter((x) => !less(x, best));
    if (!all.length) return [];
    if (!begun) { const first = all.filter((x) => leads(x.steps)); if (first.length) return first; }
    const fore = leads(best.steps), top = all.reduce((x, y) => (less(x, y) ? y : x)), ready = (p) => side(p) === 'mine' && (p.resos ?? 8) === 8 && stock(p.id) !== 0;
    const fine = all.filter((x) => !less(x, top)), got = (list.calc ? fine : []).map((whole) => {
      const its = whole.steps.flatMap((s) => s.links).filter((e) => e.from.key === open.start && todo.has(e.id) && ready(e.to)), now = new Set(led);
      const first = (e) => { const steps = split(whole.steps, new Set([...now, e.id])); return { ...whole, steps, ...worth(steps) }; };
      // one that can be the first is to throw something there
      const least = led.size || !its.length || !fore ? whole : its.map(first).reduce((x, y) => (less(x, y) ? y : x));
      let to = led.size ? whole : null; // something has been thrown already
      for (const e of its) { const x = first(e); if (!less(x, least)) { now.add(e.id); to = x; } }
      return to;
    }).filter((x) => x && !less(x, best));
    return got.length ? got : begun || !fore ? fine : [];
  }
  // What tally() below comes to for the throws alone, for many lists of the same steps
  function quick() {
    const num = new Map(throws.map((e, i) => [e.id, i])), spot = new Map(plan.portals.map((p, i) => [p.key, i]));
    const bar = throws.map((e) => barred.has(e.id)), from = throws.map((e) => spot.get(e.from.key));
    const across = throws.map((e) => (crossing.get(e.id) ?? []).map((id) => num.get(id) ?? (stood.has(id) ? -1 : -2)).filter((i) => i > -2));
    const fields = world.fields, at = new Map(fields.map((f, i) => [f, i])), of = throws.map((e) => (byLink.get(e.id) ?? []).map((f) => at.get(f)));
    const left0 = fields.map((f) => f.edges.filter((id) => !stood.has(id)).length), over = fields.map((f) => f.over.map((p) => spot.get(p.key)));
    const under0 = plan.portals.map((p) => +covered.has(p.key));
    const its = new WeakMap(), stepOf = (s) => { if (!its.has(s)) its.set(s, { i: spot.get(s.portal.key), of: s.links.map((e) => num.get(e.id)).filter((i) => i != null) }); return its.get(s); };
    const roads = new Map(), road = (x, y, a, b) => { const k = x * spot.size + y; let d = roads.get(k); if (d === undefined) roads.set(k, d = far(a, b)); return d; };
    return (steps) => {
      const left = left0.slice(), under = under0.slice(), done = new Uint8Array(throws.length);
      let bad = 0, made = upFields.size, path = 0, was = null, prev = null;
      for (const s of steps) {
        const q = stepOf(s);
        if (was) path += road(was.i, q.i, prev.portal, s.portal);
        was = q; prev = s;
        for (const i of q.of) {
          if (bar[i] || under[from[i]] || across[i].some((j) => j < 0 || done[j])) { bad++; continue; }
          done[i] = 1;
          let ready = null;
          for (const f of of[i]) if (!--left[f]) (ready ??= []).push(f);
          if (ready) for (const f of close(throws[i], ready.map((x) => fields[x]))) { made++; for (const p of over[at.get(f)]) under[p] = 1; }
        }
      }
      return { bad, fields: made, path };
    };
  }

  const chosen = choose(), order = orders.checked(chosen.steps);
  const base = order.steps.map((s) => ({ portal: s.portal, links: s.links, bad: s.bad, lost: s.lost, num: s.links.find((e) => e.step != null)?.step ?? null }));
  const spots = [...list.stops].sort((x, y) => x[1] - y[1]).map(([key, num]) => {
    const i = base.findIndex((s) => s.num == null || s.num > num);
    return { key, at: i < 0 ? base.length : i };
  });
  const steps = arrange(base, spots, chosen.start), sum = tally(steps);
  for (const s of steps) for (const t of s.tasks) for (const h of t.ends ?? []) Object.assign(h, { portal: s.portal, step: s });
  if (input.advise) advise(hurdles, fallsWith(plan, standing));
  for (const s of steps) {
    s.fields = sum.made.get(s);
    if (s.bad?.by) s.bad = { ...s.bad, by: steps.find((x) => x.i === s.bad.by - 1).n };
  }
  plan.triangles = world.fields;
  plan.order = { steps: steps.filter((s) => s.links.length), manual: order.manual, lost: order.lost };

  // ---- another place for a step ----
  // where step s can go: [{at: how many steps stand before it, after: the step before or
  // null, path, fields: what changes, why: nothing or why not, steps: the list then}]
  function places(s) {
    const rest = steps.filter((x) => x !== s), out = [];
    const from = Math.min(...rest.map((x, i) => (x.done ? Infinity : i)), rest.length);
    const to = s.stop ? rest.indexOf(steps.find((x) => x.i === s.due)) : rest.length;
    for (let at = from; at <= to; at++) {
      if (at === steps.indexOf(s)) continue;
      const next = relist([...rest.slice(0, at), s, ...rest.slice(at)]), t = tally(next);
      out.push({ at, after: rest[at - 1] ?? null, path: t.path - sum.path, fields: t.fields - sum.fields, why: worse(t), steps: next });
    }
    return out;
  }
  // what a throw can't be made for in another list, if there are more such throws than now
  function worse(t) {
    return t.bad.length > sum.bad.length ? (t.bad.find((b) => !sum.bad.some((x) => x.e === b.e)) ?? t.bad[0]).by : null;
  }
  // a list as the player would keep it: the stops at their places, unless too late
  function relist(all) {
    const next = all.filter((s) => !s.stop), at = [];
    let i = 0;
    for (const s of all) if (s.stop) s.done || at.push({ key: s.portal.key, at: i }); else i++;
    return arrange(next.map(({ portal, links, bad, lost }) => ({ portal, links, bad, lost })), at);
  }

  // what comes of another list of the same throws, see places()
  function reorder(all) {
    const next = relist(all), t = tally(next);
    return { steps: next, fields: t.fields, path: t.path, bad: t.bad, why: worse(t) };
  }

  // what of the plan is made: the links that can be thrown, the fields that close
  let most = null;
  const clean = !sum.bad.length && !sum.lost && !plan.skipped.length;
  const failed = new Set(sum.bad.map(({ e }) => e.id)), made = plan.links.length - failed.size;
  const drawnIds = new Set([...plan.links, ...plan.skipped].map((e) => e.id)), drawnAt = new Set([...plan.links, ...plan.skipped].flatMap((e) => [e.a.key, e.b.key]));
  return wrapSteps({
    plan, steps, hurdles, standing,
    throws,                       // the links still to throw
    own: list.own,                // is the order the player's
    marks: up,                    // the marked links that stand
    beside: faction ? seenLinks.filter((q) => q.faction === faction && !drawnIds.has(q.key) && isUp(q.key) && q.key.split('|').every((k) => drawnAt.has(k))).map((q) => q.key) : [], // the faction's that stand between two portals of the plan and are not of it
    // fields: that close, drawn as triangles or not; of: with nothing in the way, worked out
    // when it is asked for
    total: { fields: sum.fields, get of() { return most ??= clean && !went.length ? sum.fields : Math.max(sum.fields, fieldsOf(shapes, route)); }, clean, path: sum.path, bad: sum.bad, ap: made * GAME.apMake.link + sum.fields * GAME.apMake.field },
    barred, waits, faction, covered,
    // what the functions of wrapSteps() answer from
    ends: chosen.goes,            // of them as the linking is to keep them
    tried: chosen.tried,          // whether what beginning and finishing elsewhere comes to is worth telling
    facts: { flipped, going: new Set([...leaving, ...razed, ...virus, ...down.keys()]), targets: new Map([...targets].reverse().map((t) => [t.portal.key, t.side])), gains: sum.gains, wanting },
  }, input, { places, reorder, atEdge });
}
// The portal to flip for each hurdle of the player's own faction that nothing is said about yet, the fewest
// for all of them, in h.advice. It is advice alone: the hurdle stays till the player picks. None for what the player
// keeps (h.kept), nor for what is only in the way of throws that can't be made for that; a portal the kept would
// fall with too is advised only if every end is such a one. up(key): the links of the plan that stand and would fall with
// the portal, to be thrown again: each weighs as much as a virus
function advise(hurdles, up) {
  const kept = hurdles.filter(isKept), lost = new Set(kept.flatMap((h) => h.over)), count = new Map(), takes = (key) => count.get(key) ?? 0;
  for (const h of kept) for (const { key } of h.ends) count.set(key, takes(key) + 1);
  const rest = hurdles.filter((h) => h.mine && h.said === undefined && !h.others && !h.portal && !h.over.every((id) => lost.has(id)));
  const good = new Map(rest.map((h) => { const free = h.ends.filter((p) => !takes(p.key)); return [h, free.length ? free : h.ends]; })), of = (hs) => hs.map((h) => good.get(h).map((p) => p.key)), cost = (key) => 1 + takes(key) + up(key);
  const flips = new Set(coverOf(of(rest.filter((h) => !h.field)), cost));
  // a field falls with the links more often than not
  for (const key of coverOf(of(rest.filter((h) => h.field && !good.get(h).some((p) => flips.has(p.key)))), cost)) flips.add(key);
  const falls = (p) => rest.filter((h) => h.ends.some((q) => q.key === p.key)).length;
  for (const h of rest) h.advice = good.get(h).filter((p) => flips.has(p.key)).sort((x, y) => falls(y) - falls(x) || up(x.key) - up(y.key))[0];
}
// portal's key → how many of the plan's links that stand fall with it
export function fallsWith(plan, standing) {
  const up = new Map();
  for (const e of plan.links) if (standing.has(e.id)) for (const { key } of [e.a, e.b]) up.set(key, (up.get(key) ?? 0) + 1);
  return (key) => up.get(key) ?? 0;
}
// left to stand by the player, and nothing picked for another takes it down
export const isKept = (h) => !!h.kept && !h.portal;
const sideOf = (p, flipped, faction) => (flipped.has(p.key) ? 'enemy' : holdOf(p, faction));

// The steps as every place has them: what is counted, and the functions that answer from it. data: of
// planSteps() or its copy that has come from the worker; input: what it was counted from. moves:
// where a step can go and what an end comes to, for a copy worked out here when it is first asked for
export function wrapSteps(data, input, moves = null) {
  const { plan, steps, facts: { flipped, going, targets, gains, wanting }, faction } = data;
  let ids = null, up = null, closed = null, portals = null, here = null;
  const own = () => ids ??= new Set(plan.links.map((e) => e.id)), at = () => up ??= new Set(mapLinks(input.data).map((q) => q.key));
  // the fields of the map → whether they are the plan's
  const fields = () => {
    if (closed) return closed;
    const drawn = new Set([...plan.links, ...plan.skipped].map((e) => e.id));
    return closed = new Map(input.data.fields.filter((f) => f.v?.length === 3 && f.v.every(validPoint))
      .map((f) => [pointSetKey(f.v), f.faction === faction && f.v.every((v, i) => drawn.has(linkKey(v, f.v[(i + 1) % 3])))]));
  };
  const side = (p) => sideOf(p, flipped, faction), counted = () => here ??= planSteps(input);
  return {
    ...data, side,
    places: moves?.places ?? ((s) => { const now = counted(); return now.places(now.steps[steps.indexOf(s)]).map((to) => ({ ...to, after: to.after && steps[now.steps.indexOf(to.after)] })); }),
    reorder: moves?.reorder ?? ((all) => counted().reorder(all)),
    atEdge: moves?.atEdge ?? ((which, key) => counted().atEdge(which, key)),
    // whether a portal goes: taken down, taken over or flipped
    goes: (key) => going.has(key),
    // the portals whose tasks step s waits for in other steps: [{step, tasks}]
    before: (s) => steps.filter((x) => x !== s && x.ids && s.todo.some((e) => x.ids.has(e.id)))
      .map((x) => ({ step: x, tasks: x.tasks.filter((t) => !t.mark && (t.kind !== 'keys' || s.todo.some((e) => t.ids.has(e.id)))) })).filter((x) => x.tasks.length),
    // whether a link or a field is on the map; all of a portal there but the plan's own, in
    // the way or not: that is what falls with it; the fields throw id closes; the keys
    // missing to a portal
    onMap: (id) => at().has(id) || fields().has(id),
    thingsOf: (key) => [...[...at()].filter((id) => !own().has(id)), ...[...fields()].filter(([, ours]) => !ours).map(([id]) => id)].filter((id) => id.split('|').includes(key)),
    gain: (id) => gains.get(id) ?? 0,
    lacks: (key) => wanting.get(key) ?? 0,
    // and how a portal stands: {side, resos}
    stand: (key) => { const p = (portals ??= new Map(plan.portals.map((q) => [q.key, q]))).get(key); return { side: p ? side(p) : targets.get(key) ?? null, resos: p?.resos ?? null }; },
  };
}

// ---- how many fields a drawing comes to ----
// With nothing on the map in the way, from the first throw on: by the player's order and
// directions, or by those it was worked out with, or the app's own, if more close so. A link left out counts. One
// number for the plan wherever it is named: the drawing alone sets it, not the map
const NOTHING = { portals: [], corners: [], fields: [] }, counted = new Map(), KEPT = 1000;
function drawingKey(shapes, route) {
  const sides = [];
  eachSide(shapes, (id, s, i) => sides.push(id, s.nitc?.dir?.[i] ?? '', coordKey(s.latLngs[i]), s.nitc?.step?.[i] ?? '', s.nitc?.seq?.[i] ?? '', s.nitc?.live?.[i] ? 1 : '', s.nitc?.calc?.[i] ?? '', s.nitc?.pin?.[i] ?? ''));
  return hashOf(sides.join() + JSON.stringify(route ?? null));
}
// n: as the worker has counted it
export function knowFields(shapes, route, n) { keep(drawingKey(shapes, route ?? null), n); }
function keep(key, n) {
  counted.set(key, n);
  if (counted.size > KEPT) counted.delete(counted.keys().next().value);
}
// known: only what has been counted already, else null
export function fieldsOf(shapes, route = null, { known = false } = {}) {
  const key = drawingKey(shapes, route), had = counted.get(key);
  if (had != null) { counted.delete(key); counted.set(key, had); return had; }
  if (known) return null;
  // what stood before the plan (live) is there from the start
  const links = [];
  eachSide(shapes, (id, s, i) => { if (s.nitc?.live?.[i]) links.push({ id, a: s.latLngs[i], b: s.latLngs[(i + 1) % s.latLngs.length], faction: 'res' }); });
  const data = { ...NOTHING, links }, open = openRoute(route);
  const count = (list, said) => planSteps({ shapes: list, route: said, faction: 'res', data }).total;
  const without = (...rows) => shapes.map(({ nitc, ...s }) => ({ ...s, nitc: Object.fromEntries(Object.entries(nitc ?? {}).filter(([k]) => !rows.includes(k))) }));
  const all = changeRoute(route, (o) => { o.skip.clear(); o.raze.clear(); });
  let got = count(shapes, all), most = got.fields;
  // the player's order may be the worse one, then the directions
  if (!got.clean && orderOf(shapes, route).own || open.start || open.end) {
    got = count(without('step', 'seq'), changeRoute(all, (o) => { o.steps = null; o.start = o.end = null; }));
    most = Math.max(most, got.fields);
  }
  if (!got.clean && (open.roles.size || shapes.some((s) => s.nitc?.dir))) most = Math.max(most, count(without('step', 'seq', 'dir', 'pin'), null).fields);
  keep(key, most);
  return most;
}

// The triangles step s brings to nothing: of several on one side only the largest closes. A
// loss only while the plan comes to fewer fields than it could: in the best order too some
// triangles may never close
export const lostIn = ({ total }, { lost }) => (lost?.length ? Math.min(lost.length, total.of - total.fields) : 0);

// ---- in words ----------------------------------------------------------------
export const nameOf = (p) => p.name || (p.bare ? 'Вершина без портала' : 'Портал без имени');
// inside a sentence; of: whose, from what
export const quoted = (p, of = false) => (p.name ? `«${p.name}»` : p.bare ? `вершин${of ? 'ы' : 'а'} без портала` : `портал${of ? 'а' : ''} без имени`);
// the ends of a link or a field, the same way round whoever has them
export const inOrder = (ends) => [...ends].sort((p, q) => (coordKey(p) < coordKey(q) ? -1 : 1));
// a link on the map by those of its ends that have names
export function linkName(ends) {
  const [a, b] = inOrder(ends);
  const known = [a, b].filter((p) => p.name);
  return 'линк' + (known.length === 2 ? ` ${quoted(a)} – ${quoted(b)}` : known.length ? ` с ${quoted(known[0])}` : '');
}
// whether link e, left out, would be a side of a field
function closes({ links, skipped }, e) {
  const beside = (p) => new Set([...links, ...skipped].flatMap((x) => (x === e ? [] : x.a === p ? [x.b] : x.b === p ? [x.a] : [])));
  const far = beside(e.b);
  return [...beside(e.a)].some((p) => far.has(p));
}
// why the plan comes to fewer fields than it could; '' if it doesn't
export function shortText({ plan, steps, hurdles, total, faction }) {
  if (total.fields >= total.of) return '';
  const sides = new Set(plan.triangles.flatMap((f) => f.edges)), bad = total.bad.filter(({ e }) => sides.has(e.id));
  // a field goes by the links of its own that are in the way
  const by = new Set(bad.flatMap((b) => b.by.sides ?? [b.by.id])), stay = hurdles.filter((h) => by.has(h.id)), n = stay.length;
  const out = [];
  if (n) out.push((n > 1 || !faction ? 'мешают ' : 'мешает ') + (faction ? (n > 1 ? 'ваши ' : stay[0].field ? 'ваше ' : 'ваш ') + thingsText(stay) : 'линки и поля на карте'));
  if (plan.skipped.some((e) => closes(plan, e))) out.push('пропущены линки');
  if (bad.some((b) => 'cover' in b.by)) out.push('порталы окажутся под полем');
  if (bad.some((b) => b.by.self)) out.push('план пересекает сам себя');
  if (!out.length) out.push('часть полей замыкается с одной стороны');
  return out.join(', ');
}
// links and fields, a single one without its number
export function thingsText(hurdles) {
  const fields = hurdles.filter((h) => h.field).length, links = hurdles.length - fields;
  return [links && (links > 1 ? plural(links, 'линк', 'линка', 'линков') : 'линк'), fields && (fields > 1 ? fieldsText(fields) : 'поле')].filter(Boolean).join(' и ');
}
export const cap = (text) => text[0].toUpperCase() + text.slice(1);
export const pathText = (m) => (Math.abs(m) >= 1000 ? (m / 1000).toFixed(Math.abs(m) >= 100000 ? 0 : 1).replace('.', ',') + ' км' : Math.round(m) + ' м');
export const fieldsText = (n) => plural(n, 'поле', 'поля', 'полей');
export const changeText = (n) => (n ? `${n > 0 ? '+' : '−'}${fieldsText(Math.abs(n))}` : 'поля целы');
// how the path changes, and what a change of the order comes to: {path, fields} of plan-prices.js
export const signedPath = (m) => (Math.abs(m) < 0.5 ? 'путь тот же' : `путь ${m > 0 ? '+' : '−'}${pathText(Math.abs(m))}`);
export const costText = (c) => `${signedPath(c.path)}${c.fields ? `, ${changeText(c.fields)}` : ''}`;
export const isBetter = (c) => c.fields > 0 || (c.fields === 0 && c.path < -0.5);
export const keysText = (n) => plural(n, 'ключ', 'ключа', 'ключей');
export function taskText(t) {
  if (t.kind === 'virus') return 'применить вирус';
  if (t.kind === 'raze') return 'снести';
  if (t.kind === 'keys') return `взять ${keysText(t.count)}`;
  return t.capture ? (t.enemy ? 'снести и захватить' : 'захватить') : 'поставить 8 резонаторов';
}
export function linkBlockText(block) {
  if (!block) return '';
  if (block.marks) return 'По отметкам портал под полем. Если линки упали, сбросьте отметки';
  return block.by == null ? 'Портал уже под полем' : 'Под полем шага ' + block.by + ': отсюда не кинуть';
}
