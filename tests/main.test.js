// The page begins (main.js): what the tab remembers of the watching stays with whoever is signed in, and goes with the sign-out
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createStorage } from './fixtures/storage.js';

// the screens and the server are stubs
const STUBS = { 'ui/app.js': 'export const showApp = () => shown.push("app");', 'ui/login.js': 'export const showLogin = (root, onSuccess) => { shown.push("login"); globalThis.signIn = onSuccess; };',
  'api/auth.js': 'export const validateSession = async () => { if (globalThis.refusal) throw globalThis.refusal; };', 'ui/new-year.js': 'export const applyNewYear = () => {};', 'ui/deep-link.js': 'export const tidyPath = () => {};' };
register('data:text/javascript,' + encodeURIComponent(`const STUBS = ${JSON.stringify(STUBS)};
export const load = (url, ctx, next) => { const [, path] = url.split('?')[0].split('/src/'), source = url.endsWith('.css') ? '' : STUBS[path]; return source == null ? next(url, ctx) : { format: 'module', source, shortCircuit: true }; };`));
const disk = createStorage().openTab().storage, memory = createStorage().openTab().storage, shown = [];
Object.assign(globalThis, { window: globalThis, shown, localStorage: disk, sessionStorage: memory, addEventListener() {}, document: { getElementById: () => ({}) } });
const { session } = await import('../src/state/session.js');
let n = 0;
// → the screen, and what the tab still has
async function load({ token, refusal = null }) {
  shown.length = 0; globalThis.refusal = refusal;
  if (token) session.set(token); else session.clear();
  memory.setItem('nitc.sky.watch', '{"id":"plan"}'); memory.setItem('nitc.sky.news', '{"id":"plan"}');
  await import(`../src/main.js?${n++}`); await new Promise((ok) => setImmediate(ok));
  return [shown.join(), !!memory.getItem('nitc.sky.watch'), !!memory.getItem('nitc.sky.news')];
}

test('signed out, or let in no more: the watching doesn\'t go on, and its feed is gone; a server that doesn\'t answer is no sign-out', async () => {
  assert.deepEqual(await load({ token: 'one' }), ['app', true, true]);
  assert.deepEqual(await load({ token: null }), ['login', false, false]);
  assert.deepEqual(await load({ token: 'one', refusal: { code: 'unauthorized' } }), ['login', false, false]);
  assert.equal(session.authed, false);
  assert.deepEqual(await load({ token: 'one', refusal: { code: 'network' } }), ['app', true, true]);
});
