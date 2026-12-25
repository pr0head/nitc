// The steps of a plan and the prices of the player's changes counted in the worker (calc-worker.js): of a large
// plan they would hold the page for a part of a second. One worker, kept while the plan is on screen.
// Of the steps asked for while it counts only the last are counted next; the prices are counted one after
// another, after them, and are let go with the steps they are of. What the worker can't do, or doesn't
// answer in time, is counted here: the player waits longer, that is all. No DOM here.
import { fieldsOf, knowFields, planSteps, wrapSteps } from './plan-steps.js';
import { priceFor } from './plan-prices.js';

const PATIENCE_MS = 15_000; // no answer for so long: there will be none
const FAILS = 2;            // workers lost one after another: there are to be none

// ---- what goes there and comes back ----
// what is known of the map (plan-sight.js) as it is now, without its functions
export const packed = ({ portals, corners, links, fields, names, wholes, sinces }) => ({ portals, corners, links, fields, names: new Map(names), wholes: new Map(wholes), sinces });
// the steps without their functions, and without what is worked out on the way
export function bareSteps(now) {
  for (const e of [...now.plan.links, ...now.plan.skipped]) { delete e.arc; delete e.sides; }
  return Object.fromEntries(Object.entries({ ...now, total: { ...now.total } }).filter(([, x]) => typeof x !== 'function'));
}

// The worker's part: what is told of one message
export function createCounting() {
  let held = null; // the steps asked for last: {input, now}
  return ({ price, input }) => {
    try {
      if (input) held = { input, now: null };
      const now = held.now ??= planSteps(held.input);
      if (!price) return { steps: bareSteps(now), fields: fieldsOf(input.shapes, input.route, { known: true }) };
      const at = performance.now();
      return { price: priceFor(held.input, now, price), ms: performance.now() - at };
    } catch (error) {
      console.error(error);
      return { failed: true };
    }
  };
}

// ---- the page's part ----
// worker(): a new one
export function createAside({ worker, patience = PATIENCE_MS }) {
  let w = null, busy = null, next = null, prices = [], timer = null, lost = 0; // busy: {message, done, here}
  let held = null; // the input the worker has

  function lose() { w?.terminate(); w = held = null; lost++; }
  function start() {
    const it = worker();
    it.onmessage = ({ data }) => { if (it === w) over(data); };
    it.onerror = (event) => { event?.preventDefault?.(); if (it === w) over(); };
    it.onmessageerror = () => { if (it === w) over(); };
    return it;
  }
  function send(job) {
    busy = job;
    if (lost >= FAILS) { over(); return; }
    try {
      w ??= start();
      const { input, price } = job;
      w.postMessage({ aside: { price, ...((input !== held || !price) && { input }) } });
      held = input;
      timer = setTimeout(() => { console.error(new Error('the worker is silent')); over(); }, patience);
      timer.unref?.();
    } catch (error) { console.error(error); over(); }
  }
  // got: its answer, none: it is lost. What is counted here goes by itself, each in a turn of its own
  function over(got) {
    clearTimeout(timer);
    if (got) lost = 0; else lose();
    const job = busy;
    if (!job) return;
    if (got && !got.failed) end(() => job.done(got));
    else timer = setTimeout(() => end(job.here), job.price ? 30 : 0);
  }
  function end(tell) {
    const { gone } = busy;
    busy = null;
    try { if (!gone) tell(); } finally { go(); }
  }
  function go() {
    if (busy) return;
    const job = next ?? prices.shift();
    if (job === next) next = null;
    if (job) send(job);
  }

  return {
    // whether there is somebody to count aside
    get works() { return lost < FAILS; },
    // The steps of this input → done(steps, as planSteps() has them) or here(): not worked out there
    steps(input, { done, here }) {
      if (busy && !busy.price) busy.gone = true;
      next = { input, here, done({ steps, fields }) { if (fields != null) knowFields(input.shapes, input.route, fields); done(wrapSteps(steps, input)); } };
      go();
    },
    // What is asked of the steps is of no use any more
    forget() { next = null; if (busy && !busy.price) busy.gone = true; },
    // A price (plan-prices.js) by the steps `now` of this input → done(price, ms)
    price(input, now, price, done) {
      prices.push({ input, price, done: (got) => done(got.price, got.ms), here() {
        const at = performance.now();
        let got = null;
        try { got = priceFor(input, now, price); } catch (error) { console.error(error); }
        done(got, performance.now() - at);
      } });
      go();
    },
    forgetPrices() { prices = []; if (busy?.price) busy.gone = true; },
    stop() { clearTimeout(timer); w?.terminate(); w = held = busy = next = null; prices = []; },
  };
}
