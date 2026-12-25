// Random plans on invented portals, and a random map under them.
import { arcsCross, greatArc } from '../../src/map/geo.js';
import { coordKey, fieldTest, linkKey, pointSetKey } from '../../src/game/link-rules.js';

// a generator by its seed (mulberry32): a failed case can be run again
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(next() * n);
  return { next, int, chance: (p) => next() < p, pick: (list) => list[int(list.length)],
    shuffle: (list) => { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = int(i + 1); [out[i], out[j]] = [out[j], out[i]]; } return out; } };
}

const arc = (a, b) => greatArc([a.lat, a.lng], [b.lat, b.lng]);
const seven = (n) => +n.toFixed(6);
export const randomPoint = (r, size = 0.02) => ({ lat: seven(55.7 + r.next() * size), lng: seven(37.6 + r.next() * size * 1.7) });

// links among the points that cross none of `over` and not each other: [[a, b]]
export function freeLinks(r, points, n, over = []) {
  const arcs = over.map(([a, b]) => arc(a, b)), out = [], have = new Set(over.map(([a, b]) => linkKey(a, b)));
  for (let tries = n * 6; tries > 0 && out.length < n; tries--) {
    const a = r.pick(points), b = r.pick(points);
    if (a === b || have.has(linkKey(a, b))) continue;
    const x = arc(a, b);
    if (arcs.some((y) => arcsCross(x, y))) continue;
    have.add(linkKey(a, b)); arcs.push(x); out.push([a, b]);
  }
  return out;
}

// → {portals, shapes}: links that don't cross, drawn as triangles where three of
// them make one (most of such, or all) and as lines. Portals: ours, level 8, full
export function randomPlan(r, { size = 4 + r.int(9), dense = 2.4 } = {}) {
  const portals = Array.from({ length: size }, (_, i) => ({ id: 'p' + i, name: 'П' + i, ...randomPoint(r), faction: 'res', level: 8, resoCount: 8 }));
  const links = freeLinks(r, portals, Math.ceil(size * dense * (0.4 + 0.6 * r.next())));
  const have = new Set(links.map(([a, b]) => linkKey(a, b))), inTri = new Set(), shapes = [];
  const color = '#a24ac3', at = ({ lat, lng }) => ({ lat, lng });
  for (let i = 0; i < size; i++) for (let j = i + 1; j < size; j++) for (let k = j + 1; k < size; k++) {
    const ps = r.shuffle([portals[i], portals[j], portals[k]]);
    const ids = [linkKey(ps[0], ps[1]), linkKey(ps[1], ps[2]), linkKey(ps[2], ps[0])];
    if (!ids.every((id) => have.has(id)) || r.chance(0.15)) continue;
    ids.forEach((id) => inTri.add(id));
    shapes.push({ type: 'polygon', color, latLngs: ps.map(at) });
  }
  for (const [a, b] of links) if (!inTri.has(linkKey(a, b))) shapes.push({ type: 'polyline', color, latLngs: [at(a), at(b)] });
  return { portals, shapes: r.shuffle(shapes), links };
}

// what is pinned to a share of the links: directions, steps, throws
export function pinSome(r, { shapes, links }, { dir = 0, step = 0 } = {}) {
  const say = new Map(links.map(([a, b]) => [linkKey(a, b), {
    from: r.chance(dir) ? coordKey(r.pick([a, b])) : null, step: r.chance(step) ? 1 + r.int(6) : null, seq: r.chance(step / 2) ? 1 + r.int(20) : null }]));
  return shapes.map((s) => {
    const v = s.latLngs, n = s.type === 'polygon' ? v.length : v.length - 1;
    const rows = { dir: [], step: [], seq: [] };
    for (let i = 0; i < n; i++) {
      const a = v[i], b = v[(i + 1) % v.length], e = say.get(linkKey(a, b));
      rows.dir.push(e.from == null ? null : e.from === coordKey(a) ? 1 : 0);
      rows.step.push(e.step); rows.seq.push(e.seq);
    }
    const nitc = Object.fromEntries(Object.entries(rows).filter(([, row]) => row.some((x) => x != null)));
    return Object.keys(nitc).length ? { ...s, nitc } : s;
  });
}

