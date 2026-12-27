// The strip by the tools of «Рисунок»: what the tool expects next and what can be
// done with the picked. Its place and the messages atop it are plan-dock.js's.
// Under the text a list may stand (draw-favorites.js).
import { esc } from '../ui/esc.js';
import { clock } from './plan-check.js';
import { knownOf } from './sky-words.js';

export const nLinks = (n) => {
  const d = n % 10, h = n % 100;
  return n + ' ' + (d === 1 && h !== 11 ? 'линк' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'линка' : 'линков');
};

export function createStrip(dock) {
  const el = document.createElement('div');
  el.className = 'ps-text';
  el.innerHTML = '<div class="ps-say"><b></b><span></span></div><div class="ps-row"></div>';
  dock.strip.append(el);
  const [title, text] = el.querySelector('.ps-say').children, row = el.querySelector('.ps-row');
  let acts = [], shown = null;
  row.addEventListener('click', (e) => {
    const i = [...row.children].indexOf(e.target.closest('button'));
    if (i >= 0) acts[i].onClick();
  });
  return {
    // what: {title, text, buttons: [{label, onClick, on, off, primary}], still} or null; off: dimmed,
    // a press only says why; still: the
    // buttons are pressed again and again, a new title must not move them
    set(what) {
      acts = what?.buttons?.filter(Boolean) || [];
      const now = what ? JSON.stringify([what.title, what.text, acts.map((b) => [b.label, b.on, b.off])]) : '';
      if (now !== shown) {
        shown = now;
        title.textContent = what?.title || ''; text.textContent = what?.text || '';
        row.innerHTML = acts.map((b) => `<button type="button" class="ui-btn${b.primary ? ' primary' : ''}"${b.on == null ? '' : ` aria-pressed="${b.on}"`}${b.off ? ' aria-disabled="true"' : ''}>${esc(b.label)}</button>`).join('');
        row.hidden = !acts.length;
        el.classList.toggle('still', !!what?.still);
        dock.fill(!!what);
      }
    },
  };
}

// no tool in hand: what is the matter with the plan. own: crossings of its links
// with each other; links, fields: of the map in its way; open: how many of them wait for an answer, null: not counted yet;
// lost: see lostOf(); unchecked, partly, asOf: see knownOf()
export function restText({ empty, own, links, fields, open, lost, ...known }, { onShow, onSky }) {
  if (empty) return { title: 'В плане пока нет линков', text: 'Включите «Линию» или «Треугольник».' };
  if (own) return { title: `Линки плана пересекают друг друга: ${own}`, text: 'На месте жёлтого креста построится только один из двух.', buttons: [{ label: 'Показать', onClick: onShow }] };
  const { less, asOf } = knownOf(known);
  const solved = lost ? `не кинуть линков плана: ${lost.throws}${!less ? '' : asOf ? `, проверено в ${clock(asOf)}` : ', проверено не всё'}` : !less ? 'всё решено' : asOf ? `на ${clock(asOf)} всё решено` : 'всё решено, проверено не всё';
  // with every answer there, or not counted yet, nothing is asked for
  const text = open ? 'Их нужно убрать или обойти.' : open == null ? '' : 'Решения можно посмотреть и изменить в «Небе».';
  if (links + fields) return { title: `Мешают ${[links && `линки: ${links}`, fields && `поля: ${fields}`, open == null ? '' : open ? `ждут решения: ${open}` : solved].filter(Boolean).join(', ')}`, text, buttons: [{ label: open ? 'Что делать' : 'Показать', onClick: onSky }] };
  // links of the plan that fell, a portal taken
  if (open) return { title: `Ждут решения: ${open}`, text: 'Упали линки плана или захвачен его портал.', buttons: [{ label: 'Что делать', onClick: onSky }] };
  return null;
}
