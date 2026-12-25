// What the player does in the linking, apart from the panel (draw-linkrun.js): a task or a
// throw marked, the answer about a throw the map doesn't show, an edit of the plan. The marks
// are the walk's (link-walk.js), the keys taken by throws are counted off in state/keys.js.
// No DOM here.
import { createEditor } from './plan-undo.js';

// recount(): the steps anew
export function createActs({ walk, plans, dock, keys, recount }) {
  const editor = createEditor({ plans, dock });
  return {
    edits: 0, // how many there were, with those taken back
    // whose key a link took isn't known: it is counted off until the inventory is in
    count() { keys.notice(walk.spent()); },
    // what: {t} or {e} of step s → whether the marks have changed
    press(what, s, now) {
      const got = walk.press({ ...what, s, now, at: Date.now() });
      if (!got) return false; // it stands on the map
      if (got.taken) keys.unnotice([got.taken]);
      this.count();
      if (what.t?.kind === 'keys' && got.on) keys.ask();
      if (what.t?.kind === 'virus' && got.on) dock.retract(); // the plan without the virus would not undo the virus
      recount();
      return true;
    },
    answer(id, yes) {
      const taken = walk.answer(id, yes, Date.now());
      if (taken) keys.unnotice([taken]);
      recount();
    },
    // The linking goes on by the directions it had, and with the edit taken back from the
    // step it was at. shapes: as they are, change: plan-edits.js
    edit(shapes, change, text, { keep = false } = {}) {
      const was = walk.place;
      editor(shapes, change, text, { keep, edited: (undone) => { walk.accept(); this.edits++; if (undone) walk.reopen(was); } });
    },
  };
}
