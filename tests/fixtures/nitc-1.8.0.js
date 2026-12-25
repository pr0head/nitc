// The link plan of NITC 1.8.0 as released: how it reads the links, the directions, the
// order and the fields of a plan. Made by esbuild of the tag, not to be edited.

// src/config.js
var UPSTREAM = "https://api.netgress.ru", API_BASE = import.meta.env?.VITE_API_BASE || (import.meta.env?.DEV ? "/api" : UPSTREAM);
var TRACK = {
  windowMs: 3 * 60 * 60 * 1e3,
  minZoom: 9,
  labelZoom: 14,
  color: "#ff00fd"
  // trail: one colour that stands out from both factions
}, GAME = {
  actionRadiusM: 40,
  // hack/deploy/link range around a portal
  linkRangeBaseM: 160,
  // max link range = base × (mean resonator level)^4 × link amps
  baseHacks: 4,
  // hacks before burnout, before multi-hacks
  baseCooldownS: 300,
  // hack cooldown, before heat sinks
  shieldCapPct: 95,
  // mitigation never exceeds this
  weakResoPct: 25,
  // a resonator at/below this % of its max reads as critical
  // stacking: strongest mod in full, the rest at a fraction, by strength order
  stackHalf: [1, 0.5, 0.5, 0.5],
  // multi-hack, heat sink
  stackLinkAmp: [1, 0.25, 0.125, 0.125],
  // link amp
  ap: { resonator: 75, link: 187, field: 750 },
  // AP for destroying each
  apMake: { link: 313, field: 1250 },
  // AP for creating each
  outLinks: 8,
  // outgoing links per portal, before SoftBank mods
  modsPerAgent: 2,
  // mods one agent may deploy on a portal
  // range mods for link planning, where no portal card is at hand (classic
  // values; a spec seen on a card replaces its type+rarity, state/mods.js)
  rangeMods: [
    { kind: "link_amp_rare", name: "Link Amp", type: "link_amp", rarity: "rare", range: 2 },
    { kind: "link_amp_very_rare", name: "Link Amp", type: "link_amp", rarity: "very_rare", range: 7 },
    { kind: "softbank_very_rare", name: "SoftBank Ultra Link", type: "softbank", rarity: "very_rare", range: 5 }
  ],
  // resonators one agent may deploy on a portal, by level
  resoPerAgent: { 8: 1, 7: 1, 6: 2, 5: 2, 4: 4, 3: 4, 2: 4, 1: 8 }
};

// src/map/geo.js
var rad = (d) => d * Math.PI / 180;
var vec = (lat, lng) => {
  let p = rad(lat), l = rad(lng);
  return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
};
function angle(a, b) {
  let dp = rad(b[0] - a[0]), dl = rad(b[1] - a[1]), h = Math.sin(dp / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dl / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
var cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
var EPS_END = 0.01 / 6378137;
function greatArc(a, b) {
  let A = vec(a[0], a[1]), B = vec(b[0], b[1]), N = cross(A, B), n = Math.hypot(N[0], N[1], N[2]) || 1;
  return { a, b, A, B, N: [N[0] / n, N[1] / n, N[2] / n] };
}
var distanceM = (a, b) => angle(a, b) * 6378137;

// src/game/link-rules.js
var BASE_LINK_RANGE_M = GAME.linkRangeBaseM, BASE_OUTGOING_LIMIT = GAME.outLinks, linkRangeM = (level, base = BASE_LINK_RANGE_M) => base * level ** 4;
var latLng = ({ lat, lng }) => [lat, lng], validPoint = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng), coordKey = (p) => (+p.lat).toFixed(7) + "," + (+p.lng).toFixed(7), pairKey = (a, b) => a < b ? a + "|" + b : b + "|" + a, linkKey = (a, b) => pairKey(coordKey(a), coordKey(b));
var rad2 = Math.PI / 180, cross2 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], length = (v) => Math.hypot(...v), EDGE_EPS = 1e-9;
function pointVector(p) {
  let phi = p.lat * rad2, lambda = p.lng * rad2, c = Math.cos(phi);
  return [c * Math.cos(lambda), c * Math.sin(lambda), Math.sin(phi)];
}
function fieldTest(vertices, { includeBoundary = !1, vector = pointVector } = {}) {
  let [a, b, c] = vertices.map(vector), edges = [cross2(a, b), cross2(b, c), cross2(c, a)], sign = Math.sign(dot(edges[0], c)), norms = edges.map(length);
  if (!sign || norms.some((n) => n < EDGE_EPS)) return () => !1;
  let [u, v, w] = edges.map((e, i) => e.map((x) => x * sign / norms[i])), min = includeBoundary ? -EDGE_EPS : EDGE_EPS;
  return (p) => {
    let x = vector(p);
    return dot(u, x) > min && dot(v, x) > min && dot(w, x) > min;
  };
}
var fieldBank = (a, b, p) => Math.sign(dot(greatArc(latLng(a), latLng(b)).N, pointVector(p)));
function fieldSize(vertices) {
  let [a, b, c] = vertices.map(pointVector), triple = dot(a, cross2(sub(b, a), sub(c, a)));
  return 2 * Math.atan2(Math.abs(triple), 1 + dot(a, b) + dot(b, c) + dot(c, a));
}
function closedFields(link, candidates) {
  let groups = /* @__PURE__ */ new Map([[1, []], [-1, []]]), made = [], lost = [];
  for (let f of candidates) {
    let p = f.ps.find((v) => v.key !== link.from.key && v.key !== link.to.key), group = p && groups.get(fieldBank(link.from, link.to, p));
    group ? group.push(f) : lost.push(f);
  }
  for (let group of groups.values()) {
    if (!group.length) continue;
    let ordered = group.map((f) => ({ f, size: fieldSize(f.ps) })).sort((a, b) => b.size - a.size);
    made.push(ordered[0].f), lost.push(...ordered.slice(1).map(({ f }) => f));
  }
  return { made, lost };
}

