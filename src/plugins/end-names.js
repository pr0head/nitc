// The names of the portals a plan has to do with and its own load doesn't tell: the ends
// of far links in the way. From what the app has read already; the cards are asked only
// for the portals the player is sent to, a few at a time and within the pause of the
// requests, each once. No DOM and no requests of its own here.
const BATCH = 10, GAP_MS = 20_000;

// known: [(portal) → its name or nothing]; ask(ids) → Promise of a Map with those that
// came, `known` tells their names then; pause: api/budget.js; onNews(): some have come
export function createEndNames({ known, ask, pause, onNews, now = () => Date.now() }) {
  const asked = new Set();
  let busy = false, last = -Infinity, timer = null, wanted = [];

  const of = (p) => { for (const name of known) { const got = name(p); if (got) return got; } return ''; };
  async function next() {
    const ids = [...new Set(wanted.filter((p) => p.id && !asked.has(p.id) && !of(p)).map((p) => p.id))].slice(0, BATCH);
    if (busy || !ids.length) return;
    const wait = Math.max(pause.remaining(ids.length), last + GAP_MS - now());
    if (wait > 0) {
      timer ??= setTimeout(() => { timer = null; next(); }, wait);
      timer.unref?.();
      return;
    }
    busy = true; last = now();
    const got = await ask(ids);
    busy = false;
    // what the pause has cut off is asked again, what failed is not
    for (const id of ids) if (got.has(id) || pause.canStart()) asked.add(id);
    if (got.size) onNews();
    next();
  }

  return {
    of,
    // the portals to be named, all of them each time
    want(portals) { wanted = portals; return next(); },
  };
}
