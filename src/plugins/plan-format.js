// The plan as data: what one holds, how it is sent to another player and how
// a text from a chat is read back. No DOM and no map here.
//
// A plan: {v, id, type, name, auto, note, created, updated, view, shapes, area,
// past, route?}. shapes is the IITC DrawTools array the draw tools work on; type is how
// the plan was made (TYPES) and never changes; auto: the app gave the name, not
// the player; past: the revisions already exchanged with others (plan-merge.js);
// route: what the player changed in the steps, absent if nothing (plan-route.js).
//
// Sent, a plan stays that plain array, with the rest in the first shape's nitc:
// `plan` (the name) and `meta`. Other tools pass both by.
//
// What comes in is not trusted: it is checked field by field and has limits, so
// that no text locks the app up or reaches the page as anything but text.
import { hasOwn } from '../compat.js';
import { TEXT_MAX } from '../config.js';
import { cleanRecipe } from './plan-recipe.js';
import { cleanText, hashOf, round6 } from './plan-text.js';
import { cleanRoute, routeOf } from './plan-route.js';
import { coordKey, fieldSize, fieldTest, pairKey, validPoint } from '../game/link-rules.js';

export { cleanText, hashOf, round6, TEXT_MAX };
export const VERSION = 2;
export const TYPES = { own: 'Свой рисунок', star: 'Звезда', nest: 'Матрёшка', max: 'Максимум полей' };
export const DEF_COLOR = '#a24ac3'; // as IITC DrawTools: shapes without a colour of their own get it too

export const NAME_MAX = 80, NOTE_MAX = 1000, PAST_MAX = 20;
// the steps of 1000 links take a third of a second to work out, a phone several times that
export const SHAPES_MAX = 1000, LINKS_MAX = 1000;
// all vertices, repeats counted: a side drawn twice is one link, but is drawn twice
export const VERTICES_MAX = 4000;
const ID = /^p[a-z0-9]{8,30}$/;
const REV = /^[a-z0-9]{1,16}$/;
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([\d\s.,%/+-]+\))$/i;

export const validId = (id) => typeof id === 'string' && ID.test(id);
export const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6).padEnd(4, '0');

// ---- checks ----
const validColor = (c) => typeof c === 'string' && c.length <= 40 && COLOR.test(c);
export const cleanColor = (c) => (validColor(c) ? c : DEF_COLOR);

// a shape's nitc field, checked: → the field to keep, or undefined. Its lists go
// by the sides: ink is the colour of a side that differs from the shape's own; calc and
// pin: plan-route.js.
export function cleanNitc(it) {
  const n = it.type === 'polygon' ? it.latLngs.length : it.latLngs.length - 1;
  const out = {};
  const take = (k, ok) => {
    const a = it.nitc?.[k];
    if (Array.isArray(a) && a.length === n && a.every((x) => x == null || ok(x)) && a.some((x) => x != null)) out[k] = a.map((x) => x ?? null);
  };
  take('dir', (x) => x === 0 || x === 1);
  take('step', (x) => Number.isInteger(x) && x > 0);
  take('seq', (x) => Number.isInteger(x) && x > 0);
  take('live', (x) => x === true);
  take('ink', validColor);
  take('calc', (x) => Number.isInteger(x) && x !== 0 && Math.abs(x) <= LINKS_MAX);
  take('pin', (x) => x === 0 || x === 1);
  // an arrow on a side without a calculated throw is its dir
  if (out.pin) out.pin = out.pin.map((x, i) => (out.calc?.[i] == null ? null : x));
  if (out.pin?.every((x) => x == null)) delete out.pin;
  if (Array.isArray(it.nitc?.capture) && it.nitc.capture.length <= 3000) {
    const capture = it.nitc.capture.filter((p) => validPoint(p) && typeof p.id === 'string' && p.id && p.id.length <= 64 &&
      typeof p.name === 'string' && p.name.length <= 200).map(({ id, name, lat, lng }) => ({ id, name, lat, lng }));
    if (capture.length) out.capture = capture;
  }
  return Object.keys(out).length ? out : undefined;
}

