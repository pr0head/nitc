// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
// Portal card: click a portal → GET /portals/{id} → a card docked top-right:
// a photo thumbnail beside the stats grid (a tap shows it full size), the 4
// mod slots and the 8 resonators as a compass rose.
//
// Link counts and link range come from the card's server `planning` block.
// Fields are not in the card — they are counted from the loaded map data
// (engine.getData()), so they cover what the current viewport loaded.
//
// History (the clock in the head): the COMM log of a tiny area around the
// portal, keeping the events anchored at it — newest first, older pages one
// tap each, as deep as the server keeps. A link thrown onto this portal from
// another is that portal's event and doesn't show here. It takes the body's
// place at the card's height of the moment and scrolls inside it, so the
// card doesn't grow over what stands below it.
//
// Selection on the map: the portal's own outline turns red (engine), plus the
// 40 m action circle and, for a fully deployed portal, its max link range
// (a circle on the sphere: for hundreds of km a projected circle is off).
import L from 'leaflet';
import { createMapPane } from '../map/panes.js';
import './portal-card.css';
import { GAME } from '../config.js';
import { fcol, ll } from '../map/render.js';
import { aroundPole, destination, distanceM, fmtLength } from '../map/geo.js';
import { getPortal, getActivity } from '../api/intel.js';
import { learnMods } from '../state/mods.js';
import { adaptPortalDetail, adaptEvent } from '../adapter/model.js';
import * as G from '../game/portal.js';
import { favorites } from '../state/favorites.js';
import { bus, tools } from '../state/bus.js';
import { focusResolvedPortal, portalHash, hashWith, setHash } from './deep-link.js';
import { coarsePointer } from './toolbar.js';
import { esc } from './esc.js';
import { photoRewardNotice } from './photo-reward.js';
import { createReferencePhotos, referencePhotoKey } from './reference-photo.js';
import { externalPortalModel } from './external-portal-card.js';
import { STAR, CLOCK } from './icons.js';
import { agentLink } from './agent-card.js';
import { GROUP, KIND_LABEL, MU_SIGN, fmtTime } from './events.js';
import { errText } from './errors.js';
import { keys } from '../state/keys.js';
import { backOpen, backClosed } from './back.js';
import { narrow } from './phone.js';
import { myPosition } from './locate.js';

const SEL_COL = '#ff2d2d';
// short slot labels; the label colour is the rarity
const MOD_SHORT = {
  shield: 'SH', aegis: 'AX', link_amp: 'LA', softbank: 'SB',
  heat_sink: 'HS', multi_hack: 'MH', turret: 'TU', force_amp: 'FA',
};
const RARITY = {
  common: { name: 'Common', color: '#3fca4a' },
  rare: { name: 'Rare', color: '#2aa9ff' },
  very_rare: { name: 'Very Rare', color: '#ff5db1' },
};
// What one mod does, straight from its server spec. Fractions (heat,
// stickiness, hit_bonus) read as %, multipliers as ×, counts as +N.
const pct = (v) => Math.round(v * 100) + '%';
const MOD_STATS = [
  ['mitigation', (v) => `защита +${v}%`],
  ['stickiness', (v) => `закрепление ${pct(v)}`],
  ['link_defense', (v) => `защита линков ×${v}`],
  ['range_multiplier', (v) => `дальность линка ×${v}`],
  ['outgoing', (v) => `исходящие линки +${v}`],
  ['heat', (v) => `кулдаун хака −${pct(v)}`],
  ['hacks', (v) => `+${v} хаков до перегрева`],
  ['force', (v) => `урон ×${v}`],
  ['strike', (v) => `частота атак ×${v}`],
  ['hit_bonus', (v) => `бонус попадания +${pct(v)}`],
];
const modStats = (spec) =>
  MOD_STATS.filter(([k]) => +spec[k]).map(([k, f]) => f(+spec[k])).join(' · ') || 'без характеристик';

// Resonator slots: 0 = north, clockwise in 45° steps. Rose cells, row-major:
// NW N NE / W · E / SW S SE (null = the centre).
const SLOT_DIR = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
const ROSE = [7, 0, 1, 6, null, 2, 5, 4, 3];
// the link-range circle is traced in coarse bearing steps, split further only
// where a step comes near the screen, down to this many pixels
const RANGE_STEP_DEG = 2, RANGE_STEP_PX = 6;
const RANGE_MEASURE = document.createElement('canvas').getContext('2d'); // the range label's width
const COPY = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';

const fmtK = (n) => (n >= 10000 ? Math.round(n / 1000) + 'k'
  : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(Math.round(n)));
// shields + links breakdown; `approx` when the link count comes from the loaded view
function mitigationTip(mt, links, approx) {
  const boost = mt.boost !== 1 ? ` × ${String(+mt.boost.toFixed(2)).replace('.', ',')}` : '';
  return `щиты ${mt.shields}% + линки ${mt.links}% (${approx ? '≈' : ''}${links} линк.${boost})` +
    (mt.excess ? `, сверх предела ${mt.excess}%` : '');
}
const fmtDist = (m) =>(m >= 1000 ? (m / 1000).toFixed(m >= 100000 ? 0 : 1) + ' км' : Math.round(m) + ' м');
const levelOf = (p) => (p.faction === 'neu' ? 0 : p.level); // unclaimed reads L0

