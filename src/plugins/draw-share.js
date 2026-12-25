// Sending a plan on: export copies it at once and a small box says so, with
// the plan as a file to share (phone) or save (computer) — a big plan won't
// fit one chat message. Import takes pasted text or a file (picked, or dropped
// on the box).
//
// In the Android app the page has no share sheet, downloads or file picker of
// its own: the app lends them (window.NitcShell, and its file chooser). An
// older app has neither: there the box keeps to the clipboard.
import { openModal } from '../ui/dialog.js';
import { TEXT_MAX } from './plan-format.js';

// a chat message's limit (Telegram's)
const MESSAGE_MAX = 4096;
const FILE_MAX = 3 * TEXT_MAX; // in bytes: a Cyrillic letter takes two

const shell = typeof window !== 'undefined' && window.NitcShell && typeof window.NitcShell.shareFile === 'function'
  ? window.NitcShell : null;
const inOldApp = !shell && / NITC-Android\//.test(navigator.userAgent);
const phone = matchMedia('(pointer: coarse)');

// a file name from the plan's: nothing a file system refuses
export function fileName(name) {
  const base = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 60);
  return (base || 'план') + '.json';
}

// The browser's share sheet takes only some file types: tries [[name, type], …]
// in order (JSON goes as text if not)
function shareable(txt, tries) {
  if (!navigator.canShare) return null;
  for (const [n, type] of tries) {
    const f = new File([txt], n, { type });
    if (navigator.canShare({ files: [f] })) return f;
  }
  return null;
}

function download(txt, name, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([txt], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function button(cls, label, onClick) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = cls; b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

// txt: the plan's JSON; name: the plan's name (for the file); titles: what the
// box says once the text is copied, and when it has to be copied by hand
export async function exportPlanBox(txt, name, titles = ['План скопирован в буфер', 'Скопируйте план:']) {
  let copied = false;
  try { await navigator.clipboard.writeText(txt); copied = true; } catch { /* the box shows the text */ }
  const file = fileName(name);
  const long = txt.length > MESSAGE_MAX;
  const share = shell ? () => shell.shareFile(file, txt) : (() => {
    const f = !inOldApp && phone.matches && shareable(txt, [[file, 'application/json'], [file.replace(/\.json$/, '.txt'), 'text/plain']]);
    return f ? () => navigator.share({ files: [f] }).catch((e) => { if (e.name !== 'AbortError') download(txt, file); }) : null;
  })();
  const save = !share && !inOldApp ? () => download(txt, file) : null;

  return openModal((box, done) => {
    const msg = document.createElement('div');
    msg.className = 'dlg-msg';
    msg.textContent = titles[copied ? 0 : 1];
    box.append(msg);
    let field;
    if (!copied) {
      field = document.createElement('input');
      field.type = 'text'; field.className = 'dlg-field'; field.readOnly = true; field.value = txt;
      box.append(field);
    }
    if (long && (share || save)) {
      const note = document.createElement('div');
      note.className = 'dlg-note';
      note.textContent = 'Для Telegram длинный — отправьте файлом';
      box.append(note);
    }
    const btns = document.createElement('div');
    btns.className = 'dlg-btns dlg-fill'; // a short message: buttons across, not off to one side
    const act = share || save;
    // the file is the way on when the text is too long for a message
    if (act) btns.append(button(long ? 'dlg-ok' : 'dlg-cancel', share ? 'Поделиться' : 'Сохранить в файл', () => { act(); done(true); }));
    const close = button(act && long ? 'dlg-cancel' : 'dlg-ok', 'Закрыть', () => done(true));
    btns.append(close);
    box.append(btns);
    return field || close;
  });
}

// A short text to the clipboard; where the page may not, a box with it to copy by hand → whether it is copied
export async function copyText(txt) {
  try { await navigator.clipboard.writeText(txt); return true; } catch { /* the box shows the text */ }
  await openModal((box, done) => {
    const msg = document.createElement('div'), field = document.createElement('textarea'), btns = document.createElement('div');
    msg.className = 'dlg-msg'; msg.textContent = 'Скопируйте текст:';
    field.className = 'dlg-field'; field.readOnly = true; field.rows = 5; field.value = txt;
    btns.className = 'dlg-btns dlg-fill'; btns.append(button('dlg-ok', 'Закрыть', () => done(true)));
    box.append(msg, field, btns);
    return field;
  });
  return false;
}

// Any other file (a GPX track) straight to where it goes: the app's share sheet,
// a phone browser's share sheet, else a download. → false in an old app, which
// can do neither.
export function shareOrDownload(txt, name, type) {
  if (shell) {
    if (typeof shell.shareFileAs === 'function') shell.shareFileAs(name, txt, type);
    else shell.shareFile(name, txt);
    return true;
  }
  if (inOldApp) return false;
  const f = phone.matches && shareable(txt, [[name, type], [name, 'application/octet-stream']]);
  if (f) navigator.share({ files: [f] }).catch((e) => { if (e.name !== 'AbortError') download(txt, name, type); });
  else download(txt, name, type);
  return true;
}

// → Promise: {text, file} — the text pasted or read from a file (file: its
// name without the extension), or null
export function importPlanBox() {
  let accept;
  return openModal((box, done) => {
    const canPick = !inOldApp;
    box.innerHTML = '<div class="dlg-msg"></div><input type="text" class="dlg-field">' +
      '<div class="dlg-btns"><button type="button" class="dlg-cancel">Отмена</button>' +
      '<button type="button" class="dlg-ok">Импорт</button></div>';
    box.querySelector('.dlg-msg').textContent = canPick
      ? 'Вставьте план (IITC JSON) или выберите файл:' : 'Вставьте план (IITC JSON):';
    const field = box.querySelector('.dlg-field');
    accept = () => done({ text: field.value, file: '' });
    box.querySelector('.dlg-ok').addEventListener('click', accept);
    box.querySelector('.dlg-cancel').addEventListener('click', () => done(null));

    const read = async (f) => {
      if (!f) return;
      if (f.size > FILE_MAX) { field.value = ''; field.placeholder = 'Файл слишком большой'; return; }
      try { done({ text: await f.text(), file: f.name.replace(/\.(json|txt)$/i, '') }); } catch { field.placeholder = 'Не удалось прочитать файл'; }
    };
    if (canPick) {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = '.json,.txt,application/json,text/plain'; input.hidden = true;
      input.addEventListener('change', () => read(input.files[0]));
      const pick = button('dlg-cancel dlg-file', 'Файл…', () => input.click());
      box.querySelector('.dlg-btns').prepend(pick);
      box.append(input);
      // a file dropped on the box (computer)
      box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('drop'); });
      box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drop'); });
      box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('drop'); read(e.dataTransfer.files[0]); });
    }
    return field;
  }, { onEnter: () => accept() });
}
