// Карточки порталов для проверки плана (plan-check.js).
// Сначала используем свежий кэш, новые запросы ограничиваем бюджетом и паузой API.
import { isLimit } from '../api/retry-after.js';

export const PORTAL_MAX_AGE = 150000;
export const DETAIL_LIMIT = 10;
const PARALLEL = 2;

// cached(id, maxAge) → what is kept of the card, get(id, signal) → its data anew
export function createCards({ cached, get, cooldown }) {
  const load = (ids, signal, maxAge) => collectPortalDetails(ids, {
    peek: (id) => cached(id, maxAge),
    read: async (id) => {
      const data = await get(id, signal);
      return data ? { data, at: Date.now() } : null;
    },
    cooldown, signal,
  });
  return {
    // for the check → how many came; again: by hand, not from what is kept
    check: async (ids, signal, again) => (await load(ids, signal, again ? 0 : PORTAL_MAX_AGE)).size,
    // however old: a name doesn't change
    names: (ids, signal) => load(ids, signal, Infinity),
  };
}

export async function collectPortalDetails(ids, { peek, read, cooldown, signal }) {
  const details = new Map(), missing = [];
  for (const id of new Set(ids)) {
    const cached = peek(id);
    if (cached) details.set(id, cached);
    else missing.push(id);
  }
  let next = 0;
  // Кэш не расходует лимит. При паузе не начинаем новые запросы, а уже
  // запущенные могут завершиться, пока проверка не отменена.
  const count = Math.min(missing.length, DETAIL_LIMIT);
  await Promise.all(Array.from({ length: Math.min(PARALLEL, count) }, async () => {
    while (!signal.aborted && cooldown.canStart() && next < count) {
      const id = missing[next++];
      try {
        const entry = await read(id, signal);
        if (!signal.aborted && entry) details.set(id, entry);
      } catch (error) {
        // одна карточка с ошибкой сервера не останавливает остальные
        if (!signal.aborted && isLimit(error)) cooldown.note(error);
      }
    }
  }));
  return details;
}