export function validShape(it) {
  return !!it && (it.type === 'polyline' || it.type === 'polygon') && Array.isArray(it.latLngs) &&
    it.latLngs.length >= (it.type === 'polyline' ? 2 : 3) &&
    it.latLngs.every((c) => validPoint(c) && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 360);
}

// → the shape with its known fields only, or null; color: for one without its own.
// Coordinates are cut to 7 digits, as the links are told apart: two points that
// count as one must be one. A vertex that then repeats the one before it goes,
// and its side with it.
export function cleanShape(it, color = DEF_COLOR) {
  if (!validShape(it)) return null;
  const polygon = it.type === 'polygon', nitc = cleanNitc(it);
  const all = it.latLngs.map(({ lat, lng }) => ({ lat: +lat.toFixed(7), lng: +lng.toFixed(7) }));
  const same = (a, b) => a.lat === b.lat && a.lng === b.lng;
  // side i runs from vertex i: it goes if it leads nowhere, and vertex i with it
  const kept = all.map((p, i) => i).filter((i) => (!polygon && i === all.length - 1) || !same(all[i], all[(i + 1) % all.length]));
  if (kept.length < (polygon ? 3 : 2)) return null;
  const out = { type: it.type, color: cleanColor(it.color ?? color), latLngs: kept.map((i) => all[i]) };
  if (nitc && kept.length < all.length) {
    const sides = polygon ? kept : kept.slice(0, -1);
    for (const k of ['dir', 'step', 'seq', 'live', 'ink', 'calc', 'pin']) {
      if (nitc[k]) nitc[k] = sides.map((i) => nitc[k][i]);
      if (nitc[k]?.every((x) => x == null)) delete nitc[k];
    }
  }
  if (nitc && Object.keys(nitc).length) out.nitc = nitc;
  return out;
}

// The shapes of a plan, cleaned: null for one that is no shape. The portals to
// capture are listed once, where they are read (link-plan.js): in the first
// shape that has them.
export function cleanShapes(list, color) {
  let listed = false;
  return list.map((it) => {
    const s = cleanShape(it, color);
    if (!s?.nitc?.capture) return s;
    if (!listed) { listed = true; return s; }
    const { capture, ...nitc } = s.nitc, { nitc: _, ...rest } = s;
    return Object.keys(nitc).length ? { ...rest, nitc } : rest;
  });
}

const cleanPast = (past) => (Array.isArray(past) ? past.filter((r) => typeof r === 'string' && REV.test(r)).slice(-PAST_MAX) : []);
const cleanType = (type) => (typeof type === 'string' && hasOwn(TYPES, type) ? type : 'own');

// ---- the type by the lines ----
// The type of a plan that comes with neither a type nor an area. A nest: triangles,
// three at least, all over the same two portals, each strictly inside the next one
// out, and maybe lines from a top to the next one («Связать вершины»), nothing else;
// the order of the shapes and of their points is any.
export function typeByLines(shapes) {
  const fields = shapes.filter((s) => s.type === 'polygon'), lines = shapes.filter((s) => s.type !== 'polygon');
  if (fields.length < 3 || !fields.every((s) => s.latLngs.length === 3)) return 'own';
  const rings = fields.map((s) => new Map(s.latLngs.map((p) => [coordKey(p), p])));
  const base = [...rings[0]].filter(([k]) => rings.every((r) => r.has(k)));
  if (base.length !== 2 || rings.some((r) => r.size !== 3)) return 'own';
  const [[ka, a], [kb, b]] = base;
  const tops = rings.map((r) => [...r].find(([k]) => k !== ka && k !== kb)[1])
    .map((p) => ({ p, size: fieldSize([a, b, p]) })).sort((x, y) => x.size - y.size);
  if (!tops.every(({ p }, i) => !i || fieldTest([a, b, p])(tops[i - 1].p))) return 'own';
  const at = new Map(tops.map(({ p }, i) => [coordKey(p), i]));
  const ties = lines.every((s) => s.latLngs.every((p, i, all) => at.has(coordKey(p)) && (!i || Math.abs(at.get(coordKey(p)) - at.get(coordKey(all[i - 1]))) === 1)));
  return ties ? 'nest' : 'own';
}

