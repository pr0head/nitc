// Agent tracker: where agents were in the last hours, drawn from the COMM
// events already loaded (state/tracks.js). Switched per faction by the
// "Агенты" row of the layers matrix; hidden below TRACK.minZoom (kept, not
// dropped).
//   pin   — an agent's last place, faction colour, fading with age; agents
//           last seen at one portal share a pin with a count; from
//           TRACK.labelZoom the nickname stands over it (freshest, "+N" more)
//   trail — dashed line through the agent's places, one colour, thinner and
//           paler in four age steps
//   click — a window: each agent there, the portal now and all places before
//           (a scrolling block), one line each: clock time (how long ago in
//           the tooltip), portal, what was done there;
//           with a mouse it docks in the portal card's place without a
//           shade (under or beside an open card), and hovering a place
//           rings it on the map without moving it (a place out of sight
//           says so); a click on the row brings it into view and keeps the
//           ring, a click on the portal's name opens the portal too, and
//           the window stays
//   focus — one agent's trail stands out, the rest dim (from the window or
//           the agent card); a chip on the map names them
//           (opens their card) and clears it
import L from 'leaflet';
import { createMapPane } from '../map/panes.js';
import './tracker.css';
import { MAP, TRACK } from '../config.js';
import { tracks, ago } from '../state/tracks.js';
import { bus, tools } from '../state/bus.js';
import { fcol } from '../map/render.js';
import { geodesicPath } from '../map/geo.js';
import { portalZoom } from '../map/portal-zoom.js';
import { createListModal } from '../ui/dialog.js';
import { coarsePointer } from '../ui/toolbar.js';
import { agentLink } from '../ui/agent-card.js';
import { esc } from '../ui/esc.js';
import { KIND_LABEL } from '../ui/events.js';
import { newYearOn } from '../ui/new-year.js';

const BUCKETS = 4;
const OPEN_ZOOM = MAP.minPortalZoom; // an agent's last place: where portals are visible
const pin = (col) =>
  '<svg width="20" height="28" viewBox="0 0 20 28"><path d="M10 27S2 16.5 2 10a8 8 0 0 1 16 0c0 6.5-8 17-8 17z" ' +
  `fill="${col}" stroke="#000" stroke-width="1.3"/><circle cx="10" cy="10" r="3.2" fill="#000" fill-opacity=".45"/></svg>`;
// New Year: the same pin in a Santa hat, outlined white — the season's base
// map is dark, and a round shape would pass for the portal under it
const hatPin = (col) =>
  '<svg width="20" height="34" viewBox="0 0 20 34">' +
  `<path d="M10 33S2 22.5 2 16a8 8 0 0 1 16 0c0 6.5-8 17-8 17z" fill="${col}" stroke="#fff" stroke-width="1.4"/>` +
  '<circle cx="10" cy="16.5" r="3" fill="#000" fill-opacity=".45"/>' +
  '<path d="M4.2 9.6C5 4.2 9 1 13.6 1.6c2 .3 3.2 2.2 3 5.2-1-1.5-2.6-1.9-3.8-1.1C11.6 6.6 11.4 8.4 11.4 9.6z" fill="#d32f2f"/>' +
  '<rect x="3" y="8.4" width="14" height="3.6" rx="1.8" fill="#f4f8ff" stroke="#000" stroke-opacity=".35" stroke-width=".6"/>' +
  '<circle cx="16.6" cy="6.8" r="1.9" fill="#f4f8ff" stroke="#000" stroke-opacity=".35" stroke-width=".6"/></svg>';
const lastOf = (a) => a.places[a.places.length - 1];
const pad = (v) => String(v).padStart(2, '0');
const hhmm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const X_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';

