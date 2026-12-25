// What «Небо» says: a question in words, what the app advises, what there is in all, what has been looked at. Plain text,
// the panel escapes it. No DOM here.
import { linksText, plural } from './plan-format.js';
import { checkText, clock, inText, lackText, piecesText, WHY } from './plan-check.js';
import { awayText, endText, keptWords } from './plan-raze.js';
import { fieldsText, isKept as stays, quoted, thingsText } from './plan-steps.js';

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
// how many throws of the plan these hurdles are in the way of
const throwsOf = (hurdles) => new Set(hurdles.flatMap((h) => h.over)).size;
// One of the player's own faction, before the choice: what it costs to leave it. Throws that what the player keeps is in the way
// of already are no part of that; are they all such, a virus is of no use
export function priceText(now, { hurdles }) {
  const kept = now.hurdles.filter((h) => stays(h) && !hurdles.includes(h)), lost = new Set(kept.flatMap((h) => h.over)), all = throwsOf(hurdles);
  const over = new Set(hurdles.flatMap((h) => h.over).filter((id) => !lost.has(id)));
  if (over.size) return `Если оставить, не кинуть ${linksText(over.size)}`;
  const by = kept.filter((h) => h.over.some((id) => hurdles.some((x) => x.over.includes(id))));
  return `${all > 1 ? `Эти ${linksText(all)}` : 'Этот линк'} и так не кинуть: ${by.length > 1 ? 'мешают' : 'мешает'} ${keptWords(by)}`;
}
// what the app advises about it, or the player has picked; kept: that is to leave it; turned: it was of another faction when
// the player picked, and no word was given about this one
export function adviceText(now, { hurdles }, { kept = false, turned = false } = {}) {
  if (kept) return `Остаётся: ${linksText(throwsOf(hurdles))} плана не кинуть`;
  const named = (p) => quoted(p) + (p.name ? '' : ` (${awayText(now, p)})`);
  const [h] = hurdles, mine = !turned && hurdles.every((x) => x.said !== undefined) ? ', как вы выбрали' : '';
  if (h.others) return `${h.mine ? 'Снимут' : 'Снесут'} другие${mine}`;
  if (h.portal) return `${h.mine ? 'Вирус на' : 'Снести'} ${named(h.portal)}${h.step ? `: шаг ${h.step.n}` : ''}${h.said === h.portal.key ? mine : ''}`;
  return h.advice ? `Советуем вирус на ${named(h.advice)}` : '';
}
const AGAIN = { made: ['Линк кинули заново', 'Поле поставили заново'], back: ['Линк снова на карте', 'Поле снова на карте'], throws: ['Теперь мешает и другим линкам плана'], advice: ['Совет изменился'] };
export const againText = ({ hurdles }, again) => [...new Set(hurdles.map((h) => { const why = again(h), whose = h.mine ? 'вашей' : 'другой', [link, field = link] = why === 'side' ? [`Линк теперь ${whose} фракции`, `Поле теперь ${whose} фракции`] : AGAIN[why] ?? []; return h.field ? field : link; }))].filter(Boolean).join('. ');
// the links of the plan it is across of
const FEW = 5;
export function overText(now, h) {
  const names = new Map([...now.plan.links, ...now.plan.skipped].map((e) => [e.id, `${endText(now, e.a)} – ${endText(now, e.b)}`])), all = h.over.map((id) => names.get(id)).filter(Boolean);
  return all.length ? `${h.field ? 'Не кинуть' : 'Пересекает'}: ${all.slice(0, FEW).join(', ')}${all.length > FEW ? ` и ещё ${all.length - FEW}` : ''}` : '';
}

