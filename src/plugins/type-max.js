// «Максимум полей»: as many fields as the zone allows. What the fields mean: plan-types.js; how it is worked
// out: calc-max.js. No DOM and no map here.
export const max = {
  name: 'Максимум полей', about: 'Как можно больше полей в зоне', mode: 'fields',
  icon: '<path d="M4 33L4 4 40 3 40 33zM4 4L22 14 40 3M4 33L22 14 40 33M4 33L23 25 40 33M22 14L23 25"/>',
  limits: { portals: 300, km: 5 }, around: 0.2,
  anchors: 0, picks: 0,
  zones: { most: 1, title: 'Зона', name: 'Зона плана', step: 'Зона плана' },
  own: [{ key: 'owned', none: false, fresh: false, open: (r) => !!r.owned, keep: (r) => r.owned === true, control: { text: 'Только с имеющимися ключами', undo: 'Ключи: как было' } }],
  ground: { strict: true },
  numbers: () => ({}),
  anew: () => false,
  byHub: true,
  refusals: {
    fields: (e, { or }) => `Ни одного поля построить нельзя: ${e.helps ? 'мешают чужие линки' : 'мешают линки или не хватает дальности'}. ${or('обведите другую зону')}`,
    keys: (e, { or }) => `С вашими ключами не построить ни одного поля. ${or('снимите ограничение')}`,
  },
};
