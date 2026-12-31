// Adapter: raw API JSON → internal model. All contract rules that the renderer
// must not get wrong live here:
//   - faction blue|green|neutral → res|enl|neu
//   - link direction is source_portal_id, not vertex order
//   - field = exactly 3 vertices; field.mu === null ≠ 0 (we never compute MU)
//   - link/field vertices are self-contained (not guaranteed present in portals[])
//   - neutrality is faction, not level 0
import { factionByApi } from '../config.js';

const num = (v) => (typeof v === 'number' ? v : Number(v));
const coord = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? num(v) : NaN);
const bool = (v) => (typeof v === 'boolean' ? v : null);
const pos = (p) => (p ? { lat: coord(p.latitude), lng: coord(p.longitude) } : null);

export function adaptPortal(p) {
  const c = pos(p.position);
  return {
    id: p.id,
    name: p.name || '',
    lat: c?.lat,
    lng: c?.lng,
    faction: factionByApi(p.faction).id,
    level: p.level | 0,
    photoRewardAvailable: p.photo_reward_available === true,
    // the player's own Explorer / Pioneer record (API 1.4.4+); null when the
    // server doesn't send it — unknown, not "no"
    visited: bool(p.visited),
    captured: bool(p.captured),
    resoCount: p.resonator_count | 0,
    xm: { cur: p.current_xm | 0, max: p.max_xm | 0 },
  };
}

function isPortalPhotoPlaceholder(value) {
  if (!value) return false;
  try {
    const url = new URL(value, 'https://netgress.ru/');
    return url.origin === 'https://netgress.ru' && !url.username && !url.password &&
      url.pathname === '/assets/netgress-portals/00000000-0000-4000-8000-000000000000.png';
  } catch { return false; }
}

// /portals/{id} → summary + card data. Resonators (8) and mods (4) are placed
// by their `slot`; an empty slot is null. Resonator slot 0 = north, clockwise
// in 45° steps. Owner names are nicknames (text), null when unset.
export function adaptPortalDetail(j) {
  // the "no photo" picture Netgress serves in place of a removed photo is not a photo
  const rawPhoto = typeof j.photo_url === 'string' ? j.photo_url.trim() : '';
  const resonators = new Array(8).fill(null);
  for (const r of j.resonators || []) {
    if (!r || !(r.slot >= 0 && r.slot < 8)) continue;
    resonators[r.slot] = {
      slot: r.slot, level: r.level | 0, owner: r.owner || null,
      xm: { cur: r.current_xm | 0, max: r.max_xm | 0 },
      // metres from the portal centre (API 1.3.0+); null when the server doesn't send it
      distM: r.distance_m == null || !Number.isFinite(+r.distance_m) ? null : +r.distance_m,
    };
  }
  const mods = new Array(4).fill(null);
  for (const m of j.mods || []) {
    if (!m || !(m.slot >= 0 && m.slot < 4) || !m.spec) continue;
    mods[m.slot] = { slot: m.slot, owner: m.owner || null, spec: m.spec };
  }
  return {
    ...adaptPortal(j),
    photoUrl: isPortalPhotoPlaceholder(rawPhoto) ? '' : rawPhoto,
    owner: j.owner || null,
    resonators,
    mods,
    // server link planning (API 1.1): range of a NEW outgoing link and the
    // portal's real link counts — all its links, not just the loaded viewport
    planning: j.planning ? {
      full: !!j.planning.fully_deployed,
      rangeM: num(j.planning.max_link_range_m) || 0,
      inc: j.planning.incoming_links | 0,
      out: j.planning.outgoing_links | 0,
      outLimit: j.planning.outgoing_limit | 0,
    } : null,
  };
}

// Vertex shape: { id, position:{ latitude, longitude } }. The vertex id IS the
// portal id (matches link.source_portal_id); vertices are self-contained.
function adaptVertex(v) {
  const c = pos(v.position);
  return { id: v.id ?? null, lat: c?.lat, lng: c?.lng };
}

