// Two versions of one plan: ours and one that came back from another player.
// Which is newer is told by the revisions already exchanged (`past`), never by
// the clocks of two phones. No DOM and no map here.
import { PAST_MAX, planParts, revOf, round6, sentParts } from './plan-format.js';
import { fieldsOf } from './plan-steps.js';
import { changeRoute, mapRoute, openRoute } from './plan-route.js';
import { sameRecipe } from './plan-recipe.js';

// the revisions exchanged, the latest last, each once
export const mergePast = (...lists) => {
  const all = lists.flat();
  return all.filter((r, i) => all.lastIndexOf(r) === i).slice(-PAST_MAX);
};

// What the file is to ours: 'same'; 'newer' (its author started from what we have
// now); 'older' (we have had it already); 'apart' (each has changes of its own)
export function compareVersions(ours, file) {
  const mine = revOf(ours), theirs = revOf(file);
  if (mine === theirs) return 'same';
  if (file.past.includes(mine)) return 'newer';
  return ours.past.includes(theirs) ? 'older' : 'apart';
}

const spot = (p) => `${round6(p.lat)},${round6(p.lng)}`;
const points = (shapes) => new Map(shapes.flatMap((s) => s.latLngs).map((p) => [spot(p), p]));
const missing = (a, b) => [...a.keys()].filter((k) => !b.has(k));

function fieldsDiff(a, b) {
  try { return { from: fieldsOf(a.shapes, a.route), to: fieldsOf(b.shapes, b.route) }; } catch (error) { console.error(error); return null; }
}
// What is to be taken down for what is in the way: [{id: its ends, from, to}] of those that are otherwise now, from and to:
// the portal, null: others do it, undefined: nothing is chosen
function razeDiff(a, b) {
  const [was, now] = [openRoute(a), openRoute(b)], point = (open, id) => {
    const got = open.raze.get(id);
    return got && (got.portal === null ? null : open.points.get(got.portal));
  };
  return [...new Set([...was.raze.keys(), ...now.raze.keys()])].map((id) => ({ id, from: point(was, id), to: point(now, id) }))
    .filter(({ from, to }) => !from !== !to || from !== to && !(from && spot(from) === spot(to)));
}
const besides = (route) => {
  const { points: _, raze: __, ...open } = openRoute(changeRoute(route, (o) => o.raze.clear()));
  return Object.values(open).map((x) => (x instanceof Map ? [...x].sort() : x instanceof Set ? [...x].sort() : x));
};
// what changes if the file takes the place of ours
// fields: null, if they can't be counted
export function planDiff(ours, file) {
  const a = sentParts(ours), b = sentParts(file);
  const pa = points(a.shapes), pb = points(b.shapes);
  const from = planParts(a.shapes), to = planParts(b.shapes);
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  // the numbers in the shapes are a copy of the route's order: then only the
  // directions are the links' own news
  const route = !same(a.route, b.route), what = (e) => (route ? [e.from, e.by] : e);
  return {
    portals: { added: missing(pb, pa).map((k) => pb.get(k)), removed: missing(pa, pb).map((k) => pa.get(k)) },
    links: { from: from.size, to: to.size, added: missing(to, from).length, removed: missing(from, to).length },
    fields: fieldsDiff(a, b),
    order: [...to].some(([id, e]) => from.has(id) && !same(what(e), what(from.get(id)))),
    route: route && !same(besides(a.route), besides(b.route)),
    raze: razeDiff(a.route, b.route),
    area: !sameRecipe(a.area, b.area), // what it was worked out from last is no parameter
    note: a.note !== b.note,
  };
}

// The difference in words, only what has changed. nameOf(point): the portal's
// name, or '' if it isn't known; then the portals are counted, not named. virus(id): whether it is a link of
// the player's own faction. note: false: the note is shown beside
const RAZES = 3; // so many are named
export function diffLines(diff, nameOf, { virus = () => false, note = true } = {}) {
  const out = [];
  const portals = (list, one, many, count) => {
    if (!list.length) return;
    const names = list.map(nameOf);
    if (!names.every(Boolean)) { out.push(`${count} порталов: ${list.length}`); return; }
    const shown = names.slice(0, names.length > 3 ? 2 : 3).map((n) => `«${n}»`).join(', ');
    out.push(`${names.length > 1 ? many : one}: ${shown}${names.length > 3 ? ` и ещё ${names.length - 2}` : ''}`);
  };
  const change = ({ from, to }) => (from === to ? `${to}` : `${from} → ${to}`);
  const { links, fields } = diff;
  portals(diff.portals.added, 'Добавлен портал', 'Добавлены порталы', 'Добавлено');
  portals(diff.portals.removed, 'Убран портал', 'Убраны порталы', 'Убрано');
  if (links.added || links.removed) {
    out.push(`Линков: ${change(links)} (${[links.added && `добавлено ${links.added}`, links.removed && `убрано ${links.removed}`].filter(Boolean).join(', ')})`);
  }
  if (!fields) out.push('Сколько полей, посчитать не получилось');
  else if (fields.from !== fields.to) out.push(`Полей: ${change(fields)}`);
  if (diff.order) out.push('Изменены направления или порядок бросков');
  const razed = new Set(diff.raze.map((r) => {
    const name = (p) => { const n = nameOf(p) || p.name; return n ? `«${n}»` : 'портал без имени'; }, own = virus(r.id), { from, to } = r;
    const what = to && (own ? 'Вирус на ' : 'Снести ') + name(to);
    if (to) return from ? `${what} вместо ${name(from)}` : what + (from === null ? ': раньше это делали другие' : '');
    if (to === null) return (own ? 'Вирус поставят другие' : 'Снесут другие') + (from ? `: раньше ${name(from)}` : '');
    return from ? `${own ? 'Вирус на' : 'Снос'} ${name(from)} больше не выбран` : `${own ? 'Вирус' : 'Снос'} больше не оставлен другим`;
  }));
  out.push(...[...razed].slice(0, razed.size > RAZES ? RAZES - 1 : RAZES));
  if (razed.size > RAZES) out.push(`Снос изменён ещё в местах: ${razed.size - RAZES + 1}`);
  if (diff.route) out.push('Изменены шаги: порядок, остановки или пропуски');
  if (diff.area) out.push('Изменены область или параметры');
  if (diff.note && note) out.push('Изменена заметка');
  return out.length || diff.note ? out : ['Линки те же, изменены цвета или другие детали'];
}

// The file's shapes, route and recipe on our exact points: what was sent is rounded to 6
// decimals, and the marks of the thrown links go by 7 (game/link-rules.js)
export function stitch({ shapes, route, area }, ours) {
  const exact = new Map([...(ours.area?.out ?? []), ...(ours.area?.down ?? []), ...(ours.area?.base ?? []), ...(ours.route?.at ?? [])].map((p) => [spot(p), p]));
  for (const [k, p] of points(ours.shapes)) exact.set(k, p);
  const at = (p) => { const { lat, lng } = exact.get(spot(p)) ?? p; return { lat, lng }; };
  const put = (list) => list.map((p) => ({ ...p, ...at(p) }));
  return { shapes: shapes.map((s) => ({ ...s, latLngs: s.latLngs.map(at) })), route: mapRoute(route, at),
    area: area && { ...area, ...(area.base && { base: put(area.base) }), ...(area.out && { out: put(area.out) }), ...(area.down && { down: put(area.down) }) } };
}
