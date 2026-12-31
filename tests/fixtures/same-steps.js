// The steps of a plan as text, for two of them to be compared: every object of the result once, with what
// refers to it, and what its functions answer. The arcs worked out on the way are not of it,
// nor what the map has beside the plan.
const ASIDE = new Set(['beside', 'arc', 'sides', 'banks']);
export function graphText(root) {
  const ids = new Map(), out = [];
  const say = (v) => {
    if (typeof v === 'function') return 'fn';
    if (typeof v !== 'object' || v === null) return typeof v === 'number' ? String(v) : JSON.stringify(v) ?? 'undefined';
    if (ids.has(v)) return '#' + ids.get(v);
    const n = ids.size;
    ids.set(v, n);
    const line = v instanceof Map ? 'Map ' + [...v].map(([k, x]) => say(k) + '=' + say(x)).join() : v instanceof Set ? 'Set ' + [...v].map(say).join() : Array.isArray(v) ? '[' + v.map(say).join() + ']'
      : '{' + Object.keys(v).filter((k) => !ASIDE.has(k) && typeof v[k] !== 'function' && v[k] !== undefined).sort().map((k) => k + ':' + say(v[k])).join() + '}';
    out.push(n + ' ' + line);
    return '#' + n;
  };
  say(root);
  return out.join('\n');
}
// moves: with every place each step can go to
export function stepsText(now, { moves = false } = {}) {
  const keys = [...now.plan.portals.map((p) => p.key), ...now.steps.map((s) => s.portal.key), ...now.hurdles.flatMap((h) => h.ends.map((p) => p.key)), 'nowhere'];
  const ids = [...now.plan.links.map((e) => e.id), ...now.hurdles.map((h) => h.id), 'nothing'], n = (list) => list.map((s) => s.portal.key + ' ' + s.links.map((e) => e.id) + ' ' + s.tasks.map((t) => t.key)).join('; ');
  return [graphText(now), ...keys.map((k) => [k, now.goes(k), now.thingsOf(k).join(), now.lacks(k), JSON.stringify(now.stand(k))].join(' ')),
    ...now.plan.portals.map((p) => p.key + now.side(p)), ...ids.map((id) => [id, now.onMap(id), now.gain(id)].join(' ')),
    ...now.steps.map((s) => now.before(s).map((x) => x.step.n + ':' + x.tasks.map((t) => t.key)).join(' ')),
    ...(moves ? now.steps.filter((s) => !s.done).map((s) => now.places(s).map((p) => [p.at, p.after?.n, p.path, p.fields, JSON.stringify(p.why && { ...p.why, cover: p.why.cover?.n, arc: 0, step: 0, portal: 0, ends: 0 }), n(p.steps)].join(' ')).join('\n')) : []),
    ...(moves ? [(({ steps, fields, path, bad }) => [n(steps), fields, path, bad.map((b) => b.e.id)].join(' '))(now.reorder([...now.steps].reverse()))] : [])].join('\n');
}
