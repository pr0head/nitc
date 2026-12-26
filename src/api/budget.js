// The request budget, counted on our side: how many authorized requests this
// page has sent within the last minute. The server's limit is shared by all of
// the player's tabs and devices, so this is a lower bound, not the exact count.
import { MAP } from '../config.js';

const WINDOW_MS = 60000;
const CALM = 0.5;   // up to this share of the limit a move loads at full speed
const TIGHT = 0.9;  // from this share on it waits the longest

export function createBudget(now = Date.now) {
  let sent = [];
  const spent = () => {
    const from = now() - WINDOW_MS;
    sent = sent.filter((t) => t > from);
    return sent.length;
  };
  return {
    spent,
    count() { spent(); sent.push(now()); },
    // How long the map must rest before its new area is loaded: the usual
    // debounce, stretched as the minute's budget runs out. Fast panning then
    // skips the areas in between instead of running into 429.
    moveDelay() {
      const share = (spent() / MAP.requestsPerMin - CALM) / (TIGHT - CALM);
      const k = Math.max(0, Math.min(1, share));
      return Math.round(MAP.moveDebounceMs + k * (MAP.moveDebounceMaxMs - MAP.moveDebounceMs));
    },
  };
}

export const budget = createBudget();