export const covers = (field, p) => fieldTest(field.v)(p);
export const emptyMap = (portals) => ({ portals, links: [], fields: [], corners: [], truncated: {}, observedAt: 1 });

// the fields a throw a → b closes with these links standing: the largest on each side of it
const turn = (a, b, p) => {
  const [u, v, w] = [a, b, p].map(({ lat, lng }) => { const [f, l] = [lat, lng].map((x) => x * Math.PI / 180); return [Math.cos(f) * Math.cos(l), Math.cos(f) * Math.sin(l), Math.sin(f)]; });
  const [d, e] = [v, w].map((q) => q.map((x, i) => x - u[i]));
  return u[0] * (d[1] * e[2] - d[2] * e[1]) + u[1] * (d[2] * e[0] - d[0] * e[2]) + u[2] * (d[0] * e[1] - d[1] * e[0]);
};
export function closedBy(links, [a, b]) {
  const near = (p) => { const k = coordKey(p); return new Map(links.flatMap(([x, y]) => (coordKey(x) === k ? [[coordKey(y), y]] : coordKey(y) === k ? [[coordKey(x), x]] : []))); };
  const x = near(a), y = near(b), both = [...x].filter(([k]) => y.has(k)).map(([, p]) => p);
  return [1, -1].map((side) => both.filter((p) => Math.sign(turn(a, b, p)) === side).sort((p, q) => Math.abs(turn(a, b, q)) - Math.abs(turn(a, b, p)))[0])
    .filter(Boolean).map((p) => [a, b, p]);
}

