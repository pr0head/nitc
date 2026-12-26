// What «Небо» says: a question in words, what the app advises, what there is in all, what has been looked at. Plain text,
// the panel escapes it. No DOM here.
import { FACTION } from '../config.js';
import { errText } from '../ui/errors.js';
import { cleanText, linksText, plural } from './plan-format.js';
import { checkText, clock, heldText, inText, lackText, piecesText, WHY } from './plan-check.js';
import { awayText, endText, keptWords } from './plan-raze.js';
import { cap, fieldsText, inOrder, isKept as stays, pathText, quoted, thingsText } from './plan-steps.js';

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
  const fields = others.filter((h) => h.field).length, all = [raze && `снести порталов: ${raze}`, flip && `вирусов: ${flip}`, others.length && `оставлено другим: ${both(others.length - fields, fields)}`].filter(Boolean).join(', ');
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
    case 'full': case 'links': return s.wait ? pause(s) : `Проверено в ${clock(s.at)}`;
    case 'failed': return s.wait ? pause(s) : WHY[s.why] ?? 'Проверить не удалось';
    default: return s.wait ? pause(s) : `Проверено в ${clock(s.at)}, не всё`;
  }
}
// and in full
// asOf: when all of the links were last known, if that is too long ago to say so of now
export function checkedText(s, { asOf = 0 } = {}) {
  if (s.state === 'none' || s.state === 'failed') return '';
  if (!s.pieces) return s.state === 'busy' ? '' : s.state === 'full' ? `Все линки и порталы плана${asOf ? `, линки в ${clock(asOf)}` : ''}.` : `${checkText(s)}.`;
  const { seen, of } = s.pieces, lack = s.state === 'busy' ? '' : lackText(s);
  const portals = s.seen === s.of ? 'Порталы проверены' : s.near ? 'Порталы проверены у ближайших шагов, резонаторы и моды остальных посмотрим, когда до них дойдёт очередь' : `Порталы: проверено ${s.seen} из ${s.of}`;
  return [`Линки: ${seen === of ? `проверены все${asOf ? `, последний раз в ${clock(asOf)}` : ''}` : `проверено ${piecesText(seen)} из ${of}`}`, s.ready && portals, lack && lack[0].toUpperCase() + lack.slice(1)].filter(Boolean).join('. ') + '.';
}

// ---- the watching ----
const MIN = 60_000;
const agoText = (ms) => (ms < 5000 ? 'только что' : ms < 90_000 ? `${Math.floor(ms / 5000) * 5} с назад` : `${spanText(ms)} назад`);
export const OTHER_TAB = 'Слежение уже идёт в другой вкладке. Остановите его там или закройте её';
const SOON_MS = 5000; // it begins in a moment: nothing to count down
const onText = (w, partly, known, now) => {
  const part = partly ? ', проверено не всё' : '';
  if (w.at < w.since) return '● Слежу';
  if (known === undefined || (partly && w.trusted)) return `● Слежу · ${agoText(now - w.at)}${part}`;
  return partly || !known ? `● Слежу${part}` : `● Слежу · ${w.trusted ? '' : 'карта: '}${agoText(now - known)}`;
};
// our own thrift of the first minute (sky-watch.js), not the server's limit
const youngText = (w, wait) => (w.at >= w.since ? `Продолжу через ${inText(wait)}: бережём лимит запросов` : wait > SOON_MS ? `Начну через ${inText(wait)}: бережём лимит запросов` : 'Включаю слежение…');
const ENDED = { other: OTHER_TAB, legal: `Слежение остановлено: ${errText('legal_required')}`, denied: `Слежение остановлено: ${errText('origin_denied')}` };
export const endedText = ({ why, at }) => ENDED[why] ?? `Слежение остановлено в ${clock(at)}`;
// w: status() of sky-watch.js; partly: not all of the plan's place has been seen; known: as of when all of it is, 0: not all → the line, null: the check has the word
export function watchText(w, { partly = false, known } = {}, now = Date.now()) {
  switch (w.state) {
    case 'busy': return 'Включаю слежение…';
    case 'on': return onText(w, partly, known, now);
    case 'held': return w.held.why === 'young' ? youngText(w, Math.max(1000, w.held.until - now)) : heldText({ why: w.held.why, wait: w.held.until && Math.max(1000, w.held.until - now) });
    case 'rest': return 'Слежение на паузе';
    case 'stopped': return endedText(w.stopped);
    default: return null;
  }
}
export const FLOOD = 'Событий слишком много, часть увидим на карте';
// ms: how long the map takes to go round the plan
export const missedText = (ms) => `Часть событий COMM не прочитали: ищем пропущенное по карте, до ${roundText(ms)}`;
export const blindText = (ms) => `COMM пока не показала линков другой фракции: новые помехи ищем по карте, до ${roundText(ms)}`;
const roundText = (ms) => (ms <= 90 * MIN ? `${Math.ceil(ms / MIN)} мин` : `${Math.ceil(ms / 60 / MIN)} ч`);
const spanText = (ms) => (ms < 90 * MIN ? `${Math.round(ms / MIN)} мин` : ms < 36 * 60 * MIN ? `${Math.round(ms / 60 / MIN)} ч` : `${Math.round(ms / 24 / 60 / MIN)} дн`);

