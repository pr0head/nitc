// Nine nested fields drawn one by one in no order, as a player of 1.7.7 did
const p = (lat, lng) => ({ lat, lng });
export const BASE = [p(56.272337, 37.137155), p(56.27847, 36.993846)];
export const TOPS = [[56.220105, 37.033685], [56.219463, 37.033016], [56.213053, 37.031008], [56.217272, 37.033323], [56.216435, 37.032817],
  [56.216108, 37.032607], [56.215589, 37.032051], [56.227384, 37.030515], [56.226872, 37.030218]].map(([lat, lng]) => p(lat, lng));
export const OUTER = TOPS[2];
const STEPS = [4, 5, 10, 6, 7, 8, 9, 2, 3];
export const nested = () => TOPS.map((top, i) => ({ type: 'polygon', color: '#a24ac3', latLngs: [...BASE, top].map((v) => ({ ...v })),
  nitc: { dir: [0, null, null], step: [1, STEPS[i], STEPS[i]] } }));
