// What «Небо» says: a question in words, what the app advises, what there is in all, what has been looked at. Plain text,
// the panel escapes it. No DOM here.
import { linksText, plural } from './plan-format.js';
import { checkText, clock, inText, lackText, piecesText, WHY } from './plan-check.js';
import { awayText } from './plan-raze.js';
import { fieldsText, quoted, thingsText } from './plan-steps.js';

// The hurdles as they stand in the panel: those that fall with one portal together, asked again before the rest, then what
// stays, then in the order of the steps. again(h): why the question is open once more, or null
// → [{key, hurdles, portal: they fall with, or advised, null: none, again}]
export function groupsOf(now, hurdles, again = () => null) {
  const out = new Map();
  for (const h of hurdles) {
    const portal = h.portal ?? h.advice ?? null, why = again(h), key = [why ? 'again' : '', h.portal ? 'step' : 'stays', h.mine ? 'mine' : '', portal && !h.others ? portal.key : h.id].join(' ');
    if (!out.has(key)) out.set(key, { key, hurdles: [], portal: h.others ? null : portal, again: !!why });
    out.get(key).hurdles.push(h);
  }
  const at = ({ hurdles: [h] }) => h.step?.n ?? 0;
  return [...out.values()].sort((x, y) => y.again - x.again || at(x) - at(y));
}

const endText = (now, p) => p.name || `без имени (${awayText(now, p)})`;
export function titleText(now, { hurdles, portal }) {
  const [h] = hurdles, over = linksText(h.over.length);
  if (hurdles.length > 1) return `Через ${quoted(portal)} мешают ${thingsText(hurdles)}${h.mine ? ' вашей фракции' : ''}`;
  if (h.field) {
    const under = now.plan.portals.filter((p) => h.under.has(p.key));
    return `Поле${h.mine ? ' вашей фракции' : ''} накрыло ${under.length === 1 ? quoted(under[0]) : plural(h.under.size, 'портал', 'портала', 'порталов')}: не кинуть ${over}`;
  }
  const link = h.ends.map((p) => endText(now, p)).join(' – ');
  return h.mine ? `Линк вашей фракции ${link} пересекает план: ${over}` : `Линк ${link} пересёк план: ${over}`;
}
// what the app advises about it, or the player has picked
export function adviceText(now, { hurdles }) {
  const named = (p) => quoted(p) + (p.name ? '' : ` (${awayText(now, p)})`);
  const [h] = hurdles, mine = hurdles.every((x) => x.said !== undefined) ? ', как вы выбрали' : '';
  if (h.others) return `${h.mine ? 'Снимут' : 'Снесут'} другие${mine}`;
  if (h.portal) return `${h.mine ? 'Вирус на' : 'Снести'} ${named(h.portal)}${h.step ? `: шаг ${h.step.n}` : ''}${h.said === h.portal.key ? mine : ''}`;
  return h.advice ? `Советуем вирус на ${named(h.advice)}` : '';
}
const AGAIN = { made: ['Линк кинули заново', 'Поле поставили заново'], back: ['Линк снова на карте', 'Поле снова на карте'], throws: ['Теперь мешает и другим линкам плана'], advice: ['Совет изменился'] };
export const againText = ({ hurdles }, again) => [...new Set(hurdles.map((h) => { const [link, field = link] = AGAIN[again(h)] ?? []; return h.field ? field : link; }))].filter(Boolean).join('. ');
// the links of the plan it is across of
const FEW = 5;
export function overText(now, h) {
  const names = new Map([...now.plan.links, ...now.plan.skipped].map((e) => [e.id, `${endText(now, e.a)} – ${endText(now, e.b)}`])), all = h.over.map((id) => names.get(id)).filter(Boolean);
  return all.length ? `${h.field ? 'Не кинуть' : 'Пересекает'}: ${all.slice(0, FEW).join(', ')}${all.length > FEW ? ` и ещё ${all.length - FEW}` : ''}` : '';
}

