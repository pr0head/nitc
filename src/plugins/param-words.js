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
// a nest is its layers and how large they are; the rest is in «Земля»
const km2 = (x) => (x < 1 ? Math.max(x, 0.01).toFixed(2).replace('.', ',') : km(x));
export function nestText({ layers, sizes, skipped }) {
  const [least, most] = (sizes ?? []).map(km2);
  return [`Слоёв: ${num(layers)}`, sizes && (least === most ? `${most} км²` : `от ${least} до ${most} км²`), skipped > 0 && `пропущено линков: ${num(skipped)}`].filter(Boolean).join(' · ');
}
// zone: {portals, used}, null: not known; used: the plan's portals in the zone
export function moreText(s, zone) {
  return [zone && `Порталов в зоне: ${num(zone.portals)}, в плане: ${num(zone.used)}`, s.keys != null && `ключей опоры: ${num(s.keys)}`,
    s.skipped > 0 && `пропущено линков: ${num(s.skipped)}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
}
export const changeOf = (was, now) => (was == null ? `Полей: ${num(now)}` : was === now ? `Полей по-прежнему ${num(now)}` : `Полей: ${num(was)} → ${num(now)}`);

const EDGE = { start: 'Начать с', end: 'Закончить на' };
// what of the player's hasn't come through: said after the plan is replaced
export function lostText(lost) {
  if (!lost) return '';
  return [...lost.away.map((k) => `«${EDGE[k]}» сброшено: этого портала в плане нет`), lost.roles > 0 && `Ролей снято: ${num(lost.roles)}`, lost.skips > 0 && `Пропусков снято: ${num(lost.skips)}`,
    lost.late > 0 && `Отложенных бросков вернулось в общий порядок: ${num(lost.late)}`, lost.arrows > 0 && `Стрелок снято: ${num(lost.arrows)}`,
    ...lost.edges.map((k) => `«${EDGE[k]}» сброшено: иначе часть линков не кинуть`)].filter(Boolean).join('. ');
}
// in the way is something to be taken down, not the order of the steps alone
const unrazed = (was, raze) => (raze || was.barred <= (was.bad ?? 0) ? '' : 'без сноса ');
// what: «Зона изменена», none: what is in sight already isn't told; result: of recalc(); asked: by «Пересчитать», then what stood in the way is told
export function doneText(what, { was, stats, lost }, { asked = false, raze = false } = {}) {
  return [what, asked && was?.barred > 0 && `Раньше ${unrazed(was, raze)}было не кинуть линков: ${num(was.barred)}`, what && changeOf(was?.fields, stats.fields), stats.bad > 0 && `Не кинуть линков: ${num(stats.bad)}, посмотрите «Землю»`, lostText(lost)].filter(Boolean).join('. ');
}

// «Пересчитать» has found nothing better
export const sameText = ({ stats }) => ['План не изменился: по свежей карте лучше не выходит', stats.barred > 0 && `Не кинуть линков: ${num(stats.barred)}, посмотрите «Землю»`].filter(Boolean).join('. ');

// the comparison: {title, lines, gone, added: how many links}; raze: links in the way are to be taken down
export function compareText({ better, was, stats, lost }, { raze = false } = {}) {
  const { edits, order, marks } = lost, ways = [was.path, stats.path].map(pathText), unit = (t) => t.split(/\s/).at(-1);
  const from = unit(ways[0]) === unit(ways[1]) ? ways[0].slice(0, -unit(ways[0]).length).trim() : ways[0]; // one «км» for both
  return {
    title: better ? 'Пересчитать план?' : 'Расчёт не лучше вашего плана',
    lines: [
      was.layers > 0 ? `Слоёв: ${num(was.layers)} → ${num(stats.layers)}. Полей: ${num(was.fields)} → ${num(stats.fields)}`
        : `Полей: ${num(was.fields)} → ${num(stats.fields)}. Линков: ${num(was.links)} → ${num(stats.links)}. Путь: ${from} → ${ways[1]}`,
      was.barred > 0 && `Сейчас ${unrazed(was, raze)}не кинуть линков: ${num(was.barred)}, полей выйдет ${num(was.can)}`,
      edits === 'links' && 'Ваши правки рисунка пропадут',
      edits === 'old' && 'План из прежней версии. Если вы правили его руками, правки пропадут',
      order && (order.bad > 0 && !order.fields ? `Порядок шагов будет новым: с вашим не кинуть линков: ${num(order.bad)}` : `Порядок шагов будет новым: с вашим план потерял бы ${plural(order.fields, 'поле', 'поля', 'полей')}`),
      marks > 0 && `Отметок пропадёт: ${num(marks)}`,
      lostText(lost),
    ].filter(Boolean),
    gone: lost.gone, added: lost.added,
  };
}

// → {text, retry: the same may be tried again, pause: {why, wait}, said after the text, raze: «Планировать снос» would do}; type: of the plan
export function errorText(error, type) {
  const said = refusal(error, type);
  return error.helps ? { ...said, raze: true } : said;
}
function refusal(error, type) {
  const { code, n, helps } = error, star = type === 'star', wide = 'Уменьшите зону';
  // taking down is advised only where it does help
  const or = (rest) => (helps ? `Включите «Планировать снос» или ${rest}` : rest[0].toUpperCase() + rest.slice(1));
  switch (code) {
    case 'zone': return { text: 'Зона не задана. Обведите её на карте, чтобы пересчитать план' };
    case 'size': return { text: `Зона ${km(error.km)} км, а посчитать можно до ${error.max}. ${wide}` };
    case 'many': return { text: `В зоне ${portals(n)}, а посчитать можно до ${num(error.max)}. ${wide}` };
    case 'pick': return { text: `Подобрать оба опорника можно, пока в зоне до ${error.max} порталов, сейчас ${num(n)}. Выберите один сами` };
    case 'few': return { text: `В зоне мало порталов: ${num(n)}. Сделайте её больше` };
    case 'taken': return { text: `В зоне ${portals(n)}, и ${num(error.theirs)} из них у противника. ${or('обведите другую зону')}` };
    case 'covered': return { text: `В зоне ${portals(n)}${error.theirs ? `: у противника ${num(error.theirs)}, под полями ${num(error.under)}` : `, и ${num(error.under)} из них под полями`}. ${or('обведите другую зону')}` };
    case 'gone': return { text: error.none ? 'Опора не задана. Выберите её' : `Опорного портала${quoted(error.name)} больше нет. Выберите другой` };
    case 'enemy': return { text: `${star ? 'Опору' : 'Опорник'}${quoted(error.name)} держит противник. ${or(`выберите ${star ? 'другую' : 'другой'}`)}` };
    case 'under': return { text: `${star ? 'Опора' : 'Опорник'}${quoted(error.name)} ${star ? 'накрыта' : 'накрыт'} полем, ${star ? 'линк к ней не кинуть' : 'линк с него не кинуть'}. ${or(`выберите ${star ? 'другую' : 'другой'}`)}` +
      (error.raze ? '. Или обведите зону так, чтобы в неё попал угол этого поля' : '') };
    case 'base': return { text: `Между опорниками не провести линк: ${helps ? 'мешают чужие линки' : 'мешают линки или не хватает дальности'}. ${or('выберите другие')}` };
    case 'layers': return { text: `Ни один портал зоны не достаёт до обоих опорников без помех. ${or('измените зону или основание')}` };
    case 'rays': return { text: `До опоры ${helps ? 'без сноса ' : ''}достают порталов: ${num(n)}. Нужно хотя бы два${helps ? '. Включите «Планировать снос» или измените зону' : ''}` };
    case 'fields': return { text: `Ни одного поля построить нельзя: ${helps ? 'мешают чужие линки' : 'мешают линки или не хватает дальности'}. ${or('обведите другую зону')}` };
    case 'keys': return { text: `С вашими ключами не построить ни одного поля. ${or('снимите ограничение')}` };
    case 'stock': return { text: 'Не удалось узнать ваши ключи. Снимите ограничение или повторите', ...(error.wait > 0 && { pause: { why: error.why, wait: error.wait } }), retry: true };
    case 'faction': return { text: 'Не удалось узнать вашу фракцию. Повторите, когда загрузится профиль', retry: true };
    case 'cut': return { text: `Карта зоны загружена не полностью. ${wide}`, retry: true };
    case 'load': return error.wait > 0 ? { pause: { why: error.why, wait: error.wait }, retry: true } : { text: 'Не удалось загрузить карту зоны. Проверьте сеть и повторите', retry: true };
    case 'changed': return { text: 'План изменился, нажмите «Пересчитать»' };
    case 'silent': return { text: 'Расчёт не отвечает. Проверьте сеть и повторите', retry: true };
    default: return { text: 'Не удалось посчитать план. Попробуйте ещё раз', retry: true };
  }
}

// what a finished calculation leaves to be known: the lines under the numbers. names: of the zones
export function notesText({ partial, stats }, names = []) {
  return [
    stats?.bare?.length > 0 && `Нет вершин в зонах: ${stats.bare.map((k) => names[k] || `Зона ${k + 1}`).join(', ')}. Их порталы не вкладываются в слои или до опорников не дотянуться`,
    partial && 'Проверено не всё: линки между зоной и опорниками видны не полностью',
    stats?.stopped && 'Расчёт остановлен по времени: план может быть не лучшим',
    stats?.more && 'С «Планировать снос» полей выйдет больше',
    stats?.empty && 'Часть зоны пуста: мешают чужие линки. С «Планировать снос» полей может быть больше',
  ].filter(Boolean);
}
// under «Обходить»: what the plan goes round. zone: of the calculation
export function roundText(zone) {
  if (!zone) return '';
  return [zone.theirs > 0 && `Порталы противника не берём: ${num(zone.theirs)}`, zone.links > 0 && `Чужих линков в зоне: ${num(zone.links)}`, zone.under > 0 && `Порталов под полями: ${num(zone.under)}`].filter(Boolean).join('. ');
}
// the state of the plan before any calculation; edits: handEdits(), changed: the drawing was made by other parameters
export function staleText(edits, changed) {
  if (!changed) return '';
  if (edits) return 'Рисунок построен по прежним параметрам. «Пересчитать» покажет, что изменится';
  return 'Рисунок построен по прежним параметрам. Нажмите «Пересчитать»';
}
