// The walk of the linking: what is done, the links thrown and the other tasks of the
// steps, and which step to show when the steps have changed under it. No DOM and no map
// here; the panel is draw-linkrun.js.
//
// A plan may be edited in the middle of its linking, and the walk goes on while
// another place is open or the plan is hidden: marks come from the map and COMM
// all the time. A mark holds by the ends of a link, whichever way it is thrown,
// and stays when the link is taken out of the plan: undo brings both back.
//
// Only a link of the agent's own faction is a thrown one: another's in its place
// makes no mark and takes away the one there was, and so does a portal of the
// link that is not ours any more. Whose the agent is may not be known yet: then
// nothing is marked. A link that a load should have shown and didn't has fallen.
// One COMM has told of may be late there: for LATE_MS after its word no load takes the mark
// away, COMM alone does. The time of that word is kept with the mark, for a reload and another tab.
//
// The map is behind the player, too. A link of another faction that stood there before the
// player's own mark is one the player has taken down: it says nothing against the mark, and is
// treated as a link the map doesn't show yet. One that has come since the mark takes it away.
//
// The marks are kept in the order they were made: the order of the steps goes by
// it (draw-linkorder.js).
//
// The player may mark a task before the map shows it. Such a mark is a record of its own
// besides (state/plan-marks.js), until what the map, COMM or the inventory says agrees:
// nothing but the player takes it back, or the word that it can't be so any more
// (another's link in its place, a portal lost). A throw the map goes on not to show is
// asked about, once. Of the tasks that got done by themselves those of the step on
// screen are recorded: the step stays where it was done.
//
// The directions the app has chosen are held from the first look at the linking: the player
// gathers keys for them. They are kept beside the marks, over a reload and for another tab. The
// player's arrows and roles are stronger (link-directions.js), one that can't be thrown any
// more is chosen anew. They go with the progress reset, and while nothing is marked with
// links drawn or taken out: another drawing has other busy portals.
import { coordKey, linkKey, pointSetKey, validPoint } from '../game/link-rules.js';
import { hashOf } from './plan-format.js';
import { linksOf } from './draw-links.js';
import { LATE_MS, inside, showsLink } from './plan-sight.js';
import { GOES } from './plan-steps.js';

// A record: [when, state, its place: a link of the next step of throws and the number it
// had, all the links and fields the map had of the portal, they fell with it (of a throw: its own
// id, if another faction's link stood in its place), a link of the step it was a part of
// or, of a stop, its tasks, what the task was]. Tasks by their keys, own:, raze: or keys:
// and the portal's; throws by the link's id.
// state: 'hand', marked by the player; 'sure', and said so when asked; 'map', seen done; of a throw:
// COMM has told of it then, and no load has shown it yet
const pack = (r) => {
  const row = [r.at, r.state, r.spot ?? null, r.ends ?? null, r.step ?? null, r.info ?? null];
  while (row.at(-1) === null) row.pop();
  return row;
};
const strings = (x) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string') : null);
export function readTasks(saved) {
  const out = new Map();
  for (const [key, row] of Object.entries(saved ?? {})) {
    if (!Array.isArray(row) || !Number.isFinite(row[0]) || !['hand', 'sure', 'map'].includes(row[1])) continue;
    const [at, state, spot, ends, step, info] = row;
    if (key.includes(':') && !['own', 'raze', 'virus', 'keys'].includes(info?.kind)) continue;
    out.set(key, { at, state, spot: Array.isArray(spot) && Number.isInteger(spot[1]) ? [spot[0], spot[1]] : null, ends: strings(ends), step: strings(step) ?? (typeof step === 'string' ? step : null), info: info ?? null });
  }
  return out;
}
// what the task was, to tell of it once the map asks for it no more
const infoOf = ({ kind, enemy, capture, deploy, resos, count, of }, { portal }) =>
  Object.fromEntries(Object.entries({ kind, enemy, capture, deploy, resos, count, of, name: portal.name }).filter(([, v]) => v));
const pointAt = (key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng }; };

// The thrown links of what is kept, ids: the list of them. An older version open beside writes its
// own over ours and knows nothing of the marks by hand: a mark goes with its record, so where
// there is a record the link is thrown
export const thrownOf = (ids, tasks) => new Set([...ids, ...[...tasks].filter(([key, r]) => !key.includes(':')).map(([id]) => id)]);

