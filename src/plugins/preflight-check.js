// Карточки порталов для проверки плана (plan-check.js).
// Сначала используем свежий кэш, новые запросы ограничиваем бюджетом и паузой API.
import { isLimit } from '../api/retry-after.js';

export const PORTAL_MAX_AGE = 150000;
// За раз спрашиваем не больше DETAIL_LIMIT карточек: столько уже полученные считаются, пока спрашиваем остальные
export const PORTAL_KNOWN = 600000;
export const DETAIL_LIMIT = 10;
const PARALLEL = 2;

// cached(id, maxAge) → what is kept of the card, get(id, signal) → its data anew
export function createCards({ cached, get, cooldown }) {
  const load = (ids, signal, maxAge, known = maxAge) => collectPortalDetails(ids, {
    peek: (id) => cached(id, maxAge), known: (id) => cached(id, Math.max(maxAge, known)),
    read: async (id) => {
      const data = await get(id, signal);
      return data ? { data, at: Date.now() } : null;
    },
    cooldown, signal,
  });
  return {
    // for the check → how many came; again: by hand, not from what is kept
    check: async (ids, signal, again) => (await load(ids, signal, again ? 0 : PORTAL_MAX_AGE, PORTAL_KNOWN)).size,
    // however old: a name doesn't change
    names: (ids, signal) => load(ids, signal, Infinity),
  };
}

// Сначала карточки, которых ещё нет, потом самые старые: каждый повтор спрашивает следующие
export async function collectPortalDetails(ids, { peek, known = peek, read, cooldown, signal }) {
  const details = new Map(), missing = [];
  for (const id of new Set(ids)) {
    const fresh = peek(id), cached = fresh ?? known(id);
    if (cached) details.set(id, cached);
    if (!fresh) missing.push(id);
  }
  missing.sort((a, b) => (details.get(a)?.at ?? 0) - (details.get(b)?.at ?? 0));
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
