// Add preparation and key visits around the existing order; never reorder links.
export function routeVisits(steps, { done = new Set(), faction, freeKeys, prepare = true } = {}) {
  const visits = new Map(steps.map((step) => [step, { before: [], here: [] }]));
  const portals = new Map();
  const entry = (portal) => {
    if (!portals.has(portal.key)) portals.set(portal.key, { portal, outgoing: [], incoming: [] });
    return portals.get(portal.key);
  };
  steps.forEach((step, index) => {
    const links = step.links.filter((link) => !done.has(link.id));
    if (!links.length) return;
    entry(step.portal).outgoing.push(index);
    for (const link of links) entry(link.to).incoming.push(index);
  });

  for (const { portal, outgoing, incoming } of portals.values()) {
    const actions = new Map();
    const add = (index, here, values) => {
      const current = actions.get(index) ?? { portal, here };
      Object.assign(current, values);
      actions.set(index, current);
    };
    const firstOut = outgoing[0] ?? Infinity;
    const firstIn = incoming[0] ?? Infinity;
    let prepIndex = Infinity;
    if (prepare && portal.observed && (faction === 'res' || faction === 'enl')) {
      if (portal.faction === 'neu') {
        prepIndex = Math.min(firstIn, firstOut);
        add(prepIndex, firstOut === prepIndex, { capture: true, deploy: Number.isFinite(firstOut) });
      } else if (portal.faction === faction && portal.resos != null && portal.resos < 8 && Number.isFinite(firstOut)) {
        prepIndex = firstOut;
        add(prepIndex, true, { deploy: true });
      }
    }

    const count = portal.id != null ? freeKeys?.(portal.id) : null;
    if (Number.isSafeInteger(count) && count >= 0 && incoming.length > count) {
      // Free keys cover the first throws in order. Collect what remains before
      // the first uncovered throw, using a visit already planned if possible.
      const deadline = incoming[count];
      const ordinary = outgoing.filter((i) => i <= deadline).at(-1) ?? -1;
      const previous = prepIndex <= deadline ? prepIndex : ordinary;
      const index = previous >= 0 ? previous : deadline;
      add(index, outgoing.includes(index), { keys: incoming.length - count });
    }
    for (const [index, action] of actions) {
      const group = visits.get(steps[index]);
      if (group) group[action.here ? 'here' : 'before'].push(action);
    }
  }
  return visits;
}

export function visitText(visit) {
  return [
    visit.capture ? 'захватить серый портал' : '',
    visit.deploy ? 'довести до 8 резонаторов' : '',
    visit.keys ? 'добыть ключей: ' + visit.keys : '',
  ].filter(Boolean).join(' · ');
}

export function staleKeyTargets(step, done, inventory) {
  if (!inventory?.complete) return []; // both views already show a general warning
  const targets = new Map();
  for (const link of step.links) {
    if (!done.has(link.id) && inventory.stale(link.to.id)) targets.set(link.to.key, link.to);
  }
  return [...targets.values()];
}