export function adaptLink(l) {
  const verts = (l.vertices || []).map(adaptVertex);
  const srcIdx = verts.findIndex((v) => v.id === l.source_portal_id);
  const a = srcIdx >= 0 ? verts[srcIdx] : verts[0];
  const b = srcIdx >= 0 ? verts[1 - srcIdx] : verts[1];
  return { id: l.id, faction: factionByApi(l.faction).id, source: l.source_portal_id, a, b };
}

export function adaptField(f) {
  return {
    id: f.id,
    faction: factionByApi(f.faction).id,
    mu: f.mu == null ? null : num(f.mu), // null stays null — not 0
    v: (f.vertices || []).map(adaptVertex),
  };
}

// COMM event. Nested portals use flat latitude/longitude (unlike /map) and are
// historical snapshots. For links portals[0] is the source. `mu` only on field
// events and may still be null (computed later). distance_m is always 0 on
// this route — not a distance, deliberately dropped. Keyed by String(id).
export function adaptEvent(e) {
  return {
    id: String(e.id),
    kind: e.kind || '',
    time: Date.parse(e.time) || 0,
    actorId: e.actor_id || null,
    nick: e.nickname || '',
    faction: factionByApi(e.faction).id,
    portals: (e.portals || []).map((p) => ({
      id: p.id, name: p.name || '', lat: num(p.latitude), lng: num(p.longitude),
    })),
    mu: e.mu == null ? null : num(e.mu),
  };
}

// Full /map response → model + the LOD/truncation metadata the UI surfaces.
export function adaptMap(json) {
  const portals = (json.portals || []).map(adaptPortal);
  const links = (json.links || []).map(adaptLink);
  const fields = (json.fields || []).map(adaptField);
  return {
    schema: json.schema,
    lod: json.lod || null,
    portalsOmitted: !!json.portals_omitted,
    truncated: json.truncated || null,
    portals, links, fields,
    corners: cornerPortals(portals, links, fields),
  };
}

// Portals known only as link ends and field corners — no name, level or XM.
// They stand in where /map has no portal entry: omitted by LOD at low zoom, or
// cut by the cap. The owner follows from the link/field: in the classic rules
// both ends of a link and every corner of a field belong to its faction.
function cornerPortals(portals, links, fields) {
  const known = new Set(portals.map((p) => p.id));
  const out = new Map();
  const add = (v, faction) => {
    if (v?.id != null && !known.has(v.id) && !out.has(v.id)) out.set(v.id, { id: v.id, lat: v.lat, lng: v.lng, faction });
  };
  for (const l of links) { add(l.a, l.faction); add(l.b, l.faction); }
  for (const f of fields) for (const v of f.v) add(v, f.faction);
  return [...out.values()];
}

// Medals the player's level does not count, tiered or not (Меценат has tiers).
// The profile does not say which ones they are: the ids known so far keep a
// medal in its block until the medals themselves come.
const NOT_FOR_LEVEL = new Set(['patron']);

// Agent profile (/me, /agents): the public card. AP may be int64; JS Number is
// exact up to 2^53, far above any real AP. next is null at the level cap.
export function adaptAgent(j) {
  const a = j?.agent || {};
  const n = a.next_level;
  return {
    id: a.id || null,
    nick: a.nickname || '',
    faction: factionByApi(a.faction).id,
    level: a.effective_level | 0,
    ap: num(a.ap) || 0,
    next: n ? { level: n.level | 0, required: num(n.required_ap) || 0, remaining: num(n.remaining_ap) || 0 } : null,
    lifetime: (j?.statistics?.lifetime || []).map(adaptMetric),
    current: {
      status: j?.statistics?.current?.status || 'unavailable',
      metrics: (j?.statistics?.current?.metrics || []).map(adaptMetric),
    },
    // earned_tier is the truth (0 = none, 1..5 = bronze..onyx); thresholds only
    // show the way to the next tier
    medals: (j?.medals || []).map((m) => ({
      id: m.id, title: m.title || m.id, desc: m.description || '',
      metric: m.metric_code || null, tier: m.earned_tier | 0,
      thresholds: (m.thresholds || []).map(num),
      special: (m.thresholds || []).length <= 1 || !m.metric_code,
      levelEligible: !NOT_FOR_LEVEL.has(m.id),
    })),
  };
}

