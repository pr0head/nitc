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
import { deep, EMPTY, escapes, next, rowStep } from './plan-state.js';
import { isDrawUndoKey } from './draw-history.js';
import { backClosed, backOpen } from '../ui/back.js';
import { narrow } from '../ui/phone.js';
import { esc } from '../ui/esc.js';

const svg = (body, size = 17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
// a stack of sheets
const PLANS = svg('<path d="M8 3h9a2 2 0 0 1 2 2v11"/><rect x="3" y="7" width="12" height="14" rx="2"/><path d="M6.5 12h5M6.5 16h3"/>', 16);
const CARET = '<span class="pb-caret"><svg width="9" height="6" viewBox="0 0 9 6" aria-hidden="true"><path d="M0 0h9L4.5 6z" fill="currentColor"/></svg></span>';

// what Escape leaves to its owner: a window, a list, a photo, the main menu, a
// field stack
const OVER = '.dlg, .lm:not([hidden]), .pd-lb:not([hidden]), .who .menu:not([hidden]), .leaflet-popup';

// getColor(): the colour a plan pasted without its own takes; onState(state, was,
// ev): show what is open; look(): bring the map to the plan if it is out of sight;
// undo(), clear(): of the drawing; layers: {name: {open(), close()}}, what
// Escape closes before the tool (plan-state.js, escapes)
export function createPlanScreen({ container, menu, getColor, onState, look, undo, clear, layers = {} }) {
  const root = document.body.classList;
  let state = EMPTY;

  const bar = document.createElement('div');
  bar.className = 'plan-bar'; bar.hidden = true;
  bar.innerHTML = `<button type="button" class="pb-name" aria-haspopup="menu" aria-expanded="false"><span class="pb-text"></span>${CARET}</button>` +
    '<button type="button" class="ui-icon pb-x" title="Скрыть план" aria-label="Скрыть план">×</button>' +
    '<div class="menu plan-menu" role="menu" hidden></div>';
  container.append(bar);
  const name = bar.querySelector('.pb-name'), list = bar.querySelector('.plan-menu');

  // ---- the state ----
  const hide = () => go({ type: 'hide' }), home = () => go({ type: 'home' });
  function go(ev) {
    const was = state, got = next(state, ev);
    if (got.catalog) { openPlans({ color: getColor() }); return; }
    state = got.state;
    if (state.shown !== prefs.draw || state.place !== prefs.planPlace) prefs.set({ draw: state.shown, planPlace: state.place });
    if (state.shown && !was.shown) tools.activate('draw'); // closes any other open map tool
    if (!state.shown) { closeMenu(); tools.release('draw'); }
    tools.drawMode = state.shown && !!state.tool;
    root.toggle('planning', state.shown);
    bar.hidden = !state.shown;
    onState(state, was, ev);
    layout();
    // Back: the upper entry first, a deep one put back while there is more to leave
    if (!deep(state)) backClosed(home);
    if (state.shown) backOpen(hide); else backClosed(hide);
    if (deep(state)) backOpen(home);
    if (got.look) look();
  }
  bus.on('toolActivated', (n) => { if (n !== 'draw' && state.shown) hide(); });
  bus.on('planShow', ({ id, same, made }) => go({ type: made ? 'new' : 'open', id, same }));
  bus.on('planForked', ({ to, moved }) => { if (moved) go({ type: 'forked', id: to }); });

  menu.add({ icon: PLANS, label: 'Планы', onClick: () => go({ type: 'plans' }) });
  bar.querySelector('.pb-x').addEventListener('click', hide);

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
    const p = plans.active();
    if (!p) return;
    name.querySelector('.pb-text').innerHTML = `<em>${TYPES[p.type]}<i> · </i></em><b>${esc(p.name)}</b>`;
    const unsaved = plans.unsaved.length > 0;
    name.classList.toggle('pb-unsaved', unsaved);
    name.title = unsaved ? 'План не сохранён: нет места' : fullName(p);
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
      bar.style.maxWidth = 'none'; name.hidden = true;
      root.remove('plan-short');
      const menuW = who.offsetWidth, words = bar.offsetWidth + 4;
      root.add('plan-short');
      step = rowStep({ menu: menuW, short: who.offsetWidth, words, icons: words, right });
      name.hidden = false;
    }
    root.toggle('plan-short', step > 1);
    const left = who.offsetLeft + who.offsetWidth + 8;
    bar.style.left = left + 'px';
    bar.style.maxWidth = right - 8 - left + 'px';
    bar.style.width = narrow.matches ? right - 8 - left + 'px' : '';
  }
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
    go, layout,
    get state() { return state; },
    // the page is ready: what it was left with
    start() { go({ type: 'start', draw: prefs.draw, place: prefs.planPlace, id: plans.active()?.id ?? null }); paintName(); },
  };
}
