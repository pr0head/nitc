// A plan coming in: pasted or read from a file, checked (plan-format.js,
// readPlan) and put into the catalog. One we have already is compared with ours
// (plan-merge.js), and the player decides what to do with it.
import { plans } from './plans.js';
import { importPlanBox } from './draw-share.js';
import { cleanText, fullName, LINKS_MAX, NAME_MAX, readPlan, revOf, round6, uniqueName } from './plan-format.js';
import { coordKey } from '../game/link-rules.js';
import { thingKey } from './plan-route.js';
import { compareVersions, diffLines, planDiff } from './plan-merge.js';
import { nameOf as oldName } from './plan-legacy.js';
import { noteChange, noteParts, readNote } from './plan-note.js';
import { bus } from '../state/bus.js';
import { me } from '../state/me.js';
import { alertBox, choiceBox } from '../ui/dialog.js';

const REFUSED = {
  json: 'Не удалось прочитать план: текст повреждён или скопирован не полностью.',
  empty: 'В этом тексте нет плана.',
  damaged: 'План повреждён: часть линков не читается. Попросите прислать его ещё раз.',
  big: `План слишком большой: можно добавить до ${LINKS_MAX} линков.`,
};
const SEPARATE = { label: 'Сохранить отдельно', value: 'separate' };
const CANCEL = { label: 'Отмена', value: null };
const first = (button) => ({ ...button, primary: true });

// what is asked about a plan we have, by what the file is to ours
const ASK = {
  same: (name) => ({
    title: 'План уже есть', text: `План «${name}» у вас уже есть, изменений нет.`,
    buttons: [first({ label: 'Открыть', value: 'open' }), SEPARATE, { label: 'Закрыть', value: null }],
  }),
  newer: (name) => ({
    title: 'Обновить план?', text: `«${name}» у вас уже есть, а прислали версию новее.`, note: 'Отметки о брошенных линках сохранятся.',
    buttons: [first({ label: 'Обновить', value: 'replace' }), SEPARATE, CANCEL],
  }),
  older: (name) => ({
    title: 'Прислана старая версия', text: `У вас «${name}» новее. Если заменить, изменится:`,
    buttons: [first(SEPARATE), { label: 'Заменить старой', value: 'replace' }, CANCEL],
  }),
  apart: (name) => ({
    title: 'Версии плана разошлись', text: `В присланном нет изменений, которые есть у вас в плане «${name}». Если заменить, они пропадут:`,
    buttons: [first(SEPARATE), { label: 'Заменить', value: 'replace' }, CANCEL],
  }),
};

// a plan picked by the player: open it on screen, even the one open already
export function showPlan(id) {
  const same = plans.active()?.id === id;
  plans.select(id);
  if (plans.active()?.id === id) bus.emit('planShow', { id, same });
}

// a file with the plans of NITC 1.7.7
function receiveOld(text) {
  const { added, same, left, more, big } = plans.importOld(text);
  const said = [added ? `Добавлено планов: ${added}` : same && !left && !big.length && 'Все эти планы уже в каталоге',
    left && `Не поместились: ${left}`,
    more && `Осталось добавить: ${more}. Импортируйте тот же файл или текст ещё раз.`,
    big.length && `Слишком большие, пропущены: ${big.map((name) => `«${name}»`).join(', ')}`].filter(Boolean);
  return alertBox(said.join('\n') || REFUSED.empty);
}

