// The planning screen as a state: whether the plan is on screen, which place of
// it is open and with which tool. No DOM here: plan-screen.js shows it.
//
// place: draw (the drawing), sky (what stands in the way), ground (keys and
// order), run (linking). tool: only at `draw`: sel, line, tri or params.
export const PLACES = ['draw', 'sky', 'ground', 'run'];
export const cleanPlace = (p) => (PLACES.includes(p) ? p : 'draw');

export const EMPTY = { shown: false, place: 'draw', tool: null, planId: null, back: null };

// back: the place the area editor («Параметры») was opened from
const to = (state, place, tool = null) => ({ ...state, place, tool, back: null });
const home = (state) => to(state, state.tool === 'params' && state.back || 'draw');

// → {state, catalog, look}: catalog — open the list of plans; look — bring the
// map to the plan if none of its portals is in sight, 'whole': in any case
export function next(state, ev) {
  const only = (s) => ({ state: s });
  switch (ev.type) {
    // the page: the plan stays as it was left
    case 'start': return only({ ...EMPTY, shown: ev.draw && !!ev.id, place: cleanPlace(ev.place), planId: ev.id });
    // «Планы» in the menu
    case 'plans': return !state.planId || state.shown ? { state, catalog: true } : { state: { ...state, shown: true, tool: null }, look: true };
    // picked in the catalog or received; same: it was open already; added: just received
    case 'open': return { state: { ...to(state, 'draw'), shown: true, planId: ev.id }, look: ev.added ? 'whole' : !!ev.same };
    case 'new': return only({ ...to(state, 'draw', 'line'), shown: true, planId: ev.id });
    // worked out by the area editor
    case 'made': return only({ ...to(state, cleanPlace(ev.place)), shown: true });
    case 'place': return only(state.shown ? to(state, cleanPlace(ev.place)) : state);
    case 'tool': return only(state.shown ? to(state, 'draw', state.tool === ev.tool ? null : ev.tool) : state);
    case 'params': return only(state.shown ? { ...to(state, 'draw', 'params'), back: state.place === 'draw' ? null : state.place } : state);
    // the tool put away: Back, Escape, ×
    case 'home': return only(home(state));
    case 'hide': return only({ ...state, shown: false, tool: null, back: null });
    // the drawing was handed over anew: another tab's version of this plan keeps
    // its place, another plan starts at the drawing, with none there is nothing to show
    case 'loaded': return only({ ...state, planId: ev.id, tool: null, back: null, shown: state.shown && !!ev.id, place: ev.id && ev.id !== state.planId ? 'draw' : state.place });
    case 'forked': return only({ ...state, planId: ev.id });
    default: return only(state);
  }
}

// Back takes two steps at most: from a place or a tool to the bare drawing, then
// off the screen
export const deep = (s) => s.shown && (!!s.tool || s.place !== 'draw');

// what Escape closes: the first of these that is there
const LAYERS = ['menu', 'color', 'nest', 'favorites', 'half', 'selection', 'fail', 'home'];
export const escapes = (state, open) => LAYERS.find((k) => (k === 'home' ? deep(state) : open[k])) ?? null;

// ---- the top row ----
const LEFT = 10, GAP = 8;
// menu, short: the widths of the main menu in full and as ☰ alone; words, icons:
// of the plan's plate without the name, by how the places show; right: the left edge of
// the layers button. All as they are in full, so the answer does not depend on
// the present row. → 0…3: words, icons, ☰ alone too, no places
export function rowStep({ menu, short, words, icons, right }) {
  const name = (m, plate) => right - GAP - (LEFT + m + GAP) - plate;
  if (name(menu, words) >= 110) return 0;
  if (name(menu, icons) >= 90) return 1;
  return name(short, icons) >= 90 ? 2 : 3;
}

// ---- beside a card ----
const STRIP = 340, STRIP_MIN = 240, CARD = 350;
// card: the left edge of the portal card or the tracker's window, null without
// one; dock: the right edge of the panel; strip: the left edge of the strip.
// most: how wide the strip may get. An upright phone's card takes the bottom, where
// they stand.
// → {dock, strip}: whether the panel shows, how wide the strip may be (0: hidden)
export function roomBy({ narrow, card, width, dock, strip, most = STRIP }) {
  if (narrow) return card == null ? { dock: true, strip: width } : { dock: false, strip: 0 };
  const right = card ?? width, room = Math.min(most, right - GAP - strip);
  return { dock: card == null || dock + GAP <= right, strip: card != null && room < STRIP_MIN ? 0 : room };
}
// a card opened now would leave the panel in sight
export const cardFits = ({ narrow, width, dock }) => !narrow && dock + GAP + CARD + LEFT <= width;