// ---- the losses, see sky-news.js ----
const bare = (p) => p.name || 'без имени', endsText = (ends) => inOrder(ends).map(bare).join(' – ');
const atText = (x) => `${x.p.name ? `У портала ${quoted(x.p)}` : 'У портала без имени'} упали линки плана: ${x.ids.length}`;
export const lossTitle = (x) => (x.kind === 'link' ? `Упал линк плана ${endsText(x.ends)}` : x.bare ? atText(x) : `${x.held ? `Противник захватил ${quoted(x.p)}` : `${x.p.name ? `Портал ${quoted(x.p)}` : 'Портал без имени'} снесли`}${x.ids.length ? `, упало линков плана: ${x.ids.length}` : ''}`);
// of the question of a portal: what the last trouble has brought, '': there was no other
export function anewText(x) {
  if (!x.anew) return '';
  const { what, ids } = x.anew, n = ids.length, one = n === 1 && x.ids.find(([id]) => id === ids[0]);
  return `Новое: ${what === 'links' ? (one ? `упал линк ${endsText(one[1])}` : `упало линков: ${n}`) : [what === 'held' ? 'портал захвачен' : 'портал снесли', n && `упало линков: ${n}`].filter(Boolean).join(', ')}`;
}
export const lossesTitle = (n) => `Упало линков плана: ${n}`;
export function lossAdvice(now, x) {
  const step = x.kind === 'link' ? now.steps.find((s) => s.todo.some((e) => e.id === x.id)) : now.steps.find((s) => !s.done && s.portal.key === x.key), at = step ? `: шаг ${step.n}` : '';
  return (x.kind === 'link' || x.bare ? 'Кинуть заново' : x.held ? 'Снести и захватить заново' : 'Захватить заново') + at;
}
// at another place: about these new questions, [{kind, h or x}], see update() of sky-news.js
export function newsTitle(now, heard) {
  if (heard.length > 1) return `Новых вопросов в «Небе»: ${heard.length}`;
  const [{ kind, h, x }] = heard;
  if (kind === 'hurdle') return `Новая помеха: ${titleText(now, { hurdles: [h] }).replace(/^./, (c) => c.toLowerCase()).replace(/: [^:]*$/, '')}`;
  if (kind === 'link') return lossTitle({ kind, ...x });
  // of a portal asked about before only what is new
  const ids = [...x.ids].filter(([id]) => !x.anew || x.anew.ids.includes(id));
  if (x.anew?.what === 'links') return ids.length === 1 ? lossTitle({ kind: 'link', ends: ids[0][1] }) : atText({ ...x, ids });
  return lossTitle({ kind, ...x, ids });
}

// ---- the feed ----
const DID = { capture: 'захватил', raze: 'снёс', link: 'кинул линк с портала', field: 'поставил поле у портала', unlink: 'снял линк у портала', unfield: 'снял поле у портала' };
const OWNER = { mine: 'теперь ваш', neu: 'теперь ничей', enemy: 'теперь у противника' };
const thingText = (x) => `${x.field ? 'поле' : 'линк'} ${endsText(x.ends)}`;
const NAMED = { waits: ['На карте его ещё нет', 'На карте его ещё нет'], missing: ['На карте он не появился', 'На карте оно не появилось'], fell: ['Он уже упал', 'Оно уже упало'] };
export function feedText(x) {
  switch (x.type) {
    case 'near': return `Противник рядом с планом: ${x.nick || 'кто-то'} ${DID[x.what]} ${quoted(x.p)}${x.m ? `, ${pathText(x.m)} от ${x.by.name ? quoted(x.by) : 'портала плана'}` : ''}`;
    case 'owner': return `Портал плана сменил владельца: ${quoted(x.p)} ${OWNER[x.side]}`;
    case 'step': return `${cap(quoted(x.p))}: шаг построен, ${linksText(x.links)}`;
    case 'named': return `COMM сообщает: ${thingText(x)} ${x.field ? `накрыло ${quoted(x.over)}` : 'пересёк план'}. ${NAMED[x.what][x.field ? 1 : 0]}`;
    case 'clear': return `Больше не мешает: ${thingText(x)}`;
    default: return `Пока вас не было (${spanText(x.ms)}). ${cap([x.hurdles && `новых помех: ${x.hurdles}`, x.fell && `упало линков: ${x.fell}`].filter(Boolean).join(', '))}`;
  }
}
export const feedEmpty = (on) => (on ? 'Пока тихо. Здесь появятся противник рядом и построенные шаги.' : 'Включите слежение, и здесь появятся события вокруг плана.');