// Agent medals (/agents/{id}/medals): the profile's medal plus tier dates,
// server-side progress and artwork. A medal with one tier or no metric is a
// one-off award (Alpha Tester, events) rather than a tiered medal. Artwork is
// taken only as an https URL; anything else falls back to our own pictures.
export function adaptMedals(j) {
  const url = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
  return (j?.medals || []).map((m) => {
    const thresholds = (m.thresholds || []).map(num);
    const p = m.progress;
    return {
      id: m.id, title: m.title || m.id, desc: m.description || '',
      metric: m.metric_code || null, tier: m.earned_tier | 0, thresholds,
      special: thresholds.length <= 1 || !m.metric_code,
      img: url(m.image_url),
      availability: m.availability || 'active',
      levelEligible: m.level_eligible !== false,
      awards: (m.awards || []).map((a) => ({
        tier: a.tier | 0, at: Date.parse(a.awarded_at), archive: a.origin === 'historical_import',
      })).filter((a) => a.tier > 0 && !Number.isNaN(a.at)).sort((a, b) => a.tier - b.tier),
      progress: p && p.value != null ? {
        value: num(p.value), unit: p.unit || 'count',
        next: p.next_threshold == null ? null : num(p.next_threshold),
      } : null,
    };
  });
}

// value null ≠ 0: not tracked or unknown; coverage says how much history it holds
const adaptMetric = (m) => ({
  code: m.code, unit: m.unit || 'count', value: m.value == null ? null : num(m.value),
  available: m.availability === 'available', coverage: m.coverage || 'unknown',
  from: m.observed_from ? Date.parse(m.observed_from) : null,
});

// World MU balance (/score). Sums and percents stay null when the server has
// none (empty/partial/stale/disabled/unavailable) — never 0 or 50/50.
export function adaptScore(j) {
  const b = j?.balance || {};
  const n = (v) => (v == null ? null : num(v));
  return {
    status: b.status || 'unavailable',
    asOf: b.as_of ? Date.parse(b.as_of) : null,
    mu: { res: n(b.resistance_mu), enl: n(b.enlightened_mu) },
    pct: { res: n(b.resistance_percent), enl: n(b.enlightened_percent) },
    fields: n(b.active_fields),
    processed: n(b.processed_fields),
    pending: n(b.pending_fields),
    unresolved: n(b.unresolved_fields),
    revision: n(b.revision),
  };
}

// /rating page. score/rank stay null when unknown (never 0 for "unknown");
// self.status: ranked | unranked (0, no place) | not_tracked.
export function adaptRating(j) {
  const n = (v) => (v == null ? null : num(v));
  const agent = (e) => ({
    id: e.id, nick: e.nickname || '', faction: factionByApi(e.faction).id,
    rank: n(e.rank), score: n(e.score), level: e.level == null ? null : e.level | 0,
  });
  return {
    rows: (j?.entries || []).map((e) => ({ ...agent(e), self: !!e.is_self })),
    self: j?.self ? { ...agent(j.self), status: j.self.status || 'not_tracked' } : null,
    asOf: j?.snapshot?.as_of ? Date.parse(j.snapshot.as_of) : null,
    next: j?.next_cursor ?? null,
  };
}

// /territorial-rating: a territory's MU balance (always MU, whatever the kind)
// and top-10. MU stays null while mu_status is unavailable — no computed
// balance, never 0:0. A row's rank is null when the agent has no place.
export function adaptTerritory(j) {
  const b = j?.balance || {};
  const n = (v) => (v == null ? null : num(v));
  const muOk = j?.mu_status === 'ready' || j?.mu_status === 'partial';
  const row = (e) => ({
    id: e.user_id, nick: e.nickname || '', faction: factionByApi(e.faction).id, rank: n(e.rank), score: n(e.value),
  });
  return {
    status: j?.status || 'unavailable',
    muStatus: j?.mu_status || 'unavailable',
    asOf: j?.as_of ? Date.parse(j.as_of) : null,
    name: b.name || '',
    mu: { res: muOk ? n(b.blue_mu) : null, enl: muOk ? n(b.green_mu) : null },
    rows: (j?.top || []).map(row),
    self: j?.self ? row(j.self) : null,
  };
}
