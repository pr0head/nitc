// «Мозаика»: a triangle divided by a portal inside into three, each of those again, down to the last level, so there is
// the same number of layers over every place. What the fields mean: plan-types.js; how it is worked out: calc-mosaic.js.
// No DOM and no map here.
import { coordKey, fieldTest } from '../game/link-rules.js';
import { linksIn } from './plan-text.js';

// how many layers there may be: 7 portals and 13 fields, 16 and 40. For five a portal has to throw more than 8 links
export const LEVELS = [3, 4];
const fits = (n) => LEVELS.includes(n), SIZE = new Map([[7, 3], [16, 4]]);
const way = (m) => (m < 1000 ? `${Math.round(m)} м` : `${(m / 1000).toFixed(1).replace('.', ',')} км`);

export const mosaic = {
  name: 'Мозаика', about: 'Слоёв везде поровну, до 4 ключей с портала', mode: 'mosaic',
  icon: '<path d="M4 33H40L22 3z"/><path d="M4 33L22 23 40 33M22 3V23M4 33L15 20 22 3M15 20L22 23M40 33L29 20 22 3M29 20L22 23M4 33L22 29.5 40 33M22 23V29.5" stroke-width="1.1"/>',
  limits: { portals: 300, km: 10 }, around: 0.2,
  anchors: 0, picks: 0,
  zones: { most: 1, title: 'Зона', name: 'Зона плана', step: 'Зона плана' },
  own: [{ key: 'levels', none: 0, fresh: 4, open: (r) => (fits(r.levels) ? r.levels : 4), keep: (r) => fits(r.levels),
    control: { title: 'Слоёв', first: true, undo: 'Слоёв как было',
      list: [[3, '<b>3 слоя</b><span>7 порталов, 13 полей</span>'], [4, '<b>4 слоя</b><span>16 порталов, 40 полей</span>']],
      off: (n, { asked, now, begun, told }) => (n === (now || asked) ? '' : begun ? 'линковка начата' : now && ((n > now && n <= asked) || (told && !told.other)) ? 'в этой зоне не выходят' : ''),
      warn: ({ asked, now, begun }) => (now && now < asked && !begun ? `${asked} слоя в этой зоне не выходят, построено ${now}. Обведите зону больше` : ''),
      hint: ({ begun, told }) => (!begun && told?.other ? `${told.other.levels} слоя встанут ${told.other.moves ? 'в другом месте' : 'здесь же'}, путь около ${way(told.other.path)}` : ''),
    } }],
  ground: {}, razes: true,
  // tall: the layers there are, 0: the drawing is no mosaic; begun: a link of it stands, marked by the player or not
  numbers: ({ all, fields = [], thrown = [], beside = [] }) => ({ begun: thrown.length > 0, tall: treeOf(linksIn(all, fields, beside))?.levels ?? 0 }),
  short: (n, keys) => `С каждого портала нужно до 4 ключей, почти все соберёте по пути. Сейчас не хватает у ${n}, всего ${keys}`,
  refusals: {
    fields: () => 'Мозаику здесь не построить: мало порталов или мешают линки. Обведите зону больше',
    begun: () => 'Линковка начата, и целой мозаики уже не выйдет: часть линков не кинуть. Если вы исключили портал или изменили зону, верните как было. Если нет, «Шаги» покажут, какие линки не кинуть',
    edited: () => 'Линковка начата, а рисунок уже не мозаика: его правили. Верните прежний рисунок или докидывайте этот по «Шагам»',
  },
};

// The mosaic of a drawing, told by its links alone, those that stood before it too. links: [[a, b]], points → {corners: three keys,
// levels, mids: the portal in the middle of each triangle, a triangle before those it is divided into} or null: it is none.
// So many links that don't cross leave no choice: one triangle holds all the rest, and one portal in it is linked to all of its corners
export function treeOf(links) {
  const near = new Map(), at = new Map();
  for (const link of links) {
    const [i, j] = link.map(coordKey);
    [i, j].forEach((k, n) => { if (!near.has(k)) { near.set(k, new Set()); at.set(k, link[n]); } });
    near.get(i).add(j); near.get(j).add(i);
  }
  const levels = SIZE.get(near.size), keys = [...near.keys()].sort();
  if (!levels || keys.reduce((sum, k) => sum + near.get(k).size, 0) !== 6 * keys.length - 12) return null;
  const within = (v) => { const has = fieldTest(v.map((k) => at.get(k))); return (k) => has(at.get(k)); };
  const divide = (v, level) => {
    if (level === 1) return [];
    const has = within(v), mid = keys.find((k) => !v.includes(k) && v.every((q) => near.get(q).has(k)) && has(k));
    if (!mid) return null;
    const parts = partsOf(v, mid).map((part) => divide(part, level - 1));
    return parts.every(Boolean) ? [mid, ...parts.flat()] : null;
  };
  for (const a of keys) for (const b of near.get(a)) if (b > a) for (const c of near.get(b)) {
    if (c < b || !near.get(a).has(c)) continue;
    const corners = [a, b, c], has = within(corners);
    if (!keys.every((k) => corners.includes(k) || has(k))) continue;
    const mids = divide(corners, levels);
    return mids && { corners, levels, mids };
  }
  return null;
}
// the three a triangle is divided into, in the order all of the type has them
export const partsOf = ([a, b, c], mid) => [[a, b, mid], [b, c, mid], [a, c, mid]];
