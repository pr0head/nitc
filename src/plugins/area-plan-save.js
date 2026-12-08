// Перенос рассчитанного порядка бросков в копию фигур плана. Источники — черновик,
// стороны линков, остановки маршрута и выбранные цели захвата.
export function pinAreaPlan(draft, steps, capture = []) {
  const shapes = structuredClone(draft);
  const copies = new Map(draft.map((shape,i) => [shape,shapes[i]]));
  // Одна сторона может входить в несколько фигур: записываем один и тот же
  // номер броска во все её копии, направление считаем от вершины каждой фигуры.
  let seq = 0;
  steps.forEach(({links}, stop) => links.forEach((edge) => {
    seq++;
    for (const {s,i,first} of edge.sides) {
      const copy = copies.get(s);
      copy.nitc ||= {};
      (copy.nitc.dir ||= [])[i] = edge.from === first ? 1 : 0;
      (copy.nitc.step ||= [])[i] = stop + 1;
      (copy.nitc.seq ||= [])[i] = seq;
    }
  }));
  if (capture.length) {
    (shapes[0].nitc ||= {}).capture = capture.map(({id,name,lat,lng}) => ({id,name,lat,lng}));
  }
  return shapes;
}

// При сравнении маршрутов порядок замыкания и обход вершин не важны.
const fieldKey = ({ps}) => ps.map((p) => p.key).sort().join('|');
const fieldKeys = (plan) => new Set(plan.order.steps.flatMap((s) => (s.fields || []).map(fieldKey)));

export function sameAreaFields(a,b) {
  const left = fieldKeys(a), right = fieldKeys(b);
  return left.size === right.size && [...left].every((key) => right.has(key));
}
