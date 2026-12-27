// «Звезда»: every field stands on one portal, its anchor. What the fields mean: plan-types.js; how it is
// worked out: calc-star.js. No DOM and no map here.
import { coordKey, validPoint } from '../game/link-rules.js';

export const star = {
  name: 'Звезда', about: 'Поля вокруг одной опоры', mode: 'star',
  icon: '<path d="M22 18L4 5M22 18L16 2M22 18L31 3M22 18L42 11M22 18L41 27M22 18L28 34M22 18L13 33M22 18L3 22"/><circle cx="22" cy="18" r="3.2" fill="currentColor"/>',
  limits: { portals: 300, km: 30 }, around: 0.2,
  anchors: 1, picks: 0,
  anchor: {
    title: 'Опора', each: ['опору'], none: 'Не задана', undo: 'Опора прежняя', pressed: 'опора. Чтобы сменить её',
    step: () => 'Опора звезды', ask: () => 'Нажмите портал, к которому сойдутся линки',
  },
  zones: { most: 1, title: 'Зона', name: 'Зона плана', step: 'Зона плана' },
  own: [{ key: 'way', none: 'wheel', fresh: 'fan', open: (r) => (r.way === 'fan' ? 'fan' : 'wheel'), keep: (r) => r.way === 'fan',
    control: { title: 'Что построить', list: [['fan', '<b>Веер</b><span>больше полей</span>'], ['wheel', '<b>Колесо</b><span>меньше бросков</span>']], undo: 'Способ прежний' } }],
  ground: {},
  baseOf: ({ shapes, anchor, portals }) => hubOf(shapes, anchor, portals),
  // to the anchor, all of them
  numbers: ({ links, base }) => (base.length === 1 ? { keys: links.filter((e) => e.to.key === base[0]).length } : {}),
  // a fan goes from any portal but the anchor, a wheel as it comes
  anew: (recipe, base) => recipe.way === 'fan' && !base,
  refusals: {
    enemy: (e, { or, quoted }) => `Опору${quoted(e.name)} держит противник. ${or('выберите другую')}`,
    under: (e, { or, quoted }) => `Опора${quoted(e.name)} накрыта полем, линк к ней не кинуть. ${or('выберите другую')}`,
    rays: (e, { num }) => `До опоры ${e.helps ? 'без сноса ' : ''}достают порталов: ${num(e.n)}. Нужно хотя бы два${e.helps ? '. Включите «Планировать снос» или измените зону' : ''}`,
  },
};

const triangles = (shapes) => shapes.filter((s) => s.type === 'polygon' && s.latLngs.length === 3).map((s) => s.latLngs);
const bare = ({ lat, lng }) => ({ lat, lng });
// the portal of that id, else the one vertex that every shape of the star has, or every triangle
function hubOf(shapes, id, portals) {
  const known = id && portals.find((p) => p.id === id && validPoint(p));
  if (known) return [{ ...bare(known), id, ...(known.name && { name: known.name }) }];
  const maps = (list) => list.map((v) => new Map(v.map((p) => [coordKey(p), p])));
  const common = (all) => (all.length > 1 ? [...all[0]].filter(([k]) => all.every((m) => m.has(k))) : []);
  const tris = maps(triangles(shapes)), whole = common(maps(shapes.map((s) => s.latLngs)));
  const hubs = whole.length === 1 ? whole : common(tris);
  return hubs.length === 1 ? [{ ...bare(hubs[0][1]), ...(id && { id }) }] : [];
}
