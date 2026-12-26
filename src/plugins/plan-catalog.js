// The plans on screen: the catalog, a new plan, the name and the note, sending,
// and what is said when the browser has no room.
// What a plan is and how it is kept: plans.js; a plan coming in: plan-receive.js.
import './plans.css';
import { bus } from '../state/bus.js';
import { planNames } from '../state/plan-names.js';
import { planMarks } from '../state/plan-marks.js';
import { skyMarks } from './sky-ask.js';
import { plans } from './plans.js';
import { exportPlanBox } from './draw-share.js';
import { receivePlan, showPlan } from './plan-receive.js';
import { readNote } from './plan-note.js';
import {
  cleanText, dayText, fullName, linkCount, linksText, NAME_MAX, NOTE_MAX, overLimit, timeText,
  TYPES, writePlan,
} from './plan-format.js';
import { fieldsOf, fieldsText } from './plan-steps.js';
import { alertBox, choiceBox, createListModal, confirmBox } from '../ui/dialog.js';
import { esc } from '../ui/esc.js';
import { CHECK, PENCIL, SEND, TRASH } from '../ui/icons.js';

let modal = null;
let drawColor; // the draw tools' colour, for a plan that comes without its own

export function openPlans({ color } = {}) { drawColor = color; tight = isTight(); renderList(); modal.open(); }

// the ways to make a plan, a card each. The steps of a type are over the map (plan-create.js)
const CARDS = [
  { type: 'own', about: 'Рисуете линки сами', icon: '<path d="M4 32L16 8 30 24 42 6"/>', make: () => { plans.start(); bus.emit('planShow', { id: plans.active().id, made: true }); } },
  { type: 'star', about: 'Поля вокруг одной опоры', icon: '<path d="M22 18L4 5M22 18L16 2M22 18L31 3M22 18L42 11M22 18L41 27M22 18L28 34M22 18L13 33M22 18L3 22"/><circle cx="22" cy="18" r="3.2" fill="currentColor"/>' },
  { type: 'nest', about: 'Вложенные поля на двух опорниках', icon: '<path d="M4 33H40L22 3zM4 33L22 13 40 33M4 33L22 23 40 33"/>' },
  { type: 'max', about: 'Как можно больше полей в зоне', icon: '<path d="M4 33L4 4 40 3 40 33zM4 4L22 14 40 3M4 33L22 14 40 33M4 33L23 25 40 33M22 14L23 25"/>' },
];
export async function newPlan() {
  const make = await choiceBox({
    title: 'Новый план',
    build(body, done) {
      const cards = document.createElement('div');
      cards.className = 'plan-types';
      for (const c of CARDS) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'plan-type';
        b.innerHTML = '<svg viewBox="0 0 44 36" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">' +
          `${c.icon}</svg><b>${TYPES[c.type]}</b><span>${c.about}</span>`;
        b.addEventListener('click', () => done(c.make ?? (() => bus.emit('planMake', { type: c.type }))));
        cards.append(b);
      }
      body.append(cards);
      return cards.firstChild;
    },
  });
  if (!make) return;
  modal.close();
  make();
}

// focus: the field to start in
export async function editText(id, focus = 'name') {
  const now = plans.get(id);
  if (!now) return;
  const p = { ...now }; // another tab may change it while the window stands
  let name, note;
  const field = (body, tag, label, value, max) => {
    const row = document.createElement('label'), el = document.createElement(tag);
    row.className = 'plan-field'; row.textContent = label;
    el.className = 'dlg-field'; el.value = value; el.maxLength = max;
    row.append(el); body.append(row);
    shown.set(el, el.value);
    return el;
  };
  // only what the player has changed
  const shown = new Map();
  const changed = (el, max, lines) => (el.value === shown.get(el) ? undefined : cleanText(el.value, max, lines));
  const text = () => ({ name: changed(name, NAME_MAX), note: changed(note, NOTE_MAX, true) });
  const got = await choiceBox({
    title: 'Название и заметка',
    build(body, done) {
      name = field(body, 'input', 'Название', p.name, NAME_MAX);
      name.placeholder = p.name; // cleared, it stays as it was
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); done(text()); } });
      const type = document.createElement('p');
      type.className = 'dlg-text dlg-muted'; type.textContent = `Тип плана: «${TYPES[p.type]}». Он не меняется.`;
      body.append(type);
      note = field(body, 'textarea', 'Заметка для команды', p.note, NOTE_MAX);
      note.rows = 4;
      return focus === 'note' ? note : name;
    },
    buttons: [{ label: 'Сохранить', value: text, primary: true }, { label: 'Отмена', value: null }],
  });
  if (got) plans.setText(id, got, p);
}

