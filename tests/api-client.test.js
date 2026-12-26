// The transport (client.js): what counts for the budget of requests
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`export async function load(url, ctx, next) {
  const got = await next(url, ctx);
  return url.includes('/src/') ? { ...got, source: 'import.meta.env ??= {};' + got.source } : got;
}`));
Object.assign(globalThis, { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {} });
const { api } = await import('../src/api/client.js');
const { budget } = await import('../src/api/budget.js');
const { session } = await import('../src/state/session.js');
let asked = 0, status = 200;
globalThis.fetch = async (url, { signal } = {}) => {
  signal?.throwIfAborted();
  asked++;
  if (status === 0) throw new TypeError('Failed to fetch');
  return { ok: status < 400, status, json: async () => ({}), headers: { get: () => null } };
};

test('every request of the player counts for the budget: answered, refused or lost; one without a token doesn\'t', async () => {
  const left = () => budget.left(), all = left();
  await api.post('/v1/auth/intel/login', {}, { auth: false });
  assert.equal(left(), all);
  session.set('test');
  await api.get('/v1/intel/me'); assert.equal(left(), all - 1);
  await api.del('/v1/intel/session'); assert.equal(left(), all - 2);
  status = 500; await assert.rejects(api.get('/v1/intel/map')); assert.equal(left(), all - 3);
  status = 0; await assert.rejects(api.get('/v1/intel/map', { probe: false })); assert.equal(left(), all - 4);
  assert.equal(asked, 5);
});
