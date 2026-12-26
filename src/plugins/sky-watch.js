// The watching over the open plan: when COMM is read and which part of the map is asked for next, two or three
// requests a minute whatever the plan's size. COMM of the plan's surroundings costs one, and tells of the most; what
// it can't tell of, a link come from afar, one gone with a virus, resonators, the map does, one request a minute, in
// turn: the long links of the whole place, the portals of the nearest steps, the piece of the plan's lines not
// seen for the longest (sky-zone.js). A place some other load has just shown is passed over.
//
// COMM says where to look, only the map makes a hurdle. A link or a field it names across the plan is asked for at
// once, and again after 30 seconds, one and two minutes, for the map answers from before for a while. So is a link of the plan that
// is gone with no word of COMM: the second look tells.
//
// It works while the plan and the page are in sight. Else, and with no lock (another tab watches), it rests, and what
// was asked for is dropped; back, it reads on from where it was. All goes by the clock, not by how many times tick()
// was called. After an hour of work it asks, and stops without an answer. A server that says no, not "later", is not asked again.
//
// What COMM hasn't told of is known not to be only while it tells of the other faction's links at all (sky-trust.js), and has been read
// to the end: a stretch of it left unread is known again once the map has gone round the plan since. No DOM here, and the requests are the caller's.
import { distanceM } from '../map/geo.js';
import { coordKey, latLng, linkKey, pointSetKey, validPoint } from '../game/link-rules.js';
import { LINKS_ZOOM } from './sky-zone.js';
import { showsLink } from './plan-sight.js';

const SEC = 1000, MIN = 60_000;
export const HOUR_MS = 60 * MIN, ANSWER_MS = MIN;
export const LONG_MS = 10 * MIN;          // a break so long is told of, and what is older is looked at sooner
const BREAK_MS = MIN, RELOAD_MS = 10 * SEC; // away for less is not a break; the page loaded anew
const COMM_MS = MIN, BUSY_MS = 30 * SEC;  // COMM is read as often; the latter while something goes on by the plan
const ROUND_MS = MIN, HURRY_MS = 15 * SEC, HURRY_MOST = 5 * MIN; // and the map asked; after a long break
const EXTRA_MS = 30 * SEC;                // the frames of what COMM has named, on top of that
const TRIES = [0, 30 * SEC, 60 * SEC, 120 * SEC], LOOK_MS = 30 * SEC; // after it was named; the second look at what is gone
const SEEN_MS = 2 * MIN;                  // a place seen that lately isn't asked for
const CALM_MS = 10 * MIN;                 // so long after a refusal all goes at half the pace; so long after an event COMM is read oftener; so long with little to read, and more is read of
const BACK_MS = [30 * SEC, MIN, 2 * MIN, 5 * MIN]; // after an error, one after another
const PAGES = 3, BACK_PAGES = 5;          // of COMM at once, after a break
const MARGINS = [2.5, 1.2, 0.6, 0.3];     // km, around the plan: less when there is too much to read
const FLOOD_MS = 5 * MIN;                 // that long too much with the least one: the rest is left
const ROOM = 21, YOUNG = 20;              // requests that must be free, see api/budget.js; and those another page may have made just before this one
const LOST_MS = 90 * SEC;                 // no tick for so long: the page was asleep
const JUST_MS = 10 * SEC;                 // COMM read so lately isn't read out of turn
const SILENT_MS = 5 * MIN;                // COMM may be that much behind the map
const TAKES = 4;                          // tries of the lock, a second apart: the tab just left lets go of it a moment later
const IDS = 1000;
const KM_LAT = 111.32, FRAME = 1, WIDE = 3; // km: a frame, one of several things
const ORDER = ['far', 'frame', 'piece'];