// src/plugins/draw-snap.js
var keyOf = coordKey;

// src/state/mods.js
var KEY = "nitc.mods", byKind = {};
try {
  byKind = JSON.parse(localStorage.getItem(KEY) || "{}") || {};
} catch {
  byKind = {};
}
function rangeMods() {
  let seen = Object.values(byKind);
  return [...seen, ...GAME.rangeMods.filter((m) => !seen.some((x) => x.type === m.type && x.rarity === m.rarity))].sort((a, b) => b.range - a.range);
}

// src/plugins/link-world.js
var stamp = (ps) => ps.map((p) => p.key).sort().join("|");
function linkWorld(plan, data = {}) {
  let points = new Map(plan.portals.filter(validPoint).map((p) => [coordKey(p), p])), adj = /* @__PURE__ */ new Map(), initial = /* @__PURE__ */ new Set(), active = [], point = (p) => {
    let k = coordKey(p);
    return points.has(k) || points.set(k, { ...p, key: k }), points.get(k);
  };
  function add(a, b, id) {
    a.key !== b.key && (adj.has(a.key) || adj.set(a.key, /* @__PURE__ */ new Map()), adj.has(b.key) || adj.set(b.key, /* @__PURE__ */ new Map()), adj.get(a.key).set(b.key, { p: b, id }), adj.get(b.key).set(a.key, { p: a, id }));
  }
  for (let e of plan.links) add(e.from, e.to, e.id);
  function seed(a, b) {
    if (!validPoint(a) || !validPoint(b) || (a = point(a), b = point(b), a.key === b.key)) return;
    let id = adj.get(a.key)?.get(b.key)?.id ?? pairKey(a.key, b.key);
    add(a, b, id), initial.add(id);
  }
  for (let l of data.links || []) seed(l.a, l.b);
  for (let f of data.fields || []) {
    if (f.v?.length !== 3 || !f.v.every(validPoint)) continue;
    let ps = f.v.map(point);
    active.push(ps), ps.forEach((p, i) => seed(p, ps[(i + 1) % 3]));
  }
  let coverTests = active.map((vertices) => fieldTest(vertices)), covered = new Set(plan.portals.filter((p) => coverTests.some((fn) => fn(p))).map((p) => p.key)), fields = new Map((plan.fieldList || []).map((f) => [stamp(f.ps), { ...f }]));
  for (let e of plan.links) {
    if (initial.has(e.id)) continue;
    let left = adj.get(e.from.key), right = adj.get(e.to.key);
    if (!left || !right) continue;
    let small = left.size <= right.size ? left : right, large = small === left ? right : left;
    for (let [k, { p, id }] of small) {
      let match = large.get(k);
      if (!match) continue;
      let ps = [e.from, e.to, p], key = stamp(ps);
      !fields.has(key) && fieldSize(ps) > 1e-18 && fields.set(key, { ps, edges: [e.id, id, match.id], implicit: !0 });
    }
  }
  let all = [...fields.values()];
  for (let f of all) f.over = plan.portals.filter(fieldTest(f.ps));
  return { fields: all, initial, covered };
}

