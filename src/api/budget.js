// The request budget, counted on our side: how many authorized requests this
// page has sent within the last minute. The server's limit is shared by all of
// the player's tabs and devices, so this is a lower bound, not the exact count.
// The map, COMM and the cards ask as they always have, the map less often as the
// budget runs out; the planning asks only while some are left for those.
import { MAP } from '../config.js';
import { preflightCooldown } from './retry-after.js';

const WINDOW_MS = 60_000;
const CALM = 0.5;   // up to this share of the limit a move loads at full speed
const TIGHT = 0.9;  // from this share on it waits the longest
export const RESERVE = 10; // left for the map and COMM

export function createBudget(now = () => Date.now()) {
  const LIMIT = MAP.requestsPerMin;
  let sent = []; // the times
  const recent = () => (sent = sent.filter((t) => now() - t < WINDOW_MS));
  const spent = () => recent().length;
  return {
    spent,
    count() { recent().push(now()); },
    left: () => Math.max(0, LIMIT - spent()),
    // how long to wait for n requests that leave the reserve; more than there can
    // ever be wait for a minute with none
    wait(n = 1) {
      const over = spent() + Math.min(n, LIMIT - RESERVE) - (LIMIT - RESERVE);
      return over > 0 ? Math.max(0, sent[over - 1] + WINDOW_MS - now()) : 0;
    },
    // How long the map must rest before its new area is loaded: the usual
    // debounce, stretched as the minute's budget runs out. Fast panning then
    // skips the areas in between instead of running into 429.
    moveDelay() {
      const share = (spent() / LIMIT - CALM) / (TIGHT - CALM);
      const k = Math.max(0, Math.min(1, share));
      return Math.round(MAP.moveDebounceMs + k * (MAP.moveDebounceMaxMs - MAP.moveDebounceMs));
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
