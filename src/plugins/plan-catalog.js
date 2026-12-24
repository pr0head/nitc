// The plans on screen: the catalog (open, rename, delete) and the question for a
// new plan's name. What a plan is and how it is kept: plans.js.
import { bus } from '../state/bus.js';
import { plans } from './plans.js';
import { createListModal, confirmBox, promptBox } from '../ui/dialog.js';
import { esc } from '../ui/esc.js';
import { PENCIL, TRASH } from '../ui/icons.js';

let modal = null;

export function openPlans() { renderList(); modal.open(); }

export async function newPlan() {
  const name = await promptBox('Название нового плана', plans.defaultName('План'), 'Создать');
  if (name != null) plans.create(name);
}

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
    if (ok) plans.rename(id, inp.value.trim()); else renderList();
  };
  inp.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // Escape must not close the modal
    if (ev.key === 'Enter') finish(true);
    else if (ev.key === 'Escape') finish(false);
  });
  inp.addEventListener('blur', () => finish(false));
  inp.addEventListener('click', (ev) => ev.stopPropagation());
}

export function mountPlans(engine) {
  plans.attach(engine.map);
  modal = createListModal('Планы');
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
