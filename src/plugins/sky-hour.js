// The question an hour of the watching ends with, over the map with no shade: «Продолжить», or it stops in a minute; stopped so, the window
// stays till it is answered. Escape closes the latter alone (plan-state.js).
import './sky.css';
import { clock } from './plan-check.js';

// container: of the map; onMore(): another hour; onStop(); onClose(): it has been read
export function createHour({ container, onMore, onStop, onClose }) {
  const el = document.createElement('div'), title = document.createElement('b'), text = document.createElement('p'), row = document.createElement('div');
  el.className = 'sky-hour'; el.hidden = true; row.className = 'pg-row';
  el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', 'Слежение за планом');
  const button = (label, onClick, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = `ui-btn${cls}`; b.textContent = label; b.addEventListener('click', onClick); row.append(b); return b; };
  button('Продолжить', onMore, ' primary');
  const stop = button('Остановить', onStop), close = button('Закрыть', onClose);
  el.append(title, text, row);
  container.append(el);
  let over = false;
  return {
    el,
    // ask: ms left to answer; stoppedAt: when it stopped; neither: there is nothing to say
    show({ ask = null, stoppedAt = 0 } = {}) {
      over = ask == null && !!stoppedAt;
      el.hidden = ask == null && !over;
      if (el.hidden) return;
      title.textContent = over ? `Слежение остановлено в ${clock(stoppedAt)}` : 'Слежение работает уже час';
      text.textContent = over ? 'Чтобы не тратить запросы впустую' : `Остановится через ${Math.max(1, Math.ceil(ask / 1000))} с`;
      stop.hidden = over; close.hidden = !over;
    },
    // whether Escape is for it
    get isOver() { return !el.hidden && over; },
    close: onClose,
  };
}
