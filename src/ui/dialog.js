// In-app dialogs and list modals. Our own instead of the browser's
// confirm/prompt/alert: those block the page and look nothing like the UI.
import './dialog.css';
import { backOpen, backClosed } from './back.js';

// The modal's frame: backdrop, Escape, Back and a click outside close it with
// null. build(box, done) fills the box and returns what to focus (a field
// comes selected); done(v) closes with v. onEnter: Enter (with nothing else
// seeing it) calls it.
// → Promise of v.
export function openModal(build, { onEnter } = {}) {
  return new Promise((resolve) => {
    const al = document.createElement('div');
    al.className = 'dlg';
    const box = document.createElement('div');
    box.className = 'dlg-box';
    al.append(box);

    const cancelIt = () => done(null);
    const done = (v) => {
      al.remove(); document.removeEventListener('keydown', onKey, true); backClosed(cancelIt); resolve(v);
    };
    // capture phase: Escape closes this dialog, not the modal underneath
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); done(null); }
      // no default: the box that follows (an error) must not take this Enter as its OK
      else if (e.key === 'Enter' && onEnter) { e.stopPropagation(); e.preventDefault(); onEnter(); }
    }
    document.addEventListener('keydown', onKey, true);
    al.addEventListener('click', (e) => { if (e.target === al) done(null); });
    const focus = build(box, done);
    document.body.append(al);
    backOpen(cancelIt);
    focus?.focus(); focus?.select?.();
  });
}

// → Promise: the field's text (prompt), true (confirm/alert OK), null (cancel).
function openDialog({ message, okLabel = 'OK', cancel = true, cancelLabel = 'Отмена', initial = null }) {
  let accept;
  return openModal((box, done) => {
    box.innerHTML = '<div class="dlg-msg"></div>' +
      (initial == null ? '' : '<input type="text" class="dlg-field">') +
      '<div class="dlg-btns">' +
      (cancel ? '<button type="button" class="dlg-cancel"></button>' : '') +
      '<button type="button" class="dlg-ok"></button></div>';
    box.querySelector('.dlg-msg').textContent = message;
    const ok = box.querySelector('.dlg-ok');
    ok.textContent = okLabel;
    if (cancel) box.querySelector('.dlg-cancel').textContent = cancelLabel;
    const field = box.querySelector('.dlg-field');
    if (field) field.value = initial;
    accept = () => done(field ? field.value : true);
    ok.addEventListener('click', accept);
    box.querySelector('.dlg-cancel')?.addEventListener('click', () => done(null));
    return field || ok;
  }, { onEnter: initial == null ? null : () => accept() });
}

export const confirmBox = (message, okLabel, cancelLabel) => openDialog({ message, okLabel, cancelLabel }).then(Boolean);
export const promptBox = (message, initial, okLabel) => openDialog({ message, okLabel, initial: initial ?? '' });
export const alertBox = (message) => openDialog({ message, cancel: false });

// A dialog with a title, more than a line of text or more than two answers.
// text: a paragraph; list: rows under it; note: a muted line at the end;
// build(body, done): adds its own to the body and returns what to focus.
// buttons: [{label, value, primary?}]; a value may be a function: its result
// closes the dialog, unless undefined.
// → Promise: the pressed button's value, or null.
export function choiceBox({ title, text, list = [], note, build, buttons = [] }) {
  return openModal((box, done) => {
    box.classList.add('dlg-choice');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    box.innerHTML = '<div class="ui-head"><b class="ui-title"></b>' +
      '<button type="button" class="ui-icon" aria-label="Закрыть">×</button></div><div class="dlg-body"></div>';
    box.querySelector('.ui-title').textContent = title;
    box.querySelector('.ui-icon').addEventListener('click', () => done(null));
    const body = box.querySelector('.dlg-body');
    const add = (into, tag, cls, content) => {
      const el = document.createElement(tag);
      el.className = cls; el.textContent = content;
      into.append(el);
      return el;
    };
    if (text) add(body, 'p', 'dlg-text', text);
    if (list.length) {
      const ul = add(body, 'ul', 'dlg-list', '');
      for (const row of list) add(ul, 'li', '', row);
    }
    let focus = build?.(body, done);
    if (note) add(body, 'p', 'dlg-text dlg-muted', note);
    if (buttons.length) {
      const row = add(box, 'div', 'dlg-row', '');
      for (const { label, value, primary } of buttons) {
        const b = add(row, 'button', 'ui-btn' + (primary ? ' primary' : ''), label);
        b.type = 'button';
        b.addEventListener('click', () => {
          const v = typeof value === 'function' ? value() : value;
          if (v !== undefined) done(v);
        });
        if (primary) focus ||= b;
      }
    }
    return focus;
  });
}

// Centered modal with a title and a scrolling list body (favorites, plans,
// agent card). cls: an extra class on the box (e.g. a wider layout).
export function createListModal(title, cls = '') {
  const modal = document.createElement('div');
  modal.className = 'lm'; modal.hidden = true;
  modal.innerHTML = '<div class="lm-box" role="dialog">' +
    '<div class="lm-head"><span class="lm-h"></span>' +
    '<button type="button" class="lm-close" title="Закрыть">&times;</button></div>' +
    '<div class="lm-list"></div></div>';
  modal.querySelector('.lm-h').textContent = title;
  modal.querySelector('.lm-box').setAttribute('aria-label', title);
  if (cls) modal.querySelector('.lm-box').classList.add(cls);
  document.body.append(modal);

  const close = () => {
    if (modal.hidden) return;
    api.onClose?.();
    modal.hidden = true; backClosed(close);
  };
  modal.querySelector('.lm-close').addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
  const api = {
    el: modal,
    onClose: null, // called before it goes
    list: modal.querySelector('.lm-list'),
    open() { modal.hidden = false; backOpen(close); },
    close,
    get isOpen() { return !modal.hidden; },
    setTitle(text) { modal.querySelector('.lm-h').textContent = text; },
  };
  return api;
}
