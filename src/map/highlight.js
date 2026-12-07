// Highlight rules (IITC-style). Each rule is a predicate over an adapted
// portal from the bulk /map response — no per-portal fetch. Only data the map
// endpoint already carries is usable here: level, resonator_count, current/max
// XM — plus the local favorites list and the own keys set.
import { favorites } from '../state/favorites.js';
import { keys } from '../state/keys.js';

export const TOP_COLOR = '#b061ff'; // purple: the top arc
export const BOT_COLOR = '#ff9f40'; // orange: the bottom arc
export const PHOTO_COLOR = '#b078a8'; // muted plum: photo updates

// Per-resonator energy is not in bulk, so "weak" is judged on the portal's
// total XM instead: at/below this fraction of max.
const WEAK_XM = 0.25;

// [key, label] pairs for the UI selects. Labels are Russian (app language).
export const ARC_OPTS = [
  ['none', 'Нет'],
  ['freeslots', 'Свободные слоты'],
  ['weak', 'Слабый портал'],
  ['favorite', 'Избранное'],
  ['keys', 'Есть ключ'],
  ['photo', 'Обновить фото'],
];
export const TEXT_OPTS = [
  ['none', 'Нет'],
  ['level', 'Уровень'],
  ['keys', 'Ключи'],
];

const claimed = (p) => p.faction !== 'neu';

function arcFn(kind) {
  switch (kind) {
    case 'freeslots': return (p) => claimed(p) && p.resoCount < 8;
    case 'weak': return (p) => p.xm.max > 0 && p.xm.cur / p.xm.max <= WEAK_XM;
    // only portals of the groups whose eye is on (favorites window)
    case 'favorite': return (p) => favorites.highlighted(p.id);
    case 'keys': return (p) => keys.qty(p.id) > 0;
    case 'photo': return (p) => p.photoRewardAvailable === true;
    default: return null;
  }
}

function textFn(kind) {
  switch (kind) {
    // unclaimed portals stay blank: a "0" on every neutral dot is noise
    case 'level': return (p) => (claimed(p) ? String(p.level) : '');
    // the key count; blank where there is none
    case 'keys': return (p) => { const q = keys.qty(p.id); return q ? String(q) : ''; };
    default: return null;
  }
}

// Highlight config → style(portal) → { top, bot, text }, or null when every
// rule is off (portals then render as plain dots, no overlay work at all).
export function styleFn(h) {
  const tf = arcFn(h.top), bf = arcFn(h.bottom), tx = textFn(h.text);
  if (!tf && !bf && !tx) return null;
  return (p) => ({
    top: tf && tf(p) ? (h.top === 'photo' ? PHOTO_COLOR : TOP_COLOR) : null,
    bot: bf && bf(p) ? (h.bottom === 'photo' ? PHOTO_COLOR : BOT_COLOR) : null,
    text: tx ? tx(p) : '',
  });
}

// Zoomed out, the map sends no portals — only the rules over the player's own
// data (favorites, keys) still know where their portals are. Config →
// mark(id) → { top, bot }, or null when neither slot holds such a rule.
const USER_RULES = ['favorite', 'keys'];
export function userMarkFn(h) {
  const tf = USER_RULES.includes(h.top) ? arcFn(h.top) : null;
  const bf = USER_RULES.includes(h.bottom) ? arcFn(h.bottom) : null;
  if (!tf && !bf) return null;
  return (id) => ({
    top: tf && tf({ id }) ? TOP_COLOR : null,
    bot: bf && bf({ id }) ? BOT_COLOR : null,
  });
}

// The portals those rules can mark, from local data: [{id, name, lat, lng}],
// one per id. Keys are listed only when a slot holds the keys rule.
export function userCandidates(h) {
  const out = new Map();
  if (h.top === 'favorite' || h.bottom === 'favorite') {
    for (const f of favorites.list()) {
      if (favorites.highlighted(f.id)) out.set(String(f.id), { id: f.id, name: f.title || '', lat: +f.lat, lng: +f.lng });
    }
  }
  if (h.top === 'keys' || h.bottom === 'keys') {
    for (const k of keys.list()) {
      if (k.qty > 0 && !out.has(String(k.id))) out.set(String(k.id), { id: k.id, name: k.name, lat: k.lat, lng: k.lng });
    }
  }
  return [...out.values()];
}
