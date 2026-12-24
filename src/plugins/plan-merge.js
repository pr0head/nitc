// Two versions of one plan: ours and one that came back from another player.
// Which is newer is told by the revisions already exchanged (`past`), never by
// the clocks of two phones. No DOM and no map here.
import { PAST_MAX, planParts, revOf, round6, sentParts } from './plan-format.js';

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

// what changes if the file takes the place of ours
export function planDiff(ours, file) {
  const a = sentParts(ours), b = sentParts(file);
  const pa = points(a.shapes), pb = points(b.shapes);
  const from = planParts(a.shapes), to = planParts(b.shapes);
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  return {
    portals: { added: missing(pb, pa).map((k) => pb.get(k)), removed: missing(pa, pb).map((k) => pa.get(k)) },
    links: { from: from.links.size, to: to.links.size, added: missing(to.links, from.links).length, removed: missing(from.links, to.links).length },
    fields: { from: from.fields.size, to: to.fields.size },
    order: [...to.links].some(([id, e]) => from.links.has(id) && !same(e, from.links.get(id))),
    area: !same(a.area, b.area),
    note: a.note !== b.note,
  };
}

// The difference in words, only what has changed. nameOf(point): the portal's
// name, or '' if it isn't known; then the portals are counted, not named
export function diffLines(diff, nameOf) {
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
  if (fields.from !== fields.to) out.push(`Полей: ${change(fields)}`);
  if (diff.order) out.push('Изменены направления или порядок бросков');
  if (diff.area) out.push('Изменены область или параметры');
  if (diff.note) out.push('Изменена заметка');
  return out.length ? out : ['Линки те же, изменены цвета или другие детали'];
}

// The file's shapes on our exact points: what was sent is rounded to 6 decimals,
// and the marks of the thrown links go by 7 (game/link-rules.js)
export function stitch(shapes, ours) {
  const exact = points(ours);
  return shapes.map((s) => ({ ...s, latLngs: s.latLngs.map((p) => {
    const { lat, lng } = exact.get(spot(p)) ?? p;
    return { lat, lng };
  }) }));
}