// src/plugins/draw-linkorder.js
var far = (a, b) => distanceM([a.lat, a.lng], [b.lat, b.lng]);
function throwLinks(links, done, fields) {
  let made = [], lost = [];
  for (let e of links) {
    if (done.has(e.id)) continue;
    done.add(e.id);
    let fresh = fields.filter((f) => f.edges.includes(e.id) && !made.includes(f) && !lost.includes(f) && f.edges.every((id) => done.has(id)) && !f.gone), closing = closedFields(e, fresh);
    made.push(...closing.made), lost.push(...closing.lost);
  }
  return { made, lost };
}
function orderSteps(r, data) {
  let { fields, initial, covered } = linkWorld(r, data), sortLinks = (x, y) => (x.seq ?? 1 / 0) - (y.seq ?? 1 / 0) || y.len - x.len, under = new Map(r.portals.map((p) => [p, fields.filter((f) => f.over.includes(p))])), manual = r.links.some((e) => e.step != null), steps = [], byNum = /* @__PURE__ */ new Map();
  for (let e of r.links.filter((x) => x.step != null).sort((x, y) => x.step - y.step)) {
    let k = e.step + "|" + e.from.key;
    byNum.has(k) || (byNum.set(k, { portal: e.from, links: [] }), steps.push(byNum.get(k))), byNum.get(k).links.push(e);
  }
  let loose = /* @__PURE__ */ new Map();
  for (let e of r.links.filter((x) => x.step == null)) {
    let s = steps.find((x) => x.portal === e.from);
    if (s) {
      s.links.push(e);
      continue;
    }
    loose.has(e.from) || loose.set(e.from, { portal: e.from, links: [] }), loose.get(e.from).links.push(e);
  }
  for (let s of steps) s.links.sort(sortLinks);
  let done = /* @__PURE__ */ new Set([...initial, ...steps.flatMap((s) => s.links.map((e) => e.id))]), closed = (f) => f.edges.every((id) => done.has(id)), open = (e) => fields.filter((f) => f.edges.includes(e.id) && !closed(f)).length, rest = [...loose.values()];
  for (let s of rest) s.links.sort(sortLinks);
  let last = steps.at(-1)?.portal || null;
  for (; rest.length; ) {
    let left = new Set(rest.map((s) => s.portal)), free = rest.filter((s) => !covered.has(s.portal.key) && !under.get(s.portal).some(closed)), safe = free.filter((s) => {
      let ids = new Set(s.links.map((e) => e.id));
      return !fields.some((f) => !closed(f) && f.edges.every((id) => done.has(id) || ids.has(id)) && f.over.some((p) => left.has(p) && p !== s.portal));
    }), loses = (s) => throwLinks(s.links, new Set(done), fields).lost.length, whole = safe.filter((s) => !loses(s)), pool = whole.length ? whole : safe.length ? safe : free.length ? free : rest, score = (s) => [
      // a link shared by many open fields counts as their square: the base of
      // nested fields goes before any of its points (one link in two fields
      // weighs more than two links in one field each)
      -s.links.reduce((n, e) => n + open(e) ** 2, 0),
      last ? far(last, s.portal) : -under.get(s.portal).length
    ], better = (x, y) => {
      let a = score(x), b = score(y);
      return a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1];
    }, pick = pool.reduce((b, s) => better(s, b) ? s : b);
    steps.push(pick);
    for (let e of pick.links) done.add(e.id);
    rest = rest.filter((s) => s !== pick), last = pick.portal;
  }
  done.clear();
  for (let id of initial) done.add(id);
  let at = /* @__PURE__ */ new Map(), lostAll = [];
  steps.forEach((s, i) => {
    s.n = i + 1, s.links.sort(sortLinks), s.dist = i ? far(steps[i - 1].portal, s.portal) : 0;
    let f = under.get(s.portal).find((x) => at.has(x)), pending = s.links.some((e) => !done.has(e.id));
    s.bad = pending && covered.has(s.portal.key) ? { by: null } : pending && f ? { by: at.get(f) } : null;
    let { made, lost } = throwLinks(s.links, done, fields);
    for (let x of lost) x.gone = !0;
    s.fields = made, s.lost = lost.filter((x) => !x.implicit), lostAll.push(...s.lost);
    for (let x of made) at.set(x, s.n);
  });
  for (let f of fields) delete f.gone;
  return { steps, manual, lost: lostAll.length };
}

