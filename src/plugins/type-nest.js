// «Матрёшка»: fields one in another over the link of two anchors, on both of its sides if there are zones
// there. What the fields mean: plan-types.js; how it is worked out: calc-nest.js. No DOM and no map here.
import { coordKey, fieldBank, fieldSize, fieldTest, linkKey } from '../game/link-rules.js';
import { plural } from './plan-text.js';

const KM2 = 6371 ** 2; // of a unit of fieldSize()
export const nest = {
  name: 'Матрёшка', about: 'Вложенные поля на двух опорниках', mode: 'layers',
  icon: '<path d="M4 33H40L22 3zM4 33L22 13 40 33M4 33L22 23 40 33"/>',
  limits: { portals: 1000, km: 30 }, around: 0.25,
  anchors: 2, picks: 300, down: 20,
  anchor: {
    title: 'Основание', each: ['первый опорник', 'второй опорник'], none: 'Не задан', undo: 'Основание прежнее', pressed: 'опорник. Чтобы сменить его',
    found: 'Приложение ищет опорники внутри зоны. Портал вне зоны выберите сами: «Изменить»', own: 'выбран вручную',
    step: (k) => `Основание, ${k + 1} из 2`,
    ask: (k, change, off) => `Нажмите ${change ? 'портал' : k ? 'второй опорник' : 'первый опорник'}${off ? '' : ' или доверьте выбор приложению'}`,
    zone: (n, max) => `В зоне ${plural(n, 'портал', 'портала', 'порталов')}${n > max ? `, оба опорника подбираем до ${max}` : ''}. `,
    many: (max) => `Чтобы подобрать оба, вернитесь на шаг и уменьшите зону: нужно не больше ${max} порталов`,
    let: (k, change) => (change ? 'Подобрать' : k ? 'Подобрать второй' : 'Подобрать оба'),
  },
  // each zone apart from the others is a load of its own, and a calculation has two dozen (plan-calc.js)
  zones: {
    first: true, most: 5, title: 'Зона вершин', titles: 'Зоны вершин', name: 'Зона 1', step: 'Зона вершин',
    full: (n) => `В матрёшке может быть не больше ${n} зон`, across: 'Зона пересекает основание: слои строятся с обеих сторон', beside: 'Зона по другую сторону основания достроит матрёшку туда',
    bare: (names) => `Нет вершин в зонах: ${names}. Их порталы не вкладываются в слои или до опорников не дотянуться`,
  },
  // no parameter: the mark of a plan of now that has no base yet. One of old has none either, and there its drawing tells it (baseOf)
  own: [{ key: 'tie', none: false, fresh: true, open: () => true, keep: (r, base) => !base.length && r.tie === true }],
  ground: { beyond: true, over: true },
  baseOf: ({ shapes, tie }) => (tie === undefined ? sideOf(shapes) : []),
  byLines: nested,
  // layers: vertices joined to both anchors, sizes: of the smallest and the largest layer, km²
  numbers({ all, spots, base, recipe, fields = [] }) {
    if (base.length !== 2) return {};
    const to = (key) => new Set(all.flatMap((e) => (e.a.key === key ? [e.b.key] : e.b.key === key ? [e.a.key] : [])));
    const other = to(base[1]), at = new Map([...to(base[0])].filter((k) => k !== base[1] && other.has(k)).map((k) => [k, spots.get(k)]));
    // a side that stood before the plan is no link of it, but it is drawn
    for (const { ps } of fields) if (base.every((k) => ps.some((p) => p.key === k))) { const top = ps.find((p) => !base.includes(p.key)); at.set(top.key, top); }
    const tops = [...at.keys()], sizes = tops.map((k) => fieldSize([...recipe.base, at.get(k)]) * KM2);
    return { layers: tops.length, sizes: tops.length ? [Math.min(...sizes), Math.max(...sizes)] : null };
  },
  refusals: {
    pick: (e, { num }) => `Подобрать оба опорника можно, пока в зоне до ${e.max} порталов, сейчас ${num(e.n)}. Выберите один сами`,
    enemy: (e, { or, quoted }) => `Опорник${quoted(e.name)} держит противник. ${or('выберите другой')}`,
    under: (e, { or, quoted }) => `Опорник${quoted(e.name)} накрыт полем, линк с него не кинуть. ${or('выберите другой')}`,
    base: (e, { or }) => `Между опорниками не провести линк: ${e.helps ? 'мешают чужие линки' : 'мешают линки или не хватает дальности'}. ${or('выберите другие')}`,
    layers: (e, { or }) => `Ни один портал зоны не достаёт до обоих опорников без помех. ${or('измените зону или основание')}`,
  },
};

