// The sky and the ground: two places of the planning, in one panel, and the
// marks on the map that go with them.
//
// The sky: where the plan crosses links already on the map — a planned link over
// an existing one can't be thrown. Each crossing gets a red cross (crosses a few
// pixels apart merge into one with a count), at every place of the plan. The
// panel says what to do about them.
// The ground: the link plan (draw-linkplan.js), what building the plan takes. It
// shows the links' directions on the map instead of rings. The linking
// (draw-linkrun.js) is counted here too: the three share the plan and the map.
//
// A link falls with either of its portals: an enemy one is destroyed, one's
// own is flipped by a virus (a flip drops the portal's links by itself). The
// panel offers the fewest portals that take down every blocking link, and
// among equally few the one needing fewer viruses; viruses are its price, set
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
import { preflightCooldown } from '../api/retry-after.js';
import L from 'leaflet';
import { bus } from '../state/bus.js';
import { me } from '../state/me.js';
import { FACTION, MAP, factionByApi } from '../config.js';
import { cachedPortal, getInventory, getPortal } from '../api/intel.js';
import { coordKey, pairKey } from '../game/link-rules.js';
import { collectPortalDetails, pendingPortalIds, DETAIL_LIMIT, KEY_MAX_AGE, PORTAL_MAX_AGE, PRECHECK_FRESHNESS } from './preflight-check.js';
import { keys } from '../state/keys.js';
import { routeCheck } from './route-check.js';
import { greatArc, arcsCross, geodesicPath } from '../map/geo.js';
import { esc } from '../ui/esc.js';
import { linkPlan, planHtml, planArrows, planNumbers, unpinAll, moveStep } from './draw-linkplan.js';
import { flipLink } from './link-plan.js';
import { createRun, doneLinks, emptyHtml, resetDone } from './draw-linkrun.js';
import { plans } from './plans.js';
import { areaButtons, loadAreaDraft, normalizeArea } from './area-session.js';
import { createSight } from './plan-sight.js';

const fmtLen = (m) => (m >= 1000 ? `${+(m / 1000).toFixed(1)} км` : `${m} м`);
const xicon = (col) => `<svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 3l8 8M11 3l-8 8" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M3 3l8 8M11 3l-8 8" stroke="${col}" stroke-width="2.5" stroke-linecap="round"/></svg>`;
const X_LINK = '#ff2d2d', X_SELF = '#e0b000';
const PLAN_RING = '#ff8c1a';
const SELF_ROWS = 30;
const UNFOCUS = 'нажмите ещё раз, чтобы снять выделение';
const MERGE_PX = 8;
const RING_KILL = '#ff2d2d', RING_FLIP = '#ffb86b';

// the virus that flips a portal of the agent's own faction
const VIRUS = { enl: ['ada', 'ADA Refactor'], res: ['jarvis', 'JARVIS Virus'] };
const plural = (n, one, few, many) => {
  const d = n % 10, h = n % 100;
  return n + ' ' + (d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
};
const nLinks = (n) => plural(n, 'линк', 'линка', 'линков');
const nPortals = (n) => plural(n, 'портал', 'портала', 'порталов');
const fmtAge = (s) => (s < 90 ? `${s} с` : `${Math.round(s / 60)} мин`);

const vkey = (v) => v.id ?? `${v.lat},${v.lng}`;

// an edge by where its ends are, either way round: a plan edge snapped onto
// portals and the link between them get the same one
const spot = (a, b) => pairKey(coordKey(a), coordKey(b));

// existing links of a load as arcs, deduplicated by their two portals
const linksOf = new WeakMap();
function mapLinks(data) {
  let out = linksOf.get(data);
  if (out) return out;
  const seen = new Set();
  out = [];
  const add = (a, b, faction) => {
    if (!a || !b || !Number.isFinite(a.lat) || !Number.isFinite(b.lat)) return;
    const key = pairKey(vkey(a), vkey(b));
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ key, spot: spot(a, b), a, b, faction, arc: greatArc([a.lat, a.lng], [b.lat, b.lng]) });
  };
  for (const l of data.links) add(l.a, l.b, l.faction);
  for (const f of data.fields) if (f.v.length === 3) { add(f.v[0], f.v[1], f.faction); add(f.v[1], f.v[2], f.faction); add(f.v[2], f.v[0], f.faction); }
  linksOf.set(data, out);
  return out;
}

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