// ---- a plan in the middle of the enemy's land ----
// Everything the steps have to reckon with: portals of others, grey ones, ours not
// complete, some lost after a throw; the enemy's links across the plan and in the
// place of its links, fields; capture targets; keys known or not; marks out of
// order, some false. The world is what is on the map; marks: as kept by the app.
export function randomWar(r, { order = r.chance(0.5) } = {}) {
  const plan = randomPlan(r), { portals, links } = plan, arcs = links;
  for (const p of portals) {
    const x = r.next();
    if (x < 0.18) { p.faction = 'enl'; p.level = 4; } else if (x < 0.3) { p.faction = 'neu'; p.level = 0; p.resoCount = 0; } else if (x < 0.45) p.resoCount = 1 + r.int(7);
  }
  const mine = (p) => p.faction === 'res', full = (p) => mine(p) && p.resoCount === 8;
  // some links are up: between ours only (complete or damaged since)
  const up = r.chance(0.6) ? r.shuffle(links.filter(([a, b]) => mine(a) && mine(b))).slice(0, r.int(links.length)) : [];
  // the enemy: portals of theirs around, links that cross neither their own nor ours that stand
  const camp = Array.from({ length: 2 + r.int(6) }, (_, i) => ({ id: 'e' + i, name: 'Е' + i, ...randomPoint(r, 0.024), faction: 'enl', level: 5, resoCount: 8 }));
  const theirs = [...camp, ...portals.filter((p) => p.faction === 'enl')];
  const places = links.filter(([a, b]) => a.faction === 'enl' && b.faction === 'enl' && r.chance(0.5));
  const enemy = [...places, ...freeLinks(r, theirs, r.int(12), [...up, ...places])];
  const have = new Set(enemy.map(([a, b]) => linkKey(a, b))), fields = [];
  for (let i = 0; i < theirs.length; i++) for (let j = i + 1; j < theirs.length; j++) for (let k = j + 1; k < theirs.length; k++) {
    const v = [theirs[i], theirs[j], theirs[k]];
    if ([[0, 1], [1, 2], [2, 0]].every(([x, y]) => have.has(linkKey(v[x], v[y])))) fields.push({ id: 'f' + fields.length, faction: 'enl', v });
  }
  const capture = r.chance(0.25) ? r.shuffle(theirs).slice(0, 1 + r.int(2)) : [];
  const shapes = pinSome(r, plan, order ? { step: 0.8, dir: 0.2 } : r.pick([{}, { dir: 0.3 }]));
  if (capture.length) shapes[0] = { ...shapes[0], nitc: { ...shapes[0].nitc, capture: capture.map(({ id, name, lat, lng }) => ({ id, name, lat, lng })) } };
  const link = ([a, b], faction) => ({ id: a.id + '-' + b.id, a, b, faction });
  const seen = up.filter(() => r.chance(0.7)); // the map shows a share of them, the marks have the rest
  const marks = r.shuffle([...up.filter((e) => !seen.includes(e) || r.chance(0.7)), ...places.filter(() => r.chance(0.4))]).map(([a, b]) => linkKey(a, b));
  // what of ours stands, as if thrown in the order of the marks, the rest after that; the map
  // shows a field with the last of its sides
  const byMark = (l) => (marks.indexOf(linkKey(...l)) + marks.length + 1) % (marks.length + 1), stood = [], thrown = [];
  for (const l of [...up].sort((x, y) => byMark(x) - byMark(y))) { stood.push(...closedBy(thrown, l)); thrown.push(l); }
  const shown = new Set(seen.map(([a, b]) => linkKey(a, b)));
  const ours = stood.filter((v) => v.every((p, i) => shown.has(linkKey(p, v[(i + 1) % 3])))).map((v, i) => ({ id: 'o' + i, faction: 'res', v }));
  const keys = r.chance(0.7) ? new Map([...portals, ...camp].map((p) => [p.id, r.int(4)])) : null;
  const all = [...portals, ...camp.filter((p) => r.chance(0.8) || capture.includes(p))];
  return {
    portals, camp, links, up, enemy, capture, keys, full, arcs, stood,
    input: { shapes, route: null, thrown: marks, faction: 'res', stock: keys ? (id) => keys.get(id) ?? 0 : () => null,
      data: { portals: all, corners: [], links: [...seen.map((e) => link(e, 'res')), ...enemy.map((e) => link(e, 'enl'))], fields: [...fields, ...ours], names: new Map(all.map((p) => [coordKey(p), p.name])), whole: () => 1 } },
  };
}

// A link of the player's own thrown to the wrong portal: between two portals of theirs
// beside the plan, across a throw still to make, nothing else that stands. → the war with
// it, or null: there is no such place. stray: it, [a, b]
export function withStray(r, war, throws) {
  for (let tries = 60; tries > 0 && throws.length; tries--) {
    const e = r.pick(throws), m = { lat: (e.a.lat + e.b.lat) / 2, lng: (e.a.lng + e.b.lng) / 2 };
    const at = (i) => { const t = r.next() * 6.28, d = 0.002 + r.next() * 0.006; return { id: 's' + i, name: 'С' + i, lat: seven(m.lat + d * Math.sin(t)), lng: seven(m.lng + 1.7 * d * Math.cos(t)), faction: 'res', level: 8, resoCount: 8 }; };
    const own = war.portals.filter((p) => war.full(p)), stray = [own.length && r.chance(0.5) ? r.pick(own) : at(0), at(1)], id = linkKey(...stray), way = arc(...stray);
    if (war.links.some(([a, b]) => linkKey(a, b) === id) || ![...throws].some((x) => arcsCross(arc(x.a, x.b), way))) continue;
    if ([...war.up, ...war.enemy].some(([a, b]) => arcsCross(arc(a, b), way)) || war.input.data.fields.some((f) => fieldTest(f.v)(stray[0]))) continue;
    const added = stray.filter((p) => !war.portals.includes(p)), data = war.input.data;
    return { ...war, stray, camp: [...war.camp, ...added], up: [...war.up, stray], input: { ...war.input, data: { ...data, portals: [...data.portals, ...added],
      links: [...data.links, { id: 'stray', a: stray[0], b: stray[1], faction: 'res' }], names: new Map([...data.names, ...added.map((p) => [coordKey(p), p.name])]) } } };
  }
  return null;
}