const triangles = (shapes) => shapes.filter((s) => s.type === 'polygon' && s.latLngs.length === 3).map((s) => s.latLngs);
const bare = ({ lat, lng }) => ({ lat, lng });
// the side with the deepest pile of triangles on it, each inside the next, on both its banks
function sideOf(shapes) {
  const sides = new Map();
  for (const v of triangles(shapes)) v.forEach((a, i) => {
    const b = v[(i + 1) % 3], id = linkKey(a, b);
    if (!sides.has(id)) sides.set(id, { a, b, tops: new Map() });
    sides.get(id).tops.set(coordKey(v[(i + 2) % 3]), v[(i + 2) % 3]);
  });
  const depth = ({ a, b, tops }) => [1, -1].reduce((sum, bank) => {
    const pile = [...tops.values()].filter((p) => fieldBank(a, b, p) === bank).map((p) => ({ p, size: fieldSize([a, b, p]) })).sort((x, y) => x.size - y.size);
    let last = null, n = 0;
    for (const { p } of pile) if (!last || fieldTest([a, b, p])(last)) { last = p; n++; }
    return sum + n;
  }, 0);
  // of equally deep ones that of the most triangles; none, if there is no telling
  const ranked = [...sides.values()].filter((s) => s.tops.size > 1).map((s) => ({ s, n: depth(s) })).sort((x, y) => y.n - x.n || y.s.tops.size - x.s.tops.size);
  const [top, next] = ranked;
  return top && !(next && next.n === top.n && next.s.tops.size === top.s.tops.size) ? [bare(top.s.a), bare(top.s.b)] : [];
}

// Of a plan that comes with neither a type nor an area. A nest: triangles,
// three at least, all over the same two portals, each strictly inside the next one
// out, and maybe lines from a top to the next one, nothing else;
// the order of the shapes and of their points is any.
function nested(shapes) {
  const fields = shapes.filter((s) => s.type === 'polygon'), lines = shapes.filter((s) => s.type !== 'polygon');
  if (fields.length < 3 || !fields.every((s) => s.latLngs.length === 3)) return false;
  const rings = fields.map((s) => new Map(s.latLngs.map((p) => [coordKey(p), p])));
  const base = [...rings[0]].filter(([k]) => rings.every((r) => r.has(k)));
  if (base.length !== 2 || rings.some((r) => r.size !== 3)) return false;
  const [[ka, a], [kb, b]] = base;
  const tops = rings.map((r) => [...r].find(([k]) => k !== ka && k !== kb)[1])
    .map((p) => ({ p, size: fieldSize([a, b, p]) })).sort((x, y) => x.size - y.size);
  if (!tops.every(({ p }, i) => !i || fieldTest([a, b, p])(tops[i - 1].p))) return false;
  const at = new Map(tops.map(({ p }, i) => [coordKey(p), i]));
  const ties = lines.every((s) => s.latLngs.every((p, i, all) => at.has(coordKey(p)) && (!i || Math.abs(at.get(coordKey(p)) - at.get(coordKey(all[i - 1]))) === 1)));
  return ties;
}
