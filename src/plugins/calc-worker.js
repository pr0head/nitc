// The worker of the calculations (plan-calc.js): takes everything at once, asks for nothing,
// tells how far it is and gives the result of recalc(), or null if it has failed. With {count}
// it counts the numbers of a plan as it is (plan-count.js).
import { recalc } from './plan-recalc.js';
import { unpacked } from './plan-count.js';
import { numbersOf } from './plan-figures.js';
import { planSteps } from './plan-steps.js';

function count({ keys, recipe, data, ...input }) {
  return numbersOf(planSteps({ ...input, data: unpacked(data), stock: keys ? (id) => keys.get(id) ?? 0 : undefined }), recipe);
}

self.onmessage = ({ data: input }) => {
  if (input.count) {
    let numbers = null;
    try { numbers = count(input.count); } catch (error) { console.error(error); }
    self.postMessage({ numbers });
    return;
  }
  let last = 0;
  try {
    const { shown } = input.data; // when the load was made: it had all there is around its portals
    const data = { ...input.data, whole: () => shown, since: () => shown };
    self.postMessage({ result: recalc({ ...input, data }, (x) => {
      if (x - last < 0.02) return;
      last = x;
      self.postMessage({ progress: x });
    }) });
  } catch (error) {
    console.error(error);
    self.postMessage({ result: null });
  }
};