// ---- the fewest portals ------------------------------------------------------
// links: [{u, v}] (portal keys); cost(u): 1 when u takes a virus. → [keys]
// Every link needs one of its two portals, so the search branches on an
// uncovered link's ends; a greedy answer bounds it from the start, and a
// maximal matching of what is left (each matched link needs its own portal)
// prunes. A search budget keeps a huge case to the best found so far.
function greedyCover(links, cost) {
  let rest = links;
  const ids = [];
  let c = 0;
  while (rest.length) {
    const deg = new Map();
    for (const e of rest) { deg.set(e.u, (deg.get(e.u) || 0) + 1); deg.set(e.v, (deg.get(e.v) || 0) + 1); }
    let w = null;
    for (const [k, d] of deg) {
      if (w == null || d > deg.get(w) || (d === deg.get(w) && cost(k) < cost(w))) w = k;
    }
    ids.push(w); c += cost(w);
    rest = rest.filter((e) => e.u !== w && e.v !== w);
  }
  return { ids, n: ids.length, c };
}
function matching(links) {
  const used = new Set();
  let m = 0;
  for (const e of links) if (!used.has(e.u) && !used.has(e.v)) { used.add(e.u); used.add(e.v); m++; }
  return m;
}
function coverOf(links, cost) {
  let best = greedyCover(links, cost);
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
    const { u, v } = rest[0];
    const deg = (w) => rest.reduce((s, e) => s + (e.u === w || e.v === w), 0);
    for (const w of deg(u) >= deg(v) ? [u, v] : [v, u]) {
      set.push(w);
      search(rest.filter((e) => e.u !== w && e.v !== w), c + cost(w));
      set.pop();
    }
  })(links, 0);
  return best.ids;
}

