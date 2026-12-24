// A 1.7.7 store with every kind of plan it could hold, and the broken entries
// a store may have beside them. Invented portals.
const p = (lat, lng) => ({ lat, lng });
export const A = p(55.7512345, 37.6112345), B = p(55.7543211, 37.6198765), C = p(55.7487654, 37.6223344),
  D = p(55.7499999, 37.6155555), E = p(55.7600001, 37.6300009);
const line = (a, b, extra) => ({ type: 'polyline', color: '#a24ac3', latLngs: [a, b], ...extra });
const tri = (a, b, c, extra) => ({ type: 'polygon', color: '#5fe3c4', latLngs: [a, b, c], ...extra });
const ring = [p(55.74, 37.6), p(55.77, 37.6), p(55.77, 37.64), p(55.74, 37.64)];
const at = (day, h = 10, m = 33) => new Date(2026, 11, day, h, m).getTime();
const plan = (id, name, day, shapes, extra) => ({ id, name, created: at(day), updated: at(day, 12), view: { lat: 55.75, lng: 37.61, zoom: 15 }, shapes, ...extra });

export const NOW = at(24);
export const OLD = {
  drawn: plan('pmbdrawn01', 'Кафе', 1, [line(A, B), tri(A, B, C)]),
  nest: plan('pmbnest001', 'Вокзал', 2, [tri(A, B, C), tri(A, B, D), tri(A, B, E)]),
  layers: plan('pmblayers1', 'Накрытие 2026-12-03 10:33', 3, [tri(A, B, C), tri(A, B, D)],
    { area: { ring, mode: 'layers', capture: false, start: '' } }),
  fields: plan('pmbfields1', 'Поля 2026-12-04 10:33 (2)', 4, [tri(A, B, C, { nitc: { dir: [1, 0, 1], step: [1, 2, 3], seq: [1, 2, 3], live: [true, null, null] } })],
    { area: { ring, mode: 'fields', capture: true, start: '6d9f0c7e-1111-4222-8333-444455556666' } }),
  star: plan('pmbstar001', 'Звезда 2025-12-14 10:33', 5, [
    tri(A, B, C, { nitc: { dir: [1, null, 0], step: [2, 1, null], seq: [3, 1, null],
      capture: [{ id: '7a9f0c7e-1111-4222-8333-444455556666', name: 'Музей', lat: B.lat, lng: B.lng }] } }),
    line(A, E, { nitc: { dir: [0], step: [4], seq: [5] } })],
  { area: { ring, mode: 'star', anchor: '5d9f0c7e-1111-4222-8333-444455556666', capture: true, start: '' } }),
  named: plan('pmbimport1', 'От команды', 6, [{ type: 'polyline', latLngs: [A, C, D], color: '#ff0000' }]),
  unnamed: plan('pmbimport2', 'Импорт 2026-12-14 10:33', 7, [{ type: 'polyline', latLngs: [A, C], color: 'red' }]),
  draft: plan('pmbdraft01', 'Черновик 2026-12-08 09:05', 8, [line(B, C)]),
  noView: plan('pmbnoview1', 'Без места', 9, [line(C, D)], { view: null }),
};
// kept out of the new store: no id, no shapes at all, nothing drawn, nothing valid
export const BROKEN = [null, 7, { name: 'Без номера', shapes: [line(A, B)] }, { id: 'pmbbroken1', name: 'Без фигур' },
  { id: 'pmbempty01', name: 'Пустой', shapes: [] }, { id: 'pmbbroken2', name: 'Негодный', shapes: [{ type: 'polyline', latLngs: [A] }] }];
// one shape of two is broken: the plan comes without it
export const HALF = plan('pmbhalf001', 'Половина', 10, [{ type: 'polygon', latLngs: [A, B] }, line(A, D)]);

export const oldStore = (plans = Object.values(OLD), active = plans.at(-1)?.id ?? null) =>
  JSON.stringify({ active, plans });
export const shapes = { line, tri };
