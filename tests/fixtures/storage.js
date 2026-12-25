// One localStorage shared by several tabs: a size limit, a tab that dies on its
// Nth write, and 'storage' events that reach the other tabs late. lag: the writes do too, as in
// the browser: a tab reads what has come to it so far, tab.arrive(n) lets the next n in.
export function createStorage({ limit = Infinity, lag = false } = {}) {
  const data = new Map();
  let made = 0; // writes; of two of one key the later stays, whichever comes first
  const tabs = new Set();
  const size = () => { let n = 0; for (const [k, v] of data) n += k.length + v.length; return n; };
  return {
    data, size,
    setLimit(n) { limit = n; },
    json: (key) => JSON.parse(data.get(key) ?? 'null'),
    openTab() {
      const tab = { events: [], dead: false, blocked: false, crashAfter: Infinity, way: [] };
      const view = lag ? new Map(data) : data, wrote = new Map(); // wrote: key → its last write here
      const alive = () => {
        if (tab.dead) return false;
        if (tab.crashAfter-- > 0) return true;
        tab.dead = true;
        return false;
      };
      const tell = (key, v) => {
        wrote.set(key, ++made);
        for (const other of tabs) if (other !== tab) { if (lag) other.way.push([key, v, made]); else other.events.push(key); }
      };
      tab.arrive = (n = Infinity) => {
        while (tab.way.length && n-- > 0) {
          const [key, v, nth] = tab.way.shift();
          tab.events.push(key);
          if (nth < (wrote.get(key) ?? 0)) continue;
          if (v == null) view.delete(key); else view.set(key, v);
        }
      };
      const check = () => { if (tab.blocked) throw new Error('SecurityError'); };
      tab.storage = {
        get length() { check(); return view.size; },
        key(i) { check(); return [...view.keys()][i] ?? null; },
        getItem(k) { check(); return view.get(k) ?? null; },
        setItem(k, v) {
          check();
          if (!alive()) throw new Error('the tab is gone');
          const old = view.get(k);
          if (old === v) return;
          if (size() - (old === undefined ? 0 : k.length + old.length) + k.length + v.length > limit) throw new Error('QuotaExceededError');
          data.set(k, v); view.set(k, v); tell(k, v);
        },
        removeItem(k) { check(); if (!alive()) throw new Error('the tab is gone'); const was = view.delete(k); if (data.delete(k) || was) tell(k); },
      };
      tab.close = () => { tabs.delete(tab); tab.dead = true; };
      tabs.add(tab);
      return tab;
    },
  };
}
