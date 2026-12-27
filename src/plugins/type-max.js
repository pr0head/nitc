// «Максимум полей»: as many fields as the zone allows, or as many as one walk with no way back leaves. What the fields mean: plan-types.js; how it is worked
// out: calc-max.js. No DOM and no map here.
export const max = {
  name: 'Максимум полей', about: 'Как можно больше полей в зоне', mode: 'fields',
  icon: '<path d="M4 33L4 4 40 3 40 33zM4 4L22 14 40 3M4 33L22 14 40 33M4 33L23 25 40 33M22 14L23 25"/>',
  limits: { portals: 300, km: 5 }, around: 0.2,
  anchors: 0, picks: 0,
  zones: { most: 1, title: 'Зона', name: 'Зона плана', step: 'Зона плана' },
  own: [{ key: 'pass', none: 'most', fresh: 'most', open: (r) => (r.pass === 'once' ? 'once' : 'most'), keep: (r) => r.pass === 'once',
    control: { title: 'Как строить', list: [['most', '<b>Больше опыта</b><span>все поля, что выйдут</span>'], ['once', '<b>Один проход</b><span>без возвратов</span>']], undo: 'Способ прежний' } }],
  ground: {}, razes: true,
  numbers: () => ({}),
  byHub: true,
  refusals: {
    fields: () => 'Ни одного поля построить нельзя: мешают линки или не хватает дальности. Обведите другую зону',
  },
};
