// Two versions of one plan. No DOM and no map here.
import { PAST_MAX } from './plan-format.js';

// the revisions exchanged, the latest last, each once
export const mergePast = (...lists) => {
  const all = lists.flat();
  return all.filter((r, i) => all.lastIndexOf(r) === i).slice(-PAST_MAX);
};
