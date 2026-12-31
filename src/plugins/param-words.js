// What «Параметры» say: the numbers of a plan, what came of a calculation, what the player
// would lose by it, and why there is none. Words only: no DOM and no map here.
import { plural } from './plan-format.js';
import { pathText } from './plan-steps.js';
import { KINDS } from './plan-types.js';

const num = (n) => n.toLocaleString('ru-RU');
const portals = (n) => plural(n, 'портал', 'портала', 'порталов');
const km = (x) => (x < 10 ? x.toFixed(1).replace('.', ',').replace(',0', '') : num(Math.round(x)));
const quoted = (name) => (name ? ` «${name}»` : '');

// «128 полей» goes with the colon wherever two numbers stand side by side
export const sumText = (s) => `Полей: ${num(s.fields)} · линков: ${num(s.links)} · путь ${pathText(s.path)}`;
// a nest is its layers and how large they are; what it is built of goes under it, see nestMore()
const km2 = (x) => (x < 1 ? Math.max(x, 0.01).toFixed(2).replace('.', ',') : km(x));
export function nestText({ layers, sizes, skipped }) {
  const [least, most] = (sizes ?? []).map(km2);
  return [`Слоёв: ${num(layers)}`, sizes && (least === most ? `${most} км²` : `от ${least} до ${most} км²`), skipped > 0 && `пропущено линков: ${num(skipped)}`].filter(Boolean).join(' · ');
}
// zone: {portals, used}; portals: null if not known; used: the plan's portals in the zone
export function moreText(s, zone) {
  return [zone.portals == null ? `Порталов в плане: ${num(zone.used)}` : `Порталов в зоне: ${num(zone.portals)}, в плане: ${num(zone.used)}`, apText(s),
    s.skipped > 0 && `пропущено линков: ${num(s.skipped)}`].filter(Boolean).join(', ');
}
export const nestMore = (s) => `Порталов: ${num(s.portals)}, линков: ${num(s.links)}, ${apText(s)}`;
// for the links and the fields, as «Шаги» has it
const apText = ({ ap }) => `≈ ${num(ap)} AP`;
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
  return [what, asked && was?.barred > 0 && `Раньше ${unrazed(was, raze)}было не кинуть линков: ${num(was.barred)}`, what && changeOf(was?.fields, stats.fields), stats.bad > 0 && `Не кинуть линков: ${num(stats.bad)}, посмотрите «Шаги»`, lostText(lost)].filter(Boolean).join('. ');
}

// «Пересчитать» has found nothing better
export const sameText = ({ stats }) => ['План не изменился: по свежей карте лучше не выходит', stats.barred > 0 && `Не кинуть линков: ${num(stats.barred)}, посмотрите «Шаги»`].filter(Boolean).join('. ');

// The portals of the plan the zone hasn't: names of them. In the panel, by the button that takes them in
export const beyondText = (names) => (names.length === 1 ? `Портал${quoted(names[0])} вне зоны` : `Вне зоны порталов плана: ${num(names.length)}`);
// after a portal of the plan is dropped outside; anchor: it is one the zone has to hold
export const droppedText = (anchor) => (anchor ? 'Опора вне зоны, план не пересчитать' : 'Он вне зоны, пересчёт его уберёт');

