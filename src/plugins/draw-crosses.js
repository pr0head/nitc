// The sky, and what the places share: one recount of the plan against the map, its
// steps (plan-steps.js) and the check of it (plan-check.js), for the sky here, the
// ground (plan-ground.js) and the linking (draw-linkrun.js).
//
// The sky: where the plan crosses links already on the map — a planned link over
// an existing one can't be thrown. Each crossing gets a red cross (crosses a few
// pixels apart merge into one with a count), at every place of the plan. The
// panel says what to do about them.
//
// A link falls with either of its portals: an enemy one is destroyed, one's
// own is flipped by a virus (a flip drops the portal's links by itself). The
// panel offers the portals the steps of the plan take down (plan-steps.js), and
// for one's own links the fewest; viruses are their price, set
// against the inventory. While the sky is open the offered portals are ringed
// on the map, brought into its free part when the player comes to it.
//
// A row picked in the panel is the focus: its row lights up, its ring pulses
// while the others fade, and the links that portal takes down are traced
// over the map with their crossings enlarged — what goes if it goes. A
// self-crossing in focus gets a pulsing ring of its own.
//
// Passive crossing checks use only what the map has loaded, kept from one load to
// the next (plan-sight.js): at a far zoom short links are left out
// (lod.min_link_length_m), a dense area may be cut (truncated.links), and a plan
// running off the screen is seen only where it is on it. Until one load has shown
// all of it, the sky counts with a "?" and the panel says why — zoom in on the
// area to check it in full.
//
// Every loaded link counts, whatever the layer filters hide: a link blocks a
// plan whoever's it is. Field edges are links too (the links array may not
// carry them). A plan edge from the same portal as a link never crosses it.
//
// The plan is checked against itself too: of two plan edges that cross, only
// one can be thrown, so the plan has to change. A link standing where a plan
// edge is (that part of the plan already built) is the plan's own, not a
// blocking link: its crossings with the plan count here, and no portal is
// offered against it. Such crossings get a yellow cross and count at the
// drawing.
//
// The crosses are drawn at once; the steps, when the news is not the player's own, are counted
// in the worker (plan-now.js, plan-aside.js), and what the panel says of the crosses waits for them.
import L from 'leaflet';
import { planPause } from '../api/budget.js';
import { bus } from '../state/bus.js';
import { me } from '../state/me.js';
import { FACTION } from '../config.js';
import { cachedPortal, getInventory, getPortal } from '../api/intel.js';
import { coordKey, pairKey } from '../game/link-rules.js';
import { createCards, PORTAL_MAX_AGE } from './preflight-check.js';
import { keys } from '../state/keys.js';
import { greatArc, arcsCross } from '../map/geo.js';
import { esc } from '../ui/esc.js';
import { createRun, doneLinks, doneTasks, resetDone } from './draw-linkrun.js';
import { brokenHtml, emptyHtml, waitHtml } from './run-html.js';
import { plans } from './plans.js';
import { recipeReader, zonePoints, zonesOf } from './plan-recipe.js';
import { createAreaSnapshotLoader } from './area-snapshot.js';
import { calcWorker, FRESH_MS } from './plan-calc.js';
import { createAside } from './plan-aside.js';
import { createNow } from './plan-now.js';
import { questionOf } from './plan-question.js';
import { numbersOf } from './plan-figures.js';
import { createSight } from './plan-sight.js';
import { createGround } from './plan-ground.js';
import { createPlanCheck, KEYS_MS, STOCK_MS } from './plan-check.js';
import { createSkyZone } from './sky-zone.js';
import { VIRUS, cardsWanted, virusName, planProblems, wantsItems } from './plan-problems.js';
import { openRoute } from './plan-route.js';
import { createEndNames } from './end-names.js';
import { traceLine, zoneOutlines } from './plan-trace.js';
import { pauseHtml, pauseUntil, tickPauses } from './pause-line.js';
import { coverOf, mapLinks, nameOf, pathText } from './plan-steps.js';

const xicon = (col) => `<svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 3l8 8M11 3l-8 8" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M3 3l8 8M11 3l-8 8" stroke="${col}" stroke-width="2.5" stroke-linecap="round"/></svg>`;
const X_LINK = '#ff2d2d', X_SELF = '#e0b000';
const SELF_ROWS = 30;
const UNFOCUS = 'нажмите ещё раз, чтобы снять выделение';
const MERGE_PX = 8;
const RING_KILL = '#ff2d2d', RING_FLIP = '#ffb86b';

const plural = (n, one, few, many) => {
  const d = n % 10, h = n % 100;
  return n + ' ' + (d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
};
const nLinks = (n) => plural(n, 'линк', 'линка', 'линков');
const nPortals = (n) => plural(n, 'портал', 'портала', 'порталов');
const fmtAge = (s) => (s < 90 ? `${s} с` : `${Math.round(s / 60)} мин`);

// an edge by where its ends are, either way round: a plan edge snapped onto
// portals and the link between them get the same one
const spot = (a, b) => pairKey(coordKey(a), coordKey(b));

// plan shapes → their edges as arcs (a shared side of nested fields once)
function planArcs(model) {
  const seen = new Set();
  const out = [];
  for (const s of model) {
    const v = s.latLngs, n = v.length;
    const edges = s.type === 'polygon' ? n : n - 1;
    for (let i = 0; i < edges; i++) {
      const a = v[i], b = v[(i + 1) % n];
      const ka = `${a.lat},${a.lng}`, kb = `${b.lat},${b.lng}`;
      if (ka === kb) continue;
      const key = pairKey(ka, kb);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ spot: spot(a, b), a, b, arc: greatArc([a.lat, a.lng], [b.lat, b.lng]) });
    }
  }
  return out;
}

