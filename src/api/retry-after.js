export function retryAfterSeconds(header, now = Date.now()) {
  if (!header) return 0;
  if (/^\d+$/.test(header.trim())) {
    const seconds = Number(header);
    return Number.isFinite(seconds) ? seconds : 0;
  }
  const time = Date.parse(header);
  return Number.isFinite(time) ? Math.max(0, Math.ceil((time - now) / 1000)) : 0;
}

export function createCooldown(now = Date.now) {
  let until = 0;
  return {
    note(error) {
      if (error?.status !== 429 && error?.code !== 'rate_limited') return;
      const seconds = Number(error.retryAfter);
      until = Math.max(until, now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 30) * 1000);
    },
    remaining() { return Math.max(0, until - now()); },
    canStart() { return now() >= until; },
  };
}

// The pause the server asked for, one for the whole page: the transport notes
// every 429 here, and whatever loads by itself (map, COMM, score, keys, the
// planners) waits it out.
export const preflightCooldown = createCooldown();
