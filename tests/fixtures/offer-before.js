// The portals the sky offered against the links across the plan before the steps told it (makeOffer of
// draw-crosses.js at cfbba2e), for its own answer to be held against theirs
import { coordKey } from '../../src/game/link-rules.js';
import { coverOf } from '../../src/plugins/plan-steps.js';

// blocking: the links of the map across the plan, {key, a, b, faction}; mine: the agent's faction
export function offerBefore(blocking, now, mine) {
  const portals = new Map();
  for (const l of blocking) for (const v of [l.a, l.b]) if (!portals.has(coordKey(v))) portals.set(coordKey(v), { faction: l.faction });
  const own = (k) => !!mine && portals.get(k).faction === mine;
  const said = new Map(now.hurdles.map((h) => [h.id, h]));
  const ids = new Set(blocking.map((l) => said.get(l.key)?.portal?.key).filter(Boolean));
  const rest = blocking.map((l) => [l.key, [coordKey(l.a), coordKey(l.b)]]).filter(([id, ends]) => !said.get(id)?.others && !ends.some((k) => ids.has(k)));
  for (const k of coverOf(rest.map(([, ends]) => ends), (k) => (own(k) ? 1 : 0))) ids.add(k);
  return [...ids].map((key) => ({ key, own: own(key) }));
}
