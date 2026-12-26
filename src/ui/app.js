// The map view: full-screen Leaflet with floating overlays, laid out the way
// IITC players expect: map tools on the left, information on the right.
//   top-left    : identity plate — "☰ NITC" menu (plugins, account) + email;
//                 always on top. Beside it the plate of the open plan, under it
//                 the plan's tools or panel (plugins/plan-dock.js)
//   bottom-left : COMM (activity log of the visible area); expanded, it covers
//                 the plan's panels
//   top-centre  : world MU balance; under it, the agent the tracker focuses
//   top-right   : layers button; the portal card docks in the corner and the
//                 button moves to its left while the card is open
//   bottom-right: my location, zoom, map status (what is shown, load state), attribution
import { createMap } from '../map/engine.js';
import { logout } from '../api/auth.js';
import { session } from '../state/session.js';
import { bus } from '../state/bus.js';
import { prefs } from '../state/prefs.js';
import { mountLayers } from './layers.js';
import { mountPortalCard } from './portal-card.js';
import { mountFieldStack } from './field-stack.js';
import { mountFavorites } from '../plugins/favorites.js';
import { mountGpsTracks } from '../plugins/gps-tracks.js';
import { mountPlanningDoor } from '../plugins/planning-door.js';
import { mountInventory } from '../plugins/inventory.js';
import { mountTracker } from '../plugins/tracker.js';
import { keys } from '../state/keys.js';
import { me as meState } from '../state/me.js';
import { createMapStatus } from './map-status.js';
import { mountComm } from './comm.js';
import { mountNavigation } from './rotation.js';
import { createPin } from './pin.js';
import { openDeepLink, ownHash } from './deep-link.js';
import { viewBefore } from './late-part.js';
import { passLink } from './back.js';
import { mountScore } from './score.js';
import { mountAgentCard } from './agent-card.js';
import { mountNewYear, HAT, garland } from './new-year.js';
import { mountXmSignal } from './xm-signal.js';
import { fcol } from '../map/render.js';
import { createMenu } from './menu.js';
import { mountNoRoom } from './no-room.js';
import { confirmBox } from './dialog.js';
import { esc } from './esc.js';
import { APK_URL, inAndroidApp, version, releaseUrl, appUpdate } from './android.js';

const LOGOUT_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>';
const PHONE_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2"/><line x1="11" y1="18" x2="13" y2="18"/></svg>';

// Leaving the map (logout, or a 401 from a revoked token) reloads the page:
// every overlay, listener and cache goes with it, and boot shows the login.
const leave = () => location.reload();

