// What the player presses in the linking while the steps are being counted waits for them, in its order: it is
// of the steps on screen, and a mark is made by the steps of now. What a waiting mark will come to is shown
// at once. No DOM here.

const SLOW_MS = 1000; // waiting longer than that is told of

// ready(): the steps on screen are those of now; mark(x), act(x): does what was pressed, a mark or something
// else; mine(): the plan pressed at is still the open one; recount(): its steps, now; slow(whether): they have been waiting long
export function createPresses({ ready, mark, act, mine = () => true, recount = () => {}, slow = () => {} }) {
  let list = [], timer = null, told = false;
  function watch() {
    if (list.length) { timer ??= setTimeout(() => slow(told = true), SLOW_MS); return; }
    clearTimeout(timer); timer = null;
    if (told) slow(told = false);
  }
  const presses = {
    get size() { return list.length; },
    // x: {…, key: of the mark, on: what it is to become}; without a key: something else than a mark
    add(x) { list.push(x); presses.next(); },
    // the steps of now are here: each of them may ask for others
    next() {
      while (list.length && ready()) { const x = list.shift(); if (x.key != null) mark(x); else act(x); }
      watch();
    },
    // what the waiting presses make of this mark, undefined: nothing
    want(key) { return list.filter((x) => x.key === key).at(-1)?.on; },
    // The place is left: the marks must not be lost, the rest is of no use. anew: made by the steps of now,
    // unless another plan is open already: there are no others for them than those on screen
    flush({ anew = false } = {}) {
      const marks = list.filter((x) => x.key != null);
      presses.clear();
      for (const x of marks) { if (anew && !ready() && mine()) recount(); mark(x); }
    },
    clear() { list = []; watch(); },
  };
  return presses;
}

// The marks of the walk as they are now, whatever the steps on screen were counted from
export const markOf = (walk, { t, e }) => (t ? walk.tasks.get(t.key)?.state ?? null : walk.thrown.has(e.id) ? walk.tasks.get(e.id)?.state ?? 'map' : null);
// where the pressed task or throw is among these steps, each is in one of them → {s, t} or {s, e}, null:
// nowhere, or it has come to what was pressed by itself
export function findPressed(steps, walk, { key, throws, on }) {
  for (const s of steps) {
    const x = (throws ? s.links : s.tasks).find((q) => (throws ? q.id : q.key) === key);
    if (!x) continue;
    const what = { [throws ? 'e' : 't']: x };
    return !!markOf(walk, what) === on ? null : { s, ...what };
  }
  return null;
}
// the step «шаг N» was said of: with the task t in it, else the first of portal p with something to do → its number, -1: none
export function findStep(steps, { t, p }) {
  const at = [(s) => s.tasks.some((x) => x.key === t), (s) => s.portal.key === p && !s.done, (s) => s.portal.key === p];
  for (const is of at) { const i = steps.findIndex(is); if (i >= 0) return i; }
  return -1;
}
