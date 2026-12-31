// The prices of what can be changed at «Шаги», counted before the press: links left out, the list of the
// player's dropped, a portal to begin or to finish at. The steps as they come out of that very change. No DOM here: they are counted
// in the worker too (plan-aside.js).
import { dropOrder, edgesOf, priceOf, sayEdge, skipLinks } from './plan-edits.js';
import { planSteps } from './plan-steps.js';

// In a list of the player's: the first or the last place the step of the portal can go to → {step, at, path,
// fields, why, …} as places() of plan-steps.js has it, or nothing. With why the portal is not to be put there
export function endPlace(now, which, key) {
  const mine = now.steps.filter((s) => s.portal.key === key && !s.done), s = which === 'start' ? mine[0] : mine.at(-1);
  const all = s ? now.places(s) : [], to = which === 'start' ? all[0] : all.at(-1);
  if (which !== 'start' || !s || (to ? to.steps : now.steps).find((x) => !x.done)?.portal.key === key || !s.tasks.some((t) => !t.mark)) return to && { ...to, step: s };
  // its throws have to wait for another portal: what is to do there goes first by itself
  const rest = (to ? to.steps : now.steps).filter((x) => x !== s || !x.stop), k = rest.findIndex((x) => !x.done);
  const got = now.reorder([...rest.slice(0, k), { portal: s.portal, links: [], todo: [], tasks: [], stop: true, bad: null, lost: [] }, ...rest.slice(k)]);
  return { at: k, step: s, steps: got.steps, path: got.path - now.total.path, fields: got.fields - now.total.fields, why: got.why };
}
// why a step can't go to a place, in a word: a part of the steps themselves doesn't leave the worker
export const whyCode = (why) => (!why ? null : why.cover ? 'covers' : why.cover === null ? 'covered' : why.self ? 'self' : 'link');
// how many throws can't be made with the app free to begin or to finish where it likes: what a place for it leaves is beside these
const freely = new WeakMap(); // steps → {start, end}
function barredFreely(input, now, edge) {
  if (!edgesOf(input.route)[edge]) return now.total.bad.length;
  if (!freely.has(now)) freely.set(now, {});
  return freely.get(now)[edge] ??= planSteps({ ...input, ...sayEdge(input, edge, null) }).total.bad.length;
}
// what: {skip: [links]} → fields, null: not to be told; {edge: 'start' or 'end', portal: {key, …}} → {path,
// fields, why: in a list of the player's, whyCode() or null; bad: where the order is the app's, how many throws can't be made for that place} or null: no such place; {order: true}: of the list dropped, → the same. All as it changes
export function priceFor(asked, now, { skip, order, edge, portal }) {
  const input = { ...asked, advise: false }, than = ({ total }) => ({ path: total.path - now.total.path, fields: total.fields - now.total.fields });
  if (skip) return priceOf(input, now, skipLinks(input, now, skip));
  if (order) return than(planSteps({ ...input, ...dropOrder(input) }));
  if (now.own) { const to = endPlace(now, edge, portal.key); return to ? { path: to.path, fields: to.fields, why: whyCode(to.why) } : null; }
  const next = planSteps({ ...input, ...sayEdge(input, edge, portal) });
  return { ...than(next), bad: Math.max(0, next.total.bad.length - barredFreely(input, now, edge)) };
}