// what there is in all: {links, fields, by: faction → how many, raze, flip: portals, others: links and fields left to others,
// lost: see lostOf()}; isKept(h): left standing by the player's word, there is nothing to flip for it
export function sumOf(now, isKept = () => false) {
  const { hurdles } = now, by = {}, portals = (mine) => new Set(hurdles.filter((h) => h.mine === mine && !h.others && !isKept(h)).map((h) => (h.portal ?? h.advice)?.key).filter(Boolean)).size;
  for (const h of hurdles) by[h.faction] = (by[h.faction] || 0) + 1;
  const fields = hurdles.filter((h) => h.field).length;
  return { links: hurdles.length - fields, fields, by, raze: portals(false), flip: portals(true), others: hurdles.filter((h) => h.others), lost: lostOf(now, isKept) };
}
// what the kept ones cost: {throws: of the plan that can't be made, links, fields: how many are kept}, null: none are
export function lostOf(now, isKept) {
  const kept = now.hurdles.filter(isKept), fields = kept.filter((h) => h.field).length;
  return kept.length ? { throws: throwsOf(kept), links: kept.length - fields, fields } : null;
}
const lostText = ({ throws, links, fields }) => `Из-за ваших ${[links && 'линков', fields && 'полей'].filter(Boolean).join(' и ')} не кинуть линков плана: ${throws}`;
// nothing is asked, but it isn't all solved
const keptText = (lost, { partly, asOf }) => [asOf ? `На ${clock(asOf)} вопросов нет` : partly ? 'По найденному вопросов нет. Проверено не всё' : 'Вопросов нет', lostText(lost)].join('. ');
const both = (links, fields) => [links && linksText(links), fields && fieldsText(fields)].filter(Boolean).join(' и ');
export const inWayText = ({ links, fields }) => `${links + fields === 1 ? 'Мешает' : 'Мешают'} ${both(links, fields)}`;
export function toDoText({ raze, flip, others }) {
  const fields = others.filter((h) => h.field).length, all = [raze && `снести порталов: ${raze}`, flip && `перекрасить: ${flip}`, others.length && `оставлено другим: ${both(others.length - fields, fields)}`].filter(Boolean).join(', ');
  return all && all[0].toUpperCase() + all.slice(1) + '.';
}

// No question is open. seen: all the links of the plan's place have been; some: any of them; asOf: when, if that is too long ago
// to say so of now, or the last check has failed
export function calmText({ links, fields, lost }, { seen, some, asOf }) {
  if (lost) return `${keptText(lost, { partly: !seen, asOf: seen && asOf })}.`;
  const n = [links && `Мешающих линков: ${links}`, fields && `мешающих полей: ${fields}`].filter(Boolean).join(', ').replace(/^м/, 'М');
  if (!seen) return n ? 'Из найденного всё решено. Проверено не всё.' : some ? 'Среди проверенного помех нет.' : 'План ещё не проверен.';
  if (asOf) return n ? `На ${clock(asOf)} всё решено. ${n}.` : `На ${clock(asOf)} помех не было.`;
  return n ? `Всё решено. ${n}.` : 'Плану ничего не мешает.';
}
// What the places' buttons and the strip may say by onCounts() of draw-crosses.js: less: not all is known as of now; asOf: when it was,
// if ever. «?» of a large plan goes by its nearest steps, the words by all of its links (partly)
export const knownOf = ({ unchecked, partly, asOf }) => ({ less: !!(unchecked || partly), asOf: unchecked && !partly && asOf || 0 });
// at the places' buttons. open: null, not counted yet
export function placeNote(counts) {
  const { open, links, fields, lost } = counts, { less: unchecked, asOf } = knownOf(counts);
  if (lost && open === 0) return keptText(lost, { partly: unchecked, asOf });
  if (!open && !(links + fields) && unchecked && !counts.unchecked) return 'Среди проверенного помех нет';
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
  if (s.state === 'none' || s.state === 'failed') return '';
  if (!s.pieces) return s.state === 'busy' ? '' : s.state === 'full' ? 'Все линки и порталы плана.' : `${checkText(s)}.`;
  const { seen, of } = s.pieces, lack = s.state === 'busy' ? '' : lackText(s);
  const portals = s.seen === s.of ? 'Порталы проверены' : s.near ? 'Порталы проверены у ближайших шагов, резонаторы и моды остальных посмотрим, когда до них дойдёт очередь' : `Порталы: проверено ${s.seen} из ${s.of}`;
  return [`Линки: ${seen === of ? 'проверены все' : `проверено ${piecesText(seen)} из ${of}`}`, s.ready && portals, lack && lack[0].toUpperCase() + lack.slice(1)].filter(Boolean).join('. ') + '.';
}
