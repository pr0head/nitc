// The strip by the tools of «Рисунок»: what the tool expects next and what can be
// done with the picked. Its place and the messages atop it are plan-dock.js's.
// Under the text a list may stand (draw-favorites.js), and instead of the text the
// box of nested fields (draw-nest.js).
import { esc } from '../ui/esc.js';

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
  let acts = [], shown = '';
  row.addEventListener('click', (e) => {
    const i = [...row.children].indexOf(e.target.closest('button'));
    if (i >= 0) acts[i].onClick();
  });
  return {
    // what: {title, text, buttons: [{label, onClick, on}], still} or null; still: the
    // buttons are pressed again and again, a new title must not move them
    set(what) {
      acts = what?.buttons?.filter(Boolean) || [];
      const now = what ? JSON.stringify([what.title, what.text, acts.map((b) => [b.label, b.on])]) : '';
      if (now !== shown) {
        shown = now;
        title.textContent = what?.title || ''; text.textContent = what?.text || '';
        row.innerHTML = acts.map((b) => `<button type="button" class="ui-btn"${b.on == null ? '' : ` aria-pressed="${b.on}"`}>${esc(b.label)}</button>`).join('');
        row.hidden = !acts.length;
        el.classList.toggle('still', !!what?.still);
      }
      dock.fill(!!what);
    },
    // the box of nested fields takes the place of the text
    cover(on) { el.hidden = on; dock.place(); },
  };
}

// no tool in hand: what is the matter with the plan. own: crossings of its links
// with each other, sky: links on the map across it
export function restText({ empty, own, sky }, { onShow, onSky }) {
  if (empty) return { title: 'В плане пока нет линков', text: 'Включите «Линию» или «Треугольник».' };
  if (own) return { title: `Линки плана пересекают друг друга: ${own}`, text: 'На месте жёлтого креста построится только один из двух.', buttons: [{ label: 'Показать', onClick: onShow }] };
  if (sky) return { title: `План пересекают линки на карте: ${sky}`, text: 'Их нужно убрать или обойти.', buttons: [{ label: 'Что делать', onClick: onSky }] };
  return null;
}
