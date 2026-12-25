// What was worked out (calc-star.js, calc-nest.js) as the shapes of a plan: every field that
// closes is a triangle, a link that closes none a line, and the sides have the number and
// the direction of their throw (nitc.calc, plan-route.js). A side that stood before the plan
// is live: it isn't one of its links. No DOM and no map here.

// g: the ground; made: {throws, fields} of its run(); color: of the shapes; ink: link → the
// colour of its own the player gave it
export function calcShapes(g, made, { color, ink } = {}) {
  const point = (i) => ({ lat: g.list[i].lat, lng: g.list[i].lng }), key = (i, j) => (i < j ? i * g.list.length + j : j * g.list.length + i);
  const numbers = new Map(made.throws.map(([i, j], k) => [key(i, j), { from: i, n: k + 1 }])), drawn = new Set();
  const nitcOf = (sides) => {
    const calc = [], live = [], inks = [];
    for (const [i, j] of sides) {
      const t = numbers.get(key(i, j)), [x, y] = [g.list[i].key, g.list[j].key];
      calc.push(t ? (t.from === i ? t.n : -t.n) : null);
      live.push(t ? null : true);
      inks.push(ink?.get(x < y ? x + '|' + y : y + '|' + x) ?? null);
      drawn.add(key(i, j));
    }
    return { ...(calc.some((x) => x != null) && { calc }), ...(live.some(Boolean) && { live }), ...(inks.some(Boolean) && { ink: inks }) };
  };
  const shapes = made.fields.map((v) => ({ type: 'polygon', color, latLngs: v.map(point), nitc: nitcOf(v.map((p, k) => [p, v[(k + 1) % 3]])) }));
  for (const [i, j] of made.throws) if (!drawn.has(key(i, j))) shapes.push({ type: 'polyline', color, latLngs: [point(i), point(j)], nitc: nitcOf([[i, j]]) });
  return shapes;
}
