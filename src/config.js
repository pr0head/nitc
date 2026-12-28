// Single source of runtime constants. Keep game-rule numbers here, not scattered.

// API base. The JS talks to the game API directly from the browser — the only
// obstacle is CORS: Netgress allows just a couple of origins, so our origin must
// be whitelisted before a direct call works (otherwise 403 origin_denied, before
// the token even matters).
//   - Once our origin is whitelisted, set VITE_API_BASE to the API origin and we
//     call it directly, no proxy — the target scheme. Works in dev and prod.
//   - Until then, dev falls back to the Vite proxy (/api → upstream, Origin
//     stripped) so we can develop without waiting on the whitelist.
const UPSTREAM = 'https://api.netgress.ru';
export const API_BASE =
  import.meta.env?.VITE_API_BASE || (import.meta.env?.DEV ? '/api' : UPSTREAM);

// Classic-Ingress factions. API gives blue|green|neutral; we normalize to these.
export const FACTION = {
  res: { id: 'res', api: 'blue', name: 'Resistance', color: '#2aa9ff' },
  enl: { id: 'enl', api: 'green', name: 'Enlightened', color: '#33cc44' },
  neu: { id: 'neu', api: 'neutral', name: 'Neutral', color: '#9aa0a6' },
};
export const factionByApi = (f) =>
  f === 'blue' ? FACTION.res : f === 'green' ? FACTION.enl : FACTION.neu;

// Map / networking tuning. Honors the API budget (60 req/min/user).
export const MAP = {
  center: [55.7558, 37.6173], // Moscow
  zoom: 15,
  minPortalZoom: 15, // below this the API omits portals (links-only LOD)
  portalZoom: 17, // a portal gone to by its name is shown at least this close (map/portal-zoom.js)
  requestsPerMin: 60,
  moveDebounceMs: 350,
  moveDebounceMaxMs: 2500, // the same wait when the minute's budget is nearly spent
  refreshMs: 30000,
};

// COMM while its feed is off screen (folded on a phone): only the agent tracker
// and the link run read it then, so it follows the map at a slower pace.
export const COMM_HIDDEN = {
  settleMs: 5000,
  refreshMs: 60000,
};

// Agent tracker: how far back COMM events count, the zoom it shows from and
// the zoom nicknames appear over the pins from.
export const TRACK = {
  windowMs: 3 * 60 * 60 * 1000,
  minZoom: 9,
  labelZoom: 14,
  color: '#ff00fd', // trail: one colour that stands out from both factions
};

// Classic-Ingress portal rules used by the portal card. What each mod does comes
// from the server's mod spec; these are only the base values and stacking.
export const GAME = {
  actionRadiusM: 40,      // hack/deploy/link range around a portal
  linkRangeBaseM: 160,    // max link range = base × (mean resonator level)^4 × link amps
  baseHacks: 4,           // hacks before burnout, before multi-hacks
  baseCooldownS: 300,     // hack cooldown, before heat sinks
  shieldCapPct: 95,       // mitigation never exceeds this
  weakResoPct: 25,        // a resonator at/below this % of its max reads as critical
  // stacking: strongest mod in full, the rest at a fraction, by strength order
  stackHalf: [1, 0.5, 0.5, 0.5],          // multi-hack, heat sink
  stackLinkAmp: [1, 0.25, 0.125, 0.125],  // link amp
  ap: { resonator: 75, link: 187, field: 750 }, // AP for destroying each
  apMake: { link: 313, field: 1250 },          // AP for creating each
  outLinks: 8,           // outgoing links per portal, before SoftBank mods
  sbulOutLinks: 8,       // more of them with each SoftBank Ultra Link
  modsPerAgent: 2,        // mods one agent may deploy on a portal
  // range mods for link planning, where no portal card is at hand (classic
  // values; a spec seen on a card replaces its type+rarity, state/mods.js)
  rangeMods: [
    { kind: 'link_amp_rare', name: 'Link Amp', type: 'link_amp', rarity: 'rare', range: 2 },
    { kind: 'link_amp_very_rare', name: 'Link Amp', type: 'link_amp', rarity: 'very_rare', range: 7 },
    { kind: 'softbank_very_rare', name: 'SoftBank Ultra Link', type: 'softbank', rarity: 'very_rare', range: 5 },
  ],
  // resonators one agent may deploy on a portal, by level
  resoPerAgent: { 8: 1, 7: 1, 6: 2, 5: 2, 4: 4, 3: 4, 2: 4, 1: 8 },
};

// a plan or a track as text, at most: more than a browser stores
export const TEXT_MAX = 5 * 1024 * 1024;
