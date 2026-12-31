// The way into the planning. It is a file of its own (planning.js), for the map to start sooner on a
// slow line; it is fetched as soon as the map has had its first answer. Till then «Планы» in the menu waits
// for it, what the app tells is kept for it, and an open plan comes up by itself when it is there.
//
// The file may be long on its way: of an open plan it is said that it is loading. Or it doesn't come: no connection, or
// the page is older than the last release and the server has other files now. Then the map works without it, and it is
// said when «Планы» is pressed, or at once if a plan was open; what «Повторить» does is ui/late-part.js. The plans
// are safe: they are in the browser, nothing of the planning has touched them.
//
// The styles stay with the map's, in their old order: they are small, and rules of equal weight go by the order.
import './plans.css';
import '../ui/dialog.css';
import './draw-tools.css';
import './plan-dock.css';
import './plan-screen.css';
import './sky.css';
import { bus } from '../state/bus.js';
import { prefs } from '../state/prefs.js';
import { backUnder } from '../ui/back.js';
import { choiceBox } from '../ui/dialog.js';
import { PLANS } from '../ui/icons.js';
import { offerAgain } from '../ui/late-part.js';

const LATEST_MS = 5000; // the map has not answered: it is fetched all the same
const SHOW_MS = 300;    // a shorter wait isn't told of
const TELL_MS = 1500;   // an open plan is missed
const LONG_MS = 30_000; // a slow line would have brought it by then, or it hangs: how much has come isn't known
const NEWS = ['mapData', 'mapFailed', 'commEvents', 'agentLoaded', 'keysChanged', 'modsLearned', 'portalCardBox', 'freeRoom'];

export function mountPlanningDoor(app, engine, menu, { load = () => import('./planning.js'), reload } = {}) {
  const place = document.createComment('planning'), late = bus.keep(NEWS); // place: where it stands in the page
  app.append(place);
  let open = null, isOn = () => false; // «Планы» pressed, once it is there; whether a plan is on screen
  let coming = null, slow = false; // the fetch under way; slow: for LONG_MS
  let broken = false; // it came and did not start
  let asked = false, waiting = null, refused = null; // «Планы» is pressed; waiting, refused: close the window of the wait, of the failure
  let note = null;   // the line about an open plan

  function mount({ mountPlanning }) {
    const last = app.lastChild;
    let item;
    // under the layers that have opened meanwhile, and in the page where it always stood
    late(() => backUnder(() => mountPlanning(app, engine, { add: (it) => { item = it; } })));
    while (last.nextSibling) place.before(last.nextSibling);
    open = item.onClick; if (item.isOn) isOn = item.isOn;
    refused?.(); // it was said that it hasn't come
  }
  function bring() {
    if (open || broken) return Promise.resolve();
    if (coming) return coming;
    const told = setTimeout(tell, TELL_MS), long = setTimeout(() => { slow = true; if (asked || prefs.draw) { waiting?.('long'); refuse(); } }, LONG_MS);
    return coming = load().then((part) => {
      try { mount(part); } catch (error) { broken = true; throw error; }
    }).catch((error) => { console.error(error); }).finally(() => { coming = null; slow = false; clearTimeout(told); clearTimeout(long); note?.remove(); note = null; });
  }
  function tell() {
    if (!prefs.draw) return;
    note = document.createElement('div');
    note.className = 'plan-note'; note.setAttribute('role', 'status'); note.textContent = 'План загружается…';
    place.before(note);
  }

  async function enter() {
    if (open) { open(); return; }
    if (slow) { refuse(); return; }
    if (asked) return;
    asked = true;
    const timer = setTimeout(() => {
      choiceBox({ title: 'Планы', text: 'Загружаю… На медленной связи это займёт до полминуты.', build(body, done) { waiting = done; }, buttons: [{ label: 'Отмена', value: 'stop' }] })
        .then((answer) => { waiting = null; if (answer !== 'there' && answer !== 'long') asked = false; });
    }, SHOW_MS);
    await bring();
    clearTimeout(timer);
    waiting?.('there');
    if (!asked) return; // the player has not waited
    asked = false;
    // a plan left open has come up by itself: the press was for it to come, not to go
    if (!open) refuse(); else if (!isOn()) open();
  }
  async function refuse() {
    if (refused) return;
    refused = () => {};
    await offerAgain({ title: broken ? 'Планы не открылись' : slow ? 'Планы ещё не загрузились' : 'Планы не загрузились',
      text: (slow ? 'Связь медленная или пропала. Можно подождать: если загрузка дойдёт до конца, планы появятся сами. ' : 'Проверьте интернет. ') +
        '«Повторить» обновит страницу, если сервер отвечает. Сами планы целы, они хранятся в браузере.',
      load, needed: () => !open, hold(close) { refused = close; }, ...(reload && { reload }) });
    refused = null;
    if (!open) asked = false; // the wait is given up
  }

  menu.add({ icon: PLANS, label: 'Планы', isOn: () => isOn(), onClick: enter });

  // by itself, once
  let begun = false;
  async function begin() {
    if (begun) return;
    begun = true; clearTimeout(timer);
    await bring();
    if (open) return;
    // the connection is back: some browsers do fetch it anew, the others need the page loaded, and that is the player's to say
    let reminded = false;
    addEventListener('online', async () => { await bring(); if (!open && prefs.draw && !reminded) { reminded = true; refuse(); } });
    if (prefs.draw && !asked) refuse();
  }
  const timer = setTimeout(begin, LATEST_MS);
  bus.on('mapData', begin); bus.on('mapFailed', begin);
  // the player waits for it: the old copy of the plans is to go
  bus.on('freeRoom', async () => { if (!open) { await bring(); if (!open) refuse(); } });
}
