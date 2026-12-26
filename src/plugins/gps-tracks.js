// Tracking: menu item → modal with the track recording (Android app) and the
// stored tracks, and the tracks drawn on the map.
//   - recording: its state, the conditions it needs (each with its own button
//     that asks Android), start/stop. Outside the app the section says where
//     recording is; an app without it is offered the update
//   - "Импорт GPX": a track, route or waypoints from a file, view only
//   - the list (newest first): colour, name, date · length · time; the eye,
//     rename, export GPX, delete. A tap on a row shows the whole track
// Several tracks show at once, each in its colour; a tap on a line names it
// (name, length, date). Start: a hollow circle, end: a filled one. The
// recording in progress is drawn thicker as it grows.
// A long press on "my location" (ui/locate.js → 'locateHold') starts or stops
// the recording, after a confirmation.
import L from 'leaflet';
import './gps-tracks.css';
import { createMapPane } from '../map/panes.js';
import { bus } from '../state/bus.js';
import { gpsTracks, getRec, TRACK_COLORS } from '../state/gps-tracks.js';
import { toGpx, parseGpx, thinTrack, fmtDistance, fmtDuration, gpxFileName } from './gpx.js';
import * as recorder from './gps-recorder.js';
import { shareOrDownload } from './draw-share.js';
import { createListModal, confirmBox, promptBox, alertBox, openModal } from '../ui/dialog.js';
import { noRoom } from '../ui/no-room.js';
import { esc } from '../ui/esc.js';
import { TRASH, PENCIL } from '../ui/icons.js';
import { APK_URL, inAndroidApp, androidBrowser } from '../ui/android.js';

const PANE = 'nitcGps';
const HIT_PX = 12;           // a tap this close to a line or a waypoint names it
const FILE_MAX = 20 * 1024 * 1024;
const MAX_POINTS = 50000;    // an import with more is thinned
const GPX_TYPE = 'application/gpx+xml';

const svg = (body, size = 15) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICON = svg('<circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="5" r="2.5"/><path d="M8.5 19H17a3.5 3.5 0 0 0 0-7H7a3.5 3.5 0 0 1 0-7h8.5"/>', 16);
const EYE = svg('<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>');
const EYE_OFF = svg('<path d="M17.94 17.94A10.1 10.1 0 0 1 12 19c-7 0-11-7-11-7a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 7 11 7a18.6 18.6 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/>');
const SHARE = svg('<path d="M12 3v12"/><polyline points="7 8 12 3 17 8"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>');
const OK = svg('<polyline points="20 6 9 17 4 12"/>', 14);
const NO = svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>', 14);

const COLOR_RE = /^#[0-9a-f]{6}$/i;
const colorOf = (t) => (COLOR_RE.test(t?.color || '') ? t.color : TRACK_COLORS[0]);
const fmtDate = (ms) => new Date(ms).toLocaleDateString('ru-RU');
const STATE_TEXT = { rec: 'Идёт запись', paused: 'Пауза' };
const PAUSE_REASON = { gps_off: 'GPS выключен' };

