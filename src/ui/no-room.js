// The browser has no room left: what has not been saved is said, once. The copy of the plans
// of NITC 1.7.7 (state/plan-store.js) may be what takes it: then the way out is to free that,
// and the catalog does it ('freeRoom', plugins/plan-catalog.js).
import { bus } from '../state/bus.js';
import { choiceBox } from './dialog.js';

function hasOldPlans() {
  try { return Array.isArray(JSON.parse(localStorage.getItem('nitc.plans'))?.plans); } catch { return false; }
}

// what: what has not been kept; buttons: more ways out → the value of the one pressed, or null
export async function noRoom(what, buttons = []) {
  const old = hasOldPlans();
  const answer = await choiceBox({
    title: 'Мало места',
    text: `${what} ` + (old ? 'Часть места занимает копия ваших планов из прежней версии NITC. Сохраните её в файл, и место можно будет освободить.' : 'Удалите ненужные планы и треки.'),
    buttons: [...(old ? [{ label: 'Освободить место', value: 'free', primary: true }] : []), ...buttons, { label: 'Закрыть', value: null }],
  });
  if (answer === 'free') bus.emit('freeRoom');
  return answer;
}

const LOST = {
  favorites: 'Избранное не сохранено: в браузере нет места. Изменения останутся, пока открыта страница.',
  prefs: 'Настройки карты не сохраняются: в браузере нет места.',
};
// The settings are written at every move of the map: said once in a page, and only if nothing
// has been said of the room yet
export function mountNoRoom() {
  let told = false;
  bus.on('planSaveFailed', () => { told = true; });
  bus.on('saveFailed', (what) => {
    if (what === 'prefs' && told) return;
    told = true;
    noRoom(LOST[what]);
  });
}
