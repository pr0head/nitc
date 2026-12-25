// What «Параметры» say: the numbers of a plan, what came of a calculation, what the player
// would lose by it, and why there is none. Words only: no DOM and no map here.
import { plural } from './plan-format.js';
import { pathText } from './plan-steps.js';

const num = (n) => n.toLocaleString('ru-RU');
const portals = (n) => plural(n, 'портал', 'портала', 'порталов');
const km = (x) => (x < 10 ? x.toFixed(1).replace('.', ',').replace(',0', '') : num(Math.round(x)));
const quoted = (name) => (name ? ` «${name}»` : '');

// «128 полей» goes with the colon wherever two numbers stand side by side
export const sumText = (s) => `Полей: ${num(s.fields)} · линков: ${num(s.links)} · путь ${pathText(s.path)}`;
// zone: {portals, used}, null: not known; used: the plan's portals in the zone
export function moreText(s, zone) {
  return [zone && `Порталов в зоне: ${num(zone.portals)}, в плане: ${num(zone.used)}`, s.layers != null && `слоёв: ${num(s.layers)}`, s.keys != null && `ключей опоры: ${num(s.keys)}`,
    s.skipped > 0 && `пропущено линков: ${num(s.skipped)}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
}
export const changeOf = (was, now) => (was == null ? `Полей: ${num(now)}` : was === now ? `Полей по-прежнему ${num(now)}` : `Полей: ${num(was)} → ${num(now)}`);

const EDGE = { start: 'Начать с', end: 'Закончить на' };
// what of the player's hasn't come through: said after the plan is replaced
export function lostText(lost) {
  if (!lost) return '';
  return [lost.late > 0 && `Отложенных бросков вернулось в общий порядок: ${num(lost.late)}`, lost.arrows > 0 && `Стрелок снято: ${num(lost.arrows)}`,
    ...lost.edges.map((k) => `«${EDGE[k]}» сброшено: иначе часть линков не кинуть`)].filter(Boolean).join('. ');
}
// what: «Зона изменена»; result: of recalc()
export function doneText(what, { was, stats, lost }) {
  return [what, changeOf(was?.fields, stats.fields), stats.bad > 0 && `Не кинуть линков: ${num(stats.bad)}, посмотрите «Землю»`, lostText(lost)].filter(Boolean).join('. ');
}

// the comparison: {title, lines}
export function compareText({ was, stats, lost }) {
  const { edits, order, marks } = lost, ways = [was.path, stats.path].map(pathText), unit = (t) => t.split(/\s/).at(-1);
  const from = unit(ways[0]) === unit(ways[1]) ? ways[0].slice(0, -unit(ways[0]).length).trim() : ways[0]; // one «км» for both
  return {
    title: stats.fields > was.fields || (stats.fields === was.fields && stats.path < was.path) ? 'Пересчитать план?' : 'Расчёт не лучше вашего плана',
    lines: [
      `Полей: ${num(was.fields)} → ${num(stats.fields)}. Линков: ${num(was.links)} → ${num(stats.links)}. Путь: ${from} → ${ways[1]}`,
      edits === 'links' && ['Ваши правки рисунка пропадут', lost.gone > 0 && `Линков исчезнет: ${num(lost.gone)}`, lost.added > 0 && `Линков появится: ${num(lost.added)}`].filter(Boolean).join('. '),
      edits === 'old' && 'План из прежней версии. Если вы правили его руками, правки пропадут',
      order && (order.bad > 0 && !order.fields ? `Порядок шагов будет новым: с вашим не кинуть линков: ${num(order.bad)}` : `Порядок шагов будет новым: с вашим план потерял бы ${plural(order.fields, 'поле', 'поля', 'полей')}`),
      marks > 0 && `Отметок пропадёт: ${num(marks)}`,
      lostText(lost),
    ].filter(Boolean),
  };
}

// → {text, retry: the same may be tried again, pause: {why, wait}}; type: of the plan
export function errorText(error, type) {
  const { code, n } = error, star = type === 'star', wide = 'Уменьшите зону';
  switch (code) {
    case 'zone': return { text: 'Зона не задана. Обведите её на карте, чтобы пересчитать план' };
    case 'size': return { text: `Зона ${km(error.km)} км, а посчитать можно до ${error.max}. ${wide}` };
    case 'many': return { text: `В зоне ${portals(n)}, а посчитать можно до ${num(error.max)}. ${wide}` };
    case 'pick': return { text: `Подобрать оба опорника можно, пока в зоне до ${error.max} порталов, сейчас ${num(n)}. Выберите один сами` };
    case 'few': return { text: `В зоне мало порталов: ${num(n)}. Сделайте её больше` };
    case 'taken': return { text: `В зоне ${portals(n)}, и ${num(error.theirs)} из них у противника. Включите «Планировать снос» или обведите другую зону` };
    case 'covered': return { text: `В зоне ${portals(n)}, и ${num(error.under)} из них под полями. Обведите другую зону` };
    case 'enemy': return { text: `${star ? 'Опору' : 'Опорник'}${quoted(error.name)} держит противник. Включите «Планировать снос» или выберите ${star ? 'другую' : 'другой'}` };
    case 'under': return { text: `${star ? 'Опора' : 'Опорник'}${quoted(error.name)} ${star ? 'накрыта' : 'накрыт'} полем, ${star ? 'линк к ней не кинуть. Выберите другую' : 'линк с него не кинуть. Выберите другой'}` +
      (error.raze ? '. Или обведите зону так, чтобы в неё попал угол этого поля' : '') };
    case 'base': return { text: 'Между опорниками не провести линк: мешают чужие линки или не хватает дальности. Выберите другие' };
    case 'layers': return { text: 'Ни один портал зоны не достаёт до обоих опорников без помех. Измените зону или основание' };
    case 'rays': return { text: `До опоры достают порталов: ${num(n)}. Нужно хотя бы два` };
    case 'faction': return { text: 'Не удалось узнать вашу фракцию. Повторите, когда загрузится профиль', retry: true };
    case 'cut': return { text: `Карта зоны загружена не полностью. ${wide}`, retry: true };
    case 'load': return error.wait > 0 ? { pause: { why: error.why, wait: error.wait }, retry: true } : { text: 'Не удалось загрузить карту зоны. Проверьте сеть и повторите', retry: true };
    case 'changed': return { text: 'План изменился, нажмите «Пересчитать»' };
    default: return { text: 'Не удалось посчитать план. Попробуйте ещё раз', retry: true };
  }
}

// what a finished calculation leaves to be known: the lines under the numbers
export function notesText({ partial, stats }) {
  return [
    partial && 'Проверено не всё: линки между зоной и опорниками видны не полностью',
    stats?.stopped && 'Расчёт остановлен по времени: план может быть не лучшим',
    stats?.blocked && 'Часть зоны пуста: мешают чужие линки. С «Планировать снос» полей может быть больше',
  ].filter(Boolean);
}
// under «Обходить»: what the plan goes round. zone: of the calculation
export function roundText(zone) {
  if (!zone) return '';
  return [zone.theirs > 0 && `Порталы противника не берём: ${num(zone.theirs)}`, zone.links > 0 && `Чужих линков в зоне: ${num(zone.links)}`, zone.under > 0 && `Порталов под полями: ${num(zone.under)}`].filter(Boolean).join('. ');
}
// a parameter of a plan the player has worked on: what is done and what isn't
export const heldText = (what, edits) => `${what}. Рисунок прежний: ${edits === 'old' ? 'план из прежней версии' : 'в плане есть ваши правки'}`;
// the state of the plan before any calculation; edits: handEdits(), changed: the drawing was made by other parameters
export function staleText(edits, changed) {
  if (!changed) return '';
  if (edits === 'old') return 'Параметры изменены. План из прежней версии, нажмите «Пересчитать», чтобы сравнить';
  if (edits) return 'Параметры изменены. В плане есть ваши правки, поэтому он не пересчитан сам. Нажмите «Пересчитать», чтобы сравнить';
  return 'Рисунок построен по прежним параметрам. Нажмите «Пересчитать»';
}