// ---- counting ----
// each side of the shapes: fn(id, shape, i); a side of nested fields comes with
// every shape that has it
export function eachSide(shapes, fn) {
  for (const s of shapes) {
    const v = s.latLngs, n = v.length;
    const keys = v.map(coordKey);
    for (let i = 0; i < (s.type === 'polygon' ? n : n - 1); i++) {
      const a = keys[i], b = keys[(i + 1) % n];
      if (a !== b) fn(pairKey(a, b), s, i);
    }
  }
}

export function sideIds(shapes) {
  const ids = new Set();
  eachSide(shapes, (id) => ids.add(id));
  return ids;
}
export const sideCount = (shapes) => sideIds(shapes).size;

// past what a receiving NITC takes
export const tooBig = (shapes) => !!overLimit(shapes);
// → [what the plan has, how many are taken], or null
export function overLimit(shapes) {
  if (shapes.length > SHAPES_MAX) return [plural(shapes.length, 'фигура', 'фигуры', 'фигур'), SHAPES_MAX];
  const vertices = shapes.reduce((n, s) => n + s.latLngs.length, 0);
  if (vertices > VERTICES_MAX) return [plural(vertices, 'вершина', 'вершины', 'вершин'), VERTICES_MAX];
  const sides = sideCount(shapes);
  return sides > LINKS_MAX ? [linksText(sides), LINKS_MAX] : null;
}

// links to throw, as the link plan counts them (link-plan.js): a side marked live
// stood before the plan and is not a link of it. How many fields there will be:
// fieldsOf() in plan-steps.js.
// → id → what is pinned on it, by the first shape that says; by, n: the calculated throw, if
// there is one: then from is the player's arrow alone
export function planParts(shapes) {
  const links = new Map();
  eachSide(shapes, (id, s, i) => {
    if (s.nitc?.live?.[i]) return;
    if (!links.has(id)) links.set(id, { from: null, step: null, seq: null });
    const e = links.get(id), calc = s.nitc?.calc?.[i], dir = calc ? s.nitc.pin?.[i] : s.nitc?.dir?.[i];
    const end = (first) => coordKey(s.latLngs[(i + (first ? 0 : 1)) % s.latLngs.length]);
    if (dir != null) e.from ??= end(dir);
    if (calc) { if (!e.n) { e.by = end(calc > 0); e.n = Math.abs(calc); } return; }
    e.step ??= s.nitc?.step?.[i] ?? null;
    e.seq ??= s.nitc?.seq?.[i] ?? null;
  });
  return links;
}
export const linkCount = (shapes) => planParts(shapes).size;