const grown = (b, km) => {
  const lat = Math.min(89, Math.max(Math.abs(b.s), Math.abs(b.n))), y = km / KM_LAT, x = y / Math.cos(lat * Math.PI / 180);
  return { s: Math.max(-90, b.s - y), n: Math.min(90, b.n + y), w: Math.max(-180, b.w - x), e: Math.min(180, b.e + x) };
};
const kmOf = (b) => { const lat = Math.min(Math.abs(b.s), Math.abs(b.n)); return { x: (b.e - b.w) * KM_LAT * Math.cos(lat * Math.PI / 180), y: (b.n - b.s) * KM_LAT }; };
const within = (a, b) => a.s >= b.s && a.n <= b.n && a.w >= b.w && a.e <= b.e;
const round7 = (v) => +v.toFixed(7);
// outwards to a grid of an eighth of the larger side, no finer than 500 m
function gridded(b) {
  const { x, y } = kmOf(b), step = Math.max(0.5, Math.max(x, y) / 8), lat = step / KM_LAT, lng = lat / Math.max(0.02, Math.cos((b.s + b.n) / 2 * Math.PI / 180));
  return { s: round7(Math.max(-90, Math.floor(b.s / lat) * lat)), n: round7(Math.min(90, Math.ceil(b.n / lat) * lat)), w: round7(Math.max(-180, Math.floor(b.w / lng) * lng)), e: round7(Math.min(180, Math.ceil(b.e / lng) * lng)) };
}
const pointBox = (p) => ({ s: p.lat, n: p.lat, w: p.lng, e: p.lng });
const joined = (a, b) => ({ s: Math.min(a.s, b.s), n: Math.max(a.n, b.n), w: Math.min(a.w, b.w), e: Math.max(a.e, b.e) });

// One tab watches at a time. The lock is let go of when the tab is hidden
export function tabLock(locks = globalThis.navigator?.locks, name = 'nitc.sky') {
  let free = null;
  return {
    // → whether it is ours now; without locks in the browser it always is
    take() {
      if (!locks || free) return Promise.resolve(true);
      return new Promise((told) => {
        locks.request(name, { ifAvailable: true }, (lock) => {
          told(!!lock);
          return lock ? new Promise((done) => { free = done; }) : null;
        }).catch(() => told(true));
      });
    },
    free() { free?.(); free = null; },
  };
}

