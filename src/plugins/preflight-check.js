export const KEY_MAX_AGE = 120000;
export const PORTAL_MAX_AGE = 150000;
export const PRECHECK_FRESHNESS = 120000;
export const DETAIL_LIMIT = 20;
const PARALLEL = 2;

export function pendingPortalIds(plan, done) {
  return [...new Set(plan.order.steps.flatMap((step) => step.links
    .filter((edge) => !done.has(edge.id)).map((edge) => edge.from.id)).filter(Boolean))];
}

export async function collectPortalDetails(ids, { peek, read, cooldown, signal }) {
  const details = new Map(), missing = [];
  for (const id of new Set(ids)) {
    const cached = peek(id);
    if (cached) details.set(id, cached);
    else missing.push(id);
  }
  let next = 0;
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
