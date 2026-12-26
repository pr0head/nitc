// What a tab remembers of the watching over a plan (plugins/sky-live.js): whether it goes on after the page is loaded anew, and the
// feed. It is one account's: with nobody signed in there is nothing to remember.
export const WATCH = 'nitc.sky.watch', NEWS = 'nitc.sky.news';

export const readTab = (key) => { try { return JSON.parse(sessionStorage.getItem(key) ?? 'null'); } catch { return null; } };
export const writeTab = (key, x) => { try { if (x == null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, JSON.stringify(x)); } catch { /* it goes on without */ } };
export function forgetWatch() { writeTab(WATCH, null); writeTab(NEWS, null); }
