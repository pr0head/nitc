// The steps, the directions and the revision of a plan as at 242fe5a, before the calculated
// order: made by esbuild of that commit, not to be edited. For checking that a plan without it is read as then.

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
  sbulOutLinks: 8,
  // more of them with each SoftBank Ultra Link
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
var rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;
var vec = (lat, lng) => {
  let p = rad(lat), l = rad(lng);
  return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
};
function angle(a, b) {
  let dp = rad(b[0] - a[0]), dl = rad(b[1] - a[1]), h = Math.sin(dp / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dl / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
var cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], EPS_END = 0.01 / 6378137, EPS_PAR = 1e-9;
function greatArc(a, b) {
  let A = vec(a[0], a[1]), B = vec(b[0], b[1]), N = cross(A, B), n = Math.hypot(N[0], N[1], N[2]) || 1;
  return { a, b, A, B, N: [N[0] / n, N[1] / n, N[2] / n] };
}
var inside = (p, P) => dot(cross(p.A, P), p.N) > EPS_END && dot(cross(P, p.B), p.N) > EPS_END, same = (U, V) => Math.abs(U[0] - V[0]) < 1e-9 && Math.abs(U[1] - V[1]) < 1e-9 && Math.abs(U[2] - V[2]) < 1e-9;
function arcsCross(p, q) {
  if (same(p.A, q.A) || same(p.A, q.B) || same(p.B, q.A) || same(p.B, q.B)) return null;
  let L = cross(p.N, q.N), len = Math.hypot(L[0], L[1], L[2]);
  if (len < EPS_PAR) return null;
  for (let s of [1, -1]) {
    let P = [s * L[0] / len, s * L[1] / len, s * L[2] / len];
    if (!inside(p, P) || !inside(q, P)) continue;
    let lng = deg(Math.atan2(P[1], P[0]));
    return [deg(Math.asin(Math.max(-1, Math.min(1, P[2])))), lng + 360 * Math.round((p.a[1] - lng) / 360)];
  }
  return null;
}
var distanceM = (a, b) => angle(a, b) * 6378137;

// src/game/link-rules.js
var BASE_LINK_RANGE_M = GAME.linkRangeBaseM, BASE_OUTGOING_LIMIT = GAME.outLinks, linkRangeM = (level, base = BASE_LINK_RANGE_M) => base * level ** 4;
var latLng = ({ lat, lng }) => [lat, lng], validPoint = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng), coordKey = (p) => (+p.lat).toFixed(7) + "," + (+p.lng).toFixed(7), pairKey = (a, b) => a < b ? a + "|" + b : b + "|" + a, linkKey = (a, b) => pairKey(coordKey(a), coordKey(b)), pointSetKey = (points) => points.map(coordKey).sort().join("|"), rad2 = Math.PI / 180, cross2 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot2 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], length = (v) => Math.hypot(...v), EDGE_EPS = 1e-9;
function pointVector(p) {
  let phi = p.lat * rad2, lambda = p.lng * rad2, c = Math.cos(phi);
  return [c * Math.cos(lambda), c * Math.sin(lambda), Math.sin(phi)];
}
function fieldTest(vertices, { includeBoundary = !1, vector = pointVector } = {}) {
  let [a, b, c] = vertices.map(vector), edges = [cross2(a, b), cross2(b, c), cross2(c, a)], sign = Math.sign(dot2(edges[0], c)), norms = edges.map(length);
  if (!sign || norms.some((n) => n < EDGE_EPS)) return () => !1;
  let [u, v, w] = edges.map((e, i) => e.map((x) => x * sign / norms[i])), min = includeBoundary ? -EDGE_EPS : EDGE_EPS;
  return (p) => {
    let x = vector(p);
    return dot2(u, x) > min && dot2(v, x) > min && dot2(w, x) > min;
  };
}
var fieldBank = (a, b, p) => Math.sign(dot2(greatArc(latLng(a), latLng(b)).N, pointVector(p)));
function fieldSize(vertices) {
  let [a, b, c] = vertices.map(pointVector), triple = dot2(a, cross2(sub(b, a), sub(c, a)));
  return 2 * Math.atan2(Math.abs(triple), 1 + dot2(a, b) + dot2(b, c) + dot2(c, a));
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
  let coverTests = active.map((vertices) => fieldTest(vertices)), covered = new Set(plan.portals.filter((p) => coverTests.some((fn) => fn(p))).map((p) => p.key)), own = new Set(plan.links.map((e) => e.id)), shown = new Set(active.map(stamp)), whole = (ps, since) => ps.some((p) => (data.whole?.(p.key) ?? 0) >= since), never = (ps, ids) => ids.every((id) => initial.has(id)) && !shown.has(stamp(ps)) && whole(ps, Math.max(1, ...ids.map((id) => data.since?.(id) ?? 0))), fields = new Map((plan.fieldList || []).filter((f) => !never(f.ps, f.edges)).map((f) => [stamp(f.ps), { ...f }]));
  for (let e of plan.links) {
    let stands = initial.has(e.id), left = adj.get(e.from.key), right = adj.get(e.to.key);
    if (!left || !right) continue;
    let small = left.size <= right.size ? left : right, large = small === left ? right : left;
    for (let [k, { p, id }] of small) {
      let match = large.get(k);
      if (!match || stands && !(own.has(id) && own.has(match.id) && initial.has(id) && initial.has(match.id))) continue;
      let ps = [e.from, e.to, p], key = stamp(ps);
      stands && never(ps, [e.id, id, match.id]) || !fields.has(key) && fieldSize(ps) > 1e-18 && fields.set(key, { ps, edges: [e.id, id, match.id], implicit: !0 });
    }
  }
  let all = [...fields.values()];
  for (let f of all) f.over = plan.portals.filter(fieldTest(f.ps));
  return { fields: all, initial, covered };
}

// src/plugins/draw-linkorder.js
var far = (a, b) => distanceM([a.lat, a.lng], [b.lat, b.lng]);
function fieldsByLink(fields) {
  let out = /* @__PURE__ */ new Map();
  for (let f of fields) for (let id of f.edges)
    out.has(id) || out.set(id, []), out.get(id).push(f);
  return out;
}
function throwLinks(links, done, byLink) {
  let made = [], lost = [];
  for (let e of links) {
    if (done.has(e.id)) continue;
    done.add(e.id);
    let fresh = (byLink.get(e.id) ?? []).filter((f) => !f.gone && f.edges.every((id) => done.has(id)) && !made.includes(f) && !lost.includes(f));
    if (!fresh.length) continue;
    let closing = closedFields(e, fresh);
    made.push(...closing.made), lost.push(...closing.lost);
  }
  return { made, lost };
}
function orderSteps(r, data, thrown = [], { start = null, end = null } = {}) {
  let { fields, initial, covered: seen } = linkWorld(r, data), byLink = fieldsByLink(fields), known2 = new Map(r.links.map((e) => [e.id, e])), marked = [...thrown].filter((id) => known2.has(id)), mark = new Map(marked.map((id, i) => [id, i])), covered = new Set(seen), standing = new Set([...initial].filter((id) => !mark.has(id)));
  for (let f of throwLinks(marked.map((id) => known2.get(id)), standing, byLink).made) for (let p of f.over) covered.add(p.key);
  for (let id of marked) initial.add(id);
  let sortLinks = (x, y) => (x.seq ?? 1 / 0) - (y.seq ?? 1 / 0) || y.len - x.len, under = new Map(r.portals.map((p) => [p, []]));
  for (let f of fields) for (let p of f.over) under.get(p).push(f);
  let manual = r.links.some((e) => e.step != null), steps = [], byNum = /* @__PURE__ */ new Map();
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
  let done = /* @__PURE__ */ new Set([...initial, ...steps.flatMap((s) => s.links.map((e) => e.id))]), closed = (f) => f.edges.every((id) => done.has(id)), open = (e) => (byLink.get(e.id) ?? []).filter((f) => !closed(f)).length, rest = [...loose.values()].sort((x, y) => x.portal.key < y.portal.key ? -1 : 1);
  for (let s of rest) s.links.sort(sortLinks);
  let latest = (s) => Math.max(...s.links.map((e) => mark.get(e.id) ?? -1)), gone = rest.filter((s) => s.links.every((e) => mark.has(e.id))).sort((x, y) => latest(x) - latest(y)), begun = rest.filter((s) => marked.length && !gone.includes(s) && latest(s) === marked.length - 1);
  for (let s of [...gone, ...begun]) {
    steps.push(s);
    for (let e of s.links) done.add(e.id);
  }
  rest = rest.filter((s) => !steps.includes(s));
  let last = steps.at(-1)?.portal || null;
  if (start && !steps.length) {
    let first = rest.find((s) => s.portal.key === start);
    if (first) {
      steps.push(first);
      for (let e of first.links) done.add(e.id);
      rest = rest.filter((s) => s !== first);
    }
    last = r.portals.find((p) => p.key === start) || null;
  }
  for (; rest.length; ) {
    let left = new Set(rest.map((s) => s.portal)), able = rest.length > 1 && end !== start ? rest.filter((s) => s.portal.key !== end) : rest, free = able.filter((s) => !covered.has(s.portal.key) && !under.get(s.portal).some(closed)), safe = free.filter((s) => {
      let ids = new Set(s.links.map((e) => e.id));
      return !s.links.some((e) => byLink.get(e.id)?.some((f) => f.over.length && !closed(f) && f.edges.every((id) => done.has(id) || ids.has(id)) && f.over.some((p) => left.has(p) && p !== s.portal)));
    }), loses = (s) => throwLinks(s.links, new Set(done), byLink).lost.length, whole = safe.filter((s) => !loses(s)), pool = whole.length ? whole : safe.length ? safe : free.length ? free : able, score = (s) => [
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
    s.bad = pending && covered.has(s.portal.key) ? { by: null, ...seen.has(s.portal.key) ? {} : { marks: !0 } } : pending && f ? { by: at.get(f) } : null;
    let { made, lost } = throwLinks(s.links, done, byLink);
    for (let x of lost) x.gone = !0;
    s.fields = made, s.lost = lost, lostAll.push(...lost.filter((x) => !x.implicit));
    for (let x of made) at.set(x, s.n);
  });
  for (let f of fields) delete f.gone;
  return { steps, manual, lost: lostAll.length };
}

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

