export function retryAfterSeconds(header, now = Date.now()) {
  if (!header) return 0;
  if (/^\d+$/.test(header.trim())) {
    const seconds = Number(header);
    return Number.isFinite(seconds) ? seconds : 0;
  }
  const time = Date.parse(header);
  return Number.isFinite(time) ? Math.max(0, Math.ceil((time - now) / 1000)) : 0;
}

export const isLimit = (error) => error?.status === 429 || error?.code === 'rate_limited';

// The pause after a request that failed: for the limit and an error of the server as long as
// it asks for, else 30 seconds; without a connection 10. Those two are over as soon as the
// server answers anything (ok), the limit is not
export function createCooldown(now = Date.now) {
  let limit = 0, down = 0, reason = null;
  const until = () => Math.max(limit, down);
  return {
    note(error) {
      const why = isLimit(error) ? 'limit' : error?.status >= 500 ? 'server' : error?.code === 'network' ? 'network' : null;
      if (!why) return;
      const seconds = Number(error.retryAfter), at = now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : why === 'network' ? 10 : 30) * 1000;
      if (why === 'limit') limit = Math.max(limit, at); else if (at >= down) { down = at; reason = why; }
    },
    ok() { down = 0; },
    remaining() { return Math.max(0, until() - now()); },
    canStart() { return now() >= until(); },
    limited() { return Math.max(0, limit - now()); }, // the pause for the limit alone
    // 'limit', 'server' or 'network', null: no pause
    why() { return now() >= until() ? null : limit >= down ? 'limit' : reason; },
  };
}

// The pause the server asked for, one for the whole page: the transport notes
// every 429 here, and whatever loads by itself (map, COMM, score, keys, the
// planners) waits it out. The planning waits after an error of the server or of
// the connection too; the map, COMM and score wait for the limit alone.
export const preflightCooldown = createCooldown(() => Date.now());
