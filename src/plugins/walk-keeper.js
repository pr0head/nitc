// When the marks of the linking are read anew and written once more (link-walk.js, sync()):
// after another tab's writes, after the page has been away, and while there is something owed:
// marks that didn't fit, or that waited for a word of another tab. A 'storage' event may never
// come, so what is owed is written without it too. No DOM here, the events are draw-linkrun.js's.
const TOLD_MS = 50;       // what another tab writes at once is here by then
const OWED_MS = 1000;     // so long at most the marks wait
const FULL_MS = 30_000;   // with no room for them tried again ever more rarely, down to this

// onNews(): the marks have changed, or whether they fit has. always: to be told of anyhow
export function createKeeper({ walk, onNews, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null, at = 0, telling = false, always = false, tries = 0;
  function set(ms) {
    clearTimer(timer);
    at = now() + ms;
    timer = setTimer(run, ms);
  }
  function run() {
    const asked = telling, aloud = always;
    clearTimer(timer); timer = null; telling = always = false;
    if (!walk.on || !(asked || walk.owed)) { tries = 0; return; }
    const { full } = walk;
    tries = full ? tries + 1 : 0;
    const news = walk.sync(now());
    if (!walk.owed) tries = 0;
    if (news || aloud || walk.full !== full) onNews();
  }
  return {
    // Something may have been written elsewhere: read once all of it is here. The first word
    // counts, those after it don't put it off
    soon(aloud = false) {
      if (!walk.on) return;
      always ||= aloud;
      if (!telling) { telling = true; set(TOLD_MS); }
    },
    // the walk has marks it couldn't write
    owing() {
      const ms = walk.full ? Math.min(FULL_MS, OWED_MS * 2 ** tries) : OWED_MS;
      if (!telling && (timer == null || at > now() + ms)) set(ms);
    },
    // the page goes: now or never
    flush() { if (walk.on && walk.owed) run(); },
  };
}
