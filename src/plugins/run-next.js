// The step «Дальше» of the linking names, and that it is the one that opens.
const idsOf = (s) => ({ key: s.portal.key, ids: new Set([...s.links.map((e) => e.id), ...s.tasks.map((t) => t.key)]) });
const isSame = (s, { key, ids }) => s.portal.key === key && [...idsOf(s).ids].some((id) => ids.has(id));

// The step that opens once this one is done, null: there is none. In the app's own order a step of throws done goes
// before all the rest, and what has been passed over is the next; where the steps have places of their own, the
// next is the one behind it. now: planSteps()
export function nextOf(now, st) {
  const s = now.steps, left = s.filter((x) => x !== st && !x.done), i = s.indexOf(st);
  return (!now.own && st.links.length ? left[0] : left.find((x) => s.indexOf(x) > i) ?? left[left.length - 1]) ?? null;
}

export function createNext() {
  let said = null; // {of: the step on screen, to: the one named with it}, as idsOf() has them
  return {
    // step st is on screen → the one to be named with it
    show(now, st) {
      const next = nextOf(now, st);
      if (!st.done) said = next && { of: idsOf(st), to: idsOf(next) };
      return next;
    },
    // step st, just done → the number of the one named, -1: it wasn't, or it is gone
    after: (now, st) => (said && isSame(st, said.of) ? now.steps.findIndex((x) => !x.done && isSame(x, said.to)) : -1),
    forget() { said = null; },
  };
}
