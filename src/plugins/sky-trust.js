// Whether COMM tells this player of the other faction's links. The documentation only says that the events closed to the other
// faction are left out, so what COMM doesn't tell of means nothing till the server has given a link_create of the other faction here
// at least once: captures don't prove it. Whoever has read COMM will do. The device remembers it for a week, for each account apart.
// It is lost when COMM has kept silent about such a link (untold() of sky-watch.js), till another one, thrown after that, is told of.
// No DOM here.
import { browserStorage } from '../state/plan-store.js';

const KEY = 'nitc.sky.comm', DAY = 86_400_000;
const WEEK_MS = 7 * DAY, ANEW_MS = DAY / 24; // it holds; it is written anew no oftener
const ACCOUNTS = 5;

// me() → {id, faction}, null: not known yet
export function createTrust({ me, storage = browserStorage, now = () => Date.now() }) {
  const seen = new Map(); // faction → {at: when a link of it was told of, time: when the newest was thrown}: whose the other one is may be learnt later
  let of = null, at = 0, no = 0; // the account read of; since when it holds; when it was lost
  function all() {
    try { const got = JSON.parse(storage.getItem(KEY) || '{}'); return Object.entries(got && typeof got === 'object' ? got : {}).filter(([, t]) => Number.isFinite(t) && Math.abs(t) <= now() && now() - Math.abs(t) < WEEK_MS); } catch { return []; }
  }
  function look() {
    const p = me();
    if (!p?.id || !p.faction) return false;
    if (p.id !== of) {
      if (of != null) seen.clear(); // the server may have told another account more
      const t = all().find(([id]) => id === p.id)?.[1] ?? 0;
      of = p.id; at = Math.max(0, t); no = Math.max(0, -t);
    }
    const last = Math.max(0, ...[...seen].filter(([faction, x]) => faction !== p.faction && x.time > no).map(([, x]) => x.at));
    if (last - at >= ANEW_MS) write(at = last);
    return at > 0 && now() - at < WEEK_MS;
  }
  // t: below zero, it was lost then
  function write(t) {
    try { storage.setItem(KEY, JSON.stringify(Object.fromEntries([[of, t], ...all().filter(([id]) => id !== of)].sort(([, x], [, y]) => Math.abs(y) - Math.abs(x)).slice(0, ACCOUNTS)))); } catch { /* it holds while the page is open */ }
  }
  return {
    hear(events) { for (const { kind, faction, time } of events) if (kind === 'link_create' && ['res', 'enl'].includes(faction)) seen.set(faction, { at: now(), time: Math.max(time, seen.get(faction)?.time ?? 0) }); },
    // COMM has kept silent → whether it was believed
    lose() { if (!look()) return false; at = 0; no = now(); write(-no); return true; },
    get ok() { return look(); },
  };
}