export async function sendPlan(id) {
  const big = plans.get(id);
  const over = big && overLimit(big.shapes);
  if (over) {
    const [has, max] = over;
    if (!await confirmBox(`В плане ${has}, а новая версия NITC принимает до ${max}. Получатель не сможет его добавить.`, 'Всё равно отправить')) return;
  }
  // what goes out is what is stored now, and it is noted as sent
  plans.refresh(id);
  const p = plans.get(id);
  if (!p?.shapes.length) return;
  const text = writePlan(p);
  plans.markSent(id);
  exportPlanBox(text, p.name);
}

// ---- no room in the browser ----
// Said once: again only after everything has been kept in between
let told = false, waitingTold = false, takeBack = null; // takeBack(): closes «Не сохранено»

function saveFailed({ id }) {
  if (told) return;
  told = true;
  if (plans.hasOld) makeRoom(plans.unsaved.find((p) => p.id === id)); else notSaved(id);
}
async function notSaved(id) {
  // the plan itself may be kept, and only the marks of its linking not
  const plan = plans.get(id), marks = plan && !plans.unsaved.includes(plan);
  const answer = await choiceBox({
    title: 'Не сохранено',
    text: 'В браузере нет места, или он не разрешает хранить данные. ' + (marks ? 'Отметки линковки останутся, пока открыта страница. Удалите ненужные планы и треки.'
      : 'План останется на экране, пока открыта страница. Сохраните его в файл или удалите ненужные планы и треки.'),
    build: (body, done) => { takeBack = () => done(null); },
    buttons: [...(!marks && plan?.shapes.length ? [{ label: 'Сохранить в файл', value: 'file', primary: true }] : []), { label: 'Закрыть', value: null }],
  });
  takeBack = null;
  if (answer) sendPlan(id);
}

// The copy of the old plans is there and little room is left beside it: asked when the catalog opens
const LITTLE = 500_000; // characters, of about five million
const isTight = () => plans.hasOld && !planMarks.room(LITTLE);
let tight = false;

// The old store may go only once the player has it as a file. unsaved: the plan
// whose edit did not fit
async function makeRoom(unsaved) {
  const go = await choiceBox({
    title: 'Мало места',
    text: ['В браузере заканчивается место. Часть его занимает копия ваших планов из прежней версии NITC. ' +
      'Сохраните её в файл, после этого место можно освободить.',
    plans.waiting && `Не поместились планы: ${plans.waiting}.`,
    unsaved && `Изменения в плане «${unsaved.name}» пока не сохранены.`].filter(Boolean).join('\n\n'),
    buttons: [{ label: 'Сохранить старые планы в файл', value: true, primary: true }, { label: 'Позже', value: null }],
  });
  if (!go || !plans.hasOld) return;
  if (!await exportPlanBox(plans.oldText(), 'Старые планы NITC', ['Старые планы скопированы в буфер', 'Скопируйте старые планы:'])) return;
  if (!await confirmBox('Старые планы сохранены? Их копия в браузере будет удалена. Планы в каталоге останутся.', 'Освободить место')) return;
  told = true; // what is still unsaved after it is told of below
  const left = plans.freeOld();
  if (left) await alertBox(`Места всё равно не хватает. Не поместились планы: ${left}. Они остались в браузере. Удалите ненужные планы или треки и попробуйте ещё раз.`);
  tight = isTight();
  if (modal.isOpen) renderList();
  const [still] = plans.unsaved;
  if (still) notSaved(still.id); else told = planMarks.failed;
}