// a new plan goes in and on screen; its name may be in use here
async function addPlan(plan, skipped) {
  const taken = plan.name && plans.list().some((p) => p.name === plan.name && (!plan.auto || p.type === plan.type));
  const id = plans.add(plan);
  bus.emit('planShow', { id, added: true });
  if (skipped) await alertBox(`Пропущено фигур: ${skipped}`);
  if (!taken && plan.note) bus.emit('planNotice', { text: 'План добавлен. К нему есть заметка', button: { label: 'Прочитать', onClick: () => readNote(plans.get(id) ?? plan) }, ms: 15000 });
  if (!taken || !plans.get(id)) return; // another tab may have deleted it meanwhile
  const shown = { ...plans.get(id) };
  let field;
  const save = () => cleanText(field.value, NAME_MAX);
  const name = await choiceBox({
    title: 'План добавлен', text: `План с именем «${plan.name}» у вас уже есть. Добавлен второй.`,
    build(body, done) {
      field = document.createElement('input');
      field.className = 'dlg-field'; field.maxLength = NAME_MAX; field.setAttribute('aria-label', 'Название');
      field.value = uniqueName(plan.name, plans.list().map((p) => p.name));
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done(save()); } });
      body.append(field);
      if (plan.note) noteParts(body, [['Заметка для команды', plan.note]]);
      return field;
    },
    buttons: [{ label: 'Сохранить имя', value: save, primary: true }, { label: `Оставить «${plan.name}»`, value: null }],
  });
  if (name) plans.setText(id, { name }, shown);
}

// engine: for the portals' names; color: for shapes that come without one;
// shown(): a plan is on screen, the catalog may go
export async function receivePlan(engine, { color, shown }) {
  const got = await importPlanBox();
  const text = got?.text.trim(); // an invisible mark at the beginning goes, too
  if (!text) return;
  const read = readPlan(text, { color });
  if (read.reason === 'store') { receiveOld(text); return; }
  if (read.reason === 'newer') {
    choiceBox({ title: 'План из более новой версии NITC', text: 'Обновите страницу и откройте план ещё раз.', buttons: [first({ label: 'OK', value: null })] });
    return;
  }
  if (!read.ok) { alertBox(REFUSED[read.reason]); return; }

  const { plan, numbered, skipped } = read, { id } = plan;
  if (!numbered && plan.name) Object.assign(plan, oldName(plan.name)); // a name an old version gave by itself, as in the plans moved from there
  const portals = new Map(engine.getData().portals.map((p) => [`${round6(p.lat)},${round6(p.lng)}`, p.name]));
  const nameOf = (p) => portals.get(`${p.lat},${p.lng}`) || '';
  const key = (p) => coordKey({ lat: round6(p.lat), lng: round6(p.lng) }), own = new Set(engine.getData().links.filter((l) => l.faction === me.agent?.faction).map((l) => thingKey([key(l.a), key(l.b)])));
  while (numbered) {
    plans.refresh(id);
    const ours = plans.get(id);
    if (!ours) break;
    const how = compareVersions(ours, plan), rev = revOf(ours);
    const answer = await choiceBox({ ...ASK[how](fullName(ours)), list: how === 'same' ? [] : diffLines(planDiff(ours, plan), nameOf, { virus: (id) => own.has(id), note: false }),
      build(body) { noteParts(body, noteChange(ours.note, plan.note)); } });
    if (!answer) return;
    if (answer === 'separate') { shown(); bus.emit('planShow', { id: plans.add(plan, { separate: true }), added: true }); return; }
    // another tab may have changed the plan while the question stood
    plans.refresh(id);
    const now = plans.get(id);
    if (!now || revOf(now) !== rev || compareVersions(now, plan) !== how) continue;
    if (answer === 'open') { shown(); showPlan(id); return; }
    plans.replace(id, plan);
    shown(); // the line about it stands on the map
    bus.emit('planNotice', `План «${fullName(now)}» ${how === 'newer' ? 'обновлён' : 'заменён'}` +
      (plans.unsaved.includes(now) ? ', но не сохранён: нет места' : ''));
    return;
  }
  shown();
  // named as it was sent, else after the file
  const file = cleanText(got.file, NAME_MAX);
  if (!plan.name && file) plan.name = uniqueName(file, plans.list().filter((p) => p.type === plan.type).map((p) => p.name));
  addPlan(plan, skipped);
}
