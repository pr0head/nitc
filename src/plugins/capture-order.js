export function captureOrder(portals, start, end, distance) {
  const rest = portals.slice(), order = [];
  let last = start;
  while (rest.length) {
    const cost = (p) => last ? distance(last, p) : end ? -distance(p, end) : 0;
    const i = rest.reduce((best, p, j) => cost(p) < cost(rest[best]) ? j : best, 0);
    last = rest.splice(i, 1)[0];
    order.push(last);
  }
  return order;
}