const ITEMS_MS = 60_000; // the items count that long

// names: portal-names.js; ov: {pane, renderer}; dock (plan-dock.js) stands the panel; goTo(place): the player
// is sent to another place;
// recipe(): the parameters of the plan; onParams(): the numbers or the marks are others now, while «Параметры» are open; onCounts({own, sky, why, empty}): after a recount
export function createCrossCheck({ map, engine, names, ov, markerPane, dock, goTo, recipe, onParams, onCounts }) {
  const layer = L.layerGroup(), dragged = L.layerGroup(); // dragged: crosses of the links being carried
  const rings = L.layerGroup(), signs = L.layerGroup(); // signs: the arrows and the numbers at the ground
  let on = false, model = [], empty = true;
  let points = [], blocking = [], selfPts = [], why = [];
  // what the sky says of them, by the steps counted since: {points, blocking, selfPts, why, offer, others}
  const NONE = { points: [], blocking: [], selfPts: [], why: [], offer: [], others: 0 };
  let told = NONE;

  // the picked row: {portal: key} or {self: [lat,lng]}; kept across recounts
  // while it is still there
  let focus = null;
  let inv = null, invState = 'idle', invAt = 0; // inv: kind → how many

  // the open place: 'sky', 'ground' or 'run', 'params' for the numbers of «Параметры», null at any other
  let place = null, now = null; // now: the steps, planSteps()
  let broken = false;           // the steps could not be worked out
  let landing = null;           // what is to be done once the place that has opened has its steps
  let loadedAt = 0, reloading = false, refused = null; // refused: why the load asked for has failed, {why, until} or true

  const sight = createSight(), parts = createSkyZone(); // parts: what of the plan's place has been seen
  let planData = null, whole = ''; // whole: the drawing one load has shown in full
  // the area around the plan, read whole; each answer is of use, even when the rest fails
  async function fetchDetail(bbox, zoom, signal) {
    const data = await engine.loadDetail(bbox, zoom, signal);
    if (data) { sight.take(data); run.see(data); check.seen(data); }
    return data;
  }
  const snapshots = createAreaSnapshotLoader({ readViewport: () => engine.getSnapshot(), fetchDetail, cooldown: planPause });
  // what a calculation of the plan has loaded is of use to the check for as long
  async function zone(points, options) {
    const got = await snapshots.load(points, { maxAge: FRESH_MS, ...options });
    // the numbers of the plan are by what is known now, a calculation's comparison goes beside them
    if (got.data) { sight.take(got.data, true); if (place === 'params') soon(); }
    return got;
  }
  const AROUND = 0.002; // °, one point has no area to load
  const around = (points) => snapshots.load(points.flatMap(({ lat, lng }) => [-AROUND, AROUND].map((d) => ({ lat: lat + d, lng: lng + d }))), { refresh: true });
  const run = createRun({ map, engine, ov, markerPane, dock, goTo, zone, around,
    items: () => items(), askItems,
    onStep: () => look({ step: true }),
    onCheck: () => look({ hand: true }),
    recount: () => compute({ here: true }), news: () => compute(), trouble,
  });

  // the plan's own crossings depend on its edges alone, not on the map: kept
  // until an edge changes
  // each: {x: the point, links: [[a, b], [a, b]]}
  let selfKey = null, selfCache = [];
  let arcs = [], still = null; // the plan's edges; while a portal is dragged: {own, plan, links}, its edges and what they may cross

  // the marked links, held against the map once a place of the plan has been open
  const walked = () => run.walk.on && run.walk.planId === plans.active()?.id;
  const thrown = () => (walked() ? run.walk.thrown : doneLinks());
  // the edges but the links left out; one that stands is never left out
  function planned(edges, links) {
    const { skip } = openRoute(plans.active()?.route);
    if (!skip.size) return edges;
    const up = new Set([...thrown(), ...links.filter((q) => q.faction === me.agent?.faction).map((q) => q.key)]);
    return edges.filter((p) => !skip.has(p.spot) || up.has(p.spot));
  }

  // An error in it is never silent: the open place says so and offers a way on, the plan and
  // the marks are as they were, the next recount tries again. here: the player waits for it
  function compute({ here = false } = {}) {
    broken = false;
    try { recount(here); } catch (error) { trouble(error); }
  }
  function trouble(error) {
    console.error(error);
    broken = true; now = null; steps.drop(); numbers = null; told = NONE; focus = null;
    if (place === 'run') run.broken();
    else if (place === 'params') onParams();
    else if (place) { paintRings(); paint(); }
  }
  let crossesDrawn = null, crossed = null; // crossed: {model, data, plan}: what the crosses were looked for in
  function recount(here) {
    const observed = engine.getData(), id = plans.active()?.id ?? null;
    if (id !== sight.planId && needsCheck()) due = true;
    sight.watch(id, model);
    sight.take(observed);
    // What is thrown sets the order of the steps, so the map is read for it first
    if (place) { run.follow(id, model); run.see(observed); run.weigh(sight); }
    const data = sight.world();
    if (still) { still = crossesDrawn = null; dragged.clearLayers(); }
    const drawn = model === crossed?.model ? crossed.drawn : planArcs(model), links = mapLinks(data);
    const plan = arcs = planned(drawn, links), key = plan.map((p) => p.spot).join(' '); // a link left out crosses nothing

    // links standing where plan edges are: the plan's own, checked below
    if (data !== planData || key !== crossed?.key) {
      const ours = new Set(plan.map((p) => p.spot)), hit = new Set();
      points = [];
      for (const p of plan) {
        for (const q of links) {
          if (ours.has(q.key)) continue;
          const x = arcsCross(p.arc, q.arc);
          if (x) { points.push({ x, q, p }); hit.add(q); }
        }
      }
      blocking = [...hit];
    }
    if (key !== crossed?.key || model !== crossed.model || id !== parts.id) {
      const capture = model.flatMap((s) => s.nitc?.capture ?? []);
      parts.plan(id, plan.map((p) => [p.a, p.b, p.spot]), [...plan.flatMap((p) => [p.a, p.b]), ...capture]);
    }
    parts.seen(observed);
    planData = data; crossed = { model, drawn, key };

    if (key !== selfKey) {
      selfKey = key; selfCache = [];
      for (let i = 0; i < plan.length; i++) {
        for (let k = i + 1; k < plan.length; k++) {
          const x = arcsCross(plan[i].arc, plan[k].arc);
          if (x) selfCache.push({ x, i, k, links: [plan[i], plan[k]].map((p) => [p.a, p.b]) });
        }
      }
    }
    selfPts = selfCache.map((c) => c.x);

    // those a load has not changed are left as they are, a zoom merges others
    const crosses = [map.getZoom(), points.map((h) => h.x).join(' '), selfPts.join(' ')].join(';');
    if (crosses !== crossesDrawn) {
      layer.clearLayers(); crossesDrawn = crosses;
      marks(points.map((h) => h.x), X_LINK);
      marks(selfPts, X_SELF);
    }

    why = [];
    const minLen = observed.lod?.min_link_length_m || 0;
    if (minLen > 0) why.push(`линки короче ${pathText(minLen)} на этом масштабе не загружены`);
    if (observed.truncated?.links) why.push('сервер обрезал ответ: в области слишком много линков');
    const b = observed.bbox;
    if (!b || model.some((s) => s.latLngs.some((v) => v.lat < b.s || v.lat > b.n || v.lng < b.w || v.lng > b.e))) {
      why.push('план выходит за границы загруженного снимка');
    }
    const drawing = sight.planId + ' ' + drawn.map((p) => p.spot).join(' ');
    if (!why.length) whole = drawing; else if (whole === drawing) why = [];
    empty = !plan.length;
    onCounts({ own: selfPts.length, sky: blocking.length, why, empty });

    clearTimeout(warming);
    if (empty) steps.drop();
    else if (!place) { warming = setTimeout(() => { if (on && !place && !still) try { steps.warm(); } catch (error) { trouble(error); } }, WARM_MS); return; }
    show(empty || steps.recount({ here }));
  }
  // The open place as it is now. ready: with the steps of now; else they are being counted, and those of
  // before stay, if there are any
  function show(ready) {
    ({ now } = steps);
    if (!place) return;
    if (ready) {
      const { offer, others } = makeOffer(planData, place === 'sky' ? now : null);
      told = { points, blocking, selfPts, why, offer, others };
      if (focus?.portal && !offer.some((o) => o.key === focus.portal)) focus = null;
      if (focus?.self && !selfPts.some((x) => x[0] === focus.self[0] && x[1] === focus.self[1])) focus = null;
    }
    if (place === 'run') { if (ready) run.update(now, check.status(checked()), steps.input); else run.wait(!!now); }
    if (place === 'params') tell(ready);
    if (ready || !now) {
      if (place === 'ground') showGround();
      if (place === 'sky') { paintRings(); paint(); }
    }
    const lands = ready && landing;
    if (lands) landing();
    // with the map where it is going to be: the end of a zoom draws them too
    if (lands) requestAnimationFrame(() => { if (on && place === 'ground' && !map._animatingZoom) try { paintRings(); } catch (error) { trouble(error); } });
    else if (place === 'ground' && (ready || !now)) paintRings();
    if (!ready) return;
    if (due && now && engine.getSnapshot()) { due = false; look(); } // the map answers: so will the check
    askNames();
  }

  // The steps of the plan, the same for every place: counted again only when the plan,
  // the marks, what is known of the map or of the keys has changed
  const WARM_MS = 300; // the drawing is left alone for so long: its steps are counted for the place that may open next
  let warming = null;
  const aside = createAside({ worker: calcWorker });
  const steps = createNow({ ask: known, aside, settle: (next) => !!place && walked() && run.settle(next), shown: () => { if (on) show(true); }, trouble });
  // portal → how many of its keys are in hand, null: not known
  function inHand(maxAge = STOCK_MS) { const stock = keys.stock(maxAge); return stock && new Map(keys.list().map((k) => [k.id, stock.left(k.id)])); }
  // the same, loaded now if they are not of the last two minutes, for a plan to be made of them alone → {keys} or {why, wait}
  async function hand() {
    if (!keys.stock(KEYS_MS)) await keys.reload();
    const got = inHand(KEYS_MS), wait = keys.wait();
    return got ? { keys: got } : { wait, why: wait > planPause.remaining() ? 'limit' : planPause.why() };
  }
  // what is done of the plan, for its steps and for a new calculation of it
  function facts() {
    const { walk } = run, on = walked();
    return { thrown: [...thrown()], hold: on ? walk.hold : undefined, tasks: on ? walk.tasks : doneTasks(), keys: inHand() };
  }
  function known() {
    const { id = null, route = null } = plans.active() ?? {};
    return questionOf({ ...facts(), id, model, route, faction: me.agent?.faction ?? null, data: planData, nameOf: ends.of, links: arcs.length });
  }

  // «Параметры» show the numbers alone; till the new ones come those of before stay, with fresh: false
  let numbers = null; // {id: of the plan, fresh, now: numbersOf()}
  function tell(ready) {
    const id = plans.active()?.id;
    if (ready) numbers = now && { id, fresh: true, now: numbersOf(now, recipe()) };
    else numbers = numbers?.id === id ? { ...numbers, fresh: false } : null;
    onParams();
  }

  // ---- the check ----
  // where the plan stands: its portals and those to take before
  // now, and the check is of: {now, plan}
  let of = { now: null, plan: null };
  function checked() {
    if (!now) return null;
    if (of.now !== now) of = { now, plan: checkedOf(now) };
    const { open } = run.walk.on ? run.walk.place : {};
    return { ...of.plan, here: place === 'run' && open ? { portals: [open.key], links: new Set(open.ids) } : null };
  }
  const NEAR = 3; // steps
  function checkedOf(now) {
    const own = now.plan.portals, has = new Set(own.map((p) => p.key));
    const capture = now.plan.capture.map((p) => ({ ...p, key: coordKey(p) })).filter((p) => !has.has(p.key));
    // a portal taken down on the way is told of by its links
    const steps = now.steps.filter((s) => !s.done), of = new Set([...has, ...capture.map((p) => p.key)]), todo = new Set(steps.flatMap((s) => [s.portal.key, ...s.todo.map((e) => e.to.key)]));
    parts.order(new Map(steps.flatMap((s, i) => s.links.map((e) => [e.id, i]))));
    return { id: plans.active()?.id, ring: zonePoints(planRecipe()), portals: [...own, ...capture], todo: [...todo].filter((key) => of.has(key)), near: [...new Set(steps.slice(0, NEAR).map((s) => s.portal.key))].filter((key) => of.has(key)) };
  }
  let due = false; // a place that needs the check has opened
  function cardOf(id) {
    const card = cachedPortal(id, PORTAL_MAX_AGE);
    return card?.data.planning ? { ...card.data.planning, at: card.at } : null;
  }
  const cards = createCards({ cached: cachedPortal, get: (id, signal) => getPortal(id, signal, { probe: false }), cooldown: planPause });
  const items = () => (inv && Date.now() - invAt < ITEMS_MS ? inv : null);
  const problems = () => planProblems({ now, data: planData, level: me.agent?.level, card: cardOf, stock: keys.stock(STOCK_MS), items: inv, self: selfPts.length, near: check.status(checked()).near });
  const check = createPlanCheck({
    zone, parts, load: fetchDetail,
    recount: () => { if (needsCheck()) compute(); },
    wants: () => (now ? { keys: now.throws.length > 0, cards: cardsWanted(now, planData), items: !items() && wantsItems(problems()) } : { cards: [] }),
    keys,
    cards: cards.check,
    items: loadItems,
    pause: planPause, agent: () => me.agent, who: me.load, shownAt: () => loadedAt,
    onChange: showCheck,
  });
  // the portals to take down are often far off the map loaded, those of the player's own to flip too
  const ends = createEndNames({
    known: [(p) => names.at(p)?.name, (p) => keys.get(p.id)?.name, (p) => cachedPortal(p.id, Infinity)?.data.name],
    ask: cards.names, pause: planPause,
    onNews() { if (on) compute(); },
  });
  function askNames() {
    if (!place || place === 'params' || !now || document.hidden) { ends.want([]); return; }
    const { state, ready } = check.status(checked());
    if (needsCheck() && state === 'busy' && !ready) return;
    ends.want([...now.hurdles.flatMap((h) => (h.mine && !h.portal ? h.ends : [h.portal])), ...told.offer].filter((p) => p && !p.name));
  }
  const needsCheck = () => place === 'ground' || place === 'run';
  function look(options) { if (needsCheck() && now && !document.hidden) check.look(checked(), options); }
  function showCheck() {
    if (!needsCheck() || !now) return;
    const status = check.status(checked());
    askNames();
    // what it has brought is still being counted, and can't be said to be all there is
    if (steps.waits && status.state !== 'busy') return;
    if (place === 'ground') ground.status(status); else run.status(status);
  }
  // back in sight; the seconds of the limit
  document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); askNames(); });
  let waited = false;
  setInterval(() => {
    if (!needsCheck() || !now || document.hidden) return;
    const { wait } = check.status(checked());
    if (wait || waited) showCheck();
    waited = wait > 0;
  }, 1000);

  // A portal dragged: what the whole recount costs is left for its drop. Only the
  // crosses of its links go along, looked up among the others
  function carry(key, to) {
    if (!on) return;
    if (!still) {
      const own = new Set(arcs.filter((e) => [e.a, e.b].some((p) => coordKey(p) === key))), ours = new Set(arcs.map((e) => e.spot));
      still = { own: [...own], plan: arcs.filter((e) => !own.has(e)), links: mapLinks(planData).filter((q) => !ours.has(q.key)) };
      layer.clearLayers();
      marks(points.filter(({ p }) => !own.has(p)).map((h) => h.x), X_LINK);
      marks(selfCache.filter(({ i, k }) => !own.has(arcs[i]) && !own.has(arcs[k])).map((c) => c.x), X_SELF);
    }
    dragged.clearLayers();
    const at = (p) => (coordKey(p) === key ? to : p);
    const moving = still.own.map(({ a, b }) => greatArc(...[a, b].map(at).map((p) => [p.lat, p.lng])));
    const across = (others) => moving.flatMap((arc) => others.map((q) => arcsCross(arc, q.arc)).filter(Boolean));
    marks(across(still.links), X_LINK, 'draw-x', dragged);
    marks(across(still.plan), X_SELF, 'draw-x', dragged);
  }

  // crosses a few pixels apart (links nearly on top of each other) as one
  function marks(pts, col, cls = 'draw-x', into = layer) {
    const ms = [];
    for (const x of pts) {
      const px = map.latLngToContainerPoint(x);
      const m = ms.find((k) => k.px.distanceTo(px) < MERGE_PX);
      if (m) m.n++; else ms.push({ x, px, n: 1 });
    }
    for (const m of ms) {
      L.marker(m.x, {
        interactive: false, keyboard: false, pane: markerPane,
        icon: L.divIcon({ className: cls, iconSize: [14, 14], html: xicon(col) + (m.n > 1 ? `<b>${m.n}</b>` : '') }),
      }).addTo(into);
    }
  }

  // The portals to take down for the blocking links: those the steps take down
  // (plan-steps.js), and the fewest for what they don't: one's own links (a virus,
  // its price is counted apart), all of them while the agent's faction isn't known.
  // → {offer, others: how many links are left to others}
  function makeOffer(data, now) {
    if (!now) return { offer: [], others: 0 };
    const mine = me.agent?.faction, portals = new Map();
    for (const l of blocking) {
      for (const v of [l.a, l.b]) {
        const k = coordKey(v);
        if (!portals.has(k)) portals.set(k, { key: k, id: v.id, lat: v.lat, lng: v.lng, faction: l.faction, links: 0 });
        portals.get(k).links++;
      }
    }
    const own = (k) => !!mine && portals.get(k).faction === mine;
    const said = new Map(now.hurdles.map((h) => [h.id, h]));
    const ids = new Set(blocking.map((l) => said.get(l.key)?.portal?.key).filter(Boolean));
    const rest = blocking.map((l) => [l.key, [coordKey(l.a), coordKey(l.b)]]).filter(([id, ends]) => !said.get(id)?.others && !ends.some((k) => ids.has(k)));
    for (const k of coverOf(rest.map(([, ends]) => ends), (k) => (own(k) ? 1 : 0))) ids.add(k);
    const others = blocking.filter((l) => said.get(l.key)?.others && ![l.a, l.b].some((p) => ids.has(coordKey(p)))).length;
    const offer = [...ids].map((k) => ({ ...portals.get(k), name: data.names.get(k) || ends.of(portals.get(k)), own: own(k) }))
      .sort((x, y) => y.links - x.links);
    return { offer, others };
  }

  // the portal's card: by itself where it stands beside the panel, else by the
  // button in the row (it takes the panel's place while it is open)
  const card = (p) => bus.emit('openPortal', { portal: { id: p.id, name: p.name, lat: p.lat, lng: p.lng, faction: p.faction } });
  const cardBeside = (p) => { if (p.id && dock.cardFits) card(p); };

  const planRecipe = recipeReader(plans.active);

  // ---- the ground ----
  const ground = createGround({ map, dock, plans, ov, pane: markerPane, goTo, card, cardBeside,
    onCheck: () => look({ hand: true }),
    onKeys: () => { keys.reload(); showGround(); },
    onReset: resetDone, price: steps.price, foresee: steps.foresee, trouble,
  });
  function showGround() {
    if (place !== 'ground') return;
    if (now) {
      const done = new Set(thrown()), { links } = now.plan;
      ground.update({ input: steps.input, now, problems: problems(), status: check.status(checked()), items: inv, keysState: keys.state, stock: keys.stock(STOCK_MS), level: me.agent?.level || 0,
        progress: [links.filter((e) => done.has(e.id)).length, links.length], draw: paintRings });
    }
    paint();
  }

  // what the ground's marks show; a zoom draws them at once (zoomend) and
  // the map load that follows finds them as they are, not drawing them twice
  let ringsDrawn = null, signsDrawn = null;
  function paintRings() {
    if (place === 'ground') {
      const zones = zonesOf(planRecipe());
      const key = [JSON.stringify(zones), now ? ground.drawn() : ''].join(';'), sign = now ? [map.getZoom(), ground.signature()].join(';') : null;
      if (sign !== signsDrawn) { signsDrawn = sign; if (now) ground.sign(signs); else signs.clearLayers(); }
      if (key === ringsDrawn) return;
      rings.clearLayers(); ringsDrawn = key;
      zoneOutlines(zones, ov, rings, 'dx-area-outline');
      if (now) ground.draw(rings);
      return;
    }
    rings.clearLayers(); signs.clearLayers(); ringsDrawn = signsDrawn = null;
    const fp = focus?.portal, { points, offer } = told;

    // the focused portal's links first, under its ring and enlarged crosses
    if (fp) {
      const mine = points.filter((h) => coordKey(h.q.a) === fp || coordKey(h.q.b) === fp);
      for (const q of new Set(mine.map((h) => h.q))) {
        traceLine([q.a, q.b], rings, { ov });
      }
      marks(mine.map((h) => h.x), X_LINK, 'draw-x draw-x--focus', rings);
    }
    for (const p of offer) {
      const f = p.key === fp;
      L.circleMarker([p.lat, p.lng], {
        radius: f ? 16 : 13, color: p.own ? RING_FLIP : RING_KILL, weight: f ? 4 : 3,
        opacity: focus && !f ? 0.35 : 1, fill: false, interactive: false, className: f ? 'dx-pulse' : '', ...ov,
      }).addTo(rings);
    }
    if (focus?.self) {
      L.circleMarker(focus.self, {
        radius: 16, color: X_SELF, weight: 4, fill: false, interactive: false, className: 'dx-pulse', ...ov,
      }).addTo(rings);
    }
  }

  // ---- the panel ----
  const panel = document.createElement('div');
  panel.className = 'dx-panel';
  panel.innerHTML = '<div class="dx-body"></div>';
  panel.append(ground.el);
  dock.add('sky', { el: panel, title: 'Небо' });
  dock.add('ground', { el: panel, title: 'Земля' });
  const body = panel.querySelector('.dx-body');
  // the zones and the base, else the portals
  const placeOf = (steps) => { const points = zonePoints(planRecipe()); return points.length ? points : steps?.plan.portals ?? []; };
  const panelOpen = () => place === 'sky' || place === 'ground';

  // points into the free part, at this zoom if they fit (a zoom-in would load
  // other links), zoomed out just enough if they don't
  const bringIn = (pts) => dock.fit(pts, { maxZoom: map.getZoom() });

  // the panel's text as last written: a recount that changes nothing (most
  // map loads) leaves the list alone, with no rebuild and no relayout
  let shownHtml = null;
  function fill(html) {
    if (html !== shownHtml) { body.innerHTML = html; shownHtml = html; }
  }

  function paint() {
    ground.el.hidden = place !== 'ground' || empty || broken || !now;
    body.hidden = !ground.el.hidden;
    if (broken) { fill(brokenHtml()); return; }
    if (empty) { fill(emptyHtml()); return; }
    if (!now) { fill(waitHtml()); return; }
    if (place === 'ground') return;
    const { blocking, selfPts, why, offer, others } = told, n = blocking.length;
    const parts = [];

    // a fresh look after the ground has thrown links: the map loads now,
    // not at its next periodic refresh
    const age = loadedAt ? Math.round((Date.now() - loadedAt) / 1000) : null;
    parts.push(`<div class="dx-refresh"><button type="button" class="ui-btn dx-reload"${reloading ? ' disabled' : ''}>${reloading ? 'Обновляется…' : '↻ Обновить карту'}</button>` +
      `<span class="dx-age${refused ? ' bad' : ''}"${refused ? ' role="status"' : ''}>${refused ? (refused === true ? 'Карта не обновилась' : pauseHtml(refused)) : age == null ? '' : age < 5 ? 'данные свежие' : `данные ${fmtAge(age)} назад`}</span></div>`);
    if (!n && !selfPts.length) {
      parts.push('<div class="dx-sum dx-sum-ok">План не пересекает ни загруженные линки, ни сам себя.</div>');
    }
    if (selfPts.length) {
      parts.push(`<div class="dx-h">${xicon(X_SELF)}План пересекает сам себя</div>`);
      parts.push(`<div class="dx-note">Рёбра плана пересекаются ${plural(selfPts.length, 'раз', 'раза', 'раз')}: из двух пересекающихся линков построить можно только один — план нужно изменить.</div>`);
      selfPts.slice(0, SELF_ROWS).forEach((x, i) => parts.push(
        `<div class="lm-item${focus?.self && x[0] === focus.self[0] && x[1] === focus.self[1] ? ' on' : ''}"><button type="button" class="lm-row" data-x="${i}"><span class="lm-name">Пересечение ${i + 1}</span>` +
        `<span class="lm-meta">${focus?.self && x[0] === focus.self[0] && x[1] === focus.self[1] ? UNFOCUS : 'показать на карте'}</span></button></div>`));
      if (selfPts.length > SELF_ROWS) parts.push(`<div class="dx-note">…и ещё ${selfPts.length - SELF_ROWS}</div>`);
    }
    if (n) {
      const kill = offer.filter((p) => !p.own), flip = offer.filter((p) => p.own);
      const todo = [kill.length && `снести ${nPortals(kill.length)}`, flip.length && `перекрасить ${nPortals(flip.length)}`].filter(Boolean).join(' и ');
      if (selfPts.length) parts.push('<div class="dx-h">Мешающие линки</div>');
      parts.push(`<div class="dx-sum">План пересекают ${nLinks(n)} (${factionSplit(blocking)}). ${todo ? `Чтобы их убрать, достаточно ${todo}.` : ''}${others ? ` Снесут другие, как вы выбрали: ${nLinks(others)}.` : ''}</div>`);
      if (kill.length) {

        // without the agent's faction own portals can't be told apart
        parts.push(`<div class="dx-h"><i style="border-color:${RING_KILL}"></i>${me.agent ? 'Снести' : 'Снести или перекрасить'}</div>`);
        kill.forEach((p) => parts.push(row(p)));
      }
      if (flip.length) {
        parts.push(`<div class="dx-h"><i style="border-color:${RING_FLIP}"></i>Перекрасить вирусом</div>`);
        parts.push(`<div class="dx-price">${esc(price(flip.length))}</div>`);
        flip.forEach((p) => parts.push(row(p)));
      }
      if (offer.some((p) => !p.name)) parts.push('<div class="dx-note">Названия части порталов ещё не загружены. Нажмите на строку, чтобы увидеть портал на карте.</div>');
    }
    parts.push('<div class="dx-h">Полнота проверки</div>');
    parts.push(why.length
      ? `<ul class="dx-why">${why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul><div class="dx-note">Приблизьте карту к плану, чтобы проверить точнее.</div>`
      : '<div class="dx-note">Загружены все линки области, план целиком на экране.</div>');
    fill(parts.join(''));
  }
  const factionSplit = (blocking) => {
    const cnt = {};
    for (const l of blocking) cnt[l.faction] = (cnt[l.faction] || 0) + 1;
    return Object.entries(cnt).map(([f, c]) => `<span style="color:${FACTION[f]?.color || FACTION.neu.color}">${esc(FACTION[f]?.name || f)} ${c}</span>`).join(' · ');
  };
  function row(p) {
    const title = nameOf(p);
    return `<div class="lm-item${p.key === focus?.portal ? ' on' : ''}"><button type="button" class="lm-row" data-k="${esc(p.key)}">` +
      `<span class="lm-name"><b class="dx-dot" style="background:${FACTION[p.faction]?.color || FACTION.neu.color}"></b>${esc(title)}</span>` +
      `<span class="lm-meta">снимает ${nLinks(p.links)}${p.key === focus?.portal ? ' · ' + UNFOCUS : ''}</span></button></div>`;
  }
  function price(need) {
    const v = VIRUS[me.agent?.faction];
    if (!v) return `Нужно вирусов: ${need}`;
    const have = invState === 'ready' ? (inv?.get(v.kind) || 0) : null;
    const tail = invState === 'ready' ? `в инвентаре ${have}${have < need ? ' — не хватает' : ''}`
      : invState === 'loading' ? 'инвентарь загружается…' : 'инвентарь не загрузился';
    return `Нужно ${virusName(me.agent.faction)} ×${need}, ${tail}`;
  }
  // the items by kind: for the prices in viruses, the mods the ground speaks of
  async function loadItems(signal) {
    const { items: list = [] } = (await getInventory(signal)) || {}, next = new Map();
    for (const it of list) next.set(it.kind, (next.get(it.kind) || 0) + (Number(it.quantity) || 0));
    inv = next; invAt = Date.now(); invState = 'ready';
  }
  // for the linking: how many viruses there are; without room for the request, not known
  async function askItems() { if (planPause.canStart()) try { await loadItems(); } catch (error) { planPause.note(error); } }
  async function loadInv() {
    if (invState === 'loading') return;
    invState = 'loading';
    try { await loadItems(); } catch { invState = 'error'; }
    if (place === 'sky') paint();
  }

  // a row: its spot into the free part of the map; a portal's card opens too
  // where it stands beside the panel. The row in focus, pressed again, lets go of it.
  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-broken="again"]')) { compute({ here: true }); return; }
    if (e.target.closest('.plan-empty button')) { goTo('draw'); return; }
    if (e.target.closest('.dx-reload')) {
      reloading = true; refused = null; paint();
      engine.load();
      setTimeout(() => { if (reloading) { reloading = false; refused = true; if (place === 'sky') paint(); } }, 15000);
      return;
    }
    const r = e.target.closest('.lm-row');
    if (!r) return;
    if (r.parentElement.classList.contains('on')) { focus = null; paintRings(); paint(); return; }
    if (r.dataset.x != null) {
      const x = told.selfPts[+r.dataset.x];
      if (!x) return;
      focus = { self: x }; paintRings(); paint();
      bringIn([x]);
      return;
    }
    const p = told.offer.find((q) => q.key === r.dataset.k);
    if (!p) return;
    focus = { portal: p.key }; paintRings(); paint();
    bringIn([[p.lat, p.lng]]);
    cardBeside(p);
  });

  // several edits in one go: recount once per frame
  let raf = 0, edited = false;
  function update(m) {
    model = m; edited = true;
    soon();
  }
  function soon() {
    if (!on || raf) return;
    raf = requestAnimationFrame(() => {
      // the numbers of «Параметры» may come later than the drawing
      const here = edited && place !== 'params';
      raf = 0; edited = false;
      if (on) compute({ here });
    });
  }
  // what is known of the map goes on with the plan hidden too
  bus.on('mapFailed', () => {
    if (!reloading) return;
    reloading = false; refused = planPause.canStart() ? true : pauseUntil({ why: planPause.why(), wait: planPause.remaining() });
    if (place === 'sky') paint();
  });
  setInterval(() => { if (place === 'sky' && refused) tickPauses(body); }, 1000);
  bus.on('mapData', (data) => { loadedAt = Date.now(); reloading = false; refused = null; sight.take(data); check.seen(data); if (on) compute(); });
  bus.on('commEvents', (events) => { if (sight.hear(events) && on) soon(); });

  // the age line keeps up while the sky is open
  setInterval(() => { if (place === 'sky' && !reloading) paint(); }, 15000);
  bus.on('modsLearned', () => { if (on) compute(); });
  bus.on('keysChanged', () => { if (needsCheck() || place === 'params') compute(); });
  bus.on('agentLoaded', () => { if (on) { due ||= needsCheck(); compute(); } });
  // links got their marks, or lost them: the order of the steps goes by it
  bus.on('linkRunProgress', () => { if (place && place !== 'sky') compute(); });
  bus.on('linkRunReset', () => { if (place === 'ground') compute({ here: true }); });

  // arrows show on links long enough on screen: a zoom changes which (a turn
  // only turns them, arrowPins)
  map.on('zoomend', () => { if (on && place === 'ground') paintRings(); });

  function leave() {
    if (place === 'run') run.park();
    if (place === 'ground') ground.leave();
    place = null; focus = landing = now = numbers = null; told = NONE;
    steps.clear();
    ends.want([]);
    rings.clearLayers(); signs.clearLayers(); ringsDrawn = signsDrawn = null;
  }

  return {
    // the plan on screen, with its crosses, and off it
    show() { on = true; aside.wake(); layer.addTo(map); dragged.addTo(map); signs.addTo(map); rings.addTo(map); compute(); },
    hide() {
      on = false; leave(); check.stop(); clearTimeout(warming); steps.drop(); aside.stop();
      layer.clearLayers(); dragged.clearLayers(); still = crossesDrawn = null; map.removeLayer(layer); map.removeLayer(dragged); map.removeLayer(rings); map.removeLayer(signs);
    },
    // A place opens (null: none of ours). tap: by the player's hand, only then may
    // the map move
    open(next, { tap = false } = {}) {
      if (next === place) return;
      leave();
      place = next;
      if (needsCheck()) due = true; else check.stop();
      if (!place) return;
      const entered = place === 'run' ? run.enter(model, tap) : null, where = () => map.getCenter().toString() + map.getZoom(), was = where();
      // once the steps are there; a map the player has moved meanwhile stays
      landing = () => {
        landing = null;
        const moved = where() !== was;
        entered?.(moved);
        if (empty || !panelOpen()) return;
        // a virus count only matters with own portals to flip; asked once per opening
        if (place === 'sky' && told.offer.some((p) => p.own)) loadInv();
        if (tap && !moved) bringIn(place === 'ground' ? placeOf(now) : [...told.offer, ...told.selfPts]);
      };
      compute();
      body.scrollTop = 0; ground.top();
    },
    // crossings of the plan with itself: [{x, links}]
    get own() { return selfCache; },
    // the steps of the open place, null: none, or not to be worked out
    get now() { return now; },
    // the numbers of «Параметры», {fresh, now: numbersOf()}, null: none yet
    get numbers() { return numbers?.id === plans.active()?.id ? numbers : null; },
    facts, hand, zone, links: snapshots.links,
    update, carry,
    // where the linking of the plan is, and back there
    walk: { place: () => (walked() ? { id: run.walk.planId, at: run.walk.place } : null), back: ({ id, at }) => { if (walked() && run.walk.planId === id) run.walk.reopen(at); } },
    fail: run.fail,
  };
}
