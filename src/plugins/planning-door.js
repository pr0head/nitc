// The way into the planning. It is a file of its own (planning.js), for the map to start sooner on a
// slow line; it is fetched as soon as the map has had its first answer. Till then «Планы» in the menu waits
// for it, what the app tells is kept for it, and an open plan comes up by itself when it is there.
//
// The file may not come: no connection, or the page is older than the last release and the server
// has other files now. Then the map works without it, and it is said when «Планы» is pressed, or at once if a
// plan was open. The plans are safe: they are in the browser, nothing of the planning has touched them.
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

const LATEST_MS = 5000; // the map has not answered: it is fetched all the same
const SHOW_MS = 300;    // a shorter wait isn't told of
const NEWS = ['mapData', 'mapFailed', 'commEvents', 'agentLoaded', 'keysChanged', 'modsLearned', 'portalCardBox', 'freeRoom'];

export function mountPlanningDoor(app, engine, menu, { load = () => import('./planning.js'), reload = () => location.reload() } = {}) {
  const place = document.createComment('planning'), late = bus.keep(NEWS); // place: where it stands in the page
  app.append(place);
  let open = null;   // opens «Планы», once it is there
  let coming = null; // the fetch under way
  let broken = false; // it came and did not start: there is nothing to fetch again
  let asked = false, waiting = null, refused = null; // «Планы» is pressed; waiting, refused: close the window of the wait, of the failure

  function mount({ mountPlanning }) {
    const last = app.lastChild;
    let press;
    // under the layers that have opened meanwhile, and in the page where it always stood
    late(() => backUnder(() => mountPlanning(app, engine, { add: (item) => { press = item.onClick; } })));
    while (last.nextSibling) place.before(last.nextSibling);
    open = press;
    refused?.(null); // it was said that it hasn't come: the connection is back
  }
  function bring() {
    if (open || broken) return Promise.resolve();
    return coming ??= load().then((part) => {
      try { mount(part); } catch (error) { broken = true; throw error; }
    }).catch((error) => { console.error(error); }).finally(() => { coming = null; });
  }

  async function enter() {
    if (open) { open(); return; }
    if (asked) return;
    asked = true;
    const timer = setTimeout(() => {
      choiceBox({ title: 'Планы', text: 'Загружаю…', build(body, done) { waiting = done; }, buttons: [{ label: 'Отмена', value: 'stop' }] })
        .then((answer) => { waiting = null; if (answer !== 'there') asked = false; });
    }, SHOW_MS);
    await bring();
    clearTimeout(timer);
    waiting?.('there');
    if (!asked) return; // the player has not waited
    asked = false;
    if (open) open(); else refuse();
  }
  async function refuse() {
    if (refused) return;
    const answer = await choiceBox({ title: 'Планы не загрузились',
      text: broken ? 'Обновите страницу. Сами планы целы, они хранятся в браузере.' : 'Проверьте интернет и обновите страницу. Сами планы целы, они хранятся в браузере.',
      build(body, done) { refused = done; },
      buttons: [{ label: 'Обновить страницу', value: 'reload', primary: true }, ...(broken ? [] : [{ label: 'Повторить', value: 'again' }]), { label: 'Закрыть', value: null }] });
    refused = null;
    if (answer === 'reload') reload(); else if (answer === 'again') enter();
  }

  menu.add({ icon: PLANS, label: 'Планы', onClick: enter });

  // by itself, once
  let begun = false;
  async function begin() {
    if (begun) return;
    begun = true; clearTimeout(timer);
    await bring();
    if (open) return;
    addEventListener('online', () => bring());
    if (prefs.draw && !asked) refuse();
  }
  const timer = setTimeout(begin, LATEST_MS);
  bus.on('mapData', begin); bus.on('mapFailed', begin);
  // the player waits for it: the old copy of the plans is to go
  bus.on('freeRoom', async () => { if (!open) { await bring(); if (!open) refuse(); } });
}
