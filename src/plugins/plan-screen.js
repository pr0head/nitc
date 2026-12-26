// The planning on screen: the plan's plate in the top row (the name with the menu
// of the plan, the four places, × to hide), what of it is open, the keys and Back.
// The state is plan-state.js; the panels of the places stand by plan-dock.js.
//
// The row has little room on a narrow screen, so it gives way in steps
// (rowStep): the places as icons, the main menu as ☰ alone, the places in the
// menu of the plan. An upright phone keeps them in the head of the sheet.
import './plan-screen.css';
import { bus, tools } from '../state/bus.js';
import { prefs } from '../state/prefs.js';
import { plans } from './plans.js';
import { editText, newPlan, openPlans, sendPlan } from './plan-catalog.js';
import { fullName, TYPES } from './plan-format.js';
import { placeNote } from './sky-words.js';
import { deep, EMPTY, escapes, next, PLACES, rowStep } from './plan-state.js';
import { isDrawUndoKey } from './draw-history.js';
import { backClosed, backOpen } from '../ui/back.js';
import { narrow } from '../ui/phone.js';
import { esc } from '../ui/esc.js';

const svg = (body, size = 17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
// a stack of sheets
const PLANS = svg('<path d="M8 3h9a2 2 0 0 1 2 2v11"/><rect x="3" y="7" width="12" height="14" rx="2"/><path d="M6.5 12h5M6.5 16h3"/>', 16);
// the places: name and icon
const PLACE = {
  draw: ['Рисунок', svg('<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4zM14 6l4 4"/>')],
  sky: ['Небо', svg('<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z"/>')],
  ground: ['Земля', svg('<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/>')],
  run: ['Линковка', svg('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3A4.5 4.5 0 0 0 13 4.6l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3A4.5 4.5 0 0 0 11 19.4l1-1"/>')],
};
const CARET = '<span class="pb-caret"><svg width="9" height="6" viewBox="0 0 9 6" aria-hidden="true"><path d="M0 0h9L4.5 6z" fill="currentColor"/></svg></span>';

// what Escape leaves to its owner: a window, a list, a photo, the main menu, a
// field stack
const OVER = '.dlg, .lm:not([hidden]), .pd-lb:not([hidden]), .who .menu:not([hidden]), .leaflet-popup';

// dock: plan-dock.js, its head takes the places on an upright phone; getColor():
// the colour a plan pasted without its own takes; onState(state, was,
// ev): show what is open; look(whole): bring the map to the plan if it is out of
// sight, whole: in any case;
// undo(), clear(): of the drawing; layers: {name: {open(), close()}}, what
// Escape closes before the tool (plan-state.js, escapes)
export function createPlanScreen({ container, menu, dock, getColor, onState, look, undo, clear, layers = {} }) {
  const root = document.body.classList;
  let state = EMPTY;

  const bar = document.createElement('div');
  bar.className = 'plan-bar'; bar.hidden = true;
  bar.innerHTML = `<button type="button" class="pb-name" aria-haspopup="menu" aria-expanded="false"><span class="pb-place"></span><span class="pb-text"></span>${CARET}</button>` +
    '<button type="button" class="ui-icon pb-x" title="Скрыть план" aria-label="Скрыть план">×</button>' +
    '<div class="menu plan-menu" role="menu" hidden></div>';
  container.append(bar);
  const name = bar.querySelector('.pb-name'), list = bar.querySelector('.plan-menu'), cross = bar.querySelector('.pb-x');
  // one set of buttons, moving between the plate, its menu and the sheet's head
  const places = document.createElement('div');
  places.className = 'seg plan-places'; places.setAttribute('role', 'group'); places.setAttribute('aria-label', 'Место');
  places.innerHTML = PLACES.map((p) => `<button type="button" data-place="${p}">${PLACE[p][1]}<span>${PLACE[p][0]}</span><b></b></button>`).join('');
  places.addEventListener('click', (e) => {
    const place = e.target.closest('button')?.dataset.place;
    if (!place) return;
    closeMenu();
    // the lit one puts the tool away
    go({ type: 'place', place, tap: true });
  });

  // ---- the state ----
  const hide = () => go({ type: 'hide' }), home = () => go({ type: 'home' });
  function go(ev) {
    const was = state, got = next(state, ev);
    if (got.state === state) { if (got.catalog) openPlans({ color: getColor() }); return; }
    state = got.state;
    if (state.shown !== prefs.draw || state.place !== prefs.planPlace) prefs.set({ draw: state.shown, planPlace: state.place });
    if (state.shown && !was.shown) tools.activate('draw'); // closes any other open map tool
    if (!state.shown) { closeMenu(); tools.release('draw'); }
    tools.drawMode = state.shown && (!!state.tool || !!state.make);
    root.toggle('planning', state.shown);
    bar.hidden = !state.shown;
    for (const b of places.children) {
      b.classList.toggle('on', b.dataset.place === state.place);
      b.setAttribute('aria-pressed', String(b.dataset.place === state.place));
    }
    // the steps of a new plan have neither its places nor its menu yet
    bar.classList.toggle('pb-make', !!state.make);
    if (!!state.make !== !!was.make) { paintName(); name.disabled = !!state.make; cross.title = state.make ? 'Отменить' : 'Скрыть план'; cross.setAttribute('aria-label', cross.title); }
    layout();
    onState(state, was, ev);
    // Back: the upper entry first, a deep one put back while there is more to leave
    if (!deep(state)) backClosed(home);
    if (state.shown) backOpen(hide, { stays: true }); else backClosed(hide);
    if (deep(state)) backOpen(home, { stays: true });
    if (got.look) look(got.look === 'whole');
    if (got.catalog) openPlans({ color: getColor() });
  }
  bus.on('toolActivated', (n) => { if (n !== 'draw' && state.shown) hide(); });
  bus.on('planShow', ({ id, same, made, added }) => go({ type: made ? 'new' : 'open', id, same, added }));
  bus.on('planMake', ({ type }) => go({ type: 'make', plan: type }));
  bus.on('planForked', ({ to, moved }) => { if (moved) go({ type: 'forked', id: to }); });

  menu.add({ icon: PLANS, label: 'Планы', onClick: () => go({ type: 'plans' }) });
  cross.addEventListener('click', () => (state.make ? go({ type: 'cancel' }) : hide()));

  // ---- the menu of the plan ----
  const ITEMS = [
    ['Все планы', () => openPlans({ color: getColor() })],
    ['Новый план', newPlan],
    null,
    ['Переименовать', () => editText(state.planId)],
    ['Заметка для команды', () => editText(state.planId, 'note')],
    ['Дублировать', () => plans.duplicate(state.planId)],
    ['Отправить план', () => sendPlan(state.planId), true],
    null,
    ['Очистить рисунок', clear, true],
  ];
  const buttons = ITEMS.map((it) => {
    const el = document.createElement(it ? 'button' : 'div');
    el.className = it ? 'menu-item' : 'menu-sep';
    list.append(el);
    if (!it) return null;
    el.type = 'button'; el.setAttribute('role', 'menuitem'); el.textContent = it[0];
    el.addEventListener('click', () => { closeMenu(); it[1](); });
    return el;
  });
  function closeMenu() {
    if (list.hidden) return;
    list.hidden = true; name.setAttribute('aria-expanded', 'false');
    backClosed(closeMenu);
  }
  function openMenu() {
    const empty = !plans.active()?.shapes.length;
    ITEMS.forEach((it, i) => { if (it) buttons[i].disabled = !!it[2] && empty; });
    list.hidden = false; name.setAttribute('aria-expanded', 'true');
    backOpen(closeMenu);
  }
  name.addEventListener('click', () => (list.hidden ? openMenu() : closeMenu()));
  document.addEventListener('click', (e) => { if (!list.hidden && !bar.contains(e.target)) closeMenu(); }, true);

  // ---- the keys ----
  const open = { menu: { open: () => !list.hidden, close: closeMenu }, ...layers };
  document.addEventListener('keydown', (e) => {
    if (!state.shown || document.querySelector(OVER)) return;
    if (isDrawUndoKey(e)) {
      if (state.place === 'draw') { e.preventDefault(); undo(); }
      return;
    }
    if (e.key !== 'Escape') return;
    const what = escapes(state, Object.fromEntries(Object.entries(open).map(([k, layer]) => [k, layer.open()])));
    if (!what) return;
    e.stopPropagation();
    if (what === 'home') home(); else open[what].close();
  }, true); // ahead of the handlers that would close something else too

  // ---- the row ----
  function paintName() {
    const p = plans.active(), fresh = state.make && !state.make.change;
    if (!p && !fresh) return;
    name.querySelector('.pb-text').innerHTML = fresh ? `<em>Новый план<i> · </i></em><b>${TYPES[state.make.type]}</b>` : `<em>${TYPES[p.type]}<i> · </i></em><b>${esc(p.name)}</b>`;
    const unsaved = plans.unsaved.length > 0 && !fresh;
    name.classList.toggle('pb-unsaved', unsaved);
    name.title = unsaved ? 'План не сохранён: нет места' : fresh ? '' : fullName(p);
    layout();
  }
  function layout() {
    if (!state.shown) { root.remove('plan-short'); return; }
    const who = container.querySelector('.who'), layers = container.querySelector('.toolbar');
    if (!layers) return;
    const right = layers.getBoundingClientRect().left - container.getBoundingClientRect().left;
    let step = 2;
    if (!narrow.matches) {
      // everything at its full width, whatever the row shows now
      root.remove('plan-short');
      const full = who.offsetWidth, [words, icons] = widths();
      root.add('plan-short');
      step = rowStep({ menu: full, short: who.offsetWidth, words, icons, right });
    }
    root.toggle('plan-short', step > 1);
    // the plate without its places: an upright phone has them in the sheet
    const bare = step === 3 && !narrow.matches;
    bar.classList.toggle('pb-bare', bare);
    name.querySelector('.pb-place').innerHTML = bare ? PLACE[state.place][1] : '';
    places.classList.toggle('icons', step > 0 && !bare);
    if (narrow.matches) dock.lead(places);
    else if (bare) { if (places.parentNode !== list) list.prepend(places); }
    else if (places.parentNode !== bar) cross.before(places);
    const left = who.offsetLeft + who.offsetWidth + 8;
    bar.style.left = left + 'px';
    bar.style.maxWidth = right - 8 - left + 'px';
    bar.style.width = narrow.matches ? right - 8 - left + 'px' : '';
    // the name goes before the type: a row too short for both keeps the name
    const text = name.querySelector('.pb-text');
    bar.classList.remove('pb-tight');
    bar.classList.toggle('pb-tight', !narrow.matches && text.scrollWidth > text.clientWidth);
  }
  // the plate without the name, by words and by icons: of a copy, out of sight
  let sizes = null;
  function widths() {
    if (sizes) return sizes;
    const copy = places.cloneNode(true);
    copy.style.cssText = 'position:absolute;visibility:hidden';
    container.append(copy);
    const own = cross.offsetWidth + 18; // ×, the paddings and the gaps
    copy.classList.remove('icons');
    const words = copy.offsetWidth + own;
    copy.classList.add('icons');
    sizes = [words, copy.offsetWidth + own];
    copy.remove();
    return sizes;
  }
  // what waits at the places, see onCounts() of draw-crosses.js: the crossings of the plan with itself, the questions
  // of the sky; "?": not all of its place has been looked at
  let shown = '', last = null, watched = null; // watched: 'on', 'held' in a pause, null: the plan isn't
  function live(state) { watched = state; places.querySelector('[data-place=sky]').classList.toggle('live', state === 'on'); if (last) { shown = ''; counts(last); } }
  function counts(what) {
    last = what;
    const now = JSON.stringify(what), { own, open, unchecked, empty } = what;
    if (now === shown) return;
    shown = now;
    const cap = (n) => (n > 99 ? '99+' : n), said = () => [...places.querySelectorAll('b')].map((b) => b.textContent).join('|'), was = said();
    const set = (place, text, note) => {
      const b = places.querySelector(`[data-place=${place}]`), title = [PLACE[place][0], note].filter(Boolean).join('. ');
      b.querySelector('b').textContent = text;
      b.title = title; b.setAttribute('aria-label', title);
    };
    set('draw', own ? '×' + cap(own) : '', own && `Линки плана пересекают друг друга: ${own}`);
    set('sky', (open ? cap(open) : '') + (unchecked ? '?' : ''), [!empty && placeNote(what), watched && (watched === 'on' ? 'Слежение включено' : 'Слежение на паузе')].filter(Boolean).join('. '));
    set('ground', ''); set('run', '');
    // as wide as before: the row is measured anew at a cost
    if (said() !== was || !sizes) { sizes = null; layout(); }
  }
  places.querySelector('[data-place=draw] b').className = 'own';
  bus.on('plansChanged', paintName);
  bus.on('portalCardBox', layout);
  addEventListener('resize', layout);
  requestAnimationFrame(() => { // the rest of the page is there by now
    const seen = new MutationObserver(layout);
    // both move the layers button
    for (const el of document.querySelectorAll('.pd, .trk-lm')) seen.observe(el, { attributes: true, attributeFilter: ['hidden'] });
    seen.observe(container.querySelector('.who__me'), { childList: true });
    layout();
  });

  return {
    go, counts, live,
    get state() { return state; },
    // the page is ready: what it was left with
    start() { go({ type: 'start', draw: prefs.draw, place: prefs.planPlace, id: plans.active()?.id ?? null }); paintName(); },
  };
}
