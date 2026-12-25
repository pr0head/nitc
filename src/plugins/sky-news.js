// What the watching has noticed: the steps of the plan as they were and as they are, and what COMM tells between the two.
// New questions come of the comparison, never of the events: those only say who and when. Besides the hurdles, which
// are asked about by sky-ask.js, there are losses here: a link of the plan the map had shown and doesn't show any more, and
// a portal of the plan with throws left that the other faction has taken. And the feed: what is no question.
//
// One trouble is told of once. What makes no sound: the first look at a place, a reload, a break and what came in it, a
// change of the plan or of the advice, the player's own doing. A place counts as looked at once a load of the watching's time has had all of
// it (knew() of sky-watch.js): what is found there later is new.
//
// A throw COMM has told of may fall before the map is looked at there: COMM's word of the fall is enough then.
// A link gone without a word of COMM may be the map's mistake: it is lost after another look (doubt()). No DOM here.
import { distanceM } from '../map/geo.js';
import { coordKey, latLng, linkKey, pointSetKey, validPoint } from '../game/link-rules.js';
import { holdOf } from './link-plan.js';
import { hashOf } from './plan-format.js';
import { mapLinks } from './plan-steps.js';

const MIN = 60_000;
const AWAY_MS = 10 * MIN;        // so long off the map, it is another one; so long a break is told of
const SKEW_MS = 3 * MIN;         // the clocks of the server and of the device may differ by that
const NEAR_M = 500, AGENT_MS = 15 * MIN; // the other faction beside the plan, each agent once in that time
const UNSURE_MS = 70_000;        // COMM is not waited for any longer
const SETTLE_MS = 20_000;        // after a break the last of what was asked for is still being counted
export const FEED_MOST = 50;
const EVENTS = 4000, LINKS_MOST = 1000;

const thingOf = ({ kind, portals = [] }) => {
  if (!portals.length || !portals.every(validPoint)) return null;
  if (kind.startsWith('link_')) return portals.length === 2 ? linkKey(...portals) : null;
  if (kind.startsWith('field_')) return portals.length === 3 ? pointSetKey(portals) : null;
  return kind === 'capture' || kind === 'neutralize' ? coordKey(portals[0]) : null;
};
const spotOf = (p) => ({ id: p.id ?? null, name: p.name ?? '', lat: p.lat, lng: p.lng });