// The list walked on the spot, by none of the app's own calculation: every task done,
// every link thrown as the game would take it; late: the throws known to be impossible,
// passed over. → what went wrong, '' if nothing. built.fields: how many of ours there are then
export function walkSteps(war, steps, late = new Set(), built = {}) {
  const land = new Map([...war.portals, ...war.camp].map((p) => [coordKey(p), { ...p, own: p.faction === 'res' }]));
  const keys = war.keys && new Map(war.keys), faction = (k) => land.get(k)?.faction;
  let links = [...war.up, ...war.enemy].map(([a, b]) => ({ a, b, id: linkKey(a, b), of: war.enemy.some((e) => e[0] === a && e[1] === b) ? 'enl' : 'res' }));
  let fields = war.input.data.fields.filter((f) => f.faction !== 'res').map((f) => f.v), mine = [...war.stood];
  const falls = (key) => {
    mine = mine.filter((v) => !v.some((p) => coordKey(p) === key));
    links = links.filter((l) => coordKey(l.a) !== key && coordKey(l.b) !== key);
    fields = fields.filter((v) => !v.some((p) => coordKey(p) === key));
  };
  for (const s of steps) {
    const key = coordKey(s.portal), p = land.get(key);
    for (const t of s.tasks) {
      if (t.kind === 'keys') { if (keys) keys.set(p.id, (keys.get(p.id) ?? 0) + t.count); continue; }
      if (t.kind === 'raze') { if (p.faction !== 'enl') return `razes ${p.name}, not theirs`; falls(key); p.faction = 'neu'; continue; }
      if (t.kind === 'virus') { if (p.faction !== 'res') return `flips ${p.name}, not ours`; falls(key); p.faction = 'enl'; continue; }
      if (t.capture) {
        if (p.faction === 'res') return `takes ${p.name}, ours already`;
        if (t.enemy !== (p.faction === 'enl')) return `${p.name}: taken wrongly`;
        falls(key); p.faction = 'res'; p.resoCount = 1;
      } else if (p.faction !== 'res' || p.resoCount === 8) return `deploys ${p.name} for nothing`;
      if (t.deploy) p.resoCount = 8;
    }
    for (const e of s.links) {
      if (links.some((l) => l.id === e.id && l.of === 'res')) continue;
      if (late.has(e.id)) continue;
      const what = `step ${s.n}, ${p.name} → ${e.to.name}: `, to = land.get(e.to.key);
      for (const q of [p, to]) if (faction(coordKey(q)) !== 'res' || q.resoCount !== 8) return what + `${q.name} is ${q.faction}, ${q.resoCount}`;
      const way = greatArc([e.from.lat, e.from.lng], [e.to.lat, e.to.lng]);
      const over = links.find((l) => (l.of === 'enl' && l.id === e.id) || arcsCross(way, arc(l.a, l.b)));
      if (over) return what + `crosses ${over.a.name}–${over.b.name}`;
      if ([...fields, ...mine].some((v) => fieldTest(v)(e.from))) return what + 'under a field';
      if (keys) { const n = keys.get(to.id) ?? 0; if (n < 1) return what + 'no key'; keys.set(to.id, n - 1); }
      mine.push(...closedBy(links.filter((l) => l.of === 'res').map((l) => [l.a, l.b]), [e.from, e.to]));
      links.push({ a: e.from, b: e.to, id: e.id, of: 'res' });
    }
  }
  built.fields = mine.length;
  const missing = war.links.filter(([a, b]) => !late.has(linkKey(a, b)) && !links.some((l) => l.id === linkKey(a, b) && l.of === 'res'));
  return missing.length ? `not built: ${missing.length}` : '';
}
