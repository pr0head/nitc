// What to do about links and fields on the map that are in the way of the plan: the
// choice of the portal they fall with, the same at «Шаги» and in the linking. HTML as
// text here, what is pressed is the panel's (`data-raze`).
import { distanceM } from '../map/geo.js';
import { esc } from '../ui/esc.js';
import { isOne, linksText } from './plan-format.js';
import { cap, fallsWith, isKept, nameOf, pathText, quoted } from './plan-steps.js';

export const option = (value, text, on, off = false) => `<option value="${esc(value)}"${on ? ' selected' : ''}${off ? ' disabled' : ''}>${esc(text)}</option>`;
// the ends without names are told apart by where they are
export const awayText = (now, q) => `${pathText(Math.min(...now.plan.portals.map((p) => distanceM([p.lat, p.lng], [q.lat, q.lng]))))} от плана`;
const apart = (now, q) => (q.name ? '' : `, ${awayText(now, q)}`);

export const endText = (now, p) => p.name || `без имени (${awayText(now, p)})`;
// The links of the plan that stand and go with a virus on portal q
const thrownToo = (now, q) => fallsWith(now.plan, now.standing)(q.key);
// What the player keeps (isKept() of plan-steps.js) and the virus takes down as well. hurdles: those the virus is for
const goesToo = (now, q, hurdles) => now.hurdles.filter((h) => isKept(h) && !h.sides && !hurdles.includes(h) && h.ends.some((p) => p.key === q.key));
const FEW = 3; // told by name
const keptWords = (hs) => {
  const links = hs.some((h) => !h.field), fields = hs.some((h) => h.field);
  return hs.length > 1 ? `${[links && 'линки', fields && 'поля'].filter(Boolean).join(' и ')}, которые вы оставили` : links ? 'линк, который вы оставили' : 'поле, которое вы оставили';
};
// to be told before the virus is picked, '' if there is nothing to tell
export function tollText(now, q, hurdles) {
  const hs = goesToo(now, q, hurdles), names = hs.slice(0, FEW).map((h) => h.ends.map((p) => endText(now, p)).join(' – '));
  const kept = hs.length ? `С ним ${hs.length > 1 ? 'уйдут' : 'уйдёт'} ${keptWords(hs)}: ${names.join(', ')}${hs.length > FEW ? ` и ещё ${hs.length - FEW}` : ''}` : '', n = thrownToo(now, q);
  return [kept, n && `${kept ? 'И' : 'С ним'} ${isOne(n) ? 'упадёт' : 'упадут'} ${linksText(n)} плана, ${n > 1 ? 'их' : 'его'} кинете заново`].filter(Boolean).join('. ');
}
const tollMark = (hs, n) => (n ? ` · ${isOne(n) ? 'упадёт' : 'упадут'} ${linksText(n)} плана` : '') + (!hs.length ? '' : hs.length > 1 ? ' · уйдут и оставленные' : ` · уйдёт и ${hs[0].field ? 'оставленное поле' : 'оставленный линк'}`);
// the same at a choice of several portals, each as a line of HTML; but: the portal that has been told of already
export const tollsHtml = (now, ends, hurdles, but = null) => ends.filter((q) => q.key !== but?.key).map((q) => [q, tollText(now, q, hurdles)]).filter(([, text]) => text)
  .map(([q, text]) => `<p class="pg-warn">${esc(`Вирус на ${quoted(q)}. ${text}`)}</p>`).join('');

// These of the player's own go with a virus that is not theirs to take back: «Оставить» would change nothing, and which
// virus it is for is told instead. '': they don't, or not all of them
export function alongText(now, hurdles) {
  const held = (h, among) => among.find((x) => x.mine && x.said && h.ends.some((p) => p.key === x.said)), others = now.hurdles.filter((x) => !hurdles.includes(x));
  if (!hurdles.every((h) => h.mine && h.portal && (held(h, others) || (h.said === undefined && !held(h, hurdles))))) return '';
  const by = held(hurdles[0], others);
  return `${hurdles.length > 1 ? 'Уйдут' : 'Уйдёт'} с вирусом ${by ? `для ${by.field ? 'поля' : 'линка'} ${by.ends.map((p) => endText(now, p)).join(' – ')}` : `на ${quoted(hurdles[0].portal)}`}`;
}