// me() → the player's id, null: not known; watch: sky-watch.js; ask: sky-ask.js; seenAt: {link(id), portal(key)}: the last word of the map about them;
// covered(vertices) → the portals with work left under them, crossed(a, b): where a link crosses the plan; byHand(step): the player has marked something of it;
// stood: {get(id), set(id, x)}: what stood when the plan was last watched; kept: {get(), set(x)}: what this tab remembers; onChange()
export function createNews({ me, watch, ask, seenAt, covered = () => [], crossed = () => [], byHand = () => false, stood: store = null, kept = null, onChange = () => {}, clock = () => Date.now() }) {
  let planId = null, last = null; // last: {now, plan, t, hurdles: id → {h, open}, steps: key → done}
  let feed = [], times = new Map();                    // hurdle → {at, nick, born: when it was noticed, loud}
  let lost = new Map(), taken = new Map();             // link → {id, ends, at, nick, born, loud}; portal → {key, p, held, ids, …the same}
  let up = new Map(), hold = new Map();                // link of the plan that stands → when the map last showed it; portal → {side, at: when it was last seen so}
  let thrown = new Map();                              // link COMM has told of since, the map hasn't shown it yet → when it was thrown
  let before = null;                                   // hashes of the links that stood when the plan was last watched, not looked at yet
  let doubts = new Set(), sure = new Map();            // links gone, to be looked at again; looked at: → when it was noticed
  let gone = new Map(), whys = new Map();              // hurdle off the map → {at, made}; why it was open again
  let away = null;                                     // a long break: {ms, since, from: when it was over, had: hashes of the hurdles, fell, end}
  let quiet = new Map();                               // back after a short while with nothing said → {at, made}
  let unsure = new Map();                              // of the player's own side, found by the map alone → {h, at}
  let written = '';
  const made = new Map(), fell = new Map();            // link, field or portal → the newest event, {time, nick, actorId, kind, faction, how, got}

  const isMine = (e) => !!e?.actorId && e.actorId === me();
  const put = (into, id, e) => { if ((into.get(id)?.time ?? -1) >= e.time) return; into.delete(id); into.set(id, e); if (into.size > EVENTS) into.delete(into.keys().next().value); };

  // ---- the feed ----
  function say(rec) {
    const had = feed.find((x) => x.key === rec.key);
    if (had) feed = feed.filter((x) => x !== had);
    feed = [...feed, { ...had, ...rec }].sort((a, b) => b.at - a.at).slice(0, FEED_MOST);
  }
  const unsay = (key) => { feed = feed.filter((x) => x.key !== key); };
  // the other faction is at work by the plan
  function near(e) {
    if (!last || !['res', 'enl'].includes(e.faction) || e.faction === last.now.faction || isMine(e) || !e.portals.every(validPoint)) return false;
    const [p] = e.portals, own = new Set(last.now.plan.portals.map((q) => q.key)), what = { capture: 'capture', neutralize: 'raze', link_create: 'link', field_create: 'field', link_destroy: 'unlink', field_destroy: 'unfield' }[e.kind];
    if (!p || !what) return false;
    const work = new Map(last.now.steps.filter((s) => !s.done).flatMap((s) => [s.portal, ...s.todo.map((x) => x.to)]).map((q) => [q.key ?? coordKey(q), q]));
    let best = null;
    for (const q of work.values()) { const m = distanceM(latLng(p), latLng(q)); if (m <= NEAR_M && (!best || m < best.m)) best = { q, m }; }
    if (!best) return false;
    // told of by a question, or by a line of its own
    if ((own.has(coordKey(p)) && ['capture', 'raze'].includes(what)) || (what === 'unlink' && last.now.plan.links.some((x) => x.id === linkKey(...e.portals)))) return true;
    if ((what === 'link' && e.portals.length === 2 && crossed(...e.portals).length) || (what === 'field' && covered(e.portals).length)) return true;
    const who = e.actorId ?? e.nick, had = feed.find((x) => x.type === 'near' && x.who === who && e.time - x.first < AGENT_MS);
    if (!had || e.time >= had.at) say({ key: had?.key ?? `near ${who} ${e.time}`, first: had?.first ?? e.time, type: 'near', who, nick: e.nick, what, p: spotOf(p), by: spotOf(best.q), m: Math.round(best.m), at: e.time });
    return true;
  }

  // ---- a plan ----
  const steppedOf = (now) => new Map(now.steps.filter((s) => s.links.length).map((s) => [s.portal.key + ' ' + s.links.map((e) => e.id).sort().join(' '), s.done]));
  function open(id) {
    planId = id; last = null; times = new Map(); lost = new Map(); taken = new Map(); up = new Map(); hold = new Map(); thrown = new Map(); before = null; doubts = new Set(); sure = new Map(); gone = new Map(); whys = new Map(); unsure = new Map(); quiet = new Map(); away = null; feed = []; written = '';
    const was = kept && cleanKept(kept.get());
    if (was?.id === id) { ({ feed } = was); times = new Map(was.times); lost = new Map(was.lost.map((x) => [x.id, x])); taken = new Map(was.taken.map((x) => [x.key, { ...x, ids: new Map(x.ids) }])); }
  }
  // what is remembered: by this tab all of it, by the device what stood
  let stoodText = '', stoodAt = 0;
  function keep(answered = false) {
    if (planId == null) return;
    const text = JSON.stringify({ id: planId, feed, times: [...times].filter(([id]) => last?.hurdles.has(id)), lost: [...lost.values()], taken: [...taken.values()].map((x) => ({ ...x, ids: [...x.ids] })) });
    if (text !== written) kept?.set(JSON.parse(written = text));
    if (!last || !(watch.on || answered)) return;
    const what = { up: [...new Set([...up.keys(), ...lost.keys(), ...[...taken.values()].flatMap((x) => [...x.ids.keys()])].map(hashOf).concat([...before ?? []]))].slice(0, LINKS_MOST), had: [...last.hurdles.keys()].map(hashOf).slice(0, LINKS_MOST) }, t = clock(), now = planId + JSON.stringify(what);
    if (now === stoodText && t - stoodAt < MIN) return;
    stoodText = now; stoodAt = t;
    store?.set(planId, { at: watch.on ? t : store.get(planId)?.at ?? t, ...what });
  }

  // ---- the losses ----
  // the word of COMM about a fall: of the link itself or of an end; since: when the link was last seen. A portal the
  // player's own side has captured had no links to lose
  function causeOf(id, ends, since, faction) {
    const thrown = made.get(id)?.time ?? 0, all = [fell.get(id), ...ends.map((p) => fell.get(p.key))].filter((e) => e && e.time > since - SKEW_MS && e.time >= thrown && !(e.kind === 'capture' && e.faction === faction));
    return all.sort((a, b) => b.time - a.time)[0] ?? null;
  }
  function losses(now, data, at, heard) {
    const links = new Map(now.plan.links.map((e) => [e.id, e])), stands = standing(now, data), since = watch.from, left = leftOf(now);
    // the portals first: the links fall with them
    for (const p of now.plan.portals) {
      const side = holdOf(p, now.faction), was = hold.get(p.key), seen = seenAt.portal(p.key);
      if (side == null) continue;
      if (was || seen >= since) hold.set(p.key, { side, at: seen });
      const had = taken.get(p.key);
      if (had && side === 'enemy') had.held = true;
      if (!was || was.side === side) continue;
      const e = fell.get(p.key), cause = e && e.time > was.at - SKEW_MS ? e : null;
      if (side === 'enemy' && left.has(p.key)) { if (!had) take(p, { cause, held: true, at, loud: cause ? cause.how === 'news' : was.at >= since }, heard); continue; }
      if (!isMine(cause) && !had) say({ key: `owner ${p.key}`, type: 'owner', side, p: spotOf(p), at: cause?.time ?? at });
    }
    for (const id of stands) if (links.has(id) && (up.has(id) || seenAt.link(id) >= since)) { up.set(id, Math.max(up.get(id) ?? 0, seenAt.link(id))); doubts.delete(id); sure.delete(id); lost.delete(id); watch.certain(id); }
    // those of the last watching, once their place has been looked at
    if (before) { const own = new Set([...links.keys()].map(hashOf)); before = new Set([...before].filter((x) => own.has(x))); }
    if (before) for (const id of links.keys()) if (before.has(hashOf(id)) && (stands.has(id) || watch.looked(id))) { before.delete(hashOf(id)); if (!stands.has(id) && !lost.has(id) && ![...taken.values()].some((x) => x.ids.has(id))) lose(links.get(id), { at: 0, loud: false }, heard); }
    for (const [id, seen] of [...up]) {
      const e = links.get(id);
      if (!e) { up.delete(id); doubts.delete(id); continue; }
      if (stands.has(id)) continue;
      const cause = causeOf(id, [e.a, e.b], seen, now.faction);
      if (!cause && !sure.has(id)) { if (!doubts.has(id)) { doubts.add(id); watch.doubt(id, [e.a, e.b], at); } continue; }
      up.delete(id); doubts.delete(id); watch.certain(id);
      if (isMine(cause)) { sure.delete(id); continue; }
      lose(e, { cause, at: sure.get(id) ?? at, loud: cause ? cause.how === 'news' : seen >= since }, heard);
      sure.delete(id);
    }
    over(now, stands, links, left);
  }
  // thrown and fallen by COMM alone
  function unseen(now, stands, heard) {
    for (const [id, at] of [...thrown]) {
      const e = now.plan.links.find((x) => x.id === id);
      if (!e || made.get(id)?.faction !== now.faction || stands.has(id) || up.has(id)) { thrown.delete(id); continue; }
      const cause = causeOf(id, [e.a, e.b], at, now.faction);
      if (!cause) continue;
      thrown.delete(id);
      if (!isMine(cause) && !lost.has(id)) lose(e, { cause, at: cause.time, loud: cause.how === 'news' }, heard);
    }
  }
  // the reason of a loss is gone: it stands again, it is left out, the portal is not the other faction's or of no use
  function over(now, stands, links, left) {
    for (const id of [...lost.keys()]) if (stands.has(id) || !links.has(id)) lost.delete(id);
    for (const [key, x] of [...taken]) {
      for (const id of [...x.ids.keys()]) if (stands.has(id) || !links.has(id)) x.ids.delete(id);
      const p = now.plan.portals.find((q) => q.key === key), side = p && (holdOf(p, now.faction) ?? 'enemy'); // not known: as it was
      if (x.held ? side !== 'enemy' || !left.has(key) : !x.ids.size) taken.delete(key);
    }
  }
  const standing = (now, data) => new Set(mapLinks(data).filter((q) => q.faction === now.faction).map((q) => q.key));
  const leftOf = (now) => new Map(now.throws.flatMap((e) => [e.from, e.to]).map((p) => [p.key, p]));
  const timed = ({ cause, at, loud }) => ({ at: cause?.time ?? at, nick: cause?.nick ?? '', born: clock(), loud: !!loud });
  function lose(e, what, heard) {
    const { cause } = what, ends = [e.a, e.b], id = e.id;
    if (away && !what.loud) away.fell++;
    const spot = cause && ['capture', 'neutralize'].includes(cause.kind) ? ends.find((p) => fell.get(p.key) === cause) : null, p = spot ?? ends.find((q) => taken.has(q.key));
    if (p) { if (!taken.has(p.key)) take(p, { ...what, held: false }, heard); taken.get(p.key).ids.set(id, ends.map(spotOf)); return; }
    const x = { id, ends: ends.map(spotOf), ...timed(what) };
    lost.set(id, x);
    if (x.loud) heard.push({ kind: 'link', x });
  }
  function take(p, { held, ...what }, heard) {
    const x = { key: p.key, p: spotOf(p), held, ids: new Map(), ...timed(what) };
    // links of it that were told of apart: the same trouble
    for (const [id, l] of [...lost]) if (id.split('|').includes(p.key)) { x.ids.set(id, l.ends); x.loud = false; lost.delete(id); }
    taken.set(p.key, x);
    if (x.loud) heard.push({ kind: 'portal', x });
  }

  // ---- the hurdles ----
  function hurdles(now, data, at, edited, heard) {
    const had = last?.hurdles ?? new Map(), here = new Set(now.hurdles.map((h) => h.id));
    for (const h of now.hurdles) {
      const e = made.get(h.id), since = data.sinces?.get(h.id) ?? at, off = gone.get(h.id), fresh = e?.how === 'news', isOpen = ask.isOpen(h), why = ask.why(h);
      const known = watch.knew(h, since), anew = (x) => fresh && e.time > Math.max(x.made, x.at - SKEW_MS);
      let news = false;
      if (!had.has(h.id)) {
        // it stood there, and the plan, its marks or what is left out of it are others now
        if (last?.now.onMap(h.id)) news = false;
        else if (edited) news = fresh && e.got >= last.t;
        else if (off) news = anew(off) || (known && since - off.at >= AWAY_MS);
        else news = fresh || known;
        gone.delete(h.id);
        if (off && !news && !edited) quiet.set(h.id, off);
        if (news || (e?.how === 'back' && !edited)) times.set(h.id, { at: e?.time ?? since, nick: e?.nick ?? '', born: clock(), loud: news && !isMine(e) && isOpen });
      } else if (quiet.has(h.id) && !why && anew(quiet.get(h.id))) {
        // it was away for a moment, and COMM tells now that it was thrown again
        news = true; times.set(h.id, { at: e.time, nick: e.nick, born: clock(), loud: !isMine(e) && isOpen });
      } else if (times.has(h.id) && e && ['news', 'back'].includes(e.how) && !times.get(h.id).told) Object.assign(times.get(h.id), { at: e.time, nick: e.nick, told: true }); // COMM's word came later
      // one answered already is open again: it was made anew, or is another's now
      if (!news && ['made', 'back', 'side'].includes(why) && whys.get(h.id) !== why) {
        news = why === 'back' ? known : fresh || known;
        if (news) times.set(h.id, { at: fresh ? e.time : since, nick: fresh ? e.nick : '', born: clock(), loud: !isMine(e) });
      }
      if (news) quiet.delete(h.id);
      if (why) whys.set(h.id, why); else whys.delete(h.id);
      if (!news || !isOpen || isMine(e)) continue;
      // one of the player's own side may be the player's: COMM is asked before anything is said
      if (h.mine && !(e?.time > (off?.made ?? 0)) && me()) { unsure.set(h.id, { h, at: clock() }); if (times.has(h.id)) times.get(h.id).loud = false; watch.readNow(); } else heard.push({ kind: 'hurdle', h });
    }
    for (const [id, { h, open: was }] of had) {
      if (here.has(id) || now.onMap(id)) continue;
      gone.set(id, { at, made: made.get(id)?.time ?? 0 });
      const cause = [fell.get(id), ...h.ends.map((p) => fell.get(p.key))].filter(Boolean).sort((a, b) => b.time - a.time)[0];
      if (was && !edited && !isMine(cause)) say({ key: `clear ${id} ${at}`, type: 'clear', field: h.field, ends: h.ends.map(spotOf), at });
    }
  }

  const news = {
    // Events of COMM. how: of onEvents() in sky-watch.js, null: those the page has got for itself, they tell only who and when
    hear(events, how = null) {
      const t = clock();
      let stirs = false;
      for (const e of events) {
        const id = thingOf(e);
        if (!id) continue;
        const into = e.kind.endsWith('_create') ? made : fell, had = into.get(id);
        const it = { time: e.time, nick: e.nick, actorId: e.actorId, kind: e.kind, faction: e.faction, how, got: t };
        // told by the page and by the watching
        if (had?.time === e.time && had.kind === e.kind) { if (how && !had.how) Object.assign(had, { how, got: t }); } else put(into, id, it);
        if (how && e.kind === 'link_create') thrown.set(id, e.time);
        if (how === 'news' || how === 'back') stirs = near(e) || stirs;
      }
      if (stirs) { if (how === 'news') watch.stir(); keep(); onChange(); }
    },
    // of a link or a field COMM has named, see onNamed() of sky-watch.js
    named(it, what) {
      const key = `named ${it.id}`;
      if (what === 'shown') unsay(key);
      else say({ key, type: 'named', what, field: !!it.field, ends: it.ends.map(spotOf), ...(it.field && { over: spotOf(it.point) }), at: it.event.time });
      if (what === 'waits') watch.stir();
      keep(); onChange();
    },
    // the second look: it is gone → the steps have to be compared again
    gone(id, at) { if (up.has(id)) { doubts.delete(id); sure.set(id, at); } },
    // back after a break
    back({ since, ms }) {
      if (ms <= AWAY_MS) return;
      const had = last ? [...last.hurdles.keys()].map(hashOf) : planId != null ? store?.get(planId)?.had : null;
      away = { ms, since, from: clock(), had: had && new Set(had), fell: 0, end: 0, key: `away ${since}` };
    },
    // the watching of this plan begins: anew the feed is empty
    begin(id, { on = false } = {}) {
      if (id !== planId) open(id);
      if (!on) { feed = []; times = new Map(); lost = new Map(); taken = new Map(); }
      up = new Map(); hold = new Map(); thrown = new Map(); doubts = new Set(); sure = new Map(); gone = new Map(); away = null; whys = new Map(); unsure = new Map(); quiet = new Map();
      const was = store?.get(id);
      before = was?.up.length ? new Set(was.up) : null;
      if (was && !on && clock() - was.at > AWAY_MS) away = { ms: clock() - was.at, since: was.at, from: clock(), had: new Set(was.had), fell: 0, end: 0, key: `away ${was.at}` };
      if (last) last = { ...last, hurdles: new Map(), first: true };
      keep();
    },
    // The steps of now and what they were counted from; at: the time of the last load; plan: the drawing and its route as text
    // → what is to be told of aloud: [{kind: 'hurdle', h} | {kind: 'link' | 'portal', x}]
    update({ id, now, data, at, plan }) {
      if (id !== planId) open(id);
      const heard = [];
      if (!now.faction) return heard;
      const edited = !!last && last.plan !== plan, t = clock();
      const list = new Map(now.hurdles.map((h) => [h.id, { h, open: ask.isOpen(h) }])), steps = steppedOf(now);
      if (watch.on) {
        hurdles(now, data, at, edited, heard);
        losses(now, data, at, heard);
        if (last && !last.first && !edited) for (const s of now.steps) {
          const key = s.portal.key + ' ' + s.links.map((e) => e.id).sort().join(' ');
          if (s.done && last.steps.get(key) === false && !byHand(s)) say({ key: `step ${key}`, type: 'step', n: s.n, links: s.links.length, p: spotOf(s.portal), at });
        }
        if (away) {
          const had = away.had, aloud = new Set(heard.filter((x) => x.h).map((x) => x.h.id)), fresh = had ? now.hurdles.filter((h) => !had.has(hashOf(h.id)) && !aloud.has(h.id) && !times.get(h.id)?.loud).length : 0;
          if (fresh || away.fell) say({ key: away.key, type: 'away', ms: away.ms, hurdles: fresh, fell: away.fell, at: feed.find((x) => x.key === away.key)?.at ?? t });
        }
        if (heard.length) watch.stir();
      } else if (lost.size || taken.size) over(now, standing(now, data), new Map(now.plan.links.map((e) => [e.id, e])), leftOf(now)); // the questions go by the map all the same
      last = { now, plan, t, hurdles: list, steps, stands: standing(now, data) };
      keep();
      return heard;
    },
    // A second has passed: a break is over when all of it is made up for, and COMM may have told who has thrown a link, or
    // of a throw that has fallen → as update()
    tick() {
      const t = clock(), heard = [];
      if (away && ((!watch.hurries && !doubts.size && !before?.size) || t - away.from > AWAY_MS)) { away.end ||= t + SETTLE_MS; if (t >= away.end) away = null; }
      for (const [id, { h, at }] of [...unsure]) {
        const e = made.get(id), here = last?.hurdles.get(id);
        if (!e && watch.on && here && watch.readAt < at && t - at < UNSURE_MS) continue;
        unsure.delete(id);
        if (watch.on && here?.open && !isMine(e)) { heard.push({ kind: 'hurdle', h }); const x = times.get(id); if (x) x.loud = true; }
      }
      if (watch.on && thrown.size && last && !last.first) unseen(last.now, last.stands, heard);
      if (heard.length) { watch.stir(); keep(); }
      return heard;
    },
    // «Понятно» about losses, by their keys
    accept(keys) {
      for (const key of keys) { lost.delete(key); taken.delete(key); }
      keep(true);
    },
    forget(id) { if (id === planId) { open(null); kept?.set(null); } },
    rename(from, to) { if (planId === from) { planId = to; written = ''; keep(); } },
    // the open questions about losses: [{kind, …}], the newest first
    get lost() { return [...[...taken.values()].map((x) => ({ kind: 'portal', ...x, ids: [...x.ids] })), ...[...lost.values()].map((x) => ({ kind: 'link', ...x }))].sort((a, b) => b.at - a.at); },
    get count() { return lost.size + taken.size; },
    get feed() { return feed; },
    // when a hurdle came, if it was while the plan was watched: {at, nick, born, loud}, null
    timeOf: (id) => times.get(id) ?? null,
    keep,
  };
  return news;
}