// src/plugins/link-directions.js
function directLinks(links, portals, { hold, stands = () => !1, ours, reach: reach2, limit, roles }) {
  let count = (e, n) => {
    e.from.out += n, e.to.inc += n;
  }, wants = (p, q) => roles?.get(p.key) === "out" || roles?.get(q.key) === "in", far3 = (p, q, len) => reach2(p, len) === !1 && reach2(q, len) !== !1;
  for (let e of links) {
    let by = hold?.get(e.id), held = by === e.a.key ? [e.a, e.b] : by === e.b.key ? [e.b, e.a] : null;
    if (e.pin) [e.from, e.to] = e.pin === e.a ? [e.a, e.b] : [e.b, e.a];
    else if (wants(e.a, e.b) !== wants(e.b, e.a))
      e.role = !0, [e.from, e.to] = wants(e.a, e.b) ? [e.a, e.b] : [e.b, e.a];
    else if (held && (stands(e.id) || !far3(...held, e.len)))
      e.held = !0, [e.from, e.to] = held;
    else {
      let aFirst = e.a.deg !== e.b.deg ? e.a.deg < e.b.deg : ours(e.a) !== ours(e.b) ? !ours(e.a) : e.a.key < e.b.key;
      [e.from, e.to] = aFirst ? [e.a, e.b] : [e.b, e.a], far3(e.from, e.to, e.len) && ([e.from, e.to] = [e.to, e.from]);
    }
    count(e, 1);
  }
  let turns = (e) => !e.pin && !(e.held && stands(e.id)) && e.to.out < limit && reach2(e.to, e.len) !== !1;
  for (let guard = links.length * 2; guard > 0; guard--) {
    let over = portals.find((p) => p.out > limit && links.some((e2) => e2.from === p && turns(e2)));
    if (!over) break;
    let e = links.filter((x) => x.from === over && turns(x)).sort((x, y) => !!x.held - !!y.held || !!x.role - !!y.role || x.to.out - y.to.out)[0];
    count(e, -1), e.held = !1, [e.from, e.to] = [e.to, e.from], count(e, 1);
  }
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

// src/plugins/plan-format.js
var VERSION = 2, TYPES = { own: "Свой рисунок", star: "Звезда", nest: "Матрёшка", max: "Максимум полей" }, DEF_COLOR = "#a24ac3", NAME_MAX = 80, NOTE_MAX = 1e3, PAST_MAX = 20, TEXT_MAX = 5 * 1024 * 1024, SHAPES_MAX = 1e3, LINKS_MAX = 1e3, VERTICES_MAX = 4e3, ID = /^p[a-z0-9]{8,30}$/, REV = /^[a-z0-9]{1,16}$/, COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([\d\s.,%/+-]+\))$/i, validId = (id) => typeof id == "string" && ID.test(id);
function cleanText(value, max, lines = !1) {
  return typeof value != "string" ? "" : value.replace(/\r\n?/g, `
`).replace(lines ? /\t/g : /[\t\n]/g, " ").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, "").trim().slice(0, max).replace(/[\ud800-\udbff]$/, "").trimEnd();
}
var validColor = (c) => typeof c == "string" && c.length <= 40 && COLOR.test(c), cleanColor = (c) => validColor(c) ? c : DEF_COLOR;
function cleanNitc(it) {
  let n = it.type === "polygon" ? it.latLngs.length : it.latLngs.length - 1, out = {}, take = (k, ok) => {
    let a = it.nitc?.[k];
    Array.isArray(a) && a.length === n && a.every((x) => x == null || ok(x)) && a.some((x) => x != null) && (out[k] = a.map((x) => x ?? null));
  };
  if (take("dir", (x) => x === 0 || x === 1), take("step", (x) => Number.isInteger(x) && x > 0), take("seq", (x) => Number.isInteger(x) && x > 0), take("live", (x) => x === !0), take("ink", validColor), Array.isArray(it.nitc?.capture) && it.nitc.capture.length <= 3e3) {
    let capture = it.nitc.capture.filter((p) => validPoint(p) && typeof p.id == "string" && p.id && p.id.length <= 64 && typeof p.name == "string" && p.name.length <= 200).map(({ id, name, lat, lng }) => ({ id, name, lat, lng }));
    capture.length && (out.capture = capture);
  }
  return Object.keys(out).length ? out : void 0;
}
function validShape(it) {
  return !!it && (it.type === "polyline" || it.type === "polygon") && Array.isArray(it.latLngs) && it.latLngs.length >= (it.type === "polyline" ? 2 : 3) && it.latLngs.every((c) => validPoint(c) && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 360);
}
function cleanShape(it, color = DEF_COLOR) {
  if (!validShape(it)) return null;
  let polygon = it.type === "polygon", nitc = cleanNitc(it), all = it.latLngs.map(({ lat, lng }) => ({ lat: +lat.toFixed(7), lng: +lng.toFixed(7) })), same2 = (a, b) => a.lat === b.lat && a.lng === b.lng, kept = all.map((p, i) => i).filter((i) => !polygon && i === all.length - 1 || !same2(all[i], all[(i + 1) % all.length]));
  if (kept.length < (polygon ? 3 : 2)) return null;
  let out = { type: it.type, color: cleanColor(it.color ?? color), latLngs: kept.map((i) => all[i]) };
  if (nitc && kept.length < all.length) {
    let sides = polygon ? kept : kept.slice(0, -1);
    for (let k of ["dir", "step", "seq", "live", "ink"])
      nitc[k] && (nitc[k] = sides.map((i) => nitc[k][i])), nitc[k]?.every((x) => x == null) && delete nitc[k];
  }
  return nitc && Object.keys(nitc).length && (out.nitc = nitc), out;
}
function cleanShapes(list2, color) {
  let listed = !1;
  return list2.map((it) => {
    let s = cleanShape(it, color);
    if (!s?.nitc?.capture) return s;
    if (!listed)
      return listed = !0, s;
    let { capture, ...nitc } = s.nitc, { nitc: _, ...rest } = s;
    return Object.keys(nitc).length ? { ...rest, nitc } : rest;
  });
}
function cleanArea(value) {
  let area = normalizeArea(value);
  return area && area.start.length <= 64 && (area.anchor || "").length <= 64 ? area : null;
}
var cleanPast = (past) => Array.isArray(past) ? past.filter((r) => typeof r == "string" && REV.test(r)).slice(-PAST_MAX) : [], cleanType = (type) => typeof type == "string" && Object.hasOwn(TYPES, type) ? type : "own";
function typeByLines(shapes) {
  if (shapes.length < 3 || !shapes.every((s) => s.type === "polygon" && s.latLngs.length === 3)) return "own";
  let rings = shapes.map((s) => new Map(s.latLngs.map((p) => [coordKey(p), p]))), base = [...rings[0]].filter(([k]) => rings.every((r) => r.has(k)));
  if (base.length !== 2 || rings.some((r) => r.size !== 3)) return "own";
  let [[ka, a], [kb, b]] = base, tops = rings.map((r) => [...r].find(([k]) => k !== ka && k !== kb)[1]).map((p) => ({ p, size: fieldSize([a, b, p]) })).sort((x, y) => x.size - y.size);
  return tops.every(({ p }, i) => !i || fieldTest([a, b, p])(tops[i - 1].p)) ? "nest" : "own";
}
function eachSide(shapes, fn) {
  for (let s of shapes) {
    let v = s.latLngs, n = v.length, keys = v.map(coordKey);
    for (let i = 0; i < (s.type === "polygon" ? n : n - 1); i++) {
      let a = keys[i], b = keys[(i + 1) % n];
      a !== b && fn(pairKey(a, b), s, i);
    }
  }
}
function sideCount(shapes) {
  let ids = /* @__PURE__ */ new Set();
  return eachSide(shapes, (id) => ids.add(id)), ids.size;
}
var tooBig = (shapes) => !!overLimit(shapes);
function overLimit(shapes) {
  if (shapes.length > SHAPES_MAX) return [plural(shapes.length, "фигура", "фигуры", "фигур"), SHAPES_MAX];
  let vertices = shapes.reduce((n, s) => n + s.latLngs.length, 0);
  if (vertices > VERTICES_MAX) return [plural(vertices, "вершина", "вершины", "вершин"), VERTICES_MAX];
  let sides = sideCount(shapes);
  return sides > LINKS_MAX ? [linksText(sides), LINKS_MAX] : null;
}
function planParts(shapes) {
  let links = /* @__PURE__ */ new Map();
  return eachSide(shapes, (id, s, i) => {
    if (s.nitc?.live?.[i]) return;
    links.has(id) || links.set(id, { from: null, step: null, seq: null });
    let e = links.get(id), dir = s.nitc?.dir?.[i];
    dir != null && (e.from ??= coordKey(s.latLngs[(i + (dir ? 0 : 1)) % s.latLngs.length])), e.step ??= s.nitc?.step?.[i] ?? null, e.seq ??= s.nitc?.seq?.[i] ?? null;
  }), links;
}
var plural = (n, one, few, many) => {
  let d = n % 10, h = n % 100;
  return n + " " + (d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
}, linksText = (n) => plural(n, "линк", "линка", "линков");
function hashOf(text) {
  let a = 3735928559, b = 1103547991;
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761), b = Math.imul(b ^ c, 1597334677);
  }
  return a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909), b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909), (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
var round6 = (n) => Math.round(n * 1e6) / 1e6, round = (k, v) => (k === "lat" || k === "lng") && typeof v == "number" ? round6(v) : v;
function sentParts(plan) {
  let { shapes, area, note, type, route } = JSON.parse(JSON.stringify({ ...plan, area: plan.area ?? null }, round)), sent = { type: cleanType(type), note: cleanText(note, NOTE_MAX, !0), area: cleanArea(area), shapes: cleanShapes(shapes).filter(Boolean) }, steps = route ? routeOf(route, planParts(sent.shapes)) : null;
  return steps ? { ...sent, route: steps } : sent;
}
function revOf(plan) {
  let { type, note, area, shapes, route } = sentParts(plan);
  return hashOf(JSON.stringify([type, note, area, shapes, ...route ? [route] : []]));
}
function writePlan(plan) {
  let { type, note, area, shapes, route } = sentParts(plan), [first, ...rest] = shapes;
  if (!first) return "[]";
  let meta = { v: VERSION, id: plan.id, type, auto: !!plan.auto, updated: plan.updated, note, area, past: cleanPast(plan.past), ...route && { route } };
  return JSON.stringify([{ ...first, nitc: { ...first.nitc, plan: cleanText(plan.name, NAME_MAX), meta } }, ...rest]);
}
function readPlan(text, { color = DEF_COLOR, now = Date.now() } = {}) {
  let no = (reason) => ({ ok: !1, reason });
  if (text.length > TEXT_MAX) return no("big");
  let arr;
  try {
    arr = JSON.parse(text, round);
  } catch {
    return no("json");
  }
  if (Array.isArray(arr?.plans)) return no("store");
  if (!Array.isArray(arr)) return no("empty");
  let nitc = arr[0]?.nitc, meta = nitc?.meta;
  if (Number.isInteger(meta?.v) && meta.v > VERSION) return no("newer");
  let numbered = Number.isInteger(meta?.v) && validId(meta.id);
  if (arr.length > SHAPES_MAX) return no("big");
  let shapes = cleanShapes(arr, numbered ? DEF_COLOR : color).filter(Boolean), skipped = arr.length - shapes.length;
  if (numbered && skipped) return no("damaged");
  if (!shapes.length) return no("empty");
  if (tooBig(shapes)) return no("big");
  let name = cleanText(nitc?.plan, NAME_MAX), plan = { v: VERSION, id: "", type: "own", name, auto: !name, note: "", created: now, updated: now, view: null, shapes, area: null, past: [] };
  if (numbered) {
    Object.assign(plan, {
      id: meta.id,
      type: cleanType(meta.type),
      auto: !name || meta.auto === !0,
      note: cleanText(meta.note, NOTE_MAX, !0),
      updated: Number.isFinite(meta.updated) && meta.updated > 0 ? Math.min(meta.updated, now) : now,
      area: cleanArea(meta.area),
      past: cleanPast(meta.past)
    });
    let route = cleanRoute(meta.route);
    route && (plan.route = route);
  } else plan.type = typeByLines(shapes);
  return { ok: !0, plan, numbered, skipped };
}

// src/plugins/plan-route.js
var AT_MAX = 3e3, STEPS_MAX = 2e3, ROLES_MAX = 2e3, RAZE_MAX = 500, ID_MAX = 64, NAME_MAX2 = 200, list = (value, max) => Array.isArray(value) ? value.slice(0, max) : [], cut = (n) => +n.toFixed(7), thingKey = (keys) => [...keys].sort().join("|");
function openRoute(value) {
  let out = { points: /* @__PURE__ */ new Map(), steps: null, start: null, end: null, roles: /* @__PURE__ */ new Map(), raze: /* @__PURE__ */ new Map(), skip: /* @__PURE__ */ new Set() };
  if (!value || typeof value != "object") return out;
  let at = list(value.at, AT_MAX).map((p) => {
    if (!validPoint(p) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 360) return null;
    let point = { lat: cut(p.lat), lng: cut(p.lng) }, key2 = coordKey(point), name = cleanText(p.name, NAME_MAX2);
    return typeof p.id == "string" && p.id && p.id.length <= ID_MAX && (point.id = p.id), name && (point.name = name), out.points.has(key2) || out.points.set(key2, point), key2;
  }), key = (i) => Number.isInteger(i) && i >= 0 && i < at.length ? at[i] : null, seen = /* @__PURE__ */ new Set(), ends = 0, steps = [];
  for (let s of list(value.steps, STEPS_MAX)) {
    let p = key(s?.p);
    if (!p || !Array.isArray(s.to)) continue;
    let to = [];
    for (let i of s.to) {
      if (ends >= LINKS_MAX) break;
      let q = key(i), id = q && q !== p && thingKey([p, q]);
      !id || seen.has(id) || (seen.add(id), ends++, to.push(q));
    }
    (to.length || !s.to.length) && steps.push({ p, to });
  }
  steps.length && (out.steps = steps), out.start = key(value.start), out.end = key(value.end);
  for (let r of list(value.roles, ROLES_MAX)) {
    let p = Array.isArray(r) ? key(r[0]) : null;
    p && !out.roles.has(p) && (r[1] === "in" || r[1] === "out") && out.roles.set(p, r[1]);
  }
  for (let r of list(value.raze, RAZE_MAX)) {
    if (!Array.isArray(r) || !Array.isArray(r[0]) || r[0].length !== 2 && r[0].length !== 3) continue;
    let of = r[0].map(key), portal = r[1] === null ? null : key(r[1]);
    of.some((k) => !k) || new Set(of).size !== of.length || r[1] !== null && !of.includes(portal) || out.raze.has(thingKey(of)) || out.raze.set(thingKey(of), { ends: of, portal });
  }
  for (let r of list(value.skip, LINKS_MAX)) {
    let [a, b] = Array.isArray(r) && r.length === 2 ? r.map(key) : [];
    a && b && a !== b && out.skip.add(thingKey([a, b]));
  }
  return out;
}
function packRoute(open) {
  let at = [], index = /* @__PURE__ */ new Map(), out = { at }, num = (key) => {
    if (!index.has(key)) {
      let { lat, lng, id, name } = open.points.get(key);
      index.set(key, at.length), at.push({ lat, lng, ...id && { id }, ...name && { name } });
    }
    return index.get(key);
  };
  return open.steps?.length && (out.steps = open.steps.map(({ p, to }) => ({ p: num(p), to: to.map(num) }))), open.start && (out.start = num(open.start)), open.end && (out.end = num(open.end)), open.roles.size && (out.roles = [...open.roles].map(([p, role]) => [num(p), role])), open.raze.size && (out.raze = [...open.raze.values()].map(({ ends, portal }) => [ends.map(num), portal === null ? null : num(portal)])), open.skip.size && (out.skip = [...open.skip].map((id) => id.split("|").map(num))), at.length ? out : null;
}
var cleanRoute = (value) => packRoute(openRoute(value));
function changeRoute(route, fn) {
  let open = openRoute(route);
  return fn(open, (p) => {
    let key = coordKey(p);
    return open.points.has(key) || open.points.set(key, { lat: cut(p.lat), lng: cut(p.lng), ...p.id && { id: p.id }, ...p.name && { name: p.name } }), key;
  }), packRoute(open);
}
function routeOf(route, ids) {
  return changeRoute(route, (open) => {
    open.steps = open.steps?.map(({ p, to }) => ({ p, to: to.filter((q) => ids.has(thingKey([p, q]))), stop: !to.length })).filter((s) => s.stop || s.to.length) ?? null, open.skip = new Set([...open.skip].filter((id) => ids.has(id)));
  });
}
function orderOf(shapes, route) {
  let links = /* @__PURE__ */ new Map(), stops = /* @__PURE__ */ new Map(), { steps } = openRoute(route);
  if (steps) {
    let seq = 0;
    return steps.forEach(({ p, to }, i) => {
      !to.length && !stops.has(p) && stops.set(p, i + 1);
      for (let q of to) links.set(thingKey([p, q]), { step: i + 1, seq: ++seq });
    }), { own: !0, links, stops };
  }
  return eachSide(shapes, (id, s, i) => {
    let step = s.nitc?.step?.[i] ?? null, seq = s.nitc?.seq?.[i] ?? null;
    if (step == null && seq == null) return;
    let e = links.get(id) || { step: null, seq: null };
    links.set(id, { step: e.step ?? step, seq: e.seq ?? seq });
  }), { own: [...links.values()].some((e) => e.step != null), links, stops };
}
function number(shapes, links) {
  let rows = new Map(shapes.map((s) => {
    let n = s.type === "polygon" ? s.latLngs.length : s.latLngs.length - 1;
    return [s, { step: new Array(n).fill(null), seq: new Array(n).fill(null) }];
  }));
  return eachSide(shapes, (id, s, i) => {
    let e = links.get(id), row = rows.get(s);
    e && !s.nitc?.live?.[i] && (row.step[i] = e.step, row.seq[i] = e.seq);
  }), shapes.map((s) => {
    let { nitc: was, ...rest } = s, { step: _, seq: __, ...nitc } = was || {};
    for (let [k, row] of Object.entries(rows.get(s))) row.some((x) => x != null) && (nitc[k] = row);
    return { ...rest, ...Object.keys(nitc).length ? { nitc } : {} };
  });
}
function pinOrder(shapes, route, steps) {
  let next = changeRoute(route, (open, note) => {
    open.steps = steps?.length ? steps.map(({ p, to }) => ({ p: note(p), to: to.map(note) })) : null;
  });
  return { route: next, shapes: next?.steps ? copyOrder(shapes, next) : number(shapes, /* @__PURE__ */ new Map()) };
}
var copyOrder = (shapes, route) => route?.steps ? number(shapes, orderOf([], route).links) : shapes;

// src/plugins/area-rules.js
function reusableAreaEdges(data, faction) {
  let edges = /* @__PURE__ */ new Set(), add = (a, b, team) => {
    validPoint(a) && validPoint(b) && (faction ? team === faction : !team) && edges.add(linkKey(a, b));
  };
  for (let l of data.links || []) add(l.a, l.b, l.faction);
  for (let f of data.fields || []) f.v?.length === 3 && f.v.forEach((v, i) => add(v, f.v[(i + 1) % 3], f.faction));
  return edges;
}

// src/plugins/link-plan.js
var RANGE8 = linkRangeM(8), AGENTS = (() => {
  let out = [];
  for (let k = 1; k <= 8; k++) {
    let r = [];
    for (let l = 8; l >= 1; l--) for (let i = 0; i < GAME.resoPerAgent[l] * k; i++) r.push(l);
    out.push(r.slice(0, 8).reduce((s, v) => s + v, 0) / 8);
  }
  return out;
})();
var agentsFor = (mean) => AGENTS.findIndex((m) => m >= mean - 1e-9) + 1, RANK = { common: 0, rare: 1, very_rare: 2 }, cost = (ms, m) => [ms.length, ms.filter((x) => x.type === "softbank").length, ms.reduce((s, x) => s + (RANK[x.rarity] ?? 1), 0), m], less = (a, b) => {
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
function planLinks(model, data, { faction = null, hold, route = null, stands = () => !1 } = {}) {
  let { roles, skip: said } = openRoute(route), skip = new Set([...said].filter((id) => !stands(id))), placed = orderOf(model, route).links;
  for (let p of data.corners || []) Number.isFinite(p.lat) && !known.get(coordKey(p))?.name && known.set(coordKey(p), p);
  for (let p of data.portals) Number.isFinite(p.lat) && known.set(coordKey(p), p);
  let observed = new Map([...data.corners || [], ...data.portals].filter((p) => Number.isFinite(p.lat)).map((p) => [coordKey(p), p])), portals = /* @__PURE__ */ new Map(), portal = (v) => {
    let k = coordKey(v);
    if (!portals.has(k)) {
      let p = known.get(k), now = observed.get(k);
      portals.set(k, {
        key: k,
        lat: +v.lat,
        lng: +v.lng,
        id: p?.id,
        name: p?.name || "",
        faction: now?.faction,
        // a level counts once all 8 resonators stand: an incomplete portal can't link
        level: now?.level && now.resoCount === 8 ? now.level : 0,
        onPortal: !!p,
        observed: now?.resoCount != null,
        resos: now?.resoCount ?? null,
        // null: a link end seen from afar, count unknown
        deg: 0,
        inc: 0,
        out: 0,
        longest: 0
      });
    }
    return portals.get(k);
  }, edges = /* @__PURE__ */ new Map(), fields = /* @__PURE__ */ new Map(), existing = model.some((s) => s.nitc?.live) ? reusableAreaEdges(data, faction) : /* @__PURE__ */ new Set();
  for (let s of model) {
    let v = s.latLngs, n = v.length, m = s.type === "polygon" ? n : n - 1;
    for (let i = 0; i < m; i++) {
      let a = portal(v[i]), b = portal(v[(i + 1) % n]);
      if (a === b) continue;
      let id = pairKey(a.key, b.key);
      if (s.nitc?.live?.[i] && existing.has(id)) continue;
      let d = s.nitc?.dir?.[i], e = edges.get(id);
      e || (e = { id, a, b, len: distanceM([a.lat, a.lng], [b.lat, b.lng]), sides: [], pin: null, step: placed.get(id)?.step ?? null, seq: placed.get(id)?.seq ?? null }, edges.set(id, e), a.deg++, b.deg++), e.sides.push({ s, i, first: a }), e.pin == null && (d === 0 || d === 1) && (e.pin = d === 1 ? a : b);
    }
    if (s.type === "polygon" && n === 3) {
      let ps = v.map(portal), ks = ps.map((p) => p.key), id = ks.slice().sort().join("|");
      if (new Set(ks).size === 3 && !fields.has(id)) {
        let eid = (x, y) => pairKey(x.key, y.key);
        fields.set(id, { ps, edges: [eid(ps[0], ps[1]), eid(ps[1], ps[2]), eid(ps[2], ps[0])] });
      }
    }
  }
  let links = [...edges.values()].filter((e) => !skip.has(e.id)), skipped = [...edges.values()].filter((e) => skip.has(e.id));
  directLinks(links, [...portals.values()], { hold, stands, roles, ours: (p) => holdOf(p, faction) === "mine", reach, limit: GAME.outLinks });
  for (let e of links) e.from.longest = Math.max(e.from.longest, e.len);
  let list2 = [...portals.values()].sort((x, y) => y.inc - x.inc || y.out - x.out || y.longest - x.longest), top = Math.max(0, ...list2.map((p) => p.deg));
  for (let p of list2)
    p.anchor = p.deg >= 3 && p.deg * 2 >= top, p.need = p.longest ? need(p.longest) : null, p.reach = p.longest ? reach(p, p.longest) : !0;
  let fieldList = [...fields.values()].filter((f) => !f.edges.some((id) => skip.has(id)));
  return {
    portals: list2,
    links,
    skipped,
    capture: (model.find((s) => Array.isArray(s.nitc?.capture))?.nitc.capture || []).filter((p) => p && typeof p.name == "string"),
    fieldList,
    keys: links.length,
    pinned: links.filter((e) => e.pin).length,
    overLimit: list2.filter((p) => p.out > GAME.outLinks).length,
    short: list2.filter((p) => p.reach === !1).length,
    loose: list2.filter((p) => !p.onPortal).length
  };
}
function holdOf(p, mine) {
  return !mine || !p.onPortal || !p.faction ? null : p.faction === mine ? "mine" : p.faction === "neu" ? "neu" : "enemy";
}

// src/plugins/plan-steps.js
var far2 = (a, b) => distanceM(latLng(a), latLng(b)), arcOf = (a, b) => greatArc(latLng(a), latLng(b)), pointAt = (key) => {
  let [lat, lng] = key.split(",").map(Number);
  return { lat, lng };
}, linksOf = /* @__PURE__ */ new WeakMap();
function mapLinks(data) {
  let out = linksOf.get(data);
  if (out) return out;
  let seen = /* @__PURE__ */ new Set();
  out = [];
  let add = (a, b, faction) => {
    if (!validPoint(a) || !validPoint(b)) return;
    let key = linkKey(a, b);
    seen.has(key) || coordKey(a) === coordKey(b) || (seen.add(key), out.push({ key, a, b, faction, arc: arcOf(a, b) }));
  };
  for (let l of data.links) add(l.a, l.b, l.faction);
  for (let f of data.fields) f.v.length === 3 && f.v.forEach((v, i) => add(v, f.v[(i + 1) % 3], f.faction));
  return linksOf.set(data, out), out;
}
function greedyCover(things, cost2) {
  let rest = things, ids = [], c = 0;
  for (; rest.length; ) {
    let deg2 = /* @__PURE__ */ new Map();
    for (let e of rest) for (let k of e) deg2.set(k, (deg2.get(k) || 0) + 1);
    let w = null;
    for (let [k, d] of deg2)
      (w == null || d > deg2.get(w) || d === deg2.get(w) && cost2(k) < cost2(w)) && (w = k);
    ids.push(w), c += cost2(w), rest = rest.filter((e) => !e.includes(w));
  }
  return { ids, n: ids.length, c };
}
function matching(things) {
  let used = /* @__PURE__ */ new Set(), m = 0;
  for (let e of things) if (!e.some((k) => used.has(k))) {
    for (let k of e) used.add(k);
    m++;
  }
  return m;
}
function coverOf(things, cost2) {
  let best = greedyCover(things, cost2), budget = 5e4, set = [];
  return function search(rest, c) {
    if (!rest.length) {
      (set.length < best.n || set.length === best.n && c < best.c) && (best = { ids: set.slice(), n: set.length, c });
      return;
    }
    if (--budget < 0) return;
    let lb = set.length + matching(rest);
    if (lb > best.n || lb === best.n && c >= best.c) return;
    let deg2 = (w) => rest.reduce((s, e) => s + e.includes(w), 0);
    for (let w of [...rest[0]].map((k) => [k, deg2(k)]).sort((x, y) => y[1] - x[1]).map(([k]) => k))
      set.push(w), search(rest.filter((e) => !e.includes(w)), c + cost2(w)), set.pop();
  }(things, 0), best.ids;
}
function planSteps(input) {
  let { shapes, route = null, thrown = [], tasks = /* @__PURE__ */ new Map(), hold, faction = null, data, stock = () => null, naming = () => "" } = input, open = openRoute(route), list2 = orderOf(shapes, route), seenLinks = mapLinks(data), at = new Map(seenLinks.map((q) => [q.key, q])), byHand = (key) => ["hand", "sure"].includes(tasks.get(key)?.state), down = /* @__PURE__ */ new Map(), turned = /* @__PURE__ */ new Set();
  for (let [key, { state, ends, info }] of tasks) {
    if (state !== "hand" || !ends?.length) continue;
    let p = key.slice(key.indexOf(":") + 1);
    down.set(p, /* @__PURE__ */ new Set([...down.get(p) ?? [], ...ends])), info?.kind === "virus" && turned.add(p);
  }
  let touches = (id, set) => id.split("|").some((k) => set.has(k)), alien = (id) => !!faction && at.has(id) && at.get(id).faction !== faction && !byHand(id), marked = [...thrown].filter((id) => !alien(id)), marks = new Set(marked), isUp = (id) => marks.has(id) || at.has(id) && !alien(id) && !touches(id, turned), plan = planLinks(shapes, data, { faction, hold, route, stands: isUp }), wanting = /* @__PURE__ */ new Map(), portals = new Map(plan.portals.map((p) => [p.key, p])), ids = new Set(plan.links.map((e) => e.id)), nameAt = (key, p) => portals.get(key)?.name || data.names?.get(key) || open.points.get(key)?.name || naming(p) || "";
  for (let p of plan.portals)
    p.name ||= nameAt(p.key, p), p.bare = !p.onPortal && !!data.whole?.(p.key);
  let place = (p) => {
    let key = coordKey(p);
    return portals.get(key) ?? { key, id: p.id, lat: p.lat, lng: p.lng, name: nameAt(key, p), outside: !0 };
  }, things = [], fallen = (id, ends) => ends.some((p) => down.get(p.key)?.has(id)), add = (t) => {
    fallen(t.id, t.ends) || things.push(t);
  };
  for (let q of seenLinks) {
    if (ids.has(q.key)) continue;
    let over = plan.links.filter((e) => arcsCross(e.arc ??= arcOf(e.a, e.b), q.arc)).map((e) => e.id);
    over.length && add({ id: q.key, field: !1, faction: q.faction, ends: [q.a, q.b].map(place), over });
  }
  let drawn = /* @__PURE__ */ new Set([...ids, ...plan.skipped.map((e) => e.id)]), shut = null, closed = () => shut ??= new Map(data.fields.filter((f) => f.v?.length === 3 && f.v.every(validPoint)).map((f) => [pointSetKey(f.v), f.faction === faction && f.v.every((v, i) => drawn.has(linkKey(v, f.v[(i + 1) % 3])))]));
  for (let f of data.fields) {
    if (f.v?.length !== 3 || !f.v.every(validPoint) || f.faction === faction && f.v.every((v, i) => drawn.has(linkKey(v, f.v[(i + 1) % 3])))) continue;
    let under = new Set(plan.portals.filter(fieldTest(f.v)).map((p) => p.key)), over = under.size ? plan.links.filter((e) => under.has(e.from.key)).map((e) => e.id) : [];
    over.length && add({ id: pointSetKey(f.v), field: !0, faction: f.faction, ends: f.v.map(place), over, under });
  }
  let virus = /* @__PURE__ */ new Set(), hurdles, throws, leaving;
  for (let grown = !0; grown; ) {
    let falls = (e) => virus.has(e.a.key) || virus.has(e.b.key);
    throws = plan.links.filter((e) => !isUp(e.id) || falls(e));
    let left = new Set(throws.map((e) => e.id));
    hurdles = things.map((t) => ({ ...t, over: t.over.filter((id) => left.has(id)) })).filter((t) => t.over.length).map((t) => ({ ...t, mine: !!faction && t.faction === faction, said: open.raze.has(t.id) ? open.raze.get(t.id).portal : void 0, portal: null }));
    let before = virus.size;
    for (let h of hurdles) h.mine && h.said && virus.add(h.said);
    grown = virus.size > before;
  }
  let side = (p) => virus.has(p.key) || turned.has(p.key) ? "enemy" : holdOf(p, faction), targets = plan.capture.filter(validPoint).map((c) => {
    let now = [...data.portals, ...data.corners || []].find((p) => validPoint(p) && coordKey(p) === coordKey(c));
    return { portal: { ...place(c), id: c.id, name: nameAt(coordKey(c), c) || c.name }, side: turned.has(coordKey(c)) ? "enemy" : holdOf({ onPortal: !0, faction: now?.faction }, faction) };
  });
  leaving = new Set(throws.flatMap((e) => [e.from, e.to]).filter((p) => ["neu", "enemy"].includes(side(p))).map((p) => p.key));
  for (let t of targets) t.side && t.side !== "mine" && leaving.add(t.portal.key);
  let razed = new Set(faction ? hurdles.filter((h) => !h.mine && h.said).map((h) => h.said) : []), foreign = hurdles.filter((h) => faction && !h.mine && h.said === void 0), sources = throws.map((e) => e.from), near = /* @__PURE__ */ new Map(), cost2 = (key) => {
    if (!near.has(key)) {
      let p = hurdles.flatMap((h) => h.ends).find((q) => q.key === key);
      near.set(key, Math.min(...sources.map((q) => far2(p, q))));
    }
    return near.get(key);
  }, free = foreign.filter((h) => !h.ends.some((p) => leaving.has(p.key) || razed.has(p.key)));
  for (let key of coverOf(free.map((h) => h.ends.map((p) => p.key)), cost2)) razed.add(key);
  let goes = (key) => leaving.has(key) || razed.has(key) || virus.has(key) || down.has(key);
  for (let h of hurdles)
    h.others = !!faction && h.said === null, h.from = !faction || h.others ? [] : h.ends.map((p) => p.key).filter((k) => h.mine ? virus.has(k) : leaving.has(k) || razed.has(k) || virus.has(k));
  let others = new Set(hurdles.filter((h) => h.others).map((h) => h.id)), stays = (v, id) => !others.has(id) && !v.some((p) => goes(coordKey(p))), after = {
    links: data.links.filter((l) => validPoint(l.a) && validPoint(l.b) && stays([l.a, l.b], linkKey(l.a, l.b)) && !(ids.has(linkKey(l.a, l.b)) && alien(linkKey(l.a, l.b)))),
    fields: data.fields.filter((f) => f.v?.length === 3 && f.v.every(validPoint) && stays(f.v, pointSetKey(f.v))),
    whole: data.whole,
    since: data.since
  }, todo = new Set(throws.map((e) => e.id)), up = [.../* @__PURE__ */ new Set([...marked, ...seenLinks.map((q) => q.key)])].filter((id) => ids.has(id) && !todo.has(id)), order = orderSteps(plan, after, up, { start: open.start, end: open.end }), world = linkWorld(plan, after), standing = new Set(plan.links.filter((e) => !todo.has(e.id)).map((e) => e.id)), touching = (keys) => throws.filter((e) => keys.has(e.from.key) || keys.has(e.to.key)).map((e) => e.id), needs = /* @__PURE__ */ new Map(), need2 = (portal, task, of) => {
    needs.has(portal.key) || needs.set(portal.key, { portal, tasks: [], ids: /* @__PURE__ */ new Set() });
    let n = needs.get(portal.key);
    task && n.tasks.push(task);
    for (let id of of) n.ids.add(id);
  };
  if (faction) {
    for (let key of virus) {
      let beside = seenLinks.filter((q) => coordKey(q.a) === key || coordKey(q.b) === key).flatMap((q) => [coordKey(q.a), coordKey(q.b)]), portal = place(hurdles.flatMap((h) => h.ends).find((p) => p.key === key)), going = plan.links.filter((e) => isUp(e.id) && (e.a.key === key || e.b.key === key)), to = going.map((e) => e.a.key === key ? e.b : e.a), lids = plan.links.filter((e) => isUp(e.id) && to.includes(e.a) && to.includes(e.b)).map((e) => fieldTest([portal, e.a, e.b]));
      need2(portal, { kind: "virus", fall: going.length }, [...touching(/* @__PURE__ */ new Set([key, ...beside])), ...throws.filter((e) => lids.some((over) => over(e.from))).map((e) => e.id)]);
    }
    for (let p of plan.portals) {
      let of = touching(/* @__PURE__ */ new Set([p.key])), s = side(p);
      of.length && (s === "neu" || s === "enemy" ? need2(p, { kind: "own", enemy: s === "enemy", capture: !0, deploy: !0 }, of) : s === "mine" && p.resos != null && p.resos < 8 && need2(p, { kind: "own", enemy: !1, capture: !1, deploy: !0, resos: p.resos }, of));
    }
    for (let { portal, side: s } of targets) {
      if (!s || s === "mine") continue;
      let has = needs.get(portal.key)?.tasks.some((t) => t.kind === "own");
      need2(portal, has ? null : { kind: "own", enemy: s === "enemy", capture: !0, deploy: !1 }, todo);
    }
    for (let key of razed) needs.get(key)?.tasks.some((t) => t.kind === "own") || need2(hurdles.flatMap((h) => h.ends).find((p) => p.key === key), { kind: "raze" }, []);
  }
  let finished = /* @__PURE__ */ new Map(), rank = (t) => t.enemy ? 2 : t.capture ? 1 : 0, finish = (key, t) => {
    finished.has(key) || finished.set(key, []), finished.get(key).push(t);
  };
  for (let [key, n] of needs) for (let t of n.tasks) {
    t.key = (t.kind === "virus" ? "raze" : t.kind) + ":" + key;
    let r = tasks.get(t.key);
    t.kind !== "own" || r?.state !== "hand" || rank(t) > rank(r.info ?? {}) || hurdles.some((h) => h.from.includes(key)) || (n.tasks = n.tasks.filter((x) => x !== t), finish(key, { ...t, ...r.info, mark: r.state, needed: !0 }));
  }
  for (let [key, n] of needs) n.tasks.length || needs.delete(key);
  for (let h of hurdles) h.from = h.from.filter((key) => needs.has(key));
  let crossed = /* @__PURE__ */ new Map(), crosses = (id) => (crossed.has(id) || crossed.set(id, across(id)), crossed.get(id)), across = (id) => {
    let v = id.split("|").map(pointAt);
    if (v.length === 3) return plan.portals.some(fieldTest(v));
    let arc = arcOf(...v);
    return plan.links.some((e) => arcsCross(e.arc ??= arcOf(e.a, e.b), arc));
  }, kept = (needed) => {
    let out = new Map([...finished].map(([key, list3]) => [key, [...list3]]));
    for (let [key, r] of tasks) {
      let i = key.indexOf(":"), p = key.slice(i + 1);
      i < 0 || !r.info || needed.has(key) || out.get(p)?.some((t) => t.key === key) || (r.info.kind === "own" || r.info.kind === "keys" ? !portals.has(p) && !targets.some((t) => t.portal.key === p) : !r.ends?.some(crosses)) || (out.has(p) || out.set(p, []), out.get(p).push({ ...r.info, key, mark: r.state }));
    }
    return out;
  }, spotAt = (key, name = "") => {
    let { lat, lng } = pointAt(key), known2 = data.portals.find((p2) => validPoint(p2) && coordKey(p2) === key), p = targets.find((t) => t.portal.key === key)?.portal ?? place(known2 ?? { lat, lng });
    return p.name ? p : { ...p, name };
  }, auto = !list2.own, begun = standing.size > 0;
  function arrange(base2, spots2) {
    let pos = /* @__PURE__ */ new Map(), left = base2.map((s) => s.links.filter((e) => todo.has(e.id)));
    left.forEach((links, i) => links.forEach((e) => {
      pos.has(e.id) || pos.set(e.id, i);
    }));
    let f = left.findIndex((links) => links.length), steps2 = base2.map((s, i) => ({ ...s, i, todo: left[i], tasks: [] }));
    if (f < 0) return number2(settled(steps2, /* @__PURE__ */ new Set()));
    let first = (of) => {
      let min = 1 / 0;
      for (let id of of) min = Math.min(min, pos.get(id) ?? 1 / 0);
      return min;
    }, jobs = new Map([...needs].map(([key, n]) => [key, { portal: n.portal, tasks: n.tasks.map((t) => ({ ...t })), needed: new Set(n.ids), due: first(n.ids) }])), here = steps2.find((s) => !s.todo.length && s.links.some((e) => e.id === up.at(-1))), ownStep = (key, due2) => steps2.find((s) => (s.todo.length || s === here) && s.i <= due2 && s.portal.key === key), falls = hurdles.filter((h) => h.from.length), due = (key) => jobs.get(key).due, giver = /* @__PURE__ */ new Map(), stands = new Map([...jobs.keys()].map((key) => {
      let k = spots2.findIndex((s) => s.key === key);
      return [key, k < 0 ? ownStep(key, due(key))?.i ?? 1 / 0 : Math.min(spots2[k].at, due(key)) - 1 + (k + 1) / (spots2.length + 1)];
    })), least = (keys, of) => keys.reduce((x, y) => of(y) < of(x) ? y : x);
    for (let h of falls) {
      let set = least(h.from, (key) => stands.get(key)), soonest = least(h.from, due), over = first(h.over);
      giver.set(h, stands.get(set) <= over ? set : h.said && due(soonest) > over ? h.said : soonest);
    }
    let give = () => {
      for (let j of jobs.values()) {
        j.ids = new Set(j.needed);
        for (let t of j.tasks) delete t.ends;
      }
      for (let h of falls) {
        let j = jobs.get(giver.get(h)), task = j.tasks.find((t) => t.kind === "raze" || t.kind === "virus") ?? j.tasks[0];
        for (let id of h.over) j.ids.add(id);
        (task.ends ??= []).push(h);
      }
      for (let j of jobs.values()) j.due = first(j.ids);
    };
    if (give(), faction) {
      let onto = /* @__PURE__ */ new Map();
      for (let links of left) for (let e of links)
        onto.has(e.to.key) || onto.set(e.to.key, []), onto.get(e.to.key).push(e.id);
      for (let [key, of] of onto) {
        let portal = portals.get(key), have = portal.id != null ? stock(portal.id) : null;
        if (have == null || have >= of.length) continue;
        wanting.set(key, of.length - have);
        let short = of.slice(have);
        jobs.has(key) || jobs.set(key, { portal, tasks: [], needed: /* @__PURE__ */ new Set(), ids: /* @__PURE__ */ new Set(), due: 1 / 0 });
        let j = jobs.get(key), t = { key: "keys:" + key, kind: "keys", count: of.length - have, ids: new Set(short), of }, had = tasks.get(t.key)?.info;
        if (had && (!had.of || of.every((id) => had.of.includes(id)))) {
          j.tasks.length || jobs.delete(key);
          continue;
        }
        j.tasks.push(t);
        for (let id of short)
          j.needed.add(id), j.ids.add(id);
        j.due = Math.min(j.due, pos.get(short[0]));
      }
    }
    let begunAs = ({ portal, tasks: list3 }) => [...tasks].find(([key, r]) => r.spot && Array.isArray(r.step) && key.endsWith(":" + portal.key) && list3.some((t) => r.step.includes(t.key)))?.[1].spot, seq = steps2.slice(), stops = [];
    for (let job of jobs.values()) {
      if (!Number.isFinite(job.due)) continue;
      let own = begunAs(job) ? null : ownStep(job.portal.key, job.due);
      if (own) {
        own.tasks = job.tasks, job.step = own;
        continue;
      }
      stops.push(job.step = { portal: job.portal, links: [], todo: [], tasks: job.tasks, ids: job.ids, due: job.due, stop: !0, bad: null, lost: [], spot: spots2.findIndex((s) => s.key === job.portal.key) });
    }
    let before = (i) => seq.findIndex((s) => s === steps2[i]), listed = stops.filter((s) => s.spot >= 0).sort((x, y) => x.spot - y.spot);
    for (let s of listed) {
      let { at: want } = spots2[s.spot];
      s.want = want;
      let next = Math.min(want, s.due);
      seq.splice(next < steps2.length ? before(next) : seq.length, 0, s);
    }
    let starts = auto && !begun ? open.start : null, atWork = [], first0 = () => {
      let stop = seq.findIndex((x) => x.stop);
      return stop < 0 ? before(f) : Math.min(before(f), stop);
    };
    for (let s of stops.filter((x) => x.spot < 0)) {
      let was = begunAs(s);
      if (!was) continue;
      let [link, n] = was, next = seq.findIndex((x) => x.links.some((e) => e.id === link)), gone = new Set([...tasks].filter(([key, x]) => key.includes(":") && x.spot?.[1] < n && !jobs.get(key.slice(key.indexOf(":") + 1))?.step?.stop).map(([, x]) => x.spot[1])).size, at2 = Math.max(first0(), Math.min(n - 1 - gone, next < 0 ? 1 / 0 : next, before(s.due)));
      seq.splice(at2, 0, s), atWork.push(s);
    }
    let [end] = [...tasks].filter(([key, r]) => key.includes(":") && r.spot && !jobs.get(key.slice(key.indexOf(":") + 1))?.step).sort(([, x], [, y]) => y.spot[1] - x.spot[1]), from0 = (j) => {
      if (!end || j !== first0()) return seq[j - 1]?.portal;
      let next = seq.findIndex((x) => x.links.some((e) => e.id === end[1].spot[0]));
      return next >= 0 && next < j ? seq[j - 1]?.portal : pointAt(end[0].slice(end[0].indexOf(":") + 1));
    };
    for (let s of stops.filter((x) => x.spot < 0 && !atWork.includes(x)).sort((x, y) => x.due - y.due)) {
      let to = before(s.due), from = Math.max(first0(), ...atWork.map((x) => seq.indexOf(x) + 1).filter((i) => i <= to));
      if (starts === s.portal.key) {
        seq.splice(from, 0, s);
        continue;
      }
      let start = starts ? seq.findIndex((x) => x.portal.key === starts) : -1;
      start >= 0 && start < to && (from = Math.max(from, start + 1));
      let best = to, least2 = 1 / 0;
      for (let j = from; j <= to; j++) {
        let a = from0(j), b = seq[j].portal, detour = (a ? far2(a, s.portal) : 0) + far2(s.portal, b) - (a ? far2(a, b) : 0);
        detour < least2 - 1e-6 && (least2 = detour, best = j);
      }
      seq.splice(best, 0, s);
    }
    let idle = (t) => !t.ends && (t.kind === "raze" || t.kind === "virus" && !t.fall);
    for (let changed = !0; changed; ) {
      let place2 = new Map(seq.map((s, i) => [s, i]));
      for (let h of falls) giver.set(h, least(h.from.filter((key) => jobs.get(key).step), (key) => place2.get(jobs.get(key).step)));
      give(), changed = !1;
      for (let j of jobs.values()) {
        if (!j.step?.stop) continue;
        let gone = j.tasks.every(idle), own = gone ? null : ownStep(j.portal.key, j.due);
        !gone && (!own || begunAs(j)) || (seq.splice(seq.indexOf(j.step), 1), own && (own.tasks = j.tasks), j.step = own, changed = !0);
      }
    }
    for (let { step, ids: ids2, due: last } of jobs.values()) step && (step.ids = ids2, step.stop && (step.due = last, step.late = step.want > last));
    return number2(settled(seq, new Set([...jobs.values()].flatMap((j) => j.step ? j.tasks.map((t) => t.key) : []))));
  }
  function settled(seq, needed) {
    let stops = [];
    for (let [key, list3] of kept(needed)) for (let t of list3) {
      let { spot, step, at: time } = tasks.get(t.key), beside = (s) => s.tasks.some((x) => step?.includes(x.key)), own = seq.find((s) => s.portal.key === key && (s.stop ? beside(s) : s.links.some((e) => e.id === step)));
      if (own) {
        own.tasks = [t, ...own.tasks];
        continue;
      }
      let same2 = stops.find((s) => s.portal.key === key && (beside(s) || s.with.has(t.key)));
      if (!same2) {
        stops.push({ portal: spotAt(key, t.name), links: [], todo: [], tasks: [t], ids: /* @__PURE__ */ new Set(), stop: !0, bad: null, lost: [], put: spot, time, with: new Set(step) });
        continue;
      }
      same2.tasks.push(t);
      for (let k of step ?? []) same2.with.add(k);
      time > same2.time && Object.assign(same2, { put: spot, time });
    }
    for (let s of stops.sort((x, y) => (x.put?.[1] ?? 0) - (y.put?.[1] ?? 0) || x.time - y.time)) {
      let [link, n = 1] = s.put ?? [], next = seq.findIndex((x) => x.links.some((e) => e.id === link));
      seq.splice(Math.min(n - 1, next < 0 ? seq.length : next), 0, s);
    }
    return seq;
  }
  let number2 = (seq) => seq.map((s, i) => Object.assign(s, { n: i + 1, done: !s.todo.length && s.tasks.every((t) => t.mark), dist: i ? far2(seq[i - 1].portal, s.portal) : 0 })), byLink = fieldsByLink(world.fields);
  for (let f of world.fields)
    f.size = fieldSize(f.ps), f.banks = /* @__PURE__ */ new Map();
  function close(e, fresh) {
    let top = /* @__PURE__ */ new Map();
    for (let f of fresh) {
      if (!f.banks.has(e.id)) {
        let p = f.ps.find((v) => v.key !== e.from.key && v.key !== e.to.key);
        f.banks.set(e.id, p ? fieldBank(e.from, e.to, p) : 0);
      }
      let bank = f.banks.get(e.id);
      bank && (!top.has(bank) || f.size > top.get(bank).size) && top.set(bank, f);
    }
    return [...top.values()];
  }
  let everyLink = [...plan.links], crossing = /* @__PURE__ */ new Map();
  for (let i = 0; i < everyLink.length; i++) for (let k = i + 1; k < everyLink.length; k++) {
    let [x, y] = [everyLink[i], everyLink[k]];
    if (arcsCross(x.arc ??= arcOf(x.a, x.b), y.arc ??= arcOf(y.a, y.b)))
      for (let [p, q] of [[x, y], [y, x]])
        crossing.has(p.id) || crossing.set(p.id, []), crossing.get(p.id).push(q.id);
  }
  let barred = /* @__PURE__ */ new Map(), waits = /* @__PURE__ */ new Map();
  for (let h of hurdles) if (h.others || !h.from.length) for (let id of h.over) {
    let to = h.others ? waits : barred;
    to.has(id) || to.set(id, h);
  }
  let went = [.../* @__PURE__ */ new Set([...marked, ...seenLinks.map((q) => q.key)])].filter((id) => ids.has(id) && isUp(id)), again = new Set(went), covered = new Set(world.covered), stood = /* @__PURE__ */ new Set([...world.initial, ...standing]), then = new Set([...stood].filter((id) => !again.has(id))), upFields = new Set(after.fields.filter((f) => (!faction || f.faction === faction) && f.v.some((v, i) => ids.has(linkKey(v, f.v[(i + 1) % 3])))).map((f) => pointSetKey(f.v))), byId = new Map(plan.links.map((e) => [e.id, e]));
  for (let id of went) {
    then.add(id);
    for (let f of close(byId.get(id), (byLink.get(id) || []).filter((x) => x.edges.every((k) => then.has(k)))))
      if (!f.ps.some((p) => virus.has(p.key))) {
        upFields.add(pointSetKey(f.ps));
        for (let p of f.over) covered.add(p.key);
      }
  }
  function tally(steps2) {
    let done = new Set(stood), under = new Map([...covered].map((k) => [k, null])), bad = [], made2 = /* @__PURE__ */ new Map(), gains = /* @__PURE__ */ new Map(), fields = upFields.size, path = 0, lost = 0;
    for (let s of steps2) {
      path += s.dist;
      let got = [];
      for (let e of s.todo) {
        let by = barred.get(e.id) || under.has(e.from.key) && { cover: under.get(e.from.key) } || crossing.get(e.id)?.some((id) => done.has(id)) && { self: !0 };
        if (by) {
          bad.push({ e, step: s, by });
          continue;
        }
        done.add(e.id);
        let ready = (byLink.get(e.id) || []).filter((x) => x.edges.every((id) => done.has(id))), made3 = close(e, ready);
        lost += ready.length - made3.length;
        for (let f of made3) {
          got.push(f), gains.set(e.id, (gains.get(e.id) ?? 0) + 1), fields++;
          for (let p of f.over) under.has(p.key) || under.set(p.key, s);
        }
      }
      made2.set(s, got);
    }
    return { fields, path, bad, made: made2, gains, lost };
  }
  let base = order.steps.map((s) => ({ portal: s.portal, links: s.links, bad: s.bad, lost: s.lost, num: s.links.find((e) => e.step != null)?.step ?? null })), spots = [...list2.stops].sort((x, y) => x[1] - y[1]).map(([key, num]) => {
    let i = base.findIndex((s) => s.num == null || s.num > num);
    return { key, at: i < 0 ? base.length : i };
  }), steps = arrange(base, spots), sum = tally(steps);
  for (let s of steps) for (let t of s.tasks) for (let h of t.ends ?? []) Object.assign(h, { portal: s.portal, step: s });
  for (let s of steps)
    s.fields = sum.made.get(s), s.bad?.by && (s.bad = { ...s.bad, by: steps.find((x) => x.i === s.bad.by - 1).n });
  plan.triangles = world.fields, plan.order = { steps: steps.filter((s) => s.links.length), manual: order.manual, lost: order.lost };
  function places(s) {
    let rest = steps.filter((x) => x !== s), out = [], from = Math.min(...rest.map((x, i) => x.done ? 1 / 0 : i), rest.length), to = s.stop ? rest.indexOf(steps.find((x) => x.i === s.due)) : rest.length;
    for (let at2 = from; at2 <= to; at2++) {
      if (at2 === steps.indexOf(s)) continue;
      let next = relist([...rest.slice(0, at2), s, ...rest.slice(at2)]), t = tally(next), more = t.bad.length > sum.bad.length ? t.bad.find((b) => !sum.bad.some((x) => x.e === b.e)) ?? t.bad[0] : null;
      out.push({ at: at2, after: rest[at2 - 1] ?? null, path: t.path - sum.path, fields: t.fields - sum.fields, why: more ? more.by : null, steps: next });
    }
    return out;
  }
  function relist(all) {
    let next = all.filter((s) => !s.stop), at2 = [], i = 0;
    for (let s of all) s.stop ? s.done || at2.push({ key: s.portal.key, at: i }) : i++;
    return arrange(next.map(({ portal, links, bad, lost }) => ({ portal, links, bad, lost })), at2);
  }
  function reorder(all) {
    let next = relist(all), t = tally(next);
    return { steps: next, fields: t.fields, path: t.path, bad: t.bad };
  }
  let most = null, clean = !sum.bad.length && !sum.lost && !plan.skipped.length, failed = new Set(sum.bad.map(({ e }) => e.id)), made = plan.links.length - failed.size;
  return {
    plan,
    steps,
    hurdles,
    standing,
    throws,
    // the links still to throw
    own: list2.own,
    // is the order the player's
    marks: up,
    // the marked links that stand
    // fields: that close, drawn as triangles or not; of: with nothing in the way, worked out
    // when it is asked for
    total: { fields: sum.fields, get of() {
      return most ??= clean && !went.length ? sum.fields : Math.max(sum.fields, fieldsOf(shapes, route));
    }, clean, path: sum.path, bad: sum.bad, ap: made * GAME.apMake.link + sum.fields * GAME.apMake.field },
    barred,
    waits,
    side,
    places,
    reorder,
    goes,
    faction,
    covered,
    // the portals whose tasks step s waits for in other steps: [{step, tasks}]
    before: (s) => steps.filter((x) => x !== s && x.ids && s.todo.some((e) => x.ids.has(e.id))).map((x) => ({ step: x, tasks: x.tasks.filter((t) => !t.mark && (t.kind !== "keys" || s.todo.some((e) => t.ids.has(e.id)))) })).filter((x) => x.tasks.length),
    // whether a link or a field is on the map; all of a portal there but the plan's own, in
    // the way or not: that is what falls with it; the fields throw id closes; the keys
    // missing to a portal
    onMap: (id) => at.has(id) || closed().has(id),
    thingsOf: (key) => [...[...at.keys()].filter((id) => !ids.has(id)), ...[...closed()].filter(([, own]) => !own).map(([id]) => id)].filter((id) => id.split("|").includes(key)),
    gain: (id) => sum.gains.get(id) ?? 0,
    lacks: (key) => wanting.get(key) ?? 0,
    // and how a portal stands: {side, resos}
    stand: (key) => {
      let p = portals.get(key);
      return { side: p ? side(p) : targets.find((t) => t.portal.key === key)?.side ?? null, resos: p?.resos ?? null };
    }
  };
}
var NOTHING = { portals: [], corners: [], fields: [] }, counted = /* @__PURE__ */ new Map(), KEPT = 1e3;
function drawingKey(shapes, route) {
  let sides = [];
  return eachSide(shapes, (id, s, i) => sides.push(id, s.nitc?.dir?.[i] ?? "", coordKey(s.latLngs[i]), s.nitc?.step?.[i] ?? "", s.nitc?.seq?.[i] ?? "", s.nitc?.live?.[i] ? 1 : "")), hashOf(sides.join() + JSON.stringify(route ?? null));
}
function fieldsOf(shapes, route = null, { known: known2 = !1 } = {}) {
  let key = drawingKey(shapes, route), had = counted.get(key);
  if (had != null)
    return counted.delete(key), counted.set(key, had), had;
  if (known2) return null;
  let links = [];
  eachSide(shapes, (id, s, i) => {
    s.nitc?.live?.[i] && links.push({ id, a: s.latLngs[i], b: s.latLngs[(i + 1) % s.latLngs.length], faction: "res" });
  });
  let data = { ...NOTHING, links }, open = openRoute(route), count = (list2, said) => planSteps({ shapes: list2, route: said, faction: "res", data }).total, without = (...rows) => shapes.map(({ nitc, ...s }) => ({ ...s, nitc: Object.fromEntries(Object.entries(nitc ?? {}).filter(([k]) => !rows.includes(k))) })), all = changeRoute(route, (o) => {
    o.skip.clear(), o.raze.clear();
  }), got = count(shapes, all), most = got.fields;
  return (!got.clean && orderOf(shapes, route).own || open.start || open.end) && (got = count(without("step", "seq"), changeRoute(all, (o) => {
    o.steps = null, o.start = o.end = null;
  })), most = Math.max(most, got.fields)), !got.clean && (open.roles.size || shapes.some((s) => s.nitc?.dir)) && (most = Math.max(most, count(without("step", "seq", "dir"), null).fields)), counted.set(key, most), counted.size > KEPT && counted.delete(counted.keys().next().value), most;
}
export {
  copyOrder,
  fieldsOf,
  pinOrder,
  planSteps,
  readPlan,
  revOf,
  writePlan
};
