// The plans on screen: the catalog (open, rename, delete), the question for a
// new plan's name, sending, and what is said when the browser has no room.
// What a plan is and how it is kept: plans.js.
import './plans.css';
import { bus } from '../state/bus.js';
import { planMarks } from '../state/plan-marks.js';
import { plans } from './plans.js';
import { exportPlanBox } from './draw-share.js';
import { alertBox, choiceBox, createListModal, confirmBox, promptBox } from '../ui/dialog.js';
import { esc } from '../ui/esc.js';
import { PENCIL, TRASH } from '../ui/icons.js';

let modal = null;

export function openPlans() { renderList(); modal.open(); }

export async function newPlan() {
  const name = await promptBox('Название нового плана', '', 'Создать');
  if (name != null) plans.start({ name: name.trim() });
}

// coordinates to 6 decimals (~10 cm): a shorter text, read by IITC all the same
const round = (k, v) => ((k === 'lat' || k === 'lng') && typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);
// the plan's name rides in the first shape's nitc (IITC passes it by), so
// the plan arrives under its name
export function sendPlan({ name, shapes }) {
  const [first, ...rest] = shapes;
  exportPlanBox(JSON.stringify(first ? [{ ...first, nitc: { ...first.nitc, plan: name } }, ...rest] : [], round), name);
}

// ---- no room in the browser ----
// Said once: again only after everything has been kept in between
let told = false, waitingTold = false;

async function saveFailed({ id }) {
  if (told) return;
  told = true;
  const plan = plans.get(id);
  if (plans.hasOld) { makeRoom(plan); return; }
  const answer = await choiceBox({
    title: 'Не сохранено',
    text: 'В браузере нет места, или он не разрешает хранить данные. План останется на экране, пока открыта страница. ' +
      'Сохраните его в файл или удалите ненужные планы и треки.',
    buttons: [...(plan?.shapes.length ? [{ label: 'Сохранить в файл', value: 'file', primary: true }] : []), { label: 'Закрыть', value: null }],
  });
  if (answer) sendPlan(plan);
}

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
  const left = plans.freeOld();
  if (left) alertBox(`Места всё равно не хватает. Не поместились планы: ${left}. Они остались в браузере. Удалите ненужные планы или треки и попробуйте ещё раз.`);
}

const onLeave = (e) => { e.preventDefault(); e.returnValue = ''; };
function watchStorage() {
  bus.on('planSaveFailed', saveFailed);
  bus.on('plansChanged', () => {
    const unsaved = plans.unsaved.length > 0;
    if (!unsaved && !planMarks.failed) told = false;
    // asked before leaving only while something would be lost
    if (unsaved) addEventListener('beforeunload', onLeave); else removeEventListener('beforeunload', onLeave);
  });
  bus.on('toolActivated', (name) => {
    if (name !== 'draw' || waitingTold || !plans.waiting) return;
    waitingTold = true;
    makeRoom();
  });
  addEventListener('storage', (e) => { if (e.storageArea === localStorage) plans.heard(e.key); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && (plans.unsaved.length || plans.waiting)) plans.retry(); });
}

// ---- the list ----

function when(ts) {
  return ts ? new Date(ts).toLocaleString(undefined,
    { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
}
const shapesWord = (n) => {
  const d = n % 10, h = n % 100;
  if (d === 1 && h !== 11) return 'фигура';
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return 'фигуры';
  return 'фигур';
};
function renderList() {
  const items = plans.list();
  room.hidden = !plans.waiting;
  room.firstChild.textContent = `Не поместились планы из прежней версии: ${plans.waiting}`;
  if (!items.length) {
    modal.list.innerHTML = '<div class="lm-empty">Планов пока нет.<br><br>' +
      'Нарисуйте линию или поле — они сохранятся сюда сами. ' +
      'Кнопка <b>Новый план</b> в панели рисования начинает пустой план.</div>';
    return;
  }
  modal.list.innerHTML = items.map((p) => {
    const n = p.shapes.length;
    return `<div class="lm-item${p.id === plans.active()?.id ? ' on' : ''}" data-id="${esc(p.id)}">` +
      `<button type="button" class="lm-row"><span class="lm-name">${esc(p.name)}</span>` +
      `<span class="lm-meta">${n} ${shapesWord(n)} · ${esc(when(p.updated))}</span></button>` +
      `<button type="button" class="lm-ren" title="Переименовать">${PENCIL}</button>` +
      `<button type="button" class="lm-del" title="Удалить">${TRASH}</button></div>`;
  }).join('');
}

// Inline rename: the name is right there, and the row is a <button>, which
// cannot hold an input — so the two are swapped.
function startRename(item, id) {
  const p = plans.get(id);
  if (!p) { renderList(); return; }
  const row = item.querySelector('.lm-row');
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'lm-input'; inp.value = p.name;
  row.hidden = true; item.insertBefore(inp, row);
  inp.focus(); inp.select();
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    if (ok) plans.setText(id, { name: inp.value.trim() });
    renderList();
  };
  inp.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // Escape must not close the modal
    if (ev.key === 'Enter') finish(true);
    else if (ev.key === 'Escape') finish(false);
  });
  inp.addEventListener('blur', () => finish(false));
  inp.addEventListener('click', (ev) => ev.stopPropagation());
}

let room = null; // the line about old plans left without room

export function mountPlans(engine) {
  modal = createListModal('Планы');
  room = document.createElement('div');
  room.className = 'plan-room'; room.hidden = true;
  room.innerHTML = '<span></span><button type="button" class="ui-btn">Освободить место</button>';
  room.lastChild.addEventListener('click', () => makeRoom());
  modal.list.before(room);
  watchStorage();
  plans.attach(engine.map);
  bus.on('plansChanged', () => { if (modal.isOpen) renderList(); });
  modal.list.addEventListener('click', async (e) => {
    const item = e.target.closest('.lm-item');
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.closest('.lm-del')) {
      const p = plans.get(id);
      if (!p) { renderList(); return; }
      if (await confirmBox(`Удалить «${p.name}»? Его рисунки будут потеряны.`, 'Удалить')) plans.remove(id);
      return;
    }
    if (e.target.closest('.lm-ren')) { startRename(item, id); return; }
    if (e.target.closest('.lm-row')) { modal.close(); plans.select(id); }
  });
}
