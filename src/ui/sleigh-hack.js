// A hack of the New Year sleigh, a joke on classic portal rules: a 5-minute
// cooldown between hacks and a burnout after 4 hacks in 4 hours. The loot is
// festive and imaginary — nothing reaches the game.
export const COOLDOWN_MS = 300e3;
export const BURNOUT_MS = 4 * 3600e3;
export const BURNOUT_HACKS = 4;
export const KEY_CHANCE = 0.25;

// [name, leveled]
const LOOT = [
  ['Мандарин', true], ['Снежок', false], ['Хлопушка', false], ['Гирлянда', true],
  ['Ёлочный шар', true], ['Бенгальский огонь', false], ['Оливье (редкий)', false],
];

// Hacks still inside the burnout window, oldest first.
export const recentHacks = (history, now) =>
  (Array.isArray(history) ? history : []).filter((t) => Number.isFinite(t) && t <= now && now - t < BURNOUT_MS).sort((a, b) => a - b);

// What a tap on the sleigh gets now: { kind: 'cooldown' | 'burnout', left }
// or { kind: 'hack', items: ['Мандарин L8 ×2', …], key }.
export function hackOutcome(history, now, rand = Math.random) {
  const hacks = recentHacks(history, now);
  if (hacks.length >= BURNOUT_HACKS) return { kind: 'burnout', left: hacks[0] + BURNOUT_MS - now };
  const last = hacks[hacks.length - 1];
  if (last != null && now - last < COOLDOWN_MS) return { kind: 'cooldown', left: last + COOLDOWN_MS - now };
  const pool = LOOT.slice();
  const items = [];
  for (let n = 2 + Math.floor(rand() * 3); n > 0 && pool.length; n--) {
    const [name, leveled] = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    const count = 1 + Math.floor(rand() * 3);
    items.push(`${name}${leveled ? ` L${1 + Math.floor(rand() * 8)}` : ''}${count > 1 ? ` ×${count}` : ''}`);
  }
  return { kind: 'hack', items, key: rand() < KEY_CHANCE };
}

// 4:37 under an hour, 3 ч 12 мин above it.
export function waitText(ms) {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const m = Math.ceil(s / 60);
  return `${Math.floor(m / 60)} ч ${m % 60} мин`;
}
