// The worker of the calculations (plan-calc.js): takes everything at once, asks for nothing,
// tells how far it is and gives the result of recalc(), or null if it has failed.
import { recalc } from './plan-recalc.js';

self.onmessage = ({ data: input }) => {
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
