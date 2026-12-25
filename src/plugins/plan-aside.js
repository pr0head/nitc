// The steps of a plan and the prices of the player's changes counted in the worker (calc-worker.js): of a large
// plan they would hold the page for a part of a second. One worker, kept while the plan is on screen.
// Of the steps asked for while it counts only the last are counted next; the prices are counted one after
// another, after them, and are let go with the steps they are of. What the worker can't do, or doesn't
// answer in time, is counted here: the player waits longer, that is all. No DOM here.
import { fieldsOf, knowFields, planSteps, wrapSteps } from './plan-steps.js';
import { priceFor } from './plan-prices.js';

const PATIENCE_MS = 8_000;  // no answer for so long: there will be none
const FIRST_MS = 1_000;     // its first word, with its file on the way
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
  return ({ hello, price, input }) => {
    if (hello) return { hello };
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
// worker(): a new one. It is spoken to once and asked nothing till it answers: its file may be long on its
// way. first: how long a question waits for that; in vain, and all is counted here till the worker is heard
export function createAside({ worker, patience = PATIENCE_MS, first = FIRST_MS }) {
  let w = null, busy = null, next = null, prices = [], timer = null, lost = 0; // busy: {message, done, here}
  let held = null; // the input the worker has
  let heard = false, waits = false, spent = false; // waits: busy, for the first word of it; spent: that was in vain

  function lose() { w?.terminate(); w = held = null; heard = waits = spent = false; lost++; }
  function wake() {
    if (w || lost >= FAILS) return;
    try {
      const it = worker();
      it.onmessage = ({ data }) => { if (it === w) got(data); };
      it.onerror = (event) => { event?.preventDefault?.(); if (it === w) { lose(); here(); } };
      it.onmessageerror = () => { if (it === w) { lose(); here(); } };
      w = it;
      it.postMessage({ aside: { hello: true } });
    } catch (error) { console.error(error); lose(); }
  }
  const later = (does, ms) => { clearTimeout(timer); timer = setTimeout(does, ms); return timer; };
  function send(job) {
    busy = job;
    wake();
    if (!w || spent) here();
    else if (heard) post();
    else { waits = true; later(() => { spent = true; here(); }, first).unref?.(); }
  }
  function post() {
    const { input, price } = busy;
    try {
      w.postMessage({ aside: { price, ...((input !== held || !price) && { input }) } });
      held = input;
      // the next worker is not waited for either
      later(() => { console.error(new Error('the worker is silent')); lose(); wake(); spent = true; here(); }, patience).unref?.();
    } catch (error) { console.error(error); lose(); here(); }
  }
  function got(answer) {
    if (answer.hello) { heard = true; spent = false; if (waits) { waits = false; post(); } return; }
    clearTimeout(timer); lost = 0;
    const job = busy;
    if (answer.failed) here(); else if (job) end(() => job.done(answer));
  }
  // What is counted here goes by itself, each in a turn of its own
  function here() {
    waits = false;
    const job = busy;
    if (job) later(() => end(job.here), job.price ? 30 : 0);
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
    // the worker is on its way before it is asked
    wake,
    // whether there is somebody to count aside
    get works() { return lost < FAILS && !spent; },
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
    stop() { clearTimeout(timer); w?.terminate(); w = held = busy = next = null; heard = waits = spent = false; prices = []; },
  };
}
