// What a drawing is worth on the map as it is now, for two of them to be compared: only what can
// really be built of it counts. No DOM and no map here.
//
// «Земля» counts the fields as if all in the way were taken down. Here a throw that can't be made
// as the plan is meant to be built is left out before counting: with «Обходить» that is one
// a link, a field or a portal of the other faction bars; with «Планировать снос» only one that
// stays barred after all is taken down.
import { changeRoute } from './plan-route.js';

// now: planSteps() of the plan; raze: links in the way are to be taken down. → the links that can't be
// thrown: id → link
export function barredOf(now, raze) {
  const out = new Map(now.total.bad.map(({ e }) => [e.id, e]));
  // what nobody but a portal the player has left out holds up isn't to be taken down either
  const forced = new Set(now.hurdles.filter((h) => h.forced).flatMap((h) => h.over));
  if (forced.size) for (const e of now.throws) if (forced.has(e.id)) out.set(e.id, e);
  if (raze) return out;
  const barred = new Set(now.hurdles.filter((h) => !h.mine).flatMap((h) => h.over));
  const held = new Set(now.steps.filter((s) => s.tasks.some((t) => t.kind === 'own' && t.enemy && !t.mark)).map((s) => s.portal.key));
  for (const e of now.throws) if (barred.has(e.id) || held.has(e.from.key) || held.has(e.to.key)) out.set(e.id, e);
  return out;
}

// count(it): planSteps() of {shapes, route}; now: of this one, if it is there already; left: the links the
// player has left out, which are counted with the others where they can be thrown: where one can't, nothing
// is wrong with the plan, it isn't to be thrown anyway.
// → {bars: the links that can't be thrown, fields, path: of what can be, now: its steps}
export function worthOf(count, it, raze, now = count(it), left = new Set()) {
  const bars = barredOf(now, raze);
  // without some of them others may be barred: of the fields in one place only the largest closes
  for (let k = 0, more = bars.size > 0; more && k < 8; k++) {
    now = count({ ...it, route: changeRoute(it.route, (o, note) => { for (const e of bars.values()) { note(e.a); note(e.b); o.skip.add(e.id); } }) });
    const was = bars.size;
    for (const [id, e] of barredOf(now, raze)) bars.set(id, e);
    more = bars.size > was;
  }
  for (const id of left) bars.delete(id);
  return { bars, fields: now.total.fields, path: now.total.path, now };
}

const SAME_WAY = 0.5; // m
// < 0: x is the better one: fewer throws that can't be made, then more fields, then the shorter way.
// fieldM: how many metres a field is worth, if the way is weighed against the fields
export const compareWorth = (x, y, fieldM = Infinity) => x.bars.size - y.bars.size
  || (fieldM < Infinity ? near(x.path - x.fields * fieldM, y.path - y.fields * fieldM) : y.fields - x.fields || near(x.path, y.path));
const near = (a, b) => (Math.abs(a - b) > SAME_WAY ? a - b : 0);
