// «Моё местоположение» в общем блоке навигации карты: метка, курс,
// точность GPS и радиус действия. Кнопка центрирует карту и включает
// слежение; перетаскивание карты или повторное нажатие его выключает.
// Позиция остаётся на странице и никуда не отправляется.
// Долгое нажатие — запись трека (plugins/gps-tracks.js, событие locateHold);
// красная точка на кнопке — идёт запись, оранжевая — пауза.
import L from 'leaflet';
import { createMapPane } from '../map/panes.js';
import { MAP, GAME } from '../config.js';
import { alertBox } from './dialog.js';
import { bus } from '../state/bus.js';
import { getRec } from '../state/gps-tracks.js';
import { checks } from '../plugins/gps-recorder.js';

const ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></svg>';
const COLOR = '#ffb300'; // amber: apart from either faction's colour
const OPTS = { enableHighAccuracy: true, maximumAge: 30000, timeout: 15000 };
const BUTTON_ZOOM = MAP.minPortalZoom; // the button shows the portals around you
const RANGE_ZOOM = MAP.minPortalZoom;  // the action radius: only where portals are
const FOLLOW_PAD = -0.15;              // follow: re-centre once outside the inner 70%
const COMPASS_STALE_MS = 3000;         // no compass reading for this long: use GPS course
const HOLD_MS = 500;                   // a press this long: track recording
const MOVE_MOUSE_PX = 4;
const MOVE_TOUCH_PX = 10;

let lastFix = null;

// the last known device position as [lat, lng], or null (e.g. for the route
// button, to tell a walk from a drive)
export const myPosition = () => lastFix;