// The held directions as kept: [the hash of the links they are for, {link id: which of its two
// ends throws, 0 or 1}, where the list begins and ends (GOES of plan-steps.js)]. → link id → the portal's key; null: none, or not readable
function readHold(saved, links) {
  const [of, ends, goes] = Array.isArray(saved) ? saved : [];
  if (typeof of !== 'string' || !ends || typeof ends !== 'object' || Array.isArray(ends)) return null;
  return { of, hold: new Map([...Object.entries(ends).filter(([id, i]) => links.has(id) && (i === 0 || i === 1)).map(([id, i]) => [id, id.split('|')[i]]), ...(typeof goes === 'string' ? [[GOES, goes]] : [])]) };
}

const drawingOf = (links) => [...links.keys()].sort().join(' ');
// what the player has decided about the links, and nothing the app chooses:
// the automatic direction and order change with the map
export const printOf = (links, route) => [...links.values()].map((e) => [e.id, e.from, e.step, e.seq, ...(e.n ? [e.by, e.n] : [])].join('>')).sort().join(' ') + (route ? JSON.stringify(route) : '');

// load(planId) → the ids of the marked links, loadTasks(planId) → the records; save(planId,
// ids, records) → false: they didn't fit; loadHold(planId), saveHold(planId, record or null): the directions; team() → the agent's faction, null: not known; without it every link is taken for ours;
// owing(): there are marks not written, to be tried again by sync() (walk-keeper.js)
export function createWalk({ load, loadTasks = () => ({}), save, loadHold = () => null, saveHold = () => {}, team, owing = () => {} }) {
  let planId = null, links = new Map(), print = '', shown = '', drawn = '', heldFor = '', thrown = new Set(), startedAt = 0;
  let seen = null, seenAt = 0;  // the last map snapshot taken in, and its time
  let fallen = new Set();       // links COMM saw destroyed since it
  let foes = new Set();         // links of the plan another faction's stood in the place of, until a load shows it gone
  let list = [], open = null;   // the steps as last shown, and the one on screen
  let hold = new Map();         // link → the key of the portal it is thrown from
  let heard = new Map();        // the same as last heard from another tab
  const since = new Map();      // mark → the time of the last load or event that showed its link
  const lacked = new Set();     // links a load should have shown and didn't: seen later, they are thrown since
  let spent = [];               // the links thrown since asked, see spent()
  const dropped = new Map();    // link → when its mark was taken away: what is older doesn't return it
  let tasks = new Map();        // the records
  const misses = new Map();     // throw marked by hand → {n, at}: the loads that should have shown it and didn't
  const fell = new Map();       // link → how many times it has fallen in this session: thrown again, it takes another key
  const flips = new Map();      // portal flipped by the player's word → the marks there were before
  const refused = new Set();    // keys said to be taken that the inventory loaded after that hasn't
  const outgrown = new Map();   // keys taken, by the inventory, and too few since: {task → its record}
  let wiped = false;            // see sync()
  let near = new Set(), judged = ''; // records whose hurdles the map still had at the last settling; the plan then
  // The plans walked before in this session: when each mark was seen or heard of, and the
  // rest a load is held against. Come back to, a plan has the load from before on screen
  const BOOKS = { since, dropped, misses, fell, flips }, SETS = { lacked, refused }, past = new Map();
  const shelve = () => { if (planId != null) past.set(planId, { left: owed ? { thrown, tasks, known } : null, had: new Set(thrown), books: Object.entries(BOOKS).map(([k, m]) => [k, [...m]]), sets: Object.entries(SETS).map(([k, s]) => [k, [...s]]) }); };
  function unshelve(id) {
    for (const x of [...Object.values(BOOKS), ...Object.values(SETS)]) x.clear();
    const { books = [], sets = [] } = past.get(id) ?? {};
    for (const [k, rows] of books) for (const [key, v] of rows) BOOKS[k].set(key, v);
    for (const [k, keys] of sets) for (const key of keys) SETS[k].add(key);
  }

  const ours = (faction) => !team || (team() != null && faction === team());
  const theirs = (faction) => !!team?.() && !!faction && faction !== team();
  // What is kept of the plan, and `known`: the same as this tab has last read or written it
  const packed = (map) => new Map([...map].map(([key, r]) => [key, JSON.stringify(pack(r))]));
  function kept() { const rows = readTasks(loadTasks(planId)); return { ids: thrownOf(load(planId), rows), rows, texts: packed(rows) }; }
  const NONE = { ids: new Set(), texts: new Map() };
  let known = NONE, owed = false, full = false; // owed: there are changes not written yet, full: they didn't fit
  const isKnown = ({ ids, texts }) => ids.size === known.ids.size && texts.size === known.texts.size && [...ids].every((id) => known.ids.has(id)) && [...texts].every(([key, text]) => known.texts.get(key) === text);
  function write() {
    owed = full = save(planId, [...thrown], Object.fromEntries([...tasks].map(([key, r]) => [key, pack(r)]))) === false;
    // one key may have fitted without the other: then what there is now is ours too
    known = full ? kept() : { ids: new Set(thrown), texts: packed(tasks) };
    if (full) owing();
  }
  // Another tab writes key by key, and what it has written comes key by key: while the storage has
  // something not heard of yet, ours waits for sync(), a second at most. Written at once it would bring back what
  // is being reset there
  function keep() { if (isKnown(kept())) write(); else { owed = true; owing(); } }
  // what the storage has, with what this tab has changed over it
  function merge() {
    const theirs = kept(), was = known, texts = packed(tasks), same = (key) => texts.get(key) === was.texts.get(key);
    known = theirs;
    if (!owed) { thrown = new Set(theirs.ids); tasks = theirs.rows; return; }
    thrown = new Set([...thrown].filter((id) => !was.ids.has(id) || theirs.ids.has(id)).concat([...theirs.ids].filter((id) => !was.ids.has(id))));
    tasks = new Map([...tasks].filter(([key]) => !same(key) || theirs.rows.has(key)).map(([key, r]) => [key, same(key) ? theirs.rows.get(key) : r])
      .concat([...theirs.rows].filter(([key]) => !was.texts.has(key) && !tasks.has(key))));
    write();
  }
  const begun = () => thrown.size > 0 || tasks.size > 0;
  let unheld = false; // the directions didn't fit
  const keepHold = () => { unheld = saveHold(planId, hold.size ? [hashOf(heldFor), Object.fromEntries([...hold].filter(([id]) => id !== GOES).map(([id, key]) => [id, id.split('|').indexOf(key)])), ...(hold.has(GOES) ? [hold.get(GOES)] : [])] : null) === false; };
  // the kept directions, unless they are for another drawing and nothing is marked
  function takeHold() {
    const kept = readHold(loadHold(planId), links);
    return kept && (begun() || kept.of === hashOf(drawn)) ? kept.hold : null;
  }
  const isDone = (st) => st.links.every((e) => thrown.has(e.id)) && (st.tasks ?? []).every((t) => t.mark);
  const byHand = (id) => tasks.has(id) && tasks.get(id).state !== 'map';
  // the portals said to be flipped: what the map shows there is from before
  const turned = () => new Set([...tasks].filter(([, r]) => r.state === 'hand' && r.info?.kind === 'virus').map(([key]) => key.slice(key.indexOf(':') + 1)));
  const spotOf = (steps, s) => { const i = steps.indexOf(s); return [steps.slice(i + 1).find((x) => x.links.length)?.links[0].id ?? null, i + 1]; };
  const placeOf = (s) => (s.stop ? s.tasks.map((t) => t.key) : s.links[0]?.id ?? null);
  const forget = (id) => { tasks.delete(id); misses.delete(id); };
  // when COMM told of the marked link, until a load shows it; whether a word of the map may be from before that
  const told = (id) => (tasks.get(id)?.state === 'map' ? tasks.get(id).at : null);
  const tell = (id, at) => { misses.delete(id); tasks.set(id, { at, state: 'map', spot: null, ends: null, step: null, info: null }); };
  const early = (id, at) => told(id) != null && told(id) > at - LATE_MS;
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
  // a throw by its name: of one link the second is another than the first
  const throwOf = (id) => (fell.get(id) ? `${id} ${fell.get(id)}` : id);
  const falls = (id, n = 1) => fell.set(id, (fell.get(id) ?? 0) + n);
  const spend = (news) => { for (const [id, { ends, to }] of news) spent.push([throwOf(id), to != null ? [to] : ends]); };
  // The marks for which gone(id) is true, made before `at`, are taken away. One COMM has told of
  // and no load has shown may stand all the same, unless COMM (sure) says it fell
  function drop(gone, at, sure = false) {
    let n = 0;
    for (const id of thrown) {
      if ((since.get(id) ?? 0) >= at || !gone(id)) continue;
      if (sure || told(id) == null) falls(id);
      thrown.delete(id); dropped.set(id, at); forget(id); n++;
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

  // whether the player has marked the throw over another faction's link that stood there
  const over = (id) => byHand(id) && !!tasks.get(id).ends?.includes(id);
  // the throws marked by hand that are seen now → whether there are such
  function confirm(own) {
    let n = 0;
    const had = tasks.size;
    for (const id of own.keys()) if (tasks.has(id)) { if (byHand(id)) n++; forget(id); }
    if (tasks.size < had) keep();
    return n > 0;
  }
  // what stands, without what was there before a portal was flipped
  function current(data) {
    const own = standing(data), off = turned();
    if (off.size) for (const id of [...own.keys()]) if (touches(id, off)) own.delete(id);
    return own;
  }
  // whether the load should have shown these links and fields, and has none of them
  function shownGone(ends, data) {
    const up = standing(data, null, () => true), closed = new Set((data.fields || []).filter((f) => f.v?.length === 3).map((f) => pointSetKey(f.v)));
    return ends.every((id) => {
      const v = id.split('|').map(pointAt);
      if (v.length === 2) return !up.has(id) && !data.truncated?.fields && showsLink({ a: v[0], b: v[1] }, data);
      return !closed.has(id) && !!data.bbox && !data.truncated?.fields && v.some((p) => inside(p, data.bbox));
    });
  }

  // what the data says against a mark: another faction's link in its place, or a portal
  // at its end that is not ours, and our link isn't there. own: standing(data). Of the marks
  // by hand only the link counts: the map is behind with the portals. → id → what is against
  // it: 'link', or the portals that aren't ours; null: nothing
  function against(data, own) {
    const alien = standing(data, null, theirs);
    const lost = new Set([...(data.corners || []), ...(data.portals || [])].filter((p) => validPoint(p) && theirs(p.faction)).map(coordKey));
    return (id) => {
      if (own.has(id)) return null;
      if (alien.has(id)) return 'link';
      const gone = byHand(id) ? [] : id.split('|').filter((k) => lost.has(k));
      return gone.length ? gone : null;
    };
  }

  const portalsOf = (news) => news.flatMap(([, l]) => l.ends);

  // → whether the open step's portal has been carried to a step's: the one is in
  // no link of the plan any more, the other was in none, and both link to the same
  function carriedTo() {
    const ends = (ids) => new Set(ids.flatMap((id) => id.split('|')));
    if (ends([...links.keys()]).has(open.key)) return () => false;
    const was = ends(list.flatMap((s) => s.ids)), to = ends(open.ids);
    return (step) => !was.has(step.portal.key) && step.links.some((e) => to.has(e.to.key));
  }

  const walk = {
    get on() { return planId != null; },
    get planId() { return planId; },
    // whether marks are not written yet, and whether that is because there is no room
    get owed() { return owed; },
    get full() { return full; },
    // whether the last sync() found that the marks were reset in another tab
    get wiped() { return wiped; },
    get thrown() { return thrown; },
    get tasks() { return tasks; },
    // the directions it goes by; none for another drawing, if nothing is marked
    get hold() { return begun() || drawn === heldFor ? hold : new Map(); },
    start(id, shapes, at, route) {
      shelve();
      planId = id; startedAt = at; unshelve(id);
      links = linksOf(shapes); print = shown = printOf(links, route); drawn = heldFor = drawingOf(links);
      // what didn't fit when it was left is still here
      const { left, had } = past.get(id) ?? {};
      owed = !!left; full = false;
      if (left) ({ thrown, tasks, known } = left);
      merge(); outgrown.clear();
      // come back to: what another tab has marked meanwhile is news, as in sync()
      if (had) for (const x of thrown) if (!had.has(x)) since.set(x, at);
      seen = null; seenAt = 0; fallen = new Set(); foes = new Set(); list = []; open = null;
      hold = takeHold() ?? new Map(); heard = new Map(); unheld = false;
      near = new Set(); judged = '';
      for (const [key, r] of tasks) if (thrown.has(key)) since.set(key, Math.max(r.at, since.get(key) ?? 0));
    },
    // another tab has marked something of this plan, or taken it back; to be called once all of
    // it is here. Of its own the tab writes only what has been waiting for that. → whether the
    // marks are others now
    sync(at) {
      wiped = false;
      if (planId == null) return false;
      const was = thrown, texts = packed(tasks), marked = begun();
      merge();
      wiped = marked && !begun();
      if (!begun()) outgrown.clear();
      for (const id of was) if (!thrown.has(id)) dropped.set(id, at);
      for (const id of thrown) if (!was.has(id)) since.set(id, at);
      for (const id of [...misses.keys()]) if (tasks.get(id)?.state !== 'hand') misses.delete(id);
      // none kept: the progress was reset there, or they don't fit in the store
      if (unheld && begun()) keepHold(); // those kept are older than ours
      else hold = takeHold() ?? (!begun() && (marked || !loadHold(planId)) ? new Map() : hold);
      heard = new Map(hold);
      const now = packed(tasks);
      return was.size !== thrown.size || [...was].some((id) => !thrown.has(id)) || texts.size !== now.size || [...texts].some(([key, text]) => now.get(key) !== text);
    },
    stop() { if (owed && planId != null) merge(); shelve(); planId = null; links = new Map(); list = []; open = null; hold = new Map(); },
    // the plan goes on under another id; its marks may be only here
    rename(id) { planId = id; known = NONE; owed = true; merge(); keepHold(); },
    // Another drawing of the same plan. A link that is new in it may stand on the map
    // already: only those are looked up in the old snapshot, or it would return the mark of
    // a fallen link
    edit(shapes, route) {
      if (planId == null) return;
      const was = links;
      links = linksOf(shapes);
      const added = new Set([...links.keys()].filter((id) => !was.has(id) && !fallen.has(id)));
      if (seen && added.size) mark(standing(seen, added), seenAt);
      print = printOf(links, route); drawn = drawingOf(links);
    },
    // → whether the plan is another than the last time asked, that is when it was
    // last on screen: an edit undone meanwhile has changed nothing
    changed() {
      if (print === shown) return false;
      shown = print;
      if (drawn !== heldFor) {
        hold = new Map(walk.hold); heldFor = drawn;
        keepHold();
      }
      return true;
    },
    // the edit was made at the linking itself: it goes on by the directions it had
    accept() { shown = print; },
    // → {got, portals}: whether the marks have changed, the portals of the links
    // that got them. from: a snapshot older than that says nothing new
    seeMap(data, from = 0) {
      const at = data.observedAt ?? 0;
      if (data === seen || at < Math.max(seenAt, from) || (team && !team())) return { got: false, portals: [] };
      seen = data; seenAt = at; fallen = new Set();
      const all = standing(data), own = current(data), wrong = against(data, all), theirsNow = standing(data, links, theirs);
      const before = new Set([...theirsNow.keys()].filter((id) => !all.has(id) && over(id)));
      // a side of a field may come with the field alone
      const missing = new Set(data.truncated?.fields ? [] : [...links.values()].filter((e) => !all.has(e.id) && showsLink(e, data)).map((e) => e.id));
      let less = drop((id) => !early(id, at) && ((wrong(id) && !before.has(id)) || (missing.has(id) && !byHand(id))), at);
      for (const id of thrown) if (own.has(id)) since.set(id, at);
      let sure = confirm(own), gone = false;
      for (const e of links.values()) {
        if (theirsNow.has(e.id)) { foes.add(e.id); continue; }
        if (!all.has(e.id) && !showsLink(e, data)) continue;
        foes.delete(e.id);
        if (over(e.id)) { tasks.get(e.id).ends = null; gone = true; }
      }
      for (const [key, r] of tasks) if (key.includes(':') && r.state === 'hand' && r.ends?.length && r.info?.kind !== 'own' && shownGone(r.ends, data)) { r.state = 'map'; sure = true; }
      if (sure || gone) keep();
      for (const id of new Set([...missing, ...before])) {
        const r = tasks.get(id), m = misses.get(id);
        if (r?.state !== 'hand' || at < (m?.at ?? r.at) + LATE_MS || m?.n > 1) continue;
        misses.set(id, { n: (m?.n ?? 0) + 1, at });
        if (m) sure = true; // there is a question now
      }
      less ||= sure;
      const news = mark(own, at);
      spend(news.filter(([id]) => lacked.has(id)));
      for (const id of missing) lacked.add(id);
      for (const id of own.keys()) lacked.delete(id);
      return { got: less || news.length > 0, portals: portalsOf(news) };
    },
    // All that is known of the plan's portals and links (plan-sight.js), COMM from before
    // the walk with it; heardAt(portal): when it was heard. What is against a mark is as old as
    // the word of that very thing: a fresh one of the link's other end says nothing. → whether
    // the marks have changed
    know(world, heardAt) {
      if (planId == null || !team?.()) return false;
      const own = current(world), wrong = against(world, standing(world));
      for (const id of standing(world, links, theirs).keys()) foes.add(id);
      // what this tab has seen before the player's word, given in another, doesn't bear it out
      let less = confirm(new Map([...own].filter(([id]) => !(world.seenAt?.(id) <= tasks.get(id)?.at))));
      for (const id of [...thrown]) {
        const by = byHand(id) ? null : wrong(id);
        if (!by) continue;
        const when = by === 'link' ? world.seenAt?.(id) || Math.max(...id.split('|').map(heardAt)) : Math.max(...by.map(heardAt));
        if (!early(id, when)) less = drop((x) => x === id, when) || less;
      }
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
          if (drop((id) => touches(id, lost), ev.time, true)) got = true;
          for (const id of links.keys()) if (touches(id, lost)) fallen.add(id);
        }
        if (ev.portals.length < 2) continue;
        const [a, b] = ev.portals, id = linkKey(a, b);
        if (ev.kind === 'link_create' && ours(ev.faction)) {
          fallen.delete(id);
          // over another's link the map may show for a while yet: the player's word holds it till then
          if (byHand(id) && !over(id) && !(dropped.get(id) >= ev.time)) { tell(id, ev.time); keep(); got = true; }
          const by = mark(new Map([[id, { ends: [a.id, b.id], to: b.id }]]), ev.time);
          if (by.length) { got = true; news.push(...by); tell(id, ev.time); keep(); spend(by); }
        }
        // of what a portal was said to be taken down with, thrown again since: it is in the way again
        if (ev.kind === 'link_create' && theirs(ev.faction)) {
          if (links.has(id)) foes.add(id);
          if (drop((x) => x === id, ev.time, true)) got = true;
          for (const [key, r] of [...tasks]) if (key.includes(':') && r.state === 'hand' && r.at < ev.time && r.ends?.includes(id)) { tasks.delete(key); keep(); got = true; }
        }
        if (ev.kind === 'link_destroy') {
          fallen.add(id);
          if (drop((x) => x === id, ev.time, true)) got = true;
        }
      }
      return { got, portals: portalsOf(news) };
    },
    // → the links thrown since asked, not those that stood before the walk, each with the
    // portals whose key it may have taken: [[link, [portal ids]]], both ends if it isn't
    // known which way it was thrown
    spent() { const news = spent; spent = []; return news; },
    reset() { thrown = new Set(); tasks = new Map(); misses.clear(); flips.clear(); refused.clear(); outgrown.clear(); hold = new Map(); if (planId != null) { write(); keepHold(); } list = []; open = null; },

    // ---- by the player's hand ----
    // Throw e, or task t of step s; now: planSteps(). The same press takes it back, unless
    // what the map has shown stands. → {on, taken: the throw noticed no more} or null
    press({ e, t, s, now, at }) {
      if (e) {
        const { id } = e;
        if (!thrown.has(id)) {
          thrown.add(id); since.set(id, at); misses.delete(id);
          tasks.set(id, { at, state: 'hand', ...(foes.has(id) && { ends: [id] }) });
          spent.push([throwOf(id), [e.to.id]]); keep();
          return { on: true };
        }
        if (!byHand(id) && !lacked.has(id)) return null;
        thrown.delete(id); dropped.set(id, at); forget(id); keep();
        spent = spent.filter(([x]) => x !== throwOf(id));
        return { on: false, taken: throwOf(id) };
      }
      const p = t.key.slice(t.key.indexOf(':') + 1);
      refused.delete(t.key);
      if (t.mark) {
        if (t.mark === 'map') return null;
        tasks.delete(t.key);
        const was = flips.get(t.key);
        if (was) {
          // the marks of its links as they were, in their order
          const back = was.filter((id) => thrown.has(id) || (touches(id, new Set([p])) && links.has(id)));
          const now0 = thrown;
          thrown = new Set([...back, ...thrown]);
          for (const id of back) { dropped.delete(id); if (!since.has(id)) since.set(id, 0); if (!now0.has(id)) falls(id, -1); }
          flips.delete(t.key);
        }
        keep();
        return { on: false };
      }
      const { kind } = t, info = infoOf(t, s);
      tasks.set(t.key, { at, state: 'hand', spot: spotOf(now.steps, s), ends: kind === 'keys' || (kind === 'own' && !t.capture) ? null : now.thingsOf(p), step: placeOf(s), info });
      if (kind === 'virus') {
        flips.set(t.key, [...thrown]);
        for (const id of [...thrown]) if (touches(id, new Set([p]))) { thrown.delete(id); dropped.set(id, at); forget(id); falls(id); }
      }
      keep();
      return { on: true };
    },
    // whether the inventory has taken back the player's word about these keys
    refused: (key) => refused.has(key),
    // the throw to ask the player about, or null
    question() { return [...misses].find(([id, m]) => m.n > 1 && links.has(id) && thrown.has(id) && tasks.get(id)?.state === 'hand')?.[0] ?? null; },
    // whether another faction's link stood in its place when that was last seen
    foreign: (id) => foes.has(id),
    // → the throw noticed no more, see press(); null: it stays
    answer(id, yes, at) {
      if (!tasks.has(id)) return null;
      misses.delete(id);
      if (yes) tasks.get(id).state = 'sure';
      else { thrown.delete(id); dropped.set(id, at); forget(id); }
      keep();
      return yes ? null : throwOf(id);
    },
    // The records held against the steps just counted. stockAt: when the inventory at hand
    // was begun to load, null: there is none, or links thrown since may have changed it. →
    // whether they have changed, and the steps with them
    settle(now, { stockAt = null, at = 0 } = {}) {
      if (planId == null || !now?.faction) return false;
      const needed = new Set(now.steps.flatMap((s) => s.tasks.filter((t) => !t.mark).map((t) => t.key)));
      const same = judged === print, was = near;
      judged = print; near = new Set();
      const portal = (key) => key.slice(key.indexOf(':') + 1);
      // the task is done, by what is known; it isn't asked for any more
      const met = (key, info, ends) => {
        if (info.kind === 'keys') return stockAt != null && !now.lacks(portal(key));
        if (info.kind === 'own') { const p = now.stand(portal(key)); return p.side === 'mine' && (!info.deploy || p.resos === 8); }
        return !ends?.some(now.onMap);
      };
      let news = false;
      for (const [key, r] of [...tasks]) {
        if (!key.includes(':')) continue;
        const hurdle = r.info.kind === 'raze' || r.info.kind === 'virus';
        if (hurdle && r.ends?.some(now.onMap)) near.add(key);
        // more keys are asked for since a link has turned: those taken are taken all the same
        if (r.info.kind === 'keys' && needed.has(key)) continue;
        const lacking = r.info.kind === 'keys' && stockAt > r.at && now.lacks(portal(key));
        if (needed.has(key) || lacking) {
          if (lacking && r.state === 'hand') refused.add(key);
          if (lacking && r.state === 'map') outgrown.set(key, r);
          tasks.delete(key); news = true; continue;
        }
        if (r.state !== 'hand' || now.steps.some((s) => s.tasks.some((t) => t.key === key && t.needed))) continue;
        if (hurdle ? same && was.has(key) && !near.has(key) : met(key, r.info)) { r.state = 'map'; news = true; }
      }
      // of the step on screen what was to do and isn't any more
      if (same && open) for (const t of open.tasks) {
        if (needed.has(t.key) || tasks.has(t.key) || !met(t.key, t.info, t.ends)) continue;
        tasks.set(t.key, { at, state: 'map', spot: open.spot, ends: t.ends, step: open.step, info: t.info });
        news = true;
      }
      if (stockAt != null) for (const key of [...refused]) if (!now.lacks(portal(key))) refused.delete(key);
      if (news) keep();
      return news;
    },

    // Directions the app chose while both portals were known stay with the walk: a
    // portal taken on the way must not turn the links of the step it stands in
    // of those of a role the role itself tells, of those worked out the plan. One of another tab's turned here isn't written:
    // the tabs may know different things of the map, and would turn it for ever
    // goes: where the list begins and ends now
    holdOn(edges, known, goes = null) {
      let news = false;
      if (goes != null && hold.get(GOES) !== goes) { news = !heard.has(GOES) || heard.get(GOES) !== hold.get(GOES); hold.set(GOES, goes); }
      for (const e of edges) if ((e.back || (!e.pin && !e.role && !e.calc && !e.held)) && known(e) && hold.get(e.id) !== e.from.key) { news ||= !heard.has(e.id) || heard.get(e.id) !== hold.get(e.id); hold.set(e.id, e.from.key); }
      if (news && planId != null) keepHold();
    },

    // Where the player is, to come back to when an edit is taken back. The keys that were too few
    // for the plan as edited are enough again; the next settling looks at them anyhow
    get place() { return { open, list, taken: [...tasks.keys()].filter((key) => key.startsWith('keys:')) }; },
    reopen(was) {
      if (was.open) ({ open, list } = was);
      const back = was.taken.filter((key) => outgrown.has(key) && !tasks.has(key));
      for (const key of back) tasks.set(key, outgrown.get(key));
      if (back.length) keep();
    },

    // step i is on screen; opened: the player came to it now
    show(steps, i, opened = false) {
      list = steps.map((s) => ({ key: s.portal.key, ids: s.links.map((e) => e.id), jobs: (s.tasks ?? []).map((t) => t.key), left: (s.tasks ?? []).filter((t) => !t.mark).map((t) => t.key) }));
      const at = list[i];
      if (!at) { open = null; return; }
      const same = open && !opened && open.key === at.key, done = isDone(steps[i]);
      open = { i, ...at, done: same ? open.done && done : done, spot: spotOf(steps, steps[i]), step: placeOf(steps[i]),
        tasks: (steps[i].tasks ?? []).filter((t) => !t.mark && t.key).map((t) => ({ key: t.key, ends: t.ends?.map((h) => h.id) ?? null,
          info: infoOf(t, steps[i]) })) };
    },
    // → where the step on screen is now among the new steps, done or not; null: nowhere
    where(steps) {
      if (!open) return null;
      const had = new Set([...open.ids, ...open.jobs]);
      const common = (s) => s.links.filter((e) => had.has(e.id)).length + (s.tasks ?? []).filter((t) => had.has(t.key)).length;
      let at = null, most = 0;
      steps.forEach((s, i) => { if (s.portal.key === open.key && common(s) > most) { most = common(s); at = i; } });
      return at;
    },
    // → the number of the step to show among the new steps, anew: as if none were open:
    // the same portal's, while there is something to do at it or the player
    // had opened it done; a step done is left for good, not for another of its portal: that
    // one has its own place in the list. left: the throw the player has put off or left out: no
    // reason to stay. Else the one its portal was carried to; else the next one
    // to throw, counted by the unfinished steps before the open one: their numbers
    // shift when the thrown go first
    choose(steps, anew = false, left = null) {
      const todo = steps.map((s, i) => i).filter((i) => !isDone(steps[i]));
      if (!open || anew) return todo[0] ?? 0;
      const had = new Set([...open.ids, ...open.jobs].filter((id) => id !== left));
      const common = (i) => steps[i].links.filter((e) => had.has(e.id)).length + (steps[i].tasks ?? []).filter((t) => had.has(t.key)).length;
      const own = left != null || !open.ids.length || open.ids.every((id) => thrown.has(id));
      const most = (among) => among.filter((i) => steps[i].portal.key === open.key && (!own || common(i)))
        .reduce((best, i) => (best == null || common(i) > common(best) ? i : best), null);
      const same = (open.done ? most(steps.map((s, i) => i)) : null) ?? most(todo);
      if (same != null) return same;
      const isCarried = carriedTo(), carried = todo.find((i) => isCarried(steps[i]));
      if (carried != null) return carried;
      if (!todo.length) return Math.max(0, Math.min(open.i, steps.length - 1));
      const tasksLeft = new Set(steps.flatMap((s) => (s.tasks ?? []).filter((t) => !t.mark).map((t) => t.key)));
      const before = list.slice(0, open.i).filter((s) => s.ids.some((id) => links.has(id) && !thrown.has(id)) || s.left.some((key) => tasksLeft.has(key))).length;
      return todo[Math.min(before, todo.length - 1)];
    },
  };
  return walk;
}