export const isOne = (n) => n % 10 === 1 && n % 100 !== 11;
export const plural = (n, one, few, many) => {
  const d = n % 10, h = n % 100;
  return n + ' ' + (isOne(n) ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
};
export const linksText = (n) => plural(n, 'линк', 'линка', 'линков');

// ---- revision ----
const round = (k, v) => ((k === 'lat' || k === 'lng') && typeof v === 'number' ? round6(v) : v);

// what travels, as the receiver will have it
export function sentParts(plan) {
  const { shapes, area, note, type, route } = JSON.parse(JSON.stringify({ ...plan, area: plan.area ?? null }, round));
  const sent = { type: cleanType(type), note: cleanText(note, NOTE_MAX, true), area: cleanRecipe(area), shapes: cleanShapes(shapes).filter(Boolean) };
  // what stood before the plan may fall, and what is said of it holds again
  const steps = route ? routeOf(route, sideIds(sent.shapes)) : null;
  return steps ? { ...sent, route: steps } : sent;
}

// the recipe without what the calculation has seen and what the zones are called
export const unseen = (area) => { if (!area?.seen && !area?.names) return area; const { seen, names, ...rest } = area; return rest; };
// The plan's revision: the same for the sender and the receiver. The name is
// not part of it: each player may call the plan and its zones their own way; nor is what the calculation has seen. A plan without a
// route must keep the revision it has always had.
export function revOf(plan) {
  const { type, note, area, shapes, route } = sentParts(plan);
  return hashOf(JSON.stringify([type, note, unseen(area), shapes, ...(route ? [route] : [])]));
}

// ---- sending and reading ----
export function writePlan(plan) {
  const { type, note, area, shapes, route } = sentParts(plan);
  const [first, ...rest] = shapes;
  if (!first) return '[]';
  const meta = { v: VERSION, id: plan.id, type, auto: !!plan.auto, updated: plan.updated, note, area, past: cleanPast(plan.past), ...(route && { route }) };
  return JSON.stringify([{ ...first, nitc: { ...first.nitc, plan: cleanText(plan.name, NAME_MAX), meta } }, ...rest]);
}

// text → {ok: true, plan, numbered, skipped} or {ok: false, reason}: 'json' (not
// JSON), 'empty' (no plan in it), 'damaged' (a numbered plan with a broken
// shape: taken as it is, it would silently drop links on an update), 'big',
// 'newer' (a later format), 'store' (a file with the plans of NITC 1.7.7).
// numbered: the plan carries its id, else plan.id is '' and the type is told by the
// lines. A name missing: ''.
export function readPlan(text, { color = DEF_COLOR, now = Date.now() } = {}) {
  const no = (reason) => ({ ok: false, reason });
  if (text.length > TEXT_MAX) return no('big');
  let arr;
  // the coordinates as we send them, whatever wrote this text
  try { arr = JSON.parse(text, round); } catch { return no('json'); }
  if (Array.isArray(arr?.plans)) return no('store');
  if (!Array.isArray(arr)) return no('empty');
  const nitc = arr[0]?.nitc, meta = nitc?.meta;
  if (Number.isInteger(meta?.v) && meta.v > VERSION) return no('newer');
  const numbered = Number.isInteger(meta?.v) && validId(meta.id);
  if (arr.length > SHAPES_MAX) return no('big');
  const shapes = cleanShapes(arr, numbered ? DEF_COLOR : color).filter(Boolean);
  const skipped = arr.length - shapes.length;
  if (numbered && skipped) return no('damaged');
  if (!shapes.length) return no('empty');
  if (tooBig(shapes)) return no('big');
  const name = cleanText(nitc?.plan, NAME_MAX);
  const plan = { v: VERSION, id: '', type: 'own', name, auto: !name, note: '', created: now, updated: now, view: null, shapes, area: null, past: [] };
  if (numbered) {
    Object.assign(plan, {
      id: meta.id, type: cleanType(meta.type), auto: !name || meta.auto === true, note: cleanText(meta.note, NOTE_MAX, true),
      updated: Number.isFinite(meta.updated) && meta.updated > 0 ? Math.min(meta.updated, now) : now,
      area: cleanRecipe(meta.area), past: cleanPast(meta.past),
    });
    const route = cleanRoute(meta.route);
    if (route) plan.route = route;
  } else plan.type = typeByLines(shapes);
  return { ok: true, plan, numbered, skipped };
}

// ---- names and dates ----
export const fullName = (plan) => `${TYPES[plan.type]} · ${plan.name}`;

// our own months: the name must not depend on the browser's language
const MONTHS = ['янв.', 'февр.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
const two = (n) => String(n).padStart(2, '0');
export const timeText = (ts) => { const d = new Date(ts); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
// «24 дек.», with the year unless it is the current one
export function dayText(ts, now = Date.now()) {
  const d = new Date(ts), year = d.getFullYear();
  return `${d.getDate()} ${MONTHS[d.getMonth()]}` + (year === new Date(now).getFullYear() ? '' : ` ${year}`);
}

// anchor: the star's anchor portal; imported: a plan that came without a name
export const autoName = ({ now = Date.now(), anchor = '', imported = false } = {}) =>
  cleanText(anchor, NAME_MAX) || (imported ? 'Импорт ' : '') + dayText(now, now);

// a name of the kind autoName() gives with no portal, whenever it was
export const isDayName = (name) => new RegExp(`^(Импорт )?\\d{1,2} (${MONTHS.join('|').replace(/\./g, '\\.')})( \\d{4})?$`).test(name);
// name, or with the first free number: «Кафе (2)»; taken: the names in use
export function uniqueName(name, taken) {
  const names = new Set(taken);
  let out = name;
  for (let n = 2; names.has(out); n++) out = `${name.slice(0, NAME_MAX - 5).trimEnd()} (${n})`;
  return out;
}
