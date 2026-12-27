// Which way each link of the plan is thrown: one worked out that is up already as it stands on the map, else as pinned
// by the player, else as the roles of its portals say, else as the plan was worked out, else as the linking goes by already, if that can still be thrown,
// else toward the busier end, corrected by the reach and the limit of outgoing links. No DOM and no map here; the plan is link-plan.js.

// links: [{id, a, b, len, pin, calc, turn: the number of the calculated throw}] → from, to (and held) set on each, inc and out
// counted on the portals. hold: link → the portal it is thrown from in the
// linking; stands(id): it is thrown; sent(id): from which portal by the map, or null; ours(p): the portal is the agent's; reach(p, len): false if surely not;
// limit: outgoing links per portal; roles: key → 'in' (only takes links) or 'out'
// (throws them). Two ends that both want the same leave the link to the app.
// begin, base: the portal the player begins at and the link most fields of a plan worked out share, if there is one. To throw it
// from there its other end would have to be taken first, so it is thrown back from that one: the player
// takes the first, goes to the other, throws, and needn't return. Held then (back), for the other end is ours soon.
// listed: where the list of the player has the base thrown from: pinned, the list goes on as it was
export function directLinks(links, portals, { hold, stands = () => false, sent = () => null, ours, reach, limit, roles, begin = null, base = null, listed = null }) {
  const count = (e, n) => { e.from.out += n; e.to.inc += n; };
  const wants = (p, q) => roles?.get(p.key) === 'out' || roles?.get(q.key) === 'in';
  const far = (p, q, len) => reach(p, len) === false && reach(q, len) !== false;
  for (const e of links) {
    const there = e.calc && sent(e.id), by = there ?? hold?.get(e.id), held = by === e.a.key ? [e.a, e.b] : by === e.b.key ? [e.b, e.a] : null;
    if (there && held) [e.from, e.to] = held;
    else if (e.pin) [e.from, e.to] = e.pin === e.a ? [e.a, e.b] : [e.b, e.a];
    else if (wants(e.a, e.b) !== wants(e.b, e.a)) {
      e.role = true;
      [e.from, e.to] = wants(e.a, e.b) ? [e.a, e.b] : [e.b, e.a];
    } else if (e.calc) [e.from, e.to] = e.calc === e.a ? [e.a, e.b] : [e.b, e.a];
    else if (held && (stands(e.id) || !far(...held, e.len))) {
      e.held = true;
      [e.from, e.to] = held;
    } else {
      const aFirst = e.a.deg !== e.b.deg ? e.a.deg < e.b.deg
        : ours(e.a) !== ours(e.b) ? !ours(e.a) : e.a.key < e.b.key;
      [e.from, e.to] = aFirst ? [e.a, e.b] : [e.b, e.a];
      if (far(e.from, e.to, e.len)) [e.from, e.to] = [e.to, e.from];
    }
    if (e.id === base && e.calc && (e.from.key === begin || e.to.key === listed) && !there && !e.pin && !(stands(e.id) && !hold?.has(e.id) && !listed) && roles?.get(e.to.key) !== 'in' && (roles?.get(e.from.key) !== 'out' || e.from.deg > limit)
      && (listed || hold?.get(e.id) === e.to.key || (!(ours(e.to) && (e.to.resos ?? 8) === 8) && reach(e.to, e.len) !== false))) {
      e.back = true;
      [e.from, e.to] = [e.to, e.from];
    }
    count(e, 1);
  }
  // a portal over the limit gives links to their other ends, first those worked out to be thrown from there, those of a role later, those
  // the linking goes by after them, those worked out last, of these the ones thrown the latest first, and none that is thrown already of
  // these two: of one a role has turned the map has to say so, a mark alone doesn't tell from where
  const turns = (e) => !e.pin && !e.back && !(e.held && stands(e.id)) && !(e.calc && stands(e.id) && (sent(e.id) || e.calc === e.from)) && e.to.out < limit && reach(e.to, e.len) !== false;
  const back = (e, over) => !!e.calc && e.calc !== over;
  for (let guard = links.length * 2; guard > 0; guard--) {
    const over = portals.find((p) => p.out > limit && links.some((e) => e.from === p && turns(e)));
    if (!over) break;
    const e = links.filter((x) => x.from === over && turns(x)).sort((x, y) => back(y, over) - back(x, over) || !!x.calc - !!y.calc || !!x.held - !!y.held || !!x.role - !!y.role || (x.calc && y.calc ? y.turn - x.turn : 0) || x.to.out - y.to.out)[0];
    count(e, -1);
    e.held = false;
    [e.from, e.to] = [e.to, e.from];
    count(e, 1);
  }
}
