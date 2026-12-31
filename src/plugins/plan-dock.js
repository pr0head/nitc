// Where the planning stands on the map: the tools, the hint strip and the dock —
// the one panel of the open place (or of «Параметры»), under one head. On a wide
// screen the dock is a column on the left; on an upright phone a sheet at the
// bottom, with the tools in it. --dock-h and --strip-h are what they take from the
// bottom, and the rest of the page keeps clear of it; --feed-left and --feed-top are where the open COMM
// begins on a wide one, beside and under all of this. Styles: plan-dock.css.
//
// A portal card takes the room first: the dock hides while the card leaves no
// place for the whole of it, the strip gets narrower (plan-state.js, roomBy).
//
// What happened to the plan is said here too, where the player looks: under the
// head of the dock, atop the strip, or at the top of the map when neither shows.
// What the watching has noticed comes by itself, so it pushes nothing the player may be
// about to press: it lies over the free part of the map.
import L from 'leaflet';
import './plan-dock.css';
import { MAP } from '../config.js';
import { portalZoom } from '../map/portal-zoom.js';
import { bus } from '../state/bus.js';
import { narrow } from '../ui/phone.js';
import { cardFits, feedBy, roomBy } from './plan-state.js';

const low = matchMedia('(max-height: 500px) and (min-width: 561px)'); // a phone on its side
const touch = matchMedia('(pointer: coarse)');
const TINY = 340; // less than this over the keyboard: only the field and the list, over the top row
const EDGE = 10, GAP = 8, WIDE = 360, LOW = 330;
const MOST = 0.8; // of a plan in sight: enough not to zoom out for the rest
const WORD = 340, LEAST = 220, RIGHT = 60; // of what the watching says: as wide, no narrower; the buttons of the map on the right
const PRESSED = 'button, select, input, textarea, a[href], summary, label, [role=button], [data-act]';
const FOLD = 'nitc.lp.fold'; // the linking stays folded between visits