// ---- what this tab kept, if it has the right look ----
const isSpot = (p) => validPoint(p) && typeof p.name === 'string' && (p.id === null || typeof p.id === 'string');
const isTime = (x) => Number.isFinite(x?.at) && typeof x.nick === 'string' && Number.isFinite(x.born);
const spots = (list) => Array.isArray(list) && list.every(isSpot);
const FEED = {
  near: (x) => typeof x.nick === 'string' && isSpot(x.p) && isSpot(x.by) && Number.isFinite(x.m) && ['capture', 'raze', 'link', 'field', 'unlink', 'unfield'].includes(x.what),
  owner: (x) => isSpot(x.p) && ['mine', 'neu', 'enemy'].includes(x.side), step: (x) => isSpot(x.p) && Number.isFinite(x.n) && Number.isFinite(x.links),
  named: (x) => spots(x.ends) && ['waits', 'missing', 'fell'].includes(x.what) && (!x.field || isSpot(x.over)), clear: (x) => spots(x.ends), away: (x) => [x.ms, x.hurdles, x.fell].every(Number.isFinite),
};
export function cleanKept(x) {
  if (typeof x?.id !== 'string') return null;
  const list = (v, ok) => (Array.isArray(v) ? v.filter((y) => { try { return ok(y); } catch { return false; } }) : []);
  const ids = (v) => Array.isArray(v) && v.every((y) => typeof y?.[0] === 'string' && spots(y[1]));
  return { id: x.id, feed: list(x.feed, (y) => typeof y.key === 'string' && Number.isFinite(y.at) && Object.hasOwn(FEED, y.type) && FEED[y.type](y)).slice(0, FEED_MOST), times: list(x.times, (y) => typeof y[0] === 'string' && isTime(y[1])),
    lost: list(x.lost, (y) => typeof y.id === 'string' && spots(y.ends) && isTime(y)), taken: list(x.taken, (y) => typeof y.key === 'string' && isSpot(y.p) && ids(y.ids) && isTime(y)) };
}
// and the device about what stood
export function cleanStood(x) {
  const texts = (v) => (Array.isArray(v) ? v.filter((y) => typeof y === 'string').slice(0, LINKS_MOST) : null), up = texts(x?.up), had = texts(x?.had);
  return Number.isFinite(x?.at) && up && had ? { at: x.at, up, had } : null;
}