const onLeave = (e) => { e.preventDefault(); e.returnValue = ''; };
function watchStorage() {
  bus.on('planSaveFailed', saveFailed);
  bus.on('planMarksKept', () => { if (!plans.unsaved.length) { told = false; takeBack?.(); } });
  bus.on('plansChanged', () => {
    const unsaved = plans.unsaved.length > 0;
    if (!unsaved && !planMarks.failed) told = false;
    // asked before leaving only while something would be lost
    if (unsaved) addEventListener('beforeunload', onLeave); else removeEventListener('beforeunload', onLeave);
  });
  bus.on('freeRoom', () => { if (plans.hasOld) makeRoom(); });
  bus.on('toolActivated', (name) => {
    if (name !== 'draw' || waitingTold || !plans.waiting) return;
    waitingTold = true;
    makeRoom();
  });
  addEventListener('storage', (e) => { if (e.storageArea === localStorage) plans.heard(e.key); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (plans.unsaved.length || plans.waiting)) plans.retry(); });
}

// ---- the list ----
function whenText(ts) {
  const now = Date.now();
  return dayText(ts, now) === dayText(now, now) ? `сегодня, ${timeText(ts)}` : dayText(ts, now);
}
// fields: null while they aren't counted, NaN: they can't be
function metaHtml(p, unsaved, fields) {
  return `<span class="plan-kind">${TYPES[p.type]}</span>, ` + esc([p.shapes.length ? (fields == null ? '' : (Number.isNaN(fields) ? 'поля не посчитались' : fieldsText(fields)) + ', ') + linksText(linkCount(p.shapes)) : 'пусто', whenText(p.updated)].join(', ')) + (unsaved ? ', <b class="plan-bad">не сохранён</b>' : '') +
    (plans.isDamaged(p.id) ? ', <b class="plan-bad">часть плана повреждена</b>' : '');
}
// The fields of a plan come of the whole order of its throws, a part of a second for a big
// one on a phone: the list opens at once, and what isn't counted yet comes row by row
const COUNT_MS = 40;
function countFields(p) { try { return fieldsOf(p.shapes, p.route); } catch (error) { console.error(error); return NaN; } }
let counting = null;
function countRest(rows) {
  clearTimeout(counting);
  if (rows.length) counting = setTimeout(() => {
    const from = performance.now();
    while (rows.length && modal.isOpen && performance.now() - from < COUNT_MS) {
      const p = rows.shift(), el = [...modal.list.children].find((x) => x.dataset.id === p.id)?.querySelector('.lm-meta');
      if (el) el.innerHTML = metaHtml(p, plans.unsaved.includes(p), countFields(p));
    }
    if (modal.isOpen) countRest(rows);
  }, 30);
}
function renderList() {
  const items = plans.list(), unsaved = plans.unsaved, open = plans.active()?.id;
  room.hidden = !(plans.waiting || plans.oldUnread || tight);
  room.lastChild.hidden = !plans.waiting && !tight;
  room.firstChild.textContent = plans.waiting ? `Не поместились планы из прежней версии: ${plans.waiting}`
    : plans.oldUnread ? 'Планы из прежней версии не удалось прочитать. Они остались в браузере без изменений.'
      : 'В браузере мало места. Часть его занимает копия планов из прежней версии.';
  if (naming) return; // the row being named stays under the player's hands, finish() draws the list
  if (!items.length) {
    modal.list.innerHTML = '<div class="lm-empty">Планов пока нет. Нажмите «Новый план» или «Импорт», чтобы добавить присланный.</div>';
    return;
  }
  const later = [], fields = (p) => fieldsOf(p.shapes, p.route, { known: true }) ?? (p.shapes.length && later.push(p), null);
  modal.list.innerHTML = items.map((p) => `<div class="lm-item${p.id === open ? ' on' : ''}" data-id="${esc(p.id)}">` +
    `<div class="plan-cell"><button type="button" class="lm-row"><span class="plan-name">${esc(p.name)}</span>` +
    `<span class="lm-meta">${metaHtml(p, unsaved.includes(p), fields(p))}</span></button>` +
    (p.note ? '<button type="button" class="plan-noted">Есть заметка</button>' : '') + '</div>' +
    `<button type="button" class="lm-ic plan-ren" aria-label="Переименовать «${esc(p.name)}»" title="Переименовать">${PENCIL}</button>` +
    `<button type="button" class="lm-ic plan-send" aria-label="Отправить «${esc(p.name)}»" title="Отправить"${p.shapes.length ? '' : ' disabled'}>${SEND}</button>` +
    `<button type="button" class="lm-del" aria-label="Удалить «${esc(fullName(p))}»" title="Удалить">${TRASH}</button></div>`).join('');
  countRest(later);
}

