// What «Небо» says: what is new, what is in the way in all and with which portals it falls, what has been looked at. Plain text,
// the panel escapes it. No DOM here.
import { FACTION } from '../config.js';
import { errText } from '../ui/errors.js';
import { cleanText, linksText, plural } from './plan-format.js';
import { checkText, clock, heldText, inText, lackText, piecesText, WHY } from './plan-check.js';
import { awayText, endText } from './plan-raze.js';
import { cap, fieldsText, inOrder, pathText, quoted, thingsText } from './plan-steps.js';
import { plainOf } from './sky-ask.js';

const portalOf = (h) => h.portal ?? h.advice ?? null;
// New things as they stand in the panel: those that fall with one portal together, the known ones that are new again before the rest.
// again(h): why it is, or null → [{key, hurdles, portal: they fall with, or advised, null: none, again}]
export function groupsOf(hurdles, again = () => null) {
  const out = new Map();
  for (const h of hurdles) {
    const portal = portalOf(h), why = again(h), key = [why ? 'again' : '', h.mine ? 'mine' : '', portal && !h.others ? portal.key : h.id].join(' ');
    if (!out.has(key)) out.set(key, { key, hurdles: [], portal: h.others ? null : portal, again: !!why });
    out.get(key).hurdles.push(h);
  }
  return [...out.values()].sort((x, y) => y.again - x.again);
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
// what comes of a new thing. Nothing is decided here: one's own is asked about at «Шаги»
export function newsAdvice(now, { hurdles: [h], portal }) {
  if (h.others) return h.mine ? 'Снимут другие' : 'Снесут другие';
  if (h.mine) return h.portal ? `План снимет его вирусом на ${nameIn(now, h.portal)}` : `${portal ? `Советуем вирус на ${nameIn(now, portal)}. ` : ''}Перекрасить или оставить, решите в «Шагах»`;
  return h.portal ? `План снесёт ${nameIn(now, h.portal)}` : 'План его обходит';
}
const AGAIN = { made: ['Линк кинули заново', 'Поле поставили заново'], back: ['Линк снова на карте', 'Поле снова на карте'] };
export const againText = ({ hurdles }, again) => [...new Set(hurdles.map((h) => { const why = again(h), whose = h.mine ? 'вашей' : 'другой', [link, field = link] = why === 'side' ? [`Линк теперь ${whose} фракции`, `Поле теперь ${whose} фракции`] : AGAIN[why] ?? []; return h.field ? field : link; }))].filter(Boolean).join('. ');
// What is in the way in all, by the portals it falls with, as the steps have it: {links, fields: that are in the way with none of their
// links, by: faction → how many, raze, flip: [{portal, hurdles, open: how many are still to be decided about}], the most first,
// others: left to others, left: what the plan goes round or the player leaves, lost: see lostOf()}. isKept(h): left standing by the player's word
export function sumOf(now, isKept = () => false) {
  const hurdles = plainOf(now.hurdles), by = {}, raze = new Map(), flip = new Map(), others = [], left = [];
  for (const h of hurdles) {
    by[h.faction] = (by[h.faction] || 0) + 1;
    const p = portalOf(h), into = h.mine ? flip : raze;
    if (h.others) others.push(h);
    else if (!p || isKept(h)) left.push(h);
    else {
      if (!into.has(p.key)) into.set(p.key, { portal: p, hurdles: [], open: 0 });
      const x = into.get(p.key);
      x.hurdles.push(h); if (!h.portal) x.open++;
    }
  }
  const fields = hurdles.filter((h) => h.field).length, most = (all) => [...all.values()].sort((x, y) => y.hurdles.length - x.hurdles.length);
  return { links: hurdles.length - fields, fields, by, raze: most(raze), flip: most(flip), others, left, lost: lostOf(now, isKept) };
}
// what the kept ones cost: {throws: of the plan that can't be made, links, fields: how many are kept}, null: none are
export function lostOf(now, isKept) {
  const kept = now.hurdles.filter(isKept), told = kept.filter((h) => !h.sides), fields = told.filter((h) => h.field).length;
  return kept.length ? { throws: throwsOf(kept), links: told.length - fields, fields } : null;
}
export const lostText = ({ throws, links, fields }) => `Из-за ваших ${[links && 'линков', fields && 'полей'].filter(Boolean).join(' и ')} не кинуть линков плана: ${throws}`;
const both = (links, fields) => [links && linksText(links), fields && fieldsText(fields)].filter(Boolean).join(' и ');
export const inWayText = ({ links, fields }) => `План${links ? ` ${links === 1 ? 'пересекает' : 'пересекают'} ${linksText(links)}` : ''}${links && fields ? ', его' : ''}${fields ? ` ${fields === 1 ? 'накрывает' : 'накрывают'} ${fieldsText(fields)}` : ''}`;
export function toDoText({ raze, flip }) {
  const all = [raze.length && `снести ${plural(raze.length, 'портал', 'портала', 'порталов')}`, flip.length && `перекрасить ${plural(flip.length, 'портал', 'портала', 'порталов')}`].filter(Boolean).join(' и ');
  return all && `Чтобы их убрать, нужно ${all}.`;
}
// a row of the lists: how much falls with the portal
export const fallsText = ({ hurdles }) => both(hurdles.filter((h) => !h.field).length, hurdles.filter((h) => h.field).length);
// a thing by itself; the portals of a field are its corners
export const thingIn = (now, h) => `${h.field ? 'Поле' : 'Линк'} ${h.ends.map((p) => endText(now, p)).join(' – ')}`;
export const nameIn = (now, p) => quoted(p) + (p.name ? '' : ` (${awayText(now, p)})`);

// How sure what is said on top is. seen: all the links of the plan's place have been; some: any of them; asOf: when, if that is too long ago
// to say so of now, or the last check has failed. n: how much is in the way
export function sureText(n, { seen, some, asOf }) {
  if (n) return !seen ? 'Проверено не всё.' : asOf ? `Так было в ${clock(asOf)}.` : '';
  if (!seen) return some ? 'Среди проверенного помех нет.' : 'План ещё не проверен.';
  return asOf ? `На ${clock(asOf)} помех не было.` : 'Плану ничего не мешает.';
}
// What the places' buttons and the strip may say by onCounts() of draw-crosses.js: less: not all is known as of now; asOf: when it was,
// if ever. «?» of a large plan goes by its nearest steps, the words by all of its links (partly)
export const knownOf = ({ unchecked, partly, asOf }) => ({ less: !!(unchecked || partly), asOf: unchecked && !partly && asOf || 0 });
// at the places' buttons. open: how many are new, null, not counted yet
export function placeNote(counts) {
  const { open, links, fields } = counts, { less, asOf } = knownOf(counts), n = links + fields, was = less && asOf;
  const what = [open && `Нового: ${open}`, n && inWayText({ links, fields })].filter(Boolean).join('. ');
  if (what) return [what, was ? `Проверено в ${clock(asOf)}` : less && 'Проверено не всё'].filter(Boolean).join('. ');
  return was ? `На ${clock(asOf)} помех не было` : !less ? 'Плану ничего не мешает' : counts.unchecked ? 'Проверено не всё' : 'Среди проверенного помех нет';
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
export function lossAdvice(x) {
  return x.kind === 'link' || x.bare ? 'Кинуть заново' : x.held ? 'Снести и захватить заново' : 'Захватить заново';
}
// at another place: about what is new, [{kind, h or x}], see update() of sky-news.js
export function newsTitle(now, heard) {
  if (heard.length > 1) return `Новое в «Небе»: ${heard.length}`;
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
// what the watching is for
export const WATCH_ABOUT = 'Нажмите «Следить», и NITC сообщит, если линк противника пересечёт план, упадёт линк плана или захватят ваш портал.';
export const feedEmpty = (on) => (on ? 'Пока тихо. Здесь появятся противник рядом и построенные шаги.' : WATCH_ABOUT);

// ---- for the chat ----
// Plain text of a new thing or of a line of the feed; plan: its name; at: when it was, 0: not known; link(p) → the address of a portal's card, ''.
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
const FEW = 5; // told by name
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
