// The colour of the drawing: a menu of six at the button, with the full window
// («Другой цвет…»: palette, HEX, opacity) behind it. What is chosen goes to the new
// shapes and to the picked links.
import { backClosed, backOpen } from '../ui/back.js';
import { createListModal } from '../ui/dialog.js';
import { narrow } from '../ui/phone.js';

const QUICK = [['#b563d6', 'Фиолетовый'], ['#ff6b6b', 'Красный'], ['#ffb86b', 'Оранжевый'], ['#ffe14a', 'Жёлтый'], ['#5fe3c4', 'Бирюзовый'], ['#ffffff', 'Белый']];

function readHex(value) {
  const match = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value.trim());
  if (!match) return null;
  return { rgb: '#' + match[1].toLowerCase(), alpha: match[2] ? parseInt(match[2], 16) : 255 };
}

function hexOf({ rgb, alpha }) {
  return alpha === 255 ? rgb : rgb + alpha.toString(16).padStart(2, '0');
}

// Keep older imported CSS colours as-is. Hex alpha goes into Leaflet's
// opacity so it fades the whole label (including its outline) as well.
export function drawingInk(color) {
  const hex = typeof color === 'string' && readHex(color);
  return hex ? { color: hex.rgb, opacity: hex.alpha / 255 } : { color, opacity: 1 };
}

export function createDrawColor({ button, container, onApply }) {
  const title = 'Цвет';
  const modal = createListModal(title, 'draw-palette');
  const swatch = document.createElement('span');
  swatch.className = 'draw-swatch'; swatch.setAttribute('aria-hidden', 'true');
  button.title = title; button.setAttribute('aria-label', title);
  button.setAttribute('aria-haspopup', 'menu');
  button.append(swatch);
  modal.list.innerHTML = `
    <form class="draw-palette-form" novalidate>
      <div class="draw-palette-values">
        <span class="draw-swatch" aria-hidden="true"></span>
        <label>Палитра<input type="color"></label>
        <label>HEX<input type="text" class="draw-hex" spellcheck="false" autocomplete="off"
          autocapitalize="off" aria-describedby="draw-hex-help"></label>
      </div>
      <p class="draw-hex-help" id="draw-hex-help">#RRGGBB или #RRGGBBAA</p>
      <p class="draw-hex-error" role="status" hidden>Введите 6 или 8 шестнадцатеричных цифр.</p>
      <label class="draw-alpha">
        <span>Непрозрачность</span><span class="draw-alpha-value" aria-hidden="true"></span>
        <input type="range" min="0" max="255">
      </label>
      <div class="dlg-btns">
        <button type="button" class="dlg-cancel">Отмена</button>
        <button type="submit" class="dlg-ok">Применить</button>
      </div>
    </form>`;

  const form = modal.list.querySelector('form');
  const preview = form.querySelector('.draw-swatch');
  const palette = form.querySelector('input[type=color]');
  const hex = form.querySelector('.draw-hex');
  const slider = form.querySelector('input[type=range]');
  const percent = form.querySelector('.draw-alpha-value');
  const error = form.querySelector('.draw-hex-error');

  function sync(value, updateHex = true) {
    palette.value = value.rgb;
    slider.value = String(value.alpha);
    percent.textContent = `${Math.round(100 * value.alpha / 255)}%`;
    slider.setAttribute('aria-valuetext', percent.textContent);
    const text = hexOf(value);
    preview.style.setProperty('--paint', text);
    if (updateHex) hex.value = text;
    error.hidden = true;
    hex.removeAttribute('aria-invalid');
  }

  const fromControls = () => sync({ rgb: palette.value, alpha: slider.valueAsNumber });
  palette.addEventListener('input', fromControls);
  palette.addEventListener('change', fromControls);
  slider.addEventListener('input', fromControls);
  hex.addEventListener('input', () => {
    const value = readHex(hex.value);
    if (value) sync(value, false);
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const value = readHex(hex.value);
    if (!value) {
      error.hidden = false;
      hex.setAttribute('aria-invalid', 'true');
      hex.focus();
      return;
    }
    onApply(hexOf(value));
    modal.close();
  });
  form.querySelector('.dlg-cancel').addEventListener('click', modal.close);
  new MutationObserver(() => { if (!modal.isOpen) button.focus({ preventScroll: true }); })
    .observe(modal.el, { attributes: true, attributeFilter: ['hidden'] });

  // ---- the menu ----
  let current = '';
  const menu = document.createElement('div');
  menu.className = 'draw-colors'; menu.hidden = true;
  menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', title);
  menu.innerHTML = QUICK.map(([c, name]) => `<button type="button" role="menuitemradio" data-color="${c}" title="${name}" aria-label="${name}" style="--paint:${c}"></button>`).join('') +
    '<button type="button" class="ui-btn" role="menuitem">Другой цвет…</button>';
  container.append(menu);
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    close();
    if (b.dataset.color) { onApply(b.dataset.color); return; }
    sync(readHex(current));
    modal.open();
    palette.focus({ preventScroll: true });
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target) && !button.contains(e.target)) close(); }, true);
  addEventListener('resize', () => close());
  function close() {
    if (menu.hidden) return;
    menu.hidden = true;
    backClosed(close);
  }
  // clear of the strip with the hint: under it, else over it; no room for either: as it is
  function clear(top) {
    const h = menu.offsetHeight, most = container.clientHeight - h - 8, strip = container.querySelector('.plan-strip'), at = Math.min(top, most);
    if (!strip?.offsetHeight || at + h + 8 <= strip.offsetTop || at >= strip.offsetTop + strip.offsetHeight + 8) return at;
    const under = strip.offsetTop + strip.offsetHeight + 8, over = strip.offsetTop - h - 8;
    return under <= most ? under : over >= 56 ? over : at;
  }
  function open() {
    for (const b of menu.querySelectorAll('[data-color]')) b.setAttribute('aria-checked', String(b.dataset.color === current));
    menu.hidden = false;
    // beside the tools, level with the button; an upright phone has it over the sheet
    const tools = button.parentElement, at = container.getBoundingClientRect(), box = tools.getBoundingClientRect();
    menu.style.left = narrow.matches ? '' : box.right - at.left + 8 + 'px';
    menu.style.top = narrow.matches ? '' : clear(button.getBoundingClientRect().top - at.top) + 'px';
    backOpen(close);
  }

  return {
    set(value) { current = value; swatch.style.setProperty('--paint', value); },
    open, close,
    toggle() { if (menu.hidden) open(); else close(); },
    get isOpen() { return !menu.hidden; },
  };
}