// The name is changed in its row: Enter, the tick and a tap elsewhere keep it, Escape doesn't
let naming = null; // finish(keep, back): back — the focus returns to the row
function startNaming(item, id) {
  const now = plans.get(id);
  if (!now) { renderList(); return; }
  const was = { ...now }, box = modal.el.querySelector('.lm-box'), field = document.createElement('input'), tick = document.createElement('button');
  field.type = 'text'; field.className = 'plan-rename'; field.value = was.name; field.maxLength = NAME_MAX;
  field.enterKeyHint = 'done'; field.setAttribute('aria-label', 'Название плана');
  tick.type = 'button'; tick.className = 'lm-ic plan-named'; tick.title = 'Сохранить'; tick.setAttribute('aria-label', 'Сохранить название'); tick.innerHTML = CHECK;
  const finish = naming = (keep, back) => {
    if (naming !== finish) return;
    naming = null;
    box.classList.remove('naming');
    const name = cleanText(field.value, NAME_MAX);
    if (keep && name && field.value !== was.name) plans.setText(id, { name }, was);
    renderList();
    if (back) [...modal.list.children].find((x) => x.dataset.id === id)?.querySelector('.plan-ren').focus();
  };
  field.addEventListener('keydown', (e) => {
    e.stopPropagation(); // Escape is not of the window
    if (e.isComposing) return;
    if (e.key === 'Enter') finish(true, true); else if (e.key === 'Escape') finish(false, true);
  });
  // another app or tab in front takes the focus only for a time
  field.addEventListener('blur', () => { if (document.activeElement !== field) finish(true); });
  tick.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the focus until the click
  tick.addEventListener('click', () => finish(true, true));
  item.classList.add('naming'); box.classList.add('naming');
  item.append(field, tick);
  field.focus(); field.select();
}

async function openNote(id) {
  const p = plans.get(id);
  if (!p) { renderList(); return; }
  if (await readNote(p, { edit: true })) editText(id, 'note');
}
async function deletePlan(id) {
  const p = plans.get(id);
  if (!p) { renderList(); return; }
  const links = linkCount(p.shapes);
  const msg = [`Удалить план «${fullName(p)}»?`, links && `В нём ${linksText(links)}.`,
    planMarks.count(id) && 'Вместе с ним пропадут отметки линковки.', 'Вернуть его будет нельзя.'].filter(Boolean).join(' ');
  if (!await confirmBox(msg, 'Удалить')) return;
  plans.remove(id);
  planMarks.forget(id);
  skyMarks.forget(id);
  planNames.save(id, new Map());
}

let room = null; // the line about old plans left without room

export function mountPlans(engine) {
  modal = createListModal('Планы', 'lm-plans');
  room = document.createElement('div');
  room.className = 'plan-room'; room.hidden = true;
  room.innerHTML = '<span></span><button type="button" class="ui-btn">Освободить место</button>';
  room.lastChild.addEventListener('click', () => makeRoom());
  modal.list.before(room);
  const foot = document.createElement('div');
  foot.className = 'lm-foot';
  foot.innerHTML = '<button type="button" class="ui-btn primary">Новый план</button><button type="button" class="ui-btn">Импорт</button>';
  foot.firstChild.addEventListener('click', newPlan);
  foot.lastChild.addEventListener('click', () => receivePlan(engine, { color: drawColor, shown: modal.close }));
  modal.list.after(foot);
  modal.onClose = () => naming?.(true);
  watchStorage();
  plans.attach(engine.map);
  bus.on('plansChanged', () => { if (modal.isOpen) renderList(); });
  modal.list.addEventListener('click', (e) => {
    const id = e.target.closest('.lm-item')?.dataset.id;
    if (!id) return;
    if (e.target.closest('.lm-del')) deletePlan(id);
    else if (e.target.closest('.plan-send')) sendPlan(id);
    else if (e.target.closest('.plan-ren')) startNaming(e.target.closest('.lm-item'), id);
    else if (e.target.closest('.plan-noted')) openNote(id);
    else if (e.target.closest('.lm-row')) { modal.close(); showPlan(id); }
  });
}