export function mountGpsTracks(menu, engine) {
  const { map } = engine;
  const modal = createListModal('Трекинг', 'gps-box');
  menu.add({ icon: ICON, label: 'Трекинг', onClick: open });

  function open() { render(); modal.open(); }

  // ---- the section ----------------------------------------------------------

  function render() {
    const canPick = !(inAndroidApp && !window.NitcShell); // an old app has no file picker
    modal.list.innerHTML = '<div class="gps-rec"></div>' +
      (canPick ? '<div class="gps-imp"><button type="button" class="ui-btn" data-act="import">Импорт GPX</button>' +
        '<input type="file" class="gps-file" hidden accept=".gpx,application/gpx+xml,application/xml,text/xml,application/octet-stream"></div>' : '') +
      '<div class="gps-list"></div>';
    renderRec();
    renderList();
  }

  const liveText = (r) => {
    const parts = [STATE_TEXT[r.state] + (r.state === 'paused' && PAUSE_REASON[r.reason] ? ': ' + PAUSE_REASON[r.reason] : '')];
    parts.push(fmtDistance(r.distanceM));
    if (r.startedAt) parts.push(fmtDuration(Date.now() - r.startedAt));
    return parts.join(' · ');
  };

  function renderRec() {
    const box = modal.list.querySelector('.gps-rec');
    if (!box) return;
    const r = getRec();
    const sup = recorder.support();
    let html = '';
    if (sup === 'browser') {
      html = '<div class="gps-note">Запись трека доступна в приложении NITC для Android. Здесь можно импортировать, ' +
        'смотреть и экспортировать треки.</div>' +
        (androidBrowser ? `<div class="gps-btns"><a class="ui-btn" href="${esc(APK_URL)}" target="_blank" rel="noopener">Скачать приложение</a></div>` : '');
    } else if (sup === 'old-app') {
      html = '<div class="gps-note">Для записи трека обновите приложение NITC.</div>' +
        `<div class="gps-btns"><a class="ui-btn" href="${esc(APK_URL)}" target="_blank" rel="noopener">Обновить приложение</a></div>`;
    } else if (r.state !== 'off') {
      html = `<div class="gps-status"><span class="gps-dot ${r.state}"></span><span class="gps-live">${esc(liveText(r))}</span></div>` +
        '<div class="gps-btns"><button type="button" class="ui-btn primary" data-act="stop">Остановить запись</button></div>' +
        '<div class="gps-note">Запись также выключается долгим нажатием на кнопку местоположения.</div>';
    } else {
      const list = recorder.checks();
      const ready = list.every((c) => c.ok);
      const waiting = recorder.pending();
      html = '<div class="gps-status"><span class="gps-dot"></span><span>Нет записи</span></div>' +
        '<ul class="gps-checks">' + list.map((c) =>
          `<li class="gps-check ${c.ok ? 'ok' : 'bad'}"><span class="gps-ci">${c.ok ? OK : NO}</span>` +
          `<span class="gps-cl">${esc(c.label)}${c.hint ? `<span class="gps-ch">${esc(c.hint)}</span>` : ''}</span>` +
          (c.ok ? '' : `<button type="button" class="ui-btn" data-act="fix" data-k="${esc(c.key)}">${esc(c.fixLabel)}</button>`) +
          '</li>').join('') + '</ul>' +
        (waiting ? '<div class="gps-warn">Есть несохранённая запись трека.</div>' : '') +
        '<div class="gps-btns">' +
        (waiting ? '<button type="button" class="ui-btn" data-act="drop-pending">Удалить запись</button>' +
          '<button type="button" class="ui-btn" data-act="save-pending">Сохранить запись</button>' : '') +
        `<button type="button" class="ui-btn primary" data-act="start"${ready ? '' : ' disabled'}>Начать запись</button></div>` +
        '<div class="gps-note">Запись также включается и выключается долгим нажатием на кнопку местоположения. ' +
        'Во время записи NITC показывает уведомление; GPS работает и с выключенным экраном.</div>' +
        '<div class="gps-note">На некоторых телефонах (Xiaomi, Huawei, Honor и других) разрешите NITC ещё и ' +
        'автозапуск или работу в фоне в настройках батареи телефона.</div>';
    }
    box.innerHTML = html;
  }

  function renderList() {
    const box = modal.list.querySelector('.gps-list');
    if (!box) return;
    const r = getRec();
    const rows = [];
    if (r.state !== 'off') {
      rows.push('<div class="lm-item gps-item gps-now">' +
        `<span class="gps-sw"><span style="background:${esc(liveColor())}"></span></span>` +
        `<button type="button" class="lm-row" data-act="fit" data-id="live"><span class="lm-name">${esc(recorder.recName(r.startedAt || Date.now()))}</span>` +
        `<span class="lm-meta gps-live">${esc(liveText(r))}</span></button></div>`);
    }
    for (const t of gpsTracks.list()) {
      const meta = [fmtDate(t.created), fmtDistance(t.lenM)];
      if (t.source === 'gpx') meta.push('GPX');
      else if (t.durMs != null) meta.push(fmtDuration(t.durMs));
      const id = esc(t.id);
      rows.push('<div class="lm-item gps-item">' +
        `<button type="button" class="gps-sw" data-act="color" data-id="${id}" title="Цвет"><span style="background:${esc(colorOf(t))}"></span></button>` +
        `<button type="button" class="lm-row" data-act="fit" data-id="${id}"><span class="lm-name">${esc(t.name)}</span>` +
        `<span class="lm-meta">${esc(meta.join(' · '))}</span></button>` +
        `<button type="button" class="gps-ic${t.shown ? ' on' : ''}" data-act="show" data-id="${id}" title="${t.shown ? 'Скрыть на карте' : 'Показать на карте'}">${t.shown ? EYE : EYE_OFF}</button>` +
        `<button type="button" class="gps-ic" data-act="rename" data-id="${id}" title="Переименовать">${PENCIL}</button>` +
        `<button type="button" class="gps-ic" data-act="export" data-id="${id}" title="Экспорт GPX">${SHARE}</button>` +
        `<button type="button" class="gps-ic gps-del" data-act="del" data-id="${id}" title="Удалить">${TRASH}</button>` +
        '</div>');
    }
    box.innerHTML = rows.length ? rows.join('') : '<div class="lm-empty">Треков пока нет.<br><br>' +
      (recorder.support() === 'app' ? 'Начните запись выше или импортируйте файл GPX.' : 'Импортируйте файл GPX.') + '</div>';
  }

  // the conditions changed outside (Android's dialog, its settings)
  const recheck = () => { if (modal.isOpen) renderRec(); };
  addEventListener('nitc-track', recheck);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(); });
  bus.on('gpsTracksChanged', () => { if (modal.isOpen) renderList(); });
  let shownState = getRec().state;
  bus.on('gpsRecChanged', (r) => {
    if (!modal.isOpen) { shownState = r.state; return; }
    if (r.state !== shownState) { shownState = r.state; renderRec(); renderList(); return; }
    for (const el of modal.list.querySelectorAll('.gps-live')) el.textContent = liveText(r);
  });

  modal.list.addEventListener('change', (e) => {
    const input = e.target.closest('.gps-file');
    if (input) { importFile(input.files[0]); input.value = ''; }
  });

  modal.list.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const id = a.dataset.id, t = id ? gpsTracks.meta(id) : null;
    switch (a.dataset.act) {
      case 'fix': recorder.fix(a.dataset.k); return;
      case 'start': await startRec(); return;
      case 'stop':
        if (await confirmBox(stopQuestion(), 'Остановить')) await recorder.stop();
        return;
      case 'save-pending': report(await recorder.finish(), 'user'); renderRec(); return;
      case 'drop-pending':
        if (await confirmBox('Удалить несохранённую запись трека? Её нельзя будет восстановить.', 'Удалить')) {
          recorder.discard();
          renderRec();
        }
        return;
      case 'import': modal.list.querySelector('.gps-file')?.click(); return;
      case 'fit': fit(id); return;
      case 'show': if (t) gpsTracks.update(id, { shown: !t.shown }); return;
      case 'color': {
        if (!t) return;
        const c = await pickColor(colorOf(t));
        if (c) gpsTracks.update(id, { color: c, shown: true });
        return;
      }
      case 'rename': {
        if (!t) return;
        const name = await promptBox('Название трека:', t.name, 'Сохранить');
        if (name && name.trim()) gpsTracks.update(id, { name: name.trim() });
        return;
      }
      case 'export': {
        const d = t && gpsTracks.points(id);
        if (d) exportGpx(t.name, d.segs);
        return;
      }
      case 'del':
        if (t && await confirmBox(`Удалить трек «${t.name}»?`, 'Удалить')) gpsTracks.remove(id);
        return;
      default: return;
    }
  });

  function pickColor(current) {
    return openModal((box, done) => {
      box.innerHTML = '<div class="dlg-msg">Цвет трека</div><div class="gps-pal"></div>' +
        '<div class="dlg-btns"><button type="button" class="dlg-cancel">Отмена</button></div>';
      const pal = box.querySelector('.gps-pal');
      for (const c of TRACK_COLORS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gps-swatch' + (c === current ? ' on' : '');
        b.style.background = c;
        b.setAttribute('aria-label', c);
        b.addEventListener('click', () => done(c));
        pal.append(b);
      }
      box.querySelector('.dlg-cancel').addEventListener('click', () => done(null));
      return pal.querySelector('.on') || pal.firstChild;
    });
  }

  async function importFile(f) {
    if (!f) return;
    if (f.size > FILE_MAX) { alertBox('Файл больше 20 МБ, такой не загрузить.'); return; }
    let r;
    try { r = parseGpx(await f.text()); } catch (err) {
      alertBox(err?.message === 'not_gpx' ? 'Это не GPX: в файле нет ни трека, ни точек.' : 'Не удалось прочитать файл.');
      return;
    }
    const id = 'gpx-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const name = r.name || f.name.replace(/\.(gpx|xml)$/i, '') || 'Трек';
    try {
      gpsTracks.add({ id, name, created: Date.now(), source: 'gpx', segs: thinTrack(r.segs, MAX_POINTS), wpts: r.wpts });
    } catch (err) {
      if (err?.message === 'quota') noRoom('Для трека не хватает места.'); else alertBox('Не удалось сохранить трек.');
      return;
    }
    fit(id, false);
  }

  function exportGpx(name, segs) {
    if (!shareOrDownload(toGpx(name, segs), gpxFileName(name), GPX_TYPE)) {
      alertBox('Чтобы экспортировать трек, обновите приложение NITC.');
    }
  }

  // ---- recording --------------------------------------------------------------

  function stopQuestion() {
    const r = getRec();
    return `Остановить запись трека? ${fmtDistance(r.distanceM)} · ${fmtDuration(Date.now() - (r.startedAt || Date.now()))}`;
  }

  async function startRec() {
    const r = await recorder.start();
    if (r.error) alertBox(`Запись невозможна: ${r.error}.`);
    if (modal.isOpen) renderRec();
  }

  // a recording ended (why: 'user' | 'stopped' | 'pending' | 'restore')
  // On a page load a recording that doesn't fit stays quiet: the section offers
  // it again (its "unsaved recording" row), not every start of the map.
  function report(r, why) {
    if (!r) return;
    const failed = recorder.START_FAILED[r.reason];
    if (failed && (r.none || r.short)) {
      if (why !== 'restore') alertBox(`Не удалось начать запись трека: ${failed}.`);
    } else if (r.quota) {
      if (why === 'restore') return;
      noRoom('Для трека не хватает места. Его можно экспортировать.', [{ label: 'Экспорт GPX', value: 'gpx' }])
        .then((answer) => { if (answer === 'gpx') exportGpx(r.name, r.segs); });
    } else if (r.short && why !== 'restore') {
      alertBox('Трек слишком короткий, не сохранён.');
    } else if (r.saved && r.interrupted) {
      alertBox('Запись трека была прервана системой. Записанное сохранено в «Трекинге».');
    }
  }
  recorder.initRecorder(report);

  bus.on('locateHold', async () => {
    if (getRec().state !== 'off') {
      if (await confirmBox(stopQuestion(), 'Остановить')) await recorder.stop();
      return;
    }
    const problem = recorder.firstProblem();
    if (!problem) {
      if (await confirmBox('Начать запись трека?', 'Начать')) await startRec();
    } else if (await confirmBox(`Запись невозможна: ${problem}.`, 'Открыть Трекинг')) {
      open();
    }
  });

  // ---- the map ----------------------------------------------------------------
  // Under the portals' canvas would hide the lines under fields: a pane of its
  // own just over them, under the highlight. Nothing in it takes the pointer —
  // a tap is matched by distance (mapTap), so portals stay clickable.

  createMapPane(map, PANE, 440);
  const OV = { pane: PANE, renderer: L.svg({ pane: PANE }), interactive: false };
  const layer = L.layerGroup().addTo(map);
  const shown = []; // {meta, segs: [[LatLng]], bounds: [LatLngBounds], wpts}

  function ends(group, segs, color) {
    const first = segs[0]?.[0], last = segs.at(-1)?.at(-1);
    if (first) L.circleMarker(first, { ...OV, radius: 5, color, weight: 2.5, fill: false }).addTo(group);
    if (last) L.circleMarker(last, { ...OV, radius: 5, color: '#000', weight: 1, fillColor: color, fillOpacity: 1 }).addTo(group);
  }

  function redraw() {
    layer.clearLayers();
    shown.length = 0;
    for (const t of gpsTracks.list().reverse()) { // the newest on top
      if (!t.shown) continue;
      const d = gpsTracks.points(t.id);
      if (!d) continue;
      const color = colorOf(t);
      const segs = d.segs.map((s) => s.map((p) => L.latLng(p[0], p[1])));
      const g = L.layerGroup().addTo(layer);
      for (const s of segs) L.polyline(s, { ...OV, color, weight: 3, opacity: 0.9 }).addTo(g);
      ends(g, segs, color);
      for (const w of d.wpts) L.circleMarker([w.lat, w.lng], { ...OV, radius: 4, color: '#000', weight: 1, fillColor: color, fillOpacity: 1 }).addTo(g);
      shown.push({ meta: t, segs, bounds: segs.map((s) => L.latLngBounds(s)), wpts: d.wpts });
    }
    live.group.bringToFront();
  }

  // the recording in progress: grows point by point
  const live = { group: L.featureGroup().addTo(map), lines: [], count: 0, seg: null, start: null, end: null, color: null };
  function liveColor() { return getRec().color || live.color || gpsTracks.nextColor(); }
  function drawLive(r) {
    if (r.state === 'off' || r.pts.length < live.count) {
      live.group.clearLayers();
      Object.assign(live, { lines: [], count: 0, seg: null, start: null, end: null, color: null });
      if (r.state === 'off') return;
    }
    if (!live.color) live.color = r.color || gpsTracks.nextColor();
    for (let i = live.count; i < r.pts.length; i++) {
      const [lat, lng, , , seg] = r.pts[i];
      const ll = L.latLng(lat, lng);
      if (!live.lines.length || seg !== live.seg) {
        live.lines.push(L.polyline([], { ...OV, color: live.color, weight: 4, opacity: 0.9 }).addTo(live.group));
        live.seg = seg;
      }
      live.lines.at(-1).addLatLng(ll);
      if (!live.start) live.start = L.circleMarker(ll, { ...OV, radius: 5, color: live.color, weight: 2.5, fill: false }).addTo(live.group);
      if (!live.end) live.end = L.circleMarker(ll, { ...OV, radius: 5, color: '#000', weight: 1, fillColor: live.color, fillOpacity: 1 }).addTo(live.group);
      else live.end.setLatLng(ll);
    }
    live.count = r.pts.length;
  }
  bus.on('gpsRecChanged', drawLive);
  bus.on('gpsTracksChanged', redraw);
  redraw();
  drawLive(getRec());

  function fit(id, close = true) {
    let lls;
    if (id === 'live') lls = live.lines.flatMap((l) => l.getLatLngs());
    else {
      const t = gpsTracks.meta(id), d = t && gpsTracks.points(id);
      if (!d) return;
      if (!t.shown) gpsTracks.update(id, { shown: true });
      lls = d.segs.flat().map((p) => [p[0], p[1]]).concat(d.wpts.map((w) => [w.lat, w.lng]));
    }
    if (!lls.length) return;
    if (close) modal.close();
    const b = L.latLngBounds(lls);
    if (b.getNorthEast().equals(b.getSouthWest())) map.setView(b.getCenter(), Math.max(map.getZoom(), 16));
    else map.fitBounds(b, { padding: [30, 30] });
  }

  // a tap near a line or a waypoint: what it is (before the field stack sees it)
  bus.on('mapTap', (at) => {
    const p = map.latLngToContainerPoint([at.lat, at.lng]);
    const view = map.getBounds().pad(0.2);
    let best = null, bestD = HIT_PX;
    const near = (lines, bounds, what) => {
      lines.forEach((s, i) => {
        if (bounds && !view.intersects(bounds[i])) return;
        let a = map.latLngToContainerPoint(s[0]);
        if (s.length === 1 && a.distanceTo(p) < bestD) { bestD = a.distanceTo(p); best = what; }
        for (let k = 1; k < s.length; k++) {
          const b = map.latLngToContainerPoint(s[k]);
          const d = L.LineUtil.pointToSegmentDistance(p, a, b);
          if (d < bestD) { bestD = d; best = what; }
          a = b;
        }
      });
    };
    for (const t of shown) {
      near(t.segs, t.bounds, { track: t.meta });
      for (const w of t.wpts) {
        const d = map.latLngToContainerPoint([w.lat, w.lng]).distanceTo(p);
        if (d < bestD) { bestD = d; best = { track: t.meta, wpt: w }; }
      }
    }
    if (getRec().state !== 'off') near(live.lines.map((l) => l.getLatLngs()), null, { live: true });
    if (!best) return;
    at.handled = true;
    const box = L.DomUtil.create('div', 'gps-pop');
    const title = L.DomUtil.create('div', 'gps-pop-t', box);
    const meta = L.DomUtil.create('div', 'gps-pop-m', box);
    if (best.live) {
      title.textContent = recorder.recName(getRec().startedAt || Date.now());
      meta.textContent = liveText(getRec());
    } else if (best.wpt) {
      title.textContent = best.wpt.name || 'Точка';
      meta.textContent = best.track.name;
    } else {
      const t = best.track;
      title.textContent = t.name;
      meta.textContent = [fmtDistance(t.lenM), fmtDate(t.created)].join(' · ');
    }
    L.popup({ className: 'nitc-pin-menu gps-pop-wrap', closeButton: false, autoPanPadding: [16, 16], maxWidth: 260 })
      .setLatLng([at.lat, at.lng]).setContent(box).openOn(map);
  });
}
