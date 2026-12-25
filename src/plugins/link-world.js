// Combines a plan with the map snapshot: every triangle its links close, drawn as one
// or not, among themselves or with links already on the map.
import { coordKey, fieldSize, fieldTest, pairKey, pointVector, validPoint } from '../game/link-rules.js';

const stamp = (ps) => ps.map((p) => p.key).sort().join('|');

export function linkWorld(plan, data = {}) {
  const points = new Map(plan.portals.filter(validPoint).map((p) => [coordKey(p), p]));
  const adj = new Map(), initial = new Set(), active = [];
  const point = (p) => {
    const k = coordKey(p);
    if (!points.has(k)) points.set(k, { ...p, key: k });
    return points.get(k);
  };
  function add(a, b, id) {
    if (a.key === b.key) return;
    if (!adj.has(a.key)) adj.set(a.key, new Map());
    if (!adj.has(b.key)) adj.set(b.key, new Map());
    adj.get(a.key).set(b.key, { p: b, id });
    adj.get(b.key).set(a.key, { p: a, id });
  }
  for (const e of plan.links) add(e.from, e.to, e.id);
  function seed(a, b) {
    if (!validPoint(a) || !validPoint(b)) return;
    a = point(a); b = point(b);
    if (a.key === b.key) return;
    const id = adj.get(a.key)?.get(b.key)?.id ?? pairKey(a.key, b.key);
    add(a, b, id);
    initial.add(id);
  }
  for (const l of data.links || []) seed(l.a, l.b);
  for (const f of data.fields || []) {
    if (f.v?.length !== 3 || !f.v.every(validPoint)) continue;
    const ps = f.v.map(point);
    active.push(ps);
    ps.forEach((p, i) => seed(p, ps[(i + 1) % 3]));
  }
  const coverTests = active.map((vertices) => fieldTest(vertices));
  const covered = new Set(plan.portals.filter((p) => coverTests.some((fn) => fn(p))).map((p) => p.key));
  // Of links that all stand the map tells whether there is a field, once a load with all of
  // them has shown everything around one of the portals (plan-sight.js); until then they may have one
  const own = new Set(plan.links.map((e) => e.id)), shown = new Set(active.map(stamp));
  const whole = (ps, since) => ps.some((p) => (data.whole?.(p.key) ?? 0) >= since);
  const never = (ps, ids) => ids.every((id) => initial.has(id)) && !shown.has(stamp(ps)) && whole(ps, Math.max(1, ...ids.map((id) => data.since?.(id) ?? 0)));
  const fields = new Map((plan.fieldList || []).filter((f) => !never(f.ps, f.edges)).map((f) => [stamp(f.ps), { ...f }]));
  for (const e of plan.links) {
    const stands = initial.has(e.id), left = adj.get(e.from.key), right = adj.get(e.to.key);
    if (!left || !right) continue;
    const small = left.size <= right.size ? left : right, large = small === left ? right : left;
    for (const [k, { p, id }] of small) {
      const match = large.get(k);
      if (!match || (stands && !(own.has(id) && own.has(match.id) && initial.has(id) && initial.has(match.id)))) continue;
      const ps = [e.from, e.to, p], key = stamp(ps);
      if (stands && never(ps, [e.id, id, match.id])) continue;
      if (!fields.has(key) && fieldSize(ps) > 1e-18) fields.set(key, { ps, edges: [e.id, id, match.id], implicit: true });
    }
  }
  const all = [...fields.values()];
  // each portal is looked at under every field: where it is on the sphere is worked out once
  const seen = new Map(), vector = (p) => { let v = seen.get(p); if (!v) seen.set(p, v = pointVector(p)); return v; };
  for (const f of all) f.over = plan.portals.filter(fieldTest(f.ps, { vector }));
  return { fields: all, initial, covered };
}
