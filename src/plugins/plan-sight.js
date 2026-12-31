// What is known of the map around the open plan, kept from one load to the next: a
// load shows a part of the map, often without the short links, and what the plan
// has to reckon with must not come and go as the map moves. No DOM here.
//
// Kept are the links that cross a link of the plan or stand on its portals, the
// fields over its portals or standing on them, whose the portals are and how many
// resonators they have. The map adds an object, COMM only takes it away: it tells of
// a link's end, and all links and fields go with a portal taken down. The later word
// counts: a load older than the event doesn't bring the object back, an event
// older than the load that showed it doesn't take it away. A load without the object
// takes it away only if it should have shown it (canShow).
//
// The map answers from before for a while, and a load just made may be older than what COMM has
// told: for LATE_MS after COMM's word of a portal a load that has it as it was before says nothing of it.
import { arcsCross, distanceM, greatArc } from '../map/geo.js';
import { coordKey, fieldTest, latLng, linkKey, pointSetKey, validPoint } from '../game/link-rules.js';
import { areaCovered } from './area-snapshot.js';
import { eachSide } from './plan-format.js';

export const LATE_MS = 30_000; // the map may be that much behind COMM, and behind the player
const LOADS = 8; // recent loads, looked through again when the plan gets new links
const arcOf = (a, b) => greatArc(latLng(a), latLng(b));
export const inside = (p, b) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e;
// whether the load has all the links as long as {a, b}, and those with an end in it
const hasLinksOf = ({ a, b }, data) => !!data.bbox && !data.truncated?.links && distanceM(latLng(a), latLng(b)) > (data.lod?.min_link_length_m || 0);
export const showsLink = (e, data) => hasLinksOf(e, data) && [e.a, e.b].some((p) => inside(p, data.bbox));

