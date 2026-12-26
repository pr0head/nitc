// What the oldest browsers we build for (Vite's own target: Chrome 87, Safari 14,
// Firefox 78) have not got and the app uses. The build turns new syntax into
// old, but adds no built-ins; tests/old-browsers.test.js finds a new one.
// The page and the worker import it before anything else.
export const hasOwn = (o, key) => Object.prototype.hasOwnProperty.call(o, key);

const add = (to, name, value) => { if (to && !(name in to)) Object.defineProperty(to, name, { value, writable: true, configurable: true }); };

for (const of of [Array.prototype, String.prototype, Object.getPrototypeOf(Uint8Array.prototype)]) add(of, 'at', function at(i) { const n = Math.trunc(i) || 0; return this[n < 0 ? this.length + n : n]; });
// of the plans only, plain data as in JSON
add(globalThis, 'structuredClone', (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x))));
if (globalThis.AbortSignal) {
  add(AbortSignal, 'timeout', (ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; });
  add(AbortSignal.prototype, 'throwIfAborted', function throwIfAborted() { if (this.aborted) throw this.reason ?? new DOMException('Aborted', 'AbortError'); });
}
