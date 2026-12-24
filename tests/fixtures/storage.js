// One localStorage shared by several tabs: a size limit, a tab that dies on its
// Nth write, and 'storage' events that reach the other tabs late.
export function createStorage({ limit = Infinity } = {}) {
  const data = new Map();
  const tabs = new Set();
  const size = () => { let n = 0; for (const [k, v] of data) n += k.length + v.length; return n; };
  return {
    data, size,
    setLimit(n) { limit = n; },
    json: (key) => JSON.parse(data.get(key) ?? 'null'),
    openTab() {
      const tab = { events: [], dead: false, blocked: false, crashAfter: Infinity };
      const alive = () => {
        if (tab.dead) return false;
        if (tab.crashAfter-- > 0) return true;
        tab.dead = true;
        return false;
      };
      const tell = (key) => { for (const other of tabs) if (other !== tab) other.events.push(key); };
      const check = () => { if (tab.blocked) throw new Error('SecurityError'); };
      tab.storage = {
        get length() { check(); return data.size; },
        key(i) { check(); return [...data.keys()][i] ?? null; },
        getItem(k) { check(); return data.get(k) ?? null; },
        setItem(k, v) {
          check();
          if (!alive()) throw new Error('the tab is gone');
          const old = data.get(k);
          if (old === v) return;
          if (size() - (old === undefined ? 0 : k.length + old.length) + k.length + v.length > limit) throw new Error('QuotaExceededError');
          data.set(k, v); tell(k);
        },
        removeItem(k) { check(); if (!alive()) throw new Error('the tab is gone'); if (data.delete(k)) tell(k); },
      };
      tab.close = () => { tabs.delete(tab); tab.dead = true; };
      tabs.add(tab);
      return tab;
    },
  };
}
