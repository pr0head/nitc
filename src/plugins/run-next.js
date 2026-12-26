// The step «Дальше» of the linking names, and that it is the one that opens.
import { planSteps } from './plan-steps.js';

const MOST = 60; // links of a plan: more would hold up every press on a phone
const idsOf = (s) => ({ key: s.portal.key, ids: new Set([...s.links.map((e) => e.id), ...s.tasks.map((t) => t.key)]) });
const isSame = (s, { key, ids }) => s.portal.key === key && [...idsOf(s).ids].some((id) => ids.has(id));

// The step that opens once this one is done, null: there is none. In the app's own order a step of throws done goes
// before all the rest, and what has been passed over is the next; where the steps have places of their own, the
// next is the one behind it. now: planSteps()
export function nextOf(now, st) {
  const s = now.steps, left = s.filter((x) => x !== st && !x.done), i = s.indexOf(st);
  return (!now.own && st.links.length ? left[0] : left.find((x) => s.indexOf(x) > i) ?? left[left.length - 1]) ?? null;
}

// The same for a stop on the way, for keys or to take a portal down: once the last throw is made there may be no need of it, or the
// app may choose another portal, so the steps are counted as they will be then. input: of planSteps(); only when the throws alone are left of the step
function nextThen(now, st, input) {
  const next = nextOf(now, st), left = st.todo.map((e) => e.id);
  if (!next || !(next.stop || next.tasks.some((t) => !t.mark && ['raze', 'virus'].includes(t.kind))) || !left.length || st.tasks.some((t) => !t.mark) || now.plan.links.length > MOST) return next;
  const keys = input.keys && new Map(input.keys);
  if (keys) for (const e of st.todo) if (keys.get(e.to.id)) keys.set(e.to.id, keys.get(e.to.id) - 1);
  const then = planSteps({ ...input, thrown: [...input.thrown, ...left], ...(keys && { keys }) }), of = idsOf(st), done = then.steps.find((s) => s.done && s.links.length && isSame(s, of));
  return (done && nextOf(then, done)) ?? next;
}

export function createNext() {
  let said = null; // {of: the step on screen, to: the one named with it}, as idsOf() has them
  let last = null; // {now, st, next}: it is drawn more often than it is another
  return {
    // step st is on screen → the one to be named with it
    show(now, st, input) {
      if (last?.now !== now || last.st !== st) last = { now, st, next: nextThen(now, st, input) };
      const { next } = last;
      if (!st.done) said = next && { of: idsOf(st), to: idsOf(next) };
      return next;
    },
    // step st, just done → the number of the one named, -1: it wasn't, or it is gone
    after: (now, st) => (said && isSame(st, said.of) ? now.steps.findIndex((x) => !x.done && isSame(x, said.to)) : -1),
    forget() { said = last = null; },
  };
}
