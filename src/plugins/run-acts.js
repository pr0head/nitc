// What the player does in the linking, apart from the panel (draw-linkrun.js): a task or a
// throw marked, the answer about a throw the map doesn't show, an edit of the plan. The marks
// are the walk's (link-walk.js), the keys taken by throws are counted off in state/keys.js.
// No DOM here.
import { createEditor } from './plan-undo.js';

// recount(): the steps anew, now; after(does): the same after a mark, once the player
// has seen it, and does() before it
export function createActs({ walk, plans, dock, keys, recount, after }) {
  const editor = createEditor({ plans, dock });
  return {
    edits: 0, // how many there were, with those taken back
    // whose key a link took isn't known: it is counted off until the inventory is in
    count() { keys.notice(walk.spent()); },
    // what: {t} or {e} of step s, pressed at that time → whether the marks have changed
    press(what, s, now, at) {
      const got = walk.press({ ...what, s, now, at });
      if (!got) return false; // it stands on the map
      if (got.taken) keys.unnotice([got.taken]);
      this.count();
      if (what.t?.kind === 'virus' && got.on) dock.retract(); // the plan without the virus would not undo the virus
      after(what.t?.kind === 'keys' && got.on ? () => keys.ask() : null);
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