// ov: {pane, renderer}; dock (plan-dock.js) stands the panel; save() stores the
// model (a link turned by hand); goTo(place): the player is sent to another place;
// onArea(action): the area editor; onCounts({own, sky, why, empty}): after a recount
export function createCrossCheck({ map, engine, ov, markerPane, dock, save, goTo, onArea, onCounts }) {
  const layer = L.layerGroup(), dragged = L.layerGroup(); // dragged: crosses of the links being carried
  const rings = L.layerGroup();
  let on = false, model = [], empty = true;
  let points = [], blocking = [], selfPts = [], why = [], offer = [];

  // the picked row: {portal: key} or {self: [lat,lng]}; kept across recounts
  // while it is still there
  let focus = null;
  let inv = null, invState = 'idle';

  // the open place: 'sky' (what stands in the way), 'ground' (the link plan) or
  // 'run', null at any other; the ground's picked portal is its own focus
  let place = null, lp = null, pfocus = null;
  let pview = 'portals';
  let loadedAt = 0, reloading = false;

  const sight = createSight();
  let planData = null, planBlocked = new Set(), whole = ''; // whole: the drawing one load has shown in full
  const run = createRun({ map, engine, ov, dock, goTo,
    onSnapshot: (data) => compute(data, false),
    onFlip: (e) => flip(e),
    recount: () => compute(),
  });
  try {
    if (localStorage.getItem('nitc.dx.pview') === 'steps') pview = 'steps';
  } catch {}

  // the plan's own crossings depend on its edges alone, not on the map: kept
  // until an edge changes
  // each: {x: the point, links: [[a, b], [a, b]]}
  let selfKey = null, selfCache = [];
  let arcs = [], still = null; // the plan's edges; while a portal is dragged: {own, plan, links}, its edges and what they may cross

  // updateRun: whether the linking takes it as its recount
  function compute(observed = engine.getData(), updateRun = true) {
    sight.watch(plans.active()?.id ?? null, model);
    sight.take(observed);
    const data = sight.world();
    planData = data;
    layer.clearLayers(); dragged.clearLayers(); still = null;
    const plan = arcs = planArcs(model);
    const links = mapLinks(data);

    // links standing where plan edges are: the plan's own, checked below
    const planned = new Set(plan.map((p) => p.spot));
    points = [];
    const hit = new Set();
    const crossed = new Set();
    for (const p of plan) {
      for (const q of links) {
        if (planned.has(q.spot)) continue;
        const x = arcsCross(p.arc, q.arc);
        if (x) { points.push({ x, q, p }); hit.add(q); crossed.add(p.spot); }
      }
    }
    blocking = [...hit];

    const key = plan.map((p) => p.spot).join(' ');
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

    marks(points.map((h) => h.x), X_LINK);
    marks(selfPts, X_SELF);

    why = [];
    const minLen = observed.lod?.min_link_length_m || 0;
    if (minLen > 0) why.push(`линки короче ${fmtLen(minLen)} на этом масштабе не загружены`);
    if (observed.truncated?.links) why.push('сервер обрезал ответ: в области слишком много линков');
    const b = observed.bbox;
    if (!b || model.some((s) => s.latLngs.some((v) => v.lat < b.s || v.lat > b.n || v.lng < b.w || v.lng > b.e))) {
      why.push('план выходит за границы загруженного снимка');
    }
    const drawing = sight.planId + ' ' + key;
    if (!why.length) whole = drawing; else if (whole === drawing) why = [];
    empty = !plan.length;

    offer = makeOffer(data);
    // the steps only where they show: the other places do not recount them on
    // every load. What is thrown sets their order, so the map is read for it first
    if (place === 'run' && updateRun) run.see(observed);
    const { walk } = run, walked = walk.on && walk.planId === plans.active()?.id;
    lp = (place === 'ground' || place === 'run') && !empty
      ? linkPlan(model, data, { thrown: walked ? walk.thrown : doneLinks(), hold: walked ? walk.hold : undefined, route: plans.active()?.route }) : null;
    const blockedIds = planBlocked = new Set(lp?.links.filter((e) => crossed.has(spot(e.a, e.b))).map((e) => e.id));
    if (updateRun && place === 'run') run.update(lp, blockedIds, observed);
    if (pfocus && !lp?.portals.some((p) => p.key === pfocus)) pfocus = null;
    if (focus?.portal && !offer.some((o) => o.key === focus.portal)) focus = null;
    if (focus?.self && !selfPts.some((x) => x[0] === focus.self[0] && x[1] === focus.self[1])) focus = null;
    onCounts({ own: selfPts.length, sky: blocking.length, why, empty });
    if (panelOpen()) { paintRings(); paint(); }
    return { plan: lp, blockedIds, data: observed };
  }

  // A portal dragged: what the whole recount costs is left for its drop. Only the
  // crosses of its links go along, looked up among the others
  function carry(key, to) {
    if (!on) return;
    if (!still) {
      const own = new Set(arcs.filter((e) => [e.a, e.b].some((p) => coordKey(p) === key))), planned = new Set(arcs.map((e) => e.spot));
      still = { own: [...own], plan: arcs.filter((e) => !own.has(e)), links: mapLinks(planData).filter((q) => !planned.has(q.spot)) };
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

  // the fewest portals behind the blocking links, own ones (a virus) apart
  function makeOffer(data) {
    if (!blocking.length) return [];
    const mine = me.agent?.faction;
    const portals = new Map();
    for (const l of blocking) {
      for (const v of [l.a, l.b]) {
        const k = vkey(v);
        if (!portals.has(k)) portals.set(k, { key: k, id: v.id, lat: v.lat, lng: v.lng, faction: l.faction, links: 0 });
        portals.get(k).links++;
      }
    }
    const own = (k) => (mine && portals.get(k).faction === mine ? 1 : 0);
    const ids = coverOf(blocking.map((l) => ({ u: vkey(l.a), v: vkey(l.b) })), own);
    return ids.map((k) => ({ ...portals.get(k), name: data.names.get(coordKey(portals.get(k))) || '', own: !!own(k) }))
      .sort((x, y) => y.links - x.links);
  }

  // the portal's card: by itself where it stands beside the panel, else by the
  // button in the row (it takes the panel's place while it is open)
  const card = (p) => bus.emit('openPortal', { portal: { id: p.id, name: p.name, lat: p.lat, lng: p.lng, faction: p.faction } });
  const cardBeside = (p) => { if (p.id && dock.cardFits) card(p); };

  // a portal picked on the ground: its row opens with its links
  // (a step: the map on it at a zoom with every portal shown)
  function pickPlan(p, step) {
    pfocus = p.key; paintRings(); paint();
    dock.center(p, step ? Math.max(map.getZoom(), MAP.minPortalZoom) : undefined);
    cardBeside(p);
  }

  // a link turned by hand: pinned in the model, stored, counted anew
  function flip(e) {
    flipLink(e); save();
    compute();
  }

  const planArea = () => normalizeArea(plans.active()?.area);

  // what the ground's rings show; a zoom draws them at once (zoomend) and
  // the map load that follows finds them as they are, not drawing them twice
  let ringsDrawn = null;
  const ringsKey = (area) => [map.getZoom(), pview, pfocus, area ? JSON.stringify(area.ring) : '',
    lp ? lp.links.map((e) => e.id + '>' + e.from.key + (e.pin ? '!' : '')).join(',') : '',
    lp && pview === 'steps' ? lp.order.steps.map((st) => st.n + '@' + st.portal.key + (st.bad || st.lost.length ? '!' : '')).join(',') : ''].join(';');

  // an arrow tapped: its link as the current plan has it (the arrows may be
  // older than the last recount)
  const flipById = (e) => { const l = lp?.links.find((x) => x.id === e.id); if (l) flip(l); };

  function paintRings() {
    if (place === 'ground') {
      const area = planArea();
      const key = ringsKey(area);
      if (key === ringsDrawn) return;
      rings.clearLayers(); ringsDrawn = key;
      if (area) L.polygon(area.ring, { ...ov, color:'#ffc16e', weight:2,
        dashArray:'5 5', fillOpacity:0.04, interactive:false, className:'dx-area-outline' }).addTo(rings);
      if (lp) planArrows(lp, map, rings, markerPane, flipById);
      if (lp && pview === 'steps') planNumbers(lp, map, rings, markerPane);
      const p = pfocus && lp?.portals.find((q) => q.key === pfocus);
      if (p) L.circleMarker([p.lat, p.lng], { radius: 16, color: PLAN_RING, weight: 4, fill: false, interactive: false, className: 'dx-pulse', ...ov }).addTo(rings);
      return;
    }
    rings.clearLayers(); ringsDrawn = null;
    const fp = focus?.portal;

    // the focused portal's links first, under its ring and enlarged crosses
    if (fp) {
      const mine = points.filter((h) => vkey(h.q.a) === fp || vkey(h.q.b) === fp);
      for (const q of new Set(mine.map((h) => h.q))) {
        L.polyline(geodesicPath([[q.a.lat, q.a.lng], [q.b.lat, q.b.lng]]), {
          color: '#fff', weight: 3, opacity: 0.9, dashArray: '7,6', interactive: false, ...ov,
        }).addTo(rings);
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
  panel.innerHTML = '<div class="dx-area lr-area" role="group" aria-label="Область плана" hidden></div><div class="dx-body"></div>';
  dock.add('sky', { el: panel, title: 'Небо' });
  dock.add('ground', { el: panel, title: 'Земля' });
  const body = panel.querySelector('.dx-body');
  const areaDock = panel.querySelector('.dx-area');
  areaDock.addEventListener('click', (e) => {
    const action = e.target.closest('[data-area-action]')?.dataset.areaAction;
    if (!action) return;
    const area = planArea();
    if (action === 'fit') { if (area) dock.fit(area.ring, { pad: 24, animate: false }); } else onArea(action);
  });
  const panelOpen = () => place === 'sky' || place === 'ground';

  // points into the free part, at this zoom if they fit (a zoom-in would load
  // other links), zoomed out just enough if they don't
  const bringIn = (pts) => dock.fit(pts, { maxZoom: map.getZoom() });

  let check = null, retryTimer, expiryTimer;
  const signature = () => lp ? [plans.active()?.id, me.agent?.faction,
    ...lp.order.steps.map((st) => st.links.map((e) => e.id + '>' + e.from.key).join(','))].join(';') : '';
  const label = (p) => p.name || p.key;
  const names = { portal: 'резонаторы', slots: 'слоты', range: 'дальность', keys: 'ключи' };

  async function checkPlan() {
    if (!lp || !preflightCooldown.canStart()) return;
    check?.controller.abort();
    const controller = new AbortController();
    const token = { signature: signature(), controller, busy: true, details: new Map(), at: 0 };
    check = token;
    paint();
    const done = doneLinks(), ids = pendingPortalIds(lp, done);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    const inventory = lp.links.some((edge) => !done.has(edge.id)) ? keys.reload({ maxAge: KEY_MAX_AGE }) : Promise.resolve();
    const [details] = await Promise.all([
      collectPortalDetails(ids, {
        peek: (id) => cachedPortal(id, PORTAL_MAX_AGE),
        read: async (id, signal) => {
          const data = await getPortal(id, signal, { probe: false });
          return data ? { data, at: Date.now() } : null;
        },
        cooldown: preflightCooldown, signal,
      }),
      Promise.race([inventory, new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))]),
    ]);
    if (check !== token || controller.signal.aborted) return;
    token.details = details;
    token.busy = false;
    token.at = Date.now();
    if (place === 'ground') paint();
  }

  function prepHtml() {
    const current = check?.signature === signature() ? check : null;
    const wait = preflightCooldown.remaining();
    if (wait) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { if (place === 'ground') paint(); }, Math.min(wait + 10, 2147483647));
    }
    const cooldown = wait ? '<p role="status">Лимит запросов. Повторите проверку позже.</p>' : '';
    const button = '<button class="lp-unpin lp-preflight" type="button"' + (current?.busy || wait ? ' disabled' : '') + '>' +
      (current?.busy ? 'Проверяю…' : current?.at ? 'Повторить проверку' : 'Проверить перед выходом') + '</button>';
    if (!current?.at) return '<div class="lp-check">' + button + cooldown + '</div>';
    const brief = (x) => {
      const p = label(x.p);
      switch (x.code) {
        case 'slots': return 'Свободно ' + x.have + ' из ' + x.need + ' нужных исходящих';
        case 'range': return p + ': нужно ' + fmtLen(x.need) + ', доступно ' + fmtLen(x.have);
        case 'keys': return p + ': нужно ' + x.need + ' ключей, свободно ' + x.have;
        case 'faction': return p + ': Портал не своей фракции';
        default: return 'Нет восьми резонаторов';
      }
    };
    const now = Date.now(), recent = now - current.at < PRECHECK_FRESHNESS;
    const inventory = recent ? keys.routeSnapshot(KEY_MAX_AGE) : null;
    clearTimeout(expiryTimer);
    if (recent) {
      const expires = Math.min(current.at + PRECHECK_FRESHNESS,
        ...[...current.details.values()].map(({ at }) => at + PORTAL_MAX_AGE).filter((at) => at > now),
        ...(inventory ? [inventory.at + KEY_MAX_AGE] : []));
      expiryTimer = setTimeout(() => { if (check === current && place === 'ground') paint(); }, expires - now + 10);
    }
    const done = doneLinks(), ids = pendingPortalIds(lp, done);
    const detailsMap = new Map();
    if (recent) for (const [id, { data, at }] of current.details) {
      if (now - at >= PORTAL_MAX_AGE) continue;
      detailsMap.set(id, { planning: data.planning, faction: data.faction == null ? null : factionByApi(data.faction).id });
    }
    const reports = routeCheck(lp, done, detailsMap, (id) => inventory?.free(id) ?? null, me.agent?.faction);
    const problem = reports.filter((r) => r.problems.length).length, unknown = reports.filter((r) => r.unknown.length).length;
    const text = reports.length ? 'Шагов с препятствиями: ' + problem + ' · не всё проверено: ' + unknown : 'Все линки отмечены выполненными.';
    const rows = reports.filter((r) => r.problems.length || r.unknown.length).map((r) => {
      const unknowns = [...new Set(r.unknown.map((x) => names[x.code]))];
      return '<li><b>Шаг ' + r.n + ' · ' + esc(label(r.p)) + '</b>: ' + esc([...r.problems.map(brief),
        ...(unknowns.length ? ['нет данных: ' + unknowns.join(', ')] : [])].join('; ')) + '</li>';
    });
    const details = rows.length ? '<details open><summary>Что сверить по шагам</summary><ul>' + rows.join('') + '</ul></details>' : '';
    const checked = ids.filter((id) => detailsMap.has(id)).length;
    const manual = reports.length && (unknown || checked < ids.length || !inventory?.complete)
      ? '<p>Частичная проверка. Детали порталов: ' + checked + ' из ' + ids.length +
        ' (до ' + DETAIL_LIMIT + ' новых за раз). ' + (!inventory ? 'Нет свежих данных по ключам. ' : !inventory.complete ? 'Список ключей неполный. ' : '') +
        'Остальное проверьте в игре вручную.</p>' : '';
    return '<div class="lp-check">' + button + cooldown + '<p role="status">' + esc(text) +
      ' Проверка ' + new Date(current.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) +
      (recent ? '. Это снимок, не допуск игры.' : '. Снимок устарел, обновите проверку.') + '</p>' + manual + details + '</div>';
  }

  // the panel's text as last written: a recount that changes nothing (most
  // map loads) leaves the list alone, with no rebuild and no relayout
  let shownHtml = null;
  function fill(html) {
    if (html !== shownHtml) { body.innerHTML = html; shownHtml = html; }
  }

  function paint() {
    areaDock.hidden = place !== 'ground' || !lp;
    if (!areaDock.hidden) {
      const area = planArea();
      const html = areaButtons(area, !area && loadAreaDraft());
      if (areaDock.innerHTML !== html) areaDock.innerHTML = html;
    }
    if (empty) { fill(emptyHtml()); return; }
    if (place === 'ground') {
      fill(lp ? prepHtml() + planHtml(lp, pfocus, UNFOCUS, { links: blocking.length, self: selfPts.length, partial: why.length > 0 }, pview, doneLinks()) : '');
      return;
    }
    const n = blocking.length;
    const parts = [];

    // a fresh look after the ground has thrown links: the map loads now,
    // not at its next periodic refresh
    const age = loadedAt ? Math.round((Date.now() - loadedAt) / 1000) : null;
    parts.push(`<div class="dx-refresh"><button type="button" class="lp-unpin dx-reload"${reloading ? ' disabled' : ''}>${reloading ? 'Обновляется…' : '↻ Обновить карту'}</button>` +
      `<span class="dx-age">${age == null ? '' : age < 5 ? 'данные свежие' : `данные ${fmtAge(age)} назад`}</span></div>`);
    if (!n && !selfPts.length) {
      parts.push('<div class="dx-sum dx-sum-ok">План не пересекает ни загруженные линки, ни сам себя.</div>');
    }
    if (selfPts.length) {
      parts.push(`<div class="dx-h">${xicon(X_SELF)}План пересекает сам себя</div>`);
      parts.push(`<div class="dx-note">Рёбра плана пересекаются ${plural(selfPts.length, 'раз', 'раза', 'раз')}: из двух пересекающихся линков построить можно только один — план нужно изменить.</div>`);
      selfPts.slice(0, SELF_ROWS).forEach((x, i) => parts.push(
        `<div class="lm-item${focus?.self && x[0] === focus.self[0] && x[1] === focus.self[1] ? ' on' : ''}"><button type="button" class="lm-row" data-x="${i}"><span class="lm-name">${x[0].toFixed(5)}, ${x[1].toFixed(5)}</span>` +
        `<span class="lm-meta">${focus?.self && x[0] === focus.self[0] && x[1] === focus.self[1] ? UNFOCUS : 'показать на карте'}</span></button></div>`));
      if (selfPts.length > SELF_ROWS) parts.push(`<div class="dx-note">…и ещё ${selfPts.length - SELF_ROWS}</div>`);
    }
    if (n) {
      const kill = offer.filter((p) => !p.own), flip = offer.filter((p) => p.own);
      const todo = [kill.length && `снести ${nPortals(kill.length)}`, flip.length && `перекрасить ${nPortals(flip.length)}`].filter(Boolean).join(' и ');
      if (selfPts.length) parts.push('<div class="dx-h">Мешающие линки</div>');
      parts.push(`<div class="dx-sum">План пересекают ${nLinks(n)} (${factionSplit()}). Чтобы их убрать, достаточно ${todo}.</div>`);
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
      if (offer.some((p) => !p.name)) parts.push('<div class="dx-note">Названия порталов на этом масштабе не загружены — нажмите на строку, чтобы открыть карточку портала.</div>');
    }
    parts.push('<div class="dx-h">Полнота проверки</div>');
    parts.push(why.length
      ? `<ul class="dx-why">${why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul><div class="dx-note">Приблизьте карту к плану, чтобы проверить точнее.</div>`
      : '<div class="dx-note">Загружены все линки области, план целиком на экране.</div>');
    fill(parts.join(''));
  }
  const factionSplit = () => {
    const cnt = {};
    for (const l of blocking) cnt[l.faction] = (cnt[l.faction] || 0) + 1;
    return Object.entries(cnt).map(([f, c]) => `<span style="color:${FACTION[f]?.color || FACTION.neu.color}">${esc(FACTION[f]?.name || f)} ${c}</span>`).join(' · ');
  };
  function row(p) {
    const title = p.name || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
    return `<div class="lm-item${p.key === focus?.portal ? ' on' : ''}"><button type="button" class="lm-row" data-k="${esc(p.key)}">` +
      `<span class="lm-name"><b class="dx-dot" style="background:${FACTION[p.faction]?.color || FACTION.neu.color}"></b>${esc(title)}</span>` +
      `<span class="lm-meta">снимает ${nLinks(p.links)}${p.key === focus?.portal ? ' · ' + UNFOCUS : ''}</span></button></div>`;
  }
  function price(need) {
    const v = VIRUS[me.agent?.faction];
    if (!v) return `Нужно вирусов: ${need}`;
    const have = invState === 'ready' ? (inv || []).filter((it) => it.kind === v[0]).reduce((s, it) => s + (Number(it.quantity) || 0), 0) : null;
    const tail = invState === 'ready' ? `в инвентаре ${have}${have < need ? ' — не хватает' : ''}`
      : invState === 'loading' ? 'инвентарь загружается…' : 'инвентарь не загрузился';
    return `Нужно ${v[1]} ×${need}, ${tail}`;
  }
  async function loadInv() {
    if (invState === 'loading') return;
    invState = 'loading';
    try { inv = (await getInventory())?.items || []; invState = 'ready'; } catch { invState = 'error'; }
    if (place === 'sky') paint();
  }

  // a row: its spot into the free part of the map; a portal's card opens too
  // where it stands beside the panel. The row in focus, pressed again, lets go of it.
  body.addEventListener('click', (e) => {
    if (e.target.closest('.lp-preflight')) { checkPlan(); return; }
    if (e.target.closest('.plan-empty button')) { goTo('draw'); return; }
    if (e.target.closest('.lp-go')) { goTo('sky'); return; }
    const g = e.target.closest('.lp-to[data-go-p]');
    if (g) {
      const p = lp?.portals.find((q) => q.key === g.dataset.goP);
      if (p) { pickPlan(p); body.querySelector('.lm-item.on')?.scrollIntoView({ block: 'nearest' }); }
      return;
    }
    const f = e.target.closest('.lp-flip, .lp-throw');
    if (f) { const l = lp?.links.find((x) => x.id === f.dataset.e); if (l) flip(l); return; }
    if (e.target.closest('.dx-reload')) {
      reloading = true; paint();
      engine.load();
      setTimeout(() => { if (reloading) { reloading = false; if (place === 'sky') paint(); } }, 15000);
      return;
    }
    const v = e.target.closest('[data-view]');
    if (v) {
      pview = v.dataset.view;
      try { localStorage.setItem('nitc.dx.pview', pview); } catch {}
      paint(); paintRings(); return;
    }
    const mv = e.target.closest('[data-mv]');
    if (mv) { if (lp) { moveStep(lp, +mv.dataset.mv, +mv.dataset.d); save(); compute(); } return; }
    if (e.target.closest('.lp-reprog')) { resetDone(); paint(); return; }
    if (e.target.closest('.lp-start')) {
      goTo('run');
      return;
    }
    if (e.target.closest('.lp-unorder')) { unpinAll(model, 'step'); save(); compute(); return; }
    if (e.target.closest('.lp-unpin')) { unpinAll(model, 'dir'); save(); compute(); return; }
    if (e.target.closest('.lp-card')) {
      const p = place === 'sky' ? offer.find((q) => q.key === focus?.portal) : lp?.portals.find((q) => q.key === pfocus);
      if (p?.id) card(p);
      return;
    }
    const r = e.target.closest('.lm-row');
    if (!r) return;
    if (r.parentElement.classList.contains('on')) { focus = null; pfocus = null; paintRings(); paint(); return; }
    if (r.dataset.p != null) {
      const p = lp?.portals.find((q) => q.key === r.dataset.p);
      if (!p) return;
      pickPlan(p, !!r.dataset.step);
      return;
    }
    if (r.dataset.x != null) {
      const x = selfPts[+r.dataset.x];
      if (!x) return;
      focus = { self: x }; paintRings(); paint();
      bringIn([x]);
      return;
    }
    const p = offer.find((q) => q.key === r.dataset.k);
    if (!p) return;
    focus = { portal: p.key }; paintRings(); paint();
    bringIn([[p.lat, p.lng]]);
    cardBeside(p);
  });

  // several edits in one go: recount once per frame
  let raf = 0;
  function update(m) {
    model = m;
    if (!on || raf) return;
    raf = requestAnimationFrame(() => { raf = 0; if (on) compute(); });
  }
  // what is known of the map goes on with the plan hidden too
  bus.on('mapData', (data) => { loadedAt = Date.now(); reloading = false; sight.take(data); if (on) compute(); });
  bus.on('commEvents', (events) => { if (sight.hear(events) && on) update(model); });

  // the age line keeps up while the sky is open
  setInterval(() => { if (place === 'sky' && !reloading) paint(); }, 15000);
  bus.on('modsLearned', () => { if (on) compute(); });
  bus.on('keysChanged', () => { if (place === 'ground' && (pview === 'steps' || check?.at)) paint(); });
  // links got their marks, or lost them: the order of the steps goes by it
  bus.on('linkRunProgress', () => { if (place === 'ground' || place === 'run') compute(); });
  bus.on('linkRunReset', () => { if (place === 'ground') compute(); });

  // arrows show on links long enough on screen: a zoom changes which (a turn
  // only turns them, planArrows)
  map.on('zoomend', () => { if (on && place === 'ground') paintRings(); });

  function leave() {
    if (place === 'run') run.park();
    place = null; focus = null; pfocus = null;
    rings.clearLayers(); ringsDrawn = null;
  }

  return {
    // the plan on screen, with its crosses, and off it
    show() { on = true; layer.addTo(map); dragged.addTo(map); rings.addTo(map); compute(); },
    hide() {
      on = false; leave(); check?.controller.abort(); check = null;
      layer.clearLayers(); dragged.clearLayers(); map.removeLayer(layer); map.removeLayer(dragged); map.removeLayer(rings);
    },
    // A place opens (null: none of ours). tap: by the player's hand, only then may
    // the map move; steps: the ground at its steps; data: the area's own snapshot
    open(next, { tap = false, steps = false, data } = {}) {
      if (steps) pview = 'steps';
      if (next === place && !data) return;
      leave();
      place = next;
      if (!place) return;
      const entered = place === 'run' ? run.enter(model, tap) : null;
      compute(data);
      entered?.();
      body.scrollTop = 0;
      if (empty || !panelOpen()) return;
      // a virus count only matters with own portals to flip; asked once per opening
      if (place === 'sky' && offer.some((p) => p.own)) loadInv();
      if (tap) bringIn(place === 'ground' ? planArea()?.ring || lp?.portals || [] : [...offer, ...selfPts]);
    },
    // crossings of the plan with itself: [{x, links}]
    get own() { return selfCache; },
    update, carry,
  };
}
