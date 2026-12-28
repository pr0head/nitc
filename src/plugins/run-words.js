// The steps of the linking in words: what each task and throw says of itself, and the
// ways out of a throw that can't be made. No DOM here; the names are the players', so
// whoever puts these on the page escapes them.
import { isOne, linksText, plural } from './plan-format.js';
import { distanceM } from '../map/geo.js';
import { cap, changeText, fieldsText, keysText, linkName, nameOf, pathText, quoted, thingsText } from './plan-steps.js';

const FULL = '8 резонаторов';
const onto = (p) => (p.name ? `«${p.name}»` : p.bare ? 'вершину без портала' : 'портал без имени');
const underText = (n) => `поле над ${n === 1 ? 'порталом' : `${n} ${isOne(n) ? 'порталом' : 'порталами'}`}`;

// a link or a field in the way
export const thingName = (h) => (h.field ? underText(h.under.size) : linkName(h.ends));
// what goes with a portal, and how many throws of the plan are free then
function fallText(ends) {
  if (!ends?.length) return '';
  const one = ends.length === 1, freed = new Set(ends.flatMap((h) => h.over)).size;
  return `${one ? 'Упадёт' : 'Упадут'} ${one ? thingName(ends[0]) : thingsText(ends)}` + (one && ends[0].field ? '' : `, освободится линков плана: ${freed}`);
}

const KEY_STEPS = 3; // the steps that need the keys are named one by one up to so many
// Task t of a step. → {text, sub, bad: sub tells of a trouble}; virus: its name; refused:
// the player has marked these keys and the inventory hasn't them
export function jobWords(t, now, virus = 'вирус', refused = false) {
  const text = {
    virus: `Применить ${virus}`,
    raze: 'Снести портал',
    keys: `Взять ${keysText(t.count)}`,
    own: t.capture ? (t.enemy ? 'Снести и захватить портал' : 'Захватить портал') + (t.deploy ? `, поставить ${FULL}` : '')
      : `Поставить ${FULL}` + (t.resos == null || t.mark ? '' : ` (сейчас ${t.resos})`),
  }[t.kind];
  if (t.mark) return { text, sub: t.mark === 'map' ? (t.kind === 'keys' ? 'есть в инвентаре' : 'видно на карте') : t.kind === 'keys' ? 'отмечено вами, ждём инвентарь' : 'отмечено вами, ждём карту' };
  if (refused) return { text, sub: 'Отметка снята: в инвентаре ключей не хватает', bad: true };
  if (t.kind === 'keys') {
    const ids = t.ids ?? new Set(t.of); // a done one just taken back, not counted yet, has its record alone
    const at = now.steps.filter((s) => s.todo.some((e) => ids.has(e.id))).map((s) => s.n);
    // of many steps only the first tells anything: the keys are needed by then
    return { text, sub: at.length ? `${t.count === 1 ? 'Пригодится' : 'Пригодятся'} ${at.length > KEY_STEPS ? `с шага ${at[0]}` : `на ${at.length > 1 ? 'шагах' : 'шаге'} ${at.join(', ')}`}` : '' };
  }
  return { text, sub: [t.fall && `${isOne(t.fall) ? 'Упадёт' : 'Упадут'} ${linksText(t.fall)} плана, ${t.fall > 1 ? 'их' : 'его'} кинете заново`, fallText(t.ends)].filter(Boolean).join('. ') };
}

// why a throw can't be made, see total.bad of planSteps(); '' if it can
export function badText(by) {
  if (!by) return '';
  if (by.self) return 'пересекает другой линк плана';
  if ('cover' in by) return by.cover ? `портал накроет поле шага ${by.cover.n}` : 'портал уже под полем';
  if (by.others) return `ждём, пока другие снимут ${thingName(by)}`;
  return `мешает ${by.mine ? (by.field ? 'ваше ' : 'ваш ') : ''}${thingName(by)}`;
}
// how many of these steps can't be thrown as things stand on the map
export const heldUp = (now, steps) => steps.filter((s) => s.todo.some((e) => now.barred.has(e.id) || now.waits.has(e.id))).length;
export const lostText = (n) => `${cap(fieldsText(n))} на этом шаге не ${n > 1 ? 'образуются' : 'образуется'}: из полей по одну сторону линка получится только самое большое`;
export const badOf = (now, e) => now.total.bad.find((b) => b.e.id === e.id)?.by ?? null;
// Throw e; thrown: is it made; state: of its record, if the player has marked it
export function throwWords(e, now, thrown, state) {
  const text = `Кинуть на ${onto(e.to)}`, len = pathText(e.len);
  if (thrown) return { text, sub: state === 'hand' ? 'отмечено вами, ждём карту' : state === 'sure' ? 'отмечено вами, на карте не виден' : `${len}, линк стоит` };
  // what others are to take away is no trouble of the plan, and yet the throw waits for it
  const bad = badText(badOf(now, e) ?? now.waits.get(e.id)), n = now.gain(e.id);
  return bad ? { text, sub: cap(bad), bad: true } : { text, sub: len + (n ? `, +${fieldsText(n)}` : '') };
}

// ---- the ways out (plan-ways.js) ----
// → {text, price} of a way there is, {no} of one there isn't
export function offWords(way) {
  if (way.change) return { text: way.behind ? `Отложить, после шага ${way.behind.n}` : 'Отложить на конец', price: changeText(way.fields) };
  if (way.why === 'last') return { no: 'Откладывать некуда: дальше шагов нет' };
  if (way.why === 'cover') return { no: `Отложить нельзя: ${way.n ? `на шаге ${way.n} ` : ''}портал накроет поле` };
  return { no: `Отложить нельзя: тогда не кинуть линк на ${onto(way.to)}` };
}
export function backWords(way, e) {
  const from = `С ${quoted(e.to, true)} не кинуть: `;
  if (way.change) return { text: `Кинуть с ${quoted(e.to, true)}`, price: changeText(way.fields) };
  return { no: from + { slots: 'исходящие кончились', range: 'не хватает дальности', covered: 'портал уже под полем',
    cover: `${way.n ? `на шаге ${way.n} ` : ''}портал накроет поле`, other: `тогда не кинуть линк на ${way.to ? onto(way.to) : ''}` }[way.why] };
}
export const flipWords = (way, p, advised = false) => ({ text: `Вирус на ${onto(p)}${advised ? ' · советуем' : ''}`, price: `${way.fall ? `упадёт линков плана: ${way.fall}, ` : ''}${changeText(way.fields)}` });
// the step after the one at p
export const nextText = (p, to) => `Дальше: ${to.key === p.key ? 'здесь же' : `${nameOf(to)}, ${pathText(distanceM([p.lat, p.lng], [to.lat, to.lng]))}`}`;
// the links an order goes round are gone, see roundGone() of plan-edits.js
export const roundText = ({ links }) => (links.length > 1 ? 'Порядок обходит линки, которых больше нет' : `Порядок обходит ${linkName(links[0])}, а его больше нет`);
export const ROUND_NO = {
  long: 'Для пересчёта план должен быть до 180 линков',
  incomplete: 'Для пересчёта нужен полный снимок области. Порядок не изменён',
  same: 'Лучшего порядка нет, он не изменён',
};
export const lateText = (late) => (late.length ? `. В конце то, что сейчас не кинуть: ${plural(late.length, 'линк', 'линка', 'линков')}` : '');
