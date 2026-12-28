// What the places of the plan share: one recount of it against the map, its steps (plan-steps.js), the check
// (plan-check.js) and the questions about what is in the way (sky-ask.js), for the sky (sky-panel.js), the ground
// (plan-ground.js), the linking (draw-linkrun.js) and the numbers of «Параметры».
//
// Where the plan crosses links already on the map there is a red cross at every place: a planned
// link over an existing one can't be thrown. Every loaded link counts, whatever the layer filters hide:
// a link blocks a plan whoever's it is. Field edges are links too (the links array may not
// carry them). A plan edge from the same portal as a link never crosses it.
//
// The plan is checked against itself too: of two plan edges that cross, only
// one can be thrown, so the plan has to change. A link standing where a plan
// edge is (that part of the plan already built) is the plan's own, not a
// blocking link. Such crossings get a yellow cross and count at the drawing.
//
// What is known of the map is kept from one load to the next (plan-sight.js), and which part of the plan's place has
// been seen with all its links (sky-zone.js): till that is all of it the sky counts with a "?".
//
// The crosses are drawn at once; the steps, when the news is not the player's own, are counted
// in the worker (plan-now.js, plan-aside.js), and what is said of the crosses waits for them.
import L from 'leaflet';
import { planPause } from '../api/budget.js';
import { bus } from '../state/bus.js';
import { me } from '../state/me.js';
import { cachedPortal, getInventory, getPortal } from '../api/intel.js';
import { coordKey } from '../game/link-rules.js';
import { createCards, PORTAL_KNOWN } from './preflight-check.js';
import { keys } from '../state/keys.js';
import { createRun, doneLinks, doneTasks, resetDone } from './draw-linkrun.js';
import { brokenHtml, emptyHtml, waitHtml } from './run-html.js';
import { plans } from './plans.js';
import { recipeReader, seenIn, zonePoints, zonesOf } from './plan-recipe.js';
import { createAreaSnapshotLoader } from './area-snapshot.js';
import { calcWorker, FRESH_MS } from './plan-calc.js';
import { createAside } from './plan-aside.js';
import { createNow } from './plan-now.js';
import { planText, questionOf } from './plan-question.js';
import { numbersOf } from './plan-figures.js';
import { createSight } from './plan-sight.js';
import { createGround } from './plan-ground.js';
import { createPlanCheck, MOST, STOCK_MS } from './plan-check.js';
import { createSkyZone } from './sky-zone.js';
import { createSky } from './sky-panel.js';
import { createLive } from './sky-live.js';
import { lostOf } from './sky-words.js';
import { createAsk, SKY_KEY } from './sky-ask.js';
import { createCrosses, linkCrossings, planArcs, selfCrossings } from './plan-crosses.js';
import { cardsWanted, planProblems, wantsItems } from './plan-problems.js';
import { openRoute } from './plan-route.js';
import { createEndNames } from './end-names.js';
import { zoneOutlines } from './plan-trace.js';
import { pauseUntil } from './pause-line.js';
import { mapLinks } from './plan-steps.js';

const ITEMS_MS = 60_000; // the items count that long
const KNOWN_MS = 600_000; // so long what is known of the map is told of as of now
const TOLD = 6000; // so many names are kept: two full answers of the map