// whether a virus on portal q is what the app advises about a hurdle of the player's own faction
export const isAdvised = (h, q) => h.advice?.key === q.key;
// one choice for all these hurdles: the ends they share. now: planSteps(); asked: it is still to be chosen, for
// those of the player's own faction, that stay when nothing is picked; told: the portal whose tollText() is on screen
export const UNPICKED = 'ask';
export const isAsked = (hurdles) => hurdles[0].mine && hurdles.every((h) => h.said === undefined && !h.kept && !h.portal);
// «Оставить» about one's own: it is kept on the device as at «Небо», not in the plan. keep(hurdles, alone): alone: there is no
// answer in the plan to be taken out. → whether that is all there is to do
export function leftAlone(hurdles, value, keep) {
  if (value !== '' || !hurdles[0].mine) return value === UNPICKED;
  const alone = hurdles.every((h) => h.said === undefined);
  keep?.(hurdles, alone);
  return alone;
}
export function razePick(now, hurdles, asked = false, told = null) {
  const [h] = hurdles, own = h.mine, along = alongText(now, hurdles), ends = h.ends.filter((q) => hurdles.every((x) => x.ends.some((v) => v.key === q.key)));
  const advised = hurdles.every((x) => x.said === undefined), value = advised ? (own && hurdles.every((x) => x.portal && x.portal.key === h.portal.key) ? h.portal.key : '') : hurdles.every((x) => x.said === h.said) ? h.said ?? 'others' : h.portal.key;
  const options = own
    ? [asked && option(UNPICKED, 'Не выбрано', true), !along && option('', 'Оставить', !value && !asked), ...ends.map((q) => option(q.key, `Вирус на ${quoted(q)}${apart(now, q)}${isAdvised(h, q) ? ' · советуем' : ''}${tollMark(goesToo(now, q, hurdles), thrownToo(now, q))}`, value === q.key)), option('others', 'Снимут другие', value === 'others')]
    : [option('', advised ? `${nameOf(h.portal)} · советуем` : 'Как советует приложение', advised),
      ...ends.filter((q) => !advised || q.key !== h.portal.key).map((q) => option(q.key, nameOf(q) + apart(now, q), value === q.key)), option('others', 'Снесут другие', value === 'others')];
  return `<label class="pg-pick"><span>${own ? 'Что сделать' : 'Снести'}</span><select class="ui-select" data-raze="${esc(hurdles.map((x) => x.id).join(' '))}">${options.filter(Boolean).join('')}</select></label>${along ? `<p>${esc(along)}</p>` : ''}${own ? tollsHtml(now, ends, hurdles, told) : ''}`;
}
// the value picked → as setRaze() of plan-edits.js takes it
export const razeValue = (hurdles, value) => (value === '' ? undefined : value === 'others' ? null : hurdles.flatMap((h) => h.ends).find((p) => p.key === value));
export const soonerText = (h) => `${h.field ? 'поле' : 'линк'} уйдёт раньше, с порталом ${h.portal.name ? quoted(h.portal) : 'без имени'}: шаг ${h.step.n}`;
// what the choice came to. p: as razeValue() has it, after: the steps then
export function razeText(after, hurdles, p) {
  const own = hurdles[0].mine, ids = new Set(hurdles.map((h) => h.id));
  const fell = p ? after.hurdles.filter((h) => ids.has(h.id) && h.portal) : [], step = fell.find((h) => h.portal.key === p.key)?.step;
  if (!step && fell[0]) return cap(soonerText(fell[0]));
  if (p) return `${own ? 'Вирус на' : 'Снести'} ${quoted(p)}` + (step ? `: шаг ${step.n}` : '');
  if (p === null) return own ? 'Снимут другие: вам туда идти не нужно' : 'Снесут другие: вам туда идти не нужно';
  return own ? 'Помеха останется' : 'Что снести, выбирает приложение';
}
