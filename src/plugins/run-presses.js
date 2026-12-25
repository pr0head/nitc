// What the player presses in the linking while the steps are being counted waits for them, in its order: it is
// of the steps on screen, and a mark is made by the steps of now. What a waiting mark will come to is shown
// at once. No DOM here.

// ready(): the steps on screen are those of now; act(x): does what was pressed
export function createPresses({ ready, act }) {
  let list = [];
  const presses = {
    get size() { return list.length; },
    // x: {…, key: of the mark, on: what it is to become}; without a key: something else than a mark
    add(x) { list.push(x); presses.next(); },
    // the steps of now are here: each of them may ask for others
    next() { while (list.length && ready()) act(list.shift()); },
    // what the waiting presses make of this mark, undefined: nothing
    want(key) { return list.filter((x) => x.key === key).at(-1)?.on; },
    // the place is left: the marks must not be lost, the rest is of no use. how(x): does it
    flush(how) { const marks = list.filter((x) => x.key != null); list = []; marks.forEach(how); },
    clear() { list = []; },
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
