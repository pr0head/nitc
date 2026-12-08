// Checks the remaining route using server portal details and the agent's keys.
// A missing measurement is shown separately from a confirmed obstacle.
export function routeCheck(plan, done, details, readKey, faction) {
  const required = new Map(), steps = [];
  const keep = (m, k, n) => m.set(k, (m.get(k) || 0) + n);
  for (const step of plan.order.steps) {
    const links = step.links.filter((e) => !done.has(e.id));
    if (!links.length) continue;
    steps.push({ step, links });
    for (const e of links) keep(required, e.to.key, 1);
  }
  const consumed = new Map(), assigned = new Map();
  return steps.map(({ step, links }) => {
    const p = step.portal, detail = details.get(p.id), tests = detail?.planning;
    const problems = [], unknown = [];
    const before = consumed.get(p.key) || 0;
    const finite = (v) => typeof v === 'number' && Number.isFinite(v) || typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v);
    if (!tests || typeof tests.fully_deployed !== 'boolean') unknown.push({ code: 'portal', p });
    else if (!tests.fully_deployed) problems.push({ code: 'resonators', p });
    if (faction && detail?.faction && detail.faction !== faction) problems.push({ code: 'faction', p });
    if (finite(tests?.outgoing_limit) && finite(tests?.outgoing_links)) {
      const have = Math.max(0, +tests.outgoing_limit - +tests.outgoing_links - before);
      if (have < links.length) problems.push({ code: 'slots', p, have, need: links.length });
    } else unknown.push({ code: 'slots', p });
    keep(consumed, p.key, links.length);
    for (const e of links) {
      if (finite(tests?.max_link_range_m)) {
        if (e.len > +tests.max_link_range_m && tests.fully_deployed !== false)
          problems.push({ code: 'range', p: e.to, need: e.len, have: +tests.max_link_range_m });
      } else if (!unknown.some((x) => x.code === 'range')) unknown.push({ code: 'range', p });
      if (faction && e.to.faction && e.to.faction !== faction && !problems.some((x) => x.code === 'faction' && x.p.key === e.to.key))
        problems.push({ code: 'faction', p: e.to });
      const stock = e.to.id ? readKey(e.to.id) : null;
      const used = assigned.get(e.to.key) || 0;
      keep(assigned, e.to.key, 1);
      if (stock == null) {
        if (!unknown.some((x) => x.code === 'keys' && x.p.key === e.to.key)) unknown.push({ code: 'keys', p: e.to });
      } else if (stock <= used && !problems.some((x) => x.code === 'keys' && x.p.key === e.to.key)) {
        problems.push({ code: 'keys', p: e.to, need: required.get(e.to.key), have: stock });
      }
    }
    return { n: step.n, p, problems, unknown };
  });
}
