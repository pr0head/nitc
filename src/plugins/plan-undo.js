// An edit of the plan made outside the drawing, at «Земля» or in the linking: applied at
// once, with a message of what it came to and «Отменить». It takes back that very edit:
// of a plan changed since nothing.
const UNDO_MS = 8000;

export function createEditor({ plans, dock }) {
  // was: the shapes there are; change: plan-edits.js; keep: the message stays until the next
  // edit; edited(undone): after the edit, and after it is
  // taken back
  return (was, change, text, { keep = false, edited = () => {} } = {}) => {
    const id = plans.active()?.id, route = plans.active()?.route ?? null;
    plans.setRoute(change.route, { shapes: change.shapes });
    edited(false);
    const mine = JSON.stringify([change.route ?? null, change.shapes]);
    dock.say('flash', { text, button: { label: 'Отменить', onClick() {
      const p = plans.active();
      dock.say('flash', null);
      if (p?.id !== id || JSON.stringify([p.route ?? null, p.shapes]) !== mine) return;
      plans.setRoute(route, { shapes: was });
      edited(true);
    } } }, keep ? 0 : UNDO_MS);
  };
}