// parts: sky-zone.js; plan() → {id, near: the portals of the open step and of the next two, as keys}, null: it has no links;
// activity(box, after, signal) → {events, after, more, older: there are some before the first page}; load(box, zoom, signal) → the map there, seen() has been told of it;
// pause: api/budget.js; limited(): the server has told to wait; away(): the page or the plan is out of sight;
// checking(): the check of the plan goes on, the map is its; of a link {a, b}: crossed(a, b) → where it crosses the plan,
// owns(id): it is the plan's own; covered(vertices) → the portals of the plan with work left under them; onMap(id);
// trusts(): COMM tells of the other faction's links; lock: tabLock(); born: when the page was loaded.
// Told: onEvents(events, how): 'first': what there was before, 'back': came during a break, 'news'; onNamed(item, what): 'waits', 'shown',
// 'missing', 'fell'; onGone(id, at): it is gone indeed; onBack({since, ms}); onStop(why); onChange()
export function createSkyWatch({ parts, plan, activity, load, pause, limited = () => false, away = () => false, checking = () => false, crossed, owns, covered = () => [], onMap = () => false,
  trusts = () => false, lock = tabLock(null), onEvents, onNamed = () => {}, onGone = () => {}, onBack = () => {}, onStop = () => {}, onChange = () => {}, now = () => Date.now(), born = now() }) {
  let on = null;      // {id, since, from, beat, worked, ask, rest, locked, takes, ctrl}, see start()
  let stopped = null; // {at, why, id}
  let comm = null;    // {box, margin, after, begun, newest, readAt, at, busy, back, short, least, calmAt, moved, wholeAt, hole, ids}; hole: what was left unread, {from, to}
  let round = null;   // {due, turn, step, busy}
  let hurry = null;   // after a long break: since when all is to be seen anew
  let items = new Map(), extraAt = 0, extraBusy = false; // what COMM has named and the map doesn't show, and what is gone from it
  let held = null, forced = false, fails = 0, retryAt = 0, failWhy = null, slowTill = 0;
  let okAt = 0, stirredAt = -Infinity, flood = false, againAt = 0;
  let lines = new Map(), wides = []; // a line of the plan → when all of it had been seen since on.from; the loads of its whole place, {at, min}

  const slow = () => (now() < slowTill ? 2 : 1);
  const newComm = () => ({ box: null, margin: 0, after: '', begun: false, newest: 0, readAt: 0, at: -Infinity, busy: false, back: false, short: 0, least: 0, moved: false, wholeAt: 0, hole: null, calmAt: now(), ids: new Set(), ...unbroken() });
  // since: COMM has been read of this place with no stretch left out; empty: a line of the plan → when all of it had been seen after that
  const unbroken = () => ({ since: now(), empty: new Map() });
  const every = (t) => (t - stirredAt < CALM_MS ? BUSY_MS : COMM_MS) * slow();

  // ---- whether to ask ----
  function may(t = now()) {
    let wait = pause.remaining(ROOM), why = pause.why(ROOM);
    const young = Math.min(born + MIN - t, pause.remaining(ROOM + YOUNG)); // our own thrift, not the server's limit
    if (young > wait) { wait = young; why = 'young'; }
    if (forced && !['limit', 'young'].includes(why)) wait = 0;
    if (retryAt - t > wait) { wait = retryAt - t; why = failWhy; }
    held = wait > 0 ? { until: t + wait, why: why ?? 'limit' } : null;
    return !held;
  }
  const isHeld = (t = now()) => !!held && held.until > t;
  function fine() { fails = retryAt = 0; forced = false; okAt = now(); held = null; }
  function failed(error) {
    pause.note(error);
    forced = false;
    const t = now();
    if (error?.code === 'legal_required') { stop('legal'); return; }
    if (error?.status === 403) { stop('denied'); return; }
    if (error?.status === 429 || error?.code === 'rate_limited') { slowTill = t + CALM_MS; may(t); return; }
    if (t < retryAt) return; // the other request of the same moment
    retryAt = t + BACK_MS[Math.min(fails++, BACK_MS.length - 1)];
    failWhy = error?.status || !['network', 'origin_denied'].includes(error?.code) ? 'server' : 'network'; // an answer the browser may not show: a server that is down looks like that too
    may(t);
  }

  // ---- COMM ----
  function boxOf(c) {
    const area = parts.area();
    if (!area) return null;
    const need = grown(area, MARGINS[c.margin]), size = (b) => { const { x, y } = kmOf(b); return Math.max(x, y); };
    if (c.box && within(need, c.box) && size(c.box) <= 2 * size(need) + 1) return c.box;
    if (c.box) { c.after = ''; c.moved = true; }
    return c.box = gridded(need);
  }
  async function read() {
    const c = comm, { ctrl } = on, t = now(), box = boxOf(c), gap = c.readAt ? t - c.readAt : 0;
    // no word of it for long, for the limit or without a connection: a break too. The last wait after an error is no part of it
    if (!c.back && gap > LONG_MS + BACK_MS.at(-1)) returned(c.readAt, t);
    c.at = t;
    if (!box) return;
    const { back } = c, most = back || gap > 3 * MIN ? BACK_PAGES : PAGES;
    let more = false, first = false, pages = 0;
    c.busy = true;
    try {
      for (let n = 0; n < most && (!n || (more && may())); n++) {
        first = !c.after;
        const got = await activity(box, c.after, ctrl.signal);
        if (ctrl.signal.aborted) return;
        fine(); pages++;
        const fresh = got.events.filter((e) => !c.ids.has(e.id)).sort((a, b) => a.time - b.time), known = first && c.begun, last = known && !c.newest && !c.moved ? -Infinity : c.newest || c.readAt; // it was empty: all of it is news
        // begun anew, the first page has what was read already
        const old = known ? fresh.filter((e) => e.time <= last) : [], news = known ? fresh.filter((e) => e.time > last) : fresh;
        const broke = known && got.older && !got.events.some((e) => e.time <= last);
        if (first && (!c.begun || c.moved || broke)) Object.assign(c, unbroken());
        if (broke) c.hole = { from: c.hole?.from ?? c.wholeAt, to: now() };
        for (const e of fresh) { c.ids.add(e.id); c.newest = Math.max(c.newest, e.time); }
        while (c.ids.size > IDS) c.ids.delete(c.ids.values().next().value);
        const how = first && !c.begun ? 'first' : back ? 'back' : 'news';
        c.begun = true; c.moved = false; c.readAt = now();
        if (got.after) c.after = got.after;
        more = !first && !!got.more;
        if (old.length) tell(old, 'first');
        if (news.length) tell(news, how);
        if (ctrl.signal.aborted) return;
      }
      c.back = false;
      if (first) c.wholeAt = c.readAt; else finished(c, !more);
      if (pages > 1 || more) c.calmAt = now(); else if (c.margin && now() - c.calmAt >= CALM_MS) { c.margin--; c.box = null; c.after = ''; c.calmAt = now(); }
    } catch (error) {
      if (ctrl.signal.aborted) return;
      if (error?.code === 'invalid_cursor') { c.after = ''; c.at = -Infinity; } else failed(error);
    } finally { if (!ctrl.signal.aborted) c.busy = false; }
    onChange();
  }
  // too much to read: twice in a row, and less is asked for
  function finished(c, all) {
    if (all) { c.short = c.least = 0; flood = false; c.wholeAt = c.readAt; return; }
    c.short++;
    if (c.margin < MARGINS.length - 1) { if (c.short >= 2) { c.margin++; c.short = 0; c.box = null; c.after = ''; } return; }
    c.least ||= now();
    if (now() - c.least >= FLOOD_MS) { flood = true; c.after = ''; c.least = 0; }
  }
  function tell(events, how) {
    // what goes wrong with them is no failure of the request
    try { onEvents(events, how); } catch (error) { console.error(error); }
    if (how !== 'first') named(events); else fell(events);
  }

  // ---- what COMM names, and what is gone ----
  function named(events) {
    const t = now(), came = [];
    for (const e of events) {
      const ps = e.portals ?? [];
      if (!ps.length || !ps.every(validPoint)) continue;
      let it = null;
      if (e.kind === 'link_create' && ps.length === 2) {
        const id = linkKey(...ps), at = items.has(id) || owns(id) || onMap(id) ? [] : crossed(...ps);
        if (at.length) it = { id, ends: ps, point: [...ps].sort((p, q) => distanceM(latLng(p), at[0]) - distanceM(latLng(q), at[0]))[0] };
      } else if (e.kind === 'field_create' && ps.length === 3) {
        const id = pointSetKey(ps), under = items.has(id) || onMap(id) ? [] : covered(ps);
        if (under.length) it = { id, ends: ps, field: true, point: under[0] };
      }
      if (it) { items.set(it.id, { ...it, kind: 'named', faction: e.faction, event: e, born: t, due: t, tries: 0 }); came.push(it.id); }
    }
    fell(events, new Set(came));
    for (const id of came) if (items.has(id)) onNamed(items.get(id), 'waits');
    if (on?.locked) lookAt(t);
  }
  // it has fallen, or an end of it; unsaid: nothing has been told of these yet
  function fell(events, unsaid = new Set()) {
    if (!items.size) return;
    for (const e of events) {
      const ps = (e.portals ?? []).filter(validPoint), id = e.kind === 'link_destroy' && ps.length === 2 ? linkKey(...ps) : e.kind === 'field_destroy' && ps.length === 3 ? pointSetKey(ps) : null;
      const spot = ['capture', 'neutralize'].includes(e.kind) && ps.length ? coordKey(ps[0]) : null;
      if (!id && !spot) continue;
      for (const it of [...items.values()]) {
        if (it.kind !== 'named' || e.time < it.event.time || !(id === it.id || (spot && it.ends.some((p) => coordKey(p) === spot)) || (it.field && id && it.ends.some((p, i) => linkKey(p, it.ends[(i + 1) % 3]) === id)))) continue;
        items.delete(it.id);
        if (!unsaid.has(it.id)) onNamed(it, 'fell');
      }
    }
  }
  function lookAt(t) {
    const ready = [...items.values()].filter((x) => x.due <= t).sort((x, y) => x.due - y.due);
    if (!ready.length || extraBusy || t < extraAt || !may(t)) return;
    const frame = [];
    let box = null;
    for (const it of ready) {
      const all = box ? joined(box, pointBox(it.point)) : pointBox(it.point), { x, y } = kmOf(all);
      if (Math.max(x, y) + FRAME <= WIDE) { box = all; frame.push(it); }
    }
    extraAt = t + EXTRA_MS * slow(); extraBusy = true;
    request(grown(box, FRAME / 2), LINKS_ZOOM, () => {
      for (const it of frame) {
        if (items.get(it.id) !== it) continue; // the answer has told
        const next = TRIES[++it.tries];
        if (next != null) it.due = Math.max(it.born + next, now());
        else if (it.kind === 'named') { items.delete(it.id); onNamed(it, 'missing'); } else it.due = Infinity; // the round will tell
      }
    }).then((same) => { if (same) extraBusy = false; });
  }
  // → whether it is still the same stretch of work
  async function request(box, zoom, done) {
    const { ctrl } = on;
    try {
      const data = await load(box, zoom, ctrl.signal);
      if (ctrl.signal.aborted) return false;
      fine(); done(data);
    } catch (error) {
      if (ctrl.signal.aborted) return false;
      failed(error);
    }
    onChange();
    return true;
  }

  // ---- the round of the map ----
  const ASKS = {
    // a place whose every piece has just been seen has shown its long links too
    far(since) { const f = parts.links(since) ? null : parts.far(since); return f && { ...f, done: () => f.done(now()) }; },
    // every other time around the open step, in between in turn around the next ones
    frame(since) {
      const [open, ...next] = parts.frames(plan().near, Infinity);
      if (!open) return null;
      const n = round.step++, turned = next.length ? [next[(n >> 1) % next.length], ...next] : [];
      const f = (n % 2 ? [...turned, open] : [open, ...turned]).find((x) => x.portals.some((p) => p.at < since));
      return f && { ...parts.frame(f), done() {} };
    },
    piece(since) { const p = parts.next(since); return p && { ...p, done: (data) => { if (data) parts.came(p.piece, data); } }; },
  };
  function nextAsk(since) {
    for (let k = 0; k < ORDER.length; k++) { const ask = ASKS[ORDER[round.turn++ % ORDER.length]](since); if (ask) return ask; }
    return null;
  }
  function goRound(t) {
    if (round.busy || t < round.due || checking()) return;
    if (hurry && t - hurry.from > HURRY_MOST) hurry = null;
    if (!may(t)) return;
    if (t - againAt > CALM_MS) { againAt = t; parts.again(); }
    let ask = nextAsk(hurry ? hurry.from : t - SEEN_MS);
    if (!ask && hurry) { hurry = null; ask = nextAsk(t - SEEN_MS); }
    const gap = (hurry ? HURRY_MS : ROUND_MS) * slow();
    round.due = (t - round.due < gap ? round.due : t) + gap; // a request that was late doesn't put off the rest
    if (!ask) return;
    round.busy = true;
    request(ask.box, ask.zoom, ask.done).then((same) => { if (same) round.busy = false; });
  }

  // ---- the way of it ----
  function drop() { on.ctrl?.abort(); extraBusy = false; if (comm?.busy) { comm.busy = false; comm.at = -Infinity; } if (round) round.busy = false; }
  function forget(t) { on.from = t; lines = new Map(); wides = []; }
  function rest(since) { on.rest = { since }; on.locked = false; on.takes = 0; held = null; drop(); lock.free(); onChange(); }
  // back after a break: COMM at once, from where it was
  function returned(since, t) {
    comm.back = true; comm.at = -Infinity; Object.assign(comm, unbroken());
    forget(t);
    if (t - since > LONG_MS) { hurry = { from: t }; round.due = t; }
    onBack({ since, ms: t - since });
  }
  function begin(t) {
    const { rest: was } = on;
    on.locked = true; on.rest = null; on.beat = t; on.ctrl = new AbortController();
    if (!was || !comm) { comm = newComm(); round = { due: t + ROUND_MS, turn: 0, step: 0, busy: false }; hurry = null; items = new Map(); seen(null); }
    else if (t - was.since >= (was.loaded ? RELOAD_MS : BREAK_MS)) returned(was.since, t);
    onChange();
  }
  function takeLock() {
    const mine = on;
    if (mine.taking) return;
    mine.taking = true;
    lock.take().then((got) => {
      mine.taking = false;
      if (on !== mine || away()) { if (got) lock.free(); return; }
      if (got) begin(now()); else if (++mine.takes >= TAKES) stop('other');
    });
  }
  function stop(why) {
    if (!on) return;
    const { id } = on;
    drop(); lock.free();
    on = held = hurry = null; flood = false;
    if (why !== 'hour') items = new Map();
    stopped = { at: now(), why, id };
    onStop(why); onChange();
  }

  // the lines all seen since, and the loads that had the long links of all the place
  function seen(data) {
    if (!on) return;
    const t = data?.observedAt ?? now();
    for (const id of parts.whole(on.from, lines)) lines.set(id, t);
    if (comm && t >= comm.since + SILENT_MS) for (const id of parts.whole(comm.since + SILENT_MS, comm.empty)) comm.empty.set(id, t);
    if (comm?.hole && parts.asOf() >= comm.hole.to) comm.hole = null;
    if (!data?.bbox) return;
    if (!data.truncated?.links && parts.inside(data.bbox)) { const min = data.lod?.min_link_length_m || 0; if (!wides.some((w) => w.min <= min) && t >= on.from) wides.push({ at: t, min }); }
    if (!items.size) return;
    const there = new Set([...(data.links ?? []).filter((l) => validPoint(l.a) && validPoint(l.b)).map((l) => linkKey(l.a, l.b)), ...(data.fields ?? []).filter((f) => f.v?.every(validPoint)).map((f) => pointSetKey(f.v))]);
    for (const it of [...items.values()]) {
      if (there.has(it.id)) { items.delete(it.id); if (it.kind === 'named') onNamed(it, 'shown'); }
      else if (it.kind === 'gone' && t >= it.from && showsLink({ a: it.ends[0], b: it.ends[1] }, data)) { items.delete(it.id); onGone(it.id, it.at); }
    }
  }

  return {
    // The player asks for it. kept: of record(), it goes on after the page was loaded anew
    start({ kept = null } = {}) {
      const p = plan(), t = now();
      if (on || !p) return false;
      stopped = null; fails = retryAt = 0; held = null; flood = false; lines = new Map(); wides = [];
      if (kept && kept.id !== p.id) return false;
      // ask: how long the question «Продолжить» still waits, null: it isn't asked; rest: {since} of a break
      on = { id: p.id, since: t, from: kept?.from ?? t - SEEN_MS, beat: t, worked: kept?.worked ?? 0, ask: kept?.ask ?? null, rest: null, locked: false, takes: 0, taking: false, ctrl: null };
      if (kept) {
        on.rest = { since: kept.left, loaded: true };
        comm = { ...newComm(), ...kept.comm, begun: true, ids: new Set() };
        round = { due: t, turn: 0, step: 0, busy: false }; items = new Map();
      }
      takeLock(); onChange();
      return true;
    },
    stop: () => stop('hand'),
    // «Продолжить»: another hour, after it has stopped too
    more() {
      if (on) { on.worked = 0; on.ask = null; onChange(); return; }
      const was = stopped, p = plan();
      if (!p || was?.why !== 'hour' || was.id !== p.id || !comm) { this.start(); return; }
      const t = now();
      stopped = null;
      on = { id: p.id, since: t, from: t, beat: t, worked: 0, ask: null, rest: { since: was.at }, locked: false, takes: 0, taking: false, ctrl: null };
      takeLock(); onChange();
    },
    // Whether anything is due; called every second, and when the page or the plan is shown or hidden
    tick() {
      if (!on) return;
      const t = now(), gap = Math.max(0, t - on.beat), p = plan();
      if (!p || p.id !== on.id) { stop(p ? 'plan' : 'empty'); return; }
      const gone = away();
      if (gone || (on.locked && gap > LOST_MS)) { if (!on.rest) rest(gap > LOST_MS ? on.beat : t); on.beat = t; if (gone) return; }
      if (!on.locked) { on.beat = t; takeLock(); return; }
      const was = isHeld(on.beat);
      on.beat = t;
      // whoever has been refused
      if (limited()) { slowTill = t + CALM_MS; may(t); }
      if (on.ask != null) { on.ask -= gap; if (on.ask <= 0) { stop('hour'); return; } } else if (!was && (on.worked += gap) >= HOUR_MS) { on.ask = ANSWER_MS; onChange(); }
      // after an error COMM is asked when it was promised, not in its usual turn
      if (!comm.busy && t >= (fails ? Math.min(retryAt, comm.at + every(t)) : comm.at + every(t)) && may(t)) read();
      lookAt(t);
      goRound(t);
      if (was !== isHeld(t)) onChange();
    },
    // any load of the map
    seen,
    // events the page has got by itself: what is later than all that was read is news here too
    // → those; after a break COMM of the plan is read at once, and tells what is
    hear(events) {
      if (!on?.locked || !comm.begun || comm.back || now() - comm.readAt > 3 * MIN) return [];
      const last = comm.newest || comm.readAt, news = events.filter((e) => e.time > last && !comm.ids.has(e.id));
      for (const e of news) comm.ids.add(e.id);
      if (news.length) named(news);
      return news;
    },
    // a link of the plan is gone from the map, and COMM is silent: another look is taken
    doubt(id, ends, at) { if (on && !items.has(id)) items.set(id, { id, ends, point: ends[0], kind: 'gone', at, from: at + LOOK_MS, born: now() + LOOK_MS, due: now() + LOOK_MS, tries: 0 }); },
    certain(id) { if (items.get(id)?.kind === 'gone') items.delete(id); },
    // something goes on: COMM is read oftener for a while; at once, if it wasn't just now
    stir() { stirredAt = now(); },
    readNow() { if (comm && now() - comm.at > JUST_MS) comm.at = -Infinity; },
    get readAt() { return comm?.readAt ?? 0; },
    // «↻», or the connection is back: after an error it doesn't wait any longer
    retry() { if (!on || !isHeld() || ['limit', 'young'].includes(held.why)) return; fails = retryAt = 0; forced = true; held = null; if (comm) comm.at = -Infinity; if (round) round.due = now(); },
    // whether the place of it had been looked at before it came, since the watching began or went on: h: a hurdle, since: the first load with it
    knew(h, since) {
      return h.over.some((id) => lines.get(id) < since) || (!h.field && wides.some((w) => w.at < since && distanceM(latLng(h.ends[0]), latLng(h.ends[1])) > w.min));
    },
    looked: (id) => lines.has(id),
    // Whether COMM has kept silent about a link the map has found, though it was read there all the while; h, since: as for knew().
    // told: when the last throw of it COMM has told of was. null: it is too early to say
    untold(h, since, told = 0) {
      const c = comm;
      if (!on || !c?.box || !h.over.some((id) => c.empty.get(id) < since && told < c.empty.get(id) - SILENT_MS) || !h.ends.every((p) => within(pointBox(p), c.box))) return false;
      return c.back || c.hole || c.wholeAt <= since + SILENT_MS ? null : true;
    },
    // A place the map showed at that time, the watching going on since: COMM tells of all that has come there, up to its last word → the time of that
    knownAt(at) {
      if (!on || at < on.from || !comm || comm.back || !trusts()) return at;
      return Math.max(at, comm.hole && at < comm.hole.to ? comm.hole.from : comm.wholeAt);
    },
    // how long the map takes to go round all of the plan's place, no less than it has taken
    get roundMs() {
      const { of } = parts.pieces(), kinds = 1 + (plan()?.near.length ? 1 : 0) + (of > 2 ? 1 : 0), at = parts.asOf();
      return Math.max((Math.max(of * kinds, SEEN_MS / ROUND_MS) + kinds) * ROUND_MS * slow(), at ? now() - at : 0);
    },
    rename(from, to) { if (on?.id === from) on.id = to; if (stopped?.id === from) stopped.id = to; },
    forgetStop() { stopped = null; },
    // what is needed to go on after the page is loaded anew
    record() {
      if (!on) return null;
      const { box, margin, after, newest, readAt, hole } = comm ?? newComm();
      return { id: on.id, worked: on.worked, ask: on.ask, from: on.from, left: on.rest?.since ?? now(), comm: { box, margin, after, newest, readAt, hole } };
    },
    get on() { return !!on; },
    get from() { return on?.from ?? 0; },
    // whether a long break is still being made up for
    get hurries() { return !!hurry || !!comm?.back; },
    // missed: a stretch of COMM was left unread, and the map hasn't gone round since; trusted: see trusts()
    // → {state: 'off' | 'busy': begins | 'on' | 'held': can't ask | 'rest' | 'stopped', at: the last answer, held: {until, 0: it is being asked for now; why}, stopped: {at, why}, ask: ms, flood}
    status() {
      const trying = !isHeld() && (fails > 0 || forced); // nothing has answered since the error
      const state = !on ? (stopped ? 'stopped' : 'off') : on.rest ? 'rest' : !on.locked ? 'busy' : isHeld() || trying ? 'held' : 'on';
      return { state, at: okAt, since: on?.since ?? 0, held: state !== 'held' ? null : trying ? { until: 0, why: failWhy } : held, stopped, ask: on?.ask ?? null, flood, missed: flood || !!comm?.hole, trusted: trusts() };
    },
  };
}
// what was kept, if it has the right look
export function cleanRecord(x) {
  const num = (v) => Number.isFinite(v) && v >= 0, c = x?.comm, hole = c?.hole ?? null;
  if (typeof x?.id !== 'string' || !num(x.worked) || !(x.ask === null || num(x.ask)) || !num(x.left) || !c) return null;
  if (!(c.box === null || ['s', 'n', 'w', 'e'].every((k) => Number.isFinite(c.box?.[k]))) || !MARGINS[c.margin] || typeof c.after !== 'string' || !num(c.newest) || !num(c.readAt) || (hole && !(num(hole.from) && num(hole.to)))) return null;
  return { id: x.id, worked: x.worked, ask: x.ask, from: num(x.from) && x.from <= x.left ? x.from : null, left: x.left, comm: { box: c.box, margin: c.margin, after: c.after, newest: c.newest, readAt: c.readAt, hole: hole && { from: hole.from, to: hole.to } } };
}