export function mountTracker(container, engine) {
  const map = engine.map;
  const pane = createMapPane(map, 'nitcTrack', 630, { upright: true, interactive: true });
  const geo = createMapPane(map, 'nitcTrackGeo', 630); // over portals, under the COMM highlight
  function updateOpacity() {
    const opacity = engine.prefs.layerOpacity.agents / 100;
    for (const layer of [pane, geo]) {
      layer.style.opacity = opacity;
      layer.style.visibility = opacity === 0 ? 'hidden' : '';
    }
  }
  updateOpacity();
  bus.on('layerOpacityChanged', ({ row }) => { if (row === 'agents') updateOpacity(); });
  const LINE = { pane: 'nitcTrackGeo', renderer: L.svg({ pane: 'nitcTrackGeo' }), interactive: false };
  const layer = L.layerGroup().addTo(map);
  const modal = createListModal('Трекер агента', 'trk-box');
  if (!coarsePointer) modal.el.classList.add('trk-lm');
  // With a mouse the window takes the portal card's place (tracker.css); an
  // open card keeps it, and the window goes under the card down to the
  // bottom-right controls when that leaves TRK_MIN_H, else to the card's left
  // under the toolbar (which steps left of the card); with neither, over it
  const TRK_MIN_H = 220, TRK_GAP = 8, TRK_LEFT_TOP = 60;
  let cardBox = null;
  function dock() {
    if (coarsePointer) return;
    const box = modal.el.querySelector('.lm-box');
    modal.el.style.paddingTop = modal.el.style.paddingRight = box.style.maxHeight = box.style.width = '';
    if (!cardBox) return;
    const brH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--br-h')) || 0;
    const below = innerHeight - 20 - brH - (cardBox.bottom + TRK_GAP); // the card's own bottom margin
    if (below >= TRK_MIN_H) {
      // one column with the card: its edges, its width
      modal.el.style.paddingTop = cardBox.bottom + TRK_GAP + 'px';
      modal.el.style.paddingRight = innerWidth - cardBox.right + 'px';
      box.style.width = cardBox.width + 'px';
      box.style.maxHeight = below + 'px';
    } else if (cardBox.left - TRK_GAP - (box.offsetWidth || 350) >= 16) {
      modal.el.style.paddingTop = TRK_LEFT_TOP + 'px';
      modal.el.style.paddingRight = innerWidth - cardBox.left + TRK_GAP + 'px';
    }
  }
  bus.on('portalCardBox', (r) => { cardBox = r; dock(); }); // on window resizes too
  const spot = L.layerGroup().addTo(map); // the hovered place
  let focus = null;  // focused agent key
  let atPin = [];    // agent keys of the open window

  const chip = document.createElement('div');
  chip.className = 'trk-chip'; chip.hidden = true;
  container.append(chip);
  L.DomEvent.disableClickPropagation(chip);
  chip.addEventListener('click', (e) => {
    if (e.target.closest('.trk-chip-x')) { setFocus(null); return; }
    const ag = e.target.closest('.ag-link');
    if (ag) { e.preventDefault(); bus.emit('openAgent', { id: ag.dataset.id, nick: ag.dataset.nick }); }
  });

  // a focused agent shows even when their faction's row is off
  const shown = (a) => a.key === focus || !!engine.prefs.filters.show.agents[a.faction];

  function draw() {
    layer.clearLayers();
    if (map.getZoom() < TRACK.minZoom) return;
    const now = Date.now(), split = TRACK.windowMs / BUCKETS;
    const labels = map.getZoom() >= TRACK.labelZoom;
    const list = tracks.all().filter(shown);

    for (const a of list) {
      const on = a.key === focus, dim = focus && !on;
      for (let i = 1; i < a.places.length; i++) {
        const from = a.places[i - 1].portal, to = a.places[i].portal;
        const b = Math.min(BUCKETS - 1, Math.floor((now - a.places[i].time) / split)); // age of the newer end
        L.polyline(geodesicPath([[from.lat, from.lng], [to.lat, to.lng]]), {
          ...LINE, color: TRACK.color, dashArray: '5,8',
          weight: 2 - 0.25 * b + (on ? 1 : 0), opacity: (1 - 0.2 * b) * (dim ? 0.25 : 1),
        }).addTo(layer);
      }
    }

    const at = new Map(); // portal id → agents last seen there, freshest first
    for (const a of list) {
      const id = lastOf(a).portal.id;
      if (!at.has(id)) at.set(id, []);
      at.get(id).push(a);
    }
    for (const group of at.values()) {
      group.sort((x, y) => lastOf(y).time - lastOf(x).time);
      const { portal, time } = lastOf(group[0]);
      const mine = group.some((a) => a.key === focus);
      const fresh = Math.max(0, 1 - (now - time) / TRACK.windowMs);
      const ny = newYearOn();
      const icon = L.divIcon({
        className: 'trk-pin',
        html: (ny ? hatPin : pin)(fcol(group[0].faction)) + (group.length > 1 ? `<span class="trk-n">${group.length}</span>` : '') +
          (labels ? `<span class="trk-nick" style="color:${fcol(group[0].faction)}">${esc(group[0].nick)}` +
            `${group.length > 1 ? ` <i>+${group.length - 1}</i>` : ''}</span>` : ''),
        iconSize: ny ? [20, 34] : [20, 28], iconAnchor: ny ? [10, 33] : [10, 27],
      });
      L.marker([portal.lat, portal.lng], {
        icon, pane: 'nitcTrack', keyboard: false, zIndexOffset: mine ? 1000 : 0,
        opacity: (0.3 + 0.7 * fresh) * (focus && !mine ? 0.4 : 1),
        title: group.map((a) => `${a.nick}, ${ago(lastOf(a).time, now)}`).join('\n'),
      }).on('click', () => {
        // drawing: the pin stands on a portal — let the click pick the portal
        if (tools.drawMode) { bus.emit('portalClick', { id: portal.id, name: portal.name, lat: portal.lat, lng: portal.lng }); return; }
        atPin = group.map((a) => a.key); pinned = null; ring(null); paintWindow(); modal.open(); dock();
      }).addTo(layer);
    }
  }

  // ---- the pin's window ----
  function portalLink(a, i) {
    const p = a.places[i].portal;
    const href = `#p=${encodeURIComponent(p.id)},${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
    return `<a class="trk-p" href="${esc(href)}" data-key="${esc(a.key)}" data-i="${i}">${esc(p.name || 'портал')}</a>`;
  }
  // what was done at a place, in order: "захват · линк → Target". A first
  // link comes as its own event beside the link: it only renames that link.
  function actions(place) {
    const firsts = new Set(place.actions.filter((x) => x.kind === 'first_link').map((x) => x.target?.id));
    const links = new Set(place.actions.filter((x) => x.kind === 'link_create').map((x) => x.target?.id));
    const parts = [];
    for (const x of place.actions) {
      if (x.kind === 'first_link' && links.has(x.target?.id)) continue;
      const label = KIND_LABEL[x.kind === 'link_create' && firsts.has(x.target?.id) ? 'first_link' : x.kind] || x.kind;
      parts.push(esc(label) + (x.target ? ' → ' + esc(x.target.name || 'портал') : ''));
    }
    const text = parts.join(' · ');
    return `<span class="trk-act" title="${text}">${text}</span>`;
  }

  // the places as the open window lists them: rows point into this by index.
  // The live tracks move on under it (new events, the oldest ageing out), so
  // looking a row up there would land on another place.
  let listed = new Map();
  const listedPortal = (el) => listed.get(el.dataset.key)?.[+el.dataset.i]?.portal;

  function paintWindow() {
    const now = Date.now();
    const list = atPin.map((k) => tracks.get(k)).filter(Boolean);
    listed = new Map(list.map((a) => [a.key, a.places]));
    if (!list.length) { modal.close(); return; }
    modal.setTitle(list.length === 1 ? 'Трекер агента' : `Агенты здесь: ${list.length}`);
    modal.list.innerHTML = list.map((a) => {
      const n = a.places.length;
      const before = [];
      for (let i = n - 2; i >= 0; i--) {
        const t = a.places[i].time;
        before.push(`<div class="trk-row"><span class="trk-t" title="${ago(t, now)}">${hhmm(t)}</span>` +
          `${portalLink(a, i)}${actions(a.places[i])}</div>`);
      }
      return '<div class="trk-ag">' +
        `<div class="trk-h">${agentLink(a.nick, { id: a.id, color: fcol(a.faction) })}` +
        `<span class="trk-t">${ago(a.places[n - 1].time, now)}</span></div>` +
        `<div class="trk-row trk-now">${portalLink(a, n - 1)}${actions(a.places[n - 1])}</div>` +
        (before.length ? `<div class="trk-sub">Ранее · ${before.length}</div><div class="trk-before">${before.join('')}</div>` : '') +
        `<button type="button" class="trk-btn" data-key="${esc(a.key)}">${a.key === focus ? 'Снять выделение' : 'Выделить след'}</button>` +
        '</div>';
    }).join('');
  }
  modal.list.addEventListener('click', (e) => {
    const ag = e.target.closest('.ag-link');
    if (ag) {
      e.preventDefault(); modal.close();
      bus.emit('openAgent', { id: ag.dataset.id, nick: ag.dataset.nick });
      return;
    }
    const pl = e.target.closest('.trk-p');
    if (pl) {
      e.preventDefault();
      const p = listedPortal(pl);
      if (!p) return;
      const portal = { id: p.id, name: p.name, lat: p.lat, lng: p.lng };
      if (coarsePointer) { // the window covers the map there: it makes way for the card
        ring(null); modal.close();
        map.setView([p.lat, p.lng], portalZoom(map, p));
        bus.emit('openPortal', { portal });
        return;
      }
      // a mouse: the window stays (it docks under the card) with the place
      // marked; the map moves only if the portal is out of sight — once the
      // card and the window have settled (the next frames)
      pinned = { key: pl.dataset.key, i: pl.dataset.i, p };
      markPinned(); ring(p);
      bus.emit('openPortal', { portal });
      requestAnimationFrame(() => requestAnimationFrame(() => bringIntoView(p, portalZoom(map, p))));
      return;
    }
    const b = e.target.closest('.trk-btn');
    if (b) { ring(null); modal.close(); setFocus(b.dataset.key === focus ? null : b.dataset.key); return; }
    // the rest of a row (mouse): show the place — pan it into view if it is
    // out of sight, and keep its ring; a second click lets it go
    const row = !coarsePointer && e.target.closest('.trk-now, .trk-row');
    const pp = row?.querySelector('.trk-p');
    const p = pp && listedPortal(pp);
    if (!p) return;
    const same = pinned && pinned.key === pp.dataset.key && pinned.i === pp.dataset.i;
    pinned = same ? null : { key: pp.dataset.key, i: pp.dataset.i, p };
    markPinned();
    if (!pinned) return;
    bringIntoView(p);
    row.classList.remove('trk-off');
    ring(p);
  });
  // a place out of sight (or the map zoomed out below `zoom`) → to the
  // middle of the map left of the windows (the tracker, an open card)
  function bringIntoView(p, zoom = 0) {
    const z = Math.max(map.getZoom(), zoom);
    if (z === map.getZoom() && inSight(p)) return;
    const mr = map.getContainer().getBoundingClientRect();
    const left = Math.min(modal.el.querySelector('.lm-box').getBoundingClientRect().left, cardBox ? cardBox.left : Infinity);
    const c = map.project([p.lat, p.lng], z).add([mr.width / 2 - (Math.min(left, mr.right) - mr.left) / 2, 0]);
    map.setView(map.unproject(c, z), z);
  }

  // hovering a place in the window rings it in the current view; only a
  // click moves the map
  function ring(p) {
    spot.clearLayers();
    if (!p) return;
    const ll = [p.lat, p.lng];
    L.circleMarker(ll, { ...LINE, radius: 14, color: TRACK.color, weight: 3, fill: false }).addTo(spot);
    L.circleMarker(ll, { ...LINE, radius: 4, color: TRACK.color, weight: 1, fillColor: TRACK.color, fillOpacity: 1 }).addTo(spot);
  }
  // on the map and clear of the windows over it (the tracker, an open card)
  function inSight(p) {
    const mr = map.getContainer().getBoundingClientRect();
    const pt = map.latLngToContainerPoint([p.lat, p.lng]);
    const x = mr.left + pt.x, y = mr.top + pt.y, M = 16;
    if (x < mr.left + M || x > mr.right - M || y < mr.top + M || y > mr.bottom - M) return false;
    const over = (r) => r && x > r.left - M && x < r.right + M && y > r.top - M && y < r.bottom + M;
    return !over(modal.el.querySelector('.lm-box').getBoundingClientRect()) && !over(cardBox);
  }
  // the place clicked in the window: its ring stays while the pointer is away
  let pinned = null; // { key, i, p }
  function markPinned() {
    modal.list.querySelectorAll('.trk-sel').forEach((x) => x.classList.remove('trk-sel'));
    if (!pinned) return;
    const a = modal.list.querySelector(`.trk-p[data-key="${CSS.escape(pinned.key)}"][data-i="${pinned.i}"]`);
    a?.closest('.trk-now, .trk-row')?.classList.add('trk-sel');
  }
  // closed any way (×, Esc, Back, a pick): the ring goes with the window
  new MutationObserver(() => { if (!modal.isOpen) { pinned = null; ring(null); } })
    .observe(modal.el, { attributes: true, attributeFilter: ['hidden'] });
  if (!coarsePointer) {
    modal.list.addEventListener('mouseover', (e) => {
      const row = e.target.closest('.trk-now, .trk-row');
      const a = row?.querySelector('.trk-p');
      const p = a ? listedPortal(a) : null;
      if (row) row.classList.toggle('trk-off', !!p && !inSight(p));
      ring(p || pinned?.p || null);
    });
    modal.list.addEventListener('mouseout', (e) => {
      const row = e.target.closest('.trk-now, .trk-row');
      if (row && !row.contains(e.relatedTarget)) row.classList.remove('trk-off');
    });
    modal.list.addEventListener('mouseleave', () => ring(pinned?.p || null));
  }

  // ---- focus ----
  function setFocus(key, { center = false } = {}) {
    const a = key ? tracks.get(key) : null;
    focus = a ? key : null;
    bus.emit('agentFocus', a ? { id: a.id, nick: a.nick, faction: a.faction } : null);
    chip.hidden = !a;
    if (a) {
      chip.innerHTML = `<span class="trk-chip-dot" style="border-color:${TRACK.color}"></span>` +
        agentLink(a.nick, { id: a.id, color: fcol(a.faction) }) +
        `<button type="button" class="trk-chip-x" title="Снять выделение">${X_ICON}</button>`;
    }
    if (a && center) {
      const p = lastOf(a).portal;
      map.setView([p.lat, p.lng], Math.max(map.getZoom(), OPEN_ZOOM));
    }
    draw();
  }
  // the agent card: by profile id or nickname; no track → nothing to show
  bus.on('focusAgent', (q) => {
    const a = q && tracks.find(q);
    setFocus(a ? a.key : null, { center: true });
  });

  bus.on('commEvents', (evs) => { if (tracks.add(evs)) draw(); });
  // only the agents row concerns the tracker; other filters leave it be
  let agentsWas = JSON.stringify(engine.prefs.filters.show.agents);
  bus.on('filtersChanged', (f) => {
    const now = JSON.stringify(f.show.agents);
    if (now !== agentsWas) { agentsWas = now; draw(); }
  });
  map.on('zoomend', draw);
  bus.on('newYearChanged', draw);
  // once a minute: drop what aged out of the window, refade the pins
  setInterval(() => {
    tracks.prune();
    if (focus && !tracks.get(focus)) setFocus(null); else draw();
  }, 60000);
}
