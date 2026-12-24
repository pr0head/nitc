// What «Земля» writes into the shapes on screen (draw-linkplan.js, which needs a
// map to load): a link turned, the order numbered, both reset. In place, as there.
import { coordKey, linkKey, pairKey } from '../../src/game/link-rules.js';

const sideKeys = (s) => {
  const keys = s.latLngs.map(coordKey);
  return keys.slice(0, s.type === 'polygon' ? undefined : -1).map((k, i) => [k, keys[(i + 1) % keys.length]]);
};
function set(shapes, id, values) {
  for (const s of shapes) {
    const sides = sideKeys(s);
    sides.forEach(([a, b], i) => {
      if (pairKey(a, b) !== id) return;
      for (const [k, v] of Object.entries(values(a))) {
        const row = sides.map((_, x) => s.nitc?.[k]?.[x] ?? null);
        row[i] = v;
        s.nitc = { ...s.nitc, [k]: row };
      }
    });
  }
}
const fromOf = (shapes, id) => {
  for (const s of shapes) for (const [i, [a, b]] of sideKeys(s).entries()) {
    const dir = s.nitc?.dir?.[i];
    if (pairKey(a, b) === id && dir != null) return dir ? a : b;
  }
  return null;
};
// a link not pinned goes from a, then from b
export function flip(shapes, a, b) {
  const id = linkKey(a, b), from = fromOf(shapes, id) === coordKey(a) ? coordKey(b) : coordKey(a);
  set(shapes, id, (first) => ({ dir: first === from ? 1 : 0 }));
}
// links: [[a, b], …], a step each
export const renumber = (shapes, links) =>
  links.forEach(([a, b], i) => set(shapes, linkKey(a, b), () => ({ step: i + 1, seq: i + 1 })));
export function unpin(shapes, field) {
  for (const s of shapes) {
    if (!s.nitc) continue;
    delete s.nitc[field];
    if (field === 'step') delete s.nitc.seq;
    if (!Object.keys(s.nitc).length) delete s.nitc;
  }
}
