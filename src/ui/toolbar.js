// Top-right map toolbar (it moves left of an open
// portal card). Items stack in mount order.
//   addToolbarButton — button + side panel; a click on the button opens and
//     closes it (no hover: the button comes back under the pointer when the
//     cards beside it close, and must not open by itself then). A click
//     outside closes it too — not the end of a map drag, the panel stays over
//     a moving map; on touch Back closes an open panel.
import { backOpen, backClosed } from './back.js';

export const coarsePointer = matchMedia('(pointer: coarse)').matches;

function getToolbar(container) {
  let tb = container.querySelector('.toolbar');
  if (!tb) { tb = document.createElement('div'); tb.className = 'toolbar'; container.appendChild(tb); }
  return tb;
}

export function makeItem(container, { icon, title }) {
  const item = document.createElement('div'); item.className = 'tb-item';
  const btn = document.createElement('button'); btn.className = 'tb-btn'; btn.type = 'button';
  btn.title = title; btn.innerHTML = icon;
  item.append(btn);
  getToolbar(container).append(item);
  return { item, btn };
}

export function addToolbarButton(container, { icon, title, onOpen }) {
  const { item, btn } = makeItem(container, { icon, title });
  const panel = document.createElement('div'); panel.className = 'tb-panel'; panel.hidden = true;
  item.append(panel);

  const close = () => setHidden(true);
  function setHidden(h) {
    panel.hidden = h;
    btn.classList.toggle('on', !h);
    btn.setAttribute('aria-expanded', String(!h));
    if (!h) onOpen?.();
    if (coarsePointer) { if (h) backClosed(close); else backOpen(close); }
  }
  // a press that moved (a drag) ends in a click too: that one doesn't count
  let down = null;
  document.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; }, true);
  document.addEventListener('click', (e) => {
    if (panel.hidden || item.contains(e.target)) return;
    if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    close();
  }, true);
  btn.setAttribute('aria-expanded', 'false');
  btn.addEventListener('click', () => setHidden(!panel.hidden));
  return { item, btn, panel, close };
}
