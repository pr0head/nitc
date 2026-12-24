// The names of the portals a plan has to do with and its own load doesn't tell: the ends
// of far links in the way. From what the app has read already; the cards are asked only
// for the portals the player is sent to, ten in twenty seconds and within the pause of
// the requests, each once. No DOM and no requests of its own here.
const MOST = 10, WINDOW_MS = 20_000;

// known: [(portal) → its name or nothing]; ask(ids, signal) → Promise of a Map with those
// that came, `known` tells their names then; pause: api/budget.js; onNews(): some have come
export function createEndNames({ known, ask, pause, onNews, now = () => Date.now() }) {
  const asked = new Set();
  let busy = null, sent = [], timer = null, wanted = []; // busy: what calls the requests off; sent: the times of the last requests

  const of = (p) => { for (const name of known) { const got = name(p); if (got) return got; } return ''; };
  async function next() {
    const all = [...new Set(wanted.filter((p) => p.id && !asked.has(p.id) && !of(p)).map((p) => p.id))];
    if (busy || !all.length) return;
    sent = sent.filter((t) => t > now() - WINDOW_MS);
    const ids = all.slice(0, MOST - sent.length);
    const wait = ids.length ? pause.remaining(ids.length) : sent[0] + WINDOW_MS - now();
    if (wait > 0) {
      timer ??= setTimeout(() => { timer = null; next(); }, wait);
      timer.unref?.();
      return;
    }
    const { signal } = busy = new AbortController();
    sent.push(...ids.map(() => now()));
    const got = await ask(ids, signal);
    busy = null;
    // what the pause has cut off, or the player, is asked again, what failed is not
    for (const id of ids) if (got.has(id) || (!signal.aborted && pause.canStart())) asked.add(id);
    if (got.size) onNews();
    next();
  }

  return {
    of,
    // the portals to be named, all of them each time; none: nobody looks at them any more
    want(portals) {
      wanted = portals;
      if (portals.length) return next();
      busy?.abort();
    },
  };
}
