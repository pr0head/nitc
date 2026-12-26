// The note of a plan for the team as it is read: in the windows of a plan coming in, and alone.
// Written it is in «Название и заметка» (plan-catalog.js). The text is anybody's: text only.
import { choiceBox } from '../ui/dialog.js';

// [heading or '', text] each: a long one scrolls in its frame
export function noteParts(body, notes) {
  for (const [title, text] of notes) {
    const part = document.createElement('div'), quote = document.createElement('p');
    part.className = 'plan-note-part'; part.textContent = title;
    quote.className = 'plan-note-text'; quote.textContent = text; quote.tabIndex = 0;
    part.append(quote);
    body.append(part);
  }
}

// The two notes of a plan sent anew, for the question about it; ours: what the player has. Nothing where they are the same
export function noteChange(ours, theirs) {
  if (ours === theirs) return [];
  if (!ours) return [['Добавится заметка', theirs]];
  return theirs ? [['Заметка сейчас', ours], ['Станет', theirs]] : [['Заметка пропадёт', ours]];
}

// → true: the player wants to write another
export const readNote = ({ name, note }, { edit = false } = {}) => choiceBox({
  title: 'Заметка для команды', text: `План «${name}»`,
  build(body) { noteParts(body, [['', note]]); },
  buttons: [{ label: 'Закрыть', value: null, primary: true }, ...(edit ? [{ label: 'Изменить', value: true }] : [])],
});