// Yandex Maps with the route already built: from "my location" (the empty start
// before ~) to the portal. On foot when the portal is a walk away from the last
// known position, else by car; the mode can be switched in Maps.
const WALK_M = 2000;
function routeUrl(d) {
  const me = myPosition();
  const walk = me && L.latLng(me).distanceTo([d.lat, d.lng]) <= WALK_M;
  return `https://yandex.ru/maps/?rtext=~${d.lat.toFixed(6)},${d.lng.toFixed(6)}&rtt=${walk ? 'pd' : 'auto'}`;
}
function photoThumbnail(url, { title = 'Фото портала', alt = '' } = {}) {
  return url ? `<button type="button" class="pd-thumb" title="${esc(title)}"><img src="${esc(url)}" alt="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer"></button>` : '';
}
function coordinateRow(d, extra = '', copyTitle = 'Скопировать координаты') {
  const lat = d.lat.toFixed(6), lng = d.lng.toFixed(6);
  return `<div class="pd-coords">${lat}, ${lng}<button type="button" class="pd-copy" data-copy="${lat},${lng}" title="${esc(copyTitle)}">${COPY}</button>${extra}</div>`;
}
function routeLink(d, label = 'маршрут') {
  return `<a class="pd-route" href="${esc(routeUrl(d))}" target="_blank" rel="noopener">${esc(label)}</a>`;
}
export function mountPortalCard(engine) {
  const map = engine.map;

  const panel = document.createElement('div');
  panel.className = 'pd'; panel.hidden = true;
  panel.innerHTML =
    '<div class="pd-head"><div class="pd-title"></div>' +
    `<button type="button" class="pd-hist-btn" title="История портала" aria-pressed="false">${CLOCK(17)}</button>` +
    `<button type="button" class="pd-fav" title="Избранное" aria-haspopup="true" aria-expanded="false">${STAR(17)}</button>` +
    '<button type="button" class="pd-close" title="Закрыть">×</button>' +
    '<div class="pd-groups" hidden></div></div>' +
    '<div class="pd-body"></div>';
  document.body.append(panel);
  // where the card stands, for windows docked beside it (the tracker): a
  // hidden card measures 0, a bottom sheet doesn't count; the window's size
  // moves the right-docked card without resizing it
  const emitBox = () =>
    bus.emit('portalCardBox', panel.hidden || narrow.matches ? null : panel.getBoundingClientRect());
  new ResizeObserver(emitBox).observe(panel);
  addEventListener('resize', emitBox);
  const titleEl = panel.querySelector('.pd-title');
  const bodyEl = panel.querySelector('.pd-body');
  const favBtn = panel.querySelector('.pd-fav');
  const histBtn = panel.querySelector('.pd-hist-btn');
  const groupsEl = panel.querySelector('.pd-groups');

  // ---- title: long names ellipsise, so mirror the text into a tooltip ----
  function setTitle(level, name, color) {
    titleEl.textContent = (level == null ? '' : `L${level} · `) + (name || 'Портал');
    titleEl.style.color = color || '';
    if (coarsePointer) titleEl.title = titleEl.textContent; // no hover on touch
  }
  if (!coarsePointer) {
    titleEl.addEventListener('mouseover', () => {
      const r = titleEl.getBoundingClientRect();
      if (titleEl.scrollWidth > titleEl.clientWidth) showTip(r, titleEl.textContent, true);
    });
    titleEl.addEventListener('mouseout', hideTip);
  }

  // ---- instant tooltip (the native `title` lags and lingers) ----
  const tipEl = document.createElement('div');
  tipEl.className = 'pd-tip'; tipEl.hidden = true;
  document.body.append(tipEl);
  // Keep the tip on screen; a long explanation may need to sit below its target.
  function showTip(r, text, wrap) {
    if (!text) { hideTip(); return; }
    tipEl.textContent = text;
    tipEl.classList.toggle('pd-tip-wrap', !!wrap);
    tipEl.hidden = false;
    const { width, height } = tipEl.getBoundingClientRect();
    const left = Math.max(width / 2 + 8, Math.min(r.left + r.width / 2, innerWidth - width / 2 - 8));
    const above = r.top - 6 - height;
    const top = Math.max(8, Math.min(above >= 8 ? above : r.bottom + 6, innerHeight - height - 8));
    tipEl.style.left = left + 'px';
    tipEl.style.top = (top + height) + 'px';
  }
  function hideTip() { tipEl.hidden = true; }

  // ---- favorites: the star (filled when starred) opens a picker — starred
  // or not, the groups (ticking one stars the portal), a new group ----
  let cur = null; // { id, name, lat, lng } of the open portal
  let externalShown = null;
  function paintFav() {
    favBtn.hidden = histBtn.hidden = !cur;
    const on = !!(cur && favorites.has(cur.id));
    favBtn.classList.toggle('on', on);
    favBtn.title = on ? 'В избранном' : 'Избранное';
    if (!groupsEl.hidden) paintGroups();
  }
  bus.on('favoritesChanged', paintFav);

  function paintGroups() {
    const f = cur && favorites.get(cur.id);
    const gs = favorites.groups();
    groupsEl.innerHTML =
      `<label class="pd-gi pd-gstar"><input type="checkbox" data-star${f ? ' checked' : ''}>` +
      '<span class="nm">В избранном</span></label>' +
      '<div class="pd-gsub">Группы</div>' +
      (gs.length ? gs.map((g) =>
      `<label class="pd-gi"><input type="checkbox" data-g="${g.id}"${f && f.groups.includes(g.id) ? ' checked' : ''}>` +
      `<span class="nm">${esc(g.name)}</span></label>`).join('')
      : '<div class="pd-gempty">Групп пока нет</div>') +
      '<input type="text" class="pd-gnew" placeholder="+ новая группа (Enter)" maxlength="60">';
  }
  function setGroupsOpen(open) {
    groupsEl.hidden = !open;
    favBtn.classList.toggle('open', open);
    favBtn.setAttribute('aria-expanded', String(open));
    if (open) paintGroups();
    if (open && narrow.matches && sheet === 'low') setSheet('high'); // a low sheet cuts it off
  }
  favBtn.addEventListener('click', (e) => { e.stopPropagation(); if (cur) setGroupsOpen(groupsEl.hidden); });
  groupsEl.addEventListener('change', (e) => {
    const box = e.target.closest('input[type="checkbox"]');
    if (!box || !cur) return;
    // unstarring drops the portal from every group too
    if ('star' in box.dataset) { if (box.checked !== favorites.has(cur.id)) favorites.toggle(cur); }
    else favorites.setInGroup(cur, box.dataset.g, box.checked);
  });
  groupsEl.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.closest('.pd-gnew') || !cur) return;
    const name = e.target.value.trim();
    if (!name) return;
    const g = favorites.addGroup(name);
    favorites.setInGroup(cur, g.id, true);
    groupsEl.querySelector('.pd-gnew')?.focus();
  });
  document.addEventListener('click', (e) => {
    if (!groupsEl.hidden && !groupsEl.contains(e.target) && !favBtn.contains(e.target)) setGroupsOpen(false);
  });

  // ---- body interactions: agent links, share; tips on slots and photo notice ----
  const TIPPED = '.pd-rchip, .pd-slabel[data-tip], .pd-photo-reward[data-tip]';
  let tapped = null;
  bodyEl.addEventListener('click', (e) => {
    if (externalShown) {
      if (e.target.closest('.pd-thumb, .pd-external-photo-action')) {
        const picture = externalPhotos.read(externalShown);
        if (picture?.full) openPhoto(picture.full, externalShown.guid);
        else loadExternalPhoto(externalShown, { retryError: true });
        return;
      }
      if (!e.target.closest('.pd-copy, .pd-route')) return;
    }
    const ag = e.target.closest('.ag-link');
    if (ag) {
      e.preventDefault(); hideTip(); tapped = null;
      bus.emit('openAgent', { id: ag.dataset.id, nick: ag.dataset.nick });
      return;
    }
    const reference = e.target.closest('.pd-photo-reference');
    if (reference) {
      if (reference.getAttribute('aria-disabled') === 'true') return;
      const picture = referencePhotos.read(shown);
      if (picture?.full) openPhoto(picture.full);
      else loadReferencePhoto();
      return;
    }
    if (e.target.closest('.pd-thumb') && shown) {
      const photo = shown.photoUrl || referencePhotos.read(shown)?.full;
      if (photo) openPhoto(photo);
      return;
    }
    const hb = e.target.closest('.pd-hbtn');
    if (hb) { loadHist(hb.dataset.h === 'more'); return; }
    if (coarsePointer || e.target.closest('.pd-photo-reward')) {
      // on touch a tap toggles what hover does with a mouse
      const t = e.target.closest(TIPPED);
      if (t) {
        if (t === tapped) { tapped = null; hideTip(); clearReso(); return; }
        tapped = t;
        const r = t.getBoundingClientRect();
        showReso(t.dataset.slot);
        showTip(r, t.dataset.tip, !t.classList.contains('pd-rchip'));
        return;
      }
    }
    const c = e.target.closest('.pd-copy');
    if (c) {
      navigator.clipboard?.writeText(c.dataset.copy).then(() => {
        c.classList.add('done'); c.title = 'Скопировано';
        setTimeout(() => { c.classList.remove('done'); c.title = 'Скопировать координаты'; }, 1200);
      }, () => {});
      return;
    }
    const r = e.target.closest('.pd-route');
    const routeTarget = externalShown || shown;
    if (r && routeTarget && ll(routeTarget)) { r.href = routeUrl(routeTarget); return; } // the link opens as usual
    const s = e.target.closest('.pd-share');
    if (s) {
      e.preventDefault();
      navigator.clipboard?.writeText(s.getAttribute('href')).catch(() => {});
      s.textContent = 'скопировано';
      setTimeout(() => { s.textContent = 'ссылка'; }, 1200);
    }
  });
  if (!coarsePointer) {
    bodyEl.addEventListener('mouseover', (e) => {
      const t = e.target.closest(TIPPED);
      if (!t) return;
      // measure first, then draw the map, then the tip
      const r = t.getBoundingClientRect();
      showReso(t.dataset.slot);
      showTip(r, t.dataset.tip, !t.classList.contains('pd-rchip'));
    });
    bodyEl.addEventListener('mouseout', (e) => {
      const t = e.target.closest(TIPPED);
      if (!t || (e.relatedTarget && t.contains(e.relatedTarget))) return;
      // sliding straight onto another slot: its mouseover moves the tip
      if (e.relatedTarget?.closest?.(TIPPED)) return;
      hideTip(); clearReso();
    });
  }
  bodyEl.addEventListener('focusin', (e) => {
    const photo = e.target.closest('.pd-photo-reward');
    if (photo) showTip(photo.getBoundingClientRect(), photo.dataset.tip, true);
  });
  bodyEl.addEventListener('focusout', (e) => {
    if (e.target.closest('.pd-photo-reward')) { tapped = null; hideTip(); }
  });
  panel.querySelector('.pd-close').addEventListener('click', close);

  // ---- upright phones: a bottom sheet, low (the figures) or high (everything) ----
  // Dragged by its head; a tap on the head flips low ↔ high, pulled below the
  // low height it closes. --sheet-h is its height for the rest of the layout.
  const headEl = panel.querySelector('.pd-head');
  const TOP_GAP = 62; // under the plate
  let sheet = 'low';
  // the map's height: the window less the system bars' insets, if any
  const mapH = () => map.getContainer().clientHeight;
  const highH = () => mapH() - TOP_GAP;
  // the head and the figures grid (with the thumbnail); the history view has
  // no grid and keeps the last one's; before any card loads, a guess
  let lastLow = 0;
  function lowH() {
    const st = bodyEl.querySelector('.pd-top');
    if (st) lastLow = st.offsetTop + st.offsetHeight + 12;
    return Math.min(highH(), lastLow || headEl.offsetHeight + 120);
  }
  function setSheetH(h) {
    panel.style.height = h + 'px';
    document.documentElement.style.setProperty('--sheet-h', h + 'px');
  }
  function setSheet(s) {
    sheet = s;
    panel.classList.toggle('pd--low', s === 'low');
    if (s === 'low') panel.scrollTop = 0;
    setSheetH(s === 'low' ? lowH() : highH());
  }
  // the portal stays in sight above the sheet
  function keepInView(p) {
    if (!ll(p)) return;
    const y = map.latLngToContainerPoint([p.lat, p.lng]).y;
    const bottom = mapH() - lowH() - 24;
    if (y > TOP_GAP && y < bottom) return;
    map.panBy([0, y - (TOP_GAP + bottom) / 2]);
  }
  function unsheet() {
    panel.style.height = ''; panel.classList.remove('pd--low', 'pd--drag');
    document.documentElement.style.setProperty('--sheet-h', '0px');
  }
  narrow.addEventListener('change', () => { if (panel.hidden) return; if (narrow.matches) setSheet('low'); else unsheet(); });
  addEventListener('resize', () => { if (!panel.hidden && narrow.matches) setSheet(sheet); });

  // A release goes by the gesture, not by the halfway mark: a short pull
  // (SNAP_PX) or a flick (FLICK px/ms) in a direction is enough to switch
  const SNAP_PX = 48, FLICK = 0.4;
  let drag = null; // { y, h, moved, pts: recent [y, t] for the flick speed }
  headEl.addEventListener('pointerdown', (e) => {
    if (!narrow.matches || e.target.closest('button, input, label, .pd-groups')) return;
    drag = { y: e.clientY, h: panel.offsetHeight, moved: false, pts: [[e.clientY, e.timeStamp]] };
    headEl.setPointerCapture(e.pointerId);
  });
  headEl.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = drag.y - e.clientY;
    drag.pts.push([e.clientY, e.timeStamp]);
    if (drag.pts.length > 6) drag.pts.shift();
    if (!drag.moved && Math.abs(dy) < 6) return;
    drag.moved = true;
    panel.classList.add('pd--drag');
    setSheetH(Math.max(40, Math.min(highH(), drag.h + dy)));
  });
  const endDrag = (e) => {
    if (!drag) return;
    const { moved, y, pts } = drag; drag = null;
    panel.classList.remove('pd--drag');
    if (!moved) { setSheet(sheet === 'low' ? 'high' : 'low'); return; }
    const endY = e.clientY ?? pts[pts.length - 1][0];
    const dy = y - endY; // up is positive
    // speed over the last ~100 ms of the gesture
    const [y0, t0] = pts.find(([, t]) => e.timeStamp - t < 100) || pts[pts.length - 1];
    const v = e.timeStamp > t0 ? (y0 - endY) / (e.timeStamp - t0) : 0;
    const up = v > FLICK || (dy > SNAP_PX && v > -FLICK);
    const down = v < -FLICK || (dy < -SNAP_PX && v < FLICK);
    const h = panel.offsetHeight, low = lowH();
    if (down && (sheet === 'low' || h < low * 0.6)) close();
    else if (up) setSheet('high');
    else if (down) setSheet('low');
    else setSheet(sheet);
  };
  headEl.addEventListener('pointerup', endDrag);
  headEl.addEventListener('pointercancel', endDrag);

  // ---- selection overlays: own pane above the portals, click-through ----
  createMapPane(map, 'nitcSelection', 650);
  createMapPane(map, 'nitcSelectionLabel', 650, { upright: true });
  const OV = { pane: 'nitcSelection', renderer: L.svg({ pane: 'nitcSelection' }), interactive: false };
  let selCircle = null, rangeCircle = null, rangeSpec = null, rangeLabel = null;

  function selectPortal(p) {
    clearSel();
    if (ll(p)) {
      selCircle = L.circle([p.lat, p.lng], {
        radius: GAME.actionRadiusM, color: SEL_COL, weight: 2, opacity: 0.95,
        fill: true, fillColor: SEL_COL, fillOpacity: 0.08, ...OV,
      }).addTo(map);
    }
    engine.setSelected(p.id); // repaint: this portal strokes red
  }
  // the point of the range circle at bearing br, its longitude moved to the
  // world copy by ref (the view, or a neighbouring point of the circle)
  function rangePoint(br, ref = map.getCenter().lng) {
    const q = destination([rangeSpec.lat, rangeSpec.lng], br, rangeSpec.m);
    q[1] += 360 * Math.round((ref - q[1]) / 360);
    return q;
  }
  // The range circle as a line traced round the bearings, so a range of
  // thousands of km stays a smooth curve at any zoom without millions of
  // points: coarse steps, each split in two while it is longer than
  // RANGE_STEP_PX and near the screen (half a screen around it). Longitudes
  // run on continuously. A circle round a pole never closes on the map — it is
  // a wave across the whole world — so three turns of it are traced and the
  // middle one is put in view.
  function rangeLine() {
    const pole = aroundPole([rangeSpec.lat, rangeSpec.lng], rangeSpec.m);
    const from = pole ? -360 : 0, to = pole ? 720 : 360;
    const coarse = [];
    for (let br = from; br <= to; br += RANGE_STEP_DEG)
      coarse.push([br, rangePoint(br, coarse.length ? coarse[coarse.length - 1][1][1] : rangeSpec.lng)]);
    // the middle turn's southmost/northmost point (bearing 180) to the view
    const mid = coarse[Math.round((180 - from) / RANGE_STEP_DEG)][1][1];
    const shift = 360 * Math.round((map.getCenter().lng - mid) / 360);
    const size = map.getSize(), padX = size.x / 2, padY = size.y / 2;
    const near = (a, b, d) => Math.max(a.x, b.x) + d >= -padX && Math.min(a.x, b.x) - d <= size.x + padX &&
      Math.max(a.y, b.y) + d >= -padY && Math.min(a.y, b.y) - d <= size.y + padY;
    const out = [];
    const split = (b0, q0, p0, b1, q1, p1, depth) => {
      const d = p0.distanceTo(p1);
      // half the step's length around it: room for the arc to bulge off the chord
      if (d > RANGE_STEP_PX && depth < 32 && near(p0, p1, d / 2)) {
        const bm = (b0 + b1) / 2, qm = rangePoint(bm, (q0[1] + q1[1]) / 2);
        const pm = map.latLngToContainerPoint(qm);
        split(b0, q0, p0, bm, qm, pm, depth + 1);
        split(bm, qm, pm, b1, q1, p1, depth + 1);
      } else out.push(q1);
    };
    let prev = null;
    for (const [br, q] of coarse) {
      q[1] += shift;
      const p = map.latLngToContainerPoint(q);
      if (prev) split(prev[0], prev[1], prev[2], br, q, p, 0);
      else out.push(q);
      prev = [br, q, p];
    }
    return out;
  }
  function drawRange(lat, lng, m) {
    rangeSpec = Number.isFinite(lat) && Number.isFinite(lng) && m > 0 ? { lat, lng, m } : null;
    applyRange();
  }
  function applyRange() {
    if (!rangeSpec) {
      rangeCircle?.remove(); rangeCircle = null;
      rangeLabel?.remove(); rangeLabel = null;
      return;
    }
    const line = rangeLine();
    if (rangeCircle) rangeCircle.setLatLngs(line);
    else {
      rangeCircle = L.polyline(line, {
        color: SEL_COL, weight: 1.5, opacity: 0.85, dashArray: '5,5', ...OV,
      }).addTo(map);
    }
    placeRangeLabel();
  }
  // what the dashed circle is: a label on it, at the topmost point of it in
  // sight (north first, then stepping round both ways), clear of the card and
  // bent along the circle
  function placeRangeLabel() {
    rangeLabel?.remove(); rangeLabel = null;
    if (!rangeCircle || !rangeSpec) return;
    const size = map.getSize();
    const mr = map.getContainer().getBoundingClientRect();
    const pr = panel.hidden ? null : panel.getBoundingClientRect();
    const M = 40; // px kept from the screen edges for the label's width
    for (let i = 0; i <= 12; i++) {
      for (const br of i && i < 12 ? [i * 15, -i * 15] : [i * 15]) {
        const at = rangePoint(br), p = map.latLngToContainerPoint(at);
        if (p.x < M || p.y < 12 || p.x > size.x - M || p.y > size.y - 12) continue;
        if (pr && mr.left + p.x > pr.left - M && mr.left + p.x < pr.right + M &&
          mr.top + p.y > pr.top - 12 && mr.top + p.y < pr.bottom + 12) continue;
        // the text follows the drawn circle: an arc through three points of it
        // around p, as long as the text (on screen the circle is not quite a
        // circle at long ranges, so its curvature is taken right there)
        const text = `дальность линка ${fmtDist(rangeSpec.m)}`;
        RANGE_MEASURE.font = `700 11px ${getComputedStyle(document.body).fontFamily}`;
        const half = RANGE_MEASURE.measureText(text).width / 2 + 8;
        const q = map.latLngToContainerPoint(rangePoint(br + 1, at[1]));
        const dBr = half / Math.max(1e-6, p.distanceTo(q)); // degrees of bearing per half the text
        let a = map.latLngToContainerPoint(rangePoint(br - dBr, at[1])).subtract(p);
        let b = map.latLngToContainerPoint(rangePoint(br + dBr, at[1])).subtract(p);
        if (b.x < a.x) [a, b] = [b, a]; // read left to right: never upside down
        // circumcircle of a, (0,0), b → its radius; clockwise on screen when
        // the arc bulges to the left of a→b
        const crs = a.x * b.y - a.y * b.x; // (b−a)×(0−a)
        const r = crs ? (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y) * Math.hypot(b.x - a.x, b.y - a.y)) / (2 * Math.abs(crs)) : 0;
        const f = (v) => v.toFixed(1);
        const d = r && r < 1e5
          ? `M${f(a.x)},${f(a.y)} A${f(r)},${f(r)} 0 0 ${crs < 0 ? 1 : 0} ${f(b.x)},${f(b.y)}`
          : `M${f(a.x)},${f(a.y)} L${f(b.x)},${f(b.y)}`;
        rangeLabel = L.marker(map.containerPointToLatLng(p), {
          interactive: false, keyboard: false, pane: 'nitcSelectionLabel',
          icon: L.divIcon({
            className: 'map-lbl', iconSize: null,
            html: `<svg><path id="nitc-range-arc" d="${d}" fill="none"/><text fill="${SEL_COL}" dy="0.35em">` +
              `<textPath href="#nitc-range-arc" startOffset="50%" text-anchor="middle">${text}</textPath></text></svg>`,
          }),
        }).addTo(map);
        return;
      }
    }
  }
  // what is near the screen changes with every move: trace the circle anew
  map.on('moveend rotate', applyRange);
  // a resonator chip under the pointer (or tapped): a line from the portal to
  // where that resonator stands — the slot's bearing (0 = north, 45° steps) at
  // its distance. Built once, then only moved.
  let resoLine = null, resoDot = null;
  function showReso(slot) {
    const r = slot != null && shown ? shown.resonators[+slot] : null;
    if (!r || r.distM == null || !ll(shown)) { clearReso(); return; }
    const c = [shown.lat, shown.lng], p = destination(c, r.slot * 45, r.distM);
    if (!resoLine) {
      resoLine = L.polyline([c, p], { color: SEL_COL, weight: 2, opacity: 0.95, ...OV });
      resoDot = L.circleMarker(p, { radius: 4, color: SEL_COL, weight: 2, fillColor: SEL_COL, fillOpacity: 0.9, ...OV });
    }
    resoLine.setLatLngs([c, p]); resoDot.setLatLng(p);
    if (!map.hasLayer(resoLine)) { resoLine.addTo(map); resoDot.addTo(map); }
  }
  function clearReso() { resoLine?.remove(); resoDot?.remove(); }
  function clearSel() {
    clearReso();
    selCircle?.remove(); selCircle = null;
    rangeSpec = null;
    rangeCircle?.remove(); rangeCircle = null;
    rangeLabel?.remove(); rangeLabel = null;
  }

  // while the card is open the address carries #p= of its portal: the link is
  // at hand, and a reload brings the card back
  let openId = null;
  const syncAddress = () => setHash(hashWith('p', openId ? portalHash(openId).slice(1) : null));
  bus.on('syncAddress', syncAddress);

  function close() {
    referencePhotos.cancel(shown);
    resetExternalPortal();
    backClosed(close);
    // only our own #p=: a link pasted into the tab closes the card on its way
    // in (a new history entry is a Back for the layers) and must stay
    const own = openId && location.hash.includes(portalHash(openId).slice(1));
    openId = null;
    if (own) syncAddress();
    setGroupsOpen(false); leaveHist();
    panel.hidden = true; tapped = null; hideTip(); clearSel();
    unsheet();
    inflight?.abort();
    ++reqId;
    cur = null; paintFav();
    engine.setSelected(null);
  }

  // ---- open ----
  let reqId = 0, inflight = null;
  // p: { id, name?, lat, lng, faction?, level? }; `detail` — an already-fetched
  // adapted card (favorites has one in hand), which skips a duplicate request
  async function openPortal(p, detail) {
    if (shown?.id !== p.id || (detail && referencePhotoKey(shown) !== referencePhotoKey(detail))) {
      referencePhotos.cancel(shown);
    }
    resetExternalPortal();
    panel.hidden = false; tapped = null; hideTip();
    if (hist?.id !== p.id) { histCtrl?.abort(); hist = null; }
    leaveHist(); // a new card opens on the portal itself
    backOpen(close);
    openId = p.id; syncAddress(); // on the card's own history entry
    selectPortal(p);
    // ★ waits for the card: a link brings only an id, and a favorite
    // saved now would have no name or position. render() sets cur.
    cur = null; setGroupsOpen(false); paintFav();
    setTitle(p.faction ? levelOf(p) : null, p.name, p.faction ? fcol(p.faction) : '');
    bodyEl.innerHTML = '<div class="pd-muted">загрузка…</div>';
    if (narrow.matches) { setSheet('low'); keepInView(p); }
    const my = ++reqId;
    inflight?.abort(); inflight = null;
    if (detail) { render(detail); return; }
    inflight = new AbortController();
    try {
      const d = adaptPortalDetail(await getPortal(p.id, inflight.signal));
      learnMods(d); // range mods for the link plan
      if (my !== reqId) return; // superseded by a newer click
      const moved = focusResolvedPortal(map, p, d);
      if (moved) selectPortal(d);
      render(d);
      if (moved && narrow.matches) keepInView(d);
    } catch (e) {
      if (e?.name === 'AbortError' || my !== reqId) return;
      bodyEl.innerHTML = (e?.code === 'portal_not_found' || e?.code === 'not_found')
        ? '<div class="pd-muted">портал не найден — возможно, удалён</div>'
        : `<div class="pd-muted">не удалось загрузить: ${esc(e?.code || e?.message || e)}</div>`;
    }
  }
  bus.on('portalClick', (p) => {
    if (tools.drawMode) return; // a draw tool is capturing clicks as vertices
    openPortal(p);
  });
  bus.on('openPortal', ({ portal, detail }) => openPortal(portal, detail));
  bus.on('openExternalPortal', openExternalPortal);
  bus.on('closeExternalPortal', (guid) => {
    if (externalShown && (!guid || externalShown.guid === guid.toLowerCase())) close();
  });
  bus.on('closePortal', () => { if (!panel.hidden) close(); });

  // A result updates only the current matching card. Reopening while the request
  // is pending uses the same lookup instead of sending it to the provider again.
  const referencePhotos = createReferencePhotos({ minIntervalMs: 750, maxPerMinute: 12 });
  async function loadReferencePhoto() {
    const key = referencePhotoKey(shown);
    if (!key || panel.hidden || histMode || !cur || shown.id !== openId) return;
    const pending = referencePhotos.request(shown);
    render(shown, bodyEl.querySelector('.pd-photo-reference') === document.activeElement);
    await pending;
    if (!panel.hidden && !histMode && cur && shown.id === openId && referencePhotoKey(shown) === key) {
      render(shown, bodyEl.querySelector('.pd-photo-reference') === document.activeElement);
    }
  }

  // The same portal card shell has a distinct, read-only catalogue mode.
  // Never attach external identifiers to Netgress requests, favorites or deep links.
  const externalPhotos = createReferencePhotos({ minIntervalMs: 750, maxPerMinute: 12 });
  let externalGeneration = 0;
  function resetExternalPortal() {
    if (!externalShown) return;
    externalPhotos.cancel(externalShown);
    if (photoOwner === externalShown.guid) closePhoto();
    externalShown = null;
    ++externalGeneration;
    panel.classList.remove('pd--external');
  }

  function renderExternalPortal(portal) {
    if (externalShown !== portal || panel.hidden) return;
    const reference = externalPhotos.read(portal);
    const statuses = {
      idle: 'Старое фото для ориентира',
      loading: 'Загрузка старого фото…',
      found: 'Старое фото для ориентира',
      missing: 'Фото не найдено',
      error: 'Не удалось загрузить старое фото',
      'preview-error': 'Миниатюра недоступна.',
      limited: 'Слишком много запросов. Можно повторить через ' +
        Math.max(1, Math.ceil(((reference?.retryAt || Date.now()) - Date.now()) / 1000)) + ' с.',
    };
    const status = statuses[reference?.status] || '';
    const thumb = reference?.status === 'found' ? photoThumbnail(reference.preview, {
      title: 'Открыть старое фото', alt: 'Старое фото для ориентира',
    }) : '';
    const action = reference?.status === 'preview-error' ? 'Открыть полное фото' :
      ['idle', 'limited', 'error'].includes(reference?.status) ? 'Повторить запрос' : '';
    const address = reference?.address
      ? '<p class="pd-external-address">' + esc(reference.address) + '</p>' : '';
    bodyEl.innerHTML = '<div class="pd-photo-update pd-external-badge"><strong>Нет в Netgress</strong>' +
      '<span>Удаление не подтверждено</span></div>' +
      '<div class="pd-top pd-external-top">' + thumb + '<div class="pd-external-info">' +
      '<p class="pd-photo-status" role="status">' + esc(status) + '</p>' + address +
      (action ? '<button type="button" class="ui-btn pd-external-photo-action">' + esc(action) + '</button>' : '') +
      coordinateRow(portal, ' · ' + routeLink(portal, 'Маршрут'), 'Копировать координаты') + '</div></div>';
    bodyEl.querySelector('.pd-thumb img')?.addEventListener('error', (event) => {
      if (!event.target.isConnected || externalShown !== portal) return;
      externalPhotos.failThumbnail(portal, reference.preview);
      renderExternalPortal(portal);
    });
    if (narrow.matches && sheet === 'low') setSheet('low');
  }

  async function loadExternalPhoto(portal, { retryError = false } = {}) {
    const generation = externalGeneration;
    const pending = externalPhotos.request(portal, { retryError });
    renderExternalPortal(portal);
    await pending;
    if (externalGeneration === generation && externalShown === portal && !panel.hidden) renderExternalPortal(portal);
  }

  function openExternalPortal(value) {
    const portal = externalPortalModel(value);
    if (!portal || tools.drawMode) return;
    if (externalShown && referencePhotoKey(externalShown) === referencePhotoKey(portal)) {
      loadExternalPhoto(externalShown); return;
    }
    referencePhotos.cancel(shown);
    resetExternalPortal();
    closePhoto();
    inflight?.abort(); inflight = null;
    ++reqId;
    histCtrl?.abort(); hist = null; leaveHist();
    const ownHash = openId && location.hash.includes(portalHash(openId).slice(1));
    openId = null;
    if (ownHash) syncAddress();
    cur = shown = null;
    setGroupsOpen(false); paintFav();
    tapped = null; hideTip(); clearSel();
    engine.setSelected(null);
    externalShown = portal;
    panel.classList.add('pd--external'); panel.hidden = false;
    setTitle(null, portal.name, '');
    backOpen(close);
    renderExternalPortal(portal);
    if (narrow.matches) setSheet('low');
    loadExternalPhoto(portal);
  }

  // ---- photo, full size: over everything; a tap anywhere, Esc or Back closes ----
  const lb = document.createElement('div');
  lb.className = 'pd-lb'; lb.hidden = true;
  lb.innerHTML = '<img alt="" referrerpolicy="no-referrer"><p class="pd-lb-status" role="status" hidden>Не удалось загрузить фото</p><button type="button" class="pd-lb-x" title="Закрыть">&times;</button>';
  document.body.append(lb);
  let photoOwner = null;
  const closePhoto = () => {
    if (lb.hidden) return;
    photoOwner = null;
    lb.hidden = true; lb.querySelector('img').removeAttribute('src'); backClosed(closePhoto);
  };
  function openPhoto(url, owner = null) {
    photoOwner = owner;
    const img = lb.querySelector('img');
    img.hidden = false;
    lb.querySelector('[role=status]').hidden = true;
    img.src = url;
    lb.hidden = false; backOpen(closePhoto);
  }
  lb.querySelector('img').addEventListener('error', (e) => {
    if (lb.hidden) return;
    e.target.hidden = true;
    lb.querySelector('[role=status]').hidden = false;
  });
  lb.addEventListener('click', closePhoto);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePhoto(); });

  // ---- history ----
  let hist = null;     // { id, items (newest first), next, state: loading|ok|err, err }
  let histCtrl = null;
  // ~20 m around the portal: its own events, at most a close neighbour's (dropped)
  function histBox(d) {
    const dy = 0.0002, dx = dy / Math.max(0.2, Math.cos((d.lat * Math.PI) / 180));
    return { w: d.lng - dx, s: d.lat - dy, e: d.lng + dx, n: d.lat + dy };
  }
  async function loadHist(more) {
    const d = shown;
    if (!d || !ll(d)) return;
    if (!more || hist?.id !== d.id) hist = { id: d.id, items: [], next: '' };
    const my = hist;
    my.state = 'loading'; paintHist();
    histCtrl?.abort(); histCtrl = new AbortController();
    try {
      const r = await getActivity(histBox(d), more ? { cursor: my.next } : {}, histCtrl.signal);
      if (hist !== my) return;
      for (const raw of r.items || []) {
        const ev = adaptEvent(raw);
        if (ev.portals[0]?.id === my.id && !my.items.some((x) => x.id === ev.id)) my.items.push(ev);
      }
      my.next = r.next || ''; my.state = 'ok';
    } catch (e) {
      if (e?.name === 'AbortError' || hist !== my) return;
      my.state = 'err'; my.err = errText(e?.code, e?.retryAfter);
    }
    paintHist();
  }
  function histRow(ev) {
    // a link: its other end and its length (great circle), as in COMM
    const [a, b] = ev.portals;
    const other = GROUP[ev.kind] === 'link' && b ? ' → ' + (b.name || 'портал') +
      (ll(a) && ll(b) ? ' ' + fmtLength(distanceM([a.lat, a.lng], [b.lat, b.lng])) : '') : '';
    const mu = MU_SIGN[ev.kind] ? ` ${MU_SIGN[ev.kind]}${ev.mu == null ? '?' : ev.mu.toLocaleString('ru-RU')} MU` : '';
    const what = (KIND_LABEL[ev.kind] || ev.kind) + other + mu;
    return `<div class="pd-hrow" title="${esc(`${fmtTime(ev.time)} ${ev.nick}: ${what}`)}">` +
      `<span class="pd-ht">${fmtTime(ev.time)}</span>` +
      `<span class="pd-hnick">${agentLink(ev.nick, { id: ev.actorId, color: fcol(ev.faction) })}</span>` +
      `<span class="pd-hwhat">${esc(what)}</span></div>`;
  }
  function histHtml() {
    const h = hist && hist.id === shown?.id ? hist : null;
    let s = '';
    if (!h) return '<div class="pd-muted pd-hnote">загрузка…</div>';
    if (h.items.length) s += `<div class="pd-hlist">${h.items.map(histRow).join('')}</div>`;
    if (h.state === 'loading') return s + '<div class="pd-muted pd-hnote">загрузка…</div>';
    if (h.state === 'err') {
      return s + `<div class="pd-muted pd-hnote">${esc(h.err)}</div>` +
        `<button type="button" class="pd-hbtn" data-h="${h.next ? 'more' : 'load'}">Повторить</button>`;
    }
    if (h.next) return s + '<button type="button" class="pd-hbtn" data-h="more">Ещё</button>';
    return s + `<div class="pd-muted pd-hnote">${h.items.length
      ? 'Это всё, что хранит журнал.'
      : 'В журнале нет событий этого портала: его могли ещё не захватывать, или он распался без атаки.'}</div>`;
  }
  function paintHist() {
    const el = bodyEl.querySelector('.pd-hist');
    if (el) el.innerHTML = histHtml();
  }
  // the lit clock in the head is the way back
  const histView = () => `<div class="pd-h pd-hh">История</div><div class="pd-hist">${histHtml()}</div>`;

  // the history view in place of the body: the card keeps the height it had
  // (a short one, a neutral portal's, grows to HIST_MIN_H) and scrolls inside;
  // on a phone the sheet keeps its own height
  const HIST_MIN_H = 280;
  let histMode = false;
  function setHistMode(on) {
    if (on === histMode || (on && !shown)) return;
    histMode = on;
    histBtn.classList.toggle('on', on);
    histBtn.setAttribute('aria-pressed', String(on));
    histBtn.title = on ? 'Вернуться к порталу' : 'История портала';
    panel.classList.toggle('pd--hist', on);
    if (!narrow.matches) panel.style.height = on ? Math.max(panel.offsetHeight, HIST_MIN_H) + 'px' : '';
    panel.scrollTop = 0;
    render(shown);
    if (on && hist?.id !== shown.id) loadHist(false);
  }
  // back to the portal itself without a repaint (a new card or closing)
  function leaveHist() {
    if (!histMode) return;
    histMode = false;
    histBtn.classList.remove('on'); histBtn.setAttribute('aria-pressed', 'false');
    histBtn.title = 'История портала';
    panel.classList.remove('pd--hist');
    if (!narrow.matches) panel.style.height = '';
  }
  histBtn.addEventListener('click', (e) => { e.stopPropagation(); setHistMode(!histMode); });

  // ---- render ----
  // the key line follows the key set: re-render the open card when it loads
  let shown = null;
  bus.on('keysChanged', () => { if (shown && !panel.hidden && !histMode && shown.id === cur?.id) render(shown); });

  function render(d, focusReference = false) {
    shown = d;
    const col = fcol(d.faction);
    setTitle(levelOf(d), d.name, col);
    // the card is the authoritative name/position — star and circle what it says
    cur = { id: d.id, name: d.name, lat: d.lat, lng: d.lng }; paintFav();
    if (selCircle && ll(d)) selCircle.setLatLng([d.lat, d.lng]);
    // link range and link counts: the server's planning figures when present
    // (exact: Link Amp/SoftBank effects, every link of the portal); otherwise
    // our own estimate from the resonators and the loaded viewport
    const pl = d.planning;
    const range = pl ? { m: pl.rangeM, full: pl.full, meanL: pl.full ? 1 : 0 } : G.linkRange(d);
    drawRange(d.lat, d.lng, range.full ? range.m : 0); // 0 clears the circle

    const vg = G.graph(d.id, engine.getData());
    const g = pl ? { ...vg, inc: pl.inc, out: pl.out, extra: 0, links: pl.inc + pl.out } : vg;
    const en = G.energy(d);
    const mt = G.mitigation(d, g.links);
    const resos = d.resonators.filter(Boolean);
    const mods = d.mods.filter(Boolean);
    const dash = '<span class="pd-dash">—</span>';
    const reference = referencePhotos.read(d);
    const parts = [photoRewardNotice(d, reference)];

    // own keys to this portal: free ones can be spent on a link, the rest sit
    // in capsules (the breakdown in the tooltip). "—" only once the whole key
    // set is in; "…" while it loads, "?" if it couldn't be loaded.
    const k = keys.get(d.id);
    const keyCell = k
      ? [`${k.qty}` + (k.inCaps ? ` <span class="pd-muted">(${k.inCaps} в капс.)</span>` : ''),
        `свободных ${k.free}, в капсулах ${k.inCaps}`]
      : keys.ready ? [dash, 'ключей нет']
      : keys.state === 'loading' ? ['<span class="pd-muted">…</span>', 'ключи загружаются']
      : keys.state === 'partial' ? [dash, 'показаны не все ключи']
      : ['<span class="pd-muted">?</span>', 'ключи не загрузились'];

    // stats: 8 figures in two columns of 4 (the grid fills column-first); the
    // energy is not here — the resonator rose holds it in its centre
    const rows = [
      ['Ключи', ...keyCell],
      ['Владелец', d.owner ? agentLink(d.owner, { color: col }) : dash, d.owner || ''], // a long nickname is cut: whole in the tooltip
      ['AP за снос', String(G.destroyAp(d, g))],
      ['Линки', `${g.inc} вх / ${g.out} исх` +
        (g.extra ? ` <span class="pd-approx" title="рёбра полей, которых нет среди загруженных линков">+${g.extra}</span>` : '')],
      ['Защита', mt.total ? `${mt.total}%` : dash, mitigationTip(mt, g.links, !pl)],
      ['Дальность', range.meanL > 0 ? (range.full ? fmtDist(range.m) : `<s>${fmtDist(range.m)}</s>`) : dash],
      ['Хаки', `${G.hacks(d)} · ${G.cooldownS(d)}с`],
      ['Поля', String(g.fields)],
    ];
    const photo = d.photoUrl || (reference?.status === 'found' ? reference.preview : '');
    const thumb = photoThumbnail(photo);
    parts.push('<div class="pd-top">' + thumb + '<div class="pd-stats">' + rows.map(([k, v, tip]) =>
      `<div class="pd-st"${tip ? ` title="${esc(tip)}"` : ''}><span class="pd-sk">${k}</span><span class="pd-sv">${v}</span></div>`).join('') + '</div></div>');

    // mod slots: 4 fixed columns, label coloured by rarity, owner underneath
    parts.push(`<div class="pd-h">Моды ${mods.length}/4</div>`);
    parts.push('<div class="pd-slots">' + d.mods.map((m) => {
      if (!m) return '<div class="pd-slot"><div class="pd-slabel pd-ph"></div><div class="pd-sowner"></div></div>';
      const s = m.spec, rr = RARITY[s.rarity];
      const tip = `${s.name || s.type}${rr ? ' · ' + rr.name : ''}\n${modStats(s)}`;
      const short = MOD_SHORT[s.type] || String(s.type || '?').slice(0, 2).toUpperCase();
      return '<div class="pd-slot">' +
        `<div class="pd-slabel" style="background:${rr ? rr.color : '#6b7683'}" data-tip="${esc(tip)}">${esc(short)}</div>` +
        `<div class="pd-sowner" title="${esc(m.owner || '')}">${agentLink(m.owner)}</div></div>`;
    }).join('') + '</div>');

    // resonators: a compass rose — each slot at its bearing, the chip's fill
    // height is that resonator's XM, the centre holds the portal total
    parts.push(`<div class="pd-h">Резонаторы ${resos.length}/8</div>`);
    if (resos.length) {
      parts.push('<div class="pd-rose">' + ROSE.map((slot) => {
        if (slot === null) {
          return '<div class="pd-rcore">' + (en.max
            ? `<b>${fmtK(en.cur)} / ${fmtK(en.max)}</b><span>${Math.round(en.pct)}%</span>` : '') + '</div>';
        }
        const r = d.resonators[slot], dir = SLOT_DIR[slot];
        if (!r) return `<div class="pd-rchip pd-ph" data-tip="${dir} · пусто"></div>`;
        const p = G.resoPct(r);
        const fill = p != null && p <= GAME.weakResoPct ? '#ff5d73' : col;
        // level and owner are on the chip; the tip has what doesn't fit — how
        // far out it stands (hover/tap also draws it on the map) and its XM
        const tip = `${dir}` + (r.distM != null ? ` · ${Math.round(r.distM)} м` : '') +
          ` · ${r.xm.cur}/${r.xm.max}` + (p != null ? ` (${Math.round(p)}%)` : '');
        return `<div class="pd-rchip" style="border-color:${col}"` + (r.distM != null ? ` data-slot="${slot}"` : '') +
          ` data-tip="${esc(tip)}">` +
          `<span class="pd-rfill" style="height:${p == null ? 0 : Math.round(p)}%;background:${fill}"></span>` +
          `<span class="pd-rlvl">${r.level}</span>` +
          `<span class="pd-rown">${r.owner ? agentLink(r.owner) : '—'}</span></div>`;
      }).join('') + '</div>');
    } else parts.push('<div class="pd-muted">не установлены</div>');

    // coords (+ copy) · share link · route · portal in Netgress
    if (ll(d)) {
      const share = `${location.origin}${location.pathname}${portalHash(d.id)}`;
      parts.push(coordinateRow(d,
        ` · <a class="pd-share" href="${esc(share)}">ссылка</a>` +
        ' · ' + routeLink(d) +
        ` <a class="pd-netgress" href="https://netgress.ru/portal/${encodeURIComponent(d.id)}" target="_blank" rel="noopener"` +
        ` aria-label="Открыть портал в Netgress" title="Открыть портал в Netgress">` +
        `<img src="${import.meta.env.BASE_URL}netgress.png" width="20" height="20" alt=""></a>`));
    }

    tapped = null; hideTip(); clearReso(); // the chips are rebuilt below
    bodyEl.innerHTML = histMode ? histView() : parts.join('');
    bodyEl.querySelector('.pd-thumb img')?.addEventListener('error', (e) => {
      e.target.parentElement.remove();
      if (reference?.status !== 'found' || !e.target.src) return;
      referencePhotos.failThumbnail(d, reference.preview);
      if (shown === d && !panel.hidden && !histMode && cur?.id === d.id) render(shown);
    });
    if (focusReference) bodyEl.querySelector('.pd-photo-reference')?.focus({ preventScroll: true });
    if (narrow.matches && sheet === 'low') setSheet('low'); // the figures are in: fit them
  }

  return { openPortal, openExternalPortal, close };
}
