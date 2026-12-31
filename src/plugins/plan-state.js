// The planning screen as a state: whether the plan is on screen, which place of
// it is open and with which tool. No DOM here: plan-screen.js shows it.
//
// place: draw (the drawing), sky (what stands in the way), ground (keys and
// order), run (linking). tool: only at `draw`: sel, line, tri or params.
//
// make: the steps over the map, of a plan about to be made, {id, type, path, was}, or of a
// portal or a contour of the open one, with change: {what, k}. path: the numbers of the steps
// gone through, the last is the present one; was: where to return, {shown, place, tool, back}.
// While they last the plan stays open, a new one's out of sight.
// in the order of the work: drawn, planned («Шаги»), thrown, watched («Небо»)
export const PLACES = ['draw', 'ground', 'run', 'sky'];
export const cleanPlace = (p) => (PLACES.includes(p) ? p : 'draw');

export const EMPTY = { shown: false, place: 'draw', tool: null, planId: null, back: null, make: null };

// back: the place «Параметры» was opened from
const to = (state, place, tool = null) => ({ ...state, place, tool, back: null, make: null });
// the steps given up, or done: all as it was before them
function leave(state) {
  if (!state.make) return state;
  const { was } = state.make;
  return { ...state, ...was, shown: was.shown && !!state.planId, make: null };
}
let made = 0;
const home = (state) => {
  if (!state.make) return to(state, state.tool === 'params' && state.back || 'draw');
  const path = state.make.path.slice(0, -1);
  return path.length ? { ...state, make: { ...state.make, path } } : leave(state);
};

// → {state, catalog, look}: catalog — open the list of plans; look — bring the
// map to the plan if none of its portals is in sight, 'whole': in any case
export function next(state, ev) {
  const only = (s) => ({ state: s });
  // «Планы» is lit, whatever is on screen: pressed, it puts it all away
  if (ev.type === 'plans' && state.shown) return next(state, { type: 'hide' });
  // another place or tool in the middle of the steps, ×: they are given up first
  if (state.make && ['place', 'tool', 'params', 'hide', 'make'].includes(ev.type)) return next(leave(state), ev);
  switch (ev.type) {
    // the page: the plan stays as it was left
    case 'start': return only({ ...EMPTY, shown: ev.draw && !!ev.id, place: cleanPlace(ev.place), planId: ev.id });
    // «Планы» in the menu: the plan comes back, with none open there is the list to pick from
    case 'plans': return !state.planId ? { state, catalog: true } : { state: { ...state, shown: true, tool: null }, look: true };
    // picked in the catalog or received; same: it was open already; added: just received
    case 'open': return { state: { ...to(state, 'draw'), shown: true, planId: ev.id }, look: ev.added ? 'whole' : !!ev.same };
    case 'new': return only({ ...to(state, 'draw', 'line'), shown: true, planId: ev.id });
    // The steps: of a new plan of the type, or a change of the open one; the next one; given up;
    // all said, and the plan is there: its parameters
    case 'make': {
      const { shown, place, tool, back } = state;
      if (ev.change && !shown) return only(state);
      return only({ ...state, shown: true, tool: null, back: null, make: { id: ++made, type: ev.plan, ...(ev.change && { change: ev.change }), path: [0], was: { shown, place, tool, back } } });
    }
    case 'step': return only(state.make ? { ...state, make: { ...state.make, path: [...state.make.path, ev.step] } } : state);
    case 'cancel': return only(leave(state));
    case 'typed': return only({ ...to(state, 'draw', 'params'), shown: true, planId: ev.id });
    case 'place': return only(state.shown ? to(state, cleanPlace(ev.place)) : state);
    case 'tool': return only(state.shown ? to(state, 'draw', state.tool === ev.tool ? null : ev.tool) : state);
    case 'params': return only(state.shown ? { ...to(state, 'draw', 'params'), back: state.place === 'draw' ? null : state.place } : state);
    // the tool put away: Back, Escape, ×
    case 'home': return only(home(state));
    case 'hide': return only({ ...state, shown: false, tool: null, back: null, make: null });
    // the drawing was handed over anew: another tab's version of this plan keeps
    // its place, another plan starts at the drawing, with none there is nothing to show
    case 'loaded':
      // a new plan is still being made: only what it returns to is another
      if (state.make && !state.make.change) {
        const { was } = state.make;
        return only({ ...state, planId: ev.id, make: { ...state.make, was: { ...was, tool: null, back: null, place: ev.id && ev.id !== state.planId ? 'draw' : was.place } } });
      }
      return only({ ...state, planId: ev.id, tool: null, back: null, make: null, shown: state.shown && !!ev.id, place: ev.id && ev.id !== state.planId ? 'draw' : state.place });
    case 'forked': return only({ ...state, planId: ev.id });
    default: return only(state);
  }
}

// Back takes two steps at most: from a place or a tool to the bare drawing, then
// off the screen; in the steps, one step at a time
export const deep = (s) => s.shown && (!!s.tool || !!s.make || s.place !== 'draw');

// what Escape closes: the first of these that is there
const LAYERS = ['menu', 'hour', 'color', 'favorites', 'half', 'selection', 'point', 'fail', 'home'];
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
const STRIP = 340, STRIP_MIN = 240, CARD = 350, SEEN = 120;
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
// Where the open COMM begins: beside the columns on the left (the tools, the panel, a strip with a list), under the lines
// that stand there (the strip, what is said). Boxes: {left, right, bottom}, only of those in sight. → {left, top}, top 0: at the top, as all of it
export function feedBy({ columns, lines, edge = GAP + 2 }) {
  const left = Math.max(edge, ...columns.map((b) => b.right + GAP));
  return { left, top: Math.max(0, ...lines.filter((b) => b.right > left).map((b) => b.bottom + GAP)) };
}
// a card opened now would leave the panel in sight, and between the two the portal it is of
export const cardFits = ({ narrow, width, dock }) => !narrow && dock + GAP + SEEN + CARD + LEFT <= width;
