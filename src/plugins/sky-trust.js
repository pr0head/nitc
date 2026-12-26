// Whether COMM tells this player of the other faction's links. The documentation only says that the events closed to the other
// faction are left out, so what COMM doesn't tell of means nothing till the server has given a link_create of the other faction here
// at least once: captures don't prove it. Whoever has read COMM will do. The device remembers it for a week, for each account apart.
// No DOM here.
import { browserStorage } from '../state/plan-store.js';

const KEY = 'nitc.sky.comm', DAY = 86_400_000;
const WEEK_MS = 7 * DAY, ANEW_MS = DAY / 24; // it holds; it is written anew no oftener
const ACCOUNTS = 5;

// me() → {id, faction}, null: not known yet
export function createTrust({ me, storage = browserStorage, now = () => Date.now() }) {
  const seen = new Map(); // faction → when a link of it was told of: whose the other one is may be learnt later
  let of = null, at = 0;  // the account read of, and since when it holds
  function all() {
    try { const got = JSON.parse(storage.getItem(KEY) || '{}'); return Object.entries(got && typeof got === 'object' ? got : {}).filter(([, t]) => Number.isFinite(t) && t <= now() && now() - t < WEEK_MS); } catch { return []; }
  }
  function look() {
    const p = me();
    if (!p?.id || !p.faction) return false;
    if (p.id !== of) { of = p.id; at = all().find(([id]) => id === p.id)?.[1] ?? 0; }
    const last = Math.max(0, ...[...seen].filter(([faction]) => faction !== p.faction).map(([, t]) => t));
    if (last - at >= ANEW_MS) {
      at = last;
      try { storage.setItem(KEY, JSON.stringify(Object.fromEntries([[p.id, at], ...all().filter(([id]) => id !== p.id)].sort(([, x], [, y]) => y - x).slice(0, ACCOUNTS)))); } catch { /* it holds while the page is open */ }
    }
    return at > 0 && now() - at < WEEK_MS;
  }
  return {
    hear(events) { for (const { kind, faction } of events) if (kind === 'link_create' && ['res', 'enl'].includes(faction)) seen.set(faction, now()); },
    get ok() { return look(); },
  };
}
