// The parameters at work: a changed one taken at once and the plan worked out by it, the
// result put in the plan or, where the player's work would go, held for the answer. Decided
// here and drawn in plan-params.js. No DOM and no map here.
//
// Changes close to one another are worked out together. A plan the player has edited by hand is
// not replaced unasked: the result waits for the answer, and with «Оставить как есть» the
// parameters go back too. A result comes to the very plan it was
// asked for: of one changed since it is dropped.
import { changeOf, doneText, sameText } from './param-words.js';
import { handEdits, outdated } from './plan-figures.js';
import { namedAs, nameless, sameRecipe, zonesOf } from './plan-recipe.js';

const TOGETHER_MS = 400;
const nothing = () => ({ error: null, ask: null, note: null, stale: false });

// plan(): the open one; recipe(): its parameters (plan-recipe.js); book: draw-book.js, its
// change(), rename(), work() and drop(); seen(list): of the recipe, the only thing a calculation that found nothing better has to keep; calc: plan-calc.js; facts(): {thrown, hold, tasks, keys, color}; say(text, {undo}):
// what was done, null: nothing any more; onChange(): something to be drawn anew
export function createParamWork({ plan, recipe, book, calc, facts, say, onChange, seen = () => {}, later = setTimeout, never = clearTimeout }) {
  let state = nothing(), timer = null, own = false; // own: the calculation is of «Пересчитать», not of a change
  const pending = new Set(); // the entries of the undo whose parameters have no drawing yet
  const last = new Map(); // plan → {made, thrown, result}: what its last calculation left to be said

  const print = () => { const p = plan(); return JSON.stringify([p?.id, p?.shapes, p?.route ?? null, nameless(p?.area) ?? null, [...facts().thrown]]); };
  function halt() { never(timer); timer = null; calc.stop(); }

  // what: the message for when it is done; options: how to repeat it
  async function count(options) {
    const { refresh = false, asked = false, what } = options, p = plan(), of = recipe();
    halt();
    state = { ...nothing(), again: options };
    own = asked;
    if (!p || !of) return;
    say(null); // of the calculation before
    const before = print(), { thrown, hold, tasks, keys, color } = facts();
    const got = calc.start({ recipe: of, plan: { shapes: p.shapes, route: p.route ?? null, area: p.area }, thrown, hold, tasks, keys, color, refresh });
    onChange();
    const result = await got;
    if (!result) return;
    if (print() !== before) state.error = { code: 'changed' };
    else if (result.error) state.error = result.error;
    else if (result.ask) state.ask = { result, what };
    else take(result, what);
    onChange();
  }
  const marks = () => JSON.stringify([...facts().thrown]);
  const noted = (area) => JSON.stringify([area?.seen ?? null, area?.held ?? null]);
  // told: the player has just read what would be lost
  function take(result, what, { told = false } = {}) {
    const { same } = result, next = { ...result.next, area: namedAs(result.next.area, plan().area) };
    pending.clear();
    // the same drawing, but the anchors were to be picked anew, and those picked are to be kept
    if (!same || !sameRecipe(next.area, plan().area)) book.work(next, own ? 'План возвращён' : undefined);
    else if (noted(next.area) !== noted(plan().area)) seen({ seen: next.area?.seen ?? null, held: next.area?.held ?? null });
    last.set(plan().id, { made: JSON.stringify(plan().area?.made), thrown: marks(), result });
    if (!same) { const text = doneText(what, told ? { ...result, lost: null } : result, { asked: own, raze: recipe().capture }); if (text) say(text, { undo: !!result.was }); }
    else if (own) say(sameText(result));
    else if (what) say(`${what}. ${changeOf(result.was.fields, result.was.fields)}`, { undo: true });
  }

  const work = {
    // why nothing came of it, what waits for the answer, and what the last calculation of this plan had to say
    get error() { return state.error; },
    get ask() { return state.ask; },
    get busy() { return calc.state || (timer ? { phase: 'load', since: null, progress: 0 } : null); },
    get last() { const it = last.get(plan()?.id); return it && it.made === JSON.stringify(plan().area?.made) && !outdated(plan(), recipe()) ? it.result : null; },
    // nothing was thrown since
    get still() { return last.get(plan()?.id)?.thrown === marks(); },
    get edits() { const p = plan(); return p ? handEdits(p) : null; },
    get changed() { const p = plan(); return !!p && outdated(p, recipe()); },

    // a parameter: message — of the undo, next — the parameters, what — what was done, only if the player may
    // not see it: a control pressed shows it itself
    change(message, next, what) {
      const join = !!timer;
      halt();
      state = nothing();
      pending.add(book.change(message, next, { join }));
      own = false;
      timer = later(() => { timer = null; count({ what }); }, TOGETHER_MS);
      onChange();
    },
    // the same parameters once more: what can be done with them isn't known, or has changed
    look() { return count({}); },
    // zone k is called so, '': by its number. A calculation goes on
    rename(k, name) {
      const r = recipe(), names = zonesOf(r).map((_, i) => (i === k ? name : r.names[i] ?? ''));
      if (names[k] === (r.names[k] ?? '')) return;
      book.rename({ ...r, names });
      onChange();
    },
    // «Пересчитать», and the first calculation of a plan
    run({ refresh = true, what = 'План пересчитан' } = {}) { return count({ refresh, what, asked: !!plan()?.shapes.length }); },
    again() { return state.again && count({ ...state.again, refresh: true }); },
    apply() { const { ask } = state; if (!ask) return; state = nothing(); take(ask.result, ask.what, { told: true }); onChange(); },
    keep() { state = nothing(); if (pending.size) book.drop(pending); pending.clear(); onChange(); },
    // «Отменить»: a calculation of «Пересчитать», running or waiting for the answer, only stops: true; of a parameter
    // it stops too, and the parameter is the undo's
    undo() {
      const stops = own && !!(calc.state || state.ask);
      halt(); state = nothing(); own = false;
      onChange();
      return stops;
    },
    // the panel is closed, another plan is open
    close() { halt(); state = nothing(); own = false; pending.clear(); },
  };
  return work;
}