export function showApp(root) {
  root.innerHTML = `
    <div class="app">
      <div class="map" id="map"></div>
      <div class="who">
        <span class="who__me" title="${esc(session.email)}">${esc(session.email) || 'agent'}</span>
      </div>
    </div>`;

  const app = root.querySelector('.app');
  const mapEl = root.querySelector('#map');
  const status = createMapStatus();
  const firstVisit = !prefs.view; // no saved map position yet (read before the map saves one)

  const engine = createMap(mapEl, {
    onStatus: status.update,
    onUnauthorized: leave,
    onPortalClick: (p) => bus.emit('portalClick', p),
  });

  // the card and the layers button share the top-right corner: keep the card
  // above the bottom-right stack (location, zoom, status)
  const br = mapEl.querySelector('.leaflet-bottom.leaflet-right');
  new ResizeObserver(() => document.documentElement.style.setProperty('--br-h', br.offsetHeight + 'px')).observe(br);

  // menu items follow mount order: plugins, then the account section
  const menu = createMenu(root.querySelector('.who'));
  root.querySelector('.who__brand').insertAdjacentHTML('afterbegin', `<span class="ny-only ny-brand-hat">${HAT}</span>`);
  root.querySelector('.who').insertAdjacentHTML('beforeend', garland());
  mountLayers(app, engine);
  mountPlanningDoor(app, engine, menu); // «Планы»: the planning itself comes when the map is up
  mountFavorites(menu, engine);
  mountGpsTracks(menu, engine); // before the field stack: a tap on a track is its
  mountInventory(menu, engine);
  mountPortalCard(engine);
  mountFieldStack(engine); // a tap on a field: its matryoshka
  mountTracker(app, engine); // before COMM: it lives on COMM's events
  mountComm(app, engine, menu);
  mountScore(app, menu, () => engine.map.getCenter());
  mountAgentCard();
  const xm = mountXmSignal(app);
  mountNewYear(app, engine, menu, xm); // winter decoration is seasonal
  if (import.meta.env.DEV && window.nySleigh) {
    const devPreview = new URLSearchParams(location.search);
    if (devPreview.has('xm-preview')) {
      menu.add({ label: 'XM: запустить сани', onClick: window.nySleigh });
      menu.add({ label: 'XM: сбросить хаки саней', onClick: () => localStorage.removeItem('nitc.sleighHacks') });
    }
    if (devPreview.has('xm-autoplay')) {
      const onceVisible = () => {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', onceVisible);
        setTimeout(() => { if (!document.hidden && document.contains(app)) window.nySleigh?.(); }, 650);
      };
      document.addEventListener('visibilitychange', onceVisible);
      onceVisible();
    }
  }
  keys.start(); // own key set: card line, key highlight/filter, inventory
  showMe(root.querySelector('.who__me'));

  menu.sep();
  if (!inAndroidApp) menu.add({ icon: PHONE_ICON, label: 'Приложение для Android', href: APK_URL });
  if (appUpdate) menu.add({ icon: PHONE_ICON, label: 'Есть обновление', href: APK_URL });
  menu.add({
    icon: LOGOUT_ICON, label: 'Выйти',
    onClick: async () => {
      if (!(await confirmBox(`Выйти из аккаунта${session.email ? ' ' + session.email : ''}?`, 'Выйти'))) return;
      await logout();
      leave();
    },
  });
  // The release, the same in a browser and in the app: the app's own version
  // stays hidden, an out-of-date app gets the item above. Links to its notes.
  if (version) menu.note(`NITC ${version}`, releaseUrl(version));

  engine.load(); // initial viewport
  // Start view: a deep link; else the last viewed position (restored by the
  // engine); else, on a first visit, the device location — and if that is
  // unavailable or refused, the default centre from config.
  const pin = createPin(engine.map, engine.getData);
  const before = viewBefore(); // the page loaded itself anew: the map stays where it was
  const linked = openDeepLink(engine, pin, { still: !!before }) || !!before;
  if (before) engine.map.setView(before.center, before.zoom, { animate: false });
  bus.on('markCenter', pin.mark);
  mountNavigation(engine, { centerOnStart: firstVisit && !linked }, status);
  // a link pasted into the open tab changes only the hash: no reload. Back to
  // an address we wrote ourselves is not a new link: the pin and the card put
  // their parts of it back in step.
  addEventListener('hashchange', () => {
    if (ownHash(location.hash)) { pin.sync(); bus.emit('syncAddress'); }
    else { passLink(); openDeepLink(engine, pin); }
  });
  mountNoRoom();
  offerUpdate();
  watchLegal();
  return engine;
}

// A newer app shell: say so once per change to the app, a moment after the
// map starts; the menu keeps its update item while the app is out of date. Without
// storage we can't remember the answer, so we stay quiet rather than nag.
const OFFERED = 'nitc.apkOffered';
function offerUpdate() {
  if (!appUpdate) return;
  try {
    if (localStorage.getItem(OFFERED) === appUpdate) return;
    localStorage.setItem(OFFERED, appUpdate);
  } catch { return; }
  setTimeout(async () => {
    const msg = 'Вышло обновление приложения NITC. Скачайте его и установите поверх старого.';
    if (await confirmBox(msg, 'Скачать', 'Позже')) location.assign(APK_URL);
  }, 3000);
}

// The server refuses every request until the account accepts the game's
// terms, and that is done in the game app, not here. Explain it once per page
// (every failing request repeats the error); "Повторить" reloads the map.
function watchLegal() {
  let shown = false;
  bus.on('legalRequired', async () => {
    if (shown) return;
    shown = true;
    const msg = 'Карта не загружается: аккаунт не принял обязательные условия Netgress.\n\n' +
      `Обновите игру Netgress до последней версии, войдите в неё аккаунтом ${session.email || 'этой карты'} ` +
      'и примите условия использования. Потом нажмите «Повторить».\n\n' +
      'Обновлять NITC не нужно.';
    if (await confirmBox(msg, 'Повторить', 'Закрыть')) location.reload();
  });
}

// The plate shows the agent — nickname in faction colour and level — once
// /me answers; until then (or if it fails) the login email stays.
function showMe(el) {
  bus.on('agentLoaded', () => paintMe(el, meState.agent));
  meState.load().catch(() => {});
}
function paintMe(el, me) {
  if (!me.nick || el.classList.contains('who__me--link')) return;
  el.innerHTML = `<b style="color:${fcol(me.faction)}">${esc(me.nick)}</b> <span class="who__lvl">L${me.level}</span>`;
  // the plate's own name opens the agent's own card
  el.classList.add('who__me--link');
  el.addEventListener('click', () => bus.emit('openAgent', { id: me.id, nick: me.nick }));
  el.title = [
    session.email,
    `AP: ${me.ap.toLocaleString('ru-RU')}`,
    me.next ? `до L${me.next.level}: ${me.next.remaining.toLocaleString('ru-RU')} AP` : '',
  ].filter(Boolean).join('\n');
}
