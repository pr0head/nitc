// A part of the app that is a file of its own (planning.js, plan-params.js) and has not come. Most browsers
// remember that import() has failed until the page is loaded anew, so «Повторить» is a reload; and
// a reload without a connection would take the working map away. So the server is asked first: for that file, read
// whole, for the new page to have it at hand; if it is gone after a release, for the page. No answer:
// the page stays and it is said. What the reload would lose stops it, and only a press ever begins it.
import { bus } from '../state/bus.js';
import { favorites } from '../state/favorites.js';
import { getRec } from '../state/gps-tracks.js';
import { prefs } from '../state/prefs.js';
import { session } from '../state/session.js';
import { readTab, writeTab } from '../state/watch-memory.js';
import { afterBack } from './back.js';
import { choiceBox, confirmBox } from './dialog.js';

const VIEW = 'nitc.again', SILENT_MS = 15_000;
const HERE = import.meta.url;

// the address of the file () => import('./x.js') loads, as the build has written it there; null: not known
export const fileOf = (load) => { const [, to] = /import\(\s*["'`]([^"'`]+\.js[^"'`]*)["'`]/.exec(String(load)) ?? []; return to ? new URL(to, HERE).href : null; };

// → {text} of a good answer, {gone: true} or {}: none came. The answer may be slow, but not silent
async function ask(url, signal) {
  const stop = new AbortController(), end = () => stop.abort();
  let timer = setTimeout(end, SILENT_MS);
  signal.addEventListener('abort', end);
  try {
    const res = await fetch(url, { cache: 'reload', signal: stop.signal });
    if (!res.ok) return { gone: res.status === 404 || res.status === 410 };
    const reader = res.body.getReader(), text = new TextDecoder();
    for (let all = ''; ;) {
      const { done, value } = await reader.read();
      if (done) return { text: all };
      clearTimeout(timer); timer = setTimeout(end, SILENT_MS);
      all += text.decode(value, { stream: true });
    }
  } catch { return {}; } finally { clearTimeout(timer); signal.removeEventListener('abort', end); }
}
// whether a reload would bring it
export async function there(load, signal) {
  const file = fileOf(load);
  if (file) {
    const { text, gone } = await ask(file, signal);
    if (text != null) return !/^\s*</.test(text); // a page in place of the file: a network that wants a sign-in
    if (!gone) return false;
  }
  // of the same release as this one: the new page would lack the file as well
  const { text } = await ask(location.pathname + location.search, signal);
  return !!text && text.includes('__nitcBooted') && !(file && text.includes(new URL(HERE).pathname.split('/').pop()));
}

// what is only in this page and would be gone; '' if nothing
function lost() {
  let kept = false;
  try { kept = localStorage.getItem('nitc.token') === session.token; } catch { /* blocked */ }
  if (!kept) return 'Браузер не сохранил вход: после обновления страницы придётся войти заново. Если это не страшно, обновите её сами.';
  if (favorites.unsaved) return 'Избранное не сохранено: в браузере нет места, и после обновления страницы изменения пропадут. Удалите ненужные планы или треки.';
  return '';
}

// The window about the part. text; load: as it is imported; needed(): it has not come by itself meanwhile; loses(): what else
// would be gone, as text; hold(close): the window on screen, close() takes it away
export async function offerAgain({ title, text, load, needed = () => true, loses = () => '', hold = () => {}, reload = () => location.reload() }) {
  for (let say = text; needed();) {
    const again = await choiceBox({ title, text: say, build(body, done) { hold(() => done(null)); },
      buttons: [{ label: 'Повторить', value: true, primary: true }, { label: 'Закрыть', value: null }] });
    if (!again) return;
    const stay = lost() || loses();
    if (stay) { say = stay; continue; }
    const asking = new AbortController();
    let close;
    const left = choiceBox({ title, text: 'Проверяю связь…', build(body, done) { close = done; hold(() => done(null)); }, buttons: [{ label: 'Отмена', value: null }] })
      .then((answer) => { if (!answer) asking.abort(); });
    const ready = await there(load, asking.signal);
    close(true);
    await left;
    if (asking.signal.aborted || !needed()) return;
    if (!ready) { say = 'Сервер не отвечает или не отдаёт нужный файл. Страница осталась как есть. Проверьте интернет и повторите.'; continue; }
    if (getRec().state !== 'off' && !await confirmBox('Идёт запись трека. Приложение продолжит её, пока страница обновляется. Обновить страницу?', 'Обновить')) return;
    // with no room: they can be set again, and without this part there may be no way to make room
    if (prefs.unsaved) prefs.save();
    if (prefs.unsaved && !await confirmBox('Последние настройки карты не сохранены: в браузере нет места. После обновления страницы вернутся прежние слои, фильтры и другие настройки. Всё равно обновить?', 'Обновить')) return;
    if (!needed() || lost() || loses()) continue;
    // the map as it is: an address with a portal or a point would take it there
    writeTab(VIEW, prefs.view);
    afterBack(reload);
    return;
  }
}

// at the start of the page: where the map was before such a reload, once
export function viewBefore() {
  const view = readTab(VIEW);
  writeTab(VIEW, null);
  return Array.isArray(view?.center) && [...view.center, view.zoom].every(Number.isFinite) ? view : null;
}
