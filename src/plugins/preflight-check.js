// Карточки порталов для проверки плана (plan-check.js).
// Сначала используем свежий кэш, новые запросы ограничиваем бюджетом и паузой API.
export const PORTAL_MAX_AGE = 150000;
export const DETAIL_LIMIT = 10;
const PARALLEL = 2;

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
        if (!signal.aborted) cooldown.note(error);
      }
    }
  }));
  return details;
}