// src/plugins/area-session.js
function normalizeArea(value) {
  let ring = value?.ring;
  return !Array.isArray(ring) || ring.length < 3 || ring.length > 40 || !ring.every((p) => Number.isFinite(p?.lat) && Math.abs(p.lat) < 80 && Number.isFinite(p?.lng) && Math.abs(p.lng) <= 180) || new Set(ring.map((p) => p.lat + "," + p.lng)).size < 3 ? null : {
    ring: ring.map(({ lat, lng }) => ({ lat, lng })),
    mode: ["fields", "star"].includes(value.mode) ? value.mode : "layers",
    ...value.mode === "star" && typeof value.anchor == "string" && value.anchor && { anchor: value.anchor },
    capture: value.capture === !0,
    start: typeof value.start == "string" ? value.start : ""
  };
}
function areaCoverageIssue(ring, data) {
  let b = data?.bbox;
  return b ? ring.every((p) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e) ? data.portalsOmitted || data.lod?.has_portals === !1 || data.lod?.min_link_length_m ? "detail" : data.truncated?.portals || data.truncated?.links || data.truncated?.fields ? "truncated" : null : "bounds" : "unloaded";
}
function areaCovered(ring, data) {
  return areaCoverageIssue(ring, data) === null;
}

// src/plugins/capture-preview.js
function capturePreview(plan, data, faction) {
  if (!plan.capture?.length) return null;
  let teamKnown = faction === "res" || faction === "enl", portals = new Map((data.portals || []).filter(validPoint).map((p) => [p.id, p])), targets = plan.capture.map((target) => {
    let current = portals.get(target.id), matches = validPoint(target) && current && coordKey(target) === coordKey(current), status = !teamKnown || !matches || !["res", "enl", "neu"].includes(current.faction) ? "unknown" : current.faction === faction ? "owned" : "pending";
    return { ...target, status, faction: current?.faction };
  }), result = { targets, order: null };
  if (targets.some((p) => p.status === "unknown") || !targets.some((p) => p.status === "pending") || !areaCovered([...plan.portals, ...targets], data)) return result;
  let enemyTargets = targets.filter((p) => p.status === "pending" && p.faction !== "neu"), ids = new Set(enemyTargets.map((p) => p.id)), coords = new Set(enemyTargets.map(coordKey)), touches = (p) => validPoint(p) && (p.id == null ? coords.has(coordKey(p)) : ids.has(p.id)), enemy = (p) => (p.faction === "res" || p.faction === "enl") && p.faction !== faction;
  return result.order = orderSteps(plan, {
    links: (data.links || []).filter((l) => !enemy(l) || !(touches(l.a) || touches(l.b))),
    fields: (data.fields || []).filter((f) => !enemy(f) || !f.v?.some(touches))
  }), result;
}

// src/plugins/area-rules.js
function reusableAreaEdges(data, faction) {
  let edges = /* @__PURE__ */ new Set(), add = (a, b, team) => {
    validPoint(a) && validPoint(b) && (faction ? team === faction : !team) && edges.add(linkKey(a, b));
  };
  for (let l of data.links || []) add(l.a, l.b, l.faction);
  for (let f of data.fields || []) f.v?.length === 3 && f.v.forEach((v, i) => add(v, f.v[(i + 1) % 3], f.faction));
  return edges;
}

// src/state/me.js
var me = { agent: null };

// src/state/session.js
var KEY2 = "nitc.token";
var token = null;
try {
  token = localStorage.getItem(KEY2) || null;
} catch {
}

// src/api/retry-after.js
function createCooldown(now = Date.now) {
  let until = 0;
  return {
    note(error) {
      if (error?.status !== 429 && error?.code !== "rate_limited") return;
      let seconds = Number(error.retryAfter);
      until = Math.max(until, now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 30) * 1e3);
    },
    remaining() {
      return Math.max(0, until - now());
    },
    canStart() {
      return now() >= until;
    }
  };
}
var preflightCooldown = createCooldown();

// src/state/keys.js
var REFRESH_MS = 5 * 60 * 1e3;