// the comparison: {title, lines, gone, added: how many links}; raze: links in the way are to be taken down;
// beyond: names of the portals that go because the zone hasn't them
export function compareText({ better, was, stats, lost }, { raze = false, beyond = [] } = {}) {
  const { edits, order, marks } = lost, ways = [was.path, stats.path].map(pathText), unit = (t) => t.split(/\s/).at(-1);
  const from = unit(ways[0]) === unit(ways[1]) ? ways[0].slice(0, -unit(ways[0]).length).trim() : ways[0]; // one «км» for both
  return {
    title: better ? 'Пересчитать план?' : 'Расчёт не лучше вашего плана',
    lines: [
      was.layers > 0 ? `Слоёв: ${num(was.layers)} → ${num(stats.layers)}. Полей: ${num(was.fields)} → ${num(stats.fields)}`
        : `Полей: ${num(was.fields)} → ${num(stats.fields)}. Линков: ${num(was.links)} → ${num(stats.links)}. Путь: ${from} → ${ways[1]}`,
      was.barred > 0 && `Сейчас ${unrazed(was, raze)}не кинуть линков: ${num(was.barred)}, полей выйдет ${num(was.can)}`,
      edits === 'links' && 'Ваши правки рисунка пропадут',
      beyond.length > 0 && `${beyondText(beyond)}, линков с ${beyond.length === 1 ? 'ним' : 'ними'} не останется`,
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
  const { code, n, helps } = error, wide = 'Уменьшите зону';
  // taking down is advised only where it does help
  const or = (rest) => (helps ? `Включите «Планировать снос» или ${rest}` : rest[0].toUpperCase() + rest.slice(1));
  const own = KINDS[type]?.refusals?.[code]?.(error, { or, num, quoted });
  if (own) return { text: own + (code === 'under' && error.raze ? '. Или обведите зону так, чтобы в неё попал угол этого поля' : '') };
  switch (code) {
    case 'zone': return { text: 'Зона не задана. Обведите её на карте, чтобы пересчитать план' };
    case 'size': return { text: `Зона ${km(error.km)} км, а посчитать можно до ${error.max}. ${wide}` };
    case 'many': return { text: `В зоне ${portals(n)}, а посчитать можно до ${num(error.max)}. ${wide}` };
    case 'few': return { text: `В зоне мало порталов: ${num(n)}. Сделайте её больше` };
    case 'taken': return { text: `В зоне ${portals(n)}, и ${num(error.theirs)} из них у противника. ${or('обведите другую зону')}` };
    case 'covered': return { text: `В зоне ${portals(n)}${error.theirs ? `: у противника ${num(error.theirs)}, под полями ${num(error.under)}` : `, и ${num(error.under)} из них под полями`}. ${or('обведите другую зону')}` };
    case 'gone': return { text: error.none ? 'Опора не задана. Выберите её' : `Опорного портала${quoted(error.name)} больше нет. Выберите другой` };
    case 'faction': return { text: 'Не удалось узнать вашу фракцию. Повторите, когда загрузится профиль', retry: true };
    case 'cut': return { text: `Карта зоны загружена не полностью. ${wide}`, retry: true };
    case 'load': return error.wait > 0 ? { pause: { why: error.why, wait: error.wait }, retry: true } : { text: 'Не удалось загрузить карту зоны. Проверьте сеть и повторите', retry: true };
    case 'changed': return { text: 'План изменился, нажмите «Пересчитать»' };
    case 'silent': return { text: 'Расчёт не отвечает. Проверьте сеть и повторите', retry: true };
    default: return { text: 'Не удалось посчитать план. Попробуйте ещё раз', retry: true };
  }
}

// what a finished calculation leaves to be known: the lines under the numbers. names: of the zones; type: of the plan
export function notesText({ partial, stats }, names = [], type = null) {
  return [
    stats?.bare?.length > 0 && KINDS[type]?.zones.bare?.(stats.bare.map((k) => names[k] || `Зона ${k + 1}`).join(', ')),
    partial && 'Проверено не всё: линки между зоной и опорниками видны не полностью',
    stats?.stopped && 'Расчёт остановлен по времени: план может быть не лучшим',
    stats?.more && 'С «Планировать снос» полей выйдет больше',
    ...untiedText(stats?.untied ?? []),
  ].filter(Boolean);
}
// The vertices of a nest side by side that are not linked, and why. untied: [{ends: two names, why, by: the names of what is in the way}]
// What stays in the way of a nest and what it costs. it: of standsOf() (calc-stands.js); nameAt(p): what else is known of the names
export function standText({ more, why, at, links }, nameAt = () => null) {
  const name = (p) => named(p.name || nameAt(p)), one = links.length === 1, field = one && links[0].length > 2, link = one && !field;
  const what = field ? `поле с порталом ${name(at)}` : one ? (links[0].some((p) => p.name || nameAt(p)) ? `линк ${links[0].map(name).join(' – ')}` : why === 'own' ? 'линк' : 'чужой линк') : `линки портала ${name(at)}`;
  const because = { own: `${field ? 'оно' : one ? 'он' : 'они'} вашей фракции`, out: link ? 'портал на его конце исключён' : 'этот портал исключён', half: 'один конец исключён, другой вне зоны', far: link ? 'оба конца вне зоны' : 'портал вне зоны' }[why];
  return `План ${why === 'own' ? 'не сносит' : 'обходит'} ${what}: ${because}. Без ${one ? 'него' : 'них'} слоёв больше: +${num(more)}`;
}
const PAIRS = 3, named = (name) => quoted(name).trim() || 'портал без названия';
const WHY = {
  link: ({ by }) => (by.some(Boolean) ? `мешает линк ${by.map(named).join(' – ')}` : 'мешает чужой линк'), field: () => 'мешает чужое поле',
  far: () => 'не хватает дальности', under: ({ ends }) => `${named(ends[0])} под полем`, full: ({ ends }) => `у портала ${named(ends[0])} нет свободных линков`,
};
function untiedText(untied) {
  const more = untied.length - PAIRS;
  return [...untied.slice(0, PAIRS).map((x) => `Не связаны вершины ${x.ends.map(named).join(' и ')}${WHY[x.why] ? `: ${WHY[x.why](x)}` : ''}`), more > 0 && `Не связано ещё пар вершин: ${num(more)}`];
}
// A parameter that is a number (`scale` of plan-types.js): what one more comes to, and why there are no more or no fewer.
// told: stats.scale of the last calculation, null: not known; least: of what is thrown; ends: {least, most} of the parameter; now: the number shown
export function scaleText(told, { most }, now, least) {
  const { more, moves, held } = told ?? {}, way = more == null ? '' : `${more < 0 ? '−' : '+'}${pathText(Math.abs(more))}`;
  return {
    price: !way || now >= most ? '' : moves ? `ещё слой: в другом месте зоны, путь около ${way}` : `ещё слой: путь около ${way}`,
    notes: [
      now >= most ? `Больше ${most} слоёв план не строит` : told && more == null ? (least > 0 ? 'Больше слоёв на этом месте не выйдет' : 'Больше слоёв в этой зоне не выйдет') : told && !moves && told.most > now + 1 && `На этом месте выйдет до ${told.most} ${told.most % 10 === 1 && told.most > 11 ? 'слоя' : 'слоёв'}`,
      held && 'Свои линки план обходит, из-за них слоёв может быть меньше',
      least > 0 && now <= least && 'Меньше нельзя: линки этих слоёв уже кинуты',
    ].filter(Boolean),
  };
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