// ---- for the chat ----
// Plain text of a question or of a line of the feed; plan: its name; at: when it was, 0: not known; link(p) → the address of a portal's card, ''.
// No coordinates, and nothing of where the player is
const chatName = (p) => cleanText(p.name ?? '', 200) || 'портал без имени', chatEnds = (ends) => ends.map(chatName).join(' – ');
const headOf = (plan, at) => `План «${cleanText(plan, 80)}»${at ? `, ${clock(at)}` : ''}. `;
export function chatQuestion({ now, group: { hurdles, portal }, plan, at, link }) {
  const [h] = hurdles, spot = (p) => [chatName(p), link(p)].filter(Boolean).join(' '), of = FACTION[h.faction]?.name ?? '', over = new Set(hurdles.flatMap((x) => x.over)).size, to = h.portal ?? portal ?? h.advice;
  const ours = h.mine ? ' нашей фракции' : of && ` ${of}`;
  const what = hurdles.length > 1 ? `Мешают ${thingsText(hurdles)}${ours}, не кинуть ${linksText(over)} плана.`
    : h.field ? (() => { const under = now.plan.portals.filter((p) => h.under.has(p.key)); return `Поле${ours} накрыло ${under.length === 1 ? `${chatName(under[0])}, отсюда` : `порталов: ${h.under.size},`} не кинуть ${linksText(over)}.`; })()
      : h.mine ? `Мешает линк${ours} ${chatEnds(h.ends)}.` : `Линк${ours} ${chatEnds(h.ends)} пересёк ${linksText(over)} плана.`;
  const shared = h.ends.filter((p) => hurdles.every((x) => x.ends.some((q) => q.key === p.key)));
  const then = h.others ? `Просим ${h.mine ? 'применить вирус' : 'снести'}: ${(shared.length ? shared : h.ends).map(spot).join(' или ')}` : to ? (h.mine ? `Нужен вирус на ${spot(to)}` : `Снести: ${spot(to)}`) : `Концы: ${h.ends.map(spot).join(', ')}`;
  return `${headOf(plan, at)}${what}${h.mine && hurdles.length === 1 && !h.field ? ' ' : '\n'}${then}`;
}
export function chatLoss({ loss: x, plan, at, link }) {
  if (x.kind === 'link') return `${headOf(plan, at)}Упал линк ${chatEnds(x.ends)}. ${[chatName(x.ends[0]), link(x.ends[0])].filter(Boolean).join(' ')}`;
  if (x.bare) return `${headOf(plan, at)}Упали линки плана у портала ${chatName(x.p)}: ${x.ids.length}. ${link(x.p)}`.trimEnd();
  return `${headOf(plan, at)}${x.held ? `Противник захватил ${chatName(x.p)}` : `Снесли портал ${chatName(x.p)}`}${x.ids.length ? `, упало линков плана: ${x.ids.length}` : ''}. ${link(x.p)}`.trimEnd();
}
export function chatLosses({ losses, plan, at }) {
  const names = losses.slice(0, FEW).map((x) => chatEnds(x.ends)).join(', ');
  return `${headOf(plan, at)}Упало линков плана: ${losses.length}. ${names}${losses.length > FEW ? ` и ещё ${losses.length - FEW}` : ''}`;
}
export function chatFeed({ rec: x, plan, link }) {
  const spot = (p) => [chatName(p), link(p)].filter(Boolean).join(' '), name = `«${cleanText(plan, 80)}»`;
  if (x.type === 'near') return `${clock(x.at)}. Противник рядом с планом ${name}: ${cleanText(x.nick, 60) || 'кто-то'} ${DID[x.what]} ${spot(x.p)}`;
  if (x.type === 'owner') return `${headOf(plan, x.at)}Портал ${chatName(x.p)} ${{ mine: 'теперь наш', neu: 'теперь ничей', enemy: 'теперь у противника' }[x.side]}. ${link(x.p)}`.trimEnd();
  if (x.type === 'step') return `${headOf(plan, x.at)}${cap(chatName(x.p))}: шаг построен, ${linksText(x.links)}`;
  if (x.type === 'clear') return `${headOf(plan, x.at)}Больше не мешает: ${x.field ? 'поле' : 'линк'} ${chatEnds(x.ends)}`;
  if (x.type === 'named') return `${headOf(plan, x.at)}COMM сообщает: ${x.field ? 'поле' : 'линк'} ${chatEnds(x.ends)} ${x.field ? `накрыло ${chatName(x.over)}` : 'пересёк план'}. ${NAMED[x.what][x.field ? 1 : 0]}.\nКонцы: ${x.ends.map(spot).join(', ')}`;
  return `${headOf(plan, 0)}${feedText(x)}`;
}