export function createSight() {
  let planId = null, drawn = '', arcs = [], own = new Set(); // the plan's links and portals (keys)
  let portals = new Map(), links = new Map(), fields = new Map(); // key → {it, at}, of a portal by COMM's word before: whose it had been, till a load has it anew
  let gone = new Map(), taken = new Map(); // link or field, portal → the time COMM saw it go
  let loads = [], crossings = new Map();   // link → its crossings with the plan, [lat, lng]
  let zone = null;                         // the last load of all the plan's surroundings: looked through whatever has come since
  let wholes = new Map();                  // portal → the time of the last load with nothing left out around it
  let names = new Map();                   // the portals of the kept links and fields → name
  let world = null, said = '', stale = true; // stale: something has come since; said: worldText() of it

  const crossed = (a, b) => {
    const key = linkKey(a, b);
    if (!crossings.has(key)) { const arc = arcOf(a, b); crossings.set(key, arcs.map((x) => arcsCross(arc, x)).filter(Boolean)); }
    return crossings.get(key);
  };
  const sides = (v) => v.map((p, i) => [p, v[(i + 1) % v.length]]);
  const near = (a, b) => own.has(coordKey(a)) || own.has(coordKey(b)) || crossed(a, b).length > 0;
  const pointOf = (key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng }; };
  const points = () => [...own].map(pointOf);
  const over = (v) => points().filter(fieldTest(v));
  // whose ends COMM saw taken down, or itself destroyed, after the time
  const ended = (key, ps, at) => (gone.get(key) ?? 0) > at || ps.some((p) => (taken.get(coordKey(p)) ?? 0) > at);
  // a portal at its end is another's by a later word: a cut load may have the portal and not the link
  const passed = (ps, { it, at }) => !!it.faction && ps.some((p) => { const now = portals.get(coordKey(p)); return !!now?.it.faction && now.at > at && now.it.faction !== it.faction; });
  // a load of this time that has the portal as this faction's, or with so many resonators, may be from before COMM's word
  const outdated = (p, { faction, resoCount = null }, at) => {
    const now = portals.get(coordKey(p));
    if (!now?.before || now.at <= at - LATE_MS) return false;
    return faction === now.it.faction ? resoCount != null && resoCount < now.it.resoCount : now.before.has(faction);
  };
  // the link is no more: neither are the fields on it
  function dropLink(key, at) {
    links.delete(key);
    for (const [id, f] of fields) if (f.at <= at && sides(f.it.v).some(([a, b]) => linkKey(a, b) === key)) fields.delete(id);
  }

  function read(data) {
    const at = data.observedAt ?? 0;
    stale = true;
    // an end of a link seen from afar tells whose the portal is, not its resonators
    for (const p of [...(data.corners || []), ...(data.portals || [])]) {
      if (!validPoint(p) || !own.has(coordKey(p))) continue;
      const key = coordKey(p), was = portals.get(key);
      if (was && was.at > at) { was.before?.add(p.faction); if (p.name) was.it = { ...p, faction: was.it.faction, level: was.it.level, resoCount: was.it.resoCount }; continue; }
      if (outdated(p, p, at)) { if (p.name) was.it = { ...was.it, name: p.name }; continue; }
      const same = was?.it.faction === p.faction && p.resoCount == null;
      portals.set(key, { it: same ? was.it : { ...(p.name == null && was && { name: was.it.name, photoRewardAvailable: was.it.photoRewardAvailable }), ...p }, at });
    }
    for (const key of own) if (at > (wholes.get(key) ?? 0) && areaCovered([pointOf(key)], data)) wholes.set(key, at);
    const shown = new Set(), closed = new Set();
    for (const l of data.links) {
      if (!validPoint(l.a) || !validPoint(l.b)) continue;
      const key = linkKey(l.a, l.b);
      shown.add(key);
      if (at < (links.get(key)?.at ?? 0) || ended(key, [l.a, l.b], at) || [l.a, l.b].some((p) => outdated(p, { faction: l.faction }, at)) || !near(l.a, l.b)) continue;
      links.set(key, { it: l, at, since: links.get(key)?.since ?? at });
    }
    for (const f of data.fields || []) {
      if (f.v?.length !== 3 || !f.v.every(validPoint)) continue;
      const key = pointSetKey(f.v), edges = sides(f.v);
      closed.add(key);
      if (at < (fields.get(key)?.at ?? 0) || ended(key, f.v, at) || f.v.some((p) => outdated(p, { faction: f.faction }, at)) || edges.some(([a, b]) => (gone.get(linkKey(a, b)) ?? 0) > at)) continue;
      if (!edges.some(([a, b]) => near(a, b)) && !over(f.v).length) continue;
      fields.set(key, { it: f, at });
    }
    for (const [key, { it, at: was }] of links) if (was < at && !shown.has(key) && sight.canShow(it, data)) dropLink(key, at);
    for (const [key, { it, at: was }] of fields) if (was < at && !closed.has(key) && sight.canShow(it, data)) fields.delete(key);
    const ends = new Set([...links.values(), ...fields.values()].flatMap(({ it }) => it.v ?? [it.a, it.b]).map(coordKey));
    for (const p of data.portals || []) if (p.name && validPoint(p) && ends.has(coordKey(p))) names.set(coordKey(p), p.name);
  }

  const whole = (key) => wholes.get(key) ?? 0;

  // All the steps of a plan are counted from, as text (plan-steps.js, link-world.js). Of the times only what
  // is asked of them: whether a portal was ever seen with all there is around it, and which links by then.
  // So each stands here by its place among the times the links were first seen
  function worldText({ portals, corners, links: up, fields }) {
    const firsts = [...new Set([...links.values()].map((l) => l.since))].sort((a, b) => a - b);
    const place = (at) => { let n = 0; while (n < firsts.length && firsts[n] <= at) n++; return n; };
    const spot = (p) => [coordKey(p), p.id, p.name, p.faction, p.level, p.resoCount];
    return JSON.stringify([portals.map(spot), corners.map(spot), up.map((l) => [l.faction, coordKey(l.a), coordKey(l.b), l.a.id, l.b.id]),
      fields.map((f) => [f.faction, ...f.v.flatMap((p) => [coordKey(p), p.id])]), [...names],
      [...links].map(([id, l]) => [id, place(l.since)]), [...own].map((key) => [key, whole(key) > 0, place(whole(key))])]);
  }

  const sight = {
    get planId() { return planId; },
    // the plan goes on under another id
    rename(from, to) { if (planId === from) planId = to; },
    // The plan looked after; another drawing of it keeps what is known
    watch(id, shapes) {
      if (id !== planId) {
        planId = id; drawn = ''; world = null;
        portals = new Map(); links = new Map(); fields = new Map(); gone = new Map(); taken = new Map(); loads = []; zone = null; wholes = new Map(); names = new Map();
      }
      const ends = new Map();
      eachSide(shapes, (key, s, i) => ends.set(key, [s.latLngs[i], s.latLngs[(i + 1) % s.latLngs.length]]));
      const capture = shapes.flatMap((s) => s.nitc?.capture ?? []).map(coordKey);
      const text = [...ends.keys(), ...capture].join(' ');
      if (text === drawn) return;
      drawn = text; stale = true;
      arcs = [...ends.values()].map(([a, b]) => arcOf(a, b));
      own = new Set([...ends.keys()].flatMap((key) => key.split('|')).concat(capture));
      crossings = new Map();
      [...new Set([...loads, zone])].filter(Boolean).sort((a, b) => (a.observedAt ?? 0) - (b.observedAt ?? 0)).forEach(read);
    },

    // A load of the map, whole or cut. around: it was asked for all the plan
    take(data, around = false) {
      if (!data?.links || planId == null) return;
      if (around) zone = data;
      if (loads.includes(data)) return;
      if (!around) loads = [...loads, data].sort((a, b) => (a.observedAt ?? 0) - (b.observedAt ?? 0)).slice(-LOADS);
      read(data);
    },

    // Events of COMM. A thrown link stands on two portals of its owner, complete
    // ones: it is told of the portals only, the link itself comes with the map
    hear(events) {
      let news = false;
      for (const { kind, time, portals: ps = [], faction } of events) {
        const told = ps.filter(validPoint);
        const portal = (p, facts) => {
          const key = coordKey(p), was = portals.get(key);
          if (!own.has(key) || (was && was.at >= time)) return;
          portals.set(key, { it: { id: p.id, name: p.name, lat: p.lat, lng: p.lng, ...was?.it, ...facts }, at: time, before: new Set([...(was?.before ?? []), ...(was ? [was.it.faction] : [])]) });
          news = true;
        };
        if ((kind === 'capture' || kind === 'neutralize') && told.length) {
          const [p] = told, key = coordKey(p);
          portal(p, kind === 'capture' ? { faction, level: 1, resoCount: 1 } : { faction: 'neu', level: 0, resoCount: 0 });
          if ((taken.get(key) ?? 0) >= time) continue;
          taken.set(key, time);
          for (const [id, l] of links) if (l.at < time && [l.it.a, l.it.b].some((q) => coordKey(q) === key)) { links.delete(id); news = true; }
          for (const [id, f] of fields) if (f.at < time && f.it.v.some((q) => coordKey(q) === key)) { fields.delete(id); news = true; }
        } else if (kind === 'link_destroy' && told.length === 2) {
          const key = linkKey(...told);
          gone.set(key, Math.max(time, gone.get(key) ?? 0));
          const count = links.size + fields.size;
          if ((links.get(key)?.at ?? 0) < time) dropLink(key, time);
          news ||= links.size + fields.size !== count;
        } else if (kind === 'field_destroy' && told.length === 3) {
          const key = pointSetKey(told);
          gone.set(key, Math.max(time, gone.get(key) ?? 0));
          if ((fields.get(key)?.at ?? Infinity) < time) { fields.delete(key); news = true; }
        } else if (kind === 'link_create' && told.length === 2) {
          for (const p of told) portal(p, { faction, resoCount: 8 });
        }
      }
      if (news) stale = true;
      return news;
    },

    // where a link {a, b} crosses the plan's: [[lat, lng]]
    crossed,
    // whether the load should have shown the link {a, b} or the field {v}
    canShow(it, data) {
      const box = data.bbox;
      if (!box) return false;
      if (it.v) return !data.truncated?.fields && [...it.v, ...over(it.v)].some((p) => inside(p, box));
      return showsLink(it, data) || hasLinksOf(it, data) && crossed(it.a, it.b).some(([lat, lng]) => inside({ lat, lng }, box));
    },

    // → what is known, as a load of the map: the same object until something the steps go by changes, however
    // many loads have come. whole(key): when a load last had all there is around the plan's portal, 0: never;
    // since(id), seenAt(id): the first and the last load with the link, all three as of now; wholes, sinces:
    // the first two as maps
    world() {
      if (world && !stale) return world;
      stale = false;
      const all = [...portals.values()].map((e) => e.it), full = (p) => p.resoCount != null;
      const up = (kept, ends) => [...kept.values()].filter((e) => !passed(ends(e.it), e)).map((e) => e.it);
      const now = { portals: all.filter(full), corners: all.filter((p) => !full(p)), links: up(links, (l) => [l.a, l.b]), fields: up(fields, (f) => f.v) }, text = worldText(now);
      if (world && text === said) return world;
      said = text;
      return world = { ...now, names, whole, since: (id) => links.get(id)?.since ?? 0, wholes, get sinces() { return new Map([...links].map(([id, l]) => [id, l.since])); }, seenAt: (id) => links.get(id)?.at ?? 0 };
    },
    // when a portal of the plan was last heard of, 0: never
    seenAt: (key) => portals.get(key)?.at ?? 0,
    // whether it needs a new photo, as the map said last; nothing of the plan goes by it
    wantsPhoto: (key) => portals.get(key)?.it.photoRewardAvailable === true,
  };
  return sight;
}
