// «Паутина»: fields one in another round their middle, each portal linked to the three before it. What the fields
// mean: plan-types.js; how it is worked out: calc-web.js. No DOM and no map here.
import { coordKey } from '../game/link-rules.js';

export const LAYERS = { least: 3, most: 24, usual: 12 };
const fits = (n) => Number.isInteger(n) && n >= LAYERS.least && n <= LAYERS.most;

export const web = {
  name: 'Паутина', about: 'Поля по кругу, до 3 ключей с портала, но идти далеко', mode: 'web',
  icon: '<path d="M4 33H40L22 3zM22 3L24 13 40 33M4 33L24 13 13 28 40 33M4 33L13 28 27 25 40 33M24 13L27 25"/>',
  limits: { portals: 150, km: 10 }, around: 0.2,
  anchors: 0, picks: 0,
  zones: { most: 1, title: 'Зона', name: 'Зона плана', step: 'Зона плана' },
  own: [{ key: 'layers', none: 0, fresh: LAYERS.usual, open: (r) => (fits(r.layers) ? r.layers : LAYERS.usual), keep: (r) => fits(r.layers),
    control: { title: 'Слоёв в центре', scale: LAYERS, undo: 'Слоёв как было' } }],
  ground: {}, razes: true,
  // the layers there are, 0: it is no web, edited by hand
  numbers: ({ all, fields = [] }) => { const [chain] = chainsOf(linksIn(all, fields)); return { tall: chain ? chain.length - 2 : 0 }; },
  short: (n, keys) => `С каждого портала нужно до 3 ключей, почти все соберёте по пути. Сейчас не хватает у ${n}, всего ${keys}`,
  refusals: {
    fields: () => 'Паутину здесь не построить: мало порталов или мешают линки. Обведите зону больше',
  },
};

// links: of a plan, fields: as they are drawn: a side that stood before the plan is of a field alone
export const linksIn = (links, fields) => [...links.map((e) => [e.a, e.b]), ...fields.flatMap(({ ps }) => ps.map((p, i) => [p, ps[(i + 1) % 3]]))];
const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const orders = ([a, b, c]) => [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
// The chain of a drawing, told by its links alone, some of whose portals may be on the ground no more. links: [[a, b]],
// points; up(key, key): whether they are linked on the map. → chains of keys, inside first: with three layers and fewer more
// than one is right; [] if it is no web
export function chainsOf(links, up = () => false) {
  const beside = new Map(), spots = new Map(), known = new Set();
  const [o] = links[0] ?? [], flat = ({ lat, lng }) => [(lng - o.lng) * Math.cos(o.lat * Math.PI / 180), lat - o.lat];
  const add = (a, b) => { for (const [i, j] of [[a, b], [b, a]]) { if (!beside.has(i)) beside.set(i, new Set()); beside.get(i).add(j); } known.add(linkId(a, b)); };
  const within = (list, i) => { const v = list.map((k) => spots.get(k)), p = spots.get(i), s = v.map((a, k) => Math.sign(side(a, v[(k + 1) % 3], p))); return s[0] !== 0 && s.every((x) => x === s[0]); };
  for (const [a, b] of links) { const [i, j] = [a, b].map(coordKey); spots.set(i, flat(a)); spots.set(j, flat(b)); add(i, j); }
  // a side that stood before the plan may be in none of its fields
  const all = [...spots.keys()];
  all.forEach((i, k) => { for (const j of all.slice(k + 1)) if (up(i, j)) add(i, j); });
  // what is thrown and is of no layer, and the far corner of a field that has closed on the player's own links
  for (let few; beside.size > 3 && (few = [...beside].find(([, to]) => to.size < 3));) { for (const j of few[1]) beside.get(j).delete(few[0]); beside.delete(few[0]); }
  const outer = [];
  while (beside.size > 4) {
    // from the outside: the one of three links that its neighbours don't hold
    const [last, to] = [...beside].find(([i, near]) => near.size === 3 && !within([...near], i)) ?? [];
    if (!last) return [];
    outer.unshift(last);
    for (const j of to) beside.get(j).delete(last);
    beside.delete(last);
  }
  const rest = [...beside.keys()], first = rest.length === 4 ? rest.filter((i) => within(rest.filter((j) => j !== i), i)) : [];
  if (rest.length < 3 || first.length !== rest.length - 3) return [];
  return orders(rest.filter((i) => !first.includes(i))).map((three) => [...first, ...three, ...outer])
    .filter((chain) => chain.every((p, k) => chain.slice(Math.max(0, k - 3), k).every((q) => known.has(linkId(p, q))) && (k < 3 || within([p, chain[k - 1], chain[k - 2]], chain[k - 3]))));
}
const linkId = (i, j) => (i < j ? i + '|' + j : j + '|' + i);