// names: portal-names.js; ov: {pane, renderer}; dock (plan-dock.js) stands the panel; goTo(place): the player
// is sent to another place;
// onLive(state): the watching is 'on', 'held' in a pause or off, null; gesture(): something is dragged or half drawn; goSky(): «Небо» opens and the map stays; recipe(): the parameters of the plan; onParams(): the numbers or the marks are others now, while «Параметры» are open;
// onNames(portals): a load has told of these, wherever the map is;
// onCounts({own, links, fields, open, lost, unchecked, partly, asOf, empty}): after a recount, own: crossings of the plan with itself; links and fields in
// the way; open: how many wait for an answer, null: not counted yet; lost: see lostOf() of sky-words.js; unchecked: not all of the plan's place has been seen, or, with asOf,
// only then; of a large plan that of the nearest steps will do, partly: some of its links haven't been, even so
export function createCrossCheck({ container, map, engine, names, ov, markerPane, dock, goTo, recipe, onParams, onCounts, onLive, onNames = () => {}, gesture = () => false, goSky = () => goTo('sky') }) {
  const crosses = createCrosses({ map, pane: markerPane });
  const rings = L.layerGroup(), signs = L.layerGroup(); // signs: the arrows and the numbers at the ground
  let on = false, model = [], empty = true;
  let points = [], blocking = 0; // the crossings with links of the map, how many links
  let inv = null, invState = 'idle', invAt = 0, invAsked = false; // inv: kind → how many; asked for once in an opening

  // the open place: 'sky', 'ground' or 'run', 'params' for the numbers of «Параметры», null at any other
  let place = null, now = null; // now: the steps, planSteps()
  let broken = false;           // the steps could not be worked out
  let landing = null;           // what is to be done once the place that has opened has its steps
  let loadedAt = 0, reloading = false, refused = null; // refused: why the load asked for has failed, {why, until} or true

  const sight = createSight(), parts = createSkyZone(); // parts: what of the plan's place has been seen
  const ask = createAsk();
  let planData = null, takenAt = 0; // takenAt: the time of the last load of any part of the map
  // resolves once the page is in sight
  const shown = (signal) => (!document.hidden ? Promise.resolve() : new Promise((done) => {
    const on = () => { if (document.hidden && !signal?.aborted) return; document.removeEventListener('visibilitychange', on); signal?.removeEventListener('abort', on); done(); };
    document.addEventListener('visibilitychange', on); signal?.addEventListener('abort', on);
  }));
  // the names the map and COMM have told lately: a link in the way is told of by them wherever the map is
  const named = new Map(); // portal → its name
  const learn = (portals) => { for (const p of portals) if (p.id && p.name) { named.delete(p.id); named.set(p.id, p.name); if (named.size > TOLD) named.delete(named.keys().next().value); } };
  const take = (data, around) => { learn(data?.portals ?? []); onNames(data?.portals ?? []); sight.take(data, around); takenAt = Math.max(takenAt, data?.observedAt ?? 0); };
  // the area around the plan, read whole; each answer is of use, even when the rest fails
  async function fetchDetail(bbox, zoom, signal) {
    const data = await engine.loadDetail(bbox, zoom, signal);
    if (data) { take(data); run.see(data); check.seen(data); live.watch.seen(data); }
    return data;
  }
  const snapshots = createAreaSnapshotLoader({ readViewport: () => engine.getSnapshot(), fetchDetail, cooldown: planPause });
  // area(): for a plan only being made, it isn't of the open one
  const area = (points, options) => snapshots.load(points, { maxAge: FRESH_MS, ...options });
  // what a calculation of the plan has loaded is of use to the check for as long
  async function zone(points, options) {
    const got = await area(points, options);
    // the numbers of the plan are by what is known now, a calculation's comparison goes beside them
    if (got.data) { take(got.data, true); if (place === 'params') soon(); }
    return got;
  }
  const AROUND = 0.002; // °, one point has no area to load
  const around = (points) => snapshots.load(points.flatMap(({ lat, lng }) => [-AROUND, AROUND].map((d) => ({ lat: lat + d, lng: lng + d }))), { refresh: true });
  const run = createRun({ map, engine, ov, markerPane, dock, goTo, zone, around,
    items: () => items(), askItems,
    onStep: () => look({ step: true }),
    onCheck: () => look({ hand: true }),
    recount: () => compute({ here: true }), news: () => compute(), keep, trouble, price: (...what) => steps.price(...what), seen: () => parts.links(),
  });

  // The watching: it works at every place, so with it on the marks and the questions are kept up at every one
  const live = createLive({ parts, sight, ask, askNames: () => askNames(), dock, container, onLive, goSky, gesture, place: () => place, shown: () => on, empty: () => empty,
    load: async (...what) => { const data = await fetchDetail(...what); soon(); return data; }, checking: () => check.busy,
    steps: () => steps.now, open: () => (walked() ? run.walk.place?.open?.key : null), hands: () => (walked() ? run.walk.tasks : new Map()), lines: () => crossed?.drawn ?? [],
    point: (what) => sky.point(what), compute: () => soon(), resumed() { due = true; soon(); }, repaint: (line) => { if (place === 'sky') if (line) sky.line(); else { showCheck(); sky.paint(); } },
  });

  // the plan's own crossings depend on its edges alone, not on the map: kept
  // until an edge changes
  let selfKey = null, selfCache = []; // see selfCrossings()
  let arcs = [];                      // the plan's edges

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
    broken = true; now = null; steps.drop(); numbers = null;
    if (place === 'run') run.broken();
    else if (place === 'params') onParams();
    else if (place) { paintRings(); paint(); }
  }
  let crossed = null; // crossed: {model, data, plan}: what the crosses were looked for in
  function recount(here) {
    const observed = engine.getData(), id = plans.active()?.id ?? null;
    if (id !== sight.planId && checksItself()) due = true;
    live.follow();
    sight.watch(id, model);
    take(observed);
    // What is thrown sets the order of the steps, so the map is read for it first
    if (place || live.on) { run.follow(id, model); run.see(observed); run.weigh(sight); }
    const data = sight.world();
    crosses.drop();
    const drawn = model === crossed?.model ? crossed.drawn : planArcs(model), links = mapLinks(data);
    const plan = arcs = planned(drawn, links), key = plan.map((p) => p.spot).join(' '); // a link left out crosses nothing

    if (data !== planData || key !== crossed?.key) { points = linkCrossings(plan, links); blocking = new Set(points.map((h) => h.q)).size; }
    if (key !== crossed?.key || model !== crossed.model || id !== parts.id) {
      const capture = model.flatMap((s) => s.nitc?.capture ?? []), was = parts.version;
      parts.plan(id, plan.map((p) => [p.a, p.b, p.spot]), [...plan.flatMap((p) => [p.a, p.b]), ...capture]);
      // drawn anew under the open place, in another tab too: what is new in it is to be looked at
      if (parts.version !== was && checksItself()) due = true;
    }
    parts.seen(observed);
    planData = data; crossed = { model, drawn, key };

    if (key !== selfKey) { selfKey = key; selfCache = selfCrossings(plan); }
    crosses.draw(points, selfCache);
    empty = !plan.length;
    if (counted.id !== id) counted = { id, links: 0, fields: 0, open: null, lost: null, near: null };
    count();

    clearTimeout(warming);
    if (empty) steps.drop();
    else if (!place) { warming = setTimeout(() => { if (on && !place && !crosses.carried) try { if (!steps.warm()) show(steps.recount()); } catch (error) { trouble(error); } }, WARM_MS); return; }
    show(empty || steps.recount({ here }));
  }
  // The open place as it is now. ready: with the steps of now; else they are being counted, and those of
  // before stay, if there are any
  function show(ready) {
    if (ready && steps.now) weigh();
    if (!place) return;
    ({ now } = steps);
    if (place === 'run') { if (ready) run.update(now, check.status(checked()), steps.input); else run.wait(!!now); }
    if (place === 'params') tell(ready);
    if (ready || !now) {
      if (place === 'ground') showGround();
      if (place === 'sky') { showSky(); paintRings(); if (now) needItems(); }
    }
    const lands = ready && landing;
    if (lands) landing();
    // with the map where it is going to be: the end of a zoom draws them too
    if (lands) requestAnimationFrame(() => { if (on && place === 'ground' && !map._animatingZoom) try { paintRings(); } catch (error) { trouble(error); } });
    else if (place === 'ground' && (ready || !now)) paintRings();
    if (!ready) return;
    // the map answers: so will the check, once the place has been seen
    if (due && basis() && engine.getSnapshot()) { due = false; setTimeout(() => { look(); askNames(); }); } else askNames();
  }

  // ---- what waits for the player ----
  let counted = { id: null, links: 0, fields: 0, open: null, lost: null, near: null }; // of the last steps; near: the links of the nearest ones
  const askedOf = ({ now, input }) => { const p = plans.active(), id = p?.id ?? null; return { id, now, plan: planText(id, input.shapes, input.route), data: input.data, at: takenAt, seen: seenIn(p?.area) }; };
  // The questions by these steps → whether what the player keeps is other than the steps were counted with
  function weighs(now, input) {
    const what = askedOf({ now, input });
    ask.update({ ...what, whole: parts.links() });
    return ask.kept(what.id).join() !== input.kept.join();
  }
  // by the steps on screen
  function weigh() {
    weighs(steps.now, steps.input);
    const what = askedOf(steps);
    live.update(what);
    answer(what.id, steps.now);
  }
  // An answer is kept on the device: the steps on screen stay and know it at once, the advice goes by it, and comes with new ones
  function answered() {
    if (!steps.now) return;
    const id = plans.active()?.id ?? null;
    for (const h of steps.now.hurdles) if (ask.isKept(h)) h.kept = true; else delete h.kept;
    answer(id, steps.now);
    if (ask.kept(id).join() !== steps.input.kept.join()) compute();
  }
  function answer(id, now) {
    const fields = now.hurdles.filter((h) => h.field).length;
    counted = { id, links: now.hurdles.length - fields, fields, open: ask.count(now) + live.news.count, lost: lostOf(now, ask.isKept), near: new Set(now.steps.filter((s) => !s.done).slice(0, NEAR).flatMap((s) => s.links.map((e) => e.id))) };
    count(true);
  }
  // «Оставить» at «Земля» and in the linking. alone: no edit of the plan comes after it
  function keep(hurdles, alone) {
    ask.accept(hurdles, Date.now(), { leave: true });
    if (alone) answered();
  }
  // as of when all the links along these lines (null: all) are known, if that is too long ago or a request for the map has failed since;
  // 0: it isn't, or they are not all known. While the plan is watched COMM keeps up what the map has shown
  function asOf(ids = null) {
    const all = parts.asOf(ids), last = check.lookedAt(parts.id), at = all && last && parts.links(last.from, ids) ? Math.max(all, last.at) : all; // a check in parts takes minutes
    const known = at && live.knownAt(at);
    return known && known < Math.max(Date.now() - KNOWN_MS, check.failedAt(parts.id)) ? known : 0;
  }
  // of a plan too large to be looked at in one go only the nearest steps have to be
  const wanted = () => (parts.first > MOST ? counted.near : null);
  let told = null; // what was said of it last: {fresh, unchecked, partly, asOf}
  function seenNow() {
    const ids = wanted(), old = empty ? 0 : asOf(ids);
    return { unchecked: !empty && (!!old || live.missed || !parts.links(1, ids)), partly: !empty && (live.missed || !parts.links()), asOf: old };
  }
  // fresh: by the steps of now, else the links in the way are those the crosses are of
  function count(fresh = false) {
    told = { fresh, ...seenNow() };
    onCounts({ own: selfCache.length, links: fresh ? counted.links : blocking, fields: empty ? 0 : counted.fields, open: empty ? 0 : counted.open, lost: empty ? null : counted.lost, unchecked: told.unchecked, partly: told.partly, asOf: told.asOf, empty });
  }
  // the map has shown more, a request has failed, or what is known has got old → whether there is anything new to say
  function retell() {
    if (!on || !told) return false;
    const next = seenNow();
    if (next.unchecked === told.unchecked && next.partly === told.partly && next.asOf === told.asOf) return false;
    count(told.fresh);
    return true;
  }
  setInterval(() => { if (!document.hidden && retell()) showCheck(); }, 1000);
  // the questions are others, the steps are not
  function asked() {
    if (steps.now) answer(plans.active()?.id ?? null, steps.now);
    if (place === 'sky') showSky();
  }

  // The steps of the plan, the same for every place: counted again only when the plan,
  // the marks, what is known of the map or of the keys has changed
  const WARM_MS = 300; // the drawing is left alone for so long: its steps are counted for the place that may open next
  let warming = null;
  const aside = createAside({ worker: calcWorker });
  const steps = createNow({ ask: known, aside, settle: (next, input) => (!!place || live.on) && ((walked() && run.settle(next)) || weighs(next, input)), shown: () => { if (on) show(true); }, trouble });
  // portal → how many of its keys are in hand, null: not known
  function inHand() { const stock = keys.stock(STOCK_MS); return stock && new Map(keys.list().map((k) => [k.id, stock.left(k.id)])); }
  // what is done of the plan, for its steps and for a new calculation of it
  function facts() {
    const { walk } = run, on = walked();
    return { thrown: [...thrown()], hold: on ? walk.hold : undefined, tasks: on ? walk.tasks : doneTasks(), keys: inHand() };
  }
  function known() {
    const { id = null, route = null } = plans.active() ?? {};
    return questionOf({ ...facts(), id, model, route, faction: me.agent?.faction ?? null, data: planData, nameOf: ends.of, kept: ask.kept(id), spare: planRecipe()?.out.map(coordKey), links: arcs.length });
  }

  // «Параметры» show the numbers alone; till the new ones come those of before stay, with fresh: false
  let numbers = null; // {id: of the plan, fresh, now: numbersOf()}
  function sofar() {
    const { thrown, tasks, hold } = facts();
    return { shapes: model, route: plans.active()?.route, begun: !!(thrown.length || tasks.size || hold?.size), whole: (key) => (planData?.whole?.(key) ?? 0) > 0 };
  }
  function tell(ready) {
    const id = plans.active()?.id;
    if (ready) numbers = now && { id, fresh: true, now: numbersOf(now, recipe(), sofar()) };
    else numbers = numbers?.id === id ? { ...numbers, fresh: false } : null;
    onParams();
  }

  // ---- the check ----
  // where the plan stands: its portals and those to take before
  // now, and the check is of: {now, plan}
  let of = { now: null, plan: null };
  const basis = () => (place ? now : live.on ? steps.now : null);
  function checked() {
    const now = basis();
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
    const card = cachedPortal(id, PORTAL_KNOWN);
    return card?.data.planning ? { ...card.data.planning, at: card.at } : null;
  }
  const cards = createCards({ cached: cachedPortal, get: async (id, signal) => { await shown(signal); return getPortal(id, signal, { probe: false }); }, cooldown: planPause });
  const items = () => (inv && Date.now() - invAt < ITEMS_MS ? inv : null);
  const problems = () => planProblems({ now, data: planData, level: me.agent?.level, card: cardOf, stock: keys.stock(STOCK_MS), items: inv, self: selfCache.length, near: check.status(checked()).near });
  const check = createPlanCheck({
    zone, parts, load: fetchDetail,
    recount: () => { if (needsCheck() || live.on) compute(); },
    wants: () => (now ? { keys: now.throws.length > 0, cards: cardsWanted(now, planData), items: !items() && wantsItems(problems()) } : { cards: [] }),
    keys,
    cards: cards.check,
    items: loadItems,
    pause: planPause, agent: () => me.agent, who: me.load, shownAt: () => loadedAt, shown,
    onChange() { retell(); showCheck(); },
  });
  // the portals to take down are often far off the map loaded, those of the player's own to flip too
  const ends = createEndNames({
    known: [(p) => names.at(p)?.name, (p) => named.get(p.id), (p) => keys.get(p.id)?.name, (p) => cachedPortal(p.id, Infinity)?.data.name],
    ask: cards.names, pause: planPause,
    onNews() { if (on) compute(); },
  });
  function askNames() {
    const told = document.hidden ? [] : live.unnamed;
    if (!place || place === 'params' || !now || document.hidden) { ends.want(told); return; }
    const { state, ready } = check.status(checked());
    if (needsCheck() && state === 'busy' && !ready) return;
    // the sky speaks of the links themselves, by both their ends
    const { hurdles } = now, far = place === 'sky' ? hurdles.filter(ask.isOpen).slice(0, NAMED).flatMap((h) => h.ends) : [];
    ends.want([...hurdles.flatMap((h) => (h.mine && !h.portal ? h.ends : [h.portal])), ...far, ...told].filter((p) => p && !p.name));
  }
  const NAMED = 10; // questions
  const needsCheck = () => ['sky', 'ground', 'run'].includes(place);
  // by itself; while the plan is watched «Небо» leaves it to the watching
  const checksItself = () => needsCheck() && !(place === 'sky' && live.on);
  function look(options) { if ((needsCheck() || live.on) && basis() && !document.hidden) check.look(checked(), options); }
  function showCheck() {
    if (!needsCheck() || !now) return;
    const status = check.status(checked());
    askNames();
    // what it has brought is still being counted, and can't be said to be all there is
    if (steps.waits && status.state !== 'busy') return;
    if (place === 'ground') ground.status(status); else if (place === 'sky') sky.status(skyState(status)); else run.status(status);
  }
  // back in sight; the seconds of the limit
  document.addEventListener('visibilitychange', () => { if (!document.hidden && checksItself()) look(); askNames(); });
  let waited = false;
  setInterval(() => {
    if (!needsCheck() || !now || document.hidden) return;
    const { wait } = check.status(checked());
    if (wait || waited) showCheck();
    waited = wait > 0;
  }, 1000);

  // A portal dragged: what the whole recount costs is left for its drop
  function carry(key, to) { if (on) crosses.carry({ arcs, links: () => mapLinks(planData), points, own: selfCache }, key, to); }

  // the portal's card: by itself where it stands beside the panel, else by the
  // button in the row (it takes the panel's place while it is open)
  const card = (p) => bus.emit('openPortal', { portal: { id: p.id, name: p.name, lat: p.lat, lng: p.lng, faction: p.faction } });
  const cardBeside = (p) => { if (p.id && dock.cardFits) card(p); };

  // points into the free part, at this zoom if they fit (a zoom-in would load
  // other links), zoomed out just enough if they don't
  const bringIn = (pts) => dock.fit(pts, { maxZoom: map.getZoom() });

  const planRecipe = recipeReader(plans.active);

  // ---- the ground ----
  const ground = createGround({ map, dock, plans, ov, pane: markerPane, goTo, card, cardBeside,
    // the same as at «Небо» and in the linking: the map on screen is to show what the check tells of
    onCheck: () => { engine.load(); look({ hand: true }); },
    onKeys: () => { keys.reload(); showGround(); },
    onReset: resetDone, price: steps.price, foresee: steps.foresee, keep, trouble,
  });
  function showGround() {
    if (place !== 'ground') return;
    if (now) {
      const done = new Set(thrown()), { links } = now.plan;
      ground.update({ input: steps.input, now, problems: problems(), status: check.status(checked()), items: inv, keysState: keys.state, stock: keys.stock(STOCK_MS), level: me.agent?.level || 0, seen: parts.links(),
        progress: [links.filter((e) => done.has(e.id)).length, links.length], draw: paintRings });
    }
    paint();
  }

  // ---- the sky ----
  const sky = createSky({ dock, plans, ov, marks: crosses.marks, ask, goTo, bringIn, cardBeside,
    onRefresh() {
      reloading = true; refused = null; showCheck();
      live.watch.retry();
      engine.load();
      setTimeout(() => { if (reloading) { reloading = false; refused = true; showCheck(); } }, 15000);
      if (check.status(checked()).state !== 'busy') look({ hand: true });
    },
    onCheck: () => look({ hand: true }),
    onWho: check.who, live,
    // the check that is there is of use if it is of the last two minutes
    onWatch: () => { if (live.on) live.stop(); else if (live.start()) look(); showSky(); },
    onAnswer: answered,
    price: steps.price, foresee: steps.foresee, trouble,
  });
  const skyState = (status) => ({ status, load: { busy: reloading, refused }, items: inv, itemsState: invState, seen: parts.links() && !live.missed, some: parts.some(), asOf: asOf(), known: parts.links() ? live.knownAt(parts.asOf()) : 0 });
  function showSky() {
    if (place !== 'sky') return;
    if (now) sky.update({ input: steps.input, now, ...skyState(check.status(checked())), points, self: selfCache.map((c) => c.x), draw: paintRings });
    paint();
  }

  // what the ground's marks show; a zoom draws them at once (zoomend) and
  // the map load that follows finds them as they are, not drawing them twice
  let ringsDrawn = null, signsDrawn = null;
  function paintRings() {
    if (place === 'ground') {
      const recipe = planRecipe(), zones = zonesOf(recipe);
      const key = [JSON.stringify([zones, recipe?.names]), now ? ground.drawn() : ''].join(';'), sign = now ? [map.getZoom(), ground.signature()].join(';') : null;
      if (sign !== signsDrawn) { signsDrawn = sign; if (now) ground.sign(signs); else signs.clearLayers(); }
      if (key === ringsDrawn) return;
      rings.clearLayers(); ringsDrawn = key;
      zoneOutlines(zones, ov, rings, 'dx-area-outline', recipe?.names);
      if (now) ground.draw(rings);
      return;
    }
    rings.clearLayers(); signs.clearLayers(); ringsDrawn = signsDrawn = null;
    if (place === 'sky' && now) sky.draw(rings);
  }

  // ---- the panel ----
  const panel = document.createElement('div');
  panel.className = 'dx-panel';
  panel.innerHTML = '<div class="dx-body"></div>';
  panel.append(sky.el, ground.el);
  dock.add('sky', { el: panel, title: 'Небо' });
  dock.add('ground', { el: panel, title: 'Земля' });
  const body = panel.querySelector('.dx-body');
  // the zones and the base, else the portals
  const placeOf = (steps) => { const points = zonePoints(planRecipe()); return points.length ? points : steps?.plan.portals ?? []; };
  const panelOpen = () => place === 'sky' || place === 'ground';

  // the panel's text as last written: a recount that changes nothing (most
  // map loads) leaves the list alone, with no rebuild and no relayout
  let shownHtml = null;
  function fill(html) {
    if (html !== shownHtml) { body.innerHTML = html; shownHtml = html; }
  }

  function paint() {
    const shown = !empty && !broken && !!now;
    ground.el.hidden = place !== 'ground' || !shown;
    sky.el.hidden = place !== 'sky' || !shown;
    body.hidden = shown;
    if (!shown) fill(broken ? brokenHtml() : empty ? emptyHtml() : waitHtml());
  }
  // the items by kind: for the prices in viruses, the mods the ground speaks of
  async function loadItems(signal) {
    const { items: list = [] } = (await getInventory(signal)) || {}, next = new Map();
    for (const it of list) next.set(it.kind, (next.get(it.kind) || 0) + (Number(it.quantity) || 0));
    inv = next; invAt = Date.now(); invState = 'ready';
  }
  // for the linking: how many viruses there are; without room for the request, not known
  async function askItems() { if (planPause.canStart()) try { await loadItems(); } catch (error) { planPause.note(error); } }
  // a virus count only matters with portals of one's own to flip
  async function needItems() {
    if (invAsked || items() || !now.hurdles.some((h) => h.mine && !h.others)) return;
    invAsked = true;
    if (!planPause.canStart()) { if (!inv) invState = 'failed'; return; }
    invState = 'busy';
    try { await loadItems(); } catch (error) { planPause.note(error); invState = 'failed'; }
    showCheck();
    if (place === 'sky') showSky();
  }

  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-broken="again"]')) compute({ here: true });
    else if (e.target.closest('.plan-empty button')) goTo('draw');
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
    showCheck();
  });
  setInterval(() => { if (place === 'sky' && refused?.until) showCheck(); }, 1000);
  bus.on('mapData', (data) => { loadedAt = data.observedAt ?? Date.now(); reloading = false; refused = null; take(data); check.seen(data); live.watch.seen(data); if (on) compute(); });
  bus.on('commEvents', (events) => { learn(events.flatMap((e) => e.portals)); const answered = ask.hear(events), known = sight.hear(events); if ((live.hear(events) || known || answered) && on) soon(); });
  // answered in another tab
  addEventListener('storage', (e) => { if ((e.key == null || e.key === SKY_KEY) && ask.sync() && on) { asked(); answered(); } });
  bus.on('planForked', ({ from, to, moved }) => { if (moved) { sight.rename(from, to); parts.rename(from, to); } });
  bus.on('modsLearned', () => { if (on) compute(); });
  bus.on('keysChanged', () => { if (needsCheck() || place === 'params') compute(); });
  bus.on('agentLoaded', () => { if (on) { due ||= needsCheck(); compute(); } });
  // links got their marks, or lost them: the order of the steps goes by it
  bus.on('linkRunProgress', () => { if (on) compute(); });
  bus.on('linkRunReset', () => { if (place === 'ground') compute({ here: true }); });

  // arrows show on links long enough on screen: a zoom changes which (a turn
  // only turns them, arrowPins)
  map.on('zoomend', () => { if (on && place === 'ground') paintRings(); });

  function leave() {
    if (place === 'run') run.park();
    if (place === 'ground') ground.leave();
    if (place === 'sky') sky.leave();
    place = null; landing = now = numbers = null; invAsked = false;
    steps.clear();
    ends.want([]);
    rings.clearLayers(); signs.clearLayers(); ringsDrawn = signsDrawn = null;
  }

  return {
    // the plan on screen, with its crosses, and off it
    show() { on = true; aside.wake(); crosses.show(); signs.addTo(map); rings.addTo(map); compute(); live.turn(true); },
    hide() {
      on = false; leave(); check.stop(); clearTimeout(warming); steps.drop(); aside.stop();
      crosses.hide(); map.removeLayer(rings); map.removeLayer(signs);
      live.turn(false);
    },
    // A place opens (null: none of ours). tap: by the player's hand, only then may
    // the map move
    open(next, { tap = false } = {}) {
      if (next === place) return;
      leave();
      place = next;
      if (checksItself()) due = true; else if (!live.on) check.stop();
      if (!place) return;
      const entered = place === 'run' ? run.enter(model, tap) : null, where = () => map.getCenter().toString() + map.getZoom(), was = where();
      // once the steps are there; a map the player has moved meanwhile stays
      landing = () => {
        landing = null;
        const moved = where() !== was;
        entered?.(moved);
        if (empty || !panelOpen()) return;
        if (tap && !moved) bringIn(place === 'ground' ? placeOf(now) : [...sky.targets().map(({ p }) => p), ...selfCache.map((c) => c.x)]);
      };
      if (place === 'sky') { sky.enter(); live.entered(); }
      compute();
      ground.top(); sky.top();
    },
    // crossings of the plan with itself: [{x, links}]
    get own() { return selfCache; },
    // the steps of the open place, null: none, or not to be worked out
    get now() { return now; },
    // the numbers of «Параметры», {fresh, now: numbersOf()}, null: none yet
    get numbers() { return numbers?.id === plans.active()?.id ? numbers : null; },
    facts, zone, area, links: snapshots.links,
    update, carry,
    // where the linking of the plan is, and back there
    walk: { place: () => (walked() ? { id: run.walk.planId, at: run.walk.place } : null), back: ({ id, at }) => { if (walked() && run.walk.planId === id) run.walk.reopen(at); } },
    fail: run.fail, hour: live.hour,
  };
}
