// A name changed in its row: the field and the tick stand in it instead of what it shows. Enter, the tick and a
// tap elsewhere keep it, Escape doesn't. The looks are plans.css's
import { CHECK } from '../ui/icons.js';
import { cleanText } from './plan-text.js';

// done(name or null: nothing has changed, back: the focus is to return to the row): once, the row is as it was.
// → finish(keep, back)
export function nameInRow(row, { value, max, label, hint = '', done }) {
  const field = document.createElement('input'), tick = document.createElement('button');
  let over = false;
  field.type = 'text'; field.className = 'plan-rename'; field.value = value; field.maxLength = max; field.placeholder = hint;
  field.enterKeyHint = 'done'; field.setAttribute('aria-label', label);
  tick.type = 'button'; tick.className = 'lm-ic plan-named'; tick.title = 'Сохранить'; tick.setAttribute('aria-label', 'Сохранить название'); tick.innerHTML = CHECK;
  const finish = (keep, back) => {
    if (over) return;
    over = true;
    const name = keep && field.value !== value ? cleanText(field.value, max) : null;
    row.classList.remove('naming'); field.remove(); tick.remove();
    done(name, back);
  };
  field.addEventListener('keydown', (e) => {
    e.stopPropagation(); // Escape is not of the window
    if (e.isComposing) return;
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault(); // or the button that gets the focus would be pressed by the same key
    finish(e.key === 'Enter', true);
  });
  // another app or tab in front takes the focus only for a time
  field.addEventListener('blur', () => { if (document.activeElement !== field) finish(true); });
  tick.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the focus until the click
  tick.addEventListener('click', () => finish(true, true));
  row.classList.add('naming');
  row.append(field, tick);
  field.focus(); field.select();
  return finish;
}
