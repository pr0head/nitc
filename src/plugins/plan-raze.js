// What to do about links and fields on the map that are in the way of the plan: the
// choice of the portal they fall with, the same at «Земля» and in the linking. HTML as
// text here, what is pressed is the panel's (`data-raze`).
import { distanceM } from '../map/geo.js';
import { esc } from '../ui/esc.js';
import { cap, nameOf, pathText, quoted } from './plan-steps.js';

export const option = (value, text, on) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(text)}</option>`;
// the ends without names are told apart by where they are
export const awayText = (now, q) => `${pathText(Math.min(...now.plan.portals.map((p) => distanceM([p.lat, p.lng], [q.lat, q.lng]))))} от плана`;
const apart = (now, q) => (q.name ? '' : `, ${awayText(now, q)}`);

// whether a virus on portal q is what the app advises about a hurdle of the player's own faction
export const isAdvised = (h, q) => h.advice?.key === q.key;
// one choice for all these hurdles: the ends they share. now: planSteps(); asked: it is still to be chosen, for
// those of the player's own faction, that stay when nothing is picked
export const UNPICKED = 'ask';
export function razePick(now, hurdles, asked = false) {
  const [h] = hurdles, own = h.mine, ends = h.ends.filter((q) => hurdles.every((x) => x.ends.some((v) => v.key === q.key)));
  const advised = hurdles.every((x) => x.said === undefined), value = advised ? '' : hurdles.every((x) => x.said === h.said) ? h.said ?? 'others' : h.portal.key;
  const options = own
    ? [asked && option(UNPICKED, 'Не выбрано', true), option('', 'Оставить', advised && !asked), ...ends.map((q) => option(q.key, `Вирус на ${quoted(q)}${apart(now, q)}${isAdvised(h, q) ? ' · советуем' : ''}`, value === q.key)), option('others', 'Снимут другие', value === 'others')]
    : [option('', advised ? `${nameOf(h.portal)} · советуем` : 'Как советует приложение', advised),
      ...ends.filter((q) => !advised || q.key !== h.portal.key).map((q) => option(q.key, nameOf(q) + apart(now, q), value === q.key)), option('others', 'Снесут другие', value === 'others')];
  return `<label class="pg-pick"><span>${own ? 'Что сделать' : 'Снести'}</span><select class="ui-select" data-raze="${esc(hurdles.map((x) => x.id).join(' '))}">${options.filter(Boolean).join('')}</select></label>`;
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
