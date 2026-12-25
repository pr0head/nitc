// The steps of the plan on screen with what they were counted from, always the two of one count. A press or an
// edit is answered at once, so then they are counted here; news of the map, of COMM or of the keys
// waits for the worker (plan-aside.js), and so does a place that opens. Till the answer the steps of
// before stay, if they are of the plan as it is; an answer goes on screen only if nothing has changed since it
// was asked for. No DOM here.
import { planSteps } from './plan-steps.js';
import { priceFor } from './plan-prices.js';
import { planText } from './plan-question.js';

const ROUNDS = 5;  // of marks changed by the steps and steps counted by the marks
const SMALL = 60;  // links of a plan: here they are counted sooner than they would come from the worker

// ask() → {id, plan: the drawing and its route, marks, rest: all else the steps go by, as text, world: what is known
// of the map, links: how many, input(): for planSteps()}; settle(steps, input): the marks against them → whether they have
// changed; shown(): there are steps to show that were waited for; trouble(error): they can't be counted
export function createNow({ ask, settle, aside, shown, trouble, small = SMALL }) {
  let last = null;   // the last count: {…ask(), input, now}
  let pair = null;   // the one on screen
  let ahead = null;  // the steps of an edit, counted before it was made
  let waiting = null, rounds = 0;
  const same = (a, b) => !!a && a.plan === b.plan && a.marks === b.marks && a.rest === b.rest && a.world === b.world;
  const take = (q, input, now) => (last = { ...q, input, now });

  // early: nobody waits for them yet, so they are not worth a stop of the page
  function send(q, early = false) {
    if (same(waiting, q)) { waiting.early &&= early; return; }
    waiting = { ...q, early };
    // of a question that is of no use any more plan-aside.js tells nothing
    const input = q.input(), told = (then) => (now) => { waiting = null; try { if (then(now)) shown(); } catch (error) { trouble(error); } };
    aside.steps(input, { done: told((now) => { take(q, input, now); return go(false); }), here() { if (waiting?.early) waiting = null; else told(() => go(true))(); } });
  }
  // → whether the steps on screen are those of now
  function go(here) {
    for (;;) {
      const q = ask();
      if (!same(last, q) && same(ahead, q)) last = { ...q, input: ahead.input, now: ahead.now };
      ahead = null;
      if (!same(last, q)) {
        if (!here && aside.works && q.links > small) { if (pair?.plan !== q.plan) pair = null; send(q); return false; }
        const input = q.input();
        take(q, input, planSteps(input));
      }
      if (rounds < ROUNDS && settle(last.now, last.input)) { rounds++; continue; }
      aside.forget(); waiting = null;
      if (pair !== last) aside.forgetPrices();
      pair = last;
      return true;
    }
  }

  return {
    // here: the player waits for it. → whether the steps are those of now, else shown() will tell
    recount({ here = false } = {}) { rounds = 0; return go(here); },
    // Counted beforehand, nobody looks at them yet → whether they are: a small plan isn't worth it, nor what is counted already
    warm() { const q = ask(); if (same(last, q) || !aside.works || q.links <= small) return false; rounds = ROUNDS; send(q, true); return true; },
    // what is on screen is of no use: another place opens, or none
    clear() { pair = null; aside.forgetPrices(); },
    // and nothing of the last count is
    drop() { this.clear(); last = ahead = waiting = null; aside.forget(); },
    // The steps on screen with a change of the plan that is made next: the same count is not made twice
    foresee(change, now) { if (!pair) return; const input = { ...pair.input, ...change }; ahead = { ...pair, plan: planText(pair.id, input.shapes, input.route), input, now }; },
    // A price by the steps on screen (plan-prices.js) → done(price, ms), never if others come first
    price(what, done) {
      const { input, now, links } = pair, of = pair, told = (...got) => { if (pair === of) done(...got); };
      if (links > small) { aside.price(input, now, what, told); return; }
      setTimeout(() => {
        if (pair !== of) return;
        const at = performance.now();
        let got = null;
        try { got = priceFor(input, now, what); } catch (error) { console.error(error); }
        told(got, performance.now() - at);
      }, 30);
    },
    get now() { return pair?.now ?? null; },
    get input() { return pair?.input ?? null; },
    get waits() { return !!waiting; },
  };
}
