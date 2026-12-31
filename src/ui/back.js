// The Back button (Android's, and the browser's) closes the topmost open layer
// — a dialog, modal, the portal card, an open panel or mode — instead of
// leaving the app. A layer, when it opens, puts an entry into the history;
// Back takes it out and closes the layer; closing the layer any other way
// (its ×, Escape, a tap outside) takes its entry out too.
//   backOpen(close)   — the layer opened; close() closes it (and must call
//                       backClosed itself — a no-op by then)
//   backClosed(close) — the layer closed by other means
//   afterBack(fn)     — fn once our pending back() calls have landed: an
//                       address written before then would be undone by them
//   backUnder(fn)     — the layers opened in fn go under those there are: a part of
//                       the app that has come late (plugins/planning-door.js)
//   passLink()        — a link was put into the open tab. It is an entry of its own,
//                       not a Back: the topmost layer makes way for what it opens,
//                       but one opened with {stays: true} (a place of the plan). Told by the entry: a step back
//                       to an address of before changes it too, and that is no link
const stack = []; // close functions, the newest last
let skip = 0;     // our own history.back() calls: their popstate is not a Back
let owed = 0;     // entries for layers opened while such a call is in flight
let waiting = []; // afterBack() callbacks
let floor = null; // backUnder(): where the next layer goes
const staying = new WeakSet();
let linked = false; // the entry we are at was a link's a moment ago

// a new entry repeats the current address, and with it the tag deep-link.js puts on it
const push = () => { claim(); history.pushState({ ...history.state, nitc: true }, ''); };
// an entry without our mark is one we haven't met: a link's
const claim = () => { if (!history.state?.nitc) history.replaceState({ ...history.state, nitc: true }, ''); };

export function backOpen(close, { stays = false } = {}) {
  if (stack.includes(close)) return;
  if (stays) staying.add(close);
  if (floor == null) stack.push(close); else stack.splice(floor++, 0, close);
  // pushing now would race the pending back() and lose the new entry
  if (skip) owed++; else push();
}

export function afterBack(fn) {
  if (skip) waiting.push(fn); else fn();
}

export function backClosed(close) {
  const i = stack.lastIndexOf(close);
  if (i < 0) return;
  stack.splice(i, 1);
  if (owed) { owed--; return; } // its entry was never pushed
  skip++;
  history.back();
}

export function backUnder(fn) {
  floor = 0;
  try { return fn(); } finally { floor = null; }
}

export function passLink() {
  const top = stack[stack.length - 1], { href } = location;
  if (!linked || !top || staying.has(top)) return;
  linked = false;
  stack.pop();
  top();
  if (location.href !== href) history.replaceState(history.state, '', href); // a card takes its #p= along
}

addEventListener('popstate', () => {
  linked = !history.state?.nitc;
  if (linked) { claim(); return; }
  if (skip) {
    if (--skip === 0) {
      for (; owed; owed--) push();
      const fns = waiting;
      waiting = [];
      fns.forEach((fn) => fn());
    }
    return;
  }
  stack.pop()?.();
});