// what there is in all: {links, fields, by: faction → how many, raze, flip: portals, others: links and fields left to others}
export function sumOf(now) {
  const { hurdles } = now, by = {}, portals = (mine) => new Set(hurdles.filter((h) => h.mine === mine && !h.others).map((h) => (h.portal ?? h.advice)?.key).filter(Boolean)).size;
  for (const h of hurdles) by[h.faction] = (by[h.faction] || 0) + 1;
  const fields = hurdles.filter((h) => h.field).length;
  return { links: hurdles.length - fields, fields, by, raze: portals(false), flip: portals(true), others: hurdles.filter((h) => h.others) };
}
const both = (links, fields) => [links && linksText(links), fields && fieldsText(fields)].filter(Boolean).join(' и ');
export const inWayText = ({ links, fields }) => `${links + fields === 1 ? 'Мешает' : 'Мешают'} ${both(links, fields)}`;
export function toDoText({ raze, flip, others }) {
  const fields = others.filter((h) => h.field).length, all = [raze && `снести порталов: ${raze}`, flip && `перекрасить: ${flip}`, others.length && `оставлено другим: ${both(others.length - fields, fields)}`].filter(Boolean).join(', ');
  return all && all[0].toUpperCase() + all.slice(1) + '.';
}

// No question is open. seen: all the links of the plan's place have been; some: any of them; asOf: when, if that is too long ago
// to say so of now, or the last check has failed
export function calmText({ links, fields }, { seen, some, asOf }) {
  const n = [links && `Мешающих линков: ${links}`, fields && `мешающих полей: ${fields}`].filter(Boolean).join(', ').replace(/^м/, 'М');
  if (!seen) return n ? 'Из найденного всё решено. Проверено не всё.' : some ? 'Среди проверенного помех нет.' : 'План ещё не проверен.';
  if (asOf) return n ? `На ${clock(asOf)} всё решено. ${n}.` : `На ${clock(asOf)} помех не было.`;
  return n ? `Всё решено. ${n}.` : 'Плану ничего не мешает.';
}
// at the places' buttons. open: null, not counted yet
export function placeNote({ open, links, fields, unchecked, asOf }) {
  const solved = links + fields > 0 && open != null, was = unchecked && asOf, now = !unchecked || was;
  const what = open ? `Ждут решения: ${open}` : links + fields && !solved ? `План пересекают линки на карте: ${links}` : solved ? (now ? 'Всё решено' : 'Из найденного всё решено') : now ? 'Плану ничего не мешает' : '';
  if (was) return open || !what ? [what, `Проверено в ${clock(asOf)}`].filter(Boolean).join('. ') : solved ? `На ${clock(asOf)} всё решено` : `На ${clock(asOf)} помех не было`;
  return [what, unchecked && 'Проверено не всё'].filter(Boolean).join('. ');
}

// ---- the check ----
// One short line; s: status() of plan-check.js; load: the refresh of the map in sight, {busy, refused: {why, until} or true}
export function stateText(s, { busy, refused } = {}, now = Date.now()) {
  if (s.state === 'busy') return checkText(s);
  if (busy) return 'Обновляю карту…';
  // nothing goes on by itself here: the player may press again then
  const pause = ({ why, wait }) => `${why === 'network' ? 'Нет связи' : WHY[why ?? 'limit']}, повторить можно через ${inText(wait)}`;
  if (refused) return refused !== true && refused.until > now ? pause({ why: refused.why, wait: refused.until - now }) : 'Карта не обновилась';
  switch (s.state) {
    case 'none': return 'План ещё не проверен';
    case 'full': case 'links': return `Проверено в ${clock(s.at)}`;
    case 'failed': return s.wait ? pause(s) : WHY[s.why] ?? 'Проверить не удалось';
    default: return s.wait ? pause(s) : `Проверено в ${clock(s.at)}, не всё`;
  }
}
// and in full
export function checkedText(s) {
  if (s.state === 'none') return '';
  if (!s.pieces) return s.state === 'busy' ? '' : s.state === 'full' ? 'Все линки и порталы плана.' : `${checkText(s)}.`;
  const { seen, of } = s.pieces, lack = s.state === 'busy' ? '' : lackText(s);
  const portals = s.seen === s.of ? 'Порталы проверены' : s.near ? 'Порталы проверены у ближайших шагов, резонаторы и моды остальных посмотрим, когда до них дойдёт очередь' : `Порталы: проверено ${s.seen} из ${s.of}`;
  return [`Линки: ${seen === of ? 'проверены все' : `проверено ${piecesText(seen)} из ${of}`}`, s.ready && portals, lack && lack[0].toUpperCase() + lack.slice(1)].filter(Boolean).join('. ') + '.';
}