export function mountLocate(engine, bar, { centerOnStart = true } = {}) {
  const map = engine.map;
  if (!('geolocation' in navigator)) return;

  createMapPane(map, 'nitcMe', 630, { upright: true });
  createMapPane(map, 'nitcMeGeo', 630);
  const ov = { pane: 'nitcMeGeo', renderer: L.svg({ pane: 'nitcMeGeo' }), interactive: false };
  const acc = L.circle([0, 0], { radius: 0, stroke: false, fillColor: COLOR, fillOpacity: 0.07, ...ov });
  const range = L.circle([0, 0], {
    radius: GAME.actionRadiusM, color: COLOR, weight: 1.5, opacity: 0.85, dashArray: '5 4',
    fillColor: COLOR, fillOpacity: 0.06, ...ov,
  });
  const me = L.marker([0, 0], {
    pane: 'nitcMe', interactive: false, keyboard: false,
    icon: L.divIcon({
      className: 'nitc-me', iconSize: [48, 48], iconAnchor: [24, 24],
      html: '<div class="nitc-me__pulse"></div><div class="nitc-me__rot" hidden><div class="nitc-me__head"></div></div><div class="nitc-me__dot"></div>',
    }),
  });

  let pos = null;              // last fix: [lat, lng]

  // centre on the next fix: 'start' keeps the zoom, 'button' zooms in
  let pending = centerOnStart ? 'start' : null;
  let follow = false;
  let denied = false;          // the page may not have the position
  map.on('dragstart', () => { pending = null; setFollow(false); }); // the user took over
  map.on('zoomend', showRange);

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'nitc-locate';
  btn.setAttribute('aria-pressed', 'false');
  btn.innerHTML = ICON + '<span class="nitc-locate__rec" hidden></span>';
  const dot = btn.querySelector('.nitc-locate__rec');

  // A long press asks about the track recording (the dialogs are the
  // tracking section's). The click its release makes would land on the dialog
  // it opened — a tap on the backdrop closes it — or on the button: that one
  // click is swallowed wherever it lands (window, capture phase: before
  // anyone else sees it).
  let press = null;
  let disarm = null; // ends the swallowing
  const stopHold = () => { if (press) clearTimeout(press.timer); };
  function swallowClick() {
    const swallow = (e) => { e.stopImmediatePropagation(); e.preventDefault(); off(); };
    let late = null;
    const off = () => { clearTimeout(late); removeEventListener('click', swallow, true); disarm = null; };
    addEventListener('click', swallow, true);
    disarm = () => { late = setTimeout(off, 400); }; // no click came after the release
  }
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary || press) return;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, threshold: e.pointerType === 'touch' ? MOVE_TOUCH_PX : MOVE_MOUSE_PX };
    btn.setPointerCapture(e.pointerId);
    press.timer = setTimeout(() => {
      press.held = true;
      swallowClick();
      bus.emit('locateHold');
    }, HOLD_MS);
  });
  btn.addEventListener('pointermove', (e) => {
    if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= press.threshold) stopHold();
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    btn.addEventListener(event, (e) => {
      if (press?.id !== e.pointerId) return;
      stopHold();
      if (press.held) disarm?.();
      press = null;
    });
  }
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  map.once('unload', stopHold);

  btn.addEventListener('click', () => {
    askCompass();
    if (follow) { pending = null; return setFollow(false); }
    setFollow(true);
    if (pos) map.setView(pos, Math.max(map.getZoom(), BUTTON_ZOOM));
    else { pending = 'button'; watch(); }
  });
  bar.append(btn);

  function setFollow(on) {
    follow = on;
    btn.classList.toggle('follow', on);
    btn.setAttribute('aria-pressed', String(on));
    label();
  }

  // the title: following, refused, and whether a track is being recorded
  function label() {
    const r = getRec().state;
    const base = denied ? 'Доступ к геопозиции запрещён'
      : follow ? 'Следую за вами — нажмите, чтобы перестать' : 'Моё местоположение';
    const rec = r === 'rec' ? ' · идёт запись трека' : r === 'paused' ? ' · запись трека на паузе' : '';
    btn.setAttribute('aria-label', btn.title = base + rec);
  }
  function showRec() {
    const r = getRec().state;
    dot.hidden = r === 'off';
    dot.classList.toggle('paused', r === 'paused');
    label();
  }
  bus.on('gpsRecChanged', showRec);
  showRec();

  function showRange() {
    const want = !!pos && map.getZoom() >= RANGE_ZOOM;
    if (want && !map.hasLayer(range)) range.addTo(map);
    else if (!want && map.hasLayer(range)) range.remove();
  }

  function onFix(p) {
    if (denied) { denied = false; label(); }
    pos = lastFix = [p.coords.latitude, p.coords.longitude];
    acc.setLatLng(pos).setRadius(p.coords.accuracy || 0);
    range.setLatLng(pos);
    me.setLatLng(pos);
    if (!map.hasLayer(me)) { acc.addTo(map); me.addTo(map); drawHeading(); }
    showRange();
    btn.classList.add('on');

    // no compass: the GPS course (reported while moving) still points the way
    if (Date.now() - compassAt > COMPASS_STALE_MS) setHeading(p.coords.speed > 0.5 ? p.coords.heading : null);
    if (pending) { map.setView(pos, pending === 'button' ? Math.max(map.getZoom(), BUTTON_ZOOM) : map.getZoom()); pending = null; }
    else if (follow && !map.getBounds().pad(FOLLOW_PAD).contains(pos)) map.panTo(pos);
  }

  function onError(e) {
    const asked = pending === 'button';
    pending = null;
    if (e.code === e.PERMISSION_DENIED) {
      stop();
      setFollow(false);
      btn.classList.remove('on');
      denied = true;
      label();
      if (asked) alertBox('Доступ к геопозиции запрещён. Разрешите его в настройках браузера или приложения.');
    } else if (asked && !pos) {
      alertBox('Не удалось определить местоположение. Попробуйте ещё раз.');
    }
  }

  // ---- heading: compass where there is one, else the GPS course ----------
  let heading = null;          // degrees clockwise from north, or null
  let compassAt = 0;           // when the compass last answered
  function setHeading(h) {
    if (h != null && !Number.isFinite(h)) h = null;
    if (h === heading || (h != null && heading != null && Math.abs(h - heading) < 2)) return;
    heading = h;
    drawHeading();
  }

  // the compass may answer before the first fix puts the marker on the map
  function drawHeading() {
    const rot = me.getElement()?.querySelector('.nitc-me__rot');
    if (!rot) return;
    rot.hidden = heading == null;
    if (heading != null) rot.style.transform = `rotate(${heading + map.getBearing()}deg)`;
  }

  map.on('rotate', drawHeading);
  // the screen's own turn (landscape) adds to where the device points
  const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0;
  function onOrientation(e) {
    let h = null;
    if (e.webkitCompassHeading != null) h = e.webkitCompassHeading;            // iOS
    else if (e.absolute && e.alpha != null) h = 360 - e.alpha;                 // Android, Chrome
    if (h == null) return;
    compassAt = Date.now();
    setHeading((h + screenAngle() + 360) % 360);
  }
  const ORIENT = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  let compassOn = false;
  function compass(on) {
    if (on === compassOn) return;
    compassOn = on;
    if (on) addEventListener(ORIENT, onOrientation);
    else removeEventListener(ORIENT, onOrientation);
  }
  function askCompass() {
    const ask = window.DeviceOrientationEvent?.requestPermission;
    if (typeof ask !== 'function') return;
    ask.call(DeviceOrientationEvent).then((r) => { if (r === 'granted') compass(true); }).catch(() => {});
  }

  let watchId = null;
  function watch() {
    if (watchId == null) watchId = navigator.geolocation.watchPosition(onFix, onError, OPTS);

    // on iOS this listens to nothing until a tap grants the compass
    compass(true);
  }
  function stop() {
    if (watchId != null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    compass(false);
  }

  // no GPS or compass work in a hidden tab
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (pos) watch(); });
  // the app's tracking section may have granted the location meanwhile: ask
  // again — only once it has, or a refusal would bring the dialog back at once
  addEventListener('nitc-track', () => {
    if (!denied || document.hidden || !checks()?.find((c) => c.key === 'fine')?.ok) return;
    denied = false;
    label();
    watch();
  });

  watch();
}
