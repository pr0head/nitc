// The numbers of «Параметры» counted in the worker (calc-worker.js): the steps of a large plan would
// hold the page for a part of a second at every load of the map. One worker, kept while the panel is
// open. Of what is asked while it counts only the last is counted next. No DOM here.

// worker(): a new one; onDone(numbers): numbersOf() of plan-figures.js; onFail(input): not worked out there
export function createPlanCounter({ worker, onDone, onFail }) {
  let w = null, busy = null, next = null;
  function send(input) {
    busy = input;
    try {
      w ??= start();
      w.postMessage({ count: input });
    } catch (error) { console.error(error); over(null); }
  }
  function start() {
    const it = worker();
    it.onmessage = ({ data }) => { if (it === w) over(data.numbers); };
    it.onerror = (event) => { event?.preventDefault?.(); if (it === w) over(null); };
    return it;
  }
  function over(numbers) {
    const was = busy, then = next;
    busy = next = null;
    // one that has failed may be of no use for the next either
    if (!numbers) { w?.terminate(); w = null; }
    if (then) send(then); else if (numbers) onDone(numbers); else onFail(was);
  }
  return {
    // input: as planSteps() has it, with {keys, recipe}; data without its functions
    ask(input) { if (busy) next = input; else send(input); },
    stop() { w?.terminate(); w = busy = next = null; },
  };
}

// what is known of the map (plan-sight.js) as it goes to the worker, and as planSteps() has it there
export const packed = ({ portals, corners, links, fields, names, wholes, sinces }) => ({ portals, corners, links, fields, names, wholes, sinces });
export const unpacked = (data) => ({ ...data, whole: (key) => data.wholes.get(key) ?? 0, since: (id) => data.sinces.get(id) ?? 0 });
