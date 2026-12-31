// «Паутина»: fields one in another round their middle, each portal linked to the three before it. What the fields
// mean: plan-types.js; how it is worked out: calc-web.js. No DOM and no map here.
import { coordKey } from '../game/link-rules.js';

export const LAYERS = { least: 3, most: 24, usual: 12 };
const fits = (n) => Number.isInteger(n) && n >= LAYERS.least && n <= LAYERS.most;

export const web = {
  name: 'Паутина', about: 'Поля по кругу, до 3 ключей с портала, но идти далеко', mode: 'web',
  icon: '<path d="M4 33H40L22 3zM22 3L24 13 40 33M4 33L24 13 13 28 40 33M4 33L13 28 27 25 40 33M24 13L27 25"/>',
  limits: { portals: 300, km: 10 }, around: 0.2,
  anchors: 0, picks: 0,
  zones: { most: 1, title: 'Зона', name: 'Зона плана', step: 'Зона плана' },
  own: [{ key: 'layers', none: 0, fresh: LAYERS.usual, open: (r) => (fits(r.layers) ? r.layers : LAYERS.usual), keep: (r) => fits(r.layers),
    control: { title: 'Слоёв в центре', scale: LAYERS, undo: 'Слоёв как было' } }],
  ground: {}, razes: true,
  // tall: the layers there are, least: with fewer some thrown links are out
  numbers({ all, fields = [], thrown = [], beside = [] }) {
    const chains = chainsOf(linksIn(all, fields, beside)), pairs = thrown.map((id) => id.split('|'));
    return { tall: chains.length ? chains[0].length - 2 : 0, least: chains.length ? Math.max(0, Math.min(...chains.map((c) => heldIn(c, pairs))) - 2) : 0 };
  },
  short: (n, keys) => `С каждого портала нужно до 3 ключей, почти все соберёте по пути. Сейчас не хватает у ${n}, всего ${keys}`,
  refusals: {
    fields: () => 'Паутину здесь не построить: мало порталов или мешают линки. Обведите зону больше',
  },
};

// links: of a plan; fields: as they are drawn, a side that stood before the plan may be of a field alone; beside: ids of those
// that stand between its portals, and may be of none. → pairs of points
const pointsOf = (id) => id.split('|').map((key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng }; });
export const linksIn = (links, fields, beside = []) => [...links.map((e) => [e.a, e.b]), ...beside.map(pointsOf), ...fields.flatMap(({ ps }) => ps.map((p, i) => [p, ps[(i + 1) % 3]]))];
const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
const CHAINS = 12; // so many of equal ones are enough
// The largest webs there are in a drawing, told by its links alone, those that stood before it too. links: [[a, b]], points → chains of keys, inside first,
// all of one length: which of the first three is the first the drawing often doesn't tell; [] if there is not a field
export function chainsOf(links) {
  const spots = new Map(), near = new Map(), [o] = links[0] ?? [];
  for (const link of links) {
    const [i, j] = link.map(coordKey);
    [i, j].forEach((k, at) => { if (!spots.has(k)) { const { lat, lng } = link[at]; spots.set(k, [(lng - o.lng) * Math.cos(o.lat * Math.PI / 180), lat - o.lat]); near.set(k, new Set()); } });
    near.get(i).add(j); near.get(j).add(i);
  }
  const has = (i, j) => near.get(i).has(j), within = (list, i) => { const v = list.map((k) => spots.get(k)), p = spots.get(i), s = v.map((a, k) => Math.sign(side(a, v[(k + 1) % 3], p))); return s[0] !== 0 && s.every((x) => x === s[0]); };
  // how many more can come after these three, and which is the next: each is outside of all before it, so there is an end to it
  const known = new Map();
  const after = (c, b, a) => {
    const id = c + ' ' + b + ' ' + a;
    if (known.has(id)) return known.get(id);
    let best = { more: 0, next: [] };
    for (const p of near.get(a)) if (p !== b && p !== c && has(p, b) && has(p, c) && within([p, a, b], c)) {
      const more = after(b, a, p).more + 1;
      if (more > best.more) best = { more, next: [p] }; else if (more === best.more) best.next.push(p);
    }
    known.set(id, best);
    return best;
  };
  let most = -1, from = [];
  for (const [b, to] of near) for (const a of to) for (const c of to) {
    if (c === a || !has(a, c)) continue;
    const { more } = after(c, b, a);
    if (more < most) continue;
    if (more > most) { most = more; from = []; }
    from.push([c, b, a]);
  }
  const out = [], go = (chain) => { if (out.length >= CHAINS) return; const { next } = after(...chain.slice(-3)); if (next.length) for (const p of next) go([...chain, p]); else out.push(chain); };
  from.forEach(go);
  return out;
}
// how many portals of the chain are not to go: links are thrown between them. thrown: pairs
export const heldIn = (chain, thrown) => Math.max(0, ...thrown.filter((t) => t.every((i) => chain.includes(i))).flat().map((i) => chain.indexOf(i) + 1));