// src/plugins/draw-linkplan.js
var RANGE8 = linkRangeM(8);
var AGENTS = (() => {
  let out = [];
  for (let k = 1; k <= 8; k++) {
    let r = [];
    for (let l = 8; l >= 1; l--) for (let i = 0; i < GAME.resoPerAgent[l] * k; i++) r.push(l);
    out.push(r.slice(0, 8).reduce((s, v) => s + v, 0) / 8);
  }
  return out;
})(), agentsFor = (mean) => AGENTS.findIndex((m) => m >= mean - 1e-9) + 1, RANK = { common: 0, rare: 1, very_rare: 2 }, cost = (ms, m) => [ms.length, ms.filter((x) => x.type === "softbank").length, ms.reduce((s, x) => s + (RANK[x.rarity] ?? 1), 0), m], less = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return !1;
};
function ampsFor(b, n, mods) {
  if (b <= 1) return [];
  let best = null, bestC = null, picked = [];
  return function rec(from) {
    if (picked.length) {
      let m = picked.reduce((s, x, i) => s + x.range * (GAME.stackLinkAmp[i] ?? 0), 0);
      if (m >= b - 1e-9) {
        let c = cost(picked, m);
        (!best || less(c, bestC)) && (best = picked.slice(), bestC = c);
        return;
      }
    }
    if (!(picked.length >= n || best && picked.length >= best.length))
      for (let i = from; i < mods.length; i++)
        picked.push(mods[i]), rec(i), picked.pop();
  }(0), best;
}
function need(len) {
  let mean = Math.max(1, (len / GAME.linkRangeBaseM) ** 0.25), mods = rangeMods(), way = (k) => {
    let b = len / linkRangeM(AGENTS[k - 1]);
    if (!mods.length) return { agents: k, boost: b };
    let amps = ampsFor(b, Math.min(4, GAME.modsPerAgent * k), mods);
    return amps && { agents: k, amps };
  }, out = mean <= 8 ? { mean, agents: agentsFor(mean) } : { boost: len / RANGE8, agents: 8, amps: mods.length ? way(8)?.amps : null };
  out.alts = [];
  for (let k = 1; k < out.agents && out.alts.length < (mods.length ? 2 : 1); k++) {
    let w = way(k);
    w && out.alts.push(w);
  }
  return mean > 8 && mods.length && !out.amps && (out.unreachable = !0), out;
}
function reach(p, len) {
  return p.level ? len <= linkRangeM(p.level) ? !0 : len > linkRangeM(Math.min(8, p.level + 1)) ? !1 : "maybe" : null;
}
var known = /* @__PURE__ */ new Map();
function linkPlan(model, data) {
  for (let p of data.corners || []) Number.isFinite(p.lat) && !known.get(keyOf(p))?.name && known.set(keyOf(p), p);
  for (let p of data.portals) Number.isFinite(p.lat) && known.set(keyOf(p), p);
  let observed = new Set(data.portals.filter((p) => Number.isFinite(p.lat)).map(keyOf)), portals = /* @__PURE__ */ new Map(), portal = (v) => {
    let k = keyOf(v);
    if (!portals.has(k)) {
      let p = known.get(k);
      portals.set(k, {
        key: k,
        lat: +v.lat,
        lng: +v.lng,
        id: p?.id,
        name: p?.name || "",
        faction: p?.faction,
        // a level counts once all 8 resonators stand: an incomplete portal can't link
        level: p?.level && p.resoCount === 8 ? p.level : 0,
        onPortal: !!p,
        observed: observed.has(k),
        resos: p?.resoCount ?? null,
        // null: a link end seen from afar, count unknown
        deg: 0,
        inc: 0,
        out: 0,
        longest: 0
      });
    }
    return portals.get(k);
  }, edges = /* @__PURE__ */ new Map(), fields = /* @__PURE__ */ new Map(), existing = model.some((s) => s.nitc?.live) ? reusableAreaEdges(data, me.agent?.faction) : /* @__PURE__ */ new Set();
  for (let s of model) {
    let v = s.latLngs, n = v.length, m = s.type === "polygon" ? n : n - 1;
    for (let i = 0; i < m; i++) {
      let a = portal(v[i]), b = portal(v[(i + 1) % n]);
      if (a === b) continue;
      let id = pairKey(a.key, b.key);
      if (s.nitc?.live?.[i] && existing.has(id)) continue;
      let d = s.nitc?.dir?.[i], e = edges.get(id);
      e || (e = { id, a, b, len: distanceM([a.lat, a.lng], [b.lat, b.lng]), sides: [], pin: null, step: null, seq: null }, edges.set(id, e), a.deg++, b.deg++), e.sides.push({ s, i, first: a }), e.pin == null && (d === 0 || d === 1) && (e.pin = d === 1 ? a : b);
      let st = s.nitc?.step?.[i];
      e.step == null && Number.isInteger(st) && st > 0 && (e.step = st);
      let seq = s.nitc?.seq?.[i];
      e.seq == null && Number.isInteger(seq) && seq > 0 && (e.seq = seq);
    }
    if (s.type === "polygon" && n === 3) {
      let ps = v.map(portal), ks = ps.map((p) => p.key), id = ks.slice().sort().join("|");
      if (new Set(ks).size === 3 && !fields.has(id)) {
        let eid = (x, y) => pairKey(x.key, y.key);
        fields.set(id, { ps, edges: [eid(ps[0], ps[1]), eid(ps[1], ps[2]), eid(ps[2], ps[0])] });
      }
    }
  }
  let links = [...edges.values()];
  for (let e of links) {
    if (e.pin) {
      e.from = e.pin, e.to = e.pin === e.a ? e.b : e.a, e.from.out++, e.to.inc++;
      continue;
    }
    let ours = (p) => holdOf(p) === "mine", aFirst = e.a.deg !== e.b.deg ? e.a.deg < e.b.deg : ours(e.a) !== ours(e.b) ? !ours(e.a) : e.a.key < e.b.key, [from, to] = aFirst ? [e.a, e.b] : [e.b, e.a];
    reach(from, e.len) === !1 && reach(to, e.len) !== !1 && ([from, to] = [to, from]), e.from = from, e.to = to, from.out++, to.inc++;
  }
  for (let guard = links.length * 2; guard > 0; guard--) {
    let over = [...portals.values()].find((p) => p.out > GAME.outLinks && links.some((e2) => !e2.pin && e2.from === p && e2.to.out < GAME.outLinks && reach(e2.to, e2.len) !== !1));
    if (!over) break;
    let e = links.filter((x) => !x.pin && x.from === over && x.to.out < GAME.outLinks && reach(x.to, x.len) !== !1).sort((x, y) => x.to.out - y.to.out)[0];
    e.from.out--, e.to.inc--, [e.from, e.to] = [e.to, e.from], e.from.out++, e.to.inc++;
  }
  for (let e of links) e.from.longest = Math.max(e.from.longest, e.len);
  let list = [...portals.values()].sort((x, y) => y.inc - x.inc || y.out - x.out || y.longest - x.longest), top = Math.max(0, ...list.map((p) => p.deg));
  for (let p of list)
    p.anchor = p.deg >= 3 && p.deg * 2 >= top, p.need = p.longest ? need(p.longest) : null, p.reach = p.longest ? reach(p, p.longest) : !0;
  let r = {
    portals: list,
    links,
    capture: (model.find((s) => Array.isArray(s.nitc?.capture))?.nitc.capture || []).filter((p) => p && typeof p.name == "string"),
    fieldList: [...fields.values()],
    fields: fields.size,
    keys: links.length,
    ap: links.length * GAME.apMake.link + fields.size * GAME.apMake.field,
    pinned: links.filter((e) => e.pin).length,
    overLimit: list.filter((p) => p.out > GAME.outLinks).length,
    short: list.filter((p) => p.reach === !1).length,
    loose: list.filter((p) => !p.onPortal).length
  };
  return r.order = orderSteps(r, data), r.preparation = capturePreview(r, data, me.agent?.faction), r;
}
function cleanNitc(it) {
  let n = it.type === "polygon" ? it.latLngs.length : it.latLngs.length - 1, out = {}, take = (k, ok) => {
    let a = it.nitc?.[k];
    Array.isArray(a) && a.length === n && a.every((x) => x == null || ok(x)) && a.some((x) => x != null) && (out[k] = a.map((x) => x ?? null));
  };
  if (take("dir", (x) => x === 0 || x === 1), take("step", (x) => Number.isInteger(x) && x > 0), take("seq", (x) => Number.isInteger(x) && x > 0), take("live", (x) => x === !0), Array.isArray(it.nitc?.capture) && it.nitc.capture.length <= 3e3) {
    let capture = it.nitc.capture.filter((p) => validPoint(p) && typeof p.id == "string" && p.id && typeof p.name == "string").map(({ id, name, lat, lng }) => ({ id, name, lat, lng }));
    capture.length && (out.capture = capture);
  }
  return Object.keys(out).length ? out : void 0;
}
function holdOf(p) {
  let mine = me.agent?.faction;
  return !mine || !p.onPortal || !p.faction ? null : p.faction === mine ? "mine" : p.faction === "neu" ? "neu" : "enemy";
}
export {
  cleanNitc,
  linkPlan,
  normalizeArea
};
