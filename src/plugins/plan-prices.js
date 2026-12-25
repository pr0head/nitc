// The prices of what can be changed at «Земля», counted before the press: links left out, a portal to begin
// or to finish at. The steps as they come out of that very change. No DOM here: they are counted
// in the worker too (plan-aside.js).
import { priceOf, setEdge, skipLinks } from './plan-edits.js';
import { planSteps } from './plan-steps.js';

// In a list of the player's: the first or the last place the step of the portal can go to → {step, at, path,
// fields, …} as places() of plan-steps.js has it, or nothing
export function endPlace(now, which, key) {
  const mine = now.steps.filter((s) => s.portal.key === key && !s.done), s = which === 'start' ? mine[0] : mine.at(-1);
  const all = s ? now.places(s) : [], to = which === 'start' ? all[0] : all.at(-1);
  return to && { ...to, step: s };
}
// what: {skip: [links]} → fields, null: not to be told; {edge: 'start' or 'end', portal: {key, …}} → {path,
// fields} or null: no such place. All as it changes
export function priceFor(asked, now, { skip, edge, portal }) {
  const input = { ...asked, advise: false };
  if (skip) return priceOf(input, now, skipLinks(input, now, skip));
  if (now.own) { const to = endPlace(now, edge, portal.key); return to ? { path: to.path, fields: to.fields } : null; }
  const { total } = planSteps({ ...input, ...setEdge(input, edge, portal) });
  return { path: total.path - now.total.path, fields: total.fields - now.total.fields };
}
