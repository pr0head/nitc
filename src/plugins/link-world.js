// Combines a plan with the map snapshot, including undrawn triangles that
// close when a planned throw meets two sides already on the map.
import { coordKey, fieldSize, fieldTest, pairKey, validPoint } from '../game/link-rules.js';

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
  const fields = new Map((plan.fieldList || []).map((f) => [stamp(f.ps), { ...f }]));
  for (const e of plan.links) {
    if (initial.has(e.id)) continue;
    const left = adj.get(e.from.key), right = adj.get(e.to.key);
    if (!left || !right) continue;
    const small = left.size <= right.size ? left : right, large = small === left ? right : left;
    for (const [k, { p, id }] of small) {
      const match = large.get(k);
      if (!match) continue;
      const ps = [e.from, e.to, p], key = stamp(ps);
      if (!fields.has(key) && fieldSize(ps) > 1e-18) fields.set(key, { ps, edges: [e.id, id, match.id], implicit: true });
    }
  }
  const all = [...fields.values()];
  for (const f of all) f.over = plan.portals.filter(fieldTest(f.ps));
  return { fields: all, initial, covered };
}
