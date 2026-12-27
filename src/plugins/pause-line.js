// «Повторить можно через 30 с», counted down where it stands: the text and the button that waits
// with it change by themselves, the rest of the panel is not drawn again under the finger.
import { esc } from '../ui/esc.js';
import { heldText, pauseText } from './plan-check.js';

// {why, wait} of a request that can't be made now → the pause by the clock
export const pauseUntil = ({ why = null, wait }, now = Date.now()) => ({ why, until: now + wait });
export function pauseNow({ why, until }, now = Date.now()) {
  const wait = until - now;
  return wait > 0 ? pauseText({ why, wait }) : 'Можно повторить';
}
export const pauseHtml = (p) => `<span data-until="${p.until}" data-why="${esc(p.why ?? '')}">${esc(pauseNow(p))}</span>`;
// one that is waited out: it goes on by itself
const heldNow = ({ why, until }, now = Date.now()) => heldText({ why, wait: Math.max(0, until - now) });
export const heldHtml = (p) => `<span data-held="${p.until}" data-why="${esc(p.why ?? '')}">${esc(heldNow(p))}</span>`;
// for the button that repeats it
export const waitAttr = (p, now = Date.now()) => ` data-wait="${p.until}"${p.until > now ? ' disabled' : ''}`;
export function tickPauses(el, now = Date.now()) {
  for (const x of el.querySelectorAll('[data-until]')) {
    const text = pauseNow({ why: x.dataset.why || null, until: +x.dataset.until }, now);
    if (x.textContent !== text) x.textContent = text;
  }
  for (const x of el.querySelectorAll('[data-held]')) {
    const text = heldNow({ why: x.dataset.why || null, until: +x.dataset.held }, now);
    if (x.textContent !== text) x.textContent = text;
  }
  for (const b of el.querySelectorAll('[data-wait]')) if (b.disabled && +b.dataset.wait <= now) b.disabled = false;
}
