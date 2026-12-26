// localStorage refused a write because it is full, not because it is blocked
export const isQuota = (e) => !!e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
