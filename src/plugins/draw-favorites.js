// Vertices from the favorites: a list under the text of the strip while the line
// or the triangle is being drawn. A tap on a row puts the next vertex, exactly as a
// tap on that portal on the map would, and the two can take turns: the map stays
// in sight and the list open until folded.
//   - a portal the shape stands on is marked; the last vertex can be tapped again
//     (the line ends there, the triangle lets it go), the others are locked
//   - search and groups as in the favorites window; a portal in several
//     groups shows in each
// No requests: the stored positions are used as they are.
import { favorites, favLabel } from '../state/favorites.js';
import { backClosed, backOpen } from '../ui/back.js';
import { esc } from '../ui/esc.js';
import { distanceM } from '../map/geo.js';
import { fmtLen } from './draw-linkplan.js';
import { coordKey, latLng, validPoint } from '../game/link-rules.js';

const CARET = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>';
const NONE = '__none__';

// state(): {line, points} — whether a line is drawn, the vertices put so far;
// onPick(f): a row tapped; onToggle(): the list opened or closed
export function createFavList({ dock, state, onPick, onToggle }) {
  const el = document.createElement('div');
  el.className = 'ps-list'; el.hidden = true;
  el.innerHTML = '<input type="search" class="fav-search" placeholder="Поиск по названию" aria-label="Поиск по названию" enterkeyhint="search"><div class="fav-groups"></div>';
  dock.strip.append(el);
  const input = el.querySelector('input'), box = el.querySelector('.fav-groups');
  const folded = new Set();

  function open() {
    el.hidden = false; input.value = '';
    render(); dock.tall(true); backOpen(close); onToggle();
  }
  function close() {
    if (el.hidden) return;
    input.blur();
    el.hidden = true; dock.tall(false); backClosed(close); onToggle();
  }

  function render() {
    if (el.hidden) return;
    if (!favorites.list().length) { box.innerHTML = '<div class="lm-empty">Избранного пока нет.</div>'; return; }
    const { line, points } = state(), at = points.map(coordKey), last = points.at(-1);
    const q = input.value.trim().toLocaleLowerCase('ru');
    box.classList.toggle('found', !!q); // all the groups are open then
    const match = (f) => !q || favLabel(f).toLocaleLowerCase('ru').includes(q);
    const sections = favorites.groups().map((g) => ({ key: g.id, name: g.name, items: favorites.inGroup(g.id).filter(match) }));
    sections.push({ key: NONE, name: 'Без группы', items: favorites.ungrouped().filter(match) });
    const row = (f) => {
      const ok = validPoint(f), i = ok ? at.indexOf(coordKey(f)) : -1, end = i >= 0 && i === at.length - 1;
      const note = i < 0 ? ok && last ? fmtLen(distanceM(latLng(last), latLng(f))) : ''
        : line ? 'ещё раз — закончить' : end ? 'ещё раз — убрать' : `вершина ${i + 1}`;
      return `<button type="button" class="ps-fav${i >= 0 ? ' on' : ''}" data-id="${esc(f.id)}"${!ok || (i >= 0 && !end) ? ' disabled' : ''}>` +
        `<span>${esc(favLabel(f))}</span><i>${note}</i></button>`;
    };
    box.innerHTML = sections.filter((s) => s.items.length).map((s) => {
      const unfolded = !!q || !folded.has(s.key);
      return '<div class="fav-g"><div class="fav-gh">' +
        `<button type="button" class="fav-caret${unfolded ? ' on' : ''}" data-fold="${esc(s.key)}" aria-label="${unfolded ? 'Свернуть' : 'Развернуть'} группу">${CARET}</button>` +
        `<span class="fav-gname" data-fold="${esc(s.key)}">${esc(s.name)}</span>` +
        `<span class="fav-gcount">${s.items.length}</span></div>${unfolded ? s.items.map(row).join('') : ''}</div>`;
    }).join('') || '<div class="lm-empty">Ничего не найдено.</div>';
  }

  input.addEventListener('input', render);
  // the keyboard on a phone: the sheet gives way to the field. A tap on a row does
  // not take the focus, or the layout would shift under the finger
  input.addEventListener('focus', () => dock.typing(true));
  input.addEventListener('blur', () => dock.typing(false));
  box.addEventListener('mousedown', (e) => e.preventDefault());
  box.addEventListener('click', (e) => {
    const key = e.target.closest('[data-fold]')?.dataset.fold;
    if (key) {
      if (folded.has(key)) folded.delete(key); else folded.add(key);
      render();
      return;
    }
    const f = favorites.get(e.target.closest('.ps-fav:not(:disabled)')?.dataset.id);
    if (!f) return;
    input.blur(); input.value = ''; // the next vertex has another name
    onPick(f);
    render();
  });

  return { open, close, render, get isOpen() { return !el.hidden; } };
}
