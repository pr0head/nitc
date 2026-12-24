// The requests of the last minute: the server allows 60 a minute for a player,
// whatever they are for. The map, COMM and the cards ask as they always have; the
// planning asks only while some are left for those.
import { preflightCooldown } from './retry-after.js';

const LIMIT = 60, WINDOW_MS = 60_000;
export const RESERVE = 10; // left for the map and COMM

export function createBudget(now = () => Date.now()) {
  let sent = []; // the times
  const recent = () => (sent = sent.filter((t) => now() - t < WINDOW_MS));
  return {
    note() { recent().push(now()); },
    left() { return Math.max(0, LIMIT - recent().length); },
    // how long to wait for n requests that leave the reserve; more than there can
    // ever be wait for a minute with none
    wait(n = 1) {
      const over = recent().length + Math.min(n, LIMIT - RESERVE) - (LIMIT - RESERVE);
      return over > 0 ? Math.max(0, sent[over - 1] + WINDOW_MS - now()) : 0;
    },
  };
}
export const budget = createBudget();

// when the planning may ask: neither the server has told to wait or failed nor is the minute spent
export const planPause = {
  note: (error) => preflightCooldown.note(error),
  remaining: (n = 1) => Math.max(preflightCooldown.remaining(), budget.wait(n)),
  canStart: (n = 1) => planPause.remaining(n) === 0,
  // what for: 'limit', 'server' (an error of it) or 'network'; null: no pause
  why: (n = 1) => (budget.wait(n) > preflightCooldown.remaining() ? 'limit' : preflightCooldown.why()),
};
