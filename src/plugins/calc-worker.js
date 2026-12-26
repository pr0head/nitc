// The worker of the calculations (plan-calc.js): takes everything at once, asks for nothing,
// tells how far it is and gives the result of recalc(), or null if it has failed. With {aside}
// it counts the steps of a plan as it is, and the prices of its changes (plan-aside.js).
import '../compat.js'; // before all the rest
import { recalc } from './plan-recalc.js';
import { createCounting } from './plan-aside.js';

const count = createCounting();

self.onmessage = ({ data: input }) => {
  if (input.aside) { self.postMessage(count(input.aside)); return; }
  let last = 0;
  self.postMessage({ progress: 0 }); // it is here: a long calculation isn't taken for a lost one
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