export function createPlanDock({ container, map }) {
  const vars = document.documentElement.style;
  const make = (cls, html = '') => {
    const el = document.createElement('div');
    el.className = cls; el.hidden = true; el.innerHTML = html;
    container.append(el);
    return el;
  };
  const SAID = '<div class="plan-said" role="status" hidden></div>';
  const tools = make('plan-tools');
  const strip = make('plan-strip', SAID);
  const dock = make('plan-dock', '<div class="ui-head"><b class="ui-title"></b>' +
    '<button type="button" class="ui-icon ui-fold"></button><button type="button" class="ui-icon plan-dock-x" title="Закрыть" aria-label="Закрыть">×</button></div>' +
    SAID + '<div class="plan-dock-body"></div>');
  const note = make('plan-note', SAID), word = make('plan-note plan-word', SAID);
  const head = dock.querySelector('.ui-head'), title = dock.querySelector('.ui-title'), body = dock.querySelector('.plan-dock-body');
  const fold = dock.querySelector('.ui-fold');

  // key → {el, title, head, onFold}: the tools and «Параметры», which come later, at least by name.
  // 'make', the steps of a new plan, has the strip alone
  const bare = document.createElement('div');
  const contents = new Map([['draw', { el: bare, title: 'Рисунок' }], ['params', { el: bare, title: 'Параметры' }]]);
  const beside = () => key === 'params'; // it stands by the tools
  let key = null, filled = false, shut = () => {};
  const folded = new Set();
  try { if (localStorage.getItem(FOLD) === '1') folded.add('run'); } catch {}

  function setFold(on) {
    if (on) folded.add(key); else folded.delete(key);
    if (key === 'run') try { localStorage.setItem(FOLD, on ? '1' : '0'); } catch {}
    contents.get(key)?.onFold?.(on);
    paint(); place();
  }
  head.addEventListener('click', (e) => {
    if (e.target.closest('.plan-dock-x')) shut();
    // the fold button, or anywhere on a folded head
    else if (e.target.closest('.ui-fold') || (folded.has(key) && !e.target.closest('button'))) setFold(!folded.has(key));
  });

  // the content of the open place under the head
  function paint() {
    const now = contents.get(key), shutFold = folded.has(key);
    for (const c of contents.values()) if (c.el !== now?.el) c.el.hidden = true;
    if (now) now.el.hidden = false;
    title.textContent = now?.title ?? ''; title.hidden = !!now?.head;
    for (const c of contents.values()) if (c.head && c !== now) c.head.remove();
    if (now?.head && now.head.parentNode !== head) title.after(now.head);
    dock.classList.toggle('folded', shutFold);
    fold.textContent = shutFold ? '▴' : '▾';
    fold.title = shutFold ? 'Развернуть' : 'Свернуть';
    fold.setAttribute('aria-label', fold.title);
    fold.setAttribute('aria-expanded', String(!shutFold));
    dock.querySelector('.plan-dock-x').hidden = !beside() || !narrow.matches;
  }

  // ---- what is said ----
  const said = { notice: null, flash: null }, heard = { sky: null }, timers = {}; // sky: what the watching has noticed
  // {text, err, button: {label, onClick}} for ms; null takes it back
  function say(slot, what, ms = 0) {
    clearTimeout(timers[slot]);
    (slot in heard ? heard : said)[slot] = what;
    if (what && ms) timers[slot] = setTimeout(() => say(slot, null), ms);
    place();
  }
  // an undo offered with a message is of that one edit: what comes next takes it back
  function retract() { if (said.flash?.button) say('flash', null); }
  function put(box, list) {
    box.hidden = !list.length;
    box.replaceChildren(...list.map(({ text, err, button }) => {
      const row = document.createElement('p'), line = document.createElement('span');
      line.textContent = text;
      row.append(line);
      row.classList.toggle('err', !!err);
      if (button) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = button.label;
        b.addEventListener('click', button.onClick);
        row.append(b);
      }
      return row;
    }));
  }
  let shownIn = null, shownWhat = '';
  function speak(where) {
    const now = Object.values(said).filter(Boolean), print = JSON.stringify(now);
    if (where === shownIn && print === shownWhat) return;
    if (shownIn && shownIn !== where) shownIn.querySelector('.plan-said').hidden = true;
    shownIn = where; shownWhat = print;
    put(where.querySelector('.plan-said'), now);
  }
  // No room between the panel and the card: over one of the two, as low as nothing to be pressed is under it, → how far from the bottom.
  // There is no such place: at the bottom, and a press on the text goes no further
  function over() {
    const box = container.getBoundingClientRect(), w = word.offsetWidth, h = word.offsetHeight, most = container.clientHeight - EDGE - h;
    const keys = [...document.querySelectorAll(PRESSED)].filter((el) => !word.contains(el)).map((el) => el.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0)
      .map((b) => ({ left: b.left - box.left, right: b.right - box.left, from: box.bottom - b.bottom, to: box.bottom - b.top })).sort((a, b) => a.from - b.from);
    for (const left of [EDGE, Math.min(cardLeft() ?? EDGE, container.clientWidth - EDGE - w)]) {
      let up = EDGE;
      for (const k of keys) if (k.left < left + w && k.right > left && k.from < up + h && k.to > up) up = k.to + 2;
      if (up <= most) return { left, up };
    }
    return { left: EDGE, up: EDGE };
  }
  // Over the map: beside what stands on the left, up to the card; under what stands at the top there. The strip may have the same button already
  let wordOf = null, wordSame = false;
  function voice(card) {
    const { sky } = heard, same = !strip.hidden && [...strip.querySelectorAll('.ps-row button')].some((b) => b.textContent === sky?.button?.label);
    if (sky !== wordOf || same !== wordSame) { wordOf = sky; wordSame = same; put(word.querySelector('.plan-said'), sky ? [same ? { text: sky.text } : sky] : []); }
    word.hidden = !sky;
    if (!sky) return;
    const upright = narrow.matches, shown = (el) => el && !el.hidden && el.offsetWidth > 0;
    const left = upright ? EDGE : Math.max(EDGE, ...[tools, dock, tall() && strip].filter(shown).map((el) => right(el) + GAP));
    const width = Math.min(WORD, (upright || card == null ? container.clientWidth - RIGHT : card - GAP) - left), low = width < LEAST;
    const { style } = word;
    word.classList.toggle('over', low);
    style.left = (low ? EDGE : left) + 'px'; style.maxWidth = (low ? WORD : width) + 'px';
    style.top = low ? 'auto' : ''; style.bottom = '';
    if (low) { const at = over(); style.left = at.left + 'px'; style.bottom = at.up + 'px'; return; }
    const lies = (el) => shown(el) && el.offsetLeft < left + word.offsetWidth && right(el) > left && el.offsetTop < word.offsetTop + word.offsetHeight + GAP;
    for (const el of [note, container.querySelector('.trk-chip'), strip, container.querySelector('.sky-hour')]) {
      if (lies(el) && el.offsetTop + el.offsetHeight > word.offsetTop - GAP) style.top = el.offsetTop + el.offsetHeight + GAP + 'px';
    }
  }

  // ---- where ----
  // the left edge of the open portal card or of the tracker's window
  function cardLeft() {
    const at = [...document.querySelectorAll(narrow.matches ? '.pd:not([hidden])' : '.pd:not([hidden]), .trk-lm:not([hidden]) .lm-box')]
      .map((el) => el.getBoundingClientRect().left);
    return at.length ? Math.min(...at) - container.getBoundingClientRect().left : null;
  }
  const right = (el) => el.offsetLeft + el.offsetWidth;
  const dockWidth = () => (low.matches ? LOW : WIDE);
  const tall = () => strip.classList.contains('tall'); // with a list open
  // the keyboard over the page: a browser may leave the page as high as it was
  let typing = false;
  const covered = () => (typing && visualViewport ? Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop) : 0);
  function keyboard() {
    const kb = covered(), seen = innerHeight - kb;
    vars.setProperty('--kb-h', kb + 'px');
    const tiny = typing && seen < TINY;
    strip.classList.toggle('tiny', tiny);
    // what is left over the keyboard under the top row, or all of it
    strip.style.maxHeight = typing ? seen - (tiny ? 12 : 84) + 'px' : '';
    dock.style.maxHeight = kb ? seen - (seen < TINY ? 12 : 84) + 'px' : '';
  }
  let hold = false;
  function place() {
    if (hold) return;
    hold = true;
    const upright = narrow.matches, card = cardLeft();
    if (upright !== (tools.parentNode === body)) { if (upright) body.append(tools); else container.append(tools); paint(); }
    tools.hidden = key !== 'draw' && (!beside() || upright);
    const past = upright ? 0 : tools.hidden ? EDGE : right(tools) + GAP, left = beside() && !upright ? past : EDGE;
    const room = roomBy({ narrow: upright, card, width: container.clientWidth, dock: left + dockWidth(), strip: past, most: low.matches && !tall() ? Infinity : undefined });
    dock.hidden = key == null || key === 'make' || (key === 'draw' && !upright) || !room.dock || (typing && upright && key === 'draw');
    dock.style.left = upright ? '' : left + 'px';
    const talk = Object.values(said).some(Boolean);
    strip.hidden = (key !== 'draw' && key !== 'make') || !room.strip || !(filled || talk);
    strip.style.left = upright ? '' : past + 'px';
    strip.style.maxWidth = upright ? '' : room.strip + 'px';
    const where = key != null && room.dock && key !== 'draw' && key !== 'make' ? dock : strip.hidden ? note : strip;
    speak(where);
    note.hidden = where !== note || !talk;
    const chip = container.querySelector('.trk-chip:not([hidden])');
    // beside the tools, if they stand there, up to the card
    note.style.left = tools.hidden || upright ? '' : past + 'px';
    note.style.maxWidth = tools.hidden || upright || card == null ? '' : card - past - GAP + 'px';
    note.style.top = !note.hidden && chip?.offsetTop < 120 ? chip.offsetTop + chip.offsetHeight + GAP + 'px' : '';
    dock.classList.toggle('no-card', !fitsCard());
    voice(card);
    keyboard();
    measure();
    hold = false;
  }
  function measure() {
    vars.setProperty('--dock-h', (narrow.matches && dock.offsetHeight ? dock.offsetHeight + covered() : 0) + 'px');
    const under = narrow.matches || (low.matches && !tall());
    vars.setProperty('--strip-h', (under && strip.offsetHeight ? strip.offsetHeight + GAP + covered() : 0) + 'px');
    const box = (el) => ({ right: right(el), bottom: el.offsetTop + el.offsetHeight }), seen = (list) => list.filter((el) => el && !el.hidden && el.offsetWidth > 0).map(box);
    const feed = feedBy({ columns: seen([tools, dock, tall() && strip]), lines: seen([!tall() && strip, note, !word.classList.contains('over') && word]) });
    vars.setProperty('--feed-left', feed.left + 'px'); vars.setProperty('--feed-top', feed.top + 'px');
  }
  // whether a portal card would stand beside the dock as it is now
  const fitsCard = () => cardFits({ narrow: narrow.matches, width: container.clientWidth, dock: EDGE + dockWidth() });

  addEventListener('resize', () => { paint(); place(); });
  // a field of the sheet stays in sight as the keyboard comes
  visualViewport?.addEventListener('resize', () => { if (!typing) return; place(); if (dock.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: 'nearest' }); });
  bus.on('portalCardBox', place);
  const sized = new ResizeObserver(measure);
  for (const el of [tools, dock, strip, note, word]) sized.observe(el);
  requestAnimationFrame(() => { // the rest of the page is there by now
    const seen = new MutationObserver(place);
    for (const el of document.querySelectorAll('.pd, .trk-lm, .trk-chip, .sky-hour')) seen.observe(el, { attributes: true, attributeFilter: ['hidden'] });
    place();
  });

  // the map's part left free, in its pixels
  function free() {
    const m = container.getBoundingClientRect(), card = cardLeft();
    const f = { l: 16, t: tools.offsetParent && !narrow.matches ? tools.offsetTop : 70, r: (narrow.matches ? null : card) ?? m.width, b: m.height - 16 };
    f.r -= 16;
    const box = (el) => (el?.offsetHeight ? el.getBoundingClientRect() : null);
    const d = box(dock), s = box(strip), t = box(tools), sheet = narrow.matches ? box(document.querySelector('.pd')) : null;
    if (narrow.matches || (low.matches && s && !tall())) f.b = Math.min(f.b, (s ?? d ?? sheet ?? { top: m.bottom }).top - m.top - 12);
    if (!narrow.matches) f.l = Math.max(f.l, ...[d, t, tall() && s].filter(Boolean).map((r) => r.right - m.left + 16));
    return f;
  }
  // a point into the middle of the free part, whichever way the map is turned
  function center({ lat, lng }, zoom = map.getZoom()) {
    const f = free(), size = map.getSize(), mid = size.divideBy(2);
    // the same step on screen is the same in projected pixels at any zoom
    const now = map.getZoom(), at = (p) => map.project(map.containerPointToLatLng(p), now);
    const shift = f.r - f.l < 80 || f.b - f.t < 80 ? null : at([(f.l + f.r) / 2, (f.t + f.b) / 2]).subtract(at(mid));
    map.setView(shift ? map.unproject(map.project([lat, lng], zoom).subtract(shift), zoom) : [lat, lng], zoom);
  }
  // The portal the player goes to, near enough to tell it from the others. keep: the map comes to it by itself, so
  // the zoom stays if portals are shown at it
  function toPortal(p, { keep = false } = {}) {
    // as in fit()
    if (map._animatingZoom) { map.once('moveend', () => toPortal(p, { keep })); return; }
    center(p, keep && map.getZoom() >= MAP.minPortalZoom ? map.getZoom() : portalZoom(map, p));
  }
  // the share of the points in the free part f, were the point `middle` in the middle of it at that zoom
  function shareSeen(points, middle, zoom, f) {
    const now = map.getZoom(), at = (x, y) => map.project(map.containerPointToLatLng([x, y]), now), o = at(0, 0), [u, v] = [at(100, 0).subtract(o), at(0, 100).subtract(o)]; // the map may be turned
    const mid = map.project(middle, zoom), seen = points.filter((p) => {
      const d = map.project(p, zoom).subtract(mid);
      return Math.abs(d.x * u.x + d.y * u.y) / 100 <= (f.r - f.l) / 2 && Math.abs(d.x * v.x + d.y * v.y) / 100 <= (f.b - f.t) / 2;
    });
    return seen.length / points.length;
  }
  // points into the free part, or into all of the map when next to nothing is free. minZoom: no farther out than
  // that if most of `spots` are in sight then, `middle` in the middle and the rest where it comes
  function fit(points, { maxZoom = 17, pad = 0, minZoom = 0, spots = points, middle = spots[0], ...options } = {}) {
    if (!points.length) return;
    // a zoom under way would end where it was going, whatever is asked meanwhile
    if (map._animatingZoom) { map.once('moveend', () => fit(points, { maxZoom, pad, minZoom, spots, middle, ...options })); return; }
    const size = map.getSize(), now = free();
    const f = now.r - now.l < 40 || now.b - now.t < 40 ? { l: 16, t: 70, r: size.x - 16, b: size.y - 16 } : now;
    const all = points.map((p) => (Array.isArray(p) ? p : [p.lat, p.lng]));
    if (minZoom && map.getBoundsZoom(L.latLngBounds(all), false, L.point(size.x - f.r + f.l + 2 * pad, size.y - f.b + f.t + 2 * pad)) < minZoom
      && shareSeen(spots, middle, minZoom, f) >= MOST) { center(middle, minZoom); return; }
    map.fitBounds(all, {
      paddingTopLeft: [f.l + pad, f.t + pad], paddingBottomRight: [size.x - f.r + pad, size.y - f.b + pad], maxZoom, ...options,
    });
  }

  return {
    tools, strip, dock,
    // key: a place or 'params'; head: what stands in the head instead of the title;
    // onFold(folded): the player has folded it, or back
    add(name, content) {
      contents.set(name, content); content.el.hidden = true;
      if (content.el.parentNode !== body) body.append(content.el);
      if (name === key) paint();
    },
    // what is open: a key, 'draw' for the tools, 'make', null with the plan hidden
    open(name) {
      if (name !== key && name === 'params') folded.delete(name);
      key = name; paint(); place();
    },
    // the places in the head of the sheet
    lead(node) { if (node.parentNode !== head) head.prepend(node); },
    onClose(fn) { shut = fn; },
    // whether the strip has something to say by itself
    fill(on) { filled = on; place(); },
    // a list is open in the strip; its field has the focus
    tall(on) { strip.classList.toggle('tall', on); place(); },
    typing(on) { typing = on && touch.matches; place(); },
    say, retract, place, free, fit, setFold,
    get cardFits() { return fitsCard(); },
    get folded() { return folded.has(key); },
    center, toPortal,
    // whether the point is in the free part, or no more than `over` pixels out of it
    sees({ lat, lng }, over = 16) {
      const p = map.latLngToContainerPoint([lat, lng]), f = free();
      return p.x >= f.l - over && p.x <= f.r + over && p.y >= f.t - over && p.y <= f.b + over;
    },
    // the map is on its way: where a point is now says nothing
    get moving() { return !!(map._animatingZoom || map._panAnim?._inProgress); },
  };
}
