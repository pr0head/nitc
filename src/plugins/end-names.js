// The names of the portals a plan has to do with and its own load doesn't tell: the ends
// of far links in the way. From what the app has read already; the cards are asked only
// for the portals the player is sent to, ten in twenty seconds and within the pause of
// the requests, each once. No DOM and no requests of its own here.
const MOST = 10, WINDOW_MS = 20_000;

// known: [(portal) → its name or nothing]; ask(ids) → Promise of a Map with those that
// came, `known` tells their names then; pause: api/budget.js; onNews(): some have come
export function createEndNames({ known, ask, pause, onNews, now = () => Date.now() }) {
  const asked = new Set();
  let busy = false, sent = [], timer = null, wanted = []; // sent: the times of the last requests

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
    busy = true; sent.push(...ids.map(() => now()));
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
